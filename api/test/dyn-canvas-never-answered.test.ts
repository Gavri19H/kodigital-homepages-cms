import type { Request, Route } from "playwright";
import { expect, it } from "vitest";
import { hold, isHeld } from "./helpers/dyn-t260";
import { API, editSection } from "./helpers/t39-stage";
import { editor, go_on, openStage, text, type Stage, type Tab } from "./helpers/t41-stage";

const OPENING_SLOW = 701, HANGS = 20_000;
const PREVIEW = "/sections/preview";
const MORE = "[data-studio-topbar] .builder-context > summary";
const CANVAS = "#lg-studio-canvas-frame";
const INSIDE = '[data-question-id="inside"]';
const parts = () => [
  { type: "CardPanel", question_id: "picked", props: { padding: "s" }, children: [text("inside", "Details")] },
  go_on(),
];

async function framed(stage: Stage, name: string, template = "centered") {
  const quote = await stage.quote(name, [{ headline: "Opening", parts: parts() }]);
  await stage.send("PUT", `/funnels/${quote.funnel}/frame`, { frame_config_json: { version: 1, template } });
  return { ...quote, url: editSection(quote.sections[0]!, quote.id) };
}

const drawing = (funnel: string) => (r: Request) => r.url().endsWith(PREVIEW) &&
  r.postDataJSON()?.picture_editor && r.postDataJSON()?.frame_context?.funnel_public_id === funnel;

function countAnswers(path: string) {
  const w = globalThis as any, json = w.Response.prototype.json;
  w.answersRead = 0;
  w.Response.prototype.json = function () {
    const read = json.call(this);
    if (this.url.endsWith(path)) read.then((body: any) => {
      if (body.preview) w.setTimeout(() => { w.answersRead++; }, 0);
    }).catch(() => {});
    return read;
  };
}

async function choose(page: Tab, funnel: string) {
  await page.locator(MORE).click();
  await page.locator("[data-preview-in]").selectOption(funnel);
  const chosen = await page.evaluate<number>("Date.now()");
  await page.locator(MORE).click();
  return chosen;
}

async function stands(page: Tab, where: string, message: string) {
  const card = page.frameLocator(CANVAS).locator(where + " .lg-card-panel").filter({ hasText: "Details" });
  await expect.poll(async () => await page.locator(CANVAS).isVisible() && await card.isVisible(),
    { message: "SET-UP: " + message, timeout: 10_000 }).toBe(true);
}

async function warning(page: Tab) {
  const line = page.locator('[data-preview-status][role="alert"]').filter({ hasText: /page frame in time/i });
  return { warning: await line.isVisible(), retry: await page.locator("[data-preview-retry]").isVisible() };
}

async function editText(page: Tab, words: string) {
  await page.frameLocator(CANVAS).locator(INSIDE).click();
  await page.locator('[data-insp-entry="part-text"] [data-insp-tab-btn="Content"]:visible').click();
  const field = page.locator('[data-insp-control="part-text/content/text"] :is(textarea,input):visible').first();
  await field.fill(words);
  await field.press("Tab");
  expect(await field.inputValue(), "SET-UP: the new words stayed in the inspector").toBe(words);
}

