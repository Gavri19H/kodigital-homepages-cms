// Set-up of batch T40 on top of openKit (helpers/t02-nothing-lost.ts: the real admin and visitor routes over one store):
// the page's funnel (Welcome shared, Details, Contact, End), its stand-ins (post.example, px.example), a visitor in a
// private window, and the few hands an operator needs. It judges nothing; every row's words are written to the output.
import type { Page } from "playwright";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./leadgen-analytics-harness";
import { EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import { addSite } from "./x06-a2-sqlite";
import { openPlace } from "./quote-tabs";

declare const document: any;
export type { Obj, Page };
export const ROSE = "11111111-1111-4111-8111-111111111111", POST = "22222222-2222-4222-8222-222222222222";
export const say = (row: string, what: unknown) => process.stdout.write(`\n[T40 ${row}] ${typeof what === "string" ? what : JSON.stringify(what)}\n`);
export const rose = (global: string, name = "Rose") => ({ id: ROSE, name, kind: "pixel", pixel: { script_url: "https://px.example/tag", pixel_id: "PX9", call: { global, style: "fn", init: "init", track: "track" } } });
export const post = { id: POST, name: "Post", kind: "web", web: { method: "POST", url: "https://post.example/in", headers: [], body: "json" } };
export const value = (name: string, ref: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: ref } } } });
export const cell = (moment: string, event: string, fields: Obj[] = [], key = `cell-${moment}-${event}`) => ({ moment, cells: [{ key, connector_id: POST, event, rules: {}, fields }] });
export const line = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
export const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
const title = (id: string) => ({ type: "QuestionHeadline", question_id: id, bind: "section_headline" });
const text = (key: string, saves: string, label: string, props: Obj = {}) => ({ type: "FreeTextQuestion", question_id: "q_" + key, question_key: key, internal_field: saves, answer_type: "string", required: false, props: { label, ...props } });
const password = text("lock", "stored_pin", "Password", { dyn: { hidden_typing: { min_length: 8 }, secret: true } });
const HOBBY = { s1: { var: "answer:hobbies" } };

