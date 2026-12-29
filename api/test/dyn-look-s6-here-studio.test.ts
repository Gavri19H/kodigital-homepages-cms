import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { OLDER_ENGINE_REFUSAL } from "../src/admin/leadgen/look-panel/plan-route";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { herePlan, hereView } from "../src/admin/leadgen/looks-copy/here";
import { locatePart } from "../src/admin/leadgen/looks-copy/save-plan";
import { fakeDocument, having, one, walk } from "./helpers/dyn-look-s6-dom";

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const key = "box.corners.all";
const part = { partType: "ButtonAnswerGroup", partIndex: 2, questionId: "chosen" };
const targetId = "sec-example";
const plan = "/api/admin/leadgen/looks/plan";
type During = (node: any) => void;
async function select(mode = "dyn", own = false, partType = part.partType, during?: During) {
  const node = { type: partType, question_id: "chosen", ...(own && { look: { answer_card: { [key]: 8 } } }) };
  const content = { components: [{ type: partType, question_id: "first", hidden: true },
    { type: "Stack", children: [{ ...node, question_id: "second" }, { type: "Columns", children: [node] }] }] };
  const section = { public_id: targetId, content_json: content, revision: "rev-example" };
  const calls: any[] = [];
  const fetch = async (url: string, init: any) => {
    const body = JSON.parse(init.body);
    calls.push({ ...init, url, body });
    const reply = (data: unknown, status = 200) => ({ ok: status === 200, status, json: async () => data });
    if (url === plan) {
      if (mode === "mixed" && body.changes) return reply({ error: OLDER_ENGINE_REFUSAL }, 409);
      if (body.changes && gate) await gate;
      if (mode === "offline" && body.changes) throw new Error("No connection.");
      if (mode === "refused" && body.changes?.[key] > 10) return reply({ error: "Too large.", refused: [{ key, reason: "Too large." }] }, 400);
      const target = { section: { ...section, content_json: body.draft }, part: body.part, role: body.role, savedTheme: { answer_card: { [key]: 4 } } };
      if (mode === "several" && body.changes) {
        return reply({ node: body.draft.components[1].children[1].children[0],
          refused: Object.keys(body.changes).map(key => ({ key, reason: "Out of range" })) });
      }
      const requests: any = body.changes && herePlan(target, body.changes);
      if (body.changes && during) { const once = during; during = undefined; once(inDraft()); }
      return reply({ engine: mode === "classic" ? mode : "dyn", model: lookPanelRole(body.role), ...hereView(target),
        ...(requests && { requests, node: locatePart(requests[0].body, body.part.partType, body.part.partIndex)!.node }) });
    }
    throw new Error("The panel stores nothing itself: " + url);
  };
  // The open section, as the editor holds it. The panel is only given copies of it.
  const inDraft = () => locatePart(section, partType, 2)!.node as any;
  const unsettled: boolean[] = [];
  const root = fakeDocument().createElement("div");
  if (mode === "several") {
    // Leave the rows in the test host. Resolve the merged inspector's field lookups there.
    const home = {
      dataset: { inspEntry: "part-choice" }, partPrepared: true,
      contains: () => false,
      querySelectorAll(selector: string) {
        if (!selector.includes("[data-look-desktop][aria-pressed=true]")) return [];
        return having(root, "data-look-key")
          .filter(row => having(row, "data-look-desktop")[0]?.getAttribute("aria-pressed") === "true")
          .map(row => ({ dataset: { lookKey: row.getAttribute("data-look-key") } }));
      },
      querySelector(selector: string) {
        const name = selector.match(/data-look-key="([^"]+)"/)?.[1];
        const row = name && having(root, "data-look-key", name)[0];
        if (row && selector.endsWith(" [data-look-desktop]")) return { click: () => one(row, "data-look-desktop").fire("click") };
        return row;
      },
    };
    const doc = root.ownerDocument;
    const create = doc.createElement;
    Object.assign(doc, { querySelector: () => home, createElement(tag: string) {
      const el = create(tag);
      return Object.assign(el, { querySelectorAll: () => [], querySelector: () => null, remove() { el.parentNode?.removeChild(el); } });
    } });
  }
  const events: Record<string, Function> = {};
  let selected: typeof node | null = null;
  let picked = "chosen", gate: Promise<void> | undefined, answer = () => {};
  // The page's own history, as the editor keeps it: the section and the values that wait, one snapshot per step.
  let waiting: any[] = [];
  const now = () => JSON.stringify([section.content_json, waiting]), undone: string[] = [], redone: string[] = [];
  let last = now(), grouping = false;
  const step = () => { if (grouping || now() === last) return; undone.push(last); redone.length = 0; last = now(); };
  const restore = (from: string[], to: string[]) => {
    if (!from.length) return false;
    to.push(last); last = from.pop()!;
    const [content, list] = JSON.parse(last);
    section.content_json = content; waiting = list;
    if (!find(picked)) selected = null;
    events.change!(); events.select!();
    return true;
  };
  const find = (qid: string) => { let hit: any; (function visit(nodes: any[]) { nodes.forEach(n => { if (n.question_id === qid) hit = n; visit(n.children || []); }); })(section.content_json.components); return hit; };
  const pick = (qid: string) => { picked = qid; events.select!(); };
  const studio = { selected: () => selected && find(picked), select: pick, nameOf: (n: any) => n.type, state: () => ({ public_id: targetId, content }),
    draftSection: () => ({ content: structuredClone(section.content_json) }),
    typing: (active: boolean) => { unsettled.push(active); },
    waiting: () => waiting,
    oneStep(run: () => void) {
      if (grouping) return run();
      grouping = true;
      try { run(); } finally { grouping = false; step(); }
    },
    hold(list: any[], join: boolean) { waiting = list; if (join) last = now(); else step(); },
    settle(list: any[], qid: string, next: any) {
      waiting = list;
      const node = find(qid);
      for (const name of Object.keys(node)) delete node[name];
      Object.assign(node, next);
      last = now();
      events.change!();
    },
    on: (name: string, fn: Function) => { events[name] = fn; } };
  expect(differentHereModule).toMatchObject({ key: "different-here", region: "inspector" });
  runInNewContext(differentHereModule.script, { window: { fetch, __LG_INSPECTOR__: {
    module(name: string, impl: any) { expect(name).toBe("different-here"); impl.mount(root, studio); },
    funnelContext: async () => ({ public_id: "fun-example" }),
  } } });
  expect(root.hidden).toBe(true);
  selected = structuredClone(node);
  events.select!();
  await tick();
  return { root, calls, inDraft, find, pick, events, unsettled, connect() { mode = "dyn"; },
    slow() { gate = new Promise(done => { answer = () => { gate = undefined; done(); }; }); }, answer: () => answer(),
    undo: () => restore(undone, redone), redo: () => restore(redone, undone), steps: () => undone.length,
    /** An edit of the page itself, one step. */
    change(edit: (content: any) => void) { edit(section.content_json); step(); events.change!(); } };
}
/** The answer part with its answer card chosen, whichever element the panel opens on. */
async function mount(mode = "dyn", own = false, during?: During) {
  const page = await select(mode, own, part.partType, during);
  const { root, events } = page;
  const picker = one(root, "data-here-role");
  expect(picker.children.filter(c => c.value === "answer_card")).toHaveLength(1);
  if (mode !== "classic" && picker.value !== "answer_card") {
    picker.value = "answer_card";
    picker.fire("change");
    await tick();
  }
  const row = () => one(root, "data-look-key", key);
  const field = () => walk(row()).find(c => c.tagName === "INPUT")!;
  /** The section's Save, as the editor presses it: what stopped it, or undefined when it may go on. */
  const save = async () => {
    let stopped: string | undefined, waited: Promise<unknown> | undefined;
    const press = () => events["before-save"]!({ cancel(message: string) { stopped = message; }, wait(work: Promise<unknown>) { waited = work; } });
    press();
    while (waited) { const work = waited; waited = undefined; await work; press(); }
    await tick();
    return stopped;
  };
  const type = (value: string) => { const input = field(); input.value = value; input.fire("change"); };
  const go = async (qid: string) => { page.pick(qid); await tick(); await tick(); };
  return { ...page, field, row, save, type, go, edit() { type("12"); } };
}

