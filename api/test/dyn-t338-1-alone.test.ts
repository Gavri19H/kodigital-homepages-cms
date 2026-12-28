// T338.1, each part ALONE on its screen and narrower than its place: every choice of Alignment from the panel to the canvas, the store and the visitor.
import { it } from "vitest";
import { world, type Obj } from "./helpers/dyn-t226-page";
import { aligns, changed, closeRow, holds, openRow, PARTS, side, TOKEN, type AlignRow, type Part, type Place } from "./helpers/dyn-t338-table";

const N = JSON.stringify, WIDTHS = [390, 1280];
function lines(name: string) {
  const wrong: string[] = [], put = (s: string) => process.stdout.write(`T338 | ${name} | ${s}\n`);
  return { wrong,
    is(what: string, wanted: string, saw: string, ok: boolean) { put(`${ok ? "" : "WRONG: "}${what} | wanted ${wanted} | saw ${saw}${ok ? " | ok" : ""}`); if (!ok) wrong.push(what + ": wanted " + wanted + ", saw " + saw); },
    note: put };
}
type Lines = ReturnType<typeof lines>;
type Drawn = Record<string, Place>;
const says = (p: Place) => `${side(p)} (left ${p.left}, right ${p.right}, part ${p.w} of ${p.of}; ${p.by})`;
const all = (d: Drawn) => Object.entries(d).map(([k, p]) => k + " " + says(p)).join("; ");
const alike = (a: Drawn, b: Drawn) => Object.entries(b).every(([k, p]) => a[k] && Math.abs(a[k]!.left - p.left) <= 1 && Math.abs(a[k]!.right - p.right) <= 1);
async function draw(r: AlignRow, where: "canvas" | "visitor"): Promise<Drawn> {
  const out: Drawn = {};
  for (const w of WIDTHS) out[where + " " + w] = await r.stands(where, w);
  return out;
}
/** Each place on its own line. A part as wide as its place has no room to move: said, never red. */
function standsAt(t: Lines, step: string, choice: string, d: Drawn, body?: Obj) {
  const beside = body ? " | stored then " + holds(body) : "";
  for (const [where, p] of Object.entries(d)) {
    if (side(p) === "no room") t.note(`${step}, ${where} | NOT PROVEN, NO ROOM: the part is as wide as its place | saw ${says(p)}${beside}`);
    else t.is(`${step}, ${where}`, choice, says(p) + beside, side(p) === choice);
  }
}
/** Stored once, wherever that is (it is printed; a place that moves nothing is red by where the part stands). The choice that stands picked with nothing stored may stay unstored. */
function storedOnce(t: Lines, step: string, choice: string, first: string[], base: Obj, now: Obj) {
  const at = aligns(now, base), places = Object.entries(at), token = TOKEN[choice], byItself = first.includes(choice);
  const saw = places.map(([k, v]) => `${k} ${v}`).join(" and ") || "nothing";
  t.is(step + ", stored once", token ? `"${token}" in one place${byItself ? ", or nothing (it stands picked with nothing stored)" : ""}` : "nothing", saw,
    token ? places.length === 1 && places[0]![1] === N(token) || byItself && !places.length : !places.length);
  const other = changed(base, now).filter(c => !/(^|\.)(layout\.align|place\.align(@\w+)?): /.test(c));
  t.is(step + ", nothing else", "nothing else changed in the store", other.length ? other.join(", ").slice(0, 400) : "nothing", !other.length);
}
/** The panel names what is drawn, or picks nothing. */
function names(t: Lines, step: string, picked: string[], d: Drawn) {
  const free = Object.values(d).filter(p => side(p) !== "no room");
  t.is(step + ", the panel names what is drawn", "none picked, or the drawn side", `picked ${N(picked)}, drawn ${all(d)}`,
    !picked.length || picked.length === 1 && (picked[0] === "Auto" || free.every(p => side(p) === picked[0])));
}
async function begin(t: Lines, r: AlignRow, one: Part) {
  const offers = await r.offers(), choices = one.offers ?? ["Left", "Centre", "Right"];
  t.note(`the panel offers ${N(offers)} | ${r.seenAt === "look" ? "in the newer panel's own row place.align, fold Position" : r.seenAt ? "at " + r.controlId : "no Alignment in sight"}`);
  // The newer row has no 'Auto' of a Picture: printed only, the page leaves 'Auto' alone.
  const wanted = (one.offers ?? ["Left", "Centre", "Right"]).filter(o => o !== "Auto" || r.seenAt !== "look");
  if (one.offers?.includes("Auto") && !offers.includes("Auto")) t.note("NOT HERE: 'Auto' is not among the choices a person sees");
  t.is("Alignment can be picked", N(wanted), N(offers), !!r.seenAt && wanted.every(o => offers.includes(o)) && (one.part !== "trust" || !offers.includes("Right")));
  if (!r.seenAt) return null;
  if (one.content) t.note("measured: what stands in the badges, inside the part (After 2)");
  else {
    const how = await r.narrow();
    if (!r.seenAt) { t.is("Alignment after the Width is saved", "still in the panel", "gone", false); return null; }
    const came = Object.entries(aligns(await r.f.read()));
    if (came.length) t.note(`stored before the first press: ${came.map(([k, v]) => k + " " + v).join(", ")}`);
    t.note(how ? `made narrower: ${how}` : "NOT HERE: the panel of this part has no Width to press; it is measured as it stands");
  }
  return { choices: choices.filter(c => offers.includes(c)), base: await r.f.read(), first: await r.picked() };
}
async function each(t: Lines, step: string, run: () => Promise<void>) {
  try { await run(); } catch (e) { t.is(step, "the step can be done", String(e).replace(/\s+/g, " ").slice(0, 400), false); }
}
function trial(one: Part, title: string, run: (t: Lines, r: AlignRow) => Promise<void>, align?: string) {
  const name = `T338.1-${one.n} ${one.part}: ${title}`;
  it(name, async () => {
    const t = lines(name), w = await world(["part-" + one.part]);
    try {
      await each(t, "the screen", async () => {
        const r = await openRow(w, one, align);
        try { await run(t, r); } finally { await closeRow(r); }
      });
    } finally { await w.close(); }
    if (t.wrong.length) throw new Error(`${name}: ${t.wrong.length} wrong\n` + t.wrong.join("\n"));
  }, 150000);
}

