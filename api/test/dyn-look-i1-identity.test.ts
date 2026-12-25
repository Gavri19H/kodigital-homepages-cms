// I1 "live funnels unchanged" (CONTRACT §6 rule 5, §12 I1): every item of S1's production snapshot — the visitor page of
// every funnel version, the editor canvas, Studio preview and Play of every section — draws byte-identical to BASE when
// nothing was edited (content-hashed script/pack file names and inline client code masked), and the referenced client
// code is BASE's. BASE is test/fixtures/dyn-look-corpus.hashes.json, written by scripts/dyn-look/corpus-hashes.ts with
// the BASE renderers (built from `git archive`, never today's files); the repository holds hashes only.
// One test per corpus item, titled with its id_sha256: the mission gate (tools/gate.sh step 8) requires the failing tests
// to be exactly the items listed in i1-expected, and no test may be skipped.
// Env: LOOKS_CORPUS (S1's export; default <mission>/local/prodsnap), LOOKS_I1_EXPECTED (intended changes, default
// <mission>/interface/i1-expected), LOOKS_I1_DIGEST=1 (adds the per-merge computed-style digest at 390 and 1280; X58: per item, listed items reported) and
// all screens: every screen of every funnel page, pop-ups too, run by its own page scripts, BASE beside today at both widths.
// LOOKS_I1_FRESH=1 opens today's page anew for every screen (slower; proves that walking shows the same as opening).
// LOOKS_I1_FIXTURE: the hashes of another corpus (corpus-hashes.ts --out), to prove this check on made-up funnels.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { corpusItems, corpusRefusal, draw, maskCode, openCorpus, PLACES, sha256, type Corpus, type Fixture, type Item,
  type Side } from "../scripts/dyn-look/corpus-hashes";
import { buildTimes, renderers } from "./helpers/dyn-look-base";
import { adminBuildTimes, adminRenderers } from "./helpers/dyn-look-preview";
import { byCause, compareScreens, screensOf, sideScripts, type Funnel, type Placed } from "./helpers/dyn-look-screens";

// The mission folder is two levels above the worktree (as dyn-look-base.ts finds base.txt).
const MISSION = join(import.meta.dirname, "..", "..", "..", "..");
const CORPUS = [process.env.LOOKS_CORPUS, join(MISSION, "local", "prodsnap")]
  .find((dir): dir is string => !!dir && existsSync(join(dir, "MANIFEST.json")));
const EXPECTED = process.env.LOOKS_I1_EXPECTED ?? join(MISSION, "interface", "i1-expected");
const DIGEST = process.env.LOOKS_I1_DIGEST === "1";
const WIDTHS = [390, 1280] as const;
const fixture = JSON.parse(readFileSync(process.env.LOOKS_I1_FIXTURE
  ?? join(import.meta.dirname, "fixtures", "dyn-look-corpus.hashes.json"), "utf8")) as Fixture;
const want = new Map(fixture.items.map(item => [item.id_sha256, item]));
// Every element's box and full computed style, animations held at their start (page text: no DOM types in tsconfig).
const STYLE_DUMP = `(() => {
  for (const animation of document.getAnimations()) { animation.pause(); animation.currentTime = 0; }
  return JSON.stringify(Array.from(document.querySelectorAll("body, body *"), element => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const name = element.tagName + (element.id ? "#" + element.id : "") +
      Array.from(element.classList).slice(0, 2).map(c => "." + c).join("");
    return [name + "\\t" + [box.x, box.y, box.width, box.height].map(Math.round).join(","),
      Array.from(style, property => property + ":" + style.getPropertyValue(property))];
  }));
})()`;
type StyleDump = [string, string[]][];

/** X58: the first difference between two style dumps, naming the element (index, tag, id, classes) and the property;
 *  null when they are equal. */
