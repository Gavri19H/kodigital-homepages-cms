// Release 2, the find "T37.3 rows 3 to 7": After payment of a Checkout offers 'Choose a screen' and the funnel's pages, and
// keeps the one picked. Written from the find alone, before any product code of it was read. Beside it the other box that
// lists screens (Button, Go to a chosen screen). Every case ends with a fault planted in the loaded page.
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { until, WIDTHS } from "./helpers/dyn-r2-sight";
import { setUp } from "./helpers/t37-controls";
import { operator } from "./helpers/t37-operator";
import { next, type SetUp } from "./helpers/t37-set-up";
import { EDITOR } from "./helpers/t02-nothing-lost";
import { pick } from "./helpers/t41-stage";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const T = 90_000, EMAIL = { type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } };
const PAGES = ["Choose a screen", "Email", "Plans", "Thanks"];

describe.skipIf(!hasSqlite)("release 2: the boxes that list screens", () => {
  let t: SetUp, club: string, n = 0;
  beforeAll(async () => {
    t = await setUp();
    vi.mocked(globalThis.fetch).mockImplementation(async (input: any, init?: any) => { // the card company, only read
      const url = new URL(String(input?.url ?? input)), method = String(init?.method ?? input?.method ?? "GET");
      if (method === "GET" && /\/v1\/prices\/price_four_weeks$/.test(url.pathname)) return Response.json({ id: "price_four_weeks", object: "price", active: true, livemode: false, currency: "usd", type: "recurring",
        unit_amount: 900, unit_amount_decimal: "900", recurring: { interval: "week", interval_count: 4 }, product: "prod_four_weeks", metadata: {} });
      return method === "GET" ? Response.json({ object: "list", has_more: false, data: [] }) : Response.json({ error: { type: "invalid_request_error", message: "Not part of this stand-in" } }, { status: 400 });
    });
    club = String((await t.kit.send("POST", "/dyn/l8/offers", { name: "Club", provider: "stripe", mode: "test", status: "active",
      products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900, interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }],
      price_lists: [], codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } } })).id);
  }, 120_000);
  afterAll(() => t?.close());

  /** Email on the shared first page, then Plans with a Checkout and a second button, then Thanks. */
  async function open(width: number) {
    const checkout = { type: "Checkout", question_id: "q_pay", props: { source: { offer: club }, mode: "buy", show: { plans: true, summary: false, payment: true, guarantee: false } } };
    const plans = await t.screen("Plans", [checkout, next, { type: "ContinueButton", question_id: "b_jump", props: { label: "Jump" } }]);
    const q = await t.funnel(`Pages ${++n}`, await t.screen("Email", [EMAIL, next]), [plans, await t.plain("Thanks")]);
    const p: Page = await t.kit.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(10_000);
    p.removeAllListeners("dialog"); p.on("dialog", d => { d.accept().catch(() => {}); });
    const op = operator(p, EDITOR);
    return { p, op, at: async (part: string, funnel = false) => { await op.go(`/sections/${plans.public_id}/edit?quote_id=${q.id}${funnel ? `&funnel=${q.funnel}` : ""}`); await pick(p, part); } };
  }
  const after = (p: Page) => p.getByLabel("After payment", { exact: true }).filter({ visible: true }).first();
  const jump = (p: Page) => p.locator("select:visible:not(#l4-action)").filter({ has: p.locator("option", { hasText: /^\s*Thanks\s*$/ }) }).first();
  const read = async (box: ReturnType<typeof after>) => await box.count()
    ? box.evaluate((e: any) => ({ now: (e.selectedOptions[0]?.label ?? "").trim() as string, all: [...e.options].map((o: any) => o.label.trim() as string) })) : { now: "no box in sight", all: [] as string[] };
  const offers = async (p: Page) => { const got = await read(after(p)); return JSON.stringify(got.all) === JSON.stringify(PAGES) ? "" : `After payment should offer ${JSON.stringify(PAGES)}, saw ${JSON.stringify(got)}`; };
  const shows = async (box: ReturnType<typeof after>, name: string) => { const got = await read(box); return got.now === name ? "" : `the box should show ${name}, saw ${JSON.stringify(got)}`; };
  const first = (box: ReturnType<typeof after>) => box.evaluate((e: any) => { e.selectedIndex = 0; });

  describe.each(WIDTHS)("%s", (_, width) => {
    it.each([["without", false], ["with", true]] as const)("T37.3 row 3: After payment offers 'Choose a screen', Email, Plans, Thanks, %s the funnel in the address", async (_words, funnel) => {
      const { p, op, at } = await open(width);
      try {
        await at("q_pay", funnel); await op.more("After");
        expect(await until(() => offers(p))).toBe("");
        expect(await until(() => shows(after(p), "Choose a screen"))).toBe("");
        await after(p).evaluate((e: any) => [...e.options].find((o: any) => o.label.trim() === "Thanks").remove());
        expect(await offers(p), "planted: Thanks taken out of the list").not.toBe("");
      } finally { await p.context().close(); }
    }, T);

    it("T37.3 rows 3 to 7: Thanks picked, Save, opened again: still Thanks", async () => {
      const { p, op, at } = await open(width);
      try {
        await at("q_pay"); await op.more("After");
        expect(await until(() => offers(p)), "before the pick").toBe("");
        await after(p).selectOption({ label: "Thanks" });
        expect(await until(() => shows(after(p), "Thanks")), "picked").toBe("");
        await op.saveScreen(); await at("q_pay"); await op.more("After");
        expect(await until(() => shows(after(p), "Thanks")), "opened again").toBe("");
        expect(await until(() => offers(p)), "opened again").toBe("");
        await first(after(p));
        expect(await shows(after(p), "Thanks"), "planted: the box back on its first entry").not.toBe("");
      } finally { await p.context().close(); }
    }, T);

    it("T37.3 beside row 3: Button, Go to a chosen screen: Thanks picked, Save, opened again: still Thanks", async () => {
      const { p, op, at } = await open(width);
      try {
        await at("b_jump"); await p.locator("#l4-action:visible").selectOption({ label: "Go to a chosen screen" });
        await jump(p).waitFor(); console.log("R2 | Button's screens at", width, JSON.stringify(await read(jump(p))));
        await jump(p).selectOption({ label: "Thanks" });
        expect(await until(() => shows(jump(p), "Thanks")), "picked").toBe("");
        await op.saveScreen(); await at("b_jump");
        expect(await until(() => shows(jump(p), "Thanks")), "opened again").toBe("");
        await jump(p).evaluate((e: any) => { e.selectedIndex = [...e.options].findIndex((o: any) => o.label.trim() !== "Thanks"); });
        expect(await shows(jump(p), "Thanks"), "planted: another entry stands in the box").not.toBe("");
      } finally { await p.context().close(); }
    }, T);
  });
});
