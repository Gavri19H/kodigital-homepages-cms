// T285.1: an auction's Offer rules, every rule read whole and its buttons found at once, on the phone and on the computer
// (S0:OFFER-RULES-LAYOUT). Written from the page of the order alone, before the build was seen.
import { confirmRuleDelete } from "./helpers/s0-studio-question";
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { judge } from "./helpers/cms-design";
import { LONG, check, here, inRow, inWindow, lineCount, notWhole, picture, planted, row, settle, until, withEvidence, world, type Here } from "./helpers/dyn-t249";
import { newButton, newRule, note, rest, tell, view } from "./helpers/dyn-t257";
import { stored, windowGone } from "./helpers/dyn-t262";
import { FOURTH, LIST, addFaults, buttonFaults, listFaults, redirect, seen, short, sideways, storeFaults } from "./helpers/dyn-t285";

const N = JSON.stringify;
/** T342: the line after a refused press; no typed change stands there to copy. */
const CHANGED = "Changed in another window. Reload, then try again.";
/** LIST (or FULL) on the page, one world for each trial. */
async function open(name: string, width: number, full: boolean, run: (h: Here, more: Awaited<ReturnType<typeof redirect>> | null) => Promise<void>) {
  const w = await world({ full: true });
  try {
    const more = full ? await redirect(w) : null, h = await here(w, width);
    await withEvidence(h.p, `${name}-${width}`, async () => { await h.load(); await rest(h, 3000);
      const names = (await seen(h.p)).map(s => s.name), wanted = [...LIST.map(r => r.name), ...full ? [FOURTH] : []]; check(N(names) === N(wanted), "SET-UP: the rules stand in the list", names); await run(h, more); });
  } finally { await w.close(); }
}
async function told(h: Here, place: string, width: number, wanted: string, wrong: string[]) {
  tell(`T285 | ${place} | ${width} | wanted: ${wanted} | seen: ${(await seen(h.p)).map(short).join(" // ")} | ${wrong.length ? "WRONG: " + wrong.join(" || ") : "ok"}`);
  expect(wrong, `T285.1 ${place} at ${width}`).toEqual([]);
}
/** Printed for the reviewer, never expected. */
async function oldLook(h: Here, screen: string, width: number) {
  const all = await judge(h.p, { root: "#lg-frr-root", content: "[data-frr-row] td:nth-child(2)", tables: true });
  for (const f of all.slice(0, 40)) tell(`T285 OLD LOOK | ${screen} | ${width} | ${f.rule}: ${f.says.replace(/\s+/g, " ").slice(0, 240)}`); if (!all.length) tell(`T285 OLD LOOK | ${screen} | ${width} | nothing found`);
}

const list = (number: 1 | 2, width: number) => open(`row-${number}`, width, false, async h =>
  told(h, `row ${number}`, width, width === 390 ? "one white card a rule, name … with its title, label, Priority and type, four buttons in one row" : "one line a rule, names whole, the long one with its title, four buttons in one row", await listFaults(h.p, width)));

const add = (width: number) => open("row-3", width, false, async h => {
  const { p } = h, wrong = await addFaults(p), before = N((await seen(p)).map(s => [s.name, s.priority, s.type, s.label])), same = async (when: string) => { const now = N((await seen(p)).map(s => [s.name, s.priority, s.type, s.label])); if (now !== before) wrong.push(`the list changed ${when}: ${now}`); };
  await newRule(p); const v = await view(p); if (!v.open || v.title !== "New rule") wrong.push(`the window opened: ${v.open}, its title "${v.title}"`); await same("while the window is open");
  await inWindow(p, "Cancel").click(); if (!await windowGone(p)) wrong.push("Cancel left the window open"); await rest(h, 3000); await same("after Cancel");
  if (h.writes().length) wrong.push(`something was sent: ${N(h.writes().map(e => e.method))}`); wrong.push(...(await addFaults(p)).filter(x => !wrong.includes(x)).map(x => "after Cancel: " + x));
  await told(h, "row 3", width, "navy words without a frame, right under the last rule, at the left; New rule opens and closes, the list stays", wrong);
});

