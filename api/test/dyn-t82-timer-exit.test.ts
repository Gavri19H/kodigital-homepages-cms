import { exitControl, panelTrace, timerActions } from "./helpers/shop-panel";
// T82. Each operator and visitor uses the real routes over the same in-memory store.
// Price checks are independent of button order so a layout failure can't mask either action.
import type { Locator, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  EARLY, EDITOR, EXIT, FOUR_PLAN, WIDTHS, closeBrowser, emailQuestion, go, hasBrowser,
  list, plansOnly, startShop, text, type Obj, type Operator, type Shop, type Visit,
} from "./helpers/dyn-t74-shop";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function setup(shop: Shop, name: "North" | "South", exit = false) {
  const q = await shop.quote(name);
  const spares = Array.from({ length: 8 }, (_, i) => list("new_" + (10 + i), "Spare " + (i + 1), 1999, "early"));
  const lists = name === "South" ? [...spares, EARLY] : exit ? [EARLY, EXIT] : [EARLY];
  const offer = await shop.offer(name === "North" ? "Club" : "Lake", [FOUR_PLAN], lists);
  expect(offer.price_lists.map((row: Obj) => row.name)).toEqual(lists.map(row => row.name));
  const email = await shop.screen("Email", [text("intro", "Email"), emailQuestion, go("next")]);
  const pay = await shop.screen("Pay", [text("details", "Pay"), go("forward")]);
  const thanks = await shop.screen("Thanks", [text("end", "Thanks"), go("finish")]);
  await shop.lay(q, email, [pay, thanks]);
  await shop.timers(q, [{ id: "t1", label: "Sale", start: pay.ref, seconds: 600 }]);
  const components = [text("details", "Pay"), { type: "Timer", question_id: "sale", props: { timer_id: "t1" } },
    { type: "Checkout", question_id: "buy", props: { source: { offer: offer.id }, mode: "buy", show: plansOnly,
      plans_look: "cards", price_shown: "total", timed_list: { list: shop.listKey(offer, "Early"), timer: "t1" } } }, go("forward")];
  await shop.send("PATCH", "/sections/" + pay.id, { content_json: { components } });
  return { q, pay, offer };
}
type Saved = Awaited<ReturnType<typeof setup>>;

const offers = EDITOR + "/admin/leadgen/dyn/l8/offers";
async function selected(page: Page, offer: Obj, tab: "Prices" | "Plans") {
  await page.waitForURL(url => url.pathname === new URL(offers + "/" + offer.id).pathname);
  await page.waitForLoadState("networkidle");
  expect(await page.locator('#l8-offer input[name="offer_name"]').inputValue()).toBe(offer.name);
  const tabs = page.locator('[data-insp-tab-btn][aria-selected="true"]:visible');
  await tabs.first().waitFor();
  await expect.poll(() => tabs.allTextContents(), { timeout: 3000 }).toContain(tab);
  await page.locator('[data-insp-tab="' + tab + '"]:visible').first().waitFor();
}

async function follow(editor: Operator, saved: Saved) {
  await editor.open(saved.pay.ref, saved.q.ref);
  await editor.layer(/Timer/);
  await editor.tab("Content");
  await editor.unfold(/^\s*After\s*$/);
  const links = timerActions(editor.page);
  const link = links.getByRole("link", { name: saved.offer.name + " · Early", exact: true });
  const [page] = await Promise.all([editor.page.context().waitForEvent("page"), link.click()])
    .catch(async error => { await panelTrace(editor.page); throw error; });
  try {
    await selected(page, saved.offer, "Prices");
    // Read the live input value and hit-test it. No focus, click or scrolling in the new tab.
    const names = page.getByLabel("List name", { exact: true }).filter({ visible: true });
    await expect.poll(() => names.evaluateAll(fields => fields.filter(field => field.value === "Early").map(field => {
      const box = field.getBoundingClientRect();
      const x = box.x + Math.min(24, box.width / 2), y = box.y + box.height / 2;
      return box.top >= 0 && box.bottom <= globalThis.innerHeight && field.checkVisibility({ opacityProperty: true }) &&
        globalThis.document.elementFromPoint(x, y) === field ? "in view" : { x, y };
    })), { timeout: 3000 }).toEqual(["in view"]);
  } finally { await page.close(); }
}

