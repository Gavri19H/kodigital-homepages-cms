// T338, test F: what an older look or a typed space holds beside the Alignment that is picked now, and Right for the computer alone.
// The panel stands on the computer's window, as in the other T338 tests; the width of a trial is the width at which canvas and visitor are measured.
import { it } from "vitest";
import { world, type Obj } from "./helpers/dyn-t226-page";
import { settle } from "./helpers/dyn-t247-pieces";
import { aligns, boxes, changed, closeRow, holds, openRow, PARTS, side, TOKEN, type AlignRow, type Box, type Place } from "./helpers/dyn-t338-table";
import { lines, WIDTHS } from "./helpers/dyn-t338-row";

type Lines = ReturnType<typeof lines>;
type Where = "canvas" | "visitor";
const N = JSON.stringify;
/** The element whose look the newer row 'Alignment' writes. */
const ROLE: Record<string, string> = { card: "info_card", choice: "answer_card", "multi-select": "answer_card", picture: "picture", "picture-answers": "answer_card" };
const says = (p: Place) => `${side(p)} (left ${p.left}, right ${p.right}, part ${p.w} of ${p.of}; ${p.by})`;
const alike = (a: Place, b: Place) => Math.abs(a.left - b.left) <= 1 && Math.abs(a.right - b.right) <= 1;
const stored = (b: Obj) => N(aligns(b));
const short = (list: string[]) => list.join(", ").slice(0, 400) || "the same";

async function back(r: AlignRow) {
  if (r.size !== 1280) { await r.p.setViewportSize({ width: 1280, height: 900 }); await settle(r.p); }
  if (!r.seenAt || !await r.control.count()) await r.open();
}
/** Where the part stands; the canvas gets 3 s to show what is wanted, then it is judged as it is. */
async function drawn(r: AlignRow, where: Where, w: number, right: (p: Place) => boolean = () => true): Promise<Place> {
  let p = await r.stands(where, w);
  for (const end = Date.now() + 3000; where === "canvas" && !right(p) && side(p) !== "no room" && Date.now() < end;) { await r.p.waitForTimeout(300); p = await r.stands(where, w); }
  await back(r);
  return p;
}
function stand(t: Lines, step: string, choice: string, p: Place) {
  // As wide as its place (Picture answers with Width Small at 1280): said, never red (decision 4).
  if (side(p) === "no room") t.say(`${step} | NOT PROVEN, NO ROOM: the part is as wide as its place | saw ${says(p)}`); else t.is(side(p) === choice, step, choice, says(p));
}
async function each(t: Lines, step: string, run: () => Promise<void>) {
  try { await run(); } catch (e) { t.is(false, step, "the step can be done", String(e).replace(/\s+/g, " ").slice(0, 400)); }
}
async function changedSave(r: AlignRow): Promise<string> {
  for (const end = Date.now() + 3000; await r.saveButton.isDisabled() && Date.now() < end;) await r.p.waitForTimeout(200);
  return await r.saveButton.isDisabled() ? "Save stays off" : "";
}
function trial(name: string, part: string, run: (t: Lines, r: AlignRow) => Promise<void>) {
  it(name, async () => {
    const t = lines(name), from = Date.now(), w = await world(["part-" + part]);
    try {
      await each(t, "the screen", async () => {
        const r = await openRow(w, PARTS.find(p => p.part === part)!);
        try { await run(t, r); } finally { await closeRow(r); }
      });
    } finally { await w.close(); }
    t.say(`took ${Math.round((Date.now() - from) / 1000)} s`);
    t.end();
  }, 140_000);
}

