import { exactWait } from "./helpers/page-ready";
import { afterAll, expect, it } from "vitest";
import type { Page } from "playwright";
import { closeBrowser, openShop, PriceSide, type Setup } from "./helpers/t07-checkout";

type Plan = "A" | "B" | "C";
type Run = {
  shown: Plan[];
  first: Plan;
  line?: boolean;
  beside?: boolean;
  app?: boolean;
  stripe?: "late B" | "refuse B" | "refuse all";
  matchingB?: boolean;
  loseA?: boolean;
};
const line = "Renews at {renews_at} every {period}";
const regular = { A: "$29.99", B: "$34.99", C: "$34.99" };
const intro = { A: "$12.99", B: "$15.99", C: "$6.99" };
const renewal = (name: Plan) => `Renews at ${regular[name]} every 4 weeks`;
const plans: Run = { shown: ["A", "C"], first: "A", line: true };
const cards: Run = { shown: ["A", "B"], first: "A" };
const beside: Run = { ...cards, beside: true };
let serial = 0;
afterAll(closeBrowser);

function product(name: Plan, weeks: number, regular: number, first?: number) {
  return { name, appId: name, weeks, ref: "price_" + name, introRef: "price_intro_" + name, price: { regular, first } };
}

class Club extends PriceSide {
  override readonly home = `https://shop${++serial}.example`;
  readonly late: { asked: number; answered?: number }[] = [];
  readonly purchases: string[] = [];
  constructor(private run: Run) {
    // PriceSide's app uses its first row as the transition target for the one-week plan.
    super([product("B", 4, 3499, 1599), product("A", 4, 2999, 1299), product("C", 1, 699)]);
  }

  override async answer(request: Request) {
    const { origin, pathname } = new URL(request.url);
    const stripe = origin !== this.home;
    if (stripe && request.method === "GET" && /^\/v1\/(prices|plans|products)\b/.test(pathname)) {
      const b = pathname.endsWith("/price_B");
      if (this.run.app || this.run.stripe === "refuse all" || (b && this.run.stripe === "refuse B")) {
        return Response.json({ error: { message: "Price unavailable" } }, { status: 503 });
      }
      if (b && this.run.stripe === "late B") {
        const read: (typeof this.late)[number] = { asked: Date.now() };
        this.late.push(read);
        await new Promise(resolve => setTimeout(resolve, 2000));
        const reply = await super.answer(request);
        if (reply.ok) read.answered = Date.now();
        return reply;
      }
    }
    if (request.method === "POST" && /\/(subscriptions|payment_intents|confirm|pay|finalize)$/.test(pathname)) {
      this.purchases.push(pathname);
    }
    return super.answer(request);
  }

  products() {
    const typed = { A: 2499, B: this.run.matchingB ? 3499 : 3999, C: 699 };
    return (["A", "B", "C"] as const).map((name, i) => {
      const row = this.plans.find(p => p.name === name)!;
      const period = { unit: "week", count: row.weeks };
      return { name, key: "new_" + (i + 1), kind: "subscription", addon: false, period, interval: period,
        regular_cents: typed[name], first_cents: row.price.first, provider_ref: row.ref, labels: [],
        ...(this.run.app && { app_plan_id: name }), ...(name === "C" && { renews_into: "new_2" }) };
    });
  }
}

function layout(run: Run): NonNullable<Setup["checkout"]>["sections"] {
  return (offer, A, B, C) => {
    if (!A || !B || !C) throw Error("Club needs all three saved products");
    const keys = { A, B, C };
    const section = (name: string, part?: unknown) => ({ name, components: [
      { type: "TextBlock", question_id: name + "_title", props: { role: "body", text: name } },
      ...(part ? [part] : []),
      { type: "ContinueButton", question_id: name + "_go", props: { label: "Continue" } },
    ] });
    const checkout = (plans: boolean, payment: boolean) => ({
      type: "Checkout", question_id: plans ? "club_plans" : "club_payment", props: {
        source: { offer }, mode: "buy", show: { plans, payment, summary: false, guarantee: false },
        plans_look: "cards", price_shown: "total",
        ...(plans && { products: run.shown.map(p => keys[p]), picked_first: keys[run.first],
          plan_cards_look: { tap_action: "picks", line_under_button: run.line ? line : "" } }),
      },
    });
    return {
      welcome: section("Welcome", { type: "EmailInputQuestion", question_id: "club_email", question_key: "email",
        internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }).components,
      checkout: [section("Plans", checkout(true, !!run.beside)), ...(run.beside ? [] : [section("Payment", checkout(false, true))])],
      thanks: section("Thanks").components,
    };
  };
}

