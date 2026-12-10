import { L3_CONTAINER_TYPES } from "../l3/options";
import { registerDynOptionGroup } from "../registry";

const borderColours = {
  neutral: "var(--lg-dyn-role-border,var(--lg-border,#e8ecf2))",
  brand: "var(--lg-dyn-role-brand_primary,var(--lg-brand,#1b3a5c))",
  accent: "var(--lg-dyn-role-accent,var(--lg-accent,#e85d26))",
};

export function cardBorderStyle(value: unknown): string | undefined {
  if (value === "none") return "0";
  if (value === "neutral" || value === "brand" || value === "accent") return "1px solid " + borderColours[value];
}

export function registerContainerOptions(): void {
  registerDynOptionGroup({
    lane: "r6-p08", key: "card_border", forTypes: ["CardPanel"], packs: ["r6-p08"],
    validate(value) {
      return cardBorderStyle(value) ? [] : [{ path: "", code: "invalid_card_border", message: "Choose a card border from the list." }];
    },
    project(value) { return cardBorderStyle(value) ? value : undefined; },
    serverAttrs(value): Record<string, string> {
      const css = cardBorderStyle(value);
      return css ? { style: "border:" + css } : {};
    },
  });
  registerDynOptionGroup({
    lane: "r6-p08", key: "scratch_stars", forTypes: L3_CONTAINER_TYPES, packs: ["r6-p08"],
    validate(value) {
      return value === true ? [] : [{ path: "", code: "invalid_scratch_stars", message: "Choose Stars to show stars on reveal." }];
    },
    project(value, node) {
      const dyn = (node.props as { dyn?: { scratch?: unknown } } | undefined)?.dyn;
      return value === true && dyn?.scratch ? true : undefined;
    },
  });
}