export function digestDiff(was: StyleDump, now: StyleDump): string | null {
  const n = Math.min(was.length, now.length);
  for (let i = 0; i < n; i++) {
    const [[headA, a], [headB, b]] = [was[i]!, now[i]!];
    const [nameA, boxA] = headA.split("\t"), [nameB, boxB] = headB.split("\t");
    if (nameA !== nameB) return `element ${i}: ${nameA} -> ${nameB}`;
    if (boxA !== boxB) return `element ${i} ${nameA}: box ${boxA} -> ${boxB}`;
    const k = Math.max(a.length, b.length);
    for (let j = 0; j < k; j++) if (a[j] !== b[j]) return `element ${i} ${nameA}: ${a[j] ?? "(none)"} -> ${b[j] ?? "(none)"}`;
  }
  return was.length === now.length ? null
    : `element count ${was.length} -> ${now.length} (${was.length > now.length ? `gone: element ${n} ${was[n]![0].split("\t")[0]}` : `new: element ${n} ${now[n]![0].split("\t")[0]}`})`;
}

/** Intended changes (draw-api.md §9, gate.sh step 8): id_sha256 → the file (contract item) listing it, plus problems. */
function readExpected(dir: string): { ids: Map<string, string>; problems: string[] } {
  const ids = new Map<string, string>();
  const problems: string[] = [];
  if (!existsSync(dir)) return { ids, problems };
  for (const file of readdirSync(dir).filter(name => name.endsWith(".json")).sort()) {
    const body = JSON.parse(readFileSync(join(dir, file), "utf8")) as { contract_item?: unknown; items?: unknown };
    const list = body.items;
    if (typeof body.contract_item !== "string" || !Array.isArray(list) || !list.every(id => typeof id === "string" && /^[0-9a-f]{64}$/.test(id))) {
      problems.push(`${file}: not {contract_item, items: [id_sha256]}`);
      continue;
    }
    for (const id of list as string[]) {
      if (ids.has(id)) problems.push(`${file}: ${id.slice(0, 12)} is also listed in ${ids.get(id)}`);
      ids.set(id, `${file} (${body.contract_item})`);
    }
  }
  return { ids, problems };
}

type Drawn = { out: string; code: Map<string, string>; ms: number };

/** Each item drawn by `side`: the sha256 of its masked drawing (or the draw error) and its code references. */
async function drawAll(corpus: Corpus, side: Side, items: Item[]): Promise<Map<string, Drawn>> {
  const drawn = new Map<string, Drawn>();
  for (const item of items) {
    const started = performance.now();
    try {
      const masked = maskCode(await draw(corpus, side, item));
      drawn.set(item.id_sha256, { out: sha256(masked.text), code: masked.code, ms: performance.now() - started });
    } catch (error) {
      drawn.set(item.id_sha256, { out: `draw failed: ${(error as Error).message.slice(0, 120)}`, code: new Map(), ms: 0 });
    }
  }
  return drawn;
}
const differs = (id: string, drawn: Map<string, Drawn>) => drawn.get(id)?.out !== want.get(id)!.out_sha256;
/** Every code reference of today's drawings: key → file name or inline code hash (maskCode). */
let todayCode: () => Map<string, string> = () => new Map();
// Hashes only in messages: the run log of a public repository is public too.
const listedButSame = (expected: Map<string, string>, drawn: Map<string, Drawn>) => [...expected]
  .filter(([id]) => drawn.has(id) && !differs(id, drawn)).map(([id, file]) => `${id.slice(0, 12)} is listed in ${file} but does not differ`);

