import { afterAll, it } from "vitest";
import { offerPage } from "./helpers/t29-operator";
import { closeBrowser, openShop, type Setup, type Shop } from "./helpers/t29-shop";
afterAll(closeBrowser);
const out = (s: string) => process.stdout.write("HAND " + s.replace(/\n+/g, " | ").slice(0, 900) + "\n");
const walk = async (name: string, setup: Setup, go: (s: Shop) => Promise<void>) => { const s = await openShop(setup); try { await go(s); } catch (e: any) { out(`STOPPED ${name} ${setup.width}: ${e.message}`); await s.picture(name + "-stopped").catch(() => {}); } finally { out(`${name} ${setup.width} errors ${JSON.stringify(s.errors)}`); await s.close(); } };
for (const width of [390, 1280]) {
  it("1 " + width, () => walk("t1", { width, planId: true, source: "app_account" }, async s => {
    const p = await offerPage(s, width);
    await p.tab.getByRole("button", { name: "Add product", exact: true }).click(); await p.allMore();
    await p.type("Product name", 1, "Extra class"); await p.field("Add-on", 1).check(); await p.type("Regular price", 1, "9.99"); await p.type("Provider price or product ID", 1, "price_fixtureextra");
    out("t1 save " + JSON.stringify(await p.save()));
    await p.tab.waitForTimeout(400); const line = p.tab.getByText("With App account pricing", { exact: false }).filter({ visible: true }); out("t1 lines " + JSON.stringify(await line.allInnerTexts()) + " in view " + JSON.stringify(await line.evaluateAll(all => all.map(e => { const r = (e as any).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }))));
    await s.picture("t1-editor-refused", p.tab); if (process.env.HAND_PICTURES) await p.tab.screenshot({ path: `${process.env.HAND_PICTURES}/t1-editor-refused-as-seen-${width}.png` });
    await p.tab.locator("input[name=app_plan_id]").nth(1).fill("100000000000000000000003"); await p.tab.keyboard.press("Tab"); out("t1 save again " + JSON.stringify(await p.save())); await p.reload(); await s.picture("t1-editor-saved", p.tab); }), 90_000);
}

