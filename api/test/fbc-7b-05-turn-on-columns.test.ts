import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { register as registerL3 } from "../src/public/leadgen/dynamic/l3";
import { register as registerL5 } from "../src/public/leadgen/dynamic/l5";
import { projectPartMotion } from "../src/public/leadgen/dynamic/l5/motion-option";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

beforeEach(() => {
  vi.resetModules();
  __resetDynamicRegistryForTests();
  registerDynamicLanes([{ register: registerL3 }, { register: registerL5 }]);
  vi.useFakeTimers({ now: 0 });
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Motion = Record<string, unknown>;
const button = (motion?: Motion): LeadgenComponentNode => ({
  type: "ContinueButton", question_id: "next", props: { label: "Continue", ...(motion && { dyn: { motion } }) },
});
const text = (id: string, motion?: Motion): LeadgenComponentNode => ({
  type: "TextBlock", question_id: id, props: { text: id, ...(motion && { dyn: { motion } }) },
});
const ctx = { headline_text: "", subheadline_text: null, continue_mode: "button", continue_placement: "below_unit" } as const;
const render = (nodes: LeadgenComponentNode[]) => renderSectionComponents(nodes, getFunnelDesign(), ctx);
const turnsAttribute = "data-lg-turn-on";

function animationEnded(host: MiniNode, animationName: string) {
  const event = { target: host, animationName };
  host.fire("animationend", event);
}

// Mini DOM has no mutation delivery. Batch the actual old attribute values in
// one microtask, including the case where navigation discards a queued release.
function attributeChanges() {
  type Change = { type: "attributes"; target: MiniNode; attributeName: string; oldValue: string | null };
  type Delivery = (changes: Change[]) => void;
  const subscriptions = new Map<MiniNode, Delivery>();
  vi.stubGlobal("MutationObserver", class {
    target?: MiniNode;
    constructor(private notify: Delivery) {}
    observe(target: MiniNode, options: { attributes: boolean; attributeFilter?: string[]; attributeOldValue?: boolean }) {
      this.target = target;
      subscriptions.set(target, changes => {
        const selected = changes.filter(change => options.attributes && (!options.attributeFilter || options.attributeFilter.includes(change.attributeName)));
        if (selected.length) this.notify(options.attributeOldValue ? selected : selected.map(change => ({ ...change, oldValue: null })));
      });
    }
    disconnect() { if (this.target) subscriptions.delete(this.target); }
  });
  return async (target: MiniNode, attributeName: string, ...values: (string | null)[]) => {
    const deliver = subscriptions.get(target);
    const changes: Change[] = [];
    for (const value of values) {
      const oldValue = target.getAttribute(attributeName);
      if (value === null && oldValue === null) continue;
      if (value === null) target.removeAttribute(attributeName);
      else target.setAttribute(attributeName, value);
      changes.push({ type: "attributes", target, attributeName, oldValue });
    }
    await Promise.resolve();
    if (deliver && deliver === subscriptions.get(target)) deliver(changes);
  };
}

async function openScreen(nodes: LeadgenComponentNode[], reduced = false) {
  const section = { section_index: 0, section_public_id: "screen", components: projectSectionComponents(nodes) };
  const config = { sections: [section] };
  const doc = miniDocument(`<html><head></head><body><section data-lg-section data-lg-index="0">${render(nodes)}</section></body></html>`);
  const root = doc.querySelector("section")!;
  for (const el of root.all()) {
    Object.assign(el, {
      dataset: { lgDyn: el.getAttribute("data-lg-dyn") },
      dispatchEvent: (event: Event) => !el.fire(event.type).defaultPrevented,
    });
    Object.assign(el.style, {
      setProperty: (key: string, value: string) => { el.style[key] = value; },
      removeProperty: (key: string) => { delete el.style[key]; },
    });
  }
  const browser = Object.create(globalThis) as { __LG_DYN__: { c(name: "boot", engine: object): void } };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
    display: "block", animation: "none", animationName: "none",
    getPropertyValue: (key: string) => el.style[key] ?? "",
  }));
  vi.stubGlobal("matchMedia", (query: string) => Object.assign(new EventTarget(), {
    matches: reduced && query === "(prefers-reduced-motion: reduce)",
  }));
  const change = attributeChanges();
  const { showPageSections } = await vi.importActual<{
    showPageSections(root: MiniNode, visible: number[]): void;
  }>("../src/public/leadgen/runtime/render");
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const delivery = packsFor(config as LeadgenPublicConfig);
  if (delivery.first.includes("l5")) await vi.importActual("../src/public/leadgen/dynamic/l5/client/pack");
  browser.__LG_DYN__.c("boot", { config, current: () => 0, sectionEl: () => root });
  await Promise.resolve();
  return {
    doc, change, delivery, section,
    host: (id: string) => root.querySelector(`[data-question-id="${id}"]`)!,
    show: (visible: boolean) => showPageSections(doc.root, visible ? [0] : []),
  };
}

