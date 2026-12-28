// T338, test G: what the panel does before a Save, with one Undo, and with another element of the part.
import { isDeepStrictEqual } from "node:util";
import { settle } from "./helpers/dyn-t247-pieces";
import type { Obj } from "./helpers/dyn-t226-page";
import { aligns, CASES, differs, openWith, plainPicture, register, same, show, stands, WIDTHS, type Job, type lines, type Placed, type Stand } from "./helpers/dyn-t338-row";
import { AlignRow } from "./helpers/dyn-t338-table";

type Say = ReturnType<typeof lines>;
const jobs: Job[] = [], ANSWERS = ["yes-no", "choice", "multi-select", "picture-answers"];
const address = (part: string) => CASES.find(c => c[1] === part)![2];
const clean = (r: Placed, change: (c: Obj) => void = () => {}) => {
  const b = r.part === "picture" ? plainPicture(r.f.clean) : structuredClone(r.f.clean), c = b.content_json.components[1];
  delete c.layout; delete c.look; change(c); return b;
};
/** Empty boxes count as nothing. */
const full = (o: any): any => {
  if (!o || typeof o !== "object" || Array.isArray(o)) return o ?? undefined;
  const all = Object.entries(o).map(([k, v]) => [k, full(v)] as const).filter(([, v]) => v !== undefined);
  return all.length ? Object.fromEntries(all) : undefined;
};
const kept = (c: Obj) => ({ layout: full(c.layout) ?? null, size: full(c.design_overrides?.size) ?? null, look: full(c.look) ?? null });
/** The part as the open editor holds it, once nothing waits. */
async function draft(r: Placed) {
  const read = () => r.p.evaluate((q: string) => {
    const s = (globalThis as any).__LG_INSPECTOR__.studio, all: any[] = [];
    const walk = (l: any[]) => l.forEach(c => { all.push(c); if (c.children) walk(c.children); });
    walk(s.draftSection().content.components);
    return { waits: s.waiting().length, c: JSON.stringify(all.find(c => c.question_id === q)) };
  }, r.f.q);
  let now = await read();
  for (const end = Date.now() + 6000; now.waits && Date.now() < end;) { await r.p.waitForTimeout(200); now = await read(); }
  if (now.waits) throw new Error("the editor still waits for an answer after 6 s");
  return kept(JSON.parse(now.c));
}
const back = async (r: Placed) => { if (!r.seenAt || !await r.control.count()) await r.open(); };
const picked = async (r: Placed) => { await back(r); return (await r.picked()).join(); };
/** 'Width Small', pressed and not saved. "" = the part has none. */
async function small(r: Placed): Promise<string> {
  const id = `part-${r.part}/style/width`;
  if (!await r.show(id)) return "";
  const row = r.at(id).filter({ visible: true }), list = row.locator("select").filter({ visible: true }).first(), word = row.getByText("Small", { exact: true }).filter({ visible: true }).first();
  if (await list.count() && (await list.locator("option").allTextContents()).some(o => o.trim() === "Small")) await list.selectOption({ label: "Small" });
  else if (await word.count()) await word.click();
  else return "";
  await settle(r.p);
  return "Width Small";
}
/** The free room left and right of the part, and of its answers as one group, in the part's place. */
function sideOf(s: Stand, part: string): { side: string; saw: string; full?: boolean } {
  const g = ANSWERS.includes(part) ? s.answers : undefined;
  const frame = stands(s).join("/") || "elsewhere", own = g ? stands({ ...s, part: { ...s.part, x: g.x, w: g.w } }).join("/") || "elsewhere" : frame;
  if (ANSWERS.includes(part) && !g) return { side: "no answers drawn", saw: show(s) };
  // As wide as its place and lying on it: no room to move. As wide but beside its place is not that.
  const at = g ?? s.part, full = own === "no room" && Math.abs(at.x - s.place.x) <= 1 && Math.abs(at.x + at.w - s.place.x - s.place.w) <= 1;
  return { full, side: own, saw: g ? `the ${g.n} answers ${own} ${g.x}+${g.w} | frame ${frame}: ${show(s)}` : `${frame}: ${show(s)}` };
}
/** A step that can't be done is red by itself; the steps after it still run. */
async function step(say: Say, what: string, run: () => Promise<void>) {
  try { await run(); } catch (e) { say.is(false, what, "the step can be done", String(e).replace(/\s+/g, " ").slice(0, 400)); }
}

