import { appendFileSync, mkdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { noteBreak, picture } from "./helpers/cms-design";
import { settle } from "./helpers/dyn-t288-pieces";
import { faults, open, q, read, row1, row2, RULES, screen, SCREENS, show, type Rule } from "./helpers/dyn-t288";

let s: Stage;
beforeAll(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true }); }, 120_000);
afterAll(async () => { await s?.close?.(); });
const done = async (p: Tab, body: () => Promise<void>) => { try { await body(); } finally { await p.context().close(); } };
/** The whole finding of a red row, for the reader of .try/out (the printout cuts it). */
const tell = (row: string, bad: string[]) => { const dir = process.env.DESIGN_PICS; if (dir && bad.length) { mkdirSync(dir, { recursive: true }); appendFileSync(dir + "/ROWS.md", row + " | " + q(bad) + "\n"); } return q(bad); };
const price = (p: Tab, name: string) => p.locator("label:visible, button:visible, [role=radio]:visible").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) });

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`T288.1 row 1 the names, the bar of Price and the label box ${width}`, async () => {
    const { p } = await open(s, width);
    await done(p, async () => { expect(q(row1(await read(p)))).toBe("[]"); });
  }, 60_000);
  it(`T288.1 row 2 the measures ${width}`, async () => {
    const { p } = await open(s, width);
    await done(p, async () => { const bad = row2(await read(p)); tell(`row 2 ${width}`, bad); expect(bad.length, bad.join("; ")).toBe(0); });
  }, 60_000);
  it(`T288.1 row 3 sends lead and feed-2 Default, saved once, standing after reload ${width}`, async () => {
    const { p, id } = await open(s, width);
    await done(p, async () => {
      const bad: string[] = [], before = await s.send("GET", `/offers/${id}`), mine = () => p.sent.filter(w => w.method === "PATCH" && w.path === `/api/admin/leadgen/offers/${id}`);
      // where the short name is missing, the whole sentence is pressed so that the rest of the row still runs
      let short = price(p, "Fixed, sends lead");
      if (!await short.count()) { bad.push("no choice 'Fixed, sends lead' under Price"); short = price(p, "Sends the lead, fixed price"); }
      await short.first().click();
      const r = await read(p), ids = r.groups.find(g => g.boxes.some(b => b.value === "feed-2"))!.boxes.filter((_, i) => i % 2 === 0).map(b => b.value);
      await price(p, "Default").nth(ids.indexOf("feed-2")).click();
      await p.locator("button[data-insp-host-save]:visible").first().click();
      for (const end = Date.now() + 8000; Date.now() < end && !mine().some(w => w.status);) await p.waitForTimeout(100);
      await p.waitForTimeout(1500);
      expect(q(mine().map(w => w.status)), "written to the offer once").toBe("[200]");
      const after = await s.send("GET", `/offers/${id}`);
      await p.reload(); await p.locator("button[data-insp-host-save]:visible").first().waitFor(); await settle(p); await show(p);
      const now = await read(p), place = now.groups.find(g => g.name.text === "Placements")!;
      if (place.boxes[0]?.value !== "feed-2") bad.push(`after reload the first placement is ${place.boxes[0]?.value}`);
      const on = place.choices.filter(c => c.text === "Default").map(c => c.bg);
      if (on[0] === on[1]) bad.push(`after reload no Default is picked: ${q(on)}`);
      const picked = (await price(p, "(Fixed, sends lead|Sends the lead, fixed price)").first().evaluate((e: any) => [e, ...e.querySelectorAll("*")].some(x => (globalThis as any).getComputedStyle(x).backgroundColor === "rgb(27, 58, 92)")));
      if (!picked) bad.push("after reload the fixed price that sends the lead is not picked");
      const rest = (o: any) => { const { updated_at, bid_source, calls_provider_api, send_only_json, send_only, placements, default_placement_id, ...others } = o; return others; };
      const a = rest(before), b = rest(after);
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (q(a[k]) !== q(b[k])) bad.push(`setting ${k} changed: ${q(a[k])} to ${q(b[k])}`);
      const list = (o: any) => q((o.placements as any[]).map(x => { const { is_default, updated_at, ...others } = x; return others; }).sort((x: any, y: any) => String(x.placement_id).localeCompare(String(y.placement_id))));
      if (list(before) !== list(after)) bad.push(`placements changed beside Default: ${list(before)} to ${list(after)}`);
      const def = (after.placements as any[]).filter(x => x.is_default).map(x => x.placement_id);
      if (q(def) !== q(["feed-2"])) bad.push(`stored Default is ${q(def)}`);
      expect(tell(`row 3 ${width}`, bad)).toBe("[]");
    });
  }, 90_000);
  for (const which of SCREENS) for (const rule of RULES) it(`Design ${rule} ${which} ${width}`, async () => {
    const p = await screen(s, width, which);
    await done(p, async () => {
      if (rule === "Layout") await picture(p, which);
      expect(q(await faults(p, which, rule))).toBe("[]");
    });
  }, 60_000);
});

