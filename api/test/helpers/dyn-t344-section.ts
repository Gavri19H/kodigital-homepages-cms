// T344.4: one section open in the section editor, over a fresh database. The set-up is that of p07-last-typed-is-stored.
import { vi } from "vitest";
import type { Locator, Page } from "playwright";
import { adminBrowser } from "./catalogue-admin";
import { openCatalogue } from "./catalogue-store";

export const REFUSED = "Not saved. Check the marked part.", LOST = "Save not confirmed. Try again.", SAVED = "Saved.";
export const START = { headline_text: "Old title", subheadline_text: "Old subtitle", activity: "quote_funnel", vertical: "finance" };
export type Stored = Record<string, unknown>;
export const nap = (ms: number) => new Promise(r => setTimeout(r, ms));

let shared: ReturnType<typeof openCatalogue> | undefined;
async function start() {
  const db = await openCatalogue();
  for (const activity of ["quote_funnel", "Insurance"]) await db.request("POST", "/quotes", { quote_name: "Sample " + activity, activity, verticals: ["finance", "travel"], status: "active" });
  return db;
}
export async function openSection(width: 390 | 1280) {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const db = await (shared ??= start()); // one database, a section and a quote of its own for each test
  const id: string = (await db.request("POST", "/sections", { section_name: "Sample screen", ...START, status: "active", continue_mode: "button", content_json: { components: [
    { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, { type: "Subheadline", question_id: "q_sub", bind: "section_subheadline" },
    { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } })).public_id;
  const made = await db.request("POST", "/quotes", { quote_name: "Sample", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  await db.request("PUT", "/variants/" + made.funnels[0].variants[0].public_id, { pages: [{ slots: [{ kind: "fixed", section_id: id }] }] });
  const ui = await adminBrowser(db), url = `/sections/${id}/edit?quote_id=${made.public_id}`;
  const ready = async (page: Page) => {
    page.setDefaultTimeout(6000); await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    // The next PATCH is stored (or refused) by the server, and the page never hears of it.
    await page.addInitScript(`{ const real = window.fetch.bind(window); window.fetch = async (...a) => { const r = await real(...a);
      if (window.__lose && a[1]?.method === "PATCH") { window.__lose = false; throw new TypeError("Failed to fetch"); } return r; }; }`);
  };
  await ready(ui.page);
  const page = ui.page;
  const open = async (at: Page = page) => {
    if (at === page) await ui.visit(url); else await at.goto("https://editor.invalid/admin/leadgen" + url);
    await at.locator("#lg-section-save:visible").waitFor(); await nap(500);
  };
  await open();
  return { db, ui, page, id, open,
    async window() { const other = await page.context().newPage(); await ready(other); other.on("dialog", d => void d.accept().catch(() => {})); await open(other); return other; },
    async stored(): Promise<Stored> { const now = await db.request("GET", "/sections/" + id); return Object.fromEntries(Object.keys(START).map(k => [k, now[k]])); },
    /** Presses Save; gives the status of each request it sent, and waits for the words. */
    async save(words: string, at: Page = page): Promise<{ status: number[]; said: boolean }> {
      const from = ui.requests.length, sent = () => ui.requests.slice(from).filter(r => r.method === "PATCH" && r.path === "/api/admin/leadgen/sections/" + id).map(r => r.status);
      await at.locator("#lg-section-save").click();
      for (let i = 0; i < 120 && !sent().length; i++) await nap(50);
      const reads = () => at.evaluate(`[...document.querySelectorAll("body *")].some(e => !e.matches("script,style,option") && [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").includes(${JSON.stringify(words)}) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))`).catch(() => false) as Promise<boolean>;
      let said = await reads(); for (let i = 0; i < 100 && !said; i++) { await nap(50); said = await reads(); }
      await nap(500);
      return { status: sent(), said };
    },
    lose: () => page.evaluate("window.__lose = true"),
    close: () => ui.close() };
}
export type Section = Awaited<ReturnType<typeof openSection>>;
export const control = (page: Page, id: string) => page.locator(`[data-insp-control="${id}"] [data-insp-input]:visible`);
export const TITLE = "part-headline/content/headline", ACTIVITY = "fn-outline/section/activity", VERTICAL = "fn-outline/section/vertical";
export const pick = (page: Page, part: string) => page.locator("[data-outline-row]:visible", { hasText: part }).first().click();
export async function type(page: Page, field: Locator, text: string) {
  await field.click(); await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Backspace");
  if (text) await page.keyboard.type(text);
}
export async function toScreenSettings(page: Page) {
  const seen = (words: string, exact = true) => page.getByText(words, { exact }).filter({ visible: true }).first();
  await seen("⋯").click(); await seen("Funnel screens").click(); await seen("Screen settings", false).click();
  await page.locator('[data-insp-entry="fn-outline"] [data-insp-tab-btn="Section"]').click();
}
/** Where the cursor is: which field, its value, and "" or why it is not in sight. */
export const cursor = (page: Page) => page.evaluate(`(() => { const e = document.activeElement, r = e.getBoundingClientRect(), n = Math.round;
  const at = e.id || e.closest("[data-insp-control]")?.dataset.inspControl || e.tagName, field = /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName);
  let why = !field ? "no field: " + at : !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.disabled ? "hidden or off" : "";
  if (!why && (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth)) why = "outside the window: " + [r.left, r.top, r.right, r.bottom].map(n);
  if (!why) for (const x of [r.left + 4, (r.left + r.right) / 2, r.right - 4]) { const over = document.elementFromPoint(x, (r.top + r.bottom) / 2); if (over !== e && !e.contains(over)) why = "covered by " + (over?.outerHTML.slice(0, 90) ?? "nothing"); }
  return { at, field, why, value: field ? e.value : "" }; })()`) as Promise<{ at: string; field: boolean; why: string; value: string }>;
