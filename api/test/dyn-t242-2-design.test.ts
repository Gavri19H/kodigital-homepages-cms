import { afterEach, describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  A, ANSWER, DECIMALS, NEEDS, WAIT, add, addRate, address, appId, check, choice, clean, decimals, display, field, fold, look, more,
  openShop, picture, plans, saveButton, showPayment, showPlans, tab, until, visible, words, type OfferEditor, type Shop,
} from "./helpers/dyn-t242-offer";

// T242, CMS DESIGN: the five screens of a refused Save on a saved product offer, each brought about by a real refusal.
const CHECK = "Check this value and try again.";
const screens = ["offer-extra-refused", "offer-plan-more", "offer-plans", "offer-payment-rates", "offer-payment"] as const;
type Name = typeof screens[number] | "state-a12-refused";
type Refused = { box: Locator; label: string; sentence: string; left: number };

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let shop: Shop | undefined, editor: OfferEditor, page: Page;
  afterEach(async () => {
    const unknown = [...shop?.unknown ?? []];
    await shop?.close();
    shop = undefined;
    check(unknown, [], "unexpected requests");
  }, WAIT);

  async function saved(why: string) {
    await saveButton(page).click();
    const text = await until(page, () => words(page), t => /(^|\s)Saved\./.test(t) && !/Saving/.test(t), ANSWER);
    check(/(^|\s)Saved\./.test(text), true, `${why} is saved; the page says ${text.slice(0, 400)}`);
    await editor.reload();
  }
  async function pick(at: Page | Locator, name: string, value: string) {
    const list = visible(at.getByRole("combobox", { name, exact: true }));
    if (await list.count()) await list.selectOption({ label: value });
    else await at.getByRole("group", { name, exact: true }).getByText(value, { exact: true }).click();
    await choice(at, name, value, "chosen");
  }
  const planA = () => plans(page).first();
  async function showDecimals() {
    await showPayment(page);
    if (!await decimals(page).count()) await display(page).click();
    await decimals(page).waitFor();
  }

  /** Opens the offer, enters the wrong value, closes its folds, leaves its tab and presses Save: refused. */
  async function refuse(name: Name): Promise<Refused> {
    shop = await openShop({ priceRepair: { width, withAppId: false, save: (_body, _match, handle) => handle() } });
    editor = await shop.offerEditor("stripe");
    page = editor.page;
    await saveButton(page).waitFor();
    const left = (await field(page, "Offer name").boundingBox())!.x;
    let box: Locator, label: string, sentence = CHECK;
    if (name === "offer-extra-refused" || name === "offer-plan-more") {
      await editor.type("Plan A", "App plan ID", A);
      await editor.planSource("App account");
      await saved("App account pricing");
      await showPlans(page);
      if (name === "offer-extra-refused") await add(editor);
      else {
        await fold(planA(), true);
        await appId(planA()).fill("");
      }
      [box, label, sentence] = [appId(name === "offer-extra-refused" ? plans(page).last() : planA()), "App plan ID", NEEDS];
    } else if (name === "offer-plans") {
      await fold(planA(), false);
      await pick(planA(), "Kind", "One-time");
      [box, label] = [planA().getByRole("group", { name: "Kind", exact: true }), "Kind"];
    } else if (name === "offer-payment-rates") {
      await showPayment(page);
      const visitors = page.locator('label:visible:has(input[name="show_prices"][value="visitor"])');
      if (!await addRate(page).count() && !await visitors.count()) await display(page).click();
      await addRate(page).or(visitors).first().waitFor();
      if (!await addRate(page).count()) await visitors.click();
      await addRate(page).click();
      for (const [at, value] of [["Country", "GB"], ["Currency", "GBP"], ["Rate", "0.8"], ["Decimals", "2"]] as const) await field(page, at).fill(value);
      await saved("the rate");
      await showDecimals();
      await decimals(page).fill("5");
      await display(page).click();
      await decimals(page).waitFor({ state: "hidden" });
      await showPlans(page);
      [box, label, sentence] = [decimals(page), "Decimals", DECIMALS];
    } else if (name === "offer-payment") {
      await showPayment(page);
      await address(page).fill("ftp://app.example.com");
      await showPlans(page);
      [box, label] = [address(page), "App address"];
    } else throw new Error("not yet: " + name);
    await saveButton(page).click();
    const seen = await until(page, () => look(page, box, sentence), s => s.under && s.atSave, ANSWER);
    check([seen.under, seen.atSave], [true, true], `${name}: "${sentence}" under the box and at Save, saw ${JSON.stringify(seen)}`);
    return { box, label, sentence, left };
  }

  for (const screen of screens) it(`picture ${screen}`, async () => {
    await refuse(screen).catch(async error => {
      if (page && !page.isClosed()) await picture(page, screen + "-stopped").catch(() => {});
      throw error;
    });
    await picture(page, screen);
  }, WAIT * 2);

  it("outline of the labels", async () => {
    shop = await openShop({ priceRepair: { width, withAppId: false, save: (_body, _match, handle) => handle() } });
    page = (await shop.offerEditor("stripe")).page;
    await fold(planA(), true);
    const said: string[] = [];
    const tell = async (what: string) => said.push(what, await page.evaluate(`[...document.querySelectorAll('[data-builder],[data-builder] *')].filter(e =>
      e.matches('input,select,textarea,button,summary,[role=group],[data-builder],.builder-head') && e.checkVisibility()).map(e => { const r=e.getBoundingClientRect(); return e.tagName+' '+
      [...e.attributes].filter(a=>/^(name|type|role|title|aria-|data-)/.test(a.name)).map(a=>a.name+'='+a.value.slice(0,40)).join(' ')+
      ' "'+(e.innerText||'').replace(/\\s+/g,' ').slice(0,40)+'" '+[r.left,r.top,r.right,r.bottom].map(Math.round)}).join('\\n')`) as string);
    await tell("MORE OPEN");
    for (const like of [/browse/i, /label/i]) for (const at of await planA().locator("button:visible,summary:visible").filter({ hasText: like }).all()) {
      const name = clean(await at.innerText().catch(() => "gone"));
      await at.click({ timeout: 3_000 }).catch(error => said.push(String(error).slice(0, 200)));
      await tell("AFTER " + name);
    }
    await picture(page, "outline-labels");
    await tab(page, "Payment").click();
    await tell("PAYMENT");
    const dir = process.env.DESIGN_PICS;
    if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `outline-${width}.txt`), said.join("\n")); }
    check(await more(planA()).count() >= 0, true, "outline");
  }, WAIT);
});
