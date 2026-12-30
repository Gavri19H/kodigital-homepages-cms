import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  closeBrowser, emailQuestion, FOUR_PLAN, go, hasBrowser, HOST, plansOnly,
  startShop, text, WIDTHS, type Shop, type Visit,
} from "./helpers/dyn-t74-shop";

const EMAIL = "Enter your email address.";
const PAY = "Choose your membership.";
const EXTRA = "Membership details follow.";
const OFFER = "/lg/dyn/l8/offer";
const UNAVAILABLE = "This offer isn't available right now.";

// Model a browser without CSS :has(). Keep the same UA and requests in both
// browsers. Reporting false alone would still let Chromium apply the rules.
const olderStyles = String.raw`(() => {
  const supports = CSS.supports.bind(CSS);
  const older = s => s.replace(/:has\(/gi, ":unsupported-has(");
  CSS.supports = (...args) => args.length === 1 ? supports(older(args[0])) : supports(...args);
  function parse(sheet) {
    for (let i = sheet.cssRules.length - 1; i >= 0; --i) {
      let rule = sheet.cssRules[i];
      if (rule.selectorText && older(rule.selectorText) !== rule.selectorText) {
        sheet.deleteRule(i);
        continue;
      }
      if (rule instanceof CSSSupportsRule && older(rule.conditionText) !== rule.conditionText) {
        sheet.insertRule(older(rule.cssText), i);
        sheet.deleteRule(i + 1);
        rule = sheet.cssRules[i];
      }
      if (rule.cssRules) parse(rule);
    }
  }
  document.addEventListener("load", e => {
    if (e.target instanceof HTMLLinkElement && e.target.sheet) parse(e.target.sheet);
  }, true);
  new MutationObserver(records => {
    const styles = new Set();
    for (const {target, addedNodes} of records) {
      if (target instanceof HTMLStyleElement) styles.add(target);
      for (const node of addedNodes) {
        if (node instanceof HTMLStyleElement) styles.add(node);
        else if (node instanceof Element) node.querySelectorAll("style").forEach(s => styles.add(s));
      }
    }
    for (const style of styles) if (style.sheet) parse(style.sheet);
  }).observe(document, { childList: true, subtree: true });
})();`;

async function checkBrowser(page: Page, current: boolean) {
  const probe = await page.addStyleTag({ content: ":root:has(> body) { --t97-probe: yes; }" });
  const seen = await page.evaluate(`({
    reports: CSS.supports("selector(:has(*))"),
    applies: getComputedStyle(document.documentElement).getPropertyValue("--t97-probe").trim() === "yes"
  })`);
  await probe.evaluate(node => node.remove());
  expect(seen, JSON.stringify(seen)).toEqual({ reports: current, applies: current });
}

// The HTTPS shop can interrupt an actual worker response after its first byte.
function certificate() {
  const dir = mkdtempSync(".t97-");
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
      "-subj", "/CN=" + HOST, "-keyout", dir + "/key", "-out", dir + "/cert"], { stdio: "ignore" });
    return { key: readFileSync(dir + "/key"), cert: readFileSync(dir + "/cert") };
  } finally { rmSync(dir, { recursive: true }); }
}

type Quote = Awaited<ReturnType<Shop["quote"]>>;
let shop: Shop, single: Quote, double: Quote;
let cuts: { status: number; bytes: number }[] | undefined;

async function makeFunnel(offer: string, second: boolean) {
  const quote = await shop.quote(second ? "Double" : "Single");
  const email = await shop.screen("Email", [text("email_line", EMAIL), emailQuestion, go("email_next")]);
  const pay = await shop.screen("Pay", [text("pay_line", PAY), {
    type: "Checkout", question_id: "checkout", props: {
      source: { offer }, mode: "buy", show: { ...plansOnly, payment: true },
      plans_look: "theme", price_shown: "total",
    },
  }, go("pay_next")]);
  const done = await shop.screen("Done", [text("done_line", "All done."), go("done_next")]);
  await shop.lay(quote, email, [pay, done]);
  if (second) {
    const extra = await shop.screen("Details", [text("details_line", EXTRA), go("details_next")]);
    await shop.send("PUT", "/variants/" + quote.variant, {
      pages: [[pay, extra], [done]].map(parts => ({
        slots: parts.map(part => ({ kind: "fixed", section_id: part.id })),
      })),
    });
  }
  shop.live(quote);
  return quote;
}

const line = (page: Page, words: string) => page.getByText(words, { exact: true }).filter({ visible: true }).first();
const buttons = (page: Page) => page.getByRole("button", { name: "Continue", exact: true })
  .or(page.locator("button, a, [role=button]").filter({ hasText: /^\s*Continue\s*$/i }))
  .filter({ visible: true });

