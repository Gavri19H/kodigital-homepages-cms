// Throwaway probe of the repair: it writes down what happens. Each line ends with ONE, or with what else came of it.
import { afterAll, afterEach, expect, it } from "vitest";
import { closeBrowser, openClub, THANKS, type Club, type Sold } from "./helpers/t92b-club";
import { DAY } from "./helpers/t20-card-company";
type Answer = Club["side"]["answers"][number];
let club: Club | undefined; const lines: string[] = [];
afterEach(async () => { await club?.close(); club = undefined; });
afterAll(async () => { await closeBrowser(); process.stdout.write("\n" + lines.join("\n") + "\n"); });
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
const until = async (ok: () => Promise<boolean> | boolean, ms = 9000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await ok()) return true; return false; };
const part = (n: number) => club!.page.locator("[data-l9-checkout]").nth(n);
const pay = (n: number) => part(n).locator(".lg-dyn-pay-submit:visible"), again = (n: number) => part(n).locator(".lg-dyn-pay-retry:visible");
const click = async (what: ReturnType<typeof pay>) => await what.count() > 0 && await what.first().isEnabled() && what.first().click({ timeout: 1500 }).then(() => true, () => false);
const thanks = () => club!.page.getByText(THANKS).isVisible();
const says = async (n: number) => (await part(n).innerText({ timeout: 500 }).catch(() => "-")).replace(/\s+/g, " ").slice(-110);
async function open(count: 1 | 2, sold: Partial<Sold> = {}) {
  club = await openClub({ spring: false, trialDays: 0, text: "Club", two: count === 2, ...sold });
  await club.page.getByRole("textbox").fill(club.email);
  await club.page.getByRole("button", { name: "Continue" }).first().click();
  expect(await until(async () => await part(count - 1).isVisible() && await pay(count - 1).count() > 0 && await pay(count - 1).isEnabled() && await pay(0).isEnabled(), 15000), "ready").toBe(true);
}
async function end(name: string, seen: string, trial = false) {
  await until(thanks); await wait(2800);
  const c = club!.side.cardCompany, now = c.charges.length, start = c.subs[0]?.start ?? 0, paid = c.subs.filter(one => one.card && one.state !== "canceled").length, open = c.subs.filter(one => one.state !== "canceled").length;
  const buys = club!.posts.filter(one => one === "PURCHASE").length, there = await thanks();
  const words = there ? "Thanks" : `0:[${await says(0)}] 1:[${await says(1)}]`;
  if (trial) c.settle(start + 8 * DAY);
  const one = there && paid === 1 && buys === 1 && c.charges.length === 1;
  lines.push(`PROBE ${name} | ${seen} | ${one ? "ONE" : "NOT ONE"} subs open ${open} paid ${paid} charges ${now}${trial ? " by day 8 " + c.charges.length : ""} purchases ${buys} ${one ? "" : words} ${club!.posts.filter(p => /page error|crashed/.test(p))}`);
}
const trialSold: Partial<Sold> = { sells: "A", trialDays: 7 };
const question: Answer = intent => intent.object === "setup_intent"
  ? { error: { type: "invalid_request_error", code: "setup_intent_authentication_failure", message: "x", setup_intent: { ...intent, status: "requires_payment_method" } } }
  : { error: { type: "invalid_request_error", code: "payment_intent_authentication_failure", message: "x", payment_intent: { ...intent, status: "requires_payment_method" } } };
const inError = (status: string, type = "invalid_request_error", charge = false): Answer => (intent, go) => { if (charge) go(); return { error: { type, code: "payment_intent_unexpected_state", message: "x", payment_intent: { ...intent, status } } }; };
const lost: Answer = (_, go) => { go(); return { error: { type: "api_connection_error", message: "x" } }; };
const lostSetup: Answer = () => ({ error: { type: "api_connection_error", message: "x" } });
const refused: Answer = () => ({ error: { type: "card_error", code: "card_declined", message: "x" } });

