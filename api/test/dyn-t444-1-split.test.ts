import { beforeAll, describe, it } from "vitest";
import { EDITOR, editor, go, openStage, type Page } from "./helpers/t41-stage";
import { button } from "./helpers/t39-stage";
import { settle } from "./helpers/dyn-t249";
import { Checks, innerTabs, saves, strip, visible, widths, windowAt } from "./helpers/dyn-t444-check";
import { splitPage } from "./helpers/dyn-t444-pair";

const form = "#l8-members-form";
const picker = "#l8-product-offer";
const warning = "#l8-price-list-gaps";
const save = (p: Page) => p.getByRole("button", { name: /^Save(?: shares)?$/ }).filter({ visible: true });
const number = (p: Page, name: string) => p.getByRole("link", { name, exact: true }).locator(
  'xpath=ancestor::*[.//input[not(@type="hidden")] and .//button[contains(normalize-space(.),"Remove")]][1]').locator('input:not([type=hidden]):visible');

async function inspect(c: Checks, p: Page) {
  await c.see(10, "Offers and shares → missing Weekend", "one short line naming Pine and Weekend", async () => {
    const line = p.locator(warning);
    await line.waitFor();
    return line.evaluate((e: any) => {
      const r = e.ownerDocument.createRange(); r.selectNodeContents(e.firstElementChild || e);
      const lines = new Set([...r.getClientRects()].map(x => Math.round(x.top)));
      return /Pine/.test(e.innerText) && /Weekend/.test(e.innerText) && lines.size === 1 &&
        !/Visitors sent to/i.test(e.innerText) ? [] : [e.innerText + " (" + lines.size + " lines)"];
    });
  });
  await c.see(13, "Read both bar segments and missing price list", "CMS blues, amber warning, 11.5 px back link", async () => {
    const faults = await visible(p, "#l8-share-bar span").evaluateAll((els: any[]) => {
      const colours = els.map(e => e.ownerDocument.defaultView.getComputedStyle(e).backgroundColor);
      const wrong = colours.filter(x => !["rgb(27, 58, 92)", "rgb(42, 93, 147)", "rgb(234, 240, 246)"].includes(x));
      if (new Set(colours).size < 2) wrong.push("indistinguishable shares");
      return wrong as string[];
    });
    const alert = await p.locator(warning).evaluate((e: any) => {
      const s = e.ownerDocument.defaultView.getComputedStyle(e);
      return [s.backgroundColor, s.color] as const;
    });
    if (!["rgb(251, 241, 220)", "rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"].includes(alert[0]) ||
      alert[1] !== "rgb(138, 90, 0)") faults.push(alert.join("/"));
    const link = visible(p, 'a[href*="/auction/"][href*="/edit"]').first();
    const size = await link.evaluate((e: any) => e.ownerDocument.defaultView.getComputedStyle(e).fontSize);
    if (size !== "11.5px") faults.push("back " + size);
    return faults;
  });
  await c.design(13, p, "Share bar", { root: form, tables: true });
  await c.see(12, "Open Offers and shares", "one Save, short Back and hint, Add below the list", async () => {
    const faults = [];
    const buttons = await save(p).allInnerTexts();
    if (buttons.length !== 1 || buttons[0]?.trim() !== "Save") faults.push("buttons " + buttons);
    const add = await p.locator("#l8-add").boundingBox(), rows = await p.locator("#l8-members").boundingBox();
    if (!add || !rows || add.y < rows.y + rows.height) faults.push("Add " + add?.y + " list ends " + (rows && rows.y + rows.height));
    if (/Back to auction editor|Each keeps the same offer/.test(await p.locator("body").innerText())) faults.push("old Back or help");
    return faults;
  });
  await c.see(11, "Open stored split", "back before name, usable picker, fractional shares preserved", async () => {
    const bad = await strip(p, 4);
    if (await number(p, "Oak").inputValue() !== "42.5" || await number(p, "Pine").inputValue() !== "57.5") bad.push("old shares changed");
    const value = await p.locator(picker).evaluate((e: any) => e.selectedOptions[0]?.textContent.trim() || "");
    if (!value || /lgpo_/.test(value)) bad.push("Product offer ‘" + value + "’");
    const back = await visible(p, 'a[href*="/auction/"][href*="/edit"]').first().boundingBox();
    const name = await p.getByText("Pair", { exact: true }).filter({ visible: true }).first().boundingBox();
    if (!back || !name || back.x + back.width > name.x || Math.abs(back.y - name.y) > 10) bad.push("back/name " + JSON.stringify([back, name]));
    return bad;
  });
  await c.see(11, "Rules → change Rule", "one Rules heading and one segmented choice on either width", async () => {
    await innerTabs(p).filter({ hasText: /^Rules$/ }).click();
    await settle(p);
    await c.design(11, p, "Rules", { root: "#l8-rule-form", panelSpacing: true });
    const bad = [];
    const headings = await p.getByText("Rules", { exact: true }).filter({ visible: true }).count();
    if (headings !== 1) bad.push("Rules × " + headings);
    const chips = visible(p, "[data-l8-rule-action]");
    if (await chips.count() !== 2) bad.push("Rule choices " + await chips.count());
    await chips.last().click();
    if (await chips.last().getAttribute("aria-pressed") !== "true") bad.push("choice did not change");
    bad.push(...await chips.evaluateAll((els: any[]) => els.flatMap(e => {
      const style = e.ownerDocument.defaultView.getComputedStyle(e);
      return style.fontSize !== "10.5px" || style.fontWeight !== "600" ||
        Math.abs(e.getBoundingClientRect().top - els[0].getBoundingClientRect().top) > 1 ||
        parseFloat(style.borderRadius) > 7 ? [e.innerText + " " + style.fontSize + " " + style.borderRadius] : [];
    })));
    return bad;
  });
  await innerTabs(p).filter({ hasText: /shares|offers/i }).first().click();
  await settle(p);
  await c.see(11, "Enter 20 and 40", "bar labels 20%, 40% and total 60%", async () => {
    await number(p,"Oak").fill("20"); await number(p,"Pine").fill("40"); await number(p,"Pine").press("Tab");
    const labels = await p.locator("#l8-share-bar span").allInnerTexts(), total = await p.locator("#l8-total").innerText();
    return /\b20\s*%/.test(labels[0] || "") && /\b40\s*%/.test(labels[1] || "") && /\b60\s*%/.test(total) &&
      await save(p).count() === 1 && await save(p).isEnabled() ? [] : [labels.join("/") + " " + total + " saves " + await save(p).count()];
  });
  await c.see(14, "Enter −1 → Save", "plain range warning and unchanged typed value", async () => {
    const field = number(p, "Oak");
    await field.fill("-1"); await field.press("Tab");
    await save(p).last().click();
    await settle(p);
    const words = await p.locator("body").innerText(), message = await field.evaluate((e: any) => e.validationMessage as string);
    return !/non-negative integer/i.test(words) && (/0 to 100/.test(words) || /0/.test(message)) && await field.inputValue() === "-1" ?
      [] : [message + " " + words.slice(-160)];
  });
}

