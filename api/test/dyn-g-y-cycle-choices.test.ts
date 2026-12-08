// Gap fix Y (B2-G4 screen 37): a cycle node "Lights up when" value list stayed disabled.
// Every question is a variable under its id name (answer:q_<id>) when it has no Analytics ID,
// and keeps that id name after one is added. The answer choices for the value list were keyed
// only by the Analytics ID, so a question picked by its id name had no answers to choose from.
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, validateVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

type Visual = { type: "Visual"; props: VisualProps };
const prefix = "lg-l6-detail-";

// Live screen 07 (stress symptoms, many answers) and 08 (sleep), built the way the B2 builder
// did: no Analytics ID, so the picker names them by their question id.
const stress = { type: "MultiChoiceCardGroup", question_id: "mxdwxekv", internal_field: "stress_symptoms",
  props: { label: "Stress symptoms" }, answer_type: "array",
  choices: [{ label: "Stubborn belly fat", value: "belly_fat" }, { label: "Night cravings", value: "cravings" },
    { label: "Chronic stress", value: "anxious" }] };
const sleep = { type: "ButtonAnswerGroup", question_id: "sleep q/1", internal_field: "sleep_quality",
  props: { label: "Sleep quality" }, answer_type: "enum",
  choices: [{ label: "I always feel drained", value: "drained" }, { label: "I sleep great", value: "great" }] };
// A question that got an Analytics ID after a pick was saved under its id name.
const pattern = { type: "ButtonAnswerGroup", question_id: "pattern", question_key: "weight_pattern", internal_field: "weight_pattern",
  props: { label: "Weight pattern" }, answer_type: "enum",
  choices: [{ label: "It keeps going up", value: "up" }, { label: "About the same", value: "same" }] };

function seed() {
  const sqlite = createDb("0084");
  sqlite.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (42, ?, 'Walk', 'quote_funnel', '[]')")
    .run(mintPublicId("quote"));
  [[stress], [sleep], [pattern]].forEach((components, index) => {
    sqlite.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, ?, 'quote_funnel', 'life', 'Q', ?)")
      .run(index + 1, mintPublicId("section"), "Walk " + index, JSON.stringify({ components }));
    sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (42, ?, ?)").run(index + 1, index);
  });
  return sqlite;
}

it("lists answer choices under every name the variable picker offers for a question, id names included", async () => {
  const sqlite = seed();
  const bindings = env(sqlite);
  try {
    const picker = await (await admin.request("/api/admin/leadgen/dyn/variables?quote_id=42", {}, bindings)).json() as {
      groups: { group: string; items: { id: string; label: string }[] }[] };
    const answers = picker.groups.find(group => group.group === "Answers")!.items;
    expect(answers.map(item => [item.id, item.label])).toEqual([
      ["answer:q_mxdwxekv", "Stress symptoms"],
      [expect.stringMatching(/^answer:q_sleep_q_1_[0-9a-f]{6}$/), "Sleep quality"],
      ["answer:weight_pattern", "Weight pattern"],
    ]);
    const response = await admin.request("/api/admin/leadgen/dyn/l6/condition-choices?quote_id=42", {}, bindings);
    expect(response.status).toBe(200);
    const { choices } = await response.json() as { choices: Record<string, { label: string; value: unknown }[]> };
    // The real picker's ids are the real route's keys.
    expect(choices[answers[0]!.id]).toEqual(stress.choices);
    expect(choices[answers[1]!.id]).toEqual(sleep.choices);
    expect(choices[answers[2]!.id]).toEqual(pattern.choices);
    // A pick saved under the id name before the Analytics ID was added still lists its answers.
    expect(choices["answer:q_pattern"]).toEqual(pattern.choices);
    expect(Object.keys(choices)).toHaveLength(4);
  } finally {
    sqlite.close();
  }
});

// The Studio harness of dyn-l6-inspector-kinds.test.ts, reduced to picking and choosing.
function nativeInput(el: MiniNode) {
  return Object.assign(el, {
    readOnly: el.hasAttribute("readonly"), selectionStart: 0, selectionEnd: 0,
    setRangeText(text: string, start: number, end: number) {
      el.value = el.value.slice(0, start) + text + el.value.slice(end);
      this.selectionStart = this.selectionEnd = start + text.length;
    },
    insertAdjacentElement(position: string, sibling: MiniNode) {
      expect(position).toBe("afterend");
      const parent = el.parentNode!;
      sibling.parentNode = parent;
      parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, sibling);
    },
    dispatchEvent(event: Event) {
      if (event.bubbles) return !el.fire(event.type).defaultPrevented;
      for (const fn of el.listeners.get(event.type) ?? []) {
        fn.call(el, { type: event.type, target: el, defaultPrevented: false,
          preventDefault: () => event.preventDefault(), stopPropagation: () => event.stopPropagation() });
      }
      return !event.defaultPrevented;
    },
  });
}

class NoopObserver { observe() {} disconnect() {} takeRecords() { return []; } }

