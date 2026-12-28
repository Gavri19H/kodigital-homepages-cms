// T335.3 repair 2. Yes / No, Tick box and Car: the last height chosen stands, and no other element's height is touched by it.
import { afterAll, beforeAll, expect, it } from "vitest";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import { change, stored } from "./helpers/dyn-t335-reacts";
import { canvas, choose, N, openEditor, phone, quiet, readRow, reload, style, vis, visit, world, type Ed, type One, type World } from "./helpers/dyn-t308-page";

const CARS = { snapshot: "2026-10-05", makes: [{ make_id: 441, name: "Chevrolet", slug: "chevrolet" }, { make_id: 448, name: "Toyota", slug: "toyota" }, { make_id: 474, name: "Honda", slug: "honda" }] };
const PARTS = ["part-car", "part-tick-box", "part-yes-no"];
let w: World;
const fresh = new Map<string, any>(), turn = new Map<string, Promise<unknown>>();
beforeAll(async () => {
  w = await world(PARTS); resetVehicleStoreMemo();
  const media = w.s.env.MEDIA as any, get = media.get.bind(media), files: Record<string, unknown> = { "vehicles/live.json": { snapshot: CARS.snapshot }, [`vehicles/${CARS.snapshot}/makes.json`]: CARS };
  media.get = async (key: string, ...more: unknown[]) => files[key] ? { httpEtag: '"made-up"', body: N(files[key]), text: async () => N(files[key]) } : get(key, ...more);
  for (const entry of PARTS) { const one = w.parts.get(entry); if (!one) throw Error("set-up " + N([...w.failed])); fresh.set(entry, await stored(w, one)); }
}, 200_000);
afterAll(() => w?.close(), 60_000);

interface Case { name: string; entry: string; put(part: any): void; element?: string; steps: { do: string; picked?: string; tall: [number, number] }[]; kept(part: any): string }
const card = (px: string) => ({ "size.height": px, "box.pad.top": 0, "box.pad.bottom": 0 });
const featured = (part: any) => { part.type = "ButtonAnswerGroup"; part.props.vehicle_featured_makes = [448, 474]; delete part.props.dyn.choice_look; delete part.props.dyn.field_appearance; };
const both = (n: number): [number, number] => [n, n];
const tick = (part: any) => part.look?.answer_tick?.["size.height"];
const picked = (part: any, size: string) => part.design_overrides?.size?.height === size ? "" : "the picked size is not saved";
const CASES: Case[] = [
  { name: "1a cards of a car, exact 120 then Large", entry: "part-car", put(p) { featured(p); p.look = { answer_card: card("120px") }; },
    steps: [{ do: "Large", picked: "Large", tall: both(96) }], kept: p => N(p.look?.answer_card ?? {}).includes("120px") ? "120 is still there" : "" },
  { name: "1b cards of a car, Small then Large", entry: "part-car", put(p) { featured(p); delete p.look; },
    steps: [{ do: "Small", picked: "Small", tall: both(52) }, { do: "Large", picked: "Large", tall: both(96) }], kept: () => "" },
  { name: "2a tick box, 30 on the tick then Large", entry: "part-tick-box", put() {},
    steps: [{ do: "=30", tall: both(30) }, { do: "Large", picked: "Large", tall: both(60) }], kept: p => tick(p) !== "30px" ? "the tick lost its 30" : picked(p, "large") },
  { name: "2b tick box, Large then 90 on the tick", entry: "part-tick-box", put() {},
    steps: [{ do: "Large", picked: "Large", tall: both(60) }, { do: "=90", picked: "Large", tall: both(90) }], kept: p => tick(p) !== "90px" ? "the tick has no 90" : picked(p, "large") },
  // The tick with its 30 and the room around it need 62.
  { name: "2c yes-no, 30 on the tick then Large", entry: "part-yes-no", element: "answer_tick", put(p) { delete p.look; },
    steps: [{ do: "=30", tall: [0, 0] }, { do: "Large", picked: "Large", tall: both(62) }], kept: p => tick(p) !== "30px" ? "the tick lost its 30" : picked(p, "large") },
  { name: "3 box of a car, 72 and 120 for the computer then Large", entry: "part-car", put(p) { p.props.dyn.choice_look.car_look = "dropdown"; p.look = { input: { "size.height": "72px", "size.height@desktop": "120px" } }; },
    steps: [{ do: "Large", picked: "Large", tall: both(60) }], kept: p => Object.keys(p.look?.input ?? {}).some(k => k.startsWith("size.height")) ? "an exact height is still there" : p.look?.answer_card?.["size.min_height"] === 96 ? "" : picked(p, "large") },
  { name: "4 yes-no, exact 120, Large, 72, Undo", entry: "part-yes-no", put(p) { p.look = { answer_card: card("120px") }; },
    steps: [{ do: "Large", picked: "Large", tall: both(60) }, { do: "=72", picked: "Auto", tall: both(72) }, { do: "undo", picked: "Large", tall: both(60) }],
    kept: p => p.look?.answer_card?.["size.height"] ? "an exact height is still there" : picked(p, "large") },
];

