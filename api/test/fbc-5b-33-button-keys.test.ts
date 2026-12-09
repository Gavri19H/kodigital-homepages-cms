import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicPacks } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderContinueButton } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { KEYS_5B } from "../src/public/leadgen/dynamic/keys/5b";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { field } from "../src/public/leadgen/dynamic/l4/continue-timing";
import * as l6 from "../src/public/leadgen/dynamic/l6";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import * as loadingSteps from "../src/public/leadgen/dynamic/loading-steps";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb } from "./helpers/x06-a2-sqlite";

const design = resolveTokens(defaultFunnelDesign, { button_defaults: { casing: "upper" } }).design as typeof defaultFunnelDesign;
// Resolve the desktop theme first, followed by the independently mounted pack stylesheets.
const chrome = funnelChromeCss(design, '[data-funnel-design="default-funnel"]').split("\n@media")[0]!;
const picked = { mode: "visual", after: "unlock", part: "plan_steps" };
const nodes = [
  { type: "Visual", question_id: "ring", props: defaultVisualProps("ring") },
  { type: "LoadingSteps", question_id: "plan_steps", id: "steps_host", props: { steps: ["Prepare plan"] } },
] as unknown as LeadgenComponentNode[];
let packs: Awaited<ReturnType<typeof buildDynamicPacks>>;

beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4, l6, loadingSteps]);
  packs = await buildDynamicPacks(fileURLToPath(new URL("../src/public/leadgen/dynamic", import.meta.url)));
});
afterAll(__resetDynamicRegistryForTests);

function button(id: string, look?: Record<string, unknown>, action?: Record<string, unknown>): LeadgenComponentNode {
  return { type: "ContinueButton", question_id: id, props: { label: "My plan",
    ...((look || action) && { dyn: { ...(look && { button_look: look }), ...(action && { button_action: action }) } }),
  } };
}

it("assigns the four catalogue controls to their existing stores", () => {
  const rows = [
    ["K5b-41", "part", "props.dyn.button_look.letters", "style/letters"],
    ["K5b-42", "part", "props.dyn.button_look.width", "style/width"],
    ["K5b-43", "section", "continue_timing.part", "action/which-part"],
    ["K5b-44", "section", "continue_timing.until", "action/until-then"],
  ];
  for (const [id, record, path, control] of rows) {
    expect(KEYS_5B.find(key => key.id === id)).toMatchObject({
      record, path, owner: "5b", status: "new", backs: ["part-button/" + control],
    });
  }
});

it("projects individual authored choices and rejects unknown letters and widths", () => {
  for (const look of [{ letters: "as_typed" }, { letters: "caps_spaced" }, { width: "fit" }, { width: "full" }]) {
    const node = button("next", look);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projectSectionComponents([node])[0]?.dyn).toEqual({ button_look: look });
  }
  for (const look of [{ width: "auto" }, { letters: null }]) {
    const node = button("next", look);
    expect(validateSectionContent({ components: [node] }).errors).not.toHaveLength(0);
    expect(projectSectionComponents([node])[0]?.dyn).toBeUndefined();
  }
});

it("keeps an untouched button on the classic path with the same HTML", () => {
  for (const node of [button("next"), button("next", {})]) {
    expect(renderComponent(node, design)).toBe(renderContinueButton(button("next"), design));
    const config = { sections: [{ components: projectSectionComponents([node]) }] } as LeadgenPublicConfig;
    expect(usesDynamic(config)).toBe(false);
    expect(packsFor(config)).toEqual({ first: [], later: [] });
  }
});

it("round-trips optional visual settings and rejects them on other modes", () => {
  for (const value of [{ mode: "visual" }, { mode: "visual", after: "unlock" }, { mode: "visual", part: "ring" },
    { mode: "visual", until: "dimmed" }, picked, { ...picked, until: "hidden" }]) {
    expect(field.validate(value)).toEqual([]);
    expect(field.project(value)).toEqual(value);
  }
  for (const value of [{ ...picked, part: "" }, { ...picked, part: 12 }, { ...picked, part: "a\nb" },
    { ...picked, part: "x".repeat(201) }, { ...picked, until: "visible" }, { mode: "slides", part: "ring" },
    { mode: "valid_answers", until: "hidden" }, { mode: "timer", seconds: 2, until: "hidden" }]) {
    expect(field.validate(value)).not.toHaveLength(0);
    expect(field.project(value)).toBeUndefined();
  }
});

