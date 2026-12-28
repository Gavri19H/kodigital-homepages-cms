import { mkdir } from "node:fs/promises";
import { isDeepStrictEqual as same } from "node:util";
import { it, vi } from "vitest";
import { chromium, type Page, type Locator } from "playwright";
import { startPartners } from "./helpers/kit/partners";
import { startFunnels, END } from "./helpers/kit/funnel";
import { startVisitors } from "./helpers/kit/visitor";
import { openKit, EDITOR, VISITOR } from "./helpers/t02-nothing-lost";
import { DAY } from "./helpers/t20-card-company";
import { openShop, closeBrowser, THANKS as trialThanks } from "./helpers/t20-shop";
import { openStage as leadStage } from "./helpers/dyn-t14-stage";
import { openCheckout, closeBrowser as closeCheckout } from "./helpers/t43-checkout";
import { chooseElement, openParents } from "./helpers/part-style";
import { next, words as textBlock, setUp, type SetUp } from "./helpers/t37-set-up";
import { operator } from "./helpers/t37-operator";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { saveSection, waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { chooseOption } from "./helpers/shop-panel";
import { openPlace } from "./helpers/quote-tabs";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { startSales, type Store } from "./helpers/t56-sales";
import { openClub, closeBrowser as closeClub, THANKS as clubThanks } from "./helpers/dyn-t64-club";
import { BUYER, GO, openShop as accountShop, closeBrowser as closeAccount, type Setup as AccountSetup } from "./helpers/t28-shop";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import worker from "../src/index";
import admin from "../src/admin/router";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";
import { cardScript, PriceSide, READER, memoryKv } from "./helpers/t07-checkout";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Width = 390 | 1280;
type Row = Record<string, any>;
type Reading = { save: any; panel: any; store: any; canvas: any; visitor: any };
type Hand = {
  width: Width; r: Reading;
  check(ok: unknown, why: string): void;
  picture(page: Page): Promise<void>;
};
const clean = (v: unknown) => String(v instanceof Error ? v.message : v).replaceAll("|", "/").replace(/\s+/g, " ").trim();
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function poll(test: () => Promise<unknown>, why: string) {
  for (const end = Date.now() + 15_000; !await test();) {
    if (Date.now() >= end) throw Error(why);
    await pause(100);
  }
}
const viewport = (width: Width) => ({ width, height: width === 390 ? 844 : 900 });
function windowAt(page: Page) {
  page.setDefaultTimeout(15_000);
  page.setDefaultNavigationTimeout(15_000);
  return page;
}
// T20 and T43 open checkout before returning the page. Size their private
// browser contexts before navigation so the first paint uses this screen too.
async function fixedWidthShop<T>(width: Width, open: () => Promise<T>) {
  const launch = chromium.launch.bind(chromium);
  const restore: (() => void)[] = [];
  const launches = vi.spyOn(chromium, "launch").mockImplementation(async options => {
    const browser = await launch(options);
    const create = browser.newContext.bind(browser);
    const contexts = vi.spyOn(browser, "newContext").mockImplementation(settings =>
      create({ ...settings, viewport: viewport(width) }));
    restore.push(() => contexts.mockRestore());
    return browser;
  });
  try { return await open(); }
  finally {
    launches.mockRestore();
    for (const undo of restore) undo();
  }
}

function task(id: string, name: string, screen: string, pressed: string, act: (hand: Hand) => Promise<void>,
  extra: [string, string, (hand: Hand) => Promise<void>][] = []) {
  for (const width of [390, 1280] as const) {
    it([id, width, name].join(" "), async () => {
      const failures: string[] = [];
      const steps: typeof extra = [[screen, pressed, act], ...extra];
      let photographed = false;
      for (const [screen, pressed, act] of steps) {
        const r: Reading & { ERROR?: string } = { save: null, panel: null, store: null, canvas: null, visitor: null };
        const errors: string[] = [];
        const check = (ok: unknown, why: string) => { if (!ok) errors.push(clean(why)); };
        async function picture(page: Page) {
          if (photographed || !process.env.DESIGN_PICS) return;
          await mkdir(process.env.DESIGN_PICS, { recursive: true });
          await page.screenshot({ path: process.env.DESIGN_PICS + "/" + id + "-" + width + ".png" });
          photographed = true;
        }
        try { await act({ width, r, check, picture }); }
        catch (error) { errors.push("Could not finish " + clean(error)); }
        if (errors.length) r.ERROR = errors.join(", ").slice(0, 480);
        const prefix = ["HAND", id, screen, width, pressed].map(clean).join("|") + "|";
        const line = () => prefix + JSON.stringify(r, (_key, value) => value === undefined ? null : value).replaceAll("|", "\\u007c");
        if (Buffer.byteLength(line()) > 2850) {
          for (const key of Object.keys(r) as (keyof typeof r)[]) {
            const value = JSON.stringify(r[key]);
            if (value && Buffer.byteLength(value) > 350) r[key] = clean(value).slice(0, 135) + "…";
          }
        }
        process.stdout.write(line() + "\n");
        if (r.ERROR) failures.push(screen + " " + r.ERROR);
      }
      if (failures.length) throw Error(failures.join("\n"));
    }, 150_000);
  }
}

// A new local site and two recording partners for every window.
async function questions({ width, r, check, picture }: Hand, failMoments: boolean) {
  const partners = await startPartners({ hears: { kind: "moments" }, buyer: { kind: "lead" } });
  try {
    const funnels = await startFunnels(partners);
    try {
      const visitors = await startVisitors(partners);
      try {
        const f = await funnels.make({
          first: { name: "One", key: "word", asks: "text", skip: true },
          funnels: { A: [{ name: "Two", key: "two", asks: "text" }, { name: "Three", key: "three", asks: "text" }] }
        });
        const v = await visitors.open(f, { width });
        windowAt(v.page);
        const see = (name: string) => poll(async () => await v.screen() === name, "Missing screen " + name);
        await see("One");
        await v.quiet();
        if (failMoments) partners.tell("hears", { status: 503 });
        const secret = "Quillmarrow";
        await v.type(secret);
        const at = await v.tap("Skip");
        for (const [screen, answer] of [["Two", "Tamberlyn"], ["Three", "Wexcombe"]] as const) {
          await see(screen);
          await v.type(answer);
          await v.tap("Continue");
        }
        await v.untilWords(END);
        r.visitor = { final: await v.page.getByText(END).first().innerText() };
        await picture(v.page);
        await v.leave();
        const lines = v.lines().filter(l => l.at >= at && ["hears", "buyer"].includes(l.to));
        const requests = lines.filter(l => l.what === "arrived");
        const leads = requests.filter(l => l.to === "buyer");
        const leaks = lines.filter(l => /sent|arrived/.test(l.what) && JSON.stringify(l).toLowerCase().includes(secret.toLowerCase()));
        const trace = lines.filter(l => l.to === "hears" && l.body.includes("Tamberlyn"));
        Object.assign(r.visitor, {
          partnerRequests: requests.length, leads: leads.map(l => l.body.slice(0, 220)),
          skippedValueFound: leaks.map(l => l.to), secondAnswer: trace.slice(0, 12).map(l => [l.at - at, l.what, l.note])
        });
        check(!leaks.length, "Skipped text reached a partner");
        check(leads.length === 1 && ["Tamberlyn", "Wexcombe"].every(s => leads[0]!.body.includes(s)), "Expected one lead with both later answers");
        check(["Tamberlyn", "Wexcombe"].every(s => requests.some(l => l.to === "hears" && l.body.includes(s))), "Later moments missing");
        if (failMoments) {
          for (const what of ["sent", "arrived", "answered", "got"])
            check(trace.some(l => l.what === what && (!["answered", "got"].includes(what) || l.note === "503")), "Missing partner trace for " + what);
        }
      } finally { await visitors.close(); }
    } finally { await funnels.close(); }
  } finally { await partners.close(); }
}
task("T11.1", "Typed then skipped", "Three visitor questions",
  "Type Quillmarrow and press Skip then answer both remaining questions and Continue", h => questions(h, false));

task("T15.1", "Partner log", "Visitor and test partners",
  "Skip typed text and continue twice while the moments partner returns 503", h => questions(h, true));
async function reveal(control: Locator) {
  await control.waitFor({ state: "attached" });
  const page = control.page();
  const tab = control.locator("xpath=ancestor::*[@data-insp-tab][1]");
  if (await tab.count()) {
    const label = await tab.getAttribute("data-insp-tab");
    const button = page.locator('[data-insp-tab-btn="' + label + '"]:visible').first();
    if ((await button.getAttribute("aria-selected")) !== "true") await button.click();
  }
  const groups = control.locator("xpath=ancestor::details");
  for (const group of await groups.all()) {
    if ((await group.getAttribute("open")) === null) await group.locator(":scope > summary").click();
  }
  await control.waitFor({ state: "visible" });
  return control;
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
      if (!match) await pause(200);
      last = JSON.stringify(shot);
      return match;
    },
    "no stable canvas",
  );
  return result!;
}

