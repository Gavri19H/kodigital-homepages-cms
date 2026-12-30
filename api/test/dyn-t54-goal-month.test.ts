import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reads, readsFirst } from "./helpers/reads-first";
import { VISITOR, WIDTHS } from "./helpers/t02-nothing-lost";
import { next, setUp as startEditor, words, type SetUp } from "./helpers/t37-set-up";

const otherFormats = ["Mar 1", "March 1", "March 1, 2027"];
const march = "2027-03-01", april = "2027-04-01";

describe.sequential("T54.1 · Pay, right end of the month axis", () => {
  let shop: Awaited<ReturnType<typeof setUp>>;

  beforeAll(async () => { shop = await setUp(); }, 60_000);
  afterAll(async () => { await shop?.close(); });

  it("1 · Goal date offers MAR alongside the existing formats", async () => {
    const format = await shop.editGoal();
    expect(await format.options()).toEqual(expect.arrayContaining(["MAR", ...otherFormats]));
  }, 30_000);

  it("2 · after Save for all, a fresh editor still shows MAR for Goal date", async () => {
    await shop.save("MAR");
    const reopened = await shop.editGoal(false);
    expect(await reopened.selected()).toBe("MAR");
  }, 45_000);

  for (const width of WIDTHS) {
    it(`3 · March 1 gives MAR alone at ${width}`, async () => {
      await shop.save("MAR");
      await shop.visit(width, async page => {
        await enterGoal(page, march);
        expect(await axisEnd(page)).toBe("MAR");
      });
    }, 45_000);

    it(`4 · going Back and changing March to April gives APR alone at ${width}`, async () => {
      await shop.save("MAR");
      await shop.visit(width, async page => {
        await enterGoal(page, march);
        expect(await axisEnd(page)).toBe("MAR");
        await page.getByRole("button", { name: "Back", exact: true }).click();
        await enterGoal(page, april);
        expect(await axisEnd(page)).toBe("APR");
      });
    }, 60_000);

    for (const label of otherFormats) {
      it(`5 · separately save ${label} and read it verbatim at ${width}`, async () => {
        await shop.save(label);
        await shop.visit(width, async page => {
          await enterGoal(page, march);
          expect(await axisEnd(page)).toBe(label);
        });
      }, 45_000);
    }
  }
});

async function walk({ kit, API }: SetUp) {
  const { id } = await kit.send("POST", "/dyn/l8/offers", {
    name: "Walk", provider: "stripe", mode: "test", status: "active",
    products: [{
      name: "Four weeks", kind: "subscription", addon: false, regular_cents: 2499,
      interval: { unit: "week", count: 4 }, provider_ref: "price_fixture4", labels: [],
    }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: {
      wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] },
      labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 1000 },
    },
    payment_settings: { identity: "email", plan_source: "offer" },
  });
  for (const [slot, prefix] of [["secret", "sk"], ["publishable", "pk"]] as const) {
    const saved = await kit.ask(`${API}/dyn/vault/product_offer/${id}/test_stripe_${slot}_key`, {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ value: [prefix, "test", "fixture"].join("_") }),
    });
    expect(saved.status).toBe(204);
  }
  return { type: "Checkout", question_id: "plans", props: {
    mode: "buy", source: { offer: id }, plans_look: "cards",
    show: { plans: true, payment: false, summary: false, guarantee: false },
  } };
}

