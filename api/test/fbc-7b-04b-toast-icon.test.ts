import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import type { AfterAnswer } from "../src/public/leadgen/dynamic/l2/shared/types";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const message = "🤝 You're never walking alone here.";
const iconAttr = "data-l2-toast-icon";
const leaving = "data-l2-toast-leaving";
const theme: ThemeRecord = {
  id: "thm_walk", name: "Walk",
  roles: { brand_primary: "#163453", accent: "#389AFF", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#242424", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

let pack: string;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  pack = (await buildDynamicRuntime()).packs.l2!.js;
});
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

function stay(icon?: AfterAnswer["icon"], text = message): AfterAnswer {
  return { then: "message_stay", messages: { walk: { text }, run: { text: "Keep running." } }, ...(icon && { icon }) };
}

interface Hooks {
  boot(api: object): void;
  decorateComponent(comp: PublicSectionComponent, host: MiniNode): void;
  answer(key: string, value: string): void;
  screenLeave(index: number): void;
}

function mount(actions = [stay()], leave?: "fade_out" | "drop_down" | "stays", reduced = false) {
  const parts: LeadgenComponentNode[] = actions.map((after_answer, i) => ({
    type: "ButtonAnswerGroup", question_id: "q_walk_" + i, internal_field: "walk_" + i, answer_type: "enum",
    props: { label: "How will you go?", dyn: { after_answer } },
    choices: [{ value: "walk", label: "🎁 Walk", analytics_id: "walk" }, { value: "run", label: "Run", analytics_id: "run" }],
  }));
  expect(validateSectionContent({ components: parts }).errors).toEqual([]);
  const components = parts.map((part, i) => {
    const comp = toPublicComponent(part);
    expect(comp.dyn?.after_answer).toEqual(actions[i]);
    return comp;
  });
  const html = parts.map(part => renderComponent(part, getFunnelDesign("default"))).join("");
  const sheet = leave ? dynThemeCss({ ...theme, dyn: { toast: { place: "top", leave }, motion: { speed: "quick" } } }) : "";
  const document = miniDocument(`<html><head>${sheet ? `<style id="theme">${sheet}</style>` : ""}</head><body>
    <div id="lg-funnel-root"><main class="lg-content">${html}</main></div></body></html>`);
  document.createElement = tag => {
    const node = new MiniNode(tag);
    return Object.defineProperty(node, "id", {
      get: () => node.getAttribute("id"), set: (id: string) => node.setAttribute("id", id),
    });
  };
  Object.assign(document.head!, { append: (node: MiniNode) => document.head!.appendChild(node) });
  // Mini DOM has no CSSOM. Resolve custom properties from the actual injected
  // theme sheet and return the computed animation duration in CSSOM seconds.
  const css = document.getElementById("theme")?.textContent ?? "";
  const property = (key: string) => css.match(new RegExp(`[;{]${key}:([^;}]+)`))?.[1] ?? "";
  const getComputedStyle = (el: MiniNode) => ({
    getPropertyValue: property,
    animationDuration: el.hasAttribute(leaving) && css.includes("[data-l2-toast][data-l2-toast-leaving]{animation:lg-dyn-toast-leave ")
      ? Number.parseFloat(property("--lg-dyn-motion-ms")) / 1000 + "s" : "0s",
  });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  runInNewContext(pack, {
    document, Element: MiniNode, setTimeout, clearTimeout, getComputedStyle,
    window: { __LG_DYN__: { register, c: () => undefined, vars: () => undefined },
      matchMedia: (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }) },
  });
  const hooks = register.mock.calls[0]![1];
  const next = vi.fn();
  const boot = () => hooks.boot({ config: { sections: [{ components }] }, current: () => 0, next, answers: () => ({}) });
  boot();
  const hosts = components.map(comp => {
    const host = document.querySelector(`[data-question-id="${comp.question_id}"]`)!;
    hooks.decorateComponent(comp, host);
    return host;
  });
  function answer(i = 0, value = "walk") {
    const choice = hosts[i]!.querySelector(`[data-lg-choice="${value}"]`)!;
    hooks.answer(components[i]!.internal_field!, choice.getAttribute("data-lg-choice")!);
  }
  return { document, hooks, next, boot, answer, toast: () => document.querySelector("[data-l2-toast]"),
    baseCss: () => document.getElementById("lg-dyn-l2")!.textContent };
}

function animationEnd(node: MiniNode, animationName = "lg-dyn-toast-leave") {
  const event = { target: node, animationName };
  node.fire("animationend", event);
}

