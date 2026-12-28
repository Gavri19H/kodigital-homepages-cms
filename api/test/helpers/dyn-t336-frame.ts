// @ts-nocheck -- INK runs inside the page, and this build has no DOM types.
// T336.4: the colours of the page frame and of the theme, from the list to the visitor's page. The world and the walk are T127's.
import type { Page } from "playwright";
import { readFileSync } from "node:fs";
import { loadFixture } from "./dyn-look-p05-fixture-load";
import { clean, control, enter, go, js, openFolds, openLayout, put, save, says, scan, startWorld, stored, until, visitor, type World } from "./dyn-t127-page";

export const say = (screen: string, name: string, what: string) => console.log(`T336 | ${screen} | ${name} | ${what}`);
export const OWN = "#12ab34";
/** Everything painted, as numbers: fills, borders, words, rings, gradients, SVG, ::before and ::after, also inside a shadow or a frame. */
const INK = String.raw`window.T336 = (() => {
  const hex = n => "#" + n.map(x => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
  const cols = t => { const out = []; for (const m of (t || "").matchAll(/rgba?\(([^)]+)\)|color\(srgb ([^)]+)\)/g)) { const n = (m[1] || m[2]).split(/[ ,\/]+/).filter(Boolean).map(Number), k = m[2] ? 255 : 1; if (n.length > 3 && n[3] < 0.02) continue; out.push(hex(n.slice(0, 3).map(x => x * k))); } return out; };
  const all = root => { const out = []; for (const e of root.querySelectorAll("*")) { out.push(e); if (e.shadowRoot) out.push(...all(e.shadowRoot)); if (e.localName === "iframe") { try { if (e.contentDocument) out.push(...all(e.contentDocument)); } catch {} } } return out.filter(e => !/^(script|style|option|noscript|template|title|meta|link)$/.test(e.localName)); };
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return (r.width > 0 || r.height > 0) && s.visibility !== "hidden" && s.display !== "none"; };
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim();
  const up = e => e.parentElement || (e.getRootNode().host ?? e.ownerDocument.defaultView?.frameElement ?? null);
  const ink = e => { const out = {}; for (const at of ["", "::before", "::after"]) { const s = getComputedStyle(e, at || null); if (at && (s.content === "none" || s.content === "normal")) continue; const add = (k, t) => cols(t).forEach((c, i) => { out[at + k + (i || "")] = c; });
      add("fill", s.backgroundColor); add("picture", s.backgroundImage); add("shadow", s.boxShadow); if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth)) add("outline", s.outlineColor);
      for (const d of ["Top", "Right", "Bottom", "Left"]) if (parseFloat(s["border" + d + "Width"]) && s["border" + d + "Style"] !== "none") add("border" + d, s["border" + d + "Color"]);
      if (at ? /[^"\s]/.test(s.content) : own(e) || e.matches("input, textarea, select")) add("words", s.color);
      if (!at && e.closest("svg") && e.localName !== "svg") for (const k of ["fill", "stroke"]) { if (k === "stroke" && !parseFloat(s.strokeWidth)) continue; const u = /url\(["']?#([^"')]+)/.exec(s[k]); if (u) { const g = e.getRootNode().getElementById?.(u[1]); for (const [i, x] of [...(g ? g.querySelectorAll("stop") : [])].entries()) add("svg-" + k + "-stop" + i, getComputedStyle(x).stopColor); } else add("svg-" + k, s[k]); } }
    return out; };
  const flat = (els, only) => { const out = {}; els.forEach((e, i) => { for (const [k, v] of Object.entries(ink(e))) if (!only || only.test(k)) out[i + " " + e.localName + " " + k] = v; }); return out; };
  const holds = (e, w) => own(e).includes(w);
  const drawing = canvas => canvas ? all(window.T125.middle() || document.body) : all(document.body);
  /** What is asked: the ground behind the words, the words, the box round them, the art beside them, a part, a focused field, a crossed price. */
  const thing = (t, canvas) => { const A = drawing(canvas), first = t.words && A.find(e => holds(e, t.words) && seen(e)); if (t.words && !first) return null;
    if (t.kind === "words") return flat([first], /^words/);
    if (t.kind === "ground") { const r = [], stop = canvas && window.T125.middle(); for (let e = first; e && e !== stop; e = up(e)) r.push(e); return flat(r, /^(::before|::after)?(fill|picture)/); }
    if (t.kind === "box") { const re = t.border ? /^border/ : /^(fill|picture)/; for (let e = first; e; e = up(e)) { const f = flat([e], re); if (Object.keys(f).length) return f; } return {}; }
    if (t.kind === "art") { let e = first; for (; e; e = up(e)) { const n = all(e).filter(x => seen(x) && !own(x) && !x.closest("button")); const f = flat(n.filter(x => !n.some(y => y !== x && x.contains(y) && !x.closest("svg")) || x.closest("svg"))); if (Object.keys(f).length >= 2) return f; } return {}; }
    const part = A.find(e => e.getAttribute("data-question-id") === t.part || e.getAttribute("data-lg-dyn-id") === t.part); if (!part) return null; const P = [part, ...all(part)].filter(seen);
    if (t.kind === "part") return flat(P);
    if (t.kind === "field") { const f = P.find(e => e.matches("input:not([type=hidden]), textarea")); if (!f) return null; const r = []; for (let e = f; e && e !== part; e = up(e)) r.push(e); return flat(r, /border|outline|shadow/); }
    if (t.kind === "crossed") return flat(P.filter(e => own(e) && (() => { for (let x = e; x && x !== part; x = up(x)) if (/line-through/.test(getComputedStyle(x).textDecorationLine)) return true; return false; })()), /^words/);
    return null; };
  /** The control's own-colour door: the ⋯ that stands beside this list. */
  const door = () => { let e = document.querySelector("[data-t125-hit]"); for (let i = 0; e && i < 4; i++, e = e.parentElement) { if (e.querySelectorAll("select").length > 1) return null; const d = [...e.querySelectorAll("summary, button")].find(b => /^(⋯|…|\.\.\.)$/.test(b.textContent.trim()) || b.closest("[data-insp-own]")); if (d) { d.setAttribute("data-t336", "door"); return true; } } return null; };
  return { thing, door, seen, all, own };
})();`;