async function setUp() {
  const editor = await startEditor({ seedOffers: false });
  const { kit, op, page } = editor;
  try {
    const welcome = await editor.plain("Welcome");
    const date = await editor.screen("Date", [words("Choose a day."), {
      type: "DateQuestion", question_id: "q_goal", question_key: "goal_date", internal_field: "goal_date",
      answer_type: "string", required: true, props: { label: "Goal date" },
    }, next]);
    const chart = { type: "Visual", question_id: "chart", props: {
      kind: "line", fill: { mode: "value", seconds: 1, show: "none" }, start: { num: 80 }, end: { num: 70 },
      line: {
        shape: "ease_out", points: 4, labels: "ends", area: false, gradient: false,
        from_date: { var: "ready:today" }, to_date: { var: "answer:goal_date" },
      },
      axis_ticks: { every_month: false, start_label: "Now" }, dyn: { chart: { axis_labels: "months" } },
    } };
    const pay = await editor.screen("Pay", [words("Your walk."), chart, await walk(editor), next]);
    const quote = await editor.funnel("Walking", welcome, [date, pay]);
    kit.live(quote);

    async function editGoal(insert = true) {
      await op.screen(pay.public_id, quote.id);
      await op.part("chart");
      const panel = page.locator('[data-insp-entry="part-line-chart"]:visible');
      const content = panel.locator('[data-insp-tab-btn="Content"]');
      if (await content.getAttribute("aria-selected") !== "true") await content.click();
      const labels = panel.locator('details[data-insp-group$="/labels-along-the-bottom"]');
      // The group stands inside another one, "After".
      const outer = panel.locator('details[data-insp-group$="/content/after"]');
      if (await outer.getAttribute("open") === null) await outer.locator("summary").first().click();
      if (await labels.getAttribute("open") === null) await labels.locator("summary").first().click();
      const goal = labels.locator('[data-insp-control$="/goal-label"]');
      const field = goal.locator("[data-insp-input]");
      const inserting = insert && (await field.inputValue()) === "";
      if (inserting) {
        await goal.locator("[data-l1-value-button]").click();
        await page.locator("#lg-dyn-var-picker").getByRole("button", { name: /^Goal date/ }).click();
      }
      // Wait for the answer catalogue. Reopening must find the saved token without reinserting it.
      const row = panel.locator("[data-l1-span]");
      const format = row.locator('select[aria-label="Format for Goal date"]');
      await format.waitFor({ state: "attached" });
      await goal.locator("[data-l1-format-button]").click();
      if (!await format.isVisible()) await row.locator("summary", { hasText: "More formats" }).click();
      await format.waitFor();
      return {
        inserting,
        options: () => format.locator("option:enabled").allTextContents(),
        selected: () => format.locator("option:checked").textContent(),
        choose: (label: string) => format.selectOption({ label }),
      };
    }

    async function save(label: string) {
      const format = await editGoal();
      expect(await format.options(), "Available Goal date formats").toContain(label);
      // Consecutive MAR cases may already have the confirmed save. Save is disabled on unchanged sections.
      if (await format.selected() !== label) await format.choose(label);
      else if (!format.inserting) return;
      // A clean Save reloads the editor at the selected chart. The PATCH can
      // finish while the old document is still idle, before that load starts.
      await Promise.all([page.waitForEvent("load"), op.saveScreen()]);
    }

    async function visit(width: number, check: (visitor: Page) => Promise<void>) {
      const { url } = await kit.send("POST", "/dyn/l8/test-link", { quote: quote.id, mark: true });
      expect(new URL(url).origin).toBe(VISITOR);
      const visitor = await kit.open(width);
      await readsFirst(visitor);
      try {
        const response = await visitor.goto(url);
        expect(response?.status()).toBe(200);
        await visitor.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
        await visitor.getByText("This is Welcome", { exact: true }).waitFor();
        await visitor.getByRole("button", { name: "Continue", exact: true }).click();
        await check(visitor);
      } finally {
        await visitor.context().close();
      }
    }
    return { editGoal, save, visit, close: editor.close };
  } catch (error) {
    await editor.close();
    throw error;
  }
}

async function enterGoal(page: Page, day: string) {
  const date = page.locator('input[type="date"]:visible');
  await date.fill(day);
  await date.blur();
  expect(await date.inputValue()).toBe(day);
  // After Back this is the same Continue once more, at the same place.
  await reads(page);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByText("Your walk.", { exact: true }).waitFor();
}

async function axisEnd(page: Page) {
  // The chart also has point labels. Read only the right-hand tick on the same baseline as Now.
  const chart = page.locator(".lg-dyn-visual--line:visible");
  const now = chart.locator('svg text[text-anchor="start"]:visible', { hasText: /^Now$/ });
  const y = await now.getAttribute("y");
  const end = chart.locator(`svg text[y="${y}"][text-anchor="end"]:visible`);
  await end.waitFor();
  const [left, right] = await Promise.all([now.boundingBox(), end.boundingBox()]);
  expect(left && right && right.x > left.x, "Goal label must be to the right of Now").toBe(true);
  return end.textContent();
}
