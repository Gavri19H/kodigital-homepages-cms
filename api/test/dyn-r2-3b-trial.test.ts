import { runInNewContext } from "node:vm";
import { describe, it } from "vitest";
import { OFFER_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { DEFAULT_OFFER_SETTINGS, type OfferProduct } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, miniWindow, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, page } from "./helpers/x06-a2-sqlite";

// Release 2, "Trial line keeps its rest" (order T441.md:56; S0's ruling: the line stays).
// Full: "Trial 7 days, USD 9.99 · then 24.99 / 4 weeks", the renewal amount always for another plan, equal
// amounts once, the same from the server and after typing. An emptied box takes only its own part away.
// The saved offer's page comes from the real server (in-memory database); its own script runs on it in Node.
const TRIAL: OfferProduct = { key: "trial", name: "Trial plan", kind: "subscription", addon: false, first_cents: 999,
  regular_cents: 2499, interval: { unit: "week", count: 4 }, trial_days: 7, provider_ref: "price_r23btrial", labels: [] };
const MONTHLY: OfferProduct = { key: "monthly", name: "Monthly plan", kind: "subscription", addon: false,
  regular_cents: 2999, interval: { unit: "week", count: 4 }, provider_ref: "price_r23bmonthly", labels: [] };
const INTO: OfferProduct = { ...TRIAL, interval: { unit: "week", count: 1 }, renews_into: "monthly" };
const FULL = "Trial 7 days, USD 9.99 · then 24.99 / 4 weeks", FULL_INTO = "Trial 7 days, USD 9.99 · then 29.99 / 4 weeks";
// Without its price a renewal may keep its period, but never so that it reads as the first price's.
const REST = /^Trial 7 days, USD 9\.99(?: · (?:every )?4 weeks)?$/;
const NO_PRICE = /^Trial 7 days(?: · (?:every )?4 weeks)?$/;

type Page = { row(key: string): MiniNode; line(key: string): string; type(key: string, box: string, text: string): void };

async function open(products: OfferProduct[], test: (p: Page) => void) {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l8]);
  const db = createDb();
  try {
    const id = (await createProductOffer(env(db).DB, { name: "Trial offer", provider: "stripe", mode: "test", status: "active", products,
      price_lists: [], codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS })).id!;
    const document = miniDocument(await page(db, "/admin/leadgen/dyn/l8/offers/" + id));
    const form = document.getElementById("l8-offer")!;
    if (!document.querySelectorAll("script").some(el => el.textContent.includes(OFFER_EDITOR_SCRIPT_V2))) throw Error("the page does not carry the script");
    // The small DOM has no .name; the page asks an event for the box's name.
    for (const box of form.querySelectorAll("[name]")) Object.assign(box, { name: box.getAttribute("name") });
    const window = Object.assign(miniWindow(), { location: { hash: "" }, confirm: () => true });
    runInNewContext(OFFER_EDITOR_SCRIPT_V2, { document, window, location: window.location, fetch: () => new Promise(() => {}), setTimeout, clearTimeout });
    const row = (key: string) => form.querySelectorAll("[data-l8-product]").find(el => el.querySelector('[name="product_name"]')!.value === (key === "monthly" ? MONTHLY : TRIAL).name)!;
    test({
      row,
      line(key) {
        const lines = row(key).children.filter(el => el.classList.contains("form-help"));
        if (lines.length > 1) throw Error(lines.length + " lines in one plan");
        return lines[0]?.textContent ?? "(no line)";
      },
      type(key, name, text) {
        const box = row(key).querySelector('[name="' + name + '"]')!;
        box.value = text;
        box.fire("input");
        box.fire("change");
      },
    });
  } finally {
    db.close();
    __resetDynamicRegistryForTests();
  }
}

function says(p: Page, key: string, want: string | RegExp, when: string) {
  const seen = p.line(key);
  if (!(typeof want === "string" ? seen === want : want.test(seen))) throw Error(when + " saw " + JSON.stringify(seen) + " expected " + want);
}