type Order = "normal" | "reversed" | "alone";
async function makeWait(shop: Shop, width: number, order: Order) {
  const saved = await setup(shop, "North", true);
  const { q, pay, offer } = saved;
  const claim = go("claim", "Claim", { do: "price_list", list: shop.listKey(offer, "Exit"), close_popup: true });
  const decline = go("decline", "No thanks", { do: "popup_close" });
  const stay = text("stay", "Stay");
  const components = order === "alone" ? [claim, stay] : [stay, claim, decline];
  const popup = await shop.screen("Wait", components, { display_mode: "popup" });
  await shop.popupRules(q, [{ id: "exit", popup: popup.ref, shape: "sheet", trigger: { kind: "leave" }, where: [pay.ref], once: true }]);
  if (order !== "alone") {
    const op = await shop.editor(width, { height: 900 });
    await op.open(popup.ref, q.ref);
    await op.layer(/Exit offer/);
    const declineAs = await exitControl(op.page, "style/decline-as");
    await declineAs.locator('[data-insp-option="Text link"]:visible').click();
    expect(await op.save(), "Saving the text link").toBe(200);
    await op.page.context().close();
    if (order === "reversed") {
      const [line, first, second] = shop.stored(popup);
      await shop.send("PATCH", "/sections/" + popup.id, { content_json: { components: [line, second, first] } });
    }
  }
  const expected = order === "reversed" ? [stay, decline, claim] : components;
  expect(shop.stored(popup)).toMatchObject(expected.map(({ question_id, props }) => ({ question_id, props })));
  shop.live(q);
  return { shop, q, popup, width };
}
type Wait = Awaited<ReturnType<typeof makeWait>>;

async function above(first: Locator, second: Locator) {
  const a = await first.boundingBox(), b = await second.boundingBox();
  if (!a || !b) throw new Error("Missing a visible part of Wait");
  expect(a.y + a.height, JSON.stringify({ a, b })).toBeLessThanOrEqual(b.y + 1);
}

async function inStudio({ shop, q, popup, width }: Wait, play: boolean) {
  const editor = await shop.editor(width, { height: 900, runtime: true });
  const p = editor.page;
  try {
    if (play) {
      await p.goto(EDITOR + "/admin/leadgen/developer?section=" + popup.ref + "&quote_id=" + q.ref);
      await editor.settle();
    } else await editor.open(popup.ref, q.ref);
    const picker = p.locator("[data-preview-in]");
    await picker.locator('option[value="' + q.funnel + '"]').waitFor({ state: "attached" });
    if (await picker.inputValue() !== q.funnel) await picker.selectOption(q.funnel, { force: true });
    if (play) {
      const device = width === 390 ? "mobile" : "desktop";
      await p.locator('[data-canvas-switch="' + device + '"]').first().evaluate(el => el.click());
      await p.locator("[data-play-screen]").click();
    } else {
      await p.locator("[data-preview-show]:visible").first().click();
      await p.locator('[data-overlay-show="both"]').click();
    }
    const frames = play ? [p.frameLocator(".studio-play-surface iframe").first().frameLocator("iframe[srcdoc]").first()]
      : ["phone", "desktop"].map(kind => p.frameLocator('[data-overlay-page="' + kind + '"] iframe'));
    for (const frame of frames) {
      const wait = frame.locator('[role="dialog"]:visible').filter({ hasText: "Stay" });
      await settled(wait);
      await above(wait.getByRole("button", { name: "Claim", exact: true }), wait.getByRole("button", { name: "No thanks", exact: true }));
    }
  } finally { await p.context().close(); }
}

async function settled(sheet: Locator) {
  await sheet.waitFor();
  await sheet.evaluate(async el => {
    const motion = el.getAnimations({ subtree: true }).filter((a: Obj) => a.effect?.getTiming().iterations !== Infinity);
    await Promise.allSettled(motion.map((a: Obj) => a.finished));
  });
}

const dialog = (p: Page) => p.locator('[role="dialog"]:visible');
const button = (p: Page, name: string) => dialog(p).getByRole("button", { name, exact: true });
async function price(p: Page, amount: string) {
  await p.locator('[data-question-id="details"]:visible').waitFor();
  const plan = p.locator("[data-l9-plan]:visible").filter({ hasText: "Four" });
  const current = plan.locator("[data-l9-price]:visible");
  await expect.poll(() => current.allInnerTexts(), { timeout: 10_000 }).toEqual([amount]);
}
async function open(v: Visit, edge: boolean) {
  const p = v.page;
  expect(await p.evaluate(() => globalThis.matchMedia("(hover: hover) and (pointer: fine)").matches)).toBe(true);
  await v.typeInto("q_email", v.email);
  await v.press("Continue");
  await price(p, "$19.99");
  if (edge) {
    await p.mouse.move(640, 350);
    await p.mouse.move(640, 2, { steps: 10 });
    await p.mouse.move(640, -10);
  } else await v.press("Back");
  await dialog(p).getByText("Stay", { exact: true }).waitFor();
  await settled(dialog(p));
  expect(await dialog(p).count()).toBe(1);
  const panel = await dialog(p).locator(":scope > [data-lg-section]").boundingBox();
  expect(panel!.y).toBeGreaterThan(0);
  expect(panel!.y + panel!.height).toBeCloseTo(900, 0);
}
async function checkPair(p: Page, reversed = false) {
  const claim = button(p, "Claim"), no = button(p, "No thanks");
  expect(await claim.count()).toBe(1);
  expect(await no.count()).toBe(1);
  expect(await no.evaluate(el => [el, ...el.querySelectorAll("*")].some(node =>
    globalThis.getComputedStyle(node).textDecorationLine.includes("underline")))).toBe(true);
  if (reversed) await above(no, claim);
  else await above(claim, no);
}
async function visit({ shop, q, popup, width }: Wait, check: (page: Page) => Promise<void>, edge = false) {
  const before = JSON.stringify(shop.stored(popup));
  const v = await shop.visitor(q, width);
  try {
    await open(v, edge);
    await check(v.page);
    expect(shop.side.charges).toEqual([]);
    expect(JSON.stringify(shop.stored(popup))).toBe(before);
  } finally { await v.close(); }
}

