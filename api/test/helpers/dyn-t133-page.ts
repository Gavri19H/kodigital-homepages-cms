// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; the exports are typed for the tests.
// T133 set-up: the draft quote Cover (East the default, West), a gate over every request of the editor, and a person's eyes and hands on
// a funnel's menu, Settings, Name and the delete question. Everything is found by role, name, words and place; all words stand here.
import type { Page } from "playwright";
import { expect } from "vitest";
import app from "../../src/index";
import { noteBreak } from "./cms-design";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { ctxCapture } from "./leadgen-analytics-harness";
import { API, EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import { addSite } from "./x06-a2-sqlite";
export type { Obj, Page };
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;

/** The eleven lines of ⋯, in this order. */
export const MENU = ["Settings", "Rename", "Duplicate", "Make default", "Move left", "Move right", "Theme", "Template", "A/B", "Preview", "Delete"] as const;
export const LANDER = "Opening lander", TRACKING = "Tracking", RULES = "Rules", GOOD = "Delete for good";
export const OPEN = ["Base visual design", "Auction"], IN_LANDER = ["Show it", "As a pop-up", "Headline", "Subheadline", "Picture"], IN_TRACKING = ["Facebook pixel ID", "Check for bots", "Show earlier answers"];
export const L = {
  other: "Make another funnel the default first.", test: "Stop its A/B test first.", rule: (n: string) => `Change the rule “${n}” first.`,
  vertical: "Pick at least one vertical.", activity: "Enter an activity.", name: "Enter a name.",
};
export const SIX = ["Boat", "Bike", "Pet", "Travel", "Farm", "Life"], LONG = "M".repeat(70);
/** Words of the server, the browser or the program: none of them is ever shown. */
export const FOREIGN = /zebra|failed to fetch|load failed|network ?error|validation failed|unexpected (token|end)|\((400|404|409|500|503)\)|bad_request|_id\b|_json|undefined|\[object/i;

const EYES = String.raw`window.T133 = (() => {
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 && s.clipPath !== "inset(50%)"; };
  const CLICK = "button, a[href], summary, [role=button], [role=menuitem], [role=menuitemcheckbox], [role=tab], [role=switch], label", SW = "[role=switch], input[type=checkbox]", BOX = "input:not([type=hidden], [type=checkbox], [type=radio], [type=file]), select, textarea";
  const clean = t => (t || "").replace(/[‹›▶►▸▾▼▴▲⌄✓✔●○✎✖✕×\uFE0E\uFE0F]/g, " ").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), text = e => clean(e.innerText), spoken = e => clean(e.getAttribute("aria-label") || e.title) || text(e);
  const q = (s, root) => root === null ? [] : [...(root || document).querySelectorAll(s)].filter(e => seen(e) && !e.closest("svg *, option, script, style")), box = e => e.getBoundingClientRect();
  const mark = (k, e) => { for (const x of document.querySelectorAll('[data-t133="' + k + '"]')) if (x !== e) x.removeAttribute("data-t133"); if (e) e.setAttribute("data-t133", k); return e || null; };
  const hit = e => { for (const x of document.querySelectorAll("[data-t133-hit]")) x.removeAttribute("data-t133-hit"); if (e) e.setAttribute("data-t133-hit", ""); return !!e; };
  const is = (e, w) => w.test(text(e)) || w.test(spoken(e)), press = (w, root) => q(CLICK, root).filter(e => is(e, w));
  const after = (a, b) => !!(a.compareDocumentPosition(b) & 4), rgb = c => { const m = c.match(/[\d.]+/g).map(Number); return m[3] === 0 ? "" : "#" + m.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join(""); };
  /** The smallest thing that holds one of each list. */
  const holder = lists => { if (lists.some(l => !l.length)) return null; let best = null; for (const a of lists[0]) for (let p = a; p && p !== document.documentElement; p = p.parentElement) if (lists.every(l => l.some(e => p.contains(e)))) { if (!best || best.contains(p)) best = p; break; } return best; };
  const MORE = /^(⋯|⋮|…|•••|\.\.\.)$/, isMore = e => !e.matches("label") && (MORE.test((e.innerText || "").trim()) || !/\w/.test(text(e)) && /\b(actions|more|menu|options)\b/i.test(spoken(e)));
  /** The ⋯ on the line of a funnel's name on the board. */
  const more = name => { for (const e of q("*").filter(e => own(e) === name || e.matches("input") && e.value === name)) for (const m of q(CLICK).filter(isMore)) { const a = box(e), b = box(m); if (after(e, m) && Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < 20 && b.left >= a.left && b.left - a.left < 340) return m; } return null; };
  /** The head of a funnel's column: everything around the ⋯ that holds no page yet. */
  const head = name => { const m = more(name); if (!m) return null; let p = m.parentElement, h = p; const other = e => press(/^[+＋] ?(section|page|add page|add section)$/i, e).length || q(CLICK, e).filter(isMore).length > 1; while (p && !other(p)) { h = p; p = p.parentElement; } return mark("head", h); };
  /** Everything of a funnel's column that stands above its first page: its ⋯, its name, chips, buttons. */
  const above = name => { const m = more(name); if (!m) return []; let c = m; while (c && !press(/^[+＋] ?Add page$/i, c).length) c = c.parentElement; if (!c) return []; const next = q(CLICK, c).filter(e => e !== m && isMore(e)).map(e => box(e).top), low = Math.min(...next, ...press(/^[+＋] ?Add page$/i, c).map(e => box(e).top)); return q("*", c).filter(e => box(e).bottom <= low + 1); };
  const menu = () => mark("menu", holder([press(/^Duplicate$/), press(/^Delete$/), press(/^Move (left|right)$/)]));
  const lines = () => { const m = menu(); return m ? q("[role=menuitem], [role=menuitemcheckbox], button, a[href]", m).filter(e => !e.parentElement.closest("[role=menuitem], button, a[href]")).map(e => { const s = getComputedStyle(e); return { text: text(e), pad: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat), color: rgb(s.color) }; }) : []; };
  const dialog = () => mark("dialog", (press(/^(Delete for good|Clear|Use( it| this)?|Save anyway)$/).pop() || press(/^Close$/).pop())?.closest("dialog, [role=dialog], [role=alertdialog], [data-board-guard]") || q("dialog[open], [role=dialog], [role=alertdialog]").pop() || null);
  const nameOf = e => { const by = (e.getAttribute("aria-labelledby") || "").split(/\s+/).map(i => i && document.getElementById(i)).filter(Boolean); return [...by.map(text), ...[...(e.labels || [])].map(l => own(l) || text(l)), clean(e.getAttribute("aria-label"))].filter(Boolean); };
  const field = (re, root) => { const F = q(BOX, root), n = F.find(e => nameOf(e).some(t => re.test(t))); if (n) return n; const l = q("*", root).find(e => re.test(own(e))); return l ? F.find(e => after(l, e) && box(e).top >= box(l).top - 4 && box(e).top - box(l).bottom < 40) || null : null; };
  /** A switch by its name, else the one on the line of the words. */
  const sw = (re, root) => { const S = q(SW, root).concat([...(root || document).querySelectorAll("input[type=checkbox]")].filter(e => !seen(e) && [...(e.labels || [])].some(seen))), n = S.find(e => nameOf(e).some(t => re.test(t)) || re.test(text(e))); if (n) return n; const l = q("*", root).find(e => re.test(own(e))); return l ? S.find(e => { const a = box(l), b = box(e); return Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < 14; }) || null : null; };
  const on = e => e ? e.getAttribute("aria-checked") === "true" || e.checked === true : null;
  const value = e => e ? e.matches("select") ? clean(e.selectedOptions[0]?.text) : e.value : null;
  /** The head line of a fold and whether it stands open. */
  const fold = (re, root) => q("summary, button[aria-expanded]", root).find(e => re.test(text(e))) || null, open = e => e ? e.matches("summary") ? e.parentElement.open : e.getAttribute("aria-expanded") === "true" : null;
  const words = [/^Auction$/i, /^Base visual design$/i];
  /** The white panel around Settings: up from its Save to the first white ground that holds Auction and Base visual design. */
  const settings = () => { const labels = words.map(w => q("*").filter(e => w.test(own(e)))), saves = press(/^Save$/), h = holder([...labels, press(/^Cancel$/), saves]); if (!h) return null; let p = h; while (p && p !== document.body) { if (rgb(getComputedStyle(p).backgroundColor) === "#ffffff" && parseFloat(getComputedStyle(p).borderTopLeftRadius) > 0) return mark("settings", p); p = p.parentElement; } return mark("settings", h); };
  const name = () => { const h = holder([[field(/^Name$/)].filter(Boolean), [field(/^Activity$/)].filter(Boolean), q("*").filter(e => /^Verticals?$/i.test(own(e))), q("*").filter(e => /^lgq_\w+$/.test(own(e)) || e.matches("input") && /^lgq_/.test(e.value) || /\blgq_\w+/.test(own(e)))]); if (!h || h === document.body) return null; let p = h; while (p && p !== document.body) { if (rgb(getComputedStyle(p).backgroundColor) === "#ffffff" && parseFloat(getComputedStyle(p).borderTopLeftRadius) > 0) return mark("name", p); p = p.parentElement; } return mark("name", h); };
  /** What a person reads in a place: every text of its own, once per element. */
  const says = root => q("*", root || document.body).filter(e => own(e)).map(e => own(e)).filter(t => t.length < 400);
  const at = (t, root) => q("*", root || document.body).filter(e => (own(e) === t || text(e) === t) && ![...e.children].some(c => seen(c) && text(c) === t));
  const gapTo = (t, e) => { const l = at(t)[0]; if (!l || !e) return null; const a = box(l), b = box(e); return a.right < b.left - 8 || a.left > b.right + 8 ? 999 : Math.round(Math.max(a.top - b.bottom, b.top - a.bottom, 0)); };
  const focus = () => { const e = document.activeElement; return e && e !== document.body ? spoken(e) || e.tagName : ""; };
  const chosen = () => q("select, [aria-pressed=true], [aria-selected=true], [aria-checked=true], [aria-current]:not([aria-current=false]), h1, h2, h3, h4, legend, summary").map(e => e.matches("select") ? e.selectedOptions[0]?.text || "" : text(e));
  const columns = () => { const h = ["East", "West", "Coast", "West (copy)"].map(n => [n, more(n)]).filter(x => x[1]); return h.sort((a, b) => box(a[1]).left - box(b[1]).left || box(a[1]).top - box(b[1]).top).map(x => x[0]); };
  const inWindow = e => { const r = box(e); return r.left >= -0.5 && r.right <= innerWidth + 0.5 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5; };
  return { seen, own, text, spoken, q, box, mark, hit, is, press, holder, more, head, above, menu, lines, dialog, field, sw, on, value, fold, open, settings, name, says, at, gapTo, focus, chosen, columns, rgb, inWindow, isMore, after, nameOf, CLICK };
})();`;

export type Reply = "empty" | "unreadable" | "cut" | "letters" | "400" | "field" | "409" | "500" | "503" | "lost" | "dropped";
/** The upload route's own refusals, letter for letter as media-crud-handlers.ts writes them; "good" gives hero.webp of the media table. */
export const UPLOAD = { size: { status: 400, json: { error: "File too large. Maximum size is 10MB." } }, type: { status: 400, json: { error: "Invalid file type. Please select a supported image, MP4, or WebM file." } }, storage: { status: 500, json: { error: "Failed to upload file to storage" } }, strange: { status: 502, json: { error: "zebra_internal" } } };
export type Upload = keyof typeof UPLOAD | "good" | "dropped" | "letters";
export interface World {
  page: Page; kit: Awaited<ReturnType<typeof openKit>>; quote: string; ids: Record<string, string>; variants: Record<"East" | "West", string>; url: string;
  /** What the media upload route answers, and whether its answer is held back. */
  upload: Upload; slow: boolean; uploads: number;
  writes: { method: string; path: string; body: Obj }[]; asked: string[]; accept: boolean; answer: { to: RegExp; as: Reply; times: number } | null; reads: { to: RegExp; as: Reply } | null; hold: boolean; held: (() => void)[]; replies: { path: string; method: string; status: number; body: string }[];
  funnels(): Obj[]; funnel(name: string): Obj; version(name: string): Obj; quoteRow(): Obj; rules(): Obj[]; sections(): string[]; store(): string; close(): Promise<void>;
}
export interface Options { rule?: string; seven?: boolean; testing?: boolean; noDefault?: boolean; long?: boolean; set?: boolean; versions?: boolean; pages?: number; pictures?: boolean }
const when = (value: string) => ({ groups: [{ field: "utm_source", op: "eq", value }] });

export async function startWorld(width: number, o: Options = {}): Promise<World> {
  const kit = await openKit({ seedOffers: false, hasTouch: width < 800 }), db = kit.database, ids: Record<string, string> = {};
  const section = async (name: string) => { const s = await kit.send("POST", "/sections", { section_name: name, headline_text: name, activity: "Insurance", vertical: "Home", status: "active", continue_mode: "button",
    content_json: { components: [{ type: "QuestionHeadline", question_id: "t_" + name.toLowerCase(), bind: "section_headline" }, { type: "ContinueButton", question_id: "go_" + name.toLowerCase(), props: { label: "Continue" } }] } }); ids[name] = String(s.public_id); return s; };
  const welcome = await section("Welcome"), details = await section("Details"), finish = await section("Finish"); await section("Extra");
  const q = await kit.send("POST", "/quotes", { quote_name: "Cover", funnel_name: "East", activity: "Insurance", verticals: ["Home"], status: "draft" }), quote = String(q.public_id);
  const west = await kit.send("POST", `/quotes/${quote}/funnels`, { funnel_name: "West" }), E = String(q.funnels[0].variants[0].public_id), W = String(west.variants[0].public_id);
  await kit.send("PUT", `/quotes/${quote}/shared-page`, { name: "First", sections: [{ section_id: welcome.id, position: 0 }] });
  const one = (s: Obj, name?: string) => ({ ...(name && { name }), slots: [{ kind: "fixed", section_id: s.id }] });
  await kit.send("PUT", "/variants/" + E, { pages: [one(details)] });
  await kit.send("PUT", "/variants/" + W, { pages: [one(finish, "Winter"), ...Array.from({ length: (o.pages ?? 1) - 1 }, (_, i) => one(finish, i % 3 === 2 ? undefined : (o.long ? LONG : "Harvest and garden ") + (i + 2)))] });
  // "Stored as Winter": the names stand in the record itself, whatever the board shows for them.
  const nameThem = (variant: string, names: (string | undefined)[]) => { const rows = db.prepare("SELECT p.id FROM leadgen_funnel_pages p JOIN leadgen_funnel_variants v ON v.id = p.variant_id WHERE v.public_id = ? ORDER BY p.position").all(variant); if (rows.length !== names.length) throw new Error("the version has " + rows.length + " pages"); for (const [i, r] of rows.entries()) db.prepare("UPDATE leadgen_funnel_pages SET name = ? WHERE id = ?").run(names[i] ?? null, r.id); };
  nameThem(W, ["Winter", ...Array.from({ length: (o.pages ?? 1) - 1 }, (_, i) => i % 3 === 2 ? undefined : (o.long ? LONG : "Harvest and garden ") + (i + 2))]);
  await kit.send("POST", "/quotes", { quote_name: "Other", funnel_name: "Other", activity: "Leisure", verticals: SIX, status: "draft" });
  // The list of activities holds what sections and offers use: one archived section of Leisure puts it there and shows nowhere else.
  await kit.send("POST", "/sections", { section_name: "Old", headline_text: "Old", activity: "Leisure", vertical: "Boat", status: "active", continue_mode: "button", content_json: { components: [{ type: "ContinueButton", question_id: "go_old", props: { label: "Continue" } }] } }); db.prepare("UPDATE leadgen_sections SET status = 'archived' WHERE section_name = 'Old'").run();
  await markNewerEngine(db);
  db.prepare("UPDATE leadgen_funnels SET status = 'active' WHERE quote_id = ?").run(q.id);
  for (const [i, n] of ["Amber", "Plain"].entries()) db.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, quote_id, auction_type) VALUES (?, ?, ?, 'dynamic')").run("lga_0000000000000000000000013" + i, n, q.id);
  ids.Plain = "lga_00000000000000000000000131"; ids.Amber = "lga_00000000000000000000000130"; ids.East = String(q.funnels[0].public_id); ids.West = String(west.public_id);
  const rule = (rule_name: string, priority: number, status = "active") => kit.send("POST", `/quotes/${quote}/routing-rules`, { rule_name, priority, status, conditions_json: when("s" + priority), target_funnel_id: west.id });
  if (o.rule) await rule(o.rule, 1);
  if (o.seven) for (const [i, n] of ["Seventh", "Third", "First", "Fifth", "Second", "Sixth", "Fourth"].entries()) await rule(n + " rule", [7, 3, 1, 5, 2, 6, 4][i]!, "disabled");
  if (o.testing) await kit.send("POST", `/variants/${W}/fork`, { arm: { share_bp: 5000, start: true } });
  if (o.versions) { const b = await kit.send("POST", `/variants/${W}/fork`, { arm: { share_bp: 5000, start: true } }), id = String(b.public_id ?? b.variant?.public_id ?? db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id = ? ORDER BY id DESC LIMIT 1").get(west.id).public_id); await kit.send("PUT", "/variants/" + id, { pages: [one(finish, "Spring")] }); nameThem(id, ["Spring"]); }
  if (o.noDefault) { db.prepare("UPDATE leadgen_quotes SET default_funnel_id = NULL WHERE id = ?").run(q.id); addSite(db as never, "sample", "Example", "finance"); db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('sample', ?, 1)").run(q.id); }
  if (o.set) { db.prepare("UPDATE leadgen_funnel_variants SET lander_enabled = 1, lander_headline = 'Good morning' WHERE public_id = ?").run(W); db.prepare("UPDATE leadgen_funnels SET meta_pixel_id = '123456789012345', bot_check = 1 WHERE id = ?").run(west.id); }
  if (o.pictures) for (const [v, u] of [[E, "/media/east.webp"], [W, "/media/west.webp"]]) db.prepare("UPDATE leadgen_funnel_variants SET lander_hero_media_url = ? WHERE public_id = ?").run(u, v);
  if (o.long) { db.prepare("UPDATE leadgen_funnels SET funnel_name = ? WHERE id = ?").run(LONG, west.id); db.prepare("UPDATE leadgen_auctions SET auction_name = ? WHERE auction_name = 'Plain'").run(LONG); db.prepare("UPDATE leadgen_funnel_variants SET auction_id = (SELECT id FROM leadgen_auctions WHERE auction_name = ?) WHERE public_id = ?").run(LONG, W); }
  const all = (sql: string, ...a: unknown[]) => db.prepare(sql).all(...a), byName = (n: string) => all("SELECT * FROM leadgen_funnels WHERE quote_id = ? AND funnel_name = ?", q.id, n)[0];
  const w = { upload: "good", slow: false, uploads: 0, kit, quote, ids, variants: { East: E, West: W }, url: `${EDITOR}/admin/leadgen/quotes/${quote}/edit?variant=${E}`, writes: [], asked: [], accept: true, answer: null, reads: null, hold: false, held: [], replies: [],
    funnels: () => all("SELECT * FROM leadgen_funnels WHERE quote_id = ? AND status <> 'archived' ORDER BY display_order, id", q.id), funnel: byName,
    version: (n: string) => { const f = byName(n); return f && all("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY id", f.id)[0]; },
    quoteRow: () => all("SELECT * FROM leadgen_quotes WHERE id = ?", q.id)[0], rules: () => all("SELECT * FROM leadgen_quote_routing_rules WHERE quote_id = ? ORDER BY priority", q.id), sections: () => all("SELECT section_name FROM leadgen_sections WHERE status = 'active' ORDER BY id").map(s => s.section_name),
    store: () => JSON.stringify(["leadgen_quotes", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_funnel_pages", "leadgen_funnel_variant_sections", "leadgen_quote_routing_rules", "leadgen_auctions"].map(t => all(`SELECT * FROM ${t} ORDER BY id`))),
    async close() { w.hold = false; for (const h of w.held.splice(0)) h(); await kit.close(); } } as unknown as World;
  const page = w.page = await kit.open(width, width < 800 ? 844 : 900), context = page.context();
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: EDITOR }).catch(() => {});
  page.removeAllListeners("dialog"); page.on("dialog", d => { w.asked.push(d.type() + ": " + d.message()); (d.type() === "beforeunload" || w.accept ? d.accept() : d.dismiss()).catch(() => {}); });
  page.on("pageerror", e => { if (!/serviceWorker/.test(e.message)) process.stdout.write("[page error] " + e.message.slice(0, 300) + "\n"); });
  await context.addInitScript(EYES);
  await context.route("**/*", async route => {
    const r = route.request(), url = new URL(r.url()), path = url.pathname + url.search, method = r.method(), body = r.postData();
    if (url.origin !== EDITOR) return route.fallback();
    if (/^\/media\//.test(url.pathname)) return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#7aa7c7"/></svg>' }).catch(() => {});
    if (!/^\/(api\/)?admin\//.test(url.pathname)) { // fonts and page scripts: the whole worker, as an operator's browser meets it
      const res = await app.fetch(new Request(url.href, { headers: r.headers() }), { ...kit.env, ADMIN_HOST: url.hostname } as never, ctxCapture().ctx as never);
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    }
    if (/double-count-check/.test(path)) return route.fulfill({ json: { warnings: [] } }).catch(() => {});
    if (method === "POST" && /\/media\/upload\b/.test(path)) {
      w.uploads++; const as = w.upload; if (w.slow) await new Promise<void>(go => w.held.push(go));
      if (as === "dropped") return route.abort("connectionreset").catch(() => {});
      if (as === "letters") return route.fulfill({ status: 200, contentType: "text/plain", body: "zebra letters" }).catch(() => {});
      return route.fulfill(as === "good" ? { status: 201, json: { item: all("SELECT * FROM media WHERE filename = 'hero.webp'")[0], url: "/media/hero.webp", checks: [] } } : UPLOAD[as]).catch(() => {});
    }
    const short = path.replace(API, ""), what = `${method} ${short}`, write = method !== "GET" && !/preview|checks?\b|validate/.test(path) && !/"dry_run":\s*true/.test(body ?? "");
    let sent: Obj = {}; try { sent = JSON.parse(body ?? "{}"); } catch { /* not JSON */ }
    if (write) w.writes.push({ method, path: short, body: sent });
    const as = write ? w.answer && w.answer.times > 0 && w.answer.to.test(what) ? (w.answer.times--, w.answer.as) : null : w.reads?.to.test(what) ? w.reads.as : null;
    const wait = async () => { if (write && w.hold) await new Promise<void>(go => w.held.push(go)); };
    if (as === "dropped") return route.abort("connectionreset").catch(() => {});
    if (as === "empty" || as === "unreadable") return route.fulfill({ status: 400, contentType: "application/json", body: as === "empty" ? "" : "zebra {" }).catch(() => {});
    if (as === "field") return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Validation failed", fields: { lander_headline: "zebra_internal is required" } }) }).catch(() => {});
    if (as && /^\d/.test(as)) { await wait(); return route.fulfill({ status: Number(as), contentType: "application/json", body: JSON.stringify({ error: "zebra_internal " + "z".repeat(200) }) }).catch(() => {}); }
    const res = await kit.ask(path, { method, headers: r.headers(), body }), bytes = Buffer.from(await res.arrayBuffer()), headers = Object.fromEntries(res.headers); delete headers["content-length"];
    if (write) w.replies.push({ method, path: short, status: res.status, body: bytes.toString().slice(0, 400) });
    await wait();
    if (as === "lost") return route.abort("connectionreset").catch(() => {});
    if (as === "cut") return route.fulfill({ status: res.status, contentType: "application/json", body: '{"id":1,"zebra":[{"na' }).catch(() => {});
    if (as === "letters") return route.fulfill({ status: res.status, contentType: "text/plain", body: "zebra letters" }).catch(() => {});
    return route.fulfill({ status: res.status, headers, body: bytes }).catch(() => {});
  });
  return w;
}

export const js = <T = unknown>(page: Page, code: string): Promise<T> => page.evaluate(code) as Promise<T>;
export async function until<T>(page: Page, read: () => Promise<T> | T, ok: (x: T) => unknown, ms = 8000): Promise<T> { const end = Date.now() + ms; let x = await read(); while (!ok(x) && Date.now() < end) { await page.waitForTimeout(120); x = await read(); } return x; }
export const there = async (page: Page, root = "undefined") => [...new Set(await js<string[]>(page, `T133.says(${root} || undefined)`))].join(" | ").slice(0, 900);
export const hit = async (page: Page, find: string, what: string, how: Obj = {}) => { if (!await until(page, () => js<boolean>(page, `T133.hit(${find})`), Boolean, how.ms ?? 4000)) throw new Error(`${what} isn't there; there stands: ${await there(page, how.root)}`); const at = page.locator("[data-t133-hit]").first(); await (how.twice ? at.dblclick({ force: true }) : at.click({ timeout: 5000 })); await page.waitForTimeout(200); };
export const press = (page: Page, re: RegExp, root = "undefined", how: Obj = {}) => hit(page, `T133.press(${re}, ${root})[0]`, String(re), { root, ...how });
export async function ready(page: Page) { await page.evaluate("document.fonts.ready.then(() => 1)"); if (!await until(page, () => js<boolean>(page, "[...document.fonts].some(f => /Inter/.test(f.family) && f.status === 'loaded')"), Boolean, 5000)) throw new Error("Inter isn't loaded"); }
/** The board with both funnels, freshly loaded, in Inter. */
export async function enter(w: World, names = ["East", "West"], page = w.page) {
  if (page.url() === w.url) await page.reload({ waitUntil: "domcontentloaded" }); else await page.goto(w.url, { waitUntil: "domcontentloaded" });
  const all = JSON.stringify(names); if (!await until(page, () => js<boolean>(page, `${all}.every(n => T133.more(n))`).catch(() => false), Boolean, 15_000)) throw new Error(`no board with a ⋯ for ${all}; the page reads: ${await there(page)}`);
  await ready(page); await page.waitForTimeout(400);
}
export async function openMenu(w: World, name = "West", page = w.page) { await js(page, `T133.more(${JSON.stringify(name)})?.scrollIntoView({ block: "nearest", inline: "nearest" })`); await hit(page, `T133.more(${JSON.stringify(name)})`, "⋯ of " + name.slice(0, 20)); if (!await until(page, () => js<boolean>(page, "!!T133.menu()"), Boolean, 4000)) throw new Error("⋯ opens no menu; there stands: " + await there(page)); }
/** Hands find a thing under its old name too (so that the version before is red where it is wrong, not everywhere); the names are judged in row 1. */
const HANDS: Obj = { Settings: "(Funnel settings|Settings)", "Make default": "(Make|Set as) default" };
export async function item(w: World, what: (typeof MENU)[number], name = "West", page = w.page) { await openMenu(w, name, page); await hit(page, `T133.press(/^${HANDS[what] ?? what.replace("/", "\\/")}$/, T133.menu())[0]`, `the line ${what}`, { root: "T133.menu()", ms: 1500 }); }
export const FIELDS = { shown: /^(Show it|Enable opening lander)$/i, popup: /^(As a pop-up|Show lander as a pop-up.*)$/i, headline: /^(Lander )?headline$/i, sub: /^(Lander )?subheadline$/i, design: /^Base visual design$/i, auction: /^Auction$/i, pixel: /^Facebook pixel ID$/i, bots: /^Check (for bots|visitors for bots.*)$/i, earlier: /^Show earlier answers.*$/i, name: /^Name$/, activity: /^Activity$/ };
export type Field = keyof typeof FIELDS;
const S = "T133.settings()";
export async function settingsOpen(page: Page) { if (!await until(page, () => js<boolean>(page, `!!${S}`), Boolean, 6000)) throw new Error("no Settings with Auction, Base visual design, Cancel and Save; there stands: " + await there(page)); await page.waitForTimeout(250); }
export async function openSettings(w: World, name = "West", folds = true) { await item(w, "Settings", name); await settingsOpen(w.page); if (folds) await unfold(w.page); }
/** Opens the folds of Settings that are closed; the version before has none. */
export async function unfold(page: Page) { for (const f of [LANDER, TRACKING]) if (await js<boolean>(page, `T133.fold(/^${f}/, ${S}) && !T133.open(T133.fold(/^${f}/, ${S}))`)) { await hit(page, `T133.fold(/^${f}/, ${S})`, "the fold " + f); await page.waitForTimeout(250); } }
export const get = (page: Page, f: Field, root = S) => js(page, `(() => { const s = T133.sw(${FIELDS[f]}, ${root}), b = T133.field(${FIELDS[f]}, ${root}); return ${JSON.stringify(["shown", "popup", "bots", "earlier"].includes(f))} ? T133.on(s) : T133.value(b); })()`);
export async function put(page: Page, f: Field, v: string | boolean, root = S) {
  if (typeof v === "boolean") { if (await get(page, f, root) !== v) await flip(page, FIELDS[f], root); const now = await until(page, () => get(page, f, root), x => x === v, 2000); if (now !== v) throw new Error(`${f} is ${now} after its press`); return; }
  if (!await js<boolean>(page, `T133.hit(T133.field(${FIELDS[f]}, ${root}))`)) throw new Error(`no box ${f}; there stands: ${await there(page, root)}`); const at = page.locator("[data-t133-hit]").first();
  if (await at.evaluate((e: any) => e.matches("select"))) { const all = await at.evaluate((e: any) => [...e.options].map((o: any) => o.text.trim())) as string[]; if (v !== "" && !all.some(t => t.includes(v))) throw new Error(`${f} offers no ${v}, only ${JSON.stringify(all)}`); await at.selectOption(v === "" ? { index: 0 } : { label: await js<string>(page, `[...document.querySelector("[data-t133-hit]").options].find(o => o.text.includes(${JSON.stringify(v)}))?.text ?? "nothing named " + ${JSON.stringify(v)}`) }, { timeout: 3000 }); } else await at.fill(v);
  await page.waitForTimeout(150);
}
/** A switch by its name, pressed where a person sees it. */
export async function flip(page: Page, re: RegExp, root = "undefined") { if (!await js<boolean>(page, `(() => { const s = T133.sw(${re}, ${root}); return T133.hit(s && (T133.seen(s) ? s : [...s.labels].find(T133.seen))); })()`)) throw new Error(`no switch ${re}; there stands: ${await there(page, root)}`); await page.locator("[data-t133-hit]").first().click({ timeout: 4000 }); await page.waitForTimeout(200); }
export const saveOwn = (page: Page, how: Obj = {}) => press(page, /^Save$/, S, { root: S, ...how });
/** Picks hero.webp, the one picture of the library, in the picker of Settings (the library opens inside the panel). */
export async function pickPicture(page: Page) {
  await press(page, /^Library$/); const picks = `T133.q("img, [role=option], button").filter(e => /hero/.test(e.src || T133.spoken(e) || e.innerHTML))`;
  if (!await until(page, () => js<number>(page, picks + ".length"), n => n > 0, 6000)) throw new Error("the library shows no picture hero.webp; there stands: " + await there(page));
  await js(page, `T133.hit(${picks}[0])`); await page.locator("[data-t133-hit]").first().click({ timeout: 4000 }); await page.waitForTimeout(1200);
  if (await js<number>(page, "T133.press(/^(Use( this| picture| image)?|Select|Choose|Insert)$/).length")) { await press(page, /^(Use( this| picture| image)?|Select|Choose|Insert)$/); await page.waitForTimeout(400); }
}
/** Upload in Settings, with a real picture of the page itself (or a text) as the person's file. */
export async function uploadFile(page: Page, name = "mine.png", mimeType = "image/png") { const buffer = mimeType === "image/png" ? await page.screenshot() : Buffer.from("no picture"), open = page.waitForEvent("filechooser", { timeout: 6000 }); open.catch(() => {}); await press(page, /^Upload$/); await (await open).setFiles({ name, mimeType, buffer }); }
/** The pictures a person sees while Settings stands there and the library is closed, by their file: east, west, hero (nothing else on the page holds one). */
export const shownPictures = (page: Page) => js<string[]>(page, `[...new Set(T133.q("*").flatMap(e => (((e.currentSrc || e.src || "") + " " + getComputedStyle(e).backgroundImage + " " + (e.matches("input") ? e.value : T133.own(e))).match(/\\b(east|west|hero)(?=\\.webp)/g) || [])))]`);
/** The Save in the bar on top. */
export const saveTop = (page: Page) => hit(page, "T133.press(/^Save$/).filter(e => !T133.settings()?.contains(e)).sort((a, b) => T133.box(a).top - T133.box(b).top)[0]", "the top Save");
export async function openName(w: World) { await enter(w); await press(w.page, /^Name$/); if (!await until(w.page, () => js<boolean>(w.page, "!!T133.name()"), Boolean, 6000)) throw new Error("no Name with Activity, Verticals and the reference ID; there stands: " + await there(w.page)); await w.page.waitForTimeout(250); }
/** The question of the pixel: the browser's or the page's own. Says it and answers it. */
export async function asked(w: World, yes: boolean, n: number): Promise<string> { const own = () => js<string>(w.page, "(() => { const d = T133.dialog(); return d && T133.press(/^Cancel$/, d).length ? T133.text(d) : ''; })()"); const t = await until(w.page, async () => w.asked.slice(n).filter(a => !/^beforeunload/.test(a)).join(" ") || await own(), Boolean, 4000); if (await own()) await press(w.page, yes ? /^(?!Cancel).+$/ : /^Cancel$/, "T133.q('button', T133.dialog()).at(-1).parentElement"); return t; }
/** A line stands once, no word of the server beside it. */
export async function message(page: Page, line: string | RegExp, ms = 6000): Promise<string[]> { const read = async () => (await js<string[]>(page, "T133.says()")).filter(t => typeof line === "string" ? t === line : line.test(t)); const all = await until(page, read, a => a.length > 0, ms), out: string[] = []; if (all.length !== 1) out.push(`${line} stands ${all.length} times; there stands: ${await there(page)}`); for (const t of await js<string[]>(page, "T133.says()")) if (FOREIGN.test(t)) out.push("a word of the server or the program: " + t.slice(0, 160)); return out; }
export const board = (w: World) => js<string[]>(w.page, "T133.columns()");
export const clean = (row: string, seen: unknown[]) => expect(seen, `${row}: ${JSON.stringify(seen)}`).toEqual([]);
export { noteBreak };