const words = (p: Page | Locator, text: string) => p.getByText(text, { exact: true }).filter({ visible: true }).first();
const body = async (p: Page) => clean(await p.locator("body").innerText());
async function counter(p: Page) {
  await p.locator(".builder-menu summary:visible").first().click();
  await words(p, "Funnel screens").click();
  const row = p.locator("[data-insp-screen=screen-settings]:visible").first();
  const group = p.locator("summary:visible").filter({ hasText: "Flow and screens" }).first();
  await row.or(group).first().waitFor();
  if (!await row.isVisible()) await group.click();
  await row.click();
  const panel = p.locator("[data-insp-entry=screen-settings]:visible").first();
  await words(panel, "Look").click();
  return reveal(panel.locator('[aria-label="Counter number"]').first());
}
async function part(p: Page, id: string) {
  const rows = p.locator("[data-outline-row]:visible");
  const layers = p.locator('[data-rail-tab="layers"]:visible').first();
  await rows.or(layers).first().waitFor();
  if (!await rows.count()) await layers.click();
  await p.locator('[data-outline-qid="' + id + '"] [data-outline-row]:visible').first().click();
}
task("T16.1", "Save while typing", "Screen settings and text",
  "Edit text and Counter number to 12, Save for all, type 16 during Save and save again",
  async ({ width, r, check, picture }) => {
    const kit = await openKit({ ordinaryBrowser: true });
    try {
      const q = await kit.quote("Two edits", [1, 2].map(i => ({ headline: "Screen " + i, parts: [
        { type: "TextBlock", question_id: "t" + i, props: { role: "body", text: "Words" } },
        { type: "ContinueButton", question_id: "b" + i, props: { label: "Continue" } }
      ] })));
      kit.live(q);
      const section = q.sections[0]!, text = "Words and more";
      const url = EDITOR + "/admin/leadgen/sections/" + section + "/edit?quote_id=" + q.id + "&funnel=" + q.funnel;
      const flow = "/dyn/l12/flow?quote_id=" + q.id;
      const stored = async () => ({
        text: kit.stored(section)[0]?.props.text,
        counter: (await kit.send("GET", flow)).settings?.screens?.find((s: Row) => s.section === section)?.counter_number
      });
      const p = windowAt(await kit.open(width));
      await p.goto(url);
      await part(p, "t1");
      await (await reveal(p.locator('[data-insp-control="part-text/content/text"] textarea').first())).fill(text);
      const number = await counter(p);
      await number.fill("12");
      await number.press("Tab");
      let release!: () => void, held = false;
      const gate = new Promise<void>(done => { release = done; });
      r.save = [];
      await p.route("**/sections/" + section, async route => {
        const req = route.request();
        if (req.method() !== "PATCH") return route.fallback();
        const res = await kit.ask(new URL(req.url()).pathname, { method: "PATCH", headers: req.headers(), body: req.postData() });
        r.save.push(res.status);
        held = true;
        await gate;
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
      });
      const save = async () => {
        await p.locator("#lg-section-save").click();
        await p.locator("[data-insp-save-all]:visible").click();
      };
      const wrote = () => p.waitForResponse(res => new URL(res.url()).pathname.endsWith("/dyn/l12/flow") && res.request().method() !== "GET");
      const first = wrote();
      first.catch(() => {});
      try {
        await save();
        await poll(async () => held, "Section was never submitted");
        if (!await number.isVisible()) await counter(p);
        await number.click();
        await number.press("ControlOrMeta+a");
        await number.pressSequentially("16", { delay: 30 });
      } finally { release(); }
      r.save.push((await first).status());
      const dirty = p.locator('[data-studio-dirty-indicator][data-dirty="true"]:visible');
      await poll(async () => await p.locator("#lg-section-save").isEnabled(), "Save remained disabled");
      r.store = { first: await stored() };
      r.panel = { pending: await number.inputValue(), dirty: await dirty.isVisible(),
        saved: await p.locator("[data-insp-save-status]:visible").filter({ hasText: /^Saved\.$/ }).isVisible() };
      check(r.store.first.counter === 12 && r.store.first.text === text, "First save mixed two edits");
      check(r.panel.pending === "16" && r.panel.dirty && !r.panel.saved, "Later edit should still be unsaved");
      const [second] = await Promise.all([wrote(), save()]);
      r.save.push(second.status());
      await dirty.waitFor({ state: "hidden" });
      r.store.second = await stored();
      await p.reload();
      r.canvas = await canvas(p, width);
      r.panel.reopened = await (await counter(p)).inputValue();
      check(r.save.every((n: number) => n >= 200 && n < 300) && r.panel.reopened === "16" && r.store.second.counter === 16, "Second save lost the counter");
      check(r.canvas.text.includes(text) && r.store.second.text === text, "Edited words missing after reload");
      await picture(p);
      const v = windowAt(await kit.open(width));
      await v.goto(VISITOR + "/lg");
      await words(v, text).waitFor();
      r.visitor = (await body(v)).slice(0, 180);
    } finally { await kit.close(); }
  });

task("T20.1", "Trial before renewal", "One week checkout",
  "See the plan and pay for one week with seven free days", async ({ width, r, check, picture }) => {
    try {
      const shop = await fixedWidthShop(width, () => openShop("A", 7));
      try {
        const { side, page } = shop;
        windowAt(page);

        await words(page, "Test card").waitFor();
        const pay = payButton(page);
        r.visitor = { checkout: (await body(page)).slice(0, 280) };
        await pay.click();
        await words(page, trialThanks).waitFor();
        r.visitor.receipt = await words(page, trialThanks).innerText();
        await picture(page);
        const company = side.cardCompany;
        company.settle(side.paidAt + 120 * DAY);
        const charges = company.charges.map(c => [Math.round((c.at - side.paidAt) / DAY * 100) / 100, c.cents]);
        r.store = { dayAndCents: charges, schedules: company.schedules.length, refused: company.refused };
        check(side.paidAt > 0 && !company.beyond.length && company.schedules.length === 1, "Expected one supported schedule");
        check(same(charges, [[7, 699], [14, 2499], [42, 2499], [70, 2499], [98, 2499]]), "Trial or renewal charges changed");
      } finally { await shop.close(); }
    } finally { await closeBrowser(); }
  });

task("T32.1", "Reload and Continue", "Visitor offers",
  "Enter the email and Continue then reload and Continue with the same answer", async ({ width, r, check, picture }) => {
    // The stage exposes only full-page pictures. Keep the launched browser for a viewport picture.
    const launch = vi.spyOn(chromium, "launch");
    try {
      const stage = await leadStage();
      try {
        const browser = await launch.mock.results.at(-1)!.value;
        const f = await stage.funnel({ partners: ["A", "B", "C"], engine: "newer", answerAfterMs: 0 });
        const email = "walker@example.com";
        const v = await stage.visitor(f, email, width);
        const page = windowAt(browser.contexts()[0]!.pages()[0]!);
        const rounds: Row[] = r.visitor = [];
        for (const again of [false, true]) {
          if (again) await v.reload();
          const start = v.line.tries.length;
          await v.answerAndContinue();
          const seen = await v.seesOffers();
          await stage.quiet();
          const sent = v.line.tries[start]!;
          rounds.push({ firstPartnerOffers: seen.fromTryOfA, secondPartnerVisible: seen.hasCardOfB,
            links: seen.clickLinks.length, auction: JSON.parse(sent.answer!).auction_result_id });
          check(same(seen.fromTryOfA, [1]) && seen.hasCardOfB && seen.clickLinks.length >= 2, "Original offers did not appear");
        }
        const tries = v.line.tries;
        r.store = { "answers sent to partners": f.partnerAnswers(), auctions: await f.auctionsInLog() };
        check(tries[0]?.sid && tries[0].sid === tries.at(-1)?.sid && tries[0].body.funnel_attempt_id !== tries.at(-1)?.body.funnel_attempt_id, "Expected a new attempt in the same visit");
        check(rounds[0]!.auction && rounds[0]!.auction === rounds[1]!.auction && r.store.auctions === 1, "Expected the original auction");
        check(same(r.store["answers sent to partners"], { A: [email], B: [email], C: [email] }), "Each partner should get just one lead");
        await picture(page);
      } finally { await stage.close(); }
    } finally { launch.mockRestore(); }
  });
function watchCheckout() {
  type Node = any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const w = globalThis as Node, doc = w.document;
  if (w.top !== w) return;
  const visible = (e: Node) => e.getClientRects().length && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const all = (selector: string) => [...doc.querySelectorAll(selector)].filter(visible);
  const words = (e: Node): string => (e?.innerText ?? "").trim().replace(/\s+/g, " ");
  const look = () => {
    const button = all(".lg-dyn-pay-submit").find(e => !e.matches(":disabled,[aria-disabled=true]") &&
      !e.closest("[inert]") && w.getComputedStyle(e).pointerEvents !== "none");
    if (!button) return null;
    const plans = all("[data-l9-plan]");
    const picked = plans.filter(e => e.matches('[aria-checked=true],[aria-selected=true]')).map(words);
    const total = all("[data-l9-total]")[0];
    // Read from the Summary or Pay heading to the total, excluding the picker.
    const lines: string[] = doc.body.innerText.split("\n").map((s: string) => s.trim()).filter(Boolean);
    const start = lines.findIndex(s => s === "Order details" || s === "Payment details"), end = lines.findIndex(s => s.startsWith("Total today"));
    return { picked, summary: start >= 0 && end > start ? lines.slice(start + 1, end) : [],
      total: words(total), pay: words(button) };
  };
  w.readCheckout = look;
  const record = () => { w.firstPayable ??= look(); };
  new w.MutationObserver(record).observe(doc, { childList: true, attributes: true, characterData: true, subtree: true });
  const frame = () => { record(); if (!w.firstPayable) w.requestAnimationFrame(frame); };
  frame();
}

const payButton = (p: Page) => p.locator(".lg-dyn-pay-submit:visible:enabled").first();
async function checkout({ width, r, check, picture }: Hand, decline: boolean) {
  try {
    const shop = await fixedWidthShop(width, () => openCheckout(decline ? { look: "dim", fault: "decline" } : { watchCheckout, late: false }));
    try {
      const { page, side } = shop;
      windowAt(page);

      const field = page.locator("input:visible").first();
      await field.fill("buyer@example.com");
      await field.press("Tab");
      await poll(async () => page.evaluate(() => (globalThis as any).performance.getEntriesByType("resource").some((e: any) => e.name.includes("/lg/dyn/l8/offer") && e.responseEnd > 0)),
        "Price list did not arrive");
      await page.getByRole("button", { name: "Continue", exact: true }).tap();
      const pay = payButton(page);
      await pay.waitFor();
      if (!decline) {
        await poll(async () => page.evaluate(() => !!(globalThis as any).firstPayable), "No enabled Pay was visible");
        const first = await page.evaluate(() => (globalThis as any).firstPayable);
        r.visitor = { first };
        check(first.picked.length === 1 && /\bB\b/.test(first.picked[0]) && first.summary.includes("B") &&
          !first.summary.includes("A") && first.total === "Total today: $6.99" && first.pay === "Pay $6.99", "Pay and Summary should both follow B");
        await picture(page);
        await pay.tap();
        await words(page, "Thanks").waitFor();
        r.visitor.receipt = await words(page, "Thanks").innerText();
        r.store = { charges: side.charges, prices: side.paidSubscriptions.map(s => s.price) };
        check(same(side.charges, [{ way: "card", currency: "usd", cents: 699 }]) &&
          same(r.store.prices, [side.plans.find(p => p.name === "B")?.ref]), "Untouched Pay should buy B once");
      } else {
        r.visitor = { before: await pay.innerText() };
        await pay.tap();
        const retry = page.getByRole("button", { name: /^try again$/i });
        await retry.waitFor();
        r.visitor.decline = (await body(page)).slice(-260);
        await retry.tap();
        const card = page.getByLabel("Test card", { exact: true });
        await card.tap();
        r.visitor.tapped = await card.getAttribute("data-tapped");
        r.visitor.restored = await pay.innerText();
        await pay.tap({ trial: true });
        r.store = { intents: side.intentIds, confirmations: shop.confirmations, charges: side.charges };
        check(r.visitor.tapped === "yes" && r.visitor.restored === "Pay $12.99", "Card or Pay still blocked");
        check(shop.intentRequests.length === 1 && side.intentIds.length === 1 && same(shop.confirmations, side.intentIds) && !side.charges.length, "Retry started another payment");
        await picture(page);
      }
    } finally { await shop.close(); }
  } finally { await closeCheckout(); }
}
task("T43.1", "Default plan", "Choose and Pay",
  "Type email and Continue then Pay without changing the selected plan", h => checkout(h, false));
