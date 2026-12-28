// T249.1: a rule of an auction's Offer rules, changed in two windows. Written from tasks/T249-tester.md alone, before any product code was read.
import { confirmRuleDelete } from "./helpers/s0-studio-question";
import { describe, expect, it } from "vitest";
import { SHORT as ROW_CONFLICT } from "./helpers/dyn-t342-a";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { noteBreak } from "./helpers/cms-design";
import { LINE, LOST, answers, check, countRows, here, inRow, inWindow, look, mark, nameBox, planted, reds, said, short, silent, until, withEvidence, world, type Here, type Rule, type World } from "./helpers/dyn-t249";

type Timing = "FIRST" | "MEANWHILE";
interface Place { key: string; what: string; at: "window" | "row"; there: Record<string, unknown>; stored: string; after?: string; type?: boolean; press(h: Here, name: string): Promise<unknown>; done: [string, string, number, "on" | "off"] | null }
const save = (h: Here) => inWindow(h.p, "Save rule").click();
const PLACES: Place[] = [
  { key: "a", what: "name / Priority 5", at: "window", type: true, there: { priority: 5 }, stored: "Winter, eligibility, 5, active", press: save, done: ["Winter two", "eligibility", 5, "on"] },
  { key: "b", what: "name / Disqualification", at: "window", type: true, there: { rule_type: "disqualification" }, stored: "Winter, disqualification, 1, active", press: save, done: ["Winter two", "disqualification", 1, "on"] },
  { key: "c", what: "Disable in the row / Priority 5", at: "row", there: { priority: 5 }, stored: "Winter, eligibility, 5, active", press: (h, n) => inRow(h.p, n, "Disable").click(), done: ["Winter", "eligibility", 5, "off"] },
  { key: "d", what: "Delete in the row / Priority 5", at: "row", there: { priority: 5 }, stored: "Winter, eligibility, 5, active", press: async (h, n) => { await inRow(h.p, n, "Delete").click(); await confirmRuleDelete(h.p, n); }, done: null },
  { key: "e", what: "Delete in the window / Priority 5", at: "window", type: true, there: { priority: 5 }, stored: "Winter, eligibility, 5, active", press: async (h, n) => { await inWindow(h.p, "Delete").click(); await confirmRuleDelete(h.p, n); }, done: null },
  { key: "f", what: "name / the name Snow", at: "window", type: true, there: { rule_name: "Snow" }, stored: "Snow, eligibility, 1, active", after: "Snow", press: save, done: ["Winter two", "eligibility", 1, "on"] },
];

const all = (w: World) => JSON.stringify(w.rules());
const same = (w: World) => check(JSON.stringify(w.one(w.renters)) === w.first.renters, "No renters never changes", w.one(w.renters));
function tell(what: string, h: Here) {
  const { w } = h;
  console.log(`T249 | ${what} | Winter before: ${short(w.first.winter)} -> after: ${short(w.one(w.winter))} | No renters before: ${short(JSON.parse(w.first.renters) as Rule)} -> after: ${short(w.one(w.renters))}\n` +
    h.writes().map(e => `T249 |   ${e.method} ${e.path} ${e.body ?? ""} If-Match ${e.match || "none"} -> ${e.status}`).join("\n"));
}

