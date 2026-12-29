// T85.2: the buyer comes back from the bank within minutes, in the bank's tab or in a fresh private window, while something else
// finishes the same purchase. END = Thanks by itself, never Pay or "nothing was charged", one charge, and T85.1's DONE by hour 144.
// A version without a finishing job can't show the job's side; there the same rows run with another returning browser in its place.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, type Club, done, hasBrowser, type Hold, MINUTE, openClub, THANKS, told, type Window } from "./helpers/dyn-t85-club";

const NOTHING = /nothing (was|has been|is|got) charged|(not|n.t)( been| yet)? charged|no (money|payment|charge) (was|has been) (taken|made)/i;
const RETRY = /^(try again|retry|check again|try once more)/i, PAY = /\b(pay|buy|subscribe|purchase)\b/i;
const WHERE = ["the bank's tab", "a private window"] as const, SECONDS = 1000;
type Where = (typeof WHERE)[number];
type Other = "the job" | "another returning browser";
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

let club: Club;
afterEach(async () => { const last = club as Club | undefined; club = undefined!; await last?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);

async function paid(width = 390) {
  club = await openClub({ width });
  const buyer = await club.toBank();
  await club.quiet();
  return { address: club.decide(buyer.payment), async window(where: Where) { if (where === "the bank's tab") return buyer; return club.open(); } };
}
const reaches = (hold: Hold, ms: number) => Promise.race([hold.arrived.then(() => true), wait(ms).then(() => false)]);
/** The other side goes first and stands at the card company's first schedule update. */
async function heldBy(other: Other, address: string) {
  const hold = club.side.holdFirstUpdate();
  if (other === "another returning browser") {
    const third = await club.open();
    await third.page.goto(address, { waitUntil: "commit" });
    if (!await reaches(hold, 20_000)) throw new Error("SET-UP: the other browser never asked for a schedule update | " + told(club).join(" | "));
    return { hold, ended: Promise.resolve() };
  }
  for (let minute = 0; minute < 30; minute++) {
    club.forward(MINUTE);
    const run = club.job();
    await Promise.race([hold.arrived, run]);
    if (hold.met) return { hold, ended: run };
  }
  throw new Error("NO JOB finishes the purchase: within 30 minutes after the payment none asked for the schedule's update | " + told(club).join(" | "));
}
interface Return { window: Window; from: number; name: string }
async function back(window: Window, address: string, name: string): Promise<Return> {
  const from = window.seen.length;
  await club.setClock(window);
  await window.page.goto(address, { waitUntil: "commit" });
  return { window, from, name };
}
const thanked = (one: Return) => one.window.page.getByText(THANKS, { exact: true }).first().isVisible().catch(() => false);
const seen = (one: Return) => one.window.seen.slice(one.from);
/** What may not be there while the purchase is still being finished. */
function whileHeld(one: Return): string[] {
  const all = seen(one), wrong: string[] = [];
  if (!all.at(-1)?.text) wrong.push(one.name + ": an empty page while it waits");
  if (all.some(row => row.text.includes(THANKS))) wrong.push(one.name + ": Thanks before the purchase was finished");
  const again = all.flatMap(row => row.buttons).find(row => RETRY.test(row));
  if (again) wrong.push(`${one.name}: "${again}" while it should wait`);
  return wrong;
}
async function ends(returns: Return[], wrong: string[]) {
  for (const one of returns) {
    const until = Date.now() + 30 * SECONDS;
    while (!await thanked(one) && Date.now() < until) await wait(100);
    if (!await thanked(one)) wrong.push(`${one.name}: no Thanks by itself; it says "${seen(one).at(-1)?.text.slice(0, 260)}"`);
  }
  await club.quiet();
  for (const one of returns) {
    if (!await thanked(one)) wrong.push(one.name + ": doesn't stay at Thanks");
    const nothing = seen(one).find(row => NOTHING.test(row.text)), pay = seen(one).flatMap(row => row.buttons).find(row => PAY.test(row));
    if (nothing) wrong.push(`${one.name}: said "${NOTHING.exec(nothing.text)![0]}"`);
    if (pay) wrong.push(`${one.name}: a button "${pay}"`);
  }
  // A browser's own copy belongs to the same subscription as the server's.
  const sub = club.side.cardCompany.subs.find(row => row.card)?.id ?? "none";
  for (const copy of club.windows.flatMap(row => row.copies).filter(row => row.name === "Purchase")) if (!JSON.stringify(copy).includes(sub)) wrong.push("a browser Purchase of another subscription: " + JSON.stringify(copy).slice(0, 200));
  for (const one of club.windows) await one.context.close();
  await club.runTo(144, { each: 30, step: 61 });
  expect([...wrong, ...done(club)], told(club).join("\n")).toEqual([]);
}

describe.skipIf(!hasBrowser)("T85.2 return recovery", () => {
  it("reveals the page after twelve seconds when the payment pack is blocked", async () => {
    const sale = await paid(), window = await sale.window("a private window");
    await window.page.route("**/lg/runtime/dyn/l10.*.js", route => route.abort());
    await back(window, sale.address, "pack blocked");
    const status = window.page.locator("#lg-bank-wait");
    await status.waitFor({ state: "visible" });
    await wait(10_000);
    expect(await status.isVisible()).toBe(true);
    await status.waitFor({ state: "detached", timeout: 4_000 });
    expect((await window.page.locator("#lg-funnel-root").innerText()).trim()).not.toBe("");
  }, 60_000);

  it.each(WHERE)("counts slow checks inside the minute in %s and shows Processing again on retry", async where => {
    const sale = await paid(), window = await sale.window(where);
    let first = 0, requests = 0;
    await window.page.route("**/lg/dyn/pay/stripe/finalize", async route => {
      first ||= Date.now();
      requests++;
      await wait(8000);
      await route.fulfill({ status: 409, json: { error: { code: "PURCHASE_IN_PROGRESS" } } }).catch(() => {});
    });
    await back(window, sale.address, where);
    const retry = window.page.getByRole("button", { name: RETRY }).first();
    await retry.waitFor({ timeout: 75_000 });
    expect(requests).toBeGreaterThan(2);
    expect(Date.now() - first).toBeGreaterThanOrEqual(58_000);
    expect(Date.now() - first).toBeLessThan(63_000);
    await retry.click();
    await window.page.getByText("Processing", { exact: true }).first().waitFor({ timeout: 3000 });
  }, 120_000);
});

describe.skipIf(!hasBrowser).each([390, 1280])("T85.2 private return at %i px", width => {
  it.each([3, 20])("shows Processing from first paint, then END by itself after a %i s hold, one charge", async seconds => {
    const sale = await paid(width), window = await sale.window("a private window");
    const { hold, ended } = await heldBy("the job", sale.address);
    const one = await back(window, sale.address, "a private window");
    await wait(seconds * SECONDS);
    const wrong = whileHeld(one);
    const frames = seen(one).filter(frame => frame.text || frame.buttons.length);
    if (frames[0]?.text !== "Processing") wrong.push(`first paint: "${frames[0]?.text}"`);
    if (frames.some(frame => !frame.text.includes("Processing") || /\bEmail\b/i.test(frame.text))) wrong.push("left Processing during the hold");
    hold.release(); await ended;
    await ends([one], wrong);
  }, 120_000);
});

describe.skipIf(!hasBrowser).each(["the job", "another returning browser"] as const)("T85.2 the buyer returns; the other side is %s", other => {
  it.each(WHERE)("row 1: the other side first, then the return in %s: it waits without Try again, then END", async where => {
    const sale = await paid(), window = await sale.window(where), { hold, ended } = await heldBy(other, sale.address);
    const one = await back(window, sale.address, where);
    await wait(3 * SECONDS);
    const wrong = whileHeld(one);
    hold.release(); await ended;
    await ends([one], wrong);
  }, 120_000);

  it.each(WHERE)("row 2: the return in %s first, then the other side: END", async where => {
    const sale = await paid();
    club.forward(5 * MINUTE);
    const window = await sale.window(where), hold = club.side.holdFirstUpdate(), one = await back(window, sale.address, where);
    if (!await reaches(hold, 20_000)) throw new Error("SET-UP: the return never asked for a schedule update | " + told(club).join(" | "));
    const second = other === "the job" ? club.job() : back(await club.open(), sale.address, "the other browser").then(() => {});
    await wait(3 * SECONDS);
    hold.release(); await second;
    await ends([one], []);
  }, 120_000);

  it.each(WHERE)("row 3: a reload in %s while the other side is held: it waits without Try again, then END", async where => {
    const sale = await paid(), window = await sale.window(where), { hold, ended } = await heldBy(other, sale.address);
    const one = await back(window, sale.address, where);
    for (let i = 0; i < 100 && !seen(one).at(-1)?.text; i++) await wait(100);
    await wait(500);
    await window.page.reload({ waitUntil: "commit" });
    await wait(15 * SECONDS);
    expect(window.asked.filter(row => row.path.endsWith("/stripe/finalize")).length).toBeGreaterThan(3);
    const wrong = whileHeld(one);
    hold.release(); await ended;
    await ends([one], wrong);
  }, 120_000);

  it.each(WHERE)("row 4: the return in %s when the receipt is stored already: END", async where => {
    const sale = await paid(), window = await sale.window(where);
    if (other === "the job") {
      for (let minute = 0; minute < 30 && done(club).length; minute++) { club.forward(MINUTE); await club.job(); }
      if (done(club).length) throw new Error("NO JOB stored a receipt within 30 minutes after the payment | " + done(club).join(" | "));
    } else {
      const third = await back(await club.open(), sale.address, "the other browser");
      await third.window.page.getByText(THANKS, { exact: true }).first().waitFor();
      await club.quiet();
      expect(club.counts().receipts, "SET-UP: a stored receipt").toHaveLength(1);
    }
    await ends([await back(window, sale.address, where)], []);
  }, 120_000);

  it.each([["the bank's tab first", WHERE], ["the private window first", [...WHERE].reverse()]] as const)("row 6: both windows return while the other side is held, %s: END in both, one charge", async (_, order) => {
    const sale = await paid(), windows: Window[] = [];
    for (const where of order) windows.push(await sale.window(where));
    const { hold, ended } = await heldBy(other, sale.address), returns: Return[] = [];
    for (const [i, where] of order.entries()) returns.push(await back(windows[i]!, sale.address, where));
    await wait(3 * SECONDS);
    hold.release(); await ended;
    await ends(returns, []);
  }, 120_000);

  it("row 6, reversed the other way: a window is held first, then come the other side and the second window: END in both, one charge", async () => {
    const sale = await paid();
    club.forward(5 * MINUTE);
    const windows = [await sale.window(WHERE[0]), await sale.window(WHERE[1])] as const, hold = club.side.holdFirstUpdate(), first = await back(windows[0], sale.address, WHERE[0]);
    if (!await reaches(hold, 20_000)) throw new Error("SET-UP: the return never asked for a schedule update | " + told(club).join(" | "));
    const second = other === "the job" ? club.job() : back(await club.open(), sale.address, "the other browser").then(() => {});
    const last = await back(windows[1], sale.address, WHERE[1]);
    await wait(3 * SECONDS);
    hold.release(); await second;
    await ends([first, last], []);
  }, 120_000);
});

describe.skipIf(!hasBrowser)("T85.2 at Thanks", () => {
  it.each(WHERE)("row 5: the funnel's Back at Thanks, after the return in %s: still Thanks", async where => {
    const sale = await paid(), one = await back(await sale.window(where), sale.address, where), wrong: string[] = [];
    await one.window.page.getByText(THANKS, { exact: true }).first().waitFor();
    await club.quiet();
    const button = one.window.page.locator("[data-lg-back]:visible").first();
    if (await button.isVisible()) await button.tap(); else wrong.push("no Back to press at Thanks");
    await wait(1.5 * SECONDS);
    await ends([one], wrong);
  }, 120_000);
});
