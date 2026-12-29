import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { register } from "tsx/esm/api";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import {
  question, seedPopupQuote, settingsUrl, type Condition, type Layout, type PopupQuote,
  type PopupRule, type PopupTheme, type SeedRule, type Trigger,
} from "./dyn-l7-seed";
import { activateQuoteOnSite, fetchSectionDetail } from "./leadgen-e-seed";
import { json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { openPlace } from "../test/helpers/quote-tabs";

type PopupMoment = Extract<DynMoment, `popup_${string}`>;
interface Moment { name: PopupMoment; popup: string }
declare global {
  interface Window {
    __LG_DYN__: LgDynRuntime;
    __LG_ENGINE__: { getState(): { funnel_attempt_id: string; section_index: number; back_stack: number[] } };
    l7SpecMoments: Moment[];
    l7SpecTimer: { remaining: number; reads: number[] };
    l7SpecEntered: number[];
  }
}

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });

const paywallPopup: Layout = [{ screen: "start" }, { screen: "paywall", popup: "notice" }, { screen: "finish" }];
const twoPopups: Layout = [{ screen: "start", popup: "notice" }, { screen: "paywall", popup: "terms" }, { screen: "finish" }];
const afterAnswer = { kind: "after_answer", question: question.key, value: question.match.value } as const;
const openHost = ".lg-dyn-popup-host[data-lg-dyn-popup-open]";
const walkedSections = "[data-lg-section-id]:visible:not(.lg-dyn-popup-host *)";
const sectionSelector = (id: string) => `[data-lg-section-id="${id}"]`;
const frameBack = (page: Page) => page.locator('[data-frame-region="back"] [data-lg-back]');
const completed = (page: Page, reason?: string) =>
  expect(page.locator("#lg-funnel-root"), reason).toHaveAttribute("data-lg-complete", "1");

function rule(trigger: Trigger, overrides: Partial<Omit<SeedRule, "trigger">> = {}): SeedRule {
  return { id: "notice-rule", popup: "notice", where: ["start"], once: false, ...overrides, trigger };
}
const leavePaywall = rule({ kind: "leave" }, { where: ["paywall"] });

// Read the Worker modules together so all three see the same lane registry,
// independently of Playwright's module transforms and the previous viewport.
async function partInventory() {
  const loader = register({ namespace: "l7-parts-" + test.info().testId });
  try {
    const dynamic: typeof import("../src/public/leadgen/dynamic") =
      await loader.import("../src/public/leadgen/dynamic/index.ts", import.meta.url);
    const registry: typeof import("../src/public/leadgen/dynamic/registry") =
      await loader.import("../src/public/leadgen/dynamic/registry.ts", import.meta.url);
    const slots: typeof import("../src/admin/leadgen/dynamic/slots") =
      await loader.import("../src/admin/leadgen/dynamic/slots.ts", import.meta.url);
    dynamic.ensureDynamicRegistered();
    return { parts: registry.dynComponents(), tiles: slots.dynLibraryTiles() };
  } finally {
    await loader.unregister();
  }
}

type VisitorQuote = Pick<PopupQuote, "host" | "slug" | "quoteId" | "variantId"> & {
  pages: Array<{ public_id: string; index: number }>;
};

let visitCount = 0;

async function visit(page: Page, quote: VisitorQuote, reload = false) {
  // The shell is public HTML (max-age=300) and one browser cache serves every visit.
  // A fresh URL makes each visit load the page as saved now, after a theme or section save.
  const fresh = `?_cb=${Date.now()}-${++visitCount}`;
  const [mint] = await Promise.all([
    page.waitForResponse(response => {
      const url = new URL(response.url());
      return response.request().method() === "GET" && url.pathname === "/lg/attempt"
        && url.hostname === quote.host && url.searchParams.get("vid") === quote.variantId;
    }),
    reload ? page.reload() : page.goto(shellUrl(quote.host, quote.slug, fresh)),
  ]);
  expect(mint.ok(), `GET /lg/attempt returned ${mint.status()}`).toBe(true);
  const { funnel_attempt_id: attemptId } = await mint.json() as { funnel_attempt_id: string };
  expect(attemptId).toEqual(expect.stringMatching(/\S/));
  await ready(page);
  // The first paint can accept input while the engine is still binding the attempt and its page plan.
  await expect.poll(() => page.evaluate(() => window.__LG_ENGINE__.getState().funnel_attempt_id)).toBe(attemptId);
  await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-quote-id", quote.quoteId);
  const order = await page.locator("#lg-config").evaluate(el => {
    const config = JSON.parse(el.textContent!) as { sections: Array<{ section_public_id: string; section_index: number }> };
    return config.sections.map(s => [s.section_public_id, s.section_index]);
  });
  expect(order).toEqual(quote.pages.map(s => [s.public_id, s.index]));
  return attemptId;
}

async function onScreen(page: Page, id: string) {
  await expect.poll(() => page.locator(walkedSections).evaluateAll(els =>
    els.map(el => el.getAttribute("data-lg-section-id")),
  )).toEqual([id]);
}

