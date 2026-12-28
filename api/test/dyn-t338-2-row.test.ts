// T338, test C, part 1 and 2: Alignment with nothing stored, and every choice with the part in a row.
// Case 5 is case 4's control on the same part: there the Title stands second in the row.
import { isDeepStrictEqual } from "node:util";
import { body, CASES, openWith, register, same, show, stands, STORED, WIDTHS, type Form, type Job, type Stand } from "./helpers/dyn-t338-row";
import type { Obj } from "./helpers/dyn-t226-page";

const without = (c: Obj) => { const o = structuredClone(c); if (o.layout) { delete o.layout.align; if (!Object.keys(o.layout).length) delete o.layout; } return o; };
const jobs: Job[] = [];

for (const [n, part, address] of CASES) {
  const inRow: Form = n === 5 ? "row, second" : "row";
  jobs.push({ name: `T338.1-${n} ${part}: nothing stored 390 1280`, part, address, async run(r, say) {
    for (const form of ["alone", inRow] as const) {
      // Alone it is narrower than its place (a width stored, no alignment), so that it can stand somewhere.
      const width = form === "alone" ? { width: "m" } : {}, b = body(part, form, r.f.clean, width);
      await openWith(r, b);
      const stored = await r.component(), has = await r.control.count();
      say.is(has === 1, `${form}: the control is there`, 1, has);
      if (!has) continue;
      const choices = await r.choices(), picked = await r.picked();
      say.say(`${form}: choices offered ${choices.join(" / ")}`);
      say.is(part === "tick-box" ? !picked.length : picked.length <= 1, `${form}: picked`, part === "tick-box" ? "none" : "one or none", picked);
      const plain: Record<string, Stand> = {};
      for (const w of WIDTHS) { plain[w] = await r.page(w); say.say(`${form}: drawn ${w} | ${show(plain[w]!)} | stands ${stands(plain[w]!).join(", ") || "elsewhere"}`); }
      const now = await r.component();
      say.is(isDeepStrictEqual(now, stored) && now.layout?.align === undefined && !r.replies.asked.length, `${form}: opening stores nothing`,
        "no request, no alignment", { align: now.layout?.align ?? null, requests: r.replies.asked.length });
      const token = STORED[picked[0] ?? ""];
      if (!token) { say.say(`${form}: nothing to compare, picked ${picked[0] ?? "none"}`); continue; }
      // What is named as picked must be the drawing: the same section with that choice stored draws the same.
      await r.seed(body(part, form, r.f.clean, { ...width, align: token }));
      for (const w of WIDTHS) { const s = await r.page(w); say.is(same(plain[w]!, s), `${form}: ${picked[0]} is what the page draws ${w}`, "as with it stored: " + show(s), show(plain[w]!)); }
    }
  } });
}

for (const width of WIDTHS) for (const [n, part, address] of CASES) {
  jobs.push({ name: `T338.1-${n} ${part}: in a row ${width}`, part, address, async run(r, say) {
    await openWith(r, body(part, n === 5 ? "row, second" : "row", r.f.clean));
    const start = without(await r.component()), choices = await r.choices();
    say.say(`choices offered ${choices.join(" / ")}`);
    const wanted = part === "trust" ? ["Left", "Centre"] : ["Left", "Centre", "Right"];
    say.is(wanted.every(c => choices.includes(c)) && (part !== "trust" || choices.length === 2), "the choices", wanted, choices);
    for (const choice of wanted.filter(c => choices.includes(c))) {
      const right = (s: Stand) => { const at = stands(s); return at.includes(choice) || at[0] === "no room"; };
      const judge = (where: string, s: Stand) => say.is(right(s), `${choice}: ${where} ${width}`, choice, `${stands(s).join(", ") || "elsewhere"}: ${show(s)}`);
      await r.pick(choice);
      const canvas = await r.drawnAs(width, right);
      judge("canvas", canvas);
      await r.save();
      const stored = await r.component();
      say.is(stored.layout?.align === STORED[choice] && isDeepStrictEqual(without(stored), start), `${choice}: stored once`, STORED[choice], { layout: stored.layout, elsewhere: !isDeepStrictEqual(without(stored), start) });
      const page = await r.page(width);
      judge("visitor", page);
      await r.reload();
      const picked = await r.picked();
      say.is(isDeepStrictEqual(picked, [choice]), `${choice}: picked after the reload`, [choice], picked);
      const again = await r.drawnAs(width, s => same(s, canvas));
      say.is(same(again, canvas), `${choice}: canvas after the reload ${width}`, show(canvas), show(again));
    }
  } });
}
register(jobs);