interface Card { name: Plan; selected: boolean; crossed: string[]; plain: string[] }
interface View { lines: string[]; cards: Card[] }
// Runs before the visitor script, including on reload. Keep distinct states, even if a
// second render replaces the first before a Playwright assertion could see it.
function watch() {
  const w = globalThis as any, doc = w.document; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (w.top !== w) return;
  type Element = typeof doc.body;
  const visible = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getClientRects().length;
  const views: View[] = [];
  let previous = "";
  function sample() {
    if (!doc.body) return;
    const lines = [...doc.querySelectorAll("[data-l9-renewal]")].filter(visible)
      .map(e => String(e.innerText).replace(/\s+/g, " ").trim()).filter(Boolean);
    const cards = [...doc.querySelectorAll("[data-l9-plan]")].filter(visible).map((e: Element) => {
      const name = e.querySelector("[data-l9-name]")?.innerText.trim() as Plan;
      const selected = e.getAttribute("aria-checked") === "true" || e.getAttribute("aria-selected") === "true";
      const crossed: string[] = [], plain: string[] = [];
      for (const part of [e, ...e.querySelectorAll("*")]) {
        if (!visible(part)) continue;
        let strike = false;
        for (let parent = part; parent; parent = parent.parentElement) {
          if (w.getComputedStyle(parent).textDecorationLine.includes("line-through")) strike = true;
        }
        for (const node of part.childNodes) {
          if (node.nodeType !== 3) continue;
          const text = node.textContent.trim();
          if (strike && text) crossed.push(text);
          else plain.push(...(text.match(/\$[\d,.]+/g) ?? []));
        }
      }
      return { name, selected, crossed, plain };
    });
    const key = JSON.stringify({ lines, cards });
    if (key !== previous) { views.push({ lines, cards }); previous = key; }
  }
  new w.MutationObserver(sample).observe(doc, { subtree: true, childList: true, characterData: true, attributes: true });
  function frame() { sample(); w.requestAnimationFrame(frame); }
  frame();
  w.readClub = () => { sample(); return views; };
}

async function read(page: Page): Promise<View[]> {
  return page.evaluate(() => (globalThis as unknown as { readClub(): View[] }).readClub());
}

