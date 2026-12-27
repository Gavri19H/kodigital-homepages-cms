import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FrameLocator, Locator, Page } from "playwright";
import { API, EDITOR, VISITOR, WIDTHS, type Obj } from "./helpers/t02-nothing-lost";
import { operator } from "./helpers/t37-operator";
import { setUp, type SetUp } from "./helpers/t37-set-up";

const lines = [
  { question_id: "t_body", type: "TextBlock", word: "BODY", value: true },
  { question_id: "t_start", type: "CategoryLabel", word: "START", value: true },
  { question_id: "t_wait", type: "HelperText", word: "WAIT", value: false },
  { question_id: "t_terms", type: "LegalNote", word: "TERMS", value: false },
] as const;
type Line = typeof lines[number];
const rule = ({ value }: Line) => ({ when: "ready", op: "eq", value });
const text = (question_id: string, text: string) => ({ question_id, type: "TextBlock", props: { role: "body", text } });
const go = (question_id: string) => ({ question_id, type: "ContinueButton", props: { label: "Continue" } });
const question = { type: "TwoButtonYesNo", question_id: "q_ready", question_key: "ready", internal_field: "ready",
  answer_type: "boolean", props: { label: "Ready?", yesLabel: "Yes", noLabel: "No" } };

async function make(t: SetUp, seeded: boolean) {
  const first = await t.screen("Welcome", [text("t_welcome", "Welcome"), go("b_welcome")]);
  const parts = [text("t_ask", "Ask"), question, ...lines.map(line => ({
    type: line.type, question_id: line.question_id,
    props: line.word === "TERMS" ? { html: line.word } : { text: line.word, ...(line.word === "BODY" && { role: "body" }) },
    ...(seeded && { conditional: rule(line) }),
  })), go("b_ask")];
  // On tap (today) is button mode without a timing override.
  const ask = await t.screen("Ask", parts, { continue_timing: null });
  const quote = await t.funnel("T58", first, [ask]);
  t.kit.live(quote);
  return { quote, ask: ask.public_id, parts };
}
type Fixture = Awaited<ReturnType<typeof make>>;

function checkStored(t: SetUp, f: Fixture, removed = false) {
  const stored = t.kit.stored(f.ask);
  const identity = (p: Obj) => [p.question_id, p.type, p.type === "LegalNote" ? p.props?.html : p.props?.text ?? p.props?.label];
  expect(stored.map(identity)).toEqual(f.parts.map(identity));
  for (const line of lines) {
    const part = stored.find(p => p.question_id === line.question_id)!;
    if (removed && line.word === "START") expect(part).not.toHaveProperty("conditional");
    else expect(part.conditional, line.word).toEqual(rule(line));
  }
}

async function showWhen(page: Page, line: Line) {
  const row = page.locator(`[data-outline-qid="${line.question_id}"] [data-outline-row=part]`).first();
  await row.waitFor({ state: "attached" });
  if (!await row.isVisible()) await page.locator('[data-rail-tab="layers"]').click();
  await row.click();
  const panel = page.locator('[data-insp-entry^="part-"]:visible');
  const fourth = panel.locator("[data-insp-tab-btn]").nth(3);
  await fourth.waitFor();
  expect((await fourth.textContent())?.trim(), line.word).toBe("Show when");
  await fourth.click();
  const tab = panel.locator('[data-insp-tab="Show when"]:visible');
  await tab.waitFor();
  return tab;
}
async function addButton(panel: Locator, line: Line) {
  const button = panel.getByRole("button", { name: "+ Condition", exact: true }).filter({ visible: true });
  expect(await button.count(), line.word + " Show when: " + await panel.innerText()).toBe(1);
  expect(await button.isEnabled(), line.word).toBe(true);
  return button;
}
function choices(line: Line) {
  return [["Depends on field", "Ready?"], ["Condition operator", "is"], ["Boolean value", line.value ? "Yes" : "No"]] as const;
}
async function edit(page: Page, line: Line) {
  const panel = await showWhen(page, line);
  const add = await addButton(panel, line);
  await add.click();
  for (const [name, label] of choices(line)) await panel.getByLabel(name, { exact: true }).selectOption({ label });
}
async function checkEditor(page: Page, removed = false) {
  await page.reload();
  for (const line of lines) {
    const panel = await showWhen(page, line);
    const always = panel.getByText("Always", { exact: true }).filter({ visible: true });
    if (removed && line.word === "START") {
      await always.waitFor();
      await addButton(panel, line);
    } else {
      expect(await always.count(), line.word).toBe(0);
      for (const [name, label] of choices(line)) {
        const select = panel.getByLabel(name, { exact: true }).filter({ visible: true });
        expect(await select.locator("option:checked").allTextContents(), line.word + " " + name).toEqual([label]);
      }
    }
  }
}
async function save(t: SetUp, ask: string) {
  const { page, kit } = t;
  const path = API + "/sections/" + ask;
  const writes = () => kit.sent.filter(r => r.method === "PATCH" && r.path.split("?")[0] === path);
  const before = writes().length;
  await page.locator("#lg-section-save").click();
  const all = page.getByRole("button", { name: "Save for all", exact: true });
  await all.waitFor();
  expect(writes(), "Save must ask before writing").toHaveLength(before);
  const [res] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === path),
    waitForSectionSaved(page), all.click(),
  ]);
  expect(res.ok(), String(res.status())).toBe(true);
  expect(writes()).toHaveLength(before + 1);
}

