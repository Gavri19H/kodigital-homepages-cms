// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; the exports are typed for the tests.
// T125 set-up: Cedar (two screens, named steps, a logo) with seven page templates, a gate over every request of the editor, and a
// person's eyes and hands on Look, Templates. Everything is found by role, name, words and place; all words stand at the top here.
import type { Page } from "playwright";
import { EDITOR, VISITOR, openKit, type Obj } from "./t02-nothing-lost";
import app from "../../src/index";
import { ctxCapture } from "./leadgen-analytics-harness";
import { markNewerEngine, markOlderEngine } from "./dyn-look-engine-marker";
import { noteBreak } from "./cms-design";
import { addSite } from "./x06-a2-sqlite";
import { expect } from "vitest";
export type { Obj };

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;

export const STARTING = ["Centered card", "Site header + footer", "Header + call CTA", "Full background", "White + trust bar", "Minimal"];
export const SUMMER = "Summer", SEVEN = [...STARTING, SUMMER], LONG = "W".repeat(60), ALL_VERSIONS = "All versions of this funnel";
export const L = {
  refused: "Not saved. Try again.", unsure: "Save not confirmed. Try again.", other: "Changed in another window. Copy your change, reload, then save again.",
  taken: "This name is taken. Choose another.", tooLong: "Name: 60 letters at most.", notLoaded: "Templates not loaded. Reload the page.",
  abLost: "Test may be running. Reload the page.", two: "Two versions exist already. Delete one first.", inUse: "Still in use. Pick another template there first.",
  gone: "This template is gone. Reload the page.", starting: "Starting templates stay. Make a copy.", applyLost: "Not confirmed. Reload to see if it was applied.",
  undoLost: "Undo not confirmed. Reload the page.", older: "Not applied. Move this funnel to the new engine first.",
};
/** Words of the server, the browser or the program: none of them is ever shown. */
export const FOREIGN = /zebra|failed to fetch|load failed|networkerror|validation failed|unexpected (token|end)|\b(400|409|412|500|503)\b|bad_request|abort|older engine|someone else|somebody else|undefined|\[object/i;
/** Four elements whose names are sure; the list holds eleven. */
const SURE = ["Background", "Logo", "Disclosure", "Progress"];

const EYES = String.raw`window.T125 = (() => {
  const SEVEN = ${JSON.stringify(SEVEN)}, SURE = ${JSON.stringify(SURE)};
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 && s.clipPath !== "inset(50%)"; };
  const CLICK = "button, a[href], summary, label, [role=button], [role=tab], [role=menuitem], [role=menuitemradio], [role=option], [role=radio]", BOX = "input:not([type=hidden], [type=checkbox], [type=radio]), textarea";
  const clean = t => (t || "").replace(/[‹›▶►▸▾▼▴▲⌄✓✔●○←→↩↻\uFE0E\uFE0F]/g, " ").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), text = e => clean(e.innerText), spoken = e => clean(e.getAttribute("aria-label") || e.title) || text(e);
  const q = (s, root) => root === null ? [] : [...(root || document).querySelectorAll(s)].filter(seen), box = e => e.getBoundingClientRect();
  const mark = (k, e) => { for (const x of document.querySelectorAll('[data-t125="' + k + '"]')) if (x !== e) x.removeAttribute("data-t125"); if (e) e.setAttribute("data-t125", k); return e || null; };
  const hit = e => { for (const x of document.querySelectorAll("[data-t125-hit]")) x.removeAttribute("data-t125-hit"); if (e) e.setAttribute("data-t125-hit", ""); return !!e; };
  const MORE = /^(⋯|…|•••|\.\.\.|···)$/, is = (e, w) => w instanceof RegExp ? w.test(text(e)) || w.test(spoken(e)) : text(e) === w || spoken(e) === w;
  const press = (w, root) => q(CLICK, root).filter(e => is(e, w));
  /** The smallest thing that holds one of each. */
  const holder = lists => { if (lists.some(l => !l.length)) return null; let best = null; for (const a of lists[0]) for (let p = a; p && p !== document.documentElement; p = p.parentElement) if (lists.every(l => l.some(e => p.contains(e)))) { if (!best || best.contains(p)) best = p; break; } return best; };
  const named = (n, root) => q("*", root).filter(e => (own(e) === n || !e.children.length && text(e) === n) && !e.closest("option, svg"));
  const bar = () => mark("bar", holder([press("Phone"), press("Desktop"), press(/^Apply( to funnel)?(\.\.\.|…)?$/), press(/^A\/B( templates)?(\.\.\.|…)?$/)]));
  // Today's rows also say a letter: "A Background".
  /** What a line says without its little picture, which may be a sign of the font hidden from a screen reader. */
  const read = e => { const c = e.cloneNode(true); for (const x of c.querySelectorAll("[aria-hidden=true]")) x.remove(); return clean(c.textContent); };
  const ofElement = (n, root) => q(CLICK, root).filter(e => e.closest("dialog, [role=dialog]") === null && (text(e) === n || read(e) === n || new RegExp("^[A-K] " + n + "$").test(text(e)) || spoken(e) === n));
  const list = () => mark("list", holder(SURE.map(n => ofElement(n))));
  const rows = () => { const l = list(); return l ? q(CLICK, l).filter(e => !e.parentElement.closest(CLICK) && /[A-Za-z]/.test(text(e))) : []; };
  /** All words and pictures of the drawing, also inside a shadow or a frame that may be read. */
  const walk = root => { const out = []; for (const e of root.querySelectorAll("*")) { if (e.shadowRoot) out.push(...walk(e.shadowRoot)); if (e.matches("iframe") && seen(e)) { try { if (e.contentDocument) out.push(...walk(e.contentDocument)); } catch {} } if (!e.matches("script, style, option, noscript") && !e.closest("svg *")) out.push(e); } return out; };
  const middle = () => { const l = list(), all = [...document.querySelectorAll("iframe")].filter(seen).concat(walk(document.body).filter(e => own(e) === "Continue" && seen(e)).map(e => { while (e.getRootNode() !== document) { const r = e.getRootNode(); e = r.host || r.defaultView.frameElement; } return e; })).filter(e => !e.closest("dialog, [role=dialog]"));
    let e = all.sort((a, b) => box(b).width * box(b).height - box(a).width * box(a).height)[0]; if (!e || !l) return null; const b = bar(); while (e.parentElement && !e.parentElement.contains(l) && !(b && e.parentElement.contains(b))) e = e.parentElement; return mark("canvas", e); };
  const drawn = root => walk(root || middle() || document.createElement("p")).filter(seen).flatMap(e => e.matches("img") ? ["picture " + (e.currentSrc || e.src).split("?")[0].split("/").pop()] : own(e) ? [own(e)] : []);
  /** The settings of the picked element: the biggest thing beside list and canvas that holds the element's name or a control. */
  const panel = () => { const l = list(), m = middle(), b = bar(); if (!l || !m) return null; const no = [l, m, b, press("Save")[0], press("Screens")[0]].filter(Boolean); let best = null;
    for (const c of q("input, select, textarea, button, h2, h3, h4, [role=switch]").filter(e => !no.some(x => x.contains(e)) && !e.closest("dialog, [role=dialog], [role=menu]"))) { let p = c; while (p.parentElement && !no.some(x => p.parentElement.contains(x))) p = p.parentElement; const r = box(p); if (r.top >= box(l).top - 60 && (!best || r.width * r.height > box(best).width * box(best).height)) best = p; } return mark("panel", best); };
  const picker = () => { const b = bar(); return b ? q(CLICK, b).find(e => SEVEN.concat([document.body.dataset.t125More || "?"]).some(n => text(e).includes(n))) || null : null; };
  /** The open list of all templates (or, before this batch, the chips that always stand there). */
  const templates = names => { const no = e => !e.closest("dialog, [data-t125=bar] > *:not([role])") || !!e.closest("[role=menu], [role=listbox], .menu, details[open]"); return mark("templates", holder(names.map(n => named(n).filter(e => (!e.closest("dialog, [role=dialog]") || !!e.closest("details[open]")) && no(e))).concat([press(/^\+? ?New template$/)]))); };
  const rowOf = (n, names) => { const T = templates(names); if (!T) return null; const e = named(n, T)[0]; if (!e) return null; let r = e; while (r.parentElement !== T && r.parentElement && !names.some(o => o !== n && named(o, r.parentElement).length) && !press(/^\+? ?New template$/, r.parentElement).length) r = r.parentElement; return r; };
  const lines = names => names.map(n => { const r = rowOf(n, names); if (!r) return { name: n, none: true }; const b = box(r), e = named(n, r)[0], s = getComputedStyle(e), pic = q("svg, img, canvas, [data-design=picture], span, i, div", r).filter(x => !text(x)).map(box).find(x => x.width >= 14); return { name: n, text: text(r), high: Math.round(b.height), top: Math.round(b.top), left: Math.round(b.left), pic: pic ? Math.round(pic.width) + "x" + Math.round(pic.height) : "", more: q(CLICK, r).filter(x => MORE.test(text(x)) || /^(more|options|actions)\b/i.test(spoken(x))).length, cut: e.scrollWidth > e.clientWidth + 1, dots: s.textOverflow, title: [e, r, ...q("[title]", r)].map(x => x.title || "").find(t => t.includes(n)) || "" }; });
  const more = (n, names) => { const r = rowOf(n, names); return hit(r && q(CLICK, r).find(x => MORE.test(text(x)) || /^(more|options|actions)\b/i.test(spoken(x)))); };
  const menu = () => mark("menu", holder([press(/^Rename/), press(/^(Make a |Create )?(copy|duplicate)/i)])?.closest("[role=menu], .menu") || holder([press(/^Rename/), press(/^(Make a |Create )?(copy|duplicate)/i)]));
  /** A window over the page; the open list in the bar is none, a form in it is. */
  const dialog = () => mark("dialog", q("dialog[open], [role=dialog], [role=alertdialog]").filter(e => !e.closest("details")).pop() || (() => { const c = press("Cancel").pop(); if (!c) return null; let p = c.parentElement; while (p.parentElement !== document.body && !q("input, select, [aria-pressed], [role=radio], h2, h3, h4", p).length) p = p.parentElement; return p; })());
  const navy = e => getComputedStyle(e).backgroundColor === "rgb(27, 58, 92)";
  const mains = d => q("button", d).filter(e => navy(e) && !e.matches("[aria-pressed], [role=radio], [role=tab], [role=option]"));
  const go = () => { const d = dialog(), re = /^(create|save|rename|make copy|copy|apply|switch|delete|start|yes)/i; return hit(mains(d)[0] || q("button", d).filter(e => re.test(text(e))).pop()); };
  /** Choices by what a person reads: buttons, rows with a round button, options of a list. */
  const choices = root => { const out = []; for (const e of q("[aria-pressed], [role=radio], [role=option], label:has(input[type=radio]), select", root)) if (e.matches("select")) for (const o of e.options) out.push({ e, name: clean(o.text), on: o.selected, list: true }); else out.push({ e, name: text(e), on: e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true" || !!e.querySelector("input:checked") }); return out; };
  const says = () => [...new Set(q("body *").filter(e => own(e) && !e.closest("option, svg, script, style, [data-t125=canvas]")).map(text))].filter(t => t.length < 300);
  const at = t => q("body *").filter(e => !e.closest("option, svg, script, style") && (text(e) === t || own(e) === t) && ![...e.children].some(c => seen(c) && text(c) === t));
  const dot = () => { const s = press("Screens")[0], top = s ? box(s).top : 80; return q("*").some(e => { const r = box(e), c = getComputedStyle(e).backgroundColor.match(/\d+/g).map(Number); return r.bottom <= top && r.width <= 14 && r.width >= 4 && Math.abs(r.width - r.height) < 2 && c[0] > 180 && c[1] > 80 && c[1] < 190 && c[2] < 90 && c[3] !== 0; }); };
  return { read, seen, own, text, spoken, q, box, mark, hit, is, press, holder, named, bar, list, rows, ofElement, middle, drawn, walk, panel, picker, templates, rowOf, lines, more, menu, dialog, navy, mains, go, choices, says, at, dot };
})();`;

export type Reply = "empty" | "unreadable" | "cut" | "400" | "412" | "409" | "500" | "503" | "letters" | "lost" | "dropped" | "silence";
export interface World {
  page: Page; kit: Awaited<ReturnType<typeof openKit>>; quote: string; funnel: string; variant: string; names: string[]; ids: Record<string, string>;
  writes: { method: string; path: string; body: string }[]; dry: { path: string; body: string }[]; asked: string[];
  answer: { to: RegExp; as: Reply; times: number } | null; reads: Reply | null; hold: RegExp | null; held: { path: string; body: string; go(): void }[]; lastDrawing: string;
  templates(): { id: number; name: string; is_default: number }[]; row(): Obj; close(): Promise<void>;
}
export interface Options { older?: boolean; thick?: boolean; long?: boolean; used?: boolean; second?: boolean; versionB?: boolean }

export async function startWorld(width: number, o: Options = {}): Promise<World> {
  const kit = await openKit({ seedOffers: false }), db = kit.database;
  const section = (name: string) => kit.send("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
    content_json: { components: [{ type: "QuestionHeadline", question_id: "t_" + name.toLowerCase(), bind: "section_headline" }, { type: "ContinueButton", question_id: "go_" + name.toLowerCase(), props: { label: "Continue" } }] } });
  const welcome = await section("Welcome"), details = await section("Details");
  const make = (name: string) => kit.send("POST", "/quotes", { quote_name: name, funnel_name: name, activity: "quote_funnel", verticals: ["life"], status: "active" });
  const q = await make("Cedar"), quote = String(q.public_id), funnel = String(q.funnels[0].public_id), variant = String(q.funnels[0].variants[0].public_id), pages = { pages: [{ slots: [{ kind: "fixed", section_id: details.id }] }] };
  await kit.send("PUT", `/quotes/${quote}/shared-page`, { name: "First", sections: [{ section_id: welcome.id, position: 0 }] });
  await kit.send("PUT", "/variants/" + variant, pages);
  for (let i = 1; i < 9; i++) await make("Other " + i);
  if (o.second) { const f = await kit.send("POST", `/quotes/${quote}/funnels`, { funnel_name: "Second way" }); await kit.send("PUT", "/variants/" + f.variants[0].public_id, pages); }
  await markNewerEngine(db);
  const card = db.prepare("SELECT id FROM leadgen_frame_templates WHERE name = 'Centered card'").get().id, minimal = db.prepare("SELECT id, frame_json FROM leadgen_frame_templates WHERE name = 'Minimal'").get();
  db.prepare("UPDATE leadgen_funnels SET frame_template_id = ?").run(card); db.prepare("UPDATE leadgen_funnel_variants SET frame_template_id = NULL, frame_overrides_json = NULL").run();
  db.prepare("UPDATE leadgen_frame_templates SET is_default = (id = ?)").run(card);
  db.prepare("INSERT OR REPLACE INTO leadgen_quote_default_template (quote_public_id, frame_template_id) VALUES (?, ?)").run(quote, minimal.id);
  const summer = JSON.parse(minimal.frame_json); if (o.thick) summer.progress = { ...summer.progress, thickness: "s" };
  const name = o.long ? LONG : SUMMER; await kit.send("POST", "/frame-template-records", { name, frame_json: summer });
  const mine = db.prepare("SELECT id FROM leadgen_frame_templates WHERE name = ?").get(name).id;
  await kit.send("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { version: 1, template: "centered", header: { enabled: true }, back: { style: "text", position: "in_card", label: "Back" }, progress: o.thick ? { style: "bar", thickness: "l" } : { style: "dyn_sections" } } });
  if (!o.thick) db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'progress', ?)").run(Number(q.id), JSON.stringify({ sections: { segments: [{ label: "Start", screens: [welcome.public_id] }, { label: "Finish", screens: [details.public_id] }], hide_on: [], hide_unmapped: false } }));
  if (o.long) db.prepare("UPDATE leadgen_funnels SET frame_template_id = ? WHERE public_id = ?").run(mine, funnel);
  if (o.used) { db.prepare("UPDATE leadgen_funnels SET frame_template_id = ? WHERE funnel_name IN ('Other 1', 'Other 2')").run(mine); db.prepare("UPDATE leadgen_funnel_variants SET frame_template_id = ? WHERE funnel_id = (SELECT id FROM leadgen_funnels WHERE funnel_name = 'Other 3')").run(mine);
    if (o.long) db.prepare("UPDATE leadgen_funnels SET funnel_name = ? WHERE funnel_name = 'Other 1'").run("M".repeat(60)); }
  if (o.versionB) db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, status) SELECT 'lgn_00000000000000000000000002', id, 'B', 'active' FROM leadgen_funnels WHERE public_id = ?").run(funnel);
  if (o.older) { await markOlderEngine(db, funnel); db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ looks: { headline: { "text.size": 47 } } }), funnel); }
  addSite(db as never, "sample", "Example", "finance"); db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample', 'sample.example', 'active')").run();
  db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('sample', 'site_logo_url', '/media/hero.webp')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('sample', ?, 1, 'cedar')").run(Number(q.id));

  const w = { kit, quote, funnel, variant, names: [...STARTING, name], ids: { Welcome: String(welcome.public_id), Details: String(details.public_id) }, writes: [], dry: [], asked: [], answer: null, reads: null, hold: null, held: [], lastDrawing: "",
    templates: () => db.prepare("SELECT id, public_id, name, is_default FROM leadgen_frame_templates ORDER BY id").all(),
    row: () => { const r = db.prepare("SELECT frame_template_id, frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(funnel); return { template: r.frame_template_id, frame: JSON.parse(r.frame_config_json ?? "null"), theme: JSON.parse(r.theme_json ?? "null") }; },
    async close() { for (const h of w.held.splice(0)) h.go(); await kit.close(); } } as unknown as World;
  const page = w.page = await kit.open(width, width < 800 ? 844 : 900);
  page.removeAllListeners("dialog"); page.on("dialog", d => { w.asked.push(d.type() + ": " + d.message()); (d.type() === "beforeunload" ? d.accept() : d.dismiss()).catch(() => {}); });
  page.on("pageerror", e => { if (!/serviceWorker/.test(e.message)) process.stdout.write("[page error] " + e.message.slice(0, 300) + "\n"); });
  await page.addInitScript(EYES);
  await page.route("**/*", async route => {
    const r = route.request(), url = new URL(r.url()), path = url.pathname + url.search, method = r.method(), body = r.postData();
    if (url.origin !== EDITOR) return route.fallback();
    if (/^\/media\//.test(url.pathname)) return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="160"><rect width="640" height="160" fill="#7aa7c7"/></svg>' }).catch(() => {});
    if (!/^\/(api\/)?admin\//.test(url.pathname)) { // fonts and page scripts: the whole worker, as an operator's browser meets it
      const res = await app.fetch(new Request(url.href, { headers: r.headers() }), { ...kit.env, ADMIN_HOST: url.hostname } as never, ctxCapture().ctx as never);
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    }
    const drawing = /preview/.test(path), dry = /"dry_run":\s*true/.test(body ?? ""), read = method === "GET" && /\/api\/.*frame-template/.test(path), write = method !== "GET" && !drawing && !dry && !/checks?\b|validate/.test(path);
    const what = `${drawing ? "DRAWING " : dry ? "DRY " : ""}${method} ${path}`, wait = async () => { if (w.hold?.test(what)) await new Promise<void>(go => w.held.push({ path: what, body: body ?? "", go })); };
    if (write) w.writes.push({ method, path, body: body ?? "" }); if (dry) w.dry.push({ path, body: body ?? "" }); if (drawing) w.lastDrawing = body ?? "";
    const as = read && w.reads ? w.reads : write && w.answer && w.answer.times > 0 && w.answer.to.test(what) ? (w.answer.times--, w.answer.as) : null;
    if (as === "dropped") return route.abort("connectionreset").catch(() => {});
    if (as === "silence") { await new Promise<void>(go => w.held.push({ path: what, body: "", go })); return route.abort().catch(() => {}); }
    if (as === "empty" || as === "unreadable") return route.fulfill({ status: 400, contentType: "application/json", body: as === "empty" ? "" : "zebra {" }).catch(() => {});
    if (as && /^\d/.test(as)) { await wait(); return route.fulfill({ status: Number(as), contentType: "application/json", body: JSON.stringify(as === "409" ? { ok: false, error: "This funnel still runs the older engine. zebra", fix_url: "/admin/leadgen/quotes/zebra" } : { ok: false, error: "zebra_internal", message: "Zebra row 7 broke" }) }).catch(() => {}); }
    const res = await kit.ask(path, { method, headers: r.headers(), body }), bytes = Buffer.from(await res.arrayBuffer()), headers = Object.fromEntries(res.headers); delete headers["content-length"];
    await wait();
    if (as === "lost") return route.abort("connectionreset").catch(() => {});
    if (as === "cut") return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"zebra":[{"na' }).catch(() => {});
    if (as === "letters") return route.fulfill({ status: 200, contentType: "text/plain", body: "zebra letters" }).catch(() => {});
    return route.fulfill({ status: res.status, headers, body: bytes }).catch(() => {});
  });
  return w;
}

export const js = <T = unknown>(page: Page, code: string): Promise<T> => page.evaluate(code) as Promise<T>;
export async function until<T>(page: Page, read: () => Promise<T> | T, ok: (x: T) => unknown, ms = 6000): Promise<T> { const end = Date.now() + ms; let x = await read(); while (!ok(x) && Date.now() < end) { await page.waitForTimeout(120); x = await read(); } return x; }
export const says = (page: Page) => js<string[]>(page, "T125.says()");
const reads = async (page: Page) => (await says(page)).join(" | ").slice(0, 600);
/** Look, Templates, with the drawing of the first screen there. */
export async function enter(w: World) {
  const { page } = w, to = `${EDITOR}/admin/leadgen/quotes/${w.quote}/edit#tab=templates`;
  if (page.url().split("#")[0] === to.split("#")[0]) await page.reload({ waitUntil: "domcontentloaded" }); else await page.goto(to, { waitUntil: "domcontentloaded" });
  if (!await until(page, () => js<boolean>(page, "!!T125.list()"), Boolean, 12000)) throw new Error("no list of page elements; the page reads: " + await reads(page));
  await js(page, `document.body.dataset.t125More = ${JSON.stringify(w.names[6])}`);
  await until(page, () => canvas(page), t => t.includes("Continue"), 8000); await page.evaluate("document.fonts.ready"); await page.waitForTimeout(400);
}
/** Words and pictures of the drawing; a frame that the page itself may not read is read from outside. */
export async function canvas(page: Page): Promise<string[]> {
  const out = await js<string[]>(page, "(T125.middle(), T125.drawn())"); if (out.includes("Continue")) return out;
  for (const f of page.frames()) if (f !== page.mainFrame()) try { const e = await f.frameElement(); if (await e.evaluate(e => !!e.closest("[data-t125=canvas]") && window.T125.seen(e))) out.push(...await f.evaluate("window.T125 ? T125.drawn(document) : []") as string[]); } catch { /* it loads again */ }
  return out;
}
/** The visitor's page of a screen at a width, words and pictures. */
export async function visitor(w: World, width: number, screen: string): Promise<{ page: Page; words: string[] }> {
  const page = await w.kit.open(width, width < 800 ? 844 : 900); await page.addInitScript(EYES); await page.goto(VISITOR + "/lg/cedar", { waitUntil: "domcontentloaded" });
  const read = () => js<string[]>(page, "T125.drawn(document)"); await until(page, read, t => t.includes("Welcome") && t.includes("Continue"));
  if (screen !== "Welcome") { await page.getByText("Continue", { exact: true }).first().click(); await until(page, read, t => t.includes(screen)); }
  await page.waitForTimeout(500); return { page, words: await read() };
}
export const hit = async (page: Page, find: string, what: string, how: { twice?: boolean } = {}) => { if (!await js<boolean>(page, `T125.hit(${find})`)) throw new Error(`${what} isn't there; the page reads: ${await reads(page)}`); await tap(page, how); };
export const tap = async (page: Page, how: { twice?: boolean } = {}) => { const at = page.locator("[data-t125-hit]"); await (how.twice ? at.dblclick({ force: true, timeout: 5000 }) : at.click({ timeout: 5000 })); await page.waitForTimeout(250); };
export const press = (page: Page, re: RegExp, where = "undefined", how = {}) => hit(page, `T125.press(${re}, ${where})[0]`, String(re), how);
export const pickElement = (page: Page, name: string) => hit(page, `T125.ofElement(${JSON.stringify(name)}, T125.list())[0]`, name);
/** Another screen in the bar's list (or, before this batch, in the list over the canvas). */
export async function pickScreen(page: Page, name: string) {
  const s = await js<string>(page, `(() => { const s = T125.q("select").find(s => [...s.options].some(o => T125.is({ innerText: o.text, getAttribute: () => "", title: "" }, /Details/)) && [...s.options].some(o => /Welcome/.test(o.text))); T125.hit(s); return s ? [...s.options].find(o => o.text.includes(${JSON.stringify(name)})).value : ""; })()`);
  if (s) { await page.locator("[data-t125-hit]").selectOption(s); return void await page.waitForTimeout(250); }
  await hit(page, `T125.q("button, summary, [aria-haspopup]", T125.middle()?.parentElement).concat(T125.q("button, summary", T125.bar())).find(e => /Welcome|Details/.test(T125.text(e)))`, "the list of screens"); await hit(page, `T125.press(/${name}/).filter(e => !e.matches("[data-t125-hit]")).pop()`, name);
}
/** The list of the seven templates stands open. */
export async function openList(w: World) { const { page } = w, there = () => js<boolean>(page, `!!T125.templates(${JSON.stringify(w.names)})`); if (await there()) return; await hit(page, "T125.picker()", "the list with the picked template's name"); if (!await until(page, there, Boolean, 4000)) throw new Error("the list doesn't show all templates; the page reads: " + await reads(page)); }
export const lines = (w: World) => js<{ name: string; none?: boolean; text: string; high: number; top: number; left: number; pic: string; more: number; cut: boolean; dots: string; title: string }[]>(w.page, `T125.lines(${JSON.stringify(w.names)})`);
export async function openMenu(w: World, name = w.names[6]!) { await openList(w); if (!await js<boolean>(w.page, `T125.more(${JSON.stringify(name)}, ${JSON.stringify(w.names)})`)) throw new Error(`no ⋯ at ${name}`); await tap(w.page); if (!await until(w.page, () => js<boolean>(w.page, "!!T125.menu()"), Boolean, 4000)) throw new Error("⋯ opens no menu; the page reads: " + await reads(w.page)); }
export async function dialogOpen(w: World, ms = 4000) { if (!await until(w.page, () => js<boolean>(w.page, "!!T125.dialog()"), Boolean, ms)) throw new Error("nothing opens in the page" + (w.asked.length ? "; the browser asked " + JSON.stringify(w.asked) : "") + "; the page reads: " + await reads(w.page)); }
export async function openNew(w: World) { await openList(w); await press(w.page, /^\+? ?New template$/, "T125.mark('templates', T125.templates(" + JSON.stringify(w.names) + "))"); await dialogOpen(w); }
export async function openApply(w: World) { await press(w.page, /^Apply( to funnel)?(\.\.\.|…)?$/, "T125.bar()"); await dialogOpen(w); }
export async function openAB(w: World) { await press(w.page, /^A\/B( templates)?(\.\.\.|…)?$/, "T125.bar()"); await dialogOpen(w); }
export async function openRename(w: World, name = w.names[6]!) { await openMenu(w, name); await press(w.page, /^Rename/, "T125.menu()"); await dialogOpen(w); }
export const typeName = async (w: World, value: string) => { if (!await js<boolean>(w.page, `T125.hit(T125.q("input:not([type=radio], [type=checkbox])", T125.dialog())[0])`)) throw new Error("no box for the name"); await w.page.locator("[data-t125-hit]").fill(value); };
export const go = async (w: World, how = {}) => { if (!await js<boolean>(w.page, "T125.go()")) throw new Error("no main button in the dialog"); await tap(w.page, how); };
export const cancel = (w: World) => press(w.page, /^Cancel$/, "T125.dialog()");
export const isOpen = (w: World) => js<boolean>(w.page, "!!T125.dialog()");
export const choices = (w: World) => js<{ name: string; on: boolean; list?: boolean }[]>(w.page, "T125.choices(T125.dialog()).map(({ e, ...x }) => x)");
export async function choose(w: World, name: string) {
  const c = await js<{ list?: boolean; name: string } | null>(w.page, `(() => { const c = T125.choices(T125.dialog()).find(c => c.name === ${JSON.stringify(name)} || c.name.startsWith(${JSON.stringify(name)})); T125.hit(c ? c.e : T125.named(${JSON.stringify(name)}, T125.dialog())[0]); return c ? { list: c.list, name: c.name } : document.querySelector("[data-t125-hit]") ? { name: "" } : null; })()`);
  if (!c) throw new Error(`no choice ${name} in the dialog: ${JSON.stringify(await choices(w))}`); if (c.list) { await w.page.locator("[data-t125-hit]").selectOption({ label: c.name }); await w.page.waitForTimeout(250); } else await tap(w.page);
}
/** Apply, the whole funnel, this template, up to Before you switch. */
export async function toSwitch(w: World, name = w.names[6]!) { await openApply(w); await choose(w, ALL_VERSIONS); await choose(w, name); if (!await switching(w)) { await js(w.page, "T125.go()"); await tap(w.page).catch(() => {}); } if (!await until(w.page, () => switching(w), Boolean, 5000)) throw new Error("no Before you switch; the dialog reads: " + await js<string>(w.page, "T125.text(T125.dialog() || document.body)")); }
export const switching = (w: World) => js<boolean>(w.page, "T125.says().some(t => /^before you switch/i.test(t))");
/** The one line stands there once, no word of the server, no second line. */
export async function message(page: Page, line: string, ms = 6000): Promise<string[]> {
  const n = await until(page, () => js<number>(page, `T125.at(${JSON.stringify(line)}).length`), n => n > 0, ms), all = await says(page), out: string[] = [];
  if (n !== 1) out.push(`"${line}" stands ${n} times; the page reads: ${all.filter(t => /sav|try|error|template|engine|window|confirm|reload/i.test(t)).join(" | ").slice(0, 500)}`);
  for (const t of all) if (FOREIGN.test(t)) out.push("words of the server or the program: " + t.slice(0, 160));
  for (const o of Object.values(L)) if (o !== line && all.includes(o)) out.push("a second message: " + o);
  return out;
}
export const clean = (row: string, seen: unknown[]) => expect(seen, `${row}: ${JSON.stringify(seen)}`).toEqual([]);
/** Right as it stands, and red once the fault is put into the loaded page (put in again up to twice: a slow page may draw over it). */
export async function proven(row: string, read: () => Promise<string[]>, what: string, plant: () => Promise<unknown> | unknown) {
  clean(row, await read()); let red: string[] = []; for (let i = 0; i < 3 && !red.length; i++) { await plant(); red = await read(); }
  expect(red.length, `${row}: the check is blind for: ${what}`).toBeGreaterThan(0); noteBreak("State", `${row}: ${what}`, red[0]!.slice(0, 200));
}
export const hide = (page: Page, find: string) => js(page, `(() => { const e = ${find}; if (e) e.style.setProperty("display", "none", "important"); })()`);
export const plantText = (page: Page, t: string) => js(page, `(() => { const p = document.createElement("p"); p.textContent = ${JSON.stringify(t)}; document.body.append(p); })()`);
/** The line, and beside it its break: the same line a second time. */
export const lineProven = (row: string, page: Page, line: string) => proven(row, () => message(page, line), "the line a second time", () => plantText(page, line));
export async function inWorld(width: number, o: Options, run: (w: World, page: Page) => Promise<void>) { const w = await startWorld(width, o); try { await enter(w); await run(w, w.page); } finally { await w.close(); } }

/** One request of these screens: how a person sends it, sends it again, and what the store holds then. */
export interface Action { name: string; first(w: World): Promise<unknown>; again(w: World): Promise<unknown>; done(w: World): boolean; most?(w: World): boolean; /** Its line when nobody knows. */ unsure: string; /** The page can read the list and know. */ knows: boolean; /** Sent twice it makes nothing twice: a lost answer is told and the next press sends it again (S0-0560). */ resend?: true }
export const named = (w: World, name: string) => w.templates().filter(t => t.name === name).length;
/** The template this quote starts with. */
export const quoteDefault = (w: World) => (w.kit.database.prepare("SELECT t.name FROM leadgen_quote_default_template d JOIN leadgen_frame_templates t ON t.id = d.frame_template_id WHERE d.quote_public_id = ?").get(w.quote) as Obj | undefined)?.name;
const inMenu = async (w: World, re: RegExp, name = w.names[6]!) => { await openMenu(w, name); await press(w.page, re, "T125.menu()"); await w.page.waitForTimeout(300); };
const then = async (w: World, re: RegExp) => { if (await isOpen(w) && await js<boolean>(w.page, `T125.press(${re}, T125.dialog()).length > 0`)) await press(w.page, re, "T125.dialog()"); };
export const COPY = /^(Make a |Create )?(copy|duplicate)/i;
export const copy = async (w: World, name?: string) => { await inMenu(w, COPY, name); await then(w, /^(copy|make copy|create|save|duplicate)$/i); };
export const makeDefault = (w: World) => inMenu(w, /default/i);
export const remove = async (w: World, name?: string) => { await inMenu(w, /^Delete/, name); await then(w, /^Delete/); };
export const LIST_ACTIONS: Action[] = [
  { name: "New template", first: async w => { await openNew(w); await typeName(w, "Autumn"); await go(w); }, again: go, done: w => named(w, "Autumn") === 1 && w.templates().length === 8, most: w => w.templates().length <= 8, unsure: L.unsure, knows: true },
  { name: "Rename", first: async w => { await openRename(w); await typeName(w, "Autumn"); await go(w); }, again: go, done: w => named(w, "Autumn") === 1 && named(w, SUMMER) === 0, unsure: L.unsure, knows: true, resend: true },
  { name: "Copy", first: copy, again: async w => { if (await isOpen(w)) await go(w); else await copy(w); }, done: w => w.templates().length === 8, most: w => w.templates().length <= 8, unsure: L.unsure, knows: true },
  { name: "Set as default", first: makeDefault, again: makeDefault, done: w => quoteDefault(w) === SUMMER, unsure: L.unsure, knows: true, resend: true },
  { name: "Delete", first: remove, again: async w => { if (await isOpen(w)) await press(w.page, /^Delete/, "T125.dialog()"); else await remove(w); }, done: w => named(w, SUMMER) === 0, unsure: L.unsure, knows: true },
];
const versions = (w: World) => Number(w.kit.database.prepare("SELECT COUNT(*) AS n FROM leadgen_funnel_variants WHERE funnel_id = (SELECT id FROM leadgen_funnels WHERE public_id = ?)").get(w.funnel).n);
export const applied = (w: World) => w.row().template === w.templates().find(t => t.name === w.names[6])?.id;
export const apply = async (w: World) => { await toSwitch(w); await go(w); };
/** Undo, where it stands after Apply. */
export const undo = async (w: World) => { if (!await until(w.page, () => js<boolean>(w.page, "T125.press(/^Undo/).length > 0").catch(() => false) /* the page opens again */, Boolean, 15000)) throw new Error("no Undo; writes " + JSON.stringify(w.writes.map(x => x.method + " " + x.path)) + "; answer " + JSON.stringify(w.answer, (k, v) => v instanceof RegExp ? String(v) : v) + "; its place " + await js(w.page, `(document.getElementById("lg-tpl-undo")||{}).outerHTML + " | parked " + String(sessionStorage.getItem("lg-tpl-apply-undo")).slice(0, 200) + " | windows " + [...document.querySelectorAll("[role=dialog],.lg-tpl-says")].map(e => e.id + ":" + e.className + ":" + (e.innerText||"").slice(0,80)).join(" ; ")`) + "; the page reads: " + await reads(w.page)); await press(w.page, /^Undo/); };
export const abTest = async (w: World) => { await openAB(w); await choose(w, w.names[6]!); await go(w); };
const again = (first: (w: World) => Promise<unknown>) => async (w: World) => { if (await isOpen(w)) await go(w); else await first(w); };
export const FUNNEL_ACTIONS: Action[] = [
  { name: "Apply", first: apply, again: again(apply), done: applied, unsure: L.applyLost, knows: false },
  { name: "Undo", first: undo, again: undo, done: w => w.row().template === w.templates()[0]!.id, unsure: L.undoLost, knows: false },
  { name: "A/B", first: abTest, again: again(abTest), done: w => versions(w) === 2, most: w => versions(w) <= 2, unsure: L.abLost, knows: false },
];