task("T43.2", "Retry declined card", "Dimmed card form",
  "Press Pay then Try again and tap the card field", h => checkout(h, true));

type Room = SetUp & { width: Width; open(): Promise<Page> };
type Screen = Awaited<ReturnType<SetUp["screen"]>>;
const op = (p: Page) => operator(p, EDITOR);
const room = (run: (site: Room, hand: Hand) => Promise<void>) => async (h: Hand) => {
  const site = await setUp({ seedOffers: false, usVisitor: true });
  site.kit.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
  try {
    await run({ ...site, width: h.width, open: async () => windowAt(await site.kit.open(h.width, viewport(h.width).height)) }, h);
  } finally { await site.close(); }
};
async function edit(site: Room, s: Screen, quote: string) {
  const p = await site.open();
  await op(p).screen(s.public_id, quote);
  return p;
}
async function savePart(p: Page, s: Screen, r: Reading, live = false) {
  const saved = waitForSectionSaved(p, 15_000);
  saved.catch(() => {});
  const [res] = await Promise.all([
    p.waitForResponse(x => x.request().method() === "PATCH" && x.url().includes("/sections/" + s.public_id)),
    (async () => {
      await p.locator("#lg-section-save").click();
      if (live) await p.locator("[data-insp-save-all]:visible").click();
    })()
  ]);
  (r.save ??= []).push(res.status());
  if (!res.ok()) throw Error("Save refused " + (await res.text()).slice(0, 260));
  await saved;
}
async function select(p: Page, id: string, tab: string) {
  await part(p, id);
  await op(p).tab(tab);
}
async function spacing(p: Page) {
  await select(p, "t_words", "Style");
  const style = p.locator('[data-insp-entry="part-text"] [data-insp-tab="Style"]');
  await chooseElement(style, "body_text");
  const above = style.locator('[data-look-key="place.above"]');
  await above.waitFor({ state: "attached" });
  await openParents(above);
  await above.waitFor();
  if (!await above.locator("input[type=number]:visible").count()) {
    const px = above.getByRole("button", { name: "px", exact: true });
    if (await px.isVisible()) await px.click();
    else {
      const custom = above.getByRole("button", { name: "Custom", exact: true });
      const unit = above.locator("select").filter({ has: p.locator('option', { hasText: /^(px|Custom)$/i }) }).first();
      if (await custom.isVisible()) await custom.click();
      else {
        const options = await unit.locator("option").allTextContents();
        await chooseOption(unit, options.find(x => x.trim() === "px") ?? options.find(x => /^custom$/i.test(x.trim())) ?? "px");
      }
    }
  }
  return p.locator('[data-look-key="place.above"] input[type=number]:visible').first();
}
function question(name: string, key = "count", type = "FreeTextQuestion") {
  return { type, question_id: "q_" + name.toLowerCase(), question_key: name.toLowerCase(), internal_field: key,
    required: false, answer_type: type === "AddressAutocompleteQuestion" ? "object" : "string", props: { label: name } };
}

task("T51.1", "Save Different here twice", "Note text and spacing",
  "Set space above to 24 px and Save then change First to Second and Save again", room(async (site, { width, r, check, picture }) => {
    const s = await site.screen("Note", [textBlock("First"), next]);
    const q = await site.funnel("Notes", await site.plain("Welcome"), [s]);
    await site.kit.send("PATCH", "/sections/" + s.public_id, { content_json: { components: [
      { ...textBlock("First"), props: { text: "First", role: "body", dyn: { text_look: { line_height_pct: 190 } } },
        design_overrides: { featureColor: "accent" } }, next
    ] } });
    site.kit.live(q);
    const p = await edit(site, s, q.id);
    const field = p.locator('[data-insp-control="part-text/content/text"] textarea:visible').first();
    r.store = [];
    r.visitor = [];
    for (const value of ["First", "Second"]) {
      if (value === "First") await (await spacing(p)).fill("24");
      else {
        await select(p, "t_words", "Content");
        await field.fill(value);
      }
      await savePart(p, s, r, true);
      const saved = site.kit.stored(s.public_id)[0]!;
      const spacingValue = saved.look?.body_text?.["place.above@desktop"] ?? saved.look?.body_text?.["place.above"];
      r.store.push({ text: saved.props.text, spacing: spacingValue, accent: saved.design_overrides?.featureColor });
      check(saved.props.text === value && /^(24|24px)$/.test(String(spacingValue)), "Missing text or spacing after saving " + value);
      const v = await site.open();
      await v.goto(VISITOR + "/lg");
      await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor();
      await words(v, "Continue").click();
      const style = await words(v, value).evaluate((e: any) => {
        const w = e.ownerDocument.defaultView, css = w.getComputedStyle(e);
        const probe = e.ownerDocument.createElement("span");
        probe.style.color = "var(--lg-dyn-role-accent, transparent)";
        e.appendChild(probe);
        const accent = w.getComputedStyle(probe).color;
        probe.remove();
        return { text: e.innerText, color: css.color, accent, ratio: (parseFloat(css.lineHeight) / parseFloat(css.fontSize)).toFixed(2) };
      });
      r.visitor.push(style);
      check(style.ratio === "1.90" && style.color === style.accent && style.accent !== "rgba(0, 0, 0, 0)", "Note lost its accent or line height");
      await v.context().close();
    }
    await p.reload();
    await select(p, "t_words", "Content");
    r.panel = { text: await field.inputValue() };
    r.panel.space = await (await spacing(p)).inputValue();
    r.panel.dot = await p.locator('[data-look-key="place.above"] [data-here-dot]:visible').first().innerText();
    r.canvas = await canvas(p, width);
    check(r.panel.text === "Second" && r.panel.space === "24" && r.panel.dot === "●" && r.canvas.text.includes("Second"), "Reopened note should show Second and 24 with a dot");
    await picture(p);
  }));

async function checks(p: Page) {
  await p.locator("[data-studio-validation-chip]:visible").click();
  const panel = p.locator("[data-studio-check-panel][data-mounted]:visible");
  const [reply] = await Promise.all([
    p.waitForResponse(x => x.url().includes("/dyn/check/section/") && x.url().includes("scope=quotes")),
    panel.locator("[data-check-again]").click()
  ]);
  if (!reply.ok()) throw Error("Checks returned " + reply.status());
  await poll(async () => !await panel.locator("[data-check-status]").textContent(), "Checks did not finish");
  return panel.locator("[data-check-rows] > li:visible");
}
const sharedName = room(async (site, { width, r, check, picture }) => {
  const make = (name: string) => site.screen(name, [textBlock(name), question(name), next]);
  const bedrooms = await make("Bedrooms"), cars = await make("Cars");
  const q = await site.funnel("Pair", await site.plain("Welcome"), [bedrooms, cars]);
  const p = await edit(site, cars, q.id);
  const found = (await checks(p)).filter({ hasText: /\bcount\b/ });
  r.panel = { warnings: await found.allInnerTexts() };
  check(r.panel.warnings.length === 1 && await found.first().getAttribute("data-level") === "warning" &&
    [/Bedrooms/, /Cars/, /partners.*wrong (one|answer)/i].every(re => re.test(r.panel.warnings[0])), "Missing shared answer warning");
  await picture(p);
  await p.keyboard.press("Escape");
  const field = async () => {
    await part(p, "q_cars");
    return reveal(p.locator('[data-insp-entry]:visible [data-insp-control$="/save-the-answer-as"] input').first());
  };
  await (await field()).fill("cars");
  await savePart(p, cars, r);
  r.store = { bedrooms: site.kit.stored(bedrooms.public_id)[1]!.internal_field, cars: site.kit.stored(cars.public_id)[1]!.internal_field };
  await p.reload();
  r.panel.reopened = await (await field()).inputValue();
  r.canvas = await canvas(p, width);
  r.panel.remaining = await (await checks(p)).filter({ hasText: /share one answer|partners.*wrong (one|answer)/i }).allInnerTexts();
  check(r.panel.reopened === "cars" && same(r.store, { bedrooms: "count", cars: "cars" }) && !r.panel.remaining.length, "Renaming Cars did not clear the warning");
});
const missingEmoji = room(async (site, { r, check, width, picture }) => {
  const items = { calm: { kind: "emoji", emoji: "🍎" }, tired: { kind: "emoji", emoji: "🍐" } };
  const mood = { ...question("Mood", "mood", "MultiChoiceCardGroup"), answer_type: "array",
    choices: Object.keys(items).map(value => ({ label: value, value, analytics_id: value })),
    props: { label: "Mood", dyn: { answer_media: { place: "left", size: "s", items } } } };
  const s = await site.screen("Mood", [textBlock("Mood"), mood, next]);
  const q = await site.funnel("Answers", await site.plain("Welcome"), [s]);
  // Starting content from an older version, before the answer was removed.
  const before = site.kit.stored(s.public_id);
  before[1]!.props.dyn.answer_media.items.mood_swings = { kind: "emoji", emoji: "😡" };
  site.kit.database.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(JSON.stringify({ components: before }), s.id);
  const p = await edit(site, s, q.id);
  const issue = (await checks(p)).filter({ hasText: "mood_swings" }).first();
  r.panel = { block: await issue.innerText() };
  check(await issue.getAttribute("data-level") === "block", "Missing answer should block Save");
  await issue.locator("[data-check-fix]").click();
  const kept = p.locator("[data-media-left]:visible");
  r.panel.kept = await kept.innerText();
  check(r.panel.kept.includes("mood_swings"), "Fix opened the wrong leftover");
  await picture(p);
  await words(kept, "Remove").click();
  await kept.waitFor({ state: "hidden" });
  check(same(site.kit.stored(s.public_id), before), "Remove wrote before Save");
  await savePart(p, s, r);
  r.store = site.kit.stored(s.public_id)[1]!.props.dyn.answer_media.items;
  await p.reload();
  r.canvas = await canvas(p, width);
  r.panel.after = await (await checks(p)).filter({ hasText: "mood_swings" }).count();
  check(!r.panel.after && same(r.store, items), "Remove should leave only the two current emoji");
});
task("T51.2", "Answer checks", "Bedrooms and Cars",
  "Open Checks then change the shared name to cars and Save", sharedName,
  [["Mood answer pictures", "Open Checks and Fix then Remove the leftover emoji and Save", missingEmoji]]);
