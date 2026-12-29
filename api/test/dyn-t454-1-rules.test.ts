import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { afterAll, beforeAll, describe, expect } from "vitest";
import type { Page } from "playwright";
import { API } from "./helpers/t02-nothing-lost";
import { setUp, type SetUp } from "./helpers/t37-set-up";
const text = (question_id: string, text: string) => ({ question_id, type: "TextBlock", props: { role: "body", text } });
const go = (question_id: string) => ({ question_id, type: "ContinueButton", props: { label: "Continue" } });
const question = { type: "TwoButtonYesNo", question_id: "q_ready", question_key: "ready", internal_field: "ready",
  answer_type: "boolean", props: { label: "Ready?", yesLabel: "Yes", noLabel: "No" } };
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

import { check, widths } from "./helpers/dyn-t454-cases";
import { design } from "./helpers/dyn-t454-design";
type Line = { question_id: string; word: string };
const score = { question_id: "q_score", question_key: "score", internal_field: "score",
  type: "NumberInputQuestion", answer_type: "number", props: { label: "How many days did you walk last month?", min: 0, max: 31 } };
const part = (id: string) => ({ question_id: id, word: id });
const button = part("b_ask");
const prefix = { cond: "rules", reqcond: "reqcond", continuecond: "continuecond" };

