import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES, type FunnelTokenRole, resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

const slides = [
  { text: "A coast & sky", picture: "story/coast.png", time: 3 },
  { text: "A new day", time: 5 },
];
const palettes = {
  light: { page_background: "#f5f7fa", text_primary: "#192836" },
  dark: { page_background: "#17212b", text_primary: "#f1f6fc" },
  lowContrast: { page_background: "#cdd2d3", text_primary: "#d2d5d6", card_background: "#ffffff", border: "#000000" },
};

function publish(settings: Record<string, unknown>, id = "journey") {
  const components = [{ type: "Story", question_id: id, props: { slides, ...settings } }];
  const nodes = parseSectionComponents(JSON.stringify({ components }));
  return {
    errors: validateSectionContent({ components }).errors,
    part: projectSectionComponents(nodes)[0]!,
    html: renderSectionComponents(nodes, getFunnelDesign()),
  };
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

async function visit(settings: Record<string, unknown>, scheme: keyof typeof palettes = "light", rolePrefix = "--lg-dyn-role-") {
  const story = publish(settings);
  const neighbour = publish({}, "unchanged");
  const doc = miniDocument(`<html><head></head><body>${story.html}${neighbour.html}</body></html>`);
  const [host, other] = doc.querySelectorAll('[data-lg-dyn="Story"]');
  const previous = other!.innerHTML;
  const { roles } = resolveTokens(getFunnelDesign(), { version: 1, palette: palettes[scheme] });
  const theme = new Map(Object.entries(roles).map(([name, value]) => [rolePrefix + name, value]));
  Object.assign(host!.style, { setProperty(name: string, value: string) { host!.style[name] = value; } });
  const browser = {
    addEventListener: vi.fn(),
    getComputedStyle: () => ({ getPropertyValue: (name: string) => theme.get(name) ?? "" }),
  };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/story/client/pack");
  const runtime = (browser as typeof browser & { __LG_DYN__: { c(name: string, ...args: unknown[]): unknown } }).__LG_DYN__;
  const render = () => runtime.c("renderComponent", story.part, host);
  expect(render()).toBe(true);
  expect(runtime.c("renderComponent", neighbour.part, other)).toBe(true);
  expect(other!.innerHTML).toBe(previous);
  return { doc, host: host!, html: story.html, roles, render };
}

it.each(["big_text", "full_screen_photo", "card"])("validates and publishes the stored %s look", look => {
  const { errors, part } = publish({ look });
  expect(errors).toEqual([]);
  expect(part.props).toEqual({ slides, look });
  expect(publish({}).part.props).toEqual({ slides });
});

it("rejects other values with the three catalogue choices and omits the invalid setting", () => {
  for (const look of [null, false, 1, [], {}, "Card", "other"]) {
    const { errors, part } = publish({ look });
    expect(errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.look", message: expect.stringMatching(/Big text.*Full-screen photo.*Card/i),
    }));
    expect(part.props).toEqual({ slides });
  }
});

it("serves the base bytes and adds no look styles or markup for the absent and Big text choices", async () => {
  // Public render captured at 118bbdb8, including the picture and the escaped caption.
  const slide = '<div data-lg-story-slide style="display:grid;align-content:center;justify-items:center;min-width:0;gap:var(--lg-space-sm,.75rem)">';
  const caption = '<p data-lg-story-text style="margin:0;max-width:100%;color:var(--lg-dyn-role-text_primary,var(--lg-text,inherit));' +
    'font-size:clamp(1.75rem,5vw,3rem);font-weight:600;line-height:1.2;text-align:center;white-space:pre-line;overflow-wrap:anywhere">';
  const expected = '<div class="lg-question-card"><div data-lg-dyn="Story" data-lg-dyn-id="journey">' + slide +
    '<img src="/media/story/coast.png" alt="" style="display:block;max-width:100%;max-height:45vh;object-fit:contain">' +
    caption + "A coast &amp; sky</p></div>" + slide + caption + "A new day</p></div></div></div>";
  for (const settings of [{}, { look: "big_text" }]) {
    const { html, doc, host } = await visit(settings);
    expect(html).toBe(expected);
    expect(host.parentNode!.innerHTML).toBe(miniDocument(expected).querySelector(".lg-question-card")!.innerHTML);
    expect(doc.head!.innerHTML).toBe("");
    expect(host.style["--lg-story-photo-ink"]).toBeUndefined();
    expect(host.style["--lg-story-photo-shade"]).toBeUndefined();
  }
});

