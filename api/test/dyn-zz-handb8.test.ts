import { mkdirSync } from "node:fs";
import { it, vi } from "vitest";
import { chromium, type Browser, type Page, type Locator, type Request as BrowserRequest } from "playwright";
import { openStage, editSection, next, words, type Stage, type Tab } from "./helpers/t39-stage";
import { saveSection } from "./helpers/dyn-look-section-save";
import { startT08 } from "./helpers/dyn-t08-visit";
import { openStage as auction } from "./helpers/dyn-t14-stage";
import { openTill } from "./helpers/dyn-t21-till";
import { openShop as partners, closeBrowser as closePartners, AFTER_ACCOUNT, BUYER, CLAIM, GO, MAKE, PHOTO,
  THANKS as delivered, type Setup as PartnerSetup, type Shop as PartnerShop } from "./helpers/t28-shop";
import { injectLeadgenAssignment } from "../src/edge/leadgen-gateway";
import { buildLeadgenSnapshot, selectLeadgenEntry } from "../src/edge/leadgen-select";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { EDITOR, VISITOR, openKit } from "./helpers/t02-nothing-lost";
import { addSite, call, createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { records } from "./helpers/t42-records";
import { openPlace } from "./helpers/quote-tabs";
import { closeBrowser, openShop, PriceSide, type Setup } from "./helpers/t07-checkout";
import { start as messagesKit, place, themeLook, funnelLook, drawn, shows, pick, save as saveMessage,
  type Win, type Place, type Where } from "./helpers/dyn-t53-two";
import type { Env } from "../src/env";
import worker from "../src/index";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { visit as payPro, button, COUPON, LOWER, PAY } from "./helpers/dyn-t65-shop";
import { closeBrowser as closeClub, openClub, THANKS, type Club } from "./helpers/dyn-t64-club";
import { DAY } from "./helpers/t20-card-company";

type Width = 390 | 1280;
type Row = Record<string, any>;
type Reading = { save: any; panel: any; store: any; canvas: any; visitor: any };
type Check = (ok: unknown, why: string) => void;
type Hands = {
  width: Width; r: Reading; check: Check; picture: (p: Page) => Promise<void>;
};
type Move = [string, (h: Hands) => Promise<void>];
const clean = (v: unknown) => String(v instanceof Error ? v.message : v).replaceAll("|", "/").replace(/\s+/g," ").trim();
const pause = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
const height = (width: Width) => width === 390 ? 844 : 900;
async function poll(test: () => Promise<unknown>, why: string, ms = 15000) {
  for (const end = Date.now() + ms; ; ) {
    if (await test()) return;
    if (Date.now() >= end) throw Error(why);
    await pause(150);
  }
}
function hand(task: string, screen: string, ...moves: Move[]) {
  for (const width of [390, 1280] as const) it(task + " " + width + " " + screen, async () => {
    const failures: string[] = [];
    let taken = false;
    async function picture(page: Page) {
      if (taken || !process.env.DESIGN_PICS) return;
      mkdirSync(process.env.DESIGN_PICS, { recursive: true });
      await page.screenshot({ path: process.env.DESIGN_PICS + "/" + task + "-" + width + ".png" });
      taken = true;
    }
    for (const [pressed, run] of moves) {
      const r: Reading = { save: null, panel: null, store: null, canvas: null, visitor: null };
      const errors: string[] = [];
      const check: Check = (ok, why) => { if (!ok) errors.push(clean(why)); };
      try { await run({ width, r, check, picture }); }
      catch (e) { check(false, "Could not finish step. " + clean(e)); }
      const result: Row = { ...r };
      if (errors.length) {
        result.ERROR = errors.join(", ").slice(0, 510);
        failures.push(pressed + " " + result.ERROR);
      }
      const prefix = ["HAND", task, screen, width, pressed].map(clean).join("|") + "|";
      const json = () => JSON.stringify(result).replaceAll("|","\\u007c");
      if (prefix.length + json().length > 2900) for (const key of Object.keys(result)) {
        const value = JSON.stringify(result[key]);
        if (value.length > 390) result[key] = clean(value).slice(0, 370) + "…";
      }
      if (prefix.length + json().length > 2950) for (const key of Object.keys(result)) {
        if (result[key] !== null) result[key] = clean(JSON.stringify(result[key])).slice(0, 180);
      }
      process.stdout.write(prefix + json() + "\n");
    }
    if (failures.length) throw Error(failures.join("\n").slice(0, 1600));
  }, 150_000);
}
function size(p: Page, width: Width) {
  p.setDefaultTimeout(15000);
  p.setDefaultNavigationTimeout(15000);
  return p.setViewportSize({ width, height: height(width) });
}
async function tab(s: Stage, width: Width) {
  const p = await s.open(width, height(width));
  await size(p, width);
  return p;
}
async function typeIn(box: Locator, value: string) {
  await box.click();
  await box.press("ControlOrMeta+a");
  await box.pressSequentially(value, { delay: 16 });
}
async function show(p: Page, target: Locator, ...path: string[]) {
  await poll(async () => {
    for (const selector of path) {
      if (await target.isVisible()) return true;
      const control = p.locator(selector).filter({ visible: true }).first();
      if (await control.isVisible()) await control.click();
    }
    return target.isVisible();
  }, "Could not open " + target);
}
const body = (p: Page) => p.locator("body").innerText().then(clean);
function deferred() {
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  return { gate, release };
}
async function canvas(p: Page, width: Width) {
  const toggle = p.locator('[data-canvas-switch="' + (width === 390 ? "mobile" : "desktop") + '"]:visible').first();
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-pressed")) !== "true") await toggle.click();
  const iframe = p.locator("#lg-studio-canvas-frame");
  await iframe.waitFor({ state: "attached" });
  await pause(400);
  let last = "",
    result: Row | undefined;
  // The frame disallows scripts. Wait outside it, and don't count two empty paints.
  await poll(
    async () => {
      const f = await (await iframe.elementHandle())?.contentFrame();
      const shot = await f
        ?.evaluate(() => {
          const doc = (globalThis as any).document;
          const visible = (q: string) =>
            [...doc.querySelectorAll(q)].filter((e) => e.checkVisibility() && e.getBoundingClientRect().width);
          return {
            text: doc.body.innerText.replace(/\s+/g, " ").trim().slice(0, 170),
            parts: visible("[data-question-id],[data-lg-dyn-id]")
              .map((e) => e.dataset.questionId || e.dataset.lgDynId)
              .slice(0, 9),
            media: visible("video,img")
              .map((e) => (e.currentSrc || e.src || "").split("/").pop().slice(-48))
              .slice(0, 3),
          };
        })
        .catch(() => null);
      if (!shot || !(shot.text || shot.parts.length || shot.media.length)) {
        last = "";
        return false;
      }
      result = shot;
      const match = last === JSON.stringify(shot);
      last = JSON.stringify(shot);
      return match;
    },
    "no stable canvas",
    15000,
  );
  return result!;
}
async function section(h: Hands, exercise: (s: Stage, p: Tab, title: Locator, stored: () => string) => Promise<void>) {
  const { width, r, check, picture } = h;
  const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  try {
    const id = await s.section("Start your visit", [
      { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, next(),
    ]);
    const q = await s.funnel("Welcome", id, [await s.section("Second", [words("All done here"), next(2)])]);
    s.link("one", q.id, "welcome");
    const p = await tab(s, width);
    const stored = () => (s.db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id=?").get(id) as Row).headline_text;
    const title = p.locator("#lg-section-headline");
    const reveal = () => show(p, title, '[data-rail-tab="layers"]', "[data-outline-current-section]",
      '[data-insp-entry="section-settings"] [data-insp-tab-btn="Content"]');
    await p.goto(editSection(id, q.id) + "&funnel=" + q.funnel);
    await reveal();
    await exercise(s, p, title, stored);
    await saveSection(p);
    r.save = { ...r.save, writes: p.sent.filter(w => w.method === "PATCH").map(w => w.status) };
    r.store = stored();
    await p.reload();
    await reveal();
    r.panel = { ...r.panel, reloaded: await title.inputValue() };
    await picture(p);
    r.canvas = await canvas(p, width);
    const v = await tab(s, width);
    await v.goto("https://one.test/lg/welcome");
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    r.visitor = (await body(v)).slice(0, 200);
    check(r.store === finalTitle && r.panel.reloaded === finalTitle, "Final headline lost on reload");
    check(r.canvas.text.includes(finalTitle) && r.visitor.includes(finalTitle), "Headline differs between editor and live page");
  } finally { await s.close(); s.database.close(); }
}
const finalTitle = "Choose your next step";
async function firstSave(p: Page) {
  await p.locator("#lg-section-save").click();
  await p.locator("[data-insp-save-all]").click();
}
hand("T06.1", "Section headline during Save", ["Save a headline, type again before the reply and save again", h =>
  section(h, async (s, p, title, stored) => {
    const hold = deferred();
    let pending = false;
    s.hook.beforeReply = async w => {
      if (w.method === "PATCH" && w.path.includes("/sections/")) { pending = true; await hold.gate; }
    };
    await typeIn(title, "First headline here");
    try {
      await firstSave(p);
      await poll(async () => pending, "No headline write to hold");
      h.r.save = { first: stored(), disabled: await p.locator("#lg-section-save").isDisabled() };
      await typeIn(title, finalTitle);
    } finally { hold.release(); delete s.hook.beforeReply; }
    await poll(() => p.locator("#lg-section-save").isEnabled(), "Save stayed disabled");
    const status = await p.locator("[data-insp-save-status]:visible,[data-studio-dirty-indicator]:visible").allInnerTexts();
    h.r.panel = { afterReply: await title.inputValue(), status };
    h.check(h.r.save.first === "First headline here" && h.r.save.disabled, "First save was not isolated");
    h.check(h.r.panel.afterReply === finalTitle && /unsaved|not (yet )?saved|not been saved|save [0-9]+ changes?/i.test(await body(p)) && !status.includes("Saved."),
      "First reply cleared or claimed the new draft");
  })]);

// The early visitor rigs own their Chromium instance and keep the tab private.
// Observe its launch for window pictures, and give the phone-only rig both sizes.
async function launched<T>(start: () => Promise<T>) {
  const launch = vi.spyOn(chromium, "launch");
  try {
    const rig = await start();
    const browser: Browser = await launch.mock.results.at(-1)!.value;
    return { rig, browser };
  } finally { launch.mockRestore(); }
}
const windowOf = (b: Browser) => b.contexts().flatMap(c => c.pages()).at(-1)!;

hand("T08.1", "Optional view choice", ["Pick Harbor view, Skip, reload and finish the questions", async ({ width, r, check, picture }) => {
  const { rig, browser } = await launched(startT08);
  try {
    const context = browser.newContext.bind(browser);
    const sizeVisit = vi.spyOn(browser, "newContext").mockImplementation(options =>
      context({ ...options, viewport: { width, height: height(width) }, isMobile: width === 390 }));
    const v = await rig.visit({ kind: "single choice", screen3: "for the first pick" }).finally(() => sizeVisit.mockRestore());
    const p = windowOf(browser);
    await size(p, width);
    const arrive = (screen: string) => poll(async () => await v.screen() === screen, "Did not reach screen " + screen);
    await arrive("1");
    const start = await v.shown();
    await p.locator('[data-lg-choice="kestrel"]:visible').filter({ hasText: "Harbor view" }).first().tap();
    await poll(async () => await v.shown() !== start, "Choice was never selected");
    await v.quiet(1000);
    const from = v.log().length;
    await v.press("Skip");
    await arrive("2");
    await v.reload();
    await arrive("2");
    for (const [screen, value] of [["2", "Tamberlyn"], ["3", "Wexcombe"]] as const) {
      if (await v.screen() !== screen) break;
      const box = p.locator("input:visible, textarea:visible").first();
      await box.tap();
      await box.pressSequentially(value, { delay: 16 });
      await v.press("Continue");
      await poll(async () => !["0", screen].includes(await v.screen()), "No next page after " + screen);
    }
    await arrive("end");
    await poll(async () => v.log().some(x => x.partner === 2), "No lead reached second partner");
    r.visitor = { screens: v.screens(), finish: (await body(p)).slice(0, 180) };
    await picture(p);
    await v.quiet(1000);
    await v.leave();
    await v.quiet(1000);
    const sent = v.log().slice(from);
    const leaks = sent.filter(x => x.answer || /kestrel|Harbor view/i.test(JSON.stringify(x.fields)));
    r.store = { partnerMoments: sent.filter(x => x.partner === 1).map(x => x.moment),
      leads: sent.filter(x => x.partner === 2).map(x => x.answer), leakedAt: leaks.map(x => x.moment) };
    check(!v.screens().includes("3"), "Skipped pick opened conditional screen");
    check(r.store.partnerMoments.length && r.store.leads.length === 1 && !leaks.length, "Skipped choice leaked or missing partner requests");
  } finally { await rig.stop(); }
}]);

hand("T14.1", "Lead and offers", ["Answer the question and press Continue once through a lost reply", async ({ width, r, check, picture }) => {
  const { rig, browser } = await launched(auction);
  try {
    const funnel = await rig.funnel({ partners: ["A", "B", "C"], answerAfterMs: 300 });
    const email = "one-lead@example.com";
    const v = await rig.visitor(funnel, email, width);
    const p = windowOf(browser);
    await size(p, width);
    v.line.plan(["lose the answer"]);
    await within(v.answerAndContinue(), "visitor Continue");
    const offers = await within(v.seesOffers(), "original offers");
    await within(rig.quiet(), "partner replies");
    r.store = { leads: funnel.leadsAt(email), auctions: await funnel.auctionsInLog() };
    r.visitor = { offers: (await body(p)).slice(0, 200), presses: v.presses(), replies: v.line.fates(), fromA: offers.fromTryOfA, cardB: offers.hasCardOfB };
    check(v.presses() === 1 && v.line.fates().join() === "answer lost,answered" && v.line.tries[0]?.serverStatus === 200,
      "One press did not recover a lost reply");
    check(["A","B","C"].every(key => r.store.leads[key] === 1) && r.store.auctions === 1, "Expected one auction and one lead per partner");
    check(offers.fromTryOfA.join() === "1" && offers.hasCardOfB, "Original offers did not return");
    await picture(p);
  } finally { await rig.close(); }
}]);

async function within<T>(action: Promise<T>, what: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([action, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error("Timed out waiting for " + what)), 15000);
    })]);
  } finally { clearTimeout(timer); }
}
hand("T21.1", "Checkout renewal prices", ["Choose B, return to A and press Pay once", async ({ width, r, check, picture }) => {
  const shop = await openTill({ picked: "A", source: "offer", width });
  try {
    await size(shop.page, width);
    const views = [await within(shop.firstPayable(), "initial price"), await within(shop.pick("B"), "weekly plan"),
      await within(shop.pick("A"), "first plan again")];
    r.visitor = { plans: views.map(v => [v.picked, v.line, v.crossed, v.button]),
      linesWhilePayable: [...new Set(shop.moments.filter(v => v.payable).map(v => v.line))] };
    check(views.map(v => v.picked).join("") === "ABA" && r.visitor.linesWhilePayable.join() === "Renews at $29.99 every 4 weeks",
      "Renewal price incorrect while Pay enabled");
    check(views.filter(v => v.picked === "A").every(v => v.crossed.length && v.crossed.every(x => x === "$29.99") &&
      v.text.includes("Introductory discount (56%)") && v.text.includes("−$17.00")), "Wrong crossed price or saving");
    check(!shop.added(views[1]!).length, "Plan change announced another total");
    await picture(shop.page);
    r.visitor.result = await within(shop.press(), "payment confirmation");
    r.store = { charges: shop.side.charges, later: await shop.laterCharge() };
    const { charges, later } = r.store;
    check(r.visitor.result === "bought" && charges.length === 1 && charges[0].cents === 1299 && charges[0].currency === "usd"
      && later?.cents === 2999 && later.currency === "usd" && later.weeks === 4, "Charge differs from displayed price");
  } finally { await shop.close(); await closeBrowser(); }
}]);

