// T45. The only copy of the review text used here is the committed CMS sample.
// Visits, including those after an editor save, start at the marked Welcome link.
import { readFileSync } from "node:fs";
import type { Locator, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isCardScript, plan, startRig, type Obj, type Rig } from "./helpers/dyn-t30-rig";
import { saveSection } from "./helpers/dyn-look-section-save";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

const closed = "Read more reviews (2+)", opened = "Show less";
const above = "In a box above the form", below = "Under the Pay button";
const load = "Load the payment form only when this screen opens";
const messages = "Messages show", spinner = "Spinner in the button";
const payName = "Pay $24.99", cardName = "Test card", retry = "Try again";
const timeout = 30_000;

function sample() {
  const rows: Obj[] = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
  const parts: Obj[] = JSON.parse(rows.find(r => r.id === 82)!.content_json).components;
  const at = parts.findIndex(p => p.props?.text === "Customer reviews");
  const copy = parts.slice(at, at + 5), fold = copy[4]!;
  const groups: Obj[] = [...copy.slice(1, 4), ...fold.children.slice(1)];
  return { copy, fold, groups, texts: groups.map(g => g.children[3].props.text as string) };
}
const { copy, fold, groups, texts } = sample();
const names = ["SM", "JK", "DR", "MT", "AP"];
let rig: Rig, quote: Awaited<ReturnType<Rig["quote"]>>, section: string;
const checkout = "shop_checkout";

beforeAll(async () => {
  expect(copy.map(p => p.type)).toEqual(["TextBlock", "Stack", "Stack", "Stack", "Stack"]);
  expect(fold.props.dyn.show_as.mode).toBe("collapsible");
  expect(fold.children[0].props.text).toBe(closed);
  expect(groups.map(g => g.children[0].props.text)).toEqual(names);
  expect(texts.map(t => t.length)).toEqual([162, 178, 135, 167, 175]);
  for (const g of groups) {
    expect(g.children[1].props.text).toBe("Verified Buyer");
    expect(g.children[2].props.stars).toBe(5);
    expect(g.children[3].props.dyn.clamp).toEqual({ max: 160, unit: "characters", more: "more", less: "less" });
  }
  const four = plan(4, "Four weeks", 4, 2499);
  rig = await startRig([four]);
  const offer = await rig.offer("Walk", "stripe", [rig.product(four, "new_1")], { mode: "test" }, { identity: "email" });
  const screen = (name: string, parts: Obj[] = []) => rig.screen(name, [
    rig.words("t_" + name.toLowerCase(), "This is " + name), ...parts, rig.go("b_" + name.toLowerCase(), "Continue"),
  ]);
  const welcome = await screen("Welcome");
  const email = await screen("Email", [{ type: "EmailInputQuestion", question_id: "shop_email", question_key: "email",
    internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }]);
  const pay = await screen("Pay", [{ type: "Checkout", question_id: checkout, props: {
    source: { offer: offer.id }, mode: "buy", show: { plans: true, summary: true, payment: true, guarantee: false },
    plans_look: "theme", price_shown: "total", picked_first: offer.products[0].key, pay_look: { load_on_open: true },
  } }, ...copy]);
  section = pay.public_id;
  quote = await rig.quote("walk", welcome, [email, pay, await screen("Thanks")]);
  await markNewerEngine(rig.db, quote.funnel);
}, 60_000);
afterAll(async () => { await rig?.stop(); }, timeout);

// Select the actual layer. Like the other narrow editor runs, only Layers itself
// may be behind a tab. All settings and Save use the visible controls.
async function panel(page: Page, part = checkout) {
  const entry = part === checkout ? "part-checkout" : "part-foldout";
  const there = page.locator(`[data-insp-entry="${entry}"]:visible`).first();
  const row = page.locator(`[data-outline-qid="${part}"] [data-outline-row]`).first();
  await row.waitFor({ state: "attached" });
  for (let i = 0; i < 20 && !await there.count(); i++) {
    await row.evaluate((el: Obj) => el.click());
    const view = page.locator(`[data-outline-view="${entry}"]`).first();
    if (await view.count()) await view.evaluate((el: Obj) => el.click());
    await page.waitForTimeout(120);
  }
  await there.waitFor();
  // The checkout's offer list is filled asynchronously after layer selection.
  if (part === checkout) {
    await page.waitForFunction(() => (globalThis as Obj).document.querySelector("[data-preview-in]")?.value);
    await page.waitForTimeout(1200);
  }
  return there;
}

