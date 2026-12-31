import { afterEach, describe, it } from "vitest";
import { check, LONG, print, WAIT } from "./helpers/dyn-t244-offer";
import { shot } from "./helpers/dyn-t258-new-offer";
import { box, flip, foldOpen, pick, picked, put, reveal, shop, start, staticLabel, type World } from "./helpers/dyn-t282";
import { madeFaults, model, planted, pressSave, sayOutline, stopFaults, theOffer, valueFaults, wholeFaults, type Press } from "./helpers/dyn-t282-press";

// T282.1, rows 3 and 4: what is typed in the folds is stored, and a refusal opens the fold it stands in.
const MARK = "[S0:NEW-OFFER-LAYOUT]", MONTHS = "Billing period", CACHE = "Cache seconds";
const say = (w: World, row: string, bad: string[]) => {
  print(["T282", row, w.width, bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  return bad.length ? `${row}: ${bad.join("; ")}` : "";
};
const judge = (findings: string[]) => { const wrong = findings.filter(Boolean); if (wrong.length) throw new Error(wrong.join(" || ")); };
const VALUES: [string, RegExp, unknown][] = [
  ["Offer name", /^(\w+\.)?name$/, "Shop"], ["Mode", /mode$/, "test"], ["Product name", /products\.0\.name$/, "Plan A"], ["Regular price", /products\.0\.regular_cents$/, 2499],
  ["Period unit", /products\.0\./, "one_time"], ["Offer currency", /currency/, "EUR"], ["App address", /./, "https://app.example"], ["the static label origin", /origin|label/, "spring"], ["Link codes", /code/i, true]];
/** The whole offer of row 3 as the start version (8c0cde922) stored it at both widths, run 52210714745; "<own>" = new with every offer. */
const WHOLE: Record<string, unknown> = {
  "id": "<own>",
  "name": "Shop",
  "provider": "stripe",
  "mode": "test",
  "status": "active",
  "products.0.id": "<own>",
  "products.0.key": "<own>",
  "products.0.name": "Plan A",
  "products.0.kind": "one_time",
  "products.0.addon": true,
  "products.0.regular_cents": 2499,
  "products.0.interval.unit": "once",
  "products.0.interval.count": 1,
  "products.0.provider_ref": "",
  "products.0.labels": [],
  "price_lists": [],
  "codes.from_link": true,
  "codes.items": [],
  "settings.wallets.apple_pay": false,
  "settings.wallets.google_pay": false,
  "settings.currency.code": "EUR",
  "settings.currency.show": "offer",
  "settings.currency.rates": [],
  "settings.labels": [],
  "settings.ltv.enabled": false,
  "settings.ltv.cache_seconds": 0,
  "settings.ltv.timeout_ms": 1000,
  "payment_settings.plan_source": "offer",
  "payment_settings.identity": "email",
  "payment_settings.app_api_base": "https://app.example",
  "label_settings.static.origin": "spring",
  "split": []
};

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: World | undefined;
  const open = async () => w = await start(width);
  afterEach(async () => {
    const old = w;
    w = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);

  /** Row 3's form, everything typed; the folds are opened one by one to type. */
  const fillRow3 = async (world: World, app = true) => {
    const { page } = world;
    await shop(world);
    await pick(page, "Kind", "One-time");
    await flip(page, "Add-on", true);
    await flip(page, "Link codes", true);
    await put(page, "Offer currency", "EUR");
    if (app) await put(page, "App address", "https://app.example");
    await staticLabel(page, "origin", "spring");
  };
  const storedFaults = async (world: World, p: Press, row: string) => {
    const offer = await theOffer(world, p, row);
    return offer ? [...valueFaults(offer, VALUES), ...wholeFaults(offer, WHOLE)] : ["nothing is stored"];
  };

  it(`T282.1 row 3 ${width}: what is typed in the folds is stored with them closed, once ${MARK}`, async () => {
    const world = await open(), { page } = world, bad: string[] = [];
    await sayOutline(world, "row 3 as it opens");
    await fillRow3(world);
    await sayOutline(world, "row 3 filled");
    const unit = await picked(page, "Period unit"), mode = await picked(page, "Mode");
    if (unit.words !== "One time") bad.push(`Period unit shows ${JSON.stringify(unit)} instead of One time`);
    if (mode.words !== "Test") bad.push(`Mode shows ${JSON.stringify(mode)} instead of Test`);
    await shot(page, `row3-filled-${width}`);
    const p = await pressSave(world, "App address");
    judge([say(world, "row 3", [...bad, ...madeFaults(p), ...await storedFaults(world, p, "row 3")])]);
  }, LONG);

  it(`T282.1 row 3 planted ${width}: a value of a closed fold that isn't stored and a second offer are noticed ${MARK}`, async () => {
    const world = await open();
    await fillRow3(world);
    const before = world.before, one = await pressSave(world, "App address");
    await fillRow3(world, false);
    world.before = before; // both offers are new now
    const two = await pressSave(world, "App address"), offers = await theOffer(world, two, "row 3 planted");
    const saw = [...madeFaults(two), ...offers ? valueFaults(offers, VALUES) : []], missed: string[] = [];
    if (one.made.length !== 1) missed.push(`SET-UP: the first press made ${one.made.length} offers`);
    for (const [what, sees] of [["two offers stored", /^2 new offers instead of one/], ["a value typed in a closed fold isn't stored", /App address|app\.example/]] as const) {
      const red = saw.find(words => sees.test(words));
      if (red) print(`T282 | planted | ${width} | row 3: ${what} | red: ${red}`); else missed.push(`not noticed: ${what}`);
    }
    judge([say(world, "row 3 planted", missed)]);
  }, LONG);

  it(`T282.1 row 4 ${width}: two wrong numbers open their More and their fold, then one offer ${MARK}`, async () => {
    const world = await open(), { page } = world, findings: string[] = [];
    await shop(world);
    await put(page, MONTHS, "60");
    const first = await pressSave(world, MONTHS);
    print(`T282 | row 4 Billing period 60 | ${width} | ${JSON.stringify(first)}`);
    findings.push(say(world, "row 4 Billing period 60", stopFaults(first, "60")));
    if (first.left) await shop(world); else await shot(page, `row4-billing-${width}`); // each press is judged by itself
    await put(page, MONTHS, "4");
    await put(page, CACHE, "9999");
    const fold = await foldOpen(page, "Value forecast"), second = await pressSave(world, CACHE);
    print(`T282 | row 4 Cache seconds 9999 | ${width} | ${JSON.stringify(second)}`);
    findings.push(say(world, "row 4 Cache seconds 9999", [...fold === null ? ["Cache seconds stands in no fold Value forecast"] : [], ...stopFaults(second, "9999")]));
    if (second.left) { await shop(world); await put(page, MONTHS, "4"); } else await shot(page, `row4-cache-${width}`);
    await put(page, CACHE, "60");
    const third = await pressSave(world, CACHE), offer = await theOffer(world, third, "row 4");
    findings.push(say(world, "row 4 Cache seconds 60", [...madeFaults(third), ...offer ? valueFaults(offer, [["Cache seconds", /cache/, 60], ["Billing period", /products\.0\./, 4], ["Regular price", /regular_cents$/, 2499]]) : []]));
    judge(findings);
  }, LONG);

  it(`T282.1 row 4 planted ${width}: a closed fold, no focus, three lines and other words are noticed ${MARK}`, async () => {
    const world = await open(), { page } = world, missed: string[] = [];
    for (const [name, typed] of [[MONTHS, "60"], [CACHE, "9999"]] as const) {
      await shop(world);
      await put(page, name, typed);
      await reveal(await box(page, name));
      if (name === CACHE && await foldOpen(page, "Value forecast") === null) { print(`T282 | planted | ${width} | ${CACHE}: no fold on this page, planted on ${MONTHS} only`); continue; }
      await model(world, name, `${name}: enter a smaller number than this one.`);
      missed.push(...await planted(world, name, typed));
    }
    judge([say(world, "row 4 planted", missed)]);
  }, LONG);
});