const press = (width: number) => open("row-4", width, false, async h => {
  const { p, w } = h, wrong: string[] = [];
  const STEPS: [string, string, string, string[]][] = [
    ["No renters", "Disable", "PATCH", ["Winter, Eligibility, active", "No renters, Disqualification, disabled", `${LONG}, Auction entry, disabled`]],
    ["Winter", "Duplicate", "POST", ["Winter, Eligibility, active", "No renters, Disqualification, disabled", `${LONG}, Auction entry, disabled`, "Winter (copy), Eligibility"]],
    ["Winter", "Delete", "DELETE", ["No renters, Disqualification, disabled", `${LONG}, Auction entry, disabled`, "Winter (copy), Eligibility"]]];
  const have = () => w.rules().filter(r => !r.deleted_at && !/deleted|archived/.test(r.status)).map(r => `${r.rule_name}, ${({ eligibility: "Eligibility", disqualification: "Disqualification", auction_entry: "Auction entry" } as Record<string, string>)[r.rule_type]}${/\(copy\)$/.test(r.rule_name) ? "" : ", " + r.status}`);
  for (const [name, button, method, wanted] of STEPS) {
    const from = h.writes().length, it = inRow(p, name, button); check(await it.count() === 1, `SET-UP: one ${button} at ${name}`, (await seen(p)).map(s => s.name)); await it.click();
    if (method === "DELETE") await confirmRuleDelete(p, name);
    await until(p, () => h.writes().slice(from), x => x.some(e => e.status), 6000); await rest(h, 5000); const sent = h.writes().slice(from).map(e => `${e.method} ${e.status}`), now = have();
    if (sent.length !== 1 || !new RegExp(`^${method} 2\\d\\d$`).test(sent[0]!)) wrong.push(`${button} ${name}: sent ${N(sent)}, not one ${method} that was stored`);
    if (N([...now].sort()) !== N([...wanted].sort())) wrong.push(`${button} ${name}: stored ${N(now)}, wanted ${N(wanted)}`); wrong.push(...await storeFaults(p, w, `after ${button} ${name}`));
    tell(`T285 | row 4 | ${width} | ${button} ${name} | sent ${sent.join(", ")} | stored: ${stored(w)}`);
  }
  const before = N((await seen(p)).map(s => [s.name, s.priority, s.type, s.label])); await h.load(); await rest(h, 3000); wrong.push(...await storeFaults(p, w, "after the reload"));
  const after = N((await seen(p)).map(s => [s.name, s.priority, s.type, s.label])); if (after !== before) wrong.push(`before the reload ${before}, after it ${after}`);
  await told(h, "row 4", width, "Disable, Duplicate and Delete once stored, the same rules before and after the reload", wrong);
});

const offerRules = (width: number) => open("picture-offer-rules", width, false, async h => {
  await h.p.evaluate("window.scrollTo(0, 0)"); await settle(h.p); await picture(h.p, "offer-rules"); await oldLook(h, "offer-rules", width);
});

/** The four rules with the refused Disable under the fourth, scrolled so that its card, the red line and + New rule are in sight; the picture. */
async function refused(h: Here, more: Awaited<ReturnType<typeof redirect>>, width: number) {
  const { p } = h, fourth = p.locator("[data-frr-row]").filter({ visible: true, hasText: FOURTH }); await more.elsewhere();
  await h.send(() => fourth.locator("button, a").filter({ hasText: /^\s*Disable\s*$/, visible: true }).click(), "412"); const line = p.getByText(CHANGED, { exact: true }).filter({ visible: true });
  const show = async () => { await p.evaluate("document.activeElement?.blur?.()"); await fourth.evaluate((e: any) => { e.scrollIntoView({ block: "center" }); for (let x = e.parentElement; x; x = x.parentElement) x.scrollLeft = 0; }); await p.mouse.move(1, 1); await settle(p); };
  await until(p, () => line.count(), n => n === 1, 3000); check(await line.count() === 1, "SET-UP: the refused Disable has its red line", (await p.locator("#lg-frr-root").innerText()).slice(0, 900));
  await show(); const hidden: string[] = []; for (const [what, it] of [["the fourth rule", fourth], ["the red line", line], ["+ New rule", newButton(p)]] as const) { const cut = await notWhole(it); if (cut) hidden.push(`${what} isn't whole in the picture: ${cut}`); }
  await picture(p, "states/state-list-full"); await oldLook(h, "state-list-full", width); tell(`T285 | picture state-list-full | ${width} | ${hidden.join(" || ") || "the fourth rule, the red line and + New rule in sight"}`);
  return { fourth, line, hidden };
}