function studio(props: VisualProps, load: (url: string) => Promise<Response>) {
  ensureDynamicRegistered();
  const document = miniDocument(`<body><main>
    <select data-frame-pick-quote><option value="42">Walk</option></select>
    <aside id="lg-studio-inspector"><div data-studio-panel="content">${studioDynInspectorPanels().content}</div></aside>
    </main></body>`);
  const controls = new Map(document.querySelectorAll("input,select").map(el => [el.id, nativeInput(el)]));
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    if (tag === "dialog") Object.assign(el, { showModal: () => el.setAttribute("open", ""), close: () => el.removeAttribute("open") });
    return el;
  };
  const client = runInNewContext(`(function () {
    ${studioDynClient()!.script}
    return { populate: populateDynGroups, collect: collectDynGroups };
  }())`, {
    document, window: { location: new URL("https://studio.example/admin/leadgen/sections/walk/edit") }, URLSearchParams, Event,
    fetch: vi.fn(load), state: {}, afterModelChange: vi.fn(), cloneJson: structuredClone, MutationObserver: NoopObserver,
    cleanupEmpty: (target: Record<string, object>, key: string) => {
      if (target[key] && !Object.keys(target[key]!).length) delete target[key];
    },
    console: { error: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  }) as { populate(node: Visual, tab: string): void; collect(node: Visual): void };
  const node: Visual = { type: "Visual", props };
  client.populate(node, "content");
  const field = (key: string) => controls.get(prefix + key)!;
  async function pick(key: string, label: string) {
    document.querySelector(`[data-dyn-var-target="${prefix + key}"]`)!.click();
    const dialog = document.querySelector("dialog")!;
    const option = await vi.waitFor(() => {
      const found = dialog.querySelectorAll("[data-dyn-var-list] button").find(el => el.textContent === label);
      expect(found).toBeDefined();
      return found!;
    }, { interval: 1 });
    option.click();
  }
  function choose(key: string, labels: string[]) {
    const select = field(key);
    for (const option of select.querySelectorAll("option")) {
      Object.assign(option, { selected: labels.includes(option.textContent) && !option.disabled });
    }
    select.fire("input");
    select.fire("change");
  }
  return { node, field, pick, choose, save: () => client.collect(node) };
}

it("lets the operator light a cycle node by answers of a question that has no Analytics ID, and the page lights it", async () => {
  const sqlite = seed();
  const bindings = env(sqlite);
  try {
    const ui = studio(defaultVisualProps("cycle"), async url => admin.request(url, {}, bindings));
    await ui.pick("node-1-var", "Stress symptoms · Stubborn belly fat");
    const op = ui.field("node-1-op");
    op.value = "has_any";
    op.fire("input");
    op.fire("change");
    const select = ui.field("node-1-value");
    await vi.waitFor(() => expect(select.disabled).toBe(false), { interval: 1 });
    expect(select.querySelectorAll("option").filter(el => !el.disabled).map(el => el.textContent))
      .toEqual(["Stubborn belly fat", "Night cravings", "Chronic stress"]);
    ui.choose("node-1-value", ["Night cravings", "Chronic stress"]);
    await ui.pick("node-2-var", "Sleep quality · I always feel drained");
    await vi.waitFor(() => expect(ui.field("node-2-value").disabled).toBe(false), { interval: 1 });
    ui.choose("node-2-value", ["I always feel drained"]);
    ui.save();
    const props = structuredClone(ui.node.props);
    const nodes = props.cycle!.nodes;
    expect(nodes[0]!.lit).toEqual({ var: "answer:q_mxdwxekv", op: "has_any", value: ["cravings", "anxious"] });
    expect(nodes[1]!.lit).toEqual({ var: expect.stringMatching(/^answer:q_sleep_q_1_[0-9a-f]{6}$/), op: "eq", value: "drained" });
    expect(validateVisualProps(props)).toEqual([]);

    // The visitor's page lights exactly the nodes whose answers match. The server markup is
    // parsed into its own mini document (same renderer the page uses).
    const doc = miniDocument(`<html><body><div id="host">${visualDef.renderServer!({ props })}</div></body></html>`);
    const host = doc.getElementById("host")!;
    const style = { getPropertyValue: () => "" };
    const refOf = (lit: unknown) => (lit as { var: string }).var;
    const answers: Record<string, unknown> = { [refOf(nodes[0]!.lit)]: ["cravings"], [refOf(nodes[1]!.lit)]: "great" };
    const register = vi.fn();
    runInNewContext(visualDef.packs.map(pack => LG_DYN_PACKS[pack]!.js).join("\n"), {
      window: { __LG_DYN__: { register, vars: (ref: string) => answers[ref], c: (_hook: string, text: string) => text } },
      document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
      matchMedia: () => ({ matches: true }), getComputedStyle: () => style,
    });
    const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
    Object.assign(host.querySelector(".lg-dyn-visual")!.style, style);
    hooks.renderComponent({ type: "Visual", dyn_id: "cycle", props }, host);
    const pills = host.querySelectorAll("span").filter(el => el.style.borderColor);
    expect(pills.map(el => [el.textContent, el.style.borderColor])).toEqual(nodes.map((node, index) =>
      [node.label, index === 0 || "always" in node.lit ? "var(--lg-accent)" : "var(--lg-border)"]));
  } finally {
    sqlite.close();
  }
});
