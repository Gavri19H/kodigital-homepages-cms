// T274.1: nothing typed into a new rule is lost when its Save answers late or never, no rule is made twice, and the red line says the same as the
// list (S0:NEW-RULE-TYPED-LATE, S0:RULE-ERROR-OVER-SAVED). Written from the page of the order, before the build was seen.
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inRow, inWindow, check, nameBox, picture, planted, reds, said, until, withEvidence, world } from "./helpers/dyn-t249";
import { draft, newRule, note, posts, rest, tell, view } from "./helpers/dyn-t257";
import { RED, asked, kept, open, saveRule, stored, tagFaults, windowGone } from "./helpers/dyn-t262";
import { lists } from "./helpers/dyn-t268";
import { calmFaults, go, late, net, press, redFaults, rowsFaults, scrolled, send, stands, staysFaults, storeFaults, twice, type End } from "./helpers/dyn-t274";

const N = JSON.stringify;
type Key = "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i";
const WHAT: Record<Key, string> = {
  a: "SLOW, Spring two typed, GO, Save rule", b: "SLOW, Spring two typed, GO, Cancel", c: "SLOW, Spring two typed, GO, Delete",
  d: "LOST, Save rule clicked twice", e: "ERROR, Save rule clicked twice", f: "NONE, Save rule clicked twice", g: "LOST, Spring two typed, the list unread, then read well",
  h: "SLOW, Cancel, GO, LOST", i: "SLOW, Cancel, GO, NONE, Duplicate, Disable" };
const ROW = (key: Key) => "abc".includes(key) ? 1 : "defg".includes(key) ? 2 : 3;