export interface Thing { kind: "words" | "ground" | "box" | "art" | "part" | "field" | "crossed"; words?: string; border?: boolean; part?: string }
type Inks = Record<string, string> | null;
const eye = async (p: Page, t: Thing, canvas: boolean) => { if (!await js<boolean>(p, "!!window.T336")) await js(p, INK); return js<Inks>(p, `T336.thing(${JSON.stringify(t)}, ${canvas})`); };
const vals = (i: Inks) => [...new Set(Object.values(i ?? {}))];
const short = (i: Inks) => i ? vals(i).join(" ") || "no colour" : "NOT THERE";

/** A world of T127 with a thing prepared before the page opens. */
export async function open(prepare?: (w: World) => Promise<void>, o = {}) { const w = await startWorld(1280, o); try { await prepare?.(w); await enter(w); return w; } catch (e) { await w.close(); throw e; } }
export const frameOf = (w: World, more: object) => w.kit.send("PUT", `/funnels/${w.funnel}/frame`, { frame_config_json: { ...w.row().frame, ...more } });
/** The all-parts sample's parts, still and without motion, on Welcome. */
export async function parts(w: World, entries: string[], change: (entry: string, c: any) => any[] = (_, c) => [c]) {
  const sample = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")); sample.settings = {}; sample.screens = sample.screens.filter(x => entries.includes(x.entry)); for (const x of sample.screens) x.placed = false;
  const ids = await loadFixture(async (method, path, body) => { try { return { status: 200, text: JSON.stringify(await w.kit.send(method, path, body)) }; } catch (e) { return { status: 400, text: String(e) }; } }, sample, () => {});
  const put: any[] = []; for (const e of entries) { const s = await w.kit.send("GET", "/sections/" + ids.sections[e]), j = (s.section ?? s).content_json, c = (typeof j === "string" ? JSON.parse(j) : j).components[1]; for (const k of ["motion", "pull_up", "limit", "answer_motion", "spacing"]) delete c.props?.dyn?.[k]; put.push(...change(e, c)); }
  await w.kit.send("PATCH", "/sections/" + w.ids.Welcome, { content_json: { components: [{ type: "QuestionHeadline", question_id: "t_welcome", bind: "section_headline" }, ...put, { type: "ContinueButton", question_id: "go_welcome", props: { label: "Continue" } }] } });
}
/** A rule that sends the visitor of the last screen to Oak, over the redirect's own words. */
export const RD = { badge_text: "Oak badge", headline: "Oak headline", message: "Oak message" };
export async function redirect(w: World) {
  const s = w.kit.send, id = w.kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(w.quote).id;
  const oak = await s("POST", "/offers", { offer_name: "Oak", provider: "Oak", activity: "quote_funnel", vertical: "life", status: "active", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["main"], cap_enabled: false, calls_provider_api: false, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD" });
  await s("PATCH", "/offers/" + oak.id, { banner_url_template: "https://oak.example/go", static_brand_name: "Oak", static_headline: "Oak" });
  const placement = (await s("GET", "/offers/" + oak.id)).placements[0].id, auction = await s("POST", "/auctions", { auction_name: "Frame", quote_id: id, auction_type: "static", status: "active" });
  await s("PUT", "/auctions/" + auction.id + "/offers", { offers: [{ offer_placement_id: placement, static_order: 1, enabled: true }] }); await s("PUT", "/variants/" + w.variant, { auction_id: auction.id });
  await s("POST", `/variants/${w.variant}/rules`, { rule_name: "Oak", rule_type: "redirect_direct_offer", status: "active", priority: 1, conditions_json: { groups: [] }, target_offer_id: oak.id, redirect_pct: 100, redirect_show_seconds: 10, redirect_display: "banner" });
  await frameOf(w, { redirect: { ...w.row().frame?.redirect, ...RD } });
}
/** The visitor meets it: his page, or the redirect after the last Continue. */
export async function meet(w: World, width: number, t: Thing): Promise<Inks> {
  const far = !!t.words && Object.values(RD).includes(t.words), v = await visitor(w, width, far ? "Details" : "Welcome"); try {
    const p = v.page; if (far) await p.getByText("Continue", { exact: true }).last().click(); if (t.kind === "field") { await p.locator(`[data-question-id="${t.part}"], [data-lg-dyn-id="${t.part}"]`).locator("input:visible, textarea:visible").first().click(); await p.waitForTimeout(400); }
    const got = await until(p, () => eye(p, t, false), Boolean, 7000); await p.waitForTimeout(400); const now = await eye(p, t, false) ?? got; if (!now) say("find", "the visitor sees", (await js<string[]>(p, "T125.drawn(document)")).join(" / ").slice(0, 260)); return now;
  } finally { await v.page.close(); }
}
/** The canvas, Phone and Desktop. */
async function drawn(w: World, t: Thing, ok: (i: Inks) => boolean): Promise<Record<string, Inks>> {
  const out: Record<string, Inks> = {}, { page } = w; for (const mode of ["Desktop", "Phone"]) { const there = await js<boolean>(page, `!!T125.press(/^${mode}$/)[0]`); if (there) { await js(page, `T125.press(/^${mode}$/)[0].click()`); await page.waitForTimeout(350); } out[there ? mode : mode + " (no such button)"] = await until(page, () => eye(page, t, true).catch(() => null), ok, 6000); } return out;
}
/** The theme's own colours by name, as Settings shows them. */
async function palette(w: World): Promise<Record<string, string>> { await go(w, "Settings Colours"); await openFolds(w.page); const out: Record<string, string> = {}; for (const c of await scan(w.page)) if (/^#[0-9a-f]{6}$/i.test(c.value)) out[c.name.toLowerCase().replace(/^brand primary$/, "brand").replace(/^(second brand|brand second)$/, "brand secondary")] ??= c.value.toLowerCase(); return out; }
export interface Walk { screen: string; name: string; place: string; control: RegExp; thing: Thing; /** Settings has no canvas: Layout shows it. */ layout?: boolean; /** Another thing with a colour of its own: it stays. */ keeps?: Thing; more?: Thing[]; before?: (w: World) => Promise<void>; noCanvas?: boolean }
/** Off the list and back: box, canvas, Save, store, visitor. Everything wrong is collected and said at the end. */
export async function colourWalk(w: World, k: Walk) {
  const wrong: string[] = [], { page } = w, no = (x: string) => wrong.push(x), at = async () => { if (!await go(w, k.place)) no(`${k.place} isn't there`); await k.before?.(w); return control(page, k.control, /colour/); };
  const things = [k.thing, ...k.more ?? []], label = (t: Thing) => t.part ?? t.words ?? t.kind;
  const surfaces = async (ok: (i: Inks) => boolean) => { const o: Record<string, Inks> = {}; if (!k.noCanvas) { if (k.layout) await openLayout(w); for (const t of things) for (const [m, i] of Object.entries(await drawn(w, t, ok))) o[`canvas ${m} ${label(t)}`] = i; } return o; };
  const visits = async () => { const o: Record<string, Inks> = {}; for (const t of things) for (const x of [390, 1280]) o[`visitor ${x} ${label(t)}`] = await meet(w, x, t); return o; };
  const kept = async () => k.keeps ? JSON.stringify(vals(await meet(w, 390, k.keeps)).sort()) : "";
  try {
    const colours = await palette(w), first = await at(), from = first.opts[first.on]!, store0 = stored(w), c0 = await surfaces(Boolean), v0 = await visits(), keep0 = await kept(), all0 = { ...c0, ...v0 };
    say(k.screen, k.name, `before: box "${from}"; ${Object.entries(all0).map(([a, i]) => a + " " + short(i)).join("; ")}`.slice(0, 400)); for (const [a, i] of Object.entries(all0)) if (!i || !vals(i).length) no(`before: ${a} ${short(i)}`);
    const used = Object.values(all0).flatMap(vals), option = first.opts.find(o => /^(success|error|accent|brand secondary|second brand)$/i.test(o) && o !== from && colours[o.toLowerCase().replace("second brand", "brand secondary")] && !used.includes(colours[o.toLowerCase().replace("second brand", "brand secondary")]!));
    if (!option) { no(`no free theme colour; Settings › Colours says ${JSON.stringify(colours).slice(0, 200)}`); return; }
    const step = async (what: string, want: string, act: (sig: any) => Promise<unknown>, reads: RegExp) => {
      await enter(w); let c = await at(); await act(c); await page.waitForTimeout(300); c = await control(page, k.control, /colour/); const box = `${c.opts[c.on]} ${c.value}`; if (!reads.test(box)) no(`panel, ${what}: the box says ${box}`);
      const has = (i: Inks) => vals(i).includes(want); for (const [a, i] of Object.entries(await surfaces(has))) if (!has(i)) no(`${what} ${want}: ${a} draws ${short(i)}`); if (k.layout) await at();
      const said = w.answers.length; await save(w); const st = w.answers.slice(said).map(a => a.status); if (!st.length || st.some(s => s !== 200)) no(`${what}: Save answered ${st.join(",") || "nothing"}`);
      const now = stored(w), keys = [...new Set([...Object.keys(now), ...Object.keys(store0)])].filter(x => now[x] !== store0[x]); if (keys.length !== 1) no(`store, ${what}: ${keys.map(x => x + "=" + now[x]).join(", ") || "nothing new"}`.slice(0, 200)); else say(k.screen, k.name, `stored ${keys[0]}=${now[keys[0]!]}`);
      for (const [a, i] of Object.entries(await visits())) if (!has(i)) no(`${what} ${want}: ${a} draws ${short(i)}`); if (await kept() !== keep0) no(`${what}: a part with a colour of its own changed: ${keep0} to ${await kept()}`);
      await enter(w); c = await at(); if (!reads.test(`${c.opts[c.on]} ${c.value}`)) no(`panel, ${what}, reload: the box says ${c.opts[c.on]} ${c.value}`); for (const [a, i] of Object.entries(await surfaces(has))) if (!has(i)) no(`${what} ${want}, reload: ${a} draws ${short(i)}`);
    };
    await step(option, colours[option.toLowerCase().replace("second brand", "brand secondary")]!, c => put(w, c, c.opts.indexOf(option)), new RegExp("^" + option, "i"));
    await enter(w); const c1 = await at(); await js(page, INK); const door = await js<boolean>(page, `(T127.scan(), T127.at(${JSON.stringify(c1.sig)}), T336.door())`);
    if (door) await step("own colour", OWN, async c => {
      await js(page, `(T127.scan(), T127.at(${JSON.stringify(c.sig)}), window.T336 || 0)`); if (!await js(page, "!!window.T336")) await js(page, INK); await js(page, "T336.door()"); await page.locator("[data-t336=door]").click(); await page.waitForTimeout(250);
      if (!await page.locator("input[type=color]:visible").count()) await page.getByText(/^Off theme/).filter({ visible: true }).first().click({ timeout: 3000 }); await page.waitForTimeout(250);
      await page.locator("input[type=color]:visible").first().fill(OWN, { timeout: 3000 }); await page.waitForTimeout(250);
    }, /12ab34/i); else say(k.screen, k.name, "the list offers no colour of one's own");
    await enter(w); const c2 = await at(), home = c2.opts.findIndex(o => o === from || /^theme/i.test(from) && /^theme/i.test(o)); if (home < 0) no(`back: the list has no ${from}`); else { await put(w, c2, home); await page.waitForTimeout(300); await save(w); }
    await enter(w); const c3 = await at(); if (c3.opts[c3.on] !== from) no(`back: the box says ${c3.opts[c3.on]}, before ${from}`); const end = stored(w), left = [...new Set([...Object.keys(end), ...Object.keys(store0)])].filter(x => end[x] !== store0[x]); if (left.length) no(`back: left in the store ${left.map(x => x + "=" + end[x]).join(", ").slice(0, 160)}`);
    for (const [a, i] of Object.entries({ ...await surfaces(Boolean), ...await visits() })) if (JSON.stringify(vals(i).sort()) !== JSON.stringify(vals(all0[a] ?? null).sort())) no(`back: ${a} draws ${short(i)}, before ${short(all0[a] ?? null)}`);
  } catch (e) { no("stopped: " + (e as Error).message.split("\n")[0]!.slice(0, 300)); }
  finally { say(k.screen, k.name, wrong.length ? "WRONG: " + wrong.length : "ok"); for (const x of wrong) say(k.screen, k.name, "WRONG: " + x.slice(0, 330)); }
  clean(`${k.screen} ${k.name}`, wrong);
}
/** Refused, and answered by nobody: the words on the page and the pick that stays. */
export async function badSave(w: World, place: string, name: RegExp, option: string, as: "500" | "lost", words: string) {
  await go(w, place); let c = await control(w.page, name, /colour/); await put(w, c, c.opts.indexOf(option)); await w.page.waitForTimeout(300); w.answer = { to: /^(PUT|POST|PATCH) /, as, times: 1 }; await save(w);
  const all = await until(w.page, () => says(w.page), t => t.some(x => x.includes(words)), 5000), wrong: string[] = []; if (!all.some(x => x.includes(words))) wrong.push(`the page doesn't say "${words}" but ${all.filter(x => /sav|try/i.test(x)).join(" / ").slice(0, 200)}`);
  c = await control(w.page, name, /colour/); if (c.opts[c.on] !== option) wrong.push(`the pick is gone: ${c.opts[c.on]}`); say("Background", `Save answered ${as}`, wrong.length ? "WRONG: " + wrong.join("; ") : "ok"); clean("Save " + as, wrong);
}
/** The theme's colour changes; the part with a colour of its own is drawn as before. */
export async function ownStays(w: World, place: string, name: RegExp, option: string, t: Thing) {
  const read = async () => [short(await meet(w, 390, t)), short(await meet(w, 1280, t))].join(" and "), was = await read(), store = JSON.stringify(stored(w)); await go(w, place); const c = await control(w.page, name, /colour/); await put(w, c, c.opts.indexOf(option)); await w.page.waitForTimeout(300); await save(w);
  const now = await read(), wrong = [...(/NOT|no colour/.test(was) ? ["before: " + was] : []), ...(now !== was ? [`it changed from ${was} to ${now}`] : []), ...(JSON.stringify(stored(w)) === store ? ["store: nothing new"] : [])]; say("own colour", String(name), wrong.length ? "WRONG: " + wrong.join("; ") : `ok, stays ${now}`); clean("own colour", wrong);
}
