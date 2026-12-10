// @vitest-environment node
// R6 P13: the Exit offer view on walk's REAL exit pop-up (prod-snapshot-3 section 103 "Walk P1 paywall exit offer popup",
// quote 16's popups rule tc6159kc). The view edits the pop-up rule row (primary owner), the pop-up section's own columns
// and dyn (owner "section"), the claim / decline buttons in the open Studio content (r6-p13 widget) and the paywall
// Checkout (owner "quote-area:p13-paywall-checkout"). Untouched = nothing written; one edit = its own key.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-offers";
import "../src/admin/leadgen/inspector/widgets";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { SNAPSHOT_DIR } from "./helpers/sell-snapshot";
import { miniDocument, type MiniNode as Node } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
ensureDynamicRegistered();

type Part = { type: string; question_id: string; props?: Record<string, any>; children?: Part[] };
const read = (table: string) => existsSync(SNAPSHOT_DIR + "/" + table + ".json")
  ? JSON.parse(readFileSync(SNAPSHOT_DIR + "/" + table + ".json", "utf8")) as Record<string, any>[] : [];
const sectionRow = read("leadgen_sections").find(row => row.public_id === "lgs_01M99FK1ZPBHVYB5G1D8M3V4PQ")!;
const popupsRow = read("leadgen_dyn_quote_settings").find(row => row.quote_id === 16 && row.area === "popups")!;
const exit = "part-exit-offer/";
const bound = [
  "content/small-line-on-top", "content/headline", "content/when-an-answer-is-empty-show",
  "content/show-the-old-and-new-price-of-the-picked-plan", "content/claim-button", "content/decline-text",
  "content/price-list-claim-applies", "content/offers-in-the-split-without-this-price-list", "content/advanced/part-id",
  "content/advanced/raw-part-data", "style/decline-as", "animation/how-it-appears", "animation/new-price",
  "animation/how-it-leaves", "action/claim-does", "action/decline-does", "action/name-in-reports",
  "style/more-placement/fine-tune-position-up-to-48-px-each-way", "style/look-for-the-whole-funnel",
];
const flat = (nodes: Part[]): Part[] => nodes.flatMap(node => [node, ...flat(node.children ?? [])]);

it("binds 19 Exit offer controls and keeps no pending reason for them", () => {
  for (const suffix of bound) {
    const id = exit + suffix;
    const binding = spec.bindings[id] ?? Object.values(spec.bindings).find(b => b.kind === "widget" && b.covers.includes(id));
    expect(binding, id).toBeDefined();
    expect(spec.pending, id).not.toContain(id);
    expect(spec.pendingReasons?.[id], id).toBeUndefined();
  }
});

it("opens the real pop-up section's own columns and dyn untouched with no write, and writes one key per edit", () => {
  const section = { headline_text: sectionRow.headline_text, subheadline_text: sectionRow.subheadline_text };
  const original = JSON.stringify(section);
  const ids = ["content/small-line-on-top", "content/headline", "animation/how-it-appears", "animation/how-it-leaves", "action/name-in-reports"]
    .map(suffix => exit + suffix);
  const sectionBindings = Object.fromEntries(ids.map(id => [id, spec.bindings[id]!]));
  const untouched = collect(load(section, { live: true }), sectionBindings, () => { throw new Error("read"); }, () => { throw new Error("read"); });
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(original);
  const edits: [string, unknown, string, unknown][] = [
    [exit + "content/small-line-on-top", "Wait, {first name}!", "subheadline_text", "Wait, {first name}!"],
    [exit + "content/headline", "Reach your goal for even less", "headline_text", "Reach your goal for even less"],
    [exit + "animation/how-it-appears", "Rise from the bottom", "dyn.exit_offer.appear", "rise"],
    [exit + "animation/how-it-leaves", "Drop down", "dyn.exit_offer.leave", "drop"],
    [exit + "action/name-in-reports", "walk_exit_offer", "dyn.exit_offer.name", "walk_exit_offer"],
  ];
  for (const [id, value, path, stored] of edits) {
    const state = load(section, { live: true });
    touch(state, id);
    const result = collect(state, sectionBindings, control => control === id ? value : undefined, () => undefined);
    expect(result.paths, id).toEqual([path]);
    expect(path.split(".").reduce<any>((at, key) => at?.[key], result.record), id).toEqual(stored);
  }
});