describe("release 2, 3b: a trial's line keeps its rest", () => {
  const same: [string, OfferProduct[], string][] = [
    ["Trial first", [TRIAL, MONTHLY], FULL],
    ["Renews into another", [INTO, MONTHLY], FULL_INTO],
    ["Equal amounts", [{ ...TRIAL, first_cents: 2499 }, MONTHLY], "Trial 7 days, USD 24.99 / 4 weeks"],
    ["No first price", [{ ...TRIAL, first_cents: undefined }, MONTHLY], "Trial 7 days, USD 24.99 / 4 weeks"],
    ["First price 0", [{ ...TRIAL, first_cents: 0 }, MONTHLY], "Trial 7 days, USD 0.00 · then 24.99 / 4 weeks"],
  ];
  it("1 the server's first drawing and the redraw after typing say the same full line", async () => {
    for (const [name, products, want] of same) await open(products, p => {
      says(p, "trial", want, name + ", from the server");
      p.type("trial", "regular", "24.99");
      says(p, "trial", want, name + ", after typing the same price");
    });
  });

  it("2 regular price empty: the first price stays, and follows what is typed next", () => open([TRIAL, MONTHLY], p => {
    p.type("trial", "regular", "");
    says(p, "trial", REST, "Regular price empty");
    p.type("trial", "first", "5.00");
    says(p, "trial", /^Trial 7 days, USD 5\.00(?: · (?:every )?4 weeks)?$/, "First price typed beside it");
    p.type("trial", "first", "9.99");
    p.type("trial", "regular", "24.99");
    says(p, "trial", FULL, "Regular price typed back in");
  }));

  it("3 regular price empty, renewal into another plan: nothing in the line needs it", () => open([INTO, MONTHLY], p => {
    p.type("trial", "regular", "");
    says(p, "trial", FULL_INTO, "Regular price empty");
    p.type("trial", "regular", "19.99");
    says(p, "trial", FULL_INTO, "Regular price typed back in");
  }));

  it("4 trial price empty: the regular price is the first one; both empty: the trial stays", () => open([TRIAL, MONTHLY], p => {
    p.type("trial", "first", "");
    says(p, "trial", "Trial 7 days, USD 24.99 / 4 weeks", "First price empty");
    p.type("trial", "regular", "");
    says(p, "trial", NO_PRICE, "Both prices empty");
    p.type("trial", "first", "9.99");
    says(p, "trial", REST, "First price typed back in");
    p.type("trial", "regular", "24.99");
    says(p, "trial", FULL, "Both typed back in");
  }));

  it("5 both own prices empty, renewal into another plan: the renewal stays", () => open([INTO, MONTHLY], p => {
    p.type("trial", "first", "");
    p.type("trial", "regular", "");
    says(p, "trial", /^Trial 7 days(?: ·|,) then (?:USD )?29\.99 \/ 4 weeks$/, "Both own prices empty");
    p.type("trial", "first", "9.99");
    says(p, "trial", FULL_INTO, "First price typed back in");
  }));

  it("6 renewal price empty: no 'then' without an amount", () => open([INTO, MONTHLY], p => {
    p.type("monthly", "regular", "");
    says(p, "trial", REST, "Renewal price empty");
    p.type("monthly", "regular", "29.99");
    says(p, "trial", FULL_INTO, "Renewal price typed back in");
  }));

  it("7 count empty: both amounts stay, no '/' without a period", () => open([TRIAL, MONTHLY], p => {
    p.type("trial", "count", "");
    says(p, "trial", "Trial 7 days, USD 9.99 · then 24.99", "Count empty");
    p.type("trial", "first", "24.99");
    says(p, "trial", "Trial 7 days, USD 24.99", "Count empty, equal amounts");
    p.type("trial", "first", "9.99");
    p.type("trial", "count", "4");
    says(p, "trial", FULL, "Count typed back in");
  }));

  it("8 the renewal plan's count empty", () => open([INTO, MONTHLY], p => {
    p.type("monthly", "count", "");
    says(p, "trial", "Trial 7 days, USD 9.99 · then 29.99", "Renewal count empty");
    p.type("monthly", "count", "4");
    says(p, "trial", FULL_INTO, "Renewal count typed back in");
  }));

  it("9 all empty: the trial days stay, and every part comes back with its box", () => open([TRIAL, MONTHLY], p => {
    for (const box of ["regular", "first", "count"]) p.type("trial", box, "");
    says(p, "trial", "Trial 7 days", "All empty");
    p.type("trial", "first", "9.99");
    says(p, "trial", "Trial 7 days, USD 9.99", "First price back");
    p.type("trial", "regular", "24.99");
    says(p, "trial", "Trial 7 days, USD 9.99 · then 24.99", "Regular price back");
    p.type("trial", "count", "4");
    says(p, "trial", FULL, "Count back");
  }));

  it("10 0 is a price, not an empty box", () => open([INTO, MONTHLY], p => {
    p.type("trial", "first", "0");
    says(p, "trial", "Trial 7 days, USD 0.00 · then 29.99 / 4 weeks", "First price 0");
    p.type("monthly", "regular", "0");
    says(p, "trial", "Trial 7 days, USD 0.00 · then 0.00 / 4 weeks", "Renewal price 0");
    p.type("monthly", "regular", "");
    says(p, "trial", /^Trial 7 days, USD 0\.00(?: · (?:every )?4 weeks)?$/, "First price 0, renewal price empty");
    p.type("trial", "renews_into", "");
    p.type("trial", "first", "9.99");
    p.type("trial", "regular", "0");
    says(p, "trial", "Trial 7 days, USD 9.99 · then 0.00 / 1 week", "Regular price 0");
  }));

  // The page reads "9,99" as a price only when the box is left; until then the amount may be missing, never wrong.
  it("11 a price typed with a comma never shows as NaN", () => open([TRIAL, MONTHLY], p => {
    p.type("trial", "first", "9,99");
    says(p, "trial", /^Trial 7 days(?:, USD 9\.99 · then |(?: ·|,) then (?:USD )?)24\.99 \/ 4 weeks$/, "First price 9,99");
    p.type("trial", "first", "9.99");
    p.type("trial", "regular", "24,99");
    says(p, "trial", /^Trial 7 days, USD 9\.99(?: · then 24\.99 \/ 4 weeks| · (?:every )?4 weeks)?$/, "Regular price 24,99");
  }));

  // Similar place: the same function writes a plan without a trial. No order gives its short words, only that none is broken.
  it("12 a plan without a trial shows no broken part either", () => open([{ ...INTO, trial_days: undefined }, MONTHLY], p => {
    const full = "USD 9.99 today · then 29.99 / 4 weeks";
    says(p, "trial", full, "From the server");
    for (const [key, box, back] of [["monthly", "regular", "29.99"], ["monthly", "count", "4"], ["trial", "regular", "24.99"], ["trial", "first", "9.99"]] as const) {
      p.type(key, box, "");
      for (const at of ["trial", "monthly"]) {
        const seen = p.line(at);
        if (/NaN|undefined|null|(?:then|\/|·|,|USD)\s*$|then\s*[/·]|\/\s*(?:weeks?|months?)/.test(seen)) throw Error(key + " " + box + " empty saw " + JSON.stringify(seen) + " expected no broken part");
      }
      p.type(key, box, back);
      says(p, "trial", full, key + " " + box + " typed back in");
    }
  }));
});
