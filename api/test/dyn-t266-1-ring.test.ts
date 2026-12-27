// T266.1: the ring that shows where the keyboard stands is seen on every control of the list of funnels, Screens and the section editor.
// From the page tasks/T266-tester.md alone, in the real editor at 390 and 1280. Red only for the three rows; what the page's older look breaks is printed (T266 MARK), never expected.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { byName, check, openAt, settle } from "./helpers/dyn-t238-pieces";
import { openPlace, tabOver } from "./helpers/quote-tabs";
import { EDITOR, editSection, next, openStage, words, type Locator, type Obj, type Stage, type Tab } from "./helpers/t39-stage";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const T = 120_000, WIDTHS = [390, 1280] as const, TOP = "[data-studio-topbar]", MENU = "[data-t266=menu]", TOOLS = ".studio-outline-tools > details", RULE = "#lg-qr-modal", RAIL = ".studio-cell-inspector";
const NAVY = "rgb(27, 58, 92)", WHITE = "rgb(255, 255, 255)";
const SIX = ["Used in 1 funnel", "Part settings", "Library", "Preview settings", "Layout", "Settings"]; // labels and bars, no menu entries
const LONG = "Red one was picked, so this long line of words stands here for everybody who likes to read a little more";
const parts = (red: string): Obj => ({ components: [
  { type: "ButtonAnswerGroup", question_id: "q_which", question_key: "which", internal_field: "which", answer_type: "enum", required: true, props: { label: "Which one", auto_advance: false },
    choices: [{ label: "Red one", value: "red", analytics_id: "which_red" }, { label: "Green one", value: "green", analytics_id: "which_green" }] },
  { ...words(red, 1), conditional: { when: "which", op: "eq", value: "red" } }, words("For all", 2), next()] });

