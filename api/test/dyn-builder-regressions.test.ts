import { runInNewContext } from "node:vm";
import { parse } from "postcss";
import { expect, it, vi } from "vitest";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { planLookSave, lookSaveRequests } from "../src/public/leadgen/look/save";
import { partLookRows } from "../src/public/leadgen/look/write-through";
import { partPanel } from "../src/admin/leadgen/looks-copy/part-panel";
import { renderRelocatedRulesScript } from "../src/admin/leadgen/ui-rules-builder";
import { miniDocument } from "./helpers/mini-dom";

it("keeps a late new-rule refusal visible during Duplicate", async () => {
  const script = renderRelocatedRulesScript(true, true);
  const send = script.match(/^  function sendCopy\([\s\S]*?^  }/m)![0];
  const saveFetch = vi.fn(async () => ({ status: 201, json: async () => ({ public_id: "copy" }) }));
  const showTopError = vi.fn();
  const sendCopy = runInNewContext(send + "\nsendCopy", {
    lateLine: true, showTopError, saveFetch, API: "", copying: { rule: {} }, known: {}, answered: {},
    pressed: {}, currentVariantPub: "v", refetchRules() {},
  });
  await sendCopy({ public_id: "rule" }, "v");
  expect(saveFetch).toHaveBeenCalledWith("/variants/v/rules/rule/duplicate", { method: "POST" });
  expect(showTopError).not.toHaveBeenCalled();
});

it("gives every name in the saved offer's cards one distance, the currency grid included", () => {
  const margins: string[] = [];
  parse(builderStyles).walkRules('[data-builder] #l8-offer [data-insp-native=product-offer]', scope => {
    scope.walkDecls("margin-top", decl => {
      const rule = decl.parent;
      if (rule?.type === "rule" && rule.selector.includes(".l8-header")) {
        margins.push(rule.selector + " " + decl.value);
      }
    });
  });
  // T342 line 3: one distance above every name, the currency grid included.
  expect(margins).toEqual(["& .l8-header~* 9px"]);
});

// The mini DOM stores data attributes but does not expose dataset or insertBefore.
function partHost(html: string) {
  const doc = miniDocument(html);
  const panel = doc.querySelector("section")!;
  const host = doc.getElementById("host")!;
  const style = doc.querySelector("[data-insp-tab]")!;
  Object.assign(style, { insertBefore: style.appendChild.bind(style) });
  for (const el of doc.querySelectorAll("section, div, button, input")) {
    const dataset: Record<string, string> = {};
    for (const key of ["insp-entry", "insp-tab", "insp-option", "look-key", "look-preset", "look-chip"]) {
      const value = el.getAttribute("data-" + key);
      if (value !== null) dataset[key.replace(/-(.)/g, (_, letter) => letter.toUpperCase())] = value;
    }
    Object.assign(el, { dataset, parentElement: el.parentNode });
  }
  return { doc, panel, host, look: partPanel(doc, {}) };
}

it.each(["slot", "progress_track"])("In-page progress on %s only keeps text sizes with a value to reset", role => {
  for (const values of [{}, { "text.size@phone": 23 }, { "text.scale@desktop": 1.2 }]) {
    const { panel, host, look } = partHost(`<body><section data-insp-entry="part-in-page-progress">
      <div data-insp-tab="Style"></div>
      <div id="host"><div data-look-key="text.size"></div><div data-look-key="text.scale"></div></div>
    </section></body>`);
    look.arrange(panel, host, { role, values, model: { tabs: [] } });
    expect(panel.querySelectorAll("[data-look-key]").map(row => row.getAttribute("data-look-key")))
      .toEqual(Object.keys(values).map(key => key.split("@")[0]));
  }
});

it("removes Huge for different exact pixels and keeps it for its matching size", () => {
  const { doc, panel, host, look } = partHost(`<body><section data-insp-entry="part-highlight">
    <div data-insp-tab="Style"></div>
    <div data-insp-control="part-highlight/style/number-size">
      <div data-insp-widget-slot="r6-p05"><button data-insp-option="Huge" aria-pressed="true">Huge</button></div>
    </div>
    <div data-insp-control="part-highlight/style/exact-number-size"><input type="number"></div>
    <div id="host"><div data-look-key="text.size"></div></div>
  </section></body>`);
  const chip = doc.querySelector("button")!;
  const input = doc.querySelector("input")!;
  const slot = doc.querySelector("[data-insp-widget-slot]")!;
  Object.assign(slot, { p05: { ctx: { config: { exact: { px: { huge: 48 } }, choices: { Huge: "huge" } } } } });
  input.value = "48";
  look.arrange(panel, host, { role: "big_number", values: {}, model: { tabs: [] } });
  expect(chip.getAttribute("aria-pressed")).toBe("true");
  input.value = "61";
  look.sync();
  expect(chip.getAttribute("aria-pressed")).toBe("false");
});