/** Narrower than its place, with the older look saved before and nothing in layout.align. base = the same section with neither. */
async function older(t: Lines, r: AlignRow, part: string): Promise<{ base: Obj; old: Obj; key: string } | null> {
  const offers = await r.offers(), role = ROLE[part]!, key = `look.${role}.place.align`;
  t.is(offers.includes("Left"), "Alignment can be picked", "Left among the choices", N(offers) + " at " + (r.seenAt || "no place"));
  if (!offers.includes("Left")) return null;
  t.say("made narrower: " + (await r.narrow() || "NOT HERE, no Width"));
  await back(r);
  const roles = await r.p.locator("[data-here-role]").filter({ visible: true }).evaluateAll((es: any[]) => es.map(e => e.value));
  t.say(`the panel stands on the element ${N(roles)}; the older look is put on ${role}`);
  const base = await r.f.read(), c0 = base.content_json.components[1];
  if (c0.layout) delete c0.layout.align;
  if (c0.look?.[role]) delete c0.look[role]["place.align"];
  const old = structuredClone(base), c = old.content_json.components[1];
  c.look = { ...c.look, [role]: { ...c.look?.[role], "place.align": "end" } };
  return { base, old, key };
}
for (const w of WIDTHS) for (const part of Object.keys(ROLE)) trial(`T338 older look: ${part} ${w}`, part, async (t, r) => {
  const s = await older(t, r, part);
  if (!s) return;
  const { old, key } = s;
  r.put(old); await r.reload();
  const before = await r.f.read(), picked = await r.picked(), canvas = await drawn(r, "canvas", w);
  t.is(stored(before) === N({ [key]: '"end"' }), "saved before", N({ [key]: '"end"' }), stored(before));
  t.say(`saved before: picked ${N(picked)}, canvas ${says(canvas)}`);
  let left = canvas;
  const isLeft = async (step: string) => {
    left = await drawn(r, "canvas", w, p => side(p) === "Left");
    const now = await r.picked();
    t.is(now.join() === "Left", step + ", picked", "Left", N(now));
    stand(t, step + ", canvas", "Left", left);
  };
  const asBefore = async (step: string) => {
    const d = await drawn(r, "canvas", w, p => alike(p, canvas)), now = await r.picked();
    t.is(N(now) === N(picked), step + ", picked", N(picked), N(now));
    t.is(alike(d, canvas), step + ", canvas", says(canvas), says(d));
  };
  const store = async (step: string) => {
    const now = await r.f.read(), other = changed(before, now).filter(x => !/^(layout\.align|look\..*place\.align(@\w+)?): /.test(x));
    t.is(stored(now) === N({ "layout.align": '"start"' }), step + ", stored", 'layout.align "start" and no place.align', stored(now) + " | " + holds(now));
    t.is(!other.length, step + ", nothing else in the store", "the same", short(other));
  };
  await each(t, "Left, Undo, Redo", async () => {
    await r.pick("Left"); await isLeft("Left pressed");
    const no = await r.step("undo");
    t.is(!no, "one Undo", "can be pressed", no || "pressed");
    if (!no) {
      await asBefore("one Undo");
      // Save off: the page holds what is stored. Save on: it is saved, so that the store says what the Undo left.
      const off = await r.saveButton.isDisabled();
      if (!off) { await r.save(false); await back(r); }
      const rest = changed(before, await r.f.read());
      t.is(!rest.length, `one Undo, the store (Save was ${off ? "off" : "on, and pressed"})`, "exactly as before", short(rest));
      const none = await r.step("redo");
      t.is(!none, "one Redo", "can be pressed", none || "pressed");
      if (!none) await isLeft("one Redo");
    }
    if ((await r.picked()).join() !== "Left") await r.pick("Left");
  });
  await each(t, "Save", async () => {
    const off = await changedSave(r);
    t.is(!off, "Left, Save", "can be pressed", off || "yes");
    if (!off) await r.save(false);
    await store("Left saved");
    stand(t, "Left saved, visitor", "Left", await drawn(r, "visitor", w));
    await r.reload(); await isLeft("after the reload");
  });
});

