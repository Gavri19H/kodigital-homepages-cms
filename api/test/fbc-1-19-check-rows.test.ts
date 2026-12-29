import { fixtureRevision } from "./helpers/variables-fixture";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { checkQuoteProblems, loadCheckModel, runCheck } from "../src/admin/leadgen/dynamic/check";
import type { Env } from "../src/env";
import type { Problem } from "../src/public/leadgen/designs/theme";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { __resetDynamicRegistryForTests, dynProductOfferReader } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Funnel = Id & { variants: Id[] };
type Quote = Id & { quote_name: string; funnels: Funnel[] };
let sqlite: SqliteDb;
let env: Env;
let quote: Quote;
let funnel: Funnel;
let variant: Id;

async function request<T = Id>(method: string, path: string, body: unknown, status = 200): Promise<T> {
  const response = await admin.request("/api/admin" + path, {
    method, headers: { "content-type": "application/json", ...await fixtureRevision(method, path, () => admin.request("/api/admin" + path, {}, env)) }, body: JSON.stringify(body),
  }, env);
  const data = await response.text();
  expect(response.status, method + " " + path + " " + data.slice(0, 1200)).toBe(status);
  return JSON.parse(data) as T;
}

function save<T = Id>(method: string, path: string, body: unknown, status = 200): Promise<T> {
  return request<T>(method, "/leadgen" + path, body, status);
}

const next = { type: "ContinueButton", question_id: "next" };
const copy = (text: string) => ({ type: "TextBlock", question_id: "copy", props: { text } });
const stack = (...children: unknown[]) => ({ type: "Stack", question_id: "group", children });
const open = (target: Id) => ({ ...next, props: { dyn: { button_action: { do: "popup_open", popup: target.public_id } } } });
const timerMessage = "A timer discount is waiting for a timer: the price list is kept; pick a timer";

function newQuote(name: string) {
  return save<Quote>("POST", "/quotes", { quote_name: name, activity: "quote_funnel", verticals: ["finance"] }, 201);
}
function section(name: string, components: unknown[] = [next], settings: Record<string, unknown> = {}) {
  return save("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance", status: "active",
    content_json: { components }, ...settings,
  }, 201);
}
function edit(section: Id, ...components: unknown[]) {
  return save("PATCH", "/sections/" + section.public_id, { content_json: { components } });
}
function place(sections: Id[], version = variant) {
  return save("PUT", "/variants/" + version.public_id, {
    pages: sections.map(s => ({ slots: [{ kind: "fixed", section_id: s.public_id }] })),
  });
}
function shared(section: Id) {
  return save("PUT", "/quotes/" + quote.public_id + "/shared-page", {
    slots: [{ kind: "fixed", section_id: section.public_id }],
  });
}
function popups(target: Id, kind: "manual" | "leave" = "manual", owner = quote) {
  void markNewerEngine(sqlite, owner.funnels[0]!.public_id); // CR-S2-8: pop-up rules are a newer-engine feature (node:sqlite writes it at once, before the save)
  return save("PUT", "/dyn/l7/settings?quote=" + owner.public_id, {
    rules: [{ id: "details", popup: target.public_id, trigger: { kind }, where: [], once: true }],
  });
}
function variables(start: Id, ...ids: string[]) {
  return save("PUT", "/dyn/l1/variables?quote_id=" + quote.public_id, {
    v: 1, calcs: [], samples: {}, timers: ids.map(id => ({ id, label: "Countdown", start: start.public_id, seconds: 20 })),
  });
}
function membership() {
  return save<{ id: string }>("POST", "/dyn/l8/offers", {
    name: "Membership", provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
    products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900,
      interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
  }, 201);
}

async function readOnly<T>(read: () => Promise<T>): Promise<T> {
  const changes = () => sqlite.prepare("SELECT total_changes() AS count").get();
  const before = changes();
  sqlite.prepare("PRAGMA query_only = ON").run();
  try {
    return await read();
  } finally {
    sqlite.prepare("PRAGMA query_only = OFF").run();
    expect(changes()).toEqual(before);
  }
}
const problems = () => readOnly(() => checkQuoteProblems(env.DB, quote, env));