for (const width of WIDTHS) for (const part of ["yes-no", "choice", "multi-select", "picture-answers", "headline", "slider"])
  jobs.push({ name: `T338 not saved yet: ${part} ${width}`, part, address: address(part), async run(r, say) {
    await openWith(r, clean(r));
    const before = kept(await r.component());
    say.say(await small(r) || "NOT HERE: the panel of this part has no 'Width Small'");
    // No room at this width: said, not red, and the other width is judged in its stead, so that the trial never proves nothing.
    const judge = async (what: string, choice: string, read: (w: number) => Promise<Stand>) => {
      for (const w of [width, ...WIDTHS.filter(w => w !== width)]) {
        const at = sideOf(await read(w), part);
        if (!at.full) { say.is(at.side === choice, `${what} ${w}`, choice, at.saw); return; }
        say.say(`${what} ${w} | NOT PROVEN, NO ROOM: the part is as wide as its place | saw ${at.saw}`);
      }
      say.is(false, what, "room to move at one width at least", "no room at " + WIDTHS.join(" and "));
    };
    for (const choice of ["Right", "Left"]) await step(say, `${choice}, not saved`, async () => {
      await back(r); await r.pick(choice);
      say.is(await picked(r) === choice, `${choice}, not saved: picked`, choice, await picked(r));
      await judge(`${choice}, not saved: canvas`, choice, w => r.drawnAs(w, s => { const at = sideOf(s, part); return at.full || at.side === choice; }));
      const stored = kept(await r.component());
      say.is(isDeepStrictEqual(stored, before), `${choice}: nothing is saved yet`, before, stored);
    });
    await step(say, "Left, saved", async () => {
      await r.save(false);
      say.say("Left, saved: stored " + JSON.stringify(kept(await r.component())));
      await judge("Left, saved: visitor", "Left", w => r.page(w));
    });
  } });

/** The picker 'Different here' names the element the rows of the newer panel write on. */
const picker = (r: Placed) => r.entryBox.locator("[data-here-role]").first();

for (const width of WIDTHS) for (const first of [false, true]) for (const part of ["choice", "multi-select", "picture-answers"])
  jobs.push({ name: `T338 one Undo${first ? ", first edit" : ""}: ${part} ${width}`, part, address: address(part), async run(r, say) {
    await openWith(r, clean(r));
    const own = await picker(r).inputValue(), old = { [own]: { "place.align": "end" } };
    const undoer = Object.assign(r, { openMenu: AlignRow.prototype.openMenu }) as unknown as AlignRow;
    for (const choice of ["Centre", "Not set"]) {
      const round = `${choice}, ${first ? "the first edit" : "after Width Small"}`;
      await step(say, round, async () => {
        await openWith(r, clean(r, c => { c.look = structuredClone(old); }));
        const saved = kept(await r.component());
        say.is(isDeepStrictEqual(saved.look, old) && !saved.layout, `${round}: saved before`, { look: old, layout: null }, saved);
        await back(r);
        const offers = await r.choices();
        if (!offers.includes(choice)) { say.say(`NOT HERE: '${choice}' is not among ${offers.join(" / ")}`); return; }
        if (!first) { say.is(await small(r), `${round}: Width Small can be pressed`, "yes", "see the panel"); await back(r); }
        const was = await draft(r), shown = await picked(r), drawn = await r.drawn(width);
        if (!first) say.is(JSON.stringify(was.size) === '{"width":"s"}' && isDeepStrictEqual(was.look, old), `${round}: before the pick`, { size: { width: "s" }, look: old }, was);
        await back(r); await r.pick(choice);
        const after = await draft(r);
        say.is(!isDeepStrictEqual(after, was), `${round}: the pick changed something`, "another state than before", after);
        const on = await r.p.evaluate(() => [...(globalThis as any).document.querySelectorAll("[data-studio-act=undo]")].some((b: any) => !b.disabled));
        say.is(on, `${round}: Undo is on after the pick`, "on", on ? "on" : "grey");
        const no = await AlignRow.prototype.step.call(undoer, "undo");
        say.is(!no, `${round}: one Undo can be pressed`, "yes", no || "yes");
        const now = await draft(r);
        say.is(isDeepStrictEqual(now, was), `${round}: one Undo, what the editor holds`, was, now);
        const again = await picked(r);
        say.is(again === shown, `${round}: one Undo, picked`, shown || "none", again || "none");
        const canvas = await r.drawnAs(width, s => same(s, drawn));
        say.is(same(canvas, drawn), `${round}: one Undo, canvas ${width}`, show(drawn), show(canvas) + " " + differs(drawn, canvas));
        if (!await r.saveButton.isDisabled()) await r.save(false);
        const stored = kept(await r.component());
        say.is(isDeepStrictEqual(stored, was), `${round}: saved after the Undo`, was, stored);
      });
    }
  } });

