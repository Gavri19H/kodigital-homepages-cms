// T323, the last repairs, written from the order alone (S0-0937): A = the canvas and the Preview of a pop-up (findings 12, 13, page background), B = the words of a refused Save (finding 9).
// Every measure is the visitor's page, read in the same case, or "as it was before".
// RUN (from api): npx vitest run --silent=false test/dyn-t323-20-press.test.ts -t "T323P-12C .* 390"; other names: 12D 12E 13B 13C 13D 13E 9B 9C 9D VISITOR PLANT.
// VISITOR writes the visitor's pages to the file named by D2_VISITOR_OUT (added at its end; delete it before a run). Run the old page twice first: what differs then is not the repair's.
// EXPECTED ON THE OLD PAGE (fd28c4834):
//   12C red: "not saved yet: logo", "not saved yet: Back", "not saved = saved". 12D red: "saved and opened again: the page's own background". 12E green (not sure: the server may ask the stored row).
//   13B "card" green, "sheet_card" 390 red (the canvas shows Inter, the visitor Roboto), 1280 green. 13C green. 13D red: the font, perhaps the logo's place too.
//   9B, 9C 390 red: "the words are in sight", "they stay in sight"; 1280 green when the words stand in sight there. 9D green. VISITOR, PLANT green.
//   The focus after a refused Save (9B, 9C, 9D) belongs on the choice pressed last before Save, not on Save: the question "Save for every funnel?" gives it back there when it closes. Green on the old page.
import { appendFileSync } from "node:fs";
import type { Page } from "playwright";
import { alone, pressed, refuseSaves, sectionRow, type Case, type Said } from "./helpers/dyn-t323-press";
import { Funnel, N, setting } from "./helpers/dyn-t323-screens";
import { leaving, watched } from "./helpers/dyn-t323-asked";
import { settle } from "./helpers/dyn-t247-pieces";
import { EDITOR, VISITOR, type Obj } from "./helpers/t02-nothing-lost";
import { Sheet, until, vis, type Place } from "./helpers/dyn-t323-sheet";

type Kit = Case["kit"];
const FRAME = `[...document.querySelectorAll("iframe")].find(e=>e.id==="lg-studio-canvas-frame"||e.name==="lg-studio-canvas-frame")?.contentDocument`;
const TITLE: Obj = { type: "QuestionHeadline", question_id: "title", bind: "section_headline" };
const NEXT: Obj = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
const WORDS = "Words of the middle screen", nap = (ms: number) => new Promise(r => setTimeout(r, ms));
const tall = (width: number) => width === 390 ? 844 : 900;

/* ================= the rulers ================= */
interface Top { header: boolean; logo: boolean; side: string; back: string }
/** Header, logo and the page's own Back, one ruler for the canvas, the Preview and the visitor's page. A Back inside an open pop-up is not the page's. */
const topOf = (doc: string) => `(()=>{ const D=${doc}; if(!D||!D.body) return null; const vis=e=>!!e&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1&&e.getBoundingClientRect().height>1;
  const h=[...D.querySelectorAll(".lg-frame-header")].find(vis), i=h&&[...h.querySelectorAll("img")].find(vis); let side="none";
  if(i){ const a=h.getBoundingClientRect(), b=i.getBoundingClientRect(), l=b.left-a.left, r=a.right-b.right; side=Math.abs(l-r)<=4?"centre":l<r?"left":"right"; }
  const b=[...D.querySelectorAll("[data-lg-back]")].find(e=>vis(e)&&!e.closest(".lg-dyn-popup-host")), t=b?(b.innerText||"").trim():"";
  return { header:!!h, logo:!!i, side, back:!b?"hidden":/[a-z]/i.test(t)?"words":"arrow" }; })()`;
/** Is the theme's Accent drawn behind the section `id` (any wide surface that is not the section or in it), and on the section itself? */
const behindOf = (doc: string, id: string) => `(()=>{ const D=${doc}; if(!D||!D.body) return null; const W=D.defaultView, css=(e,p)=>W.getComputedStyle(e,p).backgroundColor, root=D.querySelector("#lg-funnel-root")||D.body;
  const x=D.createElement("i"); x.style.cssText="position:absolute;background-color:var(--lg-role-accent,var(--lg-dyn-role-accent,var(--lg-accent)))"; root.append(x); const accent=css(x); x.remove(); const known=!/^rgba\\(.*, 0\\)$|^transparent$/.test(accent);
  const S=[...D.querySelectorAll('[data-lg-section-id="${id}"]')].filter(e=>e.checkVisibility()), wide=e=>{ const r=e.getBoundingClientRect(); return r.width>=W.innerWidth*.6&&r.height>=100&&e.checkVisibility(); };
  const on=e=>known&&css(e)===accent||known&&["::before","::after"].some(p=>W.getComputedStyle(e,p).content!=="none"&&css(e,p)===accent);
  const hits=[D.documentElement,D.body,...D.body.querySelectorAll("*")].filter(e=>!S.some(s=>s.contains(e))&&(e===D.documentElement||e===D.body||wide(e))&&on(e));
  return { accent:known?accent:"not known here", there:S.length>0, behind:hits.length>0, by:hits.map(e=>e.tagName.toLowerCase()+(e.id?"#"+e.id:"")+(e.className&&e.className.split?"."+e.className.split(" ")[0]:"")).join(" "), box:S.some(on), page:css(D.body) }; })()`;