async function oak(r: Room) {
  const { send } = r.kit;
  const offer = await send("POST", "/offers", { offer_name: "Oak", provider: "Oak", activity: "Insurance", vertical: "Home",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["main"], calls_provider_api: false,
    bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false, status: "active" });
  const path = "/offers/" + offer.id;
  const placement = (await send("GET", path)).placements[0].id;
  const q = await send("POST", "/quotes", { quote_name: "Home", funnel_name: "Home", activity: "Insurance", verticals: ["Home"], status: "active" });
  const funnel = q.funnels[0];
  const make = (name: string) => r.screen(name, [textBlock(name), next], { activity: "Insurance", vertical: "Home" });
  const welcome = await make("Welcome");
  const shared = "/quotes/" + q.public_id + "/shared-page";
  await send((await send("GET", shared)).shared_page ? "PUT" : "POST", shared, { sections: [{ section_id: welcome.id }] });
  await r.pages(funnel.variants[0].public_id, [await make("Details")]);
  await r.newer(funnel.public_id);
  const split = await send("POST", "/auctions", { auction_name: "Split", quote_id: q.id, auction_type: "static", status: "active" });
  await send("PUT", "/auctions/" + split.id + "/offers", { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true, static_bid_override: 7 }] });
  return { offer, split };
}
const refusePrice = (splitPage: boolean) => room(async (site, { r, check, picture }) => {
  const { offer, split } = await oak(site);
  const p = await site.open();
  const open = async () => {
    await op(p).go(splitPage ? "/auction/" + split.public_id + "/edit" : "/offers/" + offer.public_id + "/edit");
    await op(p).tab(splitPage ? "Offers" : "Card");
    return reveal(p.locator(splitPage ? "[data-static-bid]" : '[data-insp-control="scr-lead-offer/card/fixed-price-bid"] input').first());
  };
  const box = await open();
  r.panel = { before: await box.inputValue() };
  await box.fill(splitPage ? "0" : "");
  const [reply] = await Promise.all([
    p.waitForResponse(x => x.request().method() === (splitPage ? "PUT" : "PATCH") &&
      (splitPage ? /\/auctions\/[^/]+\/offers$/ : /\/offers\/[^/]+$/).test(x.url())),
    p.locator("[data-insp-host-save]:visible").first().click()
  ]);
  r.save = reply.status();
  const warning = splitPage ? /Oak.*needs a price above 0 here/i : /This offer needs a price/i;
  const result = await reply.json();
  const message = result.fields?.[splitPage ? "offers.0.static_bid_override" : "static_bid_value"];
  check(r.save >= 400 && r.save < 500 && warning.test(message), "Expected a price refusal naming the problem");
  if (!reply.ok()) {
    r.panel.warning = await p.getByText(warning).filter({ visible: true }).first().innerText();
    await picture(p);
  }
  r.store = splitPage
    ? site.kit.database.prepare("SELECT static_bid_override FROM leadgen_auction_offers WHERE auction_id=?").get(split.id)
    : { price: (await site.kit.send("GET", "/offers/" + offer.id)).static_bid_value };
  r.panel.reopened = await (await open()).inputValue();
  const expected = splitPage ? 7 : 5;
  check(Number(r.panel.reopened) === expected && Number(r.store.static_bid_override ?? r.store.price) === expected, "Refused value replaced the previous price");
});
task("T51.3", "Refuse missing prices", "Oak offer card", "Clear Fixed price and press Save", refusePrice(false),
  [["Offers in split", "Type zero in the Oak bid and press Save", refusePrice(true)]]);
const products = ["One", "Four", "Twelve"].map((name, i) => {
  const count = [1, 4, 12][i]!;
  return { name, key: "new_" + count, kind: "subscription", regular_cents: 1000 * 2 ** i, addon: false,
    interval: { unit: "week", count }, period: { unit: "week", count }, labels: [], provider_ref: "price_" + count,
    ...(count !== 4 && { renews_into: "new_4" }) };
});
function prices(name: string, key: string, kind: string, cents: number) {
  return { name, key, kind, items: products.map((p, i) => ({ product: p.key, price_cents: cents * 2 ** i, provider_ref: name.toLowerCase() + p.period.count })) };
}
async function spring(r: Room) {
  const { send, env } = r.kit;
  const { id } = await send("POST", "/dyn/l8/offers", { name: "Spring", provider: "stripe", mode: "test", status: "active", products,
    price_lists: [prices("Exit", "new_21", "extra", 310), prices("Blue", "new_22", "code", 795)],
    codes: { from_link: true, items: [{ code: "BLUE", kind: "discount", list: "new_22" }] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] },
      labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } }, label_settings: { static: {} },
    payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } } });
  const offer = await send("GET", "/dyn/l8/offers/" + id);
  const card = (key: string, text: string, spans: Row) => ({
    type: "CardPanel", question_id: key, props: {}, conditional: { when: "dyn:l9:" + key, op: "eq", value: "yes" },
    children: [{ type: "TextBlock", question_id: key + "_line", props: { role: "body", text, dyn: { vars: { spans } } } }],
  });
  const pay = await r.screen("Paywall", [textBlock("Choose a plan"),
    card("exit_claimed", "Your {{v:p}}% discount is reserved\nExpires when the timer hits 0", { p: { var: "ready:discount_pct" } }),
    card("coupon_applied", "{{v:c}} – {{v:p}}% off applied", { c: { var: "ready:link_code" }, p: { var: "ready:discount_pct" } }),
    { type: "Checkout", question_id: "plans", props: { source: { offer: id }, mode: "buy", show: { plans: true, summary: false, payment: false, guarantee: false },
      plans_look: "theme", picked_first: offer.products[1].key, price_shown: "total" } }, next]);
  const button = (key: string, label: string, action: Row) => ({ type: "ContinueButton", question_id: key, props: { label, dyn: { button_action: action } } });
  const popup = await r.screen("Exit", [textBlock("Wait"), button("claim", "Claim", { do: "price_list", list: offer.price_lists[0].key }),
    button("decline", "No thanks", { do: "popup_close" })], { display_mode: "popup" });
  const q = await r.funnel("Spring", await r.plain("Welcome"), [pay, popup]);
  await send("PUT", "/dyn/l7/settings?quote=" + q.id, { rules: [{ id: "exit", popup: popup.public_id, trigger: { kind: "leave_pointer" }, where: [pay.public_id], once: false }] });
  await send("PUT", "/dyn/l12/flow?quote_id=" + q.id, { v: 1, codes: true });
  r.kit.live(q);
  const token = await mintTestToken((await testVisitSecret(env as never))!, q.num, { test: true, fresh: false }, Math.floor(Date.now() / 1000));
  return VISITOR + "/lg?lg_test=" + encodeURIComponent(token);
}
const plans = (p: Page) => p.locator("[data-l9-plan]:visible");

const banners = (coupon: boolean) => room(async (site, { width, r, check, picture }) => {
  const url = await spring(site);
  const p = await site.open();
  const codes: string[] = [];
  p.on("request", req => {
    if (req.method() === "POST" && req.url() === VISITOR + "/lg/dyn/l8/offer")
      codes.push(req.postDataJSON()?.codes?.discount ?? "");
  });
  await p.goto(url + (coupon ? "&coupon=blue" : ""));
  const ready = p.locator('#lg-funnel-root[data-lg-ready="1"]');
  await ready.waitFor();
  await words(p, "Continue").click();
  const amount = plans(p).nth(1).locator("[data-l9-price]:visible");
  const card = (key: string) => p.locator('[data-lg-node="' + key + '"], [data-lg-question="' + key + '"]').first();
  const blue = card("coupon_applied"), exit = card("exit_claimed");
  const read = async () => ({
    price: clean(await amount.innerText()), picked: await plans(p).nth(1).getAttribute("aria-checked"),
    coupon: await blue.isVisible() ? clean(await blue.innerText()) : null,
    exit: await exit.isVisible() ? clean(await exit.innerText()) : null
  });
  r.visitor = { requestedCodes: codes };
  if (!coupon) {
    await amount.filter({ hasText: /^\s*\$20(\.00)?\s*$/ }).waitFor();
    r.visitor.before = await read();
    check(!r.visitor.before.coupon && !r.visitor.before.exit, "Unearned discount before Claim");
    await p.mouse.move(width / 2, 360);
    await p.mouse.move(width / 2, -4, { steps: 12 });
    await words(p, "Claim").click();
    await words(p, "Claim").waitFor({ state: "hidden" });
  }
  const active = coupon ? blue : exit;
  const verify = async () => {
    await active.waitFor();
    const shown = await read();
    const box = await active.boundingBox(), first = await plans(p).first().boundingBox();
    check(box && first && box.y + box.height <= first.y && shown.picked === "true", "Banner should be above the selected plans");
    check(coupon ? codes[0] === "BLUE" && shown.price === "$15.90" && !shown.exit && shown.coupon?.includes("BLUE – 20% off applied")
      : shown.price === "$6.20" && !shown.coupon && shown.exit?.includes("Your 69% discount is reserved") && shown.exit.includes("Expires when the timer hits 0"),
      "Wrong price or discount banner");
    return shown;
  };
  r.visitor.after = await verify();
  await picture(p);
  if (!coupon) {
    await p.reload();
    await ready.waitFor();
    if (await words(p, "This is Welcome").isVisible()) await words(p, "Continue").click();
    r.visitor.reloaded = await verify();
  }
});
task("T51.4", "Earned discounts", "Plans after Claim", "Continue then move out through the top, Claim and reload", banners(false),
  [["Plans from a coupon link", "Open the blue coupon link and Continue to plans", banners(true)]]);

