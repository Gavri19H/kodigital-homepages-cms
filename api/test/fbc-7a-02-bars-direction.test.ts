import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import admin from "../src/admin/router";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { mintPublicId } from "../src/leadgen/ids";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { parseVarRef } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  assets = await buildDynamicRuntime();
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

function studio(node: { type: string; props: object }) {
  const document = miniDocument(`<html><body><aside id="lg-studio-inspector"><div data-studio-panel="content">
    ${studioDynInspectorPanels().content}</div></aside></body></html>`);
  for (const input of document.querySelectorAll("input,select")) {
    Object.assign(input, {
      readOnly: input.hasAttribute("readonly"),
      insertAdjacentElement(position: string, sibling: MiniNode) {
        expect(position).toBe("afterend");
        const parent = input.parentNode!;
        sibling.parentNode = parent;
        parent.childNodes.splice(parent.childNodes.indexOf(input) + 1, 0, sibling);
      },
      dispatchEvent(event: Event) {
        if (event.bubbles) input.fire(event.type);
      },
    });
  }
  const client = runInNewContext(`(function () {
    ${studioDynClient()!.script}
    return { populate: populateDynGroups, collect: collectDynGroups };
  }())`, {
    document, window: { location: new URL("https://studio.example/") }, URLSearchParams, Event,
    state: {}, afterModelChange: vi.fn(), cloneJson: structuredClone,
    MutationObserver: class { observe() {} },
    cleanupEmpty(target: Record<string, object>, key: string) {
      if (target[key] && !Object.keys(target[key]!).length) delete target[key];
    },
    console: { error: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  });
  client.populate(node, "content");
  return { document, save: () => client.collect(node) };
}

function savedChart() {
  return { type: "Visual", props: {
    kind: "bars", title: "Blockers", fill: { mode: "value", seconds: 1, show: "none" },
    bars: {
      number_headline_follows: true,
      items: [
        { label: "Sleep", conditional: { when: "rest", op: "eq", value: "yes" }, value: { num: 38 }, icon: "moon" },
        { value: { num: 27 }, icon: "clock", label: "Time" },
      ],
      direction: "behind_label", tick: false, shares: false,
    },
  } };
}

it("collects a stored bars Visual byte for byte and edits only the chosen bar value", () => {
  const node = savedChart();
  const expected = structuredClone(node);
  const ui = studio(node);
  ui.save();
  expect(JSON.stringify(node)).toBe(JSON.stringify(expected));
  const value = ui.document.getElementById("lg-l6-detail-bar-1-value")!;
  value.value = "42";
  value.fire("input");
  ui.save();
  expected.props.bars.items[0]!.value.num = 42;
  expect(JSON.stringify(node)).toBe(JSON.stringify(expected));
});

it("moves and removes the stored fields with their bar, and accepts a direction the operator selects", () => {
  const node = savedChart();
  const ui = studio(node);
  ui.save();
  node.props.bars.items[0]!.icon = "calendar";
  const original = structuredClone(node.props.bars.items);
  const panel = ui.document.querySelector('[data-l6-details="bars"]')!;
  const action = (name: string) => panel.querySelector(`[data-l6-row="1"] [data-l6-list-action="${name}"]`)!;
  action("down").click();
  ui.save();
  expect(node.props.bars.items).toEqual([original[1], original[0]]);
  action("remove").click();
  const direction = ui.document.getElementById("lg-l6-detail-direction-up")!;
  direction.checked = true;
  direction.fire("change");
  ui.save();
  expect(node.props.bars).toEqual({ ...savedChart().props.bars, items: [original[0]], direction: "up" });
});

const items = [{ label: "Sleep", value: { num: 38 } }, { label: "Time", value: { num: 27 } }];
function chartProps(bars: Record<string, unknown> = {}, show = "none") {
  return {
    kind: "bars", title: "Blockers", fill: { mode: "value", seconds: 1, show },
    bars: { shares: false, items, ...bars },
  };
}

it("reads all three directions and preserves the difference between an omitted and a stored toggle", () => {
  for (const direction of ["across", "up", "behind_label"]) {
    for (const toggle of [{}, { number_headline_follows: true }, { number_headline_follows: false }]) {
      const saved = chartProps({ direction, ...toggle });
      expect(validateVisualProps(saved)).toEqual([]);
      expect(projectVisualProps(saved)).toStrictEqual(saved);
    }
  }
  const legacy = chartProps();
  expect(JSON.stringify(projectVisualProps(legacy))).toBe(JSON.stringify({
    kind: "bars", fill: legacy.fill, bars: { direction: "across", shares: false, items }, title: legacy.title,
  }));
});

it.each([
  ["direction", "down", "Choose a supported bar direction."],
  ["number_headline_follows", "true", "Number in the headline follows the bars shown must be on or off."],
  ["number_headline_follows", 1, "Number in the headline follows the bars shown must be on or off."],
  ["number_headline_follows", null, "Number in the headline follows the bars shown must be on or off."],
] as const)("rejects %s = %j at its own setting", (key, value, message) => {
  const props = chartProps({ direction: "across", [key]: value });
  expect(validateVisualProps(props)).toEqual([{ path: "props.bars." + key, code: "invalid_visual_field", message }]);
  expect(projectVisualProps(props)).toStrictEqual(chartProps({ direction: "across" }));
});

function visit(props: ReturnType<typeof chartProps>, options: {
  section?: string; part?: string; ref?: string; packs?: typeof assets.packs;
} = {}) {
  const section = options.section ?? "results";
  const part = options.part ?? "chart";
  const visual = { type: "Visual", question_id: part, props };
  const headline = toPublicComponent({ type: "QuestionHeadline", question_id: "headline",
    props: { text: "{{v:s1}} things", dyn: { vars: { spans: { s1: { var: options.ref ?? "ready:unused", fallback: "Several" } } } } } });
  const doc = miniDocument(`<html lang="en"><head></head><body><section data-lg-section-id="${section}">
    <h1 data-question-id="headline">{{v:s1}} things</h1>
    <div data-lg-dyn="Visual" data-lg-dyn-id="${part}">${visualDef.renderServer!(visual)}</div>
    </section></body></html>`);
  doc.readyState = "loading";
  const screen = doc.querySelector("section")!;
  const root = doc.querySelector(".lg-dyn-visual")!;
  Object.assign(root.style, { getPropertyValue: () => "" });
  for (const node of screen.all()) Object.assign(node, { dataset: { lgDyn: node.getAttribute("data-lg-dyn") } });
  const window = new EventTarget();
  const warn = vi.fn();
  const changes: string[] = [];
  window.addEventListener(EVENT_DYN_VARS, event => changes.push(...(event as CustomEvent).detail.ids));
  const context = createContext({
    document: doc, window, TextEncoder, Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode,
    CSS: { escape: String }, CustomEvent, dispatchEvent: window.dispatchEvent.bind(window),
    getComputedStyle: () => ({ getPropertyValue: () => "" }), matchMedia: () => ({ matches: true }),
    performance, setTimeout: () => 1, clearTimeout: () => {}, console: { warn },
  });
  const runtime: LgDynRuntime = runInContext(assets.engine.js + "\nwindow.__LG_DYN__", context);
  for (const name of visualDef.packs) runInContext((options.packs ?? assets.packs)[name]!.js, context);
  const answers: Record<string, unknown> = {};
  const engine = {
    config: { sections: [{ section_public_id: section, components: [headline, toPublicComponent(visual)] }] },
    answers: () => answers, current: () => 0, sectionEl: () => screen,
  };
  runtime.c("boot", engine as unknown as LgDynEngineApi);
  expect(warn.mock.calls).toEqual([]);
  return {
    headline: doc.querySelector("h1")!, chart: () => root.querySelector("[data-lg-dyn-bars]")!,
    runtime, changes, root,
    answer(value?: number) {
      if (value === undefined) delete answers.detail;
      else answers.detail = value;
      runtime.c("answer", "detail", value);
      expect(warn.mock.calls).toEqual([]);
    },
  };
}

it.each(["none", "number", "percent"])("keeps legacy bars markup and styles with %s displayed", show => {
  function drawn(root: MiniNode) {
    return { markup: root.innerHTML, styles: root.all().map(el => el.style) };
  }
  for (const direction of [{}, { direction: "across" }, { direction: "up" }]) {
    const saved = chartProps({ ...direction, tick: true }, show);
    const page = visit(saved);
    expect(drawn(page.root)).toEqual(drawn(visit(saved, { packs: LG_DYN_PACKS }).root));
    expect(page.chart().getAttribute("data-lg-dyn-bars")).toBe("");
    const up = direction.direction === "up";
    expect(page.chart().style.flexDirection).toBe(up ? "row" : "column");
    const track = page.chart().children[0]!.children[up ? 0 : 1]!;
    expect(track.style.position).toBeUndefined();
    expect(track.style.height).toBe(up ? "8em" : "var(--lg-space-sm)");
    expect(track.children[0]!.style[up ? "height" : "width"]).toBe("100%");
  }
});

it("keeps the complete original row when neither bars setting is stored", () => {
  const page = visit(chartProps({ items: [items[0]] }));
  expect(page.root.innerHTML).toBe('<div data-lg-dyn-bars=""><div><div>Sleep</div><div><div></div></div></div></div>');
  const chart = page.chart();
  expect([chart, ...chart.all()].map(el => el.style)).toEqual([
    { display: "flex", flexDirection: "column", gap: "var(--lg-space-sm)", color: "currentColor" },
    { minWidth: "0" },
    { overflowWrap: "anywhere", marginBlockEnd: "var(--lg-space-xs)" },
    { display: "flex", flexDirection: "row", alignItems: "center", backgroundColor: "var(--lg-border)",
      borderRadius: "var(--lg-radius-full)", height: "var(--lg-space-sm)" },
    { flex: "none", height: "100%", borderRadius: "inherit", backgroundColor: "var(--lg-primary)", width: "38%" },
  ]);
});

it.each(["none", "number", "percent"])("draws each fill behind the whole wrapping row with %s displayed", show => {
  const page = visit(chartProps({ direction: "behind_label", shares: true }, show));
  expect(page.chart().getAttribute("data-lg-dyn-bars")).toBe("behind_label");
  for (const [i, row] of page.chart().children.entries()) {
    const [label, track, tip] = row.children;
    expect(row.style.position).toBe("relative");
    expect(label!.textContent).toBe(items[i]!.label);
    expect(label!.style.overflowWrap).toBe("anywhere");
    expect(track!.style).toMatchObject({ position: "absolute", inset: "0", zIndex: "-1", backgroundColor: "var(--lg-border)" });
    expect(track!.style.marginInlineEnd).toBeUndefined();
    expect(track!.children).toHaveLength(1);
    const fill = track!.children[0]!;
    expect(fill.style.backgroundColor).toBe(i ? "var(--lg-accent)" : "var(--lg-success)");
    expect(parseFloat(fill.style.width!)).toBeCloseTo(100 * items[i]!.value.num / 65);
    if (show === "none") expect(tip).toBeUndefined();
    else expect(tip!.textContent).toBe(show === "number" ? String(items[i]!.value.num) : ["58%", "42%"][i]);
  }
});

it("lists only enabled named bars and fills a headline chip from the count after each redraw", async () => {
  const sqlite = createDb();
  try {
    const bindings = env(sqlite);
    const db = bindings.DB;
    const section = mintPublicId("section");
    const part = "chart::sleep";
    const shown = chartProps({ direction: "behind_label", number_headline_follows: true,
      items: [...items, { label: "", value: { var: "answer:detail" } }] });
    const saved = (id: string, props: ReturnType<typeof chartProps>) => ({ type: "Visual", question_id: id, props });
    const content = { components: [{ type: "Stack", question_id: "stack", children: [
      saved(part, shown), saved("off", chartProps({ number_headline_follows: false })),
      saved("legacy", chartProps()), saved("untitled", { ...shown, title: " " }),
      saved("other-kind", { ...shown, kind: "line" }),
    ] }] };
    await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (17, ?, 'Walk', 'quote_funnel', '[]')")
      .bind(mintPublicId("quote")).run();
    await db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (1, ?, 'Results', 'quote_funnel', 'life', 'Results', ?)")
      .bind(section, JSON.stringify(content)).run();
    await db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (17, 1, 0)").run();
    const response = await admin.request("/api/admin/leadgen/dyn/variables?quote_id=17", {}, bindings);
    expect(response.status).toBe(200);
    const { groups } = await response.json() as { groups: { group: string; items: { id: string; label: string; valueType: string }[] }[] };
    const choices = groups.find(group => group.group === "Visuals")?.items;
    expect(choices).toEqual([{ label: "Blockers — shown total", valueType: "number", id: expect.any(String) }]);
    const ref = choices![0]!.id;
    expect(parseVarRef(ref)?.kind).toBe("ready");

    const page = visit(shown, { ref, part, section });
    for (const [value, expectedCount] of [[undefined, 2], [93, 3], [0, 3], [undefined, 2]] as const) {
      page.answer(value);
      await Promise.resolve();
      expect(page.chart().children).toHaveLength(expectedCount);
      expect(page.runtime.vars(ref)).toBe(expectedCount);
      expect(page.headline.querySelector("[data-lg-var]")!.getAttribute("data-lg-var")).toBe(ref);
      expect(page.headline.textContent).toBe(expectedCount + " things");
      expect(page.root.querySelectorAll("[data-lg-dyn-bars]")).toHaveLength(1);
    }
    expect(page.changes.filter(id => id === ref)).toHaveLength(3);
    const empty = visit(chartProps({ number_headline_follows: true, items: [{ label: "", value: { var: "answer:detail" } }] }), { ref, part, section });
    await Promise.resolve();
    expect(empty.chart().children).toHaveLength(0);
    expect(empty.headline.textContent).toBe("0 things");
    for (const toggle of [{}, { number_headline_follows: false }]) {
      const off = visit(chartProps(toggle), { ref, part, section });
      await Promise.resolve();
      expect(off.runtime.vars(ref)).toBeUndefined();
      expect(off.headline.textContent).toBe("Several things");
    }
  } finally { sqlite.close(); }
});