describe("1280px planted faults", () => {
  it("Design breaks: every rule notices its planted fault", async () => {
    const p = await screen(s, 1280, "lead-offer-partner");
    await done(p, async () => {
      const set = (css: string, name: string, value: string) => `(() => { const e = document.querySelector(${q(css)}); e.dataset.was = e.getAttribute('style') || ''; e.style.setProperty(${q(name)}, ${q(value)}, 'important'); })()`;
      const back = (css: string) => `(() => { const e = document.querySelector(${q(css)}); e.setAttribute('style', e.dataset.was); })()`;
      const name = "[data-t288i^=name]", tab = "[data-t288=tab]", missed: string[] = [];
      await read(p);
      const second = await p.evaluate(`[...document.querySelectorAll('[data-t288i^=name]')][1].getAttribute('data-t288i')`) as string, other = `[data-t288i="${second}"]`;
      const choice = "[data-t288i^=choice]";
      const plant: Record<Rule, [string, string, string]> = {
        "Layout": ["the second name moved 40 px right", set(other, "margin-left", "40px"), back(other)],
        "One place": ["a second Offer name", `(() => { const e = document.querySelector(${q(name)}), c = e.cloneNode(true); c.setAttribute('data-plant', ''); e.after(c); })()`, "document.querySelector('[data-plant]').remove()"],
        "Words": ["a label of seven words", `(() => { const e = document.querySelector(${q(other)}); window.__was = e.firstChild.data; e.firstChild.data = 'the whole number of this very offer'; })()`, `document.querySelector(${q(other)}).firstChild.data = window.__was`],
        "Controls": ["a bar broken into rows", `(() => { const e = document.querySelector(${q(choice)}), h = e.parentElement; h.setAttribute('data-plant', ''); h.dataset.was = h.getAttribute('style') || ''; h.style.setProperty('display', 'grid', 'important'); h.style.setProperty('grid-template-columns', '1fr', 'important'); })()`, back("[data-plant]") + ";document.querySelector('[data-plant]').removeAttribute('data-plant')"],
        "Look": ["a name in 15 px", set(name, "font-size", "15px"), back(name)],
        "Minimal": ["the tab 900 px higher", set(tab, "padding-bottom", "900px"), back(tab)],
        "Phone and computer": ["a choice squeezed to 20 px", set(choice, "width", "20px") + `;(() => { const e = document.querySelector(${q(choice)}); e.style.setProperty('min-width', '0', 'important'); e.style.setProperty('flex', 'none', 'important'); e.style.setProperty('overflow', 'hidden', 'important'); e.style.setProperty('white-space', 'nowrap', 'important'); })()`, back(choice)],
      };
      for (const rule of RULES) {
        const [what, put, undo] = plant[rule], old = await faults(p, "lead-offer-partner", rule);
        await p.evaluate(put); await settle(p);
        const red = (await faults(p, "lead-offer-partner", rule)).find(m => !old.includes(m));
        await p.evaluate(undo); await settle(p);
        if (red) noteBreak(rule, what, red); else missed.push(rule);
      }
      expect(missed).toEqual([]);
    });
  }, 120_000);
});