hand("T27.1", "Section save timeout", ["Change the headline, Save without a reply and retry Save", h =>
  section(h, async (_, p, title, stored) => {
    let held = 0;
    await p.route("**/api/admin/leadgen/sections/**", route => {
      if (!held && route.request().method() === "PATCH") { held = Date.now(); return; }
      return route.fallback();
    });
    await typeIn(title, finalTitle);
    await firstSave(p);
    await poll(async () => held && await p.locator("#lg-section-save").isDisabled(), "Save never started");
    // The product itself waits 15 seconds. Check it is still saving midway,
    // then wait for the warning from the editor's own deadline.
    await pause(7500);
    h.check(await p.locator("#lg-section-save").isDisabled(), "Save stopped before its deadline");
    const warning = p.locator("#lg-section-error:visible, [data-insp-save-status]:visible").filter({ hasText: /Try again/i }).first();
    await warning.waitFor();
    h.r.save = { first: await warning.innerText(), elapsedMs: Date.now() - held, beforeRetry: stored() };
    h.r.panel = { draft: await title.inputValue(), retry: await p.locator("#lg-section-save").isEnabled() };
    h.check(h.r.save.elapsedMs <= 20000 && h.r.save.first.trim() === "Save not confirmed. Try again.", "Missing or late timeout notice");
    h.check(h.r.save.beforeRetry === "Start your visit" && h.r.panel.retry && h.r.panel.draft === finalTitle, "Timeout lost the draft or blocked retry");
  })]);