it("keeps a computer press made while a redraw of the same role is pending", async () => {
  const { root, row, steps } = await mount("several");
  const before = row();
  one(root, "data-here-role").fire("change");
  one(before, "data-look-desktop").fire("click");
  await tick();
  expect(row()).not.toBe(before);
  expect(one(row(), "data-look-desktop").getAttribute("aria-pressed")).toBe("true");
  expect(steps()).toBe(0);
});

it("reads a nested selection in stored order and shows the theme in grey without a dot", async () => {
  const { calls, field, root } = await mount();
  // T226.1 also reads the answer list's timing. The panel itself opens on the card.
  expect(calls[0]).toMatchObject({ method: "POST", url: plan });
  const { draft, ...asked } = calls[0].body;
  expect(asked).toEqual({ scope: "part", targetId, part, funnelId: "fun-example", role: "answer_card" });
  expect(draft.components.map((c: any) => c.question_id ?? c.children.length)).toEqual(["first", 2]);
  expect(having(root, "data-look-save")).toHaveLength(0);
  expect(calls.every(c => c.url === plan && !c.body.changes)).toBe(true);
  expect(field().getAttribute("placeholder")).toBe("4 px");
  expect(having(root, "data-here-dot")).toHaveLength(0);
});

it.each([ // the paywall's button and the Subtitle; "Pinned bar" is still in the button's list, only not first to open
  ["ContinueButton", "button", "Button", ["Pinned bar", "Button", "Button text", "Part slot"]],
  ["Subheadline", "sub_line", "Sub-line", ["Sub-line", "Highlight", "Part slot"]],
])("%s opens on its own look, not on an element drawn beside it", async (partType, role, label, offered) => {
  const { root, calls } = await select("dyn", false, partType);
  const picker = one(root, "data-here-role");
  expect(picker.children.map(c => c.textContent)).toEqual(offered);
  expect(picker.children.find(c => c.value === picker.value)!.textContent).toBe(label);
  expect(calls.map(c => c.body)).toMatchObject([{ role, part: { partType, partIndex: 2 } }]); // the first look asked for, and the only one
  expect(having(root, "data-look-key").length).toBeGreaterThan(0);
});

