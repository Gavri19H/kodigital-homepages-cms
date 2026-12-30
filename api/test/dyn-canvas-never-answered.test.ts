import type { Request, Route } from "playwright";
import { expect, it } from "vitest";
import { hold, isHeld } from "./helpers/dyn-t260";
import { API, editSection, type Obj } from "./helpers/t39-stage";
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
      const opening = this.headers.has("X-Opening-Usage");
      if (opening) w.lateFunnels ??= [];
      if (body.preview || opening) w.setTimeout(() => { w.answersRead++; }, 0);
    }).catch(() => {});
    // Wait for the page to consume the follow-up lists, including the picker decision.
    else if (w.lateFunnels && this.url.endsWith("/funnels")) read.then((body: any) => {
      w.setTimeout(() => { for (const row of body.items) w.lateFunnels.push(row.public_id); }, 0);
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

async function retryFromSections(stage: Stage, section: string, before: string[], change: () => Promise<unknown>, funnel: string) {
  const path = `/sections/${section}/usage`, snapshot = await stage.send("GET", path);
  const placements = (body: Obj) => body.usage.variants.map((v: Obj) => v.funnel_public_id).filter(Boolean);
  if (!before.length) expect(snapshot.usage.variants, "SET-UP: the section starts unused").toEqual([]);
  expect(placements(snapshot), "SET-UP: the opening placements").toEqual(before);
  const page = await editor(stage, 1280);
  await page.clock.install();
  await page.addInitScript(countAnswers, path);
  const old: Route[] = [];
  let opening = true, dropped = 0;
  page.on("requestfailed", r => { if (old.some(route => route.request() === r)) dropped++; });
  await page.route("**" + API + path, route => {
    if (!opening) return route.fallback();
    old.push(route);
  });
  await page.goto(editSection(section));
  await expect.poll(() => old.length, { message: "SET-UP: opening usage reads are held", timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  await page.clock.fastForward(OPENING_SLOW);
  await stands(page, ".lg-preview", "the section stands while usage is pending");
  await page.clock.fastForward(HANGS - OPENING_SLOW);
  expect(await warning(page), "SET-UP: the opening usage reads timed out").toEqual({ warning: true, retry: true });

  await change();
  opening = false;
  const fresh = page.waitForResponse("**" + API + path);
  await page.locator("[data-preview-retry]").click();
  expect(placements(await (await fresh).json()), "SET-UP: Retry found only the current placement").toEqual([funnel]);
  await stands(page, ".lg-frame-slot", "Retry drew the newly found funnel");
  expect(await page.locator("[data-preview-in]").inputValue()).toBe(funnel);
  await page.locator(MORE).click();
  await page.getByText("Funnel screens", { exact: true }).filter({ visible: true }).first().click();
  await page.locator("[data-rail-funnel] summary").filter({ hasText: "Flow and screens" }).click();
  await page.locator('[data-rail-funnel] [data-insp-screen="screen-settings"]').click();
  const panel = page.locator('[data-insp-entry="screen-settings"]');
  await panel.locator('[data-insp-tab-btn="Look"]').click();

  async function release() {
    await Promise.all(old.map(route => route.fulfill({ json: snapshot, headers: { "X-Opening-Usage": "1" } }).catch(() => {})));
    await expect.poll(async () => await page.evaluate<number>("window.answersRead") + dropped,
      { message: "SET-UP: every old usage read was answered or given up after Retry", timeout: 10_000 }).toBe(old.length);
    expect(await page.evaluate("window.answersRead"), "SET-UP: the page read an old answer after Retry").toBeGreaterThan(0);
  }
  return { page, panel, release };
}

it("a late answer never takes back what Retry found 1280", async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const quote = await framed(stage, "New placement");
    const section = await stage.section("From Sections", parts(), { vertical: "life" });
    const { page, panel, release } = await retryFromSections(stage, section, [],
      () => stage.pages(quote.variant, [section]), quote.funnel);
    const settings = async () => ({
      header: await panel.locator('[data-insp-control="screen-settings/look/header"]').isVisible(),
      flow: await panel.locator('[data-insp-tab-btn="Flow"]').isVisible(),
      unused: await page.getByText(/No funnel uses this section/i).filter({ visible: true }).count(),
    });
    const expected = { header: true, flow: true, unused: 0 };
    expect(await settings(), "SET-UP: the funnel settings stand before the old answers").toEqual(expected);
    await release();
    expect(await settings(), "The funnel settings stay and no unused message appears").toEqual(expected);
    const hide = panel.locator('[data-insp-control="screen-settings/look/header"] [data-insp-option="Hide on this screen"]');
    expect(await hide.getAttribute("aria-pressed"), "SET-UP: the header starts on Theme").toBe("false");
    await hide.click();
    expect(await hide.getAttribute("aria-pressed"), "The recovered header setting accepts the change").toBe("true");
    expect(await page.locator("#lg-section-save").isEnabled(), "The header change can be saved").toBe(true);
  } finally { await stage.close(); }
}, 60_000);

it("an older answer never names another funnel 1280", async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const a = await framed(stage, "A"), b = await framed(stage, "B");
    const section = b.sections[0]!;
    await stage.pages(a.variant, [section]);
    const flow = "/dyn/l12/flow", quote = stage.rowId("leadgen_quotes", b.id);
    const target = `${flow}?quote_id=${quote}`;
    const screen = { section, logo: "hide" };
    await stage.send("PUT", target, { v: 1, screens: [{ ...screen, header: "hide" }] });
    const { page, panel, release } = await retryFromSections(stage, section, [a.funnel, b.funnel],
      () => stage.pages(a.variant, a.sections), b.funnel);

    await release();
    await expect.poll(() => page.evaluate("window.lateFunnels"),
      { message: "SET-UP: both old funnel lists reached the page", timeout: 10_000 }).toEqual(expect.arrayContaining([a.funnel, b.funnel]));
    const header = panel.locator('[data-insp-control="screen-settings/look/header"]');
    const hide = header.locator('[data-insp-option="Hide on this screen"]');
    await expect.poll(() => hide.getAttribute("aria-pressed"), { message: "Only B hides this header", timeout: 10_000 }).toBe("true");
    expect(await page.locator("[data-insp-funnel-pick]").count(), "No Which funnel? after Retry found B alone").toBe(0);

    await header.locator('[data-insp-option="Theme"]').click();
    let sent!: Request;
    const write = await hold(page, r => {
      if (r.method() !== "PUT" || new URL(r.url()).pathname !== API + flow) return false;
      sent = r;
      return true;
    });
    await page.locator("#lg-section-save").click();
    await isHeld(write, "Save sends the changed Header");
    expect(new URL(sent.url()).searchParams.get("quote_id")).toBe(String(quote));
    expect(sent.postDataJSON().screens, "Theme clears only B's Header override").toEqual([screen]);
    await write.drop();
  } finally { await stage.close(); }
}, 60_000);