const says = (p: Page, text: string) => poll(async () => (await body(p)).includes(text), "Page never showed " + text);
async function checkout(h: Hands, setup: PartnerSetup, work: (shop: PartnerShop, p: Page) => Promise<void>) {
  const shop = await partners({ ...setup, width: h.width });
  const p = shop.page;
  try {
    await size(p, h.width);
    await p.locator("input[type=email]:visible, input:visible").first().pressSequentially(BUYER, { delay: 16 });
    await shop.press(GO);
    await says(p, "$24.99");
    await work(shop, p);
    await h.picture(p);
  } finally { await shop.close(); await closePartners(); }
}
const payCard = (p: Page) => p.locator(".lg-dyn-pay-submit:visible").first().click();
hand("T28.1", "Payment and purchase", ["Enter email, Continue, pay by card and reload Thanks", h =>
  checkout(h, { moments: { payment_info_added: ["amount", "currency", "plan_type"], purchase: ["amount", "currency", "plan_type", "transaction_id"] } },
    async (shop, p) => {
      await payCard(p);
      await says(p, delivered);
      await shop.quiet();
      h.r.visitor = { thanks: (await body(p)).slice(0, 140) };
      await h.picture(p);
      const events = shop.told();
      await p.reload();
      await shop.quiet();
      h.r.visitor.reloaded = (await body(p)).slice(0, 140);
      h.r.store = { events, charges: shop.side.charges, afterReload: shop.told().map(x => x.moment) };
      h.check(events.map(x => x.moment).join() === "payment_info_added,purchase" && events.every(x =>
        Number(x.amount) === 24.99 && x.currency === "USD" && x.plan_type === "4_week") && events[1]?.transaction_id,
        "Payment and purchase did not arrive once in order with USD amounts");
      h.check(shop.side.charges.length === 1 && shop.side.charges[0]?.cents === 2499 &&
        shop.told().filter(x => x.moment === "purchase").length === 1, "Duplicate purchase or wrong charge");
    })]);

hand("T28.2", "Exit discount claim", ["Press Back and claim the lower price", h =>
  checkout(h, { exit: true, moments: { popup_converted: ["price"], popup_closed: ["price"] } }, async (shop, p) => {
    await p.locator(".lg-dyn-pay-submit:visible").first().waitFor();
    await p.goBack({ waitUntil: "commit" });
    await p.getByRole("button", { name: CLAIM }).click();
    await says(p, "$12.49");
    await shop.quiet();
    h.r.visitor = (await body(p)).slice(0, 350);
    h.r.store = shop.told();
    h.check(h.r.store.length === 1 && h.r.store[0].moment === "popup_converted" && h.r.store[0].price === 12.49,
      "Expected one conversion at the discounted price and no close");
  })]);

hand("T28.3", "Checkout picture visibility", ["Scroll to a tenth, half, away and back to half", h =>
  checkout(h, { photo: true, moments: { part_seen: ["part_name"] } }, async (shop, p) => {
    const photo = p.locator('[data-lg-question="' + PHOTO + '"], [data-lg-part="' + PHOTO + '"], img[alt="A walk"]').first();
    await photo.waitFor();
    const view = async () => {
      const rect = (await photo.boundingBox())!;
      const visible = Math.min(height(h.width), rect.y + rect.height) - Math.max(0, rect.y);
      return { ...rect, percent: Math.round(Math.max(0, visible) * 100 / rect.height) };
    };
    await p.mouse.move(90, height(h.width) - 60);
    async function scroll(percent: number) {
      await poll(async () => {
        const box = await view();
        if (Math.abs(box.percent - percent) <= 1) return true;
        const dy = box.y - height(h.width) + box.height * percent / 100;
        await p.mouse.wheel(0, Math.max(-420, Math.min(420, Math.round(dy))));
        return false;
      }, "Could not show " + percent + " percent of picture");
      await shop.quiet(1500);
      return { visiblePercent: (await view()).percent, partnerCalls: shop.told().length };
    }
    await pause(2000);
    h.r.visitor = [{ page: (await body(p)).slice(0, 110), visiblePercent: (await view()).percent, partnerCalls: shop.told().length }];
    for (const part of [10, 50, 0, 50]) h.r.visitor.push(await scroll(part));
    h.r.store = shop.told();
    h.check(h.r.visitor.map((v: Row) => v.partnerCalls).join() === "0,0,1,1,1" &&
      h.r.store[0]?.moment === "part_seen" && h.r.store[0].part_name === PHOTO, "Picture reported early, twice or without its name");
  })]);

hand("T28.4", "Email and account", ["Type email, Continue, pay and make an account", h =>
  checkout(h, { registers: true, account: true, moments: { email_given: ["email"], paywall_seen: [], account_made: ["email"] } },
    async (shop, p) => {
      await payCard(p);
      await p.getByRole("button", { name: MAKE }).waitFor();
      const secret = "Sample-Walk-47";
      await p.locator("input:visible:not([type=password])").first().pressSequentially("Wexcombe");
      await p.locator("input[type=password]:visible").first().waitFor();
      for (const field of await p.locator("input[type=password]:visible").all()) await field.pressSequentially(secret);
      h.check(!shop.told().some(x => x.moment === "account_made"), "Account reported before submission");
      await shop.press(MAKE);
      await says(p, AFTER_ACCOUNT);
      await shop.quiet();
      const events = shop.told(), passwords = shop.side.passwords();
      const leaked = shop.raw().some(x => x.includes(secret) || x.includes(Buffer.from(secret).toString("base64")));
      h.r.visitor = { accountPage: await body(p) };
      h.r.store = { moments: events.map(x => x.moment), emailMatches: events.filter(x => x.email === BUYER).length,
        passwordSubmissions: passwords.length, passwordLeaked: leaked };
      h.check(h.r.store.moments.join() === "email_given,paywall_seen,account_made" &&
        events[0]?.email === BUYER && events[2]?.email === BUYER, "Incorrect email or account event sequence");
      h.check(!leaked && passwords.length === 1 && JSON.parse(passwords[0]!.body).password === secret,
        "Password missing, repeated or exposed to partner");
    })]);

type Kit = Awaited<ReturnType<typeof openKit>>;
async function studio() {
  const kit = await openKit({ seedOffers: false });
  addSite(kit.database as SqliteDb, "sample", "Example", "finance");
  kit.database.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample','sample.example','active')").run();
  return kit;
}

async function publicGet(kit: Kit, url: URL, headers: Headers) {
  headers.set("cf-connecting-ip", "192.0.2.1");
  const req = new Request(url, { headers });
  Object.defineProperty(req, "cf", { value: geo });
  const { ctx, promises } = ctxCapture();
  const res = await leadgenPublicRouter.fetch(req, { ...kit.env, EDGE_INNER: "1" }, ctx);
  await Promise.all(promises);
  return res;
}
const geo = { country: "US", region: "Texas", regionCode: "TX", timezone: "America/Chicago" };

// Each open() creates a new private context. Intercept the document only. Runtime files,
// attempts and events go to the kit's ordinary visitor router in both lanes.
async function visit(kit: Kit, width: Width, slug: string, lane: "direct" | "fast", sid: string = crypto.randomUUID()) {
  const page = await kit.open(width, height(width));
  await size(page, width);
  try {
    await page.context().addCookies([{ name: "ko_sid", value: sid, url: VISITOR }]);
    const url = new URL("/lg/" + slug, VISITOR);
    let pick: string | undefined;
    await page.route(url.href, async route => {
      const headers = new Headers(await route.request().allHeaders());
      const choice = lane === "fast" ? selectLeadgenEntry((await buildLeadgenSnapshot(kit.env.DB, "sample"))[slug], {
        url, headers, cf: geo, cookies: { ko_sid: sid }, sid, nowMs: Date.now(),
      }) : undefined;
      if (choice?.kind === "render") {
        pick = choice.funnelVariantId;
        headers.set("x-cms-variant", "lg:" + pick);
      } else pick = choice?.kind;
      const shell = await publicGet(kit, url, headers);
      const result = choice?.kind === "render" ? await injectLeadgenAssignment(shell, choice) : shell;
      await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: Buffer.from(await result.arrayBuffer()) });
    });
    const attempts: { vid: string | null; status: number }[] = [];
    page.on("response", res => {
      const u = new URL(res.url());
      if (u.origin === VISITOR && u.pathname === "/lg/attempt") attempts.push({ vid: u.searchParams.get("vid"), status: res.status() });
    });
    const response = await page.goto(url.href);
    if (response?.status() !== 200) throw Error(`${lane} picked ${pick}, document returned ${response?.status()}`);
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await poll(async () => attempts.length, "No version attempt");
    const visible = page.locator("[data-lg-section]:visible");
    const names = async () => (await visible.allInnerTexts()).map(text => text.match(/\b(Door|Red|Blue)\b/)?.[1] ?? text);
    const pages = await names();
    await visible.locator("[data-lg-choice]:visible").filter({ hasText: /^\s*Yes\s*$/ }).click();
    await visible.locator("[data-lg-continue]:visible").filter({ hasText: /^\s*Continue\s*$/ }).click();
    await visible.getByText(/^(Red|Blue)$/).first().waitFor();
    pages.push(...await names());
    return { pages, pick, attempts };
  } finally { await page.context().close(); }
}

