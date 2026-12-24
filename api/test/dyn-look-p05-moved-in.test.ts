// P05 W08: the four items P05 took over from P01 (PLAN-P05 §5.1 W08), each with the fault it must catch.
//  NT-22   a row is mapped only when the proof passed that exact row: one that draws differently, or that writes a cell
//          check 7 found red, comes out of the generator as not mapped; a mapped row written by hand fails --check.
//  OM-02   the behaviour probe runs on every map file, not only the guarded ones.
//  CRA-108 the headline's look is a mapped look row, and no line in i5-g1-unmapped.txt excuses it.
//  HO-012  the strict I5 rule keeps every one of its checks, and an old number with a unit factor comes back unchanged.
// The planted halves of OM-02 and CRA-108 (each row filed as behaviour → flagged) are in dyn-look-p05-asold-planted.test.ts.
// The generator, and the strict rule with a check taken out, run in a scratch copy, never in this checkout.
import { spawnSync } from "node:child_process";
import { constants, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "./helpers/variables-tab-admin";
import { studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook, lookSpecOf, oldToLook } from "../src/public/leadgen/look/project";
import { shownField } from "../src/public/leadgen/look/write-through";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { DYN_PATH, runtimeScript } from "./helpers/dyn-look-check7-charts";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { PLACES, drawPlace, setup, teardown, type Check7Harness, type Place } from "./helpers/dyn-look-check7-pages";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { loadFixture, type Fixture } from "./helpers/dyn-look-p05-fixture-load";
import { ctxCapture, settle } from "./helpers/leadgen-analytics-harness";

type Obj = Record<string, any>;
interface Result { rows: { control: string; verdict: string; changes: unknown[] }[]; red: string[] }
interface Proof {
  proveRows(rows: readonly MapRow[]): Promise<Result>;
  landedFrom(rows: readonly MapRow[], result: Result, run: string, redCells: readonly string[]): Record<string, { hash: string; run: string }>;
  closeProof(): Promise<void>;
}
const TIMEOUT = 900_000, API = join(import.meta.dirname, ".."), HELPER = join(API, "test/helpers/dyn-look-p05-asold.ts");
const GEN = "scripts/dyn-look/map-gen", MAP = "src/public/leadgen/look/map", PARITY = "test/dyn-look-i5-parity.test.ts";
const rowOf = (control: string) => MAP_ROWS.find(r => r.control === control)!;

let root = "";
const at = (...p: string[]) => join(root, ...p);
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "p05-moved-in-"));
  for (const dir of ["src", "scripts", "test"]) cpSync(join(API, dir), at(dir), { recursive: true, mode: constants.COPYFILE_FICLONE });
  for (const file of readdirSync(API).filter(f => /^(package|tsconfig|vitest).*\.(json|ts)$/.test(f))) cpSync(join(API, file), at(file));
  symlinkSync(join(API, "node_modules"), at("node_modules"));
}, TIMEOUT);
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

// ---- NT-22 ---------------------------------------------------------------------------------------------------------------

