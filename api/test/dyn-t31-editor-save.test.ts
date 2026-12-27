// T31. Each case opens a fresh page on its own synthetic quote. Only the first
// section PATCH's answer is held. Plans, previews and later saves run normally.
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { saveSection } from "./helpers/dyn-look-section-save";
import { API, EDITOR, openKit } from "./helpers/t02-nothing-lost";
import { pressesTo } from "./helpers/quote-tabs";

let kit: Awaited<ReturnType<typeof openKit>>;
beforeAll(async () => { kit = await openKit({ seedOffers: false }); }, 30_000);
afterAll(async () => { await kit?.close(); kit?.database.close(); }, 30_000);

const base = EDITOR + "/admin/leadgen";
const next = () => ({ type: "ContinueButton", question_id: "q_next", props: { label: "Next" } });
const heading = () => ({ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" });

function scenario(name: string, run: (page: Page) => Promise<void>) {
  it(name, async () => {
    const page = await kit.open(1280, 1000);
    try {
      await run(page);
    } finally {
      await page.context().close();
    }
  }, 45_000);
}

// The editor can show a tab before its click listener is ready.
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

const changed = "Edited heading";
const longer = changed + "X";
const key = "box.corners.all";
const sectionSave = "#lg-section-save";
const titleField = '[data-insp-control="part-headline/content/headline"] textarea';
const outline = (qid: string) => `[data-outline-qid="${qid}"] [data-outline-row="part"]`;

async function section(page: Page, row: number) {
  const q = await kit.quote("Cursor " + row, [{ headline: "First heading", parts: [heading(), next()] }]);
  const id = q.sections[0]!;
  const original = row === 6 ? "7" : "";
  const parts = kit.stored(id);
  if (original) parts[0]!.look = { headline: { [key]: Number(original) } };
  parts[1]!.look = { button: { [key]: 23 } };
  await kit.send("PATCH", "/sections/" + id, { content_json: { components: parts } });
  kit.live(q);
  await page.goto(`${base}/sections/${id}/edit?quote_id=${q.id}&funnel=${q.funnel}`);

  const headline = page.locator(titleField);
  const corners = page.locator(`[data-insp-tab="Style"] [data-look-key="${key}"] input[type=number]`);
  async function content() {
    await show(page, titleField, outline("q_title"), '[data-insp-entry="part-headline"] [data-insp-tab-btn="Content"]');
  }
  async function style(part: "headline" | "button" = "headline") {
    const tab = `[data-insp-entry="part-${part}"] [data-insp-tab-btn="Style"]`;
    await show(page, tab, outline(part === "headline" ? "q_title" : "q_next"));
    await page.locator(tab).click();
    const fold = page.locator(`[data-insp-entry="part-${part}"] [data-insp-tab="Style"] :is(summary,button)`).filter({ hasText: /^\s*Corners\s*$/, visible: true }).first();
    await fold.waitFor();
    if (!await corners.isVisible()) await fold.click();
    await corners.waitFor();
  }
  async function readSaved(words: string, value: string) {
    // saveSection waits for the clean save's own page load.
    await content();
    expect(await headline.inputValue()).toBe(words);
    await style();
    expect(await corners.inputValue()).toBe(value);
    expect(kit.stored(id)[0]!.look.headline[key]).toBe(Number(value));
  }
  await content();
  if (row === 6) {
    await style();
    expect(await corners.inputValue()).toBe(original);
    await content();
  }
  await headline.fill(changed);
  return { id, headline, corners, original, content, style, readSaved };
}

async function holdSectionSave(page: Page, id: string, during: () => Promise<void>) {
  const path = API + "/sections/" + id;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let held = false;
  await page.route(EDITOR + path, async route => {
    const request = route.request();
    if (request.method() !== "PATCH" || held) return route.fallback();
    const reply = await kit.ask(path, { method: "PATCH", headers: request.headers(), body: request.postData() });
    const body = Buffer.from(await reply.arrayBuffer());
    held = true;
    await gate;
    await route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body });
  });
  const all = page.locator("[data-insp-save-all]");
  const answer = page.waitForResponse(r => r.request().method() === "PATCH" && r.url() === EDITOR + path, { timeout: 25_000 });
  answer.catch(() => {}); // a failed action below can close the page first
  try {
    await page.locator(sectionSave).click();
    await expect.poll(() => held || all.isVisible(), { timeout: 8000 }).toBe(true);
    if (!held) await all.click();
    await expect.poll(() => held, { timeout: 8000 }).toBe(true);
    await during();
  } finally {
    release();
  }
  const response = await answer;
  expect(response.status()).toBe(200);
  await response.finished();
  await page.locator(sectionSave + ":enabled").waitFor();
  const sent = response.request().postDataJSON();
  expect(sent.headline_text).toBe(changed);
  const content = typeof sent.content_json === "string" ? JSON.parse(sent.content_json) : sent.content_json;
  expect(content?.components?.[0]?.look?.headline?.[key]).toBeUndefined();
  expect(kit.stored(id)[0]!.look?.headline?.[key]).toBeUndefined();
  expect(kit.database.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id = ?").get(id).headline_text).toBe(changed);
}

const cursorRows = [
  "finish typing and save", "focus before the answer", "leave with Tab before the answer",
  "switch parts and return", "Undo once", "clean save outside Different here",
];
cursorRows.forEach((label, i) => {
  const row = i + 1;
  scenario(`T31.1/${row} ${label}`, async page => {
    const { id, headline, corners, original, content, style, readSaved } = await section(page, row);
    if (row === 6) {
      await saveSection(page);
      await readSaved(changed, original);
      return;
    }
    const extraLetter = row === 2 || row === 3;
    if (!extraLetter) await style();
    await holdSectionSave(page, id, async () => {
      if (extraLetter) {
        await headline.click();
        await page.keyboard.press("End");
        await page.keyboard.type("X");
        expect(await headline.inputValue()).toBe(longer);
        await style();
      }
      expect(await corners.inputValue()).toBe(original);
      await corners.click();
      if (row === 3) {
        await page.keyboard.type("12");
        await page.keyboard.press("Tab");
      } else if (row !== 2) {
        await page.keyboard.type("1");
        expect(await corners.inputValue()).toBe("1");
      }
    });

    // No locator action that could restore focus or the selection.
    if (row !== 3) await page.keyboard.type(row === 2 ? "12" : "2");
    await corners.waitFor();
    expect(await corners.inputValue()).toBe("12");
    expect(await page.locator(sectionSave).isEnabled()).toBe(true);
    if (row === 4) {
      await style("button");
      expect(await corners.inputValue()).toBe("23");
      await style();
      expect(await corners.inputValue()).toBe("12");
    } else if (row === 5) {
      await page.locator('[data-studio-topbar] summary[title="More actions"]').click();
      await page.locator('[data-studio-topbar] [data-studio-act="undo"]').click();
      if (!await corners.isVisible()) await style();
      await expect.poll(() => corners.inputValue()).toBe(original);
      await style("button");
      expect(await corners.inputValue()).toBe("23");
      await content();
      expect(await headline.inputValue()).toBe(changed);
    } else {
      await saveSection(page);
      await readSaved(extraLetter ? longer : changed, "12");
    }
  });
});

async function funnel(page: Page, row: string) {
  const name = "Tables " + row;
  const q = await kit.quote(name, [{ headline: "Start", parts: [heading(), next()] }]);
  const popup = await kit.send("POST", "/sections", {
    section_name: "Dialog " + row, activity: "quote_funnel", vertical: "life", headline_text: "Wait",
    status: "active", display_mode: "popup", continue_mode: "button", content_json: { components: [heading(), next()] },
  });
  const path = "/dyn/l7/settings?quote=" + q.id;
  await kit.send("PUT", path, { rules: [{ id: "sample", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true }] });
  await page.goto(`${base}/quotes/${q.id}/edit?funnel=${q.funnel}`);
  const panel = page.locator('[data-panel="dyn-popups"]');
  const rows = panel.locator('[data-l7-rows] [data-l7-rule]');
  const often = panel.locator('select[name="once"]');
  const frequency = {
    inputValue: () => often.inputValue(),
    async selectOption(value: "always" | "visitor") {
      const label = value === "always" ? "Every time" : "Once per visitor";
      const choice = panel.getByRole("button", { name: label, exact: true });
      if (await choice.isVisible()) await choice.click();
      else await often.selectOption(value);
    },
    count: () => rows.count(),
  };
  async function popups() {
    await show(page, '[data-l7-add]:enabled', ...pressesTo("dyn-popups"));
    await rows.first().waitFor();
    if (!await panel.locator('select[name="popup"]:visible').count()) {
      const first = rows.first();
      const toggle = first.locator('button[aria-expanded],summary,[role="button"]');
      await (await toggle.count() ? toggle.first() : first).click();
    }
    await often.waitFor({ state: "attached" });
    await page.locator("[data-l7-add]:enabled").waitFor();
  }
  async function rename() {
    const selector = '[data-insp-control="fn-board/name/name"] input';
    await show(page, selector, ...pressesTo("builder"), '[data-insp-tab-btn="Name"]');
    const field = page.locator(selector);
    await expect.poll(() => field.inputValue()).toBe(name);
    await field.fill("Changed funnel");
    await page.keyboard.press("Tab");
  }
  function storedName() {
    return kit.database.prepare("SELECT quote_name FROM leadgen_quotes WHERE public_id = ?").get(q.id).quote_name;
  }
  async function storedRules() {
    return (await kit.send("GET", path)).rules;
  }
  return { popups, often: frequency, rename, storedName, storedRules };
}

async function savePage(page: Page) {
  await page.locator("#lg-variant-save").click();
  await page.locator("#lg-variant-save:enabled").waitFor();
  const notices = page.locator("#lg-quote-ok:visible, #lg-quote-error:visible");
  await notices.first().waitFor();
  return (await notices.allInnerTexts()).map(text => text.trim());
}

function named(notices: string[], area: string) {
  expect(notices).not.toContain("Saved.");
  const message = notices.join(" ").replace(/\s+/g, " ");
  expect(message).toContain("Unsaved changes in");
  expect(message).toContain(area);
  expect(message).toContain("Save of their own");
}

async function saveTable(page: Page, status: 200 | 500) {
  const settings = "/dyn/l7/settings";
  if (status === 500) kit.rule.refuse = r => r.method === "PUT" && r.path.includes(settings)
    ? Response.json({ error: "Refused" }, { status }) : null;
  try {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "PUT" && r.url().includes(settings)),
      page.locator("[data-l7-save]").click(),
    ]);
    expect(response.status()).toBe(status);
    expect(response.request().headers()["if-match"]).toMatch(/^(?!\*$).+/);
    await page.locator("[data-l7-status]").filter({ hasText: status === 500 ? /^Save not confirmed\. Try again\.$/ : /^Saved\.$/ }).waitFor();
  } finally {
    kit.rule.refuse = null;
  }
}

