// T142: a refused save of the Event plan. Words and finders by what a person sees, and the fresh Spring draft of every trial
// (adapted from T149 and T140, for Pine alone). The page of the task is the only source of the expected words.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import type { ConnectorsArea } from "../../src/public/leadgen/dynamic/l11/shared/model";
import { EDITOR, openStage, type Tab } from "./t39-stage";
import { openPlace } from "./quote-tabs";
import { picture } from "./cms-design";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES; // before cms-design writes its first picture

export const NOT_SAVED = "Not saved. Try again.", NO_FUNNEL = "Check the funnel.";
export const LIST = EDITOR + "/admin/leadgen/quotes";
const PUT_AREA = /\/dyn\/l11\/quotes\/[^/]+\/connectors$/;
export type Which = "Save" | "Save settings";
export interface Answer { status: number; body: string; type?: string }

export function check(ok: unknown, why: string, seen: unknown): asserts ok {
  if (!ok) throw new Error(why + " — " + JSON.stringify(seen));
}
export const visible = (area: Page | Locator, css: string) => area.locator(css).filter({ visible: true });
export const button = (area: Page | Locator, text: RegExp) =>
  visible(area, "button, a, [role=button], summary, [role=tab], [role=option], [role=menuitem]").filter({ hasText: text });
export const frame = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
/** What stands on the page, for the message of a finder that found nothing. */
export const standing = async (p: Page) => (await p.locator("body").innerText()).replace(/\s*\n\s*/g, " | ").slice(0, 1500);
/** Waits for the thing itself; the message says what stood there instead. */
export async function there(what: string, item: Locator, timeout = 6000): Promise<Locator> {
  try { await item.first().waitFor({ timeout }); }
  catch { throw new Error(what + " doesn't stand there. The page reads: " + await standing(item.page())); }
  return item.first();
}
export function keep(name: string, text: string) {
  const dir = process.env.DESIGN_PICS;
  if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), text); }
}

/** The picture; a screen without Inter (or with a wrong refusal) is pictured all the same and the reason is given back. */
export async function shoot(p: Page, name: string): Promise<string | null> {
  try { await picture(p, name); return null; }
  catch (error) {
    const dir = process.env.DESIGN_PICS;
    if (dir) mkdirSync(dir, { recursive: true });
    if (dir) await p.screenshot({ path: join(dir, `${name}-${p.viewportSize()!.width}.png`) });
    const fonts = await p.evaluate("[...document.fonts].map(f => [f.family, f.weight, f.status].join(' ')).slice(0, 12)");
    return `${(error as Error).message} (fonts of the page: ${JSON.stringify(fonts)})`;
  }
}

export const plan = (p: Page) => visible(p, '.lg-qpanel[data-panel="dyn-connectors"]');
const HEADS = "thead th, th[scope=col], [role=columnheader]";
export const grid = (p: Page) => visible(plan(p), "table, [role=table]").filter({ has: visible(p, HEADS).filter({ hasText: /^\s*Moment\b/i }) });
export const start = (p: Page) => button(grid(p), /^\s*Start\s*$/);
const nameBox = (p: Page) => visible(p, "input[name=event]").or(p.getByRole("textbox", { name: /^Event name$/i })).filter({ visible: true });
export const cellOf = (p: Page) => button(p, /^\s*Save cell\s*$/).locator('xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"]][1]');
const fieldName = (cell: Locator) => visible(cell, "[name=field_name]").or(cell.getByRole("textbox", { name: /^Field$/i })).filter({ visible: true });
/** The two buttons of the page: below the table, and right of the tabs. */
export const saveAt = (p: Page, which: Which) => which === "Save" ? visible(p, "[data-l11-save]")
  : p.getByRole("button", { name: /\bSave settings\b/i }).or(visible(p, '[title="Save settings" i]')).filter({ visible: true });

async function settled(p: Page) { await p.evaluate("document.fonts.ready"); await frame(p); }
async function dataTab(p: Page) {
  const tab = visible(p, '[data-insp-screen="scr-event-plan"]');
  for (let n = 0; n < 5 && !await tab.count(); n++) { await openPlace(p, "dyn-connectors"); await tab.waitFor({ timeout: 800 }).catch(() => {}); }
  return there("Data › Event plan", tab);
}
export async function showGrid(p: Page) {
  const tab = await dataTab(p);
  if (!await grid(p).count()) await tab.click();
  await there("The table of the Event plan", grid(p));
  await there("Column Pine", visible(grid(p), HEADS).filter({ hasText: /Pine/i }));
  await there("Moment Funnel started", visible(grid(p), "tbody tr > :first-child, [role=row] > :first-child").filter({ hasText: /Funnel started/i }));
  await settled(p);
}
/** Fixed choices are a bar where they fit, else a list. */
async function choose(cell: Locator, name: RegExp) {
  const bar = button(cell, name), list = visible(cell, "select").filter({ has: cell.page().locator("option").filter({ hasText: name }) });
  await there("Choice " + name, bar.or(list));
  if (await bar.count()) return bar.first().click();
  await list.first().selectOption({ index: await list.first().locator("option").filter({ hasText: name }).evaluate((e: any) => e.index) });
}
export async function openStart(p: Page) {
  if (!await cellOf(p).count()) await (await there("Event Start", start(p))).click();
  return there("The open event", cellOf(p));
}
export async function saveCell(p: Page) {
  await button(cellOf(p), /^\s*Save cell\s*$/).click();
  await nameBox(p).waitFor({ state: "hidden" });
  await there("Event Start", start(p));
  await frame(p);
}

