// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; what is exported is typed for the tests.
// T129 set-up: made-up funnels with connections, a gate over every request of the editor (noted, held, answered wrongly), and a
// person's eyes and hands on the Connectors page. Everything is found by role, name and words; all words stand at the top here.
import { planChoice } from "./event-plan-choice";
import type { Page } from "playwright";
import { EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import app from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { ctxCapture } from "./leadgen-analytics-harness";
import { markNewerEngine, markOlderEngine } from "./dyn-look-engine-marker";
import { noteBreak } from "./cms-design";
import { addSite } from "./x06-a2-sqlite";
import { expect } from "vitest";
export type { Obj };

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;

export const NINE = ["Amplitude", "Facebook", "Google Analytics", "Google Ads", "AppLovin", "Loops", "App account", "Pixel", "Web address"];
export const LINES = {
  refused: "Not saved. Try again.", unsure: "Save not confirmed. Try again.", other: "Changed in another window. Copy your change, reload, then save again.",
  https: "Enter an address that starts with https://.", header: "Header name: no spaces.",
  keyRefused: "Key not saved. Try again.", keyUnsure: "Key not confirmed. Save it again.", older: "Not saved. Move this funnel to the new engine first.",
};
export const LONG = "W".repeat(60);
export const TAG = "G-ZX98YU76TR";
/** Words of the server, the browser or the program: none of them is ever shown. */
export const FOREIGN = /zebra|failed to fetch|load failed|networkerror|unexpected (token|end)|\bjson\b(?!$)|\b(400|409|412|500|503)\b|bad_request|abort|could not save|\bengine_|undefined|\[object/i;

const id = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const web = (url: string, more: Obj = {}) => ({ method: "POST", url, headers: [], body: "json", ...more });
/** One connection of each kind, shaped like the ones in the committed fixture. */
export const C: Record<string, Obj> = {
  Pine: { id: id(1), name: "Pine", kind: "web", preset: "amplitude", web: web("https://pine.example/2/httpapi") },
  Fern: { id: id(2), name: "Fern", kind: "facebook", preset: "facebook_server", web: web("https://fern.example"), facebook: { pixel_ids: ["111000111000111", "222000222000222"], browser: true, server: true, api_version: "v20.0" } },
  Moss: { id: id(3), name: "Moss", kind: "web", preset: "ga4_server", web: web("https://moss.example/g/collect", { body: "query", headers: [{ name: "Content-Type", value: "text/plain;charset=UTF-8" }] }) },
  Adler: { id: id(4), name: "Adler", kind: "google_ads", google_ads: { tag_id: "AW-12345" } },
  Lime: { id: id(5), name: "Lime", kind: "applovin", applovin: { event_key: "00000000-0000-4000-8000-000000000000" } },
  Loom: { id: id(6), name: "Loom", kind: "web", preset: "loops", web: web("https://loom.example/send", { headers: [{ name: "Authorization", value: "Bearer {{vault:api_key}}" }], test_addresses_only: false }) },
  Oak: { id: id(7), name: "Oak", kind: "app_account", preset: "app_account", app_account: { base_url: "https://oak.example" } },
  Rose: { id: id(8), name: "Rose", kind: "pixel", pixel: { script_url: "https://px.example/tag", pixel_id: "PX9", call: { global: "rose", style: "fn", init: "init", track: "track" } } },
  Post: { id: id(9), name: "Post", kind: "web", web: web("https://post.example/in") },
};
export const KIND: Record<string, string> = { Pine: "Amplitude", Fern: "Facebook", Moss: "Google Analytics", Adler: "Google Ads", Lime: "AppLovin", Loom: "Loops", Oak: "App account", Rose: "Pixel", Post: "Web address" };
/** What the App account's one call sends: too long for one line at either width. */
export const SENDS = ["email", "name", "referralCode", ...Array.from({ length: 24 }, (_, i) => "sampleField" + (i + 1))];
const labelCell = (event: string) => ({ key: "ads-" + event, connector_id: C.Adler!.id, event, rules: {}, fields: [{ name: "transaction_id", source: { event: "event_id" } }] });

const EYES = String.raw`window.T129 = (() => {
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 && s.clipPath !== "inset(50%)"; };
  const CLICK = "button, a[href], summary, [role=button], [role=tab], [role=menuitem], [role=option], [aria-expanded]", BOX = "input:not([type=hidden], [type=checkbox], [type=radio]), select, textarea", SWITCH = "input[type=checkbox], [role=switch]";
  const clean = t => (t || "").replace(/[‹›▶►▸▾▼▴▲⌄✓✔●○←↩↻\uFE0E\uFE0F]/g, " ").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), text = e => clean(e.innerText);
  const spoken = e => clean(e.getAttribute("aria-label")) || text(e);
  const q = (s, root) => [...(root || document).querySelectorAll(s)].filter(seen);
  const mark = (key, e) => { for (const x of document.querySelectorAll('[data-t129="' + key + '"]')) if (x !== e) x.removeAttribute("data-t129"); if (e) e.setAttribute("data-t129", key); return e; };
  const hit = e => { for (const x of document.querySelectorAll("[data-t129-hit]")) x.removeAttribute("data-t129-hit"); if (e) e.setAttribute("data-t129-hit", ""); return !!e; };
  const plus = () => q("button, a, summary, [role=button]").find(e => /^\+ ?Connect(ion|or)$/.test(text(e)));
  const root = () => { const tab = [...document.querySelectorAll("button, a, [role=tab]")].find(e => clean(e.textContent) === "Screens"); let p = plus() || document.querySelector("[data-t129=root]"); if (!p) return null;
    while (p.parentElement && p.parentElement !== document.body && !p.parentElement.contains(tab)) p = p.parentElement; return p.dataset.t129 === "box" ? p : mark("root", p); };
  const R = () => root() || document.body;
  const nameOf = e => { const by = (e.getAttribute("aria-labelledby") || "").split(/\s+/).map(i => i && document.getElementById(i)).filter(Boolean), up = e.closest("label");
    const L = [...by, ...(e.labels || []), ...(up ? [up] : [])].map(l => own(l) || [...l.children].filter(c => !c.matches(BOX) && !c.querySelector(BOX)).map(text).find(Boolean) || text(l)), prev = e.previousElementSibling;
    return clean([...L, e.getAttribute("aria-label") || "", prev && !prev.matches(BOX) ? text(prev) : "", e.parentElement.previousElementSibling ? text(e.parentElement.previousElementSibling).slice(0, 40) : ""].find(Boolean) || "").replace(/[*:]+$/, "").trim(); };
  /** Every control a person can see there: its name, its kind, what stands in it, what it offers. */
  const controls = where => { const root = typeof where === "string" ? document.querySelector(where) : where, out = []; if (!root) return out;
    for (const e of q(BOX, root)) out.push({ e, name: nameOf(e), kind: e.matches("select") ? "list" : "box", value: e.matches("select") ? (e.selectedOptions[0] || {}).text || "" : e.value, options: e.matches("select") ? [...e.options].map(o => clean(o.text)) : [], ro: !!e.readOnly || !!e.disabled });
    for (const e of q(SWITCH, root)) out.push({ e, name: nameOf(e) || text(e.parentElement), kind: "switch", value: e.matches("input") ? e.checked : e.getAttribute("aria-checked") === "true", options: [], ro: !!e.disabled });
    const bars = new Set(q("button[aria-pressed], [role=radio]", root).map(e => e.parentElement));
    for (const g of bars) { const L = [...g.children].filter(e => seen(e) && e.matches("[aria-pressed], [role=radio]")), on = L.find(e => e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true"); out.push({ e: g, name: nameOf(g), kind: "bar", value: on ? text(on) : "", options: L.map(text), ro: false }); }
    return out.sort((a, b) => a.e.compareDocumentPosition(b.e) & 4 ? -1 : 1); };
  const plain = c => c.map(({ e, ...x }) => x);
  /** The open connection: around Cancel, up to the first thing that holds the field Name, never the list with its + Connection. */
  const box = () => { const p = plus(); for (const c of q("button").filter(e => text(e) === "Cancel")) for (let x = c.parentElement; x && x !== document.body && !(p && x.contains(p)); x = x.parentElement) if (controls(x).some(k => /^name$/i.test(k.name))) return mark("box", x); return mark("box", null); };
  const named = name => { const b = box(); return q("*", R()).filter(e => (own(e) === name || e.children.length === 0 && text(e) === name) && !e.closest("option, svg, dialog") && !(b && b.contains(e))); };
  const row = (name, others) => { const e = named(name)[0]; if (!e) return null; const b = box(), p = plus(), no = others.filter(o => o !== name).flatMap(o => named(o)); let r = e;
    while (r.parentElement && r.parentElement !== root() && !(b && r.parentElement.contains(b)) && !(p && r.parentElement.contains(p)) && !no.some(x => r.parentElement.contains(x))) r = r.parentElement; return r; };
  const rows = names => names.map(n => { const r = row(n, names); if (!r) return { name: n, times: 0, text: "", high: 0 }; const e = named(n)[0], s = getComputedStyle(e), b = r.getBoundingClientRect();
    return { name: n, times: named(n).length, text: text(r), high: Math.round(b.height), bold: +s.fontWeight, dots: s.textOverflow, title: [e, ...q("[title]", r), r].map(x => x.title || "").find(Boolean) || "", cut: e.scrollWidth > e.clientWidth + 1, right: Math.round(b.right) }; });
  const toRow = (name, others) => { const r = row(name, others); if (!r) return false; const e = named(name)[0], edit = q("button, a", r).find(b => /^edit$/i.test(text(b))); return hit(edit || e.closest(CLICK) || q(CLICK, r)[0] || r); };
  const pressable = (re, where) => q(CLICK, where).filter(e => re.test(text(e)) || re.test(spoken(e)));
  const isOpen = f => f.matches("summary") ? f.parentElement.open : f.getAttribute("aria-expanded") === "true";
  const folds = where => q("summary, [aria-expanded]", where).filter(e => !e.matches("select, input") && !e.closest("[data-t129-row]"));
  /** The nine kinds to add: the smallest thing that offers them all. */
  const picker = () => { const W = ${JSON.stringify(NINE)}, all = q(CLICK), of = w => all.filter(e => text(e).toLowerCase().includes(w.toLowerCase()) && text(e).length < w.length + 60); let best = null; // today's words are longer: which words are right is asked by the rows
    for (const a of of(W[0])) for (let p = a.parentElement; p && p !== document.body; p = p.parentElement) if (W.every(w => of(w).some(e => p.contains(e)))) { if (!best || best.contains(p)) best = p; break; } return mark("picker", best); };
  /** The question of Remove: the open dialog in front, never the row's own last line. */
  const ask = () => { const has = (d, w) => q("button", d).some(e => text(e).toLowerCase() === w); return mark("ask", q("dialog[open], [role=dialog], [role=alertdialog]").filter(d => has(d, "remove") && has(d, "cancel") && !controls(d).some(k => /^name$/i.test(k.name))).pop() || null); };
  const lines = t => q("body *").filter(e => !e.closest("option, svg, script, style") && text(e) === t && ![...e.children].some(c => seen(c) && text(c) === t));
  const says = () => [...new Set(q("body *").filter(e => own(e) && !e.closest("option, svg, script, style")).map(text))].filter(t => t.length < 300);
  /** How a line stands to a box: under or over it, touching nothing. */
  const beside = (t, re) => { const l = lines(t)[0], c = controls(R()).concat(controls("[data-t129=box]")).filter(c => new RegExp(re, "i").test(c.name)); if (!l) return "the line isn't there: " + t; if (!c.length) return "no box " + re;
    const a = l.getBoundingClientRect(); const d = Math.min(...c.map(c => { const b = c.e.getBoundingClientRect(), y = Math.max(a.top - b.bottom, b.top - a.bottom, 0), x = Math.max(a.left - b.right, b.left - a.right, 0); return y + x; })); return d > 24 ? "the line stands " + Math.round(d) + " px away from its box" : ""; };
  /** Nothing with words may lie over the line or under it. */
  const over = t => { const l = lines(t)[0]; if (!l) return []; l.scrollIntoView({ block: "center" }); const a = l.getBoundingClientRect(); return q("*", R()).filter(e => own(e) && !l.contains(e) && !e.contains(l) && !e.closest("option, svg")).filter(e => { const b = e.getBoundingClientRect(); return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1; }).map(e => own(e).slice(0, 40)); };
  /** T448.2-17: the one Save stands in the header; a panel's own Save goes. */
  const saves = () => { const head = q("#lg-variant-save").filter(e => text(e) === "Save"); if (head.length) return head; const b = box(), all = q("button", R()).concat(b ? q("button", b) : []).filter((e, i, L) => L.indexOf(e) === i && text(e) === "Save"), c = b && q("button", b).find(e => text(e) === "Cancel"), p = plus();
    const far = (x, y) => { const a = x.getBoundingClientRect(), b = y.getBoundingClientRect(); return Math.abs(a.top - b.top) * 4 + Math.abs(a.left - b.left); };
    const at = c || p; return at ? all.sort((x, y) => far(x, at) - far(y, at)) : all; };
  const nearSave = re => { const c = controls("[data-t129=box]").find(c => re.test(c.name)); if (!c) return null; for (let p = c.e.parentElement; p; p = p.parentElement) { const s = q("button", p).filter(e => /^save$/i.test(text(e))); if (s.length) return s.length === 1 && !q("button", p).some(e => text(e) === "Cancel") ? s[0] : null; } return null; };
  const content = names => { for (const e of document.querySelectorAll("[data-t129-content]")) e.removeAttribute("data-t129-content"); for (const n of names) for (const e of named(n)) e.setAttribute("data-t129-content", ""); };
  return { seen, own, text, spoken, q, mark, hit, plus, root, box, controls, plain, named, row, rows, toRow, pressable, isOpen, folds, picker, ask, lines, says, beside, over, saves, nearSave, content, nameOf };
})();`;

export interface Control { name: string; kind: "box" | "list" | "switch" | "bar"; value: string | boolean; options: string[]; ro: boolean }
export type Reply = "204" | "400" | "412" | "500" | "503" | "letters" | "cut" | "lost" | "silence";
export interface World {
  page: Page; kit: Awaited<ReturnType<typeof openKit>>; quote: string; num: number; funnel: string; names: string[]; site: string; offer: string;
  /** Requests that write, in order; what the reply of a kind of request is to be; replies held back. */
  writes: { method: string; path: string; body: Obj | null }[]; answer: { to: RegExp; as: Reply; times: number } | null; hold: RegExp | null; held: { path: string; go(): void }[];
  asked: string[]; stored(quote?: number): Obj; raw(quote?: number): string; keys(owner?: string): { owner_id: string; key_name: string; last4: string }[]; window(): Promise<Page>; close(): Promise<void>;
}
export interface Options { have?: string[]; older?: boolean; fixture?: boolean; keys?: Record<string, string>; rename?: Record<string, string> }

export async function startWorld(width: number, o: Options = {}): Promise<World> {
  const kit = await openKit({ seedOffers: !!o.fixture }), db = kit.database;
  const club = String((await kit.send("POST", "/dyn/l8/offers", { name: "Club", provider: "stripe", mode: "test", status: "active",
    products: [{ key: "new_1", name: "Four", kind: "subscription", addon: false, regular_cents: 2499, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: "price_fixture4", labels: [] }], price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } }, label_settings: { static: {} }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } } })).id);
  const screen = async (name: string, more: Obj[] = []) => (await kit.send("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
    content_json: { components: [{ type: "TextBlock", question_id: name.toLowerCase() + "_line", props: { role: "body", text: name + " text" } }, ...more, { type: "ContinueButton", question_id: name.toLowerCase() + "_go", props: { label: "Continue" } }] } })).id;
  const shared = await screen("Welcome"), details = await screen("Details", o.have?.includes("Oak") ? [{ type: "Checkout", question_id: "buy", props: { source: { offer: club }, mode: "buy", plans_look: "theme", price_shown: "total", show: { plans: true, summary: false, payment: true, guarantee: false } } }] : []);
  const q = await kit.send("POST", "/quotes", { quote_name: "Spring", funnel_name: "Spring", activity: "quote_funnel", verticals: ["life"], status: "active" }), num = Number(q.id), funnel = String(q.funnels[0].public_id);
  await kit.send("PUT", `/quotes/${q.public_id}/shared-page`, { name: "First", sections: [{ section_id: shared, position: 0 }] });
  await kit.send("PUT", `/variants/${q.funnels[0].variants[0].public_id}`, { pages: [{ slots: [{ kind: "fixed", section_id: details }] }] });
  await (o.older ? markOlderEngine : markNewerEngine)(db, funnel);
  const have = (o.have ?? []).map(n => ({ ...structuredClone(C[n]!), name: o.rename?.[n] ?? n }));
  const plan: Obj[] = o.have?.includes("Adler") ? [{ moment: "purchase", cells: [labelCell("First"), labelCell("Second")] }] : [];
  if (o.have?.includes("Oak")) plan.push({ moment: "email_given", cells: [{ key: "oak-register", connector_id: C.Oak!.id, event: "", op: "register", rules: { require: ["email"] }, fields: SENDS.map(name => ({ name, source: { const: name } })) }] });
  if (have.length) db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)").run(num, JSON.stringify({ v: 1, connectors: have, plan, secret_answers: [] }));
  for (const [n, v] of Object.entries(o.keys ?? {})) await vaultPut(kit.env.DB, kit.env as never, { kind: "connector", id: C[n]!.id }, n === "Fern" ? "capi_token" : "api_key", v);
  addSite(db as never, "sample", "Example", "finance"); db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample', 'sample.example', 'active')").run();
  // Straight into the store: the checks before publishing (a payment key) aren't part of this batch.
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, settings_overrides_json) VALUES ('sample', ?, 1, ?)").run(num, JSON.stringify({ ga4_measurement_id: TAG }));
  kit.env.MEDIA = { async get() { return null; }, async head() { return null; } }; // the fixture's pictures aren't in the repository
  db.prepare("DELETE FROM leadgen_media_platforms").run();
  for (const [name, on] of [["larch", 1], ["birch", 0]] as const) db.prepare("INSERT INTO leadgen_media_platforms (platform, enabled, postback_url_template) VALUES (?, ?, 'https://post.example/back')").run(name, on);
  for (let i = 0; i < 3; i++) db.prepare("INSERT INTO leadgen_dyn_send_log (quote_id, connector_id, moment, event, outcome, http_status, created_at) VALUES (?, ?, 'quote_started', ?, 'accepted', 200, ?)").run(num, C.Pine!.id, "Sample event " + (i + 1), Date.now() - i * 60000);

  const w = { kit, quote: String(q.public_id), num, funnel, names: have.map(c => c.name), offer: club, writes: [], answer: null, hold: null, held: [], asked: [], window,
    raw: (n = num) => String((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'").get(n) as Obj)?.json ?? ""),
    stored: (n = num) => { const t = w.raw(n); return t ? JSON.parse(t) : { connectors: [], plan: [] }; },
    keys: (owner?: string) => (db.prepare("SELECT owner_id, key_name, last4 FROM leadgen_dyn_vault ORDER BY owner_id, key_name").all() as Obj[]).filter(k => !owner || k.owner_id === owner),
    async close() { for (const h of w.held) h.go(); await kit.close(); } } as World;
  async function window() {
    const page = await kit.open(width, width < 800 ? 844 : 900);
    page.removeAllListeners("dialog"); page.on("dialog", d => { w.asked.push(d.type() + ": " + d.message()); d.accept(d.defaultValue()).catch(() => {}); });
    page.on("pageerror", e => { if (!/serviceWorker/.test(e.message)) process.stdout.write("[page error] " + e.message.slice(0, 300) + "\n"); });
    await page.addInitScript(EYES);
    await page.route("**/*", async route => {
      const r = route.request(), url = new URL(r.url()), path = url.pathname + url.search, method = r.method(), body = r.postData();
      if (url.origin !== EDITOR) return route.fallback();
      if (!/^\/(api\/)?admin\//.test(url.pathname)) { // fonts and page scripts: the whole worker, as an operator's browser meets it
        const res = await app.fetch(new Request(url.href, { headers: r.headers() }), { ...kit.env, ADMIN_HOST: url.hostname } as never, ctxCapture().ctx as never);
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
      }
      if (method === "GET" || /double-count-check|preview|validate|checks?\b/.test(path)) return route.fallback();
      let sentBody: Obj | null = null; try { sentBody = JSON.parse(body ?? "null"); } catch { /* not JSON */ }
      w.writes.push({ method, path, body: sentBody });
      const a = w.answer && w.answer.times > 0 && w.answer.to.test(method + " " + path) ? w.answer : null; if (a) a.times--;
      const wait = async () => { if (w.hold?.test(method + " " + path)) await new Promise<void>(go => w.held.push({ path, go })); };
      if (a?.as === "silence") { await new Promise<void>(go => w.held.push({ path, go })); return route.abort().catch(() => {}); }
      if (a && /^(400|412|500|503)$/.test(a.as)) { await wait(); return route.fulfill({ status: Number(a.as), contentType: "application/json", body: '{"ok":false,"error":"zebra_internal","message":"Zebra row 7 broke"}' }).catch(() => {}); }
      const res = await kit.ask(path, { method, headers: r.headers(), body }), bytes = Buffer.from(await res.arrayBuffer()), headers = Object.fromEntries(res.headers); delete headers["content-length"];
      await wait();
      if (a?.as === "lost") return route.abort("connectionreset").catch(() => {});
      if (a?.as === "204") return route.fulfill({ status: 204, body: "" }).catch(() => {});
      if (a?.as === "letters") return route.fulfill({ status: 200, contentType: "text/plain", body: "zebra letters" }).catch(() => {});
      if (a?.as === "cut") return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"zebra":[{"na' }).catch(() => {});
      return route.fulfill({ status: res.status, headers, body: bytes }).catch(() => {});
    });
    return page;
  }
  w.page = await window(); return w;
}

export const js = <T = unknown>(page: Page, code: string): Promise<T> => page.evaluate(code) as Promise<T>;
export async function until<T>(page: Page, read: () => Promise<T> | T, ok: (x: T) => unknown, ms = 6000): Promise<T> { const end = Date.now() + ms; let x = await read(); while (!ok(x) && Date.now() < end) { await page.waitForTimeout(120); x = await read(); } return x; }
export async function enter(w: World, page = w.page, quote = w.quote) {
  const to = `${EDITOR}/admin/leadgen/quotes/${quote}/edit#tab=dyn-connectors`; // the same address with a # would load nothing
  if (page.url().split("#")[0] === to.split("#")[0]) await page.reload({ waitUntil: "domcontentloaded" }); else await page.goto(to, { waitUntil: "domcontentloaded" });
  if (!await until(page, () => js<boolean>(page, "!!T129.plus()"), Boolean, 12000)) { await page.getByText("Data", { exact: true }).first().click().catch(() => {}); if (!await until(page, () => js<boolean>(page, "!!T129.plus()"), Boolean, 8000)) throw new Error("no + Connection on the page: " + (await js<string[]>(page, "T129.says()")).join(" | ").slice(0, 500)); }
  await page.evaluate("document.fonts.ready"); await page.waitForTimeout(500); await js(page, "T129.root()");
}
export const hit = async (page: Page, find: string, what: string, how: { twice?: boolean; force?: boolean } = {}) => { if (!await js<boolean>(page, `T129.hit(${find})`)) throw new Error(`${what} isn't there; the page reads: ${(await js<string[]>(page, "T129.says()")).join(" | ").slice(0, 700)}`); const at = page.locator("[data-t129-hit]"); await (how.twice ? at.dblclick({ force: how.force }) : at.click({ force: how.force })); await page.waitForTimeout(300); };
export const press = (page: Page, name: string, how = {}, where = "null") => hit(page, `T129.pressable(/^${name.replace(/[+?.]/g, "\\$&")}$/i, ${where})[0]`, name, how);
export const rowsOf = (page: Page, names: string[]) => js<{ name: string; times: number; text: string; high: number; bold: number; dots: string; title: string; cut: boolean }[]>(page, `T129.rows(${JSON.stringify(names)})`);
export const isOpen = (page: Page) => js<boolean>(page, "!!T129.box()");
export async function openRow(w: World, name: string, page = w.page, how = {}) { if (!await js<boolean>(page, `T129.toRow(${JSON.stringify(name)}, ${JSON.stringify(w.names)})`)) throw new Error("no row " + name + "; the page reads: " + (await js<string[]>(page, "T129.says()")).join(" | ").slice(0, 600)); const at = page.locator("[data-t129-hit]"); await ((how as Obj).twice ? at.dblclick() : at.click()); await page.waitForTimeout(400); }
export async function opened(w: World, name: string, page = w.page) { if (await isOpen(page) && await valueOf(page, /^name$/i) === name) return; await openRow(w, name, page); if (!await until(page, () => isOpen(page), Boolean, 5000)) throw new Error(name + " doesn't open"); }
export const controls = (page: Page, where = "[data-t129=box]") => js<Control[]>(page, `(T129.box(), T129.plain(T129.controls(${JSON.stringify(where)})))`);
export async function unfold(page: Page, only = /./): Promise<string[]> {
  const did: string[] = [];
  for (let i = 0; i < 12; i++) { const f = await js<string>(page, `(() => { const f = T129.box() && T129.folds(T129.box()).find(f => !T129.isOpen(f) && ${only}.test(T129.text(f)) && !${JSON.stringify(did)}.includes(T129.text(f))); T129.hit(f); return f ? T129.text(f) || "?" : ""; })()`); if (!f) break; did.push(f); await page.locator("[data-t129-hit]").click(); await page.waitForTimeout(200); }
  return did;
}
/** Puts a value into the control of that name in the open connection, unfolding first when it is folded. */
export async function set(page: Page, name: RegExp, value: string | boolean) {
  const find = async () => js<Control & { at: boolean } | null>(page, `(() => { T129.box(); const c = T129.controls("[data-t129=box]").find(c => ${name}.test(c.name)); T129.hit(c && c.e); return c ? T129.plain([c])[0] : null; })()`);
  let c = await find(); if (!c) { await unfold(page); c = await find(); } if (!c) throw new Error(`no field ${name}: ${JSON.stringify(await controls(page))}`);
  const at = page.locator("[data-t129-hit]");
  if (c.kind === "box") await at.fill(String(value)); else if (c.kind === "list") await at.selectOption({ label: String(value) }); else if (c.kind === "switch") { if (c.value !== value) await at.click(); } else await at.getByText(String(value), { exact: true }).click();
  await page.waitForTimeout(150);
}
export const valueOf = async (page: Page, name: RegExp) => (await controls(page)).find(c => name.test(c.name))?.value;
/** + Connection, then this kind. */
export async function add(page: Page, kind: string) { if (!await js<boolean>(page, "!!T129.picker()")) await hit(page, "T129.plus()", "+ Connection"); if (!await until(page, () => js<boolean>(page, "!!T129.picker()"), Boolean, 4000)) throw new Error("the nine kinds don't show"); await hit(page, `T129.pressable(/^${kind}( \\(server\\))?$/, T129.picker())[0] || T129.pressable(/${kind}/i, T129.picker())[0]`, kind); if (!await until(page, () => isOpen(page), Boolean, 5000)) throw new Error("a new " + kind + " doesn't open"); }
export const done = async (page: Page) => { if (await js<boolean>(page, "!!(T129.box() && T129.pressable(/^done$/i, T129.box())[0])")) await press(page, "Done", {}, "T129.box()"); };
/** Done where it stands, then the page's Save. False when Save can't be pressed. */
export async function store(page: Page, twice = false): Promise<boolean> { await done(page); if (!await js<boolean>(page, "T129.hit(T129.saves()[0])")) return false; const at = page.locator("[data-t129-hit]"); if (await at.isDisabled()) return false; await (twice ? at.dblclick({ force: true }) : at.click()); await page.waitForTimeout(250); return true; }
/** The Save that belongs to one field; where it has none, the connection's. */
export async function saveField(page: Page, name: RegExp) { if (await js<boolean>(page, `(T129.box(), T129.hit(T129.nearSave(${name})))`)) { await page.locator("[data-t129-hit]").click(); await page.waitForTimeout(250); } else await store(page); }
export const says = (page: Page) => js<string[]>(page, "T129.says()");
/** The faults of a message: it stands once, is nobody else's words, and nothing foreign shows. */
export async function message(page: Page, line: string, ms = 6000): Promise<string[]> {
  const n = await until(page, () => js<number>(page, `T129.lines(${JSON.stringify(line)}).length`), n => n > 0, ms), all = await says(page), out: string[] = [];
  if (n !== 1) out.push(`"${line}" stands ${n} times; the page reads: ${all.filter(t => /sav|key|try|error|address|header|engine|window/i.test(t)).join(" | ").slice(0, 700)}`);
  for (const t of all) if (FOREIGN.test(t)) out.push("words of the server or the program: " + t.slice(0, 160));
  for (const other of Object.values(LINES)) if (other !== line && all.includes(other)) out.push("a second message: " + other);
  return out;
}
/** The promise, then its break: the same reading must be empty first and red after the fault is planted (planted again up to twice). */
/** Fails with everything that was seen in the message. */
export const clean = (row: string, seen: unknown[]) => expect(seen, `${row}: ${JSON.stringify(seen)}`).toEqual([]);
export async function proven(row: string, read: () => Promise<string[]>, what: string, plant: () => Promise<unknown> | unknown) {
  clean(row, await read());
  let red: string[] = []; for (let i = 0; i < 3 && !red.length; i++) { await plant(); red = await read(); }
  expect(red.length, `${row}: the check is blind for: ${what}`).toBeGreaterThan(0); noteBreak("State", `${row}: ${what}`, red[0]!.slice(0, 200));
}
/** Changes the stored area behind the page's back. */
export const spoil = (w: World, change: (a: Obj) => void, quote = w.num) => { const a = w.stored(quote); change(a); w.kit.database.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = 'connectors'").run(JSON.stringify(a), quote); };
export const plantText = (page: Page, t: string) => js(page, `(() => { const p = document.createElement("p"); p.textContent = ${JSON.stringify(t)}; document.body.append(p); })()`);
/** One world per case, always closed. */
export async function inWorld(width: number, o: Options, run: (w: World, page: Page) => Promise<void>) { const w = await startWorld(width, o); try { await enter(w); await run(w, w.page); } finally { await w.close(); } }
/** Funnel started, Start for Pine: the event plan is a tab of its own and not changed here, so its own marks lead the way. */
export async function planStart(page: Page) {
  const plus = page.locator('[data-l11-moment="quote_started"] [aria-label^="Add cell for Funnel started and Pine"]:visible');
  if (!await plus.count()) { await press(page, "Event plan"); await page.waitForTimeout(500); }
  await plus.first().click(); const cell = page.locator("[data-l11-cell]:visible"); await cell.locator('[name="event"]').fill("Start");
  await planChoice(cell, "amplitude_op", "Event");
  await page.locator("[data-l11-apply-cell]:visible").click(); await page.waitForTimeout(300);
}
export const toList = async (page: Page) => { await press(page, "Funnel connections").catch(() => {}); await page.waitForTimeout(300); };
export const saveAll = async (page: Page) => { if (await js<boolean>(page, "T129.hit(T129.saves()[0])")) { const at = page.locator("[data-t129-hit]"); if (!await at.isDisabled()) { await at.click(); await page.waitForTimeout(300); return; } } await page.locator("[data-l11-save]:visible").first().click(); await page.waitForTimeout(300); };
