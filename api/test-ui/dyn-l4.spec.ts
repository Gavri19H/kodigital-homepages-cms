import { expect, test as base, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { ACTION_APPLY_PRICE_LIST, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import {
  buttons, checkoutSourcesUrl, seedExitOffer, seedL4Quote, useBottomSheetTheme,
  type ButtonPart, type CheckoutSources, type L4Quote, type TestOffer,
} from "./dyn-l4-seed";
import { IPHONE_UA, json, LG_API, ready, REAL_CHROME_UA, type Created } from "./leadgen-rework-acceptance-helpers";

type Action = "continue" | "go_to" | "skip" | "link" | "copy" | "popup_open" | "popup_close" | "price_list";
type Timing = "tap" | "last_answer" | "timer" | "visual" | "slides";
type Moment = { name: string; detail: Record<string, unknown> };
type Visitor = { page: Page; moments: Moment[] };
type Visit = (quote: L4Quote, userAgent?: string) => Promise<Visitor>;
type Integration = { quote: L4Quote; available: boolean; offer?: TestOffer };
type ScreenChoice = { id: string; name: string; headline: string; popup: boolean };

declare const window: Window & {
  __LG_DYN__: { vars(ref: string): unknown; actions: Record<string, unknown> };
  recordL4Moment(name: string, detail: Record<string, unknown>): Promise<void>;
  l4EnteredAt: Record<string, number>;
};

const test = base.extend<{ visit: Visit; integration: Integration }>({
  visit: async ({ browser, viewport }, use) => {
    let page: Page | undefined;
    await use(async (quote, userAgent = REAL_CHROME_UA) => {
      // browser.newPage gives each visit its own cookies, answers and session storage.
      await page?.close();
      page = await browser.newPage({ viewport, userAgent, locale: "en-US", reducedMotion: "no-preference" });
      const moments: Moment[] = [];
      // Keep observations across same-tab link navigation. The original page emits
      // the events before its document is replaced by the routed destination.
      await page.exposeFunction("recordL4Moment", (name: string, detail: Moment["detail"]) => {
        moments.push({ name, detail });
      });
      await page.addInitScript(() => {
        for (const name of ["button_tapped", "app_link_opened", "lg:visual-finished"]) {
          window.addEventListener(name, event => {
            if (event instanceof CustomEvent) void window.recordL4Moment(name, event.detail);
          }, true);
        }
      });
      const response = await page.goto(quote.url);
      expect(response?.status(), "local visitor shell").toBe(200);
      await ready(page);
      await expect(screen(page, quote.a)).toBeVisible();
      return { page, moments };
    });
    await page?.close();
  },
  integration: async ({ page, request, visit }, use) => {
    // L9 registers its action from the Checkout pack. Give the probe a real
    // Checkout when the part is installed so a complete build runs these rows.
    await page.goto("/admin/leadgen/sections/new");
    await expect(page.locator("[data-studio-library]")).toBeAttached();
    let offer: TestOffer | undefined;
    if (await page.locator('[data-library-group="dynamic"] [data-add-component="Checkout"]').count()) {
      const sources = await request.get(checkoutSourcesUrl);
      if (sources.status() !== 404) {
        await expect(sources).toBeOK();
        offer = await seedExitOffer(request);
      }
    }
    const quote = await seedL4Quote(request, { offer });
    const probe = await visit(quote);
    const available = await probe.page.evaluate(({ open, apply }) => {
      const actions = window.__LG_DYN__?.actions;
      return typeof actions?.[open] === "function" && typeof actions?.[apply] === "function";
    }, { open: ACTION_OPEN_POPUP, apply: ACTION_APPLY_PRICE_LIST });
    await use({ quote, available, offer });
  },
});

const durationSeconds = 2;
const durationMs = durationSeconds * 1000;
const copiedLabel = "Copied your answer";
const integrationReason = "proven at integration (L7, L8, L9)";

function screen(page: Page, section: Created) {
  return page.locator(`[data-lg-section-id="${section.public_id}"]`);
}

function buttonOn(page: Page, section: Created, part: ButtonPart) {
  return screen(page, section).locator(`button[data-question-id="${part.id}"]`);
}

async function chooseX(page: Page, quote: L4Quote) {
  await screen(page, quote.a).getByRole("radio", { name: quote.answer, exact: true }).click();
}

async function enterB(page: Page, quote: L4Quote) {
  await chooseX(page, quote);
  await buttonOn(page, quote.a, buttons.a).click();
  await expect(screen(page, quote.b)).toBeVisible();
}

async function openStudio(page: Page, quote: L4Quote, section: Created) {
  await page.goto(`/admin/leadgen/sections/${section.public_id}/edit?quote_id=${quote.quoteId}`);
  await expect(page.locator("#lg-section-save")).toBeVisible();
}

interface StoredSection {
  continue_mode: string;
  continue_timing?: { mode: string; seconds?: number; fill?: boolean } | null;
  content_json: { components: Array<{
    type: string; question_id: string; props?: { dyn?: { button_action?: Record<string, unknown> }; fill?: unknown };
  }> };
}

async function saveStudio(page: Page, section: Created): Promise<StoredSection> {
  const path = LG_API + "/sections/" + section.public_id;
  const target = (url: URL) => url.pathname === path;
  // A clean save immediately reopens this editor, which disposes the old document's
  // network resources, and holding that navigation stalls CDP getResponseBody. So the
  // PATCH is passed through route.fetch and its body is read in the test process.
  let settle!: (body: Promise<{ problems?: unknown[] }>) => void;
  const saveBody = new Promise<{ problems?: unknown[] }>((resolve, reject) => {
    settle = body => body.then(resolve, reject);
  });
  await page.route(target, async route => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const response = await route.fetch().catch((error: unknown) => {
      settle(Promise.reject(error));
      throw error;
    });
    settle(json<{ problems?: unknown[] }>(response, "save Studio section"));
    await route.fulfill({ response });
  });
  const reopened = new Promise<void>(resolve => page.once("domcontentloaded", () => resolve()));
  try {
    const [saved] = await Promise.all([saveBody, page.locator("#lg-section-save").click()]);
    if (!saved.problems?.length) await reopened;
  } finally {
    await page.unroute(target);
  }
  return json<StoredSection>(await page.request.get(path), "read saved section");
}

async function setAction(
  page: Page, quote: L4Quote, section: Created, part: ButtonPart, action: Action,
  edit?: (group: Locator) => Promise<void>,
) {
  await openStudio(page, quote, section);
  await page.frameLocator("#lg-studio-canvas-frame")
    .locator(`#lg-studio-canvas-render [data-component-type="ContinueButton"][data-question-id="${part.id}"]`).click();
  const group = page.locator('[data-dyn-group="button_action"]');
  await group.locator('select[data-l4="action"]').selectOption(action);
  if (edit) await edit(group);
  const saved = await saveStudio(page, section);
  const node = saved.content_json.components.find(n => n.type === "ContinueButton" && n.question_id === part.id);
  const stored = node?.props?.dyn?.button_action;
  expect(stored).toMatchObject({ do: action });
  return stored!;
}

async function timingControls(page: Page) {
  const inspector = page.getByLabel("Component inspector", { exact: true });
  await inspector.getByRole("button", { name: "This section", exact: true }).click();
  return inspector.locator('[data-dyn-group="continue_timing"]');
}

async function setTiming(page: Page, quote: L4Quote, section: Created, mode: Timing) {
  await openStudio(page, quote, section);
  const group = await timingControls(page);
  await group.locator(`input[type="radio"][data-l4="move-on"][value="${mode}"]`).check();
  if (mode === "timer") {
    await group.locator('input[data-l4="move-seconds"]').fill(String(durationSeconds));
    await group.locator('input[data-l4="move-fill"]').check();
  }
  const saved = await saveStudio(page, section);
  expect(saved.continue_mode).toBe(mode === "last_answer" ? "auto_advance" : "button");
  if (mode === "tap" || mode === "last_answer") {
    expect(saved.continue_timing ?? null).toBeNull();
  } else {
    expect(saved.continue_timing).toEqual(mode === "timer" ? { mode, seconds: durationSeconds, fill: true } : { mode });
  }
}

async function screenChoices(request: APIRequestContext, quote: L4Quote) {
  const { screens } = await json<{ screens: ScreenChoice[] }>(
    await request.get(`${LG_API}/dyn/screens?quote_id=${quote.quoteId}`), "read this quote's screens",
  );
  expect(screens.map(s => s.id).sort()).toEqual([quote.a, quote.b, quote.c, quote.d, quote.popup].map(s => s.public_id).sort());
  expect(screens.filter(s => s.popup).map(s => s.id)).toEqual([quote.popup.public_id]);
  return screens;
}

async function tap(visitor: Visitor, section: Created, part: ButtonPart, action: Action) {
  const button = buttonOn(visitor.page, section, part);
  await expect(button.locator(".lg-btn-label")).toHaveText(part.label);
  await expect(button).toHaveAttribute("type", "button");
  await expect(button).not.toHaveAttribute("data-lg-continue", /.*/);
  const from = visitor.moments.length;
  await button.click();
  await expect.poll(() => visitor.moments.slice(from).filter(m => m.name === "button_tapped").map(m => m.detail))
    .toEqual([expect.objectContaining({ section: section.public_id, part: part.id, action, label: part.label })]);
}

async function setCopy(page: Page, quote: L4Quote, section: Created, part: ButtonPart) {
  const ref = "answer:" + quote.answerKey;
  let token = "";
  const saved = await setAction(page, quote, section, part, "copy", async group => {
    const field = group.locator('input[data-l4="copy-text"]');
    await field.fill("");
    const picker = group.locator("[data-dyn-var-target]");
    await expect(picker).toHaveAccessibleName("+ Variable");
    await expect(picker).toHaveAttribute("data-dyn-var-target", (await field.getAttribute("id"))!);
    const [response] = await Promise.all([
      page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.pathname === LG_API + "/dyn/variables" && !!url.searchParams.get("quote_id");
      }),
      picker.click(),
    ]);
    const { groups } = await json<{ groups: Array<{ group: string; items: Array<{ id: string; label: string; example?: string }> }> }>(
      response, "read answer picker choices",
    );
    const answer = groups.find(g => g.group === "Answers")?.items.find(i => i.id === ref);
    expect(answer, "the question placed on A is offered by its human label").toBeDefined();
    const name = answer!.example ? answer!.label + " · " + answer!.example : answer!.label;
    await page.getByRole("dialog", { name: "Insert a variable" }).getByRole("group", { name: "Answers", exact: true })
      .getByRole("button", { name, exact: true }).click();
    token = await field.inputValue();
    expect(token).toMatch(/^\{\{v:[a-z0-9_]+\}\}$/);
    await group.locator('input[data-l4="copied-label"]').fill(copiedLabel);
    await group.locator('input[data-l4="copy-hide-empty"]').check();
  });
  const spanKey = token.slice("{{v:".length, -"}}".length);
  expect(saved).toMatchObject({ copy: { text: token, spans: { [spanKey]: { var: ref } } }, copied_label: copiedLabel });
  expect(saved.hide_when_empty ?? true).toBe(true);
}