it("edits show again after a drawing that never came 1280", async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const a = await framed(stage, "First"), b = await framed(stage, "Second");
    const ordinary = await editor(stage, 1280);
    await ordinary.goto(a.url);
    await stands(ordinary, ".lg-frame-slot", "the first funnel opens normally");
    const baseline = "Changed on ordinary opening";
    await editText(ordinary, baseline);
    await expect.poll(() => ordinary.frameLocator(CANVAS).locator(INSIDE).filter({ hasText: baseline }).isVisible(),
      { message: "SET-UP: an ordinary inspector edit reaches the canvas", timeout: 10_000 }).toBe(true);
    await ordinary.context().close();

    const page = await editor(stage, 1280);
    await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
    await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
    const first = await hold(page, drawing(a.funnel));
    await page.goto(a.url);
    await isHeld(first, "the first framed drawing before the opening limit");
    expect(await page.locator(CANVAS).isHidden(), "SET-UP: the plain canvas is still hidden").toBe(true);
    await page.clock.fastForward(OPENING_SLOW);
    await stands(page, ".lg-preview", "the plain card appears at the opening limit");
    const canvas = page.frameLocator(CANVAS);
    expect(await canvas.locator(".lg-frame-slot .lg-card-panel").count(), "SET-UP: the card has no frame").toBe(0);
    await page.clock.resume();

    const structure = await hold(page, r => r.method() === "GET" && r.url().endsWith(`${API}/quotes/${b.id}/structure`));
    await choose(page, b.funnel);
    await isHeld(structure, "the second funnel's screens");
    const late = page.waitForResponse(r => drawing(a.funnel)(r.request()));
    await first.letGo();
    await (await late).finished();
    await page.clock.fastForward(HANGS);
    expect(await warning(page), "SET-UP: the unanswered screens have timed out").toEqual({ warning: true, retry: true });

    const words = "Changed after timeout";
    await editText(page, words);
    await expect.poll(async () => ({
      edited: await page.locator(CANVAS).isVisible() && await canvas.locator(INSIDE).filter({ hasText: words }).isVisible(),
      ...await warning(page),
    }), { message: "The canvas shows the inspector edit alongside Retry", timeout: 10_000 })
      .toEqual({ edited: true, warning: true, retry: true });
  } finally { await stage.close(); }
}, 60_000);

it("a drawing that never comes is always said 1280", async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const a = await framed(stage, "A"), b = await framed(stage, "B", "full-background");
    const page = await editor(stage, 1280);
    await page.clock.install();
    await page.addInitScript(countAnswers, PREVIEW);
    let asked = 0;
    page.on("request", r => { if (r.url().endsWith(PREVIEW)) asked++; });
    await page.goto(a.url);
    await stands(page, ".lg-frame-slot", "A's framed card stands");
    expect(await page.locator("[data-preview-in]").inputValue(), "SET-UP: A is selected").toBe(a.funnel);
    const forB = drawing(b.funnel);
    const travelling = await hold(page, forB);
    const chosen = await choose(page, b.funnel);
    await isHeld(travelling, "B's drawing before typing");
    expect(await page.locator("[data-preview-status]").innerText(), "SET-UP: B is still loading").toMatch(/updating page frame/i);

    const canvas = page.frameLocator(CANVAS), box = canvas.locator('[contenteditable="true"]');
    const words = "Written on the canvas";
    await canvas.locator(INSIDE).dblclick();
    await box.waitFor();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(words);
    expect(await box.innerText(), "SET-UP: the words were typed while B was travelling").toBe(words);
    const replacement = await hold(page, r => forB(r) && r.postData()!.includes(words));
    const throughB = asked;
    await travelling.letGo();
    await expect.poll(() => page.evaluate("window.answersRead"),
      { message: "SET-UP: the page read B's drawing while typing", timeout: 10_000 }).toBeGreaterThanOrEqual(throughB);
    expect(await box.innerText(), "SET-UP: the edit is still open when B arrives").toBe(words);
    await page.keyboard.press("Enter");
    await isHeld(replacement, "B's replacement drawing with the finished edit");
    expect(await box.count(), "SET-UP: Enter finished the edit").toBe(0);
    const elapsed = await page.evaluate<number>("Date.now()") - chosen;
    expect(elapsed, "SET-UP: the replacement stalled before B's deadline").toBeLessThan(HANGS);
    await page.clock.fastForward(HANGS - elapsed);
    expect(await warning(page), "The missing replacement drawing must show a warning and Retry").toEqual({ warning: true, retry: true });
  } finally { await stage.close(); }
}, 60_000);