async function checkContinue(visit: Visit, shows: boolean) {
  const visible = buttons(visit.page);
  if (shows) await visible.first().waitFor();
  const seen = { page: await visit.reads(), continues: await visible.allInnerTexts() };
  expect(seen.continues, JSON.stringify(seen)).toHaveLength(shows ? 1 : 0);
}

async function atPayment(page: Page) {
  await line(page, PAY).waitFor();
  await line(page, "Test card").waitFor();
}

const cases = [
  [1, "Pay shows the card form without Continue"],
  [2, "reloading Pay keeps Continue hidden"],
  [3, "Back restores Continue on Email"],
  [4, "Continue stays hidden while the offer is pending"],
  [5, "an unavailable offer restores Continue"],
  [6, "neither section on Pay shows Continue"],
  [7, "interrupted offers show Retry without Continue"],
  [8, "current Chromium hides Continue on Pay"],
  [9, "the signed link opens Email with Continue"],
] as const;

describe.skipIf(!hasBrowser)("T97.1 · frame Continue at checkout", () => {
  beforeAll(async () => {
    shop = await startShop({
      tls: certificate(),
      received(url) {
        const log = cuts;
        if (url.pathname === OFFER && log) return async (status, body) => {
          log.push({ status, bytes: body.length });
          return "cut";
        };
      },
    });
    Object.assign(shop.env, { CLOUDFLARE_CF_FETCH_ENABLED: "false" });
    const offer = await shop.offer("Club", [FOUR_PLAN]);
    single = await makeFunnel(offer.id, false);
    double = await makeFunnel(offer.id, true);
  }, 60_000);

  afterAll(async () => {
    try { await shop?.close(); } finally { await closeBrowser(); }
  }, 20_000);

  for (const width of WIDTHS) for (const [row, description] of cases) {
    it(`${row} · ${description} · ${width}`, async () => {
      const current = row === 8;
      const errorsFrom = shop.errors.length, callsFrom = shop.side.calls.length;
      let held = 0, release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      const interrupted: NonNullable<typeof cuts> = [];
      cuts = row === 7 ? interrupted : undefined;
      const visit = await shop.visitor(row === 6 ? double : single, width, async page => {
        if (!current) await page.addInitScript(olderStyles);
        if (row === 4 || row === 5) await page.route("**" + OFFER + "*", async route => {
          held++;
          await gate;
          await route.fulfill({ status: 404, json: { error: "no_offer" } });
        });
      });
      const { page } = visit;
      try {
        await line(page, EMAIL).waitFor();
        await checkBrowser(page, current);
        if (row === 9) return await checkContinue(visit, true);
        await visit.typeInto("q_email", visit.email);
        await page.keyboard.press("Tab");
        await visit.press("Continue");
        await line(page, PAY).waitFor();
        await line(page, EMAIL).waitFor({ state: "hidden" });
        if (row === 4 || row === 5) {
          await expect.poll(() => held, { timeout: 4000 }).toBeGreaterThan(0);
          if (row === 4) {
            // Sample across paints while no offer answer can reach the browser.
            for (let i = 0; i < 6; ++i) {
              await page.evaluate("new Promise(done => requestAnimationFrame(() => done()))");
              await checkContinue(visit, false);
            }
          }
          release();
          if (row === 5) {
            await line(page, UNAVAILABLE).waitFor();
            await checkContinue(visit, true);
          }
        } else if (row === 7) {
          await line(page, "Retry").waitFor();
          expect(interrupted.length, JSON.stringify(interrupted)).toBeGreaterThan(0);
          expect(interrupted.every(c => c.status === 200 && c.bytes > 1), JSON.stringify(interrupted)).toBe(true);
          await checkContinue(visit, false);
        } else {
          await atPayment(page);
          if (row === 2) {
            await page.reload();
            await atPayment(page);
            await checkBrowser(page, false);
          }
          if (row === 3) {
            await page.locator("[data-lg-back]:visible").first().click();
            await line(page, EMAIL).waitFor();
            await line(page, PAY).waitFor({ state: "hidden" });
          }
          if (row === 6) await line(page, EXTRA).waitFor();
          await checkContinue(visit, row === 3);
        }
        expect(shop.side.charges, JSON.stringify(shop.side.charges)).toEqual([]);
      } catch (error) {
        throw new Error(JSON.stringify({
          row, width, page: await visit.reads().catch(() => null), held, cuts,
          errors: shop.errors.slice(errorsFrom), calls: shop.side.calls.slice(callsFrom),
          charges: shop.side.charges, reason: String(error),
        }), { cause: error });
      } finally {
        release();
        await visit.close();
        cuts = undefined;
      }
    }, 40_000);
  }
});
