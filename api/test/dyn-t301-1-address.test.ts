// T301.1: an address under Allowed URL with On approved list off. Save rule refuses in the page, names the switch and keeps everything; at 390 and 1280.
// From the page of the order and its rulings alone. Every case has its own world, prints one line a step and is judged at its end.
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { picture } from "./helpers/cms-design";
import { until, withEvidence, type Here } from "./helpers/dyn-t249";
import { CONDITION, cancel, edit, here, saveRule, setMore, storedFault, type World289 } from "./helpers/dyn-t289";
import { RULES } from "./helpers/dyn-t275-design";
import { judgeView, write, type Told } from "./helpers/dyn-t289d";
import { ADDRESS, EIGHT_HERE, MORE_HERE, NAME, TYPED, approvedWorld, differ, fillNew, forget, form, isGone, keptTold, keys, lineTold, makeStored, mustBe, place, plantHere, pressSave, rest, setFold, setSwitch, standIn, state, stepper, type Form, type Step } from "./helpers/dyn-t301";

interface Case { h: Here; w: World289; step: Step; width: number }
/** One case: its world, its steps, its faults told together. A step that ends early is a fault too. */
async function trial(what: string, width: number, body: (c: Case) => Promise<void>) {
  const w = await approvedWorld();
  try {
    const h = await here(w, width), reds: string[] = [], step = stepper(what, width, h, w, reds);
    await withEvidence(h.p, `t301-${what}`.replace(/ /g, "-"), async () => {
      try { await body({ h, w, step, width }); } catch (e) { await step("ended early", [String(e).slice(0, 600)]); }
      expect(reds, `${what} at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}
const says = (told: Told[]) => told.map(t => t.says);

/** Save rule, refused: nothing sent, the line as it must stand, every box as before. False: the window is gone. */
async function refused({ h, w, step }: Case, name: string, before: Partial<Form>): Promise<boolean> {
  const sent = await pressSave(h), s = await state(h.p), bad = [...sent.length ? [`the press sent ${sent.join(" + ")}`] : [], ...says(await lineTold(h.p, s))];
  if (s.open) bad.push(...differ(await form(h, w), before)); else bad.push("nothing is kept: the window is closed");
  await step(name, bad); return s.open;
}
/** The window of row 1, filled and read. */
async function filled(c: Case, name = "filled") { await fillNew(c.h, c.w); const f = await form(c.h, c.w); await c.step(name, [...differ(f, TYPED), isGone(await state(c.h.p))].filter(Boolean)); return f; }
/** Stored once, then Edit after a reload. */
async function storedOnce({ h, w, step }: Case, priority: number, address: boolean) {
  const want = await mustBe(w, priority, address); await saveRule(h); await step("Save rule", [storedFault(w, want)].filter(Boolean));
  await h.load(); await edit(h, NAME); const s = await state(h.p), bad = [isGone(s)]; if (address && s.fold !== "open") bad.push(`Allowed URL is ${s.fold}, not open`);
  await setFold(h.p, true); bad.push(...differ(await form(h, w), { ...TYPED, address: address ? ADDRESS : "", switch: address ? "on" : "off" })); await step("reload, Edit", bad.filter(Boolean));
}

async function row2(c: Case, name: string, change: () => Promise<void>, address: boolean) {
  const { h, w, step } = c, { p } = h; let before = await filled(c);
  if (await refused(c, "Save rule refused", before)) {
    for (const [what, key, value] of [["one letter typed", "x", ADDRESS + "x"], ["the letter taken out", "Backspace", ADDRESS]] as const) {
      await keys(p, [key]); await p.waitForTimeout(600); const s = await state(p); await step(what, [...says(await lineTold(p, s)), s.address === value ? "" : `the box holds ${JSON.stringify(s.address)}, not ${value}`].filter(Boolean)); }
  } else { forget(w); await h.load(); before = await filled(c, "no refusal on this version: a fresh window for the rest"); }
  const from = h.log.length; await change(); const s = await until(p, () => state(p), x => !x.lines.length, 1000);
  await step(name, [isGone(s), h.writes(from).length ? "it was sent before Save rule" : ""].filter(Boolean)); await storedOnce(c, Number(before.priority), address);
}

/* ---------- design ---------- */
const NEW = "offer-rule-address", EDIT = "offer-rule-address-edit", FULL = "offer-rule-address-full";
const LONG_ADDRESS = `${ADDRESS}/winter-loans-for-small-businesses?campaign=everybody-from-the-winter-campaign&source=facebook&medium=paid-social&step=2`;
const NOT_HERE = [["Funnel editor", "Its five tabs aren't here."], ["Side panel", "No part's settings are opened."], ["Canvas", "No section is drawn here."]] as const;
const OLD = ["S0:OFFER-RULES-CONDITIONS: all between the line Conditions with its bar and the fold More", "S0:OFFER-RULES-CONDITIONS: an open fold's arrow stands 2 px left of the edge",
  "S0:OFFER-RULES-LAYOUT, S0:OFFER-RULES-TOP, S0:CMS-TOP-BAR-LOOK: the page behind the window", "S0:OFFER-RULES-REFUSALS: the server's own words for a host that isn't approved"];
/** The refused window; where the version doesn't refuse, the same window with the test's own line, said in the log. Told: what was missing. */
// T302 fits the condition on one row, shortening the window by 51 px.
function measured(s: Awaited<ReturnType<typeof state>>, width: number): Told[] {
  if (!s.panel || !s.save || !s.line) return [{ rule: "Layout", says: "window, Save rule and line can't be measured: one isn't there" }];
  const want: [string, number, number][] = [["the window's top", s.panel.top, 32], ["the window's end", s.panel.bottom, 610], ["Save rule's top", s.save.top, 550], ["the line's top", s.line.box.top, 584], ["the line's width", s.line.box.right - s.line.box.left, width === 390 ? 346 : 536],
    ["the line's left", s.line.words.left, width === 390 ? 22 : 372], ["Save rule's left", s.save.left, width === 390 ? 22 : 372], ...(width === 390 ? [["the window's left", s.panel.left, 10], ["the window's right", s.panel.right, 380]] as [string, number, number][] : [])];
  return want.filter(([, got, should]) => Math.abs(got - should) > 2).map(([what, got, should]) => ({ rule: "Layout" as const, says: `${what} is at ${Math.round(got * 10) / 10}, measured was ${should}` }));
}

async function refusedView({ h, w, step }: Case, screen: string): Promise<void> {
  const { p } = h, open = async () => { if (screen === NEW) return fillNew(h, w); await makeStored(w, NAME); await h.load(); await edit(h, NAME); await setFold(p, true); await setSwitch(p, false); };
  await open(); const end = (await state(p)).panel?.bottom ?? 0, tall = Math.abs(end - 588) > 2 ? [`Layout | without the line the window ends at ${Math.round(end)}, measured was 588`] : [];
  const sent = await pressSave(h), s = await state(p); if (s.line && s.open) return step(`${screen}, refused`, [...tall, ...sent.map(x => "sent " + x)]);
  const missing = says(await lineTold(p, s)); forget(w); await h.load(); await open(); const where = await standIn(p); await rest(p);
  await step(`${screen}, NO LINE on this version: the test's own line stands in ${where}`, [...tall, ...missing]);
}
async function judged({ h, step, width }: Case, screen: string) {
  const { p } = h; await rest(p); await picture(p, screen); const s = await rest(p);
  const told = [...await judgeView(p, place(p, screen), "redirect before"), ...await lineTold(p, s), ...measured(s, width), ...keptTold(s).map(k => ({ rule: "Clear", says: k }) as Told)];
  for (const rule of RULES) write("t301.txt", `T301 RULE ${rule} | ${screen} ${width} | ${told.filter(t => t.rule === rule).length} findings`);
  for (const [rule, why] of NOT_HERE) write("t301.txt", `T301 RULE ${rule} | ${screen} ${width} | NOT HERE: ${why}`);
  for (const old of OLD) write("t301.txt", `T301 OLD, named by the rulings, not judged | ${screen} ${width} | ${old}`);
  await step(`${screen}, the eight rules`, told.map(t => `${t.rule} | ${t.says}`), `window ends at ${Math.round(s.panel?.bottom ?? 0)}, Save rule at ${Math.round(s.save?.left ?? 0)}, ${Math.round(s.save?.top ?? 0)}, line at ${Math.round(s.line?.words.left ?? 0)}, ${Math.round(s.line?.box.top ?? 0)}, ${Math.round((s.line?.box.right ?? 0) - (s.line?.box.left ?? 0))} wide`);
}

for (const width of [390, 1280]) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  const run = (name: string, body: (c: Case) => Promise<void>) => it(`${name} at ${width}`, () => trial(name, width, body), 90_000);

  run("T301.1 row 1", async c => {
    const before = await filled(c); if (!await refused(c, "Save rule", before)) return;
    await setFold(c.h.p, false); await c.step("Allowed URL closed by its own words", []);
    if (await refused(c, "Save rule again", before)) await refused(c, "Save rule a third time", before);
  });
  run("T301.1 row 2 switch", c => row2(c, "the switch on", () => setSwitch(c.h.p, true), true));
  run("T301.1 row 2 emptied", c => row2(c, "the box emptied", () => keys(c.h.p, ["Backspace"], true), false));
  run("T301.1 row 2 spaces", c => row2(c, "only spaces in the box", () => keys(c.h.p, ["Space", "Space", "Space"], true), false));

  run("T301.1 row 3", async c => {
    const { h, w, step } = c, { p } = h, stored = { ...TYPED, switch: "on" as const }, want = await mustBe(w, 5, true), none = await mustBe(w, 5, false);
    await makeStored(w); await h.load(); await edit(h, NAME); await step("Edit", differ(await form(h, w), stored));
    await setSwitch(p, false); const before = await form(h, w); await step("the switch off", differ(before, TYPED));
    if (await refused(c, "Save rule", before)) {
      await setFold(p, false); if (await refused(c, "Allowed URL closed, Save rule again", before)) await cancel(p);
      await step("Cancel", [storedFault(w, want)].filter(Boolean));
    } else { forget(w); await makeStored(w); await h.load(); await edit(h, NAME); await setSwitch(p, false); await cancel(p); await step("not refused on this version: stored anew, the switch off, Cancel", [storedFault(w, want)].filter(Boolean)); }
    await edit(h, NAME); await step("Edit after Cancel", [...differ(await form(h, w), stored), isGone(await state(p))].filter(Boolean));
    await setSwitch(p, false); await keys(p, ["Backspace"], true); await step("the switch off, the box emptied", [isGone(await state(p))].filter(Boolean));
    await saveRule(h); await step("Save rule without an address", [storedFault(w, none)].filter(Boolean));
  });

  run("Design new", async c => { await refusedView(c, NEW); await judged(c, NEW); });
  run("Design edit", async c => {
    await refusedView(c, EDIT); await judged(c, EDIT);
    const { h, w, step } = c, { p } = h; await makeStored(w, NAME + " full", { conditions_json: CONDITION, redirect_url: LONG_ADDRESS }); await h.load(); await edit(h, NAME + " full"); await setFold(p, true); await setSwitch(p, false);
    let note = "", s; const sent = await pressSave(h); s = await state(p); const bad = s.line && s.open ? sent.map(x => "sent " + x) : says(await lineTold(p, s));
    if (!s.open) { w.s.db.prepare("DELETE FROM leadgen_funnel_rules WHERE rule_name = ?").run(NAME + " full"); await makeStored(w, NAME + " full", { conditions_json: CONDITION, redirect_url: LONG_ADDRESS }); await h.load(); await edit(h, NAME + " full"); await setFold(p, true); await setSwitch(p, false); }
    await setMore(p, true); if (!s.line || !s.open) note = "NO LINE on this version, the test's own stands in " + await standIn(p);
    await rest(p); await p.locator("[data-t249-line]").scrollIntoViewIfNeeded(); s = await rest(p);
    await step(`${FULL}, More and Allowed URL open`, [...bad, ...says(await lineTold(p, s)), s.address === LONG_ADDRESS ? "" : `the box holds ${s.address}`, s.fold === "open" ? "" : "Allowed URL is " + s.fold].filter(Boolean), note); await picture(p, FULL);
  });

  run("planted faults", async c => {
    const { h, step } = c, { p } = h, quiet: Step = (name, _faults, note) => step(name, [], note); // that no line comes is told by rows 1 to 3; here only the measures are tried
    for (const [screen, faults] of [[NEW, [...EIGHT_HERE, ...MORE_HERE]], [EDIT, EIGHT_HERE]] as const) {
      forget(c.w); await h.load(); await refusedView({ ...c, step: quiet }, screen); await rest(p); await step(`${screen}: ${faults.length} planted faults`, await plantHere(p, screen, c.width, [...faults])); }
  });
});
