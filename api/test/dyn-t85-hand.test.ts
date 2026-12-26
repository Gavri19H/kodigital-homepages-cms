import { mkdirSync } from "node:fs";
import { afterAll, it } from "vitest";
import { closeBrowser, MINUTE, openClub, THANKS, type Window } from "./helpers/dyn-t85-club";
const dir = process.env.HAND_PICTURES ?? "/tmp/hand-pictures", wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
afterAll(closeBrowser);
it.each([390, 1280])("pictures at %i", async width => {
  mkdirSync(dir, { recursive: true });
  const shot = (one: Window, name: string) => one.page.screenshot({ path: `${dir}/${width}-${name}.png` });
  let club = await openClub({ width });
  try {
    const buyer = await club.toBank(); await club.quiet();
    const address = club.decide(buyer.payment), fresh = await club.open(), hold = club.side.holdFirstUpdate();
    let run = Promise.resolve();
    for (let i = 0; i < 30 && !hold.met; i++) { club.forward(MINUTE); run = club.job(); await Promise.race([run, hold.arrived]); }
    for (const one of [buyer, fresh]) await one.page.goto(address, { waitUntil: "commit" });
    await wait(2500);
    await shot(buyer, "1-waiting-bank-tab"); await shot(fresh, "2-waiting-private");
    hold.release(); await run;
    for (const one of [buyer, fresh]) await one.page.getByText(THANKS, { exact: true }).first().waitFor();
    await wait(600);
    await shot(buyer, "3-thanks-bank-tab"); await shot(fresh, "4-thanks-private");
  } finally { await club.close(); }
  club = await openClub({ width });
  try {
    const buyer = await club.toBank(); await club.quiet();
    const address = club.decide(buyer.payment, false), fresh = await club.open();
    for (const one of [buyer, fresh]) { await one.page.goto(address, { waitUntil: "commit" }); await wait(4000); }
    await shot(buyer, "5-refused-bank-tab"); await shot(fresh, "6-refused-private");
    process.stdout.write(`REFUSED ${width} tab: ${buyer.seen.at(-1)?.text}\nREFUSED ${width} private: ${fresh.seen.at(-1)?.text}\n`);
  } finally { await club.close(); }
}, 120_000);