async function control(root: Locator, label: string, tab: string) {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const named = root.locator(`[data-insp-control$="/${slug}"]`);
  // A widget may expose several labelled fields under a single control.
  const labelled = root.getByText(label, { exact: true }).locator(
    "xpath=ancestor-or-self::*[.//input or .//textarea or .//select or .//*[@role='switch']][1]");
  const tabs = tab === "After" ? ["Content", "After", "Action"] : [tab];
  for (const name of tabs) {
    const tabButton = root.locator(`[data-insp-tab-btn="${name}"]:visible`).first();
    if (await tabButton.count()) await tabButton.click();
    else if (name === "After") {
      const after = root.getByRole("button", { name, exact: true }).or(root.getByRole("tab", { name, exact: true }));
      if (await after.count()) await after.first().click();
    }
    const box = (await named.count() ? named : labelled).first();
    if (!await box.count()) continue;
    for (let i = 0; i < 5 && !await box.isVisible(); i++) {
      const more = box.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
      if (!await more.count()) break;
      await more.click();
    }
    if (await box.isVisible()) return box;
  }
  throw new Error(`Cannot find ${label} in ${tab}. Visible inspector: ${await root.innerText()}`);
}

async function choice(root: Locator, label: string, tab: string, set?: string) {
  const field = await control(root, label, tab);
  const select = field.locator("select:visible").first();
  if (await select.count()) {
    // T238 shortens the responsive list. Joined buttons keep their original option IDs.
    const captions: Record<string, string> = { [above]: "Above the form", [below]: "Below Pay", [spinner]: "Button spinner" };
    if (set) await select.selectOption({ label: captions[set] ?? set });
    const shown = (await select.locator("option:checked").textContent())?.trim();
    return Object.keys(captions).find(key => captions[key] === shown) ?? shown;
  }
  if (set) await field.locator(`[data-insp-option="${set}"]:visible`).click();
  const picked = field.locator('[data-insp-option][aria-pressed="true"]:visible');
  return await picked.count() ? picked.getAttribute("data-insp-option") : null;
}

async function toggle(root: Locator, label: string, set?: boolean) {
  const field = await control(root, label, "After");
  const input = field.locator('input[type="checkbox"], [role="switch"]').last();
  if (!await input.count()) {
    const options = field.locator("[data-insp-option]:visible");
    const picked = () => options.and(field.locator('[aria-pressed="true"]')).innerText();
    if (set !== undefined) await options.filter({ hasText: set ? /^(Yes|On)$/i : /^(No|Off)$/i }).click();
    const value = (await picked()).trim();
    expect(value).toMatch(/^(Yes|No|On|Off)$/i);
    return /^(Yes|On)$/i.test(value);
  }
  const checked = async () => input.evaluate((el: Obj) => Boolean(el.checked ?? (el.getAttribute("aria-checked") === "true")));
  if (set !== undefined && await checked() !== set) {
    const wrapper = input.locator("xpath=ancestor::label[1]");
    if (await wrapper.isVisible()) await wrapper.click();
    else if (await input.isVisible()) await input.click();
    else await field.locator("label:visible").first().click();
  }
  return checked();
}

async function editor(width: number, work: (page: Page) => Promise<void>) {
  const { page, context } = await rig.visitor(width, false);
  try {
    await page.goto(`${rig.editor}/admin/leadgen/sections/${section}/edit?quote_id=${quote.id}`);
    await work(page);
  } finally { await context.close(); }
}