/* ---------- the measure ---------- */
interface Ring { skip: boolean; words: string; kind: string; bad: string[]; moved: string[]; says: string; w: number; off: number; color: string; ground: string; self: boolean; row: boolean; rowRing: boolean; rowHigh: number; isSwitch: boolean; track: { x: number; y: number; w: number; h: number } }
/** Puts the reader into the page: `find` lists the controls the keyboard reaches, `one` gives a control the focus and measures its ring. */
const install = (p: Tab) => p.evaluate("globalThis.__name ??= f => f").then(() => p.addStyleTag({ content: "*,*::before,*::after{transition:none!important}" })).then(() => p.evaluate(() => {
      // the ring's reader: contrast, ground, edge, cut, letters
      const G:any=globalThis,D=G.document,rgb=(c:string)=>(c.match(/[\d.]+/g)||[]).map(Number),lum=(c:number[])=>{ const f=c.slice(0,3).map(v=>{ v/=255; return v<=.03928?v/12.92:((v+.055)/1.055)**2.4 }); return .2126*f[0]!+.7152*f[1]!+.0722*f[2]! },con=(a:number[],b:number[])=>{ const x=lum(a),y=lum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05) };
      const ground=(e:any):number[]=>{ for(let p=e;p;p=p.parentElement){ const c=rgb(G.getComputedStyle(p).backgroundColor); if(c.length===3||c[3]!>.5) return c } return [255,255,255] };
      const look=(e:any)=>{ let h=e; for(let p=e,i=0;p&&i<4;p=p.parentElement,i++){ const s=G.getComputedStyle(p); if(s.outlineStyle!=="none"&&parseFloat(s.outlineWidth)>=1){ h=p; break } }
        const s=G.getComputedStyle(h),w=s.outlineStyle==="none"?0:parseFloat(s.outlineWidth),off=parseFloat(s.outlineOffset),r=h.getBoundingClientRect(),o={l:r.left-off-w,t:r.top-off-w,r:r.right+off+w,b:r.bottom+off+w},i={l:o.l+w,t:o.t+w,r:o.r-w,b:o.b-w},bad:string[]=[];
        const at=ground(off<0?h:h.parentElement),c=con(rgb(s.outlineColor),at); if(w<1) bad.push("none"); else if(c<3) bad.push("faint "+c.toFixed(1)+" on "+at);
        if(w&&off<0&&-off-w<1&&con(rgb(s.outlineColor),ground(h.parentElement))<3) bad.push("lost at the edge"); if(w){ for(let p=h.parentElement;p&&p!==D.documentElement;p=p.parentElement){ const q=G.getComputedStyle(p); if(q.overflowX==="visible"&&q.overflowY==="visible") { if(q.position==="fixed") break; continue } const b=p.getBoundingClientRect(),d=Math.max(b.left-o.l,b.top-o.t,o.r-b.right,o.b-b.bottom); if(d>.6){ const side=d===b.left-o.l?"left":d===b.top-o.t?"top":d===o.r-b.right?"right":"bottom"; (G as any).__box=[p,side]; bad.push("cut "+d.toFixed(1)+" "+side+" by "+p.tagName.toLowerCase()+[...p.attributes].filter((z:any)=>/^data-|^class$|^id$/.test(z.name)).slice(0,3).map((z:any)=>"["+z.name+"="+z.value.slice(0,28)+"]").join("")); break } }
          const W=D.createTreeWalker(h,4); let worst=0,wt=""; for(let t=W.nextNode();t;t=W.nextNode()){ if(!t.data.trim()||!t.parentElement.checkVisibility({opacityProperty:true,visibilityProperty:true})||t.parentElement.closest("option,select,textarea")) continue; const f=parseFloat(G.getComputedStyle(t.parentElement).fontSize),g=D.createRange(); g.selectNodeContents(t); for(const x of g.getClientRects()){ if(x.width<2) continue; let l=Math.max(x.left,r.left),R=Math.min(x.right,r.right); const T=x.top+.2*f,B=x.bottom-.05*f; for(let p=t.parentElement;p&&p!==h;p=p.parentElement) if(G.getComputedStyle(p).overflowX!=="visible"){ const b=p.getBoundingClientRect(); l=Math.max(l,b.left); R=Math.min(R,b.right) } if(R<=l||B<=r.top||T>=r.bottom) continue; const d=Math.min(1e3,Math.max(Math.min(i.l,R)-Math.max(l,o.l),Math.min(R,o.r)-Math.max(i.r,l),Math.min(i.t,B)-Math.max(T,o.t),Math.min(B,o.b)-Math.max(i.b,T))); if(d>worst){ worst=d; wt=t.data.trim().slice(0,14) } } } if(worst>.6) bad.push("letters "+worst.toFixed(1)+" "+wt) }
        return {h,r,o,w,off,color:s.outlineColor,at,bad,s:"off "+off+" w "+w+" "+s.outlineColor+" on "+at+" "+c.toFixed(1)} };
      const ALL = "a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex],[contenteditable=true],[data-outline-row]", two = () => new Promise(d => G.requestAnimationFrame(() => G.requestAnimationFrame(d)));
      const can = (e: any) => !e.matches(":disabled,[aria-disabled=true]") && (e.tabIndex >= 0 || e.matches("[data-outline-row],[role=tab],[role=radio]")) && e.checkVisibility() && !e.closest("[inert],[aria-label^='Section canvas']"); // the canvas isn't asked
      const line = (e: any) => e.closest("[data-outline-qid]"), clean = (t: any) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 44);
      const called = (e: any) => clean(e.getAttribute("aria-label")) || clean(e.matches("input,select,textarea") ? e.labels?.[0]?.textContent : e.innerText) || clean(e.placeholder || e.title || e.name || e.id || e.className);
      const box = (e: any) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
      /** The control, what stands round it, and the neighbours of both: none of them may move. */
      const around = (e: any) => { const out = new Set<any>([e]); for (let q = e, i = 0; q.parentElement && i < 4; q = q.parentElement, i++) { out.add(q); if (i < 3) for (const s of [...q.parentElement.children].slice(0, 40)) out.add(s); } return [...out]; };
      const has = (e: any) => { const s = G.getComputedStyle(e); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1; };
      const one = async (e: any) => {
        e.scrollIntoViewIfNeeded(true); let moved: string[] = [];
        const home = e.closest("[data-t266=menu],#lg-qr-modal,[data-builder],main") ?? D.body, sink = [...home.querySelectorAll(ALL)].find((x: any) => x !== e && can(x) && (!line(e) || line(x) !== line(e)));
        // a second try from a quiet place: leaving a box may write a line under it, and that isn't the ring's doing
        for (let n = 0; n < 2; n++) { if (n || D.activeElement === e) { sink?.focus({ preventScroll: true }); await two(); }
          const set = around(e), was = set.map(box); e.focus({ preventScroll: true }); await two();
          moved = set.flatMap((x, i) => { const a = was[i]!, b = box(x); return a[2]! * a[3]! && b[2]! * b[3]! && a.some((v, k) => Math.abs(v - b[k]!) > .5) ? [`${x.tagName.toLowerCase()} ${clean(x.textContent).slice(0, 16)} ${a.map(v => v.toFixed(1))} to ${b.map(v => v.toFixed(1))}`] : []; }); if (!moved.length) break; }
        e.scrollIntoViewIfNeeded(true); await two(); // the browser brings into view what the focus made larger
        const m: any = look(e), h = m.h, bad = [...m.bad], r = e.getBoundingClientRect(), row = line(e), c = rgb(m.color), a = G.getComputedStyle(e, "::after"), aw = parseFloat(a.width), ah = parseFloat(a.height), drawn = e.matches("button") && a.content !== "none" && aw > 12;
        if (m.w && Math.abs(m.w - 2) > .1) bad.push(`${m.w} px wide, not 2`);
        if (m.w && c.length > 3 && con(c.slice(0, 3).map((v, i) => v * c[3]! + m.at[i] * (1 - c[3]!)), m.at) < 3) bad.push("faint, half seen through");
        if (m.w && h !== e && !(row && h === row && e.matches("[data-outline-row]")) && [...h.querySelectorAll(ALL)].some((x: any) => x !== e && can(x))) bad.push(`round another box than its own: ${h.tagName.toLowerCase()} ${clean(h.className)}`);
        let clear = 1; for (let q = h; q; q = q.parentElement) clear *= parseFloat(G.getComputedStyle(q).opacity); if (m.w && clear < .9) bad.push(`its element is only ${clear.toFixed(2)} seen`);
        if (m.w && (m.r.width < 8 || m.r.height < 8)) bad.push(`round a speck of ${m.r.width.toFixed(1)} x ${m.r.height.toFixed(1)}`);
        if (m.w && (m.o.l < -.6 || m.o.r > G.innerWidth + .6)) bad.push(`cut by the window: ${m.o.l.toFixed(1)} to ${m.o.r.toFixed(1)} of ${G.innerWidth}`);
        if (D.activeElement === e && !e.matches(":focus-visible")) bad.push("SET-UP: the focus isn't one of the keyboard");
        if (row && e.matches("[data-outline-row]") && m.w && h !== row) bad.push("a name in Layers, and the ring isn't round its row");
        return { skip: D.activeElement !== e, words: called(e), kind: e.tagName.toLowerCase() + (e.getAttribute("role") ? " " + e.getAttribute("role") : e.matches("input") ? " " + e.type : ""), bad, moved: moved.length ? [`moves: ${moved.slice(0, 2).join("; ")}`] : [], says: `${m.s}, ${h === e ? "round itself" : h === row ? "round the row" : "round " + h.tagName.toLowerCase()} ${m.r.width.toFixed(0)} x ${m.r.height.toFixed(1)}`,
          w: m.w, off: m.off, color: m.color, ground: `rgb(${m.at.slice(0, 3).join(", ")})`, self: h === e, row: !!row && h === row, rowRing: !!row && has(row), rowHigh: row ? row.getBoundingClientRect().height : 0, isSwitch: e.matches("[role=switch]") || e.matches("input[type=checkbox]") && r.width > 1.4 * r.height,
          track: drawn ? { x: r.right - parseFloat(G.getComputedStyle(e).paddingRight) - aw, y: r.top + r.height / 2 - ah / 2, w: aw, h: ah } : { x: r.left, y: r.top, w: r.width, h: r.height } };
      };
      let list: any[] = [];
      G.__t266 = { one, at: (i: number) => one(list[i]),
        all: async (root: string) => { const R = D.querySelector(root), out: any[] = []; if (!R) return out; list = [...R.querySelectorAll(ALL)].filter((e: any) => can(e) && !e.hasAttribute("data-t266-read"));
          for (const e of list) { if (!e.isConnected) { out.push({ skip: true, words: "taken away by the page", kind: "", bad: [], moved: [], says: "" }); continue; } out.push(await one(e)); e.setAttribute("data-t266-read", ""); } return out; } };
}));
const one = (it: Locator) => it.evaluate((e: any) => (globalThis as any).__t266.one(e)) as Promise<Ring>;
/** The switch as it is painted, along its middle: w light, d navy, g between. The knob is a light piece with the track beside it. */
async function knob(p: Tab, r: Ring): Promise<{ bad: string[]; drawn: string }> {
  const t = r.track, clip = { x: Math.max(0, Math.round(t.x)), y: Math.floor(t.y + t.h / 2), width: Math.max(2, Math.round(t.w)), height: 2 }, shot = (await p.screenshot({ clip })).toString("base64");
  const drawn = await p.evaluate(async (b64: string) => { const G = globalThis as any, img = await G.createImageBitmap(new Blob([Uint8Array.from(atob(b64), x => x.charCodeAt(0))])), c = new G.OffscreenCanvas(img.width, 1).getContext("2d"); c.drawImage(img, 0, 0);
    const d = c.getImageData(0, 0, img.width, 1).data; let out = ""; for (let i = 0; i < d.length; i += 4) { const v = (d[i] * 2 + d[i + 1] * 7 + d[i + 2]) / 10; out += v > 240 ? "w" : v < 90 ? "d" : "g"; } return out; }, shot);
  const run = Math.max(0, ...(drawn.match(/w+/g) ?? []).map(x => x.length)), rest = drawn.replace(/w/g, "").length; return { bad: run >= 6 && rest >= 5 ? [] : [`the knob isn't seen: ${drawn}`], drawn };
}
const switchSays = async (p: Tab, r: Ring) => { const k = await knob(p, r); r.says += `, painted ${k.drawn}`;
  return [...r.color === NAVY && r.w ? [] : [`the switch's ring is ${r.w ? r.color : "none"}, not navy`], ...Math.abs(r.off - 2) < .1 ? [] : [`the switch's ring is ${r.off} px away, not 2`], ...r.ground === WHITE ? [] : [`between ring and switch: ${r.ground}, not white`], ...k.bad]; };
