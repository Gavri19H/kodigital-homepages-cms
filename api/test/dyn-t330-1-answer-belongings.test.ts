// T330.1. S0 runs the browser rows with T330_BROWSER=1 (filter by 390px or 1280px).
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSectionStudioScript } from "../src/admin/leadgen/ui-section-studio";
import { API, EDITOR, VISITOR, WIDTHS } from "./helpers/t02-nothing-lost";
import { answers, line, pressAndHear } from "./helpers/dyn-t247-pieces";
import { pick } from "./helpers/t41-stage";
import { miniDocument } from "./helpers/mini-dom";
import { choices, frame, openFold, openTable, PANEL, panelOf, place, press, removeUnderMore,
  save, shown, stageAt, stored, TABLE, visible, without, type Obj, type Place, type Stage, type Tab } from "./helpers/dyn-t181-page";

async function fork(s: Stage, at: Place) {
  const source = s.db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=? AND v.status='active'").get(at.funnel) as Obj;
  const b = await s.send("POST", "/variants/" + source.public_id + "/fork", { arm: { start: true, share_bp: 10000 } });
  const row = s.db.prepare(`SELECT s.content_json FROM leadgen_funnel_variants v JOIN leadgen_funnel_variant_sections vs ON vs.variant_id=v.id
    JOIN leadgen_sections s ON s.id=vs.section_id WHERE v.public_id=? ORDER BY vs.position LIMIT 1`).get(b.public_id) as Obj;
  return JSON.parse(row.content_json).components as Obj[];
}
const MISSING = "Analytics ID is missing.";
const old = { label: "Yes", value: "x" }, filled = { label: "No", value: "y", analytics_id: "b" };
const other = { enabled: true, label: "More options", choices: [old, filled] };
function seed(s: Stage, at: Place, parts: Obj[]) {
  s.database.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: parts }), at.section);
}
function multi(q: Obj) {
  q.type = "MultiChoiceCardGroup"; q.answer_type = "array";
  delete q.props.auto_advance;
}
function patch(s: Stage, at: Place, components: Obj[], tag?: string) {
  return s.ask(API + "/sections/" + at.section, { method: "PATCH",
    headers: { "content-type": "application/json", ...(tag && { "If-Match": tag }) },
    body: JSON.stringify({ content_json: JSON.stringify({ components }) }) });
}
// Exercise the served row handlers with the real PATCH, without opening a page.
const script = buildSectionStudioScript(false, undefined, false, false, false, { live: true, quoteId: null, sectionPublicId: null });
function handler(name: string) {
  const start = script.indexOf("function " + name + "(");
  expect(start, name).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = script.indexOf("{", start); i < script.length; i++) {
    if (script[i] === "{") depth++;
    if (script[i] === "}" && !--depth) return script.slice(start, i + 1);
  }
  throw Error(name);
}
const cases: [string, Obj[], Obj[], number][] = [
  ["5 delete the filled identical twin", [old, { ...old, analytics_id: "b" }], [old], 200],
  ["5 same label, swap values through a spare", [old, { ...filled, label: "Yes" }],
    [{ ...old, value: "y" }, { ...filled, value: "x", label: "Yes" }], 200],
  ["5 swap values, both IDs already absent", [old, { ...filled, analytics_id: "" }],
    [{ ...old, value: "y" }, { ...filled, value: "x", analytics_id: "" }], 200],
  ["6 emptied after taking the old value", [old, filled], [{ ...old, value: "z", analytics_id: "a" }, { label: "No", value: "x" }], 400],
  ["6 emptied after taking the old label", [old, filled], [{ ...old, label: "Changed", analytics_id: "a" }, { label: "Yes", value: "z" }], 400],
  ["6 emptied, same label and both values changed", [old, { ...filled, label: "Yes" }],
    [{ ...old, value: "p", analytics_id: "n" }, { ...old, value: "q", analytics_id: "" }], 400],
  ["6 emptied after taking the old label while the older row changes value", [old, filled],
    [{ ...old, value: "z", analytics_id: "a" }, { label: "Yes", value: "y" }], 400],
  ["6 no second exception for a new answer", [old, filled], [old, filled, { ...old, value: "z" }], 400],
];
describe("T330 plain", () => {
  let s: Stage, at: Place, base: Obj[];
  beforeAll(async () => { s = await stageAt(1280); at = await place(s); base = stored(s, at); });
  afterAll(async () => { await s?.close(); });
  it("3/6 Other and base warnings stay with their own rows across a refused save and reorder", () => {
    const document = miniDocument('<div data-other-values></div><div data-inspector-choices></div>');
    const node = { question_id: "q", choices: [old], props: { other: { choices: [old, { ...filled, analytics_id: null }] } } };
    const events: Obj = {};
    const start = script.indexOf("var refusedAnswerIds"), end = script.indexOf("// Keep the original controls", start);
    const draw = runInNewContext(script.slice(start, end) + "\n" + handler("compactAnswerRow") + "\ncompactAnswerRow", {
      document, state: { content: { components: [node] } }, selectedNode: () => node,
      inspectorApi: { studio: { on: (name: string, cb: unknown) => { events[name] = cb; } } },
    });
    function paint(kind: string, choice: Obj) {
      const row = document.createElement("div");
      row.setAttribute("data-" + kind + "-row", "");
      for (const field of ["label", "analytics_id"]) {
        const cell = document.createElement("div"), input = document.createElement("input");
        cell.setAttribute("data-choice-cell", field); input.setAttribute("data-" + kind + "-field", field);
        input.value = choice[field] ?? ""; cell.appendChild(input); row.appendChild(cell);
      }
      draw(row, node, choice, kind === "other");
      document.querySelector(kind === "other" ? "[data-other-values]" : "[data-inspector-choices]")!.appendChild(row);
      const note = row.querySelector('[data-choice-cell="label"] [data-answer-id-missing]')!;
      expect([note.textContent, note.hidden]).toEqual([MISSING, false]);
      return note;
    }
    const rows = node.props.other.choices;
    const notes = [paint("choice", old), ...rows.map(c => paint("other", c))];
    events["save-refused"]({ fields: { "content.components[0].props.other.choices[1].analytics_id": MISSING } });
    expect(notes.map(n => n.getAttribute("role"))).toEqual([null, null, "alert"]);
    document.querySelector("[data-other-values]")!.textContent = "";
    expect(rows.reverse().map(c => paint("other", c).getAttribute("role"))).toEqual(["alert", null]);
  });
  it.each(["Choice", "Multi-select"])("1-2 remove with sets on %s", async kind => {
    const before = structuredClone(base);
    if (kind === "Multi-select") { multi(before[0]!); delete before[0]!.props.dyn.after_answer; }
    seed(s, at, before);
    const parts = stored(s, at);
    runInNewContext([handler("choiceIndexOf"), handler("pruneDeletedAnswer"), handler("removeChoiceFromNode"),
      "removeChoiceFromNode(node, 'val_green')"].join("\n"), { node: parts[0], selectedChoiceValue: null, afterModelChange() {} });
    const res = await patch(s, at, parts);
    expect(res.status, await res.text()).toBe(200);
    expect(stored(s, at)).toEqual(without(before, [1]));
  });
  it("3 an older Other ID is a warning on the question label edit", async () => {
    const parts = structuredClone(base);
    parts[0]!.props.other = other;
    seed(s, at, parts);
    parts[0]!.props.label = "Which today?";
    const res = await patch(s, at, parts), body = await res.text();
    expect(res.status, body).toBe(200);
    expect(body).toContain(MISSING);
    expect(stored(s, at)).toEqual(parts);
  });
  it.each([old, filled])("3/6 collect Other without inventing an ID at $label", async answer => {
    const parts = structuredClone(base), node = parts[0]!;
    node.props.other = { enabled: true, choices: [answer] };
    seed(s, at, parts);
    const row = { inspectorStoredChoice: answer, querySelectorAll: () => Object.entries({ ...answer, analytics_id: "" })
      .map(([key, value]) => ({ getAttribute: () => key, value })) };
    const document = { querySelector: (key: string) => key === "[data-other-values]" ? { querySelectorAll: () => [row] }
      : key === "[data-other-enabled]" ? { checked: true } : null };
    runInNewContext([handler("collectOther"), "collectOther()"].join("\n"), { document, cap: () => true, selectedNode: () => node,
      ensureObj: () => node.props, hasOwn: Object.hasOwn, cloneJson: structuredClone, cleanupEmpty() {}, afterModelChange() {}, pruneRemovedChoices() {} });
    expect(node.props.other.choices[0].analytics_id).toBeFalsy();
    const res = await patch(s, at, parts);
    expect(res.status, await res.text()).toBe(answer === old ? 200 : 400);
    expect(stored(s, at)[0]!.props.other.choices).toEqual([answer]);
  });
  it("6 two identical twins, the filled one left and emptied in the editor", async () => {
    const parts = structuredClone(base), node = parts[0]!;
    delete node.props.dyn;
    const twin = { ...old, analytics_id: "b" };
    node.choices = [old, twin]; seed(s, at, parts);
    const inputs = Object.entries({ ...twin, analytics_id: "" }).map(([key, value]) => ({ getAttribute: () => key, value }));
    const row = { inspectorStoredChoice: twin, querySelectorAll: () => inputs, querySelector: () => null };
    node.choices.shift();
    runInNewContext([handler("collectChoices"), "collectChoices()"].join("\n"), {
      selectedNode: () => node, choiceContainer: () => ({ querySelectorAll: () => [row] }), typeMeta: () => ({}),
      hasOwn: Object.hasOwn, cloneJson: structuredClone, afterModelChange() {},
    });
    const res = await patch(s, at, parts);
    expect(res.status, await res.text()).toBe(400);
    expect(stored(s, at)[0]!.choices).toEqual([old, twin]);
  });
  it("4 a committed rename carries the jump, sets and partner mapping together", async () => {
    seed(s, at, base);
    const parts = stored(s, at), node = parts[0]!, maps = [{ internal_field: "one", output_value_map: { val_red: "R", val_green: "G" } }];
    const want = structuredClone(parts), dyn = want[0]!.props.dyn;
    node.choices[1].value = want[0]!.choices[1].value = "leaf";
    for (const map of [dyn.after_answer.go_to, dyn.answer_sets]) { map.leaf = map.val_green; delete map.val_green; }
    runInNewContext([handler("savedValueCount"), handler("pruneDeletedAnswer"), handler("carryProviderValues"), handler("commitChoiceRename"),
      "commitChoiceRename(node, 'one', 'val_green', 'leaf')"].join("\n"), { node, state: { answer_maps: maps }, findRef: () => ({ node }),
      isNewSinceLoad: () => false, renameProviderBaseline: () => true, hasOwn: Object.hasOwn, markDirty() {} });
    expect(maps[0]!.output_value_map).toEqual({ val_red: "R", leaf: "G" });
    const res = await patch(s, at, parts);
    expect(res.status, await res.text()).toBe(200);
    expect(stored(s, at)).toEqual(want);
  });
  it.each(cases)("%s", async (_, before, after, status) => {
    const parts = structuredClone(base), q = parts[0]!;
    delete q.props.dyn;
    q.choices = before;
    seed(s, at, parts);
    q.choices = after;
    const res = await patch(s, at, parts), body = await res.text();
    expect(res.status, body).toBe(status);
    if (status === 400) expect(body).toContain("analytics_id");
    expect(stored(s, at)[0]!.choices).toEqual(status === 400 ? before : after);
  });
  it("save-panel-1..4 refusal, lost response, repeated press and stale save", async () => {
    seed(s, at, base);
    const tag = (await s.ask(API + "/sections/" + at.section, { method: "GET" })).headers.get("etag")!;
    expect(tag).toBeTruthy();
    const draft = structuredClone(base);
    draft[0]!.choices[1].analytics_id = "";
    expect((await patch(s, at, draft, tag)).status).toBe(400);
    expect(stored(s, at)).toEqual(base);
    const edited = without(base, [1]);
    await patch(s, at, edited, tag);
    expect((await patch(s, at, edited, tag)).status).toBe(200);
    expect((await patch(s, at, without(base, [0]), tag)).status).toBe(412);
    expect(stored(s, at)).toEqual(edited);
  });
  it("save-panel-6 section copy and A/B version", async () => {
    seed(s, at, base);
    const copy = await s.send("POST", "/sections/" + at.section + "/duplicate", {});
    expect(await fork(s, at)).toEqual(base);
    // Duplicate allocates new question keys. The answer payloads and their settings stay intact.
    expect(s.stored(copy.public_id)[0]).toMatchObject({ choices: base[0]!.choices, props: base[0]!.props });
  });
});