interface Behind { accent: string; there: boolean; behind: boolean; by: string; box: boolean; page: string }
/** The computed font of the first text in sight that holds these words. */
const fontOf = (doc: string, words: string) => `(()=>{ const D=${doc}; if(!D||!D.body) return "no document"; const w=D.createTreeWalker(D.body,4); for(let n;(n=w.nextNode());) if(n.data.includes(${JSON.stringify(words)})&&!n.parentElement.closest("script,style")&&n.parentElement.checkVisibility())
  return D.defaultView.getComputedStyle(n.parentElement).fontFamily.split(",")[0].replace(/["']/g,"").trim(); return "the text isn't there"; })()`;
/** Read until it is what is awaited, or 7 s; then until it stood still for 700 ms. */
async function still<V>(read: () => Promise<V>, awaited: (v: V) => boolean): Promise<V> {
  let last = await until(read, awaited, 7000), since = Date.now();
  for (const end = Date.now() + 6000; Date.now() < end && Date.now() - since < 700;) { await nap(100); const now = await read(); if (N(now) !== N(last)) { last = now; since = Date.now(); } }
  return last;
}
const canvasTop = (p: Page, want: Partial<Top>) => still(() => p.evaluate(topOf(FRAME)) as Promise<Top | null>, t => !!t && Object.entries(want).every(([k, v]) => t[k as keyof Top] === v));

/* ================= the ways ================= */
/** Save as a person does, "Save for all" when asked; the statuses of the writes of the middle section. A stored Save loads the page again: back when that is done. */
async function saveSection(f: Funnel, kit: Kit): Promise<number[]> {
  const p = f.editor!, from = kit.sent.length, mine = () => kit.sent.slice(from).filter(s => s.method !== "GET" && s.path.split("?")[0]!.endsWith(`/sections/${f.middle}`)).map(s => s.status);
  await p.evaluate("window.beforeSave = true"); await f.press(vis(p, "#lg-section-save").first());
  const all = vis(p, "button").filter({ hasText: /^\s*Save for all\s*$/ }).first(); let answered = false;
  await until(async () => { if (!answered && !mine().length && await all.count().catch(() => 0)) answered = await f.press(all).then(() => true, () => false); return mine().length; }, n => n > 0, 12_000);
  if (mine().some(s => s < 300)) await until(() => p.evaluate("!window.beforeSave && document.readyState === 'complete'").catch(() => false), v => v === true, 12_000);
  return mine();
}
async function showAs(f: Funnel, say: Said, name: "A pop-up" | "A screen") {
  const p = f.editor!, row = vis(p, '[data-insp-entry="screen-settings"] [data-insp-control$="/show-as"]').first();
  await f.press(row.getByRole("button", { name, exact: true }).first()); await settle(p);
  say.is("panel, Show as", name, (await row.locator('[aria-pressed="true"]').allInnerTexts()).join("+").replace(/\s+/g, " ").trim());
}
async function savedAsPopup(f: Funnel, kit: Kit, say: Said) {
  say.is("Save writes the section once", [200], await saveSection(f, kit));
  say.is("stored: the section is a pop-up", "popup", sectionRow(kit, f.middle).display_mode);
}
/** The visitor's way to the pop-up, laid by the test: a button on the first and on the last screen. */
async function layWay(f: Funnel, kit: Kit, shape?: string) {
  const [first, , last] = f.q.sections as [string, string, string], opens = { type: "ContinueButton", question_id: "opens", props: { label: "Show offer", dyn: { button_action: { do: "popup_open", popup: f.middle } } } };
  // Continue first: a screen shows ONE plain Continue, and a button with an action that stands before it takes its place (presets.ts, "single-control rule").
  for (const s of [first, last]) await kit.send("PATCH", `/sections/${s}`, { content_json: { components: [TITLE, NEXT, opens] } });
  await kit.send("PUT", `/dyn/l7/settings?quote=${f.q.id}`, { rules: [{ id: "offer", popup: f.middle, trigger: { kind: "manual" }, where: [first, last], once: false, ...(shape && { shape }) }] });
}
/** Presses 'Show offer' where it stands and waits until the pop-up is open and at rest; what it opened as. */
async function openOffer(v: Page, width: number): Promise<string> {
  const b = vis(v, "button, a").filter({ hasText: /^\s*Show offer\s*$/ }).first(); await b.waitFor(); await settle(v); await v.waitForTimeout(300);
  await (width === 390 ? b.tap() : b.click()); await vis(v, ".lg-dyn-popup-host > [data-lg-section]").first().waitFor();
  await until(() => v.evaluate(`[...document.querySelectorAll(".lg-dyn-popup-host, .lg-dyn-popup-host > *")].some(e=>e.getAnimations().some(a=>a.playState==="running"))`), x => x === false, 4000); await settle(v);
  return await v.evaluate(`document.querySelector(".lg-dyn-popup-host").className.match(/lg-dyn-popup--(\\w+)/)?.[1] ?? "no shape named"`) as string;
}
/** A fresh visitor's window; closed by itself. */
async function visitor<V>(kit: Kit, width: number, run: (v: Page) => Promise<V>): Promise<V> {
  const v = watched(await kit.open(width, tall(width)));
  try { const a = await v.goto(`${VISITOR}/lg`); if (a?.status() !== 200) throw new Error(`the visitor's page answers ${a?.status()}`); return await run(v); } finally { await v.context().close(); }
}

