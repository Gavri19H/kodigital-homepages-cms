import { studioEvents } from "./helpers/mini-dom";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { checkoutMessageGroups } from "../src/admin/leadgen/dynamic/l9/inspector";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { allControlsOf, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-offers";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import { popupPanels, validatePopups } from "../src/public/leadgen/dynamic/l7/popups-model";
import { RENEWAL_LINE_TOKENS, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument } from "./helpers/mini-dom";

const checkout = "part-checkout";
const addon = "part-addon-offer";
const plans = "part-plan-cards";
const exit = "part-exit-offer";
const owner = "quote-area:popups";
const offerId = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const sectionId = "lgs_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const nextId = "lgs_01ARZ3NDEKTSV4RRFFQ69G5FAW";
const quiet = { saved: [], failed: [] };
const idle = () => new Promise<void>(resolve => setImmediate(resolve));
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

type Request = (url: string, init?: RequestInit) => Promise<Response>;
interface Client {
  studio: { selected(): object; state(): object };
  select(node: object): void;
  populate(entry: string, record: object): void;
  collect<T>(record: T): { changed: boolean; record: T };
  openPopupRule(id: string): Promise<boolean>;
  collectOwners(): { owner: string; paths: string[]; record: object }[];
  saveOwners(): Promise<{ saved: string[]; failed: { owner: string; message: string }[] }>;
  canSave(): boolean;
}
function checkoutPart(props: Record<string, unknown> = {}) {
  return { type: "Checkout", question_id: "checkout_one", props: { source: { offer: offerId }, ...props } };
}

function panel(entry: string, node: object, fetch: Request) {
  ensureDynamicRegistered();
  const html = renderInspectorV2({ quoteId: 17, sectionPublicId: sectionId, live: true }, { entries: [entry] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2");
  const window = { addEventListener() {}, location, __LG_INSPECTOR__: undefined as unknown as Client, __LG_STUDIO_DYN__: {
    _groups: {} as Record<string, unknown>, group(id: string, impl: unknown) { this._groups[id] = impl; },
  } };
  const state = { public_id: sectionId, content: { components: [node] } };
  const scope = { document, window, location, URLSearchParams, fetch, Event, console, state, mediaSrc: mediaUrl };
  if (entry !== exit) runInNewContext(dynInspectorGroups().find(group => group.key === "checkout")!.script, scope);
  runInNewContext(inspectorClientScript(), scope);
  const client = window.__LG_INSPECTOR__;
  client.studio = { ...studioEvents, selected: () => node, state: () => state };
  client.select(node);
  return { client, scope, field: (suffix: string) => document.querySelector('[data-insp-control="' + entry + '/' + suffix + '"]')! };
}

function sources() {
  return vi.fn<Request>(async (url, init) => {
    if (init?.method && init.method !== "GET") throw new Error("Unexpected write to " + url);
    if (url.endsWith("/checkout-sources")) return Response.json({
      auctions: [], offers: [{ id: offerId, name: "Membership", products: [
        { key: "membership", name: "Membership", addon: false },
        { key: "coaching", name: "Coaching", addon: true },
        { key: "band", name: "Band", addon: true },
      ], price_lists: [] }],
    });
    if (url.endsWith("/dyn/screens?quote_id=17")) return Response.json({ screens: [
      { id: sectionId, name: "Exit offer", popup: true }, { id: nextId, name: "Account", popup: false },
    ] });
    throw new Error("Unexpected picker request " + url);
  });
}

it("accounts for every catalogue control once and gives each remaining prerequisite its own control ID", () => {
  const covered = Object.entries(spec.bindings).flatMap(([id, binding]) => binding.kind === "widget" ? binding.covers : [id]);
  expect([...covered, ...spec.pending].sort()).toEqual(allControlsOf(spec.entries).slice().sort());
  expect(Object.keys(spec.pendingReasons!).sort()).toEqual([...spec.pending].sort());
  for (const id of spec.pending) expect(spec.pendingReasons![id], id).toMatch(/^NEEDS: \S/);
  // Slice P13 binds the Exit offer's paywall price rows and "Decline as" through its widgets (r6-p13-2 on the
  // paywall Checkout, r6-p13 on the pop-up section), so these keys' controls are covered, never pending.
  for (const id of ["K9a-24", "K9a-26", "K9a-27"]) {
    const [control] = KEYS_9A.find(key => key.id === id)!.backs;
    expect(covered, id).toContain(control!);
    expect(spec.pending, id).not.toContain(control!);
  }
});

it("round-trips the newly bound Checkout keys through the binder and the real Checkout validator", () => {
  const node = checkoutPart({ texts: { guarantee: "", retry: "Try later" }, cross_unit: false });
  const original = JSON.stringify(node);
  const untouched = collect(load(node, { live: true }), spec.bindings, () => { throw new Error("read control"); }, () => { throw new Error("ran widget"); });
  expect(untouched).toEqual({ record: node, changed: false, paths: [] });
  expect(JSON.stringify(untouched.record)).toBe(original);
  const keys = KEYS_9A.filter(key => /^K9a-(0[1-9]|1[0-9]|2[0-35])$/.test(key.id));
  for (const key of keys) {
    const control = key.backs[0]!;
    const binding = spec.bindings[control];
    expect(binding, control).toMatchObject({ kind: "scalar", owner: "part", path: key.path, key: key.id });
    if (binding?.kind !== "scalar") throw new Error(control);
    const values = binding.valueMap?.filter(item => item.option !== binding.absentOption) ?? [
      { option: key.id === "K9a-25" ? nextId : binding.colour ? "accent" : key.type === "boolean" ? true : "Edited wording" },
    ];
    for (const choice of values) {
      const state = load(node, { live: true });
      touch(state, control);
      const result = collect(state, spec.bindings, () => choice.option, () => { throw new Error("ran widget"); });
      expect(result.paths, control).toEqual([key.path]);
      expect(result.record).toHaveProperty(key.path, "stored" in choice ? choice.stored : choice.option);
      expect(validateCheckout(result.record as typeof node), control).toEqual([]);
      expect(result.record).toMatchObject(node);
    }
  }
});

it("opens and saves a stored Checkout unchanged, then saves one grouped message without copying its siblings", async () => {
  const node = checkoutPart({ texts: { secure_checkout: "", pay: "Pay securely" }, pay_look: { card_brand_logos: false } });
  const bytes = JSON.stringify(node);
  const fetch = sources();
  const ui = panel(checkout, node, fetch);
  await idle();
  const groups = checkoutMessageGroups.filter(group => group.mode !== "one_tap");
  const ids = spec.bindings[checkout + "/content/offer-from"];
  if (ids?.kind !== "widget") throw new Error("Missing Checkout widget");
  const tables = ids.covers.filter(id => id.endsWith("-problems") || id.endsWith("/buttons-and-labels") || id.endsWith("/busy-please-wait") || id.endsWith("/paypro"));
  expect(tables).toHaveLength(groups.length);
  for (const [index, id] of tables.entries()) {
    const rows = ui.field(id.slice(checkout.length + 1)).querySelector("tbody")!.children;
    expect(rows.map(row => row.querySelector("th")!.textContent)).toEqual(groups[index]!.fields.map(field => field.label));
  }
  expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
  expect(JSON.stringify(ui.client.collect(node).record)).toBe(bytes);
  fetch.mockClear();
  expect(await ui.client.saveOwners()).toEqual(quiet);
  expect(fetch).not.toHaveBeenCalled();
  const input = ui.field("content/buttons-and-labels-9/buttons-and-labels").querySelectorAll("textarea")
    .find(input => input.getAttribute("aria-label") === "Pay button")!;
  expect(input.value).toBe("Pay securely");
  input.value = "Pay membership";
  input.fire("input");
  const edited = ui.client.collect(node);
  expect(edited).toEqual({ changed: true, record: checkoutPart({ ...node.props, texts: { secure_checkout: "", pay: "Pay membership" } }) });
  expect(validateCheckout(edited.record)).toEqual([]);
  // WI-37 (S0 row 2132 a, prototype's Checkout panel): "Show" is one switch per thing, no longer a chip.
  const summary = ui.field("content/show").querySelectorAll('input[role="switch"]').find(input => input.getAttribute("aria-label") === "Order summary")!;
  expect(summary.checked).toBe(true);
  summary.checked = false;
  summary.fire("change");
  expect(ui.client.collect(node).record).toEqual({ ...edited.record, props: { ...edited.record.props, show: { summary: false } } });
});

it("picks the funnel screen by public ID and inserts the registered tokens at their catalogue fields", async () => {
  const node = checkoutPart();
  const ui = panel(checkout, node, sources());
  await idle();
  const dest = ui.field("action/after-payment-go-to").querySelector("select")!;
  expect(dest.querySelectorAll("option").map(o => o.textContent)).toEqual(["Choose a screen", "Account"]);
  dest.value = nextId;
  dest.fire("change");
  const legal = ui.field("content/guarantee-and-legal/legal-line-above-pay").querySelector("select")!;
  legal.value = "{site name}";
  legal.fire("change");
  const result = ui.client.collect(node);
  expect(result.record).toEqual(checkoutPart({ after_payment: { after_payment_go: nextId }, pay_look: { legal_line_above: "{site name}" } }));
  expect(validateCheckout(result.record)).toEqual([]);
  const kept = checkoutPart({ after_payment: { after_payment_go: sectionId } });
  ui.client.select(kept);
  await idle();
  expect(dest.value).toBe(sectionId);
  expect(dest.querySelector('[data-insp-custom-kept]')!.textContent).toBe("Custom (kept)");
  expect(ui.client.collect(kept)).toEqual({ changed: false, record: kept });

  const planNode = checkoutPart({ show: { plans: true, payment: false } });
  const plan = panel(plans, planNode, sources());
  await idle();
  const tokens = plan.field("content/line-under-the-button-follows-the-picked-plan").querySelector("select")!;
  expect(tokens.querySelectorAll("option").slice(1).map(o => o.value)).toEqual(RENEWAL_LINE_TOKENS.map(t => t.value));
  tokens.value = RENEWAL_LINE_TOKENS[0].value;
  tokens.fire("change");
  expect(plan.client.collect(planNode).record).toEqual(checkoutPart({ ...planNode.props, plan_cards_look: { line_under_button: RENEWAL_LINE_TOKENS[0].value } }));
});

it("keeps a paid offer on an untouched add-on, edits its message and can explicitly select the paid source", async () => {
  const follow = { follow_payment: true };
  const node = checkoutPart({ mode: "one_tap", source: follow, texts: { skip: "", addon_owned: "Kept" } });
  const ui = panel(addon, node, sources());
  await idle();
  const source = ui.field("content/offer-from").querySelector("#l9-source")!;
  source.fire("focus");
  expect(source.value).toBe("follow_payment");
  expect(source.querySelectorAll("option").find(option => option.value === source.value)!.textContent).toBe("Same offer the visitor just paid with");
  expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
  const text = ui.field("content/add-on-messages-10/add-on-messages").querySelectorAll("textarea")
    .find(input => input.getAttribute("aria-label") === "Already owned")!;
  text.value = "Already unlocked";
  text.fire("input");
  const key = checkoutMessageGroups.find(group => group.mode === "one_tap")!.fields[0]!.key;
  expect(ui.client.collect(node).record).toEqual(checkoutPart({ ...node.props, texts: { skip: "", addon_owned: "Kept", [key]: "Already unlocked" } }));
  const savedOffer = checkoutPart({ mode: "one_tap" });
  ui.client.select(savedOffer);
  source.value = "follow_payment";
  source.fire("change");
  const edited = ui.client.collect(savedOffer);
  expect(edited.record).toEqual(checkoutPart({ ...savedOffer.props, source: follow }));
  expect(validateCheckout(edited.record)).toEqual([]);
});

it("selects actual add-on products from explicit and follow-payment offers, preserving sibling settings", async () => {
  for (const source of [{ offer: offerId }, { follow_payment: true }]) {
    const node = checkoutPart({ mode: "one_tap", source, picked_first: "coaching", texts: { skip: "Leave" } });
    const ui = panel(addon, node, sources());
    await idle();
    const select = ui.field("content/add-on").querySelector("select")!;
    expect(select.querySelectorAll("option").map(opt => opt.value)).toEqual(["coaching", "band"]);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    const picks = ui.field("content/visitor-picks").querySelectorAll("button");
    picks[0]!.click();
    expect(select.value).toBe("coaching");
    select.value = "band";
    select.fire("change");
    const edited = ui.client.collect(node);
    expect(edited.record).toEqual(checkoutPart({ ...node.props, products: ["band"] }));
    expect(validateCheckout(edited.record)).toEqual([]);
    picks[1]!.click();
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
  }
});

it("edits the existing-account rule on just the selected register cell and keeps its absent default on opening", async () => {
  const entry = "part-create-account";
  const connector = "00000000-0000-4000-8000-000000000040";
  const cell = { connector_id: connector, op: "register", fields: [], event: "" };
  const first = { ...cell, key: "signup", rules: { on_existing: "reset_password" } };
  const second = { ...cell, key: "retry", rules: {}, messages: { signup_failed: "Try later" } };
  const area = { v: 1, connectors: [{ id: connector, name: "App account", kind: "app_account",
    app_account: { base_url: "https://account.invalid" } }], plan: [{ moment: "email_given", cells: [first, second] }] };
  expect(validateConnectorsForSave(area)).toEqual([]);
  let saved = JSON.stringify(area);
  const request = vi.fn<Request>(async (url, init) => {
    if (url === "/api/admin/leadgen/quotes/17") return Response.json({ public_id: "registration" });
    if (url !== "/api/admin/leadgen/dyn/l11/quotes/registration/connectors") throw new Error(url);
    if (init?.method === "PUT") {
      expect(new Headers(init.headers).get("If-Match")).toBe('"v1"');
      expect(validateConnectorsForSave(JSON.parse(String(init.body)))).toEqual([]);
      saved = String(init.body);
    }
    return new Response(saved, { headers: { ETag: '"v1"' } });
  });
  const password = { type: "FreeTextQuestion", question_id: "password" };
  const ui = panel(entry, password, request);
  ui.client.populate(entry, password);
  const rule = ui.field("action/email-already-has-an-account");
  await vi.waitFor(() => expect(rule.querySelectorAll("select")).toHaveLength(2));
  const selects = rule.querySelectorAll("select");
  expect(selects.map(select => select.value)).toEqual(["reset_password", "reset_password"]);
  expect(ui.field("action/saves-to").querySelector("a")!.getAttribute("href")).toBe("/admin/leadgen/quotes/17/edit#tab=dyn-connectors");
  request.mockClear();
  expect(await ui.client.saveOwners()).toEqual(quiet);
  expect(request).not.toHaveBeenCalled();
  selects[1]!.value = "none";
  selects[1]!.fire("change");
  expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:connectors"], failed: [] });
  expect(JSON.parse(saved)).toEqual({ ...area, plan: [{ moment: "email_given", cells: [first, { ...second, rules: { on_existing: "none" } }] }] });
  expect(await ui.client.saveOwners()).toEqual(quiet);
  expect(request).toHaveBeenCalledTimes(1);
});

function popupPanel(rules: object[]) {
  let stored = JSON.stringify({ rules });
  const fetch = vi.fn<Request>(async (url, init) => {
    if (url.endsWith("/dyn/l12/flow?quote_id=17")) return Response.json({ rule_fields: [] });
    if (url.endsWith("/dyn/variables?quote_id=17")) return Response.json({ groups: [
      { group: "Timers", items: [{ id: "timer:deadline", label: "Offer deadline" }] },
    ] });
    if (url.endsWith("/quotes/17/funnels")) return Response.json({ items: [{ public_id: "lgf_sample", quote_id: 17 }] });
    if (!url.endsWith("/dyn/l7/settings?quote=17")) throw new Error(url);
    if (init?.method === "PUT") {
      const next = JSON.parse(String(init.body));
      expect(validatePopups(next)).toEqual([]);
      stored = JSON.stringify(next);
      return Response.json({ saved: true });
    }
    return Response.json({ ...JSON.parse(stored), screens: [{ section_public_id: nextId, name: "Account" }] });
  });
  const ui = panel(exit, { type: "HeaderBar", question_id: "heading" }, fetch);
  runInNewContext(studioRecordsScript(), ui.scope);
  return { ...ui, fetch, stored: () => stored };
}

it("saves only the addressed pop-up rule and sends no write on untouched or repeated Save", async () => {
  const rules = [
    { id: "first", popup: sectionId, trigger: { kind: "leave" }, exit: { never_right_after: false } },
    { id: "second", popup: sectionId, trigger: { kind: "back_press" }, once: false },
  ];
  const ui = popupPanel(rules);
  const fetch = ui.fetch;
  expect(await ui.client.openPopupRule("second")).toBe(true);
  await idle();
  fetch.mockClear();
  expect(ui.client.collectOwners()).toEqual([]);
  expect(await ui.client.saveOwners()).toEqual(quiet);
  expect(fetch).not.toHaveBeenCalled();
  expect(ui.stored()).toBe(JSON.stringify({ rules }));
  const colour = ui.field("style/panel-colour").querySelector("select")!;
  expect(colour.querySelectorAll("option").map(o => o.getAttribute("data-insp-colour")).filter(role => popupPanels.some(v => v === role))).toEqual(popupPanels);
  const input = ui.field("action/never-right-after-another-pop-up-was-declined").querySelector("input")!;
  input.checked = true;
  input.fire("change");
  const expected = { rules: [rules[0], { ...rules[1], exit: { never_right_after: true } }] };
  expect(ui.client.collectOwners()).toMatchObject([{ owner, paths: ["rules.1.exit.never_right_after"], record: expected }]);
  expect(await ui.client.saveOwners()).toEqual({ saved: [owner], failed: [] });
  expect(JSON.parse(ui.stored())).toEqual(expected);
  expect(await ui.client.saveOwners()).toEqual(quiet);
  expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(["PUT"]);
  const where = ui.field("action/on-screens").querySelector("[data-offer-screens]")!.querySelectorAll("button");
  expect(where.map(button => button.textContent)).toEqual(["Account"]);
  where[0]!.click();
  expect(ui.client.collectOwners()).toMatchObject([{ owner, paths: ["rules.1.where"] }]);
  expect(await ui.client.saveOwners()).toEqual({ saved: [owner], failed: [] });
  expect(JSON.parse(ui.stored())).toEqual({ rules: [rules[0], { ...expected.rules[1], where: [nextId] }] });
  expect(await ui.client.openPopupRule("first")).toBe(true);
  expect(input.checked).toBe(false);
});

it("edits the trigger and its condition on the selected rule, keeping typed operands until explicitly changed", async () => {
  const condition = { when: "device", op: "eq", value: "mobile" };
  const base = { id: "discount", popup: sectionId, trigger: { kind: "leave" }, show_when: condition };
  const ui = popupPanel([base]);
  await ui.client.openPopupRule(base.id);
  const when = ui.field("action/opens-when");
  const only = ui.field("action/only-when");
  const trigger = (label: string) => when.querySelectorAll("button").find(button => button.textContent === label)!;
  const clear = () => only.querySelectorAll("button").find(button => button.textContent === "Clear condition")!.click();
  const commit = async (expected: object) => {
    expect(await ui.client.saveOwners()).toEqual({ saved: [owner], failed: [] });
    expect(JSON.parse(ui.stored())).toEqual({ rules: [expected] });
    expect(await ui.client.saveOwners()).toEqual(quiet);
  };
  expect(trigger("Back press (phone)").getAttribute("aria-pressed")).toBe("true");
  expect(trigger("Leaving the page (desktop)").getAttribute("aria-pressed")).toBe("true");
  only.querySelectorAll("button").find(button => button.textContent === "Set condition")!.click();
  await idle();
  const carrier = only.querySelector("#lg-l7-cond-input")!;
  expect(JSON.parse(carrier.value)).toMatchObject({ groups: [{ field: "device", op: "eq", value: "mobile" }] });
  only.querySelector("[data-l7-cond-done]")!.click();
  expect(await ui.client.saveOwners()).toEqual(quiet);
  trigger("Leaving the page (desktop)").click();
  await commit({ ...base, trigger: { kind: "back_press" } });
  trigger("Time on screen").click();
  const seconds = when.querySelector("input");
  seconds!.value = "18";
  seconds!.fire("input");
  await commit({ ...base, trigger: { kind: "time_on_screen", seconds: 18 } });
  trigger("A timer ends").click();
  await idle();
  const timer = when.querySelector("select")!;
  expect(timer.querySelectorAll("option").map(option => option.textContent)).toContain("Offer deadline");
  timer.value = "timer:deadline";
  timer.fire("change");
  await commit({ ...base, trigger: { kind: "timer_end", timer: "timer:deadline" } });
  trigger("A condition").click();
  trigger("Set condition").click();
  await idle();
  const value = when.querySelector("#lg-l7-cond-input")!;
  value.value = JSON.stringify({ groups: [{ field: "device", op: "eq", value: "desktop" }] });
  value.fire("input");
  const predicate = { kind: "condition", condition: { when: "device", op: "eq", value: "desktop" } };
  await commit({ ...base, trigger: predicate });
  clear();
  await commit({ id: base.id, popup: base.popup, trigger: predicate });
});

it("keeps unsaved rule edits on their original rows through navigation and a failed Save", async () => {
  const rules = [
    { id: "first", popup: sectionId, trigger: { kind: "leave" }, exit: { never_right_after: true } },
    { id: "second", popup: sectionId, trigger: { kind: "manual" }, shape: "sheet" },
  ];
  const ui = popupPanel(rules);
  await ui.client.openPopupRule("first");
  const toggle = ui.field("action/never-right-after-another-pop-up-was-declined").querySelector("input")!;
  toggle.checked = false;
  toggle.fire("change");
  await ui.client.openPopupRule("second");
  await idle();
  const frequency = ui.field("action/how-often").querySelectorAll("button");
  frequency.find(button => button.textContent === "Every time")!.click();
  ui.fetch.mockResolvedValueOnce(new Response("Try again", { status: 503 }));
  expect(await ui.client.saveOwners()).toMatchObject({ saved: [], failed: [{ owner }] });
  expect(JSON.parse(ui.stored())).toEqual({ rules });
  expect(await ui.client.saveOwners()).toEqual({ saved: [owner], failed: [] });
  expect(JSON.parse(ui.stored())).toEqual({ rules: [
    { ...rules[0], exit: { never_right_after: false } }, { ...rules[1], once: false },
  ] });
  expect(await ui.client.saveOwners()).toEqual(quiet);
});

it("keeps a screen missing from the picker until the operator explicitly replaces it", async () => {
  const rule = { id: "exit", popup: sectionId, trigger: { kind: "leave" }, where: ["lgs_retired"] };
  const ui = popupPanel([rule]);
  await ui.client.openPopupRule(rule.id);
  const screens = ui.field("action/on-screens").querySelector("[data-offer-screens]")!;
  const [current, kept] = screens.querySelectorAll("button");
  expect(kept!.textContent).toBe("Custom (kept)");
  expect(kept!.getAttribute("aria-pressed")).toBe("true");
  expect(await ui.client.saveOwners()).toEqual(quiet);
  expect(JSON.parse(ui.stored())).toEqual({ rules: [rule] });
  kept!.click();
  current!.click();
  expect(await ui.client.saveOwners()).toEqual({ saved: [owner], failed: [] });
  expect(JSON.parse(ui.stored())).toEqual({ rules: [{ ...rule, where: [nextId] }] });
});

// Integration brief step 26 (C-15): "Only when" (Opens when widget) and "Show when" (pop-up rule widget) edit the same
// rule field; an edit in either redraws the other, and the other row keeps its own edits (the trigger).
it("Only when and Show when show the same condition after an edit in either; the trigger edit survives", async () => {
  const condition = { when: "device", op: "eq", value: "mobile" };
  const base = { id: "discount", popup: sectionId, trigger: { kind: "leave" }, show_when: condition };
  const ui = popupPanel([base]);
  await ui.client.openPopupRule(base.id);
  await idle();
  const only = () => ui.field("action/only-when");
  const show = () => ui.field("action/show-when");
  const clearIn = (field: ReturnType<typeof only>) => field.querySelectorAll("button").find(b => b.textContent === "Clear condition")!;
  expect(clearIn(only()).hidden).toBe(false);
  expect(clearIn(show()).hidden).toBe(false);
  // A trigger edit in the Opens when widget, then Show when cleared in the pop-up rule widget.
  ui.field("action/opens-when").querySelectorAll("button").find(b => b.textContent === "Time on screen")!.click();
  const seconds = ui.field("action/opens-when").querySelector("input")!;
  seconds.value = "12";
  seconds.fire("input");
  clearIn(show()).click();
  await idle();
  expect(clearIn(only()).hidden).toBe(true);
  expect(only().querySelector("output")!.textContent).toBe("Always");
  // The redrawn Opens when still shows (and saves) the trigger edit.
  expect(ui.field("action/opens-when").querySelector("input")!.value).toBe("12");
  expect(await ui.client.saveOwners()).toEqual({ saved: [owner], failed: [] });
  expect(JSON.parse(ui.stored())).toEqual({ rules: [{ id: base.id, popup: base.popup, trigger: { kind: "time_on_screen", seconds: 12 } }] });
  // Back: Clear in Only when redraws Show when as Always.
  const again = popupPanel([base]);
  await again.client.openPopupRule(base.id);
  await idle();
  clearIn(again.field("action/only-when")).click();
  await idle();
  expect(again.field("action/show-when").querySelector("output")!.textContent).toBe("Always");
  expect(clearIn(again.field("action/show-when")).hidden).toBe(true);
});

// Integration brief step 26: the paywall Checkout rows read the screens of the OPEN rule's "On screens", not the
// first rule of the pop-up.
it("reads the paywall Checkout from the open rule's screens", async () => {
  const rules = [
    { id: "first", popup: sectionId, trigger: { kind: "leave" }, where: ["lgs_first_paywall"] },
    { id: "second", popup: sectionId, trigger: { kind: "back_press" }, where: ["lgs_second_paywall"] },
  ];
  const ui = popupPanel(rules);
  expect(await ui.client.openPopupRule("second")).toBe(true);
  await idle();
  await idle();
  const urls = ui.fetch.mock.calls.map(([url]) => String(url));
  expect(urls).toContain("/api/admin/leadgen/sections/lgs_second_paywall");
  expect(urls).not.toContain("/api/admin/leadgen/sections/lgs_first_paywall");
});

// Integration brief step 26: Look for the whole funnel takes the OPEN rule's look.
it("Use this look for every part of this kind copies the open rule's shape and panel to every exit offer", async () => {
  const rules = [
    { id: "first", popup: sectionId, trigger: { kind: "leave" }, shape: "card" },
    { id: "second", popup: sectionId, trigger: { kind: "back_press" }, shape: "sheet", panel: popupPanels[0] },
  ];
  const ui = popupPanel(rules);
  expect(await ui.client.openPopupRule("second")).toBe(true);
  await idle();
  const confirm = vi.fn(() => true);
  Object.assign(ui.scope.window ?? {}, { confirm });
  ui.field("style/look-for-the-whole-funnel").querySelectorAll("button")
    .find(button => button.textContent === "Use for whole funnel")!.click();
  expect(await ui.client.saveOwners()).toEqual({ saved: [owner], failed: [] });
  expect(JSON.parse(ui.stored())).toEqual({ rules: [{ ...rules[0], shape: "sheet", panel: popupPanels[0] }, rules[1]] });
});
