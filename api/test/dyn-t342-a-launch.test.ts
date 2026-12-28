// @ts-nocheck -- see helpers/dyn-t342-a-launch.
// T342.3: Launch, Status with the check open. From the page of the order alone; every case has a world of its own.
import { describe, it, vi } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { settle } from "./helpers/dyn-t249";
import { LANDER, answer } from "./helpers/dyn-t272-kinds";
import { LONG, readBar, rename } from "./helpers/dyn-t284";
import { CLOSES, INK, OPENS, RED, TODAY, again, asksNow, auctionRow, broken, errors, foldHead, held, keptTyped, landed, launch, pressCheck, pressFix, publish, read, refusalFaults, refusalNow, repair, rowFaults, goodAuction, savedFirst, secondFunnel, settingsNow, step, toCheck, toSettings, type, versions, warned } from "./helpers/dyn-t342-a-launch";
vi.setConfig({ testTimeout: 100_000 });
const N = JSON.stringify, says = F => F.map(f => f.says), warnings = t => { const a = answer(t.r), W = [...a.lines.filter(l => l.level === "Warning").map(l => l.text), ...a.folds.map(f => f.text)], ids = new Set(a.folds.flatMap(f => f.ids.map(i => i.text))); return r => W.includes(r.text) || ids.has(r.text); };

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  it(`T342.3 line 1 toggle ${width}: Open check, Close check, by mouse, Space and Enter`, () => launch("launch-check", "line 1 toggle", width, async t => {
    await warned(t); const look = async (label, open, focus) => { const v = await read(t.p), bad = []; if (v.toggle?.text !== (open ? CLOSES : OPENS)) bad.push(`the link reads ${N(v.toggle?.text ?? "nothing")}`); if (!!v.rows.length !== open) bad.push(`${v.rows.length} rows stand there`); if (v.toggle?.expanded !== String(open)) bad.push(`aria-expanded is ${v.toggle?.expanded}`); if (focus && !v.toggle?.focus) bad.push("the keyboard left the link"); step(t, label, open ? `open, ${CLOSES}` : `closed, ${OPENS}`, { toggle: v.toggle, rows: v.rows.length }, bad); };
    await look("at first", false); for (const key of ["mouse", "Space", "Enter"]) for (const open of [true, false]) { if (key === "mouse") await pressCheck(t.p); else await t.p.keyboard.press(key); await settle(t.p); await look(`${key}, ${open ? "open" : "close"}`, open, true); }
  }));
  it(`T342.3 line 2 warning ${width}: the check with one warning`, () => launch("launch-check", "line 2 warning", width, async t => { await warned(t); await pressCheck(t.p); const v = await read(t.p); step(t, "the rows", "mark, words, arrow; the warning in its colour", v, says(rowFaults(v, r => r.text === LANDER))); }));
  it(`T342.3 line 2 rows ${width}: every kind of row, the folds closed`, () => launch("launch-errors", "line 2 rows", width, async t => { await errors(t); const v = await read(t.p); step(t, "the rows", "every row its mark in one column, warnings in their colour, arrows at the end", v.rows.map(r => [r.text.slice(0, 22), r.colour, r.mark?.x, r.arrows]), says(rowFaults(v, warnings(t)))); }));
  it(`T342.3 line 2 fold ${width}: a fold opened by mouse on its words, closed and opened by keyboard`, () => launch("launch-errors", "line 2 fold", width, async t => {
    await errors(t); const { p } = t, name = answer(t.r).folds[1].text, ids = answer(t.r).folds[1].ids.length, h = foldHead(p, name);
    for (const [key, open] of [["mouse", true], ["Enter", false], ["Space", true]]) { if (key === "mouse") await p.getByText(name, { exact: true }).filter({ visible: true }).click(); else await p.keyboard.press(key); await settle(p); const v = await read(p), i = v.rows.findIndex(r => r.text === name), under = v.rows.slice(i + 1), bad = [];
      if (v.rows[i]?.open !== String(open) || under.length !== (open ? ids : 0)) bad.push(`${under.length} rows under it, open is ${v.rows[i]?.open}`); if (!await h.evaluate(e => e === document.activeElement || e.contains(document.activeElement))) bad.push("the keyboard left the fold");
      if (open) bad.push(...[...new Set(says(rowFaults({ ...v, rows: v.rows.slice(i) }, warnings(t))).map(x => x.replace(/plan_\d+/, "plan_n")))].slice(0, 6)); step(t, key, open ? `open, ${ids} rows, each its mark and colour` : "closed", `${under.length} rows, ${N(under[0] ?? "").slice(0, 260)}`, bad); }
  }));
  it(`T342.3 line 3 auction ${width}: refused by the server itself: the version, its Fix, the refusal`, () => launch("launch-errors", "line 3 auction", width, async t => { const v = await broken(t, false); await auction(t, v, false); }));
  it(`T342.3 line 3 second ${width}: version B is broken, A is open`, () => launch("launch-errors", "line 3 second", width, async t => { const v = await broken(t, true); await auction(t, v, true); }));
  /** A and B both without a valid auction, West's Save refused by the server; the one row of the auction names A, and its Fix leads there. */
  async function both(t) {
    const pick = await goodAuction(t, "First pick"), a = versions(t)[0], b = await broken(t, true); await broken(t, false); const on = await publish(t); return { a, b, on, pick, ok: await names(t, "both are broken", a, on) };
  }
  async function names(t, label, v, on) {
    const rows = (await read(t.p)).rows.filter(r => /auction/i.test(r.text)), bad = on ? ["West was published"] : []; if (rows.length !== 1) bad.push(`${rows.length} rows of the auction: ${N(rows.map(r => r.text))}`); else { if (!rows[0].text.startsWith(`Version ${v.label}: `)) bad.push(`${N(rows[0].text)} doesn't name version ${v.label}`); if (rows[0].links.filter(l => l.text === "Fix ›").length !== 1) bad.push("not one 'Fix ›' in it"); }
    step(t, label, `one row, 'Version ${v.label}: ...', one Fix`, rows, bad); return rows.length === 1 && rows[0].links.length > 0;
  }
  const toRow = toCheck;
  it(`T342.3 line 3 both ${width}: versions A and B are both broken: the row names the first, after its repair the second`, () => launch("launch-errors", "line 3 both", width, async t => {
    const { a, b, ok, pick } = await both(t); if (!ok) return; await pressFix(t.p, auctionRow(await read(t.p))); if (!await landed(t, "Fix, both are broken", a) || !await repair(t, a, pick)) return;
    const on = await again(t, true); await toRow(t); if (await names(t, "A is repaired", b, on)) { await pressFix(t.p, auctionRow(await read(t.p))); await landed(t, "Fix, A is repaired", b); }
  }));
  it(`T342.3 line 3 saved ${width}: the auction picked after 'Fix ›' is stored in that version alone`, () => launch("launch-errors", "line 3 saved", width, async t => {
    const second = await goodAuction(t, "Second pick"), { a, b, ok, pick } = await both(t); if (!ok) return; const alone = (label, v, was) => { const now = held(t, v), bad = []; if (now.auction !== was.auction) bad.push(`version ${v.label} holds the auction ${now.auction} instead of ${was.auction}`); if (now.pages !== was.pages) bad.push(`the pages of version ${v.label} are ${now.pages.slice(0, 200)} instead of ${was.pages.slice(0, 200)}`); step(t, label, `version ${v.label} as it was`, now, bad); };
    let wasA = held(t, a), wasB = held(t, b); await pressFix(t.p, auctionRow(await read(t.p))); if (!await landed(t, "Fix for A", a) || !await repair(t, a, pick)) return; alone("A is saved", b, wasB); alone("A is saved, its pages", a, { ...wasA, auction: pick });
    const on = await again(t, true); await toRow(t); if (!await names(t, "A is repaired", b, on)) return; wasA = held(t, a); wasB = held(t, b); await pressFix(t.p, auctionRow(await read(t.p))); if (!await landed(t, "Fix for B", b) || !await repair(t, b, second)) return; alone("B is saved", a, wasA); alone("B is saved, its pages", b, { ...wasB, auction: second });
  }));
  async function auction(t, v, second) {
    const { p } = t, on = await publish(t), a = await read(p), row = a.rows.find(r => /auction/i.test(r.text)), bad = says(refusalFaults(a, width)); if (on) bad.push("West was published"); if (!row) bad.push("no row of the auction: " + N(a.rows.map(r => r.text)));
    const names = row && (second ? new RegExp(`(version|variant)?\\s*\\b${v.label}\\b`) : new RegExp(`${v.name}|\\b(version|variant)\\s+${v.label}\\b`, "i")); if (row && (row.text === TODAY || !names.test(row.text))) bad.push(`${N(row.text)} doesn't name ${v.name}, version ${v.label}`); const fix = row?.links.filter(l => l.text === "Fix ›") ?? []; if (fix.length !== 1) bad.push(`${fix.length} times 'Fix ›' in it`);
    step(t, "Publish with a missing auction", `not published, the row names ${v.name} ${v.label}, one Fix, the refusal ${width >= 1280 ? "beside Save" : "in its own row"}`, { row, refusal: a.refusal }, bad); if (!fix.length) return;
    await pressFix(p, row); await landed(t, "Fix", v);
  }
  it(`T342.3 fix funnel ${width}: the second funnel's version is broken, the first funnel is open`, () => launch("launch-errors", "fix funnel", width, async t => {
    const v = await secondFunnel(t), on = await publish(t), a = await read(t.p), row = auctionRow(a), bad = []; if (on) bad.push("West was published"); if (!row) bad.push("no row of the auction: " + N(a.rows.map(r => r.text))); else { if (!row.text.includes(v.name) || !/version/i.test(row.text)) bad.push(`${N(row.text)} doesn't name ${v.name} and its version`); if (row.links.filter(l => l.text === "Fix ›").length !== 1) bad.push("not one 'Fix ›' in it"); }
    step(t, "the row", `Second way, version ${v.label}: ..., one Fix`, row ?? "nothing", bad); if (row?.links.length) { await pressFix(t.p, row); await landed(t, "Fix", v); }
  }));
  const fixOf = async t => { const row = auctionRow(await read(t.p)), ok = !!row?.links.some(l => l.text === "Fix ›"); if (!ok) step(t, "Fix", "a 'Fix ›' in the auction's row", row ?? "no row", ["no 'Fix ›' of the auction"]); else await pressFix(t.p, row); return ok; };
  it(`T342.3 fix unsaved same ${width}: unsaved settings of the version that 'Fix ›' names`, () => launch("launch-errors", "fix unsaved same", width, async t => {
    const v = await broken(t, false); await publish(t); if (!await fixOf(t) || !await landed(t, "Fix", v)) return; await type(t); const asked = t.r.questions.length; await toRow(t); await toSettings(t); await keptTyped(t, "to Status and back", asked); await toRow(t);
    const n = t.r.questions.length; if (!await fixOf(t)) return; await t.p.waitForTimeout(1000); // the keyboard's place is read before the fold is opened to see the typing
    if (!await asksNow(t.p) && t.r.questions.length === n) await landed(t, "Fix once more, the box", v); await keptTyped(t, "Fix once more", n);
  }));
  it(`T342.3 fix unsaved other ${width}: unsaved settings of version A, 'Fix ›' names version B (decision 12)`, () => launch("launch-errors", "fix unsaved other", width, async t => {
    const { a, b, ok, pick } = await both(t); if (!ok || !await fixOf(t) || !await landed(t, "Fix, both are broken: the first", a) || !await repair(t, a, pick)) return;
    const on = await again(t, true); await toRow(t); if (!await names(t, "A is repaired", b, on)) return;
    await toSettings(t); const now = await settingsNow(t, a); if (!now.version) throw new Error(`SET-UP: the settings that open are ${N(now.titles)}, not version A's`); await type(t); await toRow(t);
    if (!await fixOf(t) || !await savedFirst(t, a)) return; await toRow(t); if (await fixOf(t)) await landed(t, "Fix after Cancel, the box", b);
  }));
  it(`T342.3 line 4 name ${width}: a long funnel name cut on top has its title (right already)`, () => launch("launch-check", "line 4 name", width, async t => { await rename(t.t284, LONG); await readBar(t.t284, "the long name", LONG); }));
  it(`T342.3 leave alone findings ${width}: which there are, their order and number, the finding stored before, Funnel status`, () => launch("launch-errors", "leave alone findings", width, async t => {
    await errors(t); const v = await read(t.p), a = answer(t.r), want = [...a.lines, ...a.folds].map(x => x.text), now = v.rows.map(r => r.text), bad = []; if (N(now) !== N(want)) bad.push(`the rows are ${N(now)}`); if (v.state?.text !== "Blocked · 3 errors") bad.push(`Check says ${v.state?.text}`); const old = v.rows.find(r => r.text === TODAY); if (old?.links.length) bad.push("the finding without a name has a link");
    for (const l of a.lines) { const r = v.rows.find(x => x.text === l.text), n = (l.fix ? 1 : 0) + (l.offer ? 1 : 0); if (r && r.links.length !== n) bad.push(`${N(l.text)} has ${r.links.length} links instead of ${n}`); if (l.level === "Error" && r && ![INK, RED].includes(r.colour)) bad.push(`the error ${N(l.text)} in ${r.colour}`); }
    for (const s of ["Draft", "Active", "Archived"]) if (await t.p.getByText(s, { exact: true }).filter({ visible: true }).count() < 1) bad.push(`${s} is missing in Funnel status`); if (t.r.stored("West").on) bad.push("West was published"); step(t, "every finding", "the same rows in the same order", now.map(x => x.slice(0, 20)), bad);
  }));
});

