// I1 "live funnels unchanged" (CONTRACT §6 rule 5, §12 I1): every item of S1's production snapshot — the visitor page of
// every funnel version, the editor canvas, Studio preview and Play of every section — draws byte-identical to BASE when
// nothing was edited (content-hashed script/pack file names and inline client code masked), and the referenced client
// code is BASE's. BASE is test/fixtures/dyn-look-corpus.hashes.json, written by scripts/dyn-look/corpus-hashes.ts with
// the BASE renderers (built from `git archive`, never today's files); the repository holds hashes only.
// Env: LOOKS_CORPUS (S1's export; skipped when unset), LOOKS_I1_EXPECTED (intended changes, draw-api.md §9),
// LOOKS_I1_DIGEST=1 (the per-merge computed-style digest at 390 and 1280 in Chromium).
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { corpusItems, corpusRefusal, draw, maskCode, openCorpus, PLACES, sha256, type Corpus, type Fixture, type Item,
  type Place, type Side } from "../scripts/dyn-look/corpus-hashes";
import { buildTimes, renderers } from "./helpers/dyn-look-base";
import { adminBuildTimes, adminRenderers } from "./helpers/dyn-look-preview";

const CORPUS = process.env.LOOKS_CORPUS;
// Default: the mission's interface folder, two levels above the worktree (as dyn-look-base.ts finds base.txt).
const EXPECTED = process.env.LOOKS_I1_EXPECTED ?? join(import.meta.dirname, "..", "..", "..", "..", "interface", "i1-expected");
const DIGEST = process.env.LOOKS_I1_DIGEST === "1";
const hasBrowser = existsSync(chromium.executablePath());
const WIDTHS = [390, 1280] as const;
const fixture = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "dyn-look-corpus.hashes.json"), "utf8")) as Fixture;
const want = new Map(fixture.items.map(item => [item.id_sha256, item]));
// Every element's box and full computed style, animations held at their start (page text: no DOM types in tsconfig).
const STYLE_DUMP = `(() => {
  for (const animation of document.getAnimations()) { animation.pause(); animation.currentTime = 0; }
  return Array.from(document.querySelectorAll("body, body *"), element => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return element.tagName + " " + [box.x, box.y, box.width, box.height].map(Math.round).join(",") + " " +
      Array.from(style, property => style.getPropertyValue(property)).join(";");
  }).join("\\n");
})()`;
if (!CORPUS) console.warn("I1 skipped: LOOKS_CORPUS is unset (S1's production snapshot export, e.g. $MISSION/local/prodsnap)");

/** Intended changes: id_sha256 → the file (contract item) listing it, plus malformed-file problems. */
function readExpected(dir: string): { ids: Map<string, string>; problems: string[] } {
  const ids = new Map<string, string>();
  const problems: string[] = [];
  if (!existsSync(dir)) return { ids, problems };
  for (const file of readdirSync(dir).filter(name => name.endsWith(".json")).sort()) {
    const body = JSON.parse(readFileSync(join(dir, file), "utf8")) as { contract_item?: unknown; id_sha256?: unknown };
    const list = body.id_sha256;
    if (typeof body.contract_item !== "string" || !Array.isArray(list) || !list.every(id => typeof id === "string" && /^[0-9a-f]{64}$/.test(id))) {
      problems.push(`${file}: not {contract_item, id_sha256[]} (draw-api.md §9)`);
      continue;
    }
    for (const id of list as string[]) {
      if (ids.has(id)) problems.push(`${file}: ${id.slice(0, 12)} is also listed in ${ids.get(id)}`);
      ids.set(id, `${file} (${body.contract_item})`);
    }
  }
  return { ids, problems };
}

type Report = { ok: number; failures: string[]; code: Map<string, string>; places: Record<Place, { ok: number; total: number; ms: number }>;
  engine: Map<unknown, boolean> };