it.each(["light", "dark"] as const)("covers only slides with a photo and uses the lighter %s theme role for the caption", async scheme => {
  const { doc, host } = await visit({ look: "full_screen_photo" }, scheme);
  const [photo, plain] = host.querySelectorAll("[data-lg-story-slide]");
  expect(photo!.getAttribute("data-lg-story-look")).toBe("full_screen_photo");
  expect(photo!.querySelector("img")!.getAttribute("src")).toBe("/media/story/coast.png");
  expect(plain!.hasAttribute("data-lg-story-look")).toBe(false);
  expect(plain!.innerHTML).toBe(miniDocument(publish({}).html).querySelectorAll("[data-lg-story-slide]")[1]!.innerHTML);
  const ink = scheme === "dark" ? "text_primary" : "page_background";
  const shade = scheme === "dark" ? "page_background" : "text_primary";
  expect(host.style["--lg-story-photo-ink"]).toBe(`var(--lg-dyn-role-${ink},var(--lg-role-${ink}))`);
  expect(host.style["--lg-story-photo-shade"]).toBe(`var(--lg-dyn-role-${shade},var(--lg-role-${shade}))`);
  const css = doc.head!.textContent;
  expect(css).toMatch(/object-fit:\s*cover\s*!important/);
  expect(css).toMatch(/background(?:-image)?:\s*linear-gradient\([^;}]*(?:--lg-story-photo-shade)/);
  expect(css).toMatch(/color:\s*var\(--lg-story-photo-ink\)\s*!important/);
});

it("keeps every card's picture above its caption and the text-only card free of an image slot", async () => {
  const { doc, host, render } = await visit({ look: "card" });
  const cards = host.querySelectorAll('[data-lg-story-look="card"]');
  expect(cards).toHaveLength(2);
  expect(cards[0]!.children.map(child => child.tagName)).toEqual(["IMG", "P"]);
  expect(cards[1]!.children.map(child => child.tagName)).toEqual(["P"]);
  expect(cards[1]!.children[0]!.getAttribute("style")).toContain("overflow-wrap:anywhere");
  expect(doc.head!.textContent).toMatch(/background(?:-color)?:\s*var\(--lg-dyn-role-card_background/);
  expect(doc.head!.textContent).toMatch(/border:\s*1px solid var\(--lg-dyn-role-border/);
  expect(doc.head!.textContent).toMatch(/border-radius:\s*var\(--lg-radius-lg/);
  expect(render()).toBe(true);
  expect(doc.head!.querySelectorAll("style")).toHaveLength(1);
});

it("uses contrasting roles from the saved palette when the page and text colours are too similar", async () => {
  const { host, roles } = await visit({ look: "full_screen_photo" }, "lowContrast", "--lg-role-");
  const colour = (property: string) => {
    const role = host.style[property]?.match(/var\(--lg-dyn-role-([a-z_]+)/)?.[1] as FunnelTokenRole;
    expect(FUNNEL_TOKEN_ROLES).toContain(role);
    return roles[role].toLowerCase();
  };
  expect(colour("--lg-story-photo-shade")).toBe("#000000");
  expect(colour("--lg-story-photo-ink")).toBe("#ffffff");
});

it("draws all look colours from the funnel's role variables", async () => {
  const { doc } = await visit({ look: "full_screen_photo" });
  const css = doc.head!.textContent;
  const roles = [...css.matchAll(/--lg-(?:dyn-)?role-([a-z_]+)/g)].map(match => match[1]!);
  expect(roles.length).toBeGreaterThan(0);
  for (const role of roles) expect(FUNNEL_TOKEN_ROLES).toContain(role);
  const paints = [...css.matchAll(/(?:^|[;{])\s*(?:color|background(?:-color|-image)?|border|--lg-story-photo-(?:ink|shade)):\s*([^;}]+)/g)];
  expect(paints.length).toBeGreaterThan(0);
  for (const [, paint] of paints) {
    expect(paint).toMatch(/var\(--lg-(?:dyn-role|story-photo)-/);
    // Remove the permitted gradient syntax, lengths and role references. Any literal colour remains.
    expect(paint!.replace(/--lg-[\w-]+|!important|linear-gradient|color-mix|\b(?:in|srgb|to|bottom|transparent|var|solid)\b|[\d.]+(?:px|rem|%)?|[,()\s]/g, "")).toBe("");
  }
});
