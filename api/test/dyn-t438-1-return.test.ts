// Batch T17: whoever paid at the bank gets the purchase finished, also in a browser that remembers nothing, and never pays
// twice. Judged only by what the buyer sees from the return on, by the server's answers, and by what the stand-in card
// company was asked for; see helpers/t17-new-browser.ts. The return address is taken as the page gives it to the card company.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { BUYERS, CLAIM, closeBrowsers, GO, openShop, PLAN, THANKS, type Setup, type Shop, type Visit } from "./helpers/t17-new-browser";

type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const sessionStorage: InPage, localStorage: InPage, location: InPage, globalThis: InPage;

const REFUSED = /declin|refus|reject|(didn.t|did not|wasn.t|was not|not) (approved?|authori[sz]ed|go through|confirm(ed)?)|payment failed|couldn.t (verify|authenticate|approve)|unable to (verify|authenticate)/i;
const PAY = /\b(pay|buy|subscribe|purchase|paypal)\b/i;
const FIRST = BUYERS[0]!;
let shop: Shop;
afterEach(async () => { const last = shop as Shop | undefined; shop = undefined!; await last?.close(); }, 30_000);
afterAll(closeBrowsers, 30_000);

const button = (visit: Visit, name: RegExp | string) => visit.page.getByRole("button", { name }).filter({ visible: true }).first();
const ready = (visit: Visit, name: RegExp | string) => button(visit, name).isEnabled({ timeout: 50 }).catch(() => false);
const words = (text = "") => text.replace(/\s+/g, " ").trim();
const now = (visit: Visit) => words(visit.seen.at(-1)?.text);
async function until(visit: Visit, ms: number, what: () => Promise<boolean>) {
  const from = Date.now();
  while (Date.now() - from < ms) { if (await what()) return Date.now() - from; await visit.page.waitForTimeout(50); }
  return undefined;
}

/** From wherever the funnel stands to the bank's page, as a buyer goes: types the email, picks the plan, presses Pay. */
async function pay(visit: Visit, email: string, options: { exit?: boolean; plan?: string } = {}) {
  let claimed = !options.exit;
  const plan = options.plan ?? PLAN;
  const there = await until(visit, 25_000, async () => {
    const field = visit.page.locator("input[type=email]:visible").first();
    if (await field.isVisible().catch(() => false) && !(await field.inputValue().catch(() => "-"))) await field.fill(email).catch(() => {});
    if (await ready(visit, GO)) { await button(visit, GO).click({ timeout: 1000 }).catch(() => {}); return false; }
    if (!await ready(visit, PAY)) return false;
    if (!claimed) { claimed = true; await claimDiscount(visit); return false; }
    return true;
  });
  if (there === undefined) throw new Error("SET-UP: no way to the pay button; the page says: " + now(visit).slice(0, 600) + " | " + visit.errors.join("; ") + " | " + shop.side.unknown.join(", ")
    + " | " + visit.replies.filter(one => one.status >= 400).map(one => one.path + " " + one.status + " " + one.body.slice(0, 200)).join("; "));
  await visit.page.getByText(plan, { exact: true }).filter({ visible: true }).first().click();
  if (plan === PLAN) await expect.poll(() => now(visit), { timeout: 5000 }).toContain("$24.99");
  await visit.page.waitForTimeout(300);
  await button(visit, await ready(visit, /^paypal$/i) ? /^paypal$/i : PAY).click();
  await visit.page.waitForURL(/bank\.example\.com/, { timeout: 15_000 });
  return new URL(visit.page.url()).searchParams.get("id")!;
}
/** The visitor wants to leave, and takes the lower price that is offered. */
async function claimDiscount(visit: Visit) {
  await visit.page.waitForTimeout(500);
  const before = now(visit);
  await visit.page.evaluate(() => globalThis.history.back());
  await button(visit, CLAIM).click().catch(error => { throw new Error(`SET-UP: no exit discount; before "${before.slice(0, 200)}", after "${now(visit).slice(0, 200)}" ${String(error).slice(0, 80)}`); });
}