async function configureFold(width: number) {
  await editor(width, async page => {
    const root = await panel(page, fold.question_id);
    expect(await toggle(root, "First item starts open")).toBe(false);
    const title = (await control(root, "Title while open", "After")).locator("input:visible,textarea:visible").first();
    if (await title.inputValue() !== opened) {
      await title.fill(opened);
      await title.press("Tab");
      await saveSection(page);
    }
    const saved = await rig.api("GET", "/sections/" + section);
    const parts: Obj[] = saved.content_json.components;
    const actual = parts.find(p => p.question_id === fold.question_id)!;
    expect(actual.children.map((p: Obj) => p.question_id)).toEqual(fold.children.map((p: Obj) => p.question_id));
    expect(JSON.stringify(actual.props)).toContain(opened);
  });
}

async function configurePay(width: number, placement: string, deferred: boolean) {
  let previous: string | null | undefined, selected: string | null | undefined, reopened: string | null | undefined;
  await editor(width, async page => {
    const root = await panel(page);
    let changed = false;
    if (await choice(root, "While paying", "Animation") !== spinner) {
      expect(await choice(root, "While paying", "Animation", spinner)).toBe(spinner);
      changed = true;
    }
    if (await toggle(root, load) !== deferred) {
      expect(await toggle(root, load, deferred)).toBe(deferred);
      changed = true;
    }
    previous = selected = await choice(root, messages, "Style");
    if (selected !== placement) {
      selected = await choice(root, messages, "Style", placement);
      changed = true;
    }
    if (changed) await saveSection(page);
    await page.reload();
    const back = await panel(page);
    reopened = await choice(back, messages, "Style");
    expect(await toggle(back, load)).toBe(deferred);
    expect(await choice(back, "While paying", "Animation")).toBe(spinner);
  });
  return { previous, selected, reopened };
}

