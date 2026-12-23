// P05 W10 · ST-184, ST-174 (PLAN-P05 §5.1 W10): in the real editor, each chip of a part's option control is tapped and
// saved; after a reload it is the one chip that shows as picked, and the part draws in the four places what the old
// option drew. The old side is the same part with the old option stored, drawn by the base code (drawAtBase).
//
// A control whose row is not mapped has no chips; dyn-look-p05-offered.test.ts counts those. The old side of a control
// that writes more than one field comes from W01b's capture (P05_STATE, dyn-look-p05-draw.ts); no capture is a failure.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { PLACES } from "./helpers/dyn-look-check7-pages";
import { NO_BASE, baseOrNull } from "./helpers/dyn-look-ci";
import { OPTION_CONTROLS, closePages, differences, measureDocs, part as plain, put, valuesOf, withScripts, type Drawing } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { drawAtBase, drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const rowOf = (control: string) => MAP_ROWS.find(r => r.control === control)!;
const entryOf = (control: string) => control.split("/")[0]!;
/** ST-174: the two chips of the night of 2026-12-22 (s0-night-rulings-2026-12-22.md: "round_pop / caps_spaced = chips"). */
const NIGHT = [["part-picture-answers/style/picture-shape", "Round, rising above"], ["part-button/style/letters", "CAPITALS, spaced"]] as const;
const MAPPED = OPTION_CONTROLS.filter(c => rowOf(c).kind === "look" && rowOf(c).look_kind === "preset");
const TIMEOUT = 900_000;
/** The old side is drawn by the BASE commit, which GitHub does not have. The gate and the lanes do. */
const BASE = baseOrNull(), t = (title: string) => BASE ? title : `${title} — ${NO_BASE}`;

describe.skipIf(!hasSqlite)("a chip does what the old option did", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(async () => { await editor?.stop(); await closePages(); });

  const content = (entry: string) => JSON.parse((editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
    .get(editor.ids.sections[entry]!) as Obj).content_json) as { components: Obj[] };
  const store = (entry: string, json: string) => editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(json, editor.ids.sections[entry]!);
  const PANEL = '[data-studio-module="different-here"]';
  const press = (selector: string) => editor.page.locator(selector).first().evaluate(el => (el as unknown as { click(): void }).click());
  /** The part's look panel, on one element kind. */
  async function panel(entry: string, role: string) {
    const { page } = editor;
    await editor.open(entry, 1280);
    await editor.tab("Style"); // the look panel stands on the picked part's Style tab
    const ready = () => page.locator(`${PANEL} [data-here-role]:enabled`).first().waitFor();
    await ready();
    if (await page.locator(`${PANEL} [data-here-role]`).inputValue() !== role) {
      await page.locator(`${PANEL} [data-here-role]`).selectOption(role);
      await ready();
    }
    await page.locator(`${PANEL} [data-look-tab]`).first().waitFor();
  }
  const chipsOf = (control: string) => editor.page.locator(`${PANEL} [data-look-preset="${control}"] [data-look-chip]`)
    .evaluateAll(els => els.map(el => ({ label: el.getAttribute("data-look-chip")!, picked: el.getAttribute("aria-pressed") === "true" })));

  /** The part as stored after its chip was tapped and saved from `original`; checks that the reloaded panel shows it. */
  async function tap(control: string, role: string, label: string, original: string): Promise<Obj> {
    const entry = entryOf(control);
    store(entry, original);
    await panel(entry, role);
    await press(`${PANEL} [data-look-preset="${control}"] [data-look-chip="${label}"]`);
    await press(`${PANEL} [data-look-save]`);
    await editor.page.locator(`${PANEL} [data-look-status]`).filter({ hasText: /\w/ }).filter({ hasNotText: /^(Saving|Loading|Save before)/ }).waitFor();
    expect(await editor.page.locator(`${PANEL} [data-look-status]`).innerText(), `${label}: the save`).toMatch(/^Saved/);
    await panel(entry, role);
    expect((await chipsOf(control)).filter(c => c.picked).map(c => c.label), `${label}: picked after a reload`).toEqual([label]);
    return content(entry).components[1]!;
  }

  /** Copies of one part on one screen need their own ids. */
  const copy = (node: Obj, n: number): Obj => JSON.parse(JSON.stringify(node).replace(/_check7_1\b/g, `_check7_${n + 1}`).replace(/_allparts_/g, `_copy${n + 1}_`));
  const roots = (nodes: Obj[]) => nodes.map(n => `[data-question-id="${n.question_id}"]`);
  /** What `b` draws otherwise than `a`: a property of an element, or an element that only one of them has. */
  function changes(a: Drawing | null, b: Drawing | null): Map<string, string> {
    if (!a || !b) return new Map([["the part", a ? "not drawn with the chip" : "not drawn with the old option"]]);
    const out = differences(a, b);
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (a[k]?.length !== b[k]?.length) out.set(`number of ${k}`, `${a[k]?.length ?? 0} → ${b[k]?.length ?? 0}`);
    }
    return out;
  }

  /** Per old option, the faults of its chip; `chosen` names the chips to tap when not all. */
  async function check(control: string, chosen?: readonly string[]) {
    const row = rowOf(control), entry = entryOf(control), old = valuesOf(row);
    if (typeof old === "string") throw new Error(`${control}: ${old}`);
    // A plain part: on the fixture's own part another stored option (an exact size) can outrank the one compared here.
    // It keeps the fixture part's children: the visitor page leaves an empty card out.
    const screen = content(entry), before0 = JSON.stringify(screen), part = plain(entry, 1) as Obj;
    part.children ??= screen.components[1]!.children;
    screen.components[1] = part;
    const original = JSON.stringify(screen);
    store(entry, original);
    await panel(entry, row.role);
    const labels = (await chipsOf(control)).map(c => c.label).filter(l => !chosen || chosen.includes(l));
    expect(labels, `${control}: chips in the panel`).toEqual(chosen ?? expect.arrayContaining([expect.any(String)]));
    const before: Obj[] = [copy(part, 0)], after: Obj[] = [copy(part, 0)];
    for (const [i, label] of labels.entries()) {
      const option = old.find(v => v.option === label);
      expect(option, `${control}: "${label}" is an option of the old control`).toBeDefined();
      const node = structuredClone(part), types = row.binding.typePaths ?? {};
      for (const w of option!.writes) put(node, w.path === row.binding.path ? types[node.type] ?? w.path : w.path, w.value);
      before.push(copy(node, i + 1));
      after.push(copy(await tap(control, row.role, label, original), i + 1));
    }
    store(entry, before0);
    const was: Record<string, (Drawing | null)[]> = {}, is: typeof was = {};
    // A screen has one Continue button, so buttons are drawn one to a screen.
    for (const group of entry === "part-button" ? before.map((_, n) => [n]) : [before.map((_, n) => n)]) {
      const [olds, news] = [before, after].map(nodes => group.map(n => nodes[n]!)) as [Obj[], Obj[]];
      const now = await drawFourPlaces(lookFixture({ parts: news }), 390), base: Record<string, string> = {};
      for (const place of PLACES) base[place] = withScripts(await drawAtBase(lookFixture({ parts: olds }), place, 390), now[place]);
      for (const [where, drawn] of Object.entries(await measureDocs(roots(olds), base))) (was[where] ??= []).push(...drawn);
      for (const [where, drawn] of Object.entries(await measureDocs(roots(news), now))) (is[where] ??= []).push(...drawn);
    }
    const faults: string[] = [], effect = new Set<string>();
    for (const where of Object.keys(was)) {
      const noise = changes(was[where]![0]!, is[where]![0]!);
      labels.forEach((label, i) => {
        if (changes(was[where]![0]!, was[where]![i + 1]!).size) effect.add(label);
        for (const [what, how] of changes(was[where]![i + 1]!, is[where]![i + 1]!)) {
          // The base's Preview and Play missed a few options that its visitor page drew. The visitor page decides.
          const onPage = `page ${where.split(" ")[1]}`, element = what.slice(what.indexOf(" on ") + 4, what.lastIndexOf("#"));
          const page = was[onPage]![i + 1], drawn = is[where]![i + 1];
          if (page?.[element] && page[element]!.length === drawn?.[element]?.length && !changes(page, drawn).has(what)) continue;
          if (!noise.has(what)) faults.push(`${label}: ${what} (${how}) [${where}]`);
        }
      });
    }
    // The part may start on one of the options; every other one must show in the drawing, or the comparison proves nothing.
    expect(effect.size, `${control}: old options that change the drawing`).toBeGreaterThanOrEqual(Math.max(1, labels.length - 1));
    return { labels, faults, was, is };
  }

  it.skipIf(!BASE).each(MAPPED)(t("%s: each chip is saved, is picked after a reload and draws the old option"), async control => {
    const { faults } = await check(control);
    expect(faults.slice(0, 20), `${faults.length} differences`).toEqual([]);
  }, TIMEOUT);

  // HELD, REQUESTS.csv line 1831: P02 sends the two rows (U045, U296). Each case switches on when its row is mapped;
  // P05_RUN_HELD=1 and P05_FINAL=1 run both.
  const on = (control: string) => process.env.P05_RUN_HELD === "1" || process.env.P05_FINAL === "1" || rowOf(control).kind !== "";
  for (const [control, label] of NIGHT) it.skipIf(!on(control))(`${on(control) ? "" : "HELD line 1831 · "}ST-174 · ${control} has the chip "${label}", and it draws the old option`, async () => {
    const row = rowOf(control);
    expect([row.kind, row.look_kind], "the row is a chip row").toEqual(["look", "preset"]);
    expect((await check(control, [label])).faults.slice(0, 20)).toEqual([]);
  }, TIMEOUT);

  it.skipIf(!BASE)(t("a row that already draws as its old control is quiet; planted: a chip that draws another option is seen"), async () => {
    const { labels, faults, was, is } = await check("part-headline/style/size");
    expect(faults).toEqual([]);
    for (const [i, label] of labels.entries()) {
      const other = (i + 1) % labels.length;
      expect(changes(was["page 390"]![other + 1]!, is["page 390"]![i + 1]!).size, `${label} against ${labels[other]}`).toBeGreaterThan(0);
    }
  }, TIMEOUT);
});
