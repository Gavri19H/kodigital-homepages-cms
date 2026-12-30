// @ts-nocheck -- the script EYES runs inside the page, and this build has no DOM types.
// T119: the section editor over the committed configuration, the made-up funnel Bay, a gate over the two checks, and a person's eyes on
// "Checks" and the menu behind it. Every word of the page stands at the top; everything is found by role, name, words and place.
import { expect } from "vitest";
import { noteBreak } from "./cms-design";
import { API, EDITOR, editSection, openStage, type Obj, type Page, type Stage } from "./t39-stage";
import { UNCHECKED, identity, levelOf, rowsOf, sectionOf, statusOf, withRows, wordsOf } from "./dyn-t119-reply";
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;

export const WALK = "Walk challenge (CMS build)", W03 = "Walk 03 goals_intro", W38 = "Walk 38 paywall";
export const LINE = {
  crashed: "One check didn't run. Press Check again.", notLoaded: "Checks not loaded. Press Check again.", none: "Nothing to fix here.", noName: "Section name missing. Enter a name.",
  other: "Changed in another window. Copy your change, reload, then save again.", unsure: "Save not confirmed. Try again.", email: "Buyers can't pay. Add an email question before the checkout.",
  waiting: "No visitors yet. Check its screens before it goes live.", gone: "This value is gone. Pick another.", older: "Not saved. Move this funnel to the new engine first.",
};
export const TABS = ["Mapping", "Check", "Design"], BLUE = "#2a5d93", BAD = "Dear {{nobody}}", LONG_WORD = "servererror".repeat(18);