/** A buyer stands at the bank and says yes or no there: the address the card company then sends the browser to. */
async function atTheBank(setup: Setup, yes = true) {
  shop = await openShop(setup);
  const visit = await shop.browser(setup.who === "signed in" ? FIRST : undefined);
  await visit.page.goto(setup.test ? shop.testAddress : shop.address);
  await until(visit, 15_000, () => ready(visit, GO));
  await visit.page.waitForTimeout(300);
  shop.usual = new Set(visit.replies.map(one => one.path));
  const payment = await pay(visit, FIRST.email, setup);
  return { visit, payment, address: shop.side.decide(payment, yes) };

}
import { check, look } from "./helpers/dyn-t438-see";

describe("piece 6", () => {
  for (const width of [390, 1280]) {
    it("T438.2-13 S0:REFUSED-LINE-TOUCHES " + width, async () => {
      const { address } = await atTheBank({ width, way: "bank check", who: "email only" }, false);
      const fresh = await shop.browser();
      await fresh.page.goto(address);
      const line = fresh.page.getByText(REFUSED).filter({ visible: true }).first();
      await line.waitFor();
      const card = fresh.page.locator(".lg-dyn-pay-card:visible").first();
      await card.waitFor();
      const style = await look(line);
      const a = await line.boundingBox(), b = await card.boundingBox();
      const gap = b!.y - a!.y - a!.height;
      check("Return refused in private window", { style, gap }, "readable refusal at least 8px above card",
        style.readable && gap >= 8 && !shop.side.charges.length);
    }, 90000);
    it("T438.2-14 S0:RETURN-SENTENCE " + width, async () => {
      const { address } = await atTheBank({ width, way: "bank check", who: "email only", other: "no paywall" });
      shop.versionB();
      const fresh = await shop.browser();
      await fresh.page.goto(address);
      const line = fresh.page.getByText(/active membership|payment successful/i).first();
      await line.waitFor();
      const style = await look(line);
      const red = await line.evaluate((el: any) => {
        const s = globalThis.getComputedStyle(el);
        return s.getPropertyValue("--lg-role-error").trim();
      });
      check("Paid return to version without Checkout", { style, red }, "neutral or positive membership status",
        style.readable && style.live && style.colour !== red && !await line.evaluate((el: any) => !!el.closest('[role=alert]')));
    }, 90000);
    it("T438.3-23 S0:BANK-RETURN-OTHER-TAB " + width, async () => {
      const { address } = await atTheBank({ width, way: "bank check", who: "email only" }, false);
      const fresh = await shop.browser();
      const { page } = fresh;
      let resume!: () => void, hit!: () => void;
      let reached = false;
      hit = () => { reached = true; };
      const gate = new Promise<void>(resolve => { resume = resolve; });
      await page.route("https://js.stripe.com/**", async route => {
        hit();
        await gate;
        await route.fallback();
      });
      await page.goto(address, { waitUntil: "commit" });
      try {
        await expect.poll(() => reached, { timeout: 10000, message: "Bank return did not request Stripe" }).toBe(true);
        // Same-origin writer, using the exact paid marker of T55. No receipt
        // is inserted into the returning tab or into its session storage.
        const sibling = await fresh.context.newPage();
        await sibling.goto(shop.address, { waitUntil: "domcontentloaded" });
        const quote = await page.evaluate(() => {
          for (const script of globalThis.document.scripts) {
            const id = /"quote_id"\s*:\s*"([^"]+)"/.exec(script.textContent);
            if (id) return id[1];
          }
        });
        check("Open bank return", quote, "quote on this page", !!quote);
        await sibling.evaluate(id => localStorage.setItem("lg_dyn_l9_paid:" + id, "1"), quote);
        await page.bringToFront();
        await page.waitForTimeout(300);
      } finally { resume(); }
      await until(fresh, 10000, async () => REFUSED.test(now(fresh)));
      check("Other tab paid while bank reply loads", now(fresh), "bank refusal still explained",
        REFUSED.test(now(fresh)) && !now(fresh).includes(THANKS));
    }, 90000);
  }
});