async function versions({ width, r, check, picture }: Hands, change: boolean) {
  const kit = await studio();
  try {
    const q = await records(kit, "version-walk");
    const p = await kit.open(width, height(width));
    await size(p, width);
    const url = EDITOR + "/admin/leadgen/quotes/" + q.id + "/edit";
    const panel = p.locator('.lg-qpanel.active[data-panel="ab"]');
    const field = (letter: string) => panel.locator('[data-alloc-input][data-variant-label="' + letter + '"]');
    const open = async () => {
      if (!await panel.isVisible()) await openPlace(p, "ab");
      await panel.waitFor();
    };
    const questions: string[] = [], writes: string[] = [];
    p.removeAllListeners("dialog");
    p.on("dialog", async d => {
      if (d.type() === "confirm") questions.push(d.message());
      await d.accept(d.type() === "prompt" ? "75" : undefined);
    });
    p.on("response", res => {
      if (/\/(traffic|stop)$/.test(new URL(res.url()).pathname)) writes.push(new URL(res.url()).pathname.split("/").pop() + " " + res.status());
    });
    async function loadAfter(selector: string) {
      await Promise.all([p.waitForEvent("load"), panel.locator(selector).click()]);
      await open();
    }
    await p.goto(url);
    await open();
    await loadAfter("#lg-create-experiment");
    await loadAfter("[data-start-experiment]");
    await loadAfter("#lg-add-variant");
    const b = await field("B").getAttribute("data-variant-id");
    if (!b) throw Error("No second version after Add variant");
    // Finish the initial content of the newly forked version.
    await q.place(b, "Blue");
    await q.enable(true);
    await p.reload();
    await open();
    await loadAfter("[data-stop-experiment]");
    await panel.locator('[data-ab-status="stopped"]').waitFor();
    const note = panel.locator("[data-ab-winner]");
    r.panel = { stopped: await note.innerText() };
    check(/version B gets all visitors/i.test(r.panel.stopped), "Stop did not name B");
    questions.length = 0;
    r.save = { writes, questions };
    if (change) {
      await field("A").fill("80");
      await field("B").fill("20");
      await panel.locator("#lg-save-allocations").click();
      const line = p.locator("[data-ab-shares-line]:visible, #lg-quote-ok:visible").filter({ hasText: /Allocations saved/i }).first();
      r.save.sentence = await line.innerText();
      check(questions.length === 1 && /version B to version A/i.test(questions[0]!) && /version A gets all visitors/i.test(r.save.sentence),
        "Switch question or saved winner is wrong");
      check(writes.filter(x => x === "traffic 200").length === 1, "Expected exactly one share write");
    }
    await p.reload();
    await open();
    r.panel.shares = [await field("A").inputValue(), await field("B").inputValue()].map(Number);
    r.panel.winner = await note.innerText();
    r.store = (kit.database.prepare(`SELECT v.traffic_allocation_bp AS bp FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.id`).all(q.funnel) as Row[]).map(x => x.bp / 100);
    const target = change ? "80,20" : "25,75", winner = change ? q.a : b;
    check(r.panel.shares.join() === target && r.store.join() === target && r.panel.winner.includes(change ? "version A" : "version B"),
      "Stored shares and stopped winner disagree");
    await note.scrollIntoViewIfNeeded();
    await picture(p);
    r.visitor = {};
    for (const lane of ["direct", "fast"] as const) {
      const result = await visit(kit, width, q.slug, lane);
      r.visitor[lane] = result;
      check(result.pages.join() === (change ? "Door,Red" : "Door,Blue") && (lane === "direct" || result.pick === winner)
        && result.attempts.length === 1 && result.attempts[0]?.vid === winner && result.attempts[0].status === 200,
        lane + " visitor missed the winning version");
    }
  } finally { await kit.close(); kit.database.close(); }
}
hand("T42.1", "Stopped test visitors", ["Stop at 25 and 75, then choose Yes and Continue", h => versions(h, false)]);
hand("T42.2", "Stopped test allocations", ["Stop, save 80 and 20 and confirm the switch", h => versions(h, true)]);

const offerPath = "/lg/dyn/l8/offer";
const missing = "Prices missing.";
const soldOut = "Sold out.";

const sections: NonNullable<Setup["checkout"]>["sections"] = offer => {
  const screen = (id: string, line: string, part?: unknown) => [
    { type: "TextBlock", question_id: id + "_line", props: { role: "body", text: line } },
    ...(part ? [part] : []),
    { type: "ContinueButton", question_id: id + "_go", props: { label: "Continue" } },
  ];
  return {
    welcome: screen("first", "Your address", {
      type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email",
      answer_type: "string", required: true, props: { label: "Email" },
    }),
    checkout: [{ name: "Checkout", components: screen("order", "Your plan", {
      type: "Checkout", question_id: "shop_checkout", props: {
        source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total",
        show: { plans: true, summary: false, payment: true, guarantee: false },
        texts: { load_error: missing, no_offer: soldOut },
      },
    }) }],
    thanks: screen("last", "Thanks"),
  };
};
// A marked visit also posts to ?reached=1. Let that report through untouched.
function priceRequest(method: string, address: string) {
  const url = new URL(address);
  return method === "POST" && url.pathname === offerPath && !url.search;
}

hand("T50.1", "Missing checkout prices", ["Enter email, Continue and double tap Retry when prices fail", async ({ width, r, check, picture }) => {
  const hold = deferred();
  let restore = false, tries = 0, pending = 0, paymentCalls = 0;
  const replies: number[] = [];
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, source: "offer", width,
    async before(page) {
      await size(page, width);
      page.on("request", req => { if (new URL(req.url()).pathname.startsWith("/lg/dyn/pay/")) paymentCalls++; });
      page.on("response", res => { if (priceRequest(res.request().method(), res.url())) replies.push(res.status()); });
    },
    checkout: {
      single: true, paypro: false, sections,
      emailOffer: { name: "Club", product: "Four", ref: "price_four" },
      async intercept(request, response) {
        if (!priceRequest(request.method, request.url)) return;
        if (restore) { pending++; await hold.gate; return; }
        tries++;
        response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: "bad_request" }));
        return "handled";
      },
      async reply() {}, async partner() {}, opened() {},
      confirm() { throw Error("Unexpected payment"); },
    },
  });
  const p = shop.page;
  try {
    const email = p.locator("input:visible:not([type=radio]):not([type=checkbox])").first();
    await typeIn(email, BUYER);
    await email.press("Tab");
    await p.getByRole("button", { name: "Continue", exact: true }).click();
    const retry = p.getByRole("button", { name: "Retry", exact: true });
    const pay = p.getByRole("button", { name: /^Pay\b/i });
    await says(p, missing);
    await retry.waitFor();
    await pause(8000);
    r.visitor = { failed: await body(p) };
    check(tries === 1 && await retry.isEnabled(), "Wrong attempt count or no Retry");
    await retry.scrollIntoViewIfNeeded();
    const box = (await retry.boundingBox())!;
    restore = true;
    const tap = () => p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await tap();
    await tap();
    await poll(async () => pending > 0, "Retry never requested prices");
    await pause(400);
    r.visitor.pending = await body(p);
    check(pending === 1 && !paymentCalls && !await pay.isVisible() && !/\$|\bUSD\b|\bContinue\b/.test(r.visitor.pending),
      "Double Retry made duplicate requests or unblocked payment early");
    hold.release();
    await p.locator("[data-l9-price]:visible").filter({ hasText: /^\$24\.99$/ }).first().waitFor();
    await says(p, "Test card");
    await poll(() => pay.isEnabled(), "Pay did not become ready");
    r.visitor.ready = await body(p);
    r.visitor.priceReplies = replies;
    check(replies.join() === "400,200" && !await retry.isVisible() && !r.visitor.ready.includes(missing), "Prices failed to recover cleanly");
    await picture(p);
  } finally { hold.release(); await shop.close(); await closeBrowser(); }
}]);

