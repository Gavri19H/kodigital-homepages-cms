import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const logos: LeadgenComponentNode = {
  type: "LogoStrip", question_id: "partners",
  props: { logos: ["Atlas", "Beacon", "Cedar", "Delta"].map((alt, i) => ({
    mediaId: `logos/${alt}.png`, alt, size: i % 2 ? "s" : "l",
  })) },
};
const badges: LeadgenComponentNode = {
  type: "TrustBar", question_id: "trust",
  props: { items: [{ icon: "✓", text: "Verified" }, { icon: "★", text: "Top rated" }] },
};
const stacked = { ...badges, props: { ...badges.props, layout: "stacked" } };
const withLook = (part: LeadgenComponentNode, trust_look: Record<string, unknown>): LeadgenComponentNode =>
  ({ ...part, props: { ...part.props, dyn: { trust_look } } });
const render = (part: LeadgenComponentNode) => renderSectionComponents([part], getFunnelDesign());
const config = (part: LeadgenComponentNode) =>
  ({ sections: [{ components: [toPublicComponent(part)] }] }) as LeadgenPublicConfig;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

async function mount(part: LeadgenComponentNode, initiallyReduced = false) {
  const doc = miniDocument(`<html><head></head><body><section>${render(part)}</section></body></html>`);
  const host = doc.querySelector(`[data-question-id="${part.question_id}"]`)!;
  const originalImages = host.querySelectorAll("img");
  Object.assign(host, {
    dataset: {},
    prepend(node: MiniNode) {
      node.parentNode?.removeChild(node);
      node.parentNode = host;
      host.childNodes.unshift(node);
    },
  });
  const preference = Object.assign(new EventTarget(), { matches: initiallyReduced });
  const matchMedia = vi.fn(() => preference);
  const win = {} as { __LG_DYN__: { c(hook: string, ...args: unknown[]): void } };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  vi.stubGlobal("matchMedia", matchMedia);
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/trust/client/pack");
  const boot = () => win.__LG_DYN__.c("boot", { config: config(part), sectionEl: () => doc.querySelector("section") });
  boot();
  return {
    doc, host, originalImages, matchMedia, boot, css: doc.head!.textContent,
    reduce(on: boolean) {
      preference.matches = on;
      preference.dispatchEvent(new Event("change"));
    },
  };
}

it("puts the optional title on its own line above the original logos as literal text", async () => {
  const title = "As seen on <em>Atlas & Beacon</em>";
  const part = withLook(logos, { logos_title: title });
  expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
  expect(toPublicComponent(part).dyn).toEqual({ trust_look: { logos_title: title } });
  expect(packsFor(config(part)).first).toContain("trust");
  const { host, originalImages, boot, css, matchMedia } = await mount(part);
  boot();
  const [heading, ...images] = host.children;
  expect(heading!.textContent).toBe(title);
  expect(heading!.children).toHaveLength(0);
  expect(host.querySelector(".lg-trust-logo-title")).toBe(heading);
  expect(images).toEqual(originalImages);
  expect(css).toMatch(/\.lg-trust-logo-title\s*\{[^}]*--lg-dyn-role-text_muted/);
  expect(css).toMatch(/\.lg-trust-logo-title\s*\{[^}]*font-size:\s*15px/);
  expect(css).toMatch(/\.lg-trust-logo-title\s*\{[^}]*100%/);
  expect(matchMedia).not.toHaveBeenCalled();
});

it("loops two equal sets of the four rendered logos, with one accessible set and grey on both", async () => {
  const look = { logo_colour: "greyed_out", logos_title: "As seen on", logos_motion: "scroll_loop" };
  const part = withLook(logos, look);
  expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
  expect(toPublicComponent(part).dyn).toEqual({ trust_look: look });
  const { doc, host, originalImages, css, boot } = await mount(part);
  boot();
  expect(host.children[0]!.textContent).toBe("As seen on");
  const all = host.querySelectorAll("img");
  const copy = doc.querySelectorAll('[aria-hidden="true"] img');
  const track = doc.querySelector(".lg-trust-logo-window .lg-trust-logo-track");
  expect(track?.children).toHaveLength(2);
  expect(track!.children[0]!.children).toEqual(originalImages);
  expect(parseFloat(track!.style.animationDuration!)).toBeGreaterThanOrEqual(30);
  expect(all).toHaveLength(8);
  expect(copy).toEqual(all.slice(4));
  originalImages.forEach((image, i) => {
    expect(all[i]).toBe(image);
    expect(copy[i]).not.toBe(image);
    expect(copy[i]!.attrs).toEqual(image.attrs);
    expect(image.closest('[aria-hidden="true"]')).toBeNull();
  });
  const grey = /([^{}]+)\{\s*filter:\s*grayscale\(1\)/.exec(css)!;
  expect(doc.querySelectorAll(grey[1]!.trim())).toEqual(all);
  const fullWidth = /([^{}]+)\{\s*width:\s*100%;\s*box-sizing:\s*border-box/.exec(css)!;
  expect(doc.querySelectorAll(fullWidth[1]!.trim())).toEqual([host]);
  expect(css).toMatch(/\.lg-trust-logo-window\s*\{[^}]*overflow:\s*hidden/);
  expect(css).toMatch(/\.lg-trust-logo-window\s*\{[^}]*max-width:\s*100%/);
  expect(css).toMatch(/\.lg-trust-logo-track\s*\{[^}]*min-width:\s*200%/);
  expect(css).toMatch(/animation:[^;}]*linear[^;}]*infinite/);
  expect(css).toContain("-50%");
});