describe("NT-22: every landed row is proven", () => {
  const CORNERS = "part-dropdown/style/corners", px = (sharp: number, rounded: number, pill: number) => ({
    plan: "P05", family: "ta2", version: 1, rules: [{
      match: { control: `^${CORNERS}$`, binding_path: "design_overrides.corners" }, role: "input", look_kind: "preset", look: ["box.corners.all"],
      options: { sharp: { "box.corners.all": sharp }, rounded: { "box.corners.all": rounded }, pill: { "box.corners.all": pill } }, desktop: false,
    }],
  });
  const run = (...flags: string[]) => {
    const r = spawnSync(process.execPath, [join(API, "node_modules/tsx/dist/cli.mjs"), `${GEN}/generate.ts`, ...flags], { cwd: root, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const file = () => at(MAP, "part-dropdown.json"), row = () => (JSON.parse(readFileSync(file(), "utf8")) as MapRow[]).find(r => r.control === CORNERS)!;
  const land = (rows: unknown) => writeFileSync(at(GEN, "landed.json"), JSON.stringify(rows));
  const candidate = (spec: unknown) => {
    writeFileSync(at(GEN, "families/p98-ta2.json"), JSON.stringify(spec));
    land({});
    expect(run("--candidates")).toMatchObject({ code: 0 });
    return row();
  };
  const built = () => { if (!existsSync(at(GEN, "generate.ts"))) throw new Error(`W17 is not built: ${GEN}/generate.ts is missing`); };
  const proof = async () => {
    if (!existsSync(HELPER)) throw new Error("the draws-as-old proof is not built: test/helpers/dyn-look-p05-asold.ts");
    return import(HELPER) as Promise<Proof>;
  };
  beforeAll(() => { // only the carry spec: another family may hold this control later
    if (existsSync(at(GEN, "families"))) for (const f of readdirSync(at(GEN, "families"))) if (f !== "p05-carry.json") rmSync(at(GEN, "families", f));
  });
  afterAll(async () => { if (existsSync(HELPER)) await (await proof()).closeProof(); }, TIMEOUT);

  it("the right row lands; the same row with one wrong size, or with a red check-7 cell, is written as not mapped", async () => {
    built();
    const { proveRows, landedFrom } = await proof(), outcome = async (spec: unknown, redCells: string[]) => {
      const asked = candidate(spec), result = await proveRows([asked]);
      if (result.rows.some(r => r.verdict === "not measured")) throw new Error(`NT-22: ${result.red.join("\n")}`); // the proof's own reason
      land(landedFrom([asked], result, "ta2", redCells));
      expect(run()).toMatchObject({ code: 0 });
      return { verdict: result.rows.map(r => r.verdict), kind: row().kind, why: row().why };
    };
    expect(await outcome(px(0, 8, 20), [])).toMatchObject({ verdict: ["proven"], kind: "look" });
    const wrong = await outcome(px(0, 12, 20), []);
    expect(wrong).toMatchObject({ verdict: ["flagged"], kind: "" });
    expect(wrong.why.trim(), "a row that is not mapped says why").not.toBe("");
    expect(await outcome(px(0, 8, 20), ["input box.corners.all"])).toMatchObject({ kind: "" });
    expect(await outcome(px(0, 8, 20), ["button box.corners.all", "input box.fill.colour"]), "another role's or key's red cell").toMatchObject({ kind: "look" });
  }, TIMEOUT);

  it("planted: a mapped row written into a map file by hand → --check is red and names the file", () => {
    built();
    const mapped = candidate(px(0, 8, 20));
    expect(run()).toMatchObject({ code: 0 });
    expect(row().kind).toBe("");
    expect(run("--check")).toMatchObject({ code: 0 });
    const text = readFileSync(file(), "utf8"), rows = JSON.parse(text) as MapRow[];
    writeFileSync(file(), JSON.stringify(rows.map(r => r.control === CORNERS ? mapped : r)));
    const got = run("--check");
    writeFileSync(file(), text);
    expect(got.code).toBe(1);
    expect(got.out).toContain("part-dropdown");
  }, TIMEOUT);
});

// ---- OM-02, CRA-108 -------------------------------------------------------------------------------------------------------

it("OM-02: the proof takes every map file, and one more file is taken without an edit", async () => {
  if (!existsSync(HELPER)) throw new Error("the draws-as-old proof is not built: test/helpers/dyn-look-p05-asold.ts");
  const { asoldFiles } = await import(HELPER) as { asoldFiles(rows?: readonly MapRow[]): string[] };
  const files = readdirSync(join(API, MAP)).filter(f => f.endsWith(".json") && !f.startsWith("_")).map(f => f.slice(0, -5)).sort();
  expect([...asoldFiles()].sort()).toEqual(files);
  expect(asoldFiles([...MAP_ROWS, { ...MAP_ROWS[0]!, entry: "part-new" }])).toContain("part-new");
}, TIMEOUT);

it("CRA-108: the headline's look is a mapped look row, excused by no list", () => {
  expect(rowOf("part-headline/style/look")).toMatchObject({ kind: "look", role: "headline", look_kind: "preset" });
  const list = spawnSync("grep", ["-rl", "--include=i5-g1-unmapped.txt", "part-headline/style/look", at("test"), at("scripts"), at("src")], { encoding: "utf8" });
  expect(list.stdout).toBe("");
});

// ---- HO-012 --------------------------------------------------------------------------------------------------------------

it("HO-012 planted: the strict rule with any one of its checks taken out → its own cases go red", () => {
  const text = readFileSync(at(PARITY), "utf8"), line = "const add = (check: MapCheck, detail: string) => { ";
  expect(text.split(line)).toHaveLength(2);
  const checks = [...new Set([...text.slice(text.indexOf("export type MapCheck =")).split(";")[0]!.matchAll(/"([a-z_-]+)"/g)].map(m => m[1]!))];
  expect(checks.length).toBeGreaterThanOrEqual(10);
  const files = ["none", ...checks].map(c => {
    writeFileSync(at("test", `dyn-look-planted-strict-${c}.test.ts`), text.replace(line, `${line}if (check === "${c}") return; `.replace('=== "none"', '=== ("none" as string)')));
    return `test/dyn-look-planted-strict-${c}.test.ts`;
  });
  const r = spawnSync(process.execPath, [join(API, "node_modules/vitest/vitest.mjs"), "run", ...files, "-t", "strict: |X64: ", "--maxWorkers=1", "--reporter=json"],
    { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, LOOKS_REOFFER_LIST: undefined } as NodeJS.ProcessEnv });
  const report = JSON.parse(r.stdout.slice(r.stdout.indexOf('{"numTotal'))) as { testResults: { name: string; assertionResults: { status: string }[] }[] };
  const red = Object.fromEntries(report.testResults.map(f => [/strict-(.+)\.test/.exec(f.name)![1], f.assertionResults.filter(a => a.status === "failed").length]));
  expect(Object.keys(red).sort()).toEqual(["none", ...checks].sort());
  expect(red.none, "nothing taken out").toBe(0);
  for (const c of checks) expect(red[c], `"${c}" taken out and no case is red`).toBeGreaterThan(0);
}, TIMEOUT);

describe("HO-012: an old number with a unit factor (X64)", () => {
  const rows = MAP_ROWS.filter(r => r.factor !== undefined && r.factor !== 1);
  const shown = (row: MapRow, stored: number) => {
    const key = row.look[0]!, look = oldToLook(stored, lookSpecOf(key), row.factor);
    return (shownField(row, { type: "x", props: {} } as never, { [row.role]: { [key]: look } } as never) as { stored?: unknown } | undefined)?.stored;
  };
  it("every row with a factor shows the number that was stored; planted: read back with another factor → another number", () => {
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) for (const n of [0.2, 0.7, 1.001]) {
      expect(shown(row, n), `${row.control} ${n}`).toBe(n);
      const key = row.look[0]!, look = oldToLook(n, lookSpecOf(key), row.factor);
      const wrong = shownField({ ...row, factor: row.factor! / 10 }, { type: "x", props: {} } as never, { [row.role]: { [key]: look } } as never) as { stored?: unknown } | undefined;
      expect(wrong?.stored, `${row.control} ${n}, a tenth of the factor`).not.toBe(n);
    }
  });

  describe("saved in the editor, read back and drawn", () => {
    const WAIT = "part-button/animation/extra-wait-before-it-starts", ORIGIN = "https://lg-p05-moved-in.invalid";
    let h: Check7Harness, editor: Awaited<ReturnType<typeof adminBrowser>>, browser: Browser, desk: string, quote: unknown;
    beforeAll(async () => {
      if (!existsSync(chromium.executablePath())) throw new Error("no Chromium: this test draws, it is never skipped");
      h = await setup();
      const fixture = JSON.parse(readFileSync(join(API, "test/fixtures/dyn-look-p05-allparts.json"), "utf8")) as Fixture;
      const ids = await loadFixture(async (method, path, body) => {
        const { ctx, promises } = ctxCapture();
        Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
        const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, h.env, ctx);
        await settle(promises);
        return { status: res.status, text: await res.text() };
      }, fixture, id => markOlderEngine(h.db, id));
      desk = ids.sections["part-text"]!;
      quote = (h.db.prepare("SELECT quote_id FROM leadgen_funnels WHERE public_id=?").get(ids.funnel) as Obj).quote_id;
      editor = await adminBrowser({ environment: h.env } as unknown as CatalogueDb);
      await editor.page.setViewportSize({ width: 1280, height: 1000 });
      browser = await chromium.launch();
    }, TIMEOUT);
    afterAll(async () => { await editor?.close(); await browser?.close(); await teardown(); }, TIMEOUT);

    const store = (part: Obj, id: string) => h.db.prepare("UPDATE leadgen_sections SET content_json=?, headline_text='Sample headline', design_overrides_json=NULL, dyn_json=NULL WHERE public_id=?")
      .run(JSON.stringify({ components: [part] }), id);
    const saved = (id: string) => h.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(id) as Check7Harness["section"];
    const button = (delay: number): Obj => ({ ...makePart("part-button", 951), props: { dyn: { motion: { enter: "fade_up", start: "delay", delay_s: delay } } } });
    /** What the Extra wait field shows; `to` types another number and saves. */
    async function field(to?: number): Promise<string> {
      const { page } = editor;
      for (let tries = 0; ; tries++) try { await page.waitForTimeout(tries * 500); await editor.visit(`/sections/${desk}/edit?quote_id=${quote}`); break; } catch (e) { if (tries === 4) throw e; }
      await page.locator('[data-outline-path="components[0]"] > div > [data-outline-row="part"]').first().evaluate((el: { click(): void }) => el.click());
      await page.waitForTimeout(300);
      const was = await page.evaluate(`((id, to) => {
        const input = document.querySelector('[data-insp-control="' + id + '"] input');
        if (!input) return "no field";
        const was = input.value;
        if (to !== null) { input.focus(); input.value = to; for (const e of ["input", "change", "blur"]) input.dispatchEvent(new Event(e, { bubbles: true })); }
        return was;
      })(${JSON.stringify(WAIT)}, ${JSON.stringify(to === undefined ? null : String(to))})`) as string;
      if (to === undefined) return was;
      const from = editor.requests.length;
      await page.waitForTimeout(150);
      await page.locator("#lg-section-save").evaluate((el: { click(): void }) => el.click());
      for (let i = 0; i < 40 && !editor.requests.slice(from).some(q => q.method !== "GET" && q.path.includes(`/sections/${desk}`)); i++) await page.waitForTimeout(100);
      const save = editor.requests.slice(from).find(q => q.method !== "GET" && q.path.includes(`/sections/${desk}`));
      expect(save?.status, String(save?.reply).slice(0, 300)).toBe(200);
      return was;
    }
    /** The screen in one place on a clock the test turns: every animation, what it moves and how, and the moment it starts. */
    async function motion(part: Obj, place: Place): Promise<string[]> {
      const id = String(h.section.public_id);
      store(part, id);
      const section = saved(id), own = h.input.sections.find(s => s.section.public_id === id) ?? h.input.sections[0]!;
      const input = { ...h.input, sections: [{ ...own, section: { ...own.section, ...section }, position: 0 }], popups: [] } as unknown as Check7Harness["input"];
      const canvasShell = studioCanvasFrameSrcdoc(JSON.parse(String(section.content_json)), h.today.design(h.variant.funnel_design_id as string | null),
        { headline_text: section.headline_text as string, subheadline_text: section.subheadline_text as string });
      const stage: Check7Harness = { ...h, section, sections: [section], input, canvasShell, everyPart: undefined };
      stage.everyPart = stage;
      const html = await drawPlace(stage, place, h.record), page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      try {
        await page.route("**/*", route => {
          const url = new URL(route.request().url());
          if (url.href === ORIGIN + "/") return route.fulfill({ contentType: "text/html", body: html });
          const js = url.origin === ORIGIN && url.pathname.startsWith(DYN_PATH) ? runtimeScript(url.pathname + url.search) : undefined;
          return js === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: js });
        });
        await page.clock.install({ time: new Date("2026-12-14T12:00:00Z") });
        await page.clock.pauseAt(new Date("2026-12-14T12:00:01Z"));
        await page.goto(ORIGIN + "/", { waitUntil: "load" });
        const seen = new Map<string, number>();
        for (let ms = 0; ms <= 1_500; ms += 20) {
          for (const a of await page.evaluate(`document.getAnimations().map(a => { const t = a.effect.getTiming(), el = a.effect.target;
            return JSON.stringify([el.tagName, el.className.split(" ")[0], a.effect.pseudoElement, a.animationName, t.delay, t.duration, t.easing, a.effect.getKeyframes()]); })`) as string[]) if (!seen.has(a)) seen.set(a, ms);
          await page.clock.runFor(20);
        }
        return [...seen].map(([a, ms]) => `${ms} ms ${a}`).sort();
      } finally { await page.close(); }
    }

    it("a stored 0.4 s is shown as 0.4; 0.7 typed and saved is one look of 700 ms, shown as 0.7, and starts when the old 0.7 s did", async () => {
      store(button(0.4), desk);
      expect(await field(0.7)).toBe("0.4");
      const part = (JSON.parse(String(saved(desk).content_json)) as { components: Obj[] }).components[0]!;
      expect(part.look?.button?.["motion.in.delay_ms"] ?? effectiveLook("button", { node: part } as never)["motion.in.delay_ms" as never]).toBe(700);
      expect(part.props?.dyn?.motion?.delay_s, "the old field").toBeUndefined();
      expect(part.look, "a look is stored").toBeDefined();
      expect(await field()).toBe("0.7");
      for (const place of PLACES) {
        const old = await motion(button(0.7), place), look = await motion(part, place);
        expect(look, place).toEqual(old);
        const wrong = structuredClone(part);
        wrong.look.button["motion.in.delay_ms"] = 70; // the number a factor of 100 gives
        if (place === "page" || place === "play") { // the canvas and Preview stand still
          expect(old.some(a => a.includes("lg-dyn-enter")), `${place} plays the entrance`).toBe(true);
          expect(await motion(wrong, place), `planted wrong factor, ${place}`).not.toEqual(old);
        }
      }
    }, TIMEOUT);
  });
});