const whiteInside = (r: Ring) => [...r.color === WHITE && r.w ? [] : [`the ring is ${r.w ? r.color : "none"}, not white`], ...r.ground === NAVY ? [] : [`it lies on ${r.ground}, not navy`], ...Math.abs(-r.off - r.w - 1) < .1 ? [] : [`${(-r.off - r.w).toFixed(1)} px of navy outside it, not 1`]];
const high = (r: Ring) => Math.abs(r.rowHigh - 23) <= .5 ? [] : [`the row is ${r.rowHigh} px high, not 23`];
type Want = (p: Tab, r: Ring) => Promise<string[]> | string[];
const onItself: Want = (_p, r) => [...whiteInside(r), ...r.self ? [] : ["the ring isn't round the button itself"]];
const onRow: Want = (_p, r) => [...whiteInside(r), ...r.row ? [] : ["the ring isn't round the whole row"], ...high(r)];
const onDots: Want = (_p, r) => [...r.color === WHITE && r.w ? [] : [`the ring is ${r.w ? r.color : "none"}, not white`], ...r.self ? [] : ["the ring isn't round the dots alone"], ...r.rowRing ? ["a ring round the row while the dots have the focus"] : [], ...high(r)];

/* ---------- opening ---------- */
const row = (p: Tab, id: string) => p.locator(`[data-outline-qid="${id}"] > [data-outline-row]`).filter({ visible: true });
async function layers(p: Tab) { if (!await row(p, "t_words2").count()) await (await byName(p, "Layers")).click(); await row(p, "t_words2").waitFor(); await settle(p); }
/** Marks the open menu around something in it: the box that floats. */
const mark = (inside: Locator) => inside.evaluate((e: any) => { let p = e.parentElement; while (p.parentElement !== e.ownerDocument.body && !p.matches(".builder-pop") && !/absolute|fixed/.test((globalThis as any).getComputedStyle(p).position)) p = p.parentElement; p.setAttribute("data-t266", "menu"); });
async function topMenu(p: Tab) { await (await byName(p.locator(TOP), "⋯")).click(); const it = p.locator("#lg-section-archive"); await it.filter({ visible: true }).waitFor(); await settle(p); await mark(it); }
function world(s: Stage) {
  const get = (sql: string) => s.db.prepare(sql).get() as Obj, id = String(get("SELECT public_id FROM leadgen_sections WHERE section_name='Walk 13 height'").public_id);
  const quote = String(get("SELECT public_id FROM leadgen_quotes WHERE id=16").public_id), funnel = String(get("SELECT public_id FROM leadgen_funnels WHERE quote_id=16 ORDER BY id").public_id);
  const store = (red: string) => s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(parts(red)), id);
  return {
    async list(width: number) { const p = await openAt(s, `${EDITOR}/admin/leadgen/quotes`, width, "[data-create-quote]"); await install(p); return p; },
    async screens(width: number) { const p = await openAt(s, `${EDITOR}/admin/leadgen/quotes/${quote}/edit?funnel=${funnel}`, width, tabOver("builder")); await openPlace(p, "builder");
      await p.locator("[data-add-section]").first().waitFor({ state: "attached" }); await settle(p); await install(p); return p; },
    async section(width: number, red = "Only red") { store(red); const p = await openAt(s, editSection(id, quote), width, TOP); await p.locator("[data-outline-qid=t_words2]").first().waitFor({ state: "attached" });
      await p.waitForFunction(`/^Used in \\d/.test(document.querySelector("[data-studio-usage]")?.textContent.trim() ?? "")`); await settle(p); await install(p); return p; },
  };
}
const tab = async (p: Tab) => { await p.keyboard.press("Tab"); await settle(p); };
const rootOf = async (p: Tab) => await p.locator("[data-builder]").count() ? "[data-builder]" : "main";
const pick = async (p: Tab, id: string) => { await layers(p); await row(p, id).click(); await settle(p); };
const dots = (p: Tab) => p.locator(TOOLS).filter({ has: p.locator('[data-outline-act="delete"]') }).locator(":scope > summary").filter({ visible: true });
const frame = async (p: Tab) => { const m = p.locator(MENU), it = m.getByRole("switch", { name: /Page frame/ }).or(m.getByRole("checkbox", { name: /Page frame/ })); check(await it.count() === 1, "one switch Page frame in the menu", await m.innerText()); check(await it.isChecked(), "Page frame is on", "off"); return it; };
async function moreOfAnswers(p: Tab) { const it = p.locator(`${RAIL} summary, ${RAIL} button`).filter({ visible: true, hasText: /^\s*More\s*$/ }); check(await it.count(), "More under the answers", (await p.locator(RAIL).first().innerText()).slice(0, 500)); return it.first(); }
async function newRule(p: Tab) { await p.locator(".lg-qr-newbtn").filter({ visible: true }).first().click(); await p.locator(RULE).filter({ visible: true }).waitFor(); await settle(p); await tab(p); }