/** Draws `items` with `side` and compares each with the fixture; a listed item must differ, any other must not. */
async function compare(corpus: Corpus, side: Side, items: Item[], expected: Map<string, string>): Promise<Report> {
  const report: Report = { ok: 0, failures: [], code: new Map(), engine: new Map(),
    places: Object.fromEntries(PLACES.map(place => [place, { ok: 0, total: 0, ms: 0 }])) as Report["places"] };
  for (const item of items) {
    const started = performance.now();
    let out: string;
    try {
      const masked = maskCode(await draw(corpus, side, item));
      for (const [key, value] of masked.code) report.code.set(key, value);
      out = sha256(masked.text);
      if (item.place === "page") {
        const { funnel_id } = corpus.db.prepare("SELECT funnel_id FROM leadgen_funnel_variants WHERE id = ?").get(item.id) as { funnel_id: number };
        report.engine.set(funnel_id, report.engine.get(funnel_id) === true || masked.code.has("/lg/runtime/dyn/engine.js"));
      }
    } catch (error) { out = `error ${(error as Error).message.slice(0, 120)}`; }
    const place = report.places[item.place];
    place.total++;
    place.ms += performance.now() - started;
    const differs = out !== want.get(item.id_sha256)!.out_sha256;
    // Hashes only in messages: the run log of a public repository is public too.
    const name = `${item.place} ${item.id_sha256.slice(0, 12)}`;
    if (differs && !expected.has(item.id_sha256)) report.failures.push(`${name} differs from BASE${out.startsWith("error") ? " (draw failed)" : ""}`);
    else if (!differs && expected.has(item.id_sha256)) report.failures.push(`${name} is listed in ${expected.get(item.id_sha256)} but does not differ`);
    else { report.ok++; place.ok++; }
  }
  return report;
}

let corpus: Corpus;
let today: Side;
let items: Item[];
// The full run, drawn once for the byte check and the code check.
let full: Promise<Report> | undefined;
const fullReport = () => full ??= compare(corpus, today, items, readExpected(EXPECTED).ids);

beforeAll(async () => {
  if (!CORPUS) return;
  // Refuse a corpus other than the one the fixture was made from: its hashes would mean nothing.
  const refusal = corpusRefusal(CORPUS, fixture);
  if (refusal) throw new Error(`I1 refused: ${refusal}`);
  corpus = openCorpus(CORPUS);
  // Only what BASE could draw is kept identical (the fixture's items).
  items = corpusItems(corpus).filter(item => want.has(item.id_sha256));
  today = { look: (await renderers()).today, admin: (await adminRenderers()).today };
  console.info("bundles:", JSON.stringify({ look: buildTimes, admin: adminBuildTimes }));
}, 600_000);
afterAll(() => corpus?.db.close());

