// T31.2: the funnel page of an invented quote with one pop-up rule. The server and the page are the real ones.
import { API, EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import { answers, happens, openTab, pressUntil, typeOver, type Kit, type Tab } from "./dyn-t31-page";

let kit: Kit, made = 0;
export type FunnelBench = Awaited<ReturnType<typeof openFunnelBench>>;
export async function startFunnelBench() {
  kit = await openKit();
  await (await openFunnelBench()).close(); // the first page of a fresh machine is the slow one
}
export async function closeFunnelBench() { await kit?.close(); }

export async function openFunnelBench(width?: number) {
  const n = ++made;
  const q = await kit.quote(`Made up funnel ${n}`, [1, 2].map(i => ({ headline: `Screen ${i}`, parts: [answers(`k${i}`), { type: "ContinueButton", question_id: `b${i}`, props: { label: "Continue" } }] })));
  const popup = String((await kit.send("POST", "/sections", { section_name: `Made up pop-up ${n}`, activity: "quote_funnel", vertical: "life", headline_text: "Wait", status: "active",
    display_mode: "popup", continue_mode: "auto_advance", content_json: { components: [answers("kp")] } })).public_id);
  await kit.send("PUT", `/dyn/l7/settings?quote=${q.id}`, { rules: [{ id: "exit", popup, trigger: { kind: "back_press" }, where: [q.sections[1]], once: true }] });
  kit.live(q);
  kit.rule.refuse = null;
  const t: Tab = await openTab(kit, width), page = t.page;
  const rules = page.locator("[data-l7-rows] [data-l7-rule]"), often = () => page.locator('[data-l7-rows] select[aria-label="How often"]').first();
  const tableSave = page.locator("[data-l7-save]"), tableSays = page.locator("[data-l7-status]");
  const reportName = page.locator('input[aria-label^="Name in reports"]').first();
  const name = page.locator('input[aria-label="Name"]:visible').first();
  const said = page.locator("#lg-quote-ok:visible, #lg-quote-error:visible");
  const press = (sel: string) => page.locator(`${sel}:visible`).first().click();
  const isTable = (method: string, url: string) => method === "PUT" && new URL(url).pathname === `${API}/dyn/l7/settings`;
  const ready = async () => { await page.locator("[data-tab=templates]").waitFor(); await t.settled(); };

  await page.goto(`${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`);
  await ready();

  return {
    page, often, oftenBefore: "visitor", oftenAfter: "always", reportNameBefore: "",
    async openPopups() {
      await pressUntil("the rule table stands in the tab Pop-ups", () => press("[data-tab=dyn-popups]"), () => often().isVisible());
      await t.settled();
    },
    /** The tab Flow; it opens on its screen 'Test links'. */
    async openFlow() {
      await pressUntil("'Name in reports' stands in the tab Flow", () => press("[data-tab=dyn-flow]"), () => reportName.isVisible());
      await t.settled();
    },
    async setOften(value: string) { await often().selectOption(value); },
    async typeName(words: string) {
      await pressUntil("the funnel's Name stands in the tab Board", async () => { await press("[data-tab=builder]"); await press('[data-insp-tab-btn="Name and activity"]'); }, () => name.isVisible());
      await typeOver(page, name, words);
      await page.keyboard.press("Tab");
    },
    async typeReportName(words: string) { await typeOver(page, reportName, words); await page.keyboard.press("Tab"); },
    /** Presses the page's Save at the top; the words it says when it has ended. */
    async pressPageSave() {
      if (await said.count()) throw new Error("set-up: the page says something before Save was pressed");
      await page.locator("#lg-variant-save").click();
      await happens("the page says something about the Save", async () => await said.count() > 0);
      await t.settled();
      await happens("Save is on again", () => page.locator("#lg-variant-save").isEnabled());
      return (await said.allInnerTexts()).join(" ").replace(/\s+/g, " ").trim();
    },
    async pressTableSave() {
      const answer = page.waitForResponse(r => isTable(r.request().method(), r.url()));
      await tableSave.click();
      const status = (await answer).status();
      if (status !== 200) throw new Error(`set-up: the table's Save was answered with ${status}`);
      await happens("the table says 'Saved'", async () => /^saved/i.test((await tableSays.innerText()).trim()));
      await t.settled();
    },
    /** The table's own Save, answered with the worker's error 500. */
    async refuseTableSave() {
      const before = await tableSays.innerText();
      kit.rule.refuse = r => isTable(r.method, EDITOR + r.path) ? Response.json({ error: "Internal Server Error" }, { status: 500 }) : null;
      const answer = page.waitForResponse(r => isTable(r.request().method(), r.url()));
      await tableSave.click();
      const status = (await answer).status();
      kit.rule.refuse = null;
      if (status !== 500) throw new Error(`set-up: the table's Save was answered with ${status}, not 500`);
      await happens("the table says that it failed", async () => { const now = (await tableSays.innerText()).trim(); return now !== "" && now !== before && !/^(saving|saved)/i.test(now); });
      await t.settled();
    },
    async addRule() { const had = await rules.count(); await page.locator("[data-l7-add]").click(); await happens("the rule is added", async () => await rules.count() > had); },
    async removeRule() { const had = await rules.count(); await rules.first().locator("[data-l7-remove]").click(); await happens("the rule is removed", async () => await rules.count() < had); },
    ruleCount: () => rules.count(),
    /** Presses reload as a person does and says yes to a question: did the browser ask? */
    async reload(): Promise<boolean> {
      const from = t.dialogs.length;
      await page.reload();
      await ready();
      return t.dialogs.slice(from).includes("beforeunload");
    },
    async stored() {
      const saved = (await kit.send("GET", `/dyn/l7/settings?quote=${q.id}`)).rules as Obj[], flow = (await kit.send("GET", `/dyn/l12/flow?quote_id=${q.id}`)).settings as Obj;
      const once = saved[0]?.once;
      return { rules: saved.length, often: once === true ? "visitor" : once === false ? "always" : once as string | undefined,
        name: (kit.database.prepare("SELECT quote_name AS n FROM leadgen_quotes WHERE public_id = ?").get(q.id) as Obj).n as string,
        reportName: ((flow.screens ?? []) as Obj[]).map(s => s.report_name).find(Boolean) as string ?? "" };
    },
    close: () => page.context().close(),
  };
}