it("validates the pop-up section's exit_offer field and keeps it absent on the stored pop-up", () => {
  expect(sectionRow.dyn_json).toBeNull();
  const field = dynSectionFields().find(def => def.key === "exit_offer")!;
  expect(field.lane).toBe("r6-p13");
  expect(field.packs).toEqual(["r6-p13"]);
  expect(field.validate({ appear: "rise", leave: "drop", name: "walk_exit_offer" })).toEqual([]);
  expect(field.validate({ appear: "default" })).toEqual([]);
  expect(field.validate({ appear: "spin" }).map(issue => issue.path)).toEqual(["appear"]);
  expect(field.validate({ leave: "explode" }).map(issue => issue.path)).toEqual(["leave"]);
  expect(field.validate({ name: "<b>x</b>" }).map(issue => issue.path)).toEqual(["name"]);
  expect(field.validate({ colour: "red" }).map(issue => issue.path)).toEqual(["colour"]);
  expect(field.validate("rise").length).toBe(1);
  expect(field.validate({ nudge: { x: -48, y: 8 } })).toEqual([]);
  expect(field.validate({ nudge: { x: 52, y: 0 } }).map(issue => issue.path)).toEqual(["nudge"]);
  expect(field.validate({ nudge: { x: 3, y: 0 } }).map(issue => issue.path)).toEqual(["nudge"]);
});

