import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorWidgets, widgetServerHtml } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import "../src/admin/leadgen/inspector/widgets/checkout";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { mediaUrl } from "../src/public/view-models/media-url";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const owner = "quote-area:connectors";
const accountEntry = "part-create-account";
const messagesId = accountEntry + "/content/messages-6/messages";
const waitId = accountEntry + "/action/wait-at-most";
const checkoutId = "part-checkout/content/offer-from";
const accountPaths = ["plan[].cells[op=register].messages", "plan[].cells[op=register].wait_s"];
const checkoutPaths = [
  "props.source", "props.mode", "props.show.plans", "props.show.summary", "props.show.payment", "props.show.guarantee",
  "props.plans_look", "props.price_shown", "props.show_save_line", "props.cross_unit", "props.show_day_total",
  "props.only_on_discount", "props.popular_text", "props.texts", "props.dyn.vars.spans", "props.timed_list",
  "props.items", "props.products", "props.picked_first", "props.most_popular", "props.picked_first_by_variant",
];
const api = "/api/admin/leadgen";
const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const location = new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2");
type Part = { type: string; question_id: string; props: Record<string, unknown>; children?: Part[] };
type Request = (url: string, init?: RequestInit) => Promise<Response>;
interface Inspector {
  populate(entry: string, part: object): void;
  collect<T>(part: T): { record: T; changed: boolean };
  collectOwners(): { owner: string; paths: string[] }[];
  saveOwners(): Promise<{ saved: string[]; failed: { owner: string; message: string }[] }>;
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function widget(id: string) {
  const def = inspectorWidgets().find(item => item.id === id);
  if (!def) throw new Error("Missing inspector widget " + id);
  return def;
}

// Supply the two downstream catalogue bindings while exercising the shipped renderer and binder.
function panel(entry: string, quoteId: number | null, fetch: Request, fallbackQuote?: string) {
  const checkout = entry === "part-checkout";
  const id = checkout ? checkoutId : messagesId;
  const def = widget(checkout ? "checkout" : "account-messages");
  const binding: WidgetBinding = { kind: "widget", widget: def.id, owns: def.owns,
    covers: checkout ? [id] : [id, waitId], owner: checkout ? "part" : owner };
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "9a", entries: [entry], bindings: { [id]: binding }, pending: [] }]);
  const html = renderInspectorV2({ sectionPublicId: null, quoteId, live: true }, { entries: [entry] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  if (fallbackQuote) document.body!.setAttribute("data-lg-quote-id", fallbackQuote);
  const window = { addEventListener() {}, location, __LG_INSPECTOR__: undefined as unknown as Inspector, __LG_STUDIO_DYN__: {
    _groups: Object.create(null) as Record<string, unknown>,
    group(key: string, impl: unknown) { this._groups[key] = impl; },
  } };
  const scope = { window, document, location, URLSearchParams, fetch, Event, console, mediaSrc: mediaUrl };
  if (checkout) runInNewContext(dynInspectorGroups().find(group => group.key === "checkout")!.script, scope);
  runInNewContext(inspectorClientScript(), scope);
  const slot = document.querySelector('[data-insp-widget-slot="' + def.id + '"]')!;
  return { document, slot, client: window.__LG_INSPECTOR__ };
}

function database() {
  const db = createDb();
  const bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "checkout-widget-test-key" };
  const { ctx, promises } = ctxCapture();
  onTestFinished(async () => { try { await Promise.all(promises); } finally { db.close(); } });
  const request: Request = async (url, init) => admin.request(url, init, bindings, ctx);
  const save = (path: string, method: string, value: unknown) => request(path, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(value),
  });
  return { db, request, save };
}

function edit(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
}

const checkoutSources: Request = async url => {
  if (url !== api + "/dyn/l8/checkout-sources") throw new Error("Unexpected checkout read " + url);
  return Response.json({ auctions: [], offers: [{ id: offer, name: "Walking", products: [
    { key: "week", name: "One week", addon: false }, { key: "extra", name: "Extra week", addon: true },
  ] }] });
};

it("registers the Checkout group once, with its plans form, and the quote-area Messages widget", () => {
  expect(inspectorWidgets().filter(def => def.source.kind === "dyn-group" && def.source.groupKey === "checkout"))
    .toEqual([{ id: "checkout", lane: "9a", owns: checkoutPaths, source: { kind: "dyn-group", groupKey: "checkout" } }]);
  const registered = dynInspectorGroups().find(group => group.key === "checkout")!;
  expect(widgetServerHtml(widget("checkout"))).toBe(registered.html());
  expect(registered.html()).toContain("data-l9-plans-settings");
  expect(widget("account-messages")).toMatchObject({ lane: "9a", owns: accountPaths, source: { kind: "script" } });
});

