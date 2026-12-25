// S0-0145: Google Analytics never gets personal data. What a field reads decides, not only what it is called.
// The real events route and sender, with a fake collector in place of Google.
import { createHash } from "node:crypto";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import type { CellField, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const google: Connector = { id: crypto.randomUUID(), kind: "web", name: "Google", preset: "ga4_server",
  web: { ...PRESETS.ga4_server.defaults, url: "https://collector.example/g/collect" } };
const events = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);
const reads = (name: string, ref: string, more: Partial<CellField> = {}): CellField =>
  ({ name, source: { template: "{{v:s1}}", spans: { s1: { var: ref } } }, ...more });
const hashed: Partial<CellField> = { transforms: ["trim", "lower", "sha256"] };
const question = (type: string, key: string, props: object = {}, more: object = {}) =>
  ({ type, question_id: "p_" + key, question_key: key, internal_field: key, props: { label: key, ...props }, ...more });
const calc = (id: string, tree: object) => ({ id, label: id, tree });

let db: SqliteDb, quote: string;
const bindings = () => ({ ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "fixture-only-events-signing-key" });
beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  db = createDb();
  quote = mintPublicId("quote");
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status) VALUES (1, ?, 'Local', 'quote_funnel', '[]', 'active')").run(quote);
  const components = [
    question("EmailInputQuestion", "reach"), question("PhoneInputQuestion", "ring"), question("AddressAutocompleteQuestion", "home"),
    question("DateQuestion", "day"), question("FreeTextQuestion", "first_name"), question("FreeTextQuestion", "goal"),
    question("FreeTextQuestion", "nick", { pii: true }), question("NumberInputQuestion", "weight"),
    question("NumberInputQuestion", "income", { pii: true }), question("NameFieldsGroup", "who", { fields: ["given", "family"] }),
  ];
  section(71, components, true);
  // Shown by a pop-up rule alone, so it stands on no page.
  section(72, [question("EmailInputQuestion", "later_mail"), question("FreeTextQuestion", "colour")], false);
  setting("popups", { rules: [{ id: "r1", popup: "lgs_72", trigger: { kind: "leave" }, once: true }] });
  setting("variables", { v: 1, timers: [], samples: {}, calcs: [
    calc("c1", { op: "answer_words", args: [{ var: "answer:first_name" }], lookup: { words: { Pat: "Pat" }, when_empty: "" } }),
    calc("c2", { op: "if", cond: { groups: [{ field: "dyn:l1:calc_c1", op: "eq", value: "Pat" }] }, args: [{ text: "a" }, { text: "b" }] }),
    calc("c3", { op: "add", args: [{ var: "answer:weight" }, { num: 1 }] }),
  ] });
});
afterEach(() => { db.close(); vi.unstubAllGlobals(); __resetDynamicRegistryForTests(); });