it("does not mark Auto beside exact pixels from an older answer height", () => {
  const id = "part-choice/style/answer-height";
  const { doc, panel, host, look } = partHost(`<body><section data-insp-entry="part-choice">
    <div data-insp-tab="Style"></div>
    <div data-insp-look-held><div data-insp-control="${id}">
      <div data-insp-widget-slot="r6-m04"><button data-insp-option="Auto" aria-pressed="true">Auto</button></div>
    </div></div>
    <div data-insp-control="part-choice/style/minimum-answer-height"><input type="number"></div>
    <div id="host">
      <div data-look-key="size.min_height"></div>
      <div data-look-preset="${id}"><div data-look-control="chips"><button data-look-chip="Small"></button></div></div>
    </div>
  </section></body>`);
  const input = doc.querySelector("input")!;
  input.value = "57";
  look.arrange(panel, host, { role: "answer_card", values: {}, model: { tabs: [] },
    controls: [{ id, preset: true, keys: ["size.min_height"] }] });
  const auto = doc.querySelectorAll("[data-look-control] button").find(b => b.textContent === "Auto")!;
  expect(auto.getAttribute("aria-pressed")).toBe("false");
  input.value = "";
  look.sync();
  expect(auto.getAttribute("aria-pressed")).toBe("true");
});

it.each(["legacy", "mapped"])("clears %s Tall cards when Icon cards is pressed, including the saved drawing", source => {
  const id = "part-choice/style/look", key = "place.variant";
  const plain: LeadgenComponentNode = { type: "IconCardAnswerGrid", question_id: "q", internal_field: "q", answer_type: "enum",
    choices: ["a", "b"].map(value => ({ value, label: value, analytics_id: value, icon: "shield" })) };
  const before: LeadgenComponentNode = source === "legacy"
    ? { ...plain, props: { dyn: { answer_style: { look: "tall_cards" } } } }
    : { ...plain, look: { answer_card: { [key]: "cards" } } };
  const { doc, panel, host, look } = partHost(`<body><section data-insp-entry="part-choice">
    <div data-insp-tab="Style"></div>
    <div data-insp-look-held><div data-insp-control="${id}">
      <button data-insp-option="Buttons">Buttons</button><button data-insp-option="Icon cards">Icon cards</button>
    </div></div>
    <div id="host"><div data-look-key="${key}"></div>
      <div data-look-preset="${id}"><div data-look-control="chips"><button data-look-chip="Tall cards" aria-pressed="true">Tall cards</button></div><button data-look-reset>Reset</button></div>
    </div>
  </section></body>`);
  // The mini DOM only provides dataset on the initial buttons.
  const create = doc.createElement.bind(doc);
  doc.createElement = tag => Object.assign(create(tag), { dataset: {} });
  const reset = doc.querySelector("[data-look-reset]")!;
  let saved = before;
  reset.addEventListener("click", () => {
    const plan = planLookSave({ scope: "part", targetId: "section", rows: partLookRows(before),
      current: { section: { content_json: { components: [before] } }, nodePath: [0] },
      role: "answer_card", changes: { [key]: null } });
    saved = (lookSaveRequests(plan)[0]!.body as { content_json: { components: LeadgenComponentNode[] } }).content_json.components[0]!;
    doc.querySelector("[data-look-chip]")!.setAttribute("aria-pressed", "false");
    reset.hidden = true;
    look.sync();
  });
  look.arrange(panel, host, { role: "answer_card", partType: before.type, values: { [key]: "cards" },
    model: { tabs: [] }, controls: [{ id, preset: true, keys: [key] }] });
  const buttons = doc.querySelectorAll("[data-look-control] button");
  const picked = () => buttons.filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.textContent);
  expect(picked()).toEqual(["Tall cards"]);
  buttons.find(b => b.textContent === "Icon cards")!.click();
  expect(picked()).toEqual(["Icon cards"]);
  expect(saved).toMatchObject(plain);
  expect(saved.look).toBeUndefined();
  const draw = (node: LeadgenComponentNode) => studioCanvasDocument({ components: [node] }, getFunnelDesign(null), undefined, { engine: { marker: true, framePacks: 0 } });
  expect(draw(saved) === draw(plain)).toBe(true);
  expect(draw(saved) === draw(before)).toBe(false);
});
