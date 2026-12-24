// FULL-FC (ruling C-17b): the 7 Exit offer controls that had no target (saved looks, show when, height, width in its
// row, side by side, pull up, space above and below) edit the pop-up's own store, as the Pop-up view does (P09: section
// dyn_json.popup_part, the r6-p09-3 look widget; Show when = the open rule row's show_when through the r6-p09-2 rule
// widget). The Exit offer view opens on the Sections-list path through the funnels that use the pop-up (C-9), from the
// outline row (no rule id), and only for an offer pop-up (a claim button that applies a price list); any other pop-up
// opens in the Pop-up view.
import { createContext, Script } from "node:vm";
import { expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { part as popupPart } from "../src/admin/leadgen/inspector/spec/motion/part-popup";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-offers";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { P09_LOOK_WIDGET, P09_RULE_WIDGET } from "../src/admin/leadgen/inspector/widgets/r6/p09-ids";
import { miniDocument } from "./helpers/mini-dom";

const exit = "part-exit-offer/";
const pairs: [string, string][] = [
  ["style/more-placement/width-in-its-row", "style/more-placement/width-in-its-row"],
  ["style/more-placement/height", "style/more-placement/height"],
  ["style/more-placement/side-by-side-with-the-next-part", "style/more-placement/side-by-side-with-the-next-part"],
  ["style/more-placement/pull-up-over-the-part-above", "style/more-placement/pull-up-over-the-part-above"],
  ["style/more-placement/space-above-and-below-overrides-the-section-gap", "style/more-placement/space-above-and-below-overrides-the-section-gap"],
  ["content/advanced/saved-looks", "content/advanced/saved-looks"],
];

it("binds the 7 controls to the pop-up's own store (one store with the Pop-up view) and keeps no pending reason", () => {
  for (const [suffix, popupSuffix] of pairs) {
    const id = exit + suffix;
    const binding = spec.bindings[id]!;
    const shared = popupPart.bindings["part-popup/" + popupSuffix]!;
    expect(binding, id).toBeDefined();
    if (shared.kind === "widget") {
      expect(binding).toEqual({ ...shared, covers: [id] });
      expect(shared.widget).toBe(P09_LOOK_WIDGET);
    } else {
      expect(binding).toBe(shared);
      expect(shared.kind === "scalar" && shared.owner === "section" && shared.path.startsWith("dyn.popup_part.")).toBe(true);
    }
    expect(spec.pendingReasons?.[id], id).toBeUndefined();
  }
  const show = spec.bindings[exit + "action/show-when"];
  expect(show).toEqual({
    kind: "widget", widget: P09_RULE_WIDGET, owner: "quote-area:popups", covers: [exit + "action/show-when"],
    owns: ["rules.$row.show_when"], config: { use: "show-when" },
  });
  expect(spec.pendingReasons?.[exit + "action/show-when"]).toBeUndefined();
});

// --- The Studio-side routing, run in a VM with the engine and the Studio records script (as fbc-1-exit-offer-addressing).
const section = "lgs_exit_offer";
const offerContent = { components: [
  { type: "ContinueButton", question_id: "q_claim", props: { dyn: { button_action: { do: "price_list", list: "exit_discount", close_popup: true } } } },
  { type: "ContinueButton", question_id: "q_decline", props: { dyn: { button_action: { do: "popup_close" } } } },
] };
const plainContent = { components: [
  { type: "Stack", question_id: "q_stack", children: [
    { type: "ContinueButton", question_id: "q_close", props: { dyn: { button_action: { do: "popup_close" } } } },
  ] },
] };
const rules = JSON.stringify({ rules: [
  { id: "first", popup: section, trigger: { kind: "leave" } },
  { id: "second", popup: section, trigger: { kind: "back_press" } },
  { id: "other", popup: "lgs_other", trigger: { kind: "manual" } },
] });
const usageUrl = "/api/admin/leadgen/sections/" + section + "/usage";
const settingsUrl = (quote: number) => "/api/admin/leadgen/dyn/l7/settings?quote=" + quote;
const engine = new Script(inspectorClientScript());
const records = new Script(studioRecordsScript());
const unreadable = (quote: number) => `The stored pop-up rules of the funnel “Funnel ${quote}” can't be read. They stay as they are, and nothing can be saved over them here.`;
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 5));