const emailMessage = "This offer pays with the visitor’s email, but no earlier screen asks for it: buyers see “Please enter your email before checking out” and cannot pay. Add an email question before this checkout.";

function problem(key: string, severity: Problem["severity"], message: string, section: Id, qid?: string, tab?: string): Problem {
  return { path: "activation.check." + key, scope: qid ? "component" : "section", severity, message,
    fix_url: "/admin/leadgen/sections/" + section.public_id + "/edit" + (qid ? "?q=" + qid + "&tab=content" : tab ? "?tab=" + tab : "") };
}

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  sqlite = createDb();
  env = sqliteEnv(sqlite);
  quote = await newQuote("Publish checks");
  funnel = quote.funnels[0]!;
  variant = funnel.variants[0]!;
  await markNewerEngine(sqlite, funnel.public_id); // CR-S2-8: the checked parts (timed screens, pop-ups, Checkout) are newer-engine features
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); sqlite.close(); }
});

it("returns the publish rows and applies live levels to the specific section or part", async () => {
  await markNewerEngine(sqlite, funnel.public_id); // CR-S2-6: the checked parts (Checkout, timed list) are newer-engine features
  const welcome = await section("Welcome");
  const details = await section("Details");
  const back = await section("Previous answers");
  const plans = await section("Plans");
  await shared(welcome);
  await place([details, back, plans]);
  expect(await problems()).toEqual([]);

  // Activate the clean quote through today's gate, then make the edits an operator could make on that live quote.
  const { resource: site } = await request<{ resource: { id: string } }>("POST", "/sites",
    { name: "Preview", domain: "check-rows.example", vertical_slug: "finance" }, 201);
  const activation = `/quotes/${quote.public_id}/activation/${site.id}`;
  await save("PUT", activation, { enabled: true, slug: "check-rows" });
  const offer = await membership();
  await edit(details, copy("Details"));
  await edit(plans, stack(copy("{{v:missing}}"), { type: "Checkout", question_id: "pay", props: {
    source: { offer: offer.id }, timed_list: { list: "discount", timer: "t1" },
  } }));
  await save("PUT", "/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1, screens: [{
    section: back.public_id, show_when: { match: "all", conditions: [{ when: "dyn:l12:opened_with_back", op: "eq", value: "yes" }] },
  }] });
  const help = await section("Help", [copy("Details")], { display_mode: "popup" });
  await popups(help);

  const deadEnd = problem(`dead_end.${details.public_id}.${funnel.public_id}.${variant.public_id}`,
    "error", "Screen 2 has no way forward", details, undefined, "timing");
  const backOnly = problem("back_only." + back.public_id, "error", "Screen 3 can only go back", back, undefined, "show%20when");
  const neverOpens = problem("popup_never_opens." + help.public_id, "error", "Pop-up “Help” never opens: no trigger", help, undefined, "content");
  const rawCode = problem(`raw_code.${plans.public_id}.copy.0`, "error", "“{{v:missing}}” is not a known value", plans, "copy");
  const keys = problem(`payment_keys.${plans.public_id}.pay`, "error", "Checkout offer has no payment keys (Membership)", plans, "pay");
  // contract B20, L9b-25: this saved offer's price and app plan have never been checked.
  const idPath = `provider_id.${plans.public_id}.pay.${offer.id}.products[0].`;
  const ids = [
    problem(idPath + "provider_ref", "warning", "Price “price_four_weeks” has not been checked yet (offer Membership, plan Four weeks)", plans, "pay"),
    problem(idPath + "app_plan_id", "warning", "Plan “four_weeks” has not been checked yet (offer Membership, plan Four weeks)", plans, "pay"),
  ];
  const timer = problem(`timer_waiting.${plans.public_id}.pay`, "warning", timerMessage, plans, "pay");
  // R2-3 ruling: the Membership offer pays by email and no earlier screen asks for it.
  const email = problem(`email_identity_before_checkout.${funnel.public_id}.${plans.public_id}.pay`, "warning", emailMessage, plans, "pay");
  const old = (row: Problem) => ({ ...row, severity: "warning", message: "Old finding on a live funnel: " + row.message });
  expect(await problems()).toEqual([old(deadEnd), old(backOnly), neverOpens, old(rawCode), keys, ...ids, email,
    problem("live_change.engine", "warning", "This switches the page to the new page engine", plans), timer]);

  await save("PUT", activation, { enabled: false, slug: "check-rows" });
  expect(await problems()).toEqual([deadEnd, backOnly, neverOpens, rawCode, keys, ...ids, email, timer]);
});

