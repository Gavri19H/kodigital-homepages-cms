import { afterAll, it } from "vitest";
import { closeBrowser } from "./helpers/dyn-t74-shop";
import { edit, exact, keep, place, shoot, there, TRIALS, visible, visit } from "./helpers/dyn-t152-page";
afterAll(closeBrowser);
it("probe", async () => {
  const at = await place(TRIALS["Funnel default, the theme's own is List, Columns on desktop untouched"]), out: Record<string, unknown> = {};
  try {
    const section = (at.shop.db.prepare("SELECT id, content_json FROM leadgen_sections WHERE public_id = ?").get(at.pay) as any), content = JSON.parse(section.content_json);
    for (const width of [390, 1280]) { const v = await visit(at, width, "probe-list"); out["visitor" + width] = v.drawn; await v.close(); }
    for (const value of ["one_under", "one_under_other", "under", "stacked", "stack", "one", "one_column", "column", "single", "one_below", "rows", "list", 1, "1", "under_another", "below", "full", "one_each", "one_side", "one_row"]) {
      content.components[1].props.plan_cards_look = { selected: "outline", columns_desktop: value };
      await at.shop.send("PATCH", "/sections/" + at.pay, { content_json: content }).catch(e => { out["refused " + value] = String(e).slice(0, 200); });
      if (at.shop.stored({ id: section.id } as never)[1]!.props.plan_cards_look.columns_desktop === value) (out.kept ??= [] as any, (out.kept as any[]).push(value));
    }
    delete content.components[1].props.plan_cards_look.columns_desktop; await at.shop.send("PATCH", "/sections/" + at.pay, { content_json: content });
    const p = await edit(at, 1280), sent: string[] = []; p.on("request", r => { if (r.method() === "POST") sent.push(r.url() + " " + (r.postData() ?? "").match(/.{60}columns_desktop.{40}/)?.[0]); });
    await visible(p, "[data-outline-row=part]").filter({ hasText: "Checkout" }).first().click();
    await (await there("Style", visible(p, "[role=tab]").filter({ hasText: exact("Style") }))).click();
    await p.waitForTimeout(500); out.panel = await visible(p, "[data-insp-entry]").first().innerText();
    out.html = await p.evaluate(`[...document.querySelectorAll("[data-insp-control]")].filter(e => /Columns|look/.test(e.textContent)).map(e => e.outerHTML.slice(0, 900))`);
    const b = p.getByRole("button", { name: "One under another", exact: true }).filter({ visible: true });
    if (await b.count()) await b.first().click(); else for (const s of await visible(p, "select").all()) if ((await s.innerText()).includes("One under another")) await s.selectOption({ label: "One under another" });
    await p.waitForTimeout(2000); out.sent = sent; await shoot(p, "probe-style"); await p.context().close();
  } finally { keep("PROBE.json", JSON.stringify(out, null, 1)); await at.shop.close(); }
}, 150_000);