it("draws no line that lists the set values: not with nothing set, not after an edit, not after Save", async () => {
  const { root, edit, save, field } = await mount();
  const drawn = () => [having(root, "data-look-tab-toggle").length, having(root, "data-look-summary").length, field().value];
  expect(drawn()).toEqual([6, 0, ""]);
  edit();
  expect(drawn()).toEqual([6, 0, "12"]);
  await save();
  expect(drawn()).toEqual([6, 0, "12"]);
});

it("puts one edited key into the open section, stores nothing itself and lets Save go on once it is there", async () => {
  const { edit, save, calls, row, field, root, inDraft, unsettled } = await mount();
  edit();
  expect(having(row(), "data-here-dot")).toHaveLength(1);
  expect(unsettled.at(-1)).toBe(true);
  expect(await save()).toBeUndefined();
  expect(unsettled.at(-1)).toBe(false);
  expect(calls.filter(c => c.body.changes).map(c => c.body.changes)).toEqual([{ [key]: 12 }]);
  expect(inDraft().look).toEqual({ answer_card: { [key]: 12 } });
  expect(calls.every(c => c.url === plan)).toBe(true);
  expect(field().value).toBe("12");
  expect(one(root, "data-look-status").textContent).toBe("");
  one(row(), "data-look-desktop").fire("click");
  expect(having(row(), "data-here-dot")).toHaveLength(0);
  one(row(), "data-look-desktop").fire("click");
  expect(having(row(), "data-here-dot")).toHaveLength(1);
});

it("keeps what was edited elsewhere in the part while the server worked it out", async () => {
  const { edit, save, inDraft, calls } = await mount("dyn", false, node => { node.label = "New words"; });
  edit();
  expect(await save()).toBeUndefined();
  expect(inDraft()).toMatchObject({ label: "New words", look: { answer_card: { [key]: 12 } } });
  expect(calls.filter(c => c.body.changes)).toHaveLength(2);
});

const other = async (p: Awaited<ReturnType<typeof mount>>) => { await p.go("second"); await p.go("first"); };