// The kit accepts dialogs, so count the real browser questions while allowing the reload to finish.
async function reload(page: Page, ask: boolean) {
  const dialogs: string[] = [];
  page.on("dialog", dialog => dialogs.push(dialog.type()));
  expect((await page.reload())?.ok()).toBe(true);
  expect.soft(dialogs).toEqual(ask ? ["beforeunload"] : []);
}

for (const row of [1, 2, 5, 6, 7]) {
  scenario(`T31.2/${row} How often and the two Save buttons`, async page => {
    const { popups, often, rename, storedName, storedRules } = await funnel(page, String(row));
    if (row === 2) await rename();
    await popups();
    const before = await storedRules();
    expect(await often.inputValue()).toBe("visitor");
    await often.selectOption("always");
    if (row === 7) {
      await saveTable(page, 500);
      await reload(page, true);
      return;
    }
    const notices = await savePage(page);
    expect(await often.inputValue()).toBe("always");
    expect(await storedRules()).toEqual(before);
    if (row === 2) expect(storedName()).toBe("Changed funnel");
    if (row < 3) {
      named(notices, "Pop-up rules");
      return;
    }
    if (row === 5) await saveTable(page, 200);
    else await often.selectOption("visitor");
    expect(await savePage(page)).toEqual(["Saved."]);
    await reload(page, false);
    await popups();
    expect(await often.inputValue()).toBe(row === 5 ? "always" : "visitor");
  });
}

for (const action of ["add", "remove"]) {
  scenario(`T31.2/3 reload after ${action}`, async page => {
    const { popups, often } = await funnel(page, "3 " + action);
    await popups();
    expect(await often.count()).toBe(1);
    await page.locator(action === "add" ? "[data-l7-add]" : "[data-l7-remove]").click();
    expect(await often.count()).toBe(action === "add" ? 2 : 0);
    await reload(page, true);
  });
}

for (const part of ["a", "b"]) {
  scenario(`T31.2/4${part} Flow first, Name in reports`, async page => {
    await funnel(page, "4" + part);
    const selector = '[data-l12-screen] input[name="report_name"]';
    await show(page, selector, ...pressesTo("dyn-flow"), '[data-l12-screen] details:not([open]) > summary');
    const reports = page.locator(selector);
    await reports.fill("Changed report");
    expect(await reports.inputValue()).toBe("Changed report");
    const notices = part === "a" ? await savePage(page) : [];
    await reload(page, true);
    if (part === "a") named(notices, "Flow");
  });
}