it.each([["network", 0], ["network", 1], ["500", 0], ["500", 1]] as const)("1 %s, first is %i", async (how, n) => {
  await open(2);
  if (how === "500") await club!.page.route("**/stripe/intent", route => route.fulfill({ status: 500, json: { error: { code: "SUBSCRIPTION_CREATE_FAILED", message: "x" } } }), { times: 1 });
  else await club!.page.route("**/stripe/intent", route => route.abort(), { times: 1 });
  await click(pay(n)); await until(async () => await again(n).count() > 0);
  const mid = await says(n); club!.side.hold = 2500;
  const other = await click(pay(1 - n)); await wait(700); const retry = await click(again(n));
  await end(`1 ${how} first=${n}`, `[${mid}] other ${other} retry-click ${retry}`);
}, 60000);
it("1 free again after the other is declined", async () => {
  await open(2); await club!.page.route("**/stripe/intent", route => route.abort(), { times: 1 });
  await click(pay(0)); await until(async () => await again(0).count() > 0);
  club!.side.answers = [refused]; await click(pay(1)); await until(async () => await again(1).count() > 0);
  const retry = await click(again(0)); await wait(1200); const press = await click(pay(0));
  await end("1 other declined, own retry", `retry ${retry} then Pay ${press}`);
}, 60000);
it.each([["payment", "same"], ["payment", "other"], ["trial", "same"], ["trial", "other"], ["trial", "other after a card decline"], ["trial", "other after an unknown answer"]])("2 question %s, then %s", async (kind, next) => {
  await open(2, kind === "trial" ? trialSold : {}); club!.side.answers = [next.includes("card") ? refused : next.includes("unknown") ? lostSetup : question];
  await click(pay(0)); await until(async () => await again(0).count() > 0); const mid = await says(0);
  let seen = "";
  if (next === "same") { seen = "retry " + await click(again(0)); await until(async () => await pay(0).count() > 0, 3000); seen += " Pay " + await click(pay(0)); }
  else seen = "other Pay " + await click(pay(1));
  await end(`2 ${kind} ${next}`, `[${mid}] ${seen}`, kind === "trial");
}, 60000);
it.each([["code alone", (() => ({ error: { type: "invalid_request_error", code: "payment_intent_authentication_failure" } })) as Answer], ["canceled", inError("canceled")]])("2 %s", async (name, answer) => {
  await open(2); club!.side.answers = [answer];
  await click(pay(0)); await until(async () => await again(0).count() > 0); const mid = await says(0);
  await end("2 " + name, `[${mid}] other Pay ${await click(pay(1))}`);
}, 60000);
it.each([["succeeded", inError("succeeded", undefined, true)], ["processing", inError("processing")], ["succeeded in a card error", inError("succeeded", "card_error", true)], ["unknown", inError("requires_action")]])("2 not a decline: %s", async (name, answer) => {
  await open(2); club!.side.answers = [answer];
  await click(pay(0)); await until(async () => await thanks() || await again(0).count() > 0); const mid = await thanks() ? "Thanks" : await says(0);
  await end("2 not a decline: " + name, `[${mid}] other Pay ${!await thanks() && await click(pay(1))}`);
}, 60000);
it("3 an open PayPro order took the first form, then it is gone", async () => {
  await open(2);
  const key = "lg-dyn-pay:" + club!.side.quote;
  await club!.page.evaluate(key => (globalThis as any).sessionStorage.setItem(key, JSON.stringify({ attemptId: "a1", offerId: "o1", planId: "p1", section: 0, paymentMethod: "paypro" })), key); // eslint-disable-line
  await click(pay(0)); await wait(800); const mid = `${await says(0)}, Pay there ${await part(0).locator(".lg-dyn-pay-submit").count()}`;
  await club!.page.evaluate(key => (globalThis as any).sessionStorage.removeItem(key), key); // eslint-disable-line
  await end("3 no Pay", `[${mid}] other Pay ${await click(pay(1))}`);
}, 60000);
it.each([1, 2] as const)("same as before, %i on the page: lost answer after the charge", async count => {
  await open(count); club!.side.answers = [lost];
  await club!.page.route("**/stripe/finalize", route => route.abort(), { times: 1 });
  await click(pay(0)); await until(async () => await again(0).count() > 0); const mid = await says(0), before = club!.side.cardCompany.charges.length;
  const other = count === 2 && await click(pay(1)); await wait(700);
  await end(`lost answer, ${count}`, `[${mid}] charges ${before} other Pay ${other} retry ${await click(again(0))}`);
}, 60000);
it.each([1, 2] as const)("same as before, %i on the page: card decline", async count => {
  await open(count); club!.side.answers = [refused];
  await click(pay(0)); await until(async () => await again(0).count() > 0); const mid = await says(0), retry = await click(again(0)); await until(async () => await pay(0).count() > 0, 3000);
  await end(`decline, ${count}`, `[${mid}] retry ${retry} Pay ${await click(pay(0))}`);
}, 60000);
it.each([1, 2] as const)("same as before, %i on the page: double click", async count => {
  await open(count); club!.side.hold = 1500; await pay(0).dblclick();
  await end(`double click, ${count}`, "");
}, 60000);
it.each([[7, false], [7, true], [0, false]] as const)("5 the words that ask for a new press, trial %i, Text and Continue on each screen %s", async (trialDays, fullScreens) => {
  club = await openClub({ spring: true, trialDays, text: "Club", fullScreens }); const page = club.page;
  await page.getByRole("textbox").fill(club.email); await page.getByRole("button", { name: "Continue" }).first().click();
  await until(async () => await pay(0).count() > 0 && await pay(0).isEnabled(), 15000);
  await page.evaluate(() => { const g = globalThis as any, d = g.document, t0 = Date.now(); g.__seen = []; let last = ""; // eslint-disable-line
    const look = () => { const all = [...d.querySelectorAll(".lg-dyn-pay-total")].map((e: any, i: number) => `${i}:${e.hidden ? "hidden" : e.checkVisibility() ? "seen" : "covered"}:${e.textContent}`).join("+"); const form = d.querySelector(".lg-dyn-pay-form"); if (form && !form.__n) form.__n = g.__k = (g.__k ?? 0) + 1; // eslint-disable-line
      const pay = d.querySelector(".lg-dyn-pay-submit"), now = `form${form?.__n} ${all} busy=${pay?.getAttribute("aria-busy")} reopened=${pay?.getAttribute("data-lg-pay-reopened")} regular=${pay?.getAttribute("data-lg-pay-regular")} crossed=${d.querySelector("[data-l9-crossed]")?.textContent}`; if (now !== last) g.__seen.push(`${Date.now() - t0}ms ${last = now}`); };
    look(); new g.MutationObserver(look).observe(d.body, { subtree: true, childList: true, characterData: true, attributes: true }); });
  const asked: string[] = []; page.on("request", r => { if (r.method() === "POST" && /prepare|intent/.test(r.url())) asked.push(new URL(r.url()).pathname + " " + String(r.postData()).slice(0, 700)); });
  page.on("response", async r => { if (/prepare|intent/.test(r.url())) asked.push("-> " + (await r.text().catch(() => "")).slice(0, 400)); });
  club.side.spring.cents = 100;
  await click(pay(0)); await wait(2500);
  const said = await page.getByText("Confirm this amount to pay").isVisible(), seen = await page.evaluate(() => (globalThis as any).__seen); // eslint-disable-line
  const body = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 400);
  await click(pay(0)); await until(thanks);
  lines.push(`PROBE 5 trial ${trialDays} full ${fullScreens} | words ${said} | body ${body} | then ${await thanks() ? "THANKS" : "no"} charges ${club.side.cardCompany.charges.length}\n   ${[...seen, ...asked].join("\n   ")}`);
}, 60000);