const EYES = `(() => { const M = window.T119 = {}; const undo = [];
  M.seen = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 0.5 && r.height > 0.5; };
  M.q = (s, r = document) => [...r.querySelectorAll(s)].filter(e => M.seen(e) && !e.closest("svg *, option, script, style"));
  M.own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim();
  M.text = e => (e.textContent || "").replace(/\\s+/g, " ").trim();
  M.hex = c => { const m = c.match(/[\\d.]+/g) || []; return m[3] === "0" ? "" : "#" + m.slice(0, 3).map(v => Math.round(+v).toString(16).padStart(2, "0")).join(""); };
  M.box = e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
  M.badge = () => M.q("button, a, [role=button]").filter(e => /^Checks/.test(M.text(e)) && !e.closest("[data-t119=menu]")).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0] || null;
  M.count = () => { const b = M.badge(); if (!b) return null; const t = M.text(b), n = t.match(/\\d+/); return { text: t, n: n ? +n[0] : 0, tick: /[\\u2713\\u2714]/.test(t + getComputedStyle(b, "::after").content) || M.q("svg", b).length > 0 }; };
  M.menu = () => { const old = document.querySelector("[data-t119=menu]"); if (old && M.seen(old)) return old; old?.removeAttribute("data-t119");
    for (const c of M.q("button").filter(b => /^close$/i.test(M.text(b) || b.getAttribute("aria-label") || ""))) for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) {
      const t = M.q("*", p).map(M.own); if (!["Mapping", "Check", "Design"].every(w => t.includes(w))) continue;
      let best = p; for (let x = p; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).boxShadow !== "none" || /fixed|absolute/.test(getComputedStyle(x).position)) { best = x; break; }
      best.setAttribute("data-t119", "menu"); return best; } return null; };
  M.rows = () => { const m = M.menu(); if (!m) return []; const L = [];
    for (const e of M.q("*", m)) { const t = M.own(e); if (!t) continue; const r = e.getBoundingClientRect(), y = r.top + r.height / 2; let g = L.find(g => Math.abs(g.y - y) <= 6); if (!g) L.push(g = { y, E: [] }); g.E.push([e, t, r.left]); }
    L.sort((a, b) => a.y - b.y);
    M.last = L.map(g => { g.E.sort((a, b) => a[2] - b[2]); const F = g.E.filter(x => /^Fix\\b/.test(x[1])), W = g.E.filter(x => !/^Fix\\b/.test(x[1]) && /[\\p{L}\\p{N}]{2}|\\d/u.test(x[1])), S = [...W].sort((a, b) => b[1].length - a[1].length)[0]?.[0] || g.E[0][0];
      const words = W.map(x => x[1]).join(" ").replace(/\\s+/g, " ").trim() || g.E[0][1], raw = g.E.map(x => x[1]).join(" "), fe = F[0] && (F[0][0].closest("a, button") || F[0][0]);
      let title = ""; for (let p = S; p && p !== m && !title; p = p.parentElement) title = p.getAttribute("title") || "";
      const R = { words, raw, title, fix: F.length, to: fe ? decodeURIComponent([...fe.attributes].filter(a => !/^(class|style)$/.test(a.name)).map(a => a.name + "=" + a.value).join(" ")) : "", kind: "line", name: "", n: 0 };
      const own = g.E.map(x => x[1]); let k;
      if (own.includes("Mapping")) R.kind = "tabs"; else if (/^this screen$/i.test(words.replace(/ ?Check again$/, "")) || own.includes("Check again")) R.kind = "head";
      else if (!F.length && (k = words.match(/^(.+?)\\W+(\\d+) ids? not checked$/))) Object.assign(R, { kind: "group", name: k[1], n: +k[2] });
      else if (!F.length && (k = words.match(/^(.+?)\\s*[\\u00b7(]?\\s*(\\d+)\\)?$/))) Object.assign(R, { kind: "fold", name: k[1].trim(), n: +k[2] });
      R.S = S; R.F = fe; return R; });
    return M.last; };
  M.plain = () => M.rows().map(({ S, F, ...r }) => r);
  /** The whole bar of a row: the widest thing around its words that holds no other row. */
  M.bar = r => { let e = r.S; const m = M.menu(), others = M.last.filter(x => x !== r).map(x => x.S); while (e.parentElement !== m && !others.some(o => e.parentElement.contains(o))) e = e.parentElement; return e; };
  /** The element that gives a row its inside space. */
  M.inner = r => { const b = M.bar(r); let e = r.S; while (e !== b && getComputedStyle(e).paddingLeft === "0px") e = e.parentElement; return e; };
  M.hide = f => M.rows().filter(f).map(M.bar).forEach(e => M.set(e, "display", "none"));
  M.press = (kind, name, under) => { document.querySelectorAll("[data-t119-press]").forEach(e => e.removeAttribute("data-t119-press")); const R = M.rows(), from = under ? R.findIndex(r => r.kind === "fold" && r.name === under) + 1 : 0, r = R.slice(from).find(r => r.kind === kind && r.name === name); if (!r) return false; r.S.setAttribute("data-t119-press", ""); return true; };
  M.word = (t, root = M.menu()) => root && M.q("*", root).find(e => M.own(e) === t) || null;
  M.says = () => M.q("body *").filter(e => !e.closest("[data-t119=menu], iframe")).map(M.own).filter(Boolean);
  /** Planted faults: inline and important, all taken back by M.back(). */
  M.set = (e, p, v) => { const was = [e.style.getPropertyValue(p), e.style.getPropertyPriority(p)]; e.style.setProperty("transition", "none", "important"); e.style.setProperty(p, v, "important"); undo.push(() => e.style.setProperty(p, ...was)); };
  M.say = (e, t) => { const N = [...e.childNodes].filter(n => n.nodeType === 3), was = N.map(n => n.data); if (!N.length) { const n = e.appendChild(document.createTextNode(t)); undo.push(() => n.remove()); return; } N.forEach((n, i) => { n.data = i ? "" : t; }); undo.push(() => N.forEach((n, i) => { n.data = was[i]; })); };
  M.twin = e => { const c = e.cloneNode(true); c.removeAttribute("data-t119"); e.after(c); undo.push(() => c.remove()); };
  M.add = (root, css, t) => { const d = document.createElement("div"); d.style.cssText = css; d.textContent = t; root.append(d); undo.push(() => d.remove()); };
  M.back = () => { while (undo.length) undo.pop()(); };
})()`;
const CUT = `(() => { const real = window.fetch; window.fetch = async (...a) => {
  // Reset at dispatch. Each reply records its own rows just before saveFetch gets it, even if an older reply arrives late.
  const own = String(a[0]).includes("/check-save") ? (window.__t119Own = {}) : null;
  const r = await real(...a);
  if (own) own.before = window.__studio?.checks?.rows;
  if (r.headers.get("x-t119") !== "cut") return r; const t = await r.text();
  return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(t.slice(0, t.length / 2))); setTimeout(() => c.error(new TypeError("network error")), 60); } }), { status: 200, headers: r.headers }); }; })()`;