it.each(["none", "pulse_once", "glow"])("validates the Button's %s choice and delivers only an override", async turns => {
  const nodes = [button({ turns })];
  expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
  const page = await openScreen(nodes);
  expect(page.section.components[0]?.dyn?.motion).toStrictEqual(turns === "none" ? undefined : { turns });
  if (turns === "none") expect(page.delivery.first).toEqual([]);
  else expect(page.delivery.first).toContain("l5");
});

it("names the three available choices at the invalid field and omits invalid motion", () => {
  for (const turns of ["pulse", "", 1, true, null, ["glow"]]) {
    const settings = { enter: "pop", turns };
    expect(validateSectionContent({ components: [button(settings)] }).errors).toMatchObject([{
      path: "components[0].props.dyn.motion.turns", message: expect.stringMatching(/None.*Pulse once.*Glow/),
    }]);
    expect(projectPartMotion(settings)).toBeUndefined();
  }
});

it("keeps the serialized legacy settings and server markup when None is chosen", () => {
  const legacy = { loop: "shine", start: "after_prev", delay_s: 0.25, enter: "theme" };
  const expected = JSON.stringify({ loop: "shine", start: "after_prev", delay_s: 0.25 });
  expect(JSON.stringify(projectPartMotion(legacy))).toBe(expected);
  expect(JSON.stringify(projectPartMotion({ turns: "none", ...legacy }))).toBe(expected);
  expect(render([button({ turns: "none", ...legacy })])).toBe(render([button(legacy)]));
});

it("keeps a turns-only Button visible from server render through screen leave and lets its follower start immediately", async () => {
  const nodes = [button({ turns: "glow" }), text("follower", { start: "after_prev", enter: "none" })];
  const serverButton = miniDocument(render(nodes)).querySelector(".lg-continue-slot button")!;
  expect(serverButton.hasAttribute("data-lg-motion")).toBe(false);
  const page = await openScreen(nodes);
  const host = page.host("next");
  expect(host.hasAttribute("data-lg-motion-armed")).toBe(false);
  vi.advanceTimersByTime(0);
  expect(page.host("follower").getAttribute("data-lg-motion")).toBe("done");
  expect(host.hasAttribute("data-lg-motion")).toBe(false);
  expect(host.hasAttribute(turnsAttribute)).toBe(false);
  page.show(false);
  expect(host.hasAttribute("data-lg-motion")).toBe(false);
});

it.each([["pulse_once", "lg-dyn-pulse"], ["glow", "lg-dyn-turn-glow"]])(
  "plays %s once on release of the last wait and can replay on a subsequent release", async (turns, animationName) => {
    const page = await openScreen([button({ turns })]);
    const host = page.host("next");
    await page.change(host, "aria-disabled", "true");
    await page.change(host, "data-l2-wait", "visual tick", "visual");
    await page.change(host, "aria-disabled", "true");
    expect(host.hasAttribute(turnsAttribute)).toBe(false);
    await page.change(host, "aria-disabled", null);
    expect(host.getAttribute(turnsAttribute)).toBe(turns);
    const sheet = page.doc.head!.textContent;
    expect(sheet).toContain(animationName);
    if (turns === "glow") expect(sheet).toContain("var(--lg-dyn-role-brand_primary)");
    animationEnded(host, "lg-dyn-enter");
    expect(host.getAttribute(turnsAttribute)).toBe(turns);
    animationEnded(host, animationName);
    expect(host.hasAttribute(turnsAttribute)).toBe(false);
    // A short-lived hold and release can share a mutation delivery.
    await page.change(host, "aria-disabled", "true", null);
    expect(host.getAttribute(turnsAttribute)).toBe(turns);
    expect(page.doc.head!.querySelectorAll("style")).toHaveLength(1);
  },
);

