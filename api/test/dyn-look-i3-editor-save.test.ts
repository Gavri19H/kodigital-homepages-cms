// R-a (state/S2/spec-fix1.md; CONTRACT §6 rule 2 "Each value is stored once." ... "Parity = every row present and,
// for `look` rows, writing through the mapping."; draw-api §3: part > funnel's own > saved theme). Owner: "the
// sections are, in the CMS logic, a designless card, and the theme define the design language".
// Class: every look row of the G1 map files (all of part-choice, part-headline, theme-progress; of theme-frame,
// screen-settings, part-defaults those whose role is in shape.v1.json g1_roles) × the level that stores a new look key
// for the row's role and key (none, the saved theme's looks, the funnel's own theme_json.looks beside theme_id, the
// part's node.look — parts only) × 390 / 1280. Rows inside the progress row are drawn on check 7's frames (X34:
// the classic bar in all four places, plus active-step colour on the named steps in preview and canvas, which draw
// them on the server, the edited screen a step before the others so an upcoming label is drawn). On the fixture's
// newer-engine funnel (check-7 harness), per row ×
// level: that level gets B, then the control is applied the way the editor applies it (binder collect or a Studio
// widget click and collect, then the Studio's PATCH /sections/:id, or for a frame row the studio record's PUT
// /funnels/:id/frame, through the admin router; look/save.ts is never called), the page, preview, canvas and Play
// are drawn again and measured in Chromium (check 7's table), and the stored records are read back. The role's
// elements must show A in all places at its width (a phone-only save leaves desktop unchanged), and A is
// held in ONE place at the control's scope, the new key whenever another level
// stores that role and key. Titles `<control> <level> <width>`.
// describe("planted"): (i) an old-field-only save while the funnel stores the key, (ii) a sheet where the funnel's
// value outranks the part's, (iii) a save leaving the old field beside the new key: each must be reported red, and the
// clean save beside it green. No Chromium → every test is skipped (the gate counts a skip as not passed).
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { VIEWPORTS, WIDTHS, type Width } from "../scripts/dyn-look/check7";
import type { ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { LOOK_SHAPE, declareElements } from "../src/public/leadgen/look/index";
import type { MapRow } from "../src/public/leadgen/look/map/index";
import { teardown, type Progress } from "./helpers/dyn-look-check7-pages";
import {
  LEVELS, PLACES, Records, call, candidates, classRows, countIn, drawAll, drawsSaved, measure,
  drawingsFor, newKeyWrite, oldFieldWrite, outrankingSheet, plant, savePart, setup, storedOnce,
  validateLook,
  type Check7Harness, type EditorBinding, type Level, type Place, type Target, type Values,
} from "./helpers/dyn-look-editor-save";

import { bindingFor, choices, checkBand, checkAlignment, checkUpcoming, checkCount, checkPageMotion, countingTitle, defaults, saveMapped, themeRecord } from "./helpers/dyn-look-i3-controls";

const TIMEOUT = 600_000;
const hasBrowser = existsSync(chromium.executablePath());
const test = hasBrowser ? it : it.skip;
const ROWS = classRows();
if (!hasBrowser) console.log("i3-editor-save skipped: no Chromium for Playwright on this machine (npx playwright install chromium)");
console.log(`i3es_rows=${ROWS.length} (part ${ROWS.filter(r => r.binding.owner === "part").length}, frame ${ROWS.filter(r => r.binding.owner !== "part").length})`);
for (const r of ROWS) console.log(`i3es_row ${r.entry}.json | ${r.control} | ${r.role} | ${r.look.join(", ")}`);

interface Plan { row: MapRow; binding: EditorBinding; values: Values; target: Target }
interface Context { h: Check7Harness; records: Records; pages: Record<Width, Page>; plans: Map<string, Plan | string> }

let browser: Promise<Browser> | undefined;
let context: Promise<Context> | undefined;
function contextOf(): Promise<Context> {
  return context ??= (async () => {
    const h = await setup();
    const records = new Records(h);
    const pages = {} as Record<Width, Page>;
    for (const width of WIDTHS) {
      pages[width] = await (await (browser ??= chromium.launch())).newPage({ viewport: VIEWPORTS[width] });
      // No network: every request the documents make is answered 404.
      await pages[width].route("**/*", route => route.fulfill({ status: 404, body: "" }));
    }
    // Theme colour roles whose colours differ on this funnel (shape order), for colour values A and B.
    const tokens = (JSON.parse((await call(h, "GET", `/funnels/${encodeURIComponent(String(h.funnel.public_id))}/theme`)).text) as
      { effective_tokens?: Record<string, string> }).effective_tokens ?? {};
    const seen = new Set<string>();
    const colours = LOOK_SHAPE.colour_roles.filter(r => {
      const c = String(tokens[r] ?? "").toLowerCase();
      if (!c || seen.has(c)) return false;
      seen.add(c);
      return true;
    });
    // A default for the answers shows on a screen with answers; the fixture's own screen is an offer without any.
    await pages[WIDTHS[0]].setContent(h.today.page(h.input, h.record), { waitUntil: "load" });
    const withAnswers = await pages[WIDTHS[0]].evaluate(`Array.from(document.querySelectorAll(".lg-card-grid > .lg-card[data-lg-choice]"))
      .map(e => e.closest("[data-lg-section-id]")?.getAttribute("data-lg-section-id"))`) as string[];
    const answers = h.sections.find(s => withAnswers.includes(String(s.public_id)))!;
    expect(answers, "a screen with answer cards").toBeDefined();
    const themeMotion = (h.record as { dyn?: { motion?: Record<string, string> } } | null)?.dyn?.motion;
    // The part each row edits: the first part the control is offered on whose role elements the page draws (one load).
    const offered = ROWS.map(row => {
      const binding = bindingFor(row);
      if (defaults(row)) {
        const target: Target = { scope: "funnel", section: row.role === "answer_card" ? answers : h.section, path: [], type: "", qid: "" };
        return { row, binding, list: [target] };
      }
      return { row, binding, list: binding ? candidates(h, row, binding) : [] };
    });
    const asks = offered.flatMap(o => o.list.filter(t => t.scope === "part").map(t => ({ pid: String(t.section.public_id), qid: t.qid,
      selectors: declareElements(o.row.entry).filter(e => e.role === o.row.role).map(e => e.selector) })));
    const counts = await countIn(pages[WIDTHS[0]], h.today.page(h.input, h.record), asks);
    const plans = new Map<string, Plan | string>();
    let at = 0;
    for (const { row, binding, list } of offered) {
      const parts = list.filter(t => t.scope === "part");
      const drawn = [...parts.filter((_, i) => counts[at + i]! > 0), ...list.filter(t => t.scope !== "part")];
      at += parts.length;
      if (!binding) { plans.set(row.control, `the editor has no scalar or widget binding for ${row.control}`); continue; }
      if (binding.owner !== "part" && binding.owner !== "frame" && !defaults(row)) { plans.set(row.control, `no editor save path in this test for owner "${binding.owner}" (${row.control})`); continue; }
      const values = choices(row, binding, colours, themeMotion);
      if (typeof values === "string") { plans.set(row.control, values); continue; }
      if (!drawn.length) { plans.set(row.control, `no part of the funnel offers ${row.control} and draws ${row.role} (${list.length} offered)`); continue; }
      plans.set(row.control, { row, binding, values, target: drawn[0]! });
    }
    return { h, records, pages, plans };
  })();
}

async function planOf(row: MapRow): Promise<Plan> {
  const plan = (await contextOf()).plans.get(row.control);
  if (plan === undefined || typeof plan === "string") throw new Error(plan ?? `no plan for ${row.control}`);
  return plan;
}

/** Back to the fixture's rows, then B planted at `level`. */
async function start(c: Context, plan: Plan, level: Level, progress: Progress | null = null): Promise<void> {
  c.records.remember(plan.target.section);
  c.records.reset(progress, plan.target);
  if (plan.row.look[0]?.startsWith("motion.count.")) {
    // Give the bound title two actual numbers, including for the in-turn case.
    c.h.db.prepare("UPDATE leadgen_sections SET headline_text=? WHERE id=?").run(countingTitle, plan.target.section.id);
  }
  if (level !== "none") {
    const refused = validateLook({ [plan.row.role]: plan.values.b }, level);
    if (refused.length) throw new Error(`B ${JSON.stringify(plan.values.b)} is refused at ${level}: ${JSON.stringify(refused)}`);
  }
  const why = await plant(c.h, level, plan.target, plan.row.role, plan.values.b);
  if (why) throw new Error(`planting the ${level} level: ${why}`);
}

/** The places drawn and measured at both widths: the problems per width. */
async function drawProblems(c: Context, plan: Plan, level: Level, docs: Partial<Record<Place, string>>,
  places: readonly Place[] = PLACES, before?: Partial<Record<Place, string>>, progress?: Progress | null): Promise<Record<Width, string[]>> {
  const out = {} as Record<Width, string[]>;
  const keys = Object.keys(plan.values.a.values);
  for (const width of WIDTHS) {
    out[width] = [];
    for (const place of places) {
      const prior = before ? await measure(c.pages[width], before[place]!, plan.target, plan.row, keys) : undefined;
      const measured = await measure(c.pages[width], docs[place]!, plan.target, plan.row, keys);
      const page = c.pages[width];
      const issues = keys[0]?.startsWith("motion.count.")
        ? await checkCount(page, place, measured, plan.row, plan.values, plan.target, width)
        : plan.row.control === "theme-progress/look/alignment"
        ? await checkAlignment(page, place, measured, plan.row, plan.values, level, width)
        : plan.row.control === "theme-progress/look/upcoming-steps"
        ? await checkUpcoming(page, place, measured, plan.row, plan.values, level, width, progress === "steps")
        : plan.row.role === "page" && defaults(plan.row)
        ? await checkPageMotion(page, place, measured, plan.row, plan.values, level, width)
        : plan.row.control === "part-headline/style/look"
        ? await checkBand(c.pages[width], place, measured, plan.row, plan.values, level, width)
        : drawsSaved(place, measured, plan.row, plan.values, level, width, prior);
      out[width].push(...issues);
    }
  }
  return out;
}

interface Result { draw: Record<Width, string[]>; storage: string[] }
let queue: Promise<unknown> = Promise.resolve();
const jobs = new Map<string, Promise<Result>>();
/** One row × level: B planted, the control saved as the editor saves it, four places drawn, the records read back. */
function jobOf(plan: Plan, level: Level): Promise<Result> {
  const id = `${plan.row.control} ${level}`;
  let pending = jobs.get(id);
  if (!pending) {
    jobs.set(id, pending = queue.then(async () => {
      const c = await contextOf();
      const keys = Object.keys(plan.values.a.values);
      const result: Result = { draw: { 390: [], 1280: [] }, storage: [] };
      for (const { progress, places } of drawingsFor(plan.row)) {
        await start(c, plan, level, progress);
        const before = keys.some(key => /@(phone|desktop)$/.test(key)) ? await drawAll(c.h, plan.target, places) : undefined;
        const saved = await saveMapped(c.h, plan.target, plan.row, plan.binding, plan.values.a.control);
        if (saved) throw new Error(`the editor's save of "${plan.values.a.label}": ${saved}`);
        const stored = c.records.stored(plan.target, plan.row.role);
        if (defaults(plan.row)) stored.record = themeRecord(c.h);
        if (keys[0]?.startsWith("motion.count.")) {
          // S0-0075: count_up is the switch AND the one canonical player field.
          const path = plan.row.binding.owns![0]!;
          const field = path.split(".").reduce<unknown>((obj, k) => (obj as Record<string, unknown>)?.[k], stored.record);
          const expected = keys[0] === "motion.count.in_turn" ? true : plan.values.a.control;
          if (field !== expected || stored.look[keys[0]] != null)
            result.storage.push(`${path} must hold ${expected} alone, got ${field} and look ${stored.look[keys[0]]}`);
        } else result.storage.push(...storedOnce(stored, plan.row, keys, level));
        const docs = await drawAll(c.h, plan.target, places);
        const draw = await drawProblems(c, plan, level, docs, places, before, progress);
        for (const width of WIDTHS) result.draw[width].push(...draw[width]);
      }
      return result;
    }));
    queue = pending.catch(() => undefined);
  }
  return pending;
}

afterAll(async () => {
  let notRun = 0;
  for (const [id, pending] of jobs) {
    const r = await pending.catch((e: Error) => e);
    if (r instanceof Error) { console.log(`i3es ${id} not run: ${r.message}`); notRun++; continue; }
    console.log(`i3es ${id}: 390 ${r.draw[390].length} / 1280 ${r.draw[1280].length} draw problems, ${r.storage.length} stored-once problems`);
  }
  console.log(`i3es_json ${JSON.stringify({ rows: ROWS.length, jobs: jobs.size, not_run: notRun })}`);
  for (const p of Object.values((await context?.catch(() => undefined))?.pages ?? {})) await p.close();
  await (await browser?.catch(() => undefined))?.close();
  await teardown();
}, TIMEOUT);

describe("R-a: an existing mapped control saved on a newer-engine funnel draws and is stored once", () => {
  test("the class: every row has the editor's binding, a value A and another value B, and a part that draws its role", async () => {
    const { plans } = await contextOf();
    expect(ROWS.length, "look rows of the G1 map files").toBeGreaterThan(0);
    expect([...plans.values()].filter(p => typeof p === "string")).toEqual([]);
  }, TIMEOUT);

  for (const row of ROWS) {
    // A frame row has no part level (frame roles are theme scope only).
    for (const level of LEVELS.filter(l => l !== "part" || row.binding.owner === "part")) {
      for (const width of WIDTHS) {
        test(`${row.control} ${level} ${width}`, async () => {
          const result = await jobOf(await planOf(row), level);
          const problems = [...result.draw[width], ...result.storage];
          if (problems.length) throw new Error(`${row.control} ${level} ${width}:\n${problems.join("\n")}`);
        }, TIMEOUT);
      }
    }
  }
});

// Each planted case uses the first scalar part plan (a field and a CSS sheet), and writes the part itself (no editor, no
// look/save.ts), so it stays a violation whatever the product's save path does.
describe("planted", () => {
  const first = async () => {
    const c = await contextOf();
    const plan = [...c.plans.values()].find((p): p is Plan & { binding: ScalarBinding } =>
      typeof p !== "string" && p.binding.owner === "part" && p.binding.kind === "scalar");
    if (!plan) throw new Error("no scalar part plan for the planted field and sheet");
    return { c, plan };
  };
  const stored = (c: Context, plan: Plan, level: Level) =>
    storedOnce(c.records.stored(plan.target, plan.row.role), plan.row, Object.keys(plan.values.a.values), level);

  test("(i) a save that writes only the old field while the funnel stores the key is red; the new key alone is green", async () => {
    const { c, plan } = await first();
    await start(c, plan, "funnel");
    expect(await savePart(c.h, plan.target, node => newKeyWrite(node, plan.row, plan.values.a.values))).toBeNull();
    expect(stored(c, plan, "funnel")).toEqual([]);
    await start(c, plan, "funnel");
    expect(await savePart(c.h, plan.target, node => oldFieldWrite(node, plan.binding, plan.values.a))).toBeNull();
    const red = stored(c, plan, "funnel");
    expect(red.length, red.join("\n")).toBeGreaterThan(0);
    expect(red[0]).toMatch(/is stored only in the old field .* while the funnel level stores/);
  }, TIMEOUT);

  test("(iii) a save that leaves the old field beside the new key is red", async () => {
    const { c, plan } = await first();
    await start(c, plan, "none");
    expect(await savePart(c.h, plan.target, node => newKeyWrite(node, plan.row, plan.values.a.values))).toBeNull();
    expect(stored(c, plan, "none")).toEqual([]);
    await start(c, plan, "none");
    expect(await savePart(c.h, plan.target, node =>
      newKeyWrite(oldFieldWrite(node, plan.binding, plan.values.a), plan.row, plan.values.a.values, undefined, true))).toBeNull();
    const red = stored(c, plan, "none");
    expect(red.length, red.join("\n")).toBeGreaterThan(0);
    expect(red[0]).toMatch(/is stored in 2 places at the part \(the new key .*, the old field /);
  }, TIMEOUT);

  let sheet: Promise<{ clean: Record<Width, string[]>; planted: Record<Width, string[]>; changed: boolean }> | undefined;
  for (const width of WIDTHS) {
    test(`(ii) a sheet where the funnel's own look outranks the part's value is red (page ${width}); the part's value is green`, async () => {
      const result = await (sheet ??= (async () => {
        // Release 1's scalar CSS case. Column presets now become grid markup before drawing.
        const c = await contextOf();
        const plan = await planOf(ROWS.find(row => row.control === "part-choice/style/card-colour")!);
        await start(c, plan, "funnel");
        const saved = await savePart(c.h, plan.target, node => newKeyWrite(node, plan.row, plan.values.a.values));
        if (saved) throw new Error(saved);
        const docs = await drawAll(c.h, plan.target);
        const outrank = outrankingSheet(c.h, c.records.node(plan.target), plan.row.role, plan.values.b);
        const planted = { ...docs, page: outrank(docs.page!) };
        return { clean: await drawProblems(c, plan, "funnel", docs, ["page"]),
          planted: await drawProblems(c, plan, "funnel", planted, ["page"]), changed: planted.page !== docs.page };
      })());
      expect(result.changed, "the page carries the planted sheet").toBe(true);
      expect(result.clean[width]).toEqual([]);
      expect(result.planted[width].length, "the planted sheet is reported").toBeGreaterThan(0);
      expect(result.planted[width][0]).toMatch(/the funnel's own look/);
    }, TIMEOUT);
  }
});