it("loads stored page ids, alternative slot candidates and section settings in shared and variant order", async () => {
  const intro = await section("Intro");
  const second = await section("Second choice");
  const first = await section("First choice", [next], {
    display_mode: "screen", continue_timing: { mode: "timer", seconds: 2 }, dyn: { vars_section: { spans: {} } },
  });
  const last = await section("Last");
  await shared(intro);
  await save("PUT", "/variants/" + variant.public_id, { pages: [
    { slots: [{ kind: "ab", allocations: [{ section_id: first.public_id, bp: 6000 }, { section_id: second.public_id, bp: 4000 }] }] },
    { slots: [{ kind: "fixed", section_id: last.public_id }] },
  ] });
  const archived = await save<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Archived" }, 201);
  await place([await section("Excluded", [copy("{{bad}}")])], archived.variants[0]);
  await save("PATCH", "/funnels/" + archived.public_id, { status: "archived", meta_pixel_id: "123456789" });
  const alternate = await save<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Alternate" }, 201);
  const earlier = await section("Version A");
  await place([earlier], alternate.variants[0]);
  await save("PUT", "/variants/" + variant.public_id, { variant_label: "B" });
  const other = await newQuote("Different quote");
  await place([last], other.funnels[0]!.variants[0]);

  const reads = vi.spyOn(env.DB, "prepare");
  const model = await readOnly(() => loadCheckModel(env.DB, quote));
  expect(reads).toHaveBeenCalledTimes(5);
  expect(model.quote).toEqual({ id: quote.id, public_id: quote.public_id, name: quote.quote_name });
  expect(model.funnels.map(f => [f.public_id, f.status, f.meta_pixel_id])).toEqual([
    [funnel.public_id, "active", null], [archived.public_id, "archived", "123456789"], [alternate.public_id, "active", null],
  ]);
  expect(model.screens.map(s => s.section)).toEqual([intro.public_id, earlier.public_id, first.public_id, second.public_id, last.public_id]);
  const [entry, , a, b, end] = model.screens;
  expect(entry).toMatchObject({ page: "shared", funnel: null, variant: null, pageId: expect.any(Number), timing: null, dyn: null });
  // The section writer stores the ordinary "screen" choice as NULL (sections-handlers.ts:855-857).
  expect(a).toMatchObject({ page: "funnel", funnel: funnel.public_id, variant: variant.public_id, pageId: expect.any(Number),
    displayMode: null, timing: { mode: "timer", seconds: 2 }, dyn: { vars_section: { spans: {} } }, nodes: [next] });
  expect(b!.pageId).toBe(a!.pageId);
  expect(new Set([entry!.pageId, a!.pageId, end!.pageId]).size).toBe(3);
  expect(await problems()).toEqual([]);
});