it("keeps the original status, tick stylesheet and removal ticks when both settings are absent", () => {
  const page = mount();
  const base = page.baseCss();
  const root = page.document.getElementById("lg-funnel-root")!;
  const remove = vi.spyOn(root, "removeChild");
  page.answer();
  const toast = page.toast()!;
  expect([...toast.attrs]).toEqual([["role", "status"], ["aria-live", "polite"], ["data-l2-toast", "bottom"]]);
  expect(toast.innerHTML).toBe(message);
  expect(base).toMatch(/\[data-l2-toast\]::before\s*\{\s*content:"✓" \/ ""/);
  expect(page.document.head!.children.map(el => el.id)).toEqual(["lg-dyn-l2"]);
  vi.advanceTimersByTime(2999);
  expect(remove).toHaveBeenCalledTimes(0);
  page.answer(0, "run");
  expect(remove).toHaveBeenCalledTimes(1);
  expect(page.toast()).toBe(toast);
  vi.advanceTimersByTime(2999);
  expect(toast.textContent).toBe("Keep running.");
  expect(remove).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(remove).toHaveBeenCalledTimes(2);
  expect(page.toast()).toBeNull();
  expect(page.baseCss()).toBe(base);
});

it.each([
  ["none", message, "none", message],
  ["tick", message, "tick", message],
  ["message", message, "🤝", "You're never walking alone here."],
  ["message", "  Keep 🤝 walking.", "none", "  Keep 🤝 walking."],
  ["message", "3 steps", "none", "3 steps"],
  ["message", "  👩🏽‍🦽 Go together.", "👩🏽‍🦽", "Go together."],
  ["message", "🇮🇱🏃 Off we go.", "🇮🇱", "🏃 Off we go."],
  ["message", "1️⃣ First step.", "1️⃣", "First step."],
] as const)("draws %s for %s without changing the pack stylesheet", (icon, text, marker, body) => {
  const page = mount([stay(icon, text)]);
  const base = page.baseCss();
  expect(page.document.head!.children).toHaveLength(1);
  page.answer();
  expect(page.toast()!.getAttribute(iconAttr)).toBe(marker);
  expect(page.toast()!.textContent).toBe(body);
  const styles = page.document.head!.children;
  expect(styles).toHaveLength(2);
  expect(styles[1]!.textContent).toMatch(/\[data-l2-toast-icon=none\]::before\s*\{\s*display:none/);
  expect(styles[1]!.textContent).toMatch(/:not\(\[data-l2-toast-icon=tick\]\)::before\s*\{\s*content:attr\(data-l2-toast-icon\)/);
  page.answer(0, "run");
  expect(page.document.head!.children).toEqual(styles);
  expect(page.baseCss()).toBe(base);
});

it.each(["none", "message"] as const)("clears %s when the next question reuses the status without an icon", icon => {
  const legacy = mount();
  legacy.answer();
  const page = mount([stay(icon), stay()]);
  page.answer();
  const first = page.toast()!;
  expect(first.hasAttribute(iconAttr)).toBe(true);
  page.answer(1);
  expect(page.toast()).toBe(first);
  expect([...first.attrs]).toEqual([...legacy.toast()!.attrs]);
  expect(first.innerHTML).toBe(legacy.toast()!.innerHTML);
  expect(page.baseCss()).toBe(legacy.baseCss());
});

it("keeps a fading toast until its own leave animation ends", () => {
  const page = mount([stay()], "fade_out");
  page.answer();
  const toast = page.toast()!;
  vi.advanceTimersByTime(2999);
  expect(toast.hasAttribute(leaving)).toBe(false);
  vi.advanceTimersByTime(1);
  expect(page.toast()).toBe(toast);
  expect(toast.hasAttribute(leaving)).toBe(true);
  animationEnd(toast, "lg-dyn-toast-appear");
  expect(page.toast()).toBe(toast);
  animationEnd(toast);
  expect(page.toast()).toBeNull();
  expect(toast.textContent).toBe("");
  expect(vi.getTimerCount()).toBe(0);
});

it("finishes a drop at the theme motion duration when animationend is missing", () => {
  const page = mount([stay()], "drop_down");
  page.answer();
  vi.advanceTimersByTime(3000);
  expect(page.toast()!.hasAttribute(leaving)).toBe(true);
  vi.advanceTimersByTime(249);
  expect(page.toast()).not.toBeNull();
  vi.advanceTimersByTime(1);
  expect(page.toast()).toBeNull();
});

it.each([100, 3050])("shows the replacement immediately at %i ms and gives it its own deadline", elapsed => {
  const page = mount([stay()], "fade_out");
  page.answer();
  const old = page.toast()!;
  vi.advanceTimersByTime(elapsed);
  page.answer(0, "run");
  const current = page.document.querySelectorAll("[data-l2-toast]").find(el => !el.hasAttribute(leaving));
  expect(current?.textContent).toBe("Keep running.");
  if (elapsed < 3000) {
    expect(old.hasAttribute(leaving)).toBe(true);
    expect(old.parentNode).not.toBeNull();
  }
  animationEnd(old);
  vi.advanceTimersByTime(2999);
  expect(page.toast()).toBe(current);
  expect(current!.hasAttribute(leaving)).toBe(false);
  vi.advanceTimersByTime(1);
  expect(current!.hasAttribute(leaving)).toBe(true);
  animationEnd(current!);
  expect(page.toast()).toBeNull();
});

it("keeps a stays message across its deadline and unrelated answers until screen leave", () => {
  const page = mount([stay()], "stays");
  page.answer();
  vi.advanceTimersByTime(10000);
  page.hooks.answer("unrelated", "edit");
  expect(page.toast()?.textContent).toBe(message);
  page.hooks.screenLeave(0);
  expect(page.toast()).toBeNull();
});

it("removes a reduced-motion toast at the hide deadline", () => {
  const page = mount([stay()], "fade_out", true);
  page.answer();
  vi.advanceTimersByTime(2999);
  expect(page.toast()?.textContent).toBe(message);
  vi.advanceTimersByTime(1);
  expect(page.toast()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["boot", "screen leave"] as const)("finishes an in-flight leave immediately on %s", reason => {
  const page = mount([stay()], "drop_down");
  page.answer();
  vi.advanceTimersByTime(3000);
  expect(page.toast()?.hasAttribute(leaving)).toBe(true);
  if (reason === "boot") page.boot();
  else page.hooks.screenLeave(0);
  expect(page.toast()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it("removes a move-on message at its own delay", () => {
  const page = mount([{ ...stay(), then: "message_move", delay_ms: 700 }], "fade_out");
  page.answer();
  vi.advanceTimersByTime(699);
  expect(page.toast()?.textContent).toBe(message);
  vi.advanceTimersByTime(1);
  expect(page.next).toHaveBeenCalledTimes(1);
  expect(page.toast()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});