// The real Studio content of the pop-up, the real popups record, a section provider and a Studio stub.
async function view() {
  const html = renderInspectorV2({ sectionPublicId: sectionRow.public_id, quoteId: 16, live: true }, { entries: ["part-exit-offer"] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2&quote_id=16");
  const content = JSON.parse(sectionRow.content_json);
  const changes = vi.fn();
  const window: Record<string, any> = { location };
  // Walk's screens as GET /dyn/screens?quote_id=16 lists them (one screen and one pop-up here).
  const fetch = vi.fn(async (url: string) => String(url).startsWith("/api/admin/leadgen/dyn/screens?quote_id=16")
    ? new Response(JSON.stringify({ screens: [{ id: "lgs_01M99E0ZY56BKHT7B44JAP2DJN", name: "Walk 38 paywall", headline: "", popup: false },
      { id: sectionRow.public_id, name: "exit", headline: "", popup: true }] }), { status: 200 })
    : new Response("{}", { status: 404 }));
  runInNewContext(inspectorClientScript(), { window, document, location, URLSearchParams, fetch, Event, console });
  const inspector = window.__LG_INSPECTOR__;
  inspector.studio = { state: () => ({ public_id: sectionRow.public_id, content }), afterModelChange: changes, on() {} };
  const sectionRecord = { headline_text: sectionRow.headline_text, subheadline_text: sectionRow.subheadline_text };
  const sectionWrites = vi.fn();
  inspector.records("section", { label: "Section", read: () => sectionRecord, write: sectionWrites });
  const popups = JSON.parse(popupsRow.json);
  inspector.records("quote-area:popups", { label: "Pop-ups", read: () => popups, write: vi.fn() });
  // As the Studio does for ?popup_rule=tc6159kc: the rule row of the registered popups record opens the Exit offer view.
  expect(await inspector.openPopupRule("tc6159kc")).toBe(true);
  const buttons = flat(content.components).filter(part => part.type === "ContinueButton");
  return { document, inspector, content, changes, sectionWrites, popups, claim: buttons[0]!, decline: buttons[1]!, original: JSON.stringify(content) };
}
const control = (document: { querySelector(selector: string): Node | null }, suffix: string) => document.querySelector(`[data-insp-control="${exit + suffix}"]`)!;

it("shows the real claim and decline buttons, and an untouched open changes nothing", async () => {
  const { document, inspector, content, changes, original } = await view();
  expect(control(document, "content/claim-button").querySelector("input")!.value).toBe("Claim My 69% Discount →");
  expect(control(document, "content/decline-text").querySelector("input")!.value).toBe("No thanks, I'll pay more");
  expect(control(document, "style/decline-as").querySelector('[aria-pressed="true"]')!.getAttribute("data-insp-option")).toBe("Button");
  expect(control(document, "action/decline-does").querySelector("select")!.value).toBe("");
  expect(control(document, "content/advanced/part-id").querySelector("[data-insp-input]")!.value).toBe("tc6159kc");
  expect(inspector.collectOwners()).toEqual([]);
  expect(changes).not.toHaveBeenCalled();
  expect(JSON.stringify(content)).toBe(original);
});

it("edits only the claim label, the decline look and the decline action in the open pop-up content", async () => {
  const { document, content, changes, claim, decline, original } = await view();
  const input = control(document, "content/claim-button").querySelector("input")!;
  input.value = "Claim my discount";
  input.fire("change");
  expect(claim.props!.label).toBe("Claim my discount");
  expect(changes).toHaveBeenCalledTimes(1);
  control(document, "style/decline-as").querySelectorAll("[data-insp-option]").find(b => b.getAttribute("data-insp-option") === "Text link")!.click();
  expect(decline.props!.dyn).toEqual({ button_action: { do: "popup_close" }, button_look: { look: "text_link" } });
  const back = JSON.parse(JSON.stringify(content));
  const [backClaim, backDecline] = flat(back.components).filter(part => part.type === "ContinueButton");
  backClaim!.props!.label = "Claim My 69% Discount →";
  delete backDecline!.props!.dyn.button_look;
  expect(JSON.stringify(back)).toBe(original);
  expect(changes).toHaveBeenCalledTimes(2);
});

it("lists the funnel's screens for Decline does and stores go_to only when one is picked", async () => {
  const { document, decline, changes } = await view();
  const select = control(document, "action/decline-does").querySelector("select")!;
  await vi.waitFor(() => expect(select.querySelectorAll("option").map(option => option.textContent))
    .toEqual(["Close, keep today’s prices", "Go to: Walk 38 paywall"]));
  expect(changes).not.toHaveBeenCalled();
  select.value = "lgs_01M99E0ZY56BKHT7B44JAP2DJN";
  select.fire("change");
  expect(decline.props!.dyn.button_action).toEqual({ do: "go_to", screen: "lgs_01M99E0ZY56BKHT7B44JAP2DJN" });
  expect(changes).toHaveBeenCalledTimes(1);
});

it("copies this exit offer's pop-up look to the funnel's other exit offers, and Back to the funnel default clears it", async () => {
  const { document, inspector, popups } = await view();
  const field = control(document, "style/look-for-the-whole-funnel");
  field.querySelectorAll("button").find(b => b.textContent === "Use this look for every part of this kind")!.click();
  const [change] = inspector.collectOwners().filter((item: { owner: string }) => item.owner === "quote-area:popups");
  const rules = change.record.rules as Record<string, unknown>[];
  // Row 0 (leave_pointer, sheet) is the source; row 2 (back_press, card) is an exit offer; row 1 (a condition) is not.
  expect(rules.map(rule => rule.shape)).toEqual(["sheet", "sheet", "sheet"].map((shape, i) => i === 1 ? popups.rules[1].shape : shape));
  expect(change.paths.map(String)).toContain("rules");
  const reset = await view();
  control(reset.document, "style/look-for-the-whole-funnel").querySelectorAll("button").find(b => b.textContent === "Back to the funnel default")!.click();
  const [cleared] = reset.inspector.collectOwners().filter((item: { owner: string }) => item.owner === "quote-area:popups");
  const after = cleared.record.rules as Record<string, unknown>[];
  expect(after[0]!.shape).toBeUndefined();
  expect(after.slice(1)).toEqual(reset.popups.rules.slice(1));
});

it("moves the pop-up in 4 px steps within 48 px and stores only dyn.exit_offer.nudge", async () => {
  const { document, inspector } = await view();
  const field = control(document, "style/more-placement/fine-tune-position-up-to-48-px-each-way");
  const right = field.querySelectorAll("button").find(b => b.textContent === "→ 4 px")!;
  for (let i = 0; i < 14; i++) right.click();
  field.querySelectorAll("button").find(b => b.textContent === "↑ 4 px")!.click();
  const [change] = inspector.collectOwners().filter((item: { owner: string }) => item.owner === "section");
  expect(change.record.dyn).toEqual({ exit_offer: { nudge: { x: 48, y: -4 } } });
});
