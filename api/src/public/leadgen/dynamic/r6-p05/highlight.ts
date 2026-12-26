import { isTextSizePx, TEXT_WEIGHTS } from "../../components/typography";
import { funnelColourCss, isFunnelColour } from "../../designs/colour";
import { registerDynOptionGroup, type DynIssue } from "../registry";
import { highlightAppearanceCss } from "./highlight-look";

const choices: Record<string, readonly string[]> = {
  number_size: ["large", "extra_large", "huge"],
  number_weight: Object.keys(TEXT_WEIGHTS),
  label_position: ["under", "above", "beside"],
  tile_labels: ["normal", "caps_spaced"],
};

type HighlightStyle = Record<string, string | number>;

// Tile reveal (KR6-P05-11 / 12): absent = All at once, as drawn today. The gap
// exists only with One by one (its absent value is the drawn 0.15 s).
function readStyle(value: unknown, issues?: DynIssue[]): HighlightStyle | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    issues?.push({ path: "", code: "invalid_highlight_style", message: "Choose settings for the highlight number." });
    return;
  }
  const result: HighlightStyle = {};
  const fields = value as Record<string, unknown>;
  for (const [key, setting] of Object.entries(fields)) {
    if (key === "number_size_px") {
      if (isTextSizePx(setting)) result[key] = setting;
      else issues?.push({ path: key, code: "invalid_highlight_style", message: "Choose an exact number size from 8 to 144 px." });
    } else if (key === "tiles_appear" && setting === "one_by_one") result[key] = setting;
    else if (key === "tile_gap_s" && typeof setting === "number" && setting >= 0.1 && setting <= 5) {
      if (fields.tiles_appear === "one_by_one") result[key] = setting;
      else issues?.push({ path: key, code: "invalid_highlight_style", message: "Choose One by one before the gap between tiles." });
    } else if (key === "tile_gap_s") {
      issues?.push({ path: key, code: "invalid_highlight_style", message: "The gap between tiles must be between 0.1 and 5 seconds." });
    } else if (key === "number_colour" && isFunnelColour(setting)) {
      result[key] = setting;
    } else if (Object.hasOwn(choices, key) && typeof setting === "string" && choices[key]!.includes(setting)) {
      result[key] = setting;
    } else {
      issues?.push({ path: key, code: "invalid_highlight_style", message: "Choose a listed highlight style option." });
    }
  }
  return Object.keys(result).length ? result : undefined;
}

function appearance(value: unknown): boolean {
  const style = readStyle(value);
  return !!style && Object.keys(style).some(key => key === "number_colour" || Object.hasOwn(choices, key));
}

export function registerHighlight(): void {
  registerDynOptionGroup({
    lane: "r6-p05", key: "highlight_style", forTypes: ["BigNumber"], packs: [],
    // The tile reveal is drawn server-side; only the number appearance needs the pack's sheet.
    valuePacks: value => appearance(value) ? ["r6-p05-highlight"] : [],
    validate(value) {
      const issues: DynIssue[] = [];
      readStyle(value, issues);
      return issues;
    },
    project: value => readStyle(value),
    serverAttrs(value) {
      const settings = readStyle(value);
      const attrs: Record<string, string> = {};
      if (!settings) return attrs;
      const css: string[] = [];
      const { number_size, number_weight, label_position, tile_labels, number_colour } = settings as Record<string, string | undefined>;
      if (settings.number_size_px !== undefined) css.push("--lg-dyn-number-size:" + settings.number_size_px + "px");
      else if (number_size) {
        const sizes: Record<string, string> = { large: "2rem", extra_large: "2.5rem", huge: "3rem" };
        css.push("--lg-dyn-number-size:" + sizes[number_size]);
      }
      if (number_weight) css.push("--lg-dyn-number-weight:" + TEXT_WEIGHTS[number_weight as keyof typeof TEXT_WEIGHTS]);
      if (label_position) attrs["data-hl-label-position"] = label_position;
      if (tile_labels) attrs["data-hl-tile-labels"] = tile_labels;
      if (isFunnelColour(number_colour)) {
        attrs["data-hl-number-colour"] = number_colour;
        css.push("--hl-number-colour:" + funnelColourCss(number_colour));
      }
      if (css.length) attrs.style = css.join(";");
      return attrs;
    },
    previewMarkup: (value, _node, html) => appearance(value) ? html + "<style>" + highlightAppearanceCss + "</style>" : html,
  });
}

// A screen can enter or a ruled tile can become visible after the page boots.
// CSS starts the reveal when that element actually displays. Counting visible
// siblings keeps a hidden tile from adding an extra interval.
const tileRevealCss = `
@keyframes lg-hl-tile-in { from { opacity:0 } to { opacity:1 } }
[data-hl-reveal] > [data-hl-tile]:not([hidden]) { animation:lg-hl-tile-in .18s ease both; animation-delay:calc(var(--hl-tile-index,0) * var(--hl-tile-gap)) }
${Array.from({ length: 5 }, (_, i) => `[data-hl-reveal] > :nth-child(${i + 2} of [data-hl-tile]:not([hidden])) { --hl-tile-index:${i + 1} }`).join("\n")}
@media (prefers-reduced-motion:reduce) { [data-hl-reveal] > [data-hl-tile]:not([hidden]) { animation:none } }
`;

// Server-drawn on the visitor page, the Studio canvas and Play alike.
export function tileRevealRow(tiles: string, style?: unknown): string {
  const settings = readStyle(style);
  if (settings?.tiles_appear !== "one_by_one") return `<div data-hl-tile-row>${tiles}</div>`;
  const gap = typeof settings.tile_gap_s === "number" ? settings.tile_gap_s : 0.15;
  return `<div data-hl-tile-row data-hl-reveal style="--hl-tile-gap:${gap}s">${tiles}</div><style>${tileRevealCss}</style>`;
}