async function copyAndRead(visitor: Visitor, quote: L4Quote, section: Created, part: ButtonPart) {
  const page = visitor.page;
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(quote.url).origin });
  await page.bringToFront();
  await page.evaluate(() => navigator.clipboard.writeText("Before tapping Copy"));
  await tap(visitor, section, part, "copy");
  await expect(buttonOn(page, section, part).locator(".lg-btn-label")).toHaveText(copiedLabel);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(quote.answer);
}

async function checkoutLists(request: APIRequestContext, offer: TestOffer) {
  const { offers } = await json<CheckoutSources>(await request.get(checkoutSourcesUrl), "read Checkout sources");
  const lists = offers.flatMap(source => source.price_lists);
  const exit = offers.find(source => source.id === offer.id)?.price_lists.find(list => list.kind === "extra");
  expect(exit, "the seeded offer has an exit list in the picker API").toBeDefined();
  return { lists, exit: exit! };
}

async function configureDiscount(page: Page, request: APIRequestContext, fixture: Integration, close: boolean) {
  const { quote, offer } = fixture;
  if (!offer) throw new Error("Checkout actions are installed but the test Checkout has no offer");
  const popup = (await screenChoices(request, quote)).find(s => s.popup)!;
  const { exit } = await checkoutLists(request, offer);
  const open = await setAction(page, quote, quote.b, buttons.b, "popup_open", async group => {
    await group.locator('select[data-l4="popup"]').selectOption(popup.id);
  });
  expect(open.popup).toBe(popup.id);
  const apply = await setAction(page, quote, quote.popup, buttons.claim, "price_list", async group => {
    const select = group.locator('select[data-l4="price-list"]');
    await expect(select.locator(`option[value="${exit.key}"]`)).toHaveText(exit.name);
    await select.selectOption({ label: exit.name });
    await group.locator('input[data-l4="price-close"]').setChecked(close);
  });
  expect(apply.list).toBe(exit.key);
  expect(apply.close_popup ?? true).toBe(close);
  const product = offer.products[0]!;
  const item = offer.price_lists.find(list => list.key === exit.key)?.items.find(i => i.product === product.key);
  expect(item).toBeDefined();
  expect(item!.price_cents).toBeLessThan(product.regular_cents);
  return { product: product.key, regular: product.regular_cents, exit: item!.price_cents };
}