it.each([false, true])("restores the wrapped originals and follows motion preference changes (reduced initially %s)", async reduced => {
  const part = withLook(logos, { logos_motion: "scroll_loop" });
  const page = await mount(part, reduced);
  expect(page.matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  expect(page.host.querySelectorAll("img")).toHaveLength(reduced ? 4 : 8);
  page.reduce(true);
  expect(page.host.children).toEqual(page.originalImages);
  page.reduce(false);
  page.boot();
  expect(page.host.querySelectorAll("img")).toHaveLength(8);
  page.reduce(true);
  expect(page.host.children).toEqual(page.originalImages);
});

it.each([badges, stacked])("draws Pills on the original trust items and keeps their authored layout (case %#)", async base => {
  const part = withLook(base, { badges_look: "pills" });
  expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
  expect(toPublicComponent(part).dyn).toEqual({ trust_look: { badges_look: "pills" } });
  expect(toPublicComponent(part).props).toEqual(toPublicComponent(base).props);
  expect(packsFor(config(part)).first).toContain("trust");
  const { doc, host, css } = await mount(part);
  const classic = miniDocument(render(base));
  const plain = classic.querySelector(".lg-trustbar")!;
  expect(host.innerHTML).toBe(plain.innerHTML);
  expect(host.classList.contains("lg-trustbar-stacked")).toBe(base === stacked);
  const pill = /([^{}]*\.lg-trustbar-item)\s*\{([^}]+)\}/.exec(css)!;
  expect(doc.querySelectorAll(pill[1]!.trim())).toEqual(host.children);
  expect(classic.querySelectorAll(pill[1]!.trim())).toHaveLength(0);
  expect(pill[2]).toContain("--lg-radius-full");
  expect(pill[2]).toContain("--lg-dyn-role-border");
  expect(pill[2]).toContain("--lg-dyn-role-card_background");
});

it("omits a cleared title and Still independently, retaining the other authored settings", () => {
  for (const title of ["A", "🌟".repeat(80)]) {
    const part = withLook(logos, { logos_title: title, logos_motion: "still" });
    expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
    expect(toPublicComponent(part).dyn).toEqual({ trust_look: { logos_title: title } });
  }
  const grey = withLook(logos, { logo_colour: "greyed_out" });
  const cleared = withLook(logos, { logo_colour: "greyed_out", logos_motion: "still", logos_title: "" });
  expect(validateSectionContent({ components: [cleared] }).errors).toEqual([]);
  expect(JSON.stringify(toPublicComponent(cleared))).toBe(JSON.stringify(toPublicComponent(grey)));
  expect(render(cleared)).toBe(render(grey));
});

it("keeps the L6b-26 stylesheet and original images when only Greyed out is selected", async () => {
  const part = withLook(logos, { logo_colour: "greyed_out" });
  const { host, originalImages, css, matchMedia } = await mount(part);
  expect(host.children).toEqual(originalImages);
  expect(css).toBe('.lg-logo-strip[data-lg-trust-logo-colour="greyed_out"] .lg-logo-strip-img{filter:grayscale(1)}');
  expect(matchMedia).not.toHaveBeenCalled();
});

it("preserves classic HTML and config bytes and selects no pack for unstyled parts or cleared Logo settings", () => {
  const bytes = (part: LeadgenComponentNode) => [render(part), JSON.stringify(toPublicComponent(part))];
  const plain = [logos, badges, stacked];
  const actual = plain.map(bytes);
  const cleared = withLook(logos, { logos_title: "", logos_motion: "still" });
  expect(validateSectionContent({ components: [cleared] }).errors).toEqual([]);
  expect(bytes(cleared)).toEqual(actual[0]);
  for (const part of [...plain, cleared]) {
    expect(usesDynamic(config(part))).toBe(false);
    expect(packsFor(config(part))).toEqual({ first: [], later: [] });
  }
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  expect(actual).toEqual(plain.map(bytes));
});

it.each([
  [logos, "unlisted", true, /unavailable|unknown/i],
  [logos, "logos_title", "x".repeat(81), /80/],
  [logos, "logos_title", 42, /title/i],
  [logos, "logos_motion", "fast", /Still.*Scroll/i],
  [logos, "badges_look", "pills", /Trust points/i],
  [badges, "badges_look", "round", /Pills/i],
  [badges, "logos_title", "As seen on", /Logo row/i],
  [badges, "logos_motion", "scroll_loop", /Logo row/i],
  [badges, "logos_motion", "still", /Logo row/i],
] as const)("reports an invalid Trust setting at its saved path (case %#)", (base, field, invalid, message) => {
  const part = withLook(base, { logo_colour: "greyed_out", [field]: invalid });
  expect(validateSectionContent({ components: [part] }).errors).toContainEqual({
    path: `components[0].props.dyn.trust_look.${field}`, code: "invalid_trust_look", message: expect.stringMatching(message),
  });
  expect(toPublicComponent(part).dyn).toBeUndefined();
  expect(render(part)).toBe(render(base));
  expect(packsFor(config(part)).first).not.toContain("trust");
});