it("isolates damaged JSON columns while retaining the other sections and quote areas", async () => {
  const timing = { mode: "timer", seconds: 7 };
  const broken = await section("Imported", [copy("Imported copy")], { continue_timing: timing, dyn: { vars_section: { spans: {} } } });
  const good = await section("Readable", [next, copy("{{unknown}}")]);
  await place([broken, good]);
  const help = await section("Help", [next], { display_mode: "popup" });
  await popups(help, "leave");
  await variables(good, "t1");

  // The CMS rejects malformed JSON on save. Simulate a damaged read of these exact saved bytes.
  const stored = sqlite.prepare("SELECT content_json, continue_timing_json, dyn_json FROM leadgen_sections WHERE id = ?")
    .get(broken.id) as Record<string, string>;
  const variablesRow = sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'variables'")
    .get(quote.id) as { json: string };
  const damaged = new Set([...Object.values(stored), variablesRow.json]);
  const parse = JSON.parse;
  vi.spyOn(JSON, "parse").mockImplementation((value, reviver) => parse(damaged.has(value) ? "{" : value, reviver));
  const model = await readOnly(() => loadCheckModel(env.DB, quote));
  expect(model.screens[0]).toMatchObject({ section: broken.public_id, nodes: [], timing: null, dyn: null });
  expect(model.screens[1]!.nodes).toEqual([next, copy("{{unknown}}")]);
  expect(model.screens[2]).toMatchObject({ section: help.public_id, page: "popup" });
  expect(model.areas.variables).toBeNull();
  expect(model.areas.popups).toMatchObject({ rules: [{ popup: help.public_id }] });
  expect(await problems()).toContainEqual(
    problem(`raw_code.${good.public_id}.copy.0`, "error", "“{{unknown}}” is not a known value", good, "copy"),
  );
});

it("uses the served Continue slot from quote, funnel and variant templates, stored frame and variant overrides", async () => {
  const first = await section("Entry", [copy("Entry")]);
  const last = await section("Details", [copy("Details")]);
  await shared(first);
  await place([last]);
  const placements = async () => (await loadCheckModel(env.DB, quote)).screens.map(s => s.continuePlacement);
  expect(await placements()).toEqual([null, null]);
  const frame = (placement: string) => ({ version: 1, template: "centered", section_slot: { continue_placement: placement } });
  const below = await save("POST", "/frame-template-records", { name: "Below", frame_json: frame("below_unit") }, 201);
  const inside = await save("POST", "/frame-template-records", { name: "Inside", frame_json: frame("inside_unit") }, 201);
  await save("PATCH", "/quotes/" + quote.public_id, { default_template_id: below.id });
  expect(await placements()).toEqual(["below_unit", "below_unit"]);
  expect(await problems()).toEqual([]);
  await save("POST", "/funnels/" + funnel.public_id + "/apply-template", { template_id: inside.id });
  expect(await placements()).toEqual(["inside_unit", "inside_unit"]);
  await save("PUT", "/variants/" + variant.public_id, { frame_template_id: below.id });
  expect(await placements()).toEqual(["below_unit", "below_unit"]);
  await save("PUT", "/funnels/" + funnel.public_id + "/frame", { frame_config_json: frame("inside_unit") });
  expect(await placements()).toEqual(["inside_unit", "inside_unit"]);
  await save("PUT", "/variants/" + variant.public_id, { frame_overrides_json: { section_slot: { continue_placement: "below_unit" } } });
  expect(await problems()).toEqual([]);
  const second = await save<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Alternate" }, 201);
  await place([last], second.variants[0]);
  await save("PUT", "/variants/" + second.variants[0]!.public_id, { frame_overrides_json: { section_slot: { continue_placement: "inside_unit" } } });
  expect(await placements()).toEqual(["inside_unit", "below_unit", "inside_unit"]);
  expect((await problems()).map(p => p.message)).toEqual(["Screen 1 has no way forward", "Screen 2 has no way forward"]);
});

