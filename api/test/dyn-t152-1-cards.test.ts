// T152.1: the plans of a checkout on the canvas of the Section editor, against the page of a visitor. Each trial has a quote and a
// funnel Club of its own; Pay is read as a visitor first, then on the canvas (Phone and Desktop) and in Full timing before Play.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser } from "./helpers/dyn-t74-shop";
import { noteBreak } from "./helpers/cms-design";
import { against, asCards, asList, canvas, edit, everyPlan, FOUR, nameTags, ONE, place, plant, poll, read, settled, shoot, still, tabStops, there, timingTab, toPlans, TRIALS, TWELVE, visible, visit, type Drawing, type Page, type Place, type Plan, type Trial } from "./helpers/dyn-t152-page";

const DEVICES = [["Phone", 390], ["Desktop", 1280]] as const;
const right = (what: string, says: string[], seen: unknown) => { if (says.length) throw new Error(`${what} — ${JSON.stringify(says)} | seen ${JSON.stringify(seen)}`); };
type Fault = [what: string, plan: Plan, on: Parameters<typeof plant>[2], css: Record<string, string>, red: RegExp];
const BOTH: Fault[] = [["1-Week in the outline of the picked one", ONE, "card", { "border-color": "rgb(232, 93, 38)" }, /is outlined/], ["12-Week's price gone", TWELVE, "price", { display: "none" }, /not on the page/],
  ["1-Week gone", ONE, "card", { display: "none" }, /not on the page/]];