async function proveCheckout(part: Part) {
  expect(validateCheckout(part)).toEqual([]);
  const original = JSON.stringify(part);
  const { client, slot } = panel("part-checkout", null, checkoutSources);
  client.populate("part-checkout", part);
  await new Promise(resolve => setImmediate(resolve));
  expect(slot.querySelector("[data-l9-plans-settings] #l9-picked-first")).toBeTruthy();
  expect(slot.querySelector("[data-dyn-var-target]")!.closest('[data-dyn-group="checkout"]')).toBe(slot);
  expect(slot.querySelector("#l9-mode")!.value).toBe(part.props.mode ?? "buy");
  const untouched = client.collect(part);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(original);
  const look = part.props.plans_look === "cards" ? "list" : "cards";
  edit(slot.querySelector("#l9-plans-look")!, look);
  const touched = client.collect(part);
  const expected: Part = JSON.parse(original);
  expected.props.plans_look = look;
  expect(touched.changed).toBe(true);
  expect(JSON.stringify(touched.record)).toBe(JSON.stringify(expected));
  expect(validateCheckout(touched.record)).toEqual([]);
}

// The W0 export currently contains no Checkout components. Exercise any delivered
// examples when present, and always round-trip real section rows via the admin router.
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
function checkoutParts(parts: Part[]): Part[] {
  return parts.flatMap(part => [...(part.type === "Checkout" ? [part] : []), ...checkoutParts(part.children ?? [])]);
}
const liveRows: Part[] = existsSync(liveCopy)
  ? (JSON.parse(readFileSync(liveCopy, "utf8")) as { content_json: string | null }[])
    .flatMap(row => checkoutParts(JSON.parse(row.content_json || "{}")?.components ?? [])) : [];

it.skipIf(!liveRows.length)("round-trips the W0 Checkout rows byte for byte before editing one path", async () => {
  for (const row of liveRows) await proveCheckout(row);
});

it.each([
  { name: "Buy", props: { mode: "buy", source: { offer } } },
  { name: "One tap", props: { mode: "one_tap", source: { offer } } },
  { name: "Follow the payment", props: { mode: "one_tap", source: { follow_payment: true } } },
  { name: "explicit off settings", props: { mode: "buy", source: { offer }, cross_unit: false,
    show_day_total: false, only_on_discount: false } },
  { name: "explicit product list", props: { mode: "buy", source: { offer }, products: ["week"] } },
])("round-trips a saved $name Checkout and validates its single edited path", async ({ props }) => {
  const { request, save } = database();
  const part = { type: "Checkout", question_id: "walking_plans", props: { ...props,
    texts: { guarantee: "Your saved guarantee" }, items: { retired: { name: "Original name" } } } };
  const res = await save(api + "/sections", "POST", { section_name: "Walking plans", activity: "quote_funnel",
    vertical: "life", headline_text: "Choose a plan", content_json: JSON.stringify({ components: [part] }) });
  expect(res.status).toBe(201);
  const row = await res.json() as { public_id: string };
  const stored = await request(api + "/sections/" + row.public_id);
  expect(stored.status).toBe(200);
  const section = await stored.json() as { content_json: { components: Part[] } };
  await proveCheckout(section.content_json.components[0]!);
});

it("retains the loaded representation after reverting displayed Checkout defaults and off settings", async () => {
  const part = { type: "Checkout", question_id: "plans", props: { source: { offer }, cross_unit: false } };
  const { client, slot } = panel("part-checkout", null, checkoutSources);
  client.populate("part-checkout", part);
  await new Promise(resolve => setImmediate(resolve));
  const tick = slot.querySelector("#l9-cross-unit")!;
  const look = slot.querySelector("#l9-plans-look")!;
  tick.checked = true;
  tick.fire("change");
  edit(look, "cards");
  expect(client.collect(part)).toMatchObject({ changed: true, record: { props: { cross_unit: true, plans_look: "cards" } } });
  tick.checked = false;
  tick.fire("change");
  edit(look, "theme");
  expect(client.collect(part)).toEqual({ changed: false, record: part });
});