for (const [i, width] of widths.entries()) describe("piece " + (6 + i), () => {
  const c = new Checks();
  beforeAll(async () => {
    const s = await openStage({ seedOffers: false, hasTouch: width === 390 });
    try {
      const pair = await splitPage(s);
      const p = await editor(s, width);
      await p.setViewportSize(windowAt(width));
      p.setDefaultTimeout(6000);
      await go(p, EDITOR + "/admin/leadgen/auction/" + pair.id + "/edit");
      await p.locator("button:visible").filter({ hasText: /^\s*Offers\s*$/ }).first().click();
      await button(p, /^Product offers/).click();
      await p.waitForURL(u => u.pathname.endsWith("/dyn/l8/auctions/" + pair.id));
      await p.locator(form).waitFor();
      await settle(p);
      await c.see(11, "Product offers", "editable shares", async () => { await inspect(c, p); return []; });
      const reload = async () => { await p.reload(); await p.locator(form).waitFor(); await settle(p); };
      await reload();
      await saves(c, 12, s, p, {
        path: pair.path, button: save(p).last(), reload,
        value: async () => Number(await number(p,"Oak").inputValue()),
        type: async n => { await number(p,"Oak").fill(String(n)); await number(p,"Pine").fill(String(100-n)); await number(p,"Pine").press("Tab"); },
        stored: async () => Number((await pair.read()).members[0].share),
        other: async () => { await s.send("PUT", pair.path, pair.pair(60)); },
      });
    } finally { await s.close(); }
  }, 180000);
  for (const [row, key] of [[10,"OFFER-SHARES-LONG-WORDS"],[11,"SPLIT-LAYOUT"],[12,"OFFER-SHARES-LOOK"],[13,"OFFER-SHARES-COLOURS"],[14,"WHOLE-NUMBER-WORDS"]] as const)
    it("T444.2-" + row + " S0:" + key + " " + width, () => c.check(row));
});
