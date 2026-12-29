// T41: what an operator does in the section editor and in the funnel's settings, by the names on the screen, and what
// canvas, Preview, Play and the visitor's page draw. On T39's stage (real admin and visitor routers, one store, Chromium).
import { waitForSectionSaved } from "./dyn-look-section-save";
import { mkdirSync } from "node:fs";
import type { Frame, Locator, Page } from "playwright";
import { EDITOR, editSection, go, openStage, run as runLine, unfold, type Case, type Obj, type Sent } from "./t39-stage";
import { openPlace } from "./quote-tabs";

export { EDITOR, go, unfold, type Case, type Obj, type Page, type Frame, type Locator };
export type Tab = Page & { sent: Sent[]; asked: string[]; said: string[] };
export type Stage = Awaited<ReturnType<typeof openStage>>;
export { openStage };
export const WIDTHS = [390, 1280] as const;
export const run = (row: string, body: (c: Case) => Promise<void>) => runLine(`T41.${row}`, body);
export const THEME = { roles: { brand_primary: "#1B3A5C", accent: "#2E6BB0", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };

export const text = (id: string, words: string): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } });
export const title = (id: string, words: string, more: Obj = {}): Obj => ({ type: "QuestionHeadline", question_id: id, props: { text: words }, ...more });
export const go_on = (id = "b_go", label = "Continue"): Obj => ({ type: "ContinueButton", question_id: id, props: { label } });

/** A person's own window: `sent`, the questions asked (`asked`) and `refuse.next` = the next question gets Cancel. */
export async function editor(s: Stage, width: number): Promise<Tab & { cancel: { next: boolean } }> {
  const p = await s.open(width, 1000) as Tab & { cancel: { next: boolean } };
  p.cancel = { next: false };
  await imageService(p);
  p.removeAllListeners("dialog");
  p.on("dialog", d => { if (d.type() !== "beforeunload") p.asked.push(d.message()); const no = p.cancel.next && d.type() !== "beforeunload"; if (no) p.cancel.next = false; (no ? d.dismiss() : d.accept(d.defaultValue())).catch(() => {}); });
  return p;
}
/** Pictures for every window: the site's image service (/cdn-cgi/image/<size>/media/<name>) gives the same file as /media/<name> here. */
export const files = new Map<string, Buffer>();
const imageService = (p: Page) => p.context().route(/\/cdn-cgi\/image\//, route => {
  const name = new URL(route.request().url()).pathname.split("/").pop()!, body = files.get(decodeURIComponent(name));
  return body ? route.fulfill({ status: 200, contentType: "image/png", body }).catch(() => {}) : route.fallback();
});
/** Requests that store something (drawing, planning and checking don't). */
export const stores = (p: Tab) => p.sent.filter(x => x.method !== "GET" && !/preview|\/plan\b|check-save|double-count|compare/.test(x.path));
export const eyes = (p: Page | Locator, sel: string) => p.locator(sel).filter({ visible: true }).first();
/** Pressed by script: at 390 Layers stands behind its own tab, and Layers is not what is asked here. */
const jump = (p: Page, sel: string) => p.locator(sel).first().evaluate((e: any) => e.click());

