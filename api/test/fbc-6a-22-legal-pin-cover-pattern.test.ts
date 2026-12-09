import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Decorate = (component: PublicSectionComponent, host: MiniNode) => void;
const { stickHooks } = await vi.importActual<{
  stickHooks: {
    decorateComponent: Decorate;
    screenEnter(index: number, section: object, root: MiniNode): void;
    screenLeave(index: number): void;
  };
}>("../src/public/leadgen/dynamic/l3/client/stick");
const { scratchHooks } = await vi.importActual<{ scratchHooks: { decorateComponent: Decorate } }>(
  "../src/public/leadgen/dynamic/l3/client/scratch",
);

beforeEach(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(__resetDynamicRegistryForTests);

const errors = (node: LeadgenComponentNode) => validateSectionContent({ components: [node] }).errors;
const render = (node: LeadgenComponentNode) => renderComponent(node, getFunnelDesign());

function legal(to?: string): LeadgenComponentNode {
  return {
    type: "LegalNote", question_id: "terms",
    props: { html: "Terms apply.", ...(to !== undefined && { dyn: { stick: { to } } }) },
  };
}

describe("Legal line position", () => {
  it("loads the existing stick pack only for a pinned line and keeps its server markup", () => {
    const after = legal();
    const bottom = legal("bottom");
    const config = (node: LeadgenComponentNode) => ({
      sections: [{ components: [toPublicComponent(node)] }],
    }) as LeadgenPublicConfig;
    expect(errors(after)).toEqual([]);
    expect(toPublicComponent(after).dyn).toBeUndefined();
    expect(usesDynamic(config(after))).toBe(false);
    expect(packsFor(config(after)).first).toEqual([]);
    expect(errors(bottom)).toEqual([]);
    expect(toPublicComponent(bottom).dyn).toEqual({ stick: { to: "bottom" } });
    expect(usesDynamic(config(bottom))).toBe(true);
    const stack: LeadgenComponentNode = { type: "Stack", question_id: "group", props: { dyn: { stick: { to: "bottom" } } } };
    expect(packsFor(config(bottom))).toEqual(packsFor(config(stack)));
    expect(packsFor(config(bottom)).first).toContain("l3-stick");
    expect(render(bottom)).toBe(render(after));
  });

  it.each(["top", "bottom_after_first"])("refuses %s on a Legal line and omits it from projection", to => {
    const node = legal(to);
    expect(errors(node)).toEqual([expect.objectContaining({
      path: "components[0].props.dyn.stick.to", message: expect.stringMatching(/bottom of the screen/i),
    })]);
    expect(toPublicComponent(node).dyn).toBeUndefined();
  });

  it.each(["top", "bottom", "bottom_after_first"])("keeps the existing Stack position %s", to => {
    const node: LeadgenComponentNode = { type: "Stack", question_id: "group", props: { dyn: { stick: { to } } } };
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ stick: { to } });
  });

  it("pins the rendered LegalNote, reserves its measured height and restores the section on leave", () => {
    const node = legal("bottom");
    const component = toPublicComponent(node);
    const doc = miniDocument(`<html><head></head><body><section>${render(node)}</section></body></html>`);
    const section = doc.querySelector("section")!;
    const note = section.querySelector(`[data-question-id="${component.question_id}"]`)!;
    expect(note.getAttribute("data-component-type")).toBe("LegalNote");
    expect(note.classList.contains("lg-legal")).toBe(true);
    Object.assign(note, { dataset: {
      get lgStick() { return note.getAttribute("data-lg-stick") ?? ""; },
      set lgStick(edge: string) { note.setAttribute("data-lg-stick", edge); },
    } });
    const styleKey = (key: string) => key.startsWith("--") ? key : key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    for (const el of [section, note]) {
      Object.defineProperty(el, "parentElement", { get: () => el.parentNode });
      Object.assign(el.style, {
        getPropertyPriority: () => "",
        setProperty(key: string, value: string) { el.style[styleKey(key)] = value; },
        removeProperty(key: string) { delete el.style[styleKey(key)]; },
      });
    }
    section.style.paddingBottom = "8px";
    let height = 32;
    note.getBoundingClientRect = () => ({ top: 0, left: 0, right: 390, bottom: height, width: 390, height });
    vi.stubGlobal("document", doc);
    const screen = new EventTarget();
    vi.stubGlobal("window", screen);
    vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
      backgroundColor: "transparent", backgroundImage: "none", bottom: "6px",
      paddingTop: "0px", paddingBottom: "0px", ...el.style,
    }));
    class Observer { observe() {} disconnect() {} }
    vi.stubGlobal("ResizeObserver", Observer);
    vi.stubGlobal("MutationObserver", Observer);
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 0));
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);
    stickHooks.decorateComponent(component, note);
    try {
      stickHooks.screenEnter(0, { components: [component] }, section);
      expect(note.getAttribute("data-lg-stick-fixed")).toBe("bottom");
      expect(note.hasAttribute("data-lg-stick-surface")).toBe(true);
      expect(section.style.paddingBottom).toBe("46px"); // section + line + bottom inset
      height = 56;
      screen.dispatchEvent(new Event("resize"));
      expect(section.style.paddingBottom).toBe("70px");
    } finally {
      stickHooks.screenLeave(0);
    }
    expect(section.style.paddingBottom).toBe("8px");
    expect(note.hasAttribute("data-lg-stick-fixed")).toBe(false);
  });
});

