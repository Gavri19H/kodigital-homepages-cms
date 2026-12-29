// T323, the five rows of Screen settings that are saved with the funnel: Header, Logo, Logo alignment, Back button, Background.
// Written blind, from the batch page and its cases. One funnel of three screens with a logo and Back; the middle one is changed.
import type { Locator, Page } from "playwright";
import { EDITOR, VISITOR, openKit, type Obj } from "./t02-nothing-lost";
import { settle } from "./dyn-t247-pieces";
import { leaving, questions, watched } from "./dyn-t323-asked";

export const WIDTHS = [390, 1280] as const;
export const N = JSON.stringify;
export type Kit = Awaited<ReturnType<typeof openKit>>;
export type Key = "header" | "logo" | "logo-alignment" | "back-button" | "background";
export interface Seen { screen: string; words: string; header: boolean; logo: boolean; side: string; call: boolean; back: string; colour: string; image: string; nums: string }
export interface Walk { first: Seen; middle: Seen; last: Seen; again: Seen; firstAgain: Seen | null; edges: Record<string, string>; pictures: number }

/** One row of the panel: its name, its case, its field in flow.screens, and what each choice stores and draws. */
export interface Choice { name: string; stored: Obj; draws: Partial<Seen>; kind?: "colour" | "image" }
export interface Setting { id: string; key: Key; name: string; fields: string[]; choices: Choice[] }
export const ROLE = "brand_primary", PICTURE = "hero.webp";
export const SETTINGS: Setting[] = [
  { id: "T323.1-1", key: "back-button", name: "Back button", fields: ["back_button"], choices: [
    { name: "Arrow only", stored: { back_button: "arrow_only" }, draws: { back: "arrow" } },
    { name: "Hide on this screen", stored: { back_button: "hide" }, draws: { back: "hidden" } }] },
  { id: "T323.1-3", key: "background", name: "Background", fields: ["background", "background_role", "background_media"], choices: [
    { name: "A theme colour", stored: { background: "role", background_role: ROLE }, draws: {}, kind: "colour" },
    { name: "An image", stored: { background: "image", background_media: PICTURE }, draws: { image: "picture" }, kind: "image" }] },
  { id: "T323.1-4", key: "header", name: "Header", fields: ["header"], choices: [
    { name: "Hide on this screen", stored: { header: "hide" }, draws: { header: false, logo: false } }] },
  // Tried in a header that also holds a call button: a header with nothing in it but the logo takes no room without it.
  { id: "T323.1-5", key: "logo", name: "Logo", fields: ["logo"], choices: [
    { name: "Hide on this screen", stored: { logo: "hide" }, draws: { header: true, call: true, logo: false } }] },
  // The theme draws Centre, so Centre comes last: each press changes what is drawn.
  { id: "T323.1-6", key: "logo-alignment", name: "Logo alignment", fields: ["logo_align"], choices: [
    { name: "Right", stored: { logo_align: "right" }, draws: { logo: true, side: "right" } },
    { name: "Left", stored: { logo_align: "left" }, draws: { logo: true, side: "left" } },
    { name: "Centre", stored: { logo_align: "center" }, draws: { logo: true, side: "centre" } }] },
];
export const setting = (key: Key) => SETTINGS.find(s => s.key === key)!;
/** What the middle screen holds beside the five rows, stored before the first press: nothing of it may change. */
export const BESIDE = { counter_number: 5, keep_on_top: "none" };

/** Prints one line per check; the red ones come together at the end. */
export class Lines {
  bad: string[] = [];
  constructor(readonly id: string, readonly width: number) {}
  is(what: string, wanted: unknown, saw: unknown, ok = N(wanted) === N(saw)) {
    const word = (v: unknown) => typeof v === "string" ? v : N(v) ?? "nothing";
    const s = `T323 | ${this.id} | ${what} ${this.width} | wanted ${word(wanted)} | saw ${word(saw)} | ${ok ? "ok" : "WRONG: " + what}`.replace(/\s+/g, " ").slice(0, 900);
    process.stdout.write(s + "\n"); if (!ok) this.bad.push(s); return ok;
  }
  note(what: string, words: string) { process.stdout.write(`T323 | ${this.id} | ${what} ${this.width} | ${words}\n`.slice(0, 900)); }
  end() { this.bad.push(...questions()); if (this.bad.length) throw new Error(this.bad.join("\n")); }
}

