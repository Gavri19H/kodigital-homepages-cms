// T323, the browser cases 6, 7, 8 (stars), 12, 13 (pop-up canvas) and 14 (longest panel) of crew Internal A's PRESSES.md. What is wanted comes from that page alone.
// 12 and 13 say what SHOULD be: an older fault, not repaired, so they are expected to be red.
// RUN (from api): npx vitest run --silent=false test/dyn-t323-16-press.test.ts -t "T323P-(6|7|8) "   and -t "T323P-(12|13) ", -t "T323P-14 .* 390", -t "T323P-14 .* 1280"
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { errorSays, markSays, pressed, saveSays, sectionRow, type Case, type Said } from "./helpers/dyn-t323-press";
import { drawn, Funnel, N, setting } from "./helpers/dyn-t323-screens";
import { leaving, watched } from "./helpers/dyn-t323-asked";
import { settle } from "./helpers/dyn-t247-pieces";
import { EDITOR, VISITOR, type Obj } from "./helpers/t02-nothing-lost";
import { Sheet, until, vis, type Place } from "./helpers/dyn-t323-sheet";
import { Stage } from "./helpers/dyn-t323-save";
import { control, LIB, look, mark, NINE, pick as pickRow } from "./helpers/dyn-t323-look";
import { panel, toPanel } from "./helpers/dyn-t308-page";

const FRAME = `[...document.querySelectorAll("iframe")].find(e=>e.id==="lg-studio-canvas-frame"||e.name==="lg-studio-canvas-frame")?.contentDocument`;
const TITLE: Obj = { type: "QuestionHeadline", question_id: "title", bind: "section_headline" };
const NEXT: Obj = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
const flat = (t: string) => t.replace(/\s+/g, " ").trim();

/** Save as a person does, "Save for all" when asked; the statuses of the writes of the middle section. A stored Save loads the page again: back when that is done. */
async function saveSection(f: Funnel, kit: Case["kit"]): Promise<number[]> {
  const p = f.editor!, from = kit.sent.length, mine = () => kit.sent.slice(from).filter(s => s.method !== "GET" && s.path.split("?")[0]!.endsWith(`/sections/${f.middle}`)).map(s => s.status);
  await p.evaluate("window.beforeSave = true"); await f.press(vis(p, "#lg-section-save").first());
  const all = vis(p, "button").filter({ hasText: /^\s*Save for all\s*$/ }).first(); let answered = false;
  await until(async () => { if (!answered && !mine().length && await all.count().catch(() => 0)) answered = await f.press(all).then(() => true, () => false); return mine().length; }, n => n > 0, 12_000);
  if (mine().some(s => s < 300)) await until(() => p.evaluate("!window.beforeSave && document.readyState === 'complete'").catch(() => false), v => v === true, 12_000);
  return mine();
}

/* ================= 6, 7, 8: the stars ================= */
const STARS: Obj = { type: "Rating", question_id: "stars", props: { stars: 5, size: "large" } };
interface Drawn { avatar: string; picture: boolean; stars: number; colour: string; accent: string; success: string; link: string }
/** What stands of the stars in this document; the colours of the theme as the same place knows them. */
const starsIn = (doc: string) => `(()=>{ const D=${doc}; if(!D||!D.body) return null; const css=e=>D.defaultView.getComputedStyle(e), vis=e=>e.checkVisibility()&&e.getBoundingClientRect().width>1;
  const S=[...D.querySelectorAll("[data-lg-rating-star]")].filter(vis), a=[...D.querySelectorAll("[data-lg-rating-avatar]")].find(vis), at=S[0]?.parentElement||D.body;
  const theme=n=>{ const x=D.createElement("i"); x.style.cssText="position:absolute;background-color:var(--lg-dyn-role-"+n+",var(--lg-"+n+"))"; at.append(x); const c=css(x).backgroundColor; x.remove(); return c; };
  const of=S[0]?.closest("a")||S[0]?.querySelector("a")||S[0]?.closest("[data-lg-rating],[data-component-type]")?.querySelector("a");
  return { avatar:a?a.innerText.trim():"none", picture:!!a&&(!!a.querySelector("img")||css(a).backgroundImage!=="none"), stars:S.length, colour:S[0]?css(S[0]).backgroundColor:"none", accent:theme("accent"), success:theme("success"), link:of?of.href:"none" }; })()`;