it("collects plan copy, derived picture text, picker spans and payment wording through repeated edits", async () => {
  const part = { type: "Checkout", question_id: "plans", props: { source: { offer }, products: ["week"],
    items: { week: { media: "2026/12/07/week.webp", media_alt: "Saved week", name: "Saved week" } },
    texts: { total: "Your total", guarantee: "Kept" },
    dyn: { vars: { spans: { saved: { var: "answer:old" } } } } } };
  const { client, slot } = panel("part-checkout", null, checkoutSources);
  client.populate("part-checkout", part);
  await new Promise(resolve => setImmediate(resolve));
  const name = slot.querySelector('[data-l9-item="week"] [data-l9-copy="name"] textarea')!;
  edit(name, "Walking week");
  expect(client.collect(part).record.props.items.week).toEqual({ ...part.props.items.week, name: "Walking week", media_alt: "Walking week" });
  edit(slot.querySelector("#l9-payment-retry")!, "Retry payment");
  const total = slot.querySelector("#l9-total")!;
  total.setAttribute("data-dyn-spans", JSON.stringify({ new: { var: "answer:goal" } }));
  edit(total, "Your {{v:new}} total");
  const changed = client.collect(part);
  expect(changed.record.props).toEqual({ ...part.props,
    items: { week: { ...part.props.items.week, name: "Walking week", media_alt: "Walking week" } },
    texts: { total: "Your {{v:new}} total", guarantee: "Kept", payment_retry: "Retry payment" },
    dyn: { vars: { spans: { saved: { var: "answer:old" }, new: { var: "answer:goal" } } } },
  });
  expect(validateCheckout(changed.record)).toEqual([]);
  expect(client.collect(part)).toEqual(changed);
  const shown = slot.querySelector('#l9-show-product-week')!;
  shown.checked = false;
  shown.fire("change");
  expect(client.collect(part).record.props.products).toEqual([]);
});

const account = "00000000-0000-4000-8000-000000000039";
function area(): ConnectorsArea {
  return { v: 1, connectors: [{ id: account, name: "App account", kind: "app_account",
    app_account: { base_url: "https://account.invalid" } }], plan: [
    { moment: "email_given", cells: [
      { key: "profile", connector_id: account, op: "profile", event: "", fields: [], rules: {} },
      { key: "email.signup", connector_id: account, op: "register", event: "", fields: [],
        rules: { on_existing: "reset_password" }, messages: { signup_failed: "Try again", taking_too_long: "Hold on" } },
    ] },
    { moment: "button_tapped", cells: [{ key: "button.signup", connector_id: account, op: "register", event: "",
      fields: [], rules: {}, messages: { already_has_account: "Open your email" }, wait_s: 27 }] },
  ] };
}

const noChanges = { saved: [], failed: [] };
const saved = { saved: [owner], failed: [] };
async function accountEditor(initial = area(), usePublicId = false) {
  const { db, request, save } = database();
  const created = await save(api + "/quotes", "POST", { quote_name: "Membership", activity: "quote_funnel", verticals: ["life"] });
  expect(created.status).toBe(201);
  const quote = await created.json() as { id: number; public_id: string };
  await markNewerEngine(db); // CR-S2-8: the Funnel connections area (sign-up messages) is a newer-engine feature
  const path = api + "/dyn/l11/quotes/" + quote.public_id + "/connectors";
  expect((await save(path, "PUT", initial)).status).toBe(200);
  const requests: { url: string; method: string; tag: string | null; status: number; responseTag: string | null }[] = [];
  const fetch: Request = async (url, init) => {
    const res = await request(url, init);
    requests.push({ url, method: init?.method ?? "GET", tag: new Headers(init?.headers).get("If-Match"),
      status: res.status, responseTag: res.headers.get("ETag") });
    return res;
  };
  const ui = panel(accountEntry, usePublicId ? null : quote.id, fetch, usePublicId ? quote.public_id : undefined);
  const part = { type: "EmailInputQuestion", question_id: "account_email" };
  ui.client.populate(accountEntry, part);
  const field = ui.document.querySelector('[data-insp-control="' + messagesId + '"]')!;
  await vi.waitFor(() => expect(field.hasAttribute("data-insp-unavailable")).toBe(false));
  const selector = (root: MiniNode, label: string) => root.querySelectorAll("input, textarea")
    .filter(input => input.getAttribute("aria-label") === label);
  const waits = () => selector(ui.document.querySelector('[data-insp-tab="Content"]')!, "Wait at most");
  const inputs = (label: string) => selector(ui.slot, label);
  const stored = () => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
    .get(quote.id) as { json: string }).json;
  return { ...ui, inputs, waits, requests, quote, path, part, stored, remotePut: (next: ConnectorsArea) => save(path, "PUT", next) };
}