async function choose(page: Page, quote: PopupQuote, choice = question.match) {
  await page.locator(sectionSelector(quote.section("start").public_id)).getByRole("radio", {
    name: choice.label, exact: true,
  }).click();
}

async function continueScreen(page: Page, id: string) {
  await page.locator(sectionSelector(id)).locator("[data-lg-continue]").click();
}

async function enterPaywall(page: Page, quote: PopupQuote) {
  await choose(page, quote);
  await continueScreen(page, quote.section("start").public_id);
  await onScreen(page, quote.section("paywall").public_id);
}

async function openPopup(page: Page, id: string) {
  await page.evaluate(({ action, section }) => window.__LG_DYN__.actions[action]!({ section, via: "button" }),
    { action: ACTION_OPEN_POPUP, section: id });
}

async function shown(page: Page, id: string, shape: PopupTheme["shape"]) {
  const host = page.locator(openHost);
  await expect(host).toBeVisible();
  await expect(host).toHaveClass(new RegExp(`(^|\\s)lg-dyn-popup--${shape}(\\s|$)`));
  const section = host.locator("[data-lg-section-id]:visible");
  await expect(section).toHaveCount(1);
  await expect(section).toHaveAttribute("data-lg-section-id", id);
  return section;
}

async function closed(page: Page) {
  await expect(page.locator(openHost)).toHaveCount(0);
  await expect(page.locator(".lg-dyn-popup-host [data-lg-section-id]:visible")).toHaveCount(0);
}
async function dismiss(page: Page) {
  await page.locator(openHost).locator("[data-lg-dyn-popup-x]").click();
  await closed(page);
}
const moments = (page: Page) => page.evaluate(() => window.l7SpecMoments);

async function evidence(page: Page, name: string) {
  const { content, viewport } = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth, viewport: window.innerWidth,
  }));
  await test.info().attach(name, { body: await page.screenshot(), contentType: "image/png" });
  expect(content, `horizontal extent of ${name}`).toBeLessThanOrEqual(viewport);
}

async function visitWithClock(page: Page, quote: VisitorQuote) {
  await page.clock.install();
  await visit(page, quote);
  await page.clock.pauseAt(Date.now() + 1000);
}

async function rulesFor(request: APIRequestContext, id: string) {
  const { rules } = await json<{ rules: PopupRule[] }>(await request.get(settingsUrl(id)), "read quote pop-up rules");
  return rules;
}

async function pageIdsFor(request: APIRequestContext, id: string) {
  interface StructurePage { slots: Array<{ candidates: Array<{ section_id: string }> }> }
  const structure = await json<{
    shared_page: StructurePage;
    funnels: Array<{ active_variant_public_id: string; active_variant_pages: StructurePage[] }>;
  }>(await request.get(`${LG_API}/quotes/${id}/structure`), "read quote page sections");
  const { items } = await json<{ items: Array<{ section_public_id: string }> }>(
    await request.get(`${LG_API}/dyn/l7/popups?quote=${encodeURIComponent(id)}`), "read quote pop-ups",
  );
  const funnel = structure.funnels[0]!;
  const screenIds = [structure.shared_page, ...funnel.active_variant_pages].map(page =>
    page.slots.flatMap(slot => slot.candidates.map(candidate => candidate.section_id)));
  return {
    variantId: funnel.active_variant_public_id,
    ids: [...screenIds, ...items.map(item => [item.section_public_id])],
  };
}

async function openStudio(page: Page, id: string) {
  await page.goto(`/admin/leadgen/sections/${id}/edit`);
  await expect(page.locator("#lg-section-name")).toBeVisible();
  await expect(page.frameLocator("#lg-studio-canvas-frame").locator("[data-question-id]").first()).toBeVisible();
  await expect(page.locator("[data-outline-current-section]")).toBeVisible();
}

async function saveTheme(admin: Page, themeId: string, next: PopupTheme) {
  await admin.goto(`/admin/leadgen/themes?theme=${themeId}`);
  await admin.locator('[data-insp-screen="theme-popups"]').click();
  const form = admin.locator('[data-insp-entry="theme-popups"]:visible');
  const control = (key: string) => form.locator(`[data-insp-control="theme-popups/pop-up-frame/${key}"]`);
  for (const [key, choice] of [
    ["shape", next.shape === "sheet" ? "Sheet from bottom" : "Card over dimmed page"],
    ["corners", next.corner === "none" ? "Square" : "Large"],
    ["shadow", next.shadow === "none" ? "None" : "Strong"],
  ] as const) {
    const button = control(key).locator(`[data-insp-option="${choice}"]:visible`);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }
  const backdrop = control("backdrop-darkness").locator("input:visible");
  if (await backdrop.getAttribute("type") === "range") {
    const { value, step } = await backdrop.evaluate((el: HTMLInputElement) => ({ value: el.valueAsNumber, step: Number(el.step || 1) }));
    const steps = (next.backdrop - value) / step;
    expect(Number.isInteger(steps)).toBe(true);
    for (let i = 0; i < Math.abs(steps); i++) await backdrop.press(steps > 0 ? "ArrowRight" : "ArrowLeft");
  } else {
    await backdrop.fill(String(next.backdrop));
  }
  await expect(backdrop).toHaveValue(String(next.backdrop));
  const [saved] = await Promise.all([
    admin.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === `${LG_API}/themes/${themeId}`),
    admin.locator("[data-insp-host-save]").click(),
  ]);
  expect(saved.ok(), `theme Save returned ${saved.status()}`).toBe(true);
  const { item } = await json<{ item: { dyn: { popups: PopupTheme } } }>(
    await admin.request.get(`${LG_API}/themes/${themeId}`), "read saved pop-up theme",
  );
  expect(item.dyn.popups).toEqual(next);
  return item.dyn.popups;
}