if (!CORPUS) {
  // CI has no corpus: skipped with the reason (gate step 8 runs I1 with it and compares the failing ids; a skip there fails).
  it.skip(`I1 corpus missing — SKIPPED: no MANIFEST.json in LOOKS_CORPUS (${process.env.LOOKS_CORPUS ?? "unset"}) or <mission>/local/prodsnap`, () => {});
} else {
  let refusal: string | null = null;
  let corpus: Corpus | undefined;
  let today: Side;
  const items = new Map<string, Item>();
  let drawn = new Map<string, Drawn>();
  let started = 0;

  beforeAll(async () => {
    started = performance.now();
    // A corpus other than the one the fixture was made from is refused: its hashes would mean nothing.
    refusal = corpusRefusal(CORPUS, fixture);
    if (refusal) return;
    corpus = openCorpus(CORPUS);
    for (const item of corpusItems(corpus)) if (want.has(item.id_sha256)) items.set(item.id_sha256, item);
    today = { look: (await renderers()).today, admin: (await adminRenderers()).today };
    console.info("bundles:", JSON.stringify({ look: buildTimes, admin: adminBuildTimes }));
    drawn = await drawAll(corpus, today, [...items.values()]);
    const code = new Map<string, string>();
    for (const result of drawn.values()) for (const [key, value] of result.code) code.set(key, value);
    todayCode = () => code;
  }, 600_000);

  afterAll(() => {
    if (corpus) {
      const engine = new Map<unknown, boolean>();
      for (const place of PLACES) {
        const ids = fixture.items.filter(item => item.place === place).map(item => item.id_sha256);
        const ms = ids.reduce((sum, id) => sum + (drawn.get(id)?.ms ?? 0), 0);
        console.info(`I1 ${place}: ${ids.filter(id => !differs(id, drawn)).length}/${ids.length} identical, ${Math.round(ms)} ms`);
      }
      for (const item of items.values()) {
        if (item.place !== "page") continue;
        const { funnel_id } = corpus.db.prepare("SELECT funnel_id FROM leadgen_funnel_variants WHERE id = ?").get(item.id) as { funnel_id: number };
        engine.set(funnel_id, engine.get(funnel_id) === true || drawn.get(item.id_sha256)?.code.has("/lg/runtime/dyn/engine.js") === true);
      }
      const newer = [...engine.values()].filter(Boolean).length;
      console.info(`I1 funnels with a page: ${engine.size} — newer engine ${newer}, older ${engine.size - newer} (today's page)`);
      const ok = fixture.items.filter(item => !differs(item.id_sha256, drawn)).length;
      console.info(`I1 ${ok * WIDTHS.length}/${fixture.items.length * WIDTHS.length} (items × ${WIDTHS.length} widths; bytes do not ` +
        `depend on width), ${Math.round(performance.now() - started)} ms`);
      corpus.db.close();
    }
  });

  it("the corpus is the one the fixture was made from (corpus sha)", () => {
    console.info(`I1 corpus: ${CORPUS}`);
    expect(refusal).toBeNull();
    expect(items.size).toBe(fixture.items.length);
  });

  // One test per item, titled with its id_sha256 exactly; it fails when today's drawing differs from BASE's.
  for (const place of PLACES) {
    describe(place, () => {
      for (const { id_sha256, out_sha256 } of fixture.items.filter(item => item.place === place)) {
        it(id_sha256, () => {
          if (refusal) throw new Error(`I1 refused: ${refusal}`);
          if (!items.has(id_sha256)) throw new Error("not an item of this corpus");
          expect(drawn.get(id_sha256)?.out, "today's masked drawing (sha256) vs BASE's").toBe(out_sha256);
        });
      }
    });
  }

  it("every id listed in i1-expected is a corpus item that differs or a referenced code file", () => {
    const expected = readExpected(EXPECTED);
    console.info(`i1_expected_diffs=${expected.ids.size}`);
    const codeIds = new Set(fixture.code.map(entry => entry.id_sha256));
    const unknown = [...expected.ids].filter(([id]) => !want.has(id) && !codeIds.has(id))
      .map(([id, file]) => `${id.slice(0, 12)} (${file}) is neither a corpus item nor a referenced code file`);
    const codeSame = [...expected.ids].filter(([id]) => codeIds.has(id)).filter(([id]) => {
      const base = fixture.code.find(entry => entry.id_sha256 === id)!.out_sha256;
      const value = [...todayCode()].find(([k]) => sha256(`code:${k}`) === id)?.[1];
      return value !== undefined && sha256(value) === base;
    }).map(([id, file]) => `${id.slice(0, 12)} is listed in ${file} but does not differ`);
    expect([...expected.problems, ...unknown, ...listedButSame(expected.ids, drawn), ...codeSame]).toEqual([]);
  });

  // One test per code reference of BASE's drawings (fixture.code), titled with its id = sha256("code:" + key) exactly:
  // it fails when today's script/pack file name (content hash) or inline code differs, or is gone. A change a contract
  // item approves is listed in i1-expected by that id, like an item (gate step 8 matches failing titles).
  describe("code", () => {
    for (const { id_sha256, out_sha256 } of fixture.code) {
      it(id_sha256, () => {
        if (refusal) throw new Error(`I1 refused: ${refusal}`);
        const [key, value] = [...todayCode()].find(([k]) => sha256(`code:${k}`) === id_sha256) ?? ["", undefined];
        expect(value === undefined ? "GONE (referenced at BASE, not today)" : sha256(value), `today's ${key || "code"} (sha256) vs BASE's`)
          .toBe(out_sha256);
      });
    }
    it("today's drawings reference no code file BASE's did not", () => {
      const base = new Set(fixture.code.map(entry => entry.id_sha256));
      expect([...todayCode().keys()].filter(key => !base.has(sha256(`code:${key}`)))).toEqual([]);
    });
  });

  // X58 (S0): the digest compares per item. An item listed in i1-expected is reported with its first difference, not
  // compared; every other item must equal BASE at both widths, and a failure names the item, the element and the property.
  const withPage = async <T>(run: (dumpOf: (out: string, width: number) => Promise<StyleDump>) => Promise<T>): Promise<T> => {
    if (!existsSync(chromium.executablePath())) throw new Error("LOOKS_I1_DIGEST=1 but Playwright's Chromium is not installed");
    const browser = await chromium.launch();
    try {
      // Server drawing only: no script runs and nothing loads, the same for both sides.
      const context = await browser.newContext({ javaScriptEnabled: false });
      await context.route("**/*", route => route.abort());
      const page = await context.newPage();
      return await run(async (out, width) => {
        // The admin places answer JSON: the stylesheet, the drawn screen for the width, and the events (scripts, styles).
        const reply = out.startsWith("{") ? (JSON.parse(out) as { preview: Record<string, string> }).preview : null;
        const html = reply ? `<style>${reply.css}</style>${width >= 768 ? reply.desktop : reply.mobile}${reply.events_html}` : out;
        await page.setViewportSize({ width, height: 900 });
        await page.setContent(html, { waitUntil: "domcontentloaded" });
        return JSON.parse(await page.evaluate(STYLE_DUMP) as string) as StyleDump;
      });
    } finally { await browser.close(); }
  };
  type Pair = { item: Item; was: string; now: string };
  const compare = async (dumpOf: (out: string, width: number) => Promise<StyleDump>, pairs: Pair[], listed: ReadonlySet<string>) => {
    const failures: string[] = [], reported: string[] = [];
    let ok = 0;
    for (const { item, was, now } of pairs) {
      for (const width of WIDTHS) {
        const diff = digestDiff(await dumpOf(was, width), await dumpOf(now, width));
        const line = `${item.place} ${item.id_sha256.slice(0, 12)} at ${width}: ${diff ?? "same"}`;
        if (listed.has(item.id_sha256)) reported.push(line);
        else if (diff === null) ok++;
        else failures.push(line);
      }
    }
    return { failures, reported, ok };
  };

  // The heavy per-merge part, registered only when asked for (no skipped test otherwise).
  if (DIGEST) {
    it("the computed-style digest at 390 and 1280 matches BASE's (Chromium)", async () => {
      const begun = performance.now();
      const base: Side = { look: (await renderers()).base, admin: (await adminRenderers()).base };
      const listed = new Set(readExpected(EXPECTED).ids.keys());
      const pairs: Pair[] = [];
      for (const item of items.values()) pairs.push({ item, was: await draw(corpus!, base, item), now: await draw(corpus!, today, item) });
      const { failures, reported, ok } = await withPage(dumpOf => compare(dumpOf, pairs, listed));
      for (const line of reported) console.info(`I1 digest listed (reported, not compared): ${line}`);
      console.info(`I1 digest ${ok}/${items.size * WIDTHS.length - reported.length} unlisted equal, ${reported.length} listed reported, `
        + `${Math.round(performance.now() - begun)} ms`);
        expect(failures).toEqual([]);
    }, 1_800_000);

    it("planted (X58): a style change on an unlisted item fails the digest naming the element and property; listed, it is reported", async () => {
      const base: Side = { look: (await renderers()).base, admin: (await adminRenderers()).base };
      const item = [...items.values()].find(candidate => candidate.place === "page")!;
      const was = await draw(corpus!, base, item);
      const now = was.includes("</head>") ? was.replace("</head>", "<style>body{opacity:0.99}</style></head>") : `<style>body{opacity:0.99}</style>${was}`;
      const unlisted = await withPage(dumpOf => compare(dumpOf, [{ item, was, now }], new Set()));
      expect(unlisted.failures).toHaveLength(WIDTHS.length);
      for (const line of unlisted.failures) expect(line).toMatch(/: element 0 BODY[^:]*: opacity:1 -> opacity:0\.99$/);
      const listedRun = await withPage(dumpOf => compare(dumpOf, [{ item, was, now }], new Set([item.id_sha256])));
      expect(listedRun.failures).toEqual([]);
      expect(listedRun.reported).toHaveLength(WIDTHS.length);
    }, 600_000);

    // Funnel numbers count the corpus's funnel versions in id order; a version BASE could not draw is counted, not compared.
    const funnelsOf = async (): Promise<{ funnels: Funnel[]; undrawable: number }> => {
      const base: Side = { look: (await renderers()).base, admin: (await adminRenderers()).base };
      const all = corpusItems(corpus!).filter(item => item.place === "page");
      const funnels: Funnel[] = [];
      for (const [i, item] of all.entries()) {
        if (!items.has(item.id_sha256)) continue;
        const was = await draw(corpus!, base, item);
        const placed = corpus!.db.prepare(`SELECT x.public_id AS section, l.page_id, l.slot_id FROM leadgen_funnel_variant_sections l
          JOIN leadgen_sections x ON x.id = l.section_id JOIN leadgen_funnel_variants v ON v.id = ?
          JOIN leadgen_funnels f ON f.id = v.funnel_id
          LEFT JOIN leadgen_funnel_pages p ON p.id = l.page_id LEFT JOIN leadgen_funnel_page_slots s ON s.id = l.slot_id
          WHERE l.variant_id = v.id OR (l.variant_id IS NULL AND l.quote_id = f.quote_id
            AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_variant_sections o WHERE o.variant_id = v.id))
          ORDER BY p.position, p.id, s.position, s.id, l.position, l.id`).all(item.id) as Placed[];
        funnels.push({ no: i + 1, key: item.id_sha256, was, now: await draw(corpus!, today, item), screens: screensOf(was, placed) });
      }
      return { funnels, undrawable: all.length - funnels.length };
    };

    it("all screens of all funnels, pop-ups too, look as at BASE at 390 and 1280 (Chromium)", async () => {
      const begun = performance.now();
      const { funnels, undrawable } = await funnelsOf();
      const listed = new Set(readExpected(EXPECTED).ids.keys());
      const browser = await chromium.launch();
      try {
        const { drawn: shown, total, differs: found, undrawn } = await compareScreens(browser, await sideScripts(), funnels, WIDTHS,
          { fresh: process.env.LOOKS_I1_FRESH === "1" });
        const failures = byCause(found.filter(row => !listed.has(row.key)));
        for (const line of byCause(found.filter(row => listed.has(row.key)))) console.info(`I1 screens listed (reported, not compared): ${line}`);
        for (const line of failures) console.info(`I1 screens DIFFER: ${line}`);
        for (const line of byCause(undrawn.map(({ at, why }) => ({ at, cause: why })))) console.info(`I1 screens NOT DRAWN: ${line}`);
        const popups = funnels.reduce((n, f) => n + f.screens.filter(s => s.popup !== null).length, 0);
        console.info(`I1 screens drawn ${shown} of ${total} (${popups} pop-ups) of ${funnels.length} funnels at ${WIDTHS.join(" and ")}; `
          + `${undrawable} more funnels have no page at BASE; ${found.length} differences; ${Math.round((performance.now() - begun) / 1000)} s`);
        expect(shown, "screens drawn").toBeGreaterThan(0);
        expect(failures).toEqual([]);
      } finally { await browser.close(); }
    }, 1_800_000);

    it("planted: a difference on the third screen of one funnel only is seen there and nowhere else", async () => {
      const { funnels } = await funnelsOf();
      const at = funnels.findIndex(f => f.screens.length > 3 && f.screens[2]!.popup === null);
      expect(at, "a funnel with more than three screens").toBeGreaterThanOrEqual(0);
      const { no, screens, now } = funnels[at]!;
      const style = `<style>[data-lg-section][data-lg-index="${screens[2]!.indices[0]}"]{opacity:0.99}</style>`;
      const pair = funnels.slice(Math.max(0, at - 1), at + 1);
      const browser = await chromium.launch();
      try {
        const run = async (planted: string) => (await compareScreens(browser, await sideScripts(),
          pair.map(f => f.no === no ? { ...f, now: planted } : f), WIDTHS)).differs;
        const [clean, dirty] = [await run(now), await run(now.replace("</head>", `${style}</head>`))];
        const mine = (rows: typeof dirty) => rows.filter(row => row.cause.includes("opacity:1 -> opacity:0.99")).map(row => row.at).sort();
        expect(mine(clean)).toEqual([]);
        expect(mine(dirty)).toEqual([...WIDTHS].sort().map(width => `funnel ${no} screen 3 at ${width}`).sort());
        expect(dirty.length).toBe(clean.length + WIDTHS.length);
      } finally { await browser.close(); }
    }, 600_000);
  }

  // Green = I1 catches the planted violation. A small subset (≤ 10 items) keeps these fast.
  describe("planted", () => {
    const subset = () => PLACES.flatMap(place => [...items.values()].filter(item => item.place === place).slice(0, place === "page" ? 3 : 2));

    it("one extra byte from today's presets.ts is reported as a mismatch", async () => {
      const planted: Side = { look: (await renderers({ plantPresetsByte: true })).today,
        admin: (await adminRenderers({ plantPresetsByte: true })).today };
      const result = await drawAll(corpus!, planted, subset());
      const mismatches = subset().filter(item => differs(item.id_sha256, result)).length;
      console.info(`planted byte: ${mismatches} of ${subset().length} items reported`);
      expect(subset().length).toBeLessThanOrEqual(10);
      expect(mismatches).toBeGreaterThanOrEqual(1);
    }, 600_000);

    it("a corpus copy with one record altered is refused by the corpus sha", () => {
      const copy = mkdtempSync(join(tmpdir(), "dyn-look-i1-corpus-"));
      try {
        cpSync(CORPUS, copy, { recursive: true });
        expect(corpusRefusal(copy, fixture)).toBeNull();
        const file = join(copy, "leadgen_sections.json");
        const text = readFileSync(file, "utf8");
        const altered = text.replace(/("headline_text"\s*:\s*")/, "$1x");
        expect(altered).not.toBe(text);
        writeFileSync(file, altered);
        // As copied: the table no longer matches its MANIFEST hash.
        expect(corpusRefusal(copy, fixture)).toMatch(/leadgen_sections/);
        // Re-exported consistently (MANIFEST updated too): the corpus sha itself differs.
        const manifest = JSON.parse(readFileSync(join(copy, "MANIFEST.json"), "utf8")) as { tables: Record<string, { sha256: string }> };
        manifest.tables.leadgen_sections!.sha256 = sha256(altered);
        writeFileSync(join(copy, "MANIFEST.json"), JSON.stringify(manifest));
        expect(corpusRefusal(copy, fixture)).toMatch(/^corpus sha \w+ differs from the fixture's/);
      } finally { rmSync(copy, { recursive: true, force: true }); }
    });

    it("an expected-diff file naming an item that does not differ is reported", async () => {
      const dir = mkdtempSync(join(tmpdir(), "dyn-look-i1-expected-"));
      try {
        const listed = [...items.values()].find(item => !differs(item.id_sha256, drawn))!;
        writeFileSync(join(dir, "planted.json"), JSON.stringify({ contract_item: "planted", items: [listed.id_sha256] }));
        const expected = readExpected(dir);
        expect(expected.problems).toEqual([]);
        expect(listedButSame(expected.ids, await drawAll(corpus!, today, [listed])))
          .toEqual([`${listed.id_sha256.slice(0, 12)} is listed in planted.json (planted) but does not differ`]);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }, 600_000);
  });
}