/** In the page: what stands on the screen that is shown. `doc` = the document's expression. */
const measure = (doc: string) => `(()=>{ const D=${doc}; if(!D||!D.body) return null; const W=D.defaultView, css=e=>W.getComputedStyle(e);
  const vis=e=>!!e&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1&&e.getBoundingClientRect().height>1;
  const all=q=>[...D.querySelectorAll(q)], one=q=>all(q).find(vis), R=e=>{ if(!e) return "-"; const b=e.getBoundingClientRect(); return [b.left,b.top+W.scrollY,b.width,b.height].map(Math.round).join(","); };
  const section=one("[data-lg-section-id]"), header=one(".lg-frame-header"), pic=header&&[...header.querySelectorAll("img")].find(vis);
  let side="none"; if(pic){ const h=header.getBoundingClientRect(), i=pic.getBoundingClientRect(), l=i.left-h.left, r=h.right-i.right; side=Math.abs(l-r)<=4?"centre":l<r?"left":"right"; }
  const button=one("[data-lg-back]"), words=button?(button.innerText||"").trim():"", sign=!!button&&(!!button.querySelector("svg")||/[\\u2190\\u2039<]/.test(words));
  const back=!button?"hidden":/[a-z]/i.test(words)?"words":sign?"arrow":"empty";
  const root=D.querySelector("#lg-funnel-root"), layer=D.querySelector('[data-frame-region="background"]'), under=[layer,root,D.body].filter(Boolean);
  const colour=under.map(e=>css(e).backgroundColor).find(c=>c!=="rgba(0, 0, 0, 0)"&&c!=="transparent")||"none";
  const image=under.some(e=>/${PICTURE.replace(".", "\\.")}/.test(css(e).backgroundImage))||all(".lg-frame-bg-img").some(e=>vis(e)&&/${PICTURE.replace(".", "\\.")}/.test(e.outerHTML+css(e).backgroundImage))?"picture":"none";
  let text=section?(section.innerText||"").replace(/\\s+/g," ").trim():""; if(section&&button&&words&&section.contains(button)) text=text.replace(words,"").replace(/\\s+/g," ").trim(); const parts=section?[...section.querySelectorAll("h1,h2,p,button")].filter(vis):[];
  const steps=all('.lg-frame-header-counter,[data-lg-dyn-progress],[data-frame-region="progress"]').filter(vis).map(e=>R(e)+" "+(e.innerText||"").replace(/\\s+/g," ").trim());
  return {screen:section?section.getAttribute("data-lg-section-id"):"",words:text,header:!!header,logo:!!pic,side,call:!!one(".lg-frame-header-cta"),back,colour,image,
    nums:["header "+R(header),"logo "+R(pic),"back "+R(button),"parts "+parts.map(R).join(" "),"steps "+steps.join(" / ")].join("; ")}; })()`;
const FRAME = `[...document.querySelectorAll("iframe")].find(e=>e.id==="lg-studio-canvas-frame"||e.name==="lg-studio-canvas-frame")?.contentDocument`;
/** The value of the theme's colour as this document knows it. */
const themeColour = (doc: string) => `(()=>{ const D=${doc}, r=D.querySelector("#lg-funnel-root")||D.body, x=D.createElement("i"); x.style.cssText="position:absolute;background-color:var(--lg-role-${ROLE})"; r.append(x);
  const c=D.defaultView.getComputedStyle(x).backgroundColor; x.remove(); return c; })()`;
/** The lowest 8 x 8 px of the window that only the screen's background fills. */
const BARE = `(()=>{ const D=document, own=e=>e===D.documentElement||e===D.body||e.id==="lg-funnel-root"||e.closest('[data-frame-region="background"],.lg-frame-bg-img');
  const clear=e=>{ const c=getComputedStyle(e); return /^rgba\\(.*, 0\\)$|^transparent$/.test(c.backgroundColor)&&c.backgroundImage==="none"&&!/^(IMG|SVG|BUTTON|INPUT|A)$/i.test(e.tagName)&&![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()); };
  const bare=(x,y)=>{ for(const e of D.elementsFromPoint(x,y)){ if(own(e)) return true; if(!clear(e)) return false; } return true; };
  for(let y=innerHeight-12;y>0;y-=8) for(let x=2;x<innerWidth-10;x+=16) if([[0,0],[7,0],[0,7],[7,7]].every(([a,b])=>bare(x+a,y+b))) return {x,y};
  return null; })()`;
