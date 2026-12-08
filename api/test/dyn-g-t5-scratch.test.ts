// Walk-fit T5 G11: Container "Show as: Scratch to reveal" (live returning
// visitor: "Scratch to get your gift!" card, walkfit/after-email-2 catalogue
// line 48, m390-resume/R002). The cover is a picked theme colour or the
// container's first picture; at half scratched it reveals and runs the picked
// "When revealed: open pop-up". Real server markup, real public config, the
// BUILT l3-scratch pack, the real Studio script.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACK_MAX_BYTES, LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Node = LeadgenComponentNode & { props: { dyn?: Fields } & Fields; children?: Node[] };

const text = (id: string, value: string): Node => ({ type: "TextBlock", question_id: id, props: { role: "body", text: value } });
const photo: Node = { type: "ImageBlock", question_id: "photo", props: { logoMediaId: "pictures/gift.jpg" } } as Node;
const stack = (children: Node[], dyn?: Fields): Node =>
  ({ type: "Stack", question_id: "card", children, props: { ...(dyn && { dyn }) } }) as Node;
const errors = (node: Node) => validateSectionContent({ components: [node] }).errors;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("G11 scratch option: save gate and published config", () => {
  it("publishes a picked theme colour cover, cover text and the reveal pop-up", () => {
    const node = stack([text("gift", "75% discount")], { scratch: { cover: "success", text: "Scratch to get your gift!", popup: "woohoo1" } });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ scratch: { cover: "success", text: "Scratch to get your gift!", popup: "woohoo1" } });
  });

  it("uses the first picture as the cover only when the container has a picture", () => {
    const withPicture = stack([photo, text("gift", "75%")], { scratch: { cover: "picture" } });
    expect(errors(withPicture)).toEqual([]);
    expect(toPublicComponent(withPicture).dyn).toEqual({ scratch: { cover: "picture" } });
    const without = stack([text("gift", "75%")], { scratch: { cover: "picture" } });
    expect(errors(without).map(e => e.path)).toContain("components[0].props.dyn.scratch.cover");
    expect(toPublicComponent(without).dyn).toBeUndefined();
  });

  it("refuses typed colours, typed pop-ups, long text and a second display choice", () => {
    expect(errors(stack([], { scratch: { cover: "#00ff00" } })).map(e => e.path)).toEqual(["components[0].props.dyn.scratch.cover"]);
    expect(errors(stack([], { scratch: { cover: "accent", popup: "a b" } })).map(e => e.path))
      .toEqual(["components[0].props.dyn.scratch.popup"]);
    expect(errors(stack([], { scratch: { cover: "accent", text: "x".repeat(81) } })).map(e => e.path))
      .toEqual(["components[0].props.dyn.scratch.text"]);
    expect(errors(stack([photo], { over_picture: { picture: "first" }, scratch: { cover: "accent" } })).map(e => e.path))
      .toContain("components[0].props.dyn.scratch.cover");
  });

  it("loads the scratch pack only for scratch containers; the server markup is unchanged", () => {
    const section = (components: unknown[]) => ({
      section_index: 0, section_public_id: "s", headline: "", continue_mode: "button", address_validation_enabled: false,
      section_mapping_version: 1, answer_mapping_version: "0", components,
    });
    const plain = stack([text("gift", "75%")]);
    const used = stack([text("gift", "75%")], { scratch: { cover: "accent" } });
    const config = (node: Node) => ({ sections: [section([toPublicComponent(node)])] }) as unknown as Parameters<typeof packsFor>[0];
    expect(packsFor(config(plain)).first).not.toContain("l3-scratch");
    expect(packsFor(config(used)).first).toContain("l3-scratch");
    expect(toPublicComponent(plain).dyn).toBeUndefined();
    expect(renderComponent(used, defaultFunnelDesign)).toBe(renderComponent(plain, defaultFunnelDesign));
  });
});

type Op = [string, ...unknown[]];

