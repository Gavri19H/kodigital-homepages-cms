import { runInNewContext } from "node:vm";
import { describe, it } from "vitest";
import admin from "../src/admin/router";
import { OFFER_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { DEFAULT_OFFER_SETTINGS, type OfferProduct } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, miniWindow, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, page } from "./helpers/x06-a2-sqlite";

// Release 2, "Trial line keeps its rest" (order T441.md:56; S0's ruling: the line stays).
// Full: "Trial 7 days, USD 9.99 · then 24.99 / 4 weeks", the renewal amount always for another plan, equal
// amounts once, the same from the server and after typing. An emptied box takes only its own part away;
// a price and its period are one part.
// The saved offer's page comes from the real server (in-memory database); its own script runs on it in Node.
const TRIAL: OfferProduct = { key: "trial", name: "Trial plan", kind: "subscription", addon: false, first_cents: 999,
  regular_cents: 2499, interval: { unit: "week", count: 4 }, trial_days: 7, provider_ref: "price_r23btrial", labels: [] };
const MONTHLY: OfferProduct = { key: "monthly", name: "Monthly plan", kind: "subscription", addon: false,
  regular_cents: 2999, interval: { unit: "week", count: 4 }, provider_ref: "price_r23bmonthly", labels: [] };
const INTO: OfferProduct = { ...TRIAL, interval: { unit: "week", count: 1 }, renews_into: "monthly" };
const FULL = "Trial 7 days, USD 9.99 · then 24.99 / 4 weeks", FULL_INTO = "Trial 7 days, USD 9.99 · then 29.99 / 4 weeks";
// The renewal's price unknown: its period goes with it. Both prices unknown: only the trial stays.
const REST = "Trial 7 days, USD 9.99", NO_PRICE = "Trial 7 days";
// While an unreadable first price stands in its box, that part may be missing or be the regular price, never an amount nobody typed.
const FIRST_UNREAD = /^Trial 7 days(?:, USD 24\.99|(?: ·|,) then (?:USD )?24\.99) \/ 4 weeks$/;

type Page = { row(key: string): MiniNode; line(key: string): string; type(key: string, box: string, text: string): void;
  leave(key: string, box: string): string; save(): Promise<(key: string) => string> };
type Form = MiniNode & { stopAtBox(): unknown; captureOffer(): Record<string, unknown> };

const rowOf = (form: MiniNode, key: string) => form.querySelectorAll("[data-l8-product]")
  .find(el => el.querySelector('[name="product_name"]')!.value === (key === "monthly" ? MONTHLY : TRIAL).name)!;
function lineOf(form: MiniNode, key: string) {
  const lines = rowOf(form, key).children.filter(el => el.classList.contains("form-help"));
  if (lines.length > 1) throw Error(lines.length + " lines in one plan");
  return lines[0]?.textContent ?? "(no line)";
}

