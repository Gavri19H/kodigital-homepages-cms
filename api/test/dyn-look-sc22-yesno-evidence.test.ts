// CR-S2-41/M-YES-NO. Keep the candidate separate from the inspector inventory and the records it edits.
import { Script } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import { bindingCensus, censusKey, inspectorBindings } from "../scripts/dyn-look/binding-census";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import type { MapBinding, MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { shownField } from "../src/public/leadgen/look/write-through";
import { miniDocument } from "./helpers/mini-dom";

// Load the strict row probe after collection so I5 keeps its own test lane.
let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);

const entry = "part-yes-no", control = "part-yes-no/style/picked-answer-looks";
const source = "part-yes-no/content/icon-for-yes-icon-for-no";
const marker = "props.selected_marker", picked = "props.dyn.binary_look.picked", key = "state.picked.marker";
const valueMap = [
  { option: "Filled", stored: "wash", path: marker },
  { option: "Outline", stored: "outline", path: picked },
  { option: "Tick mark", stored: "mark", path: marker },
];
const candidate: MapRow = {
  entry, control, kind: "look", look_kind: "state", role: "answer_card", look: [key], desktop: false, why: "", owner: "S4",
  binding: { kind: "widget", owner: "part", path: "", owns: [marker, picked], valueMap },
  options: { wash: { [key]: "fill" }, outline: { [key]: "outline" }, mark: { [key]: "tick" } },
};
const bindings = inspectorBindings();
const { controls } = bindingCensus([], [], bindings);
const binary = controls.get(censusKey(candidate))!;

it("collects and restores the three binary markers and proves only their writer among both binary widget uses", () => {
  expect(binary.binding).toBeNull();
  expect(binary.evidence).toBe("covered");
  expect(binary.covering).toEqual([{ control: source, binding: bindings[source] }]);
  const uses: Record<string, unknown> = {};
  for (const [id, b] of Object.entries(bindings)) {
    if (b.kind !== "widget" || b.widget !== "r6-p02-3") continue;
    uses[id] = b.config?.use;
    for (const child of b.covers) {
      if (child !== control) expect(bindingEvidence({ entry: id.split("/")[0]!, control: child }), child).toBeUndefined();
    }
  }
  expect(uses).toEqual({ [source]: "yes-no", "part-tick-box/style/card-around-it": "tick-box" });

  const script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
  const html = renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries: [entry] });
  const dyn = { binary_look: { yes_fill: "soft" } };
  const choices = [
    ["Filled", { dyn, selected_marker: "wash" }, "fill"],
    ["Outline", { dyn: { binary_look: { yes_fill: "soft", picked: "outline" } } }, "outline"],
    ["Tick mark", { dyn, selected_marker: "mark" }, "tick"],
  ] as const;
  // The inherited Filled choice must restore absence, unlike explicitly stored wash.
  const inherited = ["Filled", {}, undefined] as const;
  for (const initial of [...choices, inherited]) {
    const node = { type: "TwoButtonYesNo", question_id: "q", props: structuredClone(initial[1]) };
    const document = miniDocument(html);
    const api = script.runInNewContext({ document, window: { addEventListener() {} }, selectedNode: () => node });
    api.select(node);
    const field = document.querySelector(`[data-insp-control="${control}"]`)!;
    expect(field.getAttribute("data-insp-covered-by")).toBe(source);
    const pressed = () => field.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option");
    expect(pressed()).toBe(initial[0]);
    const edits = initial === inherited ? [["Outline", { dyn: { binary_look: { picked: "outline" } } }, "outline"] as const]
      : choices.filter(c => c[0] !== initial[0]);
    for (const next of [...edits, initial]) {
      const [label, props, value] = next;
      field.querySelector(`[data-insp-option="${label}"]`)!.click();
      expect(pressed()).toBe(label);
      const { record, changed } = api.collect(node);
      expect(changed).toBe(next !== initial);
      expect(record).toEqual({ ...node, props });
      expect(record).not.toHaveProperty(value === "outline" ? marker : picked);
      const look = effectiveLook("answer_card", { rows: [candidate], old: { part: { node: record } } });
      expect(look).toEqual(value ? { [key]: value } : {});
      if (value) {
        const { path, stored } = valueMap.find(e => e.option === label)!;
        expect(shownField(candidate, { type: node.type }, { answer_card: look })).toEqual({ path, stored, look });
      }
    }
  }

  const expected: Record<string, string[]> = {
    "part-car": [marker, "props.dyn.field_appearance.marker"],
    "part-choice": [marker, "props.dyn.answer_style.picked"],
    "part-multi-select": [marker, "props.dyn.multi_style.picked_look"],
    "part-picture-answers": [marker, "props.dyn.answer_style.picked"],
    "part-yes-no": [picked, marker],
  };
  const markers = [...controls.values()].filter(c => c.control.endsWith("/picked-answer-looks"));
  expect(markers.map(c => c.entry).sort()).toEqual(Object.keys(expected).sort());
  expect(bindingProblems(candidate)).toEqual([]);
  expect(i5.strictProblems(candidate)).toEqual([]);
  for (const c of markers) {
    expect(bindingEvidence(c, controls), c.control).toEqual({ source: c.covering[0]?.control ?? c.control,
      binding: c.binding ?? c.covering[0]!.binding, owner: "part", paths: expected[c.entry] });
  }
});

