// T338, test C, part 1 and 2: Alignment with nothing stored, and every choice with the part in a row.
// Case 5 is case 4's control on the same part: there the Title stands second in the row.
import { isDeepStrictEqual } from "node:util";
import { aligns, badge, body, differs, CASES, openWith, plainPicture, register, same, show, stands, STORED, WIDTHS, type Form, type Job, type Stand } from "./helpers/dyn-t338-row";
import type { Obj } from "./helpers/dyn-t226-page";

const without = (c: Obj) => { const drop = (o: any): any => {
    if (!o || typeof o !== "object" || Array.isArray(o)) return o;
    const left = Object.entries(o).filter(([k]) => !/^place\.align(@|$)/.test(k)).map(([k, v]) => [k, drop(v)] as const).filter(([, v]) => !(v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length));
    return Object.fromEntries(left);
  };
  const o = structuredClone(c); if (o.layout) delete o.layout.align; return drop(o) as Obj; };
const from = (part: string, clean: Obj) => part === "trust" ? badge(clean) : clean;
const jobs: Job[] = [];
/** Parts that have room to move in a row on the start version, by width: "no room" there means the place lost its side, and is red. */
const ROOM: Record<string, readonly number[]> = { highlight: [390, 1280], number: [390] };

for (const [n, part, address] of CASES) {
  const inRow: Form = n === 5 ? "row, second" : "row";
  jobs.push({ name: `T338.1-${n} ${part}: nothing stored 390 1280`, part, address, async run(r, say) {
    for (const form of ["alone", inRow] as const) {
      // Alone it is narrower than its place (a width stored, no alignment), so that it can stand somewhere.
      const width = form === "alone" ? { width: "m" } : {}, b = body(part, form, from(part, r.f.clean), width);
      await openWith(r, b);
      const stored = await r.component(), has = await r.control.count();
      say.is(has === 1, `${form}: the control is there`, 1, has);
      if (!has) continue;
      const choices = await r.choices(), picked = await r.picked();
      say.say(`${form}: choices offered ${choices.join(" / ")} (${r.seenAt})`);
      say.is(part === "tick-box" ? !picked.length : picked.length <= 1, `${form}: picked`, part === "tick-box" ? "none" : "one or none", picked);
      const plain: Record<string, Stand> = {};
      for (const w of WIDTHS) { plain[w] = await r.page(w); say.say(`${form}: drawn ${w} | ${show(plain[w]!)} | stands ${stands(plain[w]!).join(", ") || "elsewhere"}`); }
      const now = await r.component();
      say.is(isDeepStrictEqual(now, stored) && !Object.keys(aligns(now)).length && !r.replies.asked.length, `${form}: opening stores nothing`,
        "no request, no alignment", { align: aligns(now), requests: r.replies.asked.length });
      const token = STORED[picked[0] ?? ""];
      if (!token) { say.say(`${form}: nothing to compare, picked ${picked[0] ?? "none"}`); continue; }
      // What is named as picked must be the drawing: the same section with that choice stored draws the same.
      await r.seed(body(part, form, from(part, r.f.clean), { ...width, align: token }));
      for (const w of WIDTHS) { const s = await r.page(w); say.is(same(plain[w]!, s), `${form}: ${picked[0]} is what the page draws ${w}`, "as with it stored: " + show(s), show(plain[w]!) + " " + differs(plain[w]!, s)); }
    }
  } });
}

for (const width of WIDTHS) for (const [n, part, address] of CASES) {
  jobs.push({ name: `T338.1-${n} ${part}: in a row ${width}`, part, address, async run(r, say) {
    await openWith(r, body(part, n === 5 ? "row, second" : "row", part === "picture" ? plainPicture(r.f.clean) : from(part, r.f.clean)));
    const choices = await r.choices();
    say.say(`choices offered ${choices.join(" / ")} (${r.seenAt})`);
    // Does it fill its cell even when aligned? Then its own Width makes it narrower, once. A Picture always, and it must have room then.
    if (choices.includes("Left")) {
      await r.pick("Left"); await r.save();
      if (part === "picture" || stands(await r.page(width))[0] === "no room") {
        const done = await r.narrow(), s = await r.page(width);
        if (part === "picture") say.is(done && stands(s)[0] !== "no room", `narrower than its place ${width}`, "room to move", `${done || "no Width"}: ${show(s)}`);
        else say.say(`filled its cell; ${done || "no Width of its own to make it narrower"}; now ${stands(s)[0] === "no room" ? "it still fills its place" : "it has room"}: ${show(s)}`);
      }
    }
    const start = without(await r.component());
    const wanted = part === "trust" ? ["Left", "Centre"] : ["Left", "Centre", "Right"];
    say.is(wanted.every(c => choices.includes(c)) && (part !== "trust" || choices.length === 2), "the choices", wanted, choices);
    const hasRoom = !!ROOM[part]?.includes(width);
    for (const choice of wanted.filter(c => choices.includes(c))) {
      const right = (s: Stand) => { const at = stands(s); return at.includes(choice) || !hasRoom && at[0] === "no room"; };
      const judge = (where: string, s: Stand) => say.is(right(s), `${choice}: ${where} ${width}`, choice + (hasRoom ? ", with room to move as on the start version" : ""), `${stands(s).join(", ").replace("no room", "no room, it fills its place") || "elsewhere"}: ${show(s)}`);
      // Pressed once more a choice goes back, so one that already stands picked is not pressed again.
      if ((await r.picked()).join() !== choice) await r.pick(choice);
      const canvas = await r.drawnAs(width, right);
      judge("canvas", canvas);
      if (!await r.saveButton.isDisabled()) await r.save();
      const stored = await r.component();
      say.is(isDeepStrictEqual(Object.values(aligns(stored)), [STORED[choice]]) && isDeepStrictEqual(without(stored), start), `${choice}: stored once`, STORED[choice], { ...aligns(stored), elsewhere: !isDeepStrictEqual(without(stored), start) });
      const page = await r.page(width);
      judge("visitor", page);
      await r.reload();
      const picked = await r.picked();
      say.is(isDeepStrictEqual(picked, [choice]), `${choice}: picked after the reload`, [choice], picked);
      const again = await r.drawnAs(width, s => same(s, canvas));
      say.is(same(again, canvas), `${choice}: canvas after the reload ${width}`, show(canvas), show(again) + (same(again, canvas) ? "" : " DIFFERS IN " + differs(canvas, again)));
    }
  } });
}
register(jobs);
