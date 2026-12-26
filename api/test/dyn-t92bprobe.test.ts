// Throwaway probe: it writes down what happens and judges nothing but the set-up.
import { afterAll, afterEach, expect, it } from "vitest";
import { closeBrowser, openClub, THANKS, type Club, type Sold } from "./helpers/t92b-club";
import { DAY } from "./helpers/t20-card-company";
let club: Club | undefined; const lines: string[] = [];
afterEach(async () => { await club?.close(); club = undefined; });
afterAll(async () => { await closeBrowser(); process.stdout.write("\n" + lines.join("\n") + "\n"); });
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
const words = async () => (await club!.page.locator("body").innerText().catch(() => "?")).replace(/\s+/g, " ").slice(0, 330);
const pays = () => club!.page.locator(".lg-dyn-pay-submit:visible");
const until = async (ok: () => Promise<boolean> | boolean, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await ok()) return true; return false; };
const crossed = () => club!.page.evaluate(() => [...(globalThis as any).document.querySelectorAll("[data-l9-crossed]")].filter((e: any) => e.checkVisibility()).map((e: any) => e.textContent).join("|")); // eslint-disable-line
async function open(sold: Partial<Sold>, ready = 1) {
  club = await openClub({ spring: true, trialDays: 7, text: "Club", ...sold });
  await club.page.getByRole("textbox").fill(club.email);
  await club.page.getByRole("button", { name: "Continue" }).click();
  return until(async () => await pays().count() >= ready && await pays().last().isEnabled());
}
const money = () => { const c = club!.side.cardCompany, start = c.subs[0]?.start ?? 0; c.settle(start + 20 * DAY);
  return `subs ${c.subs.filter(one => one.state !== "canceled").length} | charges ${c.charges.map(one => `d${Math.round((one.at - start) / DAY)}:${one.cents}`).join(",") || "none"} | purchases ${club!.posts.filter(one => one === "PURCHASE").length} | coupon reads ${club!.side.reads}`; };
const note = (name: string, text: string) => lines.push(`PROBE ${name} | ${text}`);
const thanks = () => club!.page.getByText(THANKS).isVisible();