it("names a refused value, keeps it on screen, tries it again and stops every Save until it is put right", async () => {
  const p = await mount("refused");
  p.edit();
  for (const tries of [1, 2]) {
    expect(await p.save()).toBe("Different here: ButtonAnswerGroup: Corners: Too large.");
    expect(p.calls.filter(c => c.body.changes)).toHaveLength(tries); // once per press: not again what fails during it
  }
  expect(one(p.root, "data-look-status").textContent).toContain("Too large.");
  expect([p.field().value, p.inDraft().look, p.unsettled.at(-1)]).toEqual(["12", undefined, true]);
  const input = p.field(); input.value = "9"; input.fire("change");
  expect(await p.save()).toBeUndefined();
  expect([p.inDraft().look, p.unsettled.at(-1)]).toEqual([{ answer_card: { [key]: 9 } }, false]);
});

it.each(["refused", "offline"])("a %s value outlives picking two other parts: Save goes back to it and names it", async mode => {
  const p = await mount(mode);
  p.edit();
  await other(p);
  expect(p.unsettled.at(-1)).toBe(true);
  expect(await p.save()).toMatch(/^Different here: ButtonAnswerGroup: /);
  await tick();
  expect([p.field().value, p.inDraft().look]).toEqual(["12", undefined]);
  expect(one(p.root, "data-look-status").textContent).toMatch(mode === "refused" ? /Too large\./ : /No connection\./);
  if (mode === "offline") {
    await other(p);
    p.connect();
    expect(await p.save()).toBeUndefined(); // the connection is back: Save itself takes it along
    expect(p.inDraft().look).toEqual({ answer_card: { [key]: 12 } });
  }
});

// C-0100, S0 4166: every order of the actions a person can take, with a good, a slow and a broken server (and one that says no).
// "chosen" is A, "second" is B. Undo takes back what the person did last, whatever the server has or has not answered.
describe.each(["good", "slow", "offline", "refused"])("orders of actions, server %s", server => {
  const start = async () => { const p = await mount(server === "good" || server === "slow" ? "dyn" : server); if (server === "slow") p.slow(); return p; };
  const look = (p: Awaited<ReturnType<typeof start>>, qid = "chosen") => p.find(qid)?.look?.answer_card?.[key];
  const rest = async () => { for (let i = 0; i < 12; i++) await tick(); };
  const taken = server === "good" || server === "slow";
  /** The server answers what is open, and Save is pressed: stored in the section, or stopped with its part named. */
  const end = async (p: Awaited<ReturnType<typeof start>>, value: number | undefined) => {
    p.answer(); await rest();
    const stopped = await p.save();
    if (taken || value === undefined) expect([stopped, look(p), p.unsettled.at(-1) ?? false]).toEqual([undefined, value, false]);
    else { expect(stopped).toMatch(/^Different here: ButtonAnswerGroup: /); expect([look(p), p.field().value, p.unsettled.at(-1)]).toEqual([undefined, String(value), true]); }
  };
  const B = (p: Awaited<ReturnType<typeof start>>) => p.find("second").label;
  const label = (p: Awaited<ReturnType<typeof start>>) => p.change(content => { content.components[1].children[0].label = "B changed"; });

  it("1 type A, Undo, Redo", async () => {
    const p = await start(); p.type("28"); await rest();
    expect(p.steps()).toBe(1);
    p.undo(); await rest();
    expect([p.field().value, look(p)]).toEqual(["", undefined]);
    p.redo(); await rest();
    expect(p.field().value).toBe("28");
    await end(p, 28);
  });
  it("1b type A, Undo at once: nothing of it comes in later", async () => {
    const p = await start(); p.type("28"); p.undo(); await end(p, undefined);
    expect(p.field().value).toBe("");
  });
  it.each(["at once", "answered"])("2, 3 type A, change B, Undo, Undo (%s)", async when => {
    const p = await start(); p.type("28"); if (when === "answered") { p.answer(); await rest(); }
    await p.go("second"); label(p);
    p.undo(); await rest();
    expect(B(p)).toBeUndefined();
    await p.go("chosen");
    expect(p.field().value).toBe("28");
    const q = await start(); q.type("28"); await q.go("second"); label(q); q.undo(); q.undo(); await q.go("chosen");
    expect(q.field().value).toBe("");
    await end(q, undefined);
    await end(p, 28);
  });
  it("4 type A twice, Undo: the first value", async () => {
    const p = await start(); p.type("28"); await rest(); p.type("30"); await rest(); p.undo(); await rest();
    expect(p.field().value).toBe("28");
    await end(p, 28);
  });
  it("5 another element of A and back before the answer", async () => {
    const p = await start(); p.type("28");
    const picker = one(p.root, "data-here-role"), others = picker.children.map((c: any) => c.value).filter((v: string) => v !== "answer_card");
    picker.value = others[0]; picker.fire("change"); await tick();
    p.answer(); await rest();
    picker.value = "answer_card"; picker.fire("change"); await rest();
    expect(p.field().value).toBe("28");
    await end(p, 28);
  });
  it("6 A, B, A before the answer", async () => {
    const p = await start(); p.type("28"); p.pick("second"); p.pick("chosen"); await rest();
    expect(p.field().value).toBe("28");
    p.answer(); await rest();
    expect(p.field().value).toBe("28");
    await end(p, 28);
  });
  it("7, 8 type A, delete A, Save asks nothing; Undo brings A back with its value", async () => {
    const p = await start(); p.type("28");
    p.change(content => { content.components[1].children[1].children = []; }); p.pick("second"); p.answer(); await rest();
    expect([await p.save(), p.unsettled.at(-1)]).toEqual([undefined, false]);
    p.undo(); await rest(); await p.go("chosen");
    expect(p.field().value).toBe("28");
    await end(p, 28);
  });
  it("9, 10 type A, go to B, Save: stored, or back to A with the reason", async () => {
    const p = await start(); p.type("28"); await p.go("second"); await end(p, 28);
  });
  it("9b Save says what it waits for, by the part's name", async () => {
    const p = await start(); p.type("28");
    let said = ""; p.events["before-save"]!({ cancel() {}, wait(_work: unknown, message: string) { said = message; } });
    expect(said).toBe("Waiting for Different here: ButtonAnswerGroup…");
    await end(p, 28);
  });
  it("12 a stopped Save, then the value taken back: nothing left to save", async () => {
    const p = await start(); p.type("28"); p.answer(); await rest(); await p.save();
    p.undo(); await end(p, undefined);
    expect(one(p.root, "data-look-status").textContent).toBe("");
  });
});

