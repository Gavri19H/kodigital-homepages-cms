// T102.2: an operator drags 1-Week above 4-Week, and canvas, Preview, Play and the visitor's page show it. From the page
// tasks/T102-tester.md alone: the real editor and visitor page over one store, in Chromium at 390 and 1280. Nobody pays.
import type { Frame } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser, picture, startShop, WIDTHS, type Obj, type Operator, type Shop } from "./helpers/dyn-t74-shop";
import { cardsIn, drawn, inside, makePay, whenPriced, type Drawn } from "./helpers/dyn-t102-plans";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const see = (value: unknown) => JSON.stringify(value);
const ticked = (...weeks: number[]) => weeks.map(one => ({ plan: `${one}-Week`, shown: true }));
const LISTED = [4, 1, 12], DRAGGED = [1, 4, 12];

describe.skipIf(!hasBrowser).each(WIDTHS)("T102.2 Move 1-Week above 4-Week, at %i", width => {
  let shop: Shop, op: Operator, made: Awaited<ReturnType<typeof makePay>>;
  beforeAll(async () => {
    shop = await startShop(); made = await makePay(shop, width);
    op = await shop.editor(width, { regular: true, runtime: true });
    // A preview's reply can be kept from the page for two seconds (`__late`); `__came` is the order in which the replies reached it.
    await op.page.addInitScript(() => {
      if (globalThis.top !== globalThis) return;
      const real = globalThis.fetch; globalThis.__late = ""; globalThis.__came = [];
      globalThis.fetch = async (...ask: Obj[]) => {
        const late = globalThis.__late, reply = await real(...ask);
        if (!/\/sections\/preview$/.test(String(ask[0]?.url ?? ask[0]).split("?")[0]!) || typeof ask[1]?.body !== "string") return reply;
        const body = JSON.parse(ask[1].body);
        if (!body.studio_play) return reply;
        if (body.viewport === late) await new Promise(done => setTimeout(done, 2000));
        globalThis.__came.push(body.viewport);
        return reply;
      };
    });
  }, 180_000);
  afterAll(async () => { await op?.page.context().close(); await shop?.close(); await closeBrowser(); }, 60_000);

  const side = width < 1000 ? "mobile" : "desktop";
  /** Phone at 390, Desktop at 1280, in the canvas and in Play. */
  const size = async () => { await op.page.locator(`[data-canvas-switch="${side}"]:visible`).first().click(); await op.page.waitForTimeout(500); };
  const canvas = async () => { await size(); return whenPriced(op.page, async () => cardsIn(await inside(op.page.locator("#lg-studio-canvas-frame")))); };
  const reopen = async () => { await op.open(made.pay.ref, made.quote.ref); await op.layer(/Checkout/); await op.tab("Content"); await op.unfold(/^\s*After\s*$/); };
  const order = (name: string) => op.control("Order").getByRole("button", { name, exact: true });
  const rowOf = (plan: string) => op.control("Plans shown").locator("tbody tr").filter({ has: op.page.getByRole("button", { name: plan, exact: true }) });
  /** Plans shown from top to bottom: each plan with its tick. */
  const plansShown = (): Promise<{ plan: string; shown: boolean }[]> => op.control("Plans shown").locator("tbody tr").evaluateAll((rows: Obj[]) => rows.filter(row => row.checkVisibility())
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(row => ({ plan: String(row.cells[1].innerText).trim(), shown: row.querySelector("input[type=checkbox]").checked })));
  const phone = async () => cardsIn(await inside(op.page.locator('[data-overlay-page="phone"] iframe'))), desktop = async () => cardsIn(await inside(op.page.locator('[data-overlay-page="desktop"] iframe')));

  /** Opens Preview, Both; `late` = the reply that comes two seconds later. Every full set of cards seen on the way is kept in `ever`. */
  async function preview(name: string, late: "" | "mobile" | "desktop" = "") {
    const p = op.page, ever = new Set<string>();
    await p.evaluate((one: string) => { globalThis.__late = one; globalThis.__came = []; }, late);
    await p.locator("[data-preview-show]:visible").first().click();
    await p.getByRole("button", { name: "Both", exact: true }).filter({ visible: true }).first().click();
    const came = (): Promise<string[]> => p.evaluate(() => globalThis.__came);
    for (const end = Date.now() + 20_000; Date.now() < end && new Set(await came()).size < 2; await p.waitForTimeout(100))
      for (const read of [phone, desktop]) { const now = await read().catch(() => null); if (now && now.cards.length >= 3) ever.add(see(now.cards.map(one => one.split(" ")[0]))); }
    const both = { phone: await whenPriced(p, phone), desktop: await whenPriced(p, desktop) }, replies = await came();
    await picture(p, name);
    await p.locator("[data-overlay-close]:visible").first().click(); await p.locator('[data-overlay-page="phone"]').waitFor({ state: "hidden" });
    await p.evaluate(() => { globalThis.__late = ""; });
    return { both, replies, ever: [...ever] };
  }
  const both = (weeks: number[]) => ({ phone: drawn(...weeks), desktop: drawn(...weeks) });
  const storedList = () => shop.stored(made.pay).find(one => one.type === "Checkout")!.props.products as string[] | undefined;
  const keys = (weeks: number[]) => weeks.map(one => made.keyOf(`${one}-Week`));

  it("row 1: Preview, Both: each shows 4, 1, 12", async () => {
    await reopen(); expect(await plansShown(), "SET-UP: all ticked").toEqual(ticked(...LISTED));
    const now = await canvas(); await picture(op.page, "2-canvas-before"); expect(now, "SET-UP: the canvas before " + see(now)).toEqual(drawn(...LISTED));
    const seen = await preview("2-preview-before");
    expect(seen.both, see(seen)).toEqual(both(LISTED));
  }, 120_000);

  it("row 2: Drag to reorder pressed twice: Plans shown still lists 4, 1, 12", async () => {
    await reopen();
    await order("Drag to reorder").click(); await op.page.waitForTimeout(300); await order("Drag to reorder").click(); await op.page.waitForTimeout(500);
    expect(await plansShown()).toEqual(ticked(...LISTED));
  }, 60_000);

  it("row 3: 1-Week dragged onto 4-Week: Plans shown lists 1, 4, 12, all ticked", async () => {
    const p = op.page, from = rowOf("1-Week"), onto = rowOf("4-Week");
    await onto.scrollIntoViewIfNeeded(); await from.scrollIntoViewIfNeeded();
    // A person grabs the row by the plan's name and lets go on the other plan's name.
    const a = (await from.getByRole("button", { name: "1-Week", exact: true }).boundingBox())!, b = (await onto.getByRole("button", { name: "4-Week", exact: true }).boundingBox())!;
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await p.mouse.down();
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2 - 12, { steps: 4 }); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
    await p.waitForTimeout(150); await p.mouse.up(); await p.waitForTimeout(600);
    await picture(p, "2-dragged");
    expect(await plansShown(), see({ a, b, row: await from.evaluate((one: Obj) => one.outerHTML.slice(0, 200)) })).toEqual(ticked(...DRAGGED));
  }, 60_000);

  it("row 4: Pay saved: reopened, Plans shown lists 1, 4, 12", async () => {
    expect(await op.save(), "the save's answer").toBe(200);
    await reopen();
    expect(await plansShown()).toEqual(ticked(...DRAGGED)); expect(storedList(), "the store").toEqual(keys(DRAGGED));
  }, 60_000);

  it("row 5: Pay reloaded: the canvas shows 1, 4, 12", async () => {
    await op.page.reload(); await op.settle();
    const seen = await canvas(); await picture(op.page, "2-canvas-after");
    expect(seen, see(seen)).toEqual(drawn(...DRAGGED));
  }, 60_000);

  it.each([["the phone's", "mobile"], ["the desktop's", "desktop"]] as const)("row 6: Preview, Both, with %s reply two seconds late: both show 1, 4, 12", async (_, late) => {
    await op.open(made.pay.ref, made.quote.ref); await size();
    const seen = await preview("2-preview-late-" + late, late);
    expect(seen.replies.at(-1), "SET-UP: the late one came last " + see(seen)).toBe(late); expect(new Set(seen.replies).size, "SET-UP: both came").toBe(2);
    expect(seen.both, see(seen)).toEqual(both(DRAGGED));
    expect(seen.ever.filter(one => one !== see(DRAGGED.map(n => n + "-Week"))), "another order on the way").toEqual([]);
  }, 90_000);

  it("row 7: Section › Timing › Open full timing › Play: 1, 4, 12, and the canvas after ‹ Sections too", async () => {
    const p = op.page;
    await op.open(made.pay.ref, made.quote.ref); await op.layer(/^\s*Section/); await op.tab("Timing");
    await p.getByRole("button", { name: /^\s*Open full timing/ }).filter({ visible: true }).first().click();
    await p.locator("[data-timing-play]:visible").waitFor(); await size();
    await p.locator("[data-timing-play]:visible").click();
    /** The cards of the one document that a person sees: every frame around it is visible too. */
    const playing = async (): Promise<Drawn> => {
      const found: Drawn[] = [];
      for (const frame of p.frames() as Frame[]) {
        let seen = frame !== p.mainFrame();
        for (let one: Frame | null = frame; seen && one && one !== p.mainFrame(); one = one.parentFrame()) seen = await (await one.frameElement()).isVisible();
        const now = seen ? await cardsIn(frame) : { cards: [], picked: [] };
        if (now.cards.length) found.push(now);
      }
      return found.length === 1 ? found[0]! : { cards: found.flatMap(one => one.cards), picked: found.flatMap(one => one.picked) };
    };
    const played = await whenPriced(p, playing), title = await op.words(); await picture(p, "2-play");
    expect(played, see(played)).toEqual(drawn(...DRAGGED)); expect(title, "SET-UP: it plays").toMatch(/Playing/);
    await p.getByText(/‹\s*Sections/).filter({ visible: true }).first().click();
    await p.locator("[data-timing-play]").waitFor({ state: "hidden" }); await op.settle();
    const after = await canvas(); await picture(p, "2-after-sections"); expect(after, see(after)).toEqual(drawn(...DRAGGED));
  }, 90_000);

  it("row 8: live, Continue on Email: the visitor sees 1, 4, 12", async () => {
    shop.live(made.quote);
    const visit = await shop.visitor(made.quote, width);
    try {
      await visit.typeInto("q_email", visit.email); await visit.press("Continue");
      const seen = await whenPriced(visit.page, () => cardsIn(visit.page)); await picture(visit.page, "2-visitor-after");
      expect(seen, see([seen, shop.errors])).toEqual(drawn(...DRAGGED));
    } finally { await visit.close(); }
  }, 60_000);

  it("row 9: live, reopened, Order › As listed above: Plans shown returns to 4, 1, 12", async () => {
    await reopen(); expect(await plansShown(), "SET-UP: dragged so far").toEqual(ticked(...DRAGGED));
    await order("As listed above").click(); await op.page.waitForTimeout(500); await picture(op.page, "2-as-listed");
    expect(await plansShown()).toEqual(ticked(...LISTED));
  }, 60_000);

  it("row 10: Pay saved after that: the reloaded canvas shows 4, 1, 12", async () => {
    expect(await op.save(), "the save's answer").toBe(200);
    await op.page.reload(); await op.settle();
    const seen = await canvas();
    expect(seen, see(seen)).toEqual(drawn(...LISTED)); expect(storedList() ?? keys(LISTED), "the store: no list is the offer's own order").toEqual(keys(LISTED));
  }, 60_000);
});