it("one lookup, however often Retry is pressed 1280", async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const a = await framed(stage, "A"), b = await framed(stage, "B");
    const section = a.sections[0]!;
    await stage.pages(b.variant, [section]);
    // A comes first in usage and only A hides the header.
    const quote = stage.rowId("leadgen_quotes", a.id);
    await stage.send("PUT", `/dyn/l12/flow?quote_id=${quote}`, { v: 1, screens: [{ section, logo: "hide", header: "hide" }] });

    const page = await editor(stage, 1280);
    await page.clock.install();
    const path = `${API}/sections/${section}/usage`;
    await page.addInitScript((path: string) => {
      const w = globalThis as any, fetch = w.fetch;
      w.lookupReads = 0;
      w.fetch = function (input: any, init: any) {
        if (String(input.url || input).endsWith(path)) {
          // The preview also reads usage directly. Only the inspector's lookup goes
          // through sectionFunnels, apart from the whole-funnel Look destination list.
          const stack = new Error().stack || "";
          if (stack.includes("sectionFunnels") && !stack.includes("lookFunnels")) w.lookupReads++;
        }
        return fetch.call(w, input, init);
      };
    }, path);
    const lookups = () => page.evaluate<number>("window.lookupReads");
    const held: Route[] = [];
    let waiting = true;
    await page.route("**" + path, route => {
      if (!waiting) return route.fallback();
      held.push(route);
    });
    await page.goto(editSection(section));
    await expect.poll(() => held.length, { message: "SET-UP: opening usage reads are held" }).toBeGreaterThanOrEqual(2);
    await page.clock.fastForward(OPENING_SLOW);
    await stands(page, ".lg-preview", "the section stands while usage is pending");
    await page.clock.fastForward(HANGS - OPENING_SLOW);
    expect(await warning(page)).toEqual({ warning: true, retry: true });
    expect(await lookups(), "One opening lookup from Sections").toBe(1);

    const retry = page.locator("[data-preview-retry]");
    for (const press of [1, 2]) {
      await retry.click();
      expect(await retry.isHidden()).toBe(true);
      await page.clock.fastForward(HANGS);
      expect(await warning(page)).toEqual({ warning: true, retry: true });
      expect(await lookups(), `Retry ${press} shares the pending lookup`).toBe(1);
    }

    waiting = false;
    await Promise.all(held.map(route => route.fallback()));
    await stands(page, ".lg-frame-slot", "the late answers put the section in its frame");
    await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
    expect(await retry.isHidden()).toBe(true);
    await page.locator(MORE).click();
    await page.getByText("Funnel screens", { exact: true }).filter({ visible: true }).first().click();
    await page.locator("[data-rail-funnel] summary").filter({ hasText: "Flow and screens" }).click();
    await page.locator('[data-rail-funnel] [data-insp-screen="screen-settings"]').click();
    const panel = page.locator('[data-insp-entry="screen-settings"]');
    await panel.locator('[data-insp-tab-btn="Look"]').click();
    const hide = panel.locator('[data-insp-control="screen-settings/look/header"] [data-insp-option="Hide on this screen"]');
    await hide.waitFor();
    await expect.poll(() => hide.getAttribute("aria-pressed"), { message: "Only A hides this header" }).toBe("true");

    const which = page.locator("[data-insp-funnel-pick] select"), preview = page.locator("[data-preview-in]");
    const frame = page.frameLocator(CANVAS).locator("#lg-funnel-root");
    expect(await which.isVisible()).toBe(true);
    expect(await which.locator("option").allTextContents()).toEqual(["A", "B"]);
    expect(await which.inputValue()).toBe(a.funnel);
    expect(await preview.inputValue()).toBe(a.funnel);
    expect(await preview.locator("option:checked").textContent()).toBe("A");
    expect(await frame.getAttribute("data-funnel-id")).toBe(a.funnel);
    expect(await lookups(), "The late answers completed the original lookup").toBe(1);
  } finally { await stage.close(); }
}, 60_000);
