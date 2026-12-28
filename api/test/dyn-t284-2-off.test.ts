// T284.2, from the order page alone: Deactivate stands beside Save only while the site is stored On, as far as the page knows; a table of presses, one loop.
import { describe, it } from "vitest";
import { LINE, UNSURE, open, save, set, toSites, type Site } from "./helpers/dyn-t234-rig";
import { draft, turnOff } from "./helpers/dyn-t246-steps";
import { cancelled, heldSave, look, trial, type Trial, type Want } from "./helpers/dyn-t284";

/** What is pressed, what must stand there afterwards; `held`: looked at while the Save made by this step runs. */
interface Step { press: string; go?(t: Trial): Promise<unknown>; held?: Want; then: Want }
const HERE = true, GONE = false, on = (t: Trial) => set(t.r.page, "West", { on: true, address: "w1" });
const answered = (status: number) => async (t: Trial) => {
  await t.r.refuse(true, status); await on(t); const sent = await save(t.r, "West", { once: true }); await t.r.refuse(false);
  if (sent.at(-1)?.status !== status) t.faults.push(`SET-UP: West's On Save was answered ${sent.map(s => s.status)} instead of ${status}`);
};
const lost = (site: Site, change: { on: boolean; address?: string }) => async (t: Trial) => {
  t.r.loseNext(); await set(t.r.page, site, change); const sent = await save(t.r, site, { once: true });
  if (sent.at(-1)?.status !== -1) t.faults.push(`SET-UP: ${site}'s Save was not lost: ${sent.map(s => s.status)}`);
};
const CASES: Record<string, { site: Site; steps: Step[] }> = {
  "row 1 West": { site: "West", steps: [
    { press: "open it", then: { there: GONE, stored: false } },
    { press: "switch On, Address w1", go: on, then: { there: GONE, stored: false } },
    { press: "Save, Cancel", go: t => cancelled(t.r.page, "West"), then: { there: GONE, stored: false } },
    { press: "Save, Publish anyway", held: { there: GONE, stored: false }, then: { there: HERE, stored: true } },
    { press: "switch Off", go: t => set(t.r.page, "West", { on: false }), then: { there: HERE, stored: true } },
    { press: "Save of Off", held: { there: HERE, stored: true }, then: { there: GONE, stored: false } },
    { press: "reload", go: t => t.r.reload(), then: { there: GONE, stored: false } } ] },
  "row 1 East": { site: "East", steps: [
    { press: "open it", then: { there: HERE, stored: true } },
    { press: "Deactivate, Turn off", go: t => turnOff(t.r, "East"), then: { there: GONE, stored: false } },
    { press: "On, Save", go: async t => { await set(t.r.page, "East", { on: true }); await save(t.r, "East"); }, then: { there: HERE, stored: true } },
    { press: "Status, Draft, Sites", go: async t => { await draft(t.r); await toSites(t.r.page); }, then: { there: GONE } } ] },
  "row 2 (a)": { site: "West", steps: [
    { press: "On Save lost", go: lost("West", { on: true, address: "w1" }), then: { there: HERE, says: UNSURE } },
    { press: "switch Off, Save", go: async t => { await set(t.r.page, "West", { on: false }); await save(t.r, "West"); }, then: { there: GONE, stored: false } } ] },
  "row 2 (b)": { site: "West", steps: [
    { press: "On Save answered 412", go: answered(412), then: { there: HERE, says: LINE } },
    { press: "Deactivate, Turn off", go: t => turnOff(t.r, "West"), then: { there: GONE, says: LINE, stored: false } } ] },
  "row 2 (c)": { site: "West", steps: [{ press: "On Save refused with 409", go: answered(409), then: { there: GONE, says: null, stored: false } }] },
  "row 2 (d)": { site: "East", steps: [{ press: "Off Save lost", go: lost("East", { on: false }), then: { there: HERE, says: UNSURE } }] },
};
async function walk(t: Trial, name: string) {
  const { site, steps } = CASES[name]!;
  for (const s of steps) {
    if (s.held) await heldSave(t, site, () => look(t, `${s.press}, held`, site, { ...s.held!, running: true })); else await s.go?.(t);
    await open(t.r.page, site); await look(t, s.held ? `${s.press}, answered` : s.press, site, s.then);
  }
}
for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const name of Object.keys(CASES)) it(`T284.2 ${name} at ${width}`, () => trial(`T284.2 ${name}`, width, t => walk(t, name)), 120_000);
});