it("rejects wrong option paths, sibling leaves and false or ambiguous covers alongside legitimate evidence", () => {
  const reject = (patch: Partial<MapBinding>, error: string) => {
    const row = { ...candidate, binding: { ...candidate.binding, ...patch } };
    expect(i5.strictProblems(row)).toContainEqual({ control, check: "write-through", detail: `${censusKey(row)} part:${error}` });
    expect(bindingProblems(row)).toContain(`${censusKey(row)} part:${error}`);
  };
  const sibling = "props.dyn.binary_look.yes_fill";
  reject({ owns: [picked, sibling, marker] }, `${sibling} — unsupported inspector path`);
  for (const option of valueMap) {
    for (const path of [option.path === picked ? marker : picked, sibling]) {
      reject({ valueMap: valueMap.map(e => e === option ? { ...e, path } : e) },
        `${path} — unsupported option path for ${option.option}`);
    }
  }
  reject({ valueMap: valueMap.map(e => e.path === picked ? { option: e.option, stored: e.stored } : e) },
    `${picked} — unsupported option path for Outline`);
  reject({ valueMap: [...valueMap, { option: "Tick mark", stored: "wash", path: marker }] },
    `${marker} — unsupported option path for Tick mark`);

  const b = binary.covering[0]!.binding, other = "part-yes-no/content/icon-on-each-answer";
  const wrong = { ...b, covers: [other, control] };
  const substitutions: Record<string, Binding>[] = [
    { [source]: { ...b, covers: [source] }, [other]: wrong },
    { [source]: { ...b, covers: [source] },
      [control]: { kind: "scalar", owner: "part", path: marker, key: "existing:props.selected_marker" } },
    { [source]: { ...b, widget: "r6-p02" } },
    { [source]: { ...b, config: { use: "tick-box" } } },
    { [source]: { ...b, owns: [marker] } },
    { [source]: { ...b, owns: ["props.dyn.binary_look"] } },
    { [other]: wrong },
    { [control]: { ...b, covers: [control] } },
  ];
  for (const patch of substitutions) {
    const planted = bindingCensus([], [candidate], { ...bindings, ...patch });
    expect(bindingEvidence(candidate, planted.controls)).toBeUndefined();
    expect(bindingProblems(candidate, planted.controls)).toContain(`${censusKey(candidate)} part:${marker} — no supported inspector writer`);
  }
});