it.each(["pulse_once", "glow"])("suppresses %s when the visitor requests reduced motion", async turns => {
  const page = await openScreen([button({ turns })], true);
  const host = page.host("next");
  await page.change(host, "aria-disabled", "true", null);
  expect(host.hasAttribute(turnsAttribute)).toBe(false);
});

it("preserves the Button's existing reveal animation through a turn-on glow", async () => {
  const page = await openScreen([button({ turns: "glow" })]);
  const host = page.host("next");
  // A revealed item keeps its entry animation with fill-mode both.
  const reveal = "0.4s ease 0s 1 normal both running lg-dyn-enter";
  vi.stubGlobal("getComputedStyle", () => ({ animation: reveal, animationName: "lg-dyn-enter" }));
  await page.change(host, "aria-disabled", "true", null);
  expect(host.style["--lg-dyn-turn-base"]).toBe(reveal);
  animationEnded(host, "lg-dyn-enter");
  expect(host.getAttribute(turnsAttribute)).toBe("glow");
  animationEnded(host, "lg-dyn-turn-glow");
  expect(host.style["--lg-dyn-turn-base"]).toBeUndefined();
  expect(host.style.animation).toBeUndefined();
});

it.each([undefined, "glow"])(
  "preserves the authored entry and loop with turn-on setting %s", async turns => {
    const legacy = { enter: "pop", loop: "float" };
    const page = await openScreen([button(turns ? { ...legacy, turns } : legacy)]);
    const host = page.host("next");
    vi.advanceTimersByTime(0);
    expect(host.getAttribute("data-lg-motion")).toBe("in");
    vi.advanceTimersByTime(400);
    expect(host.getAttribute("data-lg-loop")).toBe("float");
    await page.change(host, "aria-disabled", "true", null);
    expect(host.getAttribute(turnsAttribute)).toBe(turns ?? null);
    if (!turns) expect(page.doc.head!.children).toHaveLength(0);
    expect(host.getAttribute("data-lg-loop")).toBe("float");
    page.show(false);
  },
);

it("clears the effect on leave and discards a release queued for a previous visit", async () => {
  const page = await openScreen([button({ turns: "glow" })]);
  const host = page.host("next");
  await page.change(host, "aria-disabled", "true", null);
  expect(host.getAttribute(turnsAttribute)).toBe("glow");
  page.show(false);
  expect(host.hasAttribute(turnsAttribute)).toBe(false);
  await page.change(host, "aria-disabled", "true");
  page.show(true);
  const pending = page.change(host, "aria-disabled", null);
  page.show(false);
  page.show(true);
  await pending;
  expect(host.hasAttribute(turnsAttribute)).toBe(false);
  page.show(false);
  await page.change(host, "aria-disabled", "true");
  page.show(true);
  await page.change(host, "aria-disabled", null);
  expect(host.getAttribute(turnsAttribute)).toBe("glow");
});

it.each([[undefined, 400], [0.75, 750]] as const)(
  "validates Columns and waits for its two-column reveal with gap %s", async (gap_s, spanMs) => {
    const limit = { reveal: "one_by_one", ...(gap_s !== undefined && { gap_s }) };
    const columns: LeadgenComponentNode = {
      type: "Columns", question_id: "columns", props: { dyn: { limit } },
      children: [text("left", { start: "after_prev", enter: "none" }), text("right")],
    };
    expect(validateSectionContent({ components: [columns] }).errors).toEqual([]);
    const page = await openScreen([columns]);
    // The public tree publishes the layout immediately before its first child.
    expect(page.section.components.map(part => part.question_id)).toEqual(["columns", "left", "right"]);
    expect(page.section.components[0]?.dyn?.limit).toEqual(limit);
    const left = page.host("left");
    vi.advanceTimersByTime(spanMs - 1);
    expect(left.getAttribute("data-lg-motion")).toBe("pending");
    vi.advanceTimersByTime(1);
    expect(left.getAttribute("data-lg-motion")).toBe("done");
  },
);
