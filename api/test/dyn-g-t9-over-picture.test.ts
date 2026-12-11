// Walk-fit T9 (hand build of screen 41). The live caption sits near the
// BOTTOM of the picture as a white rounded pill (CoachingUpsellStep.tsx:477-487,
// styles :669-691: absolute, bottom 14%, centred, #fff, radius 14, padding
// 12px 16px, shadow) with one phrase in red (heroOverlayHighlight #e11d48).
// Generic pieces: Over picture "Place on the picture" (Top / Middle / Bottom)
// and "Content backing" (None / Theme card); the red phrase is a Highlight
// colour role. Real server markup, real public config, the BUILT l3-picture
// pack, the real Studio script.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACK_MAX_BYTES, LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Node = LeadgenComponentNode & { props: { dyn?: Fields } & Fields; children?: Node[] };

const caption = (): Node => ({
  type: "TextBlock", question_id: "caption",
  props: { role: "body", text: "Karen, -15lbs (~7kg) in 1 month*", dyn: { highlight: { words: ["-15lbs (~7kg)"], colours: { "-15lbs (~7kg)": "error" } } } },
} as Node);
const photo: Node = { type: "ImageBlock", question_id: "photo", props: { logoMediaId: "pictures/karen.jpg" } } as Node;
const hero = (over: Fields): Node =>
  ({ type: "Stack", question_id: "hero", children: [photo, caption()], props: { dyn: { over_picture: over } } }) as Node;
const errors = (node: Node) => validateSectionContent({ components: [node] }).errors;

const GRADIENT = "grid-area:1/1;position:relative;gap:inherit;background:linear-gradient(180deg,var(--lg-dyn-role-text_primary,var(--lg-text)),transparent 35%,transparent 65%,var(--lg-dyn-role-text_primary,var(--lg-text)))";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
});

describe("T9 Over picture place and backing: save gate and published config", () => {
  it("publishes a picked place and the theme card backing", () => {
    const node = hero({ picture: "first", place: "bottom", backing: "card" });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ over_picture: { picture: "first", place: "bottom", backing: "card" } });
    expect(toPublicComponent(hero({ picture: "first", place: "middle" })).dyn)
      .toEqual({ over_picture: { picture: "first", place: "middle" } });
  });

  it("publishes today's config for the defaults (Top, no backing)", () => {
    const node = hero({ picture: "first", place: "top", backing: "none" });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ over_picture: { picture: "first" } });
  });

  it("refuses typed places and typed backings", () => {
    expect(errors(hero({ picture: "first", place: "14%" })).map(e => e.path))
      .toEqual(["components[0].props.dyn.over_picture.place"]);
    expect(errors(hero({ picture: "first", backing: "#fff" })).map(e => e.path))
      .toEqual(["components[0].props.dyn.over_picture.backing"]);
    expect(toPublicComponent(hero({ picture: "first", place: "14%", backing: "#fff" })).dyn)
      .toEqual({ over_picture: { picture: "first" } });
  });

  it("leaves the server markup unchanged", () => {
    expect(renderComponent(hero({ picture: "first", place: "bottom", backing: "card" }), defaultFunnelDesign))
      .toBe(renderComponent(hero({ picture: "first" }), defaultFunnelDesign));
  });
});

// Real server markup in a small DOM; the built pack decorates it.
function page(node: Node) {
  const document = miniDocument(`<html><head></head><body><section>${renderComponent(node, defaultFunnelDesign)}</section></body></html>`);
  function wire(el: MiniNode) {
    Object.defineProperty(el, "parentElement", { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null });
    return el;
  }
  document.root.all().forEach(wire);
  const create = document.createElement;
  document.createElement = tag => wire(create(tag));
  const hooks: { decorateComponent?(c: unknown, el: MiniNode): void }[] = [];
  const sandbox = createContext({ document, __LG_DYN__: { register: (_lane: string, h: (typeof hooks)[number]) => hooks.push(h) } });
  sandbox.window = sandbox;
  runInContext(LG_DYN_PACKS["l3-picture"]!.js, sandbox);
  const host = document.querySelector('[data-question-id="hero"]')!;
  const decorate = () => { for (const h of hooks) h.decorateComponent?.(toPublicComponent(node), host); };
  decorate();
  decorate();
  const content = host.querySelector("[data-lg-picture-content]")!;
  return { host, content, card: content.querySelector("[data-lg-picture-card]"), place: content.querySelector("[data-lg-picture-place]") };
}

