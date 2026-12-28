// T312, the design: pictures of the six screens, the rules on what this task draws, each rule broken once per width.
import { afterEach, describe, it, vi } from "vitest";
import { run } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inWorld, T, WIDTHS, type Here, type World } from "./helpers/dyn-t253";
import { shot } from "./helpers/dyn-t258-new-offer";
import { typeIn } from "./helpers/dyn-t276";
import { AUCTION, auction, before, BETWEEN, CHANGED, FAULTS, fill, HALF, HINT_FAULTS, hint, LOGO, logo, LONG_FAULTS, longLine, loseVersions, measure, numbers, offer, openReading, others, overtaken, pictures, plants, press, pressAgain, PRICE, price, READING, sideways, tell, tellOthers, topSave, VALUE, value, type Before, type Fault, type State } from "./helpers/dyn-t312d";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
type Case = Parameters<Parameters<typeof run>[1]>[0];
/** Brings the page to the moment before the press. */
type Way = (w: World, h: Here, width: number, c: Case) => Promise<State>;

const card: Way = async (w, h, width) => { await offer(w, h); const box = await price(h.p); await fill(h.p, box, ""); return { p: h.p, screen: "lead-offer-card", width, said: PRICE, at: topSave(h.p), box, name: "Fixed price (bid)" }; };
const visitor: Way = async (w, h, width, c) => {
  await offer(w, h); const box = await logo(h.p), s: State = { p: h.p, screen: "lead-offer-card-visitor", width, said: LOGO, at: topSave(h.p), box, name: "Logo", hint: true };
  await box.evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" })); await shot(h.p, "lead-offer-card-visitor-hint"); c.is("the hint in the empty box", await hint(s), []);
  await fill(h.p, box, "abc"); return s;
};
const facebook: Way = async (w, h, width) => { await offer(w, h, "Purchase"); const box = await value(h.p); await fill(h.p, box, ""); return { p: h.p, screen: "lead-offer-partner-facebook", width, said: VALUE, at: topSave(h.p), box, name: "Fixed value" }; };
const sends: Way = async (_w, h, width) => { await h.type("Here"); await loseVersions(h.p); return { p: h.p, screen: "lead-offer-sends", width, said: HALF, at: topSave(h.p) }; };
const reply: Way = async (w, h, width) => { await openReading(w, h); await typeIn(h.p, "headline", "Fast and easy"); await loseVersions(h.p); return { p: h.p, screen: "lead-offer-reply", width, said: READING, at: h.p.locator("#lg-parse-save").filter({ visible: true }).first() }; };

async function screen(c: Case, w: World, h: Here, width: number, way: Way) {
  const s = await way(w, h, width, c), what = `${s.screen} ${width}`, old = await others(s.p), was = await before(s);
  for (const r of was.red) tell(`OLD ${what} | red words before the press: ${r}`);
  const came = await press(s); await pictures(s); await numbers(s);
  c.ok(`${what}: 9 seconds after the press the line doesn't stand where it belongs`, came); c.is(`${what}: the rules`, await measure(s, was), []);
  tellOthers(what, old, await others(s.p));
}
/** A world of its own: no picture is taken after a fault was planted. */
async function broken(c: Case, w: World, h: Here, width: number, way: Way, faults: Fault[]) {
  const s = await way(w, h, width, c), was: Before = await before(s); if (!await press(s)) throw new Error(`SET-UP: ${s.screen} ${width}: the lines don't stand there, no fault can be planted`);
  c.is(`${s.screen} ${width}: planted faults`, await plants(s, was, faults), []);
}

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const design = (name: string, body: (c: Case, w: World, h: Here) => Promise<void>, ms = T) => it(`T312 design ${name} ${width}`, () => run(`T312 design ${name} ${width}`, c => inWorld(width, (w, h) => body(c, w, h))), ms);

  design("lead-offer-card", (c, w, h) => screen(c, w, h, width, card));
  design("lead-offer-card-visitor", (c, w, h) => screen(c, w, h, width, visitor));
  design("lead-offer-partner-facebook", (c, w, h) => screen(c, w, h, width, facebook));
  design("lead-offer-sends", (c, w, h) => screen(c, w, h, width, sends));
  design("lead-offer-reply", (c, w, h) => screen(c, w, h, width, reply));
  // Unchanged by the build: the picture and its marks, no rule turns red.
  design("auction", async (c, w, h) => {
    await auction(w, h); const p = h.p, said = p.getByText(AUCTION).filter({ visible: true }).first(); await topSave(p).click();
    c.ok("set-up: the refusal stands on the auction's page", await said.waitFor({ timeout: 9000 }).then(() => true, () => false)); await shot(p, "auction");
    tell(`NUMBERS auction ${width} | ${JSON.stringify({ line: await said.boundingBox(), save: await topSave(p).boundingBox(), says: await said.innerText() })}`); for (const s of await others(p)) tell(`OLD auction ${width} | ${s}`);
  });

  // Between the two widths, once: what the other window or the lost answer says is long, and the bar is narrow.
  if (width === 1280) for (const [name, said, start] of [["half", HALF, (_w: World, h: Here) => loseVersions(h.p)], ["changed", CHANGED, (w: World, h: Here) => overtaken(w, h.p)]] as const)
    design(`the long line '${name}' at ${BETWEEN.join(", ")},`, async (c, w, h) => {
      const p = h.p, was = new Map<number, number>(), to = async (wide: number) => { await p.setViewportSize({ width: wide, height: 900 }); await p.waitForTimeout(400); };
      await h.type("Here"); for (const wide of BETWEEN) { await to(wide); was.set(wide, await sideways(p)); if (was.get(wide)! > 1) tell(`OLD long line ${wide} | the page scrolls sideways by ${was.get(wide)} px before any press`); }
      await start(w, h); let last: State | null = null;
      for (const wide of BETWEEN) {
        await to(wide); const s: State = { p, screen: `lead-offer-long-${name}`, width: wide, said, at: topSave(p) }, stands = await pressAgain(s);
        await shot(p, s.screen); if (stands) { await numbers(s); last = s; }
        c.is(`'${said}' at ${wide}`, stands ? await longLine(s, was.get(wide)!) : ["Layout | after the press the line doesn't stand at Save"], []);
      }
      if (last) c.is(`${last.screen}: planted faults`, await plants(last, null, LONG_FAULTS, () => longLine(last!, was.get(last!.width)!)), []);
    }, 2 * T);

  design("lead-offer-card, planted faults,", (c, w, h) => broken(c, w, h, width, card, FAULTS), 2 * T);
  design("lead-offer-card-visitor, planted faults,", (c, w, h) => broken(c, w, h, width, visitor, HINT_FAULTS), 2 * T);
});
