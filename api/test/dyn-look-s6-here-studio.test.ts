import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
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
      if (mode === "offline" && body.changes) throw new Error("No connection.");
      if (mode === "refused" && body.changes?.[key] > 10) return reply({ error: "Too large.", refused: [{ key, reason: "Too large." }] }, 400);
      const target = { section: { ...section, content_json: body.draft }, part: body.part, role: body.role, savedTheme: { answer_card: { [key]: 4 } } };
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
  const events: Record<string, Function> = {};
  let selected: typeof node | null = null;
  let picked = "chosen";
  const find = (qid: string) => { let hit: any; (function visit(nodes: any[]) { nodes.forEach(n => { if (n.question_id === qid) hit = n; visit(n.children || []); }); })(section.content_json.components); return hit; };
  const pick = (qid: string) => { picked = qid; events.select!(); };
  const studio = { selected: () => selected && find(picked), select: pick, nameOf: (n: any) => n.type, state: () => ({ public_id: targetId, content }),
    draftSection: () => ({ content: structuredClone(section.content_json) }),
    typing: (active: boolean) => { unsettled.push(active); },
    replacePart(qid: string, next: any) {
      const node = find(qid);
      for (const name of Object.keys(node)) delete node[name];
      Object.assign(node, next);
      events.change!();
      return true;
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
  return { root, calls, inDraft, find, pick, events, unsettled, connect() { mode = "dyn"; } };
}
/** The answer part with its answer card chosen, whichever element the panel opens on. */
async function mount(mode = "dyn", own = false, during?: During) {
  const { root, calls, inDraft, find, pick, events, unsettled, connect } = await select(mode, own, part.partType, during);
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
  /** Undo as the editor presses it: true when the panel had something to take back or to wait for. */
  const undo = async () => {
    let first = true, taken = false, waited: Promise<unknown> | undefined;
    const press = () => events["before-undo"]!({ taken() { taken = true; }, wait(work: Promise<unknown>) { waited = work; } });
    press();
    if (waited) { first = false; await waited; waited = undefined; press(); }
    await tick();
    return { waited: !first, taken };
  };
  return { root, calls, field, row, save, undo, find, pick, connect, inDraft, unsettled, edit() { const input = field(); input.value = "12"; input.fire("change"); } };
}

it("reads a nested selection in stored order and shows the theme in grey without a dot", async () => {
  const { calls, field, root } = await mount();
  expect(calls.at(-1)).toMatchObject({ method: "POST", url: plan });
  const { draft, ...asked } = calls.at(-1).body;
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

const other = async (p: Awaited<ReturnType<typeof mount>>) => { p.pick("second"); await tick(); await tick(); p.pick("first"); await tick(); await tick(); };

it("names a refused value, keeps it on screen, tries it again and stops every Save until it is put right", async () => {
  const p = await mount("refused");
  p.edit();
  for (const tries of [2, 3]) {
    expect(await p.save()).toBe("Different here: ButtonAnswerGroup: Corners: Too large.");
    expect(p.calls.filter(c => c.body.changes)).toHaveLength(tries); // when made, then once more at each Save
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

it("Undo waits for a value on its way, and takes a refused one back first", async () => {
  const good = await mount();
  good.edit();
  expect(await good.undo()).toEqual({ waited: true, taken: false }); // then the editor's own Undo takes the step of 12 back
  expect(good.inDraft().look).toEqual({ answer_card: { [key]: 12 } });
  const bad = await mount("refused");
  bad.edit();
  expect(await bad.undo()).toEqual({ waited: true, taken: true });
  await tick();
  expect([bad.unsettled.at(-1), await bad.save()]).toEqual([false, undefined]);
  expect(await bad.undo()).toEqual({ waited: false, taken: false });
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
