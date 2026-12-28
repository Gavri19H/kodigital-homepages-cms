// T335.1 repair 1. Create account: the drag starts from the height that stands, and a size picked in one box's own panel takes the drag from all.
import { afterAll, expect, it } from "vitest";
import { boxes, choose, closeAll, look, N, near, note, open, part, readRow, save, seen, stored, tell, toStyle, type Ed, type One, type Width } from "./helpers/dyn-t335-late";
import { phone, style } from "./helpers/dyn-t308-page";

afterAll(closeAll, 60_000);

/** Pulls the blue edge by `by` px of the canvas, which the editor can draw smaller; the boxes under the hand and after letting go. */
async function pullBy(p: Ed, one: One, width: Width, by: number) {
  await choose(p, "h", (await readRow(p, "h")).names.find(x => x.startsWith("Custom"))!);
  await look(p, one, width);
  const edge = p.frameLocator(phone).locator("[data-account-height-handle]").filter({ visible: true }).first();
  await edge.scrollIntoViewIfNeeded();
  const r = await edge.boundingBox(); if (!r) throw Error("no edge to drag");
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  const scale = await p.locator(phone).evaluate((e: any) => e.getBoundingClientRect().width / e.offsetWidth) as number; note(`${width} drawn at ${scale.toFixed(3)}`);
  let held: number[];
  await p.mouse.move(x, y); await p.mouse.down();
  try { await p.mouse.move(x, y + by * scale, { steps: 4 }); await p.waitForTimeout(150); held = await boxes(p, true); } finally { await p.mouse.up(); }
  await look(p, one, width);
  return { held, after: await boxes(p, true) };
}

for (const width of [390, 1280] as Width[]) it(`T335.8 drag from the height that stands ${width}`, () => tell(`T335.8 drag ${width}`, async red => {
  const { w, one } = await part("part-create-account"), p = await open(w, one);
  try {
    for (const by of [12, -12]) {
      await toStyle(p, one); await choose(p, "h", "Large"); await look(p, one, width);
      const from = await boxes(p, true); if (from.length !== 5) throw Error("not five boxes " + N(from));
      const { held, after } = await pullBy(p, one, width, by);
      if (by > 0 && width === 390 && process.env.T335_PIC) await p.screenshot({ path: process.env.T335_PIC });
      await save(p); await look(p, one, width); const saved = await boxes(p, true);
      let there: number[] = []; await seen(w, one, width, async t => { there = await boxes(t, false); });
      note(`${width} by ${by} from ${N(from)} held ${N(held)} after ${N(after)} saved ${N(saved)} visitor ${N(there)}`);
      for (const [where, list] of [["under the hand", held], ["let go", after], ["saved", saved], ["visitor", there]] as const)
        if (list.length !== 5 || list.some((h, i) => Math.abs(h - from[i]! - by) > 4)) red.push(`${by}, ${where}: ${N(from)} became ${N(list)}`);
    }
  } finally { await p.context().close(); }
}), 190_000);

it("T335.8 a size in one box's own panel takes the drag from all", () => tell("T335.8 own panel", async red => {
  const { w, one } = await part("part-create-account"), p = await open(w, one), width = 1280 as Width;
  const name = ((await stored(w, one)).content_json as any).components.find((c: any) => c.type === "NameFieldsGroup").question_id as string;
  const now = async () => { await look(p, one, width); return boxes(p, true); };
  const all = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => near(x, b[i]!));
  try {
    await choose(p, "h", "Auto"); const auto = await now();
    const { after: dragged } = await pullBy(p, one, width, 40);
    await style(p, name); await choose(p, "h", "Large"); const large = await now();
    note(`auto ${N(auto)} dragged ${N(dragged)} name Large ${N(large)}`);
    if (!large.slice(0, 2).every(x => near(x, 60))) red.push("Large on the name boxes draws " + N(large));
    if (!all(large.slice(2), auto.slice(2))) red.push(`Large on the name: the others are ${N(large)}, on Auto ${N(auto)}`);
    await p.locator('[data-studio-topbar] [data-studio-act="undo"]').evaluate((e: any) => e.click()); const back = await now(); note("one Undo " + N(back));
    if (!all(back, dragged)) red.push(`one Undo gives ${N(back)}, dragged ${N(dragged)}`);
    await style(p, name); await choose(p, "h", "Large"); await now(); await choose(p, "h", "Auto"); const end = await now(); note("name Auto " + N(end));
    if (!all(end, auto)) red.push(`Auto on the name gives ${N(end)}, all on Auto ${N(auto)}`);
    await toStyle(p, one); const r = await readRow(p, "h"); if (r.picked !== "Auto") red.push("Create account's own row says " + r.picked);
    await choose(p, "h", "Large"); const every = await now(); if (!every.every(x => near(x, 60))) red.push("Create account's own row no longer sets all " + N(every));
    expect(every.length).toBe(5);
  } finally { await p.context().close(); }
}), 190_000);

// T335.1 repair 2. On Auto every box is as high on the canvas as at the visitor's; the row says what the password box has now.
for (const width of [390, 1280] as Width[]) it(`T335.8 Auto as high as the visitor ${width}`, () => tell(`T335.8 auto ${width}`, async red => {
  const { w, one } = await part("part-create-account"), p = await open(w, one);
  try {
    for (const when of ["untouched", "Auto picked"]) {
      if (when === "Auto picked") { await toStyle(p, one); await choose(p, "h", "Large"); await save(p); await toStyle(p, one); await choose(p, "h", "Auto"); await save(p); }
      await look(p, one, width); const canvas = await boxes(p, true);
      let there: number[] = []; await seen(w, one, width, async t => { there = await boxes(t, false); });
      note(`${width} ${when} canvas ${N(canvas)} visitor ${N(there)}`);
      if (canvas.length !== 5 || there.length !== 5 || canvas.some((h, i) => !near(h, there[i]!))) red.push(`${when}: canvas ${N(canvas)}, visitor ${N(there)}`);
    }
  } finally { await p.context().close(); }
}), 190_000);

it("T335.8 the row says what the password box has now", () => tell("T335.8 row", async red => {
  const { w, one } = await part("part-create-account"), p = await open(w, one), width = 1280 as Width;
  const password = ((await stored(w, one)).content_json as any).components.find((c: any) => c.props?.dyn?.hidden_typing).question_id as string;
  const says = async (when: string, word: string) => {
    await toStyle(p, one); const r = await readRow(p, "h"); note(`row ${when}: ${r.picked}`);
    if (r.picked !== word) red.push(`${when} the row says ${r.picked}, not ${word}`);
  };
  try {
    await pullBy(p, one, width, 40);
    await style(p, password); await choose(p, "h", "Large"); await look(p, one, width);
    const drawn = await boxes(p, true); note("password Large " + N(drawn));
    if (!near(drawn[3]!, 60)) red.push("the password box draws " + N(drawn));
    await says("before Save", "Large"); await save(p); await says("after Save", "Large");
    await style(p, password); await choose(p, "h", "Auto"); await look(p, one, width);
    await says("Auto before Save", "Auto"); await save(p); await says("Auto after Save", "Auto");
    await style(p, password); await choose(p, "h", "Medium"); await look(p, one, width); await says("Medium before Save", "Medium");
    await choose(p, "h", "Auto"); await look(p, one, width); note("the row's Auto over it " + N(await boxes(p, true)));
    await pullBy(p, one, width, 40); await says("dragged", "Custom");
    await style(p, password); await choose(p, "h", "Auto"); await look(p, one, width); note("the password's own Auto over the drag " + N(await boxes(p, true)));
  } finally { await p.context().close(); }
}), 190_000);
