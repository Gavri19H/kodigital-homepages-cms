// CR-S2-41/V. Keep the choice fixtures independent of the row and the inspector's paths.
import { runInNewContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { bindingEvidence } from "../scripts/dyn-look/binding-evidence";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode as Node } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { MAP_ROWS, rowsFor, rowsForKey } from "../src/public/leadgen/look/map/index";
import { effectiveLook, oldFieldOf } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookSaveRequests, planLookSave, type LookSavePlan } from "../src/public/leadgen/look/save";
import { validateLook } from "../src/public/leadgen/look/shape";
import { partLookEdits, partLookRows, partReadBack, partWithoutEchoes, shownField, writePartEdits } from "../src/public/leadgen/look/write-through";
import { miniDocument } from "./helpers/mini-dom";

let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);

const role = "answer_card", key = "place.variant", entry = "part-choice", control = entry + "/style/look";
const row = rowsFor(entry).find(r => r.control === control)!;
const style = "props.dyn.answer_style.look", choice = "props.dyn.choice_look.look";
const side = "props.dyn.choice_look.circle_side";
const buttons = { option: "Buttons", stored: null, path: undefined, value: "buttons" };
const list = { option: "List with circles", stored: "list_circles", path: choice, value: "list" };
const cards = { option: "Tall cards", stored: "tall_cards", path: style, value: "cards" };
const options = [cards, list,
  { option: "Picture on the right", stored: "picture_right", path: choice, value: "picture_right" },
  { option: "Pills", stored: "pills", path: choice, value: "pills" }];
const layouts = [buttons, ...options];
type Layout = typeof layouts[number];
const looks = (layout: Layout) => ({ [role]: { [key]: layout.value } });
const content = (node: Node) => ({ components: [node] });
function legacy(layout: Layout, right = false): Node {
  return { type: "ButtonAnswerGroup", question_id: "q", internal_field: "choice", answer_type: "enum",
    choices: ["a", "b"].map(value => ({ value, label: value, analytics_id: value })),
    props: { label: "Choose", dyn: {
      answer_style: { fit: "cover", ...(layout === cards && { look: "tall_cards" }) },
      choice_look: { phone_cols: 2, ...(layout.path === choice && { look: layout.stored }), ...(right && { circle_side: "right" }) },
    } } };
}
const saved = (layout: Layout, right = false): Node => ({ ...legacy(buttons, right), look: looks(layout) });
const rows = partLookRows(legacy(buttons));
const draw = (node: Node) => studioCanvasDocument(content(node), getFunnelDesign(null), undefined, { engine: { marker: true, framePacks: 0 } });