const visible = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
let sequence = 0;
async function visit(width: number, work: (v: Visit) => Promise<void>, deferred?: boolean) {
  const scripts: string[] = [], confirmations: Obj[] = [], payment: string[] = [], reads: string[] = [];
  const initialCharges = rig.side.charges.length, initialOrders = rig.side.purchases().length;
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const { page, context, errors } = await rig.visitor(width, false, {
    hasTouch: true,
    async confirm(secret) {
      const intent = rig.side.browser("read", secret, false).paymentIntent;
      confirmations.push({ amount: intent?.amount, currency: intent?.currency });
      await hold;
      return { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." } };
    },
  });
  let phase = "Welcome";
  // Listen before even Welcome is requested. An Email request may precede
  // the new document, the input and the first paint of that screen.
  page.on("request", request => {
    const url = new URL(request.url());
    if (isCardScript(url)) scripts.push(phase);
    if (phase === "reviews" && ["fetch", "xhr", "document"].includes(request.resourceType())) {
      if (request.method() === "GET" || request.method() === "POST" && /review|section|fold|expand/i.test(url.pathname)) {
        reads.push(request.method() + " " + url.pathname);
      }
    }
    if (phase === "Pay" && url.pathname.includes("/pay/")) {
      payment.push(url.pathname + url.search + " " + JSON.stringify(request.headers()) + " " + (request.postData() ?? ""));
    }
  });
  try {
    await page.goto(await quote.test());
    await visible(page, "This is Welcome").waitFor();
    const next = button(page, "Continue");
    await next.waitFor();
    phase = "Email";
    await next.tap();
    await visible(page, "This is Email").waitFor();
    const input = page.locator("input:visible").first();
    await input.fill(`walk${++sequence}@example.com`);
    await input.press("Tab");
    if (deferred !== undefined) {
      if (!deferred) await expect.poll(() => scripts.length, { timeout: 3000 }).toBeGreaterThan(0);
      await page.waitForTimeout(500);
      expect(await visible(page, cardName).count()).toBe(0);
      expect(await page.locator(".lg-dyn-pay-card:visible").count()).toBe(0);
      expect(scripts[0], "first software request through Email").toBe(deferred ? undefined : "Welcome");
    }
    phase = "Pay";
    await next.tap();
    await visible(page, "This is Pay").waitFor();
    if (deferred !== undefined) {
      await visible(page, cardName).waitFor();
      expect(scripts[0], "software requests " + JSON.stringify(scripts)).toBe(deferred ? "Pay" : "Welcome");
    }
    await work({ page, confirmations, release, payment,
      charges: () => rig.side.charges.slice(initialCharges), orders: () => rig.side.purchases().slice(initialOrders),
      reviews: () => { phase = "reviews"; return reads; } });
  } catch (error) {
    const body = await page.locator("body").innerText({ timeout: 1000 }).catch(() => "");
    console.error({ width, phase, errors, scripts, confirmations, body: body.slice(0, 1600) });
    throw error;
  } finally {
    release();
    await context.close();
  }
}
interface Visit {
  page: Page;
  confirmations: Obj[];
  release(): void;
  payment: string[];
  charges(): unknown[];
  orders(): Obj[];
  reviews(): string[];
}

// Read the actual lines, including the spaces and punctuation. A new line
// inserted by a block-level More/Less cannot pass as inline text.
async function readReviews(page: Page, open: boolean, expanded = "", onlyOrder = false) {
  const raw = await page.locator("body").innerText();
  const list = raw.slice(raw.indexOf("Customer reviews")).split("Continue")[0]!;
  const title = open ? opened : closed;
  const initials = open ? names : names.slice(0, 3);
  const order = ["SM", "JK", "DR", title, ...(open ? ["MT", "AP"] : [])];
  expect(list.match(/\b(?:SM|JK|DR|MT|AP)\b|Read more reviews \(2\+\)|Show less/g)).toEqual(order);
  let bottom = -Infinity;
  for (const label of order) {
    const marker = visible(page, label);
    expect(await marker.count(), label).toBe(1);
    const rect = (await marker.boundingBox())!;
    expect(rect.y, label).toBeGreaterThanOrEqual(bottom - 1);
    bottom = rect.y + rect.height;
  }
  expect(await visible(page, open ? closed : opened).count()).toBe(0);
  expect(list.match(/Verified Buyer/g)).toHaveLength(initials.length);
  for (const [index, name] of names.entries()) {
    const text = texts[index]!;
    const start = text.slice(0, 40);
    if (index >= initials.length) {
      expect(list).not.toContain(start);
      continue;
    }
    if (onlyOrder) continue;
    const from = list.indexOf(name);
    const to = list.indexOf(index === 2 ? title : initials[index + 1] ?? "\u0000", from + name.length);
    const segment = list.slice(from, to < 0 ? undefined : to);
    expect(segment).toContain(start);
    const actual = segment.slice(segment.indexOf(start)).trim().replace(/[ \t\u00a0]+/g, " ");
    const expected = text.length <= 160 ? text : name === expanded ? text + " less" : text.slice(0, 160) + "... more";
    // The 160th character of AP is a space. A renderer may trim that trailing blank.
    expect(actual, name).toBe(name === "AP" && !actual.includes(" ...") ? expected.replace(" ...", "...") : expected);
  }
}

async function settled(page: Page) {
  await page.evaluate(async () => {
    const w = globalThis as Obj;
    const frame = () => new Promise<void>(done => w.requestAnimationFrame(() => done()));
    await frame(); await frame();
    const animations = w.document.getAnimations().filter((a: Obj) => Number.isFinite(a.effect?.getComputedTiming().endTime));
    await Promise.race([Promise.allSettled(animations.map((a: Obj) => a.finished)), new Promise(done => setTimeout(done, 1600))]);
    await frame();
    const stillMoving = w.document.getAnimations().some((a: Obj) => a.playState === "running"
      && Number.isFinite(a.effect?.getComputedTiming().endTime) && /Read more reviews|Show less/.test(a.effect?.target?.parentElement?.innerText));
    if (stillMoving) throw new Error("Reviews still moving");
  });
}

async function reviews(v: Visit, row: number) {
  const { page } = v;
  await visible(page, "Customer reviews").waitFor();
  await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
  await settled(page);
  const reads = v.reviews();
  const more = page.getByText(/^(?:\.\.\.\s*)?more$/).filter({ visible: true });
  if (row === 3 || row === 4) {
    await more.first().tap();
    await visible(page, "less").first().waitFor();
    if (row === 4) await visible(page, "less").first().tap();
  }
  if (row >= 5) {
    await visible(page, closed).tap();
    await visible(page, opened).waitFor();
    expect(await visible(page, closed).count()).toBe(0);
    if (row !== 8) await settled(page);
    if (row === 6 || row === 7) {
      await visible(page, "MT").waitFor();
      await more.nth(2).tap();
      await visible(page, "less").first().waitFor();
    }
    if (row >= 7) {
      if (row === 8) {
        // Do not let actionability waiting turn the quick second tap into
        // a tap after the opening transition.
        const target = (await visible(page, opened).boundingBox())!;
        await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
      } else await visible(page, opened).tap();
      await visible(page, closed).waitFor();
    }
  }
  await settled(page);
  await readReviews(page, row === 5 || row === 6, row === 3 ? "SM" : row === 6 ? "MT" : "", row === 1 || row >= 7);
  expect(reads, "network reads during review taps").toEqual([]);
}

async function position(page: Page, box: boolean) {
  const body = await page.locator("body").innerText();
  expect(body).toContain("This is Pay");
  expect(body).not.toContain("This is Thanks");
  expect(body).not.toContain(payName);
  expect(await page.locator(".lg-dyn-pay-submit:visible").filter({ hasNotText: retry }).count()).toBe(0);
  expect(body.match(/\bdeclined\b/gi), body).toHaveLength(1);
  expect(body.match(/\bTry again\b/g)).toHaveLength(1);
  const again = button(page, retry);
  expect(await again.count()).toBe(1);
  const layout = await again.evaluate((action: Obj) => {
    const doc = action.ownerDocument, win = doc.defaultView;
    const shown = (e: Obj) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getClientRects().length;
    const form = [...doc.querySelectorAll(".lg-dyn-pay-form")].find(shown);
    const card = [...doc.querySelectorAll(".lg-dyn-pay-card")].find(shown);
    if (!form || !card) throw new Error("No visible payment form and card after refusal");
    const rect = (e: Obj) => e.getBoundingClientRect();
    const declined = (e: Obj) => shown(e) && /\bdeclined\b/i.test(e.innerText);
    const message = [...doc.body.querySelectorAll("*")].find(e => declined(e) && ![...e.children].some(declined));
    if (!message) throw new Error("No visible decline");
    let group = action.parentElement;
    while (group && !group.contains(message)) group = group.parentElement;
    let bordered = false;
    for (let el = group; el && !el.contains(card); el = el.parentElement) {
      const css = win.getComputedStyle(el);
      if (["Top", "Bottom", "Left", "Right"].every(s => parseFloat(css["border" + s + "Width"]) > 0
          && !/transparent|, 0\)$/.test(css["border" + s + "Color"]))) bordered = true;
    }
    // A message can be a sibling of the form or its first/last child.
    // Compare rendered bounds with the card and every other visible form control.
    const fields = [card, ...form.querySelectorAll('button,input,select,iframe,[role="button"]')]
      .filter(e => shown(e) && e !== action && !action.contains(e));
    const top = Math.min(rect(action).top, rect(message).top);
    const bottom = Math.max(rect(action).bottom, rect(message).bottom);
    return {
      bordered,
      before: fields.every(e => bottom <= rect(e).top + 1),
      after: fields.every(e => top >= rect(e).bottom - 1),
      inside: form.contains(message) && form.contains(action),
      messageAndAction: [top, bottom], card: [rect(card).top, rect(card).bottom],
    };
  });
  if (box) expect(layout).toMatchObject({ before: true, bordered: true });
  else expect(layout).toMatchObject({ after: true, inside: true });
}