/* ================= A: 12C, 12D, 12E ================= */
pressed("12C", "Back button and Logo alignment, then a pop-up", async ({ kit, width, say }) => {
  const f = await Funnel.make(kit, width, null); await f.open(); await f.settings();
  const p = f.editor!;
  await f.pick(say, "back-button", setting("back-button").choices[0]!); await f.pick(say, "logo-alignment", setting("logo-alignment").choices[0]!);
  say.is("Save writes the funnel's screens once", [200], (await f.save()).map(w => w.status));
  say.is("stored for this screen", { back_button: "arrow_only", logo_align: "right" }, f.mine());
  await f.open(); await f.settings();
  say.is("a screen still: the canvas draws its own row", { header: true, logo: true, side: "right", back: "arrow" }, await canvasTop(p, { side: "right", back: "arrow" }));

  await showAs(f, say, "A pop-up"); const unsaved = await canvasTop(p, { side: "centre", back: "words" });
  await savedAsPopup(f, kit, say); await f.open(); const reopened = await canvasTop(p, { side: "centre", back: "words" });

  say.is("the canvas, not saved yet, is the canvas after Save", reopened, unsaved);

  await layWay(f, kit);
  const page = await visitor(kit, width, async v => {
    const shape = await openOffer(v, width), first = await v.evaluate(topOf("document")) as Top;
    say.note("the visitor's page, from the first screen (it never has a Back)", `opens as ${shape}, ${N(first)}, Back inside the pop-up: ${await v.locator(".lg-dyn-popup-host [data-lg-back]").filter({ visible: true }).count()}`);
    return first;
  });
  // The page's Back can only be read on a screen that has one: the last.
  const last = await visitor(kit, width, async v => {
    const next = vis(v, "button").filter({ hasText: /^\s*Continue\s*$/ }).first(); await next.waitFor(); await settle(v); await (width === 390 ? next.tap() : next.click());
    if (!await v.locator(`[data-lg-section-id="${f.q.sections[2]}"]`).filter({ visible: true }).first().waitFor({ timeout: 5000 }).then(() => true, () => false)) return null;
    await openOffer(v, width); return await v.evaluate(topOf("document")) as Top;
  });
  say.note("SIDE BY SIDE", `canvas, not saved ${N(unsaved)} | saved, opened again ${N(reopened)} | visitor, first screen ${N(page)} | visitor, last screen ${N(last)}`);
  const logo = (t: Top | null) => t && { header: t.header, logo: t.logo, side: t.side };
  say.is("the canvas, not saved yet: logo as on the visitor's page", logo(page), logo(unsaved));
  if (last) say.is("the canvas, not saved yet: Back as on the visitor's page", last.back, unsaved?.back);
  else say.note("the last screen wasn't reached", "Back is judged by the saved canvas alone");
  say.is("the canvas, saved and opened again: logo as on the visitor's page", logo(page), logo(reopened));
  await f.close();
});

pressed("12D", "own Background, then a saved pop-up", async ({ kit, width, say }) => {
  const f = await Funnel.make(kit, width, null); await f.open(); await f.settings();
  const p = f.editor!; await f.pick(say, "background", alone("A theme colour"));
  await f.row("background").locator('select[name="background_role"]').selectOption("accent"); await settle(p); await p.waitForTimeout(400);
  say.is("Save writes the funnel's screens once", [200], (await f.save()).map(w => w.status));
  say.is("stored for this screen", { background: "role", background_role: "accent" }, f.mine());
  await f.open(); await f.settings();
  const canvas = (awaited: (b: Behind) => boolean) => still(() => p.evaluate(behindOf(FRAME, f.middle)) as Promise<Behind | null>, b => !!b?.there && awaited(b)), told = (b: Behind | null) => N(b);
  const screen = await canvas(b => b.behind || b.box); say.is("a screen still: the ruler finds its Accent on the canvas", true, !!screen && (screen.behind || screen.box)); say.note("a screen still, the canvas", told(screen));

  await showAs(f, say, "A pop-up"); const unsaved = await canvas(b => !b.behind);
  await savedAsPopup(f, kit, say); await f.open(); const reopened = await canvas(b => !b.behind);
  await layWay(f, kit);
  const page = await visitor(kit, width, async v => { const shape = await openOffer(v, width); say.note("the visitor's page, the pop-up opens as", shape); return await v.evaluate(behindOf("document", f.middle)) as Behind; });
  say.is("the visitor's page: the ruler finds the pop-up and knows Accent", [true, true], [page.there, page.accent !== "not known here"]);
  say.note("SIDE BY SIDE, canvas not saved", told(unsaved)); say.note("SIDE BY SIDE, canvas saved and opened again", told(reopened)); say.note("SIDE BY SIDE, visitor's page", told(page));
  const said = (b: Behind | null) => !b?.there ? "the pop-up isn't there" : b.behind ? "Accent behind the pop-up" : "no Accent behind the pop-up";
  say.is("the canvas, saved and opened again: the page's own background as on the visitor's page", said(page), said(reopened));
  say.note("the canvas, not saved yet (the order asks for the saved one)", said(unsaved));
  await f.close();
});