async function expectPrice(page: Page, section: Created, key: string, cents: number) {
  const price = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  const checkout = screen(page, section).locator('[data-l9-checkout][data-l9-state="ready"]');
  await expect(checkout.locator(`[data-l9-plan="${key}"] [data-l9-price]`)).toHaveText(price);
  await expect(checkout.locator("[data-l9-summary] [data-l9-total]")).toContainText(price);
}

// Sample the DOM changes inside the visitor document. Playwright's assertion
// polling and the time spent loading the first page are outside the interval.
async function watchEntries(page: Page, ...sections: Created[]) {
  await page.evaluate(ids => {
    const times = window.l4EnteredAt = {} as Record<string, number>;
    for (const id of ids) {
      const el = document.querySelector<HTMLElement>(`[data-lg-section-id="${id}"]`)!;
      const sample = () => {
        if (!el.hidden && times[id] === undefined) times[id] = performance.now();
      };
      new MutationObserver(sample).observe(el, { attributes: true, attributeFilter: ["hidden"] });
      sample();
    }
  }, sections.map(s => s.public_id));
}

async function elapsedBetween(page: Page, from: Created, to: Created) {
  await expect(screen(page, to)).toBeVisible();
  return page.evaluate(({ start, end }) => window.l4EnteredAt[end]! - window.l4EnteredAt[start]!, {
    start: from.public_id, end: to.public_id,
  });
}

