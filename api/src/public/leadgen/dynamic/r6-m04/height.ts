// M04 — a part's height (design_overrides.size.height: "small" | "medium" | "large" | { custom_px }) drawn on the
// visitor page, the Studio canvas and Play for every part type the classic renderer does not size itself.
// Server-side only (no visitor JS, no pack): the part's own markup gets one min-height on its hydration root.
// A part without the value renders byte-identically (the function returns the html it was given).
import { THEME_RECORD_FIELD_HEIGHT_TO_MIN_HEIGHT, fieldPaddingBlockForPx } from "../../designs/theme";

// presets.ts already applies design_overrides.size.height to these types (sizeStyleEntries call sites; the Studio's
// own SIZE_CONSUMING_TYPES list, ui-section-studio.ts). They keep their classic drawing untouched.
export const CLASSIC_SIZED_TYPES: ReadonlySet<string> = new Set([
  "FreeTextQuestion", "NumberInputQuestion", "EmailInputQuestion", "PhoneInputQuestion", "DateQuestion", "ZIPInputQuestion",
  "CurrencyInputQuestion", "AddressAutocompleteQuestion", "ButtonAnswerGroup", "TwoButtonYesNo", "IconCardAnswerGrid",
  "ImageCardAnswerGrid", "MultiChoiceCardGroup", "DropdownQuestion", "SearchableDropdownQuestion",
]);

// The save validator's height range (content-schema.ts SIZE_HEIGHT_CUSTOM_PX_MIN/MAX, SIZE_GRID_PX).
export const HEIGHT_PX_MIN = 4;
export const HEIGHT_PX_MAX = 600;
export const HEIGHT_PX_GRID = 4;

export function snapHeightPx(px: number): number {
  return Math.max(HEIGHT_PX_MIN, Math.min(HEIGHT_PX_MAX, Math.round(px / HEIGHT_PX_GRID) * HEIGHT_PX_GRID));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The CSS length a stored height draws, or undefined when the part has none (or a value no renderer reads). */
export function partHeightCss(node: { design_overrides?: unknown }): string | undefined {
  const overrides = node.design_overrides;
  const size = isRecord(overrides) ? overrides["size"] : undefined;
  const height = isRecord(size) ? size["height"] : undefined;
  if (typeof height === "string") {
    return Object.prototype.hasOwnProperty.call(THEME_RECORD_FIELD_HEIGHT_TO_MIN_HEIGHT, height)
      ? THEME_RECORD_FIELD_HEIGHT_TO_MIN_HEIGHT[height as keyof typeof THEME_RECORD_FIELD_HEIGHT_TO_MIN_HEIGHT]
      : undefined;
  }
  if (isRecord(height) && typeof height["custom_px"] === "number" && Number.isFinite(height["custom_px"])) {
    return `${snapHeightPx(height["custom_px"])}px`;
  }
  return undefined;
}

// The same hydration-root match withServerAttrs uses (presets.ts): the part's first tag that names its type.
const ROOT_TAG = /<[a-z][^<>]* data-(?:component-type|lg-dyn)="[^"]+"[^<>]*>/;

/** Adds the part's stored height to its hydration root. Unchanged html when the type is classic-sized or unset. */
export function withPartHeight(node: { type?: unknown; design_overrides?: unknown }, html: string): string {
  if (!html || typeof node.type !== "string" || CLASSIC_SIZED_TYPES.has(node.type)) return html;
  const css = partHeightCss(node);
  if (css === undefined) return html;
  // border-box: the stored pixels are the part's whole drawn box, as measured when the edge was dragged.
  const declaration = `min-height:${css};box-sizing:border-box`;
  // Create account's name: a height dragged since T335.1 carries the mark and belongs to each box, not to the group around them.
  const overrides = node.design_overrides as { size: { height: unknown; height_shown?: unknown } };
  if (node.type === "NameFieldsGroup" && overrides.size.height_shown === true && isRecord(overrides.size.height)) {
    const pad = fieldPaddingBlockForPx(Number.parseFloat(css));
    return html.replace(/<input class="lg-input"[^<>]*>/g, tag => withStyle(tag, `${declaration};padding-top:${pad};padding-bottom:${pad}`));
  }
  return html.replace(ROOT_TAG, tag => withStyle(tag, declaration));
}

function withStyle(tag: string, declaration: string): string {
  if (/ style="[^"]*"/.test(tag)) {
    return tag.replace(/ style="([^"]*)"/, (_whole, current: string) =>
      ` style="${current.replace(/;\s*$/, "")}${current.trim() ? ";" : ""}${declaration}"`);
  }
  return tag.replace(/\s*(\/?)>$/, (_end, slash: string) => ` style="${declaration}"${slash ? " /" : ""}>`);
}
