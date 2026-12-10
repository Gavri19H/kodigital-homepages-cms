import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { renderImageBlock } from "../src/public/leadgen/components/presets";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument } from "./helpers/mini-dom";

// X3 P9 (drive B4 problem 9): S02, S09, S27, S31 and S38 were wider than the
// window because an ImageBlock picture (sizes="100vw", no width limit anywhere)
// rendered at the window's width inside a narrower column. S24 was wider
// because the L4 fill-bar rule forced position:relative over L3 Stick's fixed
// button, so the button kept the stick offset as a sideways shift.

afterEach(() => vi.unstubAllGlobals());

function bootPack(name: string) {
  const document = miniDocument("<html><head></head><body></body></html>");
  const hooks: { boot?(engine: object): void }[] = [];
  runInNewContext(LG_DYN_PACKS[name]!.js, {
    window: { __LG_DYN__: { register: (_lane: string, h: { boot?(engine: object): void }) => hooks.push(h) } },
    document, queueMicrotask, navigator: {},
  });
  for (const h of hooks) h.boot?.({ config: { sections: [] } });
  return document;
}

it("keeps a picture inside its column on every quote that loads the always-on L3 pack", () => {
  const document = bootPack("l3-prefetch");
  const sheets = document.querySelectorAll("style#lg-l3-image-fit");
  expect(sheets).toHaveLength(1);
  const css = sheets[0]!.textContent;
  expect(css).toMatch(/\.lg-image-block-img\{[^}]*max-width:100%/);
  expect(css).toMatch(/\.lg-image-block\{[^}]*max-width:100%/);
  // Every rule targets the picture classes only; nothing else on the page changes.
  expect(css.replace(/\.lg-image-block(?:-img)?\{max-width:100%\}/g, "")).toBe("");
});

it("leaves existing (non-dynamic) pages untouched: same picture markup, and the image rule is never loaded", () => {
  ensureDynamicRegistered();
  const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
  const { config }: { config: LeadgenPublicConfig } = JSON.parse(readFileSync(fixture, "utf8"));
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  const html = renderImageBlock({
    type: "ImageBlock", question_id: "view", props: { source: "media", logoMediaId: "2026/12/07/ridge.webp" },
  }, defaultFunnelDesign);
  expect(html).not.toContain("max-width");
  expect(html).toContain('sizes="100vw"');
  // A dynamic quote gets the pack (and so the image rule) on its first screen.
  const sections = config.sections.map((section, i) => i === 1 ? { ...section, display_mode: "popup" as const } : section);
  expect(packsFor({ ...config, sections }).first).toContain("l3-prefetch");
});

it("does not force position:relative on a Continue that L3 Stick has pinned, so its fill bar cannot shift it sideways", () => {
  const css = LG_DYN_PACKS["l4-timing"]!.js.replaceAll("\\n", "\n");
  const rules = Array.from(css.matchAll(/([^{}\n]+)\{([^{}]*)\}/g), m => ({ selector: m[1]!.trim(), body: m[2]! }));
  const relative = rules.filter(rule => /position:relative/.test(rule.body) && rule.selector.includes("[data-l4-fill]"));
  expect(relative.length).toBeGreaterThan(0);
  for (const rule of relative) expect(rule.selector).toContain(":not([data-lg-stick-active])");
  // The fill still clips to the button on a pinned Continue.
  expect(rules.some(rule => rule.selector.startsWith("[data-lg-continue]:has(> [data-l4-fill])") && /overflow:hidden!important/.test(rule.body))).toBe(true);
});
