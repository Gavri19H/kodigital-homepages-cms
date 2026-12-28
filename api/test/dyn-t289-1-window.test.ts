// T289.1 rows 3 and 4: the window of an offer rule, at 390 and 1280. What is picked is stored once and shown again; a refused Save keeps all.
// From the page of the order alone. Every trial has its own world; its planted faults are read by the same checks in the same trial.
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { noteBreak } from "./helpers/cms-design";
import { check, planted, withEvidence, type Here } from "./helpers/dyn-t249";
import { LONG, LONG_OFFER, LINE, REFUSED, addCondition, box, cancel, edit, here, lineFault, more, newRule, pick, pickOffer, pickType, saveRule, setMore, shows, storedFault, type, wanted, world, type Shown, type World289 } from "./helpers/dyn-t289";

const differ = (got: Shown, want: Shown) => (Object.keys(want) as (keyof Shown)[]).filter(k => got[k] !== want[k]).map(k => `${k} shows ${got[k]}, not ${want[k]}`).join("; ");
const NO_REDIRECT = { when: "not there", sees: "not there", seconds: "not there", offer: "not there", percent: "not there" };

async function trial(row: string, width: number, body: (h: Here, w: World289, red: (what: string, says: string) => void, plant: (what: string, own: RegExp, says: string) => void) => Promise<void>) {
  const w = await world();
  try {
    const h = await here(w, width), reds: string[] = [];
    await withEvidence(h.p, row.replace(/ /g, "-"), async () => {
      await body(h, w, (what, says) => { if (says) reds.push(`${what}: ${says}`); }, (what, own, says) => { console.log(`T289 | plant | ${row} ${width} | ${what} | ${says || "NOT SEEN"}`);
        if (!own.test(says)) reds.push(`planted fault not seen: ${what}; the check said: ${says || "nothing"}`); else noteBreak("T289.1", `${row} ${width}: ${what}`, says); });
      expect(reds, `${row} at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}
/** A fault put into the store, read, and taken out again. */
function inStore(w: World289, sql: string, read: () => string): string { w.s.db.exec("SAVEPOINT plant"); try { w.s.db.exec(sql); return read(); } finally { w.s.db.exec("ROLLBACK TO plant; RELEASE plant"); } }

async function stored(row: string, width: number, redirect: boolean) {
  await trial(row, width, async (h, w, red, plant) => {
    const { p } = h;
    await newRule(p); await type(p, "Rule name", "Autumn"); await type(p, "Priority", 5); await pickType(p, redirect ? "Redirect to offer" : "Disqualification");
    if (redirect) { await pick(p, "When to redirect", "After the offer"); await type(p, "Seconds", 7); await pick(p, "Visitor sees", "Animation"); await pickOffer(p, w.offers.long); await type(p, "Redirect %", 50); }
    await pick(p, "Match", "Match any"); await addCondition(p); if (!redirect) await pick(p, "Status", "Disabled");
    await saveRule(h);
    const want = await wanted(w, "Autumn", redirect ? "redirect_direct_offer" : "disqualification", 5, { match_mode: "any", status: redirect ? "active" : "disabled",
      ...(redirect ? { target_offer_id: w.offers.long, redirect_pct: 50, redirect_show_seconds: 7, redirect_display: "animation" } : {}) });
    const read = () => storedFault(w, want); red("stored", read());
    const form: Shown = { more: redirect ? "closed" : "open", name: "Autumn", priority: "5", type: redirect ? "Redirect to offer" : "Disqualification", match: "Match any", status: redirect ? "Active" : "Disabled",
      conditions: "utm_source eq winter", ...(redirect ? { when: "After the offer", sees: "Animation", seconds: "7", offer: LONG_OFFER, percent: "50" } : NO_REDIRECT) };
    await h.load(); await edit(h, "Autumn"); red("Edit after the reload", differ(await shows(h, w), form));
    const before = JSON.stringify(w.rules()), from = h.log.length;
    await pick(p, "Match", "Match all"); await cancel(p);
    red("Match all, then Cancel", [h.writes(from).length ? `sent ${JSON.stringify(h.writes(from))}` : "", JSON.stringify(w.rules()) === before ? "" : "the store has changed: " + read()].filter(Boolean).join("; "));
    await edit(h, "Autumn"); red("Edit after Cancel", differ(await shows(h, w), form));

    const set = (sql: string) => inStore(w, `UPDATE leadgen_funnel_rules SET ${sql} WHERE rule_name = 'Autumn'`, read);
    plant("Match stored as all", /match_mode is stored as "all", not "any"/, set("match_mode = 'all'"));
    const columns = Object.keys(w.rules()[0]!).filter(k => k !== "id"), copy = columns.map(k => k === "public_id" ? "public_id || 'x'" : k);
    plant("the rule stored twice", /Autumn is stored 2 times, not once/, inStore(w, `INSERT INTO leadgen_funnel_rules (${columns.join()}) SELECT ${copy.join()} FROM leadgen_funnel_rules WHERE rule_name = 'Autumn'`, read));
    if (redirect) plant("Animation stored as banner", /redirect_display is stored as "banner", not "animation"/, set("redirect_display = 'banner'"));
    else {
      plant("Status Active", /status is stored as "active", not "disabled"/, set("status = 'active'"));
      if (await more(p) === "none") red("the fold More", "the window has none, so its planted fault can't be tried");
      else { await setMore(p, false); plant("More closed for the Disabled one", /more shows closed, not open/, differ(await shows(h, w), form)); await setMore(p, true); }
    }
    red("after the planted faults are out again", [read(), differ(await shows(h, w), form)].filter(Boolean).join("; "));
  });
}

async function refused(width: number) {
  await trial("row 4", width, async (h, w, red, plant) => {
    const { p } = h; expect(LINE).toBe(REFUSED);
    await edit(h, LONG); await type(p, "Rule name", "Autumn two"); const typed = await shows(h, w);
    check(typed.name === "Autumn two", "the new name in its box", typed);
    await w.elsewhere(w.long, { priority: 9 }); const before = JSON.stringify(w.rules());
    await saveRule(h, "412");
    const kept = async () => differ(await shows(h, w), typed), store = () => { const r = w.one(w.long)!;
      return [JSON.stringify(w.rules()) === before ? "" : "something from this window is stored", r.rule_name === LONG ? "" : `the name is stored as ${r.rule_name}`, r.priority === 9 ? "" : `Priority is stored as ${r.priority}, not 9`].filter(Boolean).join("; "); };
    red("the line", await lineFault(p)); red("what was typed", await kept()); red("the store", store());
    if (await p.locator("[data-t249-line]").count()) plant("the line above the buttons", /isn't under the buttons: -\d/, await planted(p,
      `const b = button("Save rule").parentElement, home = line.parentElement, after = line.nextSibling; b.parentElement.insertBefore(line, b); back.push(() => home.insertBefore(line, after))`, () => lineFault(p)));
    await box(p, "Rule name");
    plant("a typed name lost", new RegExp(`name shows ${LONG}, not Autumn two`), await planted(p, `const n = document.querySelector("#lg-frr-name"), old = n.value; n.value = ${JSON.stringify(LONG)}; back.push(() => { n.value = old; })`, kept));
    red("after the planted faults are out again", [await lineFault(p), await kept(), store()].filter(Boolean).join("; "));
  });
}

describe.skipIf(!hasSqlite)("T289.1 the window of an offer rule", () => {
  for (const width of [390, 1280]) describe(`${width}px`, () => {
    it(`T289.1 row 3 ${width}: Autumn, Disabled, is stored once as picked and shown again, More open`, () => stored("row 3", width, false), 120_000);
    it(`T289.1 row 3 redirect ${width}: Autumn, Active, a redirect after the offer, is stored once as picked and shown again, More closed`, () => stored("row 3 redirect", width, true), 120_000);
    it(`T289.1 row 4 ${width}: a refused Save keeps the window and all in it, the line under the buttons, nothing stored`, () => refused(width), 120_000);
  });
});