pressed("12E", "a saved pop-up back to a page", async ({ kit, width, say }) => {
  const f = await Funnel.make(kit, width, null); await f.seed({ header: "hide" }); await kit.send("PATCH", `/sections/${f.middle}`, { display_mode: "popup" });
  say.is("the seed: a pop-up whose screen hides the header", ["popup", { header: "hide" }], [sectionRow(kit, f.middle).display_mode, f.mine()]);
  await f.open(); await f.settings(); const p = f.editor!;
  say.is("a saved pop-up: the canvas doesn't use the hidden header", { header: true, logo: true }, (t => t && { header: t.header, logo: t.logo })(await canvasTop(p, { header: true, logo: true })));
  await showAs(f, say, "A screen"); const page = await canvasTop(p, { header: false });
  say.is("a page again, not saved: its own hidden header hides", { header: false, logo: false }, page && { header: page.header, logo: page.logo });
  await showAs(f, say, "A pop-up"); const again = await canvasTop(p, { header: true });
  say.is("and a pop-up again, not saved: the header is back", { header: true, logo: true }, again && { header: again.header, logo: again.logo });
  say.is("nothing of it is stored", "popup", sectionRow(kit, f.middle).display_mode);
  await f.close();
});

/* ================= A: 13B, 13C, 13D ================= */
/** The sheet's stage with the funnel named in the address, as '‹ Sections' of the funnel opens it, and the canvas at the size of the trial. */
class InFunnel extends Sheet {
  override async load(page: Page, p: Place) {
    await leaving(page, () => page.goto("about:blank")); await page.goto(`${EDITOR}/admin/leadgen/sections/${p.popup}/edit?funnel=${p.funnel}`);
    await vis(page, "[data-outline-row=part]").first().waitFor(); await settle(page);
    const size = vis(page, `[data-canvas-switch="${this.width === 390 ? "mobile" : "desktop"}"]`).first();
    if (await size.count() && await size.getAttribute("aria-pressed") !== "true") { await this.press(size); await settle(page); }
    await this.settings(page);
  }
  /** The visitor's font of the pop-up's words and what it opened as. */
  async truth(p: Place) { this.kit.live(p); return visitor(this.kit, this.width, async v => { const shape = await openOffer(v, this.width); return { shape, font: await v.evaluate(fontOf("document", SHEET_WORDS)) as string }; }); }
}
const SHEET_WORDS = "Words in the sheet";
const canvasFont = (page: Page, want: string) => still(() => page.evaluate(fontOf(FRAME, SHEET_WORDS)) as Promise<string>, f => f === want);

// What decides: `shape` of the pop-up's rule, else the theme's popups.shape. "card" is never a sheet; "sheet_card" is a sheet on phones and a card on wide screens.
for (const shape of ["card", "sheet_card"] as const) pressed("13B", `not always a sheet: ${shape}`, async ({ kit, width, say }) => {
  const s = new InFunnel(kit, width), at = await s.place({ shape, theme: { shape, font: "roboto" } });
  try {
    const { shape: opened, font } = await s.truth(at);
    say.is("the visitor's page: it opens as", shape === "card" || width === 1280 ? "card" : "sheet", opened);
    const page = await s.editor(at); say.note("panel, Sheet font", await s.row(page, "font") ? await s.font(page) : "the row isn't in sight");
    say.is(`the canvas: the font the visitor sees (${opened})`, font, await canvasFont(page, font));
  } finally { await s.done(); }
});

pressed("13C", "its own sheet font", async ({ kit, width, say }) => {
  const s = new InFunnel(kit, width), at = await s.place({ shape: "sheet", sheet: { font: "poppins" }, theme: { shape: "sheet", font: "roboto" } });
  try {
    say.is("stored: its own font", "poppins", s.value(at, "font"));
    const page = await s.editor(at); say.is("panel, Sheet font", "Poppins", await s.font(page));
    say.is("the canvas", "Poppins", await canvasFont(page, "Poppins"));
    say.is("the visitor's page", { shape: "sheet", font: "Poppins" }, await s.truth(at));
  } finally { await s.done(); }
});