export type Which = "own" | "funnel";
export type How = "500" | "404" | "cut" | "none" | "page" | null;
export interface Row { words: string; raw: string; title: string; fix: number; to: string; kind: "tabs" | "head" | "group" | "fold" | "line"; name: string; n: number }
export interface World {
  s: Stage; page: Page; width: number; sections: Obj; bay?: Obj;
  asked: { which: Which; n: number; done: boolean; json?: Obj }[];
  /** Changes a real reply before the page gets it; `n` counts from 1 for each check since the page was opened. */
  change: ((which: Which, json: Obj, n: number) => Obj) | null;
  fail: ((which: Which, n: number) => How) | null; hold: ((which: Which, n: number) => boolean) | null; held: { which: Which; n: number; go(): void }[];
  /** How many requests of each check are in the server now: for a store that fails only inside one of them. */ inside: Record<Which, number>;
  save: ((path: string) => "500" | "lost" | null) | null;
  /** The newest answer of the state "late answer". */ last?: number;
  open(name: string, wait?: boolean): Promise<void>; close(): Promise<void>;
}
export const js = <T = any>(page: Page, code: string): Promise<T> => page.evaluate(`{ if (!window.T119) ${EYES}; } ${code}`) as Promise<T>;
export const j = (x: unknown) => JSON.stringify(x);