const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
const TITLE: Obj = { type: "QuestionHeadline", question_id: "title", bind: "section_headline" };
const words = (text: string): Obj => ({ type: "TextBlock", question_id: "words", props: { role: "body", text } });
const NEXT: Obj = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
export const PANEL = '[data-insp-entry="screen-settings"]';
let made = 0;

export class Funnel {
  editor: Page | null = null;
  private constructor(readonly kit: Kit, readonly width: number, readonly q: Awaited<ReturnType<Kit["quote"]>>, readonly number: number) {}
  /** `screen` = what the middle screen holds; null = a funnel that never had a row for any screen. */
  static async make(kit: Kit, width: number, screen: Obj | null, call = false): Promise<Funnel> {
    const q = await kit.quote(`Screens ${++made}`, ["First screen", "Middle screen", "Last screen"].map(headline => ({ headline, parts: [TITLE, words(`Words of the ${headline.toLowerCase()}`), NEXT] })));
    await kit.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: { version: 1, template: "centered",
      header: { enabled: true, logo_source: "manual", logo_media_id: PICTURE, logo_align: "center", logo_size: "m", ...(call && { cta: { enabled: true, label: "Call us", href: null, tel: "5550100" } }) },
      back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    const row = Number((kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id) as Obj).id);
    const f = new Funnel(kit, width, q, row);
    if (screen) {
      await f.seed({ ...BESIDE, ...screen });
      await kit.send("PUT", `/dyn/l6/progress?quote=${row}`, { sections: { hide_unmapped: false, hide_on: [f.middle], segments: [{ label: "Steps", screens: q.sections }] } });
    }
    kit.live(q); return f;
  }
  get middle() { return this.q.sections[1]!; }
  /** Seeds only ("saved before"): the panel is never helped with it. */
  seed(screen: Obj) { return this.kit.send("PUT", `/dyn/l12/flow?quote_id=${this.q.id}`, { v: 1, screens: [{ section: this.middle, ...screen }] }); }