async function checkAppearance(page: Page, id: string, theme: PopupTheme) {
  const section = await shown(page, id, theme.shape);
  const backdrop = page.locator(".lg-dyn-popup-backdrop:visible");
  await expect(backdrop).toHaveCount(1);
  await expect.poll(() => backdrop.evaluate(el => {
    const css = getComputedStyle(el);
    const color = document.createElement("canvas").getContext("2d")!;
    color.fillStyle = css.backgroundColor;
    color.fillRect(0, 0, 1, 1);
    const alpha = color.getImageData(0, 0, 1, 1).data[3]! / 255 * Number(css.opacity);
    return Math.round(100 * alpha);
  })).toBe(theme.backdrop);
  // Measure the painted panel, whether the section paints it directly or sits in a styled wrapper.
  await expect.poll(() => section.evaluate((el, shape) => {
    const host = el.closest(".lg-dyn-popup-host")!;
    let panel: Element = el;
    const card = el.querySelector(":scope > .lg-question-card");
    for (let node: Element | null = card ?? el; node && host.contains(node); node = node.parentElement) {
      const style = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      if (box.height > 0 && box.height < innerHeight
        && (style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.boxShadow !== "none")) panel = node;
    }
    const box = panel.getBoundingClientRect();
    const css = getComputedStyle(panel);
    const centered = Math.abs(box.top + box.height / 2 - innerHeight / 2) <= 2
      && Math.abs(box.left + box.width / 2 - innerWidth / 2) <= 2;
    return {
      positioned: box.height > 0 && box.height < innerHeight
        && (shape === "sheet" ? Math.abs(box.bottom - innerHeight) <= 2 : centered),
      rounded: [css.borderTopLeftRadius, css.borderTopRightRadius].map(radius => parseFloat(radius) > 0),
      shadow: css.boxShadow !== "none",
    };
  }, theme.shape)).toEqual({
    positioned: true, rounded: [theme.corner !== "none", theme.corner !== "none"],
    shadow: theme.shadow !== "none",
  });
}

