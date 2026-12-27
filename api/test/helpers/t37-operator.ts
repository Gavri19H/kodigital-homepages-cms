// T37: what an operator does in the editor, by the names that stand on the screen, and how the list 'Check before
// publishing' is read: Activation, Status, 'Open check'. Written from the page tasks/T37-tester.md and from the screen alone.
import type { Locator, Page } from "playwright";
import { openPlace } from "./quote-tabs";

export interface Finding { kind: string; text: string }
const BASE = "/admin/leadgen";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const exactly = (s: string) => new RegExp(`^\\s*${esc(s)}\\s*$`);

export function operator(page: Page, origin: string) {
  const settle = async () => { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(250); };
  /** Always a fresh load, never only another hash. */
  const go = async (path: string) => { await page.goto("about:blank"); await page.goto(origin + BASE + path); await settle(); };
  const tab = (name: string) => page.locator(`[data-insp-tab-btn="${name}"]:visible`).first().click();
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true }).first();
  /** Waits for the answer of the write that a press sends, and says what came. */
  async function sends(press: () => Promise<unknown>, path: RegExp) {
    const [res] = await Promise.all([page.waitForResponse(r => r.request().method() !== "GET" && path.test(r.url())), press()]);
    const text = await res.text().catch(() => "");
    if (!res.ok()) throw new Error(`${res.request().method()} ${res.url()}: ${res.status()} ${text.slice(0, 300)}`);
    await settle();
  }
  const setting = (label: string): Locator => page.locator("[data-insp-control]:visible")
    .filter({ has: page.locator(".form-label").filter({ hasText: new RegExp(`^\\s*${esc(label)}`) }) }).last();

  return {
    page, go, settle, tab, button, sends, setting,
    /* ---------- the list ---------- */
    async list(quote: string, funnel: string): Promise<Finding[]> {
      await go(`/quotes/${quote}/edit?funnel=${funnel}`);
      await openPlace(page, "activation"); await tab("Status"); await settle();
      const open = button(/^Open check/);
      if (await open.count()) await open.click();
      const rows = await page.locator("#lg-preflight-panel").evaluate((panel: any) => [...panel.querySelectorAll("*")]
        .filter((e: any) => /^(warning|error|blocker|blocked|blocks?)$/i.test(e.textContent.trim()) && !e.children.length && e.checkVisibility())
        .map((badge: any) => ({ kind: badge.textContent.trim().toLowerCase(), text: badge.parentElement.textContent.replace(/\s+/g, " ").trim().slice(badge.textContent.trim().length).trim() })));
      // Said twice in two places counts once; said twice in one place stays two.
      return rows as Finding[];
    },
    /* ---------- a screen in the section editor ---------- */
    screen: (section: string, quote: string) => go(`/sections/${section}/edit?quote_id=${quote}`),
    async part(qid: string) { await page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().click(); await page.waitForTimeout(250); },
    async layer(name: string | RegExp, nth = 0) { await page.locator("[data-outline-row]:visible").filter({ hasText: name }).nth(nth).click(); await page.waitForTimeout(250); },
    async sectionRow() { await page.locator("[data-outline-current-section]").click(); await page.waitForTimeout(250); },
    async add(part: string) {
      const piece = page.locator(`[data-part-id="${part}"]:visible`).first();
      // A press can come before the editor listens, so it is repeated for a while.
      for (let i = 0; i < 20 && !await piece.count(); i++) { await page.locator('[data-rail-tab="add"]').click(); await page.waitForTimeout(250); }
      await piece.click(); await page.waitForTimeout(400);
    },
    /** Save in the top bar, with the question it asks when a live funnel uses the screen ('Save for all'). */
    async saveScreen(where = /\/sections\/lgs_\w+$/) {
      await sends(async () => {
        await page.locator("#lg-section-save").click();
        const all = page.locator("[data-insp-save-all]:visible");
        await all.waitFor({ timeout: 1500 }).then(() => all.click(), () => {});
      }, where);
    },
    async option(label: string, name: string) { const all = page.locator("[data-insp-control]:visible").filter({ has: page.locator(`[data-insp-option="${name}"]`) });
      const named = all.filter({ hasText: new RegExp(`^\\s*${esc(label)}`) });
      if (!await named.count()) throw new Error(`no ${label} with ${name}; there: ${(await all.allInnerTexts()).join(" / ").replace(/\s+/g, " ")}`);
      await named.last().locator(`[data-insp-option="${name}"]`).click(); await page.waitForTimeout(200); },
    /* ---------- the board ---------- */
    board: (quote: string, funnel: string, variant?: string) => go(`/quotes/${quote}/edit?funnel=${funnel}${variant ? `&variant=${variant}` : ""}`),
    async rule(name: string, on: boolean) {
      // T128: the switch stands in the menu of the rule's card.
      await page.locator("[data-qr-card]:visible").filter({ hasText: name }).first().locator("[data-qr-open]").click();
      const toggle = page.locator("[data-qr-toggle]:visible").first();
      if (await toggle.isChecked() === on) throw new Error(`set-up: the rule ${name} already is ${on ? "on" : "off"}`);
      await sends(() => toggle.click(), /routing-rules/);
    },
    async newRule(name: string, value: string, target: string) {
      await page.locator("[data-qr-new]").click();
      await page.locator("[data-qr-modal-name]").fill(name);
      await button("+ Condition").click();
      await page.locator(".lg-rb-field:visible").last().selectOption({ value: "goal" });
      await page.locator(".lg-rb-value:visible").last().fill(value);
      await page.locator("#lg-qr-modal [data-qr-action-toggle]").first().click();
      await page.locator("[data-qr-target-funnel]").selectOption({ label: target });
      await sends(() => page.locator("[data-qr-save]").click(), /routing-rules/);
    },
    async pageMenu(section: string, item: string) {
      const chip = page.locator("[data-sec-chip]:visible").filter({ has: page.locator(".lg-sc-name").filter({ hasText: exactly(section) }) }).first();
      await chip.locator('xpath=ancestor::*[.//*[@data-page-kebab]][1]').locator("[data-page-kebab]").first().click();
      // The board saves a moved page by itself.
      await sends(() => page.locator("[role=menuitem]:visible").filter({ hasText: exactly(item) }).first().click(), /\/variants\/lgn_\w+$/);
    },
    /** The pages of a version as the board shows them. */
    async order() {
      return page.locator("[data-sec-chip]:visible").filter({ has: page.locator("xpath=ancestor::*[.//*[@data-page-kebab]]") }).locator(".lg-sc-name").allInnerTexts();
    },
    async more(summary: string) {
      const s = page.locator("summary:visible").filter({ hasText: summary }).first();
      if (!await s.evaluate((e: any) => e.parentElement.open)) await s.click();
      await page.waitForTimeout(200);
    },
  };
}
export type Operator = ReturnType<typeof operator>;
