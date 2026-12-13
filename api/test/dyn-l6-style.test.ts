import { createContext, runInContext, runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Visual = {
  type: "Visual"; question_id: string;
  props: VisualProps & { axis_ticks?: { start_label?: string; goal_label?: string; every_month?: boolean } };
  design_overrides?: { featureColor?: string; corners?: string };
};

class NoopObserver { observe() {} disconnect() {} takeRecords() { return []; } }

function inspector(html: string) {
  ensureDynamicRegistered();
  const document = miniDocument(html);
  // The merged variables group places its + Variable button after each text field.
  for (const field of document.querySelectorAll("input,textarea")) {
    Object.assign(field, { insertAdjacentElement(position: string, sibling: MiniNode) {
      expect(position).toBe("afterend");
      if (sibling.parentNode) sibling.parentNode.removeChild(sibling);
      const parent = field.parentNode!;
      sibling.parentNode = parent;
      parent.childNodes.splice(parent.childNodes.indexOf(field) + 1, 0, sibling);
      return sibling;
    } });
  }
  // The shared picker schedules its separate DOM-ready initialization.
  document.readyState = "loading";
  const client = runInNewContext(`(function () {
    ${studioDynClient()!.script}
    return { populate: populateDynGroups, collect: collectDynGroups };
  }())`, {
    // The merged variables group watches the inspector; the mini DOM has no observer of its own.
    document, window: {}, Event, cloneJson: structuredClone, afterModelChange: vi.fn(), MutationObserver: NoopObserver,
    // Save seeds every group on the node, including the motion timeline, which walks the Studio model.
    state: { content: { components: [] } }, isContainerType: () => false, isQuestionGroupType: () => false,
    walkTree(list: object[], depth: number, fn: (node: object, depth: number) => void) { list.forEach(node => fn(node, depth)); },
    cleanupEmpty(target: Record<string, object>, key: string) {
      if (target[key] && !Object.keys(target[key]!).length) delete target[key];
    },
    console: { error: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  }) as { populate(node: Visual | { type: string }, tab: string): void; collect(node: Visual): void };
  return { document, ...client };
}

function visitorStroke(node: Visual) {
  const doc = miniDocument("<html><body><div id='host'></div></body></html>");
  const host = doc.getElementById("host")!;
  host.innerHTML = visualDef.renderServer!(node);
  const root = host.querySelector(".lg-dyn-visual")!;
  // Expose SSR inline custom properties to the visitor pack through CSSOM.
  const css = new Map((root.getAttribute("style") ?? "").split(";").map(decl => decl.split(":") as [string, string]));
  Object.assign(root.style, { getPropertyValue: (key: string) => css.get(key) ?? "" });
  type Hooks = { renderComponent(component: object, host: MiniNode): boolean };
  let hooks!: Hooks;
  const runtime = { register: (_lane: string, value: Hooks) => { hooks = value; }, vars: () => undefined };
  const context = createContext({
    window: { __LG_DYN__: runtime }, document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    getComputedStyle: () => ({ getPropertyValue: () => "" }), matchMedia: () => ({ matches: true }),
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  expect(hooks.renderComponent(toPublicComponent(node), host)).toBe(true);
  return host.querySelector("g[data-lg-dyn-plot] path[stroke-dasharray]")!.getAttribute("stroke");
}

async function createSection(db: SqliteDb) {
  const first: Visual = { type: "Visual", question_id: "projection", props: defaultVisualProps("line"), design_overrides: { corners: "pill" } };
  const second: Visual = { type: "Visual", question_id: "other", props: defaultVisualProps("line"), design_overrides: { featureColor: "success" } };
  const create = await call(db, "POST", "/api/admin/leadgen/sections", {
    section_name: "Projection", headline_text: "Your projection", activity: "quote_funnel", vertical: "life",
    content_json: JSON.stringify({ components: [first, second] }),
  });
  expect(create.status, JSON.stringify(create.json)).toBe(201);
  const id = String(create.json.public_id);
  return async function reopen(tab: "style" | "content") {
    const ui = inspector(await page(db, "/admin/leadgen/sections/" + id + "/edit?inspector=1"));
    const data = JSON.parse(ui.document.getElementById("lg-section-data")!.textContent);
    const [node, sibling] = data.content.components as [Visual, Visual];
    ui.populate(node, tab);
    // Execute the served Studio serializer, including its final flush of
    // every inspector group, and pass its payload through the real PATCH.
    const island = ui.document.querySelectorAll("script").at(-1)!.textContent;
    const start = island.indexOf("  function collectSection() {");
    expect(start).toBeGreaterThan(-1);
    const collectSection = runInNewContext(island.slice(start, island.indexOf("\n  }", start) + 4) + "\ncollectSection;", {
      document: ui.document, state: data, selectedNode: () => node, collectDynGroups: ui.collect,
      trimStr: (value: string) => value.trim(),
    }) as () => Record<string, unknown>;
    async function save() {
      const result = await call(db, "PATCH", "/api/admin/leadgen/sections/" + id, collectSection());
      expect(result.status, JSON.stringify(result.json)).toBe(200);
    }
    return { ...ui, node, sibling, save };
  };
}

it("saves a role or custom colour on one Visual, reloads it in Studio and paints the visitor stroke", async () => {
  const db = createDb();
  try {
    const open = await createSection(db);
    async function reopen() {
      const ui = await open("style");
      const group = ui.document.querySelector('[data-studio-panel="style"] [data-dyn-group="l6_visual_style"]')!;
      expect(group.hidden).toBe(false);
      const role = group.querySelector("select")!;
      const custom = group.querySelector('input[type="text"]')!;
      return { ...ui, group, role, custom };
    }
    let ui = await reopen();
    const originalSibling = structuredClone(ui.sibling);
    expect(ui.role.querySelectorAll("option").map(o => o.value)).toEqual(["", ...FUNNEL_TOKEN_ROLES, "custom"]);
    ui.role.value = "accent";
    ui.role.fire("change");
    ui.populate(ui.sibling, "style");
    expect(ui.role.value).toBe("success");
    ui.populate({ type: "TextBlock" }, "style");
    expect(ui.group.hidden).toBe(true);
    ui.populate(ui.node, "style");
    expect(ui.role.value).toBe("accent");
    await ui.save();

    ui = await reopen();
    expect(ui.role.value).toBe("accent");
    expect(visitorStroke(ui.node)).toBe("var(--lg-dyn-role-accent)");
    ui.role.value = "custom";
    ui.role.fire("change");
    ui.custom.value = "#12345";
    ui.custom.fire("change");
    expect(ui.node.design_overrides?.featureColor).toBe("accent");
    expect(ui.group.querySelector('[role="status"]')!.textContent).toContain("hex colour");
    ui.custom.value = "#c81e8a";
    ui.custom.fire("change");
    await ui.save();

    ui = await reopen();
    expect([ui.role.value, ui.custom.value]).toEqual(["custom", "#c81e8a"]);
    expect(visitorStroke(ui.node)).toBe("#c81e8a");
    ui.custom.value = "";
    ui.custom.fire("change");
    await ui.save();

    ui = await reopen();
    expect(ui.role.value).toBe("");
    expect(ui.node.design_overrides).toEqual({ corners: "pill" });
    expect(ui.sibling).toEqual(originalSibling);
    expect(visitorStroke(ui.node)).toBe("var(--lg-primary)");
  } finally { db.close(); }
});

function axisControls(ui: ReturnType<typeof inspector>) {
  const field = (key: string) => ui.document.getElementById("lg-l6-axis-" + key)!;
  function setTicks() {
    field("start-label").value = "NOW";
    field("goal-label").value = "MAR";
    field("every-month").checked = false;
    field("every-month").fire("change");
  }
  return { field, setTicks };
}

it("round trips line tick choices, defaults to every month and resets the fields across selections and kinds", () => {
  ensureDynamicRegistered();
  const panels = studioDynInspectorPanels();
  const ui = inspector(`<body><div id="lg-studio-inspector"><div data-studio-panel="content">${panels.content}</div></div></body>`);
  const node: Visual = { type: "Visual", question_id: "line", props: defaultVisualProps("line") };
  ui.populate(node, "content");
  const { field, setTicks } = axisControls(ui);
  const other: Visual = { type: "Visual", question_id: "other", props: defaultVisualProps("line") };
  const group = ui.document.querySelector("[data-l6-axis-ticks]");
  expect(group, "line axis tick controls").not.toBeNull();
  expect([group!.hidden, field("every-month").checked]).toEqual([false, true]);
  ui.collect(node);
  expect(node.props).not.toHaveProperty("axis_ticks");
  setTicks();
  expect(node.props.axis_ticks).toEqual({ start_label: "NOW", goal_label: "MAR", every_month: false });
  ui.populate(other, "content");
  expect([field("start-label").value, field("goal-label").value, field("every-month").checked]).toEqual(["", "", true]);
  ui.populate(node, "content");
  expect([field("start-label").value, field("goal-label").value, field("every-month").checked]).toEqual(["NOW", "MAR", false]);

  function kind(value: string) {
    for (const el of ui.document.querySelectorAll('[name="lg-l6-kind"]')) el.checked = el.value === value;
    ui.document.getElementById("lg-l6-kind-" + value)!.fire("change");
  }
  kind("ring");
  expect(group!.hidden).toBe(true);
  expect(node.props).not.toHaveProperty("axis_ticks");
  kind("line");
  expect([group!.hidden, field("start-label").value, field("goal-label").value, field("every-month").checked])
    .toEqual([false, "", "", true]);
  ui.collect(node);
  expect(node.props).not.toHaveProperty("axis_ticks");
  expect(other.props).toEqual(defaultVisualProps("line"));
});

it("saves line axis ticks through the section API, restores their controls and projects them to the visitor", async () => {
  const db = createDb();
  try {
    const open = await createSection(db);
    const ui = await open("content");
    axisControls(ui).setTicks();
    await ui.save();

    const reloaded = await open("content");
    const { field } = axisControls(reloaded);
    expect([field("start-label").value, field("goal-label").value, field("every-month").checked]).toEqual(["NOW", "MAR", false]);
    const expected = { start_label: "NOW", goal_label: "MAR", every_month: false };
    expect(reloaded.node.props.axis_ticks).toEqual(expected);
    expect(reloaded.sibling.props.axis_ticks).toBeUndefined();
    expect(toPublicComponent(reloaded.node).props).toMatchObject({ axis_ticks: expected });
  } finally { db.close(); }
});