for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
  const size = `(${viewport.width}×${viewport.height})`;
  test.describe(() => {
    test.describe.configure({ timeout: 90_000 });
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript(names => {
        window.l7SpecMoments = [];
        for (const name of names) {
          window.addEventListener(name, event => {
            window.l7SpecMoments.push({ name, popup: (event as CustomEvent).detail.popup });
          });
        }
      }, DYN_MOMENTS.filter((name): name is PopupMoment => name.startsWith("popup_")));
    });

    test(`TH-02 saved Pop-ups theme changes the sheet and centre card ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { theme: { shape: "toast" } });
      const admin = await page.context().newPage();
      await admin.setViewportSize(viewport);
      const edits: PopupTheme[] = [
        { ...quote.theme, shape: "sheet", corner: "none", shadow: "none", backdrop: 20 },
        { ...quote.theme, shape: "card", corner: "large", shadow: "strong", backdrop: 70 },
      ];
      for (const edit of edits) {
        const saved = await saveTheme(admin, quote.themeId, edit);
        await visit(page, quote);
        const { public_id } = quote.section("notice");
        await openPopup(page, public_id);
        await checkAppearance(page, public_id, saved);
        await evidence(page, `theme-${saved.shape}`);
        await dismiss(page);
      }
    });

    test(`PU-01 Studio Show as Pop-up preserves auto-advance, Back and completion (progress style proven at I) ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { autoAdvance: true, theme: { shape: "card" } });
      const start = quote.section("start").public_id;
      const popup = quote.section("notice").public_id;
      const second = quote.section("paywall").public_id;
      const last = quote.section("finish").public_id;
      // Give the operator a screen to change. Only the Studio Save restores its pop-up mode.
      await json(await request.patch(`${LG_API}/sections/${popup}`, { data: { display_mode: "screen" } }), "start in screen mode");
      await openStudio(page, popup);
      await page.locator("[data-outline-current-section]").click();
      const showAs = page.locator('[data-insp-entry="section-settings"]:visible [data-insp-control="screen-settings/look/show-as"]');
      await expect(showAs).toBeVisible();
      await expect(showAs.locator('[data-insp-option="A screen"]:visible')).toHaveAttribute("aria-pressed", "true");
      const asPopup = showAs.locator('[data-insp-option="A pop-up"]:visible');
      await asPopup.click();
      await expect(asPopup).toHaveAttribute("aria-pressed", "true");
      // A rule can refer to a pop-up without giving it a page placement. Confirm if the usage guard asks.
      let sent = false;
      const [saved] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === LG_API + "/sections/" + popup)
          .then(reply => { sent = true; return reply; }),
        page.waitForEvent("load"),
        page.locator("#lg-section-save").click().then(async () => {
          const confirm = page.getByRole("button", { name: "Save for all", exact: true });
          await expect.poll(async () => sent || await confirm.isVisible()).toBe(true);
          if (!sent) await confirm.click();
        }),
      ]);
      expect(saved.ok(), `section Save returned ${saved.status()}`).toBe(true);
      expect((await fetchSectionDetail(request, popup)).display_mode).toBe("popup");

      await visit(page, quote);
      await page.evaluate(() => {
        window.l7SpecEntered = [];
        window.__LG_DYN__.register("l7spec", {
          screenEnter(index) { window.l7SpecEntered.push(index); },
        });
      });
      await onScreen(page, start);
      await choose(page, quote);
      await onScreen(page, second);
      const progress = page.locator("[data-lg-progress]").first();
      await expect.poll(() => progress.evaluate(el => ({
        total: el.getAttribute("data-lg-progress-total"),
        current: el.getAttribute("data-lg-progress-current"),
      }))).toEqual({ total: "3", current: "2" });
      await closed(page);
      await frameBack(page).click();
      await onScreen(page, start);
      await choose(page, quote, question.other);
      await onScreen(page, second);
      await continueScreen(page, second);
      await onScreen(page, last);
      const walk = ["start", "paywall", "start", "paywall", "finish"] as const;
      expect(await page.evaluate(() => window.l7SpecEntered)).toEqual(walk.map(key => quote.section(key).index));
      expect(await moments(page)).toEqual([]);
      await openPopup(page, popup);
      await shown(page, popup, quote.theme.shape);
      await expect(page.locator(`${walkedSections}${sectionSelector(popup)}`)).toHaveCount(0);
      await evidence(page, "manual-pop-up-on-last-screen");
      await dismiss(page);
      await onScreen(page, last);
      await continueScreen(page, last);
      await completed(page);
      await expect(page.locator(walkedSections)).toHaveCount(0);
    });

    test(`PU-02 after an answer opens on the matching question and value ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { rules: [rule(afterAnswer)], theme: { shape: "toast", toast_seconds: 10 } });
      await visit(page, quote);
      await choose(page, quote, question.other);
      await closed(page);
      expect(await moments(page)).toEqual([]);
      await choose(page, quote);
      await shown(page, quote.section("notice").public_id, quote.theme.shape);
      await evidence(page, "matching-answer");
    });

    test(`PU-02 back button in the frame opens the paywall pop-up ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { layout: paywallPopup, rules: [leavePaywall] });
      await visit(page, quote);
      await enterPaywall(page, quote);
      await closed(page);
      await frameBack(page).click();
      await shown(page, quote.section("notice").public_id, quote.theme.shape);
      await evidence(page, "frame-back");
      await dismiss(page);
      await onScreen(page, quote.section("paywall").public_id);
    });

    test(`PU-02 browser back keeps the visitor on the page and opens the pop-up ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { layout: paywallPopup, rules: [leavePaywall] });
      // Provide a real previous document. The visitor pack owns any in-page history entry.
      await page.goto("/health");
      await visit(page, quote);
      await enterPaywall(page, quote);
      await closed(page);
      const url = page.url();
      const documentStart = await page.evaluate(() => performance.timeOrigin);
      await page.goBack({ waitUntil: "commit" });
      await expect(page).toHaveURL(url);
      await shown(page, quote.section("notice").public_id, quote.theme.shape);
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
      await evidence(page, "browser-back");
      await dismiss(page);
      await onScreen(page, quote.section("paywall").public_id);
    });

    if (viewport.width === 1280) {
      test(`PU-02 desktop leave through the top edge opens the pop-up ${size}`, async ({ page, request }) => {
        const quote = await seedPopupQuote(request, { layout: paywallPopup, rules: [leavePaywall] });
        await visit(page, quote);
        await enterPaywall(page, quote);
        const x = viewport.width / 2;
        await page.mouse.move(x, viewport.height / 2);
        await closed(page);
        await page.mouse.move(x, 0, { steps: 8 });
        await page.mouse.move(x, -1);
        await shown(page, quote.section("notice").public_id, quote.theme.shape);
        await evidence(page, "desktop-leave");
      });
    }

    test(`PU-02 time on a screen starts when the visitor enters that screen ${size}`, async ({ page, request }) => {
      const trigger = { kind: "time_on_screen", seconds: 2 } as const;
      const quote = await seedPopupQuote(request, { layout: paywallPopup, rules: [rule(trigger, { where: ["paywall"] })] });
      await visitWithClock(page, quote);
      const delay = trigger.seconds * 1000;
      await page.clock.runFor(delay);
      await choose(page, quote);
      await continueScreen(page, quote.section("start").public_id);
      // The shell paints the Continue spinner for one frame, then replays the tap.
      // Under the paused clock, step 1 ms at a time so the count starts at the entry tick.
      const entered = () => page.locator(walkedSections).evaluateAll(els => els.map(el => el.getAttribute("data-lg-section-id")));
      await expect.poll(async () => {
        await page.clock.runFor(1);
        return entered();
      }, { intervals: [10], timeout: 10_000 }).toEqual([quote.section("paywall").public_id]);
      await onScreen(page, quote.section("paywall").public_id);
      await page.clock.runFor(delay - 1);
      await closed(page);
      expect(await moments(page)).toEqual([]);
      await page.clock.runFor(501);
      await shown(page, quote.section("notice").public_id, quote.theme.shape);
      await evidence(page, "time-on-paywall");
    });

    test(`PU-02 where limits the same Back trigger to the selected screen ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { layout: paywallPopup, rules: [leavePaywall] });
      const paywall = quote.section("paywall").public_id;
      await visit(page, quote);
      await enterPaywall(page, quote);
      await continueScreen(page, paywall);
      await onScreen(page, quote.section("finish").public_id);
      await frameBack(page).click();
      await onScreen(page, paywall);
      await closed(page);
      expect(await moments(page)).toEqual([]);
      await frameBack(page).click();
      await shown(page, quote.section("notice").public_id, quote.theme.shape);
      await evidence(page, "where-paywall");
    });

    test(`PU-02 at most once survives a second answer and reload, and a repeatable rule reopens ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { layout: twoPopups, rules: [
        rule(afterAnswer, { once: true }),
        rule({ kind: "leave" }, { id: "repeat", popup: "terms", where: ["paywall"], once: false }),
      ] });
      const notice = quote.section("notice").public_id;
      const repeat = quote.section("terms").public_id;
      await visit(page, quote);
      await choose(page, quote);
      await shown(page, notice, quote.theme.shape);
      await dismiss(page);
      await choose(page, quote, question.other);
      await choose(page, quote);
      await closed(page);
      expect(await moments(page)).toEqual([{ name: "popup_shown", popup: notice }, { name: "popup_closed", popup: notice }]);

      await visit(page, quote, true);
      await onScreen(page, quote.section("start").public_id);
      await choose(page, quote, question.other);
      await choose(page, quote);
      await closed(page);
      expect(await moments(page)).toEqual([]);
      await continueScreen(page, quote.section("start").public_id);
      await onScreen(page, quote.section("paywall").public_id);
      for (const opening of ["first", "second"]) {
        await frameBack(page).click();
        await shown(page, repeat, quote.theme.shape);
        if (opening === "second") await evidence(page, "repeatable-rule-reopened");
        await dismiss(page);
      }
      const cycle = [{ name: "popup_shown", popup: repeat }, { name: "popup_closed", popup: repeat }];
      expect(await moments(page)).toEqual([...cycle, ...cycle]);
    });

    test(`PU-03 a condition built with question and answer pickers opens when it becomes true ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { rules: [] });
      await page.goto(`/admin/leadgen/quotes/${quote.quoteId}/edit`);
      await openPlace(page, "dyn-popups");
      const panel = page.locator('[data-panel="dyn-popups"]:visible [data-l7-quote]:visible');
      await expect(panel).toBeVisible();
      await panel.locator("[data-l7-add]").click();
      const popup = quote.section("notice").public_id;
      const start = quote.section("start").public_id;
      const row = panel.locator("[data-l7-rule]:visible");
      await row.locator('select[name="popup"]').selectOption(popup);
      await row.locator('select[name="kind"]').selectOption("condition");
      for (const key of ["start", "paywall", "finish"] as const) {
        const id = quote.section(key).public_id;
        await row.locator(`input[name="where"][value="${id}"]`).setChecked(id === start);
      }
      const conditions = panel.getByRole("group", { name: "Pop-up condition", exact: true });
      await expect(conditions).toBeVisible();
      const field = conditions.locator("select.lg-rb-field:visible");
      const addCondition = conditions.getByRole("button", { name: "+ Add condition", exact: true });
      await expect(field.or(addCondition).first()).toBeVisible();
      if (!await field.isVisible()) await addCondition.click();
      await field.selectOption(question.field);
      await conditions.locator("select.lg-rb-op:visible").selectOption("eq");
      await conditions.locator("select.lg-rb-value:visible").selectOption({ label: question.match.label });
      await conditions.locator("[data-l7-cond-done]").click();
      await expect(conditions).toBeHidden();
      const [save] = await Promise.all([
        page.waitForResponse(r => {
          const url = new URL(r.url());
          return r.request().method() === "PUT" && url.pathname === `${LG_API}/dyn/l7/settings` && url.searchParams.get("quote") === quote.quoteId;
        }),
        panel.locator("[data-l7-save]").click(),
      ]);
      expect(save.ok(), `condition Save returned ${save.status()}`).toBe(true);
      await expect(panel.locator("[data-l7-status]:visible")).toHaveText("Saved");
      const rules = await rulesFor(request, quote.quoteId);
      expect(rules).toHaveLength(quote.rules.length + 1);
      const stored = rules[0]!;
      expect(stored).toMatchObject({ popup, where: [start], trigger: { kind: "condition" } });
      const { condition } = stored.trigger as Extract<Trigger, { kind: "condition" }>;
      const expected: Condition = { when: question.field, op: "eq", value: question.match.value };
      expect("conditions" in condition ? condition.conditions : [condition]).toEqual([expected]);

      await visit(page, quote);
      await closed(page);
      await choose(page, quote, question.other);
      await closed(page);
      expect(await moments(page)).toEqual([]);
      await choose(page, quote);
      await shown(page, stored.popup, quote.theme.shape);
      await evidence(page, "condition-matched");
    });

    test(`DC-03 pop-up mode belongs to the section and adds no L7 part to the Studio library ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request);
      const popup = quote.section("notice").public_id;
      expect((await fetchSectionDetail(request, popup)).display_mode).toBe("popup");
      await openStudio(page, popup);
      await page.locator('[data-rail-tab="add"]').click();
      const library = page.locator("[data-part-palette] .studio-parts");
      await expect(library).toBeVisible();
      const choice = library.locator('details[data-part-group]').filter({ has: page.locator('[data-part-id="part-choice"]') });
      if (await choice.getAttribute("open") === null) await choice.locator(":scope > summary").click();
      await expect(choice.locator('button[data-part-id="part-choice"][title="Add Buttons"]')).toBeVisible();

      // Use lane ownership and registered types so the same spec runs with all lanes at integration.
      const { parts, tiles } = await test.step("Read registered components and library tiles", partInventory);
      expect(parts.filter(part => part.lane === "l7").map(part => part.type)).toEqual([]);
      expect(tiles.filter(tile => tile.lane === "l7").map(tile => tile.defaultType)).toEqual([]);
      const otherTypes = new Set(parts.filter(part => part.lane !== "l7").map(part => part.type));
      const allowed = tiles.filter(tile => tile.lane !== "l7" && otherTypes.has(tile.defaultType));
      // The palette mixes native and dynamic parts. Read every group, including collapsed ones.
      const seeds = await library.locator("[data-part-group] [data-part-seed]").evaluateAll(tiles =>
        tiles.map(tile => JSON.parse(tile.getAttribute("data-part-seed")!).type as string));
      await expect(library.locator('[data-part-group] [data-part-id="part-popup"]')).toHaveCount(1);
      await expect(library.locator('[data-part-group] :is([data-part-id="part-popup"],[data-part-id="part-exit-offer"])[data-part-seed]')).toHaveCount(0);
      // Four other Visual presets and two other Checkout modes share those registered types.
      // Table is a registered component offered directly by Add without a legacy library tile.
      const offered = seeds.filter(type => otherTypes.has(type)).sort();
      expect(offered, "Add > Parts — " + JSON.stringify(seeds)).toEqual(
        [...allowed.map(tile => tile.defaultType), "Table", "Visual", "Visual", "Visual", "Visual", "Checkout", "Checkout"].sort(),
      );
      await evidence(page, "section-studio-library");
    });

    test(`CP-01-b copy the screens too remaps pop-up rules and isolates live pop-up text ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { layout: twoPopups, rules: [
        rule({ kind: "manual" }, { where: ["start", "paywall"] }),
        rule({ kind: "leave" }, { id: "exit-terms", popup: "terms", where: ["paywall"], once: true }),
      ] });
      await page.goto(`/admin/leadgen/quotes?search=${encodeURIComponent(quote.slug)}`);
      const row = page.locator(`tr[data-entity-id="${quote.quoteId}"]`);
      await row.locator("[data-kebab-toggle]").click();
      // The list reloads after Duplicate, which drops the response body; keep it as it arrives.
      let duplicated: { public_id: string } | undefined;
      await page.route(`**${LG_API}/quotes/${quote.quoteId}/duplicate`, async route => {
        const response = await route.fetch();
        duplicated = await response.json() as { public_id: string };
        await route.fulfill({ response });
      });
      const [duplicate] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === `${LG_API}/quotes/${quote.quoteId}/duplicate`),
        page.waitForEvent("load"),
        page.getByRole("menuitem", { name: "Duplicate including screens", exact: true }).click(),
      ]);
      expect(duplicate.ok()).toBe(true);
      expect(duplicate.request().postDataJSON().copy_sections).toBe(true);
      expect(duplicated).toBeDefined();
      const { public_id: copyId } = duplicated!;
      expect(copyId).not.toBe(quote.quoteId);
      const [original, copy, originalRules, copyRules] = await Promise.all([
        pageIdsFor(request, quote.quoteId), pageIdsFor(request, copyId),
        rulesFor(request, quote.quoteId), rulesFor(request, copyId),
      ]);
      expect(original.ids).toEqual(quote.pages.map(p => [p.public_id]));
      expect(copy.ids.map(ids => ids.length)).toEqual(original.ids.map(ids => ids.length));
      const copiedIds = copy.ids.flat();
      expect(new Set(copiedIds).size).toBe(quote.pages.length);
      const remap = new Map(original.ids.flat().map((id, index) => [id, copiedIds[index]!]));
      for (const id of copiedIds) expect(remap.has(id)).toBe(false);
      expect(originalRules).toMatchObject(quote.rules);
      expect(copyRules).toHaveLength(originalRules.length);
      for (const r of originalRules) {
        expect(copyRules).toContainEqual(expect.objectContaining({
          popup: remap.get(r.popup), where: r.where.map(id => remap.get(id)), trigger: r.trigger, once: r.once,
        }));
      }

      const notice = quote.section("notice");
      const copyPopup = remap.get(notice.public_id)!;
      const copied = await fetchSectionDetail(request, copyPopup);
      const block = copied.content_json.components.find(node => node.type === "TextBlock")!;
      expect(block.props?.text).toBe(notice.text);
      const edited = `Edited copy of ${notice.text}`;
      block.props = { ...block.props, text: edited };
      await json(await request.patch(`${LG_API}/sections/${copyPopup}`, {
        data: { content_json: copied.content_json },
      }), "edit copied pop-up text");
      const originalSection = await fetchSectionDetail(request, notice.public_id);
      expect(originalSection.content_json.components.find(node => node.type === "TextBlock")?.props?.text).toBe(notice.text);

      const copySlug = `${quote.slug}-copy`;
      await activateQuoteOnSite(request, copyId, quote.siteId, copySlug);
      await visit(page, {
        host: quote.host, slug: copySlug, quoteId: copyId, variantId: copy.variantId,
        pages: copiedIds.map((public_id, index) => ({ public_id, index })),
      });
      await openPopup(page, copyPopup);
      await expect((await shown(page, copyPopup, quote.theme.shape)).getByText(edited, { exact: true })).toBeVisible();
      await evidence(page, "edited-copy");
      await visit(page, quote);
      await openPopup(page, notice.public_id);
      const originalPopup = await shown(page, notice.public_id, quote.theme.shape);
      await expect(originalPopup.getByText(notice.text, { exact: true })).toBeVisible();
      await expect(originalPopup.getByText(edited, { exact: true })).toHaveCount(0);
      await evidence(page, "original-pop-up");
    });

    test(`VA-04 L7 an offer timer reaching zero opens the pop-up (L1 timer proven at I) ${size}`, async ({ page, request }) => {
      const trigger = { kind: "timer_end", timer: "timer:t1" } as const;
      const quote = await seedPopupQuote(request, { layout: paywallPopup, rules: [rule(trigger, { where: ["paywall"] })] });
      await visit(page, quote);
      const remaining = 1000;
      await page.evaluate(({ timer, remaining }) => {
        const runtime = window.__LG_DYN__;
        const original = runtime.vars;
        window.l7SpecTimer = { remaining, reads: [] };
        runtime.vars = ref => {
          if (ref !== timer) return original.call(runtime, ref);
          const state = window.l7SpecTimer;
          state.reads.push(state.remaining);
          return state.remaining;
        };
      }, { timer: trigger.timer, remaining });
      await enterPaywall(page, quote);
      await expect.poll(() => page.evaluate(() => window.l7SpecTimer.reads)).toContain(remaining);
      await closed(page);
      expect(await moments(page)).toEqual([]);
      await page.evaluate(() => { window.l7SpecTimer.remaining = 0; });
      await shown(page, quote.section("notice").public_id, quote.theme.shape);
      expect(await page.evaluate(() => window.l7SpecTimer.reads.at(-1))).toBe(0);
      await evidence(page, "offer-timer-ended");
    });

    test(`OP-06 L7 an answer hook holds auto-advance until close and resumes once (L2 option proven at I) ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { autoAdvance: true });
      await visitWithClock(page, quote);
      const start = quote.section("start");
      const next = quote.section("paywall");
      const popup = quote.section("notice").public_id;
      await page.evaluate(({ action, popup, questionKey, answerValue }) => {
        let opened = false;
        window.l7SpecEntered = [];
        const runtime = window.__LG_DYN__;
        runtime.register("l7spec", {
          answer(key, value) {
            if (!opened && key === questionKey && value === answerValue) {
              opened = true;
              runtime.actions[action]!({ section: popup, via: "answer" });
            }
          },
          screenEnter(index) { window.l7SpecEntered.push(index); },
        });
      }, { action: ACTION_OPEN_POPUP, popup, questionKey: question.key, answerValue: question.match.value });
      await choose(page, quote);
      await shown(page, popup, quote.theme.shape);
      await page.clock.runFor(1000);
      await shown(page, popup, quote.theme.shape);
      await onScreen(page, start.public_id);
      expect(await page.evaluate(() => window.__LG_ENGINE__.getState().section_index)).toBe(start.index);
      await evidence(page, "auto-advance-held");
      // Closing restores the held navigation at the end of the exit animation.
      await page.locator(openHost).locator("[data-lg-dyn-popup-x]").click();
      await page.clock.runFor(1000);
      await closed(page);
      await onScreen(page, next.public_id);
      const { entered, back } = await page.evaluate(() => ({
        entered: window.l7SpecEntered, back: window.__LG_ENGINE__.getState().back_stack,
      }));
      expect(entered.filter(i => i === next.index || i === quote.section("finish").index)).toEqual([next.index]);
      expect(back).toEqual([start.index]);
    });

    test(`OP-16 L7 a link opens the named pop-up and each close action emits one moment ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { layout: twoPopups, rules: [
        rule({ kind: "manual" }), rule({ kind: "manual" }, { id: "terms-link", popup: "terms" }),
      ] });
      const notice = quote.section("notice").public_id;
      const terms = quote.section("terms").public_id;
      await visit(page, quote);
      await closed(page);
      await page.getByRole("button", { name: "Offer terms", exact: true }).click();
      await shown(page, terms, quote.theme.shape);
      await expect(page.locator(`${sectionSelector(notice)}:visible`)).toHaveCount(0);
      await evidence(page, "linked-terms");
      await dismiss(page);
      await expect(page.locator(`${sectionSelector(terms)}:visible`)).toHaveCount(0);
      const firstCycle = [{ name: "popup_shown", popup: terms }, { name: "popup_closed", popup: terms }];
      expect(await moments(page)).toEqual(firstCycle);
      await page.getByRole("button", { name: "Exit discount", exact: true }).click();
      await shown(page, notice, quote.theme.shape);
      await expect(page.locator(`${sectionSelector(terms)}:visible`)).toHaveCount(0);
      await page.evaluate(action => window.__LG_DYN__.actions[action]!({}), ACTION_CLOSE_POPUP);
      await closed(page);
      await expect(page.locator(`${sectionSelector(notice)}:visible`)).toHaveCount(0);
      expect(await moments(page)).toEqual([...firstCycle, { name: "popup_shown", popup: notice }, { name: "popup_closed", popup: notice }]);
    });

    test(`CO-09 L7 the exit-discount sheet Continue converts, closes and advances past the paywall ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, {
        layout: [{ screen: "start" }, { screen: "paywall", popup: "notice" }],
        rules: [leavePaywall], theme: { shape: "sheet" },
      });
      const popup = quote.section("notice").public_id;
      await visit(page, quote);
      await enterPaywall(page, quote);
      await frameBack(page).click();
      const sheet = await shown(page, popup, quote.theme.shape);
      await evidence(page, "exit-discount-sheet");
      await sheet.getByRole("button", { name: "Continue", exact: true }).click();
      await closed(page);
      expect((await moments(page)).filter(event => event.name === "popup_converted")).toEqual([
        { name: "popup_converted", popup },
      ]);
      await completed(page, "PAGE CO-09 — Continue must advance past the paywall (l7/client/popup.ts:573)");
    });

    test(`DR-01 L7 the pop-up takes the theme corner and keeps its button design override ${size}`, async ({ page, request }) => {
      const buttonOverrides = { text: "accent", background: "success" } as const;
      const quote = await seedPopupQuote(request, { theme: { shape: "card", corner: "large" }, buttonOverrides });
      function rgb(role: keyof typeof quote.roles) {
        const channels = quote.roles[role].slice(1).match(/../g)!.map(pair => parseInt(pair, 16));
        return `rgb(${channels.join(", ")})`;
      }
      const popup = quote.section("notice").public_id;
      for (const theme of [quote.theme, { ...quote.theme, corner: "none" } as const]) {
        if (theme.corner !== quote.theme.corner) {
          await json(await request.patch(`${LG_API}/themes/${quote.themeId}`, { data: { dyn: { popups: theme } } }), "change theme corner");
        }
        await visit(page, quote);
        await openPopup(page, popup);
        await checkAppearance(page, popup, theme);
        const button = page.locator(openHost).getByRole("button", { name: "Continue", exact: true });
        await expect(button).toHaveCSS("color", rgb(buttonOverrides.text));
        await expect(button).toHaveCSS("background-color", rgb(buttonOverrides.background));
        await evidence(page, `button-override-${theme.corner}`);
        await dismiss(page);
      }
    });

    test(`DR-05 L7 the entry attempt completes its auction after an answer pop-up ${size}`, async ({ page, request }) => {
      const quote = await seedPopupQuote(request, { rules: [rule(afterAnswer)], auction: true });
      const attemptId = await visit(page, quote);
      await choose(page, quote);
      await shown(page, quote.section("notice").public_id, quote.theme.shape);
      await dismiss(page);
      await continueScreen(page, quote.section("start").public_id);
      await onScreen(page, quote.section("paywall").public_id);
      await continueScreen(page, quote.section("paywall").public_id);
      const last = quote.section("finish").public_id;
      await onScreen(page, last);
      const [auction] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/lg/auction"),
        continueScreen(page, last),
      ]);
      expect(auction.ok(), `POST /lg/auction returned ${auction.status()}`).toBe(true);
      const body = auction.request().postDataJSON();
      expect(body.funnel_attempt_id).toBe(attemptId);
      expect(body.funnel_variant_id).toBe(quote.variantId);
      expect(body.answers[question.field]?.value).toBe(question.match.value);
      expect((await auction.json()).auction_result_id).toEqual(expect.stringMatching(/\S/));
      await completed(page);
      await evidence(page, "auction-complete");
    });
  });
}
