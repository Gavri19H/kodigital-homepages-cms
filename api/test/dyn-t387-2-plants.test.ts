// T387 and T388: one fault of each kind is planted inside the test's own world, in the page or in the record, and has to be
// heard with its own words. The same row without a fault comes first and has to be right: a red one there says nothing about the plants.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { world, type World } from "./helpers/dyn-t226-page";
import type { Plant } from "./helpers/dyn-t387-frame";
import { Session as Question } from "./helpers/dyn-t387-settings";
import { table } from "./helpers/dyn-t387-table";
import { exercise, start, type Session } from "./helpers/dyn-t388-settings";
import { rows } from "./helpers/dyn-t388-table";

// A setting that stands: Group, Space between parts. One choice is enough for a plant.
describe.sequential("390px", () => {
  const row = { ...rows.find(r => r.n === 18 && r.measure === "gap")!, choices: { "Extra large": "xl" } };
  let w: World, s: Session;
  beforeAll(async () => { w = await world([row.part]); s = await start(w, row.part, 390); }, 600_000);
  afterAll(async () => { try { await s?.close(); } finally { await w?.close(); } }, 60_000);
  const run = async (plant?: Plant) => {
    const red: string[] = []; s.plant = plant;
    try { await exercise(s, row, red); } finally { s.plant = undefined; }
    return red;
  };
  /** the line of the report that tells of one step */
  const at = (red: string[], step: string) => red.filter(line => line.includes(" " + step)).join("\n") || "no red line for " + step + " in " + JSON.stringify(red);
  const gap = (value: unknown) => s.store(part => { if (value === null) delete part.props.gap; else part.props.gap = value; });
  const spread = (page: any) => page.evaluate((q: string) => {
    const root = (globalThis as any).document.querySelector(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`);
    (root.matches(".lg-stack") ? root : root.querySelector(".lg-stack")).style.setProperty("gap", "77px", "important");
  }, s.f.q);

  it("plant 0 no fault: the row is right 390", async () => { expect(await run(), "without a plant").toEqual([]); }, 600_000);
  it("plant 1 the panel lies 390", async () => {
    let asked = 0;
    const red = await run({ panel: control => ++asked === 1 ? Promise.resolve() : control.evaluate((root: any) => {
      const list = root.querySelector("select");
      if (list) { list.selectedIndex = (list.selectedIndex + 1) % list.options.length; return; }
      const on = root.querySelector("[aria-pressed=true],[aria-checked=true]"), attr = on.hasAttribute("aria-pressed") ? "aria-pressed" : "aria-checked";
      const other = [...root.querySelectorAll(`[${attr}=false]`)].find((e: any) => e.checkVisibility()) as any;
      on.setAttribute(attr, "false"); on.classList.remove("active", "is-active", "btn-primary"); other.setAttribute(attr, "true");
    }) });
    expect(at(red, "pressed")).toContain('panel "Extra large" at the press');
  }, 600_000);
  it("plant 2 stored twice 390", async () => {
    const red = await run({
      saved: () => s.store(part => { if (part.props.gap) part.look = { planted: { gap: part.props.gap } }; }),
      reloading: () => s.store(part => { delete part.look; }),
    });
    expect(at(red, "pressed")).toContain("stored once, not at");
  }, 600_000);
  it("plant 3 the canvas differs 390", async () => {
    const red = await run({ canvas: spread });
    expect(at(red, "pressed")).toMatch(/canvas 77px.*canvas does not draw "xl"/);
    expect(at(red, "pressed")).toContain("canvas and visitor the same");
  }, 600_000);
  it("plant 4 the visitor differs 390", async () => {
    const red = await run({ visitor: spread });
    expect(at(red, "pressed")).toMatch(/visitor 77px.*visitor does not draw "xl"/);
  }, 600_000);
  it("plant 5 lost after the reload 390", async () => {
    const red = await run({ reloading: () => gap(null) });
    expect(at(red, "pressed")).toContain('panel "Extra large" after Save and reload');
    expect(at(red, "pressed")).toContain('visitor does not draw "xl"');
  }, 600_000);
  it("plant 6 Reset leaves the pick 390", async () => {
    let saves = 0;
    const red = await run({ saved: async () => { if (++saves === 2) await gap("xl"); } });
    const line = at(red, "Reset");
    expect(line).toContain("stored as before the first press");
    expect(line).toMatch(/expected .*visitor /);
  }, 600_000);
});

// Settings that move: ZIP code, When the answer is wrong and When the answer is valid.
describe.sequential("1280px", () => {
  const zip = table.filter(r => r.part === "part-zip"), shake = zip.find(r => r.measure === "shake")!, tick = zip.find(r => r.measure === "tick")!;
  let s: Question;
  beforeAll(async () => { s = await Question.start(zip); }, 600_000);
  afterAll(async () => { await s?.close(); }, 60_000);
  const run = async (row: typeof shake, plant?: Plant) => {
    s.plant = plant;
    try { await s.exercise(row, 1280); return ""; } catch (e) { return String(e); } finally { s.plant = undefined; }
  };
  it("plant 0 no fault: the shake is right 1280", async () => { expect(await run(shake), "without a plant").toBe(""); }, 600_000);
  it("plant 7 the shake is missing 1280", async () => {
    // The page starts its movements by animate(): one that moves sideways never begins.
    const red = await run(shake, { visitor: page => page.evaluate(() => {
      const w = globalThis as any, real = w.Element.prototype.animate;
      w.Element.prototype.animate = function (keys: any, options: any) {
        return JSON.stringify(keys).includes("translate") ? real.call(this, [], { duration: 0 }) : real.call(this, keys, options);
      };
    }) });
    expect(red).toMatch(/pressed "Shake" .*visitor none .*visitor shake/);
  }, 600_000);
  it("plant 8 a tick stands on an empty field in the canvas 1280", async () => {
    const red = await run(tick, { canvas: frame => frame.evaluate(() => {
      const d = (globalThis as any).document, input = d.querySelector("input");
      if (d.querySelector("[data-l2-valid-tick]")) return;
      const mark = d.createElement("span"); mark.setAttribute("data-l2-valid-tick", ""); mark.textContent = "x"; mark.style.cssText = "display:inline-block;width:12px;height:12px";
      input.parentElement.append(mark);
    }) });
    expect(red).toContain("canvas tick on an empty field");
  }, 600_000);
});