/** The four screens at one width. `read` measures every control of a part, `stop` stands with the focus on one control. */
interface Ear { read(screen: string, p: Tab, root: string): Promise<void>; stop(name: string, p: Tab, root: string, it: Locator, want?: Want): Promise<void>; bad: string[] }
async function tour(width: number, ear: Ear) {
  const s = await openStage({ runtimeAssets: true });
  const group = async (what: string, open: () => Promise<Tab>, go: (p: Tab) => Promise<unknown>) => { let p: Tab | null = null;
    try { p = await open(); await go(p); } catch (e) { ear.bad.push(`SET-UP ${what} at ${width}: ${String((e as Error).message).slice(0, 500)}`); } finally { await p?.context().close().catch(() => {}); } };
  try { const w = world(s);
    await group("list", () => w.list(width), async p => { const root = await rootOf(p); await tab(p); await ear.read("list", p, root); await ear.stop("ring-button", p, root, p.locator("[data-create-quote]").filter({ visible: true }).first(), onItself); });
    await group("screens", () => w.screens(width), async p => { const root = await rootOf(p); await tab(p); await ear.read("screens", p, root); await ear.stop("ring-board", p, root, p.locator("[data-add-section]").first());
      await newRule(p); await ear.read("screens, New rule", p, RULE);
      const all = await byName(p.locator(RULE), "Match all"); check(await all.evaluate((e: any) => e.matches(".active,[aria-pressed=true]")), "Match all is picked", await all.evaluate((e: any) => e.outerHTML)); await ear.stop("ring-choice", p, RULE, all, onItself); });
    await group("section", () => w.section(width), async p => { const root = await rootOf(p); await pick(p, "q_which"); await tab(p); await moreOfAnswers(p); await ear.read("section", p, root);
      await ear.stop("state-more", p, root, await moreOfAnswers(p)); await layers(p); await tab(p); await ear.read("section", p, root); // at 390 Layers stands over the page: what it shows is read second
      await ear.stop("ring-row", p, root, row(p, "q_which"), onRow); await ear.stop("", p, root, dots(p), onDots); });
    await group("section, menu", () => w.section(width), async p => { await topMenu(p); await tab(p); await ear.read("section, menu", p, MENU); const it = await frame(p); await ear.stop("ring-switch", p, MENU, it, switchSays);
      await p.locator(MENU).evaluate((e: any) => { for (const x of [e, ...e.querySelectorAll("*")]) if (x.scrollHeight > x.clientHeight + 1) x.scrollTop = x.scrollHeight; }); await ear.stop("state-menu-end", p, MENU, it); });
    await group("state-when-row", () => w.section(width, LONG), async p => { await pick(p, "t_words1"); await layers(p); await tab(p); await ear.stop("state-when-row", p, await rootOf(p), row(p, "t_words1"), onRow); });
  } finally { await s.close(); }
}
/** The focused control with 40 px around it, three times as large. */
async function close(p: Tab, name: string, it: Locator) {
  const dir = process.env.DESIGN_PICS, b = await it.boundingBox(); if (!dir || !b) return; const v = p.viewportSize()!, at = await p.evaluate("[scrollX, scrollY]") as number[], x = Math.max(0, b.x - 40), y = Math.max(0, b.y - 40), cdp = await p.context().newCDPSession(p);
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: x + at[0]!, y: y + at[1]!, width: Math.min(v.width, b.x + b.width + 40) - x, height: Math.min(v.height, b.y + b.height + 40) - y, scale: 3 } });
  mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `close-${name}-${v.width}.png`), Buffer.from(data, "base64")); await cdp.detach();
}
const CLOSE = ["ring-button", "ring-choice", "state-when-row", "ring-switch", "state-more"];