export async function openPart(p: Page, section: string, quote: string, qid: string, view?: string) {
  await go(p, editSection(section, quote));
  await pick(p, qid, view);
}
export async function pick(p: Page, qid: string, view?: string) {
  const row = view ? `[data-outline-view="${view}"][data-outline-for="${qid}"]` : `[data-outline-qid="${qid}"] [data-outline-row]`;
  for (let i = 0; i < (process.env.CI ? 75 : 25); i++) { // a press can come before the editor listens; a slow machine on GitHub needs longer
    if (view) await jump(p, `[data-outline-qid="${qid}"] [data-outline-row]`).catch(() => {});
    await p.waitForTimeout(150);
    await jump(p, row).catch(() => {});
    await p.waitForTimeout(250);
    const at = await eyes(p, "[data-insp-entry]").getAttribute("data-insp-entry", { timeout: 1000 }).catch(() => null);
    if (at && (!view || at === view)) return;
  }
  throw new Error(`the editor doesn't show ${view ?? qid}`);
}
export const tab = async (p: Page, name: string) => { await eyes(p, `[data-insp-tab-btn="${name}"]`).click(); await p.waitForTimeout(200); };
const control = (id: string) => `[data-insp-control="${id}"]`;
export async function option(p: Page, id: string, name: string) { await unfold(p, id); await eyes(p, control(id)).getByRole("button", { name, exact: true }).first().click(); await p.waitForTimeout(200); }
export async function chosen(p: Page, id: string): Promise<string> {
  await unfold(p, id);
  return eyes(p, control(id)).evaluate((e: any) => [...e.querySelectorAll('button[aria-pressed="true"]')].map((b: any) => b.textContent.trim()).join(","));
}
/** Save in the top bar, for everyone when a live funnel uses the section. */
export async function save(p: Tab, everyone = true) {
  const was = p.sent.length, loaded = waitForSectionSaved(p, 6000).catch(() => null);
  await p.locator("#lg-section-save").click();
  const all = eyes(p, "[data-insp-save-all]");
  if (everyone) await all.waitFor({ timeout: 1500 }).then(() => all.click(), () => {});
  await loaded;
  await p.waitForTimeout(900);
  const mine = p.sent.slice(was).filter(x => x.method !== "GET" && !/preview|\/plan\b|check-save|compare/.test(x.path));
  if (mine.some(x => x.status >= 400)) throw new Error(`the save was refused: ${JSON.stringify(mine.map(x => [x.method, x.path, x.status]))}`);
  if (!mine.length) throw new Error(`Save sent nothing; the page says: ${(await p.locator("[role=status],[role=alert],#lg-section-error").filter({ visible: true }).allInnerTexts()).join(" / ").slice(0, 300)}`);
  return mine;
}

/* ---------- where it is drawn ---------- */

const inner = async (l: Locator) => { await l.waitFor({ state: "attached" }); const f = await (await l.elementHandle())!.contentFrame(); if (!f) throw new Error("no document in the frame"); return f; };
/** The canvas of the open section, in a phone's or a computer's width. */
export async function canvas(p: Page, width: number, ready?: string): Promise<Frame> {
  await jump(p, `[data-canvas-switch="${width < 1000 ? "mobile" : "desktop"}"]`).catch(() => {});
  if (ready) await p.waitForFunction(({ selector, desktop }) => {
    const win = (globalThis as any).document.querySelector("#lg-studio-canvas-frame")?.contentWindow;
    return win && (win.innerWidth >= 900) === desktop && !!win.document.querySelector(selector)?.offsetHeight;
  }, { selector: ready, desktop: width >= 1000 });
  else await p.waitForTimeout(1200);
  return inner(p.locator("#lg-studio-canvas-frame"));
}
/** ▶ Preview of the open section; `tall` = the iframe stays as high as a phone or a window, so that it scrolls. */
export async function preview(p: Page, width: number, tall?: number, ready?: string): Promise<Frame> {
  if (tall) await p.addStyleTag({ content: `[data-overlay-page] iframe{height:${tall}px!important;max-height:${tall}px!important;min-height:0!important;margin-bottom:0!important}` });
  await eyes(p, "[data-preview-show]").click();
  const kind = width < 1000 ? "phone" : "desktop", box = p.locator(`[data-overlay-page="${kind}"] iframe`);
  await jump(p, `[data-overlay-show="${kind}"]`).catch(() => {});
  await box.waitFor({ state: "attached" });
  if (ready) await box.contentFrame().locator(ready).first().waitFor();
  else await p.waitForTimeout(1500);
  return inner(box);
}
export const closePreview = (p: Page) => jump(p, "[data-overlay-close]").catch(() => {});
/** ▶ Play of the open section, on the developer page. The reply of its own request comes with it. */
export async function play(p: Page, section: string, quote: string, funnel: string, width: number) {
  await go(p, `${EDITOR}/admin/leadgen/developer?section=${section}&quote_id=${quote}`);
  await p.locator(`[data-preview-in] option[value="${funnel}"]`).waitFor({ state: "attached" });
  await p.locator("[data-preview-in]").evaluate((el: any, id: string) => { if (el.value !== id) { el.value = id; el.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true })); } }, funnel);
  await jump(p, `[data-canvas-switch="${width < 1000 ? "mobile" : "desktop"}"]`).catch(() => {});
  await p.waitForTimeout(800);
  const replies: { body: string; html: string }[] = [];
  const hear = async (r: any) => { if (/\/preview$/.test(new URL(r.url()).pathname) && r.request().method() === "POST") replies.push({ body: r.request().postData() ?? "", html: await r.text().catch(() => "") }); };
  p.on("response", hear);
  await p.locator("[data-play-screen]").click();
  const shell = await inner(p.locator(".studio-play-surface iframe").first());
  const frame = await inner(shell.locator("iframe[srcdoc]").first() as Locator);
  return { frame, shell, replies, stop: () => p.off("response", hear) };
}
/** A visitor in a fresh private window. */
export async function visitor(s: Stage, slug: string, width: number, more: { height?: number; still?: boolean } = {}): Promise<Tab> {
  const p = await s.open(width, more.height ?? 844) as Tab;
  await imageService(p);
  if (more.still) await p.emulateMedia({ reducedMotion: "reduce" });
  await p.goto(`https://one.test/lg/${slug}`);
  await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  return p;
}
export const tapNext = async (p: Page, label = "Continue") => { await p.getByRole("button", { name: label, exact: true }).filter({ visible: true }).first().click(); };