async function race(place: Place, timing: Timing, width: number, breaks: boolean) {
  const w = await world();
  try {
    const h = await here(w, width), { p } = h, window = place.at === "window", what = `place ${place.key} (${place.what}) | ${timing} | ${width}`;
    const line = window ? LINE : ROW_CONFLICT;
    const open = async (name: string) => {
      await h.load();
      expect(await silent(p, await reds(p)), "after a load").toBe("");
      expect((await look(p, ROW_CONFLICT)).count, "no stale row conflict after a load").toBe(0);
      if (window) await h.edit(name);
      if (place.type) await nameBox(p).fill("Winter two");
      return reds(p);
    };
    try { await withEvidence(p, `place-${place.key}-${timing}`, async () => {
      const before = await open("Winter");
      let theirs = "", failure: unknown;
      const there = async () => { await w.there(place.there); check(short(w.one(w.winter)) === place.stored, "set-up: there's change is stored", short(w.one(w.winter))); theirs = all(w); };
      if (timing === "FIRST") await there();
      else w.s.hook.gate = async ({ method, path, sql }) => {
        if (!/^(PATCH|PUT|POST|DELETE)$/.test(method) || !/\/rules\//.test(path) || !/^\s*(INSERT|UPDATE|REPLACE|DELETE)\b/i.test(sql)) return;
        w.s.hook.gate = null; // there's own request runs to its end before this statement
        try { await there(); } catch (e) { failure = e; throw e; }
      };
      for (const time of ["first", "second"]) {
        try { await h.send(() => place.press(h, "Winter"), "412"); }
        finally { if (failure) throw failure; check(theirs, "MEANWHILE: here's request changed nothing in the store, so there never came in between", h.writes()); }
        check(all(w) === theirs, `after the ${time} refusal stored is exactly there's change`, w.rules().map(short));
        expect(await said(p, line, place.at, before, place.type ? "Winter two" : undefined), `${what}, ${time} time`).toBe("");
        h.quiet();
      }
      if (breaks) await broken(h, place, before, theirs, line);
      const name = place.after ?? "Winter", fresh = await open(name);
      await h.send(() => place.press(h, name), "stored");
      const now = w.one(w.winter), got = now && [now.rule_name, now.rule_type, now.priority, now.status === "active" && now.enabled === 1 ? "on" : "off"];
      check(JSON.stringify(got ?? null) === JSON.stringify(place.done), "stored after the reload and one more press: " + JSON.stringify(place.done), got ?? null);
      expect(await until(p, () => silent(p, fresh), x => !x, 2000), "after the good press").toBe("");
      expect((await look(p, ROW_CONFLICT)).count, "no row conflict after the good press").toBe(0);
      same(w);
    }); } finally { tell(what, h); }
  } finally { await w.close(); }
}

/** Row 1 red when broken: a value of here's in the store, LINE hidden, LINE twice. */
async function broken({ p, w }: Here, place: Place, before: string[], theirs: string, line: string) {
  const row = `T249.1 row 1, place ${place.key}`, read = () => said(p, line, place.at, before, place.type ? "Winter two" : undefined);
  const put = (name: string) => w.s.db.prepare("UPDATE leadgen_funnel_rules SET rule_name = ? WHERE public_id = ?").run(name, w.winter);
  const name = String(w.one(w.winter)!.rule_name); put("Winter two"); const store = all(w); put(name); check(store !== theirs && all(w) === theirs, "the planted value is seen in the store", store);
  noteBreak(row, "here's name put into the store by hand", "stored is no longer exactly there's change");
  check(await mark(p, line), "LINE to plant a fault on", "none");
  for (const [what, code] of [["LINE hidden", `style(line, "visibility: hidden")`], ["LINE twice", `add(win && win.contains(line) ? win : document.body, '<p style="color:#c0392b">' + line.innerText + "</p>")`]] as const) {
    const red = await planted(p, code, read); check(red, what + " must be seen", red); noteBreak(row, what, red);
  }
  expect(await read(), "after the planted faults are out again").toBe("");
}

describe.skipIf(!hasSqlite)("T249.1 a rule changed in two windows", () => {
  for (const width of [1280, 390]) for (const place of PLACES) if (width === 1280 || "ac".includes(place.key))
    it(`row 1 place ${place.key} at ${width}: ${place.what}`, async () => {
      // The first red trial ends the case; so that each timing is seen red on the version before, half the cases begin with MEANWHILE.
      const order: Timing[] = ["ace".includes(place.key) === (width === 1280) ? "FIRST" : "MEANWHILE"]; order.push(order[0] === "FIRST" ? "MEANWHILE" : "FIRST");
      for (const [i, timing] of order.entries()) await race(place, timing, width, i === 0);
    }, 115_000);

  for (const width of [1280, 390]) {
    it(`row 2 alone at ${width}: a double click on Save rule and a second change, never reloaded`, async () => {
      const w = await world();
      try { const h = await here(w, width), { p } = h; try { await withEvidence(p, "row-2-alone", async () => {
        const count = countRows(w.s, "leadgen_funnel_rules"); await h.load(); const before = await reds(p);
        const step = async (from: string, to: string, press: () => Promise<unknown>, n: number) => {
          await h.edit(from); await nameBox(p).fill(to); await h.send(press, "stored");
          check(await until(p, () => nameBox(p).isVisible(), v => !v, 3000) === false, "the window closes after " + to, await reds(p));
          await p.waitForTimeout(400); const got = { name: w.one(w.winter)?.rule_name, requests: h.writes().length, writes: count() };
          check(got.name === to && got.requests === n && got.writes === n, `${to} stored, one write`, got); expect(await silent(p, before)).toBe(""); };
        await step("Winter", "Winter two", () => inWindow(p, "Save rule").dblclick(), 1);
        await step("Winter two", "Winter three", () => save(h), 2);
        check(short(w.one(w.winter)) === "Winter three, eligibility, 1, active", "only the name changed", short(w.one(w.winter))); same(w);
        w.s.db.prepare("UPDATE leadgen_funnel_rules SET rule_name = rule_name WHERE public_id = ?").run(w.winter);
        check(count() === 3, "a third write is counted", count()); noteBreak("T249.1 row 2", "the same change written once more", "3 writes instead of 2");
        const red = await planted(p, `add(document.body, '<p style="color:#c0392b">Rule not saved</p>')`, () => silent(p, before)); check(red, "red words are seen", red); noteBreak("T249.1 row 2", "red words after a good Save", red);
      }); } finally { tell(`row 2 alone | ${width}`, h); } } finally { await w.close(); }
    }, 100_000);

    it(`row 2 lost at ${width}: the answer is cut off, then Winter three`, async () => {
      const w = await world(); let a!: Awaited<ReturnType<typeof answers>>;
      try { const h = await here(w, width, async p => { a = await answers(w.s, p, (m, path) => m === "PATCH" && /\/rules\//.test(path)); }), { p } = h; try { await withEvidence(p, "row-2-lost", async () => {
        const count = countRows(w.s, "leadgen_funnel_rules"); await h.load(); await h.edit("Winter"); await nameBox(p).fill("Winter two"); const before = await reds(p);
        a.way = "lost"; await h.send(() => save(h), "stored"); check(a.asked[0]?.way === "lost" && w.one(w.winter)?.rule_name === "Winter two" && count() === 1, "Winter two is stored, its answer cut off", [a.asked, count()]);
        expect(await said(p, LOST, "window", before, "Winter two")).toBe("");
        await mark(p, LOST); const red = await planted(p, `style(line, "visibility: hidden")`, () => said(p, LOST, "window", before, "Winter two")); check(red, "the hidden line is seen", red); noteBreak("T249.1 row 2", "'Save not confirmed' hidden", red);
        await nameBox(p).fill("Winter three"); const from = h.log.length; await save(h);
        await until(p, () => h.writes(from), l => l.length > 1 && l.every(e => e.status), 5000); await p.waitForTimeout(500);
        const first = h.writes()[0]!, sent = h.writes(from), key = (e?: typeof first) => e && [e.method, e.path, e.body, e.match].join(" ");
        check(sent.length === 2 && key(sent[0]) === key(first) && /Winter three/.test(sent[1]!.body ?? "") && sent[1]!.status < 300, "sent: the identical first request, then Winter three", { first, sent });
        check(short(w.one(w.winter)) === "Winter three, eligibility, 1, active" && count() === 2, "Winter two written once, Winter three once", [short(w.one(w.winter)), count()]);
        check(await until(p, () => nameBox(p).isVisible(), v => !v, 3000) === false, "the window closes", await look(p, LOST)); expect(await silent(p, before)).toBe(""); expect((await look(p, LOST)).count).toBe(0); same(w);
      }); } finally { tell(`row 2 lost | ${width}`, h); } } finally { await w.close(); }
    }, 100_000);
  }
});