/* ---------- the design marks ---------- */
const RULES = ["Layout", "Minimal", "One place", "Words", "Controls", "Look", "Clear", "Canvas", "Phone and computer"] as const, SAVE = "#lg-section-save, #lg-variant-save";
/** What the shared reader doesn't know: the order of the top bar, where Save stands, words on the canvas a visitor never sees. */
const more = (p: Tab) => p.evaluate(`(() => { const out = [], seen = e => e.checkVisibility() && e.getBoundingClientRect().height > 1, at = e => e.getBoundingClientRect();
  const save = [...document.querySelectorAll(${JSON.stringify(SAVE)})].find(seen), back = [...document.querySelectorAll("a, button")].find(e => seen(e) && /^[‹←]/.test(e.innerText.trim()));
  if (!save) out.push({ rule: "Layout", says: "no Save on the page" }); if (!back) out.push({ rule: "Layout", says: "no ‹ on the page" });
  if (save && back && Math.abs(at(save).top - at(back).top) > 60) out.push({ rule: "Layout", says: "Save stands " + Math.round(at(save).top - at(back).top) + " px from ‹, not in the same bar" });
  if (save && at(save).top > innerHeight) out.push({ rule: "Clear", says: "Save starts at " + Math.round(at(save).top) + " px in a window of " + innerHeight + ": it must be searched" });
  for (const f of document.querySelectorAll("iframe")) if (seen(f) && f.contentDocument) for (const h of f.contentDocument.querySelectorAll("[data-lg-editor-only], [data-admin-preview-hint], .lg-frame-logo-fallback")) if (seen(h) && h.innerText.trim()) out.push({ rule: "Canvas", says: "the canvas shows words a visitor never sees: " + h.innerText.trim().slice(0, 80) });
  return out; })()`) as Promise<Finding[]>;
