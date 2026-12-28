// T327, Launch, from the order's page alone: a press from an older state (T327.1 lines 1 and 2) never changes what was stored after it;
// the Save rows of launch-site and launch-status; what stays as it is. Every trial has a shop of its own; a late request is the browser's own, replayed.
import { describe, it } from "vitest";
import { pick } from "./helpers/dyn-t117-editor";
import { LINE, UNSURE, save, see, set, startRig, tab, toSites, type Rig } from "./helpers/dyn-t234-rig";
import { arrive, brief, draft, lose, turnOff, type Late } from "./helpers/dyn-t246-steps";
import { onAtJoin } from "./helpers/dyn-t279-ways";
import { marked, status } from "./helpers/dyn-t260";
import { enter, get, openSettings, put, saveOwn, startWorld } from "./helpers/dyn-t133-page";
import { noteWindows, question } from "./helpers/dyn-t229-question";
import { Checks, NOT_SAVED, atJoin, letThrough, lines, loseOff, pressSave, pressStatus, quiet, refuseAll, row, second, serverWords, store, trial, visitor } from "./helpers/dyn-t327-launch";
for (const [n, x] of Object.entries({ marked, status, enter, get, openSettings, put, saveOwn, startWorld, noteWindows, question, onAtJoin, draft })) if (typeof x === "undefined") throw new Error(`${n} is undefined`);

const T = { timeout: 175_000 }, JOIN = { on: true, address: "join", id: "G-OLD" }, at = (address: string) => ({ ...JOIN, address });
type Answer = Awaited<ReturnType<typeof arrive>>;
const refused = (c: Checks, what: string, late: Late, a: Answer) => { c.note(what, { method: late.method, tag: late.headers["if-match"] ?? "none", body: late.body, answer: a.status, text: a.text }); c.is(`${what} is refused`, "an answer 400 to 499", String(a.status), a.status >= 400 && a.status < 500); };
/** Address, Save; it must be stored, or the trial has no ground. */
async function saveAt(r: Rig, address: string): Promise<void> {
  await set(r.page, "East", { address }); const sent = await save(r, "East");
  if (JSON.stringify(store(r, "East")) !== JSON.stringify(at(address))) throw new Error(`set-up: East is saved at ${address}; stored ${JSON.stringify(store(r, "East"))}; ${JSON.stringify(brief(sent))}`);
}
async function eastAtJoin(r: Rig, c: Checks, when: string): Promise<void> {
  c.is(`${when}: stored East`, JOIN, store(r, "East"));
  c.is(`${when}: a visitor on join`, "sees the page", await visitor(r, "East", "join"));
  await r.reload(); c.is(`${when}: after a reload East's row shows`, { head: "On", ...JOIN }, await row(r, "East"));
}

