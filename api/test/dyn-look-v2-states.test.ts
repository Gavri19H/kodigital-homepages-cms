import { beforeAll, describe, expect, it } from "vitest";
import { runInNewContext } from "node:vm";
import { kindsSource } from "../src/admin/leadgen/look-panel/kinds";
import { lookPanelKinds, lookPanelRole, type LookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { LOOK_CSS_TABLE } from "../src/public/leadgen/look/css";
import {
  LOOK_SCOPE, STATE_NAMES, lookAttrs, lookCss, lookKeyOffered, mergeThemeLooks, partLookSheet, themeLookSheet,
  type Looks, type LookValues, type RoleDef,
} from "../src/public/leadgen/look/index";

const BP = { desktopMin: "760px", mobileMax: "490px" };
const row: RoleDef = {
  id: "progress_row", owner: "S2", label: "Row", elements: [{ part: "frame", selector: ".row" }],
  states: { stuck: "&.pinned", no_step: "&[data-lg-no-step]" },
};
const draw = (values: LookValues) => lookCss(".root", { progress_row: values }, BP, { roles: [row] });
const container = "body:has(.root){container:lg-page / inline-size!important}";
const desktop = "@container lg-page (min-width: 760px)";
const phone = "@container lg-page (max-width: 490px)";
const pinned = (body: string) => `.root .row.pinned{${body}!important;flex-shrink:0!important;width:100%!important}`;
const noStep = ".root .row[data-lg-no-step]:not([hidden])";

// Use I4's declaration reader without collecting its suites, as in dyn-look-l1-css.
let i4: typeof import("./dyn-look-i4-four-places.test");
beforeAll(async () => { i4 = await import("./dyn-look-i4-four-places.test"); }, 120_000);

const allStates = Object.fromEntries(STATE_NAMES.map(name => [name, `&.${name}`]));
const roles: RoleDef[] = [
  row,
  { id: "progress_label", owner: "S2", label: "Label", elements: [{ part: "frame", selector: ".step" }],
    states: { picked: "&[data-lg-step-on]", upcoming: "&:not([data-lg-step-on])" } },
  { id: "answer_card", owner: "S2", label: "Choice", states: allStates,
    elements: [{ part: "part-choice", selector: ".choice", tick: " > .caption" }] },
  { id: "answer_text", owner: "S2", label: "Text", states: allStates,
    elements: [{ part: "part-choice", selector: ".text" }] },
];

// The page draws projected components. The canvas gets merged looks and the draft tree.
// A framed preview already carries the visitor theme sheet and appends only draft parts.
// The standalone preview/Play branch receives both levels and the draft.
function sheets(saved: Looks, funnel: Looks, part: Looks) {
  const looks = { saved, funnel, breakpoints: BP };
  const nodes: LeadgenComponentNode[] = [{
    type: "Stack", question_id: "group", children: [{ type: "ButtonAnswerGroup", question_id: "choice", look: part }],
  }];
  const components = projectSectionComponents(nodes);
  const visitor = (sections: { components: typeof components }[]) =>
    themeLookSheet(LOOK_SCOPE, looks, BP, { roles }) +
    partLookSheet(LOOK_SCOPE, sections.flatMap(s => s.components), BP, { roles });
  return {
    page: visitor([{ components }]),
    canvas: themeLookSheet(LOOK_SCOPE, { saved: mergeThemeLooks(saved, funnel) }, BP, { roles }) +
      partLookSheet(LOOK_SCOPE, nodes, BP, { roles }),
    preview: visitor([]) + partLookSheet(LOOK_SCOPE, nodes, looks.breakpoints, { roles }),
    play: themeLookSheet(LOOK_SCOPE, looks, looks.breakpoints, { roles }) +
      partLookSheet(LOOK_SCOPE, nodes, looks.breakpoints, { roles }),
  };
}

describe("Normal in the theme States tab", () => {
  const kinds = runInNewContext("(" + kindsSource() + ")");
  const rows = (root: MiniNode) => root.querySelectorAll("[data-look-key]");
  const controls = (root: MiniNode) => root.querySelectorAll("input,select,textarea,button");

  function panel(model: LookPanelRole) {
    const host = miniDocument("<div><fieldset></fieldset></div>").querySelector("fieldset")!;
    const writes: unknown[][] = [];
    lookTabs(host, {
      role: model.role, model, kinds, scope: "theme",
      values: { "box.fill.colour": "accent", "state.hover.time_ms": 300, "state.hover.curve": "linear" },
      onChange(key, value) { writes.push([key, value]); },
    });
    const open = (group: string) => host.querySelector('[data-look-tab-toggle="' + group + '"]')!.click();
    const normal = host.querySelector("[data-look-state-group=normal]")!;
    return { host, writes, open, normal };
  }

  it("returns the same rows in order and leaves all other state controls intact", () => {
    let roles = 0, baseRows = 0, baseControls = 0, groups = 0, stateControls = 0;
    for (const { role } of lookPanelKinds()) {
      const model = lookPanelRole(role, undefined, "theme");
      if (!model.tabs.some(tab => tab.group === "state" && tab.keys.length)) continue;
      const { host, writes, open, normal } = panel(model);
      const before = rows(host);
      const parents = before.map(row => row.parentNode);
      const others = host.querySelectorAll("[data-look-state-group]").filter(group => group !== normal);
      const snapshot = () => others.map(group => [group.innerHTML, controls(group).map(field => field.value)]);
      const initial = snapshot();
      open("state");
      expect(normal.hidden).toBe(false);
      expect(rows(normal).length, role).toBeGreaterThan(0);
      expect(normal.querySelector('[data-look-key^="state."]')).toBeNull();
      roles++;
      baseRows += rows(normal).length;
      baseControls += controls(normal).length;
      groups += others.length;
      stateControls += others.flatMap(controls).length;
      expect(snapshot()).toEqual(initial);
      open("box");
      const after = rows(host);
      expect(after).toHaveLength(before.length);
      expect(after.every((row, i) => row === before[i] && row.parentNode === parents[i])).toBe(true);
      expect(writes).toEqual([]);
    }
    expect([roles, baseRows, baseControls]).toEqual([16, 164, 557]);
    expect([groups, stateControls]).toEqual([31, 1010]);
  });

  it("edits the original Answer card fill only in Normal and keeps it in Box", () => {
    const { host, writes, open, normal } = panel(lookPanelRole("answer_card", undefined, "theme"));
    const fill = '[data-look-key="box.fill.colour"] select';
    const field = host.querySelector(fill)!;
    open("state");
    expect(rows(normal)).toHaveLength(10);
    expect(normal.querySelector(fill) === field).toBe(true);
    expect(field.value).toBe("accent");
    host.querySelector("[data-look-states] [data-look-chip=Hover]")!.click();
    expect(normal.hidden).toBe(true);
    const hover = host.querySelector("[data-look-state-group=hover]")!;
    expect(hover.hidden).toBe(false);
    expect(hover.querySelector('[data-look-key="state.hover.time_ms"]')!.textContent).toMatch(/time|duration/i);
    expect(hover.querySelector('[data-look-key="state.hover.curve"]')!.textContent).toMatch(/curve/i);
    host.querySelector("[data-look-states] [data-look-chip=Normal]")!.click();
    expect(normal.hidden).toBe(false);
    field.value = "brand_primary";
    field.fire("change");
    expect(writes).toEqual([["box.fill.colour", "brand_primary"]]);
    open("box");
    expect(host.querySelector('[data-look-tab="box"] ' + fill)!.value).toBe("brand_primary");
  });
});

describe("declared look states", () => {
  it("writes state.stuck.above including zero and each responsive override", () => {
    expect(draw({ "state.stuck.above": 0, "state.stuck.above@desktop": 19, "state.stuck.above@phone": 6 }))
      .toBe(pinned("margin-top:0px") + container + `${desktop}{${pinned("margin-top:19px")}}${phone}{${pinned("margin-top:6px")}}`);
  });

  it("keeps the pinned row centred and border-box sized with state.stuck.min_height", () => {
    expect(draw({ "state.stuck.min_height": 48 }))
      .toBe(pinned("min-height:48px!important;align-content:center!important;box-sizing:border-box"));
  });

  it("writes state.stuck.pad_y on both block edges without repeating the other dimensions", () => {
    expect(draw({ "state.stuck.above": 8, "state.stuck.pad_y": 4, "state.stuck.pad_y@phone": 0 }))
      .toBe(pinned("margin-top:8px!important;padding-block:4px") + container + `${phone}{${pinned("padding-block:0px")}}`);
  });

  it("applies state.no_step.visible only to non-hidden rows and restores display at an override", () => {
    expect(draw({ "state.no_step.visible": false, "state.no_step.visible@desktop": true }))
      .toBe(`${noStep}{display:none}${container}${desktop}{${noStep}{display:revert}}`);
    expect(draw({ "place.layout": "grid", "state.no_step.visible": false }))
      .toBe(`.root .row:not([hidden]){display:grid}${noStep}{display:none}`);
    for (const [layout, display] of [["grid", "grid"], ["row", "flex"], ["stack", "flex"]] as const) {
      expect(draw({ "place.layout": layout, "state.no_step.visible": false, "state.no_step.visible@phone": true }))
        .toContain(`${phone}{${noStep}{display:${display}}}`);
    }
  });

  it("draws the ten state values across all declared states in page, canvas, preview and Play", () => {
    const sample: LookValues = {
      fill: "#123456", border_colour: "#654321", border_width: 3,
      shadow: { x: -1, y: 2, blur: 6, spread: 0, colour: "#00000040" },
      text_colour: "#112233", opacity: 0.7, scale: 0.92, tick: "show", time_ms: 160, curve: "ease-in",
    };
    // text_weight is a step name's own value: no other element has it, and only in these two states.
    expect([...Object.keys(sample), "text_weight"].sort()).toEqual(Object.keys(LOOK_CSS_TABLE.states).sort());
    for (const name of STATE_NAMES) for (const role of ["answer_card", "progress_label"]) {
      expect(lookKeyOffered(role, `state.${name}.text_weight`), `${role} ${name}`).toBe(role === "progress_label" && ["picked", "upcoming"].includes(name));
    }
    const expected = [
      "background-color:#123456", "border-color:#654321", "border-width:3px", "box-shadow:-1px 2px 6px 0px #00000040",
      "color:#112233", "opacity:0.7", "transform:scale(0.92)", "--lg-look-tick:show", "transition-duration:160ms",
      "transition-timing-function:ease-in",
    ].map(d => d + "!important").sort().join(";");
    const values: LookValues = {};
    for (const name of STATE_NAMES) {
      for (const field of ["above", "min_height", "pad_y", "visible"]) {
        const key = `state.${name}.${field}`;
        expect(lookKeyOffered("progress_row", key), key).toBe((field === "visible" ? ["no_step", "done"] : ["stuck"]).includes(name));
      }
      for (const [field, value] of Object.entries(sample)) {
        const key = `state.${name}.${field}`;
        expect(lookKeyOffered("answer_card", key), key).toBe(true);
        for (const role of ["answer_text", "progress_label"]) expect(lookKeyOffered(role, key), `${role}.${key}`).toBe(field !== "tick");
        values[key] = value;
      }
    }
    const part = { answer_card: values };
    const tag = `[data-lg-look="${lookAttrs({ look: part }, { roles })["data-lg-look"]}"]`;
    const places = sheets({
      progress_row: { "state.stuck.above": 5, "state.stuck.min_height": 42, "state.stuck.pad_y": 3, "state.no_step.visible": false },
      progress_label: { "state.picked.text_colour": "#001122", "state.picked.text_weight": 800, "state.upcoming.text_colour": "#334455", "state.upcoming.text_weight": 300 },
    }, { progress_row: { "state.stuck.above": 9 } }, part);
    const read = (css: string) => i4.lookDeclarations(`<style>${css}</style>`, "states", [".choice", ".caption", ".step", ".row"]);
    const maps = Object.fromEntries(Object.entries(places).map(([place, css]) => [place, read(css)]));
    expect(Object.keys(maps)).toEqual(["page", "canvas", "preview", "play"]);
    expect(i4.declarationDifferences(maps)).toEqual([]);
    const page = maps.page!;
    expect(page.get("states: .row.pinned")).toBe("align-content:center!important;box-sizing:border-box!important;" +
      "flex-shrink:0!important;margin-top:9px!important;min-height:42px!important;padding-block:3px!important;width:100%!important");
    expect(page.get("states: .row[data-lg-no-step]:not([hidden])")).toBe("display:none");
    expect(page.get("states: .step[data-lg-step-on]")).toBe("color:#001122!important;font-weight:800!important");
    expect(page.get("states: .step:not([data-lg-step-on])")).toBe("color:#334455!important;font-weight:300!important");
    for (const name of STATE_NAMES) {
      for (const selector of [`.choice${tag}`, `${tag} .choice`]) {
        const key = `states: ${selector}.${name}`;
        expect(page.get(key), key).toBe(expected);
        expect(page.get(key + " > .caption::after")).toContain('content:" \\2713"!important');
      }
    }
    const dropped = places.preview.replace("padding-block:3px!important;", "");
    expect(i4.declarationDifferences({ ...maps, preview: read(dropped) })).toEqual([expect.stringContaining(".row.pinned: preview")]);
  });

  it("skips undeclared, invalid, unoffered and markup-only values while keeping valid neighbours", () => {
    expect(lookCss(".root", { progress_row: { "state.stuck.above": 5, "state.no_step.visible": false } }, BP,
      { roles: [{ ...row, states: undefined }] })).toBe("");
    expect(draw({ "state.upcoming.fill": "#123456", "state.stuck.visible": false, "state.no_step.above": 3,
      "state.stuck.above": -1, "state.stuck.min_height@desktop": 401, "state.stuck.pad_y@phone": 1.5,
      "state.no_step.visible": "false", "state.unknown.fill": "#123456" })).toBe("");
    expect(lookCss(".root", {
      answer_card: { "state.picked.marker": "tick", "state.upcoming.pad_y": 7, "state.hover.min_height": 9 },
      answer_text: { "state.stuck.tick": "show" },
      progress_label: { "text.weight": 600, "state.upcoming.tick": "show", "state.upcoming.text_colour": "#123456" },
    }, BP, { roles })).toBe(".root .step:not([data-lg-step-on]){color:#123456!important}");
    expect(partLookSheet(LOOK_SCOPE, { look: { progress_row: { "state.stuck.above": 7 } } }, BP, { roles })).toBe("");
  });
});