it("loads each moment, preserves placeholders, and saves just one message with the GET ETag", async () => {
  const initial = area();
  const ui = await accountEditor(initial);
  expect(ui.requests.map(r => r.url)).toEqual([api + "/quotes/" + ui.quote.id, ui.path]);
  const tag = ui.requests[1]!.responseTag;
  expect(tag).toBeTruthy();
  expect(ui.slot.querySelectorAll("legend").map(el => el.textContent)).toEqual(["Email given", "Button tapped"]);
  expect(ui.slot.querySelectorAll("thead").map(el => el.querySelectorAll("th").map(th => th.textContent)))
    .toEqual([["Shown when", "Text"], ["Shown when", "Text"]]);
  expect(ui.inputs("Sign-up failed").map(el => el.value)).toEqual(["Try again", ""]);
  expect(ui.inputs("Sign-up failed")[1]!.getAttribute("placeholder")).toBe("Registration failed. Please try again.");
  expect(ui.inputs("Email already has an account")[1]!.value).toBe("Open your email");
  expect(ui.inputs("Taking too long")[0]!.value).toBe("Hold on");
  expect(ui.inputs("PayPro order still pending")).toHaveLength(2);
  expect(ui.inputs("Passwords differ")).toHaveLength(0);
  expect(ui.inputs("Password too short")).toHaveLength(0);
  expect(ui.waits().map(input => input.value)).toEqual(["", "27"]);
  expect(ui.waits()[0]!.getAttribute("placeholder")).toBe("15");
  ui.requests.length = 0;
  expect(ui.client.collectOwners()).toEqual([]);
  expect(await ui.client.saveOwners()).toEqual(noChanges);
  expect(ui.requests).toEqual([]);
  const before = ui.stored();
  edit(ui.inputs("PayPro order still pending")[0]!, "Draft");
  edit(ui.inputs("PayPro order still pending")[0]!, "");
  expect(ui.client.collectOwners()).toEqual([]);
  expect(await ui.client.saveOwners()).toEqual(noChanges);
  expect(ui.requests).toEqual([]);
  expect(ui.stored()).toBe(before);
  edit(ui.inputs("Sign-up failed")[0]!, "Please try another time.");
  expect(ui.client.collect(ui.part)).toEqual({ record: ui.part, changed: false });
  expect(ui.client.collectOwners()).toMatchObject([{ owner, paths: [accountPaths[0]] }]);
  expect(await ui.client.saveOwners()).toEqual(saved);
  expect(ui.requests).toMatchObject([{ url: ui.path, method: "PUT", tag, status: 200 }]);
  expect(ui.stored()).toBe(before.replace('"signup_failed":"Try again"', '"signup_failed":"Please try another time."'));
  expect(ui.inputs("Sign-up failed")[0]!.value).toBe("Please try another time.");
  expect(ui.client.collectOwners()).toEqual([]);
  ui.requests.length = 0;
  expect(await ui.client.saveOwners()).toEqual(noChanges);
  expect(ui.requests).toEqual([]);
});

it("clears the last override, renews an untagged PUT on the next edit, and keeps the other register cell", async () => {
  const ui = await accountEditor(area(), true);
  expect(ui.requests.map(r => r.url)).toEqual([ui.path]);
  const expected = JSON.parse(ui.stored()) as ConnectorsArea;
  edit(ui.inputs("Email already has an account")[1]!, "");
  expect(await ui.client.saveOwners()).toEqual(saved);
  delete expected.plan[1]!.cells[0]!.messages;
  expect(ui.stored()).toBe(JSON.stringify(expected));
  ui.requests.length = 0;
  edit(ui.waits()[0]!, "120");
  expect(ui.client.collectOwners()).toMatchObject([{ owner, paths: [accountPaths[1]] }]);
  expect(await ui.client.saveOwners()).toEqual(saved);
  expected.plan[0]!.cells[1]!.wait_s = 120;
  expect(ui.stored()).toBe(JSON.stringify(expected));
  expect(ui.requests.map(r => r.method)).toEqual(["GET", "PUT"]);
  expect(ui.requests[0]!.responseTag).toBeTruthy();
  expect(ui.requests[1]!.tag).toBe(ui.requests[0]!.responseTag);
});