const FAULTS: Record<1 | 2, Fault[]> = {
  1: [...BOTH, ["4-Week under 1-Week", FOUR, "card", { transform: "translateY(60px)" }, /side by side/], ["4-Week narrower", FOUR, "card", { width: "100px" }, /wide/], ["12-Week not below the first", TWELVE, "card", { transform: "translateX(60px)" }, /below the first/],
    ["a name at the left", ONE, "name", { position: "relative", left: "-20px" }, /centred/], ["a name under its price", ONE, "name", { position: "relative", top: "40px" }, /above the price/], ["a thin price", TWELVE, "price", { "font-weight": "400" }, /bold/]],
  2: [...BOTH, ["a row half as wide", TWELVE, "card", { width: "50%" }, /full rows/], ["a price in the middle", ONE, "price", { position: "relative", left: "-60px" }, /stand right/], ["a name far from its circle", TWELVE, "name", { position: "relative", left: "40px" }, /circle/],
    ["1-Week's circle filled", ONE, "circle", { background: "rgb(232, 93, 38)" }, /filled/], ["4-Week's circle gone", FOUR, "circle", { display: "none" }, /0 circles/]],
};
const COMPARED: Fault[] = [["12-Week 6 px lower", TWELVE, "card", { transform: "translateY(6px)" }, /stands at/], ["square corners", ONE, "card", { "border-radius": "0" }, /corners/], ["another outline", FOUR, "card", { "box-shadow": "none", "border-color": "rgb(0, 0, 0)" }, /outline/], ["a smaller price", ONE, "price", { "font-size": "12px" }, /price/]];

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  afterAll(closeBrowser);
  const own = width === 390 ? "Phone" : "Desktop";
  for (const [index, [name, trial]] of (Object.entries(TRIALS) as [string, Trial][]).entries()) {
    const row = index < 2 ? 1 : 2, then = row === 1 ? asCards : asList;
    describe(name, () => {
      const seen: Record<string, Drawing> = {}, notes: string[] = [], tags: Record<string, unknown> = {}; let at: Place | undefined, page: Page | undefined, stops: string[] = [], failed: unknown;
      const got = (key: string) => { if (!seen[key]) throw new Error(`SET-UP: ${key} was never read: ${String(failed).slice(0, 1500)}`); return seen[key]!; };
      beforeAll(async () => {
        try {
          at = await place(trial);
          for (const [device, wide] of DEVICES) {
            const v = await visit(at, wide); seen[`visitor ${device}`] = v.drawn;
            if (device === own) for (const [kind, faults] of [["Then", FAULTS[row]], ["as the visitor sees it", COMPARED]] as const) for (const [what, plan, on, css, red] of faults) {
              const judged = (d: Drawing) => kind === "Then" ? then(d) : against(d, v.drawn), was = judged(await read(v.page, at.plans)); let says: string | undefined;
              for (let n = 0; n < 3 && !says; n++) { await plant(v.page, plan.name, on, css); await still(v.page); says = judged(await read(v.page, at.plans)).find(t => red.test(t) && !was.includes(t)); await plant(v.page, plan.name, on, null).catch(() => {}); if (/gone/.test(what)) break; }
              if (says) noteBreak(`T152.1 row ${row}, ${kind}`, `${name}, ${width}: ${what}`, says); else notes.push(`${kind}: the check didn't notice ${what}`);
              // A plan that was away is read again, so that the next fault finds its elements.
              await settled(v.page, v.page, at.plans);
            }
            await v.close();
          }
          page = await edit(at, width);
          for (const [device] of DEVICES) { const { frame } = await canvas(page, device); seen[`canvas ${device}`] = await settled(page, frame, at.plans); }
          const { frame, box } = await canvas(page, own); await settled(page, frame, at.plans); await toPlans(page, box, frame); await shoot(page, `row-${row}-${index + 1}`);
          stops = await tabStops(frame);
          const notice = async (what: string, put: string, look: () => Promise<string[]>) => { // put in up to three times: the canvas may draw itself anew
            const was = await look(); let red: string | undefined;
            for (let n = 0; n < 3 && !red; n++) { await settled(page!, frame, at!.plans); await frame.evaluate(put); red = (await look()).find(t => !was.includes(t)); }
            if (red) noteBreak(`T152.1 beside row ${row}`, `${name}, ${width}: ${what}`, red); else notes.push(`the check didn't notice ${what}`);
          };
          await notice("a plan the Tab key stops at", `__t152["1-Week"].card.setAttribute("tabindex", "0")`, () => tabStops(frame));
          await notice("a name over a price", `(r => document.body.insertAdjacentHTML("beforeend", '<div data-t152-tag style="position:fixed!important;left:' + r.left + 'px!important;top:' + r.top + 'px!important;width:50px!important;height:14px!important">Over</div>'))(__t152["4-Week"].price.getBoundingClientRect())`, async () => (await nameTags(frame)).filter(t => t.covers.length).map(t => `${t.name} covers ${t.covers.join(", ")}`));
          await frame.evaluate(`document.querySelectorAll("[data-t152-tag]").forEach(e => e.remove()); document.querySelectorAll("[tabindex='0']").forEach(e => Object.values(__t152).some(h => h.card === e) && e.removeAttribute("tabindex"))`);
          if (index % 2 === 0) for (const [device] of DEVICES) { // the Checkout picked by a click on it, on both drawings
            const { frame, box } = await canvas(page, device); await toPlans(page, box, frame);
            const price = frame.getByText(TWELVE.name, { exact: true }).filter({ visible: true }).first(); await there("12-Week on the canvas", price);
            for (let n = 0; n < 3 && !await page.evaluate(`!![...document.querySelectorAll("[data-outline-row=part][aria-pressed=true]")].find(e => /Checkout/.test(e.textContent))`); n++) { await price.click(); await page.waitForTimeout(600); }
            await page.mouse.move(1, 1); await still(frame);
            tags[device] = [await page.evaluate(`[...document.querySelectorAll("[data-outline-row][aria-pressed=true]")].map(e => e.textContent.replace(/\\s+/g, " ").trim())`), await poll(page, () => nameTags(frame), l => l.length > 0, 3000)];
            await shoot(page, `picked-${row}-${device.toLowerCase()}`);
          }
          await page.context().close(); page = await edit(at, width); // the Section alone is picked again
          await (await timingTab(page)).click(); await there("Play in the timing window", visible(page, "button").filter({ hasText: /^\s*▶\s*Play\s*$/ }));
          for (const [device] of DEVICES) { const { frame } = await canvas(page, device); seen[`timing ${device}`] = await settled(page, frame, at.plans); }
        } catch (error) { failed = error; if (page) await shoot(page, `x-stopped-${index + 1}`).catch(() => {}); }
        finally { await page?.context().close().catch(() => {}); }
      }, 240_000);
      afterAll(async () => { await at?.shop.close(); });

      it(`T152.1 row ${row}, ${name}: the visitor's page itself`, () => { for (const [device] of DEVICES) right(`visitor ${device}`, then(got(`visitor ${device}`)), got(`visitor ${device}`)); });
      it(`T152.1 row ${row}, ${name}: the canvas`, () => { for (const [device] of DEVICES) right(`canvas ${device}`, then(got(`canvas ${device}`)), got(`canvas ${device}`)); });
      it(`T152.1 row ${row}, ${name}: the canvas against the visitor's page`, () => { for (const [device] of DEVICES) right(`canvas ${device}`, against(got(`canvas ${device}`), got(`visitor ${device}`)), got(`canvas ${device}`)); });
      it(`T152.1 row ${row}, ${name}: Full timing before Play`, () => { for (const [device] of DEVICES) right(`timing ${device}`, [...then(got(`timing ${device}`)), ...against(got(`timing ${device}`), got(`visitor ${device}`))], got(`timing ${device}`)); });
      it(`T152.1 row ${row}, ${name}: every planted fault is noticed`, () => { got(`visitor ${own}`); expect(notes).toEqual([]); });
      it(`T152.1 beside row ${row}, ${name}: no tab stop on the canvas's plans`, () => { got(`canvas ${own}`); expect(stops).toEqual([]); });
      if (index % 2 === 0) it(`T152.1 beside row ${row}, ${name}: the picked Checkout's name covers nothing`, () => {
        got("canvas Desktop");
        for (const [device] of DEVICES) {
          const [picked, names] = (tags[device] ?? [[], []]) as [string[], { name: string; covers: string[] }[]];
          if (!picked.some(t => /^\S*\s*Checkout/.test(t)) || !names.length || names.some(t => t.covers.length)) throw new Error(`${device}: picked ${JSON.stringify(picked)}, names on the canvas ${JSON.stringify(names)} | ${String(failed ?? "").slice(0, 600)}`);
        }
      });
    });
  }
  // Beside the rows: the same drawing with five plans, a long name and one with signs, and with one plan alone.
  const odd: [string, Plan[], string][] = [["five plans, a long name, signs in a name", [ONE, FOUR, TWELVE, { name: "The whole year with everything in it", weeks: 12, cents: 129999, ref: "price_year" }, { name: 'Two "&" <b>more</b>', weeks: 1, cents: 1999, ref: "price_two" }], FOUR.name], ["one plan alone", [TWELVE], TWELVE.name]];
  for (const [what, plans, picked] of odd) for (const look of ["cards", "list"] as const) it(`T152.1 beside the rows, ${look}: ${what}`, async () => {
    const at = await place({ look, plans, picked });
    try {
      const v = await visit(at, width); await v.close();
      const p = await edit(at, width), { frame, box } = await canvas(p, own), drawn = await settled(p, frame, plans);
      await toPlans(p, box, frame); await shoot(p, `odd-${plans.length}-${look}`); await p.context().close();
      right("the visitor's page", everyPlan(v.drawn, plans, picked), v.drawn);
      right("the canvas", [...everyPlan(drawn, plans, picked), ...against(drawn, v.drawn)], drawn);
    } finally { await at.shop.close(); }
  }, 90_000);
});
