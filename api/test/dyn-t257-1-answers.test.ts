// T257.1: a late answer touches only the window that sent it; the draft stays (S0:RULE-LATE-ANSWER-CLOSES). Written from the page of the order
// alone, before any product code was read. The server has stored (or refused) the first press; only its answer waits for the test.
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import type { Tab } from "./helpers/t39-stage";
import { AUCTION, LONG, answers, check, here, inWindow, lineCount, look, nameBox, notWhole, picture, planted, row, settle, short, until, withEvidence, world, type Here, type Page, type World } from "./helpers/dyn-t249";
import { CARET, LINES, addCondition, cameIn, draft, lineFaults, list, listFaults, newButton, newRule, note, postFaults, posts, priorityBox, rest, tell, view, windowFaults, type View } from "./helpers/dyn-t257";

const N = JSON.stringify, DRAFT = "My draft";
type Held = Awaited<ReturnType<typeof answers>>;
type Key = "a" | "b" | "c" | "c-new";
const PLACES: Record<Key, { second: "Edit No renters" | "+ New rule"; refused: boolean }> = {
  a: { second: "Edit No renters", refused: false }, b: { second: "+ New rule", refused: false }, c: { second: "Edit No renters", refused: true }, "c-new": { second: "+ New rule", refused: true } };
const autumns = (w: World) => w.rules().filter(r => r.rule_name === "Autumn").length;
const stored = (w: World) => w.rules().map(short).join(" / ");
const asked = (h: Here) => h.writes().map(e => `${e.method} ${/"rule_name":"([^"]*)"/.exec(e.body ?? "")?.[1] ?? "?"} ${e.status || "no answer"}`).join(", ") || "none";
const isPost = (m: string, path: string) => m === "POST" && /\/rules$/.test(path);
/** The auction's page, its answers in the test's hand. */
async function open(w: World, width: number) { let a!: Held; const h = await here(w, width, async (p: Tab) => { a = await answers(w.s, p, isPost); }); await h.load(); return { h, a, p: h.p }; }
const saveRule = (p: Page) => inWindow(p, "Save rule").click();
const windowGone = async (p: Page) => !await until(p, () => nameBox(p).isVisible(), v => !v, 3000);

/** + New rule, Autumn, Save rule, the answer held; Cancel; the second window with its draft. */
async function twoWindows(w: World, { h, a, p }: { h: Here; a: Held; p: Page }, key: Key, condition = false): Promise<View> {
  const { second, refused } = PLACES[key];
  await newRule(p); await nameBox(p).fill("Autumn"); if (refused) await (await priorityBox(p)).fill("-1");
  a.way = "late"; await saveRule(p);
  await until(p, () => a.asked[0]?.status ?? 0, Boolean, 6000); const status = a.asked[0]?.status ?? 0;
  check(refused ? status >= 400 && status < 500 && autumns(w) === 0 : status >= 200 && status < 300 && autumns(w) === 1, `set-up: the server has ${refused ? "refused" : "stored"} Autumn, its answer waits`, { status, stored: stored(w), asked: a.asked });
  await inWindow(p, "Cancel").click(); check(await windowGone(p), "set-up: Cancel closes the first window while its answer waits", (await view(p)).title);
  if (second === "+ New rule") await newRule(p); else await h.edit("No renters");
  if (condition) await addCondition(p);
  await draft(p, DRAFT); const was = await view(p);
  check(was.open && was.name === DRAFT && was.focus && was.caret === `${CARET}-${CARET}` && (second === "+ New rule" ? /new/i : /edit/i).test(was.title), `set-up: the second window (${second}) with ${DRAFT} before the answer`, was);
  check(!h.writes().some(e => e.status), "set-up: no answer has reached the page yet", asked(h));
  return was;
}
async function letGo(h: Here, a: Held) {
  a.release(); await until(h.p, () => posts(h, "Autumn")[0]?.status ?? 0, Boolean, 6000);
  check(posts(h, "Autumn")[0]?.status, "set-up: the held answer reaches the page", asked(h)); await rest(h);
}