export async function startWorld(width: number, o: { bay?: boolean; clean?: boolean; older?: boolean; live?: boolean } = {}): Promise<World> {
  const s = await openStage({ seedOffers: true, runtimeAssets: true }), sections: Obj = {};
  const walk = s.db.prepare("SELECT public_id FROM leadgen_quotes WHERE quote_name = ?").get(WALK).public_id;
  for (const r of s.db.prepare("SELECT public_id, section_name FROM leadgen_sections WHERE section_name LIKE 'Walk %'").all()) sections[r.section_name] = [r.public_id, walk];
  const w = { s, width, sections, asked: [], change: null, fail: null, hold: null, held: [], save: null, inside: { own: 0, funnel: 0 } } as unknown as World;
  if (o.bay || o.clean || o.older) {
    const make = (name: string, words: string) => s.section(name, [{ type: "QuestionHeadline", question_id: `h_${name.toLowerCase()}`, bind: "section_headline" }, { type: "TextBlock", question_id: `t_${name.toLowerCase()}`, props: { role: "body", text: words } }, { type: "ContinueButton", question_id: `go_${name.toLowerCase()}`, props: { label: "Continue" } }], { vertical: "life" });
    const words = o.clean ? "Dear friend" : BAD, welcome = await make("Welcome", "Good to see you"), one = await make("One", words), two = await make("Two", words);
    const q = await s.send("POST", "/quotes", { quote_name: "Bay", funnel_name: "Bay", activity: "quote_funnel", verticals: ["life"], status: "active" }), id = String(q.public_id), f = q.funnels[0], variant = String(f.variants[0].public_id);
    await s.send("PUT", `/quotes/${id}/shared-page`, { slots: [{ kind: "fixed", section_id: welcome }] }); await s.pages(variant, [one, two]);
    if (o.older) s.db.prepare("UPDATE leadgen_funnels SET theme_json = NULLIF(json_remove(theme_json, '$.engine'), '{}') WHERE public_id = ?").run(f.public_id);
    else { const { token } = await s.send("GET", `/dyn/looks-move/${f.public_id}/compare`); await s.send("POST", `/dyn/looks-move/${f.public_id}`, { token }); }
    s.site("bay", "bay.test"); if (o.live) s.link("bay", id, "bay", true);
    w.bay = { id, funnel: String(f.public_id), variant, one, two, welcome }; Object.assign(sections, { Welcome: [welcome, id], One: [one, id], Two: [two, id] });
  }
  const page = w.page = await s.open(width, width < 800 ? 844 : 900) as Page;
  await page.context().addInitScript(CUT);
  await page.context().route(u => u.origin === EDITOR && /^\/api\/admin\//.test(u.pathname), async route => {
    const r = route.request(), url = new URL(r.url()), path = url.pathname + url.search, method = r.method();
    const which: Which | null = /scope=quotes/.test(path) ? "funnel" : /check-save/.test(path) ? "own" : null;
    if (!which) { const how = method === "PATCH" || method === "PUT" ? w.save?.(path) : null; if (!how) return route.fallback();
      if (how === "500") return route.fulfill({ status: 500, contentType: "application/json", body: '{"ok":false,"error":"Update failed"}' });
      await s.ask(path, { method, headers: r.headers(), body: r.postData() }); return route.abort("connectionreset"); }
    const one = { which, n: w.asked.filter(a => a.which === which).length + 1, done: false, json: undefined as Obj | undefined }; w.asked.push(one);
    const how = w.fail?.(which, one.n) ?? null;
    if (how === "none") { await new Promise<void>(go => w.held.push({ which, n: one.n, go })); return route.abort().catch(() => {}); }
    if (how === "500" || how === "404") { one.done = true; return route.fulfill({ status: +how, contentType: "application/json", body: j({ ok: false, error: LONG_WORD, message: LONG_WORD }) }); }
    if (how === "page") { one.done = true; return route.fulfill({ status: 200, contentType: "text/html", body: `<p>${LONG_WORD}</p>` }); }
    w.inside[which]++; const res = await s.ask(path, { method, headers: r.headers(), body: r.postData() }).finally(() => { w.inside[which]--; }); let text = await res.text(), status = res.status;
    if (res.status < 500 && /json/.test(res.headers.get("content-type") ?? "")) { let json = JSON.parse(text); json = w.change?.(which, json, one.n) ?? json; one.json = json; text = j(json); status = statusOf(json, res.status); }
    if (w.hold?.(which, one.n)) await new Promise<void>(go => w.held.push({ which, n: one.n, go }));
    const headers = Object.fromEntries(res.headers); delete headers["content-length"]; if (how === "cut") headers["x-t119"] = "cut";
    await route.fulfill({ status, headers, body: text }).catch(() => {}); one.done = true;
  });
  w.open = async (name, wait = true) => { w.asked.length = 0; await page.goto(editSection(...sections[name] as [string, string]), { waitUntil: "domcontentloaded" }); if (wait) await answered(w); };
  w.close = async () => { for (const h of w.held) h.go(); await s.close(); };
  return w;
}
// A failure masks the other pending check in state(). renderIssues replaces rows even on failure,
// and refresh sets wait to Checking… before sending the funnel request, including on Check again.
type CheckStatus = { state: string; own: boolean; funnel: boolean };
const CHECK_STATUS = `(() => {
  const c = window.__studio?.checks;
  if (!c?.state) return null;
  const before = window.__t119Own?.before;
  return { state: c.state(), own: !!before && c.rows !== before, funnel: c.wait !== "Checking…" };
})()`;

/** Both checks have answered (the n-th time), either order. A missing initial request throws.
 *  One that "Check again" doesn't ask is a finding, and the row goes on with what came. */