const offersPath = "/dyn/l8/offers";
async function splitShop(kit: Room["kit"]) {
  vi.mocked(globalThis.fetch).mockImplementation(async input => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input));
    if (pathname === "/v1/prices/price_four") return Response.json({
      id: "price_four", object: "price", active: true, livemode: false, currency: "usd", type: "recurring",
      unit_amount: 2499, recurring: { interval: "week", interval_count: 4 }, product: "prod_four",
    });
    if (pathname === "/v1/coupons/half") return Response.json({
      id: "half", object: "coupon", valid: true, livemode: false, currency: "usd", amount_off: 1250, duration: "once",
    });
    return Response.json({ error: "Unknown stand-in request" }, { status: 404 });
  });
  const { send } = kit;
  const quote = await send("POST", "/quotes", {
    quote_name: "Plans", funnel_name: "Plans", activity: "quote_funnel", verticals: ["life"], status: "active",
  });
  const id = String(quote.public_id), funnel = quote.funnels[0];
  async function offer(name: string, list?: "Exit" | "Spare") {
    const saved = await send("POST", offersPath, {
      name, provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
      payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
      products: [{ key: "new_1", name: "Four", kind: "subscription", addon: false, regular_cents: 2499,
        interval: { unit: "week", count: 4 }, provider_ref: "price_four", labels: [] }],
      price_lists: list ? [{ key: "new_2", name: list, kind: "extra",
        items: [{ product: "new_1", price_cents: 1249, provider_ref: "half" }] }] : [],
      codes: { from_link: false, items: [] },
    });
    const owner = { kind: "product_offer", id: String(saved.id) } as const;
    for (const [slot, prefix] of [["secret", "sk"], ["publishable", "pk"]] as const) {
      await vaultPut(kit.env.DB, kit.env as Env, owner, `test_stripe_${slot}_key`, [prefix, "test", "StandIn000000000000000000"].join("_"));
    }
    return saved;
  }
  const A = await offer("A", "Exit"), B = await offer("B", undefined);
  const C = await offer("C", "Spare"), D = await offer("D");
  async function split(name: string, first: string, second: string) {
    const result = await send("POST", "/auctions", { auction_name: name, quote_id: Number(quote.id), status: "active" });
    const auction = String(result.public_id);
    await send("PUT", `/dyn/l8/auctions/${auction}/members`, { members: [first, second].map(offer => ({ offer, share: 50 })) });
    return auction;
  }
  const main = await split("Main", A.id, B.id);
  await split("Other", C.id, D.id);

  async function screen(name: string, parts: unknown[], popup = false) {
    const key = name.toLowerCase();
    const components = [
      { type: "TextBlock", question_id: key + "_text", props: { role: "body", text: name } },
      ...parts,
      ...(popup ? [] : [{ type: "ContinueButton", question_id: key + "_next", props: { label: "Continue" } }]),
    ];
    return send("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
      vertical: "life", status: "active", continue_mode: "button", content_json: { components }, ...(popup && { display_mode: "popup" }) });
  }
  const email = await screen("Email", [{ type: "EmailInputQuestion", question_id: "ask_email", question_key: "email",
    internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }]);
  const paywall = await screen("Paywall", [{ type: "Checkout", question_id: "checkout", props: {
    source: { auction: main }, mode: "buy", plans_look: "theme", price_shown: "total",
    show: { plans: true, summary: false, payment: false, guarantee: false },
  } }]);
  const thanks = await screen("Thanks", []);
  const claim = { do: "price_list", list: A.price_lists[0].key, close_popup: true };
  const popup = await screen("Leaving", [{ type: "ContinueButton", question_id: "claim",
    props: { label: "Claim", dyn: { button_action: claim } } }], true);
  const shared = `/quotes/${id}/shared-page`;
  if (!(await send("GET", shared)).shared_page) await send("POST", shared, {});
  await send("PUT", shared, { name: "Email", slots: [{ kind: "fixed", section_id: email.public_id }] });
  await send("PUT", `/variants/${funnel.variants[0].public_id}`, {
    pages: [paywall, thanks].map(s => ({ name: s.section_name, slots: [{ kind: "fixed", section_id: s.public_id }] })),
  });
  const move = `/dyn/looks-move/${funnel.public_id}`;
  const { token } = await send("GET", move + "/compare");
  await send("POST", move, { token });
  await send("PUT", "/dyn/l7/settings?quote=" + id, { rules: [{
    id: "exit", popup: popup.public_id, where: [paywall.public_id], trigger: { kind: "leave_pointer" }, once: true,
  }] });
  kit.live({ id });
  return { id, funnel: String(funnel.public_id), popup: String(popup.public_id), A, B, C };
}

task("T52.1", "Claim price list", "Exit offer in Main",
  "Choose Spare under Claim price list, Save, reopen and press Claim with offer A", room(async (site, { width, r, check, picture }) => {
    const shop = await splitShop(site.kit);
    const p = await site.open();
    const control = (path: string) => p.locator('[data-insp-control="part-exit-offer/content/' + path + '"]').first();
    const list = control("offers-in-the-split-without-this-price-list");
    const picker = control("price-list-claim-applies").locator("select");
    const open = async () => {
      await op(p).screen(shop.popup, shop.id);
      if (!await p.locator("[data-outline-row]:visible").count()) await p.locator('[data-rail-tab="layers"]:visible').first().click();
      await p.locator('[data-outline-view="part-exit-offer"]:visible').first().click();
      await reveal(control("price-list-claim-applies"));
      await reveal(list);
    };
    const gaps = async (expected: string[]) => {
      const rows = list.locator("ul > li:visible");
      await rows.first().waitFor();
      await op(p).settle();
      const lines = await rows.allInnerTexts();
      check(same(lines.map(x => x.split("·")[0]!.trim()).sort(), expected) &&
        lines.every(x => x.includes("Claim would change nothing")), "Claim warning should name " + expected.join(" and "));
      return lines;
    };
    await open();
    r.panel = { before: await gaps(["B"]) };
    await chooseOption(picker, "Spare");
    r.panel.changed = await gaps(["A", "B"]);
    const start = site.kit.sent.length;
    await saveSection(p);
    r.save = site.kit.sent.slice(start).filter(s => s.method === "PATCH").map(s => s.status);
    r.store = site.kit.stored(shop.popup).find(c => c.question_id === "claim")?.props.dyn.button_action;
    await open();
    r.panel.after = await gaps(["A", "B"]);
    r.panel.list = await picker.inputValue();
    check(r.panel.list === shop.C.price_lists[0].key && r.store?.list === r.panel.list, "Claim did not keep Spare");
    await picture(p);
    r.canvas = await canvas(p, width);
    await op(p).board(shop.id, shop.funnel);
    await openPlace(p, "dyn-flow");
    const test = p.locator('[data-insp-screen="scr-test-links"]:visible');
    if (await test.getAttribute("aria-pressed") !== "true") await test.click();
    const force = await reveal(p.locator('[data-insp-entry="scr-test-links"]:visible [data-insp-control$="/force-a-product-offer"]'));
    await chooseOption(force.locator("select"), "A");
    await op(p).sends(() => op(p).button("Make a test link").click(), /\/dyn\/l8\/test-link$/);
    const url = new URL(await p.locator('[data-insp-control$="/test-link"] input:visible, #l12-test-link:visible').first().inputValue());
    if (url.origin !== VISITOR || !url.searchParams.has("lg_test")) throw Error("Missing local test link");
    const v = await site.open();
    await v.setExtraHTTPHeaders({ "user-agent": (await v.evaluate<string>("navigator.userAgent")).replace("HeadlessChrome", "Chrome") });
    await v.goto(url.href);
    await v.locator("input[type=email]:visible").fill("reader@example.com");
    await words(v, "Continue").click();
    const price = plans(v).first().locator("[data-l9-price]:visible");
    await price.filter({ hasText: "$24.99" }).waitFor();
    r.visitor = { beforeClaim: await price.innerText() };
    await v.mouse.move(width / 2, 360);
    await v.mouse.move(width / 2, -10, { steps: 8 });
    await words(v, "Claim").click();
    await words(v, "Claim").waitFor({ state: "hidden" });
    r.visitor.afterClaim = await price.innerText();
    check(r.visitor.afterClaim === r.visitor.beforeClaim, "Claim changed A without a matching price list");
  }));
const A = "?utm_source=red&utm_campaign=one&gclid=G1&promo=sun&ref=lee";
const B = "?utm_source=blue&utm_campaign=two&gclid=G2";
const red = { source: "red", campaign: "one", gclid: "G1" };
const blue = { source: "blue", campaign: "two", gclid: "G2" };
const codes = { discount: "SUN", referral: "LEE" };
const both = { first: red, latest: blue, ...codes };
const pixel = "1234567890";
const charge = [{ way: "card", cents: 2499, currency: "usd" }];

// The brief names the facts but leaves Stripe's metadata spelling open.
// Accept flat keys or JSON records. Each touch must be identified by its
// own key or parent, even when its values happen to equal the other touch.
function attribution(update: Record<string, string>) {
  const result: Record<string, Record<string, string> | string> = {};
  function read(path: string, value: unknown) {
    if (typeof value === "string" && value.trimStart().startsWith("{")) {
      try { value = JSON.parse(value); } catch { /* ordinary text */ }
    }
    if (value && typeof value === "object") {
      for (const [name, child] of Object.entries(value)) read(path + "_" + name, child);
      return;
    }
    if (typeof value !== "string" || !value) return;
    const key = path.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const first = /_first(_|$)/.test(key), latest = /_(latest|last)(_|$)/.test(key);
    const fact = /_(source|campaign|gclid)(_|$)/.exec(key)?.[1];
    if (fact && first !== latest) {
      const touch = first ? "first" : "latest";
      const record = (result[touch] ??= {}) as Record<string, string>;
      if (record[fact] && record[fact] !== value) throw Error("Conflicting " + path);
      record[fact] = value;
    } else if (/_(discount|promo|coupon)(?:_code)?$/.test(key)) result.discount = value;
    else if (/_(ref|referral)(?:_code)?$/.test(key)) result.referral = value;
    else if (/_(utm|gclid|fbclid|click_ids?|ad_ids?|link_codes?)(_|$)/.test(key)) result[key] = value;
  }
  read("", update);
  return result;
}

const saleVisit = (run: (shop: Store, h: Hand) => Promise<void>) => async (hand: Hand) => {
  const sales = await startSales();
  try {
    const shop = await sales.fresh();
    // The historical helper chooses its own phone and desk widths, including
    // for private tabs opened by draft() and pay(). Set the viewport at creation.
    const probe = await shop.windowFor();
    const browser = probe.context().browser()!;
    await probe.context().close();
    const create = browser.newContext.bind(browser);
    const contexts = vi.spyOn(browser, "newContext").mockImplementation(options =>
      create({ ...options, viewport: viewport(hand.width) }));
    try { await run(shop, hand); } finally { contexts.mockRestore(); }
  } finally { await sales.close(); }
};
task("T56.1", "Payment attribution", "Checkout from two ads",
  "Follow red then blue links, enter email and card and press Pay", saleVisit(async (shop, { r, check, picture }) => {
    const { p, email } = await shop.visit([A, B], false);
    windowAt(p);
    await email.fill("buyer-" + crypto.randomUUID().slice(0, 12) + "@example.com");
    await words(p, "Continue").click();
    await p.getByLabel("Test card", { exact: true }).fill("4242 4242 4242 4242");
    await payButton(p).click();
    await words(p, "Thanks screen").waitFor();
    r.visitor = { "receipt after payment": await words(p, "Thanks screen").innerText(), charges: shop.cards.charges };
    await picture(p);
    await poll(async () => shop.cards.paymentUpdates().length > 0, "No update on the paid intent");
    r.store = attribution(Object.assign({}, ...shop.cards.paymentUpdates()));
    check(same(shop.cards.charges, charge), "Expected one $24.99 purchase");
    check(same(r.store, both), "First ad, latest ad or a link code missing from payment");
  }));

