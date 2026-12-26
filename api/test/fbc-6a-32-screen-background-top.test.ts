import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { renderLegacyShell, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { flowArea, type L12Screen } from "../src/public/leadgen/dynamic/l12/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const classic = miniDocument(readFileSync(new URL("./fixtures/dyn-f-shell-golden/centered.html", import.meta.url), "utf8"));
const base: LeadgenPublicConfig = JSON.parse(classic.getElementById("lg-config")!.textContent);
const stickUrl = "/lg/runtime/dyn/" + LG_DYN_PACKS["l3-stick"]!.file;
const mediaKey = "2026/12/trail.webp";
const rows: L12Screen[] = [
  { section: "colour", background: "role", background_role: "surface_wash", keep_on_top: "none" },
  { section: "picture", background: "image", background_media: mediaKey, keep_on_top: "progress" },
];

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => { vi.unstubAllGlobals(); __resetDynamicRegistryForTests(); });

function visit(screens: L12Screen[], sticky: boolean, options: { existingStick?: boolean; start?: number; unframed?: boolean } = {}) {
  const design = getFunnelDesign();
  const flow = flowArea.project({ v: 1, screens });
  const button: LeadgenComponentNode = {
    type: "ContinueButton", question_id: "next", props: { label: "Continue", dyn: { stick: { to: "bottom" } } },
  };
  const ids = ["intro", "colour", "picture", "last"];
  const parts = ids.map(id => options.existingStick && id === "last" ? [button] : []);
  const sections = ids.map((section_public_id, i) => ({
    ...base.sections[0]!, section_public_id, section_index: i, components: projectSectionComponents(parts[i]!),
  }));
  const config = { ...base, sections, dyn: { quote: { flow } } };
  const { first, later } = packsFor(config);
  expect(first).toContain("l12");
  expect(later.includes("l3-stick")).toBe(!!options.existingStick);
  const scripts = [...first, ...later].map(name => `<script src="/lg/runtime/dyn/${LG_DYN_PACKS[name]!.file}" defer></script>`).join("");
  let current = options.start ?? 0;
  const frame = effectiveFrame("centered", {
    progress: { style: "bar", position: "top", sticky, align: "right" },
    background: { style: "brand_gradient", image_media_id: "2026/12/theme.webp" },
  }).frame;
  const root = { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 };
  const sectionsHtml = parts.map((nodes, i) =>
    `<section data-lg-index="${i}"${i === current ? "" : " hidden"}>${renderSectionComponents(nodes, design)}</section>`).join("");
  const html = options.unframed ? renderLegacyShell({ ...root, designId: design.id, sectionsHtml, bannersMountHtml: "" }) : renderQuoteFrame({
    frame, effectiveTokens: resolveTokens(design), siteBranding: null, bannersMountHtml: "", sectionCount: ids.length,
    sectionsHtml, root,
  });
  const doc = Object.assign(miniDocument(`<html><head>${scripts}</head><body>${html}
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`), {
    readyState: "loading", referrer: "",
  });
  const hosts = doc.querySelectorAll("section[data-lg-index]") as (MiniNode & { lgShow(shown: boolean): void })[];
  for (const part of doc.querySelectorAll("[data-question-id]")) Object.assign(part, { dataset: {} });
  const background = doc.querySelector('[data-frame-region="background"]') ?? doc.getElementById("lg-funnel-root")!;
  const themeImage = background.querySelector(".lg-frame-bg-img")!;
  const progress = doc.querySelector('[data-frame-region="progress"]')!;
  const initialProgress = progress?.cloneNode(true);
  // The mini DOM has no CSS cascade. Read declarations whose selectors actually match the frame element.
  const rules = (el: MiniNode) => doc.querySelectorAll("style")
    .flatMap(style => Array.from(style.textContent.matchAll(/([^{}]+)\{([^{}]+)\}/g))
      .filter(([, selector]) => doc.querySelectorAll(selector!.trim()).includes(el)).map(match => match[2])).join(";");
  const window = Object.assign(new EventTarget(), { crypto, location: new URL("https://walk.example/lg/plan") });
  const context = createContext({
    window, document: doc, HTMLElement: MiniNode, CSS: { escape: String }, URL, URLSearchParams, CustomEvent,
    // Order 211: stick.ts asks a kept row for --lg-look-stuck. It reads what the page's rules declare; no look is stored here.
    getComputedStyle: (el: MiniNode) => ({
      getPropertyValue: (name: string) => rules(el).split(";").map(d => d.split(":")).filter(([key]) => key!.trim() === name).at(-1)?.[1] ?? "",
    }),
    console: { warn: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context) as {
    c(name: "boot", engine: object): void; loadPack(url: string): Promise<void>;
  };
  const requests: string[] = [];
  runtime.loadPack = async url => { requests.push(url); };
  for (const pack of [...first, ...later]) {
    if (pack === "l12" || pack === "l3-stick") runInContext(LG_DYN_PACKS[pack]!.js, context);
  }
  runtime.c("boot", { config, current: () => current, sectionEl: (i: number) => hosts[i], answers: () => ({}) });
  for (const url of requests) {
    expect(url).toBe(stickUrl);
    runInContext(LG_DYN_PACKS["l3-stick"]!.js, context);
  }
  return {
    doc, frame, flow, requests, background, themeImage, progress, initialProgress,
    // The engine toggles sections in document order, including enter-before-leave on Back.
    show(anchor: number, visible = [anchor]) {
      current = anchor;
      hosts.forEach((host, index) => {
        const shown = visible.includes(index);
        if (host.hidden === shown) { host.lgShow(shown); host.hidden = !shown; }
      });
    },
    rules,
  };
}

it("requests the projected stick pack once and replaces the theme image only on marked screens", () => {
  const v = visit(rows, false);
  expect(v.flow).toEqual({ v: 1, screens: [rows[0], {
    section: "picture", background: "image", background_url: "/media/" + mediaKey, keep_on_top: "progress",
  }], stick_pack: stickUrl });
  expect(v.requests).toEqual([stickUrl]);
  expect(v.themeImage).toBeTruthy();
  const original = v.background.innerHTML;
  expect(v.rules(v.background)).toBe("");
  for (const i of [1, 2, 1]) {
    v.show(i);
    const background = v.rules(v.background);
    if (i === 1) expect(background).toContain("var(--lg-dyn-role-surface_wash)");
    else {
      expect(background).toContain("/media/" + mediaKey);
      expect(background).toContain("cover");
    }
    expect(v.rules(v.themeImage)).toMatch(/display:\s*none/);
  }
  v.show(0);
  expect(v.background.innerHTML).toBe(original);
  expect(v.rules(v.background)).toBe("");
  expect(v.rules(v.themeImage)).toBe("");
  expect(v.doc.head!.querySelectorAll("style")).toHaveLength(0);
});

it.each([false, true])("applies Nothing and Progress and restores the funnel's sticky=%s on leave", sticky => {
  const v = visit(rows, sticky);
  const pinned = () => /position:\s*sticky/.test(v.rules(v.progress));
  expect(pinned()).toBe(sticky);
  v.show(1);
  expect(pinned()).toBe(false);
  v.show(2);
  expect(pinned()).toBe(true);
  expect(v.rules(v.progress)).toMatch(/top:\s*0\b/);
  expect(v.rules(v.progress)).toMatch(/z-index:\s*30\b/);
  if (!sticky) expect(v.rules(v.progress)).toContain("var(--lg-dyn-role-page_background)");
  v.show(1);
  expect(pinned()).toBe(false);
  v.show(-1, []);
  expect(pinned()).toBe(sticky);
  expect(v.progress.attrs).toEqual(v.initialProgress.attrs);
  expect(v.progress.innerHTML).toBe(v.initialProgress.innerHTML);
  expect(v.frame.progress.sticky).toBe(sticky);
});

it.each([false, true])("applies the resumed screen at boot with an existing stick pack of %s", existingStick => {
  const v = visit(rows, false, { existingStick, start: 2 });
  expect(v.requests).toEqual(existingStick ? [] : [stickUrl]);
  expect(v.rules(v.background)).toContain("/media/" + mediaKey);
  expect(v.rules(v.progress)).toContain("position:sticky");
  v.show(1, [1, 2]);
  expect(v.rules(v.background)).toContain("var(--lg-dyn-role-surface_wash)");
  v.show(1); // The later sibling's leave must preserve the current screen's choice.
  expect(v.rules(v.background)).toContain("var(--lg-dyn-role-surface_wash)");
  v.show(0);
  expect(v.rules(v.background)).toBe("");
});

it("keeps the current screen's frame when another section on the page enters", () => {
  const v = visit(rows, true);
  v.show(1, [1, 2]);
  expect(v.rules(v.background)).toContain("var(--lg-dyn-role-surface_wash)");
  expect(v.rules(v.progress)).not.toMatch(/position:\s*sticky/);
});

it("applies a background or a keep-on-top choice on its own", () => {
  const v = visit([
    { section: "colour", background: "role", background_role: "accent" },
    { section: "picture", keep_on_top: "none" },
  ], true);
  v.show(1);
  expect(v.rules(v.background)).toContain("var(--lg-dyn-role-accent)");
  expect(v.rules(v.progress)).toContain("position:sticky");
  v.show(2);
  expect(v.rules(v.background)).toBe("");
  expect(v.rules(v.progress)).not.toContain("position:sticky");
  v.show(0);
  expect(v.rules(v.progress)).toContain("position:sticky");
});

it("uses the page background on a marked screen in a funnel without a saved frame", () => {
  const v = visit(rows, false, { unframed: true });
  expect(v.doc.querySelector('[data-frame-region="background"]')).toBeNull();
  const original = v.doc.root.innerHTML;
  v.show(1);
  expect(v.rules(v.background)).toContain("var(--lg-dyn-role-surface_wash)");
  v.show(2);
  expect(v.rules(v.background)).toContain("/media/" + mediaKey);
  expect(v.rules(v.background)).toContain("cover");
  v.show(0);
  expect(v.doc.root.innerHTML).toBe(original);
});

it.each([false, true])("preserves a legacy Flow with an existing stick pack of %s", existingStick => {
  expect(usesDynamic(base)).toBe(false);
  expect(packsFor(base)).toEqual({ first: [], later: [] });
  const legacy = [{ section: "colour", report_name: "Colour" }];
  const v = visit(legacy, true, { existingStick });
  expect(v.flow).toEqual({ v: 1, screens: legacy });
  expect(v.requests).toEqual([]);
  const original = v.doc.root.innerHTML;
  for (const i of [1, 2, 0]) v.show(i);
  expect(v.doc.root.innerHTML).toBe(original);
});