async function openAsk(page: Page, f: Fixture, width: number, preview: boolean) {
  let view: Page | FrameLocator = page;
  const ready = '#lg-funnel-root[data-lg-ready="1"]';
  if (preview) {
    // Timing's Play button uses the fresh editor's empty sample set. The
    // playing document has its own viewport inside the scaled Play shell.
    await operator(page, EDITOR).screen(f.ask, f.quote.id);
    await page.locator(`[data-canvas-switch="${width === 390 ? "mobile" : "desktop"}"]`).click();
    await page.locator("[data-outline-current-section]:visible").first().click();
    await page.locator('[data-insp-entry="section-settings"] [data-insp-tab-btn="Timing"]').click();
    await page.locator("[data-timing-open]").click();
    await page.locator("[data-timing-play]").click();
    await page.locator("[data-timing-status]", { hasText: "Playing" }).waitFor();
    view = page.frameLocator(".studio-play-surface iframe:visible").frameLocator('iframe[title="Playing screen"]:visible');
    await view.locator(ready).waitFor({ state: "attached" });
  } else {
    const res = await page.goto(VISITOR + "/lg");
    expect(res?.status()).toBe(200);
    await page.locator(ready).waitFor({ state: "attached" });
    await page.getByText("Welcome", { exact: true }).filter({ visible: true }).first().waitFor();
    await page.locator("[data-lg-continue]:visible").filter({ hasText: /^\s*Continue\s*$/ }).tap();
  }
  const screen = view.locator('[data-lg-section]:visible:has([data-lg-question="q_ready"])');
  await screen.waitFor();
  expect(await screen.evaluate(el => el.ownerDocument.defaultView!.innerWidth)).toBe(width);
  const choice = (name: string) => screen.getByRole("radio", { name, exact: true });
  const read = async () => {
    await choice("Yes").waitFor();
    await choice("No").waitFor();
    await view.locator("[data-lg-continue]:visible").waitFor();
    const words = await screen.innerText();
    return words.match(/\b(BODY|START|WAIT|TERMS)\b/g)?.sort() ?? [];
  };
  return { read, choice };
}

for (const width of WIDTHS) for (const seeded of [true, false]) {
  describe.sequential(`T58.1 ${width} ${seeded ? "seeded" : "saved"}`, () => {
    let t: SetUp, f: Fixture;
    beforeAll(async () => {
      t = await setUp({ seedOffers: false, usVisitor: true, hasTouch: true });
      t.kit.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
      f = await make(t, seeded);
      if (seeded) checkStored(t, f);
      else {
        await t.page.setViewportSize({ width, height: 900 });
        await t.op.screen(f.ask, f.quote.id);
      }
    }, 60_000);
    afterAll(async () => { await t?.close(); }, 30_000);

    if (!seeded) {
      for (const [row, pair] of [[1, [lines[0], lines[3]]], [2, [lines[1], lines[2]]]] as const) {
        for (const line of pair) it(`${row} ${line.word} offers + Condition`, async () => {
          await addButton(await showWhen(t.page, line), line);
        }, 15_000);
      }
      it("3 saves four Boolean conditions together on the original parts", async () => {
        for (const line of lines) await edit(t.page, line);
        await save(t, f.ask);
        checkStored(t, f);
      }, 45_000);
      it("4 restores all four choices", () => checkEditor(t.page), 30_000);
    }
    for (const preview of [false, true]) describe(preview ? "Play without samples" : "visitor", () => {
      let page: Page, ask: Awaited<ReturnType<typeof openAsk>>;
      beforeAll(async () => {
        page = await t.kit.open(width);
        ask = await openAsk(page, f, width, preview);
      }, 45_000);
      afterAll(async () => { await page?.context().close(); }, 15_000);
      it("5 no answer hides all four", async () => {
        expect(await ask.choice("Yes").isChecked()).toBe(false);
        expect(await ask.choice("No").isChecked()).toBe(false);
        expect(await ask.read()).toEqual([]);
      }, 15_000);
      it("6 each Yes shows BODY and START once", async () => {
        await ask.choice("Yes").tap();
        const first = await ask.read();
        await ask.choice("Yes").tap();
        expect([first, await ask.read()]).toEqual([["BODY", "START"], ["BODY", "START"]]);
      }, 25_000);
      it("7 switching to No shows WAIT and TERMS once", async () => {
        await ask.choice("No").tap();
        expect(await ask.read()).toEqual(["TERMS", "WAIT"]);
      }, 15_000);
    });
    if (!seeded) it("8 removes only START's rule", async () => {
      checkStored(t, f);
      const panel = await showWhen(t.page, lines[1]);
      await panel.getByRole("button", { name: "Remove rule" }).click();
      await save(t, f.ask);
      checkStored(t, f, true);
      await checkEditor(t.page, true);
    }, 45_000);
  });
}