// ---- T327.1-1
async function oldSave(r: Rig, c: Checks): Promise<void> {
  c.is("before all: a visitor on join", "sees the page", await visitor(r, "East", "join"));
  const late = await lose(r, "East", "next"); await r.reload(); await saveAt(r, "other"); await saveAt(r, "join");
  refused(c, "the old Save to next, after other and join", late, await arrive(r, late));
  await eastAtJoin(r, c, "after the old Save");
  // One step fewer: only a second Save in between.
  await atJoin(r); const again = await lose(r, "East", "next"); await r.reload(); await saveAt(r, "other");
  refused(c, "the old Save to next, after other alone", again, await arrive(r, again));
  c.is("one step fewer: stored East", at("other"), store(r, "East")); c.is("one step fewer: a visitor on other", "sees the page", await visitor(r, "East", "other"));
}
async function oldSaveHeld(r: Rig, c: Checks): Promise<void> {
  const late = await lose(r, "East", "next");
  const a = await arrive(r, late, async () => { await r.reload(); await saveAt(r, "other"); await saveAt(r, "join"); });
  if (!a.ran) throw new Error("set-up: the old Save never came to a write: " + JSON.stringify(a));
  refused(c, "the old Save, held between its read and its write", late, a); await eastAtJoin(r, c, "after the held Save");
}
// ---- T327.1-2
async function oldOff(r: Rig, c: Checks): Promise<void> {
  const late = await loseOff(r, "East"); await r.reload(); await turnOff(r, "East");
  if (store(r, "East").on) throw new Error("set-up: Deactivate stores East Off"); await onAtJoin(r);
  refused(c, "the old Deactivate", late, await arrive(r, late)); await eastAtJoin(r, c, "after the old Deactivate");
}
async function oldOffHeld(r: Rig, c: Checks): Promise<void> {
  const late = await loseOff(r, "East");
  const a = await arrive(r, late, async () => { await r.reload(); await turnOff(r, "East"); await onAtJoin(r); });
  if (!a.ran) throw new Error("set-up: the old Deactivate never came to a write: " + JSON.stringify(a));
  refused(c, "the old Deactivate, held between its read and its write", late, a); await eastAtJoin(r, c, "after the held Deactivate");
}
// ---- T327.1-3
async function allOff(r: Rig, c: Checks, when: string, late: Late): Promise<void> {
  refused(c, `${when}: West's old first Save`, late, await arrive(r, late));
  c.is(`${when}: stored On`, [], (["East", "West"] as const).filter(s => store(r, s).on));
  c.is(`${when}: a visitor of West at first`, "no page", await visitor(r, "West", "first").then(x => x.replace(/ \(.*/, "")));
  await r.reload(); c.is(`${when}: after a reload the heads say`, ["Off", "Off"], [(await row(r, "East")).head, (await row(r, "West")).head]);
}
async function draftAfterReload(r: Rig, c: Checks): Promise<void> {
  const late = await lose(r, "West", "first"); await r.reload(); c.note("Draft", brief(await draft(r)));
  c.is("Draft after a reload: stored status", "draft", status(r)); await allOff(r, c, "Draft after a reload", late);
}
async function draftElsewhere(r: Rig, c: Checks): Promise<void> {
  const there = await second(r), late = await lose(r, "West", "first"); c.note("Draft there", brief(await draft(there)));
  c.is("Draft from a second window: stored status", "draft", status(r)); await allOff(r, c, "Draft from a second window", late); await there.page.close();
}

// ---- the Save rows
const KINDS = [400, 500, "none"] as const, named = (k: (typeof KINDS)[number]) => k === "none" ? "no connection" : `answer ${k}`;
/** Which of the three sentences stands, and no word of the server. */
async function says(r: Rig, c: Checks, when: string, want: "LINE" | "UNSURE" | "NOT_SAVED" | ""): Promise<void> {
  const n = await lines(r), text = { LINE, UNSURE, NOT_SAVED, "": "none of the three sentences" }[want];
  c.is(`${when}: the page says`, text, n, Object.entries(n).every(([k, v]) => k === want ? v >= 1 : v === 0)); c.is(`${when}: words of the server`, 0, await serverWords(r));
}
async function refusedSite(r: Rig, c: Checks): Promise<void> {
  for (const kind of KINDS) {
    const when = `launch-site, ${named(kind)}`; await set(r.page, "East", { address: "next" }); refuseAll(r, kind); c.note(when, brief(await pressSave(r, "East")));
    c.is(`${when}: stored East`, JOIN, store(r, "East")); await says(r, c, when, kind === 400 ? "NOT_SAVED" : "UNSURE");
    c.is(`${when}: Address still says`, "next", (await row(r, "East")).address);
    if (kind === "none") { await r.page.waitForTimeout(3000); await says(r, c, `${when}, 3 s later`, "UNSURE"); }
    letThrough(r); c.note(`${when}, Save again`, brief(await pressSave(r, "East"))); c.is(`${when}, Save again: stored East`, at("next"), store(r, "East")); await says(r, c, `${when}, Save again`, "");
    await atJoin(r);
  }
}
async function refusedStatus(r: Rig, c: Checks): Promise<void> {
  for (const kind of KINDS) {
    const when = `launch-status, ${named(kind)}`, was = status(r); await tab(r.page, "Status"); refuseAll(r, kind); c.note(when, { was, sent: brief(await pressStatus(r, "Archived")), marked: await marked(r.page) });
    c.is(`${when}: stored status and East`, { status: was, ...JOIN }, { status: status(r), ...store(r, "East") }); await says(r, c, when, kind === 400 ? "NOT_SAVED" : "UNSURE");
    letThrough(r); c.note(`${when}, again`, brief(await pressStatus(r, "Archived"))); c.is(`${when}, pressed again: stored status, East On`, ["archived", false], [status(r), store(r, "East").on]); await says(r, c, `${when}, pressed again`, "");
    await r.reload(); await pressStatus(r, "Active"); await atJoin(r);
  }
}
async function lostSite(r: Rig, c: Checks): Promise<void> {
  const from = r.sent.length; await set(r.page, "East", { address: "next" }); await r.cutNext(); await save(r, "East", { cut: true, once: true });
  if (!await r.wasCut()) throw new Error("set-up: no answer was cut"); c.is("launch-site, answer lost: stored East", at("next"), store(r, "East"));
  await pressSave(r, "East"); const L = r.sent.slice(from); c.note("launch-site, all writes", brief(L));
  c.is("launch-site, Save again: writes in all", 1, L.length); c.is("launch-site, Save again: stored East", at("next"), store(r, "East")); await says(r, c, "launch-site, Save again", "");
  c.is("launch-site, Save again: the row shows", { head: "On", ...at("next") }, await row(r, "East"));
}
async function lostStatus(r: Rig, c: Checks): Promise<void> {
  const from = r.sent.length; await tab(r.page, "Status"); await r.cutNext(); await pressStatus(r, "Archived"); const cut = await r.wasCut(); if (!cut) throw new Error("set-up: no answer was cut");
  await pressStatus(r, "Archived"); const L = r.sent.slice(from), same = L.map(s => `${s.method} ${s.path} ${s.body}`); c.note("launch-status, all writes", { cut, L: brief(L) });
  c.is("launch-status, pressed again: writes sent twice", [], same.filter((x, i) => same.indexOf(x) !== i)); c.is("launch-status: stored status, East On", ["archived", false], [status(r), store(r, "East").on]);
  await says(r, c, "launch-status, pressed again", ""); c.is("launch-status: marked", ["Archived"], await marked(r.page));
}
async function betweenSite(r: Rig, c: Checks): Promise<void> {
  await r.send("East", { address: "other" }); await set(r.page, "East", { address: "next" }); c.note("the same setting", brief(await pressSave(r, "East")));
  c.is("launch-site, the same setting: stored East", at("other"), store(r, "East")); await says(r, c, "launch-site, the same setting", "LINE"); c.is("launch-site, the same setting: Address still says", "next", (await row(r, "East")).address);
  await atJoin(r); await r.send("East", { id: "G-THERE" }); await set(r.page, "East", { address: "next" }); c.note("another setting", brief(await pressSave(r, "East")));
  const now = store(r, "East"), n = await lines(r), both = now.address === "next" && now.id === "G-THERE", told = n.LINE >= 1 && now.address === "join" && now.id === "G-THERE";
  c.is("launch-site, another setting: both stored, or the sentence and theirs kept", "one of the two", { now, n }, both || told);
}
async function betweenStatus(r: Rig, c: Checks): Promise<void> {
  const there = await second(r); await tab(r.page, "Status"); c.note("there: Archived", brief(await pressStatus(there, "Archived"))); if (status(r) !== "archived") throw new Error("set-up: the other window stores Archived; " + status(r));
  c.note("here: Draft", brief(await pressStatus(r, "Draft"))); c.is("launch-status, Archived there, Draft here: stored status", "archived", status(r)); await says(r, c, "launch-status, Archived there, Draft here", "LINE"); await there.page.close();
}
async function twiceSite(r: Rig, c: Checks): Promise<void> {
  await set(r.page, "East", { address: "next" }); let L = await pressSave(r, "East", true);
  c.is("launch-site, pressed twice: writes", 1, L.length); c.is("launch-site, pressed twice: stored East", at("next"), store(r, "East")); await says(r, c, "launch-site, pressed twice", "");
  await atJoin(r); await set(r.page, "East", { address: "other" }); const from = r.sent.length;
  await r.page.route("**/activation/**", async route => { if (route.request().method() !== "GET") await new Promise(go => setTimeout(go, 3000)); await route.fallback(); });
  const first = pressSave(r, "East"); for (let i = 0; i < 60 && r.sent.length === from; i++) await r.page.waitForTimeout(100);
  await see(r.page, `const b = T234.button("East", "Save") || T234.button("East", "Saving…"); if (b) b.click(); return !!b`); await first; L = await quiet(r, from); await r.page.unroute("**/activation/**");
  c.note("pressed while one runs", brief(L)); c.is("launch-site, pressed while one runs: writes", 1, L.length); c.is("launch-site, pressed while one runs: stored East", at("other"), store(r, "East")); await says(r, c, "launch-site, pressed while one runs", "");
}
async function twiceStatus(r: Rig, c: Checks): Promise<void> {
  const L = await pressStatus(r, "Archived", true), same = L.map(s => `${s.method} ${s.path} ${s.body}`); c.note("launch-status, pressed twice", brief(L));
  c.is("launch-status, pressed twice: writes sent twice", [], same.filter((x, i) => same.indexOf(x) !== i)); c.is("launch-status, pressed twice: stored status, East On", ["archived", false], [status(r), store(r, "East").on]); await says(r, c, "launch-status, pressed twice", "");
}
async function leftSite(r: Rig, c: Checks): Promise<void> {
  const kept = async (when: string, asked: number) => { const now = (await row(r, "East")).address, L = r.w.asked.slice(asked); c.is(`${when}: what was typed`, "still there, or a question before it went", { now, asked: L }, now === "next" || L.length > 0); c.is(`${when}: stored East`, JOIN, store(r, "East")); };
  await set(r.page, "East", { address: "next" }); let n = r.w.asked.length; await pick(r.page, "Screens", "Name"); await toSites(r.page); await kept("launch-site, to Screens and back", n);
  await set(r.page, "East", { address: "next" }); n = r.w.asked.length; await r.page.reload(); await toSites(r.page); await kept("launch-site, the page loaded anew", n);
}
async function leftStatus(r: Rig, c: Checks): Promise<void> {
  await set(r.page, "East", { address: "next" }); const n = r.w.asked.length; c.note("launch-status, Draft with an Address unsaved", brief(await pressStatus(r, "Draft"))); const now = store(r, "East");
  c.is("launch-status, Draft with an Address unsaved: stored East", { on: false, address: "join" }, { on: now.on, address: now.address }); await toSites(r.page);
  const typed = (await row(r, "East")).address, asked = r.w.asked.slice(n); c.is("launch-status, Draft with an Address unsaved: what was typed", "still there, or a question before it went", { typed, asked }, typed === "next" || asked.length > 0);
}
async function copies(r: Rig, c: Checks): Promise<void> {
  for (const [screen, word] of [["launch-site", "Sites"], ["launch-status", "Status"]] as const) {
    await tab(r.page, word); const L = await see(r.page, `return [...T234.root().querySelectorAll("button, [role=button], [role=tab], [role=radio]")].filter(T234.seen).map(e => (e.innerText || e.getAttribute("aria-label") || "").replace(/\\s+/g, " ").trim())`) as string[];
    const found = L.filter(x => /duplicate|copy|version|a\/b/i.test(x)); c.is(`${screen}: buttons that copy or make a version`, [], found); if (!found.length) c.notHere(`${screen}: address and status belong to the funnel and its site; the page has only ${L.join(", ")}`);
  }
}

// ---- leave alone
async function offStill(r: Rig, c: Checks): Promise<void> {
  await r.send("East", { address: "other" }); c.note("Deactivate", brief(await turnOff(r, "East"))); c.is("another window changed the address, Deactivate: East stored On", false, store(r, "East").on); await says(r, c, "Deactivate", "");
  await r.reload(); c.is("after a reload East's head", "Off", (await row(r, "East")).head);
}
async function twoOwn(r: Rig, c: Checks): Promise<void> {
  await set(r.page, "East", { address: "other" }); await pressSave(r, "East"); c.is("the first own Save: stored East", at("other"), store(r, "East"));
  await set(r.page, "East", { address: "next" }); await pressSave(r, "East"); c.is("the second own Save: stored East", at("next"), store(r, "East"));
  await set(r.page, "East", { id: "G-NEW" }); await pressSave(r, "East"); c.is("a third, of the Analytics ID: stored East", { ...at("next"), id: "G-NEW" }, store(r, "East")); await says(r, c, "own Saves in a row", "");
}
async function pixel(width: number): Promise<void> {
  const c = new Checks("T327 leave alone pixel", width), w = await startWorld(width, { set: true }), was = "123456789012345", now = "987654321098765";
  try {
    noteWindows(w.page); await enter(w); await openSettings(w); c.is("the box shows", was, await get(w.page, "pixel")); await put(w.page, "pixel", now); await saveOwn(w.page); await w.page.waitForTimeout(2500);
    c.is("the question before the pixel is changed", "no fault", String(await question(w.page, { title: `Use Facebook pixel ${now}?`, line: `Instead of ${was}.`, action: "Use" }) || "no fault"));
    c.is("before its answer: writes and stored pixel", { writes: 0, pixel: was }, { writes: w.writes.length, pixel: String(w.funnel("West").meta_pixel_id) });
  } catch (e) { c.is("every step could be done", "done", String((e as Error).message).slice(0, 700), false); } finally { await w.close(); }
  c.end();
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  const row1 = (name: string, what: string, ...parts: Parameters<typeof trial> extends [any, any, any, ...infer P] ? P : never) => it(`${name} ${what} ${width}`, T, () => trial(name, width, startRig, ...parts));
  row1("T327 opening", "both screens and every control", async (r, c) => {
    c.is("East's row", { head: "On", ...JOIN }, await row(r, "East")); c.is("West's head", "Off", (await row(r, "West")).head);
    c.is("East's Save and Deactivate", [true, true], await see(r.page, `return ["Save", "Deactivate"].map(w => !!T234.button("East", w))`)); await tab(r.page, "Status"); c.note("status", { stored: status(r), marked: await marked(r.page) });
    c.is("one state is marked", 1, (await marked(r.page)).length); const there = await second(r); c.is("a second window shows East", { head: "On", ...JOIN }, await row(there, "East")); await there.page.close();
  });
  row1("T327.1-1", "an old Save to another address", oldSave, oldSaveHeld);
  row1("T327.1-2", "an old Deactivate", oldOff, oldOffHeld);
  row1("T327.1-3", "West's first Save after Draft", draftAfterReload, draftElsewhere);
  row1("T327-save-launch-1", "refused by the server", refusedSite, refusedStatus);
  row1("T327-save-launch-2", "the answer is lost, then Save again", lostSite, lostStatus);
  row1("T327-save-launch-3", "another window saved in between", betweenSite, betweenStatus);
  row1("T327-save-launch-4", "pressed twice", twiceSite, twiceStatus);
  row1("T327-save-launch-5", "left with something unsaved", leftSite, leftStatus);
  row1("T327-save-launch-6", "a copied part and an A/B version", copies);
  row1("T327 leave alone Deactivate", "after another window's address", offStill);
  row1("T327 leave alone two own Saves", "both stored", twoOwn);
  it(`T327 leave alone pixel the question stands before the change ${width}`, T, () => pixel(width));
});