const marks = async (p: Tab, root: string): Promise<Finding[]> => [...await more(p), ...twice(await labels(p, root)),
  ...(await judge(p, { root, menu: root === MENU, fits: root !== "body" && root !== "[data-builder]" })).filter(f => !(/^menu entry/.test(f.says) && SIX.some(n => f.says.endsWith(": " + n))))];
const bar = (js: string) => `{ const bar = document.querySelector("${TOP}"); ${js} }`, add = (html: string) => bar(`bar.insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`);
const PLANT: Record<typeof RULES[number], string> = {
  "Layout": bar(`document.querySelector("#lg-section-save").remove()`), "Minimal": add('<div style="height:1800px">.</div>'), "One place": add("<label>Planted twice</label><label>Planted twice</label>"),
  "Words": add("<p>This is a planted sentence with far more than twelve words, so that the reader has to say something about it</p>"), "Controls": add('<input type="file">'),
  "Look": bar(`document.querySelector("#lg-section-save").style.cssText = "background:#ff69b4;font-size:17px"`), "Clear": bar(`document.querySelector("#lg-section-save").style.cssText = "position:relative;top:3000px"`),
  "Canvas": `document.querySelector("#lg-studio-canvas-frame").contentDocument.body.insertAdjacentHTML("afterbegin", "<p data-admin-preview-hint style='display:block!important;height:20px'>Planted hint</p>")`, "Phone and computer": add('<div style="width:2000px">wide</div>'),
};