const tall = (one: One, inCanvas: boolean) => `(()=>{const d=${inCanvas ? `document.querySelector("${phone}").contentDocument` : "document"};
  const r=[...d.querySelectorAll('[data-question-id="${one.q}"]')].find(e=>e.checkVisibility());if(!r)return [];
  const a=[...r.querySelectorAll("[data-lg-choice],input:not([type=hidden]):not([type=checkbox]),select")].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().width>1);
  return (a.length?a:[r]).map(e=>Math.round(e.getBoundingClientRect().height))})()`;
async function type(p: Ed, value: string) {
  const box = () => vis(p, '[data-look-key="size.height"] input').first();
  if (!await box().count()) await vis(p, '[data-look-key="size.height"] select[aria-label=Unit]').first().selectOption({ label: "px" });
  await box().fill(value); await box().press("Tab"); await p.waitForTimeout(600); await quiet(p);
}
async function save(p: Ed) {
  const sent = p.waitForResponse((r: any) => r.request().method() === "PATCH", { timeout: 15_000 }); sent.catch(() => {});
  await p.locator("#lg-section-save").click();
  const all = p.locator("[data-insp-save-all]");
  await Promise.race([sent, all.waitFor()]).catch(() => {});
  if (await all.isVisible().catch(() => false)) await all.click();
  const r = await sent; if (!r.ok()) throw Error("save " + r.status() + " " + (await r.text()).slice(0, 300));
  await p.waitForTimeout(2500); await p.waitForLoadState("load"); await quiet(p);
}
async function run(c: Case) {
  const one = w.parts.get(c.entry)!, red: string[] = [], seen: string[] = [];
  await change(w, one, part => { for (const k of Object.keys(part)) delete part[k]; Object.assign(part, structuredClone(fresh.get(c.entry))); c.put(part); });
  const p = await openEditor(w.s, one, 1280);
  // The small tick box beside its words and the room around it differ by up to 4 px between the canvas and the page, as before.
  const near = c.entry === "part-tick-box" ? 4 : 1;
  const check = (where: string, width: number, got: number[], want: number) => {
    seen.push(`${where} ${width} ${N(got)}`);
    if (want && (!got.length || got.some(h => Math.abs(h - want) > near))) red.push(`${width} ${where}: ${N(got)}, not ${want}`);
  };
  const drawn = async (where: string, want: [number, number]) => {
    await canvas(p, one, "Phone"); check(where, 390, await p.evaluate(tall(one, true)) as number[], want[0]);
    await canvas(p, one, "Desktop"); check(where, 1280, await p.evaluate(tall(one, true)) as number[], want[1]);
  };
  const row = async (where: string, want?: string) => { const is = (await readRow(p, "h")).picked; seen.push(`${where} row ${is || "blank"}`); if (want && is !== want) red.push(`${where}: the row shows ${is || "nothing"}, not ${want}`); };
  try {
    await style(p, one.q);
    if (c.element) {
      await p.evaluate(`(()=>{const e=[...document.querySelectorAll(".studio-cell-inspector [data-here-role]")].map(x=>x.matches("select")?x:x.querySelector("select")).find(Boolean);if(!e)throw Error("no element list");e.value=${N(c.element)};e.dispatchEvent(new Event("change",{bubbles:true}))})()`);
      await p.waitForTimeout(500); await quiet(p);
    }
    for (const step of c.steps) {
      if (step.do === "undo") { await p.locator("[data-studio-act=undo]").first().evaluate((e: any) => e.click()); await p.waitForTimeout(700); await quiet(p); await style(p, one.q); }
      else if (step.do[0] === "=") await type(p, step.do.slice(1)); else { await choose(p, "h", step.do); await quiet(p); }
      await row(step.do, step.picked); await drawn("canvas " + step.do, step.tall);
    }
    const last = c.steps.at(-1)!;
    await save(p); await reload(p); await style(p, one.q);
    await row("saved", last.picked); await drawn("canvas saved", last.tall);
    const part = await stored(w, one), wrong = c.kept(part);
    seen.push("store " + N({ size: part.design_overrides?.size, look: part.look })); if (wrong) red.push("store: " + wrong);
    for (const [i, width] of [390, 1280].entries()) {
      const t = await w.s.open(width, 900);
      try { await visit(t, one, width); check("visitor", width, await t.evaluate(tall(one, false)) as number[], last.tall[i]!); } finally { await t.context().close(); }
    }
  } catch (e) { red.push("stopped: " + String(e).slice(0, 300)); } finally { await p.context().close(); }
  console.log(`T335.9 ${c.name}: ${red.length ? "RED " + red.join(" ; ") : "green"}\n   ${seen.join(" | ")}`);
  return red;
}
for (const c of CASES) it.concurrent(`T335.9 ${c.name}`, async () => {
  // One part, one section: its cases follow each other.
  const mine = (turn.get(c.entry) ?? Promise.resolve()).then(() => run(c));
  turn.set(c.entry, mine.catch(() => {}));
  expect(await mine).toEqual([]);
}, 235_000);