// T336's Checkout inspector, T309's section save and T247's interrupted replies.
import { world } from "./helpers/dyn-t226-page";
import { carrier, Row, setup } from "./helpers/dyn-t309-table";
import { editor } from "./helpers/t41-stage";
import { line, pressAndHear, settle } from "./helpers/dyn-t247-pieces";
import { judge, labels, twice } from "./helpers/cms-design";
const copy = [
  ["Continue", "Seguir"], ["Checkout progress", "Progreso de compra"],
  ["Create account", "Crear cuenta"], ["Add offer", "Añadir oferta"], ["Get the app", "Descargar la aplicación"],
  ["Active membership", "Tu suscripción ya está activa."], ["Payment successful", "התשלום הצליח"],
] as const;
describe("piece 9", () => {
  for (const width of [390, 1280]) {
    it("T438.2-15 S0:ADDON-STEP-WORDS " + width, async () => {
      const w = await world([carrier("checkout")]);
      try {
        const f = await setup(w, "checkout");
        const p = await editor(w.s, width);
        const row = new Row(w, "checkout", { task: "T438", name: "Words", slug: "words",
          parts: ["checkout"], keepToastPosition: true, async run() {} }, f, p);
        await row.start();
        const root = '[data-insp-entry="part-checkout"]';
        const panel = p.locator(root).filter({ visible: true }).first();
        async function content() {
          await panel.locator('[data-insp-tab-btn="Content"]').click();
          await settle(p);
          for (const summary of await panel.locator("details:not([open]) > summary").all()) {
            if (await summary.isVisible()) await summary.click();
          }
          await settle(p);
        }
        const field = (name: string) => panel.getByRole("textbox", { name, exact: true })
          .or(panel.getByPlaceholder(name, { exact: true })).filter({ visible: true });
        await content();
        const missing: string[] = [];
        for (const [label] of copy) if (await field(label).count() !== 1) missing.push(label);
        check("Open older Checkout and unfold Content", missing, "one editable field for each checkout message", !missing.length);
        const findings = [...await judge(p, { root, fits: true, panelSpacing: true }), ...twice(await labels(p, root))];
        for (const [label, value] of copy) {
          await field(label).fill(value);
          await field(label).press("Tab");
        }
        row.replies.way = "refused";
        const failure = await pressAndHear(p, row.saveButton, row.mine, line(p, "Not saved. Try again."));
        check("Refuse Save", failure, "Not saved. Try again.", !failure);
        for (const [label, value] of copy) expect.soft(await field(label).inputValue(), label).toBe(value);
        row.replies.way = "lost";
        await pressAndHear(p, row.saveButton, row.mine, line(p, "Saved."));
        if (await row.saveButton.isEnabled()) await row.saveButton.click();
        await settle(p);
        const stored = JSON.stringify(await f.read());
        check("Save after lost answer", row.replies.asked.map(a => a.status), "no duplicate write and every word stored",
          row.replies.asked.length === 2 && copy.every(([, value]) => stored.includes(value)));
        await p.reload();
        await row.open();
        await content();
        for (const [label, value] of copy) expect.soft(await field(label).inputValue(), "Reload " + label).toBe(value);
        const action = field("Continue");
        await action.fill("Continuar");
        await action.press("Tab");
        row.replies.way = "late";
        const count = row.replies.asked.length;
        const saving = row.save(false);
        try {
          await expect.poll(() => row.replies.asked.length).toBe(count + 1);
          await row.saveButton.evaluate((el: any) => el.click());
        } finally { row.replies.release(); }
        await saving;
        check("Double Save", row.replies.asked.length - count, "one update", row.replies.asked.length === count + 1);
        const current = await f.read();
        current.content_json.components[1].props.texts = {
          ...current.content_json.components[1].props.texts, retry: "Otro intento",
        };
        await row.seed(current);
        await action.fill("Ir");
        await action.press("Tab");
        await row.saveButton.click();
        await settle(p);
        check("Save over another window", await action.inputValue(), "other window preserved and draft retained",
          JSON.stringify(await f.read()).includes("Otro intento") && await action.inputValue() === "Ir");
        check("Inspect Content", findings, "approved controls, labels, appearance and spacing", !findings.length);
      } finally { await w.close(); }
    }, 120000);
  }
});