for (const w of WIDTHS) for (const part of Object.keys(ROLE)) trial(`T338 older look, Not set: ${part} ${w}`, part, async (t, r) => {
  const s = await older(t, r, part);
  if (!s) return;
  if (!(await r.offers()).includes("Not set")) { t.say("NOT HERE: no 'Not set' among " + N(await r.offers())); return; }
  // Nothing stored: how it is drawn and what stands picked.
  r.put(s.base); await r.reload();
  const bare = { picked: await r.picked(), canvas: await drawn(r, "canvas", w), visitor: await drawn(r, "visitor", w) };
  t.say(`nothing stored: picked ${N(bare.picked)}, canvas ${says(bare.canvas)}, visitor ${says(bare.visitor)}`);
  r.put(s.old); await r.reload();
  await r.pick("Left"); await r.save(false); await back(r);
  t.say("Left saved over the older look: " + stored(await r.f.read()));
  await r.pick("Not set");
  const off = await changedSave(r);
  t.is(!off, "Not set, Save", "can be pressed", off || "yes");
  if (!off) await r.save(false);
  const now = await r.f.read(), rest = changed(s.base, now);
  t.is(stored(now) === "{}", "Not set saved, stored", "neither place", stored(now));
  t.is(!rest.length, "Not set saved, the whole store", "as with nothing stored", short(rest));
  const v = await drawn(r, "visitor", w);
  t.is(alike(v, bare.visitor), "Not set saved, visitor", says(bare.visitor), says(v));
  await r.reload();
  const d = await drawn(r, "canvas", w, p => alike(p, bare.canvas)), shown = await r.picked();
  t.is(alike(d, bare.canvas), "Not set after the reload, canvas", says(bare.canvas), says(d));
  t.is(N(shown) === N(bare.picked), "Not set after the reload, picked", N(bare.picked), N(shown));
});

const same = (a: Box[], b: Box[]) => a.length === b.length ? a.flatMap((x, i) => x.key === b[i]!.key && Math.abs(x.l - b[i]!.l) <= 1 && Math.abs(x.r - b[i]!.r) <= 1 ? [] : [`${x.key} ${x.l.toFixed(1)}..${x.r.toFixed(1)} -> ${b[i]!.key} ${b[i]!.l.toFixed(1)}..${b[i]!.r.toFixed(1)}`]) : [`${a.length} boxes -> ${b.length}`];
for (const w of WIDTHS) trial(`T338 typed space: yes-no ${w}`, "yes-no", async (t, r) => {
  t.say("made narrower: " + await r.narrow());
  await back(r);
  const base = await r.f.read(), c = base.content_json.components[1], list = c.look?.answer_list ?? {};
  t.is(list["place.left"] === "auto" && list["place.right"] === "auto" && !c.design_overrides?.size?.width, "Width Small, stored", "both spaces automatic, no older width", holds(base));
  const with_ = (align: string, left: unknown) => { const b = structuredClone(base), c = b.content_json.components[1]; c.layout = { ...c.layout, align }; c.look = { ...c.look, answer_list: { ...c.look?.answer_list, "place.left": left, "place.right": "auto" } }; return b; };
  const all = async (where: Where, right: (b: Box[]) => boolean = () => true) => {
    let b = await boxes(await r.frame(where, w), r.f.q);
    for (const end = Date.now() + 3000; where === "canvas" && !right(b) && Date.now() < end;) { await r.p.waitForTimeout(300); b = await boxes(await r.frame(where, w), r.f.q); }
    await back(r); return b;
  };
  await r.seed(with_("center", 24)); await r.reload();
  const typed = (b: Obj) => { const l = b.content_json.components[1].look?.answer_list ?? {}; return N([l["place.left"] ?? null, l["place.right"] ?? null]); };
  const begun = await r.f.read(), centre = { canvas: await all("canvas"), visitor: await all("visitor") };
  t.is(typed(begun) === N([24, "auto"]), "Centre and a Left space of 24, stored", N([24, "auto"]), typed(begun) + " " + stored(begun));
  t.say(`Centre with 24 typed: picked ${N(await r.picked())}, canvas ${centre.canvas[0]!.l.toFixed(1)}..${centre.canvas[0]!.r.toFixed(1)}, visitor ${centre.visitor[0]!.l.toFixed(1)}..${centre.visitor[0]!.r.toFixed(1)}`);
  for (const choice of ["Right", "Left"]) await each(t, choice, async () => {
    await r.pick(choice);
    const pressed = same(centre.canvas, await all("canvas", b => !same(centre.canvas, b).length));
    t.is(!pressed.length, `${choice} pressed, canvas`, "drawn as with Centre", pressed.slice(0, 3).join("; ") || "the same");
    const now = await r.save(false);
    t.is(aligns(now)["layout.align"] === N(TOKEN[choice]), `${choice} saved, stored`, TOKEN[choice], stored(now));
    t.is(typed(now) === N([24, "auto"]), `${choice} saved, the typed space`, N([24, "auto"]), typed(now));
    const seen = same(centre.visitor, await all("visitor"));
    t.is(!seen.length, `${choice} saved, visitor`, "drawn as with Centre", seen.slice(0, 3).join("; ") || "the same");
    await r.reload();
    const after = same(centre.canvas, await all("canvas", b => !same(centre.canvas, b).length));
    t.is(!after.length, `${choice} after the reload, canvas`, "drawn as with Centre", after.slice(0, 3).join("; ") || "the same");
  });
  await each(t, "both automatic", async () => {
    await r.seed(with_("end", "auto")); await r.reload();
    const now = await r.f.read();
    t.is(typed(now) === N(["auto", "auto"]) && aligns(now)["layout.align"] === '"end"', "both spaces automatic again, stored", 'both "auto", Right', typed(now) + " " + stored(now));
    stand(t, "both automatic, Right, canvas", "Right", await drawn(r, "canvas", w, p => side(p) === "Right"));
    stand(t, "both automatic, Right, visitor", "Right", await drawn(r, "visitor", w));
  });
});