const reply = (over: object) => () => Response.json({ id: "two", object: "coupon", valid: true, duration: "forever", duration_in_months: null, currency: "usd", amount_off: 200, percent_off: null, applies_to: { products: ["prod_A"] }, ...over });
const one: [string, Partial<Sold>][] = [
  ["forever", {}], ["once", { coupon: reply({ duration: "once" }) }], ["3 months", { coupon: reply({ duration: "repeating", duration_in_months: 3 }) }],
  ["expired at Stripe", { coupon: reply({ valid: false }) }], ["another product", { coupon: reply({ applies_to: { products: ["prod_Z"] } }) }],
  ["percent", { coupon: reply({ amount_off: null, currency: null, percent_off: 50 }) }], ["larger than price", { coupon: reply({ amount_off: 900 }) }],
  ["other currency", { coupon: reply({ currency: "eur" }) }], ["trial 14", { trialDays: 14 }], ["no trial", { trialDays: 0 }], ["no sale", { spring: false }],
];
it.each(one)("coupon %s", async (name, sold) => {
  const ready = await open(sold), first = `${ready ? "ready" : "NOT READY"} crossed [${await crossed()}] pay [${await pays().allInnerTexts()}]`;
  if (ready) await pays().first().click();
  await until(thanks, 9000);
  note(name, `${first} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it("changed before the press", async () => {
  await open({}); const first = await crossed();
  club!.side.spring.cents = 100;
  await pays().first().click(); await wait(2500);
  const second = `crossed [${await crossed()}] pay [${await pays().allInnerTexts()}] subs ${club!.side.cardCompany.subs.length}`;
  await pays().first().click(); await until(thanks, 9000);
  note("changed", `[${first}] => ${second} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it("sale ends between reading and press", async () => {
  const ends = Date.now() + 14000; await open({ ends: new Date(ends).toISOString() }); const first = await crossed();
  await wait(ends + 300 - Date.now());
  const then = `crossed [${await crossed()}] pay [${await pays().allInnerTexts()}]`;
  await pays().first().click(); await wait(2500);
  const second = `thanks ${await thanks()} crossed [${await crossed()}] subs ${club!.side.cardCompany.subs.length}`;
  if (!await thanks()) { await pays().first().click({ timeout: 3000 }).catch(() => {}); await until(thanks, 9000); }
  note("sale ends", `left ${ends - Date.now()} [${first}] => ${then} => ${second} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it("sale ends during the coupon read of the press", async () => {
  const ends = Date.now() + 14000;
  await open({ ends: new Date(ends).toISOString(), coupon: read => { if (read > 1) return wait(Math.max(0, ends + 200 - Date.now())).then(() => reply({})()); return undefined; } });
  const first = await crossed(), reads = club!.side.reads;
  await wait(ends - 1500 - Date.now());
  await pays().first().click(); await wait(4500);
  const second = `thanks ${await thanks()} crossed [${await crossed()}] subs ${club!.side.cardCompany.subs.length}`;
  if (!await thanks()) { await pays().first().click({ timeout: 3000 }).catch(() => {}); await until(thanks, 9000); }
  note("sale ends in the read", `reads ${reads} [${first}] => ${second} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it.each([["500", 0], ["hangs", 20000], ["slow 2s", 2000]] as const)("coupon read %s", async (name, ms) => {
  let bad = true;
  const ready = await open({ coupon: () => !bad ? undefined : ms ? wait(ms).then(() => reply({})()) : Response.json({ error: { type: "api_error" } }, { status: 500 }) });
  const first = `${ready ? "ready" : "NOT READY"} crossed [${await crossed()}] ${await words()}`;
  bad = false;
  const again = club!.page.getByRole("button", { name: /try again|retry/i }).filter({ visible: true });
  if (await again.count()) { await again.first().click(); await until(async () => await pays().count() > 0 && await pays().first().isEnabled()); }
  // Now the press meets the same trouble, then none.
  bad = ms !== 2000 && await pays().count() > 0;
  await pays().first().click({ timeout: 3000 }).catch(() => {}); await until(async () => await thanks() || await again.count() > 0, 12000);
  const press = await words(); bad = false;
  if (await again.count()) { await again.first().click(); await wait(1500); if (!await thanks()) await pays().first().click({ timeout: 2000 }).catch(() => {}); }
  await until(thanks, 9000);
  note("read " + name, `${first} => press: ${press} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 90000);

const two = { two: true, spring: false, trialDays: 0 };
const press = async (n: number) => (await pays().count()) > n && pays().nth(n).click({ timeout: 1500 }).then(() => true, () => false);
it.each([0, 1])("two: held, other pressed; first is %i", async n => {
  await open(two, 2); club!.side.hold = 2500;
  await press(n); await wait(500); const took = await press(1 - n);
  await until(thanks, 9000); await wait(3500);
  note(`two held ${n}`, `other clickable ${took} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it("two: decline, then the other", async () => {
  await open(two, 2); club!.side.declines = 1;
  await press(0); await wait(2000); const mid = await words(); await press(0);
  await until(thanks, 9000);
  note("two decline", `${mid} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it("two: decline, Try again, Pay in the first; and the other after Try again", async () => {
  await open(two, 2); club!.side.declines = 1;
  await press(0); await wait(2000);
  await club!.page.getByRole("button", { name: "Try again" }).first().click(); await wait(800);
  await press(1); await until(thanks, 9000);
  note("two decline, Try again, other", `${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it("two: error before the confirmation, then the other", async () => {
  await open(two, 2); club!.side.trip = { method: "POST", path: /^\/subscriptions$/ };
  await press(0); await wait(3000); const mid = await words(), tripped = club!.side.tripped;
  await press((await pays().count()) - 1); await until(thanks, 9000);
  note("two error before", `${tripped} ${mid} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it("two: receipt cut, other, Try again", async () => {
  await open(two, 2);
  await club!.page.route("**/stripe/finalize", async route => { const u = new URL(route.request().url()), host = u.host; u.hostname = "127.0.0.1"; await route.fetch({ url: u.href, headers: { ...await route.request().allHeaders(), host } }); await route.abort(); }, { times: 1 });
  await press(0); await wait(3000); const took = await press(0); await wait(2500); const mid = await words(), then = club!.side.cardCompany.charges.length + "/" + club!.posts.filter(p => p === "PURCHASE").length;
  await club!.page.getByRole("button", { name: "Try again" }).first().click({ timeout: 3000 }).catch(() => {}); await until(thanks, 9000);
  note("two cut", `other clickable ${took} charges/purchases ${then} ${mid} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it("two: other pressed by wallet", async () => {
  const ready = await open({ ...two, wallet: true }, 2); club!.side.hold = 2500;
  await press(0); await wait(500);
  const wallets = club!.page.locator("[data-stand-in-wallet]:visible"), n = await wallets.count(); await wallets.last().click({ timeout: 1500 }).catch(() => {});
  await until(thanks, 9000); await wait(4000);
  note("two wallet", `${ready} wallets ${n} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it.each(["part removed", "part hidden", "redrawn"])("two: first %s while it pays", async how => {
  await open(two, 2); club!.side.hold = 3000;
  await press(0); await wait(500);
  await club!.page.evaluate(how => { const g = globalThis as any, part = g.document.querySelector(".lg-dyn-pay-submit").closest("[data-l9-checkout]"); // eslint-disable-line
    if (how === "part removed") part.remove(); else if (how === "part hidden") part.hidden = true; else g.dispatchEvent(new CustomEvent("lg-dyn:vars", { detail: { ids: ["price:country"] } })); }, how);
  await wait(200); const took = await press((await pays().count()) - 1);
  await until(thanks, 9000); await wait(4000);
  note(`two ${how}`, `clickable ${took} => ${await thanks() ? "THANKS" : await words()} | ${money()}`);
}, 60000);
it("trial without a held: expectations of the set-up", () => { expect(lines.length).toBeGreaterThan(10); });