  /* ---------- the store ---------- */
  area(name: "flow" | "progress"): Obj | null {
    const r = this.kit.database.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?").get(this.number, name) as Obj | undefined;
    return r ? JSON.parse(r.json) : null;
  }
  screens(): Obj[] { return this.area("flow")?.screens ?? []; }
  mine(): Obj { const { section: _, ...rest } = this.screens().find(s => s.section === this.middle) ?? {}; return rest; }
  /** Every table (records of the past aside) whose cells hold one of these fields. */
  places(fields: string[]): string[] {
    const db = this.kit.database, out: string[] = [];
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'leadgen%'").all() as Obj[]) {
      if (/histor|revision|version|log|audit|backup|event|template|theme|frame/i.test(name)) continue;
      const hits = (db.prepare(`SELECT * FROM "${name}"`).all() as Obj[]).filter(r => Object.values(r).some(v => typeof v === "string" && fields.some(f => v.includes(`"${f}":`))));
      for (const r of hits) out.push(name + (r.area ? ":" + r.area : ""));
    }
    return out.sort();
  }

  /** Where these fields stand now and did not before: the funnel's own frame has a "header" and a "logo_align" too. */
  added(fields: string[], before: string[]): string[] { const rest = [...before]; return this.places(fields).filter(x => { const i = rest.indexOf(x); if (i < 0) return true; rest.splice(i, 1); return false; }); }
  /** An area of the store as words, whatever the order of its keys. */
  words(name: "flow" | "progress"): string { return JSON.stringify(this.area(name), (_, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v); }

  /* ---------- the editor ---------- */
  press(l: Locator) { return this.width === 390 ? l.tap() : l.click(); }
  private vis(css: string) { return this.editor!.locator(css).filter({ visible: true }); }
  async open(section = this.middle) {
    this.editor ??= watched(await this.kit.open(this.width, this.width === 390 ? 844 : 900));
    const p = this.editor;
    await leaving(p, () => p.goto("about:blank")); await p.goto(`${EDITOR}/admin/leadgen/sections/${section}/edit?funnel=${this.q.funnel}`);
    await this.vis("[data-outline-row=part]").first().waitFor(); await p.waitForTimeout(1200);
    // The canvas shows the device this trial is about.
    const size = this.vis(`[data-canvas-switch="${this.width === 390 ? "mobile" : "desktop"}"]`).first();
    if (await size.count() && await size.getAttribute("aria-pressed") !== "true") { await this.press(size); await settle(p); await p.waitForTimeout(400); }
  }
  /** ⋯ on top, Funnel screens, Flow and screens, Screen settings, Look. */
  async settings() {
    const p = this.editor!;
    if (!await this.vis(PANEL).count()) {
      const menu = this.vis(".builder-menu summary").first(); // open already after Undo
      if (!await menu.evaluate((e: any) => !!e.closest("details")?.open)) { await this.press(menu); await p.waitForTimeout(300); }
      await this.press(p.getByText("Funnel screens", { exact: true }).filter({ visible: true }).first()); await p.waitForTimeout(500);
      const row = this.vis("[data-insp-screen=screen-settings]");
      if (!await row.count()) await this.press(this.vis("summary").filter({ hasText: "Flow and screens" }).first());
      await row.first().waitFor(); await this.press(row.first()); await this.vis(PANEL).first().waitFor(); await p.waitForTimeout(1000);
    }
    const tab = this.vis(`${PANEL} [role=tab]`).filter({ hasText: /^\s*Look\s*$/ }).first();
    if (await tab.count() && await tab.getAttribute("aria-selected") !== "true") { await this.press(tab); await p.waitForTimeout(400); }
    await this.row("header").waitFor();
  }
  row(key: string) { return this.vis(`${PANEL} [data-insp-control="screen-settings/look/${key}"]`).first(); }
  /** What the panel says: the pressed choice, for Background with its colour or its picture. */
  async says(key: string): Promise<string> {
    const row = this.row(key); if (!await row.count()) return "the row is not in sight";
    return row.evaluate((e: any) => { const v = (x: any) => x.checkVisibility() && x.getBoundingClientRect().height > 1;
      const on = [...e.querySelectorAll('[aria-pressed="true"]')].filter(v).map((b: any) => b.innerText.trim()).filter(Boolean);
      const more = [...e.querySelectorAll('[name="background_role"]')].filter((x: any) => !x.closest("[hidden]") && x.value).map((x: any) => x.value)
        .concat([...e.querySelectorAll("[data-flow-picked]")].filter((x: any) => !x.closest("[hidden]") && x.textContent.trim()).map((x: any) => x.textContent.trim()));
      const box = [...e.querySelectorAll("input:not([type=hidden])")].filter(v).filter((x: any) => !x.closest("[data-insp-own]")).map((x: any) => x.type === "checkbox" ? String(x.checked) : x.value);
      return [on.join("+") || (box.length ? "" : "none picked"), ...more, ...box].filter(Boolean).join(" "); });
  }
  /** Picks a choice as a person does. A step that can't be done is a red line with what the row shows, and the trial goes on. */
  async pick(say: Lines, key: Key, c: Choice | "Theme"): Promise<boolean> {
    const p = this.editor!, row = this.row(key), name = c === "Theme" ? "Theme" : c.name; let step = `the choice '${name}'`;
    try {
      await this.press(row.getByRole("button", { name, exact: true }).filter({ visible: true }).first()); await settle(p); await p.waitForTimeout(400);
      if (c !== "Theme" && c.kind === "colour") {
        step = "the theme colour's list"; await row.locator('select[name="background_role"]').selectOption(ROLE); await settle(p); await p.waitForTimeout(400);
      }
      if (c !== "Theme" && c.kind === "image") {
        // The row's own "Choose image" is hidden on purpose; Upload, Library and Create with AI stand in its place.
        step = "'Library' or 'Choose image' in the row"; await this.press(row.locator('[data-picture-row-action="Library"],[data-flow-pick]').filter({ visible: true }).first());
        step = `the picture ${PICTURE} in the library`; const tile = this.vis(`[data-media-pick="${PICTURE}"]`).first(); await tile.waitFor(); await this.press(tile); await settle(p); await p.waitForTimeout(600);
      }
      return true;
    } catch (e) {
      const shows = await row.evaluate((e: any) => `words: ${e.innerText} | buttons: ` + [...e.querySelectorAll("button")].map((b: any) => `${b.innerText.trim() || b.textContent.trim()}${b.checkVisibility() ? "" : " (hidden)"}${b.disabled ? " (grey)" : ""}`).join(", "), undefined, { timeout: 2000 }).catch(() => "the row is not in sight");
      say.is(`${name}: ${step} can be used`, "yes", `no: ${String(e).split("\n")[0]!.slice(0, 120)} | the row shows ${shows}`);
      await p.keyboard.press("Escape").catch(() => {}); await p.waitForTimeout(400); await this.settings();
      return false;
    }
  }
  /** The canvas once it stands still for 700 ms and is right, or as it was last seen. */
  async canvas(right: (s: Seen) => boolean = () => true, ms = 7000): Promise<Seen> {
    let last = "", since = Date.now(), s: Seen | null = null;
    for (const end = Date.now() + ms; ;) {
      s = await this.editor!.evaluate(measure(FRAME)).catch(() => null) as Seen | null;
      const now = N(s); if (now !== last) { last = now; since = Date.now(); }
      if (s && Date.now() - since >= 700 && (right(s) || Date.now() > end)) return s;
      if (Date.now() > end + 3000) { if (s) return s; throw new Error("the canvas shows nothing that can be read"); }
      await nap(100);
    }
  }
  themeColour(where: "canvas" | Page) { return (where === "canvas" ? this.editor!.evaluate(themeColour(FRAME)) : where.evaluate(themeColour("document"))) as Promise<string>; }
  /** The menu that holds this button, opened by what a person presses for it: "" when it is in sight then. */
  private async openMenu(way: "undo" | "redo"): Promise<string> {
    for (const b of await this.editor!.locator(`[data-studio-act="${way}"]`).all()) {
      const at = (await b.evaluateHandle((b: any) => {
        for (let e = b.parentElement; e; e = e.parentElement) {
          const at = e.tagName === "DETAILS" ? !e.open && e.querySelector(":scope > summary")
            : !e.checkVisibility() && (e.id && b.ownerDocument.querySelector(`[aria-controls="${e.id}"],[popovertarget="${e.id}"]`) || e.previousElementSibling?.matches("button") && e.previousElementSibling);
          if (at && at.checkVisibility()) return at;
        }
        return null;
      })).asElement();
      if (!at) continue;
      await (this.width === 390 ? at.tap() : at.click()); await settle(this.editor!);
      if (await b.isVisible()) return "";
    }
    return "no button in sight, no menu that shows it";
  }
  /** Undo or Redo as a person does it: the button in sight, else the menu's line, else the keys. `how` = by which; `no` = why none worked. */
  async step(way: "undo" | "redo", key: Key): Promise<{ how: string; no: string }> {
    const p = this.editor!, b = this.vis(`[data-studio-act="${way}"]`).first();
    const state = async () => { await this.settings(); return N([await this.says(key), await this.canvas()]); };
    const was = await state(), inSight = await b.count() > 0;
    let no = inSight ? "" : await this.openMenu(way);
    if (!no && await b.isDisabled()) no = "its button is grey";
    if (!no) { await this.press(b); await settle(p); await p.waitForTimeout(900); await this.settings(); return { how: inSight ? "the button in sight" : "the menu's line", no: "" }; }
    // The keys, with the keyboard's place outside every box and list.
    await p.evaluate(() => (globalThis as any).document.activeElement?.blur());
    const keys = way === "undo" ? "Control+z" : "Control+Shift+z";
    await p.keyboard.press(keys); await settle(p);
    for (const end = Date.now() + 3000; Date.now() < end; await p.waitForTimeout(200)) if (await state() !== was) return { how: `the keys ${keys} (${no})`, no: "" };
    return { how: "", no: `${no}; ${keys} changed nothing` };
  }
  /** Save as a person does. What was written to the funnel's screens since the press; [] = the page wrote nothing within 12 s. */
  async save(): Promise<{ status: number; path: string }[]> {
    const p = this.editor!, from = this.kit.sent.length, flow = () => this.kit.sent.slice(from).filter(s => /\/dyn\/l12\/flow/.test(s.path));
    const button = this.vis("#lg-section-save").first(); if (await button.isDisabled()) return [];
    await this.press(button);
    const all = this.vis("button").filter({ hasText: /^\s*Save for all\s*$/ }).first();
    let answered = false; // one answer only: a second press could write twice by the test's own doing
    for (const end = Date.now() + 12_000; Date.now() < end && !flow().length;) { if (!answered && await all.count().catch(() => 0)) answered = await this.press(all).then(() => true, () => false); await p.waitForTimeout(150); }
    await p.waitForTimeout(1500); // the page loads itself again after a stored save
    return flow().map(s => ({ status: s.status, path: s.path.split("?")[0]! }));
  }

  /* ---------- the visitor ---------- */
  private async at(p: Page, section: string): Promise<Seen> {
    await p.locator(`[data-lg-section-id="${section}"]`).filter({ visible: true }).first().waitFor();
    let last = "", since = Date.now();
    for (const end = Date.now() + 5000; ;) {
      const s = await p.evaluate(measure("document")) as Seen, now = N(s);
      if (now !== last) { last = now; since = Date.now(); }
      if (Date.now() - since >= 500 || Date.now() > end) return s;
      await nap(80);
    }
  }
  /** A spot of the window where nothing lies on the screen's background, as it is painted: the lowest one, leftmost first. "covered" = there is none (at 390 the card reaches both edges). */
  private async edge(p: Page) {
    const at = await p.evaluate(BARE) as { x: number; y: number } | null;
    return at ? `${at.x},${at.y} ` + (await p.screenshot({ clip: { ...at, width: 8, height: 8 }, animations: "disabled" })).toString("base64") : "covered";
  }
  /** First, middle, last, Back to the middle, Back to the first where the middle has a Back. */
  async visit(colour?: (p: Page) => Promise<unknown>): Promise<Walk> {
    const p = watched(await this.kit.open(this.width, this.width === 390 ? 844 : 900)), edges: Record<string, string> = {}; let pictures = 0;
    p.on("request", r => { if (r.url().includes(PICTURE)) pictures++; });
    try {
      const [a, b, c] = this.q.sections as [string, string, string];
      const on = () => this.press(p.locator("[data-lg-section-id]").filter({ visible: true }).getByRole("button", { name: "Continue" }).first());
      const back = () => this.press(p.locator("[data-lg-back]").filter({ visible: true }).first());
      await p.goto(`${VISITOR}/lg`); const first = await this.at(p, a); edges.first = await this.edge(p);
      await on(); const middle = await this.at(p, b); edges.middle = await this.edge(p); await colour?.(p);
      await on(); const last = await this.at(p, c); edges.last = await this.edge(p);
      await back(); const again = await this.at(p, b); edges.again = await this.edge(p);
      let firstAgain: Seen | null = null;
      if (again.back !== "hidden") { await back(); firstAgain = await this.at(p, a); edges.firstAgain = await this.edge(p); }
      return { first, middle, last, again, firstAgain, edges, pictures };
    } finally { await p.context().close(); }
  }
  async close() { await this.editor?.context().close(); this.editor = null; }
}