describe.skipIf(!CORPUS)("I1 live funnels unchanged", () => {
  it("every corpus item draws byte-identical to BASE in its place (intended changes listed in i1-expected)", async () => {
    const started = performance.now();
    const expected = readExpected(EXPECTED);
    const report = await fullReport();
    const n = fixture.items.length * WIDTHS.length;
    for (const place of PLACES) {
      const { ok, total, ms } = report.places[place];
      console.info(`I1 ${place}: ${ok}/${total} items, ${Math.round(ms)} ms`);
    }
    const newer = [...report.engine.values()].filter(Boolean).length;
    console.info(`I1 funnels with a page: ${report.engine.size} — newer engine ${newer}, older ${report.engine.size - newer} (today's page)`);
    console.info(`i1_expected_diffs=${expected.ids.size}`);
    console.info(`I1 ${report.ok * WIDTHS.length}/${n} (items × ${WIDTHS.length} widths; bytes do not depend on width), ` +
      `${Math.round(performance.now() - started)} ms`);
    const unknown = [...expected.ids.keys()].filter(id => !want.has(id)).map(id => `${id.slice(0, 12)} (${expected.ids.get(id)}) is not a corpus item`);
    expect(items.length).toBe(fixture.items.length);
    expect([...expected.problems, ...unknown, ...report.failures]).toEqual([]);
    expect(report.ok * WIDTHS.length).toBe(n);
  }, 600_000);

  it("the referenced script and pack files are BASE's (no claim of client changes yet)", async () => {
    const report = await fullReport();
    const base = new Map(fixture.code.map(code => [code.id_sha256, code.out_sha256]));
    const seen = new Set<string>();
    const changes: string[] = [];
    for (const [key, value] of [...report.code].sort(([a], [b]) => a < b ? -1 : 1)) {
      const id = sha256(`code:${key}`);
      seen.add(id);
      const state = !base.has(id) ? "NEW" : base.get(id) === sha256(value) ? "same" : "CHANGED";
      console.info(`I1 code: ${key} → ${value} ${state}`);
      if (state !== "same") changes.push(`${key} ${state}`);
    }
    for (const id of base.keys()) if (!seen.has(id)) changes.push(`${id.slice(0, 12)} GONE (referenced at BASE, not today)`);
    console.info(`I1 code: ${seen.size} referenced, ${changes.length} changed`);
    expect(changes).toEqual([]);
  }, 600_000);

  it.skipIf(!DIGEST || !hasBrowser)("the computed-style digest at 390 and 1280 matches BASE's (Chromium)", async () => {
    const started = performance.now();
    const base: Side = { look: (await renderers()).base, admin: (await adminRenderers()).base };
    const browser = await chromium.launch();
    try {
      // Server drawing only: no script runs and nothing loads, the same for both sides.
      const context = await browser.newContext({ javaScriptEnabled: false });
      await context.route("**/*", route => route.abort());
      const page = await context.newPage();
      const digest = async (out: string, width: number) => {
        // The admin places answer JSON: the stylesheet, the drawn screen for the width, and the events (scripts, styles).
        const reply = out.startsWith("{") ? (JSON.parse(out) as { preview: Record<string, string> }).preview : null;
        const html = reply ? `<style>${reply.css}</style>${width >= 768 ? reply.desktop : reply.mobile}${reply.events_html}` : out;
        await page.setViewportSize({ width, height: 900 });
        await page.setContent(html, { waitUntil: "domcontentloaded" });
        return sha256(await page.evaluate(STYLE_DUMP) as string);
      };
      const failures: string[] = [];
      let ok = 0;
      for (const item of items) {
        const [was, now] = [await draw(corpus, base, item), await draw(corpus, today, item)];
        for (const width of WIDTHS) {
          if (await digest(was, width) === await digest(now, width)) ok++;
          else failures.push(`${item.place} ${item.id_sha256.slice(0, 12)} at ${width}`);
        }
      }
      console.info(`I1 digest ${ok}/${items.length * WIDTHS.length}, ${Math.round(performance.now() - started)} ms`);
      expect(failures).toEqual([]);
    } finally { await browser.close(); }
  }, 1_800_000);
});

// Green = I1 catches the planted violation. A small subset (≤ 10 items) keeps these fast.
describe.skipIf(!CORPUS)("planted", () => {
  const subset = () => PLACES.flatMap(place => items.filter(item => item.place === place).slice(0, place === "page" ? 3 : 2));

  it("one extra byte from today's presets.ts is reported as a mismatch", async () => {
    const planted: Side = { look: (await renderers({ plantPresetsByte: true })).today,
      admin: (await adminRenderers({ plantPresetsByte: true })).today };
    const report = await compare(corpus, planted, subset(), new Map());
    console.info(`planted byte: ${report.failures.length} of ${subset().length} items reported`);
    expect(subset().length).toBeLessThanOrEqual(10);
    expect(report.failures.filter(failure => failure.endsWith("differs from BASE")).length).toBeGreaterThanOrEqual(1);
  }, 600_000);

  it("a corpus copy with one record altered is refused by the corpus sha", () => {
    const copy = mkdtempSync(join(tmpdir(), "dyn-look-i1-corpus-"));
    try {
      cpSync(CORPUS!, copy, { recursive: true });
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
      const listed = subset()[0]!;
      writeFileSync(join(dir, "planted.json"), JSON.stringify({ contract_item: "planted", id_sha256: [listed.id_sha256] }));
      const expected = readExpected(dir);
      const report = await compare(corpus, today, subset(), expected.ids);
      expect(expected.problems).toEqual([]);
      expect(report.failures).toEqual([`${listed.place} ${listed.id_sha256.slice(0, 12)} is listed in planted.json (planted) but does not differ`]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 600_000);
});