it("loads rule and opener targets, including nested pop-ups with a cycle, in one additional read", async () => {
  const library = (name: string, nodes: unknown[]) => section(name, nodes, { display_mode: "popup" });
  const foreign = await library("Someone else's pop-up", [copy("{{unrelated}}")]);
  await popups(foreign, "manual", await newQuote("Other quote"));
  const nested = await library("Nested", [copy("{{nested}}")]);
  const child = await library("Child", [open(nested)]);
  await edit(nested, stack(copy("{{nested}}"), open(child)));
  const named = await library("By rule", [open(child)]);
  const byButton = await library("By button", [copy("Details")]);
  const main = await section("Welcome", [open(byButton)]);
  await place([main]);
  await popups(named, "leave");

  const reads = vi.spyOn(env.DB, "prepare");
  const model = await readOnly(() => loadCheckModel(env.DB, quote));
  expect(reads).toHaveBeenCalledTimes(6);
  expect(model.screens.map(screen => [screen.page, screen.section])).toEqual([
    ["funnel", main.public_id], ["popup", named.public_id], ["popup", byButton.public_id],
    ["popup", child.public_id], ["popup", nested.public_id],
  ]);
  expect(await problems()).toEqual([
    problem(`raw_code.${nested.public_id}.copy.0`, "error", "“{{nested}}” is not a known value", nested, "copy"),
  ]);
});

it("warns once per saved Checkout until its exact timer exists, including a list with no timer picked", async () => {
  const start = await section("Start");
  await shared(start);
  function checkout(qid: string, timer?: string) {
    return { type: "Checkout", question_id: qid, props: { source: { follow_payment: true }, mode: "one_tap",
      timed_list: { list: "discount", ...(timer && { timer }) } } };
  }
  const placed = await section("Plans", [stack(checkout("paired", "t1"))]);
  await place([placed]);
  const other = await save<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Another version" }, 201);
  await markNewerEngine(sqlite, other.public_id); // CR-S2-8: the second funnel places the same Checkout
  await place([placed], other.variants[0]);
  const popup = await section("Offer", [checkout("pending")], { display_mode: "popup" });
  await popups(popup, "leave");
  await variables(start, "t10");
  const waiting = (s: Id, q: string) => problem(`timer_waiting.${s.public_id}.${q}`, "warning", timerMessage, s, q);
  expect(await problems()).toEqual([waiting(placed, "paired"), waiting(popup, "pending")]);
  await variables(start, "t1");
  expect(await problems()).toEqual([waiting(popup, "pending")]);
  await edit(popup, checkout("pending", "t1"));
  expect(await problems()).toEqual([]);
});

it("keeps other rules' findings when the real payment rule's offer read rejects", async () => {
  const offer = await membership();
  const plans = await section("Plans", [copy("{{broken}}"), { type: "Checkout", question_id: "pay", props: {
    source: { offer: offer.id }, timed_list: { list: "discount" },
  } }]);
  await place([plans]);
  const reader = vi.spyOn(dynProductOfferReader()!, "read").mockRejectedValue(new Error("Offer read failed"));
  const findings = await readOnly(() => runCheck(env.DB, quote));
  expect(reader).toHaveBeenCalledWith(env.DB, undefined, offer.id);
  expect(findings.map(f => [f.rule, f.level, f.section, f.qid, f.tab])).toEqual([
    ["raw_code", "block", plans.public_id, "copy", "content"],
    // R2-3 ruling: the Membership offer pays by email and no earlier screen asks for it.
    ["email_identity_before_checkout", "warning", plans.public_id, "pay", "content"],
    ["timer_waiting", "warning", plans.public_id, "pay", "content"],
  ]);
  expect(await problems()).toEqual([
    problem(`raw_code.${plans.public_id}.copy.0`, "error", "“{{broken}}” is not a known value", plans, "copy"),
    // R2-3 ruling: the Membership offer pays by email and no earlier screen asks for it.
    problem(`email_identity_before_checkout.${funnel.public_id}.${plans.public_id}.pay`, "warning", emailMessage, plans, "pay"),
    problem(`timer_waiting.${plans.public_id}.pay`, "warning", timerMessage, plans, "pay"),
    // S0, REQUESTS 3969 (2): a check that threw is named, and a draft waits.
    ...[["paymentKeys", "payment keys"], ["providerIds", "provider ids"]].map(([name, words]) => ({ path: "activation.check.unavailable." + name,
      scope: "section", severity: "error", message: `The check “${words}” couldn't run. Try again.`, fix_url: `/admin/leadgen/quotes/${quote.public_id}/edit` })),
  ]);
  expect(reader).toHaveBeenCalledWith(env.DB, env, offer.id);
});