task("T56.2", "Move Facebook tracking", "Facebook connections and event plan",
  "Save the funnel pixel, add Facebook Purchase, Cancel the move then agree and pay",
  saleVisit(async (shop, { r, check, picture, width }) => {
    const probe = await shop.windowFor(true);
    const browser = probe.context().browser()!;
    await probe.context().close();
    const previous = new Set(browser.contexts());
    const current = () => browser.contexts().find(c => !previous.has(c))?.pages()[0];
    const confirm = async () => {
      await poll(async () => !!current(), "Missing pixel editor");
      const p = windowAt(current()!);
      const dialog = p.getByRole("dialog", { name: "Use Facebook pixel " + pixel + "?", exact: true });
      await dialog.waitFor();
      // The helper's one-shot listener was for the old native pixel prompt.
      p.removeAllListeners("dialog");
      await dialog.getByRole("button", { name: "Use", exact: true }).click();
      return p;
    };
    const [move, p] = await Promise.all([shop.draft(pixel), confirm()]);
    r.panel = { warning: move.warning };
    check(["Banner", "Purchase", pixel].every(word => move.warning.includes(word)), "Missing double counting warning");
    await move.purchase();
    const cancel = await move.press(false);
    r.save = { cancelled: cancel.saves };
    r.panel.question = cancel.questions;
    r.panel.draft = await move.visibleDraft();
    check(cancel.questions.length === 1 && cancel.questions[0]?.sent === 0 && /facebook/i.test(cancel.questions[0].text) &&
      /funnel.*pixel|pixel.*funnel/is.test(cancel.questions[0].text), "Must ask before moving Facebook tracking");
    check(!cancel.saves.length && same(r.panel.draft, { name: ["Facebook"], purchase: ["Purchase"], enabled: true }), "Cancel lost the draft or sent a save");
    const cancelled = await move.afterCancel();
    r.visitor = { pageViews: cancelled.events.filter(e => e.name === "PageView").map(e => e.pixel) };
    check(!cancelled.saves && same(r.visitor.pageViews, [pixel]), "Cancel should keep one funnel PageView");
    const agreed = await move.press(true);
    r.save.agreed = agreed.saves;
    check(agreed.repeated && agreed.saves.length === 1 && agreed.saves[0]! >= 200 && agreed.saves[0]! < 300 &&
      agreed.questions.length === 1 && agreed.questions[0]?.sent === 0, "Repeated Save should ask once and save once");
    const { visible, stored, funnelPixel } = await move.reload();
    const fb = stored.connectors[0], cells = stored.plan.find((x: Row) => x.moment === "purchase")?.cells;
    r.panel.reopened = visible;
    r.store = { funnelPixel, name: fb?.name, pixels: fb?.facebook?.pixel_ids, events: cells?.map((x: Row) => x.event) };
    check(same(visible, { name: ["Facebook"], purchase: ["Purchase"], enabled: false }) && funnelPixel === pixel &&
      same(r.store.pixels, [pixel]) && fb?.facebook?.server && fb.facebook.browser && cells?.length === 1 &&
      cells[0].connector_id === fb.id && cells[0].event === "Purchase", "Pixel or Purchase mapping missing after reload");
    await picture(p);
    const sale = await shop.pay([""], "facebook", async visitor => { windowAt(visitor); await visitor.setViewportSize(viewport(width)); });
    const id = sale.subscriptions[0]?.id;
    r.visitor.charges = sale.charges;
    r.visitor.purchases = sale.events.filter(e => e.name === "Purchase").sort((a, b) => a.from.localeCompare(b.from));
    check(same(sale.charges, charge) && id && sale.envelopes.length === 1 && sale.envelopes[0].event_id === id &&
      sale.envelopes[0].props.transaction_id === id && same(r.visitor.purchases, ["browser", "server"].map(from => ({ from, name: "Purchase", pixel, id }))),
      "Expected one paid sale with matching browser and server Purchase IDs");
  }));

task("T64.1", "Sale after trial", "Club checkout",
  "Enter email and Continue then press Pay $0.00 with Spring applied", async ({ width, r, check, picture }) => {
    const text = "7 days free, then $4.99 for one week, then $24.99 every four weeks.";
    try {
      const club = await openClub({ spring: true, trialDays: 7, text, width });
      try {
        const { page, email, side } = club;
        windowAt(page);
        await page.getByRole("textbox").fill(email);
        await page.getByRole("button", { name: "Continue" }).click();
        const pay = page.getByRole("button", { name: /^Pay\b/ });
        await pay.waitFor();
        await poll(() => pay.isEnabled(), "Pay did not become available");
        r.visitor = { pay: await pay.innerText(), checkout: (await body(page)).slice(0, 450) };
        check(r.visitor.pay.includes("$0.00") && (await body(page)).includes(text), "Checkout did not show the free trial and sale");
        await pay.click();
        await words(page, clubThanks).waitFor();
        r.visitor.receipt = await words(page, clubThanks).innerText();
        await picture(page);
        const company = side.cardCompany, start = company.subs[0]?.start ?? 0;
        company.settle(start + 45 * DAY);
        const bills = company.charges.map(c => [Math.round((c.at - start) / DAY * 100) / 100, c.currency, c.cents]);
        r.store = { bills, subscriptions: company.subs.length, schedules: company.schedules.length, uses: side.spring.uses };
        check(same(bills, [[7, "usd", 499], [14, "usd", 2499], [42, "usd", 2499]]), "First sale price or later renewal changed");
        check(company.subs.length === 1 && company.subs[0]?.state === "running" && company.schedules.length === 1 &&
          side.spring.uses === 1 && !company.beyond.length && !side.unknown.length, "Expected one schedule and one use of Spring");
      } finally { await club.close(); }
    } finally { await closeClub(); }
  });

type Report = {
  event_type: string; page_view_id: string; internal_field?: string;
  answer_value_normalized?: string; answer_source?: string;
};

function buildSlider(start: number): NonNullable<AccountSetup["buildQuote"]> {
  return async (_sqlite, api) => {
    const screen = (name: string, parts: unknown[]) => api("POST", "/sections", {
      section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
      status: "active", continue_mode: "button", content_json: { components: [
        { type: "TextBlock", question_id: "line", props: { role: "body", text: name + " page" } },
        ...parts, { type: "ContinueButton", question_id: "go", props: { label: GO } },
      ] },
    });
    const first = await screen("First", [{
      type: "NumberRangeQuestion", question_id: "amount", question_key: "amount", internal_field: "amount",
      answer_type: "number", required: false,
      props: { label: "Amount", min: 0, max: 100, step: 10, default: start, defaultValue: start },
    }]);
    const second = await screen("Second", []);
    const quote = await api("POST", "/quotes", { quote_name: "Slider", activity: "quote_funnel", verticals: ["life"] });
    const funnel = quote.funnels[0];
    await api("PUT", "/variants/" + funnel.variants[0].public_id, { sections: [{ section_id: second.id, position: 0 }] });
    await api("PUT", "/quotes/" + quote.public_id + "/shared-page", { name: "First", sections: [{ section_id: first.id, position: 0 }] });
    await api("PUT", "/funnels/" + funnel.public_id + "/frame", {
      frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
        back: { style: "text", position: "in_card", label: "Back", history_fallback: false } },
    });
    return quote.public_id;
  };
}

// A native range can store "70" and an authored default can store 50.
async function stored(page: Page): Promise<string[]> {
  return page.evaluate(`(() => {
    const answers = [];
    for (const key of Object.keys(sessionStorage)) {
      if (!key.startsWith("lg:")) continue;
      let snapshot;
      try { snapshot = JSON.parse(sessionStorage.getItem(key)); } catch { continue; }
      const entry = snapshot?.answers?.amount;
      if (entry) answers.push(String(entry.value) + " " + entry.answer_source);
    }
    return answers;
  })()`);
}
const secret = "Orchard77";
const retry = "This is taking longer than usual. Please try again.";

async function watchAccount(page: Page) {
  await page.evaluate(`(() => {
    window.t67History = [];
    const record = () => {
      const text = document.body.innerText;
      for (const screen of ["Account page", "Next page", "Done page", ${JSON.stringify(retry)}]) {
        if (text.includes(screen) && !window.t67History.some(entry => entry.screen === screen)) {
          window.t67History.push({screen, at: Date.now()});
        }
      }
    };
    new MutationObserver(record).observe(document.body, {subtree:true, attributes:true, childList:true, characterData:true});
    const frame = () => { record(); requestAnimationFrame(frame); };
    frame();
  })()`);
  return (): Promise<Array<{ screen: string; at: number }>> => page.evaluate("window.t67History");
}

task("T67.1", "Untouched slider", "Optional Amount question",
  "Leave Amount at 45 between steps and press Continue", async ({ width, r, check, picture }) => {
    const reports: Report[] = [];
    try {
      const shop = await accountShop({
        width, moments: {}, buildQuote: buildSlider(45),
        async beforeVisit(page) {
          windowAt(page);
          page.on("request", req => {
            if (new URL(req.url()).pathname === "/lg/track" && req.method() === "POST" && req.postData()) {
              const events = req.postDataJSON()?.events;
              if (Array.isArray(events)) reports.push(...events);
            }
          });
        }
      });
      try {
        const { page } = shop;
        const slider = page.locator('input[type="range"]:visible');
        await slider.waitFor();
        r.visitor = { nativeValue: await slider.inputValue(), before: (await body(page)).slice(0, 140) };
        await poll(async () => reports.some(x => x.event_type === "section_view"), "No first section view");
        await shop.press(GO);
        await poll(async () => /Second page|Nearest valid value|Use steps of/.test(await body(page)), "No next page or validation message");
        await shop.quiet(1200);
        r.store = { amount: await stored(page), reports: reports.filter(x => x.event_type.startsWith("answer_") ||
          x.event_type === "validation_error" || x.answer_source).map(x => [x.event_type, x.internal_field, x.answer_source]) };
        r.visitor.after = (await body(page)).slice(0, 220);
        check(r.visitor.after.includes("Second page") && !/Nearest valid value|Use steps of/.test(r.visitor.after), "Untouched slider blocked Continue");
        check(!r.store.amount.length && !r.store.reports.length, "Untouched invalid default was saved or reported");
        await picture(page);
      } finally { await shop.close(); }
    } finally { await closeAccount(); }
  });

