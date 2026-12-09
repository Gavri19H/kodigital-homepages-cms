import type { ThemeButtonDefaults, ThemeCardDefaults } from "../../../../public/leadgen/designs/theme";
import { allControlsOf } from "../engine";
import type { Binding, SpecFile } from "../types";

type FunnelDefaultPath = `button_defaults.${keyof ThemeButtonDefaults}` | `card_defaults.${keyof ThemeCardDefaults}`;

// Paths are relative to the part and this funnel's inline theme_json, respectively.
export const FUNNEL_DEFAULT_TARGETS: Readonly<Record<string, readonly {
  from: string; path: FunnelDefaultPath; clears: readonly string[]; existing: string;
}[]>> = {
  "part-button": [
    { from: "props.dyn.button_look.look", path: "button_defaults.fill",
      clears: ["props.dyn.button_look.look"], existing: "api/src/public/leadgen/designs/theme.ts:714" },
    { from: "design_overrides.buttonBackground", path: "button_defaults.background_role",
      clears: ["design_overrides.buttonBackground"], existing: "api/src/public/leadgen/designs/theme.ts:707" },
    { from: "design_overrides.buttonText", path: "button_defaults.text_role",
      clears: ["design_overrides.buttonText"], existing: "api/src/public/leadgen/designs/theme.ts:708" },
  ],
  "part-card": [
    // The tint/solid options require their colour. The older background preset also paints the card.
    { from: "props.dyn.card_colour.colour", path: "card_defaults.background_role",
      clears: ["props.dyn.card_colour", "props.background"], existing: "api/src/public/leadgen/designs/theme.ts:730" },
    { from: "props.radius", path: "card_defaults.radius",
      clears: ["props.radius"], existing: "api/src/public/leadgen/designs/theme.ts:732" },
    { from: "props.shadow", path: "card_defaults.shadow",
      clears: ["props.shadow"], existing: "api/src/public/leadgen/designs/theme.ts:733" },
  ],
};

const entries = [
  "theme-colours",
  "theme-fonts",
  "theme-header",
  "theme-progress",
  "theme-frame",
  "theme-templates",
  "theme-popups",
  "theme-charts",
  "theme-library",
  "part-defaults",
] as const;

const bindings: Record<string, Binding> = {
  "part-defaults/shapes/corners": {
    kind: "scalar", owner: "theme", key: "K8a-20",
    // Picking a picture clears the exact radius, which otherwise takes precedence.
    path: "dyn.shape.radius_px",
    valueMap: ["Square", "Soft", "Rounded", "Round", "Pill"].map(option => ({
      option, stored: option.toLowerCase(), path: "dyn.shape.corners",
    })),
  },
  "part-defaults/shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px": {
    kind: "scalar", owner: "theme", key: "K8a-20", path: "dyn.shape.radius_px",
    number: { min: 0, max: 48 },
  },
  "part-defaults/shapes/borders": {
    kind: "scalar", owner: "theme", key: "K8a-20", path: "dyn.shape.border",
    valueMap: ["None", "Thin", "Medium", "Thick"].map(option => ({ option, stored: option.toLowerCase() })),
  },
  "part-defaults/motion/btns-5": { kind: "action", action: "replay-motion" },
};

export const spec: SpecFile = {
  lane: "8b",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !Object.hasOwn(bindings, id)),
};