export type Shot = (name: string, p: Page, root: string) => Promise<void>;
const nothing: Shot = async () => {};
/** Puts nick into Start; Save cell keeps it in the page alone. */
export async function applyNick(p: Page, shot: Shot = nothing) {
  const cell = await openStart(p);
  await button(cell, /^\s*\+?\s*Add field\s*$/i).click();
  await (await there("The field's name", fieldName(cell))).fill("nick");
  await choose(cell, /^\s*Variable\s*$/i);
  await (await there("+ Variable", button(cell, /^\s*\+\s*Variable\s*$/i))).click();
  await pickNickname(p, shot);
  await there("Nickname as the picked variable", cell.getByText(/^\s*Nickname\s*$/).filter({ visible: true }));
  await settled(p);
  await shot("data-plan-field", p, "[data-t142-cell]");
  await saveCell(p);
}
async function pickNickname(p: Page, shot: Shot) {
  const entry = visible(p, "button, a, [role=option], [role=menuitem], [role=button], li").filter({ hasText: /^\s*Nickname\b/ });
  await there("Nickname in the list of values", entry);
  await settled(p);
  await shot("data-values", p, "body");
  await entry.first().click();
}
/** Start as a person reads it: its fields, the picked source, the name of the variable. */
export async function readStart(p: Page) {
  const cell = await openStart(p);
  return cell.evaluate((root: any) => {
    const w = globalThis as any, seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
    const all = (css: string): any[] => [...root.querySelectorAll(css)].filter(seen), kind = /^(Variable|Fixed value|Event detail)$/;
    const picked = [...all("select").map((e: any) => String(e.selectedOptions[0]?.text ?? "").trim()),
      ...all("button").filter((e: any) => e.getAttribute("aria-pressed") === "true" || w.getComputedStyle(e).backgroundColor === "rgb(27, 58, 92)").map((e: any) => String(e.innerText).trim())];
    const own = (e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join("").trim();
    return { event: all("input[name=event]").map((e: any) => e.value), fields: all('[name=field_name], input[aria-label="Field"]').map((e: any) => String(e.value)),
      source: picked.filter((t: string) => kind.test(t)), variable: all("*").map(own).filter((t: string) => t === "Nickname") };
  });
}

/** A fresh draft for one trial, opened through the list, with Pine and Start stored and nothing typed. */
export async function spring(width: number, shot: Shot = nothing) {
  const stage = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
  try {
    const section = (name: string, more: Record<string, unknown>[] = []) => stage.section(name, [
      { type: "QuestionHeadline", question_id: "title", props: { text: name } },
      { type: "TextBlock", question_id: "line", props: { role: "body", text: name + " text" } }, ...more,
      { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
    ], { vertical: "life" });
    const welcome = await section("Welcome");
    const details = await section("Details", [{ type: "FreeTextQuestion", question_id: "q_nick", question_key: "nick", internal_field: "nickname",
      answer_type: "string", required: false, props: { label: "Nickname" } }]);
    const quote = await stage.send("POST", "/quotes", { quote_name: "Spring", activity: "quote_funnel", verticals: ["life"], status: "draft" });
    const id = String(quote.public_id), shared = "/quotes/" + id + "/shared-page";
    if (!(await stage.send("GET", shared)).shared_page) await stage.send("POST", shared, {});
    await stage.send("PUT", shared, { slots: [{ kind: "fixed", section_id: welcome }] });
    await stage.pages(quote.funnels[0].variants[0].public_id, [details]);
    const stored = async () => { const a = await stage.send("GET", "/dyn/l11/quotes/" + id + "/connectors") as ConnectorsArea; return { connectors: a.connectors, plan: a.plan }; };

    const p: Tab = await stage.open(width, width === 390 ? 844 : 900);
    p.setDefaultTimeout(6000);
    const asked: string[] = [], puts: { body: string; answered: number | "server" }[] = [], answers: Answer[] = [];
    p.removeAllListeners("dialog"); // every question is dismissed: the person stays on the page
    p.on("dialog", d => { asked.push(d.type()); void d.dismiss().catch(() => {}); });
    await p.route(url => PUT_AREA.test(url.pathname), async route => { // given before the server is asked
      if (route.request().method() !== "PUT") return route.fallback();
      const answer = answers.shift();
      puts.push({ body: route.request().postData() ?? "", answered: answer?.status ?? "server" });
      if (!answer) return route.fallback();
      await route.fulfill({ status: answer.status, headers: { "content-type": answer.type ?? "application/json" }, body: answer.body });
    });
    const fromList = async () => {
      if (p.url() !== LIST) await p.goto(LIST);
      const link = await there("Spring in the list", visible(p, `a[href*="/quotes/${id}/edit"]`));
      await settled(p);
      await shot("funnel-list", p, "body");
      await Promise.all([p.waitForURL(u => u.pathname.endsWith(`/quotes/${id}/edit`), { waitUntil: "load" }), link.click()]);
    };
    const good = async () => {
      console.info("T142 setup Save", await p.locator("[data-l11-save]").isVisible(), "header", await p.locator("#lg-variant-save").isVisible());
      const [res] = await Promise.all([p.waitForResponse(r => r.request().method() === "PUT" && PUT_AREA.test(new URL(r.url()).pathname)),
        (await there("Save below", saveAt(p, "Save"))).click()]);
      check(res.ok(), "The set-up's Save was refused", res.status());
      await there("Saved below", visible(p, "[data-l11-status]").filter({ hasText: /^\s*Saved\.?\s*$/i }));
    };

    await fromList();
    await there("The tabs of the funnel editor", visible(p, ".lg-qgroups > [role=tab]"));
    await settled(p);
    await shot("screens-funnel", p, "body");
    await dataTab(p);
    await settled(p);
    await shot("data-connections", p, "body");
    await (await there("+ Connection", visible(p, "[data-l11-add]"))).click();
    const amplitude = await there("Amplitude to add", button(visible(p, "[data-l11-picker]"), /^\s*Amplitude\s*$/));
    await settled(p);
    await shot("connections-add", p, "body");
    await amplitude.click();
    const editor = visible(p, "[data-l11-editor]");
    await (await there("Name of the connection", visible(editor, "input[name=name]"))).fill("Pine");
    await settled(p);
    await shot("data-amplitude", p, "body");
    await button(editor, /^\s*Done\s*$/).click();
    await editor.waitFor({ state: "hidden" });
    await good();
    await showGrid(p);
    const row = visible(grid(p), "tr, [role=row]").filter({ hasText: /Funnel started/ }).first();
    await (await there("+ at Funnel started × Pine", button(row, /^\s*\+\s*$/))).click();
    await (await there("Event name", nameBox(p))).fill("Start");
    await choose(cellOf(p), /^\s*Event\s*$/i);
    await saveCell(p);
    await good();
    const first = await stored(), cells = first.plan.flatMap(r => r.cells.map(c => [r.moment, c.event, c.op, c.fields.length, c.connector_id === first.connectors[0]?.id]));
    check(first.connectors.length === 1 && first.connectors[0]!.name === "Pine" && JSON.stringify(cells) === '[["quote_started","Start","event",0,true]]', "The set-up stored something else", first);
    await fromList();
    await showGrid(p);
    await there("Event Start", start(p));
    await shot("data-grid", p, "[data-t142-plan]");
    puts.length = 0; asked.length = 0;
    return { stage, p, id, details, width, asked, puts, answers, stored, first, async close() {
      await stage.close();
      check(!stage.partner.length, "A partner was asked", stage.partner.map(l => l.split(" ")[0]));
    } };
  } catch (error) { await stage.close(); throw error; }
}
export type World = Awaited<ReturnType<typeof spring>>;

/* ---------- a refusal as a person sees it, and as a screen reader says it ---------- */

export type Fault = { rule: "Words" | "One place" | "Look" | "Minimal" | "Phone and computer" | "Controls"; says: string };
interface Box { l: number; t: number; r: number; b: number }
interface Reading {
  texts: string[];
  /** Spoken only: aria-label, aria-description, title. */
  spoken: string[]; alerts: string[]; dot: boolean; saved: string[]; focus: boolean;
  save: Box | null;
  lines: { text: string; where: string; drawn: boolean; alert: boolean; box: Box; rows: number; colour: string; size: string; weight: string; family: string; ground: string[];
    inWindow: boolean; coveredBy: string[]; near: string[]; dx: number; dy: number; nearest: string }[];
}
/** Everything the page says now, hidden copies for screen readers too; `line` is what stands (or should stand) as the refusal. */
export async function read(p: Page, which: Which, line: string): Promise<Reading> {
  await frame(p);
  const at = saveAt(p, which), save = await at.count() ? await at.first().elementHandle() : null;
  return p.evaluate(({ save, line }: any) => {
    const w = globalThis as any, d = w.document, LIVE = "[role=alert], [role=status], [role=log], [aria-live], output, [data-l11-status]";
    const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim(), style = (e: any) => w.getComputedStyle(e);
    const box = (r: any): any => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
    const drawn = (e: any) => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 && !/^inset\((?:50|100)%\)$/.test(style(e).clipPath) && style(e).clip !== "rect(0px, 0px, 0px, 0px)"; };
    const own = (e: any) => clean([...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" "));
    const where = (e: any) => { const out = []; for (let x = e; x && x !== d.body && out.length < 4; x = x.parentElement) out.push(x.tagName.toLowerCase() + (x.className && typeof x.className === "string" ? "." + x.className.trim().split(/\s+/).join(".") : "")); return out.join(" < "); };
    const everything = [...d.body.querySelectorAll("*")].filter((e: any) => !e.closest("script, style, template, noscript, option") && e.checkVisibility({ checkVisibilityCSS: true }));
    const whole = (e: any) => { const a = e.closest(LIVE); return a && !a.querySelector("button, input, select, table") ? a : null; }; // a message is read as one, whatever it is made of
    const units: { e: any; text: string }[] = [], spoken: string[] = [];
    for (const e of everything) {
      const live = whole(e), text = live ? live === e ? clean(e.innerText || e.textContent) : "" : own(e);
      if (text) units.push({ e, text });
      for (const side of ["::before", "::after"]) { const t = clean(w.getComputedStyle(e, side).content.replace(/^"|"$/g, "")); if (/\p{L}{3}/u.test(t) && !/^(none|normal|counter|attr|url)/.test(t)) units.push({ e, text: t }); }
      for (const name of ["aria-label", "aria-description", "title"]) if (clean(e.getAttribute(name))) spoken.push(clean(e.getAttribute(name)));
    }
    const words = (e: any) => { const range = d.createRange(); range.selectNodeContents(e); return [...range.getClientRects()].filter((r: any) => r.width > 1 && r.height > 1); };
    // Rows are rows of text: the box of a block inside the line is no row.
    const textRects = (e: any) => { const out: any[] = [], walk = d.createTreeWalker(e, 4); for (let n; n = walk.nextNode();) { const range = d.createRange(); range.selectNodeContents(n); out.push(...[...range.getClientRects()].filter((r: any) => r.width > 1 && r.height > 1)); } return out; };
    const around = (rects: any[]) => ({ l: Math.min(...rects.map(r => r.left)), t: Math.min(...rects.map(r => r.top)), r: Math.max(...rects.map(r => r.right)), b: Math.max(...rects.map(r => r.bottom)) });
    // What a scrolling or clipping parent leaves of a box.
    const left = (e: any, b: any) => { const c = { ...b }; for (let x = e.parentElement; x && x !== d.body; x = x.parentElement) if (style(x).overflowY !== "visible" || style(x).overflowX !== "visible") { const q = x.getBoundingClientRect(); c.l = Math.max(c.l, q.left); c.t = Math.max(c.t, q.top); c.r = Math.min(c.r, q.right); c.b = Math.min(c.b, q.bottom); } return c.r - c.l > 1 && c.b - c.t > 1 ? c : null; };
    const apart = (a: any, b: any) => ({ dx: Math.max(b.l - a.r, a.l - b.r, 0), dy: Math.max(b.t - a.b, a.t - b.b, 0) });
    const control = "button, input, select, textarea, [role=button], a.btn";
    const painted = everything.filter(drawn).flatMap((e: any) => {
      const text = own(e), inside = e.parentElement?.closest(control);
      if (inside || !e.matches(control) && !text) return [];
      const b = left(e, e.matches(control) ? box(e.getBoundingClientRect()) : around(words(e).length ? words(e) : [e.getBoundingClientRect()]));
      return b ? [{ e, b, name: text || clean(e.innerText) || clean(e.getAttribute("aria-label")) || e.tagName.toLowerCase() }] : [];
    });
    const saves = painted.filter((x: any) => x.e.matches("button, [role=button]") && /^save( settings)?$/i.test(clean(x.e.innerText) || clean(x.e.getAttribute("aria-label"))));
    const lines = units.filter(u => u.text === line).map(({ e }) => {
      const rects = words(e), b = rects.length ? around(rects) : box(e.getBoundingClientRect());
      let leaf = e; while (!own(leaf) && leaf.firstElementChild) leaf = leaf.firstElementChild;
      const css = style(leaf), ground = [];
      for (let x = leaf; x; x = x.parentElement) { const c = style(x); ground.push(c.backgroundColor + (c.backgroundImage !== "none" ? " picture" : "")); if (x === e) break; }
      const events = e.style.getPropertyValue("pointer-events"), rank = e.style.getPropertyPriority("pointer-events");
      e.style.setProperty("pointer-events", "auto", "important");
      const coveredBy = rects.flatMap((r: any) => [r.left + 1.5, (r.left + r.right) / 2, r.right - 1.5].flatMap(x => { const top = d.elementFromPoint(x, (r.top + r.bottom) / 2); return top && (e.contains(top) || top.contains(e) && !drawn(top)) ? [] : [top ? where(top) : "outside the window"]; }));
      e.style.setProperty("pointer-events", events, rank); if (!events) e.style.removeProperty("pointer-events");
      const near = painted.filter((x: any) => !e.contains(x.e) && !x.e.contains(e)).filter((x: any) => { const { dx, dy } = apart(b, x.b); return dx < 3 && dy < 3; }).map((x: any) => x.name.slice(0, 40));
      const s = save ? apart(b, box(save.getBoundingClientRect())) : { dx: 9999, dy: 9999 };
      const far = (x: any) => { const q = apart(b, x.b); return Math.hypot(q.dx, q.dy); };
      const nearest = [...saves].sort((a: any, c: any) => far(a) - far(c))[0];
      return { text: line, where: where(e), drawn: drawn(e) && rects.length > 0, alert: !!e.closest("[role=alert]"), box: b, rows: new Set(textRects(e).map((r: any) => Math.round(r.top))).size,
        colour: css.color, size: css.fontSize, weight: css.fontWeight, family: css.fontFamily, ground, inWindow: b.l >= -0.5 && b.t >= -0.5 && b.r <= w.innerWidth + 0.5 && b.b <= w.innerHeight + 0.5,
        coveredBy: [...new Set(coveredBy)] as string[], near, dx: s.dx, dy: s.dy, nearest: !nearest ? "none" : save && (nearest.e === save || save.contains(nearest.e)) ? "pressed" : nearest.name + " at " + JSON.stringify(nearest.b) };
    });
    const orange = (c: string) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); return !!m && +m[1]! >= 180 && +m[2]! >= 80 && +m[2]! <= 190 && +m[3]! < 110; };
    const dot = [...d.querySelectorAll(".lg-editor-head *")].some((e: any) => { const r = e.getBoundingClientRect(); if (drawn(e) && r.width >= 3 && r.width <= 12 && r.height >= 3 && r.height <= 12 && orange(style(e).backgroundColor)) return true;
      return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && ["::before", "::after"].some(s => { const c = w.getComputedStyle(e, s); return c.content !== "none" && parseFloat(c.width) <= 12 && orange(c.backgroundColor); }); });
    const texts = units.map(u => u.text);
    return { texts, spoken, lines, dot, focus: !!save && d.activeElement === save, save: save ? box(save.getBoundingClientRect()) : null, saved: texts.filter(t => /\bsaved\b/i.test(t.replace(/\bnot saved\b/gi, ""))),
      alerts: units.filter(u => u.e.closest("[role=alert]")).map(u => u.text) };
  }, { save, line }) as Promise<Reading>;
}
/** What the page says now and didn't say before. */
export function news(before: readonly string[], now: readonly string[]): string[] {
  const left = [...before];
  return now.filter(t => { const i = left.indexOf(t); if (i < 0) return true; left.splice(i, 1); return false; });
}
/** One line in the whole editor, at the pressed Save, in our words and in the one look of a refusal. */
export async function refusal(p: Page, which: Which, line: string, raw: readonly string[], before: Reading): Promise<Fault[]> {
  const r = await read(p, which, line), out: Fault[] = [], phone = p.viewportSize()!.width < 900;
  const say = (rule: Fault["rule"], why: string, seen: unknown) => out.push({ rule, says: why + " " + JSON.stringify(seen) });
  // "Unsaved changes" is the state of the draft, no answer of the server; the pressed button may get its own word back.
  const said = news(before.texts, r.texts).filter(t => !/^Unsaved changes\.?$/.test(t) && t !== which && t !== "Save"), spoken = news(before.spoken, r.spoken);
  if (JSON.stringify(said) !== JSON.stringify([line])) say("Words", `the page must say one new line, "${line}", and says`, said);
  if (r.saved.length) say("Words", '"Saved" stands on the page', r.saved);
  const leaked = [...r.texts, ...r.spoken].filter(t => raw.some(x => t.includes(x)));
  if (leaked.length) say("Words", "words of the raw answer", leaked);
  const copies = spoken.filter(t => t.includes(line) || /not saved|could not|try again|check the funnel/i.test(t));
  if (r.lines.length !== 1 || copies.length) say("One place", "the refusal must stand once in the whole editor", { stands: r.lines.map(l => [l.where, l.drawn, l.box]), copies, alerts: r.alerts });
  const alerts = news(before.alerts, r.alerts);
  if (alerts.length !== 1 || alerts[0] !== line) say("Controls", "one role=alert with the line", alerts);
  if (!r.dot) say("Controls", "the orange dot behind the name is gone", { head: await visible(p, ".lg-editor-head").allInnerTexts() });
  const l = r.lines.find(x => x.drawn);
  if (!l) {
    for (const rule of ["Look", "Minimal", "Phone and computer"] as const) say(rule, `no drawn line "${line}" to measure; new on the page:`, said);
    return out;
  }
  if (l.colour !== "rgb(192, 57, 43)" || Math.abs(parseFloat(l.size) - 11.5) > 0.05 || l.weight !== "600" || !/^["']?Inter\b/.test(l.family)) say("Look", "the line must be Inter #C0392B 11.5px/600", [l.family, l.colour, l.size, l.weight]);
  if (l.ground.some(g => !/^rgba\(\d+, \d+, \d+, 0\)$|^rgb\(255, 255, 255\)$/.test(g))) say("Look", "the line must have no ground", l.ground);
  const at = { line: l.box, save: r.save, dx: l.dx, dy: l.dy }, beside = l.dy === 0 && l.dx >= 2.99 && l.dx <= 16.01, under = !!r.save && l.box.t >= r.save.b && l.dy >= 2.99 && l.dy <= 16.01 && l.dx <= 16.01;
  if (!(phone ? beside || under : beside)) say("Minimal", `the line must stand 3 to 16 px ${phone ? "beside or under" : "beside"} the pressed ${which}`, at);
  if (l.nearest !== "pressed") say("Minimal", "another Save stands nearer to the line", { nearest: l.nearest, ...at });
  if (l.rows > (phone ? 2 : 1)) say("Phone and computer", "the line has too many rows", { rows: l.rows, ...at });
  if (!l.inWindow || l.coveredBy.length) say("Phone and computer", "the line isn't whole in the window", { coveredBy: l.coveredBy, ...at });
  if (l.near.length) say("Phone and computer", "less than 3 px from the line stand", { near: l.near, ...at });
  return out;
}

/* ---------- the injected answers ---------- */

const LETTERS = "Zebrafink".repeat(23).slice(0, 200);
export const ANSWERS: Record<string, { answer: Answer; line: string; raw: string[] }> = {
  "400 with 200 letters": { answer: { status: 400, body: JSON.stringify({ error: LETTERS }) }, line: NOT_SAVED, raw: ["Zebra", "400"] },
  "400 empty": { answer: { status: 400, body: "" }, line: NOT_SAVED, raw: ["400", "JSON", "Unexpected"] },
  "400 with JSON cut in the middle": { answer: { status: 400, body: '{"error":"Zebrafink fli' }, line: NOT_SAVED, raw: ["Zebra", "400", "JSON", "Unterminated"] },
  "422 with {}": { answer: { status: 422, body: "{}" }, line: NOT_SAVED, raw: ["422", "{}", "undefined"] },
  "404": { answer: { status: 404, body: JSON.stringify({ error: "Funnel not found." }) }, line: NO_FUNNEL, raw: ["Funnel not found", "404"] }, // as the real one
};

/* ---------- pressing, and what comes after ---------- */

/** Writes down every word that appears from now on, also one that stands there for a moment only. */
async function watch(p: Page) {
  await p.evaluate(() => {
    const w = globalThis as any; w.__t142?.disconnect(); w.__t142said = [];
    w.__t142 = new w.MutationObserver((all: any[]) => { for (const m of all) for (const n of m.type === "childList" ? m.addedNodes : [m.target]) {
      const text = String(n.innerText ?? n.textContent ?? "").replace(/\s+/g, " ").trim(); if (text && text.length < 200) w.__t142said.push(text); } });
    w.__t142.observe(w.document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "class", "style"] });
  });
}
export const appeared = (p: Page) => p.evaluate("window.__t142said ?? []") as Promise<string[]>;
/** Presses this Save once and looks only after it has ended: its PUT answered and the page at rest. */
export async function store(w: World, which: Which, answer?: Answer, line?: string) {
  const { p } = w, n = w.puts.length;
  if (answer) w.answers.push(answer);
  const save = await there(which, saveAt(p, which));
  check(await save.isEnabled(), which + " can't be pressed", await save.evaluate((e: any) => e.outerHTML));
  await watch(p);
  await save.click();
  for (let i = 0; i < 80 && w.puts.length === n; i++) await p.waitForTimeout(100);
  check(w.puts.length > n, which + " sent no connectors PUT; the page reads", await standing(p));
  // The answer has arrived when the page shows what it makes of it; a page that shows something else is measured as it stands at rest.
  if (line) await p.getByText(line, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 4000 }).catch(() => {});
  // "Sending only" is a choice of the table and always stands there.
  let old = "", same = 0;
  for (let i = 0; i < 80 && same < 5; i++) { const now = await standing(p); same = now === old && !/\b(Saving|Loading)\b|\bSending\b(?! only\b)/.test(now) ? same + 1 : 0; old = now; await p.waitForTimeout(100); }
  check(same >= 5, "The pressed Save didn't end; the page reads", old);
  await frame(p);
}
/** Back: the browser asks, the answer is "stay". */
export async function backAsks(w: World) {
  const n = w.asked.length, url = w.p.url();
  await w.p.evaluate("history.back()").catch(() => {});
  for (let i = 0; i < 50 && w.asked.length === n; i++) await w.p.waitForTimeout(100);
  check(w.asked.length === n + 1 && w.asked.at(-1) === "beforeunload" && w.p.url() === url, "Back must ask once and the page must stay", { asked: w.asked.slice(n), url: w.p.url(), was: url });
}
/** nick as it is stored: the names of Start's fields and what they are bound to. */
export function nickIn(area: { plan: ConnectorsArea["plan"] }) {
  const cells = area.plan.flatMap(r => r.cells.map(c => ({ moment: r.moment, c })));
  return cells.map(({ moment, c }) => ({ moment, event: c.event, fields: c.fields.map(f => ({ name: f.name, group: f.group ?? "event", bound: [...new Set(JSON.stringify(f.source).match(/answer:[a-z0-9_.-]+/gi) ?? [])], source: Object.keys(f.source).sort().join() })) }));
}
export const WANTED = [{ moment: "quote_started", event: "Start", fields: [{ name: "nick", group: "event", bound: ["answer:nick"], source: "spans,template" }] }];
export const TYPED = { event: ["Start"], fields: ["nick"], source: ["Variable"], variable: ["Nickname"] };
export async function cancelCell(p: Page) { await button(cellOf(p), /^\s*Cancel\s*$/).click(); await nameBox(p).waitFor({ state: "hidden" }); await frame(p); }
/** Every read answer that must be equal, said with both sides whole. */
export function same(what: string, got: unknown, want: unknown) { check(JSON.stringify(got) === JSON.stringify(want), what, { got, want }); }

