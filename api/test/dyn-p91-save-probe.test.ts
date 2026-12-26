// Throwaway probe (builder): what the funnel page's Save says.
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
let kit: Awaited<ReturnType<typeof openKit>>, n = 0;
beforeAll(async () => { kit = await openKit({ seedOffers: false }); }, 60_000);
afterAll(async () => { await kit?.close(); }, 60_000);
const vis = (p: Page, s: string) => p.locator(s).filter({ visible: true }).first();
async function open() {
  const q = await kit.quote("Boat " + ++n, [{ headline: "Start", parts: [{ type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] }]);
  const id = crypto.randomUUID();
  await kit.send("PUT", `/dyn/l11/quotes/${q.id}/connectors`, { v: 1, connectors: [{ id, name: "Pine", kind: "web", web: { method: "POST", url: "https://post.example/in", body: "json", headers: [] } }], plan: [] });
  const page = await kit.open(1280, 1000);
  await page.goto(`${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`);
  await page.locator("#lg-variant-save:enabled").waitFor(); await page.waitForTimeout(800);
  const from = kit.sent.length;
  const show = async (tab: string, screen: string, target: string) => { await expect.poll(async () => {
    if (await vis(page, target).isVisible()) return true;
    for (const s of [`[data-tab="${tab}"]`, screen && `[data-insp-screen="${screen}"]`]) if (s && await vis(page, s).isVisible()) await vis(page, s).click({ timeout: 2000 }).catch(() => {});
    return vis(page, target).isVisible(); }, { timeout: 12_000, message: target }).toBe(true); };
  const top = async () => { await page.locator("#lg-variant-save").click(); await page.locator("#lg-variant-save:enabled").waitFor(); const m = page.locator("#lg-quote-ok:visible, #lg-quote-error:visible"); await m.first().waitFor(); return (await m.allInnerTexts()).join(" | "); };
  const C = '[data-insp-control="scr-connections/web-address/name"] input', P = '[data-insp-control="theme-progress/style/fills-by"]', H = '[data-insp-control="fn-board/name-and-activity/name"] input';
  const c = async (v: string) => { await show("dyn-connectors", "scr-connections", '[data-insp-screen="scr-connections"], ' + C);
    await expect.poll(async () => { if (await vis(page, C).isVisible()) return true; for (const t of ["Web address"]) { const b = vis(page, `[data-insp-tab-btn="${t}"]`); if (await b.isVisible()) await b.click(); } return vis(page, C).isVisible(); }, { timeout: 12_000 }).toBe(true);
    await vis(page, C).fill(v); await page.keyboard.press("Tab"); };
  const p = async () => { await vis(page, "[data-tab=templates]").click(); await vis(page, "[data-template-view=settings]").click(); await show("templates", "theme-progress", '[data-insp-entry="theme-progress"] [data-insp-tab-btn="Style"]'); await vis(page, '[data-insp-entry="theme-progress"] [data-insp-tab-btn="Style"]').click(); await vis(page, P).waitFor(); const s = vis(page, P + " select"); if (await s.isVisible()) await s.selectOption({ label: "Steps passed" }); else await vis(page, P + ' [data-insp-option="Steps passed"]').click(); };
  const d = async () => { await show("dyn-connectors", "", "[data-l11-edit]"); await vis(page, "[data-l11-edit]").click(); await vis(page, "[data-l11-editor] input[name=name]").fill("Elm"); await vis(page, "[data-l11-done]").click(); };
  const h = async () => { await page.locator('[data-tab="builder"]').first().click(); await expect.poll(async () => { const b = vis(page, '[data-insp-tab-btn="Name and activity"]'); if (!await vis(page, H).isVisible() && await b.isVisible()) await b.click(); return vis(page, H).isVisible(); }, { timeout: 12_000 }).toBe(true); await vis(page, H).fill("Hill" + n); await page.keyboard.press("Tab"); };
  const settings = async () => { await vis(page, "[data-insp-host-save]").click(); await expect.poll(async () => (await page.locator("[data-insp-host-status]:visible").allInnerTexts()).join()).toMatch(/Saved/); };
  const sent = () => kit.sent.slice(from).filter(s => s.method !== "GET" && !/preview|plan|check|validate/.test(s.path)).map(s => s.path.replace(/^.*leadgen/, "").replace(/lg\w_\w+/g, "*"));
  return { page, q, top, c, p, d, h, settings, sent };
}
type E = Awaited<ReturnType<typeof open>>;
const row = (name: string, run: (e: E) => Promise<void>) => it(name, async () => { const e = await open(); try { await run(e); } finally { kit.rule.refuse = null; await e.page.context().close(); } }, 90_000);
const warns = (text: string, area: RegExp) => { expect(text).not.toMatch(/^Saved/); expect(text).toMatch(area); expect(text).not.toContain("Press Save"); };
row("1 no tab opened", async e => { expect(await e.top()).toBe("Saved."); });
row("2/5/8 C", async e => { await e.c("Oak"); warns(await e.top(), /Unsaved changes in Connectors\./); warns(await e.top(), /Connectors/); expect(e.sent()).toEqual([]); await e.settings(); expect(await e.top()).toBe("Saved."); });
row("2/5/8 P", async e => { await e.p(); warns(await e.top(), /Unsaved changes in Progress settings\./); warns(await e.top(), /Progress/); expect(e.sent()).toEqual([]); await e.settings(); expect(await e.top()).toBe("Saved."); });
row("2/5 D", async e => { await e.d(); warns(await e.top(), /Connectors/); expect(e.sent()).toEqual([]); await e.page.locator("[data-l11-save]").click(); await expect.poll(() => e.page.locator("[data-l11-status]").innerText()).toBe("Saved"); expect(await e.top()).toBe("Saved."); });
row("3 H, C and P", async e => { await e.h(); await e.c("Oak"); await e.p(); warns(await e.top(), /Connectors, Progress settings/); expect(e.sent()).toHaveLength(1); expect((kit.database.prepare("SELECT quote_name FROM leadgen_quotes WHERE public_id=?").get(e.q.id) as Obj).quote_name).toBe("Hill" + n); });
row("7 D's Save held, then refused", async e => {
  let go!: () => void; const gate = new Promise<void>(r => { go = r; });
  await e.page.route("**/connectors", async r => { if (r.request().method() !== "PUT") return r.fallback(); await gate; await r.fulfill({ status: 500, json: { error: "Refused" } }); });
  await e.d(); await e.page.locator("[data-l11-save]").click();
  warns(await e.top(), /Connectors is being saved/); go(); await e.page.locator("[data-l11-save]:enabled").waitFor(); warns(await e.top(), /Unsaved changes in Connectors/);
});
row("9 C and D changed back; tab only opened", async e => { await e.c("Oak"); await e.c("Pine"); expect(await e.top()).toBe("Saved."); });
row("the page's own error stays beside the unsaved work", async e => { await e.h(); await e.p(); kit.rule.refuse = r => r.method !== "GET" && r.path.includes("/quotes/") ? Response.json({ error: "Refused by test" }, { status: 500 }) : null; const text = await e.top(); expect(text).toMatch(/Refused by test/); expect(text).toMatch(/Progress settings/); });
row("the connectors' script not there", async e => { await e.page.evaluate(() => { delete (globalThis as unknown as Obj).__L11_AREA__; }); expect(await e.top()).toBe("Saved."); });
row("6 P made while Hill's reply is held", async e => {
  let go!: () => void, came!: () => void; const gate = new Promise<void>(r => { go = r; }), here = new Promise<void>(r => { came = r; });
  await e.h(); await e.page.route("**/api/admin/**", async r => { if (r.request().method() === "GET" || !/\/quotes\//.test(r.request().url())) return r.fallback(); came(); await gate; return r.fallback(); });
  await e.page.locator("#lg-variant-save").click(); await here; await e.p(); go(); await e.page.locator("#lg-variant-save:enabled").waitFor();
  warns(await e.page.locator("#lg-quote-ok:visible, #lg-quote-error:visible").innerText(), /Progress settings/); expect(e.sent()).toHaveLength(1);
});