it("saves a same-screen pick in the direct column and rejects bad edits without overwriting it", async () => {
  const db = createDb();
  try {
    const timing = { ...picked, until: "dimmed" };
    const path = "/api/admin/leadgen/sections";
    const made = await call(db, "POST", path, { section_name: "Prepare", activity: "quote_funnel", vertical: "life",
      headline_text: "Prepare", content_json: { components: [...nodes, button("next")] }, continue_timing: timing });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const url = path + "/" + made.json.public_id;
    for (const [key, value] of [["part", "on_a_different_screen"], ["until", "invisible"]] as const) {
      const edit = await call(db, "PATCH", url, { continue_timing: { ...timing, [key]: value } });
      expect(edit.status).toBe(400);
      expect(edit.json.fields).toHaveProperty(["continue_timing." + key]);
    }
    const saved = (await call(db, "PATCH", url, { headline_text: "Updated" })).json;
    expect(saved.continue_timing).toEqual(timing);
    expect(saved.dyn).toBeUndefined();
    expect(db.prepare("SELECT continue_timing_json FROM leadgen_sections WHERE public_id = ?")
      .get(made.json.public_id)).toEqual({ continue_timing_json: JSON.stringify(timing) });
    expect((await call(db, "PATCH", url, { dyn: { continue_timing: timing } })).status).toBe(400);
    const copy = await call(db, "POST", url + "/duplicate", {});
    expect(copy.status, JSON.stringify(copy.json)).toBe(201);
    expect(copy.json.continue_timing).toEqual(timing);
    expect(copy.json.content_json).toMatchObject({ components: expect.arrayContaining([
      expect.objectContaining({ question_id: timing.part, id: "steps_host" }),
    ]) });
  } finally { db.close(); }
});

type Section = { section_public_id: string; components: PublicSectionComponent[]; continue_timing?: object; dyn?: object };
interface Hooks {
  boot(api: unknown): void;
  renderComponent(part: PublicSectionComponent, el: MiniNode): boolean;
  decorateComponent(part: PublicSectionComponent, el: MiniNode): void;
  screenEnter(index: number, section: Section, el: MiniNode): void;
  screenLeave(index: number, section: Section): void;
  beforeNext(index: number): false | undefined;
}

// Exercise the current pack code on the worker's markup and public component IDs.
function visit(parts: LeadgenComponentNode[], timing?: object) {
  const section: Section = { section_public_id: "prepare", components: projectSectionComponents(parts), continue_timing: timing };
  const markup = parts.map(node => renderComponent(node, design)).join("");
  const document = miniDocument('<html><head></head><body><section data-lg-section data-funnel-design="default-funnel">' +
    markup + "</section></body></html>");
  const el = document.querySelector("section")!;
  const createElement = document.createElement;
  document.createElement = tag => {
    const node = createElement(tag);
    if (tag === "style") Object.defineProperty(node, "id", {
      get: () => node.getAttribute("id") ?? "", set: (id: string) => node.setAttribute("id", id),
    });
    return node;
  };
  Object.assign(document.head!, { append: (node: MiniNode) => document.head!.appendChild(node) });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const window = Object.assign(new EventTarget(), { __LG_DYN__: { register, actions: {}, emit: vi.fn() } });
  const engine = { config: { sections: [section] }, current: () => 0, next: vi.fn() };
  let notify: (() => void) | undefined;
  class Observer {
    constructor(callback: () => void) { notify = callback; }
    observe() {}
    disconnect() { notify = undefined; }
  }
  const load = (name: string, globals: Record<string, unknown> = {}) => {
    runInNewContext(packs[name]!.js, { document, window, CSS: { escape: String }, MutationObserver: Observer, ...globals });
    const hooks = register.mock.calls.at(-1)![1];
    hooks.boot(engine);
    return hooks;
  };
  const buttonHooks = load("l4");
  const buttons = el.querySelectorAll("button");
  for (const part of section.components.filter(p => p.type === "ContinueButton")) {
    buttonHooks.decorateComponent(part, el.querySelector('[data-question-id="' + part.question_id + '"]')!);
  }
  const hooks = load("l4-timing");
  const enter = () => hooks.screenEnter(0, section, el);
  const leave = () => hooks.screenLeave(0, section);
  const paint = () => visiblePage(chrome + "\n" + document.head!.textContent.replace(/}/g, "}\n"), document.body!.innerHTML)
    .visible.filter(item => item.tag === "button");
  const finish = (part?: string, source = "prepare") =>
    window.dispatchEvent(new CustomEvent(EVENT_VISUAL_FINISHED, { detail: { part, section: source } }));
  return { section, el, buttons, enter, leave, paint, finish, engine, window, load,
    recheck: () => notify?.(), beforeNext: () => hooks.beforeNext(0) };
}