function card(pattern?: unknown, cover = "success"): LeadgenComponentNode {
  return {
    type: "Stack", question_id: "gift",
    props: { dyn: { scratch: { cover, text: "Reveal", ...(pattern !== undefined && { cover_pattern: pattern }) } } },
    children: cover === "picture"
      ? [{ type: "ImageBlock", question_id: "photo", props: { logoMediaId: "pictures/gift.jpg" } }]
      : [],
  };
}

type Call = [string, ...unknown[]];
const colours: Record<string, string> = {
  success: "#286456", accent: "#418351", surface_wash: "#e9f5ee", button_primary_text: "#ffffff",
  page_background: "#f3f5f3", text_primary: "#152016",
};

function paint(node: LeadgenComponentNode, paletteInks: Record<string, string> = {}) {
  const doc = miniDocument(render(node));
  const component = toPublicComponent(node);
  const host = doc.querySelector(`[data-question-id="${component.question_id}"]`)!;
  host.getBoundingClientRect = () => ({ top: 0, left: 0, width: 120, height: 72, right: 120, bottom: 72 });
  for (const el of host.all()) Object.defineProperty(el, "parentElement", { get: () => el.parentNode });
  const image = host.querySelector("img");
  if (image) Object.assign(image, { complete: true, naturalWidth: 120, naturalHeight: 72 });

  const calls: Call[] = [];
  const methods: Record<string, unknown> = {};
  for (const name of ["setTransform", "fillRect", "drawImage", "fillText", "save", "restore", "beginPath",
    "moveTo", "lineTo", "quadraticCurveTo", "closePath", "fill", "stroke"]) {
    methods[name] = (...args: unknown[]) => calls.push([name, ...args]);
  }
  const context = new Proxy(methods, {
    set(target, key: string, value) { calls.push([key, value]); target[key] = value; return true; },
  });
  const create = doc.createElement;
  doc.createElement = tag => {
    const el = create(tag);
    if (tag === "canvas") Object.assign(el, { getContext: () => context, getBoundingClientRect: host.getBoundingClientRect });
    return el;
  };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", { devicePixelRatio: 2 });
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
    position: "static", fontSize: "16px", fontFamily: "Inter",
    color: colours[/--lg-dyn-role-(\w+)/.exec(el.style.color ?? "")?.[1] ?? ""],
    getPropertyValue: (key: string) => paletteInks[key] ?? colours[key.replace("--lg-dyn-role-", "")] ?? "",
  }));
  scratchHooks.decorateComponent(component, host);
  return { calls, canvas: host.querySelector("canvas")! };
}