// The six widths in one world: the window is made narrower, as a person does it. 390 and 1280 with a world of their own: 'line 3 auction' and the design cases.
describe.skipIf(!hasSqlite)("six widths", () => {
  for (const [kind, name] of [["short", ""], ["long", LONG]]) it(`T342.3 refusal widths ${kind}: beside or under Save, whole, once, and gone when the errors are gone`, () => launch("launch-errors", "refusal widths " + kind, 1280, async t => {
    if (name) await rename(t.t284, name); const pick = await goodAuction(t, "First pick"), v0 = await broken(t, false); if (await publish(t)) throw new Error("SET-UP: West was published with a missing auction"); // the server itself refuses: only then can a person repair it on this page
    for (const w of [1280, 1024, 900, 768, 641, 390]) { await t.p.setViewportSize({ width: w, height: w < 800 ? 844 : 900 }); await settle(t.p); await t.p.waitForTimeout(300); const v = await read(t.p), r = v.refusal, bad = [...await refusalNow(t.p)];
      if (r?.save) { const beside = r.top < r.save.bottom && r.bottom > r.save.top; if (w === 1280 && kind === "short" && (!beside || r.right > r.save.left + 0.5)) bad.push("it doesn't stand beside Save"); if (w === 390 && beside) bad.push("it has no row of its own"); if (!beside && r.top < r.save.bottom - 0.5) bad.push("it stands above Save"); if (r.colour !== RED) bad.push("it stands there in " + r.colour); } else bad.push("the refusal or Save isn't there"); step(t, `${w} px`, w === 1280 && kind === "short" ? "beside Save, whole, once" : "beside Save or in its own row under it, whole, once", r ?? "nothing", bad); }
    await t.p.setViewportSize({ width: 1280, height: 900 }); await settle(t.p); await toSettings(t); if (!await repair(t, v0, pick)) return; const on = await again(t); await settle(t.p); await t.p.waitForTimeout(500); const v = await read(t.p); step(t, "the errors are gone, Save", "West is stored, no refusal", { on, refusals: v.refusals }, [...on ? [] : ["SET-UP: West isn't stored"], ...v.refusals ? ["the refusal still stands there"] : []]);
  }));
});
