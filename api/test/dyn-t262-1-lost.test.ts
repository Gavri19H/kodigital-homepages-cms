// T262.1: nobody's own Save is called another window's, and the list shows what is stored (S0:RULE-OWN-PRESS). Adapted from T257's file, from the
// page of the order alone, before any product code was read. LOST = stored, its answer cut off. Never a reload.
import { confirmRuleDelete } from "./helpers/s0-studio-question";
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { API } from "./helpers/t02-nothing-lost";
import { LINE, check, inWindow, look, nameBox, picture, planted, reds, said, short, until, withEvidence, world } from "./helpers/dyn-t249";
import { listFaults, newRule, note, posts, priorityBox, rest, tell, view } from "./helpers/dyn-t257";
import { RED, asked, cancel, kept, lineSeen, listIsStore, lostSave, open, pressEdit, saveRule, stored, tagFaults, unwatch, windowGone, type Opened } from "./helpers/dyn-t262";

const N = JSON.stringify;
type Key = "a" | "b" | "c" | "d" | "e" | "f" | "g";
const WHAT: Record<Key, string> = {
  a: "Cancel, the list held, Edit again", b: "Cancel before the answer is cut off, Edit again", c: "No renters saved while the list is held, Edit Winter again",
  d: "Delete in the window", e: "Priority 5 from the set-up, then Delete in the window", f: "a new rule, then Cancel", g: "a new rule, Cancel before the answer is cut off" };

