// By hand, for the eye only (thrown away afterwards): the visitor's Pay before the drag, after it, and after 'As listed above'.
import { afterAll, describe, it } from "vitest";
import { closeBrowser, picture, startShop, WIDTHS } from "./helpers/dyn-t74-shop";
import { cardsIn, makePay, whenPriced } from "./helpers/dyn-t102-plans";
afterAll(async () => { await closeBrowser(); });
describe.each(WIDTHS)("by hand at %i", width => {
  it("walks", async () => {
    const shop = await startShop(), made = await makePay(shop, width); shop.live(made.quote);
    const op = await shop.editor(width, { regular: true, runtime: true }), p = op.page;
    const look = async (name: string) => {
      const visit = await shop.visitor(made.quote, width); await visit.typeInto("q_email", visit.email); await visit.press("Continue");
      const seen = await whenPriced(visit.page, () => cardsIn(visit.page)); process.stdout.write(`\n[HAND ${width} ${name}] ${JSON.stringify(seen)}\n`); await picture(visit.page, "h-visitor-" + name); await visit.close();
    };
    const open = async () => { await op.open(made.pay.ref, made.quote.ref); await op.layer(/Checkout/); await op.tab("Content"); await op.unfold(/^\s*After\s*$/); };
    const name = (plan: string) => op.control("Plans shown").locator("tbody").getByRole("button", { name: plan, exact: true });
    await look("1-before");
    await open(); await op.control("Order").getByRole("button", { name: "Drag to reorder" }).click(); await p.waitForTimeout(400); await picture(p, "h-drag-ready");
    await name("1-Week").dragTo(name("4-Week")); await p.waitForTimeout(400); await picture(p, "h-drag-done");
    await op.save(); await look("2-dragged");
    await open(); await op.control("Order").getByRole("button", { name: "As listed above" }).click(); await op.save(); await look("3-as-listed");
    await op.page.context().close(); await shop.close();
  }, 200_000);
});