for (const one of PARTS) {
  // Two rows of the list are the same Headline control: -4 begins with nothing stored, -5 with Right stored before.
  trial(one, "choices alone 390 and 1280", async (t, r) => {
    const s = await begin(t, r, one);
    if (!s) return;
    // Begun with Right stored: 'Centre' may still take the setting out of the store (decision 11). Judged is that it is shown and drawn in the middle after the reload.
    if (one.n === 5) s.first = ["Centre"];
    for (const choice of s.choices) await each(t, choice, async () => {
      await r.pick(choice);
      const now = await r.picked();
      t.is(choice + " pressed, picked", N([choice]), N(now), now.join() === choice);
      const canvas = await draw(r, "canvas");
      if (choice !== "Auto") standsAt(t, choice + " pressed", choice, canvas); else t.note("Auto pressed, left alone | saw " + all(canvas));
      const body = await r.save(false);
      storedOnce(t, choice + " saved", choice, s.first, s.base, body);
      const visitor = await draw(r, "visitor");
      if (choice !== "Auto") standsAt(t, choice + " saved", choice, visitor, body); else t.note("Auto saved, left alone | saw " + all(visitor));
      await r.reload();
      const again = await r.picked(), after = await draw(r, "canvas");
      t.is(choice + " after the reload, picked", N([choice]), N(again), again.join() === choice);
      t.is(choice + " after the reload, drawn as before it", all(canvas), all(after), alike(canvas, after));
      if (choice !== "Auto") standsAt(t, choice + " after the reload", choice, after);
    });
  }, one.n === 5 ? "end" : undefined);

  trial(one, "back 390 and 1280", async (t, r) => {
    const s = await begin(t, r, one);
    if (!s) return;
    const before = await draw(r, "canvas"), seen = await draw(r, "visitor");
    names(t, "nothing stored", s.first, { ...before, ...seen });
    if (one.part === "tick-box") t.is("nothing stored, picked", "none", N(s.first), !s.first.length);
    const a = s.choices.find(c => c !== "Auto" && !s.first.includes(c) && Object.values(before).some(p => side(p) !== c)) ?? s.choices[0]!;
    const asBefore = async (step: string) => {
      const now = await r.picked(), d = await draw(r, "canvas");
      t.is(step + ", picked", N(s.first), N(now), N(now) === N(s.first));
      t.is(step + ", drawn", all(before), all(d), alike(before, d));
    };
    const onlyThis = async (step: string) => {
      const left = changed(s.base, await r.save(false));
      t.is(step + ", saved: only this change gone", "the store as before the first press", left.join(", ").slice(0, 400) || "the same", !left.length);
      const d = await draw(r, "visitor");
      t.is(step + ", the visitor", all(seen), all(d), alike(seen, d));
    };
    await each(t, "Undo and Redo", async () => {
      await r.pick(a);
      const pressed = await draw(r, "canvas"), no = await r.step("undo");
      t.is("Undo can be pressed after " + a, "yes", no || "yes", !no);
      if (no) return;
      await asBefore("Undo");
      const none = await r.step("redo");
      t.is("Redo can be pressed", "yes", none || "yes", !none);
      if (none) return;
      const now = await r.picked(), d = await draw(r, "canvas");
      t.is("Redo, picked", N([a]), N(now), now.join() === a);
      t.is("Redo, drawn", all(pressed), all(d), alike(pressed, d));
      storedOnce(t, "Redo saved", a, s.first, s.base, await r.save(false));
    });
    await each(t, "Reset", async () => {
      await r.seed(s.base); await r.reload();
      await r.pick(a); await r.save(false);
      if (!await r.control.count()) await r.open();
      const reset = r.control.locator("button").filter({ visible: true }).and(r.p.getByRole("button", { name: /^(Reset|Back to)/ })).first();
      if (await reset.count()) { await reset.click(); await asBefore("Reset"); await onlyThis("Reset"); return; }
      t.note("NOT HERE: no Reset stands at this control; the way back is Undo");
      const no = await r.step("undo");
      if (no) { t.note("NOT HERE: Undo after a Save: " + no); return; }
      await asBefore("Undo after the Save"); await onlyThis("Undo after the Save");
    });
  });

  trial(one, "saved before 390 and 1280", async (t, r) => {
    const s = await begin(t, r, one);
    if (!s) return;
    const sides = s.choices.filter(c => c !== "Auto");
    for (const old of [...sides, "unknown"]) await each(t, "saved before: " + old, async () => {
      const body = structuredClone(s.base), c = body.content_json.components[1];
      c.layout = { ...c.layout, align: TOKEN[old] ?? "obsolete" };
      r.put(body); await r.reload();
      const picked = await r.picked(), d = { ...await draw(r, "canvas"), ...await draw(r, "visitor") };
      if (old === "unknown") names(t, "saved before: an unknown value", picked, d);
      else {
        t.is(`saved before: ${old}, picked`, N([old]), N(picked), picked.join() === old);
        standsAt(t, "saved before: " + old, old, d);
      }
      const next = sides[(sides.indexOf(old) + 1) % sides.length]!;
      if (!await r.control.count()) await r.open();
      await r.pick(next);
      const now = await r.save(false);
      storedOnce(t, `${next} in place of ${old}`, next, s.first, s.base, now);
      standsAt(t, `${next} in place of ${old}, saved`, next, { "visitor 390": await r.stands("visitor", 390) }, now);
    });
  });
}
