// Group 2 of P5: publish, a lead, two saves at once, two windows, set and set back, one walk. Expected: the contract's lines.
import type { Page } from "playwright";
import { diff, EDITOR, flow, put, same, SITE, type Obj, type Stage } from "./ts-p5-kit";

const API = "/api/admin/leadgen";
export const L = {
  publish: "28.B B1 P5: publish; 28.A A10", lead: "28.B B1 P5: send a lead; 28.A A10; 28.C check 6", save: "28.B B1 P5: two saves at once; 28.A A10; 28.B B4.5 lost work",
  windows: "28.B B1 P5: two windows; X106 (23)", back: "28.B B1 P5: set and set back", walk: "28.B B1 P5: walk one funnel; 28.C section 4 the same flow",
  undo: "X97 (13), X109 (44)", used: "X97 (13)", keep: "28.A A2, A6",
};
const next = (id: string): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Next" } });
const box = (id: string) => `[data-question-id="${id}"] input:visible, input[data-question-id="${id}"]:visible`;
const title = (id: string): Obj => ({ type: "QuestionHeadline", question_id: id, bind: "section_headline" });
export const SCREENS: { name: string; words: string; parts: Obj[]; answer?: (p: Page) => Promise<void> }[] = [
  { name: "Goal", words: "What do you want to do?", parts: [{ type: "ButtonAnswerGroup", question_id: "q_goal", internal_field: "goal", answer_type: "enum", required: true,
    choices: ["Buy", "Sell", "Rent"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() })) }],
    answer: p => p.locator('[data-question-id="q_goal"]').getByText("Sell", { exact: true }).first().click() },
  { name: "Place", words: "Where do you live?", parts: [{ type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "zip", answer_type: "string", required: true }],
    answer: p => p.locator(box('q_zip')).first().fill("90210") },
  { name: "Size", words: "How many rooms?", parts: [{ type: "NumberInputQuestion", question_id: "q_rooms", internal_field: "rooms", answer_type: "number", required: true }],
    answer: p => p.locator(box('q_rooms')).first().fill("7") },
  { name: "Reach", words: "How can we reach you?", parts: [
    { type: "NameFieldsGroup", question_id: "q_name", answer_type: "object", required: true, props: { fields: ["first_name", "last_name"] } },
    { type: "EmailInputQuestion", question_id: "q_email", internal_field: "email", answer_type: "string", required: true }],
    answer: async p => { const n = p.locator(box('q_name')); await n.nth(0).fill("Ada"); await n.nth(1).fill("Example"); await p.locator(box('q_email')).first().fill("ada@example.com"); } },
];
const TYPED: Obj = { goal: "SELL", form: "example-form", zip: "90210", rooms: 7, first: "Ada", last: "Example", email: "ada@example.com" };
const field = (path: string, internal_field: string, type = "string") => ({ path, name: path, type, required: false, source: "answer", internal_field });
const SCHEMA = { version: 1, root: { type: "object", children: [{ ...field("goal", "goal"), value_map: { buy: "BUY", sell: "SELL", rent: "RENT" } }, { path: "form", name: "form", type: "string", required: false, source: "static", value: "example-form" }, field("zip", "zip"), field("rooms", "rooms", "number"), field("first", "first_name"), field("last", "last_name"),
  field("email", "email")] } };

export async function makeFunnel(s: Stage, name = "Example funnel") {
  const sections: Obj[] = [];
  for (const [i, x] of SCREENS.entries()) sections.push(await s.ok("POST", "/sections", { section_name: `${name} ${x.name}`, headline_text: x.words, activity: "quote_funnel", vertical: "finance", status: "active",
    continue_mode: "button", content_json: { components: [title(`t${i}`), ...x.parts, next(`n${i}`)] } }));
  const quote = await s.ok("POST", "/quotes", { quote_name: name, funnel_name: name, activity: "quote_funnel", verticals: ["finance"], status: "active" });
  const funnel = quote.funnels[0].public_id as string, variant = quote.funnels[0].variants[0].public_id as string;
  await s.screens(quote.public_id, variant, sections);
  return { quote, funnel, variant, sections };
}
export type Made = Awaited<ReturnType<typeof makeFunnel>>;