/* ---------- faults put in on purpose: each must turn its own rule red ---------- */

const FAULTS: [Fault["rule"], string, (a: any) => void][] = [
  ["Words", "a word of the server beside the line", ({ e }) => e.insertAdjacentHTML("afterend", "<span data-t142-fault>Zebrafink broke</span>")],
  ["Words", "Saved beside the line", ({ e }) => e.insertAdjacentHTML("afterend", "<span data-t142-fault>Saved.</span>")],
  ["One place", "a copy off the screen", ({ e, line }) => e.ownerDocument.body.insertAdjacentHTML("beforeend", `<div data-t142-fault style="position:absolute;left:-9999px">${line}</div>`)],
  ["One place", "a copy in the top bar", ({ e, line }) => e.ownerDocument.querySelector(".lg-editor-head").insertAdjacentHTML("beforeend", `<span data-t142-fault>${line}</span>`)],
  ["Look", "the line in ink", ({ css }) => css({ color: "#1a1f36" })],
  ["Look", "the line in 13 px", ({ css }) => css({ "font-size": "13px" })],
  ["Look", "the line at 400", ({ css }) => css({ "font-weight": "400" })],
  ["Look", "the line on #FBF1DC", ({ css }) => css({ "background-color": "#fbf1dc" })],
  ["Minimal", "the line 60 px to the left and 40 px below its place", ({ css }) => css({ display: "inline-block", translate: "-60px 40px" })],
  ["Phone and computer", "the line over its Save", ({ e, save, css }) => { const a = e.getBoundingClientRect(), b = save.getBoundingClientRect(); css({ display: "inline-block", translate: `${b.left - a.left}px ${b.top - a.top}px` }); }],
  ["Phone and computer", "the line on three rows or more", ({ css }) => css({ display: "block", width: "34px", "min-width": "0", "max-width": "34px", "white-space": "normal", "overflow-wrap": "anywhere" })],
  ["Controls", "no role=alert", ({ e }) => { const a = e.closest("[role=alert]"); a?.setAttribute("data-t142-role", ""); a?.removeAttribute("role"); }],
  ["Controls", "the dot gone", ({ e }) => { const dot = e.ownerDocument.querySelector(".lg-editor-head .studio-unsaved"); dot?.setAttribute("data-t142-dot", ""); dot?.style.setProperty("visibility", "hidden", "important"); }],
];
/** Puts every fault to the line that stands at this Save; gives back the faults nobody noticed. */
export async function proveLine(p: Page, which: Which, line: string, before: Reading, key: string, noteBreak: (rule: string, what: string, says: string) => void): Promise<Fault[]> {
  const at = p.getByText(line, { exact: true }).filter({ visible: true }), missed: Fault[] = [];
  if (!await at.count() || !await saveAt(p, which).count()) return [{ rule: "Words", says: `${key}: no line "${line}" stands there to put a fault to` }];
  const e = await at.first().elementHandle(), save = await saveAt(p, which).first().elementHandle(), style = await e!.getAttribute("style");
  const old = (await refusal(p, which, line, ["Zebra"], before)).map(f => f.rule + f.says);
  for (const [rule, what, put] of FAULTS) {
    let red: Fault | undefined;
    for (let i = 0; i < 2 && !red; i++) {
      await p.evaluate(`window.__t142put = ${put.toString()}`);
      await p.evaluate(({ e, save, line }: any) => { e.style.setProperty("transition", "none", "important");
        (globalThis as any).__t142put({ e, save, line, css: (all: Record<string, string>) => { for (const [name, value] of Object.entries(all)) e.style.setProperty(name, value, "important"); } }); }, { e, save, line });
      await frame(p);
      red = (await refusal(p, which, line, ["Zebra"], before)).find(f => f.rule === rule && !old.includes(f.rule + f.says));
      await e!.evaluate((x: any, style) => { const d = x.ownerDocument; d.querySelectorAll("[data-t142-fault]").forEach((n: any) => n.remove()); if (style === null) x.removeAttribute("style"); else x.setAttribute("style", style);
        d.querySelectorAll("[data-t142-role]").forEach((n: any) => { n.setAttribute("role", "alert"); n.removeAttribute("data-t142-role"); }); d.querySelectorAll("[data-t142-dot]").forEach((n: any) => { n.style.removeProperty("visibility"); n.removeAttribute("data-t142-dot"); }); }, style);
      await frame(p);
    }
    if (red) noteBreak(rule, `${key}: ${what}`, red.says); else missed.push({ rule, says: `${key} didn't notice: ${what}` });
  }
  return missed;
}
/** A right line of the test's own at this Save, on a page that has none: proves that the measuring can be green. */
export async function ownLine(p: Page, which: Which, line: string): Promise<() => Promise<void>> {
  await saveAt(p, which).first().evaluate((save: any, { line, under }: any) => {
    const d = save.ownerDocument, w = globalThis as any, s = save.getBoundingClientRect(), a = d.createElement("p");
    a.setAttribute("role", "alert"); a.setAttribute("data-t142-own", ""); a.textContent = line;
    a.style.cssText = `position:absolute;margin:0;white-space:nowrap;z-index:9;color:#c0392b;font:600 11.5px/14px ${w.getComputedStyle(save).fontFamily}`;
    d.body.append(a);
    const r = a.getBoundingClientRect(), left = under ? s.right - r.width : s.left - 8 - r.width, top = under ? s.bottom + 6 : s.top + s.height / 2 - 7;
    a.style.left = left + w.scrollX + "px"; a.style.top = top + w.scrollY + "px";
    for (const x of d.querySelectorAll(".lg-qpanel *")) { // what stands in its place makes room for the proof
      const q = x.getBoundingClientRect();
      if (x.contains(save) || q.height > 60 || q.right < left - 4 || q.left > left + r.width + 4 || q.bottom < top - 4 || q.top > top + 18 || !x.checkVisibility()) continue;
      if (x.querySelector("[data-insp-host-save], [data-l11-save]") || x.matches("tr, tbody, table, thead")) continue;
      x.setAttribute("data-t142-hid", ""); x.style.setProperty("visibility", "hidden", "important");
    }
  }, { line, under: p.viewportSize()!.width < 900 && which === "Save settings" });
  await frame(p);
  return async () => { await p.evaluate(() => { const d = (globalThis as any).document; d.querySelector("[data-t142-own]")?.remove(); d.querySelectorAll("[data-t142-hid]").forEach((x: any) => { x.style.removeProperty("visibility"); x.removeAttribute("data-t142-hid"); }); }); await frame(p); };
}
/** Marks the parts of the screen the design is judged on. */
export async function mark(p: Page) {
  await p.evaluate(() => {
    const d = (globalThis as any).document, seen = (e: any) => e.checkVisibility();
    for (const n of ["plan", "cell", "bar", "own"]) d.querySelectorAll(`[data-t142-${n}]`).forEach((e: any) => { if (n !== "own" || e.tagName !== "P") e.removeAttribute("data-t142-" + n); });
    const table = [...d.querySelectorAll('.lg-qpanel[data-panel="dyn-connectors"]')].find(seen); table?.setAttribute("data-t142-plan", "");
    const cell = [...d.querySelectorAll('input[name="event"]')].find(seen); let up = cell; while (up && ![...up.querySelectorAll("button")].some((b: any) => /^\s*Save cell\s*$/.test(b.textContent))) up = up.parentElement; up?.setAttribute("data-t142-cell", "");
    // The bar is the nearest box around Save settings that is drawn (its own wrapper may have none on a phone).
    let bar = [...d.querySelectorAll("[data-insp-host-save]")].find(seen)?.parentElement; while (bar && bar.getBoundingClientRect().width < 1) bar = bar.parentElement; bar?.setAttribute("data-t142-bar", "");
    for (const e of table?.querySelectorAll("th, th *, td button") ?? []) if (/^(Pine|Start)$/.test(e.textContent.trim())) e.setAttribute("data-t142-name", "");
  });
}