task("T67.2", "Wait for password", "Account with one password box",
  "Buy the plan, type one password and press Continue twice before acceptance", async ({ width, r, check, picture }) => {
    try {
      const shop = await accountShop({ width, registers: true, account: true, destination: { repeat: false },
        moments: { account_made: ["email"] }, async beforeVisit(page) { windowAt(page); } });
      let release!: () => void, pending = false, accepted = Infinity;
      const gate = new Promise<void>(done => { release = done; });
      try {
        const { page, side } = shop;
        const answer = side.answer.bind(side);
        side.answer = async request => {
          const res = await answer(request);
          if (request.method === "PUT" && new URL(request.url).pathname === "/users/profile") {
            pending = true;
            await gate;
            if (res.ok) accepted = Math.min(accepted, Date.now());
          }
          return res;
        };
        await page.locator("input[type=email]:visible, input:visible").first().fill(BUYER);
        await shop.press(GO);
        await payButton(page).click();
        const password = page.locator("input[type=password]:visible");
        await password.pressSequentially(secret, { delay: 10 });
        const seen = await watchAccount(page);
        const button = page.locator('[data-lg-continue][data-question-id="shop_make"]:visible');
        await button.click();
        await poll(async () => pending || /Done page|Next page/.test(await body(page)), "No password request");
        r.visitor = { pending: (await body(page)).slice(0, 180) };
        check(pending && r.visitor.pending.includes("Account page") && !side.partner.length, "Account advanced before acceptance");
        const box = await button.boundingBox();
        if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await shop.quiet(1000);
        check(!side.partner.length && (await body(page)).includes("Account page"), "Second press bypassed the wait");
        release();
        await words(page, "Done page").waitFor();
        await shop.quiet(1500);
        const history = await seen();
        r.visitor.screens = history.map(x => x.screen);
        const puts = side.passwords();
        r.store = { passwordRequests: puts.length, charges: side.charges.map(c => c.cents), events: shop.told() };
        check(puts.length === 1 && JSON.parse(puts[0]!.body).password === secret && same(r.store.charges, [2499]), "Expected one password request and one charge");
        check(!r.visitor.screens.includes("Next page") && (history.find(x => x.screen === "Done page")?.at ?? 0) >= accepted,
          "Wrong destination or early success");
        check(side.partner.length === 1 && side.partner.every(x => x.at >= accepted && x.body.moment === "account_made" && x.body.email === BUYER) &&
          !shop.raw().some(x => x.includes(secret)), "Account made should follow acceptance once without a password");
        await picture(page);
      } finally { release(); await shop.close(); }
    } finally { await closeAccount(); }
  });

// Local checkout, editor and recording endpoints from the T75 shop.
const editor = "https://studio.example";
const host = "shop.t75.test";
function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release, arrived: false };
}
const stripe = (url: URL) => url.hostname.startsWith("js.stripe.");
const offerPath = /^\/lg\/dyn\/l8\/offer$/;
const prepare = "/lg/dyn/pay/prepare";
const intent = "/lg/dyn/pay/stripe/intent";
type Trace = { path: string; at: number; stage: string; body?: string };
type Options = { country?: string; holds?: string[] };
const offers = [
  { name: "Basic", ref: "price_Oak", regular: 2499 },
  { name: "Plus", ref: "price_Pine", regular: 1999 },
];

async function lab(width: Width, run: (s: ShopWorld) => Promise<void>, revised = false) {
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP shop.t75.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t75.test"] });
  const db = createDb();
  for (const key of ["log", "info"] as const) vi.spyOn(console, key).mockImplementation(() => {});
  const bindings = { ...env(db), CACHE: memoryKv(), CLOUDFLARE_CF_FETCH_ENABLED: "false",
    LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID(), LEADGEN_OFFER_TOKEN_KEY: crypto.randomUUID() } as unknown as Env;
  // The SQLite helper's batch uses run(), even for statements returning rows.
  const statement = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    const query = statement(sql);
    if (/^\s*SELECT/i.test(sql)) query.run = query.all.bind(query);
    return query;
  };
  const side = new PriceSide(offers.map(({ regular, ...row }, i) => ({ ...row, price: { regular }, weeks: 4,
    introRef: "unused" + i, appId: String(i + 1).padEnd(24, "0") })),
    revised ? { cents: 500, createReply: "normal" } : undefined);
  side.coupon("winter", 800);
  const amplitude: Row[] = [], bids: string[] = [], invoices: number[] = [], errors: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init), url = new URL(request.url);
    if (/axon|applovin/.test(url.hostname)) errors.push("Unexpected server copy to AppLovin");
    if (url.hostname.includes("amplitude")) {
      amplitude.push(...(await request.json() as Row).events);
      return Response.json({ code: 200 });
    }
    if (/^bid[35]\.example$/.test(url.hostname)) {
      bids.push(url.hostname);
      return Response.json({ status: "accepted", link: url.origin + "/go" });
    }
    const creation = request.method === "POST" && url.pathname === "/v1/subscriptions";
    const reply = await side.answer(request);
    if (creation) {
      invoices.push((await reply.clone().json() as Row).latest_invoice.amount_due);
    }
    return reply;
  });
  addSite(db, "t75", "Example", "health");
  db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('t75',?,'active')").run(host);
  const pending = new Set<Promise<unknown>>();
  const ctx = { waitUntil(p: Promise<unknown>) { pending.add(p); void p.catch(e => errors.push(String(e))).finally(() => pending.delete(p)); },
    passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } };
  const drain = async () => { while (pending.size) await Promise.allSettled([...pending]); };
  const ask = (path: string, method: string, headers: HeadersInit, body?: string) =>
    admin.request(path, { method, headers, body }, bindings, ctx as never);
  const api = async (method: string, path: string, body?: unknown): Promise<Row> => {
    const res = await ask("/api/admin/leadgen" + path, method, { "content-type": "application/json" }, JSON.stringify(body));
    const raw = await res.text();
    if (!res.ok) throw Error(method + " " + path + " " + res.status + " " + raw.slice(0, 600));
    return raw ? JSON.parse(raw) : {};
  };
  const held = new Map<string, ReturnType<typeof gate>[]>();
  const server = createServer(async (incoming, outgoing) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const headers = new Headers();
      for (const [name, val] of Object.entries(incoming.headers)) if (val !== undefined) headers.set(name, String(val));
      headers.set("CF-Connecting-IP", headers.get("x-fixture-ip") ?? "192.0.2.75");
      const url = new URL("http://" + incoming.headers.host + incoming.url);
      const request = new Request(url, { method: incoming.method, headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
      Object.defineProperty(request, "cf", { value: { country: headers.get("cf-ipcountry") ?? "US", regionCode: "NY" } });
      const reply = await worker.fetch(request as never, bindings as never, ctx as never);
      const bytes = Buffer.from(await reply.arrayBuffer());
      const hold = held.get(url.pathname)?.shift();
      if (hold) { hold.arrived = true; await hold.wait; }
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => !["strict-transport-security", "content-security-policy"].includes(name)));
      outgoing.end(bytes);
    } catch (e) { errors.push(String(e)); outgoing.writeHead(500).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const origin = "http://" + host + ":" + (server.address() as AddressInfo).port;
  let visitor = 0;
  async function open(opts: Options = {}) {
    const number = visitor++;
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, locale: "en-US",
      hasTouch: true, deviceScaleFactor: width === 390 ? 2 : 1, userAgent: READER, serviceWorkers: "block",
      timezoneId: "America/New_York", extraHTTPHeaders: { "cf-ipcountry": opts.country ?? "US", "x-fixture-ip": (number < 250 ? "192.0.2." : "198.51.100.") + (1 + number % 250) } });
    const page = await context.newPage();
    windowAt(page);
    const trace: Trace[] = [], replies: Row[] = [], app: any[][] = [];
    const mark = (path: string, stage: string, body?: string) => trace.push({ path, stage, at: Date.now(), body });
    const stops = (opts.holds ?? []).map(path => {
      const stop = gate();
      held.set(path, [...held.get(path) ?? [], stop]);
      return stop;
    });
    page.on("dialog", d => void d.accept());
    page.on("pageerror", e => {
      // The editor's canvas is a sandboxed frame; Chromium's own words about it aren't ours.
      if (!/Service worker is disabled because the context is sandboxed/.test(e.message)) errors.push(e.message);
    });
    page.on("request", r => {
      const u = new URL(r.url());
      if (stripe(u) || r.resourceType() === "script" || u.pathname.includes("/dyn/"))
        mark(stripe(u) ? "stripe" : u.pathname, "request", r.postData() ?? undefined);
    });
    page.on("response", async r => {
      const path = new URL(r.url()).pathname;
      if (path === prepare || path === intent) mark(path, "headers", String(r.status()));
      if (offerPath.test(path) && !new URL(r.url()).search) replies.push({ status: r.status(), ...await r.json().catch(() => ({})) });
    });
    await page.exposeFunction("__standInCards", (op: "pay" | "read", secret: string) => side.browser(op, secret, false));
    await page.exposeFunction("recordApp", (...args: any[]) => app.push(args));
    await page.addInitScript(`
      window.__standInCardInput = true;
      window.axon = (...args) => window.recordApp(...args);
    `);
    await context.route("**/*", async route => {
      const r = route.request(), url = new URL(r.url());
      if (url.origin === origin) return route.continue();
      if (url.origin === editor && url.pathname.startsWith("/lg/runtime/")) {
        const res = await worker.fetch(new Request(origin + url.pathname + url.search) as never, bindings as never, ctx as never);
        return route.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain", body: Buffer.from(await res.arrayBuffer()) });
      }
      if (url.origin === editor) {
        const response = await ask(url.pathname + url.search, r.method(), r.headers(), r.postData() ?? undefined);
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
      }
      if (stripe(url)) return route.fulfill({ contentType: "application/javascript", body: cardScript });
      if (url.hostname.includes("amplitude") && r.method() === "POST") amplitude.push(...r.postDataJSON().events);
      return route.fulfill({ contentType: "application/javascript", body: "", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    });
    const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true }).first();
    const email = "visit-" + crypto.randomUUID() + "@example.com";
    const box = page.locator("input:visible,textarea:visible").first();
    const card = page.getByLabel("Test card");
    const go = async (slug = "shop") => {
      const res = await page.goto(origin + "/lg/" + slug);
      if (!res?.ok()) throw Error("Visitor page returned " + res?.status());
      await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    };
    const next = () => button("Continue").tap();
    const toEmail = async () => { await go(); await next(); await box.waitFor(); };
    const pay = async () => {
      await box.fill(email);
      await box.press("Tab");
      await next();
      await page.getByText("Pay screen", { exact: true }).first().waitFor();
    };
    const enter = async () => { await toEmail(); await pay(); };
    return { page, go, next, toEmail, pay, enter, button, box, email, card, trace, replies, app, stops,
      close: async () => { for (const stop of stops) stop.release(); await context.close(); } };
  }
  const publish = async (q: Row) => {
    await api("PUT", "/quotes/" + q.public_id + "/activation/t75", { enabled: true, slug: "shop" });
  };
  try {
    await run({ api, db, bindings, publish, open, side, amplitude, bids, invoices, drain, errors, width });
    await drain();
    if (errors.length) throw Error(errors.join(", "));
  } finally {
    for (const c of browser.contexts()) await c.close();
    server.closeAllConnections();
    await new Promise(done => server.close(done));
    await drain();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    db.close(); await browser.close();
  }
}
type ShopWorld = { api: (method: string, path: string, body?: unknown) => Promise<Row>; db: ReturnType<typeof createDb>;
  bindings: Env; publish: (q: Row) => Promise<void>; open: (opts?: Options) => Promise<Visit>;
  side: PriceSide; amplitude: Row[]; bids: string[]; invoices: number[]; errors: string[]; width: number; drain: () => Promise<void> };