const visible = (p: Page, selector: string) => p.locator(selector).filter({ visible: true }).first();
async function defaults(p: Page) {
  if (!await visible(p, '[data-insp-entry="part-defaults"]').isVisible()) {
    await visible(p, "[data-insp-screen=part-defaults]").click();
  }
  await visible(p, '[data-insp-tab-btn="Short messages"]').click();
  await visible(p, '[data-insp-control$="short-messages/style"]').waitFor();
}
async function answerSettings(p: Page, where: Where) {
  if (where === "funnel") {
    if (!await visible(p, "[data-template-view=settings]").isVisible()) await openPlace(p, "templates");
    await visible(p, "[data-template-view=settings]").click();
    await defaults(p);
    return;
  }
  const row = visible(p, '[data-outline-qid="q_ok"] [data-outline-row]');
  await show(p, row, '[data-rail-tab="layers"]');
  await row.click();
  const entry = visible(p, '[data-insp-entry="part-yes-no"]');
  await entry.locator('[data-insp-tab-btn="Content"]:visible').first().click();
  const target = visible(p, '[data-insp-control$="message-after-an-answer/message-look"]');
  await poll(async () => {
    if (await target.isVisible()) return true;
    const fold = entry.locator("details:not([open]) > summary:visible").filter({ hasText: /^\s*(Answer message|Message after an answer)/ }).first();
    if (await fold.isVisible()) await fold.click();
    else {
      const closed = entry.locator('details:not([open]):has([data-insp-control$="message-after-an-answer/message-look"]) > summary:visible').first();
      if (await closed.isVisible()) await closed.click();
    }
    return target.isVisible();
  }, "Answer message did not unfold");
}
async function previewMessage(p: Page) {
  await visible(p, '[data-insp-control$="short-messages/btns-5"] button').click();
  let previous = "", result: Row | null = null;
  await poll(async () => {
    for (const frame of p.frames()) {
      const sample = await frame.evaluate(() => {
        const w = globalThis as any;
        const toast = [...w.document.querySelectorAll("[data-l2-toast]")].find(el =>
          el.checkVisibility() && el.innerText.includes("Answer received"));
        if (!toast) return null;
        const css = w.getComputedStyle(toast);
        return { text: toast.innerText, position: toast.dataset.l2Toast, fill: css.backgroundColor, radius: css.borderTopLeftRadius };
      }).catch(() => null);
      if (!sample) continue;
      result = sample;
      const stable = previous === JSON.stringify(sample);
      previous = JSON.stringify(sample);
      return stable;
    }
    previous = "";
    return false;
  }, "Preview message never settled");
  return result!;
}
async function visitorMessage(kit: Kit, at: Place, width: Width) {
  const p = await kit.open(width, height(width));
  await size(p, width);
  await p.goto(VISITOR + "/lg");
  await p.getByText("Hello number " + at.n + ".").waitFor();
  await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  await visible(p, "[data-lg-continue]").click();
  await p.locator("[data-lg-choice]:visible").filter({ hasText: /^\s*Yes\s*$/ }).click();
  const toast = p.locator("[data-l2-toast]:visible").filter({ hasText: "Thanks" }).first();
  await toast.waitFor();
  const css = await toast.evaluate((el: any) => {
    const s = (globalThis as any).getComputedStyle(el);
    return { text: el.innerText, position: el.dataset.l2Toast, fill: String(s.backgroundColor), radius: parseFloat(s.borderTopLeftRadius),
      line: s.borderTopStyle === "none" ? 0 : parseFloat(s.borderTopWidth) };
  });
  return { ...css, ...drawn(css) };
}
async function messages({ width, r, check, picture }: Hands, where: Where, conflict: boolean) {
  const kit = await messagesKit();
  try {
    const at = await place(kit, 6);
    const shared = where === "section";
    const url = shared ? editSection(at.section, at.id) : EDITOR + "/admin/leadgen/quotes/" + at.id + "/edit?funnel=" + at.funnel;
    const writes: string[] = [];
    async function editor(name: string): Promise<Win> {
      const page = await kit.open(width, height(width));
      await size(page, width);
      const w: Win = { name, page, where, at, asked: [], gates: [], sent: [], running: 0, slow: 0 };
      page.on("dialog", d => w.asked.push(d.message()));
      const writing = new Set<BrowserRequest>();
      page.on("request", req => {
        if (req.method() !== "GET" && !/preview|check-save|double-count|\/plan/.test(req.url())) writing.add(req);
        w.running = writing.size;
      });
      const finished = (req: BrowserRequest) => { writing.delete(req); w.running = writing.size; };
      page.on("requestfinished", finished);
      page.on("requestfailed", finished);
      page.on("response", res => {
        if (res.request().method() !== "GET" && !/preview|check-save|double-count|\/plan/.test(res.url()))
          writes.push(name + " " + res.request().method() + " " + res.status());
      });
      await page.goto(url);
      await answerSettings(page, where);
      await poll(async () => (await shows(w)).corners === "Rounded", "Initial message settings missing");
      return w;
    }
    const a = await editor("A"), b = await editor("B");
    await pick(a, conflict && !shared ? { corners: "Pill" } : { style: "Solid" });
    await pick(b, conflict && shared ? { style: "Outline" } : { corners: "Square" });
    const first = await within(saveMessage(a), "first window save");
    r.save = { writes, firstSaved: first.saved };
    const last = await within(saveMessage(b), "second window save");
    Object.assign(r.save, { secondSaved: last.saved, refusal: last.refused });
    check(first.saved && !first.refused.length, "First window did not save");
    r.panel = { second: await shows(b) };
    if (conflict) {
      r.panel.canSave = await b.page.locator(shared ? "#lg-section-save" : "#lg-variant-save").isEnabled();
      check(!last.saved && last.refused.length && r.panel.canSave &&
        (shared ? r.panel.second.style === "Outline" : r.panel.second.corners === "Square"), "Conflict did not leave a visible unsaved choice");
    } else check(last.saved && !last.refused.length, "Independent choice was refused");
    r.store = { theme: await themeLook(kit, at), funnel: await funnelLook(kit, at) };
    await a.page.reload();
    await answerSettings(a.page, where);
    const wanted = { style: conflict && !shared ? "Soft" : "Solid", corners: conflict ? shared ? "Rounded" : "Pill" : "Square" };
    const right = (look: Row) => look.style === wanted.style && look.corners === wanted.corners;
    await poll(async () => {
      r.panel.reloaded = await shows(a);
      return right(r.panel.reloaded);
    }, "Reload did not show both saved settings");
    check(right(r.panel.reloaded) && right({ ...r.store.theme, ...r.store.funnel }), "Reload or store lost a saved choice");
    check(shared ? !Object.keys(r.store.funnel).length : r.store.theme.style === "Soft" && r.store.theme.corners === "Rounded",
      "Message was written to the wrong owner");
    await visible(a.page, '[data-insp-control$="' + (shared ? "message-after-an-answer/corners" : "short-messages/corners") + '"]').scrollIntoViewIfNeeded();
    await picture(a.page);
    r.canvas = shared ? await canvas(a.page, width) : await previewMessage(a.page);
    r.visitor = await visitorMessage(kit, at, width);
    check(right(r.visitor), "Visitor Thanks disagrees with the saved message");
    if (!shared) check(r.canvas.fill === r.visitor.fill && parseFloat(r.canvas.radius) === r.visitor.radius,
      "Message preview differs from visitor Thanks");
  } finally { await kit.close(); kit.database.close(); }
}
hand("T53.1", "Shared answer message",
  ["Save Solid and Square in separate section windows", h => messages(h, "section", false)],
  ["Save Solid then try Outline in the older window", h => messages(h, "section", true)]);
hand("T53.2", "Funnel short messages",
  ["Save Solid and Square in separate funnel windows", h => messages(h, "funnel", false)],
  ["Save Pill then try Square in the older window", h => messages(h, "funnel", true)]);

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Order { width: Width; trial: 0 | 7 }

const SITE = "https://shop.t61.test", CARDS = "https://api.stripe.com", BEFORE = "https://from.t61.test/";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SUCCESS = "Payment successful!", TOKEN = "fixture-buyer", REF = "price_fixture4", CENTS = 2999;
let buyers = 0;