async function trial(key: Key, width: number) {
  const w = await world(), faults: string[] = [], row2 = key === "f" || key === "g", again = key === "a" || key === "b" || key === "c";
  try {
    const o = await open(w, width), { h, p, c } = o;
    await withEvidence(p, `${key}`, async () => {
      const outside = (await view(p)).outside.map(x => x.text), saw: string[] = []; let plants: (() => Promise<void>)[] = [];
      /** A planted fault: `read` says something about it that it didn't say before; afterwards the page reads as before. */
      const plant = async (what: string, code: string, read: () => Promise<string[]>, wanted: RegExp) => {
        const was = await read(); let says: string[] = []; await planted(p, code, async () => { says = (await read()).filter(x => !was.includes(x) && wanted.test(x)); return ""; });
        check(says.length, `a planted fault passes: ${what}`, was); check(N(await read()) === N(was), `the page reads as before after: ${what}`, [was, await read()]); note("T262.1", `(${key}) ${width}: ${what}`, says.join("; ")); saw.push(what); };

      // 1. the Save whose answer gets lost
      if (row2) { await newRule(p); await nameBox(p).fill("Autumn"); } else { await h.edit("Winter"); await nameBox(p).fill("Winter two"); }
      const before = await reds(p); let letRentersGo = () => {}; if (key === "c") { c.apart = true; c.first = new Promise<void>(d => { letRentersGo = d; }); }
      c.list = again; await lostSave(o, key === "b" || key === "g");
      check(row2 ? kept(w).filter(r => r.rule_name === "Autumn").length === 1 : short(w.one(w.winter)) === "Winter two, eligibility, 1, active", "set-up: the lost Save is stored", stored(w));

      // 2. what the person does next
      if (key === "a" || key === "c" || key === "f") await cancel(o);
      if (again) {
        await until(p, () => c.asked, Boolean, 1500); const lines: string[] = [];
        if (key === "c") {
          check(c.waiting && !c.out.length, "set-up: the list's answer is held", o.log());
          await h.edit("No renters"); await nameBox(p).fill("Renters two"); await saveRule(p); check(c.waiting && !c.out.length, "set-up: Renters two is saved while the list is held", o.log()); o.say("Save Renters two"); letRentersGo();
          await until(p, () => h.writes().filter(e => (e.body ?? "").includes("Renters two")), l => l.length && l.every(e => e.status), 6000);
          if (!await windowGone(p)) { faults.push(`Renters two: its window stays open: ${N(await reds(p))}`); await cancel(o); }
        }
        const e: Opened = await pressEdit(o, w.winter); check(c.asked, "set-up: nothing was held, no list was asked for", o.log());
        if (key === "c") {
          if (e.open && e.waiting) faults.push(`Edit in Winter's row opened while ${e.waiting} list answers were still on their way`);
          if (!e.open || !e.waiting) check(c.out.length >= 2 && c.out[1]! - c.out[0]! >= 1000 && e.between >= 1, "set-up: Edit pressed between the first and the second answer, 1 s apart", [o.log(), e.between]);
        }
        if (!e.open) faults.push(`Edit in the row opened nothing in 5 s (${e.dead} presses)${e.why && ", " + e.why}`);
        else {
          if (e.first !== "Winter two" || e.name !== "Winter two") faults.push(`Edit opens with the name "${e.first}"${e.name === e.first ? "" : `, then "${e.name}"`}, not Winter two`);
          if (key === "a") plants.push(() => plant("LINE under the buttons", `add(button("Cancel").parentElement.parentElement, ${N(`<p style="color:#c0392b">${LINE}</p>`)})`, async () => { const l = await look(p, LINE); return l.count ? [`LINE stands there ${l.count} times`] : []; }, /LINE/));
          if (faults.length) await picture(p, `red-${key}-${width}-edit`);
          const n = await lineSeen(p); for (const one of plants) await one(); plants = []; await p.evaluate(`window.__t262line = ${n}`);
          await nameBox(p).fill("Winter three"); await saveRule(p); const last = () => h.writes().filter(e => (e.body ?? "").includes("Winter three"));
          await until(p, last, l => l.length && l.every(e => e.status), 6000); await rest(h);
          if (last().length !== 1 || last()[0]!.status >= 300) faults.push(`one good Save of Winter three wanted, saw ${N(last().map(e => e.status))}`);
          if (!await windowGone(p)) { lines.push(...await reds(p)); faults.push(`the window stays open after Save rule: ${N(lines.filter(x => !before.includes(x)))}`); await picture(p, `red-${key}-${width}-save`); await cancel(o); await rest(h); }
        }
      }
      if (key === "d" || key === "e") {
        if (key === "e") { await w.there({ priority: 5 }); check(short(w.one(w.winter)) === "Winter two, eligibility, 5, active", "set-up: Priority 5 is stored", stored(w)); }
        await inWindow(p, "Delete").click(); await confirmRuleDelete(p, "Winter"); await until(p, () => h.writes().length, n => n > 1, 3000); await rest(h);
        const all = h.writes(), saves = all.filter(e => e.method === "PATCH"), dels = all.filter(e => e.method === "DELETE");
        saw.push(`the Save once more: ${saves.length === 2 ? `same letters ${saves[0]!.body === saves[1]!.body}, same tag ${saves[0]!.match === saves[1]!.match}` : "not sent"}`, `asked in between: ${N((p as { asked?: string[] }).asked ?? [])}`);
        if (saves.length !== 2 || saves[0]!.body !== saves[1]!.body || saves[0]!.path !== saves[1]!.path) faults.push(`the same Save once more, letter for letter, wanted: ${N(saves.map(e => [e.status, e.body]))}`);
        if (key === "d") {
          if (dels.length !== 1 || dels[0]!.status >= 300 || all.at(-1) !== dels[0]) faults.push(`one good Delete as the last request wanted, saw ${asked(h)}`);
          if (!await windowGone(p)) { faults.push(`the window stays open after Delete: ${N((await reds(p)).filter(x => !before.includes(x)))}`); await picture(p, `red-${key}-${width}-delete`); await cancel(o); await rest(h); }
        } else {
          if (dels.length) faults.push(`a Delete was sent though the Save was refused: ${asked(h)}`); if ((saves[1]?.status ?? 0) < 400) faults.push(`the Save once more isn't refused: ${asked(h)}`);
          const bad = await said(p, LINE, "window", before, "Winter two"); if (bad) faults.push(bad); await picture(p, `line-${key}-${width}`);
          // In (e) the list is printed, never judged.
          const shown = async () => (await p.locator("[data-frr-row]").filter({ visible: true }).allInnerTexts()).map(x => x.replace(/\s+/g, " ").trim().slice(0, 60)).join(" / ");
          saw.push(`the list behind the window: ${await shown()}`); await cancel(o); await rest(h); saw.push(`the list after Cancel: ${await shown()}`);
        }
      }
      if (row2) { await rest(h); if (posts(h, "Autumn").length !== 1) saw.push(`${posts(h, "Autumn").length} POSTs of Autumn`); }

      // 3. the list, the store, the requests, the words
      const want = again ? `Winter three, eligibility, 1, active / ${key === "c" ? "Renters two" : "No renters"}, disqualification, 3, active` : key === "d" ? "No renters, disqualification, 3, active"
        : key === "e" ? "Winter two, eligibility, 5, active / No renters, disqualification, 3, active" : null;
      const names = kept(w).map(r => r.rule_name); if (want ? stored(w) !== want : N(names) !== N(["Winter", "No renters", "Autumn"]) || !["winter", "renters"].every(k => N(w.one(w[k as "winter"])) === (k === "winter" ? N(w.first.winter) : w.first.renters))) faults.push(`stored: ${want ?? "Winter and No renters as they were and Autumn once"} wanted, saw ${stored(w)}`);
      faults.push(...key === "e" ? [] : await listIsStore(p, w), ...tagFaults(h)); const seen = await lineSeen(p); await unwatch(p);
      if (key !== "e" && seen) faults.push(`LINE stood there (seen ${seen} times)`);
      const end = await view(p, outside, true);
      if (key === "g" && end.outside.length) faults.push(`Autumn is stored and in the list, and a red line still stands: ${N(end.outside)}`); // T274
      if (key === "b" && end.outside.length) faults.push(`after the good Save a red line still stands: ${N(end.outside)}`);
      await picture(p, `${faults.length ? "red" : "end"}-${key}-${width}`);

      // 4. what these checks must catch, in this very page, after every picture
            if (key === "a") { const id = w.winter, now = w.one(id)!.rule_name; await plant("the name of the row still Winter", `const r = [...document.querySelectorAll("[data-frr-row]")].find(r => r.checkVisibility() && r.outerHTML.includes(${N(id)})), e = [...r.querySelectorAll("*")].find(e => !e.children.length && e.textContent.trim() === ${N(now)}); words(e, "Winter")`, () => listIsStore(p, w), /"Winter":1/); }
      if (row2) await plant("Autumn twice in the list", `const rows = [...document.querySelectorAll("[data-frr-row]")].filter(r => r.checkVisibility()), all = rows.filter(r => /\\bAutumn\\b/.test(r.innerText));
        for (let i = all.length; i < 2; i++) { const e = add(rows[0].parentElement, "<p></p>"), r = (all[0] || rows[0]).cloneNode(true); if (!all.length) for (const x of r.querySelectorAll("*")) if (!x.children.length && x.textContent.trim() === "Winter") x.textContent = "Autumn"; e.replaceWith(r); back.push(() => r.remove()); }`, () => listFaults(p, { Autumn: 1 }, "with the plant"), /"Autumn":2/);
      if (key === "g") await plant("one more red line over the list", `const r = [...document.querySelectorAll("[data-frr-row]")].find(r => r.checkVisibility()), t = r.closest("table") || r.parentElement; t.before(add(t.parentElement, ${N(`<p style="color:#c0392b">${RED} Planted.</p>`)}))`, async () => (await view(p, outside)).outside.map(x => x.text), /Planted/); // T274
      if (key === "d") { const path = h.writes()[0]!.path; await p.evaluate(`fetch(${N(path)}, { method: "DELETE" }).then(r => r.text())`); await rest(h); const says = tagFaults(h); check(says.some(x => x === "DELETE without If-Match"), "a planted fault passes: a Delete without If-Match", says); note("T262.1", `(d) ${width}: a Delete without If-Match`, says.join("; ")); saw.push("a Delete without If-Match"); }
      tell(`T262 | (${key}) | ${width} | order: ${o.log()} | requests: ${asked(h)} | stored: ${stored(w)} | ${end.rows} rows | red lines above: ${N(end.outside.map(x => x.text))} | seen: ${saw.join("; ")} | ${faults.length ? "WRONG: " + faults.join(" || ") : "ok"}`);
      expect(faults, `T262.1 (${key}) at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}

/** REPAIR 1: what the list shows once the window is closed after a second answer. */
type Later = "U1" | "U2" | "U2-lost" | "U3";
const LATER: Record<Later, string> = { U1: "as (e), then Cancel, Edit again", U2: "Save rule again, a good answer, Cancel", "U2-lost": "Save rule again, LOST once more, Cancel", U3: "Delete, its own request broken off, Cancel" };
async function later(key: Later, width: number) {
  const w = await world(), faults: string[] = [], saw: string[] = [];
  try {
    const o = await open(w, width), { h, a, p, c } = o, two = (n: number) => `Winter two, eligibility, ${n}, active / No renters, disqualification, 3, active`;
    const shut = async () => { if (await nameBox(p).isVisible()) await cancel(o); else saw.push("the window had closed by itself"); await rest(h); };
    await withEvidence(p, key, async () => {
      const outside = (await view(p)).outside.map(x => x.text); await h.edit("Winter"); await nameBox(p).fill("Winter two"); const before = await reds(p);
      await lostSave(o, false); check(stored(w) === two(1), "set-up: the lost Save is stored", stored(w));
      if (key === "U1") {
        await w.there({ priority: 5 }); check(stored(w) === two(5), "set-up: Priority 5 is stored", stored(w));
        await inWindow(p, "Delete").click(); await confirmRuleDelete(p, "Winter"); await until(p, () => h.writes().length, n => n > 1, 3000); await rest(h);
        const bad = await said(p, LINE, "window", before, "Winter two"); if (bad) faults.push("before Cancel: " + bad);
        await cancel(o); await p.evaluate("window.__t262line = 0"); await rest(h);
        if (stored(w) !== two(5)) faults.push(`stored after Cancel: ${two(5)} wanted, saw ${stored(w)}`);
        faults.push(...(await listIsStore(p, w)).map(f => "after Cancel: " + f)); await picture(p, `${faults.length ? "red" : "end"}-U1-${width}-cancel`);
        const e = await pressEdit(o, w.winter);
        if (!e.open) faults.push(`Edit in the row opened nothing in 5 s (${e.dead} presses)`);
        else {
          const n = await (await priorityBox(p)).inputValue(); if (e.first !== "Winter two" || e.name !== "Winter two" || n !== "5") faults.push(`Edit opens with "${e.first}", then "${e.name}", Priority ${n}, not Winter two and 5`);
          await nameBox(p).fill("Winter three"); await saveRule(p); const last = () => h.writes().filter(e => (e.body ?? "").includes("Winter three")); await until(p, last, l => l.length && l.every(e => e.status), 6000); await rest(h);
          if (last().length !== 1 || last()[0]!.status >= 300) faults.push(`one good Save of Winter three wanted, saw ${N(last().map(e => e.status))}`);
          if (!await windowGone(p)) { faults.push(`the window stays open after Save rule: ${N((await reds(p)).filter(x => !before.includes(x)))}`); await shut(); }
        }
      } else if (key === "U3") {
        c.drop = "DELETE"; await inWindow(p, "Delete").click(); await confirmRuleDelete(p, "Winter"); await until(p, () => h.writes().some(e => e.method === "DELETE" && e.status), Boolean, 6000); await rest(h);
        const dels = h.writes().filter(e => e.method === "DELETE"); check(dels.length === 1 && dels[0]!.status === -1, "set-up: one Delete, broken off", [asked(h), await reds(p)]); await shut();
      } else {
        if (key === "U2-lost") a.way = "lost"; await saveRule(p); await until(p, () => h.writes().length, n => n > 1, 3000); await rest(h);
        const again = h.writes().slice(1); check(again.length === 1 && again[0]!.method === "PATCH" && a.asked.length === 2 && c.cut === (key === "U2-lost" ? 2 : 1), `set-up: Save rule once more, its answer ${key === "U2-lost" ? "cut off too" : "whole"}`, [asked(h), o.log()]);
        if (key === "U2" && again[0]!.status >= 300) faults.push(`the second Save isn't good: ${asked(h)}`); await shut();
      }
      const want = key === "U1" ? two(5).replace("Winter two", "Winter three") : two(1); if (stored(w) !== want) faults.push(`stored: ${want} wanted, saw ${stored(w)}`);
      faults.push(...await listIsStore(p, w), ...tagFaults(h)); const seen = await lineSeen(p); await unwatch(p); if (seen) faults.push(`LINE stood there${key === "U1" ? " after Cancel" : ""} (seen ${seen} times)`);
      const end = await view(p, outside); await picture(p, `${faults.length ? "red" : "end"}-${key}-${width}`);
      if (key === "U1") { // the old row again, after every picture; then its Priority alone
        const was = await listIsStore(p, w), now = w.one(w.winter)!.rule_name;
        const texts = (name: boolean) => `const r = [...document.querySelectorAll("[data-frr-row]")].find(r => r.checkVisibility() && r.outerHTML.includes(${N(w.winter)})), walk = document.createTreeWalker(r, 4);
          for (let t; t = walk.nextNode();) { const n = t, old = n.data, to = ${name} && old.trim() === ${N(now)} ? "Winter" : old.replace(/(^|[^\\d.:])5(?![\\d.:])/, "$11"); if (to !== old) { n.data = to; back.push(() => { n.data = old; }); } }`;
        for (const [what, name, wanted] of [["the row back to Winter, 1", true, /"Winter":1/], ["the row's Priority back to 1", false, /doesn't show Priority 5/]] as const) {
          let says: string[] = []; await planted(p, texts(name), async () => { says = (await listIsStore(p, w)).filter(x => !was.includes(x) && wanted.test(x)); return ""; });
          check(says.length, `a planted fault passes: ${what}`, was); check(N(await listIsStore(p, w)) === N(was), `the list reads as before after: ${what}`, was); note("T262.1", `(U1) ${width}: ${what}`, says.join("; ")); saw.push(what);
        }
      }
      tell(`T262 | (${key}) | ${width} | order: ${o.log()} | requests: ${asked(h)} | stored: ${stored(w)} | ${end.rows} rows | red lines above: ${N(end.outside.map(x => x.text))} | seen: ${saw.join("; ")} | ${faults.length ? "WRONG: " + faults.join(" || ") : "ok"}`);
      expect(faults, `T262.1 (${key}) at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}

/** U4, U5: the lost Save never reached the server, so its repeat is refused for sure; one press on Delete still deletes. */
type Never = "U4" | "U5";
const NEVER: Record<Never, string> = { U4: "Priority -1, its request broken off, Delete once", U5: "Winter two, its request broken off, the rule deleted there, Delete once" };
async function never(key: Never, width: number) {
  const w = await world(), faults: string[] = [], saw: string[] = [], left = "No renters, disqualification, 3, active";
  try {
    const o = await open(w, width), { h, p, c } = o;
    await withEvidence(p, key, async () => {
      const outside = (await view(p)).outside.map(x => x.text); await h.edit("Winter"); const before = await reds(p), was = N(w.rules());
      if (key === "U4") await (await priorityBox(p)).fill("-1"); else await nameBox(p).fill("Winter two");
      c.drop = "PATCH"; await saveRule(p); await until(p, () => h.writes()[0]?.status ?? 0, Boolean, 6000); await rest(h);
      check(h.writes().length === 1 && h.writes()[0]!.status === -1 && N(w.rules()) === was && await nameBox(p).isVisible(), "set-up: one Save, broken off, nothing stored, its window still open", [asked(h), stored(w)]);
      saw.push(`after the lost Save: ${N((await reds(p)).filter(x => !before.includes(x)))}`);
      if (key === "U5") {
        await w.s.send("DELETE", h.writes()[0]!.path.slice(API.length)); check(stored(w) === left, "set-up: Winter is deleted there", stored(w)); o.say("deleted there");
      }
      // Count CMS questions too, including a second question left unanswered.
      await p.evaluate(() => {
        const seen: string[] = [];
        const observer = new MutationObserver(records => {
          for (const record of records) for (const node of Array.from(record.addedNodes)) {
            if (node instanceof Element && node.matches("dialog.studio-confirm")) seen.push(node.getAttribute("aria-label") ?? "");
          }
        });
        observer.observe(document.body, { childList: true });
        Object.assign(window, { deleteQuestions: () => { observer.disconnect(); return seen; } });
      });
      const questions = p.asked.length; o.say("Delete pressed"); await inWindow(p, "Delete").click(); await confirmRuleDelete(p, "Winter"); // once, never again
      await until(p, () => h.writes().length, n => n > 1, 3000); await rest(h);
      const all = h.writes(), saves = all.filter(e => e.method === "PATCH"), dels = all.filter(e => e.method === "DELETE"), again = saves[1]?.status ?? 0;
      const deleteQuestions = p.asked.slice(questions).concat(await p.evaluate("window.deleteQuestions()") as string[]);
      if (deleteQuestions.length !== 1) faults.push(`the question came ${deleteQuestions.length} times, not once: ${N(deleteQuestions)}`);
      if (saves.length !== 2 || saves[0]!.body !== saves[1]!.body || saves[0]!.path !== saves[1]!.path) faults.push(`the same Save once more, letter for letter, wanted: ${N(saves.map(e => [e.status, e.body]))}`);
      else if (key === "U5" ? again !== 404 : again < 400 || again >= 500 || again === 412) faults.push(`the Save once more: ${key === "U5" ? "404" : "refused, not with 412"} wanted, saw ${again}`);
      if (dels.length !== 1 || all.at(-1) !== dels[0] || key === "U4" && !(dels[0]!.status >= 200 && dels[0]!.status < 300)) faults.push(`one ${key === "U4" ? "good " : ""}Delete as the last request wanted, saw ${asked(h)}`);
      saw.push(`the Delete with the Save's tag: ${dels[0] ? dels[0].match === saves[0]!.match : "not sent"}`);
      /** The window closed and no red line above the list. */
      const closed = async () => { const open = !await windowGone(p), v = await view(p, outside), out: string[] = [];
        if (open) out.push(`the window stays open, red in it: ${N(v.inside.filter(x => x.red && !before.includes(x.text)).map(x => x.text))}`); if (v.outside.length) out.push(`a red line stands above the list: ${N(v.outside.map(x => x.text))}`); return out; };
      const end = await closed(); faults.push(...end); if (stored(w) !== left) faults.push(`stored: ${left} wanted, saw ${stored(w)}`);
      const seen = await lineSeen(p); if (seen) faults.push(`LINE stood there (seen ${seen} times)`); await unwatch(p);
      if (await nameBox(p).isVisible()) { await picture(p, `red-${key}-${width}-delete`); await cancel(o); await rest(h); }
      faults.push(...await listIsStore(p, w), ...tagFaults(h)); await picture(p, `${faults.length ? "red" : "end"}-${key}-${width}`);
      const words = `T262 | (${key}) | ${width} | order: ${o.log()} | requests: ${asked(h)} | stored: ${stored(w)} | red lines above: ${N((await view(p, outside)).outside.map(x => x.text))}`;
      { // the window open again with a red line in it, after every picture and every count
        const was = await closed(), red = "Priority must be 0 or more."; let says: string[] = []; await h.edit("No renters");
        await planted(p, `add(button("Cancel").parentElement.parentElement, ${N(`<p style="color:#c0392b">${red}</p>`)})`, async () => { says = (await closed()).filter(x => x.startsWith("the window stays open") && x.includes(red)); return ""; });
        check(says.length, "a planted fault passes: the window still open with a red line", await closed()); await cancel(o); await rest(h);
        check(N(await closed()) === N(was), "the page reads as before after: the window still open with a red line", [was, await closed()]); note("T262.1", `(${key}) ${width}: the window still open with a red line`, says.join("; ")); saw.push("the window still open with a red line");
      }
      tell(`${words} | seen: ${saw.join("; ")} | ${faults.length ? "WRONG: " + faults.join(" || ") : "ok"}`);
      expect(faults, `T262.1 (${key}) at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}

for (const width of [1280, 390]) describe.skipIf(!hasSqlite)(`T262.1 the person's own lost Save, ${width}px`, () => {
  for (const key of (width === 1280 ? ["a", "b", "c", "d", "e", "f", "g"] : ["a", "e", "g"]) as Key[])
    it(`T262.1 row ${key === "f" || key === "g" ? 2 : 1} ${width} (${key}) ${WHAT[key]}`, () => trial(key, width), 115_000);
  for (const key of (width === 1280 ? ["U1", "U2", "U2-lost", "U3"] : ["U1"]) as Later[])
    it(`T262.1 repair 1 ${width} (${key}) ${LATER[key]}`, () => later(key, width), 115_000);
  for (const key of (width === 1280 ? ["U4", "U5"] : ["U4"]) as Never[])
    it(`T262.1 repair 1 ${width} (${key}) ${NEVER[key]}`, () => never(key, width), 115_000);
});
