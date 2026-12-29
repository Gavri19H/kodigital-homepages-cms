import { expect, it } from "vitest";
import { inWorld, PRESS, WIDTHS } from "./helpers/dyn-t253";
import { fold, panel, visible, words } from "./helpers/dyn-t356";
import { browser, offerPage } from "./helpers/dyn-t346";

const page = offerPage();
it.each([
  ["version", /id="lg-payload-meta"[^>]*>Version 1</],
  ["scrolling fields", /#lg-pb-tree\{[^}]*overflow:auto/],
  ["secondary settings closed", /<details [^>]*data-pb-more><summary>More/],
  ["selected or pointed path", /\.lg-pb-node:is\(:hover,\.lg-pb-selected,:focus-within\)\+\.lg-pb-path-tail\{display:block/],
  ["marks stay whole", /\.lg-pb-badge\{white-space:nowrap;flex:none/],
] as const)("sends — %s", (_, pattern) => expect(pattern.test(page())).toBe(true));
it("phone rules cannot split a field from its marks", () => {
  expect(page().match(/\.lg-pb-node\{[^}]*flex-wrap:wrap[^}]*\}/g)).toBeNull();
});

browser.each(WIDTHS)("What it sends at %i", width => {
  it("scroll, pick a long field, inspect another, check, save and reload", () => inWorld(width, async (w,h) => {
    const p = h.p, root = panel(p), path = "delivery_address_including_building_and_apartment_number_for_shipping";
    const children = ["zip", path, ...Array.from({length:40}, (_,i) => "field"+i)].map(name =>
      ({name, path:name, type:"string", source:"answer", internal_field:name, ...(name === path && {label:"Delivery address"})}));
    w.kit.database.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json=? WHERE id=?").run(JSON.stringify({version:1,root:{type:"object",children}}),w.stored().newest);
    await h.reload();
    const text = await words(root);
    for (const name of ["Version 1","Name","Label","Type","Required","Value from"]) {
      expect(text.filter(t => t.name === name && t.transform !== "uppercase")).toHaveLength(1);
    }
    expect(await visible(root,".lg-pb-toolbar button").count()).toBeGreaterThanOrEqual(3);
    expect(await root.locator("#lg-pb-tree").evaluate(e => e.scrollHeight > e.clientHeight)).toBe(true);
    const search = root.locator("#lg-pb-search");
    await search.fill("field39");
    expect(await visible(root,"[data-pb-select]").allTextContents()).toContain("field39");
    await search.fill("");
    const pick = root.getByRole("button",{name:"Delivery address",exact:true});
    await pick.click();
    const row = root.locator(".lg-pb-selected");
    expect(await row.evaluate(e => {
      const boxes = Array.from(e.querySelectorAll(".lg-pb-node-label,.lg-pb-badge,.lg-pb-node-actions")).map(n => n.getBoundingClientRect());
      return boxes.length >= 4 && Math.max(...boxes.map(b=>b.top)) < Math.min(...boxes.map(b=>b.bottom)) && e.scrollWidth <= e.clientWidth+1;
    })).toBe(true);
    expect((await words(root)).some(t => t.name === path && !t.clipped)).toBe(true);
    expect(await root.locator("[data-pb-more]").evaluate((e:any) => e.open)).toBe(false);
    await root.locator('[data-pb-select="zip"]').click(); await pick.hover();
    expect(await visible(root,".lg-pb-path-tail").filter({hasText:path}).count()).toBe(1);
    await fold(p,"Checks");
    const checks = await root.locator("#lg-pb-validation").innerText();
    expect(checks).toMatch(/question|mapping|mapped/i);
    expect(checks).not.toMatch(/\banswer_(?:not_mapped|unmapped)\b|\[\w+_\w+\]/);
    // Each path and optional label gets exactly one short hint. Include the summary
    // so extra help outside an issue row is also detected.
    const rows = children.map(field => [field.path, field.label, "No question chosen.", "Jump"].filter(Boolean).join(" "));
    expect(checks.replace(/\s+/g," ").trim()).toBe(["Ready to save with " + children.length + " notes.", ...rows].join(" "));
    expect(await visible(root,"#lg-pb-editor .form-help, #lg-pb-editor .alert-warning").allInnerTexts())
      .toEqual(["Choose a question in Section → Offers."]);
    const test = visible(root,"button").filter({hasText:/\bTest\b/});
    expect(await test.count()).toBe(1);
    await h.type("Postal code"); await h.press(PRESS.b); await h.reload();
    expect([await h.kept(),await root.locator("#lg-payload-meta").innerText()]).toEqual(["Postal code","Version 2"]);
    await test.click(); await panel(p).getByText("Send a test",{exact:true}).first().waitFor();
  }),110000);
});