describe("T9 Over picture on the page (built l3-picture pack)", () => {
  it("fits the pack budget", () => {
    expect(LG_DYN_PACKS["l3-picture"]!.bytes).toBeLessThanOrEqual(LG_DYN_PACK_MAX_BYTES);
  });

  it("keeps today's layout when nothing new is picked", () => {
    const ui = page(hero({ picture: "first" }));
    expect(ui.host.querySelectorAll("[data-lg-picture-content]")).toHaveLength(1);
    expect(ui.content.style.cssText).toBe(GRADIENT);
    expect(ui.content.className).toBe("lg-stack");
    expect(ui.place).toBeNull();
    expect(ui.card).toBeNull();
  });

  it("puts the caption at the bottom in a theme card that hugs it (live screen 41)", () => {
    const ui = page(hero({ picture: "first", place: "bottom", backing: "card" }));
    expect(ui.host.querySelectorAll("[data-lg-picture-content]")).toHaveLength(1);
    // The card replaces the dark gradient.
    expect(ui.content.style.cssText).not.toContain("linear-gradient");
    expect(ui.content.style.cssText).toContain("display:grid");
    const card = ui.card!;
    expect(card).not.toBeNull();
    expect(card.style.cssText).toContain("align-self:end");
    expect(card.style.cssText).toContain("justify-self:center");
    expect(card.style.cssText).toContain("background:var(--lg-dyn-role-card_background,var(--lg-card,#fff))");
    expect(card.style.cssText).toContain("border-radius:var(--lg-radius-lg,14px)");
    expect(card.style.cssText).toContain("box-shadow:var(--lg-shadow-sm,none)");
    expect(card.className).toBe("lg-stack");
    expect(card.querySelectorAll("[data-question-id]").map(el => el.getAttribute("data-question-id"))).toEqual(["caption"]);
    // The red phrase is the server-drawn highlight in the theme's error colour.
    expect(card.querySelector("strong.lg-text-hl")!.textContent).toBe("-15lbs (~7kg)");
    expect(ui.host.querySelector('[data-question-id="photo"]')!.closest("[data-lg-picture-background]")).toBeTruthy();
  });

  it("centres the content over the picture and keeps the gradient without a backing", () => {
    const ui = page(hero({ picture: "first", place: "middle" }));
    expect(ui.content.style.cssText).toContain("linear-gradient(180deg,var(--lg-dyn-role-text_primary");
    expect(ui.card).toBeNull();
    expect(ui.place!.style.cssText).toContain("align-self:center");
    expect(ui.place!.className).toBe("lg-stack");
    expect(ui.place!.querySelectorAll("[data-question-id]").map(el => el.getAttribute("data-question-id"))).toEqual(["caption"]);
  });

  it("keeps the theme card at the top when only the backing is picked", () => {
    const ui = page(hero({ picture: "first", backing: "card" }));
    expect(ui.card!.style.cssText).toContain("align-self:start");
  });
});

describe("T9 highlight colour role (screen 41 red phrase)", () => {
  it("draws a highlighted phrase in the picked theme role", () => {
    const html = renderComponent(caption(), defaultFunnelDesign);
    const accent = renderComponent({ ...caption(), props: { ...caption().props, dyn: { highlight: { words: ["-15lbs (~7kg)"] } } } } as Node, defaultFunnelDesign);
    expect(html).toContain(`<strong class="lg-text-hl" style="color:${defaultFunnelDesign.color.error}`);
    expect(accent).toContain(`<strong class="lg-text-hl" style="color:${defaultFunnelDesign.color.accent}`);
    // Screens 09/31: bold words in navy = the theme's main text colour role.
    const navy = renderComponent({ ...caption(), props: { ...caption().props, dyn: { highlight: { words: ["-15lbs (~7kg)"], colours: { "-15lbs (~7kg)": "text_primary" } } } } } as Node, defaultFunnelDesign);
    expect(navy).toContain(`<strong class="lg-text-hl" style="color:${defaultFunnelDesign.page.textColor}`);
    expect(navy).not.toContain(`style="color:${defaultFunnelDesign.color.accent}`);
    expect(errors({ ...caption(), props: { ...caption().props, dyn: { highlight: { words: ["-15lbs (~7kg)"], colours: { "-15lbs (~7kg)": "text_primary" } } } } } as Node)).toEqual([]);
  });
});