// Real server markup in a small DOM; the canvas records its drawing calls.
function card(node: Node, box = { width: 300, height: 400 }, reducedMotion = false) {
  const document = miniDocument(`<html><head></head><body><section>${renderComponent(node, defaultFunnelDesign)}</section></body></html>`);
  const ops: Op[] = [];
  const ctx: Fields = {};
  for (const name of ["setTransform", "fillRect", "drawImage", "fillText", "beginPath", "moveTo", "lineTo", "stroke"]) {
    ctx[name] = (...args: unknown[]) => ops.push([name, ...args.map(a => (a as MiniNode)?.tagName ?? a)]);
  }
  ctx.measureText = (value: string) => ({ width: value.length * 10 });
  const drawn = new Proxy(ctx, {
    set(target, key: string, value) { ops.push(["set:" + key, value]); target[key] = value; return true; },
  });
  function wire(el: MiniNode) {
    Object.defineProperties(el, { parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null } });
    return Object.assign(el, {
      contains(other: MiniNode | null) {
        for (let at = other; at; at = at.parentNode) if (at === el) return true;
        return false;
      },
      getBoundingClientRect: () => ({ left: 10, top: 20, right: 10 + box.width, bottom: 20 + box.height, ...box }),
      getContext: () => (el.tagName === "CANVAS" ? drawn : null),
      setPointerCapture() {},
      ...(el.tagName === "IMG" && { complete: true, naturalWidth: 600, naturalHeight: 400 }),
    });
  }
  document.root.all().forEach(wire);
  const create = document.createElement;
  document.createElement = tag => wire(create(tag));
  const colours: Record<string, string> = {
    "var(--lg-dyn-role-success,var(--lg-text))": "rgb(62, 176, 115)",
    "var(--lg-dyn-role-surface_wash,var(--lg-text))": "rgb(240, 240, 240)",
    "var(--lg-dyn-role-button_primary_text,var(--lg-text))": "rgb(255, 255, 255)",
  };
  const getComputedStyle = (el: MiniNode) => ({
    color: colours[el.style.color ?? ""] ?? "", position: "static", fontSize: "16px", fontFamily: "Inter",
    transitionDuration: "0.4s", getPropertyValue: () => "",
  });
  const openPopup = vi.fn();
  const hooks: { decorateComponent?(c: unknown, el: MiniNode): void; screenEnter?(i: number, s: object, el: MiniNode): void }[] = [];
  const sandbox = createContext({
    document, getComputedStyle, devicePixelRatio: 2, Math,
    matchMedia: (query: string) => ({ matches: reducedMotion && query === "(prefers-reduced-motion: reduce)" }),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    __LG_DYN__: { register: (_lane: string, h: (typeof hooks)[number]) => hooks.push(h), actions: { [ACTION_OPEN_POPUP]: openPopup } },
  });
  sandbox.window = sandbox;
  runInContext(LG_DYN_PACKS["l3-scratch"]!.js, sandbox);
  const section = document.querySelector("section")!;
  const host = section.querySelector('[data-question-id="card"]')!;
  for (const h of hooks) h.decorateComponent?.(toPublicComponent(node), host);
  const cover = () => host.querySelector("[data-lg-scratch-cover]");
  // A drag in page coordinates; the canvas sits at (10, 20).
  const drag = (points: [number, number][]) => {
    const canvas = cover()!;
    points.forEach(([x, y], i) => canvas.fire(i ? "pointermove" : "pointerdown", { clientX: x + 10, clientY: y + 20, pointerId: 1 } as never));
    canvas.fire("pointerup");
  };
  return { host, ops, cover, drag, openPopup, hooks, section, document };
}

// Rows across the whole card, `rows` of them from the top.
function rows(count: number, box = { width: 300, height: 400 }): [number, number][] {
  const points: [number, number][] = [];
  for (let row = 0; row < count; row++) {
    const y = 18 + row * 36;
    points.push([0, y], [box.width, y]);
  }
  return points;
}