async function refuse(v: Visit, row: 3 | 4 | 6) {
  const { page, confirmations } = v;
  const pay = button(page, payName), again = button(page, retry);
  await visible(page, cardName).waitFor();
  await pay.waitFor();
  await expect.poll(() => pay.isEnabled()).toBe(true);
  await settled(page);
  await pay.scrollIntoViewIfNeeded();
  const rect = (await pay.boundingBox())!;
  const tap = () => page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await tap();
  try {
    await expect.poll(() => confirmations.length, { timeout: 6000 }).toBeGreaterThan(0);
    if (row === 6) {
      // A disabled button cannot be pressed with locator.tap(). Deliver
      // another real touchscreen gesture where the first one landed.
      await tap();
      await page.waitForTimeout(150);
      expect(await again.count()).toBe(0);
    }
    expect(confirmations).toEqual([{ amount: 2499, currency: "usd" }]);
  } finally { v.release(); }
  await again.waitFor();
  await settled(page);
  if (row === 4) {
    await again.tap();
    await pay.waitFor();
    await expect.poll(() => pay.isEnabled()).toBe(true);
    expect(await again.count()).toBe(0);
  } else await position(page, row === 3);
  await page.waitForTimeout(350);
  expect(confirmations).toHaveLength(1);
  expect(v.charges()).toEqual([]);
  // A fresh preparation is allowed. Count confirmations separately.
  expect(new Set(v.orders().map(o => o["items[0][price]"]))).toEqual(new Set(["price_fixture4"]));
  expect(v.payment.length).toBeGreaterThan(0);
  for (const request of v.payment) {
    expect(request).not.toMatch(/messages[_-]?show|load[_-]?on[_-]?open|box_above_form|under_pay_button/i);
  }
}