async function settleFrames(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });
    test.describe.configure({ timeout: 120_000 });

    test("OP-13 button actions and icon", async ({ page, request, visit }) => {
      const quote = await seedL4Quote(request);
      await test.step("Continue with a check to the left of its label", async () => {
        const saved = await setAction(page, quote, quote.a, buttons.a, "continue", async group => {
          await group.locator('select[data-l4="icon"]').selectOption("check");
          await group.locator('input[data-l4="icon-place"][value="left"]').check();
        });
        expect(saved.icon).toEqual({ name: "check", place: "left" });
        const visitor = await visit(quote);
        const button = buttonOn(visitor.page, quote.a, buttons.a);
        const icon = button.locator("span.lg-l4-icon");
        const label = button.locator(".lg-btn-label");
        await expect(icon.locator("svg")).toBeVisible();
        await expect(label).toHaveText(buttons.a.label);
        await expect(button.locator("span.lg-l4-icon ~ .lg-btn-label")).toHaveCount(1);
        const [glyph, text] = await Promise.all([icon.boundingBox(), label.boundingBox()]);
        expect(glyph!.width).toBeGreaterThan(0);
        expect(text!.width).toBeGreaterThan(0);
        expect(glyph!.x + glyph!.width).toBeLessThanOrEqual(text!.x);
        await enterB(visitor.page, quote);
      });

      await test.step("Go directly from A to the selected screen D", async () => {
        const d = (await screenChoices(request, quote)).find(s => s.id === quote.d.public_id)!;
        const saved = await setAction(page, quote, quote.a, buttons.a, "go_to", async group => {
          await group.locator('select[data-l4="screen"]').selectOption(d.id);
        });
        expect(saved.screen).toBe(d.id);
        const visitor = await visit(quote);
        await chooseX(visitor.page, quote);
        await tap(visitor, quote.a, buttons.a, "go_to");
        await expect(screen(visitor.page, quote.d)).toBeVisible();
        for (const skipped of [quote.a, quote.b, quote.c]) await expect(screen(visitor.page, skipped)).toBeHidden();
      });

      await test.step("Skip an unanswered required question without a validation error", async () => {
        await setAction(page, quote, quote.a, buttons.a, "skip");
        const visitor = await visit(quote);
        const a = screen(visitor.page, quote.a);
        await expect(a.getByRole("radio", { checked: true })).toHaveCount(0);
        await tap(visitor, quote.a, buttons.a, "skip");
        await expect(screen(visitor.page, quote.b)).toBeVisible();
        await expect(a.locator('[aria-invalid="true"]')).toHaveCount(0);
        await expect(a.locator("[data-lg-error-for]").filter({ hasText: /\S/ })).toHaveCount(0);
      });

      await test.step("Each device opens its own link and reports its platform", async () => {
        const links = {
          ios: "https://links.l4.invalid/app-store", android: "https://links.l4.invalid/google-play",
          other: "https://links.l4.invalid/web",
        };
        const saved = await setAction(page, quote, quote.a, buttons.a, "link", async group => {
          for (const [platform, url] of Object.entries(links)) {
            await group.locator(`input[data-l4="link-${platform}"]`).fill(url);
          }
          await group.locator('input[data-l4="link-new-tab"]').uncheck();
        });
        expect(saved.links).toEqual(links);
        const android = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36";
        for (const [platform, ua] of [["ios", IPHONE_UA], ["android", android], ["other", REAL_CHROME_UA]] as const) {
          const visitor = await visit(quote, ua);
          for (const [destination, url] of Object.entries(links)) {
            await visitor.page.route(url, route => route.fulfill({
              status: 200, contentType: "text/html", body: `<h1>${destination}</h1>`,
            }));
          }
          await tap(visitor, quote.a, buttons.a, "link");
          await expect(visitor.page).toHaveURL(links[platform]);
          await expect(visitor.page.getByRole("heading", { name: platform, exact: true })).toBeVisible();
          await expect.poll(() => visitor.moments.filter(m => m.name === "app_link_opened").map(m => m.detail))
            .toEqual([expect.objectContaining({ platform, url: links[platform] })]);
        }
      });

      await test.step("Copy the picked answer and hide the button while the answer is empty", async () => {
        await setCopy(page, quote, quote.a, buttons.a);
        const visitor = await visit(quote);
        const button = buttonOn(visitor.page, quote.a, buttons.a);
        await expect(button).toBeHidden();
        await chooseX(visitor.page, quote);
        await expect(button).toBeVisible();
        await copyAndRead(visitor, quote, quote.a, buttons.a);
      });
    });

    test("OP-13 (I) pop-up and price-list legs", async ({ integration, page, request, visit }) => {
      if (!integration.available) test.skip(true, integrationReason);
      const { quote } = integration;
      const prices = await configureDiscount(page, request, integration, false);
      await setAction(page, quote, quote.popup, buttons.dismiss, "popup_close");
      const visitor = await visit(quote);
      await enterB(visitor.page, quote);
      await expectPrice(visitor.page, quote.b, prices.product, prices.regular);
      const popup = screen(visitor.page, quote.popup);
      await expect(popup).toBeHidden();
      await tap(visitor, quote.b, buttons.b, "popup_open");
      await expect(popup).toBeVisible();
      await tap(visitor, quote.popup, buttons.dismiss, "popup_close");
      await expect(popup).toBeHidden();
      await expectPrice(visitor.page, quote.b, prices.product, prices.regular);
      await tap(visitor, quote.b, buttons.b, "popup_open");
      await tap(visitor, quote.popup, buttons.claim, "price_list");
      await expect(popup).toBeVisible();
      await tap(visitor, quote.popup, buttons.dismiss, "popup_close");
      await expect(popup).toBeHidden();
      await expectPrice(visitor.page, quote.b, prices.product, prices.exit);
    });

    test("OP-14 when to move on", async ({ page, request, visit }) => {
      const quote = await seedL4Quote(request);
      await test.step("After the last answer on a one-question screen", async () => {
        await setTiming(page, quote, quote.a, "last_answer");
        const visitor = await visit(quote);
        await chooseX(visitor.page, quote);
        await expect(screen(visitor.page, quote.b)).toBeVisible();
        await expect(screen(visitor.page, quote.a)).toBeHidden();
      });

      await test.step("On tap keeps the answered screen open until Continue", async () => {
        await setTiming(page, quote, quote.a, "tap");
        const visitor = await visit(quote);
        await chooseX(visitor.page, quote);
        await visitor.page.evaluate(ms => new Promise<void>(resolve => setTimeout(resolve, ms)), durationMs);
        await expect(screen(visitor.page, quote.a)).toBeVisible();
        await expect(screen(visitor.page, quote.b)).toBeHidden();
        await buttonOn(visitor.page, quote.a, buttons.a).click();
        await expect(screen(visitor.page, quote.b)).toBeVisible();
      });

      await test.step("The fill grows on B and the timer advances after the configured time", async () => {
        await setTiming(page, quote, quote.b, "timer");
        const visitor = await visit(quote);
        await watchEntries(visitor.page, quote.b, quote.c);
        await enterB(visitor.page, quote);
        const fill = buttonOn(visitor.page, quote.b, buttons.b).locator("[data-l4-fill]");
        const width = () => fill.evaluate(el => el.getBoundingClientRect().width);
        const first = await width();
        await expect.poll(width).toBeGreaterThan(first);
        expect(await elapsedBetween(visitor.page, quote.b, quote.c)).toBeGreaterThanOrEqual(durationMs);
      });

      await test.step("A fresh visitor taps through B before the same timer expires", async () => {
        const visitor = await visit(quote);
        await watchEntries(visitor.page, quote.b, quote.c);
        await enterB(visitor.page, quote);
        const next = buttonOn(visitor.page, quote.b, buttons.b);
        await expect(next.locator("[data-l4-fill]")).toBeAttached();
        await next.click();
        expect(await elapsedBetween(visitor.page, quote.b, quote.c)).toBeLessThan(durationMs);
      });

      for (const [mode, event, producer] of [
        ["visual", "lg:visual-finished", "L6"], ["slides", "lg:slides-finished", "L3"],
      ] as const) {
        await test.step(`${mode} consumer leg (${producer} produces the event)`, async () => {
          await setTiming(page, quote, quote.b, mode);
          const visitor = await visit(quote);
          await enterB(visitor.page, quote);
          const finish = (section: Created) => visitor.page.evaluate(({ event, detail }) => {
            window.dispatchEvent(new CustomEvent(event, { detail }));
          }, { event, detail: { section: section.public_id, part: "completion_part" } });
          await finish(quote.d);
          await settleFrames(visitor.page);
          await expect(screen(visitor.page, quote.b)).toBeVisible();
          await expect(screen(visitor.page, quote.c)).toBeHidden();
          await finish(quote.b);
          await expect(screen(visitor.page, quote.c)).toBeVisible();
          await expect(screen(visitor.page, quote.b)).toBeHidden();
        });
      }
    });

    test("WF-08 skip on a date question", async ({ page, request, visit }) => {
      const quote = await seedL4Quote(request, { date: true });
      await setAction(page, quote, quote.a, buttons.skip, "skip");
      const visitor = await visit(quote);
      const a = screen(visitor.page, quote.a);
      await expect(a.getByRole("button", { name: buttons.a.label, exact: true })).toBeVisible();
      const date = a.locator('input[type="date"]');
      const ref = "answer:" + quote.answerKey;
      const readAnswer = () => visitor.page.evaluate(ref => window.__LG_DYN__.vars(ref) ?? "", ref);
      await date.fill("2031-04-23");
      await date.press("Tab");
      await expect.poll(readAnswer).toBe("2031-04-23");
      await tap(visitor, quote.a, buttons.skip, "skip");
      await expect(screen(visitor.page, quote.b)).toBeVisible();
      await expect.poll(readAnswer).toBe("");
    });

    test("VI-02 (I) a visual moves the screen on", async ({ page, request, visit }) => {
      const quote = await seedL4Quote(request);
      await openStudio(page, quote, quote.b);
      const library = page.locator("[data-studio-library]");
      await expect(library).toBeAttached();
      const tile = library.locator('[data-library-group="dynamic"] [data-add-component="Visual"]');
      if (await tile.count() === 0) test.skip(true, "proven at integration (L6 Visual)");
      const toggle = library.locator('[data-library-group-toggle="dynamic"]');
      if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
      await tile.click();
      const visual = page.locator('[data-dyn-group="l6_visual"]');
      await visual.getByRole("radio", { name: "Ring", exact: true }).check();
      await visual.getByRole("radio", { name: "Over a set time", exact: true }).check();
      await visual.getByRole("spinbutton", { name: "Seconds", exact: true }).fill(String(durationSeconds));
      const saved = await saveStudio(page, quote.b);
      expect(saved.content_json.components.find(n => n.type === "Visual")?.props?.fill)
        .toMatchObject({ mode: "time", seconds: durationSeconds });
      await setTiming(page, quote, quote.b, "visual");
      const visitor = await visit(quote);
      await watchEntries(visitor.page, quote.b, quote.c);
      await enterB(visitor.page, quote);
      const ring = screen(visitor.page, quote.b).locator('[data-lg-dyn="Visual"]');
      await expect(ring).toBeVisible();
      const part = await ring.getAttribute("data-lg-dyn-id");
      expect(part).toBeTruthy();
      expect(await elapsedBetween(visitor.page, quote.b, quote.c)).toBeGreaterThanOrEqual(durationMs);
      await expect.poll(() => visitor.moments.filter(m => m.name === "lg:visual-finished").map(m => m.detail))
        .toEqual([expect.objectContaining({ section: quote.b.public_id, part })]);
    });

    test("CO-09 (I) exit discount button", async ({ integration, page, request, visit }) => {
      if (!integration.available) test.skip(true, integrationReason);
      const { quote } = integration;
      await useBottomSheetTheme(request, quote);
      const prices = await configureDiscount(page, request, integration, true);
      const visitor = await visit(quote);
      await enterB(visitor.page, quote);
      await expectPrice(visitor.page, quote.b, prices.product, prices.regular);
      await tap(visitor, quote.b, buttons.b, "popup_open");
      const dialog = visitor.page.getByRole("dialog").filter({ has: screen(visitor.page, quote.popup) });
      await expect(dialog).toBeVisible();
      const popup = screen(visitor.page, quote.popup);
      await expect.poll(() => popup.evaluate(el => {
        const sheet = el.closest(".lg-dyn-popup--sheet") ?? el.querySelector(".lg-dyn-popup--sheet");
        return !!sheet && Math.round(sheet.getBoundingClientRect().bottom) === window.innerHeight;
      })).toBe(true);
      await tap(visitor, quote.popup, buttons.claim, "price_list");
      await expect(popup).toBeHidden();
      await expect(dialog).toBeHidden();
      await expectPrice(visitor.page, quote.b, prices.product, prices.exit);
    });

    test("DR-04 L4 pickers", async ({ page, request, visit }) => {
      const quote = await seedL4Quote(request);
      const screens = await screenChoices(request, quote);
      const offer = await seedExitOffer(request);
      // A duplicate product offer carries the same price-list key. The operator
      // must see the named list just once even on an otherwise empty database.
      await json(await request.post(`${LG_API}/dyn/l8/offers/${offer.id}/duplicate`), "duplicate test offer");
      const { lists, exit } = await checkoutLists(request, offer);
      expect(lists.filter(l => l.key === exit.key).length).toBeGreaterThan(1);

      async function options(select: Locator, expectedIds: string[]) {
        const choices = () => select.evaluate((el: HTMLSelectElement) =>
          Array.from(el.options).filter(o => !o.disabled && o.value).map(o => ({ id: o.value, label: o.label.trim() })),
        );
        await expect.poll(async () => (await choices()).map(o => o.id).sort()).toEqual([...expectedIds].sort());
        return choices();
      }

      const target = screens.find(s => s.id === quote.d.public_id)!;
      const savedGo = await setAction(page, quote, quote.a, buttons.a, "go_to", async group => {
        const select = group.locator('select[data-l4="screen"]');
        await options(select, screens.filter(s => !s.popup).map(s => s.id));
        await select.selectOption(target.id);
      });
      expect(savedGo.screen).toBe(target.id);

      const popup = screens.find(s => s.popup)!;
      const savedOpen = await setAction(page, quote, quote.c, buttons.c, "popup_open", async group => {
        const select = group.locator('select[data-l4="popup"]');
        await options(select, screens.filter(s => s.popup).map(s => s.id));
        await select.selectOption(popup.id);
      });
      expect(savedOpen.popup).toBe(popup.id);

      const savedPrice = await setAction(page, quote, quote.b, buttons.b, "price_list", async group => {
        const select = group.locator('select[data-l4="price-list"]');
        const actual = await options(select, [...new Set(lists.map(l => l.key))]);
        for (const option of actual) {
          expect(lists.some(l => l.key === option.id && l.name === option.label), option.label).toBe(true);
        }
        await select.selectOption({ label: exit.name });
      });
      expect(savedPrice.list).toBe(exit.key);

      await setCopy(page, quote, quote.d, buttons.d);
      const visitor = await visit(quote);
      await chooseX(visitor.page, quote);
      await tap(visitor, quote.a, buttons.a, "go_to");
      await expect(screen(visitor.page, quote.d)).toBeVisible();
      await copyAndRead(visitor, quote, quote.d, buttons.d);
    });
  });
}