class Stars {
  constructor(readonly c: Case, readonly f: Funnel) {}
  static async make(c: Case) {
    const f = await c.funnel();
    await c.kit.send("PATCH", `/sections/${f.middle}`, { content_json: { components: [TITLE, STARS, NEXT] } });
    return new Stars(c, f);
  }
  get p() { return this.f.editor!; }
  row(id: string): Locator { return vis(this.p, `[data-insp-control="part-rating/${id}"]`).first(); }
  /** The section anew, then the stars pressed in the list of its parts. */
  async open() {
    await this.f.open();
    await this.f.press(vis(this.p, '[data-outline-qid="stars"] [data-outline-row=part]').first());
    await vis(this.p, '[data-insp-entry="part-rating"]').first().waitFor(); await settle(this.p);
  }
  /** A tab by its name, then the folds over the row, each opened by its head. How it was reached is printed. */
  async show(tab: string, id: string) {
    const b = vis(this.p, '[data-insp-entry="part-rating"] [role=tab], [data-insp-tab-btn]').filter({ hasText: new RegExp(`^\\s*${tab}\\s*$`) }).first();
    this.c.say.is(`the tab '${tab}' is in sight`, true, await b.count() > 0);
    if (await b.count() && await b.getAttribute("aria-selected") !== "true") { await this.f.press(b); await settle(this.p); }
    const all = this.p.locator(`[data-insp-entry="part-rating"] [data-insp-control="part-rating/${id}"]`), way: string[] = [];
    for (let i = 0; i < 4 && !await all.filter({ visible: true }).count(); i++) {
      const head = all.first().locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first(); if (!await head.count()) break;
      way.push(flat(await head.innerText())); await this.f.press(head); await settle(this.p);
    }
    await all.filter({ visible: true }).first().waitFor();
    this.c.say.note(`${id} is reached by`, [tab, ...way].join(" > "));
  }
  /** The choice by its button; where the row is too narrow for all of them the panel shows them as one list, then in that list. */
  async choose(id: string, name: string) {
    const list = this.row(id).locator("select[data-insp-list]").filter({ visible: true }).first();
    if (await list.count()) {
      await list.focus(); await list.selectOption({ label: name }); this.c.say.note(`${id}: '${name}' is chosen in`, "a list");
    } else await this.f.press(this.row(id).getByRole("button", { name, exact: true }).filter({ visible: true }).first());
    await settle(this.p);
  }
  async type(id: string, label: string, text: string) {
    const box = this.row(id).getByLabel(label, { exact: true }).filter({ visible: true }).first();
    await this.f.press(box); await this.p.keyboard.press("Control+A"); await this.p.keyboard.type(text); await this.p.keyboard.press("Tab"); await settle(this.p);
  }
  /** The pressed choice in words, as buttons or as the list in their place, and what stands in its text boxes. The code box of a colour of one's own is no choice. */
  async says(id: string): Promise<string> {
    return this.row(id).evaluate((e: any) => { const v = (x: any) => x.checkVisibility() && x.getBoundingClientRect().height > 1;
      return [...[...e.querySelectorAll('[data-p10-mode][aria-pressed="true"], [data-insp-option][aria-pressed="true"]')].filter(v).map((b: any) => b.innerText.trim()), ...[...e.querySelectorAll("select[data-insp-list]")].filter(v).map((x: any) => x.selectedOptions[0]?.text ?? ""),
        ...[...e.querySelectorAll("input[type=text]")].filter(v).filter((x: any) => !x.closest("[data-insp-own]") && !/^#[0-9a-f]{3,8}$/i.test(x.value)).map((x: any) => x.value)].filter(Boolean).join(" "); });
  }
  /** Every word and every box of the row, as they stand. */
  async whole(id: string): Promise<string> { return this.row(id).evaluate((e: any) => e.innerText.replace(/\s+/g, " ").trim() + " | boxes: " + [...e.querySelectorAll("input, select")].filter((x: any) => x.checkVisibility()).map((x: any) => `${x.type} ${x.tagName === "SELECT" ? x.selectedOptions[0]?.text : x.value}`).join(", ")); }
  /** The sentence under the choice, once there is one. */
  async sentence(id: string, want: string) {
    return until(async () => flat((await vis(this.row(id), "[role=status]").allInnerTexts()).join(" ")), s => s === want);
  }
  canvas(right: (d: Drawn) => boolean): Promise<Drawn> { return until(() => this.p.evaluate(starsIn(FRAME)).catch(() => null) as Promise<Drawn>, d => !!d && right(d), 7000); }
  stored(): Obj { return sectionRow(this.c.kit, this.f.middle).content_json.components.find((x: Obj) => x.question_id === "stars"); }
  /** Save as a person does; the statuses of the writes of this section. */
  async save(): Promise<number[]> {
    const { kit, say } = this.c;
    const on = await saveSays(this.p); say.is("Save is on", "on", `${on.on ? "on" : "off"} "${on.words}"`, on.on); say.note("the mark at the top", await markSays(this.p) || "none"); if (!on.on) return [];
    const wrote = await saveSection(this.f, kit);
    say.note("the message after Save", await errorSays(this.p).catch(() => "") || "none");
    return wrote;
  }
  /** The visitor's page by itself: from the first screen to the one with the stars. */
  async visit<T>(run: (p: Page, d: Drawn) => Promise<T>): Promise<T> {
    const { kit, width } = this.c, p = watched(await kit.open(width, width === 390 ? 844 : 900));
    try {
      await p.context().route("https://example.org/**", r => r.fulfill({ contentType: "text/html", body: "<title>Elsewhere</title>Elsewhere" }));
      await p.goto(`${VISITOR}/lg`); await this.f.press(vis(p, "[data-lg-section-id]").getByRole("button", { name: "Continue" }).first());
      await vis(p, `[data-lg-section-id="${this.f.middle}"] [data-lg-rating-star]`).first().waitFor(); await settle(p);
      return await run(p, await p.evaluate(starsIn("document")) as Drawn);
    } finally { await p.context().close(); }
  }
}
const some = (d: Drawn | null, ...keys: (keyof Drawn)[]) => d ? Object.fromEntries(keys.map(k => [k, d[k]])) : "nothing to read";

pressed("6", "stars, letters and picture", async c => {
  const { say } = c, s = await Stars.make(c), LOOK = "style/look", SHOWS = "content/avatar-shows", NO = "Choose the avatar picture from the media library.", xy = (d: Drawn) => d.avatar === "XY";
  await s.open(); await s.show("Style", LOOK); await s.choose(LOOK, "Avatar and stars");
  say.is("panel, Look", "Avatar and stars", await s.says(LOOK));
  await s.show("Content", SHOWS); await s.choose(SHOWS, "Two letters"); await s.type(SHOWS, "Two letters", "XY");
  say.is("panel, Avatar shows, after typing", "Two letters XY", await s.says(SHOWS));
  say.is("the canvas with XY, 5 stars", { avatar: "XY", picture: false, stars: 5 }, some(await s.canvas(xy), "avatar", "picture", "stars"));
  await s.choose(SHOWS, "A picture");
  say.is("panel, Avatar shows, no picture chosen", "A picture", await s.says(SHOWS));
  say.is("the words under it", NO, await s.sentence(SHOWS, NO));
  say.note("the canvas while no picture is chosen", N(some(await s.canvas(xy), "avatar", "picture", "stars")));
  say.is("Save writes the section once", [200], await s.save());
  const { show, avatar } = s.stored().props; say.is("stored: the look, and XY", { show: "stars_avatar", avatar: { letter: "XY" } }, { show, avatar });
  await s.open(); await s.show("Style", LOOK); say.is("after reload, panel, Look", "Avatar and stars", await s.says(LOOK));
  await s.show("Content", SHOWS); say.is("after reload, panel, Avatar shows", "Two letters XY", await s.says(SHOWS));
  say.is("after reload, the canvas", { avatar: "XY", picture: false, stars: 5 }, some(await s.canvas(xy), "avatar", "picture", "stars"));
  await s.visit(async (_, d) => say.is("the visitor's page", { avatar: "XY", picture: false, stars: 5 }, some(d, "avatar", "picture", "stars")));
  await s.f.close();
});

pressed("7", "stars, colour", async c => {
  const { say } = c, s = await Stars.make(c), COLOUR = "style/star-colour", NO = "Choose the theme colour for the stars.", gold = (d: Drawn) => d.colour === d.accent;
  const paint = (what: string, d: Drawn) => say.is(what, `the theme's accent ${d?.accent}, not its success ${d?.success}`, d?.colour, !!d && d.colour === d.accent && d.accent !== d.success);
  await s.open(); await s.show("Style", COLOUR); say.note("panel, Star colour before", await s.says(COLOUR));
  await s.choose(COLOUR, "Theme accent"); say.is("panel, Star colour", "Theme accent", await s.says(COLOUR)); paint("the canvas after 'Theme accent'", await s.canvas(gold));
  await s.choose(COLOUR, "Pick a theme colour"); say.is("panel, Star colour, none chosen", "Pick a theme colour", await s.says(COLOUR));
  say.is("the words under it", NO, await s.sentence(COLOUR, NO));
  say.note("the whole row, none chosen", await s.whole(COLOUR));
  say.note("the canvas while no colour is chosen", N(some(await s.canvas(gold), "colour", "accent", "success")));
  say.is("Save writes the section once", [200], await s.save());
  say.is("stored: the colour", "accent", s.stored().props.colour);
  await s.open(); await s.show("Style", COLOUR); say.is("after reload, panel, Star colour", "Theme accent", await s.says(COLOUR)); paint("after reload, the canvas", await s.canvas(gold));
  await s.visit(async (_, d) => paint("the visitor's page", d));
  await s.f.close();
});

pressed("8", "stars, link and pop-up", async c => {
  const { say, kit } = c, s = await Stars.make(c), TAP = "action/on-tap", NO = "Choose the pop-up to open.", URL = "https://example.org/";
  // A pop-up of this funnel: without one there would be nothing to choose from.
  const popup = String((await kit.send("POST", "/sections", { section_name: "An offer", activity: "quote_funnel", vertical: "life", headline_text: "Special offer", status: "active", display_mode: "popup", continue_mode: "button", content_json: { components: [TITLE, NEXT] } })).public_id);
  await kit.send("PUT", `/dyn/l7/settings?quote=${s.f.q.id}`, { rules: [{ id: "offer", popup, trigger: { kind: "manual" }, where: [s.f.q.sections[0]], once: false }] });
  await s.open(); await s.show("Content", TAP); await s.choose(TAP, "Open a link"); await s.type(TAP, "Link elsewhere", URL);
  say.is("panel, On tap, after typing", `Open a link ${URL}`, await s.says(TAP));
  await s.choose(TAP, "Open a pop-up"); say.is("panel, On tap, no pop-up chosen", "Open a pop-up", await s.says(TAP));
  say.note("the whole row, none chosen", await s.whole(TAP));
  const list = s.row(TAP).locator("select[data-p10-rating-popup]"); // a short list is shown as buttons: the list behind them is only read
  say.is("the list offers the funnel's pop-up, none is chosen", { offers: true, chosen: "" }, await until(async () => ({ offers: await list.locator(`option[value="${popup}"]`).count() > 0, chosen: await list.inputValue() }), v => v.offers));
  say.is("the words under it", NO, await s.sentence(TAP, NO));
  say.is("Save writes the section once", [200], await s.save());
  say.is("stored: the link", { do: "link", links: { other: URL } }, s.stored().props.dyn?.button_action ?? s.stored().dyn?.button_action);
  await s.open(); await s.show("Content", TAP); say.is("after reload, panel, On tap", `Open a link ${URL}`, await s.says(TAP));
  say.is("after reload, the canvas: 5 stars stand", { stars: 5 }, some(await s.canvas(d => d.stars === 5), "stars"));
  await s.visit(async (p, d) => {
    say.note("the visitor's page, the stars' address", d.link);
    const went = p.context().waitForEvent("request", { predicate: r => r.url().startsWith(URL), timeout: 6000 }).then(r => r.url(), () => "nowhere within 6 s");
    await s.f.press(vis(p, "[data-lg-rating-star]").first()); say.is("the visitor's page: a tap on the stars goes to", URL, await went);
  });
  await s.f.close();
});

/* ================= 12, 13: the canvas of a pop-up ================= */
interface Top { header: boolean; logo: boolean; side: string }
/** Header and logo as they are drawn: one ruler for the canvas and for the visitor's page. */
const topOf = (doc: string) => `(()=>{ const D=${doc}; if(!D||!D.body) return null; const vis=e=>!!e&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1&&e.getBoundingClientRect().height>1;
  const h=[...D.querySelectorAll(".lg-frame-header")].find(vis), i=h&&[...h.querySelectorAll("img")].find(vis); let side="none";
  if(i){ const a=h.getBoundingClientRect(), b=i.getBoundingClientRect(), l=b.left-a.left, r=a.right-b.right; side=Math.abs(l-r)<=4?"centre":l<r?"left":"right"; } return { header:!!h, logo:!!i, side }; })()`;

for (const key of ["header", "logo"] as const) pressed("12", `hidden ${key === "header" ? "Header" : "Logo"}, then a pop-up`, async ({ kit, width, say }) => {
  // For the Logo the header also holds a call button: without the logo it would otherwise be empty.
  const f = await Funnel.make(kit, width, null, key === "logo"), NAME = key === "header" ? "Header" : "Logo", HIDE = "Hide on this screen";
  await f.open(); await f.settings();
  const p = f.editor!, showAs = () => vis(p, '[data-insp-entry="screen-settings"] [data-insp-control$="/show-as"]').first();
  await f.pick(say, key, setting(key).choices[0]!); await f.pick(say, "logo-alignment", setting("logo-alignment").choices[0]!);
  say.is("panel", [HIDE, "Right"], [await f.says(key), await f.says("logo-alignment")]);
  say.is("Save writes the funnel's screens once", [200], (await f.save()).map(w => w.status));
  say.is("stored for this screen", { [key]: "hide", logo_align: "right" }, f.mine());
  await f.open(); await f.settings();
  drawn(say, "a screen still: the canvas hides it", await f.canvas(s => !s[key]), { [key]: false });

  await f.press(showAs().getByRole("button", { name: "A pop-up", exact: true }).first()); await settle(p);
  say.is("panel, Show as", "A pop-up", flat((await showAs().locator('[aria-pressed="true"]').allInnerTexts()).join("+")));
  say.note(`panel beside it, ${NAME} and Logo alignment`, `${await f.says(key)}, ${await f.says("logo-alignment")}`);
  const canvas = async () => { await f.canvas(s => s.header && s.logo); return p.evaluate(topOf(FRAME)) as Promise<Top>; };
  const unsaved = await canvas();
  say.is("Save writes the section once", [200], await saveSection(f, kit));
  say.is("stored: the section is a pop-up", "popup", sectionRow(kit, f.middle).display_mode);
  say.note("stored for this screen now", N(f.mine()));
  await f.open(); const reopened = await canvas();

  // The way to the pop-up for the visitor: a button of the first screen. It is laid here by the test, it is not what is asked.
  await kit.send("PATCH", `/sections/${f.q.sections[0]}`, { content_json: { components: [TITLE, { type: "ContinueButton", question_id: "opens", props: { label: "Show offer", dyn: { button_action: { do: "popup_open", popup: f.middle } } } }] } });
  await kit.send("PUT", `/dyn/l7/settings?quote=${f.q.id}`, { rules: [{ id: "offer", popup: f.middle, trigger: { kind: "manual" }, where: [f.q.sections[0]], once: false }] });
  const v = watched(await kit.open(width, width === 390 ? 844 : 900)); let page: Top;
  try {
    await v.goto(`${VISITOR}/lg`); await f.press(vis(v, "button").filter({ hasText: /^\s*Show offer\s*$/ }).first());
    await vis(v, ".lg-dyn-popup-host > [data-lg-section]").first().waitFor(); await settle(v);
    say.is("the visitor's page: the pop-up is open", true, (await v.locator(".lg-dyn-popup-host").innerText()).includes("Middle screen"));
    page = await v.evaluate(topOf("document")) as Top;
  } finally { await v.context().close(); }
  say.note("SIDE BY SIDE", `canvas, not saved ${N(unsaved)} | canvas, saved and opened again ${N(reopened)} | visitor's page ${N(page)}`);
  say.is("the canvas, not saved yet, shows what the visitor's page shows", page, unsaved);
  say.is("the canvas, saved and opened again, shows what the visitor's page shows", page, reopened);
  await f.close();
});

/** The sheet's stage with the funnel named in the address, as '‹ Sections' of the funnel opens it. */
class InFunnel extends Sheet {
  override async load(page: Page, p: Place) {
    await leaving(page, () => page.goto("about:blank")); await page.goto(`${EDITOR}/admin/leadgen/sections/${p.popup}/edit?funnel=${p.funnel}`);
    await vis(page, "[data-outline-row=part]").first().waitFor(); await settle(page); await this.settings(page);
  }
}
pressed("13", "inherited sheet font", async ({ kit, width, say }) => {
  const s = new InFunnel(kit, width), at = await s.place({ shape: "sheet", theme: { shape: "sheet", font: "roboto" } }), TEXT = "Words in the sheet: ";
  const font = (all: string[]) => all.filter(x => x.startsWith(TEXT)).map(x => x.slice(TEXT.length)).join("+") || `the text isn't there: ${all.join(", ")}`;
  try {
    const page = await s.editor(at), canvas = (want: string) => until(async () => font(await s.canvas(page)), f => f === want);
    say.is("panel, Sheet font before", "Theme", await s.font(page)); const before = await canvas("Roboto"); say.is("the canvas before: the theme's font", "Roboto", before);
    await s.choose(page, "Poppins"); say.is("panel, Sheet font", "Poppins", await s.font(page)); const poppins = await canvas("Poppins"); say.is("the canvas with Poppins", "Poppins", poppins);
    await s.choose(page, "Theme"); say.is("panel, Sheet font, back", "Theme", await s.font(page)); const back = await canvas("Roboto");
    const save = await saveSays(page); say.note("Save after going back", save.on ? "on" : "off");
    if (save.on) say.is("Save", 200, await s.save(page, at));
    say.is("stored: no font of its own", null, s.value(at, "font"));
    await s.load(page, at); say.is("after reload, panel, Sheet font", "Theme", await s.font(page)); const reopened = await canvas("Roboto");
    const visitor = font((await s.visit(at)).font);
    say.note("SIDE BY SIDE", `canvas before ${before}, Poppins ${poppins}, back on Theme ${back}, opened again ${reopened} | visitor's page ${visitor}`);
    say.is("the visitor's page: the computed font", "Roboto", visitor);
    say.is("the canvas, back on 'Theme': the computed font", "Roboto", back);
    say.is("the canvas, opened again: the computed font", "Roboto", reopened);
  } finally { await s.done(); }
});

/* ================= 14: the longest panel ================= */
// Two things the older measuring doesn't ask: words wider than their own box although nothing cuts them off there, and a choice alone in its row whatever its width.
const MORE = String.raw`
const wide = () => all0().filter(e => own(e) && !e.matches("textarea, select, option") && !/^(inline|contents)$/.test(getComputedStyle(e).display)).flatMap(e => {
  if (/auto|scroll/.test(getComputedStyle(e).overflowX)) return [];
  const L = [...e.childNodes].filter(n => n.nodeType === 3 && n.data.trim()).flatMap(n => { const g = document.createRange(); g.selectNodeContents(n); return [...g.getClientRects()]; }).filter(r => r.width > 0.5), b = box(e);
  const over = Math.max(...L.map(r => r.right)) - Math.min(...L.map(r => r.left)) - b.width;
  return over > 1 ? [{ rule: "wider than its own box", what: '"' + own(e).slice(0, 45) + '"', wanted: "words inside their own box", saw: "words " + Math.round(over) + " px wider than their box of " + Math.round(b.width) + "x" + Math.round(b.height) }] : [];
});
const all0 = () => [...R.querySelectorAll("*")].filter(e => seen(e) && !e.closest("svg *, script, style, iframe"));
const lone = () => { const out = [], groups = new Set(all0().filter(e => e.matches("button[data-insp-option]")).map(e => e.parentElement));
  for (const g of groups) { const B = [...g.children].filter(e => e.matches("button[data-insp-option]") && seen(e)); if (B.length < 2) continue;
    const rows = []; for (const b of B) { const r = box(b), y = (r.top + r.bottom) / 2, row = rows.find(q => Math.abs(q.y - y) < 5); row ? row.B.push(b) : rows.push({ y, B: [b] }); }
    if (rows.length > 1) for (const q of rows) if (q.B.length === 1) out.push({ rule: "choice alone on its row", what: '"' + nameOf(q.B[0]) + '" of ' + B.map(nameOf).join(" / "), wanted: "another choice beside it", saw: "alone, " + Math.round(box(q.B[0]).width) + " px wide in a group of " + Math.round(box(g).width) }); }
  return out; };`;
interface Fault { rule: string; what: string; wanted: string; saw: string }

async function longest(c: Case, say: Said, one: boolean) {
  const { kit, width } = c, f = await c.funnel(), s = await Stage.open(kit, f.middle, width), { p } = s, state = one ? "one word without a space" : "words";
  try {
    await s.load(`?funnel=${f.q.funnel}`); await s.screen();
    const run = (x: string): Promise<any> => p.evaluate(`(() => { const LINE = "Not saved. Try again.", BAR = "[data-no-bar]", FOLDS = true, SKIP = /^(Reset|Remove|Delete|Save|Cancel|Format|Preview|\\{|\\+)/, R = document.querySelector(${N(panel)}); if (!R) throw new Error("no panel"); ${LIB}\n${MORE}\nreturn (${x}); })()`);
    // The filling of dyn-t323-6-longest: 'A pop-up' brings the four rows of the pop-up, then every fold and option, then the longest text in every box.
    const no = await pickRow(s, "Show as", "A pop-up"); say.is("'Show as' = 'A pop-up'", "picked", no || "picked"); await s.screen();
    const did: string[] = []; for (let i = 0; i < 40; i++) { const now = await run("round()"); if (!now.length) break; did.push(...now); await s.rest(); }
    say.note("opened and switched on", did.join(", "));
    for (const [name] of NINE) say.is(`${name} is in the panel`, true, await control(s, name).count() > 0);
    for (const [name, option] of [["Logo alignment", "Right"], ["Back button", "Arrow only"], ["Keep on top", "Timer bar"], ["Sheet font", "Poppins"], ["Background", one ? "A theme colour" : "An image"]] as const)
      if (await control(s, name).count()) say.note(`${name}: ${option}`, await pickRow(s, name, option) || "picked");
    await run("folds()"); const n = Number(await run("boxes().length"));
    for (let i = 0; i < Math.min(n + 10, 50); i++) {
      const t = await run(`(() => { document.querySelectorAll("[data-longest-box]").forEach(e => e.removeAttribute("data-longest-box")); const e = boxes()[${i}]; if (!e || isSearch(e)) return e ? { search: true } : null; e.setAttribute("data-longest-box", ""); return { name: nameOf(e), text: longest(e, ${one}) }; })()`);
      if (!t) break; if (t.search) continue;
      const b = p.locator("[data-longest-box]"); await b.fill(t.text, { timeout: 3000 }).catch(e => say.is(`typing into ${t.name}`, "the box takes the longest text", String(e.message).split("\n")[0])); await b.blur({ timeout: 1000 }).catch(() => {}); await s.rest();
    }
    await run("folds()"); say.is("closed folds left", 0, await run('[...R.querySelectorAll("details:not([open])")].filter(d => seen(d) && !isMenu(d)).length'));

    const measured = async (): Promise<Fault[]> => { await p.mouse.move(1, 1); await toPanel(p as never); await s.rest(); return run("[...measure().out, ...wide(), ...lone()]"); };
    const m = await run("measure()"); say.is("there is something to measure", "words, controls and boxes", { texts: m.texts, controls: m.controls, boxes: m.boxes.length }, m.texts > 0 && m.controls > 0 && m.boxes.length > 0);
    say.note("boxes and how much stands in them", N(m.boxes));
    const faults = await measured(), RULES = { "cut": "nothing cut", "wider than its own box": "nothing cut: words inside their own box", "overlapping": "nothing on top of each other", "alone on its own row": "nothing alone on its row", "choice alone on its row": "no choice alone on its row" } as Record<string, string>;
    for (const [rule, words] of Object.entries(RULES)) {
      const L = faults.filter(x => x.rule === rule); if (!L.length) say.is(`${state}: ${words}`, "none", "none");
      for (const x of L.slice(0, 20)) say.is(`${state}: ${words}: ${x.what}`, x.wanted, x.saw, false);
    }
    for (const [name, kind] of NINE) if (kind === "time" && await mark(s, name)) for (const x of await look(s, name, kind)) if (/width|height|uncut|inside the panel|unit|whole/.test(x.what)) say.is(`${name}, small box with unit: ${x.what}`, x.wanted, x.saw, x.ok);

    const dir = process.env.D2_PICS; if (dir) { // the panel scrolls inside itself: for its picture alone the window is made as high as the panel
      mkdirSync(dir, { recursive: true }); const size = p.viewportSize()!, more = Number(await run("Math.round(Math.max(0, box(R).height - innerHeight, ...[R, ...R.querySelectorAll('*')].map(e => e.scrollHeight - e.clientHeight).filter(n => n < 6000)))"));
      await p.setViewportSize({ width: size.width, height: Math.min(6000, size.height + more) }); await s.rest();
      await p.locator(panel).first().screenshot({ path: join(dir, `p14-${one ? "one-word" : "words"}-${width}.png`) }).catch(e => say.note("no picture", String(e.message).slice(0, 200)));
      await p.setViewportSize(size); await s.rest();
    }

    // The planted fault: ONE caption narrowed to 4 px. Caught = green.
    const NAME = "Sheet slides up", of = (L: Fault[]) => L.filter(x => x.what.includes(NAME)), clean = of(faults);
    say.is(`before the plant: no fault of the caption '${NAME}'`, [], clean.map(x => `${x.rule}: ${x.saw}`));
    await mark(s, NAME);
    const width4 = await p.evaluate(`(() => { const e = [...document.querySelectorAll("[data-t323] *")].find(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim() === ${N(NAME)})); if (!e) return "no caption"; e.setAttribute("data-plant", e.getAttribute("style") || "");
      if (getComputedStyle(e).display === "inline") e.style.setProperty("display", "inline-block", "important"); for (const k of ["width", "min-width", "max-width"]) e.style.setProperty(k, "4px", "important"); e.style.setProperty("flex", "none", "important"); e.style.setProperty("padding", "0", "important"); return Math.round(e.getBoundingClientRect().width) + " px"; })()`);
    say.is(`the plant: the caption '${NAME}' is narrowed to`, "4 px", width4);
    const seen = of(await measured()), older = seen.filter(x => !/own box|choice alone/.test(x.rule));
    say.is("PLANTED FAULT, one caption of 4 px: it fails", "caught", seen.length ? `caught: ${seen.map(x => `${x.rule}: ${x.saw}`).join("; ")}` : "NOT caught", seen.length > 0);
    say.note("the plant by the older measuring alone", older.length ? older.map(x => `${x.rule}: ${x.saw}`).join("; ") : "not caught");
    await p.evaluate(`(() => { const e = document.querySelector("[data-plant]"); e?.setAttribute("style", e.getAttribute("data-plant")); e?.removeAttribute("data-plant"); })()`);
    say.is("the plant taken away: no fault of the caption", [], of(await measured()).map(x => `${x.rule}: ${x.saw}`));
  } finally { await p.context().close(); }
}
pressed("14", "longest panel, words and a picture", c => longest(c, c.say, false));
pressed("14", "longest panel, one word and a theme colour", c => longest(c, c.say, true));