const full = (width: number) => open("picture-state-list-full", width, true, async (h, more) => {
  const { p } = h, wrong: string[] = [], { fourth, line, hidden } = await refused(h, more!, width), cells = fourth.locator(":scope > *"); if (width === 390) wrong.push(...hidden);
  // the redirect's label, by its shown words, inside the cell of the type
  const label = cells.nth(2).getByText(/^\s*Redirect 100% → Winter loan/).filter({ visible: true }), never = fourth.getByText("Never redirects. Pick an offer with a link.", { exact: true });
  if (await label.count() !== 1) wrong.push(`the fourth rule's label stands there ${await label.count()} times: ${await cells.nth(2).innerText()}`);
  else { const n = await lineCount(label), box = await label.boundingBox(), cell = await cells.nth(2).boundingBox(), cut = await notWhole(label), dots = await label.evaluate((e: any) => (globalThis as any).getComputedStyle(e).textOverflow === "ellipsis" && !!e.closest("[title]")); if (n !== 1) wrong.push(`the label in ${n} lines`);
    if (!box || !cell || box.x < cell.x - 1 || box.x + box.width > cell.x + cell.width + 1 || box.y < cell.y - 1 || box.y + box.height > cell.y + cell.height + 1) wrong.push(`the label runs out of its cell: ${N(box)} in ${N(cell)}`);
    if (cut && !(dots && (JSON.parse(cut) as { by: string[] }).by.every(b => b === "its own words are cut"))) wrong.push(`the label isn't whole: ${cut}`); }
  if (await never.count() !== 1) wrong.push(`the note stands there ${await never.count()} times`); else { const cut = await notWhole(never); if (cut) wrong.push(`the note isn't whole: ${cut}`); }
  const cut = await notWhole(line), at = await line.boundingBox(), under = await fourth.boundingBox(); if (cut) wrong.push(`the red line isn't whole: ${cut}`);
  if (!at || !under || at.y < under.y + under.height - 1 || at.y > under.y + under.height + 24 || at.x < under.x - 1 || at.x + at.width > under.x + under.width + 1) wrong.push(`the red line doesn't stand under its rule, in its width: ${N(at)} under ${N(under)}`);
  for (const s of await seen(p)) if (s.out.length) wrong.push(`${s.name.slice(0, 20)}: out of its card or row: ${N(s.out)}`); if (width === 390) wrong.push(...await sideways(p));
  await told(h, "picture state-list-full", width, "the label in one line in its cell, the note and the red line whole, nothing out of its card", wrong);
});

/** Between the phone and the wide window: the four rules of state-list-full. */
const between = (width: number) => open("between", width, true, async (h, more) => {
  const { p } = h, wrong: string[] = [], { fourth } = await refused(h, more!, width); wrong.push(...await sideways(p)); const all = await seen(p);
  for (const r of [...LIST, { name: FOURTH, priority: 9, type: "Redirect to offer", label: "Active" as const }]) {
    const s = all.find(x => x.name === r.name)!, who = r.name.slice(0, 20), dotted = s.dots && s.title === r.name && s.room >= 150;
    if (!s.whole && !dotted) wrong.push(`${who}: name neither whole nor … with its title in 150 px: … ${s.dots}, title "${s.title}", ${s.room} px`);
    wrong.push(...await buttonFaults(r.name === FOURTH ? fourth : row(p, r.name), r));
    tell(`T285 | between | ${width} | ${who}: ${s.rows} lines, ${s.room} px${s.dots ? ", …" : ""}`);
  }
  await told(h, "between", width, "nothing scrolls sideways, every name whole or … with its title in 150 px or more, four buttons whole in one row", wrong);
});