export async function answered(w: World, n = 1, which: Which[] = ["own", "funnel"], ready?: () => Promise<string[]>): Promise<void> {
  const deadline = Date.now() + (n > 1 ? 12_000 : 30_000);
  const done = (x: Which): boolean => w.asked.some(a => a.which === x && a.n >= n && a.done);
  const applied = (seen: CheckStatus): boolean => {
    if (!which.every(x => seen[x])) return false;
    if (seen.state === "" || seen.state === LINE.notLoaded) return true;
    // Only one result is observable if the other request is held or absent. A retry can redraw both.
    if (seen.state !== "Checking…" || which.length !== 1) return false;
    const other: Which = which[0] === "own" ? "funnel" : "own";
    return !w.asked.some(a => a.which === other && a.n >= n) || w.held.some(h => h.which === other && h.n >= n);
  };
  while (Date.now() < deadline) {
    let noStudio = false;
    if (which.every(done)) {
      if (ready) break;
      // Never reuse a state sampled before this round's routes finished.
      const seen = await w.page.evaluate(CHECK_STATUS) as CheckStatus | null;
      if (seen && applied(seen)) break;
      noStudio = seen === null;
    }
    const left = deadline - Date.now();
    if (left <= 0) break;
    await w.page.waitForTimeout(Math.min(noStudio ? 350 : 100, left));
    if (noStudio) break;
  }
  const silent = which.filter(x => !done(x)), what = `the checks answer ${n} times: ${j(w.asked.map(a => [a.which, a.n, a.done]))}`;
  if (silent.length && n < 2) throw new Error(what); expect.soft(silent, what).toEqual([]);
  if (ready) await expect.poll(ready, { timeout: 30_000 }).toEqual([]);
}
export const badge = (w: World) => js<{ text: string; n: number; tick: boolean } | null>(w.page, "T119.count()");
export const rows = (w: World) => js<Row[]>(w.page, "T119.plain()");
export const says = (w: World) => js<string[]>(w.page, "T119.says()");
export async function openMenu(w: World): Promise<void> {
  for (let i = 0; i < 20; i++) { if (await js(w.page, "!!T119.menu()")) return void await w.page.waitForTimeout(150); if (await js(w.page, `(() => { const b = T119.badge(); b?.setAttribute("data-t119-badge", ""); return !!b; })()`)) await w.page.locator("[data-t119-badge]").first().click(); await w.page.waitForTimeout(300); }
  throw new Error("Checks opens no menu: " + (await says(w)).join(" | ").slice(0, 500));
}
/** Presses a word of the menu: Close, Check again, a tab. */
export async function word(w: World, t: string) { if (!await js(w.page, `(() => { document.querySelectorAll("[data-t119-press]").forEach(e => e.removeAttribute("data-t119-press")); const e = T119.word(${j(t)}); e?.setAttribute("data-t119-press", ""); return !!e; })()`)) throw new Error(`${t} doesn't stand in the menu: ${j(await rows(w)).slice(0, 600)}`); await w.page.locator("[data-t119-press]").click(); await w.page.waitForTimeout(150); }
/** Opens a fold or an offer's line; false when none stands there (that is a finding, not a set-up). */
export async function unfoldRow(w: World, kind: "fold" | "group", name: string, under = ""): Promise<boolean> { if (!await js(w.page, `T119.press("${kind}", ${j(name)}, ${j(under)})`)) return false; await w.page.locator("[data-t119-press]").click(); await w.page.waitForTimeout(250); return true; }
/** What stands above the first fold, and what stands in a fold (until the next one). */
export const above = (R: Row[]) => { const L = R.filter(r => r.kind !== "tabs" && r.kind !== "head"), i = L.findIndex(r => r.kind === "fold"); return i < 0 ? L : L.slice(0, i); };
export const inside = (R: Row[], name: string) => { const i = R.findIndex(r => r.kind === "fold" && r.name === name); if (i < 0) return []; const L = R.slice(i + 1), k = L.findIndex(r => r.kind === "fold"); return k < 0 ? L : L.slice(0, k); };
/** The number of lines a list of findings must give: equal ones once, unchecked ids one line per offer. */
export const same = (r: Obj) => j(identity(r));
export const distinct = (L: Obj[]) => [...new Map(L.map(r => [same(r), r])).values()];
export function lines(L: Obj[]): { words: string[]; offers: Record<string, number> } {
  const offers: Record<string, number> = {}, words: string[] = [];
  for (const r of distinct(L)) { const o = UNCHECKED.exec(wordsOf(r))?.[1]; if (o) offers[o] = (offers[o] ?? 0) + 1; else words.push(wordsOf(r)); }
  return { words, offers };
}
export const reply = (w: World, which: Which): Obj[] => rowsOf([...w.asked].reverse().find(a => a.which === which && a.json)?.json ?? {});
export const stops = (r: Obj) => /block|error/i.test(levelOf(r));
export const only = (o: { own?: Obj[]; funnel?: Obj[] }) => (which: Which, json: Obj) => withRows(json, o[which] ?? []);
export { levelOf, rowsOf, sectionOf, withRows, wordsOf, API, EDITOR, type Obj, type Page };