/** The card company and the app: PriceSide, which also says "trialing" and keeps every request and every confirmation. */
class Cards extends PriceSide {
  readonly sent: string[] = [];
  readonly trials = new Map<string, number>();
  readonly attempts: { how: string; ok: boolean }[] = [];
  readonly wrong: string[] = [];
  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url), form = request.method === "POST" ? new URLSearchParams(await request.clone().text()) : undefined;
    this.sent.push(`${request.method} ${url.origin === CARDS ? "" : url.origin === this.home ? "app" : url.origin}${url.pathname}`);
    const reply = await super.answer(request);
    if (url.origin !== CARDS || !reply.ok) return reply;
    const body = await reply.json() as Any, now = Math.floor(Date.now() / 1000);
    if (form && url.pathname === "/v1/subscriptions") this.trials.set(body.id, Number(form.get("trial_period_days") ?? 0) || Math.max(0, Math.round((Number(form.get("trial_end") ?? 0) - now) / 86_400)));
    for (const sub of body.object === "list" ? body.data : [body]) {
      const days = sub?.object === "subscription" ? this.trials.get(sub.id) : 0;
      if (!days || sub.status === "canceled") continue;
      const end = sub.created + days * 86_400;
      Object.assign(sub, { status: "trialing", trial_start: sub.created, trial_end: end, current_period_end: end });
      if (sub.default_payment_method) sub.pending_setup_intent = null;
      if (sub.latest_invoice && !sub.latest_invoice.amount_due) Object.assign(sub.latest_invoice, { status: "paid", paid: true });
    }
    return Response.json(body, { status: reply.status });
  }
  /** A trial is confirmed with confirmSetup, a charge with confirmPayment; anything else is refused. */
  confirm(how: string, secret: string) {
    if (how === "read") return this.browser("read", secret, false);
    const fits = secret.startsWith("seti") === (how === "confirmSetup");
    if (!fits) { this.wrong.push(`${how} for ${secret.split("_")[0]}`); return { error: { type: "invalid_request_error", message: "Wrong way to confirm." } }; }
    const reply = this.browser("pay", secret, false);
    this.attempts.push({ how, ok: !("error" in reply) });
    return reply;
  }
  bought() {
    return [...(this as Any).subs.values()].filter((sub: Any) => !sub.canceled && sub.intent.status === "succeeded").map((sub: Any) => ({ trial: this.trials.get(sub.id) ?? 0 }));
  }
}

const cardScript = `
window.Stripe = function () {
  const secrets = new WeakMap();
  const confirm = how => o => window.__t61Cards(how, o.clientSecret ?? secrets.get(o.elements));
  const read = secret => window.__t61Cards("read", secret);
  return {
    elements(first) {
      const made = {};
      const elements = { getElement: kind => made[kind] ?? null, update() {}, fetchUpdates: async () => ({}), submit: async () => ({}),
        create(kind) {
          const heard = {}; let root;
          const fire = (name, detail) => (heard[name] || []).forEach(fn => fn(detail));
          const element = { on(name, fn) { (heard[name] ||= []).push(fn); return element; }, once(name, fn) { return element.on(name, fn); },
            off() { return element; }, update() {}, focus() {}, blur() {}, clear() {}, collapse() {}, unmount() { root?.remove(); }, destroy() { root?.remove(); },
            mount(target) {
              root = document.createElement("div");
              if (kind === "payment") root.textContent = "Test card";
              (typeof target === "string" ? document.querySelector(target) : target).append(root);
              setTimeout(() => {
                fire("ready", {});
                if (kind === "expressCheckout") fire("availablepaymentmethodschange", { paymentMethods: { applePay: { available: false }, googlePay: { available: false }, paypal: { available: false } } });
                if (kind === "payment") fire("change", { complete: true, empty: false, value: { type: "card" } });
              }, 0);
            } };
          return made[kind] = element;
        } };
      secrets.set(elements, first?.clientSecret);
      return elements;
    },
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture", type: "card", card: { funding: "credit" } } }),
    createConfirmationToken: async () => ({ confirmationToken: { id: "ctoken_fixture" } }),
    confirmPayment: confirm("confirmPayment"), confirmSetup: confirm("confirmSetup"),
    confirmCardPayment: s => confirm("confirmPayment")({ clientSecret: s }), confirmCardSetup: s => confirm("confirmSetup")({ clientSecret: s }),
    handleNextAction: o => read(o.clientSecret), retrievePaymentIntent: read, retrieveSetupIntent: read,
  };
};`;