/* ---------- planted: each fault must turn its own row's measure red ---------- */
const FIND = `const R = n => [...document.querySelectorAll("[data-frr-row]")].find(r => r.innerText.includes(n)), own = (r, t) => [...r.querySelectorAll("*")].reverse().find(e => [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim() === t)), add_ = [...document.querySelectorAll("button, a")].find(e => e.checkVisibility() && /^\\+\\s*New rule$/i.test(e.innerText.trim()));`;
type Read = (h: Here, width: number) => Promise<string[]>;
const rows: Read = (h, width) => listFaults(h.p, width), under: Read = h => addFaults(h.p), again: Read = h => storeFaults(h.p, h.w, "after the reload");
const PLANTS: Record<string, [Read, RegExp, string]> = {
  "a name in two lines": [rows, /^No renters: name in \d+ lines/, `style(own(R("No renters"), "No renters"), "display: block; width: 30px; max-width: 30px; min-width: 0; white-space: normal")`],
  "the long name without its title": [rows, /^Everybody.*: title ""/, `for (const e of [R(${N(LONG)}), ...R(${N(LONG)}).querySelectorAll("[title]")]) { const t = e.getAttribute("title"); if (t !== null) { e.removeAttribute("title"); back.push(() => e.setAttribute("title", t)); } }`],
  "the label Disabled broken": [rows, /^Everybody.*: label Disabled broken/, `style(own(R(${N(LONG)}), "Disabled"), "display: inline-block; width: 40px; min-width: 0; white-space: normal; word-break: break-all")`],
  "Delete pushed into a second row": [rows, /^Winter: buttons not in one row/, `style(own(R("Winter"), "Delete"), "position: relative; top: 30px")`],
  "Duplicate cut": [rows, /^Winter: button Duplicate not whole/, `style(own(R("Winter"), "Duplicate"), "width: 30px; min-width: 0; max-width: 30px; overflow: hidden; white-space: nowrap; flex: none")`],
  "+ New rule with a frame": [under, /has a frame/, `style(add_, "border: 1px solid #c4cad5")`],
  "+ New rule in the middle": [under, /isn't at the left/, `style(add_, "position: relative; left: 120px")`],
  "a rule missing after the reload": [again, /^after the reload/, `style(R("No renters"), "display: none")`],
};
const plant = (what: string, width: number) => open(`planted-${what.replace(/\W+/g, "-")}`, width, false, async h => {
  const [read, wanted, code] = PLANTS[what]!, mine = async () => (await read(h, width)).filter(x => wanted.test(x)); if (read === again) { await h.load(); await rest(h, 3000); }
  const start = await mine(); let red: string[] = []; await planted(h.p, FIND + code, async () => { await settle(h.p); red = await mine(); return ""; }); await settle(h.p); const end = await mine();
  tell(`T285 | planted ${what} | ${width} | before: ${start.join(" || ") || "ok"} | planted: ${red.join(" || ") || "NOT SEEN"} | after: ${end.join(" || ") || "ok"}`);
  if (red.length && !start.length) note("T285.1", `${what} ${width}`, red.join("; "));
  expect({ before: start, seen: red.length > 0, after: end }, `planted: ${what} at ${width}`).toEqual({ before: [], seen: true, after: [] });
});

describe.skipIf(!hasSqlite)("T285.1 Offer rules, the list of rules", () => {
  it("T285.1 row 1 at 390", () => list(1, 390), 115_000);
  it("T285.1 row 2 at 1280", () => list(2, 1280), 115_000);
  for (const width of [390, 1280]) {
    it(`T285.1 row 3 at ${width}`, () => add(width), 115_000);
    it(`T285.1 row 4 at ${width}`, () => press(width), 115_000);
    it(`T285.1 picture offer-rules at ${width}`, () => offerRules(width), 115_000);
    it(`T285.1 picture state-list-full at ${width}`, () => full(width), 115_000);
  }
  it("T285.1 between at 1024", () => between(1024), 115_000);
  // Once each: what belongs to the card at 390, the rest at 1280.
  for (const [i, what] of Object.keys(PLANTS).entries()) { const width = i % 2 ? 390 : 1280; it(`T285.1 planted ${what} at ${width}`, () => plant(what, width), 115_000); }
});