const THEME = { roles: { brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
for (const saved of [false, true]) pressed(saved ? "13E" : "13D", saved ? "the Preview of a SAVED pop-up" : "the Preview of a pop-up not saved yet", async ({ kit, width, say }) => {
  const f = await Funnel.make(kit, width, null);
  const theme = String((await kit.send("POST", "/themes", { name: "Theme of the preview", ...THEME })).item.id);
  await kit.send("PATCH", `/themes/${theme}`, { dyn: { popups: { shape: "sheet", font: "roboto" } } }); await kit.send("PUT", `/funnels/${f.q.funnel}/theme`, { theme_json: { theme_id: theme } });
  await f.seed({ header: "hide", back_button: "arrow_only", logo_align: "right" });
  await f.open(); await f.settings(); await showAs(f, say, "A pop-up"); const p = f.editor!, when = saved ? "saved and opened again" : "not saved";
  if (saved) { await savedAsPopup(f, kit, say); await f.open(); }
  // '▶ Preview' in the top bar opens the Preview over the editor: a phone page and a desktop page side by side.
  if (!await vis(p, "[data-preview-show]").count()) await f.press(vis(p, ".builder-menu summary").first());
  await f.press(vis(p, "[data-preview-show]").first());
  const over = vis(p, "[data-preview-overlay]").first(); await over.waitFor();
  const holder = over.locator(`iframe[title="${width === 390 ? "Phone page" : "Desktop page"}"]`).first(); await holder.waitFor({ state: "attached" });
  await until(async () => await over.getAttribute("aria-busy"), b => b === null, 9000);
  const read = async () => { const page = await (await holder.elementHandle())?.contentFrame(); return page ? { top: await page.evaluate(topOf("document")).catch(() => null) as Top | null, font: await page.evaluate(fontOf("document", WORDS)).catch(() => "no answer") as string } : { top: null, font: "no page" }; };
  const shown = await still(read, r => !!r.top?.header && r.top.side === "centre" && r.font === "Roboto");
  // The older pane lives in the page too, not drawn for a person: told, not judged.
  say.note("the hidden pane .studio-preview-canvas", `in sight: ${await vis(p, ".studio-preview-canvas").count()}, ${N(await p.evaluate(topOf('document.querySelector(".studio-preview-canvas")?.contentDocument')).catch(() => "no answer"))}`);
  await f.press(over.locator("[data-overlay-close]").first()); await over.waitFor({ state: "hidden" });

  if (!saved) await savedAsPopup(f, kit, say); await layWay(f, kit, "sheet");
  const page = await visitor(kit, width, async v => { const shape = await openOffer(v, width); return { shape, top: await v.evaluate(topOf("document")) as Top, font: await v.evaluate(fontOf("document", WORDS)) as string }; });
  say.note("SIDE BY SIDE", `Preview, ${when} ${N(shown)} | visitor's page ${N(page)}`);
  say.is("the visitor's page: a sheet", "sheet", page.shape);
  say.is(`the Preview, ${when}: the header`, page.top.header, shown.top?.header);
  say.is(`the Preview, ${when}: the logo and its place`, [page.top.logo, page.top.side], [shown.top?.logo, shown.top?.side]);
  say.is(`the Preview, ${when}: the font`, page.font, shown.font);
  await f.close();
});

/* ================= B: 9B, 9C, 9D ================= */
/** The message of a Save: three points of it lie inside the window with nothing over them. */
const SIGHT = `(()=>{ const e=document.querySelector("#lg-section-error"); if(!e||e.hidden||!e.checkVisibility()||!e.innerText.trim()) return "no words"; const r=e.getBoundingClientRect(), x=r.x+r.width/2;
  return [r.top+3,r.top+r.height/2,r.bottom-3].every(y=>{ const at=document.elementFromPoint(x,y); return !!at&&e.contains(at); })?"in sight":"not in sight"; })()`;
/** Frame by frame, only what changed: how far everything is scrolled, the words, the focus, the question; and the press on Save. */
const TRACE = `(()=>{ if(window.__T) return; const T=window.__T={L:[],end:false}, S=new Set([document.scrollingElement,document.body]); let last="";
  /* by its id: Save's own words change while it saves; with its row: three rows have a "Hide on this screen" */ const name=e=>!e||e===document.body?"nothing":e.tagName.toLowerCase()+(e.id?"#"+e.id:" "+(e.getAttribute("aria-label")||(e.innerText||"").trim()).slice(0,30)+(e=>e?" in "+e.getAttribute("data-insp-control").split("/").slice(0,3).join("/"):"")(e.closest('[data-insp-control^="screen-settings/look/"]')));
  const seen=()=>({ y:Math.round([...S].reduce((a,e)=>a+e.scrollTop,0)), words:${SIGHT}, focus:name(document.activeElement), asks:[...document.querySelectorAll("button")].some(b=>/^\\s*Save for all\\s*$/.test(b.textContent)&&b.checkVisibility()) });
  const step=(press)=>{ const s=seen(), j=JSON.stringify(s); if(press===true||j!==last){ last=j; T.L.push({ t:Math.round(performance.now()), press:press===true, ...s }); } };
  document.addEventListener("scroll",e=>S.add(e.target===document?document.scrollingElement:e.target),true); document.addEventListener("click",e=>{ if(e.target.closest?.("#lg-section-save")) step(true); },true);
  const loop=()=>{ if(T.end) return; step(); requestAnimationFrame(loop); }; loop(); })()`;
interface Step { t: number; press: boolean; y: number; words: string; focus: string; asks: boolean }
const trace = (p: Page) => p.evaluate("window.__T.L") as Promise<Step[]>;
/** How often the page moved after `from`: changes of place closer than 250 ms to each other are one move. */
function moves(L: Step[], from: number): number { let n = 0, at = -Infinity; L.forEach((s, i) => { if (i && s.y !== L[i - 1]!.y && s.t > from) { if (s.t - at > 250) n++; at = s.t; } }); return n; }
/** Nothing of all this changed for 1 s. */
const atRest = (p: Page) => until(() => p.evaluate("performance.now()-window.__T.L.at(-1).t") as Promise<number>, ms => ms > 1000, 9000);

/** The choice pressed last before Save: what had the focus last before the press, Save itself and the question's own buttons left out. */
const lastChoice = (L: Step[]) => L.filter(s => !s.asks && s.focus !== "nothing" && !s.focus.includes("#lg-section-save")).at(-1)?.focus;
/** The focus ends there and stays there to the end of the watch. */
const focusStays = (choice: string, end: Step, later: Step[]) => [end, ...later].every(s => s.focus === choice);
/** The choice unsavedChoice() picks, as TRACE names it: for a trace that doesn't hold the step. */
const PICKED = `button ${setting("header").choices[0]!.name.slice(0, 30)} in screen-settings/look/header`;

interface Refused { choice: string; from: "the trace" | "the name of the choice picked"; status: number[]; since: Step[]; press: Step; end: Step; back: number; later: Step[] }
/** One press on Save that is refused, watched until 1 s of rest, and 2.5 s more. */
async function refused(f: Funnel, kit: Kit): Promise<Refused> {
  const p = f.editor!, from = kit.sent.length, mine = () => kit.sent.slice(from).filter(s => s.method !== "GET" && /\/dyn\/l12\/flow/.test(s.path)).map(s => s.status), before = (await trace(p)).length;
  await f.press(vis(p, "#lg-section-save").first());
  const all = vis(p, "button").filter({ hasText: /^\s*Save for all\s*$/ }).first(); let answered = false;
  await until(async () => { if (!answered && !mine().length && await all.count().catch(() => 0)) answered = await f.press(all).then(() => true, () => false); return mine().length; }, n => n > 0, 14_000);
  await until(() => p.evaluate(SIGHT) as Promise<string>, s => s !== "no words", 5000); await nap(200); await atRest(p);
  const L = await trace(p), i = L.findIndex((s, n) => n >= before && s.press); if (i < 0) throw new Error("the press on Save wasn't seen by the page");
  const since = L.slice(i), press = since[0]!, end = since.at(-1)!;
  // The focus is back = the last change of the focus or of the question.
  const back = since.reduce((t, s, n) => n && (s.focus !== since[n - 1]!.focus || s.asks !== since[n - 1]!.asks) ? s.t : t, press.t);
  await nap(2500); const choice = lastChoice(L.slice(0, i));
  return { choice: choice ?? PICKED, from: choice ? "the trace" : "the name of the choice picked", status: mine(), since, press, end, back, later: (await trace(p)).slice(L.length) };
}
function judge(say: Said, what: string, r: Refused, most = 1) {
  const t = (n: number) => n - r.press.t, words = r.since.find((s, i) => i && s.words !== "no words" && r.since[i - 1]!.words === "no words");
  say.note(`${what}: how it went, ms after the press`, `asked ${r.since.some(s => s.asks)}, focus back ${t(r.back)}, words ${words ? `${t(words.t)} ${words.words}` : `there already, ${r.press.words}`}, ` + r.since.filter((s, i) => !i || s.y !== r.since[i - 1]!.y).slice(-5).map(s => `${t(s.t)}:y${s.y}`).join(" "));
  say.is(`${what}: refused, written once`, [400], r.status);
  say.is(`${what}: at rest, the words are in sight`, "in sight", r.end.words);
  say.is(`${what}: they stay in sight`, "in sight", (r.later.at(-1) ?? r.end).words, r.end.words === "in sight" && r.later.every(s => s.words === "in sight"));
  const n = moves(r.since, r.back); say.is(`${what}: moves of the page after the focus is back`, most ? "0 or 1" : "0", String(n), n <= most);
  say.is(`${what}: it doesn't move again`, 0, moves([r.end, ...r.later], r.end.t));
  say.note(`${what}: the choice pressed last before Save comes from`, r.from); say.is(`${what}: the choice pressed last before Save is the one picked`, PICKED, r.choice);
  say.is(`${what}: the focus ends on the choice pressed last before Save and stays there`, r.choice, [...new Set([r.end, ...r.later].map(s => s.focus))].join(" > "), focusStays(r.choice, r.end, r.later));
}
/** An unsaved choice, the server refusing, the watch laid. */
async function unsavedChoice({ kit, say, funnel }: Case): Promise<Funnel> {
  const f = await funnel(); await f.open(); await f.settings(); await f.pick(say, "header", setting("header").choices[0]!); refuseSaves(kit); await f.editor!.evaluate(TRACE); return f;
}
pressed("9B", "a refused Save shows its words, twice", async c => {
  const f = await unsavedChoice(c); judge(c.say, "first", await refused(f, c.kit)); judge(c.say, "second", await refused(f, c.kit)); await f.close();
});
for (const late of [1500, 0]) pressed("9C", late ? "the answer comes 1.5 s late" : "the answer comes at once", async c => {
  const f = await unsavedChoice(c);
  if (late) await f.editor!.route(u => /\/dyn\/l12\/flow/.test(u.pathname), async r => { if (r.request().method() !== "GET") await nap(late); await r.fallback(); });
  const r = await refused(f, c.kit); judge(c.say, late ? "late" : "at once", r);
  const words = r.since.find((s, i) => i && s.words !== "no words" && r.since[i - 1]!.words === "no words");
  if (late) c.say.is("the words came after the focus was back", "after", words ? words.t > r.back ? "after" : "before" : "no words"); else c.say.note("the words came", words ? `${words.t - r.back} ms after the focus was back` : "no words");
  await f.close();
});
pressed("9D", "words in sight already: the page stands still", async c => {
  if (c.width === 390) return c.say.note("not judged at 390", "the order asks for 1280");
  const f = await unsavedChoice(c), p = f.editor!, first = await refused(f, c.kit); c.say.note("the first refusal: the words", first.end.words);
  if (await p.evaluate(SIGHT) !== "in sight") { await p.locator("#lg-section-error").first().scrollIntoViewIfNeeded(); await atRest(p); }
  c.say.is("before the press: the words are in sight", "in sight", await p.evaluate(SIGHT));
  const r = await refused(f, c.kit); judge(c.say, "again", r, 0); c.say.is("again: moves of the page since the press, all counted", 0, moves(r.since, r.press.t)); await f.close();
});

/* ================= the visitor's page, letter for letter ================= */
/** What changes from run to run gets a name: the ids of this funnel, other ids by their form, times, the running numbers of the test's own names. */
function plain(html: string, ids: Record<string, string>): string {
  for (const [name, id] of Object.entries(ids)) if (id) html = html.split(id).join(`<${name}>`);
  return html.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>").replace(/\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d+)?(Z|\+00:00)?/g, "<time>").replace(/\b1[6-9]\d{8}(\d{3})?\b/g, "<time>")
    .replace(/\bnonce(=|-)("?)[\w+/=-]+/g, "nonce$1$2<nonce>").replace(/\b(Screens|Funnel|Theme|Sheet) \d+/g, "$1 <n>");
}
const firstDifference = (a: string, b: string) => { if (a === b) return "the same"; let i = 0; while (a[i] === b[i]) i++; return `at ${i}: ${JSON.stringify(a.slice(Math.max(0, i - 50), i + 60))} / ${JSON.stringify(b.slice(Math.max(0, i - 50), i + 60))}`; };
pressed("VISITOR", "the visitor's page, letter for letter", async ({ kit, width, say }) => {
  const out = process.env.D2_VISITOR_OUT, s = new InFunnel(kit, width);
  const page = async (what: string, ids: Record<string, string>, on: (v: Page) => Promise<unknown>) => {
    const once = async () => { const v = watched(await kit.open(width, tall(width))); try {
      await v.emulateMedia({ reducedMotion: "reduce" }); const a = await v.goto(`${VISITOR}/lg`), sent = await a!.text(); if (a!.status() !== 200) throw new Error(`the visitor's page answers ${a!.status()}`);
      await on(v); await settle(v); await v.waitForTimeout(500); return { sent: plain(sent, ids), drawn: plain(await v.content(), ids) }; } finally { await v.context().close(); } };
    const a = await once(), b = await once();
    for (const k of ["sent", "drawn"] as const) {
      const d = firstDifference(a[k], b[k]); say.is(`${what}, ${k}: two visits give the same letters`, "the same", d); say.note(`${what}, ${k}`, `${a[k].length} letters`);
      if (out) appendFileSync(out, `\n===== ${what} | ${width} | ${k} =====\n${a[k].replace(/></g, ">\n<")}\n`);
    }
  };
  const f = await Funnel.make(kit, width, { header: "hide", back_button: "arrow_only", background: "role", background_role: "accent" });
  await page("an ordinary screen with its own row", { quote: f.q.id, funnel: f.q.funnel, variant: f.q.variant, first: f.q.sections[0]!, middle: f.middle, last: f.q.sections[2]! }, async v => {
    const next = vis(v, "button").filter({ hasText: /^\s*Continue\s*$/ }).first(); await next.waitFor(); await settle(v); await (width === 390 ? next.tap() : next.click());
    await v.locator(`[data-lg-section-id="${f.middle}"]`).filter({ visible: true }).first().waitFor();
  });
  for (const shape of ["sheet", "card"]) {
    const at = await s.place({ shape, theme: { shape, font: "roboto" } }); kit.live(at);
    const theme = String(JSON.stringify(kit.database.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(at.funnel) ?? {}).match(/theme_id\W+([\w-]{6,})/)?.[1] ?? "");
    await page(`a pop-up that opens as a ${shape}`, { quote: at.id, funnel: at.funnel, variant: at.variant, start: at.start, popup: at.popup, theme }, async v => { say.is(`it opens as a ${shape}`, shape, await openOffer(v, width)); });
  }
  say.note("written to", out ?? "nowhere: D2_VISITOR_OUT isn't set"); await s.done();
});

/* ================= the rulers can go red ================= */
pressed("PLANT", "each ruler sees a planted fault", async ({ kit, width, say }) => {
  const f = await Funnel.make(kit, width, null); await f.open(); const p = f.editor!, top = () => p.evaluate(topOf(FRAME)) as Promise<Top>;
  const plant = async <V>(css: string, read: () => Promise<V>): Promise<V> => { await p.evaluate(`(()=>{ const D=${FRAME}, s=D.createElement("style"); s.id="plant"; s.textContent=${JSON.stringify(css)}; D.head.append(s); })()`); await nap(150);
    try { return await read(); } finally { await p.evaluate(`${FRAME}.querySelector("#plant")?.remove()`); await nap(100); } };
  const whole: Top = { header: true, logo: true, side: "centre", back: "words" }; say.is("the canvas, nothing planted", whole, await canvasTop(p, whole));
  say.is("planted: no header", false, (await plant(".lg-frame-header{display:none!important}", top)).header);
  say.is("planted: the logo pushed to the left", "left", (await plant(".lg-frame-header img{transform:translateX(-40px)!important}", top)).side);
  say.is("planted: no Back", "hidden", (await plant("[data-lg-back]{display:none!important}", top)).back);
  const behind = () => p.evaluate(behindOf(FRAME, f.middle)) as Promise<Behind>;
  say.is("nothing planted: no Accent behind", false, (await behind()).behind);
  say.is("planted: Accent behind the section", true, (await plant(`body{background:${(await behind()).accent}!important}`, behind)).behind);
  const font = () => p.evaluate(fontOf(FRAME, WORDS)) as Promise<string>, was = await font();
  say.is("planted: another font", ["Courier New", true], [await plant('*{font-family:"Courier New"!important}', font), was !== "Courier New"]);

  await p.evaluate(TRACE); // the words by hand: only the ruler is tried here
  await p.evaluate(`(()=>{ const e=document.querySelector("#lg-section-error"); e.textContent="Words by hand"; e.hidden=false; e.style.cssText="position:fixed!important;top:40%;left:10%;z-index:2147483647;transform:none"; document.body.append(e); })()`); await nap(200);
  say.is("the words, nothing planted", "in sight", await p.evaluate(SIGHT));
  await p.evaluate(`document.querySelector("#lg-section-error").style.top="300%"`); say.is("planted: the words below the window", "not in sight", await p.evaluate(SIGHT));
  const from = await p.evaluate(`(()=>{ const d=document.createElement("div"); d.id="tall"; d.style.cssText="position:fixed;top:0;left:0;width:50px;height:50px;overflow:auto"; d.innerHTML='<div style="height:900px"></div>'; document.body.append(d); document.activeElement?.blur(); return performance.now(); })()`) as number;
  for (let i = 1; i <= 2; i++) { await p.evaluate(`document.querySelector("#tall").scrollTop=${i * 60}`); await nap(600); }
  say.is("planted: two moves are counted as two", 2, moves(await trace(p), from));
  await p.evaluate(`(()=>{ const b=document.createElement("button"); b.textContent="Choice by hand"; document.body.append(b); b.focus(); })()`); await nap(200);
  const calm = await trace(p), chosen = lastChoice(calm) ?? "none"; say.is("the focus on a choice, nothing planted", ["button Choice by hand", true], [chosen, focusStays(chosen, calm.at(-1)!, [])]);
  await p.evaluate(`(()=>{ const b=document.createElement("button"); b.textContent="Elsewhere"; document.body.append(b); b.focus(); })()`); await nap(200);
  say.is("planted: the focus elsewhere is told", true, (await trace(p)).at(-1)!.focus.includes("Elsewhere"));
  say.is("planted: the focus taken away after the refusal is caught", false, focusStays(chosen, calm.at(-1)!, (await trace(p)).slice(calm.length)));
  const html = plain(`<p id="${f.q.id}">Words</p>`, { quote: f.q.id }); say.is("planted: one letter differs", true, firstDifference(html, html.replace("Words", "Wards")) !== "the same");
  await f.close();
});