type Visit = { page: Page; go: (slug?: string) => Promise<void>; next: () => Promise<void>; toEmail: () => Promise<void>;
  pay: () => Promise<void>; enter: () => Promise<void>; button: (name: string | RegExp) => Locator; box: Locator; email: string;
  card: Locator; trace: Trace[]; replies: Row[]; app: any[][]; stops: ReturnType<typeof gate>[]; close: () => Promise<void> };

async function section(s: ShopWorld, name: string, parts: Row[] = [], more: Row = {}) {
  const prefix = "q_" + name.toLowerCase();
  return s.api("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", status: "active",
    headline_text: name, continue_mode: "button", content_json: { components: [
      { type: "TextBlock", question_id: prefix + "_text", props: { role: "body", text: name + " screen" } }, ...parts,
      { type: "ContinueButton", question_id: prefix + "_go", props: { label: "Continue" } },
    ] }, ...more });
}
async function quote(s: ShopWorld) {
  const q = await s.api("POST", "/quotes", { quote_name: "Trees", activity: "quote_funnel", verticals: ["life"], status: "active" });
  await markNewerEngine(s.db, q.funnels[0].public_id);
  const welcome = await section(s, "Welcome");
  await s.api("PUT", "/quotes/" + q.public_id + "/shared-page", { name: "First", sections: [{ section_id: welcome.id, position: 0 }] });
  return { q, variant: q.funnels[0].variants[0].public_id as string };
}
async function product(s: ShopWorld, n: number, winter: boolean) {
  const { name, regular, ref } = offers[n]!;
  const period = { unit: "week", count: 4 };
  const saved = await s.api("POST", "/dyn/l8/offers", {
    name: ref.slice(6), provider: "stripe", mode: "live", status: "active",
    products: [{ key: "new_1", name, kind: "subscription", addon: false, regular_cents: regular, interval: period, period, provider_ref: ref, labels: [] }],
    price_lists: winter ? [{ key: "new_9", name: "Winter discount", kind: "extra", items: [{ product: "new_1", price_cents: 1699, provider_ref: "winter" }] }] : [],
    codes: { from_link: false, items: [] }, settings: { wallets: { apple_pay: false, google_pay: false, paypal: false },
      currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    payment_settings: { identity: "email", plan_source: "offer" },
  });
  for (const [slot, prefix] of [["stripe_secret_key", "sk"], ["stripe_publishable_key", "pk"]] as const)
    await vaultPut(s.bindings.DB, s.bindings, { kind: "product_offer", id: saved.id }, slot, [prefix, "live", "fixture"].join("_"));
  return s.api("GET", "/dyn/l8/offers/" + saved.id);
}
const events: Record<string, string> = {
  payment_form_failed: "stripe_load_failed", payment_retried: "stripe_retry_clicked", popup_shown: "exit_intent_shown",
  popup_converted: "exit_intent_converted", popup_closed: "exit_intent_dismissed",
};
async function connections(s: ShopWorld, q: Row, pay: Row) {
  const at = "/dyn/l11/quotes/" + q.public_id + "/connectors", now = await s.api("GET", at);
  const amp = crypto.randomUUID(), app = crypto.randomUUID();
  const value = (name: string, ref: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: "ready:" + ref } } } });
  await s.api("PUT", at, { v: 1, revision: now.revision,
    connectors: [{ id: amp, name: "Counts", kind: "web", preset: "amplitude", web: { method: "POST", url: "https://amplitude.example/events", headers: [], body: "json" } },
      { id: app, name: "Items", kind: "applovin", applovin: { event_key: "fixture" } }],
    plan: [...Object.entries(events).map(([moment, event]) => ({ moment, cells: [{ key: "cell-" + moment, connector_id: amp, event,
      rules: { how_often: "always", ...(moment.startsWith("popup") && { screens: [pay.public_id] }) },
      fields: moment.startsWith("popup") ? [{ ...value("plan", "plan_type"), group: "event" }] : [] }] })),
    { moment: "paywall_seen", cells: [{ key: "view", event: "view_item", connector_id: app, rules: { how_often: "always" },
      fields: [value("value", "price"), value("currency", "currency"), value("items[0].price", "price"), value("items[0].item_id", "m_plan_id"),
        value("items[0].item_name", "m_plan_type"), { name: "items[0].quantity", source: { const: "1" } }] }] }] });
  await vaultPut(s.bindings.DB, s.bindings, { kind: "connector", id: amp }, "api_key", "fixture");
}
async function shop(s: ShopWorld, mode: "events" | "pair") {
  const { q, variant } = await quote(s);
  const pair = mode === "pair", messages = mode === "events";
  const oak = await product(s, 0, messages);
  const pine = pair ? await product(s, 1, false) : undefined;
  const auction = pair ? await s.api("POST", "/auctions", { auction_name: "Pair", quote_id: q.id, status: "active" }) : undefined;
  const email = await section(s, "Email", [{ type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email",
    answer_type: "string", required: true, props: { label: "Email" } }]);
  const pay = await section(s, "Pay", [{ type: "Checkout", question_id: "q_checkout",
    props: { mode: "buy", source: auction ? { auction: auction.public_id } : { offer: oak.id }, plans_look: "theme", price_shown: "total",
      show: { plans: true, summary: !pair, payment: !pair, guarantee: false }, pay_look: { load_on_open: true } } }]);
  const own = [email, pay];
  if (!pair) own.push(await section(s, "Thanks"));
  if (messages) own.push(await section(s, "Exit", [{ type: "ContinueButton", question_id: "claim", props: { label: "Claim",
    dyn: { button_action: { do: "price_list", list: oak.price_lists[0].key, close_popup: true } } } }], { display_mode: "popup" }));
  await s.api("PUT", "/variants/" + variant, { sections: own.map((a, position) => ({ section_id: a.id, position })) });
  if (messages) {
    await s.api("PUT", "/dyn/l7/settings?quote=" + q.public_id, { rules: [{ id: "exit", popup: own.at(-1)!.public_id,
      trigger: { kind: "back_press" }, where: [pay.public_id], once: false }] });
    await connections(s, q, pay);
  }
  if (!pair) await s.publish(q);
  return { q, pay, oak, pine, auction };
}

task("T75.2", "Revised payment", "Order summary and Pay",
  "Enter email and card, tap Pay twice, read the revised total then confirm once",
  ({ width, r, check, picture }) => lab(width, async s => {
    await shop(s, "events");
    const v = await s.open({ holds: [intent] });
    try {
      await v.enter();
      await v.card.fill("fixture");
      const pay = payButton(v.page);
      const total = v.page.locator("[data-l9-total]:visible");
      await pay.tap({ trial: true });
      r.visitor = { before: [await total.innerText(), await pay.innerText()] };
      check(r.visitor.before.every((line: string) => line.includes("$24.99")), "Initial price should be $24.99");
      const box = (await pay.boundingBox())!;
      const tap = () => v.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await tap();
      await poll(async () => v.stops[0]!.arrived, "First payment reply never arrived");
      await tap();
      v.stops[0]!.release();
      await poll(async () => {
        r.visitor.revised = [await total.innerText(), await v.page.locator(".lg-dyn-pay-submit:visible").first().innerText()];
        return r.visitor.revised.every((x: string) => x.includes("$29.99")) || s.side.charges.length > 0;
      }, "Total today and Pay did not both show $29.99");
      const views = v.app.filter(a => a.includes("view_item")).map(a => a.at(-1)?.items?.[0]?.item_name);
      r.store = { views, invoices: s.invoices, beforeConfirmation: [...s.side.charges] };
      check(same(views, ["4_week"]), "Partner should hear the chosen four week plan once");
      check(same(s.invoices, [2999]) && !s.side.charges.length && !s.side.confirmations, "Two taps accepted a price the visitor had not seen");
      await picture(v.page);
      if (!s.side.charges.length && !s.side.confirmations) {
        await pay.tap();
        await words(v.page, "Thanks screen").waitFor();
        await s.drain();
        r.store.charges = s.side.charges;
        check(same(s.side.charges, [{ way: "card", cents: 2999, currency: "usd" }]) && Number(s.side.confirmations) === 1, "Fresh confirmation should pay $29.99 once");
      }
    } finally { await v.close(); }
  }, true));

task("T75.3", "Offer shares", "Product offers in a split",
  "Save Oak at zero and Pine at 100 then try two zeros and visit Pay",
  ({ width, r, check, picture }) => lab(width, async s => {
    const { q, oak, pine, auction } = await shop(s, "pair");
    const path = "/dyn/l8/auctions/" + auction!.public_id;
    // Start with a published split. All changes to shares go through the form.
    await s.api("PUT", path + "/members", { members: [oak.id, pine!.id].map(offer => ({ offer, share: 50 })) });
    await s.publish(q);
    const { page } = await s.open();
    await page.goto(editor + "/admin/leadgen" + path + "?inspector=1");
    const input = (id: string) => page.locator('#l8-members [data-l8-member="' + id + '"] input:visible').first();
    const left = input(oak.id), right = input(pine!.id);
    r.save = [];
    r.panel = [];
    r.store = [];
    for (const amount of [100, 0]) {
      await left.fill("0");
      await right.fill(String(amount));
      const [reply] = await Promise.all([
        page.waitForResponse(x => x.url().endsWith("/members") && x.request().method() === "PUT"),
        page.getByRole("button", { name: "Save shares" }).click()
      ]);
      r.save.push(reply.status());
      check(amount ? reply.ok() : reply.status() === 400, "Wrong response for shares 0 and " + amount);
      const status = page.locator("#l8-message");
      await status.filter({ hasText: /Saved|share above 0/i }).waitFor();
      const message = await status.innerText();
      check((amount ? /Saved/ : /share above 0.*at least one/i).test(message), "Missing share confirmation or refusal");
      await page.reload();
      const after = [Number(await left.inputValue()), Number(await right.inputValue())];
      r.panel.push({ message, after });
      const members = (await s.api("GET", path + "/members")).members;
      const stored = [oak.id, pine!.id].map(id => members.find((x: Row) => x.offer === id)?.share);
      r.store.push(stored);
      check(same(after, [0, 100]) && same(stored, after), "Reload should keep zero and 100");
    }
    const v = await s.open();
    try {
      await v.enter();
      await plans(v.page).first().waitFor();
      await poll(async () => v.replies.length > 0, "No offer reply");
      r.visitor = { "offers returned at checkout": v.replies.map(x => x.offer?.name), plans: await plans(v.page).allInnerTexts() };
      check(v.replies.every(x => x.offer?.id === pine!.id) && r.visitor.plans.length === 1 &&
        /Plus/.test(r.visitor.plans[0]) && r.visitor.plans[0].includes("$19.99") && !/Basic|\$24\.99/.test(await body(v.page)),
        "Only Pine Plus at $19.99 should appear");
      await picture(v.page);
    } finally { await v.close(); }
  }));
