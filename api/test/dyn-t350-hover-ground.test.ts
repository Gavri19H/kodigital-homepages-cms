import { expect, it } from "vitest";
import { renderContinueButton } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import type { LookValues } from "../src/public/leadgen/look/shape";

function luminance(hex: string) {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw new Error(`Unresolved colour ${hex}`);
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

// Only the Continue selectors used here. Preserve source order for equal specificity,
// including :active while the mouse is still over the button.
function rules(css: string, outline: boolean) {
  return [...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)].flatMap(([, list = "", body = ""]) =>
    list.replace(".lg-btn:is(:hover,:active)", ".lg-btn:hover,.x .lg-btn:active").split(",").flatMap(s => {
      const selector = s.trim().replace(/\[data-lg-look="\w+"\]/, ".part");
      if (!/^\.x \.(?:lg-btn(?:\.lg-continue)?|lg-continue)(?:\.part|\[data-btn-fill="outline"\])?(?::hover|:active)?$/.test(selector)
        || (!outline && selector.includes("outline"))) return [];
      return [{ selector, body, weight: selector.match(/[.[:]/g)!.length }];
    }));
}

function paint(sheet: ReturnType<typeof rules>, inline: string, roles: Record<string, string>, state: string) {
  const values: Record<string, string> = {};
  const weights: Record<string, number> = {};
  for (const [name, hex] of Object.entries(roles)) values[`--lg-dyn-role-${name}`] = hex;
  for (const { selector, body, weight } of [...sheet, { selector: "", body: inline, weight: 100 }]) {
    if (selector.includes(":hover") && !state.includes("hover")) continue;
    if (selector.includes(":active") && !state.includes("active")) continue;
    for (const decl of body.split(";")) {
      const [key, value] = decl.split(":");
      if (!value) continue;
      const priority = weight + (value.endsWith("!important") ? 1000 : 0);
      const put = (k: string, v: string) => {
        if (priority < (weights[k] ?? 0)) return;
        weights[k] = priority;
        values[k] = v;
      };
      if (key === "background") put("background-image", "none");
      put(key === "background" ? "background-color" : key!, value.replace("!important", ""));
    }
  }
  function resolve(value: string): string {
    return value.replace(/var\((--[\w-]+)(?:,\s*(.*))?\)/g, (_, name, fallback) =>
      resolve(!values[name] || values[name] === "initial" ? fallback ?? "unset" : values[name]));
  }
  const ink = resolve(values.color!);
  const image = resolve(values["background-image"]!);
  const solid = resolve(values["background-color"]!);
  const ground = /^(transparent|#\w{6}00)$/.test(solid) ? roles.card_background : solid;
  const stops = image === "none" ? [ground] : image.match(/#[\da-f]{6}(?:00)?\b/gi);
  if (!stops || (image !== "none" && stops.length !== 2)) throw new Error(image);
  return { ink, solid, image, stops: stops.map((c): string => c!.length === 9 ? ground! : c!) };
}

const clear = "#00000000";
for (const fill of ["outline", "fill"] as const) {
  for (const inverse of [false, true]) {
    it(`keeps ${fill} readable through hover and press with ${inverse ? "light" : "navy"} fills`, () => {
      const dark = "#1B3A5C", light = "#FFFFFF";
      const bg = inverse ? light : dark, text = inverse ? dark : light;
      // Filled keeps its text even when cleared, so use a compatible card behind it.
      const { design, roles } = resolveTokens(getFunnelDesign(), {
        button_defaults: inverse ? { fill, hover: "same" } : { fill },
        palette: { brand_primary: bg, button_primary_bg: bg, button_primary_text: text,
          brand_secondary: inverse ? "#E8EEF4" : "#102440", card_background: fill === "outline" ? text : bg },
      });
      const chrome = rules(funnelChromeCss(design, ".x"), fill === "outline");
      const solid = { "box.fill.colour": "button_primary_bg" };
      const gradient = { ...solid, "box.fill.type": "gradient", "box.fill.colour2": "brand_secondary" };
      const surfaces: [string, LookValues, LookValues][] = [
        ["plain", {}, {}], ["solid", solid, {}], ["part solid", {}, solid],
        ["funnel gradient", gradient, {}], ["part gradient", {}, gradient],
        ["gradient over part colour", gradient, solid],
      ];
      for (const [name, button, own] of surfaces) {
        const levels = { funnel: { button } };
        const theme = themeLookSheet(".x", levels, design.breakpoints, { design });
        for (const hover of [undefined, bg, clear]) for (const pressed of [undefined, "brand_secondary", clear]) {
          const part = { ...own };
          if (hover) part["state.hover.fill"] = hover;
          if (pressed) part["state.pressed.fill"] = pressed;
          const node = { type: "ContinueButton" as const, question_id: "next", props: {}, look: { button: part } };
          const html = renderContinueButton(node, design as unknown as Parameters<typeof renderContinueButton>[1]);
          const inline = html.match(/ style="([^"]+)"/)![1];
          const css = theme + partLookSheet(".x", node, design.breakpoints, { design, levels });
          if (fill === "fill") expect(css + inline).not.toContain("--lg-outline");
          const sheet = [...chrome, ...rules(css, fill === "outline")];
          for (const state of ["rest", "hover", "hover active", "active"]) {
            const { ink, solid, image, stops } = paint(sheet, inline!, roles, state);
            const where = JSON.stringify({ name, hover, pressed, state, ink, solid, image });
            expect(image !== "none", where).toBe(name.includes("gradient"));
            const pick = (state.includes("active") && pressed) || (state.includes("hover") && hover);
            if (pick) expect(solid, where).toBe(pick === "brand_secondary" ? roles.brand_secondary : pick);
            // Both stops move in the same direction in every channel, so one end is worst.
            for (const stop of stops) {
              const a = luminance(ink), b = luminance(stop);
              expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), where).toBeGreaterThanOrEqual(4.5);
            }
          }
        }
      }
    });
  }
}