describe("G11 scratch to reveal on the page (built l3-scratch pack)", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("fits the pack budget", () => {
    expect(LG_DYN_PACKS["l3-scratch"]!.bytes).toBeLessThanOrEqual(LG_DYN_PACK_MAX_BYTES);
  });

  it("covers the parts in the picked theme colour with the cover text", () => {
    const ui = card(stack([text("gift", "75% discount")], { scratch: { cover: "success", text: "Scratch to get your gift!" } }));
    const cover = ui.cover()!;
    expect(cover.tagName).toBe("CANVAS");
    expect(cover.getAttribute("role")).toBe("button");
    expect(cover.getAttribute("aria-label")).toBe("Scratch to get your gift!");
    expect(cover.style.cssText).toContain("position:absolute;inset:0;z-index:2");
    expect(ui.host.style.position).toBe("relative");
    expect([cover.getAttribute("width"), (cover as unknown as { width: number }).width]).toContain(600);
    expect(ui.ops).toContainEqual(["set:fillStyle", "rgb(62, 176, 115)"]);
    expect(ui.ops).toContainEqual(["fillRect", 0, 0, 300, 400]);
    expect(ui.ops).toContainEqual(["set:fillStyle", "rgb(255, 255, 255)"]);
    expect(ui.ops.filter(op => op[0] === "fillText").map(op => op[1])).toEqual(["Scratch to get your", "gift!"]);
  });

  it("stays covered below half scratched, reveals at half and then opens the picked pop-up", () => {
    const ui = card(stack([text("gift", "75% discount")], { scratch: { cover: "success", popup: "woohoo1" } }));
    ui.drag(rows(4));
    expect(ui.ops).toContainEqual(["set:globalCompositeOperation", "destination-out"]);
    expect(ui.cover()!.hasAttribute("data-lg-scratch-revealed")).toBe(false);
    ui.drag(rows(6).slice(8));
    expect(ui.cover()!.hasAttribute("data-lg-scratch-revealed")).toBe(true);
    expect(ui.cover()!.style.opacity).toBe("0");
    expect(ui.cover()!.style.pointerEvents).toBe("none");
    // The pop-up opens once the fade has finished.
    expect(ui.openPopup).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(ui.openPopup).toHaveBeenCalledTimes(1);
    expect(ui.openPopup).toHaveBeenCalledWith({ section: "woohoo1", via: "scratch", stack: true });
    ui.drag(rows(11));
    vi.advanceTimersByTime(1000);
    expect(ui.openPopup).toHaveBeenCalledTimes(1);
  });

  it("reveals from the keyboard and opens nothing when no pop-up is picked", () => {
    const ui = card(stack([text("gift", "75%")], { scratch: { cover: "success" } }));
    expect(ui.cover()!.getAttribute("aria-label")).toBe("Scratch to reveal");
    ui.cover()!.fire("keydown", { key: "Enter" });
    expect(ui.cover()!.hasAttribute("data-lg-scratch-revealed")).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(ui.openPopup).not.toHaveBeenCalled();
  });

  it("draws the container's first picture as the cover and takes it out of the parts", () => {
    const ui = card(stack([photo, text("gift", "75%")], { scratch: { cover: "picture" } }));
    const picture = ui.host.querySelector('[data-question-id="photo"]')!;
    expect(picture.hidden).toBe(true);
    expect((picture.querySelector("img") as unknown as { loading: string }).loading).toBe("eager");
    // 600x400 picture filling 300x400: scale 1, centred.
    expect(ui.ops).toContainEqual(["drawImage", "IMG", -150, 0, 600, 400]);
    expect(ui.ops).toContainEqual(["set:fillStyle", "rgb(240, 240, 240)"]);
  });

  it("paints a cover that was hidden at boot when its screen or pop-up shows", () => {
    const box = { width: 0, height: 0 };
    const ui = card(stack([text("gift", "75%")], { scratch: { cover: "success" } }), box);
    expect(ui.ops.filter(op => op[0] === "fillRect")).toEqual([]);
    Object.assign(box, { width: 200, height: 100 });
    for (const h of ui.hooks) h.screenEnter?.(0, {}, ui.section);
    expect(ui.ops).toContainEqual(["fillRect", 0, 0, 200, 100]);
  });

  it("leaves a container without the setting untouched", () => {
    const ui = card(stack([text("gift", "75%")]));
    expect(ui.cover()).toBeNull();
    expect(ui.host.style.position).toBeUndefined();
  });
});

