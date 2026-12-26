// Measured, not judged (throwaway): what the coordinator asked beside the page's rows.
import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser } from "./helpers/t07-checkout";
import { button, FAILED, LOWER, PAY, wait, walk, words, type Visit } from "./helpers/dyn-t65-shop";
afterAll(closeBrowser, 30_000);
const note = async (v: Visit, what: string, page = v.page) => console.error("NOTE " + what + " :: " + JSON.stringify({ says: (await v.said(page)).slice(0, 260), ...v.facts(), states: Object.values(v.states()) }));
const kept = async (v: Visit) => {
  await v.toPay(v.page); await v.press(v.page); await expect.poll(() => v.openings.length).toBe(1);
  await v.page.evaluate(() => { const w = globalThis as any; for (const name of ["pagehide", "pageshow"]) w.dispatchEvent(new w.PageTransitionEvent(name, { persisted: true })); });
};
/** The buyer has the first address in a second tab, and pays there (the stand-in takes any address it is given). */
const second = async (v: Visit) => { const tab = await v.page.context().newPage(); await tab.goto(v.issued[0]!.url.href).catch(() => null); v.charge(v.issued[0]!.url); return tab; };

describe("T65 notes", () => {
  for (const way of ["fresh", "kept"]) for (const first of ["old address first", "new address first"]) it(`a ${way}, ${first}`, () => walk({ stays: way === "kept" }, async v => {
    if (way === "kept") await kept(v); else { await v.toPay(v.page); await v.leave(); await v.back(); }
    v.line.paysAtOnce = false;
    await v.press(v.page); await v.quiet();
    await note(v, `a ${way}, ${first}: after the second press`);
    if (v.issued.length < 2) { const tab = await second(v); await note(v, `a ${way}, ${first}: only the first address could be paid`); await tab.close(); return; }
    if (way === "fresh") { const at = v.page.url(); await v.page.goForward({ waitUntil: "commit", timeout: 3000 }).catch(() => null); console.error("NOTE a forward from the new shop page goes somewhere: " + (v.page.url() !== at)); }
    const calls = v.asked.length;
    if (first === "old address first") { await second(v); await wait(4000); await note(v, `a ${way}, ${first}: the old one paid, the new shop page still open`); v.charge(v.issued[1]!.url); }
    else { v.charge(v.issued[1]!.url); await second(v); }
    await wait(4000);
    await note(v, `a ${way}, ${first}: both paid; our server asked again ${v.asked.length - calls} times`);
    if (way === "fresh") { await v.back(); await v.press(v.page).catch(() => null); await v.quiet(); await note(v, `a ${way}, ${first}: Back once more and Pay`); }
  }), 90_000);

  it("a forward before any second press", () => walk({}, async v => {
    await v.toPay(v.page); await v.leave(); await v.back();
    await v.page.goForward({ waitUntil: "commit" }).catch(() => null); await wait(1500);
    console.error("NOTE a forward straight after RETURN: first shop address again " + (v.page.url() === v.issued[0]!.url.href));
    await note(v, "a forward straight after RETURN");
  }), 90_000);

  it("b the reply lost, Pay again", () => walk({}, async v => {
    await v.toPay(v.page); await v.leave(); await v.back();
    v.line.cut = true; await v.press(v.page); await words(v.page, FAILED).waitFor(); await v.quiet(); v.line.cut = false;
    await note(v, "b after the lost reply");
    const again = async (what: string) => {
      const one = v.page.getByRole("button", { name: /^(Pay \$|Check again|Try again|Retry)/ }).filter({ visible: true }).first();
      if (!await one.count()) return note(v, `b ${what}: no button`);
      const name = await one.innerText(); await one.tap(); await v.quiet(); await note(v, `b ${what}: pressed "${name}"`);
    };
    await again("without a reload");
    await v.page.reload({ waitUntil: "domcontentloaded" }); await v.toPay(v.page, true); await v.ready(v.page); await note(v, "b after a reload");
    await again("at once"); await again("at once, second"); await again("at once, third");
    v.age(280); await again("280 s later"); await again("280 s later, second");
    v.age(40); await again("320 s later"); await again("320 s later, second");
  }), 90_000);

  for (const old of ["old receipt", "old named receipt"] as const) it(`c ${old}`, () => walk({ exit: true }, async v => {
    await v.toPay(v.page); await v.leave(); v.stand(old); await v.back(); await v.quiet(4000);
    await note(v, `c ${old}: the offer came up ${await v.stays(v.page)} times`);
    if (await button(v.page, "No thanks").count()) await button(v.page, "No thanks").tap();
    await v.press(v.page).catch(() => null); await v.quiet(); await note(v, `c ${old}: then Pay`);
  }), 90_000);
});
void LOWER; void PAY;