async function visit(run: Run, action: "open" | "pick" | "twice" | "back" | "switch" | "reload" = "open") {
  const side = new Club(run), email = `visitor${serial}@example.com`;
  const requests: string[] = [];
  let aId: string | undefined, lostA = false;
  let pending = 0, activity = Date.now();
  const shop = await openShop({
    typed: { regular: 2499, first: 1299 }, charged: { regular: 2999, first: 1299 }, width: 390,
    checkout: {
      single: false, paypro: false, separatePages: true, sections: layout(run),
      emailOffer: { name: "Club", product: "A", ref: "price_A", catalogue: { side, products: side.products(), app: !!run.app } },
      async intercept(request, response) {
        if (!new URL(request.url).pathname.startsWith("/lg/dyn/")) return;
        if (aId && new URL(request.url).pathname === "/lg/dyn/pay/regular-prices") {
          const { product_ids } = await request.clone().json<{ product_ids: string[] }>();
          if (product_ids.includes(aId)) {
            lostA = true;
            return "handled";
          }
        }
        pending++;
        response.once("close", () => { pending--; activity = Date.now(); });
      },
      async partner(request, response) {
        requests.push(`${request.method} ${new URL(request.url).pathname} ${response.status}`);
        activity = Date.now();
      },
      async reply(path, status, body) {
        if (run.loseA && path === "/lg/dyn/l8/offer" && status === 200) {
          aId = JSON.parse(body.toString()).products.find((p: { name: string }) => p.name === "A").id;
        }
      }, opened() {},
      confirm() { side.purchases.push("browser confirmation"); return {}; },
    },
    async arrange({ ok, quote }) {
      const [funnel] = quote.funnels as { public_id: string }[];
      await ok("PUT", `/funnels/${funnel!.public_id}/frame`, { frame_config_json: {
        version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
        back: { style: "text", position: "in_card", label: "Back", history_fallback: false },
      } });
    },
    async before(page) {
      await page.addInitScript(watch);
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (request.method() === "POST" && /\/pay\/.*\/(intent|one-tap|finalize|confirm|purchase)$/.test(path)) side.purchases.push(path);
      });
    },
  });
  const { page } = shop;
  const next = page.getByRole("button", { name: "Continue", exact: true });
  const card = (name: Plan) => page.locator("[data-l9-plan]:visible").filter({ has: page.getByText(name, { exact: true }) });
  const enter = async () => {
    const field = page.locator("input[type=email]:visible").first();
    await field.fill(email);
    await next.tap();
  };
  const story = () => [...requests, ...side.calls.filter(s => s.startsWith("page "))].join("\n");
  const history: View[] = [];
  const stops: { view: View; picked: Plan }[] = [];
  async function settle(picked: Plan) {
    await card(picked).waitFor();
    let count = 0;
    const end = Date.now() + 8000;
    for (;;) {
      const views = await read(page);
      if (views.length !== count) { count = views.length; activity = Date.now(); }
      if (Date.now() - activity > 600 && !pending && side.late.every(r => r.answered)) {
        stops.push({ view: views.at(-1)!, picked });
        return;
      }
      if (Date.now() > end) throw Error("Plans did not settle: " + JSON.stringify(views.at(-1)) + "\n" + story());
      await page.waitForTimeout(50);
    }
  }

  try {
    await enter();
    const target = run.shown.at(-1)!;
    let switched = 0, reloaded = -1;
    if (action === "switch") {
      await card("C").waitFor();
      // Switch during the read, without waiting for the renewal line.
      const until = Date.now() + 1200;
      while (!side.late.length && Date.now() < until) await exactWait(page, 20);
      expect((await read(page)).at(-1)?.cards.find(c => c.selected)?.name, story()).toBe("C");
      await card("A").tap();
      switched = Date.now();
      await settle("A");
    } else {
      if (run.loseA) {
        await card("A").waitFor();
        await expect.poll(() => lostA).toBe(true);
        expect((await read(page)).at(-1)?.cards.find(c => c.selected)?.name).toBe("A");
      } else await settle(run.first);
      if (action !== "open") {
        if (action === "twice") {
          await card(target).scrollIntoViewIfNeeded();
          const box = (await card(target).boundingBox())!;
          for (let i = 0; i < 2; ++i) {
            if (i) await exactWait(page, 80);
            await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
          }
        } else await card(target).tap();
        await settle(target);
        if (action === "back") {
          await next.tap();
          await page.getByText("Payment", { exact: true }).filter({ visible: true }).first().waitFor();
          await page.locator("[data-lg-back]:visible").first().tap();
          await settle(target);
        }
        if (action === "reload") {
          history.push(...await read(page));
          reloaded = history.length;
          await page.reload();
          const field = page.locator("input[type=email]:visible").first();
          await field.or(card(target)).first().waitFor();
          if (await field.isVisible()) await enter();
          await settle(target);
        }
      }
    }
    history.push(...await read(page));
    expect(side.purchases, story()).toEqual([]);
    expect(side.charges, story()).toEqual([]);
    expect(side.paidSubscriptions, story()).toEqual([]);
    const trace = history.map(view => JSON.stringify(view)).join("\n") + "\n" + story();
    for (const [index, view] of history.entries()) {
      const picked = view.cards.find(c => c.selected)?.name;
      const where = `Visible state ${index + 1}\n${trace}`;
      if (reloaded >= 0 && index >= reloaded && picked) expect(picked, where).toBe("B");
      if (view.lines.length) expect(view.lines, where).toEqual(run.line && picked ? [renewal(picked)] : []);
      for (const c of view.cards) {
        if (run.beside && c.selected) continue;
        if (c.crossed.length) expect(c.crossed, where).toEqual(c.name === "C" ? [] : [regular[c.name]]);
      }
    }
    for (const { view, picked } of stops) {
      const where = JSON.stringify(view) + "\n" + story();
      expect(view.cards.map(c => c.name).sort(), where).toEqual([...run.shown].sort());
      expect(view.cards.filter(c => c.selected).map(c => c.name), where).toEqual([picked]);
      expect(view.lines, where).toEqual(run.line ? [renewal(picked)] : []);
      for (const c of view.cards) {
        if (run.beside && c.selected) continue;
        if (!run.line) expect(c.plain, where).toContain(intro[c.name]);
        if (!run.line && c.name !== "C" && run.stripe !== "refuse B") expect(c.crossed, where).toEqual([regular[c.name]]);
      }
    }
    if (run.stripe === "late B") {
      const first = side.late[0];
      expect(first?.answered, story()).toBeDefined();
      if (switched) {
        expect(switched, story()).toBeGreaterThanOrEqual(first!.asked);
        expect(switched, story()).toBeLessThan(first!.answered!);
      }
    }
  } finally { await shop.close(); }
}

for (const app of [false, true]) {
  const source = app ? "App account" : "This offer";
  it(`T63.1.1 opens with A — ${source}`, () => visit({ ...plans, app }), 30_000);
  it(`T63.1.2 C renews into hidden B — ${source}`, () => visit({ ...plans, app }, "pick"), 30_000);
  it(`T63.2.1 both cards before Payment — ${source}`, () => visit({ ...cards, app }), 30_000);
  it(`T63.2.2 unpicked B beside Payment — ${source}`, () => visit({ ...beside, app }), 30_000);
}

it("T63.1.3 two quick taps on C", () => visit(plans, "twice"), 30_000);
it("T63.1.4 Back from Payment keeps C", () => visit(plans, "back"), 30_000);
const delayed: Run = { ...plans, first: "C", stripe: "late B" };
it("T63.1.5 waits for hidden B", () => visit(delayed), 30_000);
it("T63.1.5 A survives B's late answer", () => visit(delayed, "switch"), 30_000);
it("T63.1.6 C alone without renewal text survives price refusal",
  () => visit({ shown: ["C"], first: "C", stripe: "refuse all" }, "pick"), 30_000);

it("T63.2.3 A becomes unpicked", () => visit(beside, "pick"), 30_000);
it("T63.2.4 reload keeps B picked", () => visit(beside, "reload"), 30_000);
it("T63.2.5 B remains available without its regular price", () => visit({ ...beside, stripe: "refuse B" }), 30_000);
it("T63.2.6 B's typed regular price already matches", () => visit({ ...beside, matchingB: true }), 30_000);

it("T63.1.7 C shows its renewal when A never answers", () => visit({ ...plans, loseA: true }, "pick"), 30_000);
