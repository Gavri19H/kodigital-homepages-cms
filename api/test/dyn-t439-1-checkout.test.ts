// T07/T21 checkout with T28's two server cells. Collect the actual event envelopes
// before the partner's template or purchase verification can change their fields.
import { afterAll, describe, it } from "vitest";
import { closeBrowser, openShop, THANKS } from "./helpers/t07-checkout";
import { check, widths } from "./helpers/dyn-t439-check";
import { startShop, closeBrowser as closeEditor, FOUR_PLAN, emailQuestion, go, text } from "./helpers/dyn-t74-shop";
import { judge, labels, twice, picture } from "./helpers/cms-design";
import { paymentErrorKey, paymentTextDefaults } from "../src/public/leadgen/dynamic/l10/shared/texts";

afterAll(async () => { await closeBrowser(); await closeEditor(); }, 30_000);
type Moment = { moment: string; props: Record<string, unknown> };
async function prices(width: number, fallback: boolean) {
  const events: Moment[] = [];
  const s = await openShop({
    width, typed: { regular: 2499, first: 999 }, charged: { regular: 2999, first: 1299 },
    ...(fallback && { payproTyped: { regular: 2499, first: 999 } }),
    line: "Regular {regular_price} · Renews at {renews_at} every {period}",
    async arrange({ sqlite, ok, quote, page }) {
      const row = sqlite.prepare("SELECT id, content_json FROM leadgen_sections WHERE section_name = 'Choose your plan'").get() as { id: number; content_json: string };
      const parts = JSON.parse(row.content_json);
      parts.components.unshift({ type: "TextBlock", question_id: "regular_copy", props: { role: "body", text: "Standard {{v:r}}",
        dyn: { vars: { spans: { r: { var: "ready:regular_price" } } } } } });
      await ok("PATCH", "/sections/" + row.id, { content_json: parts });
      const id = "11111111-1111-4111-8111-111111111111";
      const at = "/dyn/l11/quotes/" + quote.public_id + "/connectors";
      const now = await ok("GET", at);
      await ok("PUT", at, { v: 1, connectors: [{ id, name: "Partner one", kind: "web",
        web: { method: "POST", url: "https://partner-one.example/moments", headers: [], body: "json" } }],
        plan: ["payment_info_added", "purchase", "plan_picked"].map(moment => ({ moment,
          cells: [{ key: "tell-" + moment.replace(/_/g, "-"), connector_id: id, event: moment, rules: {},
            fields: [{ name: "moment", source: { const: moment } }] }] })), revision: now.revision });
      page.on("request", request => {
        if (request.url().includes("/dyn/events") && request.postData()) {
          const data = request.postDataJSON();
          if (data?.envelope) events.push(data.envelope);
        }
      });
    },
  });
  try {
    const pay = s.page.locator(".lg-dyn-pay-submit:visible:enabled").first();
    if (fallback) await pay.click();
    await s.page.getByText("Test card").first().waitFor();
    await pay.waitFor();
    const words = await s.page.locator("body").innerText();
    await pay.click();
    await s.page.getByText(THANKS).first().waitFor();
    await s.page.waitForTimeout(1000);
    return { words, events, charges: s.side.charges };
  } finally { await s.close(); }
}
describe("piece 7", () => {
  for (const width of widths) describe(`checkout ${width}`, () => {
    let main: ReturnType<typeof prices> | undefined;
    const read = () => main ??= prices(width, false);
    it(`T439.1-1 S0:EVENTS-CHARGED-PRICE ${width}`, async () => {
      const { events, charges } = await read();
      check("Press Pay $12.99 with $9.99 typed", [
        [charges.length === 1, charges, "one payment"],
        ...["payment_info_added", "plan_picked", "purchase"].map((name): [boolean, unknown, string] => {
          const rows = events.filter(e => e.moment === name).map(e => e.props);
          return [rows.length > 0 && rows.every(p => p.price === 12.99 && p.price_cents === 1299 && p.discount_pct === 56 && (name !== "purchase" || p.amount === 12.99)),
            rows.map(p => [p.price, p.price_cents, p.discount_pct, p.amount]), name + " $12.99, 1299 cents, 56% off $29.99"];
        }),
      ]);
    }, 120_000);
    it(`T439.5-18 S0:REGULAR-PRICE-VALUE-TYPED ${width}`, async () => {
      const { words } = await read();
      check("Open the corrected plan and read Standard", [[/Standard\s+\$?29\.99/.test(words), words, "regular price $29.99 beside the card"]]);
    }, 120_000);
    it(`T439.5-19 S0:RENEWAL-REST ${width}`, async () => {
      const both = [await read(), await prices(width, true)];
      check("Pay directly and via the card option beside PayPro", both.map(({ words, events }, index) => {
        const regular = events.filter(e => e.moment === "purchase" || e.moment === "payment_info_added").map(e => e.props.regular_price);
        return [/Regular\s+\$29\.99/.test(words) && regular.length >= 2 && regular.every(n => n === 29.99), [words, regular],
          (index ? "fallback" : "direct") + " $29.99 in {regular_price} and event facts"];
      }));
    }, 120_000);
    it(`T439.3-10 S0:EMAIL-PRICE-TWICE ${width}`, async () => {
      const s = await openShop({ width, typed: { regular: 2499 }, charged: { regular: 2499 }, source: "offer",
        balance: { cents: 0, createReply: "normal" } });
      try {
        await s.page.locator(".lg-dyn-pay-submit:visible:enabled").waitFor();
        const calls = s.side.calls.filter(line => /\/prepare |\/v1\/prices\//.test(line));
        check("Enter email and continue to one plan", [[calls.filter(line => line.includes("/v1/prices/")).length === 1, calls, "one price read for this preparation"]]);
      } finally { await s.close(); }
    }, 120_000);
  });
});

describe("piece 9", () => {
  for (const width of widths) it(`T439.2-9 P07:R7-312 ${width}`, async () => {
    const cms = await startShop();
    try {
      const quote = await cms.quote("Payment messages");
      const club = await cms.offer("Club", [FOUR_PLAN]);
      const first = await cms.screen("Email", [emailQuestion, go("go_email")]);
      const screen = await cms.screen("Pay", [{ type: "Checkout", question_id: "p_checkout",
        props: { mode: "buy", source: { offer: club.id }, show: { plans: true, summary: true, payment: true, guarantee: false },
          plans_look: "theme", price_shown: "total" } }]);
      await cms.lay(quote, first, [screen, await cms.screen("Thanks", [text("t_words", "Thank you."), go("t_go")])]);
      const op = await cms.editor(width);
      const open = async () => {
        await op.open(screen.ref, quote.ref);
        await op.layer(/Checkout|Payment|Plan offer/i);
        await op.tab("Content");
        await op.page.locator("#l9-source:visible").waitFor();
      };
      await open();
      const panel = op.page.locator("#l9-source:visible").locator("xpath=ancestor::*[.//summary][1]");
      const root = await panel.count() ? panel : op.page.locator("#l9-source:visible").locator("xpath=ancestor::*[.//label][last()-2]");
      await root.evaluate(el => el.setAttribute("data-t439", "messages"));
      const selector = '[data-t439="messages"]';
      const issues = await judge(op.page, { root: selector, panelSpacing: true });
      const names = new Set<string>();
      const keys = Object.keys(paymentTextDefaults);
      const found = new Set<string>();
      const collect = async () => {
        for (const label of await labels(op.page, selector)) names.add(label);
        const inputs = root.locator("input, textarea");
        const values = await inputs.evaluateAll(nodes => nodes.map(el => [el.outerHTML, (el as unknown as {value:string}).value]));
        for (const key of keys) {
          if (values.some(([html, value]) => html?.includes(key) || value === paymentTextDefaults[key as keyof typeof paymentTextDefaults])) found.add(key);
        }
      };
      await collect();
      const summaries = root.locator("details > summary");
      for (const summary of await summaries.all()) {
        if (!await summary.isVisible()) continue;
        const name = (await summary.innerText()).trim();
        if (!/message|payment|error|refus|problem|checkout|failed|card|text|word|other|access|secure/i.test(name)) continue;
        if (!await summary.evaluate(el => el.parentElement?.hasAttribute("open"))) await summary.click();
        await collect();
        issues.push(...twice(await labels(op.page, selector)), ...await judge(op.page, { root: selector, panelSpacing: true }));
      }
      await picture(op.page, "T439-messages-" + width);
      const key = paymentErrorKey("ORIGIN_FORBIDDEN", "prepare_failed");
      const bad = [...names].filter(n => /_|finalize gone|origin.forbidden/i.test(n) || n.trim().split(/\s+/).length > 3);
      check("Open Checkout payment messages", [
        [key !== "prepare_failed" && found.has(key), key, "an editable origin refusal such as Site blocked"],
        [found.size === keys.length, keys.filter(k => !found.has(k)), "every payment message editable"],
        [!bad.length, bad, "short plain labels"],
        [!issues.length, issues, "CMS design rules"],
      ]);
      const field = () => op.page.locator('input, textarea').filter({ visible: true }).and(op.page.locator(
        '[id*="' + key + '"], [name*="' + key + '"], [data-key="' + key + '"], [placeholder="' + paymentTextDefaults[key].replace(/"/g, '\\"') + '"]')).first();
      const copy = "No se puede iniciar el pago desde este sitio. Vuelve a la página de inicio e inténtalo de nuevo.";
      await field().fill(copy);
      await field().press("Tab");
      await picture(op.page, "T439-longest-" + width);
      const status = await op.save();
      await open();
      const stored = JSON.stringify(cms.stored(screen));
      check("Edit the origin refusal, Save and reopen", [[status === 200 && stored.includes(copy), [status, stored.slice(-180)], "the Spanish message kept in Checkout"]]);
    } finally { await cms.close(); }
  }, 120_000);
});