it("paints mixed-case and spaced capitals independently, with fit and full overriding the theme", () => {
  const view = visit([button("fit", { letters: "caps_spaced", width: "fit" }),
    button("full", { letters: "as_typed", width: "full" }), button("plain")]);
  const [fit, full, plain] = view.paint().map(item => item.style);
  expect(fit!.get("width")?.value).toBe("fit-content");
  expect(fit!.get("text-transform")?.value).toBe("uppercase");
  expect(parseFloat(fit!.get("letter-spacing")!.value)).toBeGreaterThan(0);
  expect(full!.get("width")?.value).toBe("100%");
  expect(full!.get("max-width")?.value).toBe("100%");
  expect(full!.get("text-transform")?.value).toBe("none");
  expect(full!.get("letter-spacing")?.value).toBe("normal");
  expect(plain!.get("max-width")?.value).toBe(design.primaryButton.maxWidth);
  expect(plain!.get("text-transform")?.value).toBe("uppercase");
  expect(view.buttons.map(el => el.textContent)).toEqual(["My plan", "My plan", "My plan"]);
});

it.each(["dimmed", "hidden"] as const)("keeps Continue %s until the picked Loading Steps runtime ID finishes", until => {
  const view = visit([...nodes, button("next")], { ...picked, until });
  const next = view.buttons[0]!;
  next.setAttribute("data-l2-wait", "tick");
  view.enter();
  for (const [part, source] of [["ring", "prepare"], ["steps_host", "another"], ["plan_steps", "prepare"], [undefined, "prepare"]]) {
    view.finish(part, source);
    expect(view.beforeNext()).toBe(false);
    expect(next.getAttribute("aria-disabled")).toBe("true");
    const painted = view.paint();
    expect(painted).toHaveLength(until === "hidden" ? 0 : 1);
    if (until === "dimmed") expect(painted[0]!.style.get("opacity")?.value).toBe(design.primaryButton.disabledOpacity);
  }
  view.finish("steps_host");
  expect(view.paint()).toHaveLength(1);
  expect(next.getAttribute("data-l2-wait")).toBe("tick");
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(view.engine.next).not.toHaveBeenCalled();
  expect(view.beforeNext()).toBeUndefined();
});

it("releases only the timing hold on rule changes and screen leave, then rearms on re-entry", () => {
  const view = visit([...nodes, button("next")], { ...picked, until: "hidden" });
  const target = view.el.querySelector('[data-lg-dyn="LoadingSteps"]')!;
  const next = view.buttons[0]!;
  view.enter();
  expect(view.paint()).toHaveLength(0);
  target.hidden = true;
  view.recheck();
  expect(view.paint()).toHaveLength(1);
  target.hidden = false;
  view.recheck();
  expect(view.paint()).toHaveLength(0);
  next.hidden = true; // an independent show rule owns this attribute
  view.leave();
  expect(next.hidden).toBe(true);
  next.hidden = false;
  expect(view.paint()).toHaveLength(1);
  view.enter();
  expect(view.paint()).toHaveLength(0);
  view.finish("steps_host");
  expect(view.paint()).toHaveLength(1);
});