/** One promise and its break: right now nothing is wrong, and with the fault planted the same reading is red (written into BROKEN.md). */
export async function promise(w: World, row: string, what: string, read: () => Promise<string[]>, fault: string, plant: string | (() => Promise<unknown>), back?: () => Promise<unknown>) {
  const bad = await read(); expect.soft(bad, `${row}: ${what}: ${j(bad).slice(0, 2500)}`).toEqual([]); if (bad.length) return;
  if (typeof plant === "string") await js(w.page, plant); else await plant();
  let red = (await read())[0];
  // The page may draw the place anew between planting and reading (a slow machine): plant again. A blind check misses it each time.
  for (let i = 0; !red && typeof plant === "string" && i < 2; i++) { await js(w.page, "T119.back()"); await w.page.waitForTimeout(700); await js(w.page, plant); red = (await read())[0]; }
  if (red) noteBreak(row, `${w.width}: ${fault}`, red); expect.soft(red ?? `NOT NOTICED: ${fault}`, `${row}: the break of "${what}"`).not.toMatch(/^NOT NOTICED/);
  if (typeof plant === "string") await js(w.page, "T119.back()"); await back?.();
}
export const differs = (what: string, got: unknown, want: unknown): string[] => j(got) === j(want) ? [] : [`${what}: ${j(got)} instead of ${j(want)}`];
/** The button says exactly this. */
export const badgeIs = (w: World, want: string) => async () => { const b = await badge(w); const t = !b ? "no button" : b.tick ? "tick" : b.text; return differs("Checks", t, want); };
/** A sentence stands exactly n times: in the menu, or elsewhere on the page. */
export const standsIn = (w: World, t: string, n = 1) => async () => differs(`"${t}" in the menu`, (await rows(w)).filter(r => r.words === t || r.words.startsWith(t + " ")).length, n);
export const standsOut = (w: World, t: string, n = 1) => async () => { const all = await says(w); return differs(`"${t}" outside the menu`, all.filter(x => x.includes(t)).length, n).map(x => `${x}; there stands: ${j(all.filter(y => /[a-z]{3}.* .*\.$|error|failed|conflict|saved/i.test(y))).slice(0, 700)}`); };
/** No word of the server or the browser. */
export const noForeign = (w: World) => async () => { const all = [...await says(w), ...(await rows(w)).map(r => r.words)].join(" | "), m = all.match(/servererror|Update failed|Failed to fetch|network error|Unexpected (token|end)|JSON|TypeError|\[object/); return m ? [`foreign words: ${m[0]}`] : []; };
/** Picks a part by its row in Layers, by script: at 390 Layers stands elsewhere, and Layers isn't what is asked. */
export async function pick(w: World, id: string): Promise<void> {
  for (let i = 0; i < 25; i++) { await w.page.evaluate(`document.querySelector('[data-outline-qid="${id}"] [data-outline-row]')?.click()`); await w.page.waitForTimeout(120);
    if (await w.page.evaluate(`!!document.querySelector('[data-outline-qid="${id}"]') && [...document.querySelectorAll("[data-insp-entry]")].some(e => e.checkVisibility())`)) return; }
  throw new Error(`the part ${id} can't be picked`);
}