/** What a person sees on the page at one moment. */
interface Look { where: string; words: string; success: number; readable: boolean; notice: number; pays: number; plans: number; goOn: boolean; email: boolean; cards: number }
function seen(success: string): Look {
  const g = globalThis as Any, doc = g.document;
  const shown = (el: Any) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length > 0;
  const live = (el: Any) => shown(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true" && !el.closest("[inert]");
  const words = String(doc.body?.innerText ?? "").replace(/\s+/g, " ").trim(), count = (what: string | RegExp) => words.split(what).length - 1;
  const line = [...doc.querySelectorAll("body *")].filter((el: Any) => shown(el) && el.innerText?.includes(success)).at(-1);
  let readable = false;
  if (line) {
    line.scrollIntoView({ block: "center" });
    const box = line.getBoundingClientRect(), style = g.getComputedStyle(line), top = doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    readable = parseFloat(style.fontSize) >= 12 && style.color !== "rgba(0, 0, 0, 0)" && box.left >= 0 && box.right <= g.innerWidth && !!top && (line.contains(top) || top.contains(line));
  }
  const buttons = [...doc.querySelectorAll("button,[role=button]")];
  return { where: g.location.origin + g.location.pathname, words, success: count(success), readable, notice: count(/We[’']re having trouble loading the next step/),
    pays: buttons.filter((el: Any) => shown(el) && (el.matches(".lg-dyn-pay-submit") || /^(Pay|Buy|Subscribe|Start (my |your )?(free )?trial)\b/i.test(el.innerText.trim()))).length,
    plans: [...doc.querySelectorAll("[data-l9-plan]")].filter(shown).length, goOn: buttons.some((el: Any) => live(el) && el.innerText.trim() === "Continue"),
    email: [...doc.querySelectorAll("input[type=email]")].some(shown), cards: count("Test card") };
}

async function terminalShop(browser: Browser, order: Order) {
  const buyer = { id: String(++buyers).padStart(24, "0"), email: `buyer-${buyers}@example.com`, token: TOKEN };
  const side = new Cards([{ appId: "100000000000000000000001", ref: REF, introRef: REF + "first", name: "Four", weeks: 4, price: { regular: CENTS } }], undefined, buyer);
  const sqlite = createDb(), { kv, store } = makeKvStub(), posts: string[] = [], trouble: string[] = [], purchases: string[] = [];
  const state = { open: 0 };
  Object.assign(kv, { list: async ({ prefix = "" } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix)).map(name => ({ name })), list_complete: true, cursor: "" }),
    getWithMetadata: async (key: string, options?: unknown) => ({ value: await (kv as Any).get(key, options), metadata: null, cacheStatus: null }) });
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t61-fixture", CACHE: kv } as unknown as Env;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  const ok = async (method: string, path: string, body?: unknown): Promise<Any> => {
    const { status, json } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    if (status >= 300) throw new Error(`SET-UP: ${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 600)}`);
    return json;
  };
  addSite(sqlite, "t61", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t61', 'shop.t61.test', 'active')").run();
  const { id: offer } = await ok("POST", "/dyn/l8/offers", {
    name: "Club", provider: "stripe", mode: "test", status: "active",
    products: [{ key: "new_1", name: "Four", kind: "subscription", addon: false, regular_cents: CENTS, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 },
      provider_ref: REF, labels: [], trial_days: order.trial }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: {} },
    payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
  });
  for (const [slot, kind] of [["stripe_secret_key", "sk"], ["stripe_publishable_key", "pk"]] as const) await vaultPut(env.DB, env, { kind: "product_offer", id: offer }, slot, [kind, "test", "fixture"].join("_"));
  const four = (await ok("GET", "/dyn/l8/offers/" + offer)).products[0];
  if ((four.trial_days ?? 0) !== order.trial || four.regular_cents !== CENTS) throw new Error("SET-UP: the plan wasn't kept: " + JSON.stringify(four));

  const screen = async (name: string, parts: unknown[]) => (await ok("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
    status: "active", continue_mode: "button", content_json: { components: parts } })).id as number;
  const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  const checkout = (id: string, plans: boolean, payment: boolean) => ({ type: "Checkout", question_id: id, props: { source: { offer }, mode: "buy",
    show: { plans, summary: true, payment, guarantee: false }, plans_look: "theme", price_shown: "total", picked_first: four.key,
    ...(plans && { plan_cards_look: { line_under_button: "Renews at {renews_at} every {period}" } }) } });
  const first = await screen("Email", [words("t61_hello", "Tell us where to write."),
    { type: "EmailInputQuestion", question_id: "t61_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, go("t61_go")]);
  const last = await screen("Membership", [words("t61_words", "Everything is ready for you."),
    checkout("t61_one", true, true), checkout("t61_two", true, true), go("t61_on")]);
  const quote = await ok("POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] });
  await ok("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: [{ section_id: last, position: 0 }] });
  await ok("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
  await ok("PUT", `/funnels/${quote.funnels[0].public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const { id: quoteId } = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t61', ?, 1, 'plans')").run(quoteId);

  const context = await browser.newContext({ viewport: { width: order.width, height: order.width === 390 ? 844 : 900 }, locale: "en-US", serviceWorkers: "block", userAgent: CHROME });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), post = request.method() === "POST";
    if (url.origin === SITE) {
      if (post) posts.push(url.pathname);
      state.open++;
      try {
        const inner = new Request(url, { method: request.method(), headers: { ...await request.allHeaders(), "cf-connecting-ip": "192.0.2.61" }, body: request.method() === "GET" ? undefined : request.postDataBuffer() as Any });
        Object.defineProperty(inner, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
        const reply = await worker.fetch(inner as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never), body = Buffer.from(await reply.arrayBuffer());
        if (reply.status >= 400) trouble.push(`${request.method()} ${url.pathname} ${reply.status} ${body.toString().slice(0, 160)}`);
        const headers: Record<string, string> = {};
        for (const [name, value] of reply.headers) if (name !== "content-security-policy") headers[name] = name in headers ? headers[name] + "\n" + value : value;
        await route.fulfill({ status: reply.status, headers, body }).catch(() => {});
      } catch (error) { trouble.push(`crashed ${url.pathname} ${String(error)}`); await route.abort().catch(() => {}); } finally { state.open--; }
      return;
    }
    if (url.href === BEFORE) return route.fulfill({ contentType: "text/html", body: "<!doctype html><p>The page before</p>" });
    if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
    if (url.origin !== side.home) return route.abort();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
    return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
  });
  await page.exposeFunction("__t61Cards", async (how: string, secret: string) => {
    return side.confirm(how, secret);
  });
  await page.exposeFunction("__t61Purchase", () => { purchases.push("purchase"); });
  page.on("pageerror", error => trouble.push("page error " + error.message));
  await page.addInitScript(() => { const g = globalThis as Any; if (g.top === g) g.addEventListener("purchase", () => g.__t61Purchase()); });
  const visit = await mintTestToken((await testVisitSecret(env))!, quoteId, { test: true }, Math.floor(Date.now() / 1000));

  const look = () => page.evaluate(seen, SUCCESS);
  const enter = async () => {
    const box = page.locator("input[type=email]:visible").first();
    await box.waitFor();
    await box.fill(buyer.email);
    await page.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true }).first().click();
  };
  return {
    page, side, posts, trouble, state, enter, look,
    lists: () => ({ charges: side.charges.map(one => one.cents), subscriptions: side.bought(), attempts: side.attempts.filter(one => one.ok).map(one => one.how), purchases: purchases.length }),
    /** Until the words have stood still for 1.5 seconds with no request on its way; at least 2.5 and at most 15 seconds. */
    async quiet() {
      const start = Date.now();
      for (let words = "", since = start; Date.now() - start < 15_000; await page.waitForTimeout(100)) {
        const now = await look().then(one => one.words, () => "");
        if (now !== words || state.open) { words = now; since = Date.now(); }
        if (Date.now() - since > 1500 && Date.now() - start > 2500) break;
      }
      return look();
    },
    async open() {
      await page.goto(BEFORE);
      await page.goto(`${SITE}/lg/plans?lg_test=${encodeURIComponent(visit)}`);
      await enter();
      const forms = 2;
      for (const end = Date.now() + 15_000; ; await page.waitForTimeout(100)) {
        const now = await look();
        if (now.cards === forms && now.pays === forms && await page.locator(".lg-dyn-pay-submit:visible:enabled").count() === forms) break;
        if (Date.now() > end) throw new Error(`SET-UP: the checkout never stood ready: ${JSON.stringify(now)}; trouble: ${trouble.join("; ")}; unknown: ${side.unknown.join(", ")}; ${side.sent.join(", ")}`);
      }
      return this.quiet();
    },
    async close() { await context.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sqlite.close(); },
  };
}
type Shop = Awaited<ReturnType<typeof terminalShop>>;
const sentAgain = (shop: Shop, posts: number, sent: number, tries: number) => [...shop.posts.slice(posts).filter(path => path === "/lg/auction" || path.endsWith("/finalize")),
  ...shop.side.sent.slice(sent).filter(line => /^POST \/v1\/(subscriptions|payment_intents|setup_intents)$|\/(confirm|pay)$/.test(line)), ...shop.side.attempts.slice(tries).map(one => one.how)];

async function terminal({ width, r, check, picture }: Hands, trial: 0 | 7) {
  const browser = await chromium.launch();
  let shop: Shop | undefined;
  try {
    const s = shop = await terminalShop(browser, { width, trial });
    const before = await s.open();
    check(before.pays === 2 && before.cards === 2, "Both checkouts must be ready");
    await payCard(s.page);
    await poll(async () => (await s.look()).success || /Thanks for your answers|find a match/i.test(await body(s.page)),
      "Payment never reached a result");
    const paid = await s.quiet();
    r.visitor = { paid };
    const confirmed = (v: Look) => v.success === 1 && v.readable && !v.pays && !v.cards && !v.plans &&
      !/Thanks for your answers|find a match|\$\s?\d|order summary|Renews at|every 4 weeks|due today/i.test(v.words);
    check(confirmed(paid), "Expected one readable confirmation and no second checkout");
    await picture(s.page);
    const from = [s.posts.length, s.side.sent.length, s.side.attempts.length] as const;
    if (!trial) {
      await s.page.goBack({ waitUntil: "commit" });
      const back = await s.quiet();
      r.visitor.back = { destination: back.where, email: back.email, payButtons: back.pays, success: back.success };
      check(!back.pays, "Back allowed a second payment");
      if (back.email) {
        await s.enter();
        const again = await s.quiet();
        r.visitor.sameEmail = again.words;
        check(confirmed(again), "Same buyer offered the plan again");
      } else if (!back.where.startsWith(SITE)) await s.page.goForward({ waitUntil: "load" });
    }
    await s.page.reload();
    const reloaded = await s.quiet();
    r.visitor.reloaded = reloaded;
    check(confirmed(reloaded), "Reload lost the paid state");
    const lists = s.lists();
    r.store = { ...lists, resubmitted: sentAgain(s, ...from) };
    check(!s.side.wrong.length && !r.store.resubmitted.length && lists.charges.join() === (trial ? "" : "2999") &&
      lists.subscriptions.length === 1 && lists.subscriptions[0]?.trial === trial && lists.purchases === 1 &&
      lists.attempts.join() === (trial ? "confirmSetup" : "confirmPayment"), "Wrong bill, trial, purchase count or duplicate submission");
  } finally { await shop?.close(); await browser.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); }
}
hand("T61.1", "Last checkout confirmation",
  ["Pay once, go Back and reload the successful end", h => terminal(h, 0)],
  ["Start a seven day trial and reload confirmation", h => terminal(h, 7)]);

async function payAgain({ width, r, check, picture }: Hands, exit: boolean) {
  const v = await payPro({ exit, width });
  const p = v.page;
  try {
    await size(p, width);
    await v.toPay(p);
    const firstLoad = await p.evaluate(() => performance.timeOrigin);
    await button(p, PAY).tap();
    await v.atShop(p);
    check(v.openings.length === 1 && !v.charges.length, "First opening should be unpaid");
    await p.goBack({ waitUntil: "commit" });
    await p.waitForURL(url => url.pathname === "/lg/plans", { waitUntil: "commit" });
    await v.toPay(p, true);
    r.visitor = { fresh: await p.evaluate(() => performance.timeOrigin) !== firstLoad, returned: (await body(p)).slice(0, 210) };
    check(r.visitor.fresh, "Back did not load a fresh document");
    const label = exit ? LOWER : PAY;
    if (exit) {
      const claim = button(p, "Claim");
      await claim.waitFor();
      await says(p, "Stay");
      await poll(async () => await v.stays(p) > 0, "Stay did not become visible");
      r.visitor.offers = await v.stays(p);
      check(r.visitor.offers === 1 && await button(p, "No thanks").isVisible(), "Stay failed to open exactly once");
      await claim.tap();
      await claim.waitFor({ state: "hidden" });
      check(!await button(p, PAY).isVisible(), "Original price remained after Claim");
    }
    const pay = button(p, label);
    await pay.waitFor();
    await poll(() => pay.isEnabled(), "Returned checkout did not enable Pay");
    r.visitor.ready = await pay.innerText();
    check(v.openings.length === 1 && !v.charges.length, "Shop reopened without a press");
    await pay.scrollIntoViewIfNeeded();
    await picture(p);
    if (!exit) v.line.delay = 3000;
    const box = (await pay.boundingBox())!;
    const tap = () => p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await tap();
    if (!exit) { await pause(80); await tap(); }
    await v.atShop(p);
    await within(v.quiet(), "PayPro to settle");
    const facts = v.facts();
    r.store = { ...facts, coupon: v.issued[1]?.url.searchParams.get("coupon-code-to-add"), problems: v.replacement(exit ? COUPON : null) };
    r.visitor.sameTab = p.url() === v.issued[1]?.url.href && p.context().pages().length === 1;
    check(r.visitor.sameTab && facts.issued === 2 && facts.openings === 2 && !r.store.problems.length, "Incorrect replacement or new tab");
    check(facts.purchases === 0 && facts.charges.join() === (exit ? "12.49 USD" : "24.99 USD"), "Duplicate event or incorrect PayPro charge");
  } finally { await v.close(); await closeBrowser(); }
}
hand("T65.1", "PayPro same tab return", ["Pay, go Back and tap Pay twice during a slow reply", h => payAgain(h, false)]);
hand("T65.2", "PayPro return discount", ["Pay, go Back, claim Stay and pay the lower price", h => payAgain(h, true)]);

hand("T73.1", "Library short messages", ["Choose Square and tap the centre of Save one change", async ({ width, r, check, picture }) => {
  const kit = await openKit({ seedOffers: false, hasTouch: true });
  try {
    const at = await place(kit, 6);
    const path = "/themes/" + at.theme;
    await kit.send("PATCH", path, { dyn: { toast: { style: "solid", corner: "pill", place: "top" } } }, { "X-Look-Version": "1" });
    const p = await kit.open(width, height(width));
    await size(p, width);
    const writes: number[] = [];
    p.on("response", res => {
      if (res.request().method() !== "GET" && new URL(res.url()).pathname.endsWith(path)) writes.push(res.status());
    });
    const chosen = (key: string) => visible(p, '[data-insp-control$="short-messages/' + key + '"] [aria-pressed=true]').getAttribute("data-insp-option");
    await p.goto(EDITOR + "/admin/leadgen/themes?theme=" + at.theme);
    await defaults(p);
    await poll(async () => await chosen("corners") === "Pill", "Initial pill shape not loaded");
    await visible(p, '[data-insp-control$="short-messages/corners"] [data-insp-option=Square]').tap();
    const save = p.locator("[data-insp-host-save]:visible").filter({ hasText: /^Save 1 change$/ });
    await save.waitFor();
    await p.evaluate("document.fonts.ready.then(() => true)");
    await save.scrollIntoViewIfNeeded();
    let last = "", since = Date.now();
    await poll(async () => {
      const pos = JSON.stringify(await save.boundingBox());
      if (pos !== last) { last = pos; since = Date.now(); }
      return Date.now() - since >= 500;
    }, "Save did not stop moving");
    const spot = await save.evaluate((el: any) => {
      const d = el.ownerDocument, box = el.getBoundingClientRect();
      let free = 0;
      for (let x = 1; x < 10; x++) for (let y = 1; y < 10; y++) {
        if (el.contains(d.elementFromPoint(box.x + box.width * x / 10, box.y + box.height * y / 10))) free++;
      }
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, free: Math.round(free / 0.81) };
    });
    r.save = { freePercent: spot.free, writes };
    check(!writes.length && spot.free >= 90, "Save was covered or change saved before tapping");
    await p.touchscreen.tap(spot.x, spot.y);
    r.save.status = await p.locator("[data-insp-host-status]:visible").filter({ hasText: /^Saved\.$/ }).innerText();
    await p.locator('.tm-library-nav [aria-current="page"]').filter({ hasText: /^Library$/ }).waitFor();
    r.store = (await kit.send("GET", path)).item.dyn.toast;
    await p.reload();
    await defaults(p);
    await poll(async () => {
      r.panel = { corners: await chosen("corners"), style: await chosen("style"), position: await chosen("position") };
      return r.panel.corners === "Square";
    }, "Square missing after reload");
    check(writes.join() === "200" && r.store.corner === "square" && r.store.style === "solid" && r.store.place === "top" &&
      r.panel.style === "Solid" && r.panel.position === "Top of the screen", "Save changed other settings or wrote more than once");
    r.canvas = await previewMessage(p);
    await picture(p);
    r.visitor = await visitorMessage(kit, at, width);
    check(parseFloat(r.canvas.radius) <= 4 && r.canvas.position === "top" && r.visitor.corners === "Square" &&
      r.visitor.style === "Solid" && r.visitor.position === "top", "Saved message rendered with a different look");
  } finally { await kit.close(); kit.database.close(); }
}]);

// T20 caches successful writes. For this shop the first failed creation also
// reserves its key, even if the failure happened before a schedule existed.
function schedules({ side, page }: Club) {
  const answer = side.answer.bind(side);
  const attempts: { key: string; status: number; paid: boolean }[] = [];
  const browser: BrowserRequest[] = [];
  page.context().on("request", r => browser.push(r));
  let delay = false, delayed: Promise<void> | undefined, expires = 0;
  const error = () => Response.json({ error: { type: "api_error", message: "An unknown error occurred" } }, { status: 500 });
  vi.spyOn(side, "answer").mockImplementation(async request => {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/subscription_schedules") return answer(request);
    const key = request.headers.get("Idempotency-Key") ?? "", first = !attempts.length;
    const attempt = { key, status: 0, paid: !!side.paidAt };
    attempts.push(attempt);
    const wait = delay;
    delay = false;
    if (first) expires = Date.now() + DAY * 1000;
    const replay = key && key === attempts[0]!.key && Date.now() < expires;
    const response = first || replay ? error() : await answer(request);
    attempt.status = response.status;
    if (wait) {
      delayed = new Promise<void>(done => setTimeout(done, 2000));
      await delayed;
    }
    return response;
  });
  function serverOnly() {
    const keys = attempts.map(a => a.key).filter(Boolean);
    return !browser.some(r => {
      const url = r.url();
      if (new URL(url).pathname.includes("/subscription_schedules")) return true;
      const sent = [url, ...Object.values(r.headers()), r.postData() ?? ""];
      return keys.some(key => sent.some(value => value.includes(key) || value.includes(encodeURIComponent(key))));
    });
  }
  // Identify replays in failures without printing keys or card data.
  const replies = () => attempts.map(a => `key #${attempts.findIndex(b => b.key === a.key) + 1} → ${a.status}`).join(", ");
  return { attempts, holdNext() { delay = true; }, delayed: () => delayed, serverOnly, replies };
}

hand("T73.2", "Weekly plan payment retry", ["Pay 6.99 and double tap Try again after schedule failure", async ({ width, r, check, picture }) => {
  const text = "$6.99 for one week, then $24.99 every four weeks.";
  const shop = await openClub({ spring: false, text, trialDays: 0, width, hasTouch: true, fullScreens: true });
  const { page, side } = shop, company = side.cardCompany;
  const log = schedules(shop);
  try {
    await size(page, width);
    await typeIn(page.getByRole("textbox"), shop.email);
    await button(page, "Continue").tap();
    await says(page, text);
    await says(page, "Test card");
    await button(page, "Pay $6.99").tap();
    const retry = button(page, "Try again"), thanks = page.getByText(THANKS, { exact: true });
    await retry.waitFor();
    r.visitor = { afterFailure: await body(page) };
    const original = company.subs[0]!;
    const bills = () => company.charges.map(b => [Math.floor((b.at - original.start) / DAY), b.cents, b.currency, b.price]);
    r.store = { firstBills: bills(), firstSchedules: company.schedules.length, replies: log.replies() };
    check(!await thanks.isVisible() && log.attempts[0]?.status === 500 && !company.schedules.length && original?.card &&
      company.charges.length === 1 && company.charges[0]?.cents === 699, "Expected one bill, a failed schedule and no Thanks");
    await retry.scrollIntoViewIfNeeded();
    const box = (await retry.boundingBox())!;
    const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    log.holdNext();
    await tap();
    await pause(80);
    await tap();
    await thanks.waitFor();
    await log.delayed();
    r.visitor.confirmed = await body(page);
    await picture(page);
    company.settle(original.start + 46 * DAY - 1);
    Object.assign(r.store, { bills: bills(), subscriptions: company.subs.length, schedules: company.schedules.length,
      state: original.state, replies: log.replies(), serverOnly: log.serverOnly() });
    check(company.subs.length === 1 && company.subs[0] === original && company.schedules.length === 1 &&
      company.schedules[0]?.sub === original && original.state === "running", "Retry replaced or duplicated the subscription or schedule");
    check(JSON.stringify(bills()) === JSON.stringify([[0,699,"usd","price_A"],[7,2499,"usd","price_B"],[35,2499,"usd","price_B"]]),
      "Wrong bills through day forty five");
    check(log.delayed() && log.serverOnly() && log.attempts.every(x => x.paid && x.key) &&
      log.attempts[1]?.key !== log.attempts[0]?.key && !company.beyond.length && !side.unknown.length,
      "Schedule retry reused failed key, exposed a key or sent an unexpected request");
  } finally { await log.delayed(); await shop.close(); await closeClub(); }
}]);