for (const w of WIDTHS) for (const part of ["choice", "card"]) trial(`T338 computer only: ${part} ${w}`, part, async (t, r) => {
  t.say("made narrower: " + (await r.narrow() || "NOT HERE, no Width"));
  await back(r);
  const toggle = () => r.control.locator("[data-look-desktop]").filter({ visible: true }).first();
  if (r.seenAt !== "look" || !await toggle().count()) { t.say(`NOT HERE: no switch for the computer alone in the row Alignment (seen at ${r.seenAt || "no place"}): ${(await r.control.innerText()).replace(/\s+/g, " ").slice(0, 160)}`); return; }
  /** The switch on: the row speaks of the computer alone. Off: of all widths, which is what the phone gets. */
  const speak = async (computer: boolean) => {
    await back(r);
    const on = async () => await toggle().getAttribute("aria-pressed") === "true";
    if (await on() !== computer) { await toggle().click(); await settle(r.p); }
    if (await on() !== computer) throw new Error(`the switch Desktop does not go ${computer ? "on" : "off"}`);
  };
  const shown = async () => { await speak(w === 1280); return r.picked(); };
  const agree = async (step: string, choice: string, where: Where, own = true) => {
    const now = await shown(), p = await drawn(r, where, w, p => side(p) === choice);
    // Before the computer has a choice of its own its row may pick none (order, After 1); a side it names must be the drawn one.
    const none = own ? "" : ", or none (the computer has no choice of its own yet)";
    t.is(now.join() === choice || !own && !now.length, `${step}, shown for ${w}`, choice + none, N(now));
    t.is(side(p) === (now[0] ?? choice), `${step}, ${where}`, now.length ? "what is shown: " + now[0] : choice, says(p));
  };
  await speak(false); await r.pick("Left");
  await agree("Left for all", "Left", "canvas", w === 390);
  await speak(true); await r.pick("Right");
  const wanted = w === 1280 ? "Right" : "Left";
  await agree("then Right for the computer", wanted, "canvas");
  const now = await r.save(false);
  t.say("stored: " + holds(now));
  await agree("saved", wanted, "visitor");
  await r.reload();
  await agree("after the reload", wanted, "canvas");
});