export interface Quote { id: string; num: number; funnel: string; variant: string; at: string; screens: Record<string, string> }
export async function startT40() {
  const kit = await openKit({ seedOffers: false }), db = kit.database;
  let n = 0;
  async function screen(name: string, parts: Obj[], extra: Obj = {}) {
    return await kit.send("POST", "/sections", { section_name: name + (n > 1 ? " " + n : ""), activity: "quote_funnel", vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components: [title("t_" + name.toLowerCase()), ...parts] }, ...extra });
  }
  /** Welcome on the shared first page, the rest on the funnel's own pages. `lists` adds Nickname and hobbies, and saves hobbies in the three places of T40.2. */
  async function funnel(o: { password?: boolean; lists?: boolean } = {}): Promise<Quote> {
    n++;
    const hobbies = { type: "MultiChoiceCardGroup", question_id: "q_hobbies", question_key: "hobbies", internal_field: "hobbies", answer_type: "array", required: false, choices: ["Swim", "Run"].map((l) => ({ label: l, value: l.toLowerCase(), analytics_id: l.toLowerCase() })), props: { label: "Hobbies" } };
    const email = { type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email", ...(o.lists && { dyn: { after_answer: { message_valid: { text: "You like {{v:s1}}", spans: HOBBY } } } }) } };
    const s: Obj = {
      Welcome: await screen("Welcome", [line("w1", "Hello."), go("w2")]),
      Details: await screen("Details", [line("d1", "About you."), ...(o.password === false ? [] : [password]), ...(o.lists ? [text("nick", "nickname", "Nickname", { placeholder: "Type here" }), hobbies] : []), go("d2")]),
      Contact: await screen("Contact", [line("c1", "Your address."), email, go("c2")]),
      End: await screen("End", [line("e1", "That is all."), go("e2")], o.lists ? { headline_text: "Bye {{v:s1}}", dyn: { vars_section: { spans: HOBBY } } } : {})
    };
    const q = await kit.send("POST", "/quotes", { quote_name: "Rows " + n, funnel_name: "Rows " + n, activity: "quote_funnel", verticals: ["life"], status: "active" });
    const id = String(q.public_id), f = String(q.funnels[0].public_id), v = String(q.funnels[0].variants[0].public_id);
    await kit.send("PUT", `/quotes/${id}/shared-page`, { name: "First", sections: [{ section_id: s.Welcome.id, position: 0 }] });
    await kit.send("PUT", `/variants/${v}`, { sections: ["Details", "Contact", "End"].map((k, position) => ({ section_id: s[k].id, position })) });
    await kit.send("PUT", `/funnels/${f}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: o.lists ? "dyn_sections" : "bar" }, section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    const screens = Object.fromEntries(Object.entries(s).map(([k, x]) => [k, String((x as Obj).public_id)]));
    if (o.lists) await kit.send("PUT", `/dyn/l6/progress?quote=${id}`, { sections: { segments: [{ label: "Go {{v:s1}}", screens: [screens.End], spans: HOBBY }], hide_unmapped: false, count_current: false, hide_on: [] } }).catch((e: Error) => say("set-up", "named steps by request: " + e.message.slice(0, 200)));
    return { id, num: Number(q.id), funnel: f, variant: v, at: `${EDITOR}/admin/leadgen/quotes/${id}/edit`, screens };
  }
  /** Puts connections and cells straight into the store, also ones the editor would refuse today. */
  const put = (q: Quote, connectors: Obj[], plan: Obj[] = []) => db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?) ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json")
    .run(q.num, JSON.stringify({ v: 1, connectors, plan, secret_answers: ["lock", "q_q_lock"] }));
  const stored = async (q: Quote): Promise<Obj> => {
    const row = db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'").get(q.num) as Obj | undefined;
    return row ? JSON.parse(row.json) : { connectors: [], plan: [] };
  };
  const cells = (area: Obj, connector: string) => area.plan.flatMap((r: Obj) => r.cells.filter((c: Obj) => c.connector_id === connector).map((c: Obj) => ({ moment: r.moment, ...c }))) as Obj[];

  /** An operator's page; stand-ins answer 200, and what the editor sends to them is kept too. */
  async function operator(width = 1280): Promise<Page> {
    const page = await kit.open(width, 1000);
    page.on("pageerror", (e) => { if (!/serviceWorker/.test(e.message)) say("page error", e.message); }); // the preview frame is cut off on purpose
    return page;
  }
  async function connectors(page: Page, q: Quote, classic = false) {
    await page.goto(q.at + (classic ? "?inspector=1" : ""));
    await page.locator("[data-l11-add]").first().waitFor({ state: "attached" });
    for (let i = 0; i < 20 && !await page.locator("[data-l11-add]:visible").count(); i++) { await (classic ? page.locator("[data-tab=dyn-connectors]:visible").first().click() : openPlace(page, "dyn-connectors", { timeout: 2000 })).catch(() => {}); await page.waitForTimeout(200); }
    await page.waitForTimeout(500);
  }
  function live(q: Quote) {
    if (!db.prepare("SELECT 1 FROM sites WHERE id = 'sample'").get()) { addSite(db as never, "sample", "Example", "finance"); db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample', 'sample.example', 'active')").run(); }
    db.prepare("DELETE FROM leadgen_site_quotes WHERE site_id = 'sample'").run();
    return kit.send("PUT", `/quotes/${q.id}/activation/sample`, { enabled: true, slug: null, settings_overrides: { ga4_measurement_id: "G-ZX98YU76TR" } });
  }

  /** One visit in a private window: an ordinary phone in the US. `fromPage`: every body the page sent, to anyone. */
  async function visit(width = 390) {
    const door = await kit.open(width), browser = door.context().browser()!; await door.context().close();
    const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1" });
    const page = await context.newPage(), fromPage: Array<{ to: string; body: string }> = [], began = kit.partner.length;
    page.setDefaultTimeout(10_000);
    page.on("pageerror", (e) => say("visitor page error", e.message));
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    await context.route("**/*", async (route) => {
      const r = route.request(), url = new URL(r.url()), method = r.method();
      if (method !== "GET") fromPage.push({ to: url.href, body: r.postData() ?? "" });
      if (url.hostname !== "sample.example") { if (/^https?:/.test(url.protocol)) fromPage.push({ to: method + " " + url.href, body: r.postData() ?? "" }); return route.fulfill({ status: 200, headers: cors, contentType: /script/.test(r.resourceType()) ? "application/javascript" : "application/json", body: "" }).catch(() => {}); }
      const { ctx, promises } = ctxCapture(); Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const res = await leadgenPublicRouter.request(url.href, { method, headers: { ...await r.allHeaders(), "cf-connecting-ip": "192.0.2.1", "cf-ipcountry": "US" }, body: method === "GET" || method === "HEAD" ? undefined : r.postDataBuffer() ?? undefined } as RequestInit, { ...kit.env, EDGE_INNER: "1" } as never, ctx);
      const body = Buffer.from(await res.arrayBuffer());
      await Promise.all(promises);
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    });
    const res = await page.goto("https://sample.example/lg");
    if (res?.status() !== 200) throw new Error("SET-UP: visitor page " + res?.status());
    /** What Post got from the server since this visit began, as `METHOD address body`. */
    const toPost = () => kit.partner.slice(began).filter((x) => x.includes("https://post.example/"));
    return { page, fromPage, toPost, all: () => kit.partner.slice(began),
      async on(words: string) { await page.getByText(words, { exact: false }).filter({ visible: true }).first().waitFor(); await page.waitForTimeout(700); },
      async press(name: string) { await (name === "Back" ? page.locator("[data-lg-back]:visible") : page.locator("button:visible, a:visible, [data-lg-back]:visible").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) })).first().click(); await page.waitForTimeout(400); },
      async quiet(ms = 2500) { let was = -1; while (was !== kit.partner.length + fromPage.length) { was = kit.partner.length + fromPage.length; await page.waitForTimeout(ms); } },
      close: () => context.close() };
  }
  return { ...kit, partsOf: kit.stored, db, funnel, screen, put, stored, cells, operator, connectors, live, visit };
}

/** Every text a person can read now that matches. */
export const reads = (page: Page, words: RegExp, inside = "body"): Promise<string[]> => page.evaluate(([src, flags, root]) => {
  const re = new RegExp(src!, flags), out: string[] = [];
  for (const top of document.querySelectorAll(root)) for (const e of top.querySelectorAll("*")) {
    if (/^(SCRIPT|STYLE|OPTION|TEXTAREA)$/.test(e.tagName) || !e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
    if (![...e.childNodes].some((c: any) => c.nodeType === 3 && c.data.trim())) continue;
    const t = e.textContent.replace(/\s+/g, " ").trim(); if (re.test(t) && t.length < 600) out.push(t);
  }
  return [...new Set(out)];
}, [words.source, words.flags, inside]);
export const press = async (page: Page, name: string | RegExp) => { await page.locator("button:visible, input[type=button]:visible").and(page.getByRole("button", { name, ...(typeof name === "string" && { exact: true }) })).first().click(); await page.waitForTimeout(400); };
export const applyCell = async (page: Page) => { await page.locator("[data-l11-apply-cell]:visible").click(); await page.waitForTimeout(400); };
export const done = async (page: Page) => { await page.locator("[data-l11-done]:visible").click(); await page.waitForTimeout(400); };
/** Save of the Connectors tab; false when it can't be pressed. */
export const save = async (page: Page) => { const b = page.locator("[data-l11-save]:visible"); if (await b.isDisabled()) return false; await b.click(); await page.waitForTimeout(900); return true; };
export const edit = async (page: Page, name: string) => { const at = (await page.locator("[data-l11-name]:visible").allInnerTexts()).map((t) => t.trim()).indexOf(name); if (at < 0) throw new Error("no connection card " + name); await page.locator("[data-l11-edit]:visible").nth(at).click(); await page.waitForTimeout(600); };
export const add = async (page: Page, choice: string) => { await page.locator("[data-l11-add]:visible").click(); await page.locator(`[data-l11-choice=${choice}]:visible`).click(); await page.waitForTimeout(400); };
/** Folds of the open connection stand closed: opens the one with this heading. */
export const unfold = async (page: Page, heading: string) => { const f = page.locator("[data-l11-editor] details:not([open]) > summary:visible").filter({ hasText: new RegExp(`^\\s*${heading}\\s*$`) }); if (await f.count()) { await f.first().click(); await page.waitForTimeout(200); } };
/** The Event plan stands on a tab of its own; the list and its unsaved changes stay behind it. */
export const plan = async (page: Page) => { await page.locator("[data-insp-screen=scr-event-plan]:visible").click(); await page.locator("[data-l11-plan]:visible").first().waitFor(); await page.waitForTimeout(400); };
export const list = async (page: Page) => { await page.locator("[data-insp-screen=scr-connections]:visible").click(); await page.locator("[data-l11-list]:visible").first().waitFor({ state: "attached" }); await page.waitForTimeout(400); };
export const fill = async (page: Page, name: string, v: string) => {
  const folded = page.locator("[data-l11-editor] details:not([open])").filter({ has: page.locator(`[name=${name}]`) }).locator("> summary:visible");
  if (await folded.count()) await folded.first().click();
  await field(page, name).fill(v);
};
const field = (page: Page, name: string) => page.locator(`dialog[open] [name=${name}]:visible, [data-l11-connector] [name=${name}]:visible, [name=${name}]:visible`).last();
/** The one line that stands at this box, tied to it for a reader too; "" without one. */
export const atBox = (page: Page, name: string) => field(page, name).evaluate((e: any) => e.getAttribute("aria-invalid") === "true" && document.getElementById(e.getAttribute("aria-describedby"))?.checkVisibility() ? document.getElementById(e.getAttribute("aria-describedby")).textContent.trim() as string : "");
export const PICKER = "#lg-dyn-var-picker";
export const offered = async (page: Page) => { await page.locator(PICKER + " button:visible").nth(3).waitFor(); await page.waitForTimeout(400); return (await page.locator(PICKER + " button:visible").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()); };
export const choose = async (page: Page, name: RegExp) => { await page.locator(PICKER).getByRole("button", { name }).first().click(); await page.waitForTimeout(500); };
/** Where a connection's own form stands: a window or an inline card. */
export const connectorDialog = "body";
/** Offers A and B and the active auction without rules, as T40.4's set-up names them. `small` has the lexically smaller public ID. */
export async function split(t: Awaited<ReturnType<typeof startT40>>, q: Quote) {
  const make = (n: string) => t.send("POST", "/dyn/l8/offers", { name: n, provider: "stripe", mode: "test", status: "active",
    products: [{ key: "new_1", name: "Basic", kind: "subscription", addon: false, regular_cents: 2499, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: "price_" + n, labels: [] }],
    price_lists: n === "A" ? [{ key: "new_9", name: "Spring", kind: "extra", items: [{ product: "new_1", price_cents: 1999, provider_ref: "spring19" }] }] : [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } } });
  const A = String((await make("A")).id), B = String((await make("B")).id), auction = await t.send("POST", "/auctions", { auction_name: "Split", quote_id: q.num, status: "active" });
  return { A, B, small: A < B ? "A" : "B", large: A < B ? "B" : "A", id: Number(auction.id), auction: String(auction.public_id), lead: `${EDITOR}/admin/leadgen/auction/${auction.public_id}/edit`, shares: `${EDITOR}/admin/leadgen/dyn/l8/auctions/${auction.public_id}` };
}