describe.skipIf(!hasSqlite)("T266 ring", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  for (const width of WIDTHS) it(`T266.1 rows 1 to 3 ring at ${width} [S0:NAVY-RING-ON-NAVY]`, async () => {
    const bad: string[] = [], print: string[] = [], count: Record<string, number> = {};
    const tell = (screen: string, r: Ring, wrong: string[]) => { print.push(`T266 RING | ${screen} | ${width} | ${r.kind} ${r.words} | ${r.says} | ${wrong.join("; ") || "RIGHT"}`); if (r.moved.length) print.push(`T266 MOVES | ${screen} | ${width} | ${r.kind} ${r.words} | ${r.moved[0]}`); if (wrong.length) bad.push(`${screen} at ${width}, ${r.kind} ${r.words}: ${wrong.join("; ")} (${r.says})`); };
    await tour(width, { bad,
      async read(screen, p, root) { const all = await p.evaluate(`__t266.all(${JSON.stringify(root)})`) as Ring[], main = screen.replace(", New rule", "");
        for (const [i, r] of all.entries()) { if (r.skip) { print.push(`T266 NOT REACHED | ${screen} | ${width} | ${r.kind} ${r.words}`); continue; }
          count[main] = (count[main] ?? 0) + 1; if (!r.isSwitch) { tell(screen, r, r.bad); continue; }
          const again = await p.evaluate(`__t266.at(${i})`) as Ring; tell(screen, again, [...new Set([...r.bad, ...again.bad, ...await switchSays(p, again)])]); } },
      async stop(name, p, _root, it, want) { const place = name || "the dots of the row"; check(await it.count() === 1, `one control for ${place}`, await it.count()); const r = await one(it); check(!r.skip, `${place} takes the focus`, r.words); await settle(p);
        tell(place, r, [...r.bad, ...want ? r.moved : [], ...want ? await want(p, r) : []]); if (!name) return;
        await picture(p, name).catch(async e => { print.push(`T266 PICTURE | ${name} | ${width} | taken without the helper: ${String(e.message).slice(0, 200)}`); const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); await p.screenshot({ path: join(dir, `${name}-${width}.png`) }); } });
        if (CLOSE.includes(name)) await close(p, name, it).catch(e => print.push(`T266 PICTURE | close-${name} | ${width} | not taken: ${String(e.message).slice(0, 200)}`)); },
    });
    for (const screen of ["list", "screens", "section", "section, menu"]) { const n = count[screen] ?? 0; print.push(`T266 COUNT | ${screen} | ${width} | ${n}`); if (n < 9) bad.push(`SET-UP ${screen} at ${width}: only ${n} controls read, not nine or more`); }
    console.log(print.join("\n")); expect(bad, bad.join("\n")).toEqual([]);
  }, T);

  it("T266.1 planted: each wrong ring is heard by the same reading", async () => {
    const bad: string[] = [], told: string[] = [], s = await openStage({ runtimeAssets: true }), D = (k: string) => `[data-t266-d=${k}]:not(#t266)`, ring = (color: string, off: number, w = 2) => `outline:${w}px solid ${color}!important;outline-offset:${off}px!important`;
    /** The wanted rings put on, so that a plant is heard on every version; a plant names its element twice and wins. */
    const NAMED = `${D("row")}:has([data-outline-row]:focus)`, DRESS = `${D("row")}{background:${NAVY}!important;height:23px!important;min-height:0!important;box-sizing:border-box!important;padding-left:8px!important;overflow:visible!important} ${D("row")} [data-outline-row]:focus{outline:none!important}
      ${NAMED}{${ring("#fff", -3)}} ${D("row")}:not(:has([data-outline-row]:focus)){outline:none!important} ${D("dots")}:focus{${ring("#fff", 0)}} ${D("word")}{margin-left:8px!important;width:max-content!important} ${D("word")}:focus{${ring(NAVY, 1)}} ${D("switch")}:focus{${ring(NAVY, 2)}}`;
    const put = (it: Locator, kind: string) => it.evaluate((e: any, k: string) => e.setAttribute("data-t266-d", k), kind);
    const plant = async (p: Tab, what: string, it: Locator, want: Want, css: string, hears: RegExp) => {
      const read = async () => { const r = await one(it); return [...r.bad, ...r.moved, ...await want(p, r)]; }, before = await read(); if (before.length) bad.push(`${what}, before the plant: ${JSON.stringify(before).slice(0, 300)}`);
      await p.evaluate((c: string) => { const D = (globalThis as any).document, t = D.createElement("style"); t.id = "t266-plant"; t.textContent = c; D.head.append(t); }, css); await settle(p);
      const got = await read(), hit = got.find(t => hears.test(t)); told.push(`${what}: ${(hit ?? "NOT HEARD").slice(0, 160)}`); if (!hit) bad.push(`${what} isn't heard: ${JSON.stringify(got).slice(0, 300)}`);
      await p.evaluate(`document.querySelector("#t266-plant").remove()`); await settle(p); const left = await read(); if (left.length) bad.push(`${what} taken out again: ${JSON.stringify(left).slice(0, 300)}`);
    };
    const none: Want = () => [];
    try { const p = await world(s).section(1280); await pick(p, "q_which"); await layers(p); await p.addStyleTag({ content: DRESS }); const name = row(p, "q_which"), three = dots(p), more = await moreOfAnswers(p);
      await put(p.locator('[data-outline-qid="q_which"]'), "row"); await put(three, "dots"); await put(more, "word"); await tab(p); const R = `${D("row")}${NAMED}`, W = `${D("word")}${D("word")}`;
      await plant(p, "navy on navy", name, onRow, `${R}{outline-color:${NAVY}!important}`, /^faint/);
      await plant(p, "white on the very edge of a navy row", name, onRow, `${R}{outline-offset:-2px!important}`, /lost at the edge/);
      await plant(p, "no ring at all", name, onRow, `${R}{outline:none!important}`, /^none$/);
      await plant(p, "a ring 1 px wide", name, onRow, `${R}{outline-width:1px!important}`, /1 px wide/);
      await plant(p, "the row 25 px high while focused", name, onRow, `${R}{height:25px!important}`, /25 px high/);
      await plant(p, "the row 25 px high, heard as a move", name, none, `${R}{height:25px!important}`, /^moves/);
      await plant(p, "the ring round the row while its dots have the focus", three, onDots, `${D("row")}${D("row")}:has(${D("dots")}:focus){${ring("#fff", -3)}}`, /round the row while/);
      await plant(p, "the ring across the first letter of More", more, none, `${W}:focus{outline-offset:-5px!important}`, /^letters/);
      await plant(p, "the ring cut at the left of More", more, none, `${W}{margin-left:0!important} *:has(> ${D("word")}){overflow:hidden!important;padding-left:0!important}`, /^cut .* left/);
      await topMenu(p); const it = await frame(p); await put(it, "switch"); await tab(p); const S = `${D("switch")}${D("switch")}`;
      await plant(p, "a switch without its gap", it, switchSays, `${S}:focus{outline-offset:0px!important}`, /0 px away/);
      await plant(p, "a switch without its knob", it, switchSays, `${S}{background:${NAVY}!important} ${S}::before,${S}::after{background:${NAVY}!important}`, /knob isn't seen/);
    } finally { await s.close(); console.log(told.map(t => `T266 PLANTED | ${t}`).join("\n")); }
    expect(bad, bad.join("\n")).toEqual([]);
  }, T);

  it("T266.1 design marks planted where the real pages show none", async () => {
    const print: string[] = [], deaf: string[] = [], real = new Set<string>(), bad: string[] = [], FIVE = ["Screens", "Look", "Logic", "Data", "Launch"];
    const five = { root: ".lg-qtabs", tabs: FIVE, tabsAt: ".lg-qgroup" }, side = { root: RAIL, tabs: ["Content", "Style", "Animation", "Show when"], tabsAt: RAIL + " [role=tab]", panelSpacing: true };
    for (const width of WIDTHS) await tour(width, { bad, async read() {}, async stop(name, p, root, it) { if (!name.startsWith("ring-")) return; await one(it); await settle(p);
      const found = (await marks(p, root)).filter(f => name !== "ring-button" || !/^no (Save|‹) on the page/.test(f.says)); if (name === "ring-board") found.push(...(await judge(p, five)).filter(f => f.rule === "Funnel editor")); // the list has nothing to save
      for (const rule of [...RULES, ...name === "ring-board" ? ["Funnel editor"] : []]) { const says = [...new Set(found.filter(f => f.rule === rule).map(f => f.says.replace(/\s+/g, " ")))]; print.push(`T266 MARK | ${name} | ${width} | ${rule} | ${says.length} | ${says.slice(0, 4).join(" ;; ").slice(0, 420)}`);
        if (says.length && !real.has(rule)) { real.add(rule); noteBreak(rule, `${name} at ${width}, the real page, nothing planted`, says[0]!.slice(0, 200)); } } } });
    const s = await openStage({ runtimeAssets: true });
    const red = async (rule: string, where: string, read: () => Promise<Finding[]>, put: () => Promise<unknown>) => { const before = await read(); await put(); const hit = (await read()).find(f => f.rule === rule && !before.some(b => b.rule === rule && b.says === f.says));
      if (hit) { noteBreak(rule, `PLANTED on ${where}, the real pages show no red`, hit.says); print.push(`T266 MARK planted | ${rule} | ${hit.says.slice(0, 160)}`); } else deaf.push(rule); };
    const hide = (p: Tab, css: string) => p.locator(css).filter({ visible: true }).first().evaluate((e: any) => e.style.setProperty("display", "none", "important"));
    try { const w = world(s), p = await w.section(1280); await pick(p, "t_words2");
      await red("Side panel", "the section editor's side panel at 1280, the tab Style taken away", () => judge(p, side), () => hide(p, RAIL + " [role=tab]:nth-of-type(2)"));
      for (const rule of [...RULES].reverse()) if (!real.has(rule)) await red(rule, "the section editor's top bar at 1280", () => marks(p, TOP), () => p.evaluate(PLANT[rule])); // Layout last: its plant takes Save away
      if (!real.has("Funnel editor")) { const q = await w.screens(1280); await red("Funnel editor", "Screens at 1280, the tab Look taken away", () => judge(q, five), () => hide(q, ".lg-qgroup[data-qgroup=Look]")); }
    } finally { await s.close(); console.log(print.join("\n")); }
    expect([...bad, ...deaf.map(r => `the plant for ${r} isn't heard`)]).toEqual([]);
  }, T);
});