describe("Scratch cover pattern", () => {
  it.each([undefined, "plain", "stripes", "sparkles"])("accepts %s and publishes only non-default patterns", pattern => {
    const node = card(pattern);
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn?.scratch).toEqual({
      cover: "success", text: "Reveal", ...(pattern && pattern !== "plain" && { cover_pattern: pattern }),
    });
  });

  it("rejects an unknown pattern with the choices and preserves the valid cover during projection", () => {
    const node = card("dots");
    expect(errors(node)).toEqual([expect.objectContaining({
      path: "components[0].props.dyn.scratch.cover_pattern", message: expect.stringMatching(/stripes.*plain.*sparkles/i),
    })]);
    expect(toPublicComponent(node).dyn?.scratch).toEqual({ cover: "success", text: "Reveal" });
  });

  it.each([undefined, "plain"])("keeps the original canvas calls for %s", pattern => {
    expect(paint(card(pattern)).calls).toEqual([
      ["setTransform", 2, 0, 0, 2, 0, 0], ["globalCompositeOperation", "source-over"],
      ["fillStyle", colours.success], ["fillRect", 0, 0, 120, 72],
      ["font", "700 20px Inter"], ["fillStyle", colours.button_primary_text],
      ["textAlign", "center"], ["textBaseline", "middle"], ["fillText", "Reveal", 60, 36],
    ]);
  });

  it.each([["stripes", "stroke"], ["sparkles", "fill"]] as const)(
    "paints still %s between the fill and text, then erases on the same canvas", (pattern, mark) => {
      const { calls, canvas } = paint(card(pattern));
      const start = calls.findIndex(([name]) => name === "fillRect");
      const end = calls.findIndex(([name]) => name === "font");
      const marks = calls.slice(start + 1, end);
      expect(marks.filter(([name]) => name === "moveTo").length).toBeGreaterThan(1);
      expect(marks).toContainEqual([mark]);
      const ink = pattern === "stripes" ? "strokeStyle" : "fillStyle";
      const shade = marks.find(([name]) => name === ink)?.[1];
      expect(shade).toEqual(expect.stringContaining(colours.success!));
      expect(shade).toEqual(expect.stringContaining(colours.page_background!));
      const firstPaint = calls.slice();
      canvas.fire("pointerdown", { clientX: 30, clientY: 20 } as never);
      expect(calls.slice(end)).toContainEqual(["globalCompositeOperation", "destination-out"]);
      expect(calls.at(-1)).toEqual(["stroke"]);
      expect(paint(card(pattern)).calls).toEqual(firstPaint);
      expect(paint(card(pattern, "accent")).calls).toContainEqual([ink, expect.stringContaining(colours.accent!)]);
    },
  );

  it("paints the pattern over a loaded cover picture and under its label", () => {
    const calls = paint(card("sparkles", "picture"), { "--lg-dyn-ink-on-surface_wash": colours.text_primary! }).calls;
    const names = calls.map(([name]) => name);
    expect(names.indexOf("drawImage")).toBeGreaterThan(names.indexOf("fillRect"));
    expect(names.indexOf("fill")).toBeGreaterThan(names.indexOf("drawImage"));
    expect(names.indexOf("fillText")).toBeGreaterThan(names.indexOf("fill"));
    const overlay = calls.slice(names.indexOf("drawImage") + 1, names.indexOf("fill"));
    expect(overlay).toContainEqual(["fillStyle", expect.stringContaining(colours.surface_wash!)]);
    expect(overlay).toContainEqual(["fillStyle", expect.stringContaining(colours.text_primary!)]);
  });
});