/** Sets 'Different here' to an element and brings its row 'Alignment' in sight. */
async function element(r: Placed, role: string): Promise<boolean> {
  await back(r);
  if (await picker(r).inputValue() !== role) { await picker(r).selectOption(role); await settle(r.p); await r.p.waitForTimeout(500); }
  const found = await r.folds(async () => await r.look("place.align").count() > 0);
  r.seenAt = found ? "look:place.align" : "";
  return found;
}
/** 'Right' as this element's row words it. */
const RIGHT = /^(Right|End)$/;

const OTHER: Record<string, (roles: string[]) => string | undefined> = {
  "Answer text": roles => roles.find(x => x === "answer_text"),
  "Answer picture or tick": roles => roles.find(x => x === "answer_picture") ?? roles.find(x => x === "answer_tick"),
};
for (const width of WIDTHS) for (const which of [...Object.keys(OTHER), "any"]) for (const part of which === "any" ? ["picture"] : ["choice", "multi-select", "picture-answers"])
  jobs.push({ name: `T338 another element: ${part} ${width}${which === "any" ? "" : ", " + which}`, part, address: address(part), async run(r, say) {
    await openWith(r, clean(r, c => { c.design_overrides = { ...c.design_overrides, size: { ...c.design_overrides?.size, width: "s" } }; }));
    // 'Different here' as a person finds it: in sight, or in a fold that opens.
    const seen = await picker(r).count() > 0 && await r.folds(() => picker(r).isVisible());
    const own = seen ? await picker(r).inputValue() : "", roles = seen ? await picker(r).locator("option").evaluateAll((os: any[]) => os.map(o => o.value as string)) as string[] : [];
    // The parts with answers must offer it; of a Picture it is told.
    if (which !== "any") say.is(seen, "'Different here' is in sight", "yes", seen ? "yes" : "no");
    if (!seen) { say.say("NOT HERE: with every fold open no 'Different here' is in sight, so a person can't set it to another element"); return; }
    say.say(`the part's own element ${own}; offered ${roles.join(" ")}`);
    const found = OTHER[which]?.(roles), wanted = which === "any" ? roles.filter(x => x !== own) : found ? [found] : [];
    let tried = 0;
    for (const role of wanted) {
      if (tried) break;
      await step(say, role, async () => {
        const right = await element(r, role) ? (await r.choices()).find(o => RIGHT.test(o)) : undefined;
        if (!right) { say.say(`NOT HERE: ${role} offers no 'Alignment' with a right side`); return; }
        tried++;
        const start = await r.drawn(width), visitor = await r.page(width);
        const still = (a: Stand, b: Stand) => [a.part.x - b.part.x, a.part.w - b.part.w, a.place.x - b.place.x, (a.answers?.x ?? 0) - (b.answers?.x ?? 0), (a.answers?.w ?? 0) - (b.answers?.w ?? 0)].every(n => Math.abs(n) <= 1);
        const says = (s: Stand) => sideOf(s, part).saw;
        await element(r, role); await r.pick(right);
        const canvas = await r.drawnAs(width, s => still(s, start));
        say.is(still(canvas, start), `${role} ${right}: the part doesn't move, canvas ${width}`, says(start), says(canvas));
        await r.save(false);
        const stored = await r.component(), look = (c: Obj) => (c.look?.[role] ?? {})["place.align"] ?? "nothing";
        say.is(!stored.layout?.align, `${role} ${right}: nothing in layout.align`, "nothing", stored.layout?.align ?? "nothing");
        say.is(look(stored) === "end", `${role} ${right}: stored in its own look`, "end", `${look(stored)} | all: ${JSON.stringify(aligns(stored))}`);
        const page = await r.page(width);
        say.is(still(page, visitor), `${role} ${right}: the part doesn't move, visitor ${width}`, says(visitor), says(page));
        await r.reload();
        const seen = await element(r, role) ? (await r.picked()).join() : "no Alignment in sight";
        say.is(seen === right, `${role} ${right}: picked after the reload`, right, seen);
        const found = await element(r, own);
        say.is(found, `${own}: its 'Alignment' is there`, "yes", found ? "yes" : "no");
        if (!found) return;
        await r.pick("Left"); await r.save(false);
        const both = await r.component();
        say.is(look(both) === "end", `then ${own} Left: ${role} is still stored`, "end", `${look(both)} | all: ${JSON.stringify(aligns(both))}`);
      });
    }
    if (which === "Answer text") say.is(tried > 0, "Answer text has an 'Alignment'", "yes", tried ? "yes" : "no");
    else if (!tried) say.say("NOT HERE: no such element with an 'Alignment' is offered: " + (wanted.join(" ") || "none of the kind"));
  } });
register(jobs);