it("resets with null, removes the dot and reads back grey", async () => {
  const { row, save, calls, field } = await mount("dyn", true);
  expect(having(row(), "data-here-dot")).toHaveLength(1);
  one(row(), "data-look-reset").fire("click");
  await save();
  expect(calls.find(c => c.body.changes).body.changes).toEqual({ [key]: null });
  expect(field().value).toBe("");
  expect(having(row(), "data-here-dot")).toHaveLength(0);
  expect(field().getAttribute("placeholder")).toBe("4 px");
});

it("saves a preset as the equivalent typed keys in one plan", async () => {
  const { root, save, calls } = await mount();
  one(one(root, "data-look-preset", "part-choice/style/border"), "data-look-chip", "Neutral").fire("click");
  await save();
  expect(calls.flatMap(c => c.body.changes || [])).toEqual([{ "box.border.colour": "border", "box.border.style": "solid" }]);
});

it("refuses older engines without claiming success", async () => {
  const old = await mount("classic");
  expect(one(old.root, "data-look-status").textContent).toBe(OLDER_ENGINE_REFUSAL);
  expect(old.calls).toHaveLength(1);
  expect(having(old.root, "data-look-key")).toHaveLength(0);
  const mixed = await mount("mixed");
  mixed.edit();
  await mixed.save();
  expect(mixed.calls.every(c => c.url === plan)).toBe(true);
  expect(one(mixed.root, "data-look-status").textContent).toBe(OLDER_ENGINE_REFUSAL);
});


it("shows the refusals for two settings at their respective fields", async () => {
  const p = await mount("several");
  const rows = [key, "size.min_height"].map(k => one(p.root, "data-look-key", k));
  for (const row of rows) {
    const input = walk(row).find(el => el.tagName === "INPUT")!;
    input.value = "999";
    input.fire("change");
  }
  await tick();
  expect(rows.map(row => one(row, "data-look-status").textContent)).toEqual([
    "Corners needs a valid value.", "Minimum height needs a valid value.",
  ]);
});