// The single-button and reversed copies are saved independently, before either goes live.
async function copy(width: number, order: "alone" | "reversed", check: (page: Page) => Promise<void>) {
  const shop = await startShop();
  try { await visit(await makeWait(shop, width, order), check); }
  finally { await shop.close(); }
}

afterAll(closeBrowser);
for (const width of WIDTHS) {
  describe.runIf(hasBrowser)("T82.1 at " + width, () => {
    let shop: Shop, editor: Operator, north: Saved, south: Saved;
    beforeAll(async () => {
      shop = await startShop();
      north = await setup(shop, "North");
      south = await setup(shop, "South");
      editor = await shop.editor(width, { height: 900, regular: true });
    }, 30_000);
    afterAll(async () => { await editor?.page.context().close(); await shop?.close(); }, 15_000);
    it("1. Club · Early opens Prices at Early", async () => follow(editor, north), 30_000);
    it("2. Lake · Early reaches the ninth list after a two-second document delay", async () => {
      shop.slow.path = new RegExp("^/admin/leadgen/dyn/l8/offers/" + south.offer.id + "$");
      shop.slow.ms = 2000;
      try {
        await follow(editor, south);
        expect(shop.slow.answered).toHaveLength(1);
      } finally { shop.slow.path = undefined; }
    }, 30_000);
    it("3. Product offers opens Club on Plans", async () => {
      const p = editor.page;
      await p.goto(offers);
      await p.getByRole("link", { name: "Club", exact: true }).click();
      await selected(p, north.offer, "Plans");
      await p.locator('input[name="product_name"]:visible').first().waitFor();
    }, 20_000);
  });

  describe.runIf(hasBrowser)("T82.2 at " + width, () => {
    let shop: Shop, wait: Wait;
    beforeAll(async () => {
      shop = await startShop();
      wait = await makeWait(shop, width, "normal");
    }, 40_000);
    afterAll(async () => { await shop?.close(); }, 15_000);
    it("1. Preview Both puts Claim above No thanks twice", () => inStudio(wait, false), 40_000);
    it("2. Back shows one sheet in saved order", () => visit(wait, p => checkPair(p)), 40_000);
    if (width === 1280) it("3. Leaving through the top shows the same sheet", () =>
      visit(wait, p => checkPair(p), true), 40_000);
    for (const [row, label, amount] of [[4, "No thanks", "$19.99"], [5, "Claim", "$12.49"]] as const) {
      it(row + ". " + label + " closes Wait on Pay at " + amount, () => visit(wait, async p => {
        await button(p, label).click();
        await dialog(p).waitFor({ state: "hidden" });
        await price(p, amount);
      }), 40_000);
    }
    it("7. Play puts Claim above No thanks", () => inStudio(wait, true), 40_000);
    it("9. The canvas keeps the saved order", async () => {
      const editor = await shop.editor(width, { height: 900 });
      try {
        await editor.open(wait.popup.ref, wait.q.ref);
        const canvas = editor.page.frameLocator("#lg-studio-canvas-frame");
        const card = canvas.locator('#lg-funnel-root [data-lg-section-id="' + wait.popup.ref + '"] .lg-question-card');
        await settled(card);
        const claim = canvas.getByRole("button", { name: "Claim", exact: true });
        const no = canvas.getByRole("button", { name: "No thanks", exact: true });
        expect(await claim.count()).toBe(1);
        expect(await no.count()).toBe(1);
        await above(card.getByRole("button", { name: "Claim", exact: true }), card.getByRole("button", { name: "No thanks", exact: true }));
      } finally { await editor.page.context().close(); }
    }, 40_000);
  });
  it.runIf(hasBrowser)("T82.2 at " + width + " > 8. A single Claim saved before Stay still appears below it", () =>
    copy(width, "alone", async p => {
      const claim = button(p, "Claim");
      expect(await claim.count()).toBe(1);
      expect(await button(p, "No thanks").count()).toBe(0);
      await above(dialog(p).getByText("Stay", { exact: true }), claim);
      expect((await dialog(p).innerText()).trim()).toMatch(/^Stay\s*Claim\s*✕?$/);
    }), 30_000);
}
for (const width of WIDTHS) {
  it.runIf(hasBrowser)("T82.2 at " + width + " > 6. Back respects the reversed buttons and actions", () =>
    copy(width, "reversed", p => checkPair(p, true)), 40_000);
}