function section(id: number, components: object[], placed: boolean) {
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, ?, 'Screen', 'quote_funnel', 'life', 'Screen', ?, ?, 'active')`).run(id, "lgs_" + id, JSON.stringify({ components }), placed ? "inline" : "popup");
  if (placed) db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (1, ?, 1)").run(id);
}
function setting(area: string, value: object) {
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, ?, ?)").run(area, JSON.stringify(value));
}

const answers = {
  "answer:reach": "pat@example.com", "answer:ring": "+15550100", "answer:home": "1 Main St", "answer:day": "1980-02-03", "answer:first_name": "Pat",
  "answer:goal": "walk more", "answer:nick": "Patty", "answer:weight": 80, "answer:income": 4000, "answer:who": "Pat Doe", "answer:given": "Pat",
  "answer:family": "Doe", "answer:later_mail": "late@example.com", "calc:c1": "Pat", "calc:c2": "Pat", "calc:c3": 81,
  "ready:account_email": "pat@example.com", "ready:m_email": "pat@example.com", "ready:m_first_name": "Pat", "ready:language": "en",
};
/** What the collector receives as event fields, without the event's own id, session and time. */
let request: URL;
async function received(fields: CellField[], connector = google, moment: DynMoment = "purchase", props: object = {}, values: object = {},
  page = { url: "https://site.example/", referrer: "" }) {
  const cell = { key: "hand", connector_id: connector.id, event: "custom", rules: {}, fields };
  setting("connectors", { v: 1, connectors: [connector], plan: [{ moment, cells: [cell] }], secret_answers: [] } satisfies ConnectorsArea);
  const sent: { url: URL; body: string }[] = [], { ctx, promises } = ctxCapture();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => { sent.push({ url: new URL(url), body: String(init.body ?? "") }); return new Response(null, { status: 204 }); });
  const response = await events.request("/lg/dyn/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
    envelope: { event_id: crypto.randomUUID(), moment, quote_id: quote, variant_id: "v", visitor_id: "d", ts: Date.now(), props },
    cells: ["hand"], values: { ...answers, ...values }, page,
  }) }, bindings(), ctx);
  expect(response.status).toBe(202);
  await Promise.all(promises);
  expect(sent).toHaveLength(1);
  request = sent[0]!.url;
  if (connector !== google) return sent[0]!.body;
  return Object.fromEntries([...sent[0]!.url.searchParams].filter(([key]) => key.startsWith("ep.") && !/^ep\.(event_id|session_id|occurred_at)$/.test(key))
    .map(([key, value]) => [key.slice(3), value]));
}

describe("S0-0145 a Google Analytics cell", () => {
  it.each([
    ["a mail address", "answer:reach"], ["a phone number", "answer:ring"], ["an address", "answer:home"], ["a date that can be a birth date", "answer:day"],
    ["a name asked as text", "answer:first_name"], ["a name question", "answer:who"], ["one half of a name question", "answer:family"],
    ["an answer marked Personal data", "answer:nick"], ["a number marked Personal data", "answer:income"], ["a question under its own id", "answer:q_p_reach"],
    ["a question on a pop-up", "answer:later_mail"], ["a calculation over a name", "calc:c1"], ["a calculation over that calculation", "calc:c2"],
    ["the account's mail address", "ready:account_email"], ["the mail address of the moment", "ready:m_email"], ["the first name of the moment", "ready:m_first_name"],
  ])("drops %s, whatever the field is called", async (_what, ref) => {
    expect(await received([reads("note", ref), reads("goal", "answer:goal")], google, "purchase", {}, { "answer:q_p_reach": "pat@example.com" })).toEqual({ goal: "walk more" });
  });
  it("drops the whole field when one of its values is personal, and keeps the rest", async () => {
    const greeting: CellField = { name: "greeting", source: { template: "Hello {{v:s1}}, {{v:s2}}", spans: { s1: { var: "answer:first_name" }, s2: { var: "answer:goal" } } } };
    expect(await received([greeting, reads("weight", "answer:weight"), reads("sum", "calc:c3"), reads("lang", "ready:language")]))
      .toEqual({ weight: "80", sum: "81", lang: "en" });
  });
  it("keeps the hashed em and ph as before, and drops a hash under another name", async () => {
    const sent = await received([reads("em", "answer:reach", hashed), reads("ph", "answer:ring", hashed), reads("visitor", "answer:reach", hashed)]) as Record<string, string>;
    expect(Object.keys(sent).sort()).toEqual(["em", "ph"]);
    for (const value of Object.values(sent)) expect(value).toMatch(/^[0-9a-f]{64}$/);
  });
  it("drops the given answer only where the question asks for personal data", async () => {
    const field = [reads("said", "ready:m_answer"), reads("words", "ready:m_answer_words")];
    const said = (key: string, value: string) => received(field, google, "answer", { question_key: key }, { "ready:m_answer": value, "ready:m_answer_words": value });
    expect(await said("reach", "pat@example.com")).toEqual({});
  });
  it("sends an ordinary answer of a pop-up that a rule shows", async () => {
    expect(await received([reads("colour", "answer:colour")], google, "purchase", {}, { "answer:colour": "red" })).toEqual({ colour: "red" });
  });
  it("drops an answer whose question the funnel no longer has", async () => {
    expect(await received([reads("note", "answer:gone"), reads("goal", "answer:goal")], google, "purchase", {}, { "answer:gone": "x" })).toEqual({ goal: "walk more" });
  });
  it("still sends the given answer of any other question", async () => {
    expect(await received([reads("said", "ready:m_answer")], google, "answer", { question_key: "goal" }, { "ready:m_answer": "walk more" })).toEqual({ said: "walk more" });
  });
  it("sends no answer at all while the funnel's screens can't be read", async () => {
    db.prepare("ALTER TABLE leadgen_funnel_variant_sections RENAME TO gone").run();
    expect(await received([reads("note", "answer:reach"), reads("goal", "answer:goal"), reads("sum", "calc:c3"), reads("lang", "ready:language")])).toEqual({ lang: "en" });
  });
  it("leaves another partner's fields as they are", async () => {
    const hook: Connector = { id: crypto.randomUUID(), kind: "web", name: "Partner", web: { method: "POST", url: "https://partner.example/in", headers: [], body: "json" } };
    expect(await received([reads("note", "answer:reach")], hook)).toContain("pat@example.com");
  });
});

describe("S0-0177 a page address on its way to Google Analytics", () => {
  const site = "https://site.example/start";
  const fact = (name: string, event: "page_url" | "referrer"): CellField => ({ name, source: { event } });
  const picks = [fact("page", "page_url"), fact("came", "referrer"), reads("ready_page", "ready:page_url"), reads("ready_came", "ready:referrer")];
  /** The page and the referrer in all six places they are sent. */
  async function sent(address: string, connector = google) {
    const fields = await received(picks, connector, "purchase", {}, { "ready:page_url": address, "ready:referrer": address }, { url: address, referrer: address });
    return typeof fields === "string" ? fields : [request.searchParams.get("dl"), request.searchParams.get("dr"), fields.page, fields.came, fields.ready_page, fields.ready_came];
  }
  const six = (address: string) => Array(6).fill(address);

  it.each(["email", "e-mail", "mail", "name", "first_name", "firstname", "fname", "last_name", "lastname", "lname", "phone", "dob", "birthday", "birth_year",
    "address", "street", "EMAIL", "FirstName", "user_email", "user[phone]", "%65mail", "first%5Fname"])("leaves out ?%s=", async name => {
    expect(await sent(`${site}?utm_source=News%20Letter&${name}=Pat&step=2#top`)).toEqual(six(`${site}?utm_source=News%20Letter&step=2#top`));
  });
  it.each([["5551234", false], ["pat%40example.com", false], ["Pat", true], ["555123", true]])("leaves out ?tel= only with a mail address or 7 digits or more (X96 (23)): %s", async (value, stays) => {
    expect(await sent(`${site}?utm_source=x&tel=${value}&step=2#top`)).toEqual(six(`${site}?utm_source=x${stays ? "&tel=" + value : ""}&step=2#top`));
  });
  it.each([
    ["as the only parameter", "?email=pat%40example.com", ""],
    ["in the # part", "?a=1#email=pat%40example.com&tab=2", "?a=1#tab=2"],
    ["alone in the # part", "?a=1#first_name=Pat", "?a=1"],
    ["in an address in the # part", "#/step?phone=555&tab=2", "#/step?tab=2"],
    ["as a mail address under any name", "?ref=pat%40example.com&b=2", "?b=2"],
    ["as a mail address without a name", "?pat@example.com", ""],
    ["as a mail address in a campaign parameter", "?utm_term=pat%40example.com&utm_source=x", "?utm_source=x"],
    ["in the path", "/for/pat%2540example.com?a=1", "/for?a=1"],
    // X96 (23): only the personal parameter is taken out, so the link itself stays.
    ["in a link inside the link", "?next=https%3A%2F%2Fsite.example%2F%3Ffirst_name%3DPat&b=2", "?next=https%3A%2F%2Fsite.example%2F&b=2"],
    ["beside a broken escape", "?a=100%&email=Pat&utm_source=x", "?a=100%&utm_source=x"],
  ])("leaves out personal data %s", async (_where, from, to) => {
    // dl and dr are written by URL, which leaves these addresses as they are.
    expect(await sent(site + from)).toEqual(six(site + to));
  });
  it("leaves out the parameters that fill a personal answer from the link, and keeps the others", async () => {
    setting("flow", { v: 1, prefill: [{ param: "Who", question: "answer:reach" }, { param: "n", question: "answer:nick" }, { param: "g", question: "answer:goal" }] });
    expect(await sent(`${site}?who=pat&n=Patty&g=walk`)).toEqual(six(`${site}?g=walk`));
  });
  it("leaves out every parameter that fills an answer while the funnel's screens can't be read", async () => {
    setting("flow", { v: 1, prefill: [{ param: "g", question: "answer:goal" }] });
    db.prepare("ALTER TABLE leadgen_funnel_variant_sections RENAME TO gone").run();
    expect(await sent(`${site}?g=walk&b=2`)).toEqual(six(`${site}?b=2`));
  });
  it("sends an address it can't read without its query", async () => {
    const broken = "https://site.example:port/start?x=1#y";
    const fields = await received(picks, google, "purchase", {}, { "ready:page_url": broken, "ready:referrer": broken }, { url: broken, referrer: broken });
    expect(fields).toEqual(Object.fromEntries(["page", "came", "ready_page", "ready_came"].map(name => [name, "https://site.example:port/start"])));
  });
  it.each(["?utm_source=News%20Letter&utm_campaign=a+b%2Fc&gclid=Cj0K-_x&gbraid=1&wbraid=2&fbclid=IwAR", "?plan_name=Gold&campaign_name=May&email_id=77&a=&&b=%E9&c", "?", "#", "?a=1#top", ""])(
    "leaves an address without personal data letter for letter: %s", async rest => { expect(await sent(site + rest)).toEqual(six(site + rest)); });
});

