// L6a-37 (gap L1-G4-17): a Timer part itself stores today's stick-to-screen setting
// (`props.dyn.stick.to`). Catalogue part-timer › Style › "Position": In place = absent,
// Stuck to the top = { to: "top" }, Stuck to the bottom = { to: "bottom" }.
// The Timer type is lane 7b's (L7b-16, P/dynamic/timer/index.ts). The stand-in below only
// registers when that type is absent; since L7b-16 (81586bd6) merged, the real Timer validator
// runs and refuses a Timer with no picked timer_id (dynamic/timer/model.ts:20-23), so the
// sample stores one. The stick group, the save gate, the projection and the stick client are the real ones.
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents, toPublicComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import {
  __resetDynamicRegistryForTests, dynComponents, dynOptionGroups, registerDynComponent,
} from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
type Fields = Record<string, unknown>;
const timer = (stick?: Fields): LeadgenComponentNode =>
  ({ type: "Timer", question_id: "clock", props: { timer_id: "t1", ...(stick && { dyn: { stick } }) } }) as unknown as LeadgenComponentNode;

function registerTimer() {
  if (dynComponents().some(def => def.type === "Timer")) return;
  registerDynComponent({
    lane: "timer", type: "Timer", catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
    packs: ["timer"], validate: () => [], project: () => ({ props: {} }),
  });
}

// Not a dyn-*.test.ts file: switch the dynamic lanes on (test/setup-dyn-lanes.ts).
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  registerTimer();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.useRealTimers();
});

describe("Timer stuck to the top or bottom: save gate and projection", () => {
  it("accepts and publishes Stuck to the top and Stuck to the bottom on a Timer", () => {
    for (const to of ["top", "bottom"]) {
      const node = timer({ to });
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      expect(toPublicComponent(node).dyn).toEqual({ stick: { to } });
    }
    expect(validateSectionContent({ components: [timer()] }).errors).toEqual([]);
    expect(toPublicComponent(timer()).dyn).toBeUndefined();
    expect(validateSectionContent({ components: [timer({ to: "middle" })] }).errors.map(e => e.path))
      .toEqual(["components[0].props.dyn.stick.to"]);
  });

  // local-only proof: production-copy data is not committed
  it.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("validates and projects every live-copy section exactly as before the widening", () => {
    const rows: { id: number; content_json: string | null }[] = JSON.parse(readFileSync(copy, "utf8"));
    expect(rows).toHaveLength(64);
    const stick = dynOptionGroups().find(group => group.key === "stick")!;
    expect(stick.forTypes).toContain("Timer");
    const run = () => rows.map(row => {
      const content = JSON.parse(row.content_json ?? '{"components":[]}');
      return { errors: validateSectionContent(content).errors, projected: projectSectionComponents(content.components ?? []) };
    });
    const after = run();
    const widened = stick.forTypes;
    (stick as { forTypes: readonly string[] }).forTypes = (widened as readonly string[]).filter(type => type !== "Timer");
    const before = run();
    (stick as { forTypes: readonly string[] | "*" }).forTypes = widened;
    expect(after).toEqual(before);
  });
});

const { stickHooks } = await vi.importActual<{
  stickHooks: {
    decorateComponent(component: object, el: MiniNode): void;
    screenEnter(index: number, section: object, root: MiniNode): void;
    screenLeave(index: number, section: object): void;
  };
}>("../src/public/leadgen/dynamic/l3/client/stick");

function page(to: string) {
  const doc = miniDocument(`<html><head></head><body><section data-lg-section>
    <p data-component-type="TextBlock" data-question-id="intro">Your plan</p>
    <div class="lg-el"><div data-component-type="Timer" data-question-id="clock" data-lg-dyn="Timer">09:59</div></div>
  </section></body></html>`);
  const section = doc.querySelector("[data-lg-section]")!;
  const host = section.querySelector('[data-question-id="clock"]')!;
  const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
  const styleKey = (key: string) => key.startsWith("--") ? key : key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  function element(el: MiniNode) {
    Object.defineProperties(el, { parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null } });
    Object.assign(el, {
      dataset: new Proxy({}, {
        get: (_, key: string) => el.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value: string) => { el.setAttribute(attr(key), value); return true; },
      }),
      toggleAttribute(key: string, force: boolean) {
        if (force) el.setAttribute(key, "");
        else el.removeAttribute(key);
        return force;
      },
    });
    Object.assign(el.style, {
      getPropertyPriority: () => "",
      setProperty(key: string, value: string) { el.style[styleKey(key)] = value; },
      removeProperty(key: string) { delete el.style[styleKey(key)]; },
    });
    el.getBoundingClientRect = () => ({ top: 0, left: 16, right: 359, bottom: 40, width: 343, height: 40 });
    return el;
  }
  doc.root.all().forEach(element);
  const create = doc.createElement;
  doc.createElement = tag => element(create(tag));
  const screen = Object.assign(new EventTarget(), { innerWidth: 375, innerHeight: 812, scrollY: 0 });
  vi.stubGlobal("window", screen);
  vi.stubGlobal("document", doc);
  // The Timer's wrapper clips (as a fold-out or slide would), so a top Timer is fixed, not natively sticky.
  const computed = (el: MiniNode) => ({
    overflow: el === host.parentNode ? "hidden" : "visible", overflowX: "visible", overflowY: "visible",
    backgroundColor: "rgba(0, 0, 0, 0)", backgroundImage: "none", paddingTop: "0px", paddingBottom: "0px", transform: "none",
  });
  vi.stubGlobal("getComputedStyle", computed);
  Object.assign(screen, { getComputedStyle: computed, matchMedia: () => ({ matches: false }) });
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  const component = toPublicComponent(timer({ to }));
  const config = { section_index: 0, section_public_id: "offer", components: [component] };
  stickHooks.decorateComponent(component, host);
  stickHooks.screenEnter(0, config, section);
  vi.runAllTimers();
  return {
    host, section,
    leave: () => stickHooks.screenLeave(0, config),
  };
}

describe("Timer stuck to the screen (real l3 stick client)", () => {
  it("pins the Timer host to the top", () => {
    const ui = page("top");
    expect(ui.host.getAttribute("data-lg-stick")).toBe("top");
    expect(ui.host.getAttribute("data-lg-stick-active")).toBe("top");
    expect(ui.host.getAttribute("data-lg-stick-fixed")).toBe("top");
    expect(ui.section.style.paddingTop).toBe("40px");
    ui.leave();
    expect(ui.host.hasAttribute("data-lg-stick-active")).toBe(false);
  });

  it("pins the Timer host to the bottom", () => {
    const ui = page("bottom");
    expect(ui.host.getAttribute("data-lg-stick")).toBe("bottom");
    expect(ui.host.getAttribute("data-lg-stick-fixed")).toBe("bottom");
    expect(ui.section.style.paddingBottom).toBe("40px");
    ui.leave();
    expect(ui.host.hasAttribute("data-lg-stick-fixed")).toBe(false);
  });
});