/** `broken`: funnels whose pop-up record can't be read (R7-341). */
function page(search: string, quoteId: number | null, content: object, broken: number[] = []) {
  const markup = renderInspectorV2({ live: false, quoteId, sectionPublicId: section },
    { entries: ["part-older", "part-exit-offer", "part-popup"] });
  const fetch = vi.fn(async (url: string) => {
    if (url === usageUrl) return Response.json({ usage: { variants: [{ quote_id: 15 }, { quote_id: 17 }, { quote_id: 17 }], rules: [] } });
    const unread = broken.find(id => url === settingsUrl(id));
    if (unread) return Response.json({ error: unreadable(unread) }, { status: 409 });
    if (url === settingsUrl(15)) return Response.json({ rules: [{ id: "x", popup: "lgs_other", trigger: { kind: "manual" } }] });
    if (url === settingsUrl(17)) return new Response(rules);
    if (url === "/api/admin/leadgen/quotes/17/funnels") return Response.json({ items: [{ public_id: "lgf_example", quote_id: 17 }] });
    if (url === "/api/admin/leadgen/dyn/screens?quote_id=17") return Response.json({ screens: [{ id: "lgs_paywall", name: "Paywall" }] });
    if (url === "/api/admin/leadgen/dyn/screens?quote_id=15") return Response.json({ screens: [{ id: "lgs_other_funnel", name: "Other funnel" }] });
    throw new Error("Unexpected request " + url);
  });
  const document = miniDocument('<button id="lg-section-save"></button>' + markup);
  const window = { location: { search } } as { location: { search: string }; __LG_INSPECTOR__: any };
  const context = createContext({ document, window, URLSearchParams, fetch, dirty: false });
  engine.runInContext(context);
  const client = window.__LG_INSPECTOR__;
  const populated = vi.spyOn(client, "populate");
  const state = { public_id: section, display_mode: "popup", content };
  client.studio = { state: () => state, selected: () => null };
  client.records("section", { label: "Section", read: () => ({ public_id: section, display_mode: "popup", dyn: {} }), write() {} });
  records.runInContext(context);
  const panels = () => document.querySelectorAll("[data-insp-entry]").filter(panel => !panel.hidden)
    .map(panel => panel.getAttribute("data-insp-entry"));
  const notFound = () => document.querySelectorAll("[data-insp-root] p")
    .some(line => /This pop-up rule was not found/.test(line.textContent ?? "") && !line.closest("[hidden]"));
  return { client, populated, fetch, panels, notFound, document };
}

it("opens the Exit offer view on the Sections-list path through the funnel that holds the requested rule", async () => {
  const ui = page("?inspector=2&popup_rule=second", null, offerContent);
  await settle();
  expect(ui.notFound()).toBe(false);
  expect(ui.panels()).toEqual(["part-exit-offer"]);
  expect(ui.populated).toHaveBeenLastCalledWith("part-exit-offer", JSON.parse(rules), { owner: "quote-area:popups", row: 1 });
  expect(ui.client.popupsQuote).toBe("17");
  // The funnels that use the pop-up, in order, until the one whose rules hold the requested rule; then its rules record.
  expect(ui.fetch.mock.calls.map(([url]) => url).slice(0, 4)).toEqual([usageUrl, settingsUrl(15), settingsUrl(17), settingsUrl(17)]);
  // Opening writes nothing and asks for nothing else of the rules (Show when loads its fields on "Set condition").
  expect(ui.fetch.mock.calls.map(([url]) => url)).not.toContain("/api/admin/leadgen/dyn/l12/flow?quote_id=17");
});

it("opens the first rule of this pop-up from the outline row (no rule id), on both paths", async () => {
  for (const quote of [null, 17]) {
    const ui = page("?inspector=2", quote, offerContent);
    await settle();
    expect(ui.panels()).toEqual([]);
    expect(await ui.client.openPopupRule(null)).toBe(true);
    expect(ui.panels()).toEqual(["part-exit-offer"]);
    expect(ui.populated).toHaveBeenLastCalledWith("part-exit-offer", JSON.parse(rules), { owner: "quote-area:popups", row: 0 });
  }
});

it("opens a pop-up without a price-list claim in the Pop-up view, never the Exit offer view", async () => {
  for (const quote of [null, 17]) {
    const ui = page("?inspector=2&popup_rule=second", quote, plainContent);
    await settle();
    expect(ui.notFound()).toBe(false);
    expect(ui.panels()).toEqual(["part-popup"]);
    expect(ui.populated).not.toHaveBeenCalledWith("part-exit-offer", expect.anything(), expect.anything());
  }
});

// Integration brief step 26: on the Sections list the older Exit offer rows (Claim / Decline does) list the screens of
// the funnel whose rule the view opened (the pop-up provider's funnel), not every funnel that uses the pop-up.
it("lists the open rule's funnel screens in Decline does on the Sections-list path", async () => {
  const ui = page("?inspector=2&popup_rule=second", null, offerContent);
  await settle();
  expect(ui.panels()).toEqual(["part-exit-offer"]);
  const select = ui.document.querySelector('[data-insp-control="part-exit-offer/action/decline-does"] select')!;
  await settle();
  const labels = select.querySelectorAll("option").map(option => option.textContent);
  expect(labels).toContain("Go to: Paywall");
  expect(labels).not.toContain("Go to: Other funnel");
});

it("one funnel's record can't be read: the rule of another funnel still opens", async () => {
  const ui = page("?inspector=2&popup_rule=second", null, offerContent, [15]);
  await settle();
  expect(ui.panels()).toEqual(["part-exit-offer"]);
  expect(ui.client.popupsQuote).toBe("17");
});

it("no readable funnel has the rule: the sentence that names the broken funnel is shown, not \"no funnel opens this pop-up\"", async () => {
  const ui = page("?inspector=2", null, offerContent, [17]);
  await settle();
  await ui.client.openPopupRule(null).catch(() => {});
  ui.client.populate("part-popup", { public_id: section, display_mode: "popup", dyn: {} }, { owner: "section" });
  await settle();
  expect(ui.document.root.textContent).toContain(unreadable(17));
  expect(ui.document.root.textContent).not.toContain("No funnel opens this pop-up yet");
});
