// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; the exports are typed for the tests.
// T117 set-up: the draft "Member cover" over the T02 kit, a person's eyes and hands in the funnel editor, and a gate for
// single requests. Everything new is found by words, roles, places and colours; the words all stand at the top here.
import type { Page } from "playwright";
import { API, EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import app from "../../src/index";
import { ctxCapture } from "./leadgen-analytics-harness";
import { addSite } from "./x06-a2-sqlite";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;

export const FIVE = ["Screens", "Look", "Logic", "Data", "Launch"];
export const ROWS: Record<string, string[]> = {
  Screens: ["Funnel", "Pages", "First page", "Settings", "Name"], Look: ["Themes", "Templates"],
  Logic: ["Variables", "Flow", "Pop-ups"], Data: [], Launch: ["A/B", "Activation", "Analytics"],
};
/** The old bookmarks in the order of T117.1 row 3, where each opens now, and words only that destination shows (read off the page of 5dac4f693). */
export const PLACES: { old: string; tab: string; label: string; shows: RegExp }[] = [
  { old: "builder", tab: "Screens", label: "Funnel", shows: /Welcome/ },
  { old: "templates", tab: "Look", label: "Templates", shows: /\bPhone\b[\s\S]*\bDesktop\b[\s\S]*\bApply\b/ },
  { old: "themes", tab: "Look", label: "Themes", shows: /Second brand/ },
  { old: "ab", tab: "Launch", label: "A/B", shows: /Traffic allocation/ },
  { old: "activation", tab: "Launch", label: "Activation", shows: /\bWest\b/ },
  { old: "analytics", tab: "Launch", label: "Analytics", shows: /Funnel analytics/ },
  { old: "dyn-variables", tab: "Logic", label: "Variables", shows: /Ready-made/ },
  { old: "dyn-popups", tab: "Logic", label: "Pop-ups", shows: /Pop-ups in this funnel/ },
  { old: "dyn-connectors", tab: "Data", label: "", shows: /Funnel connections/ },
  { old: "dyn-flow", tab: "Logic", label: "Flow", shows: /Test links/ },
];
export const NAVY = "rgb(27, 58, 92)", LIGHT = "rgb(234, 240, 246)", WHITE = "rgb(255, 255, 255)";
export const OTHER = "callback_funnel";
export const FIRST = "First way", SECOND = "Second way";

const EYES = String.raw`window.T117 = (() => {
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 && s.clipPath !== "inset(50%)"; };
  const CLICK = "button, a[href], summary, [role=button], [role=tab], [role=menuitem], [role=link]", FIELD = "input:not([type=hidden]), select, textarea";
  const clean = t => (t || "").replace(/[‹›▶►▸▾▼⌄✓✔●○←↩↻\uFE0E\uFE0F]/g, " ").replace(/\s+/g, " ").trim();
  const text = e => clean(e.innerText), spoken = e => clean(e.getAttribute("aria-label") || e.getAttribute("title")) || text(e);
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const MORE = /^(⋯|…|•••|\.\.\.)$/, BACK = /^(back|funnels|back to (the )?funnels( list)?|all funnels)$/i;
  const is = (e, w) => w === "⋯" ? MORE.test(text(e)) : w === "Back" ? BACK.test(text(e)) || BACK.test(spoken(e)) : text(e) === w || spoken(e) === w;
  const clicks = root => [...root.querySelectorAll(CLICK)].filter(e => seen(e) && !e.parentElement.closest(CLICK));
  const mark = (key, root) => { for (const e of document.querySelectorAll('[data-t117="' + key + '"]')) e.removeAttribute("data-t117"); if (root) root.setAttribute("data-t117", key); return root; };
  const ground = e => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)$/.test(c)) return c; } return "rgb(255, 255, 255)"; };
  const line = e => { const navy = "rgb(27, 58, 92)";
    return [e, ...e.children].some(x => { const s = getComputedStyle(x);
      return parseFloat(s.borderBottomWidth) >= 1 && s.borderBottomStyle !== "none" && s.borderBottomColor === navy || s.boxShadow.includes(navy)
        || ["::after", "::before"].some(p => { const a = getComputedStyle(x, p); return a.content !== "none" && (a.backgroundColor === navy || parseFloat(a.borderBottomWidth) >= 1 && a.borderBottomColor === navy); }); }); };
  const one = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
    return { text: text(e), spoken: spoken(e), click: e.matches(CLICK), top: Math.round(r.top), mid: y, left: r.left, right: r.right, round: parseFloat(s.borderTopLeftRadius) >= r.height / 2 - 1,
      ground: ground(e), ink: s.color, line: line(e), off: !!e.disabled || e.getAttribute("aria-disabled") === "true", cutBy: s.textOverflow,
      cut: r.left < -0.5 || r.right > innerWidth + 0.5 || s.overflowX !== "visible" && s.textOverflow !== "ellipsis" && e.scrollWidth > e.clientWidth + 1,
      covered: !!top && top !== e && !e.contains(top) && !top.contains(e) ? spoken(top).slice(0, 40) : "" }; };
  /** The smallest thing on the page that holds a pressable for each of these words. */
  const holder = (words, more = () => true) => { const all = clicks(document).filter(more); let best = null, size = 1e9;
    for (const first of all.filter(e => is(e, words[0]))) for (let p = first.parentElement; p; p = p.parentElement) {
      const inside = all.filter(e => p.contains(e));
      if (words.every(w => inside.some(e => is(e, w)))) { if (inside.length < size) { best = p; size = inside.length; } break; } }
    return best; };
  const items = root => root ? clicks(root).map(e => (e.setAttribute("data-t117-item", ""), one(e))) : null;
  const row = (key, words) => items(mark(key, words.length ? holder(words) : null));
  const bar = () => { const root = mark("bar", holder(["Save", "Publish", "Back"])); if (!root) return null;
    const words = [...root.querySelectorAll("*")].filter(e => seen(e) && own(e) && !e.closest(CLICK) && !e.closest("svg, option, script, style"));
    for (const e of words) if (/^(Member cover|Summer)$/.test(own(e))) e.setAttribute("data-t117-name", "");
    return [...clicks(root), ...words].map(one).sort((a, b) => a.left - b.left); };
  const find = (word, inside) => { for (const e of document.querySelectorAll("[data-t117-press]")) e.removeAttribute("data-t117-press");
    const re = word.startsWith("/") ? new RegExp(word.slice(1, word.lastIndexOf("/")), "i") : null, root = inside ? document.querySelector(inside) : document;
    const hit = root && clicks(root).find(e => re ? re.test(text(e)) || re.test(spoken(e)) : is(e, word)); if (hit) hit.setAttribute("data-t117-press", ""); return !!hit; };
  const nameOf = e => { const by = (e.getAttribute("aria-labelledby") || "").split(/\s+/).map(i => i && document.getElementById(i)).filter(Boolean);
    const L = [...(e.labels || []), ...by].map(l => own(l) || [...l.children].filter(c => !c.matches(FIELD)).map(text)[0] || ""), near = e.previousElementSibling && !e.previousElementSibling.matches(FIELD) ? text(e.previousElementSibling) : "";
    return [...L, e.getAttribute("aria-label") || "", near].map(t => clean(t).replace(/[*:]+$/, "").trim()); };
  const fields = word => { const L = [...document.querySelectorAll(FIELD)].filter(e => seen(e) && nameOf(e).includes(word)); for (const e of document.querySelectorAll('[data-t117-field="' + word + '"]')) e.removeAttribute("data-t117-field"); if (L[0]) L[0].setAttribute("data-t117-field", word); return L.length; };
  /** A setting by its label: the field, or the words of a group's label (a bar of choices has no field). */
  const settings = word => Math.max(fields(word), [...document.querySelectorAll("body *")].filter(e => seen(e) && own(e).replace(/[*:]+$/, "").trim() === word && !e.closest(CLICK + ", option")).length);
  const POP = "dialog, [role=dialog], [role=menu], [data-t117=menu], [data-t117=checks], [data-t117=preview]";
  const outer = e => { const k = e.closest('[data-t117="bar"], [data-t117="tabs"], [data-t117="row"]'), p = e.closest(POP); return !!k && !(p && k.contains(p)); };
  const words = root => [...(root || document.body).querySelectorAll("*")].filter(e => seen(e) && own(e) && !e.closest("option, script, style, svg") && (root || !outer(e))).map(own);
  const common = (key, tests, stop) => { const all = [...document.querySelectorAll("body *")].filter(seen), L = tests.map(t => all.filter(t)); if (L.some(l => !l.length)) return !!mark(key, null);
    for (let p = L[0][L[0].length - 1]; p; p = p.parentElement) if (L.every(l => l.some(e => p.contains(e)))) return !!mark(key, p.closest("dialog, [role=dialog], [role=menu]") || p); };
  const says = re => e => re.test(own(e)) || re.test(e.getAttribute("aria-label") || "");
  const region = key => key === "menu" ? common("menu", [says(/^Rename funnel/), e => says(/^Activity/)(e) && !!e.closest(CLICK)])
    : key === "checks" ? common("checks", [says(/Build checklist/i), ...[..."012345678"].map(n => step(n))])
    : key === "preview" ? common("preview", [says(/^Preview in/), e => e.matches("iframe")])
    : key === "name" ? common("name", ["Name", "Activity", "Verticals"].map(w => e => (own(e).replace(/[*:]+$/, "").trim() === w && !e.closest(CLICK)) || e.matches(FIELD) && nameOf(e).includes(w))) : false;
  const step = n => e => new RegExp("^(step )?" + n + "\\s*([.·:)–-]|$|\\s\\D)", "i").test(own(e) || "");
  /** What can be pressed or filled between the bar and the end of the rows and belongs to none of them. */
  const left = () => { const at = k => document.querySelector('[data-t117="' + k + '"]'), b = at("bar"), t = at("tabs"), r = at("row"); if (!b || !t) return [];
    let p = b; while (!p.contains(t)) p = p.parentElement; const end = Math.max(b.getBoundingClientRect().bottom, t.getBoundingClientRect().bottom, r && !p.contains(b) ? r.getBoundingClientRect().bottom : 0);
    return [...clicks(p), ...[...p.querySelectorAll(FIELD)].filter(seen)].filter(e => ![b, t, r].some(x => x && x.contains(e)) && !e.closest("dialog, [role=dialog], [role=menu], [data-t117=menu], [data-t117=checks], [data-t117=preview]") && e.getBoundingClientRect().bottom <= end + 1).map(e => spoken(e) || nameOf(e)[0] || e.tagName); };
  const ofFunnel = (name, other, src) => { const re = new RegExp(src, "i"); for (const e of document.querySelectorAll("[data-t117-press]")) e.removeAttribute("data-t117-press");
    const near = []; for (const n of [...document.querySelectorAll("body *")].filter(e => seen(e) && (own(e) === name || e.matches("input") && e.value === name))) for (let p = n.parentElement; p; p = p.parentElement) {
      if ([...p.querySelectorAll("*")].some(e => seen(e) && (own(e) === other || e.matches("input") && e.value === other))) break;
      const hit = clicks(p).find(e => re.test(text(e)) || re.test(e.getAttribute("aria-label") || "") || re.test(e.title)); near.push(...clicks(p).map(spoken)); if (hit) { hit.setAttribute("data-t117-press", ""); return "ok"; } }
    return "near " + name + ": " + JSON.stringify([...new Set(near)]); };
  const chosen = () => [...document.querySelectorAll("select, summary[aria-labelledby^=lg-funnel-label], [aria-pressed=true], [aria-selected=true], [aria-current]:not([aria-current=false]), h1, h2, h3, h4, legend")].filter(seen).map(e => e.matches("select") ? e.selectedOptions[0]?.text || "" : text(e));
  const names = root => { const R = document.querySelector(root) || document; return clicks(R).filter(e => { const p = e.closest(POP); return !p || p === R || !R.contains(p); }); };
  /** Everything a panel shows: words, buttons, fields and what stands in them. */
  const panel = () => [...document.querySelectorAll("body *")].filter(e => seen(e) && !outer(e) && !e.closest("option, script, style, svg") && (own(e) || e.matches(CLICK + "," + FIELD))).map(e => e.matches(FIELD) ? nameOf(e)[0] + "=" + (e.type === "checkbox" ? e.checked : e.value) : own(e) || spoken(e)).join(" | ");
  /** A list or label for the preview's site outside the Preview itself, anywhere on the page. */
  const sites = () => [...document.querySelectorAll("body *")].filter(e => seen(e) && !e.closest("option, script, style, [data-t117=preview]")).filter(e => /preview (in|site)\b|CMS fallback branding/i.test(own(e)) || e.matches("select") && (/^preview (in|site)/i.test(nameOf(e)[0] || "") || [...e.options].some(o => /CMS fallback branding/.test(o.text)))).map(e => own(e) || nameOf(e)[0] || "a list with CMS fallback branding");
  /** Where tabs and second row stand, and the thin line right under the tabs, from edge to edge. */
  const lay = () => { const t = document.querySelector("[data-t117=tabs]"), mid = k => { const L = [...document.querySelectorAll("[data-t117=" + k + "] [data-t117-item]")].map(e => e.getBoundingClientRect()); return L.length ? L[0].top + L[0].height / 2 : null; };
    const end = Math.max(...[...t.querySelectorAll("[data-t117-item]")].map(e => e.getBoundingClientRect().bottom)); document.querySelectorAll("[data-t117-line]").forEach(e => e.removeAttribute("data-t117-line"));
    const at = [...document.querySelectorAll("body *")].filter(e => { if (!seen(e)) return false; const r = e.getBoundingClientRect(), s = getComputedStyle(e), ok = (w, c) => parseFloat(w) >= 1 && parseFloat(w) <= 1.5 && c === "rgb(228, 232, 239)";
      return r.width >= innerWidth * 0.9 && (Math.abs(r.bottom - end) <= 2 && ok(s.borderBottomWidth, s.borderBottomColor) || Math.abs(r.top - end) <= 2 && ok(s.borderTopWidth, s.borderTopColor)); });
    at.forEach(e => e.setAttribute("data-t117-line", "")); return { tabs: mid("tabs"), row: mid("row"), line: at.length > 0 }; };
  /** The texts of a list that take more than one line, are cut or are longer than 60 letters. */
  const long = root => [...root.querySelectorAll("*")].filter(e => seen(e) && own(e) && !e.closest("svg, option, script, style")).filter(e => { const g = document.createRange(); g.selectNodeContents(e); return own(e).length > 60 || !e.children.length && new Set([...g.getClientRects()].map(r => Math.round(r.top))).size > 1 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline"; }).map(own);
  return { long, seen, row, bar, find, panel, sites, lay, visible: root => names(root).map(e => text(e) || spoken(e)), fields, settings, words, region, left, ofFunnel, chosen, clicks: root => names(root).map(spoken), inputs: root => [...document.querySelector(root).querySelectorAll(FIELD)].filter(seen).length };
})();`;

export interface Item { text: string; spoken: string; click: boolean; top: number; mid: number; left: number; right: number; round: boolean; ground: string; ink: string; line: boolean; off: boolean; cut: boolean; cutBy: string; covered: string }
export interface Top { tabs: string[]; line: string[]; lines: number; row: string[]; picked: string[]; rowLines: number; round: boolean; other: string[] }
export interface Held { path: string; at: number; go(): void }
export interface World {
  page: Page; kit: Awaited<ReturnType<typeof openKit>>; id: string; edit: string; list: string;
  /** Every request that isn't a GET and isn't only a preview or a check, in order. */
  writes: { method: string; path: string; body: string }[];
  previews: string[]; asked: string[]; held: Held[];
  /** What to do with the next requests: hold the reply of a name save, hold a name save before it is stored, hold East's preview. */
  /** Requests of the page itself (not of the drawings in its frames): address and, for a font, the status it came with. */
  asks: { url: string; font: boolean; status: number }[]; noFonts: boolean; section: string; window(): Promise<Page>;
  hold: { name?: "reply" | "before"; east?: boolean }; stay: boolean;
  stored(): string; live(): number; fresh(hash?: string): Promise<Page>; close(): Promise<void>;
}

export async function startWorld(width: number, o: { second?: boolean; other?: boolean; empty?: boolean; blocked?: boolean } = {}): Promise<World> {
  const kit = await openKit({ seedOffers: false }), db = kit.database;
  const section = (name: string) => kit.send("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "health", status: "active",
    content_json: { components: [{ type: "QuestionHeadline", question_id: "t_" + name.toLowerCase(), bind: "section_headline" }, { type: "ContinueButton", question_id: "go_" + name.toLowerCase(), props: { label: "Continue" } }] } });
  const q = await kit.send("POST", "/quotes", { quote_name: "Member cover", funnel_name: FIRST, activity: "quote_funnel", verticals: ["health"] }), id = String(q.public_id);
  const welcome = await section("Welcome"), details = await section("Details");
  if (!o.blocked) await kit.send("PUT", `/quotes/${id}/shared-page`, { slots: [{ kind: "fixed", section_id: welcome.id }] });
  const pages = { pages: [{ slots: [{ kind: "fixed", section_id: details.id }] }] };
  if (!o.empty && !o.blocked) await kit.send("PUT", "/variants/" + q.funnels[0].variants[0].public_id, pages);
  // A section of another activity, so that the list Activity offers a second one.
  if (o.other) await kit.send("POST", "/sections", { section_name: "Harbour", headline_text: "Harbour", activity: OTHER, vertical: "health", status: "active", content_json: { components: [{ type: "ContinueButton", question_id: "go_harbour", props: { label: "Continue" } }] } });
  if (o.second) { const f = await kit.send("POST", `/quotes/${id}/funnels`, { funnel_name: SECOND }); await kit.send("PUT", "/variants/" + f.variants[0].public_id, pages); }
  addSite(db as never, "east", "East", "health"); addSite(db as never, "west", "West", "health");

  const w = { kit, id, list: EDITOR + "/admin/leadgen/quotes", edit: `${EDITOR}/admin/leadgen/quotes/${id}/edit`, writes: [], previews: [], asked: [], held: [], asks: [], noFonts: false, section: `${EDITOR}/admin/leadgen/sections/${details.public_id}/edit?quote_id=${id}`, window, hold: {}, stay: false,
    stored: () => String(db.prepare("SELECT quote_name AS n FROM leadgen_quotes WHERE public_id = ?").get(id).n),
    live: () => Number(db.prepare("SELECT COUNT(*) AS n FROM leadgen_site_quotes").get().n),
    async fresh(hash = "") { const page = await window(); await page.goto(w.edit + hash); await settle(page); return page; },
    async close() { for (const h of w.held) h.go(); await kit.close(); } } as unknown as World;
  async function window() {
    const page = await kit.open(width, width < 800 ? 844 : 900);
    await page.addInitScript({ content: EYES });
    page.removeAllListeners("dialog");
    page.on("dialog", d => { w.asked.push(d.type() + ": " + d.message()); (w.stay ? d.dismiss() : d.accept()).catch(() => {}); });
    page.on("pageerror", e => { if (!/serviceWorker/.test(e.message)) process.stdout.write("[page error] " + e.message + "\n"); });
    page.on("request", r => { try { if (r.frame() === page.mainFrame() && /^http/.test(r.url())) w.asks.push({ url: r.url(), font: false, status: 0 }); } catch { /* no frame yet */ } });
    page.on("response", r => { try { if (r.request().resourceType() === "font" && r.frame() === page.mainFrame()) w.asks.push({ url: r.url(), font: true, status: r.status() }); } catch { /* the page is gone */ } });
    await page.route("**/*", async route => {
      if (route.request().resourceType() === "font") {
        const at = new URL(route.request().url());
        if (w.noFonts) return route.abort(); if (at.origin !== EDITOR) return route.fallback();
        // The whole worker on the admin address, as an operator's browser meets it.
        const res = await app.fetch(new Request(at.href, { headers: route.request().headers() }), { ...kit.env, ADMIN_HOST: at.hostname }, ctxCapture().ctx);
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
      }
      const r = route.request(), url = new URL(r.url()), path = url.pathname + url.search, body = r.postData() ?? "", method = r.method();
      if (url.origin !== EDITOR || !/^\/(api\/)?admin\//.test(url.pathname)) return route.fallback();
      const preview = /preview/i.test(path), site = /\b(east|west)\b/i.exec(path + " " + body)?.[1]?.toLowerCase();
      if (method !== "GET" && !preview && !/check|validate|compare|\/plan\b/.test(path)) w.writes.push({ method, path, body });
      const wait = () => new Promise<void>(go => w.held.push({ path, at: Date.now(), go }));
      const name = method === "PATCH" && /Summer|quote_name|"activity"/.test(body);
      if (name && w.hold.name === "before") { await wait(); return route.abort().catch(() => {}); }
      if (!preview && !name) return route.fallback();
      if (preview) w.previews.push(`${method} ${path} ${body}`);
      const res = await kit.ask(path, { method, headers: r.headers(), body: r.postData() });
      let text = await res.text();
      if (preview && site) text = text.replaceAll("Welcome", `Welcome (${site})`); // whose answer the frame shows
      if (name && w.hold.name === "reply" || preview && site === "east" && w.hold.east) await wait();
      const headers = Object.fromEntries(res.headers); delete headers["content-length"];
      return route.fulfill({ status: res.status, headers, body: text }).catch(() => {});
    });
    return page;
  }
  w.page = await window();
  return w;
}

/** The page stands still: the same words twice, 300 ms apart (a canvas loads itself again, so never networkidle). */
export async function settle(page: Page): Promise<string[]> {
  await page.waitForLoadState("domcontentloaded");
  let was = "";
  for (let i = 0; i < 25; i++) { const now = await page.evaluate("T117.words()").catch(() => []) as string[], s = JSON.stringify(now); if (now.length && s === was) return now; was = s; await page.waitForTimeout(300); }
  return JSON.parse(was || "[]");
}
/** From the Funnels list, by Edit, as an operator comes. */
export async function byEdit(w: World): Promise<void> {
  await w.page.goto(w.list); await settle(w.page); await press(w.page, "Edit"); await w.page.waitForURL(/\/edit/); await settle(w.page);
}
export async function press(page: Page, word: string, inside = ""): Promise<void> {
  for (let i = 0; i < 15; i++) { if (await page.evaluate(`T117.find(${JSON.stringify(word)}, ${JSON.stringify(inside)})`)) { await page.locator("[data-t117-press]").click(); await page.waitForTimeout(150); return; } await page.waitForTimeout(200); }
  throw new Error(`nothing to press called "${word}"${inside && " in " + inside}; there is ${JSON.stringify(await page.evaluate(`T117.clicks(${JSON.stringify(inside || "body")})`)).slice(0, 900)}`);
}
const NONE = async (page: Page, what: string) => new Error(`${what}; to press there is ${JSON.stringify(await page.evaluate("T117.clicks('body')")).slice(0, 900)}`);
export async function top(page: Page): Promise<Top> {
  const T = await page.evaluate(`T117.row("tabs", ${JSON.stringify(FIVE)})`) as Item[] | null;
  if (!T) throw await NONE(page, `no row with the tabs ${FIVE.join(", ")}`);
  const line = T.filter(t => t.line).map(t => t.text), want = ROWS[line[0] ?? ""] ?? [];
  const other: string[] = [];
  for (const [tab, r] of Object.entries(ROWS)) if (tab !== line[0] && r.length && await page.evaluate(`!!T117.row("other", ${JSON.stringify(r)})`)) other.push(tab);
  await page.evaluate(`T117.row("other", [])`);
  const R = (await page.evaluate(`T117.row("row", ${JSON.stringify(want)})`) ?? []) as Item[];
  return { tabs: T.map(t => t.text), line, lines: new Set(T.map(t => t.top)).size, row: R.map(r => r.text), picked: R.filter(r => r.ground === LIGHT).map(r => r.text), rowLines: new Set(R.map(r => r.top)).size, round: R.every(r => r.round), other };
}
export async function pick(page: Page, tab: string, label = ""): Promise<string[]> {
  await top(page); await press(page, tab, "[data-t117=tabs]"); await settle(page);
  if (label) { const t = await top(page); if (!t.row.includes(label)) throw await NONE(page, `no label ${label} under ${tab}, but ${JSON.stringify(t.row)}`); await press(page, label, "[data-t117=row]"); }
  await top(page); return settle(page);
}
export async function bar(page: Page): Promise<Item[]> {
  const b = await page.evaluate("T117.bar()") as Item[] | null;
  if (!b) throw await NONE(page, "no bar with Back, Publish and Save");
  return b;
}
/** Where bar, tabs and second row stand (no second row on Data). */
export interface Rows { [key: string]: { top: number; high: number } }
export const rows = async (page: Page): Promise<Rows> => { await bar(page); await top(page); return page.evaluate(`Object.fromEntries(["bar", "tabs", "row"].filter(k => document.querySelector("[data-t117=" + k + "]")).map(k => { const r = document.querySelector("[data-t117=" + k + "]").getBoundingClientRect(); return [k, { top: r.top + scrollY, high: r.height }]; }))`) as Promise<Rows>; };
export async function onTop(page: Page, word: string): Promise<void> { await bar(page); await press(page, word, "[data-t117=bar]"); }
export async function region(page: Page, key: "menu" | "checks" | "preview" | "name"): Promise<string> {
  for (let i = 0; i < 25; i++) { if (await page.evaluate(`T117.region("${key}")`)) return `[data-t117=${key}]`; await page.waitForTimeout(200); }
  throw new Error(`${key} isn't there; the page says ${JSON.stringify(await page.evaluate("T117.words()")).slice(0, 1200)}`);
}
/** Checks: a button of the bar at 1280, inside ⋯ at 390. */
export async function openChecks(page: Page): Promise<string> {
  if (page.viewportSize()!.width < 800) { await onTop(page, "⋯"); await press(page, "/^Checks/", await region(page, "menu")); } else await onTop(page, "Checks");
  return region(page, "checks");
}
export async function openPreview(page: Page): Promise<string> { await onTop(page, "Preview"); return region(page, "preview"); }
export async function closePreview(page: Page): Promise<void> {
  await press(page, "/^(close.*|×|✕|✖)$/", "[data-t117=preview]").catch(() => page.keyboard.press("Escape"));
  for (let i = 0; i < 20 && await see(page, /^Preview in/); i++) await page.waitForTimeout(150);
}
export const see = async (page: Page, re: RegExp): Promise<boolean> => (await page.evaluate("T117.words()") as string[]).some(t => re.test(t)) || await page.evaluate(`[...document.querySelectorAll("select, input")].some(e => T117.seen(e) && new RegExp(${JSON.stringify(re.source)}).test(e.getAttribute("aria-label") || ""))`);
export const all = async (page: Page): Promise<string> => (await page.evaluate("T117.words()") as string[]).join(" | ");
export async function field(page: Page, word: string) {
  for (let i = 0; i < 25 && !await page.evaluate(`T117.fields(${JSON.stringify(word)})`); i++) {
    // T133: the rare settings of a funnel stand in folds; a person opens them.
    const fold = page.locator("[data-fs-fold]:not([open]) > summary:visible").first(); for (let n = 0; n < 2 && await fold.count(); n++) await fold.click(); await page.waitForTimeout(200); }
  if (!await page.evaluate(`T117.fields(${JSON.stringify(word)})`)) throw new Error(`no field ${word}; the page says ${(await all(page)).slice(0, 900)}`);
  return page.locator(`[data-t117-field="${word}"]`);
}
export const refusedByField = async (page: Page, word: string): Promise<boolean> => (await field(page, word)).evaluate(e => !e.checkValidity() && document.activeElement === e);
export const panel = (page: Page) => page.evaluate("T117.panel()") as Promise<string>;
/** The weights of Inter that the page says are loaded. */
export const inter = (page: Page) => page.evaluate(`document.fonts.ready.then(() => { const F = [...document.fonts].filter(f => /^["']?Inter["']?$/.test(f.family) && f.status === "loaded").map(f => f.weight.split(" ").map(w => ({ normal: 400, bold: 700 })[w] || +w)); return [400, 600, 700].filter(w => F.some(f => w >= f[0] && w <= (f[1] || f[0]))).join(", "); })`) as Promise<string>;
export const settings = (page: Page, word: string) => page.evaluate(`T117.settings(${JSON.stringify(word)})`) as Promise<number>;
export const chosenIn = async (page: Page, word: string): Promise<string> => (await field(page, word)).evaluate(e => (e.selectedOptions?.[0]?.text ?? e.value ?? e.innerText).trim());
/** EDIT of the page: Screens, Name, field Name. */
export async function nameIs(page: Page, value: string): Promise<void> { await pick(page, "Screens", "Name"); await (await field(page, "Name")).fill(value); }
/** The words in the frames of the open Preview. */
export async function inPreview(page: Page): Promise<string[]> {
  const out: string[] = [];
  for (const f of page.frames()) { if (f === page.mainFrame()) continue; try { const e = await f.frameElement(); if (await e.evaluate(e => !!e.closest("[data-t117=preview]") && window.T117.seen(e))) out.push(String(await f.evaluate("document.body.innerText")).replace(/\s+/g, " ").trim()); } catch { /* the frame loads again */ } }
  return out;
}
export const say = (what: string, x: unknown) => process.stdout.write(`\n[T117 ${what}] ${typeof x === "string" ? x : JSON.stringify(x)}\n`);
export type { Obj };
