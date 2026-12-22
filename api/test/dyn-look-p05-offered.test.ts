// P05 W10 · ST-184 (PLAN-P05 §5.1 W10; REQUESTS lines 356, 874, 1488): on a part, the look panel offers exactly the
// options that part's old control has. Not fewer because its map row holds fewer, and never another part's.
//
// The panel gets its model from POST looks/plan, which names the part; that reply is what is read here. The expected
// options are the old controls' own, from the editor's catalogue, never from the map files. A control whose row is not
// mapped yet has no chips to compare: it is printed, and at P05's final gate (P05_FINAL=1) none may be left.
import { beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import type { LookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { adminCall } from "./helpers/dyn-look-b3";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

/** The option controls of PLAN-P05 W11 to W16 that sit on a part (the funnel's defaults have no part to ask for). */
const CONTROLS = `
  part-choice/style/look part-multi-select/style/look part-picture-answers/style/look part-picture-answers/style/label-style
  part-yes-no/style/look part-yes-no/style/yes-button/look part-yes-no/style/no-button/look part-car/style/look
  part-address/style/look part-amount/style/look part-contact/style/look part-create-account/style/field-look
  part-create-account/style/labels part-email/style/look part-free-text/style/look part-name/style/look part-number/style/look
  part-number/style/live-line-look part-phone/style/look part-zip/style/look part-dropdown/style/look part-slider/style/look
  part-slider/style/value-shown part-button/style/look part-popup/style/button-look part-exit-offer/style/decline-as
  part-addon-offer/style/skip-as part-foldout/style/look part-slides/style/move-between-slides-with part-story/style/look
  part-story/style/shows-progress-with part-iconlist/style/look part-trust/style/badges-look part-question-group/style/look
  part-table/style/look part-divider/style/line part-popup/style/close-button part-answer-toast/style/look
  part-highlight/style/look part-loading-steps/style/look part-ring-loader/style/look part-scale/style/marker
  part-rating/style/look part-reviews/style/more-style/star-style part-timer/style/digits-look part-plan-stages/style/tabs-look
  part-in-page-progress/style/look part-beforeafter/style/look part-scratch/style/cover-pattern part-get-app/style/badge-look
  part-addon-offer/style/price-lines-look part-plan-cards/style/price-look part-plan-cards/style/badge-look
  part-plan-cards/style/ribbon-look part-legal/style/links part-cycle/style/lines part-subheadline/style/look
  part-trust/style/logos part-checkout/style/summary-look part-checkout/style/card-fields part-cycle/animation/lines
  part-scale/animation/marker part-beforeafter/animation/handle-hint part-in-page-progress/animation/current-step
  part-slider/animation/while-dragging part-trust/animation/logos part-exit-offer/animation/new-price
`.trim().split(/\s+/);

type Control = { id: string; tab: string; options?: { label: string }[] };
const catalogue = new Map<string, Control>();
(function walk(v: unknown): void {
  if (!v || typeof v !== "object") return;
  const o = v as Partial<Control>;
  if (typeof o.id === "string" && typeof o.tab === "string" && o.id.includes("/")) catalogue.set(o.id, o as Control);
  Object.values(v).forEach(walk);
})(CATALOGUE);
const labels = (control: string) => (catalogue.get(control)?.options ?? []).map(o => o.label);
const entryOf = (control: string) => control.split("/")[0]!;
const rowOf = (control: string) => MAP_ROWS.find(r => r.control === control)!;
const mapped = CONTROLS.filter(c => rowOf(c).kind === "look");

const chips = (model: LookPanelRole) => model.tabs.flatMap(t => t.presets);
const variants = (model: LookPanelRole) => model.tabs.flatMap(t => t.keys).filter(k => k.key === "place.variant")
  .flatMap(k => k.control.kind === "select" ? k.control.options.map(String) : []);

/** What is wrong with the panel's offer for one control on its own part. */
function faults(control: string, model: LookPanelRole): string[] {
  const row = chips(model).find(p => p.control === control);
  const offered = row?.options.map(o => o.label) ?? [], out: string[] = [];
  // CRB-006: an option that turns the part into another type is a setting in the Content tab, not a Style chip.
  const content = new Set([...catalogue.values()].filter(c => c.tab === "Content" && entryOf(c.id) === entryOf(control)).flatMap(c => labels(c.id)));
  for (const label of labels(control)) if (!offered.includes(label) && !content.has(label)) out.push(`not offered: ${label}`);
  for (const label of offered) if (!labels(control).includes(label)) out.push(`not the control's: ${label}`);
  if (new Set(offered).size !== offered.length) out.push("offered twice");
  return out;
}
/** Chips and variant values that belong to another part. */
function strangers(entry: string, model: LookPanelRole): string[] {
  const own = chips(model).filter(p => entryOf(p.control) === entry);
  const values = new Set(own.flatMap(p => p.options.map(o => String(o.values["place.variant"]))));
  return [...chips(model).filter(p => entryOf(p.control) !== entry).map(p => p.control),
    ...variants(model).filter(v => !values.has(v)).map(v => `place.variant ${v}`)];
}

describe.skipIf(!hasSqlite)("ST-184: the panel offers each part its old control's options", () => {
  let model: (entry: string, role: string) => Promise<LookPanelRole>;
  beforeAll(() => {
    const db = seed(), environment = { ...env(db), CACHE: makeKvStub().kv };
    model = async (entry, role) => {
      const node = makePart(entry, 1);
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [node] }), SEC.a);
      const { status, text } = await adminCall(environment, "POST", "/looks/plan",
        { scope: "part", targetId: SEC.a, part: { partType: node.type, partIndex: 0 }, role });
      expect(status, text.slice(0, 300)).toBe(200);
      return JSON.parse(text).model;
    };
    return () => db.close();
  });

  it("every control of the design has its options in the catalogue", () => {
    expect(CONTROLS.filter(c => labels(c).length < 2)).toEqual([]);
    expect(new Set(CONTROLS).size).toBe(CONTROLS.length);
  });

  it.each(mapped)("%s: exactly its own options", async control => {
    expect(faults(control, await model(entryOf(control), rowOf(control).role))).toEqual([]);
  });

  it("no part is offered another part's options", async () => {
    const wrong: Record<string, string[]> = {};
    const places = new Set(CONTROLS.filter(c => Object.hasOwn(ADD_PART_TYPES, entryOf(c)) && rowOf(c).role).map(c => `${entryOf(c)} ${rowOf(c).role}`));
    for (const place of places) {
      const [entry, role] = place.split(" ") as [string, string], found = strangers(entry, await model(entry, role));
      if (found.length) wrong[place] = found;
    }
    expect(wrong).toEqual({});
  });

  it("controls still waiting for their row are named, and none waits at the final gate", () => {
    const waiting = CONTROLS.filter(c => !mapped.includes(c));
    console.log(`offered_json ${JSON.stringify({ controls: CONTROLS.length, mapped: mapped.length, waiting })}`);
    if (process.env.P05_FINAL === "1") expect(waiting).toEqual([]);
  });

  it("planted: an option dropped, added or taken from another part is caught", () => {
    const control = "part-button/style/look", option = (label: string, value: string) => ({ label, values: { "place.variant": value } });
    const panel = (options: ReturnType<typeof option>[], more: string[] = [], other: string[] = []) => ({ role: "button", label: "", states: [], tabs: [{
      group: "place", label: "", presets: [{ control, label: "Look", options }, ...other.map(c => ({ control: c, label: "Look", options: [] }))],
      keys: [{ key: "place.variant", label: "", control: { kind: "select", options: [...options.map(o => o.values["place.variant"]), ...more] } }],
    }] }) as unknown as LookPanelRole;
    const all = [option("Filled", "a"), option("Outline", "b"), option("Soft", "c"), option("Text link", "d")];
    expect(faults(control, panel(all))).toEqual([]);
    expect(faults(control, panel(all.slice(1)))).toEqual(["not offered: Filled"]);
    expect(faults(control, panel([...all, option("Dial", "e")]))).toEqual(["not the control's: Dial"]);
    expect(strangers("part-button", panel(all))).toEqual([]);
    expect(strangers("part-button", panel(all, ["pills"], ["part-choice/style/look"]))).toEqual(["part-choice/style/look", "place.variant pills"]);
  });
});