/** A picture for the eye, only in a walk by hand. */
export async function picture(p: Page, name: string, on = true) {
  const folder = process.env.HAND_PICTURES;
  if (!folder || !on) return;
  mkdirSync(folder, { recursive: true });
  await p.screenshot({ path: `${folder}/${name}.png` });
}

/* ---------- the looks panel: Looks, element, group, value ---------- */

/** One field of the looks panel, by the words before it. `scope` = the element's own box. A list = the parts of a custom shadow. */
export async function setLook(p: Page, scope: Locator, group: string, name: string, value: string | (string | number)[]) {
  const head = scope.locator("[data-look-tab-toggle]").filter({ hasText: new RegExp(`^\\s*${group}\\s*$`) }).first();
  if (await head.getAttribute("aria-expanded") !== "true") await head.click();
  const row = scope.locator("[data-look-key]").filter({ has: p.locator("> span:first-child").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }) }).filter({ visible: true }).first();
  await row.waitFor();
  if (Array.isArray(value)) {
    await row.locator("select").first().selectOption({ label: "custom" }); await p.waitForTimeout(200);
    const numbers = row.locator('input[type="number"]'), colour = row.locator(':is(input[aria-label="Hex colour"],input[aria-label="Theme colour hex code"])').first();
    for (const [i, v] of value.slice(0, 4).entries()) { await numbers.nth(i).fill(String(v)); await numbers.nth(i).press("Tab"); }
    await colour.fill(String(value[4])); await colour.press("Tab");
  } else if (value.startsWith("#")) { const f = row.locator(':is(input[aria-label="Hex colour"],input[aria-label="Theme colour hex code"])').first(); await f.fill(value); await f.press("Tab"); }
  else if (/^-?\d/.test(value)) {
    if (!await row.locator('input[type="number"]').filter({ visible: true }).count()) await row.locator("select").first().selectOption({ index: 1 });
    const f = row.locator('input[type="number"]').filter({ visible: true }).first(); await f.fill(value); await f.press("Tab");
  } else await row.locator("select").first().selectOption({ label: value });
  await p.waitForTimeout(150);
}
/** The funnel's settings: Templates, Settings, a screen, a tab of it. */
export async function settings(p: Page, quote: string, funnel: string, screen: string, name: string) {
  await go(p, `${EDITOR}/admin/leadgen/quotes/${quote}/edit?funnel=${funnel}`);
  await openPlace(p, "templates"); await eyes(p, "[data-template-view=settings]").click();
  await eyes(p, `[data-insp-screen="${screen}"]`).click(); await tab(p, name); await p.waitForTimeout(300);
}
/** Turns a switch of the settings on or off, as shown. */
export async function flip(p: Page, id: string, on: boolean) {
  await unfold(p, id);
  const t = p.locator(`[data-insp-control="${id}"] input[type=checkbox]`).first();
  if (await t.isChecked() !== on) await t.setChecked(on, { force: true });
  await p.waitForTimeout(200);
}
export async function saveSettings(p: Tab) {
  const was = p.sent.length; await p.locator("#lg-variant-save").click(); await p.waitForTimeout(1800);
  const mine = stores(p).filter(x => p.sent.indexOf(x) >= was);
  if (mine.some(x => x.status >= 400)) throw new Error(`the save was refused: ${JSON.stringify(mine.map(x => [x.method, x.path, x.status]))}`);
  return mine;
}
export const stored = (s: Stage, section: string): Obj => JSON.parse(String((s.db.prepare("SELECT content_json AS j FROM leadgen_sections WHERE public_id=?").get(section) as Obj).j));
export const funnelRow = (s: Stage, funnel: string): Obj => { const r = s.db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE public_id=?").get(funnel) as Obj; return { theme: JSON.parse(r.theme_json ?? "{}"), frame: JSON.parse(r.frame_config_json ?? "{}") }; };