export async function makePartner(s: Stage, m: Made) {
  const make = async (host: string, more: Obj, parse: Obj | null) => {
    const o = await s.ok("POST", "/offers", { offer_name: `Example ${host}`, provider: host, activity: "quote_funnel", vertical: "finance", conversion_tracking_method: "s2s_postback", offer_type: "cpl",
      placements: [`p-${host}`], headers: undefined, calls_provider_api: true, cap_enabled: false, request_method: "POST", endpoint_production: `https://${host}.example.com/lead`, endpoint_staging: `https://${host}.example.com/staging`, static_bid_value: 30, static_bid_currency: "USD", ...more });
    await s.ok("PATCH", `/offers/${o.public_id}`, { request_method: "POST", endpoint_production: `https://${host}.example.com/lead`, endpoint_staging: `https://${host}.example.com/staging`, ...more, headers: [{ header_name: "X-Example", value_kind: "static", value_text: "from-example" }] });
    await s.ok("POST", `/offers/${o.public_id}/payload-schemas`, { schema_json: SCHEMA, ...(parse && { carrier_parse_json: parse }) });
    s.db.prepare("UPDATE leadgen_offers SET last_test_status = 'passed', last_test_at = unixepoch(), last_test_source = 'test' WHERE id = ?").run(o.id);
    return o;
  };
  const lead = await make("partner-a", { bid_source: "static", static_headline: "Your request was sent", static_logo_url: "https://example.com/logo.png", send_only_json: { display: "send_only", accept: { kind: "any_ok" } } }, null);
  const bid = await make("partner-b", { bid_source: "response" }, { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid", click_url: "url", logo_url: "logo" } });
  const auction = await s.ok("POST", "/auctions", { auction_name: "Example offers", quote_id: m.quote.id });
  await s.ok("PUT", `/auctions/${auction.public_id}/offers`, { offers: [lead, bid].map(o => ({ offer_placement_id: o.placements[0].id })) });
  // what each answer is called at each partner is saved with its screen
  const maps: [number, string, string, string, Obj?][] = [[0, "q_goal", "goal", "goal", { buy: "BUY", sell: "SELL", rent: "RENT" }], [1, "q_zip", "zip", "zip"], [2, "q_rooms", "rooms", "rooms"], [3, "q_name", "first_name", "first"], [3, "q_name", "last_name", "last"], [3, "q_email", "email", "email"]];
  for (const i of [0, 1, 2, 3]) await s.ok("PATCH", `/sections/${m.sections[i]!.public_id}`, { selected_offers: [lead.id, bid.id], answer_maps: [lead, bid].flatMap(o => maps.filter(x => x[0] === i).map(([, question_id, internal_field, path, map]) =>
    ({ question_id, internal_field, offer_id: o.id, offer_payload_field_path: path, provider_expected_type: path === "rooms" ? "number" : "string", required_for_offer: false, ...(map && { output_value_map: map }) }))) });
  await s.ok("PUT", `/variants/${m.variant}`, { auction_id: auction.id });
  return { lead, bid, auction };
}
export const publish = (s: Stage, m: Made, slug: string, enabled = true) => s.ok("PUT", `/quotes/${m.quote.public_id}/activation/visitor`, { enabled, slug });

/** The page as a visitor reads it, without what differs on each request. */
const visit = async (s: Stage, slug: string) => { const r = await s.send(`${SITE}/lg/${slug}`, { headers: { Cookie: "ko_sid=visitor" } }); return { status: r.status, html: await r.text() }; };
const words = (html: string) => SCREENS.map(x => x.words).filter(w => html.includes(w));
export const shown = (p: Page) => p.evaluate(() => {
  const d = (globalThis as any).document, up = [...d.querySelectorAll("[data-lg-section]")].filter((e: any) => e.checkVisibility() && e.getBoundingClientRect().height > 0);
  return up.map((e: any) => e.querySelector("h1,h2,.lg-headline")?.textContent.trim() ?? "").filter(Boolean).join(" + ");
});
export async function until<T>(read: () => Promise<T>, good: (v: T) => boolean, ms = 6000): Promise<T> {
  const end = Date.now() + ms;
  let v = await read();
  while (!good(v) && Date.now() < end) { await new Promise(r => setTimeout(r, 60)); v = await read(); }
  return v;
}
export const enter = async (p: Page, slug: string) => { await p.goto(`${SITE}/lg/${slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); };
/** Answers and goes on, screen by screen; the headlines met. */
export async function walk(p: Page, slug: string): Promise<string[]> {
  await enter(p, slug);
  const met: string[] = [];
  for (let i = 0; i < SCREENS.length; i++) {
    const now = await until(() => shown(p), v => v !== "" && v !== met.at(-1));
    met.push(now);
    const screen = SCREENS.find(x => x.words === now);
    if (!screen) break;
    await screen.answer!(p);
    await p.locator("[data-lg-section] button:visible").filter({ hasText: /^\s*Next\s*$/ }).first().click();
  }
  return met;
}

export async function publishFlow(s: Stage, m: Made) {
  const all = SCREENS.map(x => x.words);
  await flow("publish", L.publish, async () => {
    same("publish/before: no page", L.publish, 404, (await visit(s, "example")).status);
    await publish(s, m, "example");
    const first = await visit(s, "example");
    same("publish/turned on: page opens", L.publish, 200, first.status);
    same("publish/every screen is on the page", L.publish, all, words(first.html));
    same("publish/address kept", L.publish, { slug: "example", enabled: 1 }, { ...s.row("SELECT slug, enabled FROM leadgen_site_quotes WHERE site_id = 'visitor'") });
    same("publish/another address stays closed", L.publish, 404, (await visit(s, "other")).status);

    // what is saved on a published funnel stands on the page, whatever was opened before
    const sec = m.sections[1]!, path = `/sections/${sec.public_id}`;
    await s.ok("PATCH", path, { headline_text: "In which town?" });
    const changed = (await visit(s, "example")).html;
    same("publish/a saved text reaches the page", L.publish, [true, false], [changed.includes("In which town?"), changed.includes(SCREENS[1]!.words)]);
    await s.ok("PATCH", path, { headline_text: SCREENS[1]!.words });
    const back = await visit(s, "example");
    same("publish/set back: the page as before", L.back, [], diff(clean(first.html).split("\n"), clean(back.html).split("\n")).slice(0, 3));

    const theme = await s.ok("GET", `/funnels/${m.funnel}/theme`), own = theme.own ?? {};
    await s.ok("PUT", `/funnels/${m.funnel}/theme`, { theme_json: { ...own, palette: { ...(own.palette ?? {}), brand_primary: "#C2185B" } } });
    same("publish/a saved theme colour reaches the page", L.publish, true, /#c2185b/i.test((await visit(s, "example")).html));
    await s.ok("PUT", `/funnels/${m.funnel}/theme`, { theme_json: own });
    same("publish/theme set back", L.back, false, /#c2185b/i.test((await visit(s, "example")).html));

    const order = (list: Obj[]) => s.screens(m.quote.public_id, m.variant, list);
    const [one, two, three, four] = m.sections as [Obj, Obj, Obj, Obj];
    await order([one, four, three, two]);
    const html = (await visit(s, "example")).html, body = html.slice(html.indexOf("<body"));
    same("publish/a new order of screens reaches the page", L.publish, [all[0], all[3], all[2], all[1]], [...all].sort((a, b) => body.indexOf(a) - body.indexOf(b)));
    await order(m.sections.slice(0, 3));
    same("publish/a removed screen leaves the page", L.publish, all.slice(0, 3), words((await visit(s, "example")).html));
    await order(m.sections);

    await publish(s, m, "example", false);
    same("publish/turned off: no page", L.publish, 404, (await visit(s, "example")).status);
    await publish(s, m, "moved");
    same("publish/new address: opens there, closed at the old one", L.publish, [200, 404], [(await visit(s, "moved")).status, (await visit(s, "example")).status]);
    await publish(s, m, "example");
    const copy = await s.ok("POST", `/quotes/${m.quote.public_id}/duplicate`, {});
    same("publish/a copy isn't published", L.publish, 1, s.row("SELECT count(*) n FROM leadgen_site_quotes WHERE enabled = 1").n);
    if (copy.public_id) await s.call("DELETE", `/quotes/${copy.public_id}`);
    const inUse = await s.call("DELETE", `/sections/${m.sections[0]!.public_id}`);
    same("publish/deleting a screen in use is refused and names where", L.used, [true, true], [inUse.status >= 400, JSON.stringify(inUse.json).includes("Example funnel")]);
  });
}
const clean = (html: string) => html.replace(/"(content_version|config_version|cv|signed_config_token|section_order_hash|version)":("[^"]*"|\d+)/g, "").replace(/nonce="[^"]*"/g, "").replace(/([?&;"](?:v|cv)=)\w+/g, "$1").replace(/data-[a-z-]*version="[^"]*"/g, "").replace(/></g, ">\n<");

export async function leadFlow(s: Stage, m: Made, p: Awaited<ReturnType<typeof makePartner>>) {
  const at = (host: string) => s.partner.got.filter(g => new URL(g.url).hostname.startsWith(host));
  const book = () => s.all("SELECT offer_public_id, revenue, currency, conversions FROM leadgen_revenue_raw ORDER BY id").map(r => ({ ...r }));
  const carriers = JSON.stringify({ carriers: [{ name: "Offer One", bid: 9, url: "https://deal.example.com/one", logo: "https://deal.example.com/1.png" }, { name: "Offer Two", bid: 4, url: "https://deal.example.com/two", logo: "https://deal.example.com/2.png" }] });
  let page!: Page, formed: Obj | undefined, cookie = "", last: Obj | undefined, answer: Obj = {};
  // The product refuses test browsers here (its bot guard), and a test browser is never disguised. So the page is checked up to the
  // request it forms; the way from there to the partner is asked for by this script itself: own page load, own attempt, no browser.
  const direct = async (change: Obj = {}) => {
    if (!formed) throw new Error("the page formed no request, so there is nothing to ask with");
    const first = await s.send(`${SITE}/lg/example`); cookie = (first.headers.getSetCookie?.() ?? []).map(c => c.split(";")[0]).join("; "); await first.text();
    const made = await (await s.send(`${SITE}/lg/attempt?vid=${formed.funnel_variant_id}&u=${encodeURIComponent(SITE + "/lg/example")}`, { headers: { cookie } })).json() as Obj;
    const answers = { ...formed.answers }; for (const [k, value] of Object.entries(change)) answers[k] = { ...answers[k], value };
    last = { ...formed, funnel_attempt_id: made.funnel_attempt_id, signed_config_token: made.signed_config_token, session_id: made.session_id ?? formed.session_id, page_view_id: "pv_example", answers };
    return again();
  };
  const again = async () => {
    const res = await s.send(`${SITE}/lg/auction`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(last) });
    answer = await res.json().catch(() => ({})) as Obj;
    if (!res.ok) throw new Error(`the script's own request: ${res.status} ${JSON.stringify(answer).slice(0, 200)}`);
    return answer;
  };
  await flow("lead", L.lead, async () => {
    s.partner.answer = url => new Response(url.includes("partner-b") ? carriers : '{"ok":true}', { headers: { "content-type": "application/json" } });
    page = await s.open(390);
    page.on("request", r => { if (r.url().endsWith("/lg/auction")) formed = JSON.parse(r.postData() ?? "{}"); });
    same("walk/screens in their order", L.walk, SCREENS.map(x => x.words), await walk(page, "example"), { width: 390, place: "page" });
    await until(async () => formed, Boolean, 5000);
    same("lead/the page asks with every answer as typed", L.lead, { goal: "sell", zip: "90210", rooms: "7", first_name: "Ada", last_name: "Example", email: "ada@example.com" }, Object.fromEntries(Object.entries(formed?.answers ?? {}).map(([k, v]) => [k, String((v as Obj).value)])), { width: 390, place: "page" });
    for (const x of ["the browser's own request reaches the partner", "the offers drawn on the page"]) put(`lead/${x}`, "NOT CHECKED", { line: L.lead, width: 390, place: "page", why: "the product's bot guard answers 403 to a test browser, and a test browser is never disguised" });
    s.partner.got.length = 0;
    await direct();
    await until(async () => s.partner.got.length, n => n >= 2, 5000);
    const a = at("partner-a"), b = at("partner-b");
    same("lead/each partner is asked once, at its production address", L.lead, ["https://partner-a.example.com/lead", "https://partner-b.example.com/lead"], [...a, ...b].map(g => g.url), { place: "partner" });
    for (const key of Object.keys(TYPED)) for (const [host, got] of [["a", a], ["b", b]] as const)
      same(`lead/partner ${host} gets ${key} as answered`, L.lead, TYPED[key], got[0]?.body?.[key], { place: "partner" });
    same("lead/the partner gets its header", L.lead, ["from-example", "from-example"], [a[0]?.headers["x-example"], b[0]?.headers["x-example"]], { place: "partner" });
    same("lead/nothing beside the mapped fields is sent", L.lead, Object.keys(TYPED).sort(), Object.keys(a[0]?.body ?? {}).sort(), { place: "partner" });
    same("lead/booked once at its price", L.lead, [{ offer_public_id: p.lead.public_id, revenue: 30, currency: "USD", conversions: 1 }], book());
    const text = String(answer.banners_html ?? "");
    same("lead/the answer to the page holds the offers, best bid first", L.lead, [true, true, true], [text.includes("Offer One"), text.includes("Offer Two"), text.indexOf("Offer One") < text.indexOf("Offer Two")], { place: "answer" });
    const names = () => s.partner.events.map(e => e.event_name ?? e.event_type ?? e.event);
    same("lead/told as sent once", L.lead, 1, (await until(async () => names().filter(n => n === "lead_sent"), v => v.length > 0, 3000)).length, { place: "events" });
  });
  await flow("lead/sent again", L.lead, async () => {
    if (!last) throw new Error("no lead was sent before");
    const before = book(), told = s.partner.events.filter(e => JSON.stringify(e).includes('"lead_sent"')).length;
    await again().catch(() => {});
    same("lead/the same visit sent again is not booked or told twice", L.lead, [before, told], [book(), s.partner.events.filter(e => JSON.stringify(e).includes('"lead_sent"')).length]);
  });
  await flow("lead/a press on an offer", L.lead, async () => {
    const hrefs = [...String(answer.banners_html ?? "").matchAll(/href="([^"]+)"/g)].map(x => new URL(x[1]!.replaceAll("&amp;", "&"), SITE).href), href = hrefs.find(h => /\/lg\/|deal\.example/.test(h)) ?? "";
    const res = href.startsWith(SITE) ? await s.send(href, { headers: { cookie } }) : null, end = res ? res.headers.get("location") ?? `no address, answer ${res.status}` : href || "no link in the answer";
    same("lead/an offer leads to its own address", L.lead, "https://deal.example.com/one", end.split("?")[0], { place: "answer" });
  });
  await flow("lead/a rule leaves an offer out", L.lead, async () => {
    const path = `/auctions/${p.auction.public_id}/rules`, tree = JSON.stringify(await s.ok("GET", `/auctions/${p.auction.public_id}/buckets`)), share = /"shares":\[\{.*?"public_id":"([^"]+)"/.exec(tree)?.[1], rule = (value: string) => ({ share_id: share, rule_level: "offer", target_offer_id: p.bid.id, action: "exclude", conditions_json: { groups: [{ field: "goal", op: "eq", value }] } });
    if (!share) throw new Error("no share found in " + tree.slice(0, 400));
    for (const [value, want] of [["sell", [1, 0]], ["buy", [1, 1]]] as const) {
      const made = await s.ok("POST", path, rule(value)); s.partner.got.length = 0;
      await direct(); await new Promise(r => setTimeout(r, 200));
      same(`lead/rule "goal is ${value}, leave out B", answered sell`, L.lead, want, [at("partner-a").length, at("partner-b").length], { place: "partner" });
      await s.ok("DELETE", `${path}/${made.public_id}`);
    }
  });
  await flow("lead/refused by the partner", L.lead, async () => {
    const before = book(), sent = s.partner.events.length;
    s.partner.answer = url => url.includes("partner-b") ? new Response(carriers) : new Response('{"error":"no"}', { status: 422 });
    s.partner.got.length = 0;
    await direct();
    await until(async () => s.partner.got.length, n => n >= 2, 12_000);
    await new Promise(r => setTimeout(r, 300));
    same("lead/a refused lead is not booked", L.lead, before, book());
    same("lead/a refused lead is not told as sent", L.lead, 0, s.partner.events.slice(sent).filter(e => JSON.stringify(e).includes('"lead_sent"')).length, { place: "events" });
  });
  await flow("lead/partner b is down", L.lead, async () => {
    s.partner.answer = url => { if (url.includes("partner-b")) throw new Error("down"); return new Response('{"ok":true}'); };
    s.partner.got.length = 0;
    const before = book().length;
    await direct();
    await until(async () => book().length, n => n > before, 12_000);
    same("lead/one partner down: the other's lead is sent and booked", L.lead, [1, before + 1], [at("partner-a").length, book().length]);
  });
  await flow("lead/another answer", L.lead, async () => {
    s.partner.answer = url => new Response(url.includes("partner-b") ? carriers : '{"ok":true}'); s.partner.got.length = 0;
    await direct({ goal: "buy" }); await until(async () => s.partner.got.length, n => n >= 2, 5000);
    same("lead/another answer reaches the partner in the partner's words", L.lead, ["BUY", "BUY"], [at("partner-a")[0]?.body?.goal, at("partner-b")[0]?.body?.goal], { place: "partner" });
  });
  await flow("lead/a needed answer is missing", L.lead, async () => {
    const p4 = await s.open(390);
    await enter(p4, "example");
    await until(() => shown(p4), v => v !== "");
    await p4.locator("[data-lg-section] button:visible").filter({ hasText: /^\s*Next\s*$/ }).first().click({ timeout: 1500 }).catch(() => {});
    await p4.waitForTimeout(500);
    same("walk/a needed answer that is missing keeps the screen", L.walk, SCREENS[0]!.words, await shown(p4), { width: 390, place: "page" });
    await SCREENS[0]!.answer!(p4);
    await p4.locator("[data-lg-section] button:visible").filter({ hasText: /^\s*Next\s*$/ }).first().click();
    await until(() => shown(p4), v => v === SCREENS[1]!.words);
    await p4.goBack().catch(() => {});
    same("walk/Back shows the screen before", L.walk, SCREENS[0]!.words, await until(() => shown(p4), v => v === SCREENS[0]!.words, 2500), { width: 390, place: "page" });
    same("walk/its answer is still picked", L.walk, true, await p4.evaluate(() => /true|checked/.test([...(globalThis as any).document.querySelectorAll('[data-question-id="q_goal"] button, [data-question-id="q_goal"] [role=radio], [data-question-id="q_goal"] input')].filter((e: any) => /sell/i.test(e.textContent + e.value)).map((e: any) => (e.getAttribute("aria-pressed") ?? "") + (e.getAttribute("aria-checked") ?? "") + (e.checked ? "checked" : "")).join())), { width: 390, place: "page" });
    await p4.context().close();
  });
  await page?.context().close().catch(() => {});
}

// ---- saving ----------------------------------------------------------------------------------------------------------
/** Each record that knows a version: read it, let somebody else save, then save with the old version. */
export async function twoSaves(s: Stage, m: Made) {
  const look = { "X-Look-Version": "1" }, sec = `/sections/${m.sections[0]!.public_id}`, q = m.quote;
  const theme = (await s.ok("POST", "/themes", { name: "Example theme", roles: { brand_primary: "#1B3A5C", accent: "#2E6BB0", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16, headline_weight: 700 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" }, button_style: { fill: "fill" } })).item.id;
  const web = (n: number) => ({ v: 1, connectors: [{ id: "00000000-0000-4000-8000-000000000001", kind: "web", name: "Example " + n, web: { url: "https://example.com/c" + n, method: "POST", body: "json", headers: [] } }], plan: [] });
  const cases: { name: string; get: string; put: string; method?: string; body: (n: number) => Obj; pick: (j: any) => unknown }[] = [
    { name: "screen", get: sec, put: sec, method: "PATCH", body: n => ({ headline_text: "Words " + n }), pick: j => j.headline_text },
    { name: "library theme", get: `/themes/${theme}`, put: `/themes/${theme}`, method: "PATCH", body: n => ({ name: "Theme " + n }), pick: j => j.item.name },
    { name: "funnel theme", get: `/funnels/${m.funnel}/theme`, put: `/funnels/${m.funnel}/theme`, body: n => ({ theme_json: { typography: { size: ["s", "m", "l"][n % 3] } } }), pick: j => (j.own ?? j.theme).typography.size },
    { name: "page frame", get: `/funnels/${m.funnel}/frame`, put: `/funnels/${m.funnel}/frame`, body: n => ({ frame_config_json: { version: 1, template: "centered", section_slot: { max_width_px: 500 + n * 20 } } }), pick: j => j.frame_config.section_slot.max_width_px },
    { name: "progress settings", get: `/dyn/l6/progress?quote=${q.public_id}`, put: `/dyn/l6/progress?quote=${q.public_id}`, body: n => ({ counter: { place: "header", format: "step_words", hide_on: [], total: 5 + n } }), pick: j => (j.settings ?? j).counter?.total },
    { name: "connections", get: `/dyn/l11/quotes/${q.public_id}/connectors`, put: `/dyn/l11/quotes/${q.public_id}/connectors`, body: web, pick: j => (j.settings ?? j).connectors[0]?.name },
  ];
  const read = async (c: (typeof cases)[number]) => { const r = await s.call("GET", c.get, undefined, look); return { v: c.pick(r.json), etag: r.etag }; };
  for (const c of cases) await flow(`two saves/${c.name}`, L.save, async () => {
    const send = (n: number, tag?: string | null) => s.call(c.method ?? "PUT", c.put, c.body(n), { ...look, ...(tag ? { "If-Match": tag } : {}) });
    const want = (n: number) => c.name === "funnel theme" ? ["s", "m", "l"][n % 3] : c.name === "page frame" ? 500 + n * 20 : c.name === "progress settings" ? 5 + n : { screen: "Words ", "library theme": "Theme ", connections: "Example " }[c.name] + n;
    const start = await send(1);
    if (start.status > 299) throw new Error(`refused (${start.status}) ${JSON.stringify(start.json).slice(0, 160)}`);
    const seen = await read(c);
    same(`save/${c.name}: stands after a reload`, L.keep, want(1), seen.v);
    if (!seen.etag) return put(`two saves/${c.name}`, "NOT CHECKED", { line: L.save, why: "the record gives no version to save against" });
    const first = await send(2, seen.etag);
    const late = await send(3, seen.etag);
    same(`two saves/${c.name}: the first is kept, the late one refused with words`, L.save, [200, true, want(2), true], [first.status, late.status >= 400 && late.status < 500, (await read(c)).v, /saved|reload|changed|try again|save again/i.test(JSON.stringify(late.json))]);
    const tag = (await read(c)).etag, both = await Promise.all([send(4, tag), send(3, tag)]);
    const kept = (await read(c)).v, winner = both.findIndex(r => r.status < 300);
    same(`two saves/${c.name}: at the same moment one wins, the other is told`, L.save, [1, want(winner === 0 ? 4 : 3)], [both.filter(r => r.status < 300).length, kept]);
    const again = await send(1, (await read(c)).etag);
    same(`set back/${c.name}`, L.back, [200, want(1)], [again.status, (await read(c)).v]);
  });
  await s.ok("PATCH", sec, { headline_text: SCREENS[0]!.words });
  await s.ok("PUT", `/funnels/${m.funnel}/theme`, { theme_json: {} });
  await flow("two saves/one refused value beside good ones", L.save, async () => {
    const before = await s.ok("GET", sec), bad = await s.call("PATCH", sec, { headline_text: "Good words", content_json: { components: [{ type: "NoSuchPart", question_id: "x" }] } });
    same("save/a refused save changes nothing", L.save, [true, []], [bad.status >= 400, diff(before, await s.ok("GET", sec))]);
  });
}

/** Two editor windows on one screen. */
export async function twoWindows(s: Stage, m: Made) {
  const id = m.sections[2]!.public_id as string, url = `${EDITOR}/admin/leadgen/sections/${id}/edit?quote_id=${m.quote.public_id}`;
  const stored = async () => (await s.ok("GET", "/sections/" + id)) as Obj;
  const label = (j: Obj) => j.content_json.components.at(-1).props.label;
  const type = async (p: Page, qid: string, control: string, value: string) => {
    await p.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().evaluate((e: any) => e.click());
    const box = p.locator(`[data-insp-control$="${control}"] input:visible, [data-insp-control$="${control}"] textarea:visible`).first();
    await box.fill(value); await box.press("Tab");
  };
  await flow("two windows/one screen", L.windows, async () => {
    const [a, b] = [await s.open(), await s.open()];
    await a.goto(url); await b.goto(url);
    await type(a, "n2", "/content/label", "From window A");
    await type(b, "n2", "/content/label", "From window B");
    const press = async (p: Page) => { const r = p.waitForResponse(x => x.request().method() === "PATCH" && /\/sections\/lgs_/.test(x.url()), { timeout: 5000 }).catch(() => null);
      await p.locator("#lg-section-save").click(); const all = p.locator("[data-insp-save-all]"); await Promise.race([r, all.waitFor({ timeout: 5000 }).catch(() => {})]); if (await all.isVisible().catch(() => false)) await all.click(); return (await r)?.status() ?? 0; };
    const one = await press(a);
    same("two windows/the first save is stored", L.windows, [200, "From window A"], [one, label(await stored())], { width: 1600, place: "editor" });
    const two = await press(b);
    await b.waitForTimeout(300);
    const said = await b.evaluate(() => (globalThis as any).document.body.innerText as string);
    same("two windows/the late window doesn't write over it and is told", L.windows, [false, "From window A", true], [two === 200, label(await stored()), /nothing was saved|someone else|changed (since|meanwhile|elsewhere)|reload/i.test(said)], { width: 1600, place: "editor" });
    same("two windows/the late window keeps its own typing", L.windows, "From window B", await b.locator('[data-insp-control$="/content/label"] input:visible, [data-insp-control$="/content/label"] textarea:visible').first().inputValue().catch(() => "gone"), { width: 1600, place: "editor" });
    await a.context().close(); await b.context().close();
  });
  await flow("two windows/one theme, two fields", L.windows, async () => {
    const themes = await s.ok("GET", "/themes"), t = (themes.items ?? themes.themes).find((x: Obj) => /^Theme|^Example theme/.test(x.name)), path = `/themes/${t.id}`, look = { "X-Look-Version": "1" };
    const seen = await s.call("GET", path, undefined, look), item = seen.json.item;
    await s.ok("PATCH", path, { typography: { ...item.typography, base_px: 18 } }, look);
    const late = await s.call("PATCH", path, { controls: { ...item.controls, field_height: "large" } }, look), end = (await s.ok("GET", path)).item;
    same("two windows/a theme's two fields are both kept", L.windows, [200, 18, "large"], [late.status, end.typography.base_px, end.controls.field_height]);
    await s.ok("PATCH", path, { typography: item.typography, controls: item.controls }, look);
    same("set back/library theme, every value", L.back, [], diff({ ...item, updated_at: 0 }, { ...(await s.ok("GET", path)).item, updated_at: 0 }));
  });
}