async function row1(key: Key, width: number) {
  const { second, refused } = PLACES[key], edits = second === "Edit No renters", w = await world(), faults: string[] = [];
  try {
    const o = await open(w, width), { h, a, p } = o;
    await withEvidence(p, `row-1-${key}`, async () => {
      const before = (await view(p)).outside.map(x => x.text), was = await twoWindows(w, o, key);
      await letGo(h, a);
      const now = await view(p, before); faults.push(...windowFaults(now, was).map(f => "after the answer: " + f));
      faults.push(...await listFaults(p, { Autumn: refused ? 0 : 1 }, "after the answer"));
      if (faults.length) await picture(p, `red-row-1-${key}-answer`);
      if (now.open) {
        await saveRule(p); await until(p, () => h.writes().filter(e => (e.body ?? "").includes(DRAFT)), l => l.length && l.every(e => e.status), 6000); await rest(h);
        if (!await windowGone(p)) faults.push(`after the last Save rule the window stays open: ${N((await view(p)).inside.filter(x => x.red || x.under).map(x => x.text))}`);
      } else faults.push("the last Save rule can't be pressed, no window is open");
      const drafts = h.writes().filter(e => (e.body ?? "").includes(DRAFT));
      faults.push(...postFaults(h, "Autumn"));
      if (drafts.length !== 1 || (drafts[0]!.method === "POST") === edits || drafts[0]!.status >= 300) faults.push(`one good ${edits ? "change" : "POST"} of ${DRAFT} wanted, saw ${N(drafts.map(e => [e.method, e.status]))}`);
      const mine = w.rules().filter(r => r.rule_name === DRAFT), renters = w.one(w.renters);
      if (mine.length !== 1 || (edits ? short(renters) !== "My draft, disqualification, 3, active" : N(renters) !== w.first.renters)) faults.push(`stored: ${edits ? "My draft in place of the name No renters" : "My draft added, No renters as it was"} wanted`);
      if (N(w.one(w.winter)) !== N(w.first.winter)) faults.push("stored: Winter has changed");
      if (autumns(w) !== (refused ? 0 : 1)) faults.push(`stored: ${autumns(w)} rules Autumn`);
      const want = { Winter: 1, "No renters": edits ? 0 : 1, Autumn: refused ? 0 : 1, [DRAFT]: 1 };
      faults.push(...await listFaults(p, want, "at the end", Object.values(want).reduce((x, y) => x + y)));
      const end = await view(p, before);
      if (refused) faults.push(...await lineFaults(p, before)); else if (end.outside.length) faults.push(`red lines though nothing was refused: ${N(end.outside)}`);
      const names = Object.entries(await list(p, Object.keys(want))).map(([n, k]) => `${n} x${k}`);
      tell(`T257 | row 1 place ${key} (${second}) | ${width} | window after the answer: ${now.open ? `"${now.title}", name "${now.name}", caret ${now.caret}, came in: ${N(cameIn(now, was))}` : "none"} | list: ${names.join(", ")}, ${end.rows} rows | requests: ${asked(h)} | stored: ${stored(w)} | red lines: ` +
        `after the answer ${N(now.outside)}, at the end ${N(end.outside)} | ${faults.length ? "WRONG: " + faults.join("; ") : "ok"}`);
      expect(faults, `T257.1 row 1 place ${key} at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}

/** The late refusal has been seen above the list; once that window's rule (d) or another one (d-edit) is saved well, the line must be gone. */
type Later = "d" | "d-edit";
const noLine = async (p: Page, before: string[]) => { const l = (await view(p, before)).outside; return l.length ? [`a red line still stands after the good Save: ${N(l)}`] : []; };
const rowWords = async (p: Page, name: string) => (await row(p, name).allInnerTexts()).join(" / ").replace(/\s+/g, " ").trim();
const shows = (words: string, n: number) => new RegExp(`(?<![\\d.:])${n}(?![\\d.:])`).test(words);
async function rowLater(key: Later, width: number) {
  const edits = key === "d-edit", second = edits ? "Edit No renters" : "+ New rule", w = await world(), faults: string[] = [];
  try {
    const { h, a, p } = await open(w, width);
    await withEvidence(p, `row-1-${key}`, async () => {
      const before = (await view(p)).outside.map(x => x.text);
      await newRule(p); await nameBox(p).fill("Autumn"); await (await priorityBox(p)).fill("-1"); a.way = "late"; await saveRule(p);
      await until(p, () => a.asked[0]?.status ?? 0, Boolean, 6000); const status = a.asked[0]?.status ?? 0;
      check(status >= 400 && status < 500 && autumns(w) === 0, "set-up: the server has refused Autumn, its answer waits", { status, stored: stored(w), asked: a.asked });
      await inWindow(p, "Cancel").click(); check(await windowGone(p), "set-up: Cancel closes the first window while its answer waits", (await view(p)).title);
      check(!h.writes().some(e => e.status), "set-up: no answer has reached the page yet", asked(h));
      await letGo(h, a);
      const now = await view(p, before); if (now.open) faults.push(`after the answer: a window has opened, "${now.title}"`);
      faults.push(...(await lineFaults(p, before)).map(f => "after the answer: " + f), ...await listFaults(p, { Winter: 1, "No renters": 1, Autumn: 0 }, "after the answer", 2));
      if (autumns(w)) faults.push(`stored after the answer: ${autumns(w)} rules Autumn`);
      if (faults.length) await picture(p, `red-row-1-${key}-answer`);
      if (now.open) { await inWindow(p, "Cancel").click(); await windowGone(p); }
      // While this window is open the line may stand or not: nothing is judged before its Save.
      if (edits) { await h.edit("No renters"); await nameBox(p).fill(DRAFT); } else { await newRule(p); await nameBox(p).fill("Autumn"); await (await priorityBox(p)).fill("5"); }
      const last = () => edits ? h.writes().filter(e => (e.body ?? "").includes(DRAFT)) : posts(h, "Autumn").slice(1);
      await saveRule(p); await until(p, last, l => l.length && l.every(e => e.status), 6000); await rest(h);
      if (!await windowGone(p)) faults.push(`after the last Save rule the window stays open: ${N((await view(p)).inside.filter(x => x.red || x.under).map(x => x.text))}`);
      const sent = last(); if (sent.length !== 1 || (sent[0]!.method === "POST") === edits || sent[0]!.status >= 300) faults.push(`one good ${edits ? `change to ${DRAFT}` : "second POST of Autumn"} wanted, saw ${N(sent.map(e => [e.method, e.status]))}`);
      if (edits) faults.push(...postFaults(h, "Autumn"));
      const mine = w.rules().filter(r => r.rule_name === "Autumn"), renters = w.one(w.renters);
      if (edits ? mine.length || short(renters) !== "My draft, disqualification, 3, active" : mine.length !== 1 || mine[0]!.priority !== 5 || N(renters) !== w.first.renters) faults.push(`stored: ${edits ? "My draft in place of the name No renters, no Autumn" : "Autumn once with Priority 5, No renters as it was"} wanted`);
      if (N(w.one(w.winter)) !== N(w.first.winter)) faults.push("stored: Winter has changed");
      const want: Record<string, number> = edits ? { Winter: 1, "No renters": 0, Autumn: 0, [DRAFT]: 1 } : { Winter: 1, "No renters": 1, Autumn: 1 };
      faults.push(...await listFaults(p, want, "at the end", edits ? 2 : 3));
      // The Priority in the list is held only if the list shows one: No renters' own row, with its 3, tells.
      const words = edits ? "" : await rowWords(p, "Autumn"); if (!edits && shows(await rowWords(p, "No renters"), 3) && !shows(words, 5)) faults.push(`the list at the end: Autumn's row doesn't show Priority 5: ${words}`);
      faults.push(...await noLine(p, before));
      const end = await view(p, before), names = Object.entries(await list(p, Object.keys(want))).map(([n, k]) => `${n} x${k}`);
      if (faults.length) await picture(p, `red-row-1-${key}-end`);
      tell(`T257 | row 1 place ${key} (${second}) | ${width} | window after the answer: ${now.open ? `"${now.title}", name "${now.name}"` : "none"} | list: ${names.join(", ")}, ${end.rows} rows${words && `, Autumn's row "${words}"`} | requests: ${asked(h)} | stored: ${stored(w)} | red lines: ` +
        `after the answer ${N(now.outside)}, at the end ${N(end.outside)} | ${faults.length ? "WRONG: " + faults.join("; ") : "ok"}`);
      expect(faults, `T257.1 row 1 place ${key} at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}

/** What the checks of row 1 and row 2 must catch, put into a page where nothing came late: right on every version. */
async function plants(width: number) {
  const w = await world();
  try {
    const { h, p } = await open(w, width);
    await withEvidence(p, "plants", async () => {
      const caught = (what: string, says: string[]) => { check(says.length, `a planted fault passes: ${what} at ${width}`, says); note("T257.1", `${width}: ${what}`, says.join("; ")); };
      const plant = async (what: string, code: string, read: () => Promise<string[]>) => { let says: string[] = []; await planted(p, code, async () => { says = await read(); return ""; }); caught(what, says); };
      const before = (await view(p)).outside.map(x => x.text);
      await newRule(p); await nameBox(p).fill("Autumn"); await priorityBox(p); await saveRule(p); check(await windowGone(p), "set-up: Autumn saved without any delay, its window closes", asked(h)); await rest(h);
      expect(postFaults(h, "Autumn"), "one ordinary Save").toEqual([]);
      await h.edit("No renters"); await addCondition(p); await draft(p, DRAFT); const was = await view(p), read = async () => windowFaults(await view(p), was);
      expect(await read(), "nothing planted yet").toEqual([]);
      await plant("the window closed by the answer", `style(win, "display: none")`, read);
      await plant("My draft gone from the box", `const n = document.querySelector("#lg-frr-name"), old = n.value; n.value = ""; back.push(() => { n.value = old; })`, read);
      await draft(p, DRAFT);
      await plant("a red line inside the window", `add(button("Cancel").parentElement.parentElement, '<p style="color:#c0392b">Priority must be 0 or more.</p>')`, read);
      await draft(p, DRAFT); expect(await read(), "after the planted faults are out again").toEqual([]);
      await saveRule(p); check(await windowGone(p), "set-up: the change with its condition is saved, the window closes", [asked(h), await view(p)]); await rest(h);
      check(short(w.one(w.renters)).startsWith(DRAFT) && /winter/.test(String(w.one(w.renters)!.conditions_json)), "set-up: My draft and its condition are stored", w.one(w.renters));
      // The line of a right (c), by hand: fixed at the top, the list in the middle of the window.
      const line = (top: number) => `add(document.body, '<p style="position:fixed;z-index:2147483647;margin:0;left:8px;top:${top}px;color:#c0392b;font-size:12px">Priority must be 0 or more.</p>');`, centre = `[...document.querySelectorAll("[data-frr-row]")].find(r => r.checkVisibility()).scrollIntoView({ block: "center" });`;
      const lines = () => lineFaults(p, before); let right: string[] = ["not read"];
      await planted(p, centre + line(4), async () => { right = await lines(); return ""; }); expect(right, "one red line above the list is right").toEqual([]);
      expect(await noLine(p, before), "no red line after a good Save").toEqual([]);
      await plant("a red line above the list after the last Save", centre + line(4), () => noLine(p, before));
      caught("the line above the list missing", await lines());
      await plant("the line twice", centre + line(4) + line(40), lines);
      await plant("the line covered", centre + line(4) + `add(document.body, '<div style="position:fixed;z-index:2147483647;left:0;top:0;width:100vw;height:30px;background:#fff"></div>')`, lines);
      const first = posts(h, "Autumn")[0]!; await p.evaluate(`fetch(${N(first.path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${N(first.body)} }).then(r => r.text())`); await rest(h);
      caught("a second POST of Autumn", postFaults(h, "Autumn"));
      tell(`T257 | plants | ${width} | all eight seen`);
    });
  } finally { await w.close(); }
}

async function row2(way: "double click" | "answer held between the clicks", width: number): Promise<string[]> {
  const w = await world(), faults: string[] = [];
  try {
    const { h, a, p } = await open(w, width);
    await withEvidence(p, "row-2-" + (way === "double click" ? "double" : "held"), async () => {
      const before = (await view(p)).outside.map(x => x.text); await newRule(p); await nameBox(p).fill("Autumn");
      await inWindow(p, "Save rule").scrollIntoViewIfNeeded(); await settle(p); const b = (await inWindow(p, "Save rule").boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
      if (way === "double click") await p.mouse.dblclick(x, y);
      else {
        a.way = "late"; await p.mouse.click(x, y); await until(p, () => a.asked[0]?.status ?? 0, Boolean, 6000); check(a.asked[0]?.status, "set-up: Autumn is stored, its answer waits", a.asked);
        await p.mouse.click(x, y); await p.waitForTimeout(500); a.release();
      }
      await until(p, () => posts(h, "Autumn"), l => l.length && l.every(e => e.status), 6000); await rest(h);
      faults.push(...postFaults(h, "Autumn")); if (autumns(w) !== 1) faults.push(`stored: ${autumns(w)} rules Autumn, not one`);
      const gone = await windowGone(p); if (!gone) faults.push("the window stays open");
      faults.push(...await listFaults(p, { Winter: 1, "No renters": 1, Autumn: 1 }, "at the end", 3)); const end = await view(p, before);
      tell(`T257 | row 2, ${way} | ${width} | window: ${gone ? "closed" : "open"} | list: ${end.rows} rows | requests: ${asked(h)} | stored: ${stored(w)} | red lines: ${N(end.outside)} | ${faults.length ? "WRONG: " + faults.join("; ") : "ok"}`);
      if (faults.length) await picture(p, "red-row-2-" + (way === "double click" ? "double" : "held"));
    });
  } finally { await w.close(); }
  return faults.map(f => `${way}: ${f}`);
}

/* ---------- the design: the line above the list; title, draft and buttons of the second window ---------- */
const RULES = ["Layout", "One place", "Minimal", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
type Rule = typeof RULES[number]; type Screen = "offer-rules" | "offer-rule-edit"; type Findings = [Rule, string][];
const TITLE = "[data-t257-title]";
const boxes = (p: Page, css: string) => p.evaluate(`[...document.querySelectorAll(${N(css)})].filter(e => e.checkVisibility()).map(e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })`) as Promise<{ left: number; right: number; top: number; bottom: number }[]>;

async function lineFindings(p: Page, width: number, before: string[]): Promise<Findings> {
  const out: Findings = [], say = (rule: Rule, ok: unknown, says: string) => { if (!ok) out.push([rule, says]); };
  const add = newButton(p), n = await add.count(); say("Controls", n === 1 && await add.first().isEnabled(), `+ New rule stands there ${n} times or can't be pressed`);
  const at = p.locator(LINES), v = await view(p, before);
  if (await at.count() !== 1) return [...out, ...RULES.map((r): [Rule, string] => [r, `not one red line to judge: ${N(v.outside)}`])];
  const text = (await at.innerText()).replace(/\s+/g, " ").trim(), o = await look(p, text, true), [r] = await boxes(p, LINES), rows = await boxes(p, "[data-frr-row]"), lines = await lineCount(at);
  say("Layout", o.top.join() === ["Back", AUCTION, "Save"].join(), `on top stand only: ${o.top.join(", ") || "none"}`);
  say("Layout", r && r.bottom <= Math.min(...rows.map(x => x.top)) + 1, `the line doesn't stand above the list: ${N(r)}`);
  say("One place", v.outside.length === 1, `red lines outside the window: ${N(v.outside)}`);
  say("Minimal", r && r.bottom - r.top <= lines * 22 + 20, `the line of ${lines} rows takes ${r && r.bottom - r.top} px of height`);
  say("Words", /priority/i.test(text), `the line doesn't name Priority: ${text}`); // today's words stay (S0:OFFER-RULES-REFUSALS): not counted
  const inLine = await at.locator("button, a, input, select, textarea").count(); say("Controls", !inLine, `${inLine} controls inside the line`);
  say("Look", o.colour === "#c0392b" && Math.abs(o.size - 11.5) <= 0.1 && o.weight === "600" && /^["']?Inter\b/.test(o.font), `the line is ${o.colour} ${o.size}px/${o.weight} ${o.font.slice(0, 30)}, not #c0392b Inter 11.5px/600`);
  say("Look", !o.grounds.length, `the line has a ground: ${o.grounds.join(", ")}`);
  const hidden = await notWhole(at); say("Clear", !hidden, `the line isn't whole in sight: ${hidden}`);
  say("Phone and computer", lines <= (width === 390 ? 2 : 1), `the line takes ${lines} rows at ${width}: ${text}`);
  say("Phone and computer", r && r.left >= -0.5 && r.right <= width + 0.5, `the line goes from ${r?.left} to ${r?.right} in a window of ${width}`);
  return out;
}
const LINE_BREAKS: [Rule, string, string][] = [
  ["Layout", "Back hidden", `for (const e of document.querySelectorAll("a, button")) if (/^(\\W*Back\\b|‹ ?Auctions$)/.test(e.innerText.trim())) style(e, "display: none")`],
  ["Layout", "the line under the first row", `const r = [...document.querySelectorAll("[data-frr-row]")].find(e => e.checkVisibility()); style(line, "position: relative; top: " + (r.getBoundingClientRect().bottom - line.getBoundingClientRect().top + 10) + "px")`],
  ["One place", "the line twice", `add(line.parentElement, '<p style="color:#c0392b">' + line.innerText + " </p>")`],
  ["Minimal", "the line 300 px high", `style(line, "min-height: 300px; display: block")`],
  ["Words", "another sentence", `words(line, "Something went wrong here")`],
  ["Controls", "+ New rule hidden", `for (const e of document.querySelectorAll("a, button")) if (/^\\+\\s*New rule$/i.test(e.innerText.trim())) style(e, "display: none")`],
  ["Look", "the line in pink", `style(line, "color: #ff69b4")`], ["Look", "the line in 17 px", `style(line, "font-size: 17px")`], ["Look", "a ground", `style(line, "background-color: #fde8e8")`],
  ["Clear", "the line covered", `const r = line.getBoundingClientRect(); add(document.body, '<div style="position:fixed;z-index:2147483647;background:#fff;left:0;width:100vw;height:' + (r.height + 20) + 'px;top:' + (r.top - 10) + 'px"></div>')`],
  ["Phone and computer", "the line past the window", `style(line, "position: relative; left: 1200px")`],
];

async function windowFindings(p: Page, width: number, was: View): Promise<Findings> {
  const out: Findings = [], say = (rule: Rule, ok: unknown, says: string) => { if (!ok) out.push([rule, says]); };
  const v = await view(p); if (!v.open) return RULES.map(r => [r, "no second window is open after the late answer"]);
  const show = (css: string) => p.locator(css).first().evaluate((e: any) => e.scrollIntoView({ block: "nearest" }));
  await show("#lg-frr-name"); await show(TITLE);
  const o = await look(p, v.title), [t] = await boxes(p, TITLE), [n] = await boxes(p, "#lg-frr-name"), b = o.buttons, came = v.inside.filter(x => !was.inside.some(y => y.text === x.text));
  say("Layout", t && n && b.length && t.bottom <= n.top + 2 && n.bottom <= Math.min(...b.map(x => x.top)), `title, name and buttons don't stand one under the other: ${N({ t, n, b })}`);
  const values = await p.locator("#lg-frr-modal input:visible").evaluateAll((l: any[]) => l.map(e => e.value)), same = values.filter(x => x === DRAFT).length; say("One place", v.name === DRAFT && same === 1, `${DRAFT} stands in ${same} boxes, the name box holds "${v.name}"`);
  const under = came.filter(x => x.under).map(x => x.text); say("Minimal", !under.length, `under the buttons stands ${N(under)}`);
  say("Words", /^edit rule$/i.test(v.title), `the title says "${v.title}", not Edit rule`);
  say("Controls", b.map(x => x.name).sort().join() === "Cancel,Delete,Save rule" && !o.controls.length, `Save rule, Cancel, Delete once each and nothing beside them: ${N([b.map(x => x.name), o.controls])}`);
  const red = came.filter(x => x.red).map(x => x.text); say("Look", !red.length, `new red words in the window: ${N(red)}`);
  for (const [what, css] of [["the title", TITLE], ["the name box", "#lg-frr-name"]] as const) { await show(css); const cut = await notWhole(p.locator(css)); say("Clear", !cut, `${what} isn't whole in sight: ${cut}`); }
  const mid = b.map(x => (x.top + x.bottom) / 2);
  say("Phone and computer", b.length === 3 && Math.max(...mid) - Math.min(...mid) <= 2 && b.every(x => x.left >= -0.5 && x.right <= width + 0.5), `Save rule, Cancel, Delete don't stand in one row inside ${width}: ${N(b)}`);
  for (const name of ["Save rule", "Cancel", "Delete"]) { const one = inWindow(p, name); if (await one.count() !== 1) continue; await one.evaluate((e: any) => e.scrollIntoView({ block: "nearest" })); const cut = await notWhole(one); say("Phone and computer", !cut, `${name} isn't whole in sight: ${cut}`); }
  return out;
}
const T = `document.querySelector("${TITLE}")`;
const WINDOW_BREAKS: [Rule, string, string][] = [
  ["Layout", "the title 700 px lower", `style(${T}, "position: relative; top: 700px")`],
  ["One place", "a second box with My draft", `add(button("Cancel").parentElement.parentElement, '<input value="My draft">')`],
  ["Minimal", "words under the buttons", `const r = button("Cancel").getBoundingClientRect(); add(win, '<p style="position:fixed;z-index:2147483647;margin:0;left:20px;top:' + (r.bottom + 6) + 'px">Autumn was not saved</p>')`],
  ["Words", "a sentence as title", `words(${T}, "Change this rule of the funnel here")`],
  ["Controls", "a file box beside the buttons", `add(button("Cancel").parentElement, '<input type="file">')`],
  ["Look", "a red line in the window", `add(button("Cancel").parentElement.parentElement, '<p style="color:#c0392b">Priority must be 0 or more.</p>')`],
  ["Clear", "the name box covered", `const n = document.querySelector("#lg-frr-name"), c = add(n.parentElement, '<div></div>'), r = n.getBoundingClientRect(); style(c, "position: absolute; z-index: 2147483647; background: #ffffff; width: " + r.width + "px; height: " + (r.height + 4) + "px; left: 0px; top: 0px"); const s = c.getBoundingClientRect(); style(c, "left: " + (r.left - s.left) + "px; top: " + (r.top - s.top - 2) + "px")`],
  ["Phone and computer", "Delete in a second row", `style(button("Delete"), "position: relative; top: 40px")`],
];

async function visit(screen: Screen, width: number): Promise<{ found: Findings; missed: Findings }> {
  const w = await world({ full: true });
  try {
    const o = await open(w, width), { h, a, p } = o, missed: Findings = []; let found: Findings = [];
    await withEvidence(p, "design-" + screen, async () => {
      const before = (await view(p)).outside.map(x => x.text), was = await twoWindows(w, o, "c", true); await letGo(h, a);
      let read = () => windowFindings(p, width, was), breaks = WINDOW_BREAKS;
      if (screen === "offer-rules") {
        check((await view(p)).open, "set-up: the second window is still open for its Save", asked(h)); await saveRule(p); check(await windowGone(p), "set-up: the window closes after its Save", [asked(h), await view(p)]); await rest(h);
        const names = await listFaults(p, { Winter: 1, [DRAFT]: 1, [LONG]: 1 }, "after the Save", 3); check(!names.length, "set-up: the three rules", names);
        await view(p, before, true); read = () => lineFindings(p, width, before); breaks = LINE_BREAKS;
      }
      await settle(p); await picture(p, screen);
      if (screen === "offer-rule-edit" && await inWindow(p, "Save rule").count() === 1) { await inWindow(p, "Save rule").scrollIntoViewIfNeeded(); await settle(p); await picture(p, screen + "-buttons"); }
      found = await read();
      if (screen === "offer-rules" ? await p.locator(LINES).count() === 1 : (await view(p)).open) for (const [rule, what, code] of breaks) {
        let says: string[] = []; await planted(p, code, async () => { says = (await read()).filter(f => f[0] === rule && !found.some(x => x[1] === f[1])).map(f => f[1]); return ""; });
        if (says.length) note(rule, `${screen} ${width}: ${what}`, says.join("; ")); else missed.push([rule, `a planted fault passes: ${what}`]);
      }
      tell(`T257 | design ${screen} | ${width} | ${found.length ? "WRONG: " + found.map(f => f.join(": ")).join(" || ") : "ok"}${missed.length ? " | " + N(missed) : ""}`);
    });
    return { found, missed };
  } finally { await w.close(); }
}
/** One visit serves the eight rules of a screen; picked alone with -t, a rule makes the visit itself. */
const visits = new Map<string, ReturnType<typeof visit>>();
function visited(screen: Screen, width: number) { const key = screen + width; if (!visits.has(key)) visits.set(key, visit(screen, width)); return visits.get(key)!; }

describe.skipIf(!hasSqlite)("T257.1 a late answer to a new offer rule", () => {
  for (const width of [1280, 390]) for (const key of (width === 1280 ? ["a", "b", "c", "c-new", "d", "d-edit"] : ["a", "c", "d"]) as (Key | Later)[])
    it(`row 1 place ${key} at ${width}`, async () => {
      const red: string[] = []; // the row itself first; its checks are then proven in a world of their own
      await (key === "d" || key === "d-edit" ? rowLater(key, width) : row1(key, width)).catch(e => red.push(String(e?.message ?? e))); if (key === "a") await plants(width).catch(e => red.push("PLANTS: " + String(e?.message ?? e)));
      if (red.length) throw new Error(red.join("\n"));
    }, 115_000);
  it("row 2 at 1280", async () => {
    const red: string[] = []; for (const way of ["double click", "answer held between the clicks"] as const) red.push(...await row2(way, 1280).catch(e => [`${way}: ${String(e?.message ?? e)}`]));
    expect(red, "T257.1 row 2").toEqual([]);
  }, 115_000);
  for (const width of [1280, 390]) for (const screen of ["offer-rules", "offer-rule-edit"] as const) for (const rule of RULES)
    it(`Design ${rule} ${screen} ${width}`, async () => { const { found, missed } = await visited(screen, width), of = (l: Findings) => l.filter(f => f[0] === rule).map(f => f[1]);
      expect([...of(found), ...of(missed)], `${rule} on ${screen} at ${width}`).toEqual([]); }, 115_000);
});