describe("T9 Studio: Over picture place and backing", () => {
  function studio() {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(/^[\x00-\x7f]*$/.test(group.script) && /^[\x00-\x7f]*$/.test(group.html())).toBe(true);
    const document = miniDocument(`<section data-lg-quote-id="q1">${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void } | undefined;
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ screens: [] }) }));
    runInNewContext(group.script, {
      document, fetch, window: { __LG_STUDIO_DYN__: { group(_k: string, h: typeof handlers) { handlers = h; } } },
    });
    const pick = (mode: string) => {
      for (const radio of root.querySelectorAll('input[type="radio"]')) radio.checked = radio.getAttribute("value") === mode;
    };
    return { root, handlers: handlers!, pick };
  }

  it("picks the place and the backing, saves only what differs from today, and restores them", () => {
    const ui = studio();
    const node = { type: "Stack", question_id: "hero", children: [photo, caption()], props: {} } as Node;
    ui.handlers.populate(node, ui.root);
    const settings = ui.root.querySelector("[data-picture-settings]")!;
    expect(settings.hidden).toBe(true);
    const place = ui.root.querySelector("#lg-l3-picture_place")!;
    const backing = ui.root.querySelector("#lg-l3-picture_backing")!;
    expect(ui.root.querySelector('label[for="lg-l3-picture_place"]')!.textContent).toBe("Place on the picture");
    expect(ui.root.querySelector('label[for="lg-l3-picture_backing"]')!.textContent).toBe("Content backing");
    expect(place.querySelectorAll("option").map(o => [o.getAttribute("value"), o.textContent]))
      .toEqual([["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]]);
    expect(backing.querySelectorAll("option").map(o => [o.getAttribute("value"), o.textContent]))
      .toEqual([["none", "None"], ["card", "Theme card"]]);
    ui.pick("over_picture");
    ui.handlers.collect(node, ui.root);
    expect(node.props.dyn).toEqual({ over_picture: { picture: "first" } });
    expect(settings.hidden).toBe(false);
    place.value = "bottom";
    backing.value = "card";
    ui.handlers.collect(node, ui.root);
    expect(node.props.dyn).toEqual({ over_picture: { picture: "first", place: "bottom", backing: "card" } });
    expect(errors(node)).toEqual([]);
    place.value = "top";
    backing.value = "none";
    ui.handlers.populate(node, ui.root);
    expect(place.value).toBe("bottom");
    expect(backing.value).toBe("card");
    ui.pick("list");
    ui.handlers.collect(node, ui.root);
    expect(node.props.dyn).toEqual({});
    expect(settings.hidden).toBe(true);
    ui.handlers.populate({ ...node, props: {} }, ui.root);
    expect(place.value).toBe("top");
    expect(backing.value).toBe("none");
  });
});

// Conductor item (d): "Card colour" on the Card part. Live walk screen 18
// card: fill #F0FFF5, border #C6F5D3 (funnel-cms-plan B2-plan.md:796). The
// fill is a light tint of a picked theme role, the border a stronger tint.
const card = (dyn?: Fields): Node => ({
  type: "CardPanel", question_id: "goal", children: [{ type: "TextBlock", question_id: "loss", props: { role: "body", text: "8 kg to lose" } }],
  props: { ...(dyn && { dyn }) },
} as Node);

// sRGB color-mix of two opaque #rrggbb colours, as the browser computes it.
function mix(role: string, base: string, percent: number): string {
  const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const a = rgb(role);
  const b = rgb(base);
  return "#" + a.map((v, i) => Math.round(v * percent / 100 + b[i]! * (1 - percent / 100)).toString(16).padStart(2, "0")).join("").toUpperCase();
}

describe("T9 (d) Card colour", () => {
  it("publishes a picked theme role and refuses typed colours", () => {
    const node = card({ card_colour: { colour: "success" } });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ card_colour: { colour: "success" } });
    expect(errors(card({ card_colour: { colour: "#F0FFF5" } })).map(e => e.path))
      .toEqual(["components[0].props.dyn.card_colour.colour"]);
    expect(toPublicComponent(card()).dyn).toBeUndefined();
  });

  it("draws a light tint fill and a stronger tint border of the role on the card", () => {
    const html = renderComponent(card({ card_colour: { colour: "success" } }), defaultFunnelDesign);
    const plain = renderComponent(card(), defaultFunnelDesign);
    const tint = (percent: number) => `color-mix(in srgb,var(--lg-dyn-role-success,transparent) ${percent}%,var(--lg-dyn-role-card_background,#fff))`;
    // C-11 (P06 H4): the card also hands its Text soft boxes the role tint over its own fill.
    const style = `;background:${tint(8)};border-color:${tint(25)}` +
      `;--lg-text-box-tint:var(--lg-dyn-role-success,transparent);--lg-text-box-base:${tint(8)}`;
    expect(html).toContain(style + '"');
    // Off by default: the card markup is today's markup.
    expect(html.replace(style, "")).toBe(plain);
    // Walk theme success #2BAE8E on a white card (B1-plan.md:89).
    expect([mix("#2BAE8E", "#FFFFFF", 8), mix("#2BAE8E", "#FFFFFF", 25)]).toEqual(["#EEF9F6", "#CAEBE3"]);
  });

  it("Studio picks the card colour from the theme roles and clears it", () => {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "card_colour")!;
    expect(group.target).toEqual({ kind: "component", forTypes: ["CardPanel"] });
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(/^[\x00-\x7f]*$/.test(group.script) && /^[\x00-\x7f]*$/.test(group.html())).toBe(true);
    const document = miniDocument(`<section>${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void } | undefined;
    runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_k: string, h: typeof handlers) { handlers = h; } } } });
    const node = card();
    handlers!.populate(node, root);
    const select = root.querySelector("#lg-l3-card_colour")!;
    expect(root.querySelector('label[for="lg-l3-card_colour"]')!.textContent).toBe("Card colour");
    expect(select.value).toBe("");
    const values = select.querySelectorAll("option").map(o => o.getAttribute("value"));
    expect(values[0]).toBe("");
    expect(values).toContain("success");
    handlers!.collect(node, root);
    expect(node.props.dyn).toBeUndefined();
    select.value = "success";
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({ card_colour: { colour: "success" } });
    expect(errors(node)).toEqual([]);
    select.value = "";
    handlers!.populate(node, root);
    expect(select.value).toBe("success");
    select.value = "";
    handlers!.collect(node, root);
    expect(node.props.dyn).toEqual({});
  });
});