const cases = [
  "three initials and one closed title",
  "SM and JK cut at 160, DR complete",
  "only SM opens",
  "SM closes",
  "one tap reveals MT and AP",
  "MT opens independently",
  "close after expanding MT",
  "quick open and close",
];
for (const width of [390, 1280]) {
  describe.sequential(`Walk at ${width}`, () => {
    describe("T45.1 reviews", () => {
      beforeAll(() => configureFold(width), timeout);
      cases.forEach((name, i) => {
        it(`T45.1.${i + 1} ${name}`, () => visit(width, v => reviews(v, i + 1)), timeout);
      });
    });

    describe("T45.2 above", () => {
      let choice: Awaited<ReturnType<typeof configurePay>>;
      beforeAll(async () => {
        await configurePay(width, below, true);
        choice = await configurePay(width, above, true);
      // Two complete editor sessions, each saving if needed and reopening the panel.
      }, 2 * 60_000);
      it("T45.2.1 choose the box", () => expect(choice).toMatchObject({ previous: below, selected: above }));
      it("T45.2.2 reopen the saved box", () => expect(choice.reopened).toBe(above));
      it("T45.2.3 decline before the form without charge", () => visit(width, v => refuse(v, 3)), timeout);
      it("T45.2.4 Try again restores Pay without confirming", () => visit(width, v => refuse(v, 4)), timeout);
    });

    describe("T45.2 below", () => {
      let choice: Awaited<ReturnType<typeof configurePay>>;
      beforeAll(async () => {
        await configurePay(width, above, true);
        choice = await configurePay(width, below, true);
      }, 60_000);
      it("T45.2.5 save and reopen under Pay", () => expect(choice).toEqual({ previous: above, selected: below, reopened: below }));
      it("T45.2.6 two physical taps, one decline at the end", () => visit(width, v => refuse(v, 6)), timeout);
    });

    for (const deferred of [false, true]) {
      it(`T45.2.7 load switch ${deferred ? "on, first request at Pay" : "off, first request as the visit starts"}`, async () => {
        await configurePay(width, below, deferred);
        await visit(width, async () => {}, deferred);
      }, 45_000);
    }
  });
}