// Studio owns swapType. Mount the real panel once and reopen a fresh copy before every click.
function studio() {
  const view = { public_id: "example", section_name: "Example", status: "draft", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: content(legacy(buttons)) };
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries: [entry] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { live: false, sectionPublicId: view.public_id, quoteId: null });
  } finally { spy.mockRestore(); }
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${JSON.stringify(view)}</script></body></html>`);
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(stop).toBeGreaterThan(0);
  const api = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) + `
    return { select: selectComponent, nodes: state.content.components,
      collect: function () { return inspectorApi.collect(selectedNode()).record; } }; }());`, {
    document, window: { location: { search: "?inspector=2" }, addEventListener() {} },
    URL, URLSearchParams, setTimeout() {}, clearTimeout() {}, fetch: () => new Promise(() => {}),
  }) as { select(id: string): void; nodes: Node[]; collect(): Node };
  return (node: Node, from: string, to: string) => {
    api.nodes[0] = structuredClone(node);
    api.select(node.question_id);
    const field = document.querySelector(`[data-insp-control="${control}"]`)!;
    expect(field.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe(from);
    field.querySelector(`[data-insp-option="${to}"]`)!.click();
    return structuredClone(api.collect());
  };
}

it("distinguishes five catalogue writers and keeps the Icon cards type change outside the four stored options", () => {
  const sites: Record<string, string[]> = {
    "part-choice": [style, choice], "part-picture-answers": [style, choice],
    "part-multi-select": [choice, "props.dyn.multi_style.buttons", "design_overrides.columns"],
    "part-car": ["props.dyn.choice_look.car_look"], "part-yes-no": [choice],
  };
  const inventory = MAP_ROWS.filter(r => /^part-(choice|picture-answers|multi-select|car|yes-no)\/style\/look$/.test(r.control));
  expect(inventory.map(r => r.entry).sort()).toEqual(Object.keys(sites).sort());
  for (const site of inventory) {
    const proof = bindingEvidence(site)!;
    expect(proof.paths, site.entry).toEqual(sites[site.entry]);
    if (site.entry === entry || site.entry === "part-picture-answers")
      expect(proof.binding).toMatchObject({ widget: "r6-p01", config: { use: site.entry === entry ? "choice-look" : "picture-look" } });
  }
  expect(rowsForKey(role, key).filter(r => r.entry === entry)).toEqual([row]);
  expect(row).toMatchObject({ kind: "look", look_kind: "preset", role, look: [key], owner: "S4", desktop: false, why: "" });
  expect(row.binding).toStrictEqual({ kind: "widget", owner: "part", path: "", owns: [style, choice],
    valueMap: options.map(({ option, stored, path }) => ({ option, stored, path })) });
  expect(row.options).toStrictEqual(Object.fromEntries(options.map(o => [o.stored, looks(o)[role]])));
  expect(i5.strictProblems(row)).toEqual([]);
  const pick = studio(), start = legacy(buttons);
  for (const target of layouts) {
    const draft = content(pick(start, buttons.option, target.option));
    expect(draft).toStrictEqual(content(legacy(target)));
    const edits = partLookEdits(content(start), draft, MAP_ROWS, true);
    expect(writePartEdits(draft, edits)).toStrictEqual(content(target === buttons ? start : saved(target)));
  }
  const icons = pick(start, buttons.option, "Icon cards");
  expect(icons).toStrictEqual({ ...start, type: "IconCardAnswerGrid", choices: start.choices!.map(c => ({ ...c, icon: "★" })) });
  const edits = partLookEdits(content(start), content(icons), MAP_ROWS, true);
  expect(edits).toEqual([]);
  expect(writePartEdits(content(icons), edits)).toStrictEqual(content(icons));
  const offered = { [role]: { [key]: "icon_cards" } };
  expect(validateLook(offered, "part")).toEqual([]);
  expect(shownField(row, start, offered)).toBeUndefined();
  expect(oldFieldOf(row, icons)).toBeUndefined();
}, 30_000);

function plan(node: Node, layout: Layout) {
  const base = { scope: "part" as const, targetId: "section", rows, current: { section: { content_json: content(node) }, nodePath: [0] } };
  return planLookSave(layout.stored === null ? { ...base, role, changes: looks(buttons)[role] }
    : { ...base, control: { id: control, value: layout.stored } });
}
function checkBody(save: LookSavePlan, expected: Node) {
  const requests = lookSaveRequests(save);
  expect(requests.map(r => r.body)).toStrictEqual([{ content_json: content(expected) }]);
  return (requests[0]!.body as { content_json: ReturnType<typeof content> }).content_json;
}

it("round-trips five layouts and every Studio transition from both legacy and explicit storage", () => {
  const pick = studio();
  const oldDocuments = new Set<string>();
  for (const initial of layouts) {
    const right = initial === list, old = legacy(initial, right), explicit = saved(initial, right);
    const { path, stored } = initial, look = looks(initial)[role];
    expect(oldFieldOf(row, old)).toStrictEqual(stored ? { stored, look } : undefined);
    expect(effectiveLook(role, { rows, old: { part: { node: old } } })).toEqual(stored ? look : {});
    // An explicit list control save removes just its look leaf. Studio owns circle_side.
    const save = plan(old, initial);
    expect(save.clear.map(c => c.path)).toEqual(path ? [path] : []);
    const written = checkBody(save, explicit), node = written.components[0]!;
    expect(effectiveLook(role, { rows, node: node.look, old: { part: { node } } })).toEqual(look);
    expect(shownField(row, node, node.look)).toStrictEqual(stored ? { path, stored, look } : undefined);
    const shown = { ...old, look: node.look };
    expect(markupRecord(node, node.look, rows)).toStrictEqual(shown);
    oldDocuments.add(draw(old));
    expect(draw(node) === draw(old), initial.option).toBe(true);
    expect(node).toStrictEqual(explicit);
    for (const before of [content(old), written]) {
      const mapped = before === written;
      const view = partReadBack(before) as typeof before;
      expect(view).toStrictEqual(content(mapped ? shown : old));
      expect(partWithoutEchoes(before, view)).toStrictEqual(before);
      for (const next of layouts) {
        const same = next === initial, keepSide = same && right;
        const draft = content(pick(view.components[0]!, initial.option, next.option));
        const label = initial.option + " → " + next.option;
        expect(draft, label).toStrictEqual(content({ ...legacy(next, keepSide), ...(mapped && { look: node.look }) }));
        const edits = partLookEdits(before, draft, MAP_ROWS, true);
        // Buttons removes an old field directly, or resets the shown value of a mapped field.
        expect(edits, label).toEqual(same || (!mapped && next === buttons) ? [] : [{ row, value: next.stored, nodePath: [0] }]);
        const result = writePartEdits(partWithoutEchoes(before, draft), edits);
        expect(result, label).toStrictEqual(same ? before : content(next === buttons ? legacy(buttons) : saved(next)));
        const reopened = partReadBack(result);
        expect(reopened, label).toStrictEqual(same ? view : content({
          ...legacy(next), ...(next !== buttons && { look: looks(next) }),
        }));
        expect(partLookEdits(result, reopened, MAP_ROWS, true), label).toEqual([]);
      }
    }
  }
  expect(oldDocuments.size).toBe(5);
}, 120_000);

it("rejects a misrouted option, an extra owned leaf and a save missing a required clear", () => {
  const { binding } = row;
  const valueMap = binding.valueMap.map(e => e.stored === cards.stored ? { ...e, path: choice } : e);
  const reject = (patch: Partial<typeof binding>, detail: string) =>
    expect(i5.strictProblems({ ...row, binding: { ...binding, ...patch } })).toContainEqual({
      check: "write-through", control, detail: expect.stringContaining(detail),
    });
  reject({ valueMap }, choice + " — unsupported option path for Tall cards");
  reject({ owns: [style, side, choice] }, side + " — unsupported inspector path");
  // Plant a competing leaf. Dropping just its clear must fail the same body check as a normal save.
  const stale = legacy(cards);
  stale.props!.dyn = { answer_style: { fit: "cover", look: "tall_cards" }, choice_look: { phone_cols: 2, look: "pills" } };
  const save = plan(stale, cards);
  expect(save.clear.map(c => c.path).sort()).toEqual([style, choice].sort());
  checkBody(save, saved(cards));
  const lost = { ...save, clear: save.clear.filter(c => c.path !== choice) };
  expect(lookSaveRequests(lost)[0]!.body).toHaveProperty(`content_json.components.0.${choice}`, "pills");
  expect(() => checkBody(lost, saved(cards))).toThrow(expect.objectContaining({ name: "AssertionError" }));
});
