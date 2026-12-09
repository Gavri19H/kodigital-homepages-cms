import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { parse } from "postcss";
import { beforeEach, expect, it, vi } from "vitest";
import { buildDynamicPacks } from "../scripts/build-leadgen-runtime";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { HIGHLIGHT_LOOKS } from "../src/public/leadgen/dynamic/highlight/model";
import { renderHighlight } from "../src/public/leadgen/dynamic/highlight/render";
import { computedStyle, parseDom, specIfMatches, type Rule } from "./helpers/leadgen-visible-paint";
import { miniDocument } from "./helpers/mini-dom";

let css: string;
let rules: Rule[];
beforeEach(async () => {
  const { highlightCss } = await import("../src/public/leadgen/dynamic/highlight/client/css");
  css = highlightCss();
  rules = [];
  parse(css).walkRules(rule => {
    const decls = new Map<string, string>();
    rule.walkDecls(decl => { decls.set(decl.prop, decl.value); });
    rules.push({ selectors: rule.selectors, decls });
  });
});

function figure(look?: string, tiles?: number) {
  return renderHighlight({ props: { number: { num: 150 }, look, tiles_per_row: tiles } });
}

it("applies a look-specific rule to each of the seven figures emitted by the renderer", () => {
  expect(HIGHLIGHT_LOOKS).toEqual(["plain", "card", "soft_tint", "circle", "solid_panel", "tiles_row", "number_and_tiles"]);
  for (const look of HIGHLIGHT_LOOKS) {
    const tree = parseDom(figure(look));
    const root = tree[0]!;
    const matchesLook = rules.some(rule => rule.decls.size > 0 && rule.selectors.some(selector =>
      selector.includes(`[data-hl-look="${look}"]`) && specIfMatches(selector, root, tree) !== null));
    expect(matchesLook, look).toBe(true);
  }
});

it("scopes every selector to a saved BigNumber look and leaves an unstyled figure alone", () => {
  expect(rules.length).toBeGreaterThan(0);
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      expect(selector).toMatch(/^\.lg-dyn-highlight\[data-hl-look\b/);
      expect(selector).not.toMatch(/^[^\s>]+\s*[+~]/);
    }
  }
  const bare = parseDom(figure());
  for (const node of bare) {
    expect(rules.some(rule => rule.selectors.some(s => specIfMatches(s, node, bare) !== null))).toBe(false);
  }
});

it("paints with the theme's Text, Brand and surface roles and supplies no font family", () => {
  expect(css).not.toMatch(/#|\brgba?\s*\(|\bfont(?:-family)?\s*:/i);
  const role = `var\\(--lg-dyn-role-(?:${FUNNEL_TOKEN_ROLES.join("|")})\\)`;
  const paint = new RegExp(`^(?:[\\d.]+(?:px|em|rem) solid )?${role}$`);
  for (const { decls } of rules) {
    for (const [property, value] of decls) {
      if (/^(?:color|background|background-image|border|border-(?:top|bottom|left|right)|outline|.*-color|.*-shadow|fill|stroke)$/.test(property)) {
        expect(value, property).toMatch(paint);
      }
    }
  }
  const properties = (look: string) => {
    const tree = parseDom(figure(look));
    return computedStyle(rules, tree[0]!, tree);
  };
  expect(properties("plain").get("color")?.value).toContain("var(--lg-dyn-role-text_primary");
  expect(properties("card").get("background-color")?.value).toBe("var(--lg-dyn-role-card_background)");
  expect(properties("soft_tint").get("background-color")?.value).toBe("var(--lg-dyn-role-surface_wash)");
  expect(properties("circle").get("border-radius")?.value).toBe("50%");
  expect(properties("circle").get("aspect-ratio")?.value).toBe("1");
  expect(properties("solid_panel").get("background-color")?.value).toContain("var(--lg-dyn-role-brand_primary");
});

// L6b-13 supplies these tile descendants. Keep the figure and its attributes
// on the real renderer path, including the case with no stored column count.
const tileRow = `<div data-hl-tile-row>
  <div data-hl-tile><b data-hl-tile-value>42</b><span data-hl-tile-label>Age</span></div>
  <div data-hl-tile><b data-hl-tile-value>70</b><span data-hl-tile-label>Goal</span></div>
</div>`;

it.each(["tiles_row", "number_and_tiles"])("stacks one tile per row and honours 2–4 columns for %s", look => {
  for (const columns of [1, 2, 3, 4, undefined]) {
    const tree = parseDom(figure(look, columns).replace("</figure>", tileRow + "</figure>"));
    const row = tree.find(el => el.attrs.has("data-hl-tile-row"))!;
    const style = computedStyle(rules, row, tree);
    expect(style.get("display")?.value).toBe("grid");
    expect(style.get("grid-template-columns")?.value.replace(/\s/g, ""))
      .toBe(`repeat(${columns ?? 3},minmax(0,1fr))`);
  }
});

it("styles the four tile hooks only in the two tile looks", () => {
  for (const look of HIGHLIGHT_LOOKS) {
    const tree = parseDom(figure(look, 1).replace("</figure>", tileRow + "</figure>"));
    const styleOf = (hook: string) => {
      const el = tree.find(node => node.attrs.has(hook))!;
      return computedStyle(rules, el, tree);
    };
    if (look === "tiles_row" || look === "number_and_tiles") {
      expect(styleOf("data-hl-tile").get("background-color")?.value).toBe("var(--lg-dyn-role-surface_wash)");
      expect(styleOf("data-hl-tile-value").get("color")?.value).toBe("var(--lg-dyn-role-text_primary)");
      expect(styleOf("data-hl-tile-label").get("color")?.value).toBe("var(--lg-dyn-role-text_muted)");
    } else {
      for (const hook of ["data-hl-tile-row", "data-hl-tile", "data-hl-tile-value", "data-hl-tile-label"]) {
        expect(styleOf(hook).size, look).toBe(0);
      }
    }
  }
});

it("discovers the highlight pack and installs exactly one copy of its stylesheet across two loads", async () => {
  const root = fileURLToPath(new URL("../src/public/leadgen/dynamic", import.meta.url));
  const { highlight } = await buildDynamicPacks(root);
  expect(highlight).toBeDefined();
  const document = miniDocument("<html><head></head><body></body></html>");
  const globals = { document, window: { __LG_DYN__: { register: vi.fn() } } };
  runInNewContext(highlight!.js, globals);
  runInNewContext(highlight!.js, globals);
  expect(document.head!.children.map(el => [el.tagName, el.textContent])).toEqual([["STYLE", css]]);
});