for (const [index, width] of widths.entries()) describe("piece " + (2 + index), () => {
  let t: SetUp, p: Page, ask: string, quote: string, variant: string;
  let original: ReturnType<SetUp["kit"]["stored"]>;
  beforeAll(async () => {
    t = await setUp({ seedOffers: false, usVisitor: true, hasTouch: true });
    t.kit.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
    p = t.page;
    await p.setViewportSize({ width, height: 900 });
    const first = await t.screen("Welcome", [text("t_first", "Welcome"), go("b_first")]);
    const section = await t.screen("Ask", [score, question, text("t_body", "Walk today"),
      { ...go("b_ask"), conditional: { when: "ready", op: "eq", value: false } }], { continue_timing: null });
    const f = await t.funnel("T454 Rules", first, [section]);
    ask = section.public_id;
    quote = f.id;
    variant = f.variant;
    original = t.kit.stored(ask);
    await t.op.screen(ask, quote);
  }, 60_000);
  afterAll(async () => { await t?.close(); }, 30_000);

  check(4, "Pick Continue → Show this button when", width, async () => {
    const tab = await showWhen(p, button);
    expect(await tab.innerText()).toMatch(/Show this button when/i);
  });
  check(3, "Open Show when → one light box and red Remove", width, async () => {
    const tab = await showWhen(p, button);
    const remove = tab.getByRole("button", { name: /^Remove(?: rule)?$/i }).first();
    const style = await remove.evaluate(el => {
      const w = (globalThis as any).window;
      const color = w.getComputedStyle(el).color;
      let boxes = 0;
      for (let node = (el as any).closest("[data-insp-tab]").querySelector('[aria-label="Condition operator"]')?.parentElement;
        node && !node.hasAttribute("data-insp-tab"); node = node.parentElement) {
        const css = w.getComputedStyle(node);
        if (parseFloat(css.borderTopWidth) && parseFloat(css.borderLeftWidth) && parseFloat(css.borderRightWidth)
            && parseFloat(css.borderBottomWidth)) boxes++;
      }
      return { color, boxes };
    });
    const [r, g, b] = String(style.color).match(/\d+/g)!.map(Number);
    expect({ boxes: style.boxes, red: r! > g! * 1.5 && r! > b! * 1.5 }, JSON.stringify(style))
      .toEqual({ boxes: 1, red: true });
  });
  check(3, "Inspect longest Show when summary → CMS design", width, async () => {
    const tab = await showWhen(p, button);
    await tab.getByLabel("Depends on field", { exact: true }).first().selectOption("score");
    await tab.getByLabel("Condition value", { exact: true }).first().fill("0");
    await design(p, "show-when");
  });

  const saveAll = () => p.getByRole("button", { name: "Save for all", exact: true });
  const writes = () => t.kit.sent.filter(r => r.method === "PATCH" && r.path.split("?")[0] === API + "/sections/" + ask);
  for (const surface of ["cond", "reqcond", "continuecond"] as const) {
    for (const extra of [false, true]) {
      check(1, "Save " + surface + (extra ? " added" : " primary") + " blank scalar/list/range → ask before storing", width, async () => {
        await t.kit.send("PATCH", "/sections/" + ask, { content_json: { components: original }, continue_visible_when: null });
        await p.reload();
        await showWhen(p, surface === "reqcond" ? questionLine : button);
        if (surface === "continuecond") {
          await p.locator('[data-insp-tab-btn="Style"]:visible').first().click();
          await p.locator("[data-continuecond-add]:visible").click();
        }
        const field = (key: string, n = Number(extra)) => p.locator('[data-inspector-' + surface + '="' + key + '"]:visible').nth(n);
        await field("when", 0).selectOption("score");
        await field("op", 0).selectOption("eq");
        await field("value", 0).fill("0");
        if (extra) {
          await p.locator("[data-" + prefix[surface] + "-add-row]:visible").click();
          await field("when").selectOption("score");
        }
        const failures: string[] = [];
        for (const [op, key, blank] of [["eq", "value", "   "], ["in", "values", " , "],
          ["range", "from", ""], ["range", "to", ""]] as const) {
          await field("op").selectOption(op);
          if (op === "range") {
            await field("from").fill("0");
            await field("to").fill("5");
          }
          await field(key).fill(blank);
          await field(key).blur();
          const before = writes().length;
          await p.locator("#lg-section-save").click();
          const error = p.getByText(/(?:enter|add|provide|missing|choose|fill|needs?|requires?).{0,40}(?:value|minimum|maximum|range|bound)|value is required/i)
            .filter({ visible: true }).first();
          await error.or(saveAll()).first().waitFor();
          if (await saveAll().isVisible() && !await error.isVisible()) await saveAll().click();
          if (!await error.isVisible() || writes().length !== before)
            failures.push(key + " allowed or no prompt, PATCH count " + (writes().length - before));
          if (await saveAll().isVisible()) await p.keyboard.press("Escape");
        }
        expect(failures.join(" | ")).toBe("");
      });
    }
  }
  const questionLine = part("q_ready");
  check(1, "Save false and zero → reload and fork keep both", width, async () => {
    await t.kit.send("PATCH", "/sections/" + ask, { content_json: { components: original }, continue_visible_when: null });
    await change();
    await save(t, ask);
    await p.reload();
    const tab = await showWhen(p, part("t_body"));
    expect(await tab.getByLabel("Condition value", {exact:true}).inputValue()).toBe("0");
    const stored = t.kit.stored(ask);
    expect(stored.find(c=>c.question_id === "b_ask")?.conditional?.value).toBe(false);
    const clone = await t.screen("Copy of Ask", structuredClone(stored));
    expect(t.kit.stored(clone.public_id).map(c=>c.conditional)).toEqual(stored.map(c=>c.conditional));
    const version = await t.kit.send("POST", "/variants/" + variant + "/fork", {arm:{share_bp:5000,start:true}});
    const fork = await t.kit.send("GET", "/variants/" + (version.public_id ?? version.variant.public_id));
    expect(JSON.stringify(fork)).toContain(ask);
    expect(t.kit.stored(ask).find(c=>c.question_id === "t_body")?.conditional?.value).toBe(0);
  });
  const change = async () => {
    await p.reload();
    const tab = await showWhen(p, part("t_body"));
    await tab.getByRole("button", { name: "+ Condition", exact: true }).click();
    await tab.getByLabel("Depends on field", { exact: true }).selectOption("score");
    await tab.getByLabel("Condition operator", { exact: true }).selectOption("eq");
    await tab.getByLabel("Condition value", { exact: true }).fill("0");
  };
  for (const failure of ["refused", "offline", "lost", "other window", "double press"]) {
    check(1, "Save zero with " + failure + " → preserve draft and avoid duplicate write", width, async () => {
      await t.kit.send("PATCH", "/sections/" + ask, { content_json: { components: original }, continue_visible_when: null });
      await change();
      const path = API + "/sections/" + ask;
      let attempts = 0, reads = 0, retry = false;
      const match = (url: URL) => url.pathname === path;
      if (failure === "other window") {
        const other = await t.kit.open(width, 900);
        try {
          await other.goto(p.url());
          const tab = await showWhen(other, button);
          await tab.getByLabel("Boolean value", {exact:true}).first().selectOption("true");
          await other.locator("#lg-section-save").click();
          await Promise.all([waitForSectionSaved(other), other.getByRole("button", {name:"Save for all",exact:true}).click()]);

        } finally { await other.context().close(); }
      }
      await p.route(match, async route => {
        const method = route.request().method();
        if (method === "GET") {
          if (retry) reads++;
          if (!retry && (failure === "lost" || failure === "offline")) return route.abort();
        }
        if (method !== "PATCH") return route.continue();
        attempts++;
        if (attempts === 1) {
          if (failure === "refused") return route.fulfill({ status: 422, json: { error: "PRIVATE_T454" } });
          if (failure === "lost") await route.fetch();
          if (failure === "lost" || failure === "offline") return route.abort();
        }
        return route.continue();
      });
      const press = async () => {
        await p.locator("#lg-section-save").click();
        await saveAll().click({ clickCount: failure === "double press" ? 2 : 1 });
      };
      try {
        await press();
        if (failure === "other window") {
          await p.getByText(/changed elsewhere|newer|another window|reload|out of date/i).filter({visible:true}).first().waitFor();
          expect(t.kit.stored(ask).find(c => c.question_id === "b_ask")?.conditional?.value).toBe(true);
          return;
        }
        if (failure !== "double press") {
          const message = failure === "refused" ? "Not saved. Try again." : "Save not confirmed. Try again.";
          await p.getByText(message, { exact: true }).first().waitFor();
          expect(await p.locator("body").innerText()).not.toContain("PRIVATE_T454");
          expect(await p.locator('[data-inspector-cond="value"]:visible').first().inputValue()).toBe("0");
          retry = true;
          await p.locator("#lg-section-save").click();
          if (failure !== "lost") await saveAll().click();
        }
        await waitForSectionSaved(p);
        if (failure === "offline" || failure === "lost") expect(reads).toBeGreaterThan(0);
        expect(attempts).toBe(["refused","offline"].includes(failure) ? 2 : 1);
        expect(t.kit.stored(ask).find(c => c.question_id === "t_body")?.conditional?.value).toBe(0);
      } finally { await p.unroute(match); }
    });
  }
});

import { it } from "vitest";
it("shows the typed text on the canvas when Save asks about shared use", async () => {
  const t = await setUp({ seedOffers: false, usVisitor: true, hasTouch: true });
  try {
    const first = await t.screen("Welcome", [text("intro", "Welcome"), go("next")]);
    const section = await t.screen("Details", [text("body", "Original text"), go("continue")]);
    const f = await t.funnel("Shared text", first, [section]);
    await t.op.screen(section.public_id, f.id);
    const page = t.page;
    await page.locator('[data-outline-qid="body"] [data-outline-row=part]').first().click();
    const field = page.locator('[data-insp-control="part-text/content/text"] :is(textarea,input):visible').first();
    await page.route("**/sections/preview", async route => {
      await new Promise(done => setTimeout(done, 450));
      await route.continue();
    });
    await field.fill("Edited before saving");
    await page.locator("#lg-section-save").click();
    await page.getByRole("button", { name:"Save for all", exact:true }).waitFor();
    const part = page.frameLocator("#lg-studio-canvas-frame").locator('[data-question-id="body"]');
    expect(await part.textContent()).toContain("Edited before saving");
  } finally { await t.close(); }
}, 60_000);
