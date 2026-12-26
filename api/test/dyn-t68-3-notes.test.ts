// T68, notes only: measured, nothing is judged. Throwaway branch, never merged.
import { afterAll, afterEach, describe, it } from "vitest";
import { closeBrowser, count, EMAIL, Gate, lists, openTill, pay, retry, setUp, THANKS, toCheckout, until, wait, words, type Name, type Setup, type Till } from "./helpers/dyn-t68-till";

let till: Till | undefined, runs = 0;
afterEach(async () => { const last = till; till = undefined; await last?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);
const FIRST: Name = "tab one", OTHER: Name = "tab two";
async function start(setup: Partial<Setup> = {}, other?: (email: string) => string) {
  const now = till = await openTill({ identity: "email", payer: FIRST, ...setup }), email = `buyer${++runs}@example.com`;
  await toCheckout(now, FIRST, email);
  await toCheckout(now, OTHER, other ? other(email) : email);
  return { now, email };
}
const SAID = /Total today: \$12\.99 Test card (.*)$/;
const sentence = async (now: Till, name: Name) => { const said = await words(now.tabs[name]).catch(() => "?"); return (SAID.exec(said)?.[1] ?? said).slice(0, 170); };
/** Presses whatever is offered, again and again, as an impatient buyer does. */
async function insist(now: Till, name: Name, limit: number, pause = 5000) {
  const tab = now.tabs[name], from = Date.now(), read: string[] = [];
  await tab.bringToFront();
  let presses = 0;
  while (Date.now() - from < limit) {
    if (await retry(tab).count()) await retry(tab).click({ timeout: 1000 }).catch(() => {});
    await until(1500, async () => await pay(tab).count() > 0 && await pay(tab).isEnabled());
    if (await pay(tab).count()) { presses++; await pay(tab).click({ timeout: 1000 }).catch(() => {}); }
    await until(pause, async () => (await words(tab)).includes(THANKS));
    const said = await sentence(now, name);
    if (said !== read.at(-1)?.replace(/^\d+ s: /, "")) read.push(`${Math.round((Date.now() - from) / 1000)} s: ${said}`);
    if (/All set|already have|Payment successful/.test(said)) break;
  }
  return `${presses} presses; read ${JSON.stringify(read)}`;
}
const note = (what: string, now: Till, more: string) => console.error(`T68 NOTE ${what} | ${more} | ${JSON.stringify(count(now))} | ${lists(now)}`);
/** The first tab stands at the bank's question. */
async function atTheBank(now: Till) {
  const gate = now.hold.confirm = new Gate();
  await now.tabs[FIRST].bringToFront();
  await pay(now.tabs[FIRST]).click();
  if (!await until(10_000, () => gate.came)) throw await setUp(now, "not at the bank");
  const intent = [...now.inner.intents.values()].at(-1)!;
  intent.status = "requires_action";
  return { gate, intent };
}
async function paidFirst(now: Till) {
  await now.tabs[FIRST].bringToFront();
  await pay(now.tabs[FIRST]).click();
  if (!await until(10_000, async () => (await words(now.tabs[FIRST])).includes(THANKS))) throw await setUp(now, "the first tab didn't buy");
}

describe("T68 notes", () => {
  it("a: the first tab stays at the bank's question", async () => {
    const { now } = await start(), { gate, intent } = await atTheBank(now);
    const how = await insist(now, OTHER, 180_000);
    await now.quiet(1500, 3000);
    const before = JSON.stringify(count(now));
    if (intent.status === "requires_action") intent.status = "requires_confirmation";
    gate.release();
    await wait(1000); await now.quiet();
    note("a", now, `${how}; before the first answers the bank ${before}; the first tab then reads "${await sentence(now, FIRST)}"`);
  }, 260_000);

  it.each([["just now", ""], ["an hour ago", "-1 hour"], ["a day ago", "-1 day"]])("b: an attempt left open %s, its tab closed", async (name, back) => {
    const { now } = await start();
    await atTheBank(now);
    await now.tabs[FIRST].close();
    if (back) (now.sqlite as unknown as { exec(sql: string): void }).exec(`UPDATE leadgen_dyn_pay_attempts SET updated_at = datetime('now', '${back}')`);
    const how = await insist(now, OTHER, 180_000);
    await now.quiet(1500, 3000);
    note("b " + name, now, how);
  }, 260_000);

  it.each([["capitals", (one: string) => one.toUpperCase()], ["a space behind", (one: string) => one + " "], ["the same", (one: string) => one]] as const)("c: the same person, %s", async (name, other) => {
    const { now } = await start({ blockLocal: true }, other);
    await paidFirst(now);
    const how = await insist(now, OTHER, 10_000);
    await now.quiet();
    note("c " + name, now, how);
  }, 120_000);

  it.each((["fails", "silent"] as const).flatMap(way => ([true, false] as const).map(paid => [way, paid] as const)))("d: the lookup %s, the first tab has paid: %s", async (way, paid) => {
    const { now } = await start({ blockLocal: true });
    const bank = paid ? (await paidFirst(now), undefined) : await atTheBank(now);
    now.trouble.with = (method, path) => method === "GET" && /^\/v1\/subscriptions\/sub_/.test(path) ? way : undefined;
    const tab = now.tabs[OTHER], from = Date.now(), had = await sentence(now, OTHER);
    await tab.bringToFront();
    await pay(tab).click();
    await until(60_000, async () => await retry(tab).count() > 0 || (await words(tab)).includes(THANKS));
    const first = `after ${Date.now() - from} ms reads "${await sentence(now, OTHER)}" (before "${had}"), Try again ${await retry(tab).count()}; ${JSON.stringify(count(now))}; met ${now.trouble.met.length}`;
    now.trouble.with = undefined;
    const how = await insist(now, OTHER, paid ? 10_000 : 6000);
    note(`d ${way}, paid ${paid}`, now, `${first}; the company answers again: ${how}`);
    bank?.gate.release();
  }, 200_000);

  it.each([["Stripe's answer never came", false, "charged"], ["the receipt never came", false, "receipt"], ["Stripe's answer never came, storage blocked", true, "charged"], ["the receipt never came, storage blocked", true, "receipt"]] as const)("e: closed right after the charge, %s", async (name, blockLocal, at) => {
    const now = till = await openTill({ identity: "email", payer: FIRST, blockLocal }), email = `buyer${++runs}@example.com`, gate = new Gate();
    if (at === "charged") now.hold.charged = gate; else now.hold.receipts = { [FIRST]: gate };
    await toCheckout(now, FIRST, email);
    await pay(now.tabs[FIRST]).click();
    if (!await until(10_000, () => gate.came)) throw await setUp(now, "no hold");
    await now.reopen(FIRST);
    gate.release();
    const before = count(now).purchases, tab = now.tabs[FIRST];
    await tab.goto(now.address);
    await until(6000, () => now.sales.length > 0);
    await now.quiet();
    const opened = (await words(tab)).slice(0, 200);
    let how = "";
    if (opened.includes(EMAIL)) { await toCheckout(now, FIRST, email); how = await insist(now, FIRST, 10_000); await now.quiet(); }
    const once = count(now).purchases;
    await tab.goto(now.address); await wait(2500); await now.quiet();
    note("e " + name, now, `events before ${before}; opened again it says "${opened}"; ${how}; events then ${once}, after one more opening ${count(now).purchases}`);
  }, 120_000);
});