async function open(products: OfferProduct[], test: (p: Page) => void | Promise<void>) {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l8]);
  const db = createDb();
  try {
    const id = (await createProductOffer(env(db).DB, { name: "Trial offer", provider: "stripe", mode: "test", status: "active", products,
      price_lists: [], codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS })).id!;
    const address = "/admin/leadgen/dyn/l8/offers/" + id;
    const document = miniDocument(await page(db, address));
    const form = document.getElementById("l8-offer") as Form;
    if (!document.querySelectorAll("script").some(el => el.textContent.includes(OFFER_EDITOR_SCRIPT_V2))) throw Error("the page does not carry the script");
    // The small DOM has no .name and no validity, and does not know listeners that hear an event on its way down.
    const boxes = form.querySelectorAll("[name]");
    for (const box of boxes) Object.assign(box, { name: box.getAttribute("name"), validity: {}, setCustomValidity() {} });
    Object.assign(form, { elements: Object.fromEntries(boxes.map(box => [box.getAttribute("name"), box])) });
    const first: [string, (event: unknown) => void][] = [], listen = document.addEventListener;
    Object.assign(document, { addEventListener: (type: string, fn: (event: unknown) => void, capture?: boolean) =>
      capture ? void first.push([type, fn]) : listen(type, fn) });
    const window = Object.assign(miniWindow(), { location: { hash: "" }, confirm: () => true });
    runInNewContext(OFFER_EDITOR_SCRIPT_V2, { document, window, location: window.location, setTimeout, clearTimeout,
      fetch: (url: string, options: RequestInit) => admin.request(url, options, env(db)) });
    const boxOf = (key: string, name: string) => rowOf(form, key).querySelector('[name="' + name + '"]')!;
    await test({
      row: key => rowOf(form, key),
      line: key => lineOf(form, key),
      type(key, name, text) {
        const box = boxOf(key, name);
        box.value = text;
        box.fire("input");
        // A text box tells of its change only when it is left.
        if (box.tagName === "SELECT") box.fire("change");
      },
      leave(key, name) {
        const box = boxOf(key, name);
        for (const type of ["change", "focusout"]) {
          for (const [heard, fn] of first) if (heard === type) fn({ type, target: box });
          box.fire(type);
        }
        return box.value;
      },
      // As the page's Save does it: read the boxes, take the offer, send it to the real server. Gives the lines of the page drawn anew.
      async save() {
        if (form.stopAtBox()) throw Error("Save stopped at a box");
        const press = Object.assign(form.captureOffer(), { fields: [] });
        const button = form.querySelector('button[type="submit"]') as unknown as { lgSave(press: unknown): Promise<string> };
        const says = await button.lgSave(press);
        if (says) throw Error("Save said " + says);
        const anew = miniDocument(await page(db, address)).getElementById("l8-offer")!;
        return key => lineOf(anew, key);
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
    says(p, "trial", "Trial 7 days, USD 5.00", "First price typed beside it");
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

  it("7 count empty, the plan's own or the renewal's: both amounts stay, no '/' without a period", () => open([TRIAL, MONTHLY], p => {
    p.type("trial", "count", "");
    says(p, "trial", "Trial 7 days, USD 9.99 · then 24.99", "Count empty");
    p.type("trial", "first", "24.99");
    says(p, "trial", "Trial 7 days, USD 24.99", "Count empty, equal amounts");
    p.type("trial", "first", "9.99");
    p.type("trial", "count", "4");
    says(p, "trial", FULL, "Count typed back in");
  }).then(() => open([INTO, MONTHLY], p => {
    p.type("monthly", "count", "");
    says(p, "trial", "Trial 7 days, USD 9.99 · then 29.99", "Renewal count empty");
    p.type("monthly", "count", "4");
    says(p, "trial", FULL_INTO, "Renewal count typed back in");
  })));

  it("8 all empty: the trial days stay, and every part comes back with its box", () => open([TRIAL, MONTHLY], p => {
    for (const box of ["regular", "first", "count"]) p.type("trial", box, "");
    says(p, "trial", "Trial 7 days", "All empty");
    p.type("trial", "first", "9.99");
    says(p, "trial", "Trial 7 days, USD 9.99", "First price back");
    p.type("trial", "regular", "24.99");
    says(p, "trial", "Trial 7 days, USD 9.99 · then 24.99", "Regular price back");
    p.type("trial", "count", "4");
    says(p, "trial", FULL, "Count back");
  }));

  it("9 0 is a price, not an empty box", () => open([INTO, MONTHLY], p => {
    p.type("trial", "first", "0");
    says(p, "trial", "Trial 7 days, USD 0.00 · then 29.99 / 4 weeks", "First price 0");
    p.type("monthly", "regular", "0");
    says(p, "trial", "Trial 7 days, USD 0.00 · then 0.00 / 4 weeks", "Renewal price 0");
    p.type("monthly", "regular", "");
    says(p, "trial", "Trial 7 days, USD 0.00", "First price 0, renewal price empty");
    p.type("trial", "renews_into", "");
    p.type("trial", "first", "9.99");
    p.type("trial", "regular", "0");
    says(p, "trial", "Trial 7 days, USD 9.99 · then 0.00 / 1 week", "Regular price 0");
  }));

  it("10 a space or a lone dot is an unknown price, not 0", async () => {
    await open([TRIAL, MONTHLY], p => {
      for (const text of [" ", "."]) {
        const name = JSON.stringify(text);
        p.type("trial", "first", text);
        says(p, "trial", FIRST_UNREAD, "First price " + name);
        // Leaving empties a box with only a space; then the line is the one of an empty box.
        const box = p.leave("trial", "first");
        says(p, "trial", box ? FIRST_UNREAD : "Trial 7 days, USD 24.99 / 4 weeks", "First price " + name + ", box left");
        p.type("trial", "first", "9.99");
        p.type("trial", "regular", text);
        says(p, "trial", REST, "Regular price " + name);
        p.leave("trial", "regular");
        says(p, "trial", REST, "Regular price " + name + ", box left");
        p.type("trial", "regular", "24.99");
        says(p, "trial", FULL, "Both typed back in");
      }
    });
    await open([INTO, MONTHLY], p => {
      p.type("monthly", "regular", " ");
      says(p, "trial", REST, "Renewal price a space");
      says(p, "monthly", /^(?!.*0\.00)/, "Own regular price a space");
    });
  });

  // The page reads "9,99" as a price when the box is left; until then the amount may be missing, never wrong.
  it("11 a price typed with a comma: never NaN, and once the box is left the line says what the box says", async () => {
    const left = (p: Page, key: string, name: string, box: string, want: string | RegExp) => {
      const seen = p.leave(key, name);
      if (seen !== box) throw Error(name + " left, the box saw " + JSON.stringify(seen) + " expected " + box);
      says(p, "trial", want, key + " " + name + " left with " + box);
    };
    await open([TRIAL, MONTHLY], p => {
      p.type("trial", "first", "9,99");
      says(p, "trial", /^Trial 7 days(?:, USD 9\.99 · then |(?: ·|,) then (?:USD )?)24\.99 \/ 4 weeks$/, "First price 9,99");
      left(p, "trial", "first", "9.99", FULL);
      p.type("trial", "regular", "24,99");
      says(p, "trial", /^Trial 7 days, USD 9\.99(?: · then 24\.99 \/ 4 weeks)?$/, "Regular price 24,99");
      left(p, "trial", "regular", "24.99", FULL);
      p.type("trial", "regular", "1,299.00");
      left(p, "trial", "regular", "1299.00", /^Trial 7 days, USD 9\.99 · then 1,?299\.00 \/ 4 weeks$/);
    });
    await open([INTO, MONTHLY], p => {
      p.type("monthly", "regular", "29,99");
      says(p, "trial", /^Trial 7 days, USD 9\.99(?: · then 29\.99 \/ 4 weeks)?$/, "Renewal price 29,99");
      left(p, "monthly", "regular", "29.99", FULL_INTO);
    });
  });

  // Release 1's words for a one-time price, with trial days or without.
  it("12 a one-time price with trial days: one amount, once; without any price no line", () =>
    open([{ ...TRIAL, kind: "one_time", addon: true, interval: { unit: "once", count: 1 }, first_cents: undefined, regular_cents: 4900 }, MONTHLY], p => {
      says(p, "trial", "USD 49.00 once", "From the server");
      p.type("trial", "trial_days", "14");
      says(p, "trial", "USD 49.00 once", "Trial days typed");
      p.type("trial", "regular", "");
      says(p, "trial", "(no line)", "Regular price empty");
      p.type("trial", "first", "9.99");
      says(p, "trial", /^(?:\(no line\)|USD 9\.99 once)$/, "Regular price empty, first price typed");
      p.type("trial", "regular", "49.00");
      says(p, "trial", "USD 9.99 once", "Both prices");
      p.type("trial", "first", "");
      says(p, "trial", "USD 49.00 once", "First price empty");
    }));

  // Saved from inside the box, which was not left: the answer brings the line.
  it("13 after Save's answer the line is the full one, and the same as the page drawn anew", async () => {
    const saved = async (p: Page, want: string) => {
      const anew = await p.save();
      says(p, "trial", want, "After Save");
      if (anew("trial") !== want) throw Error("Drawn anew saw " + JSON.stringify(anew("trial")) + " expected " + want);
    };
    await open([TRIAL, MONTHLY], async p => {
      p.type("trial", "regular", "19,99");
      await saved(p, "Trial 7 days, USD 9.99 · then 19.99 / 4 weeks");
      p.type("trial", "regular", "9,99");
      await saved(p, "Trial 7 days, USD 9.99 / 4 weeks");
    });
    await open([INTO, MONTHLY], async p => {
      p.type("trial", "first", "5,00");
      p.type("monthly", "regular", "19,99");
      await saved(p, "Trial 7 days, USD 5.00 · then 19.99 / 4 weeks");
    });
  });

  // Similar place: the same function writes a plan without a trial. No order gives its short words, only that none is broken.
  it("14 a plan without a trial shows no broken part either", () => open([{ ...INTO, trial_days: undefined }, MONTHLY], p => {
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
