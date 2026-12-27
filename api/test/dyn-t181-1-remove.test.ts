// T181.1: an answer that sets something is removed, in every way a person can do it, at 390 (touch) and 1280 (mouse).
// Written from the page of the task (tasks/T181-tester.md) alone, before any product code of the subject was read. The proof is the whole
// STORED section before and after, and the panel after a reload; never the page before the reload.
import { afterAll, beforeAll, describe, it } from "vitest";
import { run, type Case } from "./helpers/dyn-t03-rows";
import { deleteOnCanvas, groups, isOpen, foldOf, labelBox, openAt, openFold, openTable, panelOf, place, quiet, reload, removeUnderMore, same, save, set, setBox, SETS, shown, stageAt,
  standing, stored, TABLE, there, trouble, typeOver, typeSavedValue, undo, without, type Obj, type Place, type Stage, type Tab } from "./helpers/dyn-t181-page";

const T = 120_000, RED = 0, GREEN = 1, BLUE = 2, GREY = 3;
for (const width of [390, 1280]) describe(`${width}px`, () => {
  let s: Stage;
  beforeAll(async () => { s = await stageAt(width); }, T);
  afterAll(async () => { await s?.close(); });
  /** A case on its own fresh place: `act` does what the row says, up to the one press on Save. */
  const row = (name: string, at: () => Promise<Place>, act: (p: Tab, c: Case, at: Place) => Promise<void>, want: (before: Obj[], at: Place) => Obj[]) =>
    it(`T181.1 ${name} ${width}`, () => run(`T181.1 ${name} ${width}`, async c => {
      const a = await at(), before = stored(s, a), p = await openAt(s, a, width);
      try {
        const early = await quiet(p); if (early.length) throw new Error(`set-up: the fresh section already says ${JSON.stringify(early)}`);
        await act(p, c, a);
        const wanted = want(before, a), done = await save(s, p, a);
        c.note(`Save answered ${JSON.stringify(done.replies)}`);
        c.is("the answers to the one press on Save", done.replies, ["200"]);
        c.is("what still says that something is wrong", done.ok ? await quiet(p) : await trouble(p), []);
        if (!done.ok) return void c.ok("nothing was saved, so nothing further can be looked at", false);
        c.ok("the page never said Saved.", done.saved, done.saved ? undefined : await standing(p));
        const now = stored(s, a);
        if (same(now) !== same(wanted)) c.is("stored", same(now), same(wanted));
        await reload(p);
        c.is("what still says that something is wrong after a reload", await quiet(p), []);
        c.is("the panel after a reload", await shown(p), panelOf(wanted));
        if (same(stored(s, a)) !== same(now)) c.ok("the reload changed the store", false);
      } finally { await p.context().close(); }
    }), T);
  const cut = (...places: number[]) => (before: Obj[]) => without(before, places);

  row("row 1: Remove under Green one's More", () => place(s), p => removeUnderMore(p, "Green one"), cut(GREEN));
  row("row 1: Red one, Grey one and Green one, then one Save", () => place(s), async p => { for (const a of ["Red one", "Grey one", "Green one"]) await removeUnderMore(p, a); }, before => {
    const left = without(before, [RED, GREEN, GREY]);
    if ("answer_sets" in left[0]!.props.dyn) throw new Error("the test's own expectation keeps an empty group");
    return left;
  });
  row("row 2: Green one picked on the canvas, the Delete key", () => place(s), p => deleteOnCanvas(p, "Green one", "key"), cut(GREEN));
  row("row 2: Remove in the full answers table", () => place(s), async p => { await openTable(p); await removeUnderMore(p, "Green one", TABLE); }, cut(GREEN));
  // Another way of removing that the page's row 2 doesn't name ("Every way of removing an answer", S0:ANSWER-SETS-CLEANUP).
  row("row 2 also: Delete in the canvas's tool row", () => place(s), p => deleteOnCanvas(p, "Green one", "tool"), cut(GREEN));

  const typed = async (p: Tab, c: Case, pairs: [string, string][]) => {
    await openFold(p, "More");
    for (const [answer, country] of pairs) await typeOver(p, await there(`Price country of ${answer}`, setBox(p, answer, "Price country")), country);
    c.is("set-up: what stands typed", (await groups(p)).filter(g => g[1].length), pairs.map(([a, v]) => [a, [`Price country ${v}`]]));
  };
  row("row 3: typed and not saved, Green one removed", () => place(s, {}), async (p, c) => {
    await typed(p, c, [["Green one", "DE"], ["Blue one", "FR"]]);
    await removeUnderMore(p, "Green one");
    c.is("When picked, set stays open after the removal", await isOpen(foldOf(p, "More")), true);
    c.is("When picked, set before Save", await groups(p).catch(e => String(e)), [["Red one", []], ["Blue one", ["Price country FR"]], ["Grey one", []]]);
  }, before => { const w = without(before, [GREEN]); w[0]!.props.dyn.answer_sets = { val_blue: [set("Price country", "FR")] }; return w; });
  row("row 3 also: typed for Green one alone, deleted on the canvas", () => place(s, {}), async (p, c) => { await typed(p, c, [["Green one", "DE"]]); await deleteOnCanvas(p, "Green one", "key"); }, cut(GREEN));

  row("row 4: Undo, then Blue one's label typed", () => place(s), async p => {
    await deleteOnCanvas(p, "Green one", "key"); await undo(p, "Green one");
    await typeOver(p, await labelBox(p, "Blue one"), "Blue two");
  }, before => { const w = structuredClone(before); w[0]!.choices[BLUE].label = "Blue two"; return w; });

  // Beyond the table, asked for by the mission's lead: two answers with one saved value, one removed: the setting stays for the other.
  const twins = () => place(s, SETS, { values: ["val_red", "val_green", "val_green", "val_grey"] });
  const kept = (gone: number) => (before: Obj[]) => {
    const w = without(before, [gone]), dyn = w[0]!.props.dyn;
    if (dyn.answer_sets.val_green?.length !== 2 || !dyn.after_answer.go_to.val_green) throw new Error("the test's own expectation loses the twin's setting");
    return w;
  };
  row("beyond: two with one saved value (seeded), the first removed under More", twins, p => removeUnderMore(p, "Green one"), kept(GREEN));
  row("beyond: two with one saved value (seeded), the second deleted on the canvas", twins, p => deleteOnCanvas(p, "Blue one", "key"), kept(BLUE));
  row("beyond: saved values 1 and constructor, both removed", () => place(s, { 1: [set("Price country", "GB")], constructor: [set("Price country", "DE")], val_grey: [set("Currency", "EUR")] }, { values: ["1", "constructor", "val_blue", "val_grey"] }),
    async p => { await removeUnderMore(p, "Green one"); await removeUnderMore(p, "Red one"); }, cut(RED, GREEN));
  row("beyond: nothing set but by the removed one, nothing goes anywhere", () => place(s, { val_green: SETS.val_green! }, { screens: false }), p => removeUnderMore(p, "Green one"), before => {
    const w = without(before, [GREEN]);
    if ("dyn" in w[0]!.props) throw new Error("the test's own expectation keeps an empty dyn");
    return w;
  });

  // Can a person make two answers with one saved value in the editor? Written down, and judged only where the editor lets it happen.
  it(`T181.1 beyond: the same saved value typed by hand ${width}`, () => run(`T181.1 by hand ${width}`, async c => {
    const a = await place(s), p = await openAt(s, a, width);
    try {
      await typeSavedValue(p, "Blue one", "val_green");
      const says = await trouble(p);
      c.note(`typed val_green for Blue one, the page says ${JSON.stringify(says)}`);
      await removeUnderMore(p, "Green one");
      const done = await save(s, p, a); c.note(`Save answered ${JSON.stringify(done.replies)}`);
      c.is("the answers to the one press on Save", done.replies, ["200"]);
      if (!done.ok) return;
      const q = stored(s, a)[0]!, blue = q.choices.find((x: Obj) => x.label === "Blue one");
      c.note(`stored for Blue one: ${blue?.value}, goes to ${JSON.stringify(q.props.dyn?.after_answer?.go_to)}`);
      if (blue?.value !== "val_green") return void c.note("the editor doesn't let a person make this state: the seeded cases stand for it");
      if (same(q.props.dyn?.answer_sets) !== same(SETS)) c.is("what is set, stored", same(q.props.dyn?.answer_sets), same(SETS));
    } finally { await p.context().close(); }
  }), T);

  // Every finder above can fail: the fault is put there, the same finder must see it.
  it(`T181.1 proof: each finder sees its fault ${width}`, () => run(`T181.1 proof ${width}`, async c => {
    const a = await place(s), before = stored(s, a), p = await openAt(s, a, width);
    try {
      c.is("a fresh section says", await quiet(p), []);
      const plant = async (what: string, put: string, sees: RegExp) => {
        await p.evaluate(put); const says = await trouble(p); await p.evaluate("document.querySelectorAll('[data-t181-fault]').forEach(e => e.remove())");
        c.ok(`not seen: ${what}`, says.some(t => sees.test(t)), says); c.note(`${what}: ${says.join(", ")}`);
      };
      const top = (html: string) => `document.querySelector('#lg-section-save').parentElement.insertAdjacentHTML('beforeend', ${JSON.stringify(html)})`;
      await plant("a red line", top('<p data-t181-fault style="color:#C0392B">Enter a label.</p>'), /^red line/);
      await plant("Check this part.", top("<p data-t181-fault>Check this part.</p>"), /Check this part/);
      await plant("a second Checks with a count", top("<button data-t181-fault>Checks (1)</button>"), /^Checks says/);
      await typeOver(p, await labelBox(p, "Blue one"), "Blue three");
      c.ok("not seen: the dot of unsaved changes", (await trouble(p)).some(t => /dot/.test(t)), await trouble(p));
      const right = without(before, [GREEN]), faults: [string, (q: Obj) => void][] = [
        ["Green one's setting left behind", q => { q.props.dyn.answer_sets.val_green = SETS.val_green; }], ["Red one's setting lost", q => { delete q.props.dyn.answer_sets.val_red; }],
        ["Blue one's screen lost", q => { delete q.props.dyn.after_answer.go_to.val_blue; }], ["an empty entry", q => { q.props.dyn.answer_sets.val_green = []; }],
        ["an empty group", q => { q.props.dyn.answer_sets = {}; }], ["another part's words", q => { q.props.label = "Which"; }]];
      for (const [what, put] of faults) { const w = structuredClone(right); put(w[0]!); c.ok(`the comparison doesn't see: ${what}`, same(w) !== same(right)); }
      await openFold(p, "More");
      await p.evaluate(`(f => f.after(f.cloneNode(true)))(document.querySelector('[data-insp-entry=part-choice] fieldset'))`);
      c.is("groups seen with one planted", (await groups(p)).length, 5);
    } finally { await p.context().close(); }
  }), T);
});
