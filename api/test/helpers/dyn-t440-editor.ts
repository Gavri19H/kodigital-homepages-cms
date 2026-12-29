import { ruleWhere } from "./dyn-t354-logic";
import { expect, vi } from "vitest";
import type { Page } from "playwright";
import * as fixture from "./t02-nothing-lost";
import { startEditor } from "./dyn-t18-editor";
import { pressesTo } from "./quote-tabs";
import { judge, labels, picture, twice } from "./cms-design";
import { check } from "./dyn-t440-screen";

export async function shared(width: number) {
  const kit = await fixture.openKit();
  const original = kit.send;
  vi.spyOn(kit, "send").mockImplementation((...args) => {
    if (args[0] === "PUT" && args[1].startsWith("/dyn/l12/flow?")) {
      const body = args[2] as { screens: fixture.Obj[] };
      body.screens[0]!.quiz_end = true;
    }
    return original(...args);
  });
  const open = kit.open;
  vi.spyOn(kit, "open").mockImplementation(() => open(width, width === 390 ? 844 : 900));
  const setup = vi.spyOn(fixture, "openKit").mockResolvedValueOnce(kit);
  const world = await startEditor().finally(() => setup.mockRestore());
  return { world, async close() { await world.stop(); kit.database.close(); } };
}

type Kit = Awaited<ReturnType<typeof fixture.openKit>>;
const base = fixture.EDITOR + "/admin/leadgen";
const next = () => ({ type: "ContinueButton", question_id: "q_next", props: { label: "Next" } });
const heading = () => ({ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" });
async function show(page: Page, target: string, ...steps: string[]) {
  await expect.poll(async () => {
    if (await page.locator(target).isVisible()) return true;
    for (const step of steps) {
      const button = page.locator(step).filter({ visible: true }).first();
      if (await button.isVisible()) await button.click({ timeout: 2000 });
    }
    return page.locator(target).isVisible();
  }, { timeout: 8000, message: target }).toBe(true);
}

export const settings = "/dyn/l7/settings";
export async function popup(kit: Kit, page: Page, row: string) {
  const name = "Tables " + row;
  const q = await kit.quote(name, [{ headline: "Start", parts: [heading(), next()] }]);
  const popup = await kit.send("POST", "/sections", {
    section_name: ("Dialog " + row + " " + "Personal consultation ".repeat(4)).slice(0, 80).trim(), activity: "quote_funnel", vertical: "life", headline_text: "Wait",
    status: "active", display_mode: "popup", continue_mode: "button", content_json: { components: [heading(), next()] },
  });
  const path = "/dyn/l7/settings?quote=" + q.id;
  await kit.send("PUT", path, { rules: [{ id: "sample", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true }] });
  await page.goto(`${base}/quotes/${q.id}/edit?funnel=${q.funnel}`);
  const howOften = '[data-l7-rule] select[aria-label="How often"]';
  const often = page.locator(howOften);
  async function popups() {
    await show(page, "[data-l7-summary]", ...pressesTo("dyn-popups"));
    await ruleWhere(page);
    await page.locator("[data-l7-add]:enabled").waitFor();
  }
  await popups();
  const save = page.locator("[data-l7-save]"), status = page.locator("[data-l7-status]");
  const log: string[] = [];
  page.on("request", r => { if (r.url().includes(settings)) log.push(r.method()); });
  async function press(twice = false) {
    const answered = page.waitForEvent("requestfinished", r => r.method() === "PUT" && r.url().includes(settings));
    if (twice) await save.dblclick();
    else await save.click();
    await answered;
    await settle();
  }
  async function settle() {
    await expect.poll(async () => !(await save.getAttribute("aria-busy") === "true" || /Saving/.test(await status.innerText())),
      { message: "Save Pop-ups, still saving, expected a result" }).toBe(true);
  }
  return { path, often, popups, status, log, save, press, settle,
    stored: async () => (await kit.send("GET", path)).rules as fixture.Obj[] };
}

export async function design(page: Page, name: string) {
  await picture(page, name);
  const rules = "[data-l7-quote]";
  const result = [
    ...await judge(page, { root: ".lg-qgroups", tabs: ["Screens", "Look", "Logic", "Data", "Launch"], tabsAt: ".lg-qgroups > [role=tab]" }),
    ...await judge(page, { root: rules, tables: true }),
    ...twice(await labels(page, "[data-l7-rule]")),
  ];
  check("Open Pop-ups " + name, result, []);
}
