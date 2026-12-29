import { randomUUID } from "node:crypto";
import { openPlace } from "../test/helpers/quote-tabs";
import { expect, test as base, type APIRequestContext, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { CalcNode } from "../src/public/leadgen/dynamic/shared/variables";
import { l1SettingsUrl, sampleVisitor, seedL1Quote, timerSeconds, type SeededL1Quote } from "./dyn-l1-seed";
import { json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

const desktop = { width: 1280, height: 800 };
const mobile = { width: 375, height: 812 };
type Viewport = typeof desktop;
type AgeGroup = "30–39" | "40–49";

// Test-scoped so edits, copies, and visitor storage all belong to one case.
const test = base.extend<{ quote: SeededL1Quote }>({
  quote: async ({ request }, use) => { await use(await seedL1Quote(request)); },
});
test.use({ viewport: desktop, launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.setTimeout(60_000);

function bmi(weightKg: number, heightCm: number): number {
  return Math.round(10 * weightKg / (heightCm / 100) ** 2) / 10;
}

function pounds(weightKg: number): string {
  return `${Math.round(weightKg * 2.205)} lbs`;
}

function mmss(seconds: number): string {
  return [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, "0")).join(":");
}

interface Settings {
  v: number;
  calcs: Array<{ id: string; label: string; tree: CalcNode }>;
  timers: Array<{ id: string; label: string; start: string; seconds: number }>;
  samples: Record<string, unknown>;
}

async function readSettings(request: APIRequestContext, quoteId: string): Promise<Settings> {
  const { settings } = await json<{ settings: Settings }>(await request.get(l1SettingsUrl(quoteId)), "read variables settings");
  return settings;
}

function leaves(node: CalcNode): CalcNode[] {
  return "op" in node ? node.args.flatMap(leaves) : [node];
}

async function valuesTab(page: Page, tab: "Calculation" | "Samples" | "Timer") {
  await page.locator(`[data-insp-entry="fn-values"]:visible [data-insp-tab-btn="${tab}"]`).click();
  const panel = page.locator("section[data-l1-vars][data-quote-id]:visible");
  await expect(panel).toBeVisible();
  await expect(page.locator('[data-insp-entry="fn-values"]:visible [data-insp-tab-btn][aria-selected="true"]')).toHaveText(tab);
  return panel;
}

async function variablesTab(page: Page, quote: SeededL1Quote): Promise<Locator> {
  await page.goto(`/admin/leadgen/quotes/${quote.quotePublicId}/edit`);
  await openPlace(page, "dyn-variables");
  return valuesTab(page, "Calculation");
}

function example(panel: Locator, id: string): Locator {
  return panel.locator(`li[data-l1-row="${id}"] [data-l1-example]`);
}

async function newCalculation(panel: Locator): Promise<Locator> {
  await panel.getByRole("button", { name: "+ New calculation", exact: true }).click();
  return panel.locator("[data-l1-calc-editor]");
}

async function saveVariables(panel: Locator): Promise<void> {
  const [saved] = await Promise.all([
    panel.page().waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === LG_API + "/dyn/l1/variables"),
    panel.getByRole("button", { name: "Save values", exact: true }).click(),
  ]);
  expect(saved.ok(), `Save values returned HTTP ${saved.status()}`).toBe(true);
  await expect(panel.locator("[data-l1-status]:visible")).toHaveText("Saved");
}

async function openResultStudio(page: Page, quote: SeededL1Quote): Promise<void> {
  await page.goto(`/admin/leadgen/sections/${quote.sectionC.public_id}/edit?quote_id=${quote.quotePublicId}`);
  await expect(page.locator('[data-outline-qid="goal_note"] [data-outline-row="part"]')).toBeVisible();
}

const note = '[data-insp-control="part-text/content/text"]:visible';
async function goalNotePicker(page: Page): Promise<Locator> {
  const canvas = page.frameLocator("#lg-studio-canvas-frame").locator("#lg-studio-canvas-render");
  await canvas.getByText("Goal note", { exact: true }).click();
  await page.locator('[data-insp-entry="part-text"]:visible [data-insp-tab-btn="Content"]').click();
  const field = page.locator(note).locator("textarea");
  await expect(field).toHaveValue("Goal note ");
  await field.focus();
  await field.evaluate((input: HTMLInputElement) => input.setSelectionRange(input.value.length, input.value.length));
  const insert = page.locator(note).getByRole("button", { name: "Insert value", exact: true });
  await expect(insert).toHaveAttribute("data-dyn-var-target", await field.getAttribute("id") ?? "");
  await insert.click();
  return page.getByRole("dialog", { name: "Insert a value", exact: true });
}

async function saveSection(page: Page): Promise<void> {
  await page.locator("#lg-section-save").click();
  await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Save for all", exact: true }).click()]);
}

interface VisitorAnswers {
  weightKg: number;
  heightCm: number;
  nickname: string;
  ageGroup: AgeGroup;
}

async function reachResults(page: Page, quote: SeededL1Quote, viewport: Viewport, answers: Partial<VisitorAnswers> = {}) {
  const { weightKg, heightCm, nickname, ageGroup } = { ...sampleVisitor, nickname: "Alex", ageGroup: "40–49", ...answers };
  await page.setViewportSize(viewport);
  await page.goto(shellUrl(quote.host, quote.slug));
  await ready(page);
  const a = page.locator(`[data-lg-section-id="${quote.sectionA.public_id}"]`);
  await a.getByRole("radio", { name: ageGroup, exact: true }).click();
  const b = page.locator(`[data-lg-section-id="${quote.sectionB.public_id}"]`);
  await b.getByRole("textbox", { name: "Current weight", exact: true }).fill(String(weightKg));
  await b.getByRole("textbox", { name: "Height", exact: true }).fill(String(heightCm));
  await b.locator('[data-lg-input][data-lg-field="nickname"]').fill(nickname);
  await b.locator("[data-lg-continue]").click();
  const c = page.locator(`[data-lg-section-id="${quote.sectionC.public_id}"]`);
  await expect(c).toBeVisible();
  return c;
}

async function reachOffer(page: Page, quote: SeededL1Quote, results: Locator) {
  await results.locator("[data-lg-continue]").click();
  const d = page.locator(`[data-lg-section-id="${quote.sectionD.public_id}"]`);
  await expect(d).toBeVisible();
  return d;
}

async function withFreshVisitor(browser: Browser, visit: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext();
  try {
    await visit(await context.newPage());
  } finally {
    await context.close();
  }
}

async function screenshot(page: Page, testInfo: TestInfo, file: string): Promise<void> {
  await page.screenshot({ path: testInfo.outputPath(file), fullPage: true });
}

const countdownPattern = /^Offer ends in (\d\d):(\d\d)$/;

async function remainingSeconds(countdown: Locator): Promise<number> {
  const match = countdownPattern.exec(await countdown.innerText());
  if (!match) throw new Error("Expected a visible countdown in mm:ss");
  return Number(match[1]) * 60 + Number(match[2]);
}

function timerRecord(page: Page, key: string) {
  return page.evaluate(key => {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw) as { exp: number; v: number };
  }, key);
}

async function publishReady(page: Page, id: string, value: string | boolean): Promise<void> {
  await page.evaluate(({ id, value }) => {
    const w = window as Window & { __LG_DYN_READY__?: Record<string, unknown> };
    (w.__LG_DYN_READY__ ??= {})[id] = value;
    window.dispatchEvent(new CustomEvent("lg:dyn-vars", { detail: { ids: [id] } }));
  }, { id, value });
}

test("VA-01 Variables tab lists answers, ready-made, calculations and timers with live examples", async ({ page, quote }) => {
  const panel = await variablesTab(page, quote);
  for (const [tab, name, id] of [
    ["Samples", "Answers", "answer:weight_kg"], ["Samples", "Ready-made", "ready:today"],
    ["Calculation", "Calculations", "calc:c1"], ["Timer", "Timers", "timer:t1"],
  ] as const) {
    await valuesTab(page, tab);
    await expect(panel.getByRole("heading", { level: 3, name, exact: true })).toBeVisible();
    await expect(example(panel, id)).toBeVisible();
    await expect(example(panel, id)).toHaveText(/\S/);
    if (id === "calc:c1") await expect(example(panel, id)).toHaveText(String(bmi(sampleVisitor.weightKg, sampleVisitor.heightCm)));
    if (id === "timer:t1") await expect(example(panel, id)).toHaveText(mmss(timerSeconds));
  }
});

for (const viewport of [mobile, desktop]) {
  const size = `${viewport.width}×${viewport.height}`;

  test(`VA-02 a calculation built by picking shows its live example and reaches the visitor (${size})`, async ({ page, request, quote }, testInfo) => {
    const goalKg = 65;
    const toLose = sampleVisitor.weightKg - goalKg;
    const panel = await variablesTab(page, quote);
    const editor = await newCalculation(panel);
    await editor.getByLabel("Calculation name", { exact: true }).fill("Kilos to lose");
    const values = editor.getByRole("combobox", { name: "Value", exact: true });
    await values.selectOption({ label: "Current weight" });
    await editor.getByRole("button", { name: "+ Step", exact: true }).click();
    await editor.getByRole("combobox", { name: "Operation", exact: true }).selectOption({ label: "−" });
    await values.nth(1).selectOption({ label: "Type a number" });
    await editor.getByLabel("Number", { exact: true }).fill(String(goalKg));
    await editor.getByRole("combobox", { name: "Round to", exact: true }).selectOption({ label: "Whole" });
    await expect(editor.locator("[data-l1-calc-example]")).toHaveText(`Example with this visitor: ${toLose}`);
    await editor.getByRole("button", { name: "Save calculation", exact: true }).click();
    await saveVariables(panel);

    const settings = await readSettings(request, quote.quotePublicId);
    const saved = settings.calcs.find(calc => calc.label === "Kilos to lose");
    expect(saved).toBeDefined();
    expect(leaves(saved!.tree)).toEqual([{ var: "answer:weight_kg" }, { num: goalKg }]);

    // Put the newly saved calculation on C so its visitor value is observable alongside the seeded BMI.
    await openResultStudio(page, quote);
    const picker = await goalNotePicker(page);
    await picker.getByRole("group", { name: "Calculations", exact: true })
      .getByRole("button", { name: /^Kilos to lose(?: · |$)/ }).click();
    await saveSection(page);
    const c = await reachResults(page, quote, viewport);
    await expect(c.getByText(`Your BMI is ${bmi(sampleVisitor.weightKg, sampleVisitor.heightCm)}`, { exact: true })).toBeVisible();
    await expect(c.getByText(`Goal note ${toLose}`, { exact: true })).toBeVisible();
    await screenshot(page, testInfo, "picked-calculation.png");
  });

  test(`VA-03 if … then … else uses the rules pickers (${size})`, async ({ page, browser, quote }, testInfo) => {
    const editor = await newCalculation(await variablesTab(page, quote));
    await editor.getByRole("button", { name: "If … then … else", exact: true }).click();
    const conditions = editor.locator("[data-l1-if-cond]");
    await conditions.getByRole("button", { name: "+ Add condition", exact: true }).click();
    const field = conditions.locator("select.lg-rb-field").last();
    await expect(field).toBeVisible();
    await field.selectOption({ label: "Age group" });

    for (const [ageGroup, word] of [["40–49", "older"], ["30–39", "younger"]] as const) {
      await withFreshVisitor(browser, async visitor => {
        const c = await reachResults(visitor, quote, viewport, { ageGroup });
        await expect(c.getByText(word, { exact: true })).toBeVisible();
        await screenshot(visitor, testInfo, `if-${word}.png`);
      });
    }
  });

  test(`VA-04 a timer counts down per visitor, survives reload, and rules react when it ends (${size})`, async ({ page, browser, quote }, testInfo) => {
    const key = `lgd:t:${quote.quotePublicId}:t1`;
    const c = await reachResults(page, quote, viewport);
    expect(await timerRecord(page, key)).toBeNull();
    const d = await reachOffer(page, quote, c);
    const deadline = Date.now() + 10_000;
    const countdown = d.locator('[data-question-id="offer_countdown"]');
    const saleOver = d.getByText("Sale over", { exact: true });
    await expect(countdown).toHaveText(countdownPattern);
    await expect(saleOver).toBeHidden();
    const initial = await remainingSeconds(countdown);
    expect(initial).toBeGreaterThan(0);
    expect(initial).toBeLessThanOrEqual(timerSeconds);
    const started = await timerRecord(page, key);
    expect(started).toMatchObject({ exp: expect.any(Number), v: expect.any(Number) });

    // Reload a running timer after at least two real seconds have elapsed.
    await page.waitForTimeout(2_000);
    await expect.poll(() => remainingSeconds(countdown)).toBeLessThan(initial);
    const beforeReload = await remainingSeconds(countdown);
    expect(beforeReload).toBeGreaterThan(0);
    await page.reload();
    await ready(page);
    await expect(d).toBeVisible();
    await expect(countdown).toHaveText(countdownPattern);
    const afterReload = await remainingSeconds(countdown);
    expect(afterReload).toBeLessThanOrEqual(beforeReload);
    expect(afterReload).toBeLessThan(timerSeconds);
    expect(afterReload).toBeGreaterThan(0);
    await expect(saleOver).toBeHidden();
    expect(await timerRecord(page, key)).toEqual(started);
    const resumedDocument = await page.evaluate(() => performance.timeOrigin);
    await screenshot(page, testInfo, "resumed-timer.png");

    const timeout = deadline - Date.now();
    expect(timeout).toBeGreaterThan(0);
    await Promise.all([
      expect(saleOver).toBeVisible({ timeout }),
      expect(countdown).toHaveText(`Offer ends in ${mmss(0)}`, { timeout }),
    ]);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(resumedDocument);
    await screenshot(page, testInfo, "expired-timer.png");

    await withFreshVisitor(browser, async visitor => {
      const freshC = await reachResults(visitor, quote, viewport);
      expect(await timerRecord(visitor, key)).toBeNull();
      const freshD = await reachOffer(visitor, quote, freshC);
      const freshCountdown = freshD.locator('[data-question-id="offer_countdown"]');
      await expect(freshCountdown).toHaveText(countdownPattern);
      expect(await remainingSeconds(freshCountdown)).toBeGreaterThan(0);
      await expect(freshD.getByText("Sale over", { exact: true })).toBeHidden();
      await screenshot(visitor, testInfo, "fresh-timer.png");
    });
  });

  test(`VA-05 + Variable inserts a picked variable with a chosen format (${size})`, async ({ page, quote }, testInfo) => {
    await openResultStudio(page, quote);
    const picker = await goalNotePicker(page);
    await picker.getByRole("group", { name: "Earlier answers", exact: true })
      .getByRole("button", { name: /^Current weight(?:\s|$)/ }).click();
    await page.locator(note).getByRole("button", { name: "Format value", exact: true }).click();
    const content = page.locator('[data-insp-entry="part-text"]:visible [data-insp-tab="Content"]');
    await expect(content.locator('[data-insp-group="part-text/content/values-from-answers"] > summary')).toHaveText("+ Variable");
    const span = content.locator('[data-l1-span="s1"]:visible');
    await span.locator("summary").filter({ hasText: /^More formats$/ }).click();
    await span.getByLabel("Format for Current weight", { exact: true })
      .selectOption({ label: "kg shown in lbs" });
    await saveSection(page);
    const c = await reachResults(page, quote, viewport);
    await expect(c.getByText(`Goal note ${pounds(sampleVisitor.weightKg)}`, { exact: true })).toBeVisible();
    await screenshot(page, testInfo, "formatted-goal-note.png");
  });

  test(`OP-01 answers show inside text on a later screen (${size})`, async ({ page, quote }, testInfo) => {
    const weightKg = 73;
    const heightCm = 165;
    const c = await reachResults(page, quote, viewport, { weightKg, heightCm });
    const bmiValue = String(bmi(weightKg, heightCm));
    const weightValue = pounds(weightKg);
    const bmiText = c.getByText(`Your BMI is ${bmiValue}`, { exact: true });
    const weightText = c.getByText(`Weight ${weightValue}`, { exact: true });
    await expect(bmiText).toBeVisible();
    await expect(bmiText.locator('span[data-lg-var="calc:c1"]')).toHaveText(bmiValue);
    await expect(weightText).toBeVisible();
    await expect(weightText.locator('span[data-lg-var="answer:weight_kg"]')).toHaveText(weightValue);
    await screenshot(page, testInfo, "visitor-answer-spans.png");
  });

  test(`SEC-01 L1 never stores or sends a typed answer (${size})`, async ({ page, quote }, testInfo) => {
    const nickname = `sec-${randomUUID()}`;
    let sentNickname = false;
    page.on("request", req => {
      if (req.url().includes("/lg/dyn/l1/") && (req.url().includes(nickname) || req.postData()?.includes(nickname))) {
        sentNickname = true;
      }
    });
    const c = await reachResults(page, quote, viewport, { nickname });
    const d = await reachOffer(page, quote, c);
    await expect(d.getByText(countdownPattern)).toBeVisible();
    const storedNickname = () => page.evaluate(nickname =>
      [localStorage, sessionStorage].some(storage => Object.keys(storage).some(key =>
        key.startsWith("lgd:") && (key.includes(nickname) || (storage.getItem(key) ?? "").includes(nickname)),
      )), nickname);
    expect(await storedNickname()).toBe(false);
    await screenshot(page, testInfo, "typed-answer-at-offer.png");
    await page.reload();
    await ready(page);
    expect(await storedNickname()).toBe(false);
    expect(sentNickname).toBe(false);
  });

  test(`CO-06 a ready value from another lane fills text (${size})`, async ({ page, quote }, testInfo) => {
    const c = await reachResults(page, quote, viewport);
    const purchased = c.getByText("Purchased: Yes", { exact: true });
    await expect(purchased).toBeHidden();
    await publishReady(page, "ready:has_purchased", true);
    await expect(purchased).toBeVisible();
    await screenshot(page, testInfo, "purchase-ready-value.png");
  });

  test(`CN-04 app account replies become variables (${size})`, async ({ page, quote }, testInfo) => {
    const email = `l1-${randomUUID()}@example.com`;
    const c = await reachResults(page, quote, viewport);
    await publishReady(page, "ready:account_email", email);
    await expect(c.getByText(`Email: ${email}`, { exact: true })).toBeVisible();
    await screenshot(page, testInfo, "account-ready-value.png");
  });
}

test("VA-06 sample answers drive the live examples", async ({ page, quote }) => {
  const panel = await variablesTab(page, quote);
  await valuesTab(page, "Samples");
  const sample = panel.getByLabel("Sample value for Current weight", { exact: true });
  await expect(sample).toHaveValue(String(sampleVisitor.weightKg));
  const weightKg = 90;
  const expected = String(bmi(weightKg, sampleVisitor.heightCm));
  const editingDocument = await page.evaluate(() => performance.timeOrigin);
  await sample.fill(String(weightKg));
  await sample.press("Tab");
  await valuesTab(page, "Calculation");
  await expect(example(panel, "calc:c1")).toHaveText(expected);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(editingDocument);
  await saveVariables(panel);
  await page.reload();
  await openPlace(page, "dyn-variables");
  await valuesTab(page, "Samples");
  await expect(sample).toHaveValue(String(weightKg));
  await valuesTab(page, "Calculation");
  await expect(example(panel, "calc:c1")).toHaveText(expected);
});

test("DC-04 timers are variables, not a part", async ({ page, quote }) => {
  await openResultStudio(page, quote);
  await page.locator('[data-rail-tab="add"]').click();
  const tiles = page.locator("[data-part-groups] [data-part-group] [data-part-id]");
  await expect(tiles.filter({ visible: true }).first()).toBeVisible();
  // PAGE: Studio offers a Timer part. Keep DC-04 red and still check the value picker.
  const timers = await tiles.filter({ hasText: /timer/i }).allTextContents();
  await page.locator('[data-rail-tab="layers"]').click();
  const picker = await goalNotePicker(page);
  await expect(picker.getByRole("group", { name: "Timers", exact: true })
    .getByRole("button", { name: /^Offer timer(?: · |$)/ })).toBeVisible();
  expect(timers, "PAGE DC-04 — Timer in Add > Parts").toEqual([]);
});

async function expectOnlyCalculationInputs(editor: Locator): Promise<void> {
  const fields = editor.locator([
    'textarea, [contenteditable="true"], input:not([type])',
    "input:is([type=text], [type=search], [type=number], [type=url], [type=email], [type=tel], [type=password])",
  ].join(", ")).filter({ visible: true });
  for (const field of await fields.all()) {
    await expect(field).toHaveAccessibleName(/^(Calculation name|Number|Text)$/);
  }
}

test("DR-04 variables are picked, never typed", async ({ page, request, quote }) => {
  const panel = await variablesTab(page, quote);
  const editor = await newCalculation(panel);
  await editor.getByLabel("Calculation name", { exact: true }).fill("Picked height");
  const value = editor.getByRole("combobox", { name: "Value", exact: true });
  await value.selectOption({ label: "Type a number" });
  await expect(editor.getByLabel("Number", { exact: true })).toBeVisible();
  await expectOnlyCalculationInputs(editor);
  await value.selectOption({ label: "Height" });
  await expectOnlyCalculationInputs(editor);
  await editor.getByRole("button", { name: "Save calculation", exact: true }).click();
  await saveVariables(panel);

  const ifEditor = await newCalculation(panel);
  await ifEditor.getByRole("button", { name: "If … then … else", exact: true }).click();
  const then = ifEditor.locator("[data-l1-then]");
  await then.getByRole("combobox", { name: "Value", exact: true }).selectOption({ label: "Type text" });
  await expect(then.getByLabel("Text", { exact: true })).toBeVisible();
  await expectOnlyCalculationInputs(ifEditor);

  const settings = await readSettings(request, quote.quotePublicId);
  const picked = settings.calcs.find(calc => calc.label === "Picked height");
  expect(picked).toBeDefined();
  expect(leaves(picked!.tree)).toEqual([{ var: "answer:height_cm" }]);
  const { groups } = await json<{ groups: Array<{ items: Array<{ id: string }> }> }>(
    await request.get(`${LG_API}/dyn/variables?quote_id=${quote.quotePublicId}`), "read quote variable choices",
  );
  const ids = groups.flatMap(group => group.items.map(item => item.id));
  for (const calc of settings.calcs) {
    expect(calc.id).toMatch(/^c\d+$/);
    for (const leaf of leaves(calc.tree)) {
      if ("var" in leaf) expect(ids).toContain(leaf.var);
    }
  }
});

interface QuotePage {
  slots: Array<{ candidates: Array<{ section_id: string }> }>;
}

async function duplicateQuote(request: APIRequestContext, quoteId: string, options: { copy_sections?: true } = {}) {
  const copy = await json<{ public_id: string }>(
    await request.post(`${LG_API}/quotes/${quoteId}/duplicate`, { data: options }), "duplicate quote",
  );
  expect(copy.public_id).not.toBe(quoteId);
  return copy.public_id;
}

test("CP-01-a a copy carries variables, calculations, timers and samples", async ({ request, quote }) => {
  const original = await readSettings(request, quote.quotePublicId);
  expect(original.timers).toEqual([{ id: "t1", label: "Offer timer", start: quote.sectionD.public_id, seconds: timerSeconds }]);

  const copyId = await duplicateQuote(request, quote.quotePublicId, { copy_sections: true });
  const copy = await readSettings(request, copyId);
  const structure = await json<{ funnels: Array<{ active_variant_pages: QuotePage[] }> }>(
    await request.get(`${LG_API}/quotes/${copyId}/structure`), "read copied quote structure",
  );
  // B, C and D occupy successive variant pages. The copied timer must start on the copy of D.
  const pages = structure.funnels[0]!.active_variant_pages;
  expect(pages).toHaveLength(3);
  const copiedD = pages[2]!.slots.flatMap(slot => slot.candidates.map(candidate => candidate.section_id));
  expect(copiedD).toEqual([expect.any(String)]);
  expect(copiedD[0]).not.toBe(quote.sectionD.public_id);
  expect(copy.calcs).toEqual(original.calcs);
  expect(copy.samples).toEqual(original.samples);
  expect(copy.timers).toEqual([{ ...original.timers[0], start: copiedD[0] }]);

  const sharedId = await duplicateQuote(request, quote.quotePublicId);
  const shared = await readSettings(request, sharedId);
  expect(shared).toEqual(original);
});