it("unlocks an action button when the real Loading Steps pack finishes", () => {
  const action = { do: "popup_close" };
  const view = visit([...nodes, button("close", undefined, action)], { ...picked, until: "dimmed" });
  const close = view.buttons[0]!;
  // MiniNode implements bubbling. Deliver the capturing phase before the action's real tap handler.
  const capture = new EventTarget();
  const add = close.addEventListener.bind(close);
  const remove = close.removeEventListener.bind(close);
  Object.assign(close, {
    addEventListener(type: string, fn: Parameters<typeof add>[1], capturing: boolean) {
      if (capturing) capture.addEventListener(type, fn as unknown as EventListener);
      else add(type, fn);
    },
    removeEventListener(type: string, fn: Parameters<typeof remove>[1], capturing: boolean) {
      if (capturing) capture.removeEventListener(type, fn as unknown as EventListener);
      else remove(type, fn);
    },
  });
  const tap = () => { if (capture.dispatchEvent(new Event("click", { cancelable: true }))) close.click(); };
  const host = view.el.querySelector('[data-lg-dyn="LoadingSteps"]')!;
  const loader = view.section.components.find(node => node.type === "LoadingSteps")!;
  let frame!: (now: number) => void;
  Object.assign(host, { dispatchEvent: (event: Event) => view.window.dispatchEvent(event) });
  for (const row of host.querySelectorAll('[role="progressbar"]')) {
    Object.assign(row.style, { setProperty(key: string, value: string) { row.style[key] = value; } });
  }
  const producer = view.load("loading-steps", { CustomEvent, performance: { now: () => 0 },
    requestAnimationFrame: (callback: typeof frame) => { frame = callback; return 1; } });
  expect(producer.renderComponent(loader, host)).toBe(true);
  view.enter();
  producer.screenEnter(0, view.section, view.el);
  expect(close.hasAttribute("data-lg-continue")).toBe(false);
  expect(close.getAttribute("aria-disabled")).toBe("true");
  tap();
  expect(view.window.__LG_DYN__.emit).not.toHaveBeenCalled();
  frame(4_000);
  expect(view.paint()).toHaveLength(1);
  expect(close.hasAttribute("aria-disabled")).toBe(false);
  tap();
  expect(view.window.__LG_DYN__.emit).toHaveBeenCalledWith("button_tapped", expect.objectContaining({ part: "close" }));
  expect(view.engine.next).not.toHaveBeenCalled();
});

it("leaves Continue available when a picked part is missing or finished behind a rule", () => {
  const missing = visit([nodes[0]!, button("next")], picked);
  missing.enter();
  expect(missing.beforeNext()).toBeUndefined();
  const view = visit([...nodes, button("next")], { ...picked, until: "hidden" });
  const target = view.el.querySelector('[data-lg-dyn="LoadingSteps"]')!;
  target.hidden = true;
  view.enter();
  view.finish("steps_host");
  target.hidden = false;
  view.recheck();
  expect(view.paint()).toHaveLength(1);
  expect(view.beforeNext()).toBeUndefined();
});

it("applies an authored Until then without a part pick over an older nested answer gate", () => {
  const view = visit([...nodes, button("next")], { mode: "visual", after: "unlock", until: "hidden" });
  view.section.dyn = { continue_timing: { mode: "valid_answers" } };
  view.enter();
  expect(view.paint()).toHaveLength(0);
  view.finish("ring");
  expect(view.paint()).toHaveLength(1);
  expect(view.beforeNext()).toBeUndefined();
});

it("filters Move on by the selected part while preserving unqualified Unlock Continue", () => {
  const move = visit([...nodes, button("next")], { mode: "visual", part: "plan_steps" });
  move.enter();
  move.finish("ring");
  expect(move.engine.next).not.toHaveBeenCalled();
  move.finish("steps_host");
  expect(move.engine.next).toHaveBeenCalledTimes(1);
  const legacy = visit([...nodes, button("next")], { mode: "visual", after: "unlock" });
  legacy.enter();
  expect(legacy.beforeNext()).toBe(false);
  expect(legacy.paint()).toHaveLength(1);
  legacy.finish("ring");
  expect(legacy.beforeNext()).toBeUndefined();
  expect(legacy.engine.next).not.toHaveBeenCalled();
});