const MULTI = "[data-insp-entry=part-multi-select]";
const amber = "rgb(138, 90, 0)", red = "rgb(192, 57, 43)";
const rowAt = (p: Tab, i: number, kind = "choice", root = PANEL) => visible(p, root + " [data-" + kind + "-row]").nth(i);
async function edit(p: Tab, i: number, field: string, words: string, kind = "choice") {
  const row = rowAt(p, i, kind), box = row.locator("[data-" + kind + "-field=" + field + "]");
  if (!await box.isVisible()) await press(p, row.locator("summary").filter({ hasText: /^More$/ }).first());
  await box.fill(words); await box.blur(); await frame(p);
}
async function missing(p: Tab, i: number, colour: string, kind = "choice", root = PANEL) {
  const row = rowAt(p, i, kind), note = line(row, MISSING);
  await note.waitFor();
  expect(await note.count()).toBe(1);
  expect(await note.evaluate((e: any) => e.ownerDocument.defaultView.getComputedStyle(e).color)).toBe(colour);
  const label = await row.locator("[data-" + kind + "-field=label]").boundingBox(), b = await note.boundingBox();
  expect(b!.y - label!.y - label!.height).toBeGreaterThanOrEqual(-1);
  expect(b!.y - label!.y - label!.height).toBeLessThanOrEqual(16);
}
const canvas = (p: Tab) => choices(p).evaluateAll((els: any[]) => els.map(e => e.getAttribute("data-lg-choice")));
for (const width of WIDTHS) describe.skipIf(process.env.T330_BROWSER !== "1")(`T330 ${width}px`, () => {
  let s: Stage;
  beforeAll(async () => { s = await stageAt(width); });
  afterAll(async () => { await s?.close(); });
  const tab = () => s.open(width, width === 390 ? 844 : 900);
  async function load(p: Tab, at: Place) {
    await p.goto(EDITOR + "/admin/leadgen/sections/" + at.section + "/edit?quote_id=" + at.id + "&funnel=" + at.funnel);
    await pick(p, "q_one"); await choices(p).first().waitFor();
  }
  async function store(p: Tab, at: Place, want: Obj[]) {
    expect((await save(s, p, at)).replies).toEqual(["200"]);
    expect(stored(s, at)).toEqual(want);
    await load(p, at);
  }
  for (const n of [1, 2, 4]) it(`T330.1-${n} undo, redo, first Save, reload, visitor`, async () => {
    const at = await place(s, undefined, { screens: n !== 2 }), before = stored(s, at);
    if (n === 2) { multi(before[0]!); seed(s, at, before); }
    const root = n === 2 ? MULTI : PANEL, want = n === 4 ? structuredClone(before) : without(before, [1]);
    const p = await tab();
    try {
      await load(p, at);
      if (n === 4) {
        const q = want[0]!;
        q.choices[1].value = "leaf";
        for (const map of [q.props.dyn.after_answer.go_to, q.props.dyn.answer_sets]) { map.leaf = map.val_green; delete map.val_green; }
        await edit(p, 1, "value", "leaf");
      } else await removeUnderMore(p, "Green one", root);
      const values = (parts: Obj[]) => parts[0]!.choices.map((a: Obj) => a.value);
      await expect.poll(() => canvas(p)).toEqual(values(want));
      await p.keyboard.press("ControlOrMeta+z");
      await expect.poll(() => canvas(p)).toEqual(values(before));
      if (n !== 2) expect(await shown(p)).toEqual(panelOf(before));
      await p.keyboard.press("ControlOrMeta+Shift+z");
      await expect.poll(() => canvas(p)).toEqual(values(want));
      await store(p, at, want);
      expect(await canvas(p)).toEqual(values(want));
      if (n !== 2) expect(await shown(p)).toEqual(panelOf(want));
      else expect(await visible(p, MULTI + " [data-choice-field=label]").count()).toBe(3);
      s.live(at);
      const v = await tab();
      try {
        await v.goto(VISITOR + "/lg");
        const cards = visible(v, "button[data-lg-choice]");
        await cards.first().waitFor();
        expect(await cards.evaluateAll((els: any[]) => els.map(e => e.dataset.lgChoice))).toEqual(values(want));
        if (n === 4) {
          await press(v, cards.nth(1));
          const screen = line(v, "Text of Beta screen");
          if (!await screen.waitFor({ timeout: 2000 }).then(() => true, () => false)) await press(v, line(v, "Continue").first());
          await screen.waitFor();
        }
      } finally { await v.context().close(); }
    } finally { await p.context().close(); }
  }, 90000);
  it("T330.1-3,6 Other answers and Full answers table, old vs emptied", async () => {
    const at = await place(s), want = stored(s, at), q = want[0]!;
    q.props.other = structuredClone(other); delete q.choices[0].analytics_id; seed(s, at, want);
    const p = await tab();
    try {
      await load(p, at); await openFold(p, "More"); await missing(p, 0, amber, "other");
      q.props.label = "Which today?";
      const label = visible(p, PANEL + " [data-insp-control*=label] :is(input,textarea)").first();
      await label.fill(q.props.label); await label.blur();
      await store(p, at, want);
      await openTable(p); await missing(p, 0, amber, "choice", TABLE);
      await missing(p, 0, amber, "other", TABLE);
      await pick(p, "q_one"); await openFold(p, "More");
      await edit(p, 1, "analytics_id", "", "other");
      expect((await save(s, p, at)).replies[0]).toMatch(/^400 .*props.other.choices/);
      expect(stored(s, at)).toEqual(want);
      await openFold(p, "More"); await missing(p, 1, red, "other"); await missing(p, 0, amber, "other");
    } finally { await p.context().close(); }
  }, 90000);
  it("T330.1-5,6 delete a twin, swap through a third value, refuse a takeover", async () => {
    const at = await place(s, {}, { screens: false }), want = stored(s, at), rows = want[0]!.choices;
    delete rows[0].analytics_id; rows[1].label = rows[0].label;
    rows[2].analytics_id = ""; seed(s, at, want);
    const p = await tab();
    try {
      await load(p, at);
      const twin = rowAt(p, 1);
      await press(p, twin.locator("summary").filter({ hasText: /^More$/ }).first());
      await press(p, twin.locator("[data-choice-remove]"));
      rows.splice(1, 1); await store(p, at, want);
      await edit(p, 0, "value", "spare"); await edit(p, 2, "value", "val_red"); await edit(p, 0, "value", "val_grey");
      rows[0].value = "val_grey"; rows[2].value = "val_red";
      await store(p, at, want);
      await missing(p, 0, amber); await missing(p, 1, amber);
      await edit(p, 0, "value", "next"); await edit(p, 0, "analytics_id", "fixed");
      await edit(p, 2, "value", "val_grey"); await edit(p, 2, "analytics_id", "");
      expect((await save(s, p, at)).replies[0]).toMatch(/^400 .*analytics_id/);
      expect(stored(s, at)).toEqual(want); await missing(p, 2, red); await missing(p, 1, amber);
    } finally { await p.context().close(); }
  }, 90000);

  it.each(["refused", "lost", "another window", "double", "leave", "copy"] as const)("T330-save-panel %s", async mode => {
    const p = await tab(), at = await place(s), before = stored(s, at), want = without(before, [1]);
    const mine = (m: string, path: string) => m === "PATCH" && path === API + "/sections/" + at.section;
    const replies = await answers(s, p, mine), button = p.locator("#lg-section-save");
    try {
      await load(p, at); await removeUnderMore(p, "Green one");
      if (mode === "refused" || mode === "lost") {
        replies.way = mode;
        const note = line(p, mode === "lost" ? "Save not confirmed. Try again." : "Not saved. Try again.");
        expect(await pressAndHear(p, button, mine, note)).toBe("");
        expect(stored(s, at)).toEqual(mode === "lost" ? want : before);
        expect(await shown(p)).toEqual(panelOf(want));
        if (await button.isEnabled()) await button.click();
        await note.waitFor({ state: "hidden" });
        await expect.poll(() => stored(s, at)).toEqual(want);
        expect(replies.asked.filter(x => x.status === 200)).toHaveLength(1);
      } else if (mode === "another window") {
        const second = without(before, [0]);
        expect((await patch(s, at, second)).status).toBe(200);
        expect(await pressAndHear(p, button, mine, p.getByText(/changed in another window/i).first())).toBe("");
        expect(stored(s, at)).toEqual(second); expect(await shown(p)).toEqual(panelOf(want));
      } else if (mode === "double") {
        await button.evaluate((b: any) => { b.click(); b.click(); });
        await line(p, "Saved.").waitFor(); expect(replies.asked).toHaveLength(1);
        expect(stored(s, at)).toEqual(want);
      } else if (mode === "leave") {
        const url = p.url(), dialogs: string[] = [];
        p.removeAllListeners("dialog"); p.on("dialog", d => { dialogs.push(d.type()); void d.dismiss(); });
        await p.goto("about:blank", { timeout: 5000 }).catch(() => {});
        expect([dialogs, p.url(), replies.asked, stored(s, at)]).toEqual([["beforeunload"], url, [], before]);
        expect(await shown(p)).toEqual(panelOf(want));
      } else {
        await pick(p, "q_one"); await p.keyboard.press("ControlOrMeta+d");
        expect(await pressAndHear(p, button, mine, line(p, "Saved."))).toBe("");
        for (const parts of [stored(s, at), await fork(s, at)]) {
          const pair = parts.filter(q => q.type === "ButtonAnswerGroup").map(q => [q.choices, q.props.dyn]);
          const original = [want[0]!.choices, want[0]!.props.dyn];
          expect(pair).toEqual([original, original]);
        }
      }
    } finally { await p.context().close(); }
  }, 90000);
});