/* ---------- what is compared ---------- */
const part = (s: Seen, of: Partial<Seen>) => Object.fromEntries(Object.keys(of).map(k => [k, s[k as keyof Seen]]));
/** What a choice must draw; the rest of the screen's look stays as it was before the press. */
export const wanted = (before: Seen, c: Choice, colour: string): Partial<Seen> => {
  const { header, logo, side, call, back, image } = before, own: Partial<Seen> = { header, logo, side, call, back, image, words: before.words, ...c.draws };
  if (!own.logo) own.side = "none";
  if (c.kind === "colour") own.colour = colour; else if (c.kind !== "image") own.colour = before.colour;
  return own;
};
export const fits = (s: Seen, w: Partial<Seen>) => N(part(s, w)) === N(w);
export function drawn(say: Lines, what: string, s: Seen, w: Partial<Seen>) { say.is(what, w, part(s, w)); }
/** The screens before and after the changed one: place, size, colour, words, numbers. */
export function neighbours(say: Lines, what: string, was: Walk, now: Walk) {
  say.is(`${what}: the screen before as it was`, was.first, now.first);
  say.is(`${what}: the next screen as it was`, was.last, now.last);
  if (now.firstAgain && was.firstAgain) say.is(`${what}: the screen before, after going Back, as it was`, was.firstAgain, now.firstAgain);
  say.is(`${what}: the edge of the window on the other screens painted as it was`, [true, true], [was.edges.first === now.edges.first, was.edges.last === now.edges.last]);
}
/** Funnels saved before, drawn by the start version 44786ac7a: "<key> <width>" -> its numbers. Filled from the run on that version. */
export const BEFORE: Record<string, string> = {
  "no screen row 390": "header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8 || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Back button Arrow only 390": "header logo centre back arrow rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,88,44,44; parts 21,177,348,25 21,214,348,19 35,259,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Back button Hide on this screen 390": "header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,133,348,25 21,170,348,19 35,215,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Background A theme colour 390": "header logo centre back words rgb(27, 58, 92) none header 0,0,390,64; logo 171,16,48,32; back 24,88,34,44; parts 21,177,348,25 21,214,348,19 35,259,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Background An image 390": "header logo centre back words rgb(245, 247, 250) picture header 0,0,390,64; logo 171,16,48,32; back 24,88,34,44; parts 21,177,348,25 21,214,348,19 35,259,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Header Hide on this screen 390": "no header no logo back words rgb(245, 247, 250) none header -; logo -; back 24,24,34,44; parts 21,113,348,25 21,150,348,19 35,195,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Logo Hide on this screen 390": "no header no logo back words rgb(245, 247, 250) none header -; logo -; back 24,24,34,44; parts 21,113,348,25 21,150,348,19 35,195,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Logo alignment Right 390": "header logo right back words rgb(245, 247, 250) none header 0,0,390,64; logo 318,16,48,32; back 24,88,34,44; parts 21,177,348,25 21,214,348,19 35,259,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Logo alignment Left 390": "header logo left back words rgb(245, 247, 250) none header 0,0,390,64; logo 24,16,48,32; back 24,88,34,44; parts 21,177,348,25 21,214,348,19 35,259,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Logo alignment Centre 390": "header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,88,34,44; parts 21,177,348,25 21,214,348,19 35,259,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back -; parts 21,157,348,25 21,194,348,19 35,239,320,52; steps 0,80,390,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,390,64; logo 171,16,48,32; back 24,112,34,44; parts 21,201,348,25 21,238,348,19 35,283,320,52; steps 0,80,390,8",
  "Back button Arrow only 1280": "header logo centre back arrow rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,88,44,44; parts 477,201,326,36 477,255,326,19 480,300,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
  "Back button Hide on this screen 1280": "header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,157,326,36 477,211,326,19 480,256,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
  "Background A theme colour 1280": "header logo centre back words rgb(27, 58, 92) none header 0,0,1280,64; logo 616,16,48,32; back 454,88,34,44; parts 477,201,326,36 477,255,326,19 480,300,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
  "Background An image 1280": "header logo centre back words rgb(245, 247, 250) picture header 0,0,1280,64; logo 616,16,48,32; back 454,88,34,44; parts 477,201,326,36 477,255,326,19 480,300,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
  "Header Hide on this screen 1280": "no header no logo back words rgb(245, 247, 250) none header -; logo -; back 454,24,34,44; parts 477,137,326,36 477,191,326,19 480,236,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
  "Logo Hide on this screen 1280": "no header no logo back words rgb(245, 247, 250) none header -; logo -; back 454,24,34,44; parts 477,137,326,36 477,191,326,19 480,236,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
  "Logo alignment Centre 1280": "header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,88,34,44; parts 477,201,326,36 477,255,326,19 480,300,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
  "Logo alignment Left 1280": "header logo left back words rgb(245, 247, 250) none header 0,0,1280,64; logo 340,16,48,32; back 454,88,34,44; parts 477,201,326,36 477,255,326,19 480,300,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
  "Logo alignment Right 1280": "header logo right back words rgb(245, 247, 250) none header 0,0,1280,64; logo 892,16,48,32; back 454,88,34,44; parts 477,201,326,36 477,255,326,19 480,300,320,52; steps || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
  "no screen row 1280": "header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8 || header logo centre back hidden rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back -; parts 477,181,326,36 477,235,326,19 480,280,320,52; steps 340,80,600,8 || header logo centre back words rgb(245, 247, 250) none header 0,0,1280,64; logo 616,16,48,32; back 454,112,34,44; parts 477,225,326,36 477,279,326,19 480,324,320,52; steps 340,80,600,8",
};
/** The changed middle screen comes first, then the first and the last. */
export const numbers = (w: Walk) => [w.middle, w.first, w.last].map(s => `${s.header ? "header" : "no header"} ${s.logo ? "logo " + s.side : "no logo"} back ${s.back} ${s.colour} ${s.image} ${s.nums}`).join(" || ").replace(/\s+/g, " ").trim();