async function trial(key: Key, width: number) {
  const w = await world(), faults: string[] = [], steps: string[] = [];
  try {
    const o = await open(w, width), { h, p } = o, n = await net(o);
    await withEvidence(p, `${key}`, async () => {
      const outside = (await view(p)).outside.map(x => x.text), before = await reds(p), step = async (what: string) => { steps.push(`${what}: ${await stands(o)}`); };
      let names: string[] = ["Spring"];

      if (ROW(key) === 1) {
        await press(o, n, "Spring", "well", true); await draft(p, "Spring two"); const place = await scrolled(p, 40), was = await view(p);
        check(was.open && was.name === "Spring two" && was.focus, "set-up: Spring two is typed while the Save is on its way", was); await go(o, n); await step("after GO");
        const first = kept(w).find(r => r.rule_name === "Spring"); check(first, "set-up: Spring is stored after GO", stored(w));
        const v = await view(p); faults.push(...staysFaults(v, was, "Spring two"), ...await rowsFaults(p, ["Spring"], "after GO"));
        const now = await scrolled(p); if (v.open && now !== place) faults.push(`the window was scrolled to ${place}, now to ${now}`);
        if (faults.length) await picture(p, `red-${key}-${width}-go`);
        const button = key === "a" ? "Save rule" : key === "b" ? "Cancel" : "Delete";
        // T305 asks in the CMS, using the stored name, not the unsaved draft.
        const question = p.getByRole("dialog", { name: "Delete “Spring”?", exact: true });
        let questions = 0;
        if (v.open) {
          if (await inWindow(p, button).count() !== 1) faults.push(`no ${button} in the window`);
          else {
            await inWindow(p, button).click(); o.say(button);
            questions = await question.count();
            if (key === "c" && questions === 1) {
              expect(await question.getByText("Delete “Spring”?", { exact: true }).isVisible()).toBe(true);
              await question.getByRole("button", { name: "Delete", exact: true }).click();
            }
            await windowGone(p); await rest(h);
          }
        }
        names = key === "a" ? ["Spring two"] : key === "b" ? ["Spring"] : [];
        const all = h.writes(), want = key === "a" ? ["POST", "PATCH"] : key === "b" ? ["POST"] : ["POST", "DELETE"];
        if (N(all.map(e => e.method)) !== N(want) || all.some(e => e.status < 200 || e.status >= 300)) faults.push(`requests: ${want.join(", ")} wanted, each of them good, saw ${asked(h)}`);
        if (key === "a") { const last = w.one(first.public_id); for (const k of ["rule_type", "priority", "status", "match_mode", "conditions_json"]) if (last && N(last[k]) !== N(first[k])) faults.push(`${k} of the rule changed: ${N(first[k])}, now ${N(last[k])}`); }
        if (questions !== (key === "c" ? 1 : 0) || await question.count()) faults.push(`Delete “Spring”? was asked ${questions} times or remains open`);
        if (((p as { asked?: string[] }).asked ?? []).includes("Delete this rule?")) faults.push("unexpected native Delete question");
      }

      if (ROW(key) === 2) {
        const end: End = key === "e" ? "error" : key === "f" ? "none" : "lost"; await press(o, n, "Spring", end); await rest(h);
        check(kept(w).filter(r => r.rule_name === "Spring").length === (key === "f" ? 0 : 1), "set-up: what the server did with the first Save", stored(w));
        const bad = await said(p, RED, "window", before, "Spring"); if (bad) faults.push(`after the first Save: ${bad}`); await step("after the first Save");
        if (key === "g") {
          const l = await lists(w, p, "unread"); await draft(p, "Spring two"); const from = h.writes().length; await saveRule(p); o.say("Save rule, the list unread");
          await until(p, () => l.given.length + h.writes().length - from, Boolean, 3000); await rest(h); await step("the list unread");
          if (!l.given.length) faults.push("the list wasn't read before the second Save"); if (h.writes().length !== from) faults.push(`written though the list wasn't read: ${asked(h)}`);
          // The failed reading's own line stands above the list as T268 made it (S0's rulings): it must stand there and is no other red word.
          const unread = "Not loaded. Reload the page.", red = await reds(p); if (!red.includes(unread)) faults.push(`the list unread: "${unread}" is missing above the list: ${N(red)}`);
          const again = await said(p, RED, "window", [...before, unread], "Spring two"); if (again) faults.push(`the list unread: ${again}`);
          if (faults.length) await picture(p, `red-${key}-${width}-unread`);
          l.way = "well"; const then = h.writes().length; if (await inWindow(p, "Save rule").count() === 1) { await saveRule(p); o.say("Save rule, the list read well"); await until(p, () => h.writes().length > then, Boolean, 4000); await windowGone(p); await rest(h); }
          names = ["Spring two"]; const patches = h.writes().slice(then); if (patches.length !== 1 || patches[0]!.method !== "PATCH" || patches[0]!.status >= 300) faults.push(`one good PATCH wanted at the end, saw ${asked(h)}`);
        } else {
          check(await inWindow(p, "Save rule").count() === 1, "set-up: the window stands there for the two clicks", o.log()); const from = h.log.length, clicks = await twice(o, n);
          check(clicks === 2, "set-up: both clicks met Save rule", clicks); await until(p, () => h.log.length > from, Boolean, 3000); await rest(h); await windowGone(p); await rest(h);
          if (h.writes().some(e => e.method === "DELETE")) faults.push(`a Delete was sent: ${asked(h)}`);
        }
        const many = posts(h, "Spring").length, want = key === "f" ? 2 : 1; if (many !== want) faults.push(`${want} POST${want > 1 ? "s" : ""} wanted, saw ${many}: ${asked(h)}`);
      }

      if (ROW(key) === 3) {
        await late(o, n, "Spring", key === "h" ? "lost" : "none"); await step("after GO");
        if (posts(h, "Spring").length !== 1 || h.writes().length !== 1) faults.push(`one POST wanted, saw ${asked(h)}`);
        if (key === "i") {
          faults.push(...storeFaults(w, []), ...await rowsFaults(p, [], "after GO"), ...await redFaults(p, outside, "after GO")); await picture(p, `i-${width}-go`);
          await inRow(p, "No renters", "Duplicate").click(); await until(p, () => kept(w).length, l => l === 3, 4000); await rest(h); check(kept(w).length === 3, "set-up: Duplicate stores one more rule", stored(w)); await step("after Duplicate");
          faults.push(...await redFaults(p, outside, "after Duplicate")); const rows = (await view(p)).rows; if (rows !== 3) faults.push(`after Duplicate the list has ${rows} rows, not 3`);
          await inRow(p, "Winter", "Disable").click(); await until(p, () => w.one(w.winter)!.status, s => s === "disabled", 4000); await rest(h); check(w.one(w.winter)!.status === "disabled", "set-up: Winter is disabled", stored(w));
          if (kept(w).some(r => /Spring/.test(r.rule_name)) || kept(w).length !== 3) faults.push(`stored at the end: ${stored(w)}`);
        }
      }

      // the end of every row: the store, the list, no window, no line, a tag on every change
      if (key !== "i") faults.push(...storeFaults(w, names), ...await rowsFaults(p, names, "at the end"));
      faults.push(...await calmFaults(p, outside), ...tagFaults(h)); await step("at the end"); await picture(p, `${faults.length ? "red" : "end"}-${key}-${width}`);
      tell(`T274 | row ${ROW(key)} (${key}) | ${width} | ${WHAT[key]} | order: ${o.log()} | requests: ${asked(h)} | ${steps.join(" || ")} | ${faults.length ? "WRONG: " + faults.join(" || ") : "ok"}`);
      expect(faults, `T274.1 (${key}) at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}

/** What the checks above must catch, once each, on a page made with ordinary Saves: the same on every version. */
async function plants() {
  const w = await world();
  try {
    const o = await open(w, 1280), { h, p } = o, n = await net(o), outside = (await view(p)).outside.map(x => x.text);
    const caught = (what: string, says: string[], wanted: RegExp) => { const hit = says.filter(x => wanted.test(x)); check(hit.length, `a planted fault passes: ${what}`, says); note("T274.1", what, hit.join("; ")); tell(`T274 | planted | ${what} | ${hit.join("; ")}`); };
    await press(o, n, "Spring", "well"); await windowGone(p); await rest(h);
    check(!storeFaults(w, ["Spring"]).length && !(await rowsFaults(p, ["Spring"], "at first")).length && !(await calmFaults(p, outside)).length, "set-up: the page is right before the plants", await stands(o));
    const plant = async (what: string, code: string, read: () => Promise<string[]>, wanted: RegExp) => { let says: string[] = []; await planted(p, code, async () => { says = await read(); return ""; }); caught(what, says, wanted); };
    caught("no RED after a Save that was never stored", await redFaults(p, outside, "after GO"), /no red line/);
    await plant("RED over the list that shows Spring", `const r = [...document.querySelectorAll("[data-frr-row]")].find(r => r.checkVisibility()), t = r.closest("table") || r.parentElement; t.before(add(t.parentElement, ${N(`<p style="color:#c0392b">${RED}</p>`)}))`, () => calmFaults(p, outside), /Network error/);
    await plant("a second Spring in the list", `const r = [...document.querySelectorAll("[data-frr-row]")].find(r => r.checkVisibility() && /\\bSpring\\b/.test(r.innerText)), c = r.cloneNode(true); r.after(c); back.push(() => c.remove())`, () => rowsFaults(p, ["Spring"], "with the plant"), /"Spring":2/);
    await newRule(p); await draft(p, "Spring two"); const typed = await view(p); await nameBox(p).fill("Spring"); caught("the typed words lost", staysFaults(await view(p), typed, "Spring two"), /is lost/);
    await inWindow(p, "Cancel").click(); await windowGone(p); caught("the window closed under the typed words", staysFaults(await view(p), typed, "Spring two"), /the window closed/);
    const one = posts(h, "Spring")[0]!, id = kept(w).find(r => r.rule_name === "Spring")!.public_id;
    await p.evaluate(`fetch(${N(`${one.path}/${id}`)}, { method: "PATCH", headers: { "content-type": "application/json" }, body: ${N(N({ rule_name: "Spring" }))} }).then(r => r.text())`); await rest(h); caught("a PATCH without If-Match", tagFaults(h), /PATCH without If-Match/);
    await p.evaluate(`fetch(${N(one.path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${N(one.body)} }).then(r => r.text())`); await rest(h); caught("a second Spring in the store", storeFaults(w, ["Spring"]), /Spring, Spring/);
  } finally { await w.close(); }
}

describe.skipIf(!hasSqlite)("T274.1 a new rule's Save, late", () => {
  for (const width of [1280, 390]) for (const key of (width === 1280 ? ["a", "b", "c", "d", "e", "f", "g", "h", "i"] : ["a", "d", "h"]) as Key[])
    it(`T274.1 row ${ROW(key)} ${key} at ${width} ${WHAT[key]}`, () => trial(key, width), 115_000);
  it("T274.1 planted faults are caught at 1280", () => plants(), 115_000);
});