it("shows the real validator's refusal on the offending row and keeps the edit pending for correction", async () => {
  const ui = await accountEditor();
  const before = ui.stored();
  const input = ui.inputs("Sign-up failed")[1]!;
  edit(input, "🌱".repeat(121));
  const reason = "Enter a message of up to 120 characters.";
  expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [{ owner, message: reason, status: 400 }] });
  expect(input.closest("tr")!.textContent).toContain(reason);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(ui.inputs("Sign-up failed")[0]!.closest("tr")!.textContent).not.toContain(reason);
  expect(ui.stored()).toBe(before);
  expect(ui.client.collectOwners()).toMatchObject([{ owner, paths: [accountPaths[0]] }]);
  edit(input, "🌱".repeat(120));
  expect(await ui.client.saveOwners()).toEqual(saved);
  expect(ui.slot.textContent).not.toContain(reason);
});

it("shows the wait validator's message on its Action input without changing either register cell", async () => {
  const ui = await accountEditor();
  const before = ui.stored();
  const input = ui.waits()[1]!;
  edit(input, "1.5");
  const reason = "Enter a whole number of seconds from 1 to 120.";
  expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [{ owner, message: reason, status: 400 }] });
  expect(input.parentNode!.textContent).toContain(reason);
  expect(ui.stored()).toBe(before);
  edit(input, "");
  expect(await ui.client.saveOwners()).toEqual(saved);
  const expected = JSON.parse(before) as ConnectorsArea;
  delete expected.plan[1]!.cells[0]!.wait_s;
  expect(ui.stored()).toBe(JSON.stringify(expected));
});

it("returns the real 412, keeps the pending message and preserves the concurrent writer's bytes", async () => {
  const ui = await accountEditor();
  const staleTag = ui.requests[1]!.responseTag;
  const concurrent = area();
  concurrent.plan[0]!.cells.reverse();
  expect((await ui.remotePut(concurrent)).status).toBe(200);
  const before = ui.stored();
  ui.requests.length = 0;
  edit(ui.inputs("Sign-up failed")[0]!, "Local edit");
  const refused = { saved: [], failed: [{ owner, message: "The connector settings changed. Reload and try again." }] };
  expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [{ ...refused.failed[0], status: 412 }] });
  expect(ui.requests).toMatchObject([{ method: "PUT", tag: staleTag, status: 412 }]);
  expect(ui.stored()).toBe(before);
  expect(ui.inputs("Sign-up failed")[0]!.value).toBe("Local edit");
  expect(ui.client.collectOwners()).toMatchObject([{ owner, paths: [accountPaths[0]] }]);
  ui.requests.length = 0;
  expect(await ui.client.saveOwners()).toEqual(refused);
  expect(ui.requests.filter(r => r.method === "PUT")).toEqual([]);
  expect(ui.stored()).toBe(before);
});

it("links to the quote's Funnel connections when there is no app-account register cell", async () => {
  const initial = area();
  initial.plan = [{ moment: "email_given", cells: [initial.plan[0]!.cells[0]!] }];
  const ui = await accountEditor(initial);
  expect(ui.slot.textContent.trim()).toBe("No app account sign-up in Funnel connections yet");
  expect(ui.slot.querySelector('a')!.getAttribute("href")).toBe("/admin/leadgen/quotes/" + ui.quote.public_id + "/edit#tab=dyn-connectors");
  expect(ui.slot.querySelectorAll("textarea, input")).toHaveLength(0);
  ui.requests.length = 0;
  expect(await ui.client.saveOwners()).toEqual(noChanges);
  expect(ui.requests).toEqual([]);
});

it("disables the rows with the Studio reason and sends zero requests when opened without a quote", async () => {
  const fetch = vi.fn<Request>();
  const ui = panel(accountEntry, null, fetch);
  ui.client.populate(accountEntry, { type: "EmailInputQuestion" });
  await Promise.resolve();
  const field = ui.document.querySelector('[data-insp-control="' + messagesId + '"]')!;
  // X3: said only when no funnel uses the section (studio-records.ts resolves it otherwise, ruling C-9).
  expect(field.getAttribute("data-insp-unavailable")).toBe("No funnel uses this section yet. Add it to a funnel to change this.");
  const inputs = ui.slot.querySelectorAll("textarea, input");
  expect(inputs).toHaveLength(4);
  expect(inputs.every(input => input.disabled)).toBe(true);
  expect(ui.client.collectOwners()).toEqual([]);
  expect(await ui.client.saveOwners()).toEqual(noChanges);
  expect(fetch).not.toHaveBeenCalled();
});