// S0-0193: the page address and "Came from" lose their personal parameters for every partner, by the same rule.
describe("S0-0193 a page address on its way to any partner", () => {
  const site = "https://site.example/start", from = "https://site.example/before";
  const partner = (name: string, preset?: "facebook_server" | "amplitude"): Connector => ({ id: crypto.randomUUID(), kind: "web", name, ...(preset && { preset }),
    web: preset ? { ...PRESETS[preset].defaults, url: "https://partner.example/in" } : { method: "POST", url: "https://partner.example/in", headers: [], body: "json" } });
  const fact = (name: string, event: "page_url" | "referrer"): CellField => ({ name, source: { event } });
  const picks = [fact("page", "page_url"), fact("page_referrer", "referrer"), reads("ready_page", "ready:page_url"), reads("ready_came", "ready:referrer")];
  const sent = async (connector: Connector, rest: string, props: object = {}) => String(await received(picks, connector, "purchase", props,
    { "ready:page_url": site + rest, "ready:referrer": from + rest }, { url: site + rest, referrer: from + rest }))
    // Its own ids and times differ from send to send.
    .replace(/"(event_id|insert_id|session_id|event_time|time)":("[^"]*"|\d+)/g, '"$1":0');
  beforeEach(async () => {
    for (const [, { id }] of partners) for (const name of ["api_key", "capi_token"]) await vaultPut(bindings().DB, bindings(), { kind: "connector", id }, name, "fixture-key");
  });
  const partners: [string, Connector, number][] = [["Meta", partner("Meta", "facebook_server"), 5], ["Amplitude", partner("Amplitude", "amplitude"), 4], ["a partner of one's own", partner("Partner"), 4]];

  it.each(partners)("%s gets it without them", async (_name, connector, places) => {
    setting("flow", { v: 1, prefill: [{ param: "Who", question: "answer:reach" }, { param: "g", question: "answer:goal" }] });
    const body = await sent(connector, "?fbclid=x&email=pat%40example.com&who=Pat&g=walk&utm_source=y&first_name=Pat#phone=555");
    expect(body.split("?fbclid=x&g=walk&utm_source=y\"")).toHaveLength(places + 1);
    expect(body).not.toMatch(/pat|555/i);
  });
  it.each(partners)("%s gets any other address, and a link in the event itself, letter for letter", async (_name, connector, places) => {
    const rest = "?utm_source=News%20Letter&gclid=Cj0K-_x&fbclid=IwAR&plan_name=Gold&a=&&c#top";
    const body = await sent(connector, rest, { link: site + "?email=pat%40example.com" });
    expect(body.split(rest + '"')).toHaveLength(places + 1);
  });
  it("leaves out every parameter that fills an answer while the funnel's screens can't be read", async () => {
    setting("flow", { v: 1, prefill: [{ param: "g", question: "answer:goal" }] });
    db.prepare("ALTER TABLE leadgen_funnel_variant_sections RENAME TO gone").run();
    expect(JSON.parse(await sent(partners[2]![1], "?g=walk&b=2"))).toMatchObject({ page: site + "?b=2", page_referrer: from + "?b=2" });
  });
});

// S0-0210: a finished value with a mail address stays out of Google Analytics. Meta matches visitors by theirs, on purpose.
describe("S0-0210 a mail address inside a finished value", () => {
  const fields = [reads("goal", "answer:goal"), reads("term", "ready:ad_first_term"), reads("lang", "ready:language")];
  const goal = (text: string) => received(fields, google, "purchase", {}, { "answer:goal": text });
  it.each(["pat@example.com", "write to pat@example.com today", "pat%2540example.com", "Pat <pat@example.com>"])("doesn't send the plain answer %s", async text => {
    expect(await goal(text)).toEqual({ lang: "en" });
  });
  it("doesn't send it as a campaign value, or in a list or an object", async () => {
    expect(await received([...fields, reads("ecommerce", "ready:m_ecommerce")], google, "purchase", {}, { "ready:ad_first_term": "pat@example.com",
      "ready:m_ecommerce": { items: [{ item_name: "pat@example.com" }] } })).toEqual({ goal: "walk more", lang: "en" });
  });
  it.each(["@home", "5 @ 10", "VW ID.3", "50% off"])("sends %s", async text => { expect(await goal(text)).toEqual({ goal: text, lang: "en" }); });
  it.each([
    ["/start?email=Pat&a=1", "/start?a=1"], ["https://site.example/for/pat@example.com", "https://site.example/for"], ["quotes://open?phone=555", "quotes://open"], ["and/or", "and/or"],
  ])("sends the link %s as %s", async (from, to) => { expect(await goal(from)).toEqual({ goal: to, lang: "en" }); });
  it("holds for a plain web address of Google's collector", async () => {
    const plain: Connector = { id: crypto.randomUUID(), kind: "web", name: "Google", web: { method: "POST", url: "https://www.google-analytics.com/g/collect", headers: [], body: "json" } };
    expect(JSON.parse(await received(fields, plain, "purchase", {}, { "answer:goal": "pat@example.com" }) as string)).toEqual({ event: "custom", lang: "en" });
  });
  it("Meta gets a clean address, and its matching fields and values as before", async () => {
    const meta: Connector = { id: crypto.randomUUID(), kind: "web", name: "Meta", preset: "facebook_server", web: { ...PRESETS.facebook_server.defaults, url: "https://partner.example/in" } };
    await vaultPut(bindings().DB, bindings(), { kind: "connector", id: meta.id }, "capi_token", "fixture-key");
    const address = "https://site.example/for/pat@example.com?email=pat%40example.com&fbclid=x";
    const body = JSON.parse(await received([reads("em", "ready:account_email", { group: "user_data" }), reads("fn", "ready:m_first_name", { group: "user_data", ...hashed }),
      reads("note", "answer:goal", { group: "custom" })], meta, "purchase", {}, { "answer:goal": "write to pat@example.com" }, { url: address, referrer: "" }) as string);
    expect(body.data[0]).toMatchObject({ event_source_url: "https://site.example/for?fbclid=x", custom_data: { note: "write to pat@example.com" } });
    expect(body.data[0].user_data).toMatchObject({ em: "pat@example.com", fn: createHash("sha256").update("pat").digest("hex") });
  });
});