describe("G11 Studio: Show as Scratch to reveal", () => {
  function studio(screens: unknown[] = []) {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(/^[\x00-\x7f]*$/.test(group.script) && /^[\x00-\x7f]*$/.test(group.html())).toBe(true);
    const document = miniDocument(`<section data-lg-quote-id="q1">${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void } | undefined;
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ screens }) }));
    runInNewContext(group.script, {
      document, fetch, window: { __LG_STUDIO_DYN__: { group(_k: string, h: typeof handlers) { handlers = h; } } },
    });
    const pick = (mode: string) => {
      for (const radio of root.querySelectorAll('input[type="radio"]')) radio.checked = radio.getAttribute("value") === mode;
    };
    return { root, handlers: handlers!, fetch, pick };
  }

  it("picks the cover, the cover text and the pop-up opened when revealed", async () => {
    const ui = studio([{ id: "woohoo1", name: "Woo hoo", popup: true }, { id: "screen2", name: "Paywall", popup: false }]);
    const node = stack([photo, text("gift", "75%")]);
    ui.handlers.populate(node, ui.root);
    expect(ui.root.querySelector('input[value="scratch"]')!.parentNode!.textContent).toContain("Scratch to reveal");
    expect(ui.root.querySelector("[data-scratch-settings]")!.hidden).toBe(true);
    ui.pick("scratch");
    ui.handlers.collect(node, ui.root);
    expect(node.props.dyn).toEqual({ scratch: { cover: "brand_primary" } });
    expect(ui.root.querySelector("[data-scratch-settings]")!.hidden).toBe(false);
    expect(ui.fetch).toHaveBeenCalledWith("/api/admin/leadgen/dyn/screens?quote_id=q1");
    await vi.waitFor(() => expect(ui.root.querySelectorAll("#lg-l3-scratch_popup option").length).toBe(2));
    const popup = ui.root.querySelector("#lg-l3-scratch_popup")!;
    expect(popup.querySelectorAll("option").map(o => o.textContent)).toEqual(["Nothing more", "Open pop-up: Woo hoo"]);
    const cover = ui.root.querySelector("#lg-l3-scratch_cover")!;
    const covers = cover.querySelectorAll("option").map(o => o.getAttribute("value"));
    expect(covers[0]).toBe("picture");
    expect(covers).toContain("success");
    cover.value = "picture";
    ui.root.querySelector("#lg-l3-scratch_text")!.value = "Scratch to get your gift!";
    popup.value = "woohoo1";
    ui.handlers.collect(node, ui.root);
    expect(node.props.dyn).toEqual({ scratch: { cover: "picture", text: "Scratch to get your gift!", popup: "woohoo1" } });
    expect(errors(node)).toEqual([]);
    ui.handlers.populate(node, ui.root);
    expect(ui.root.querySelector('input[value="scratch"]')!.checked).toBe(true);
    expect(cover.value).toBe("picture");
    expect(popup.value).toBe("woohoo1");
    ui.pick("list");
    ui.handlers.collect(node, ui.root);
    expect(node.props.dyn).toEqual({});
  });
});

// Walk-fit T5 follow-up: the live card's animated hand and confetti.
describe("T5 hand hint and confetti (built l3-scratch pack)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  const css = (ui: ReturnType<typeof card>) => ui.document.querySelectorAll("style").map(style => style.textContent).join("");

  it("publishes both settings only when picked", () => {
    const node = stack([text("gift", "75%")], { scratch: { cover: "success", hint: true, confetti: true } });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ scratch: { cover: "success", hint: true, confetti: true } });
    const off = stack([text("gift", "75%")], { scratch: { cover: "success", hint: false, confetti: false } });
    expect(toPublicComponent(off).dyn).toEqual({ scratch: { cover: "success" } });
    expect(errors(stack([], { scratch: { cover: "success", hint: "yes" } })).map(e => e.path))
      .toEqual(["components[0].props.dyn.scratch.hint"]);
  });

  it("moves a theme-coloured hand over the cover until the first touch", () => {
    const ui = card(stack([text("gift", "75%")], { scratch: { cover: "success", hint: true } }));
    const hint = ui.host.querySelector("[data-lg-scratch-hint]")!;
    expect(hint.getAttribute("aria-hidden")).toBe("true");
    expect(hint.querySelector("svg path")).not.toBeNull();
    expect(css(ui)).toContain("color:var(--lg-dyn-role-button_primary_text)");
    expect(css(ui)).toContain("animation:lg-scratch-hint 1.6s ease-in-out infinite");
    expect(css(ui)).toContain("@media (prefers-reduced-motion: reduce){[data-lg-scratch-hint]{animation:none}}");
    ui.drag([[10, 10]]);
    expect(ui.host.querySelector("[data-lg-scratch-hint]")).toBeNull();
  });

  it("bursts theme-coloured confetti on reveal and clears it", () => {
    const ui = card(stack([text("gift", "75%")], { scratch: { cover: "success", confetti: true } }));
    expect(ui.document.querySelector("[data-lg-confetti]")).toBeNull();
    ui.cover()!.fire("keydown", { key: "Enter" });
    const layer = ui.document.body!.querySelector("[data-lg-confetti]")!;
    const bits = layer.querySelectorAll("i");
    expect(bits).toHaveLength(24);
    expect(new Set(bits.map(bit => /background:(var\([^)]*\))/.exec((bit.style as unknown as { cssText: string }).cssText)![1])))
      .toEqual(new Set(["brand_primary", "accent", "success", "brand_secondary"].map(role => `var(--lg-dyn-role-${role})`)));
    expect(css(ui)).toContain("animation:lg-scratch-bit 1.2s");
    vi.advanceTimersByTime(1400);
    expect(ui.document.querySelector("[data-lg-confetti]")).toBeNull();
  });

  it("shows no confetti with reduced motion and no hint or confetti when off", () => {
    const reduced = card(stack([text("gift", "75%")], { scratch: { cover: "success", confetti: true } }), undefined, true);
    reduced.cover()!.fire("keydown", { key: "Enter" });
    expect(reduced.document.querySelector("[data-lg-confetti]")).toBeNull();
    const off = card(stack([text("gift", "75%")], { scratch: { cover: "success" } }));
    off.cover()!.fire("keydown", { key: "Enter" });
    for (const selector of ["[data-lg-confetti]", "[data-lg-scratch-hint]", "style"]) expect(off.document.querySelector(selector)).toBeNull();
  });

  it("Studio ticks pick the hand hint and confetti", () => {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
    const document = miniDocument(`<section>${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void } | undefined;
    runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_k: string, h: typeof handlers) { handlers = h; } } } });
    const node = stack([text("gift", "75%")], { scratch: { cover: "success" } });
    handlers!.populate(node, root);
    expect(root.querySelector("#lg-l3-scratch_hint")!.parentNode!.textContent).toContain("Show a hand hint until the first touch");
    expect(root.querySelector("#lg-l3-scratch_confetti")!.parentNode!.textContent).toContain("Celebrate on reveal: confetti");
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({ scratch: { cover: "success" } });
    root.querySelector("#lg-l3-scratch_hint")!.checked = true;
    root.querySelector("#lg-l3-scratch_confetti")!.checked = true;
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({ scratch: { cover: "success", hint: true, confetti: true } });
    handlers!.populate(node, root);
    expect(root.querySelector("#lg-l3-scratch_hint")!.checked).toBe(true);
  });
});
