import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { OLDER_ENGINE_REFUSAL } from "../src/admin/leadgen/look-panel/plan-route";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { herePlan, hereView } from "../src/admin/leadgen/looks-copy/here";
import { SECTION_CHANGED_MESSAGE } from "../src/admin/leadgen/section-revision";
import { fakeDocument, having, one, walk } from "./helpers/dyn-look-s6-dom";

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const key = "box.corners.all";
const part = { partType: "ButtonAnswerGroup", partIndex: 2, questionId: "chosen" };
const targetId = "sec-example";
const plan = "/api/admin/leadgen/looks/plan";
async function select(mode = "dyn", own = false, partType = part.partType) {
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
      const target = { section, part: body.part, role: body.role, savedTheme: { answer_card: { [key]: 4 } } };
      return reply({ engine: mode === "classic" ? mode : "dyn", model: lookPanelRole(body.role), ...hereView(target),
        ...(body.changes && { requests: herePlan(target, body.changes) }) });
    }
    if (mode === "stale") return reply({ error: SECTION_CHANGED_MESSAGE }, 412);
    section.content_json = body.content_json;
    return reply({});
  };
  const root = fakeDocument().createElement("div");
  const events: Record<string, Function> = {};
  let selected: typeof node | null = null;
  const studio = { selected: () => selected, state: () => ({ public_id: targetId, content }),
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
  return { root, calls };
}
/** The answer part with its answer card chosen, whichever element the panel opens on. */
async function mount(mode = "dyn", own = false) {
  const { root, calls } = await select(mode, own);
  const picker = one(root, "data-here-role");
  expect(picker.children.filter(c => c.value === "answer_card")).toHaveLength(1);
  if (mode !== "classic" && picker.value !== "answer_card") {
    picker.value = "answer_card";
    picker.fire("change");
    await tick();
  }
  const row = () => one(root, "data-look-key", key);
  const field = () => walk(row()).find(c => c.tagName === "INPUT")!;
  const save = async () => { one(root, "data-look-save").fire("click"); await tick(); };
  return { root, calls, field, row, save, edit() { const input = field(); input.value = "12"; input.fire("change"); } };
}

it("reads a nested selection in stored order and shows the theme in grey without a dot", async () => {
  const { calls, field, root } = await mount();
  expect(calls.at(-1)).toMatchObject({ method: "POST", url: plan });
  expect(calls.at(-1).body).toEqual({ scope: "part", targetId, part, funnelId: "fun-example", role: "answer_card" });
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

it("sends one edited key and the planned section revision", async () => {
  const { edit, save, calls, row, field, root } = await mount();
  edit();
  expect(having(row(), "data-here-dot")).toHaveLength(1);
  await save();
  expect(calls.find(c => c.body.changes).body.changes).toEqual({ [key]: 12 });
  expect(calls.filter(c => c.url !== plan)).toMatchObject([{ method: "PATCH",
    url: "/api/admin/leadgen/sections/" + targetId, headers: { "If-Match": "rev-example" } }]);
  expect(calls.at(-1).body.changes).toBeUndefined();
  expect(field().value).toBe("12");
  expect(one(root, "data-look-status").textContent).toMatch(/^Saved/);
  one(row(), "data-look-desktop").fire("click");
  expect(having(row(), "data-here-dot")).toHaveLength(0);
  one(row(), "data-look-desktop").fire("click");
  expect(having(row(), "data-here-dot")).toHaveLength(1);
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

it("refuses older engines and reports a stale revision without claiming success", async () => {
  const old = await mount("classic");
  expect(one(old.root, "data-look-status").textContent).toBe(OLDER_ENGINE_REFUSAL);
  expect(old.calls).toHaveLength(1);
  expect(having(old.root, "data-look-key")).toHaveLength(0);
  const mixed = await mount("mixed");
  mixed.edit();
  await mixed.save();
  expect(mixed.calls.every(c => c.url === plan)).toBe(true);
  expect(one(mixed.root, "data-look-status").textContent).toBe(OLDER_ENGINE_REFUSAL);
  const { edit, save, root, calls } = await mount("stale");
  edit();
  await save();
  expect(calls.at(-1).method).toBe("PATCH");
  expect(one(root, "data-look-status").textContent).toBe(SECTION_CHANGED_MESSAGE);
});
