import { escapeHtml } from "../../../../editor/sanitize";
import { isVehicleSource } from "../../../../leadgen/vehicles/props";
import { funnelColourCss, isFunnelColour, ownColourInk, type FunnelColour } from "../../designs/colour";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { answerStyleCss, PICTURE_LOOKS, type PictureLook } from "./answer-style-css";

// P01 answer looks (KR6-P01-06 … KR6-P01-12): one optional group on Choice and Picture answers, props.dyn.answer_style.
// Absent on every saved part; each field is drawn only by this group's server attributes and the lazy "r6-p01" pack.
export const ANSWER_STYLE_KEY = "answer_style";
export const ANSWER_STYLE_PACK = "r6-p01";
export const ANSWER_STYLE_TYPES = ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid"] as const;
export const CHOICE_TYPES: readonly string[] = ["ButtonAnswerGroup", "IconCardAnswerGrid"];
export { PICTURE_LOOKS, type PictureLook };

export interface AnswerStyle {
  look?: "tall_cards" | PictureLook;
  picked?: "outline";
  fit?: "cover" | "contain";
  subtitles?: false;
  search?: true;
  picked_colour?: FunnelColour;
  band_colour?: FunnelColour;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function dynOf(node: Record<string, unknown>): Record<string, unknown> | undefined {
  const props = node.props;
  return isRecord(props) && isRecord(props.dyn) ? props.dyn : undefined;
}

// Reads a stored group. An empty group (left by clearing the last setting) is valid and draws nothing.
export function readAnswerStyle(raw: unknown, node: Record<string, unknown>, issues: DynIssue[] = []): AnswerStyle | undefined {
  const bad = (path: string, message: string) => issues.push({ path, code: "invalid_answer_style", message });
  if (!isRecord(raw)) {
    bad("", "Choose the answer look settings or clear them.");
    return undefined;
  }
  const type = node.type;
  const picture = type === "ImageCardAnswerGrid";
  const choice = CHOICE_TYPES.includes(String(type));
  if (isVehicleSource(node.props)) {
    if (Object.keys(raw).length) bad("", "Car-database questions use the car look.");
    return undefined;
  }
  const style: AnswerStyle = {};
  const otherLook = isRecord(dynOf(node)?.choice_look) ? (dynOf(node)!.choice_look as Record<string, unknown>).look : undefined;
  for (const [key, value] of Object.entries(raw)) {
    switch (key) {
      case "look":
        if (otherLook !== undefined) bad(key, "This part already uses another look. Pick one look only.");
        else if (choice && value === "tall_cards") style.look = value;
        else if (picture && PICTURE_LOOKS.some(look => look === value)) style.look = value as PictureLook;
        else bad(key, "Pick a look from the pictures for this part.");
        break;
      case "picked": {
        const props = isRecord(node.props) ? node.props : {};
        if (props.selected_marker !== undefined) bad(key, "This part already has a picked answer look. Pick one only.");
        else if (value === "outline") style.picked = value;
        else bad(key, "Choose Outline, or clear the setting.");
        break;
      }
      case "fit":
        if (!choice) bad(key, "Picture fit here is for Choice answers. Picture answers use their own Picture fit.");
        else if (value === "cover" || value === "contain") style.fit = value;
        else bad(key, "Choose Fill and crop or Show whole picture.");
        break;
      case "subtitles":
        if (type !== "IconCardAnswerGrid" && !picture) bad(key, "Buttons show the small line through the answer layout.");
        else if (value === false) style.subtitles = value;
        else bad(key, "Turn the small line off, or clear the setting.");
        break;
      case "search":
        if (!picture) bad(key, "The search box is for picture answers.");
        else if (value === true) style.search = value;
        else bad(key, "Turn the search box on, or clear the setting.");
        break;
      case "picked_colour":
      case "band_colour":
        if (!picture) bad(key, "This colour is for picture answers.");
        else if (isFunnelColour(value)) style[key] = value;
        else bad(key, "Choose a theme colour.");
        break;
      default:
        bad(key, "This answer look setting does not exist.");
    }
  }
  return Object.keys(style).length ? style : undefined;
}

function role(name: FunnelColour): string {
  return funnelColourCss(name, "var(--lg-primary,#1b3a5c)");
}

export function answerStyleAttrs(style: AnswerStyle | undefined): Record<string, string> {
  if (!style) return {};
  const attrs: Record<string, string> = {};
  if (style.look) attrs["data-r6-answer-look"] = style.look;
  if (style.picked) attrs["data-r6-answer-picked"] = style.picked;
  if (style.fit) attrs["data-r6-fit"] = style.fit;
  if (style.subtitles === false) attrs["data-r6-hide-subtitles"] = "";
  if (style.search) attrs["data-r6-search"] = "";
  const vars: string[] = [];
  if (style.picked_colour) {
    attrs["data-r6-picked-colour"] = style.picked_colour;
    const ink = ownColourInk(style.picked_colour) ?? `var(--lg-dyn-ink-on-${style.picked_colour},inherit)`;
    vars.push(`--lg-r6-picked:${role(style.picked_colour)}`, `--lg-r6-picked-ink:${ink}`);
  }
  if (style.band_colour) {
    attrs["data-r6-band"] = style.band_colour;
    vars.push(`--lg-r6-band:${role(style.band_colour)}`);
    const ink = ownColourInk(style.band_colour);
    if (ink) vars.push(`--lg-r6-band-ink:${ink}`);
  }
  if (vars.length) attrs.style = vars.join(";");
  return attrs;
}

export const SEARCH_BOX = '<label class="lg-r6-picture-search"><input class="lg-input" type="search" data-r6-picture-filter ' +
  'aria-label="Search the answers" placeholder="Search"></label>';

// Answers whose own row stores a picked look keep it (choice > part > theme).
export function ownMarkerChoices(node: Record<string, unknown>): Set<string> {
  const own = new Set<string>();
  if (!Array.isArray(node.choices)) return own;
  for (const choice of node.choices) {
    if (isRecord(choice) && isRecord(choice.style) && choice.style.selected_marker !== undefined) own.add(String(choice.value));
  }
  return own;
}

export const answerStyleGroup: DynOptionGroupDef = {
  lane: "r6-p01",
  key: ANSWER_STYLE_KEY,
  forTypes: ANSWER_STYLE_TYPES,
  packs: [],
  valuePacks: value => (isRecord(value) && Object.keys(value).length ? [ANSWER_STYLE_PACK] : []),
  validate(value, node) {
    const issues: DynIssue[] = [];
    if (isRecord(value) && !Object.keys(value).length) return issues;
    readAnswerStyle(value, node, issues);
    return issues;
  },
  project: (value, node) => readAnswerStyle(value, node),
  serverAttrs: (value, node) => answerStyleAttrs(readAnswerStyle(value, node)),
  // Studio canvas and preview pane run no pack: draw its stylesheet, search box and answer-level markers here.
  previewMarkup(value, node, html) {
    const style = readAnswerStyle(value, node);
    if (!style) return html;
    const own = style.picked ? ownMarkerChoices(node) : new Set<string>();
    let drawn = own.size ? html.replace(/(<button\b[^<>]*\sdata-lg-choice="([^"]*)")/g,
      (tag: string, opening: string, key: string) => {
        const match = [...own].some(value => escapeHtml(value) === key);
        return match ? opening + " data-r6-own-marker" : tag;
      }) : html;
    if (style.search) {
      drawn = drawn.replace(/(<div\b[^<>]* data-component-type="ImageCardAnswerGrid"[^<>]*>)/, `$1${SEARCH_BOX}`);
    }
    // Keep the grid's sibling order intact for the theme's spacing rules.
    return drawn.replace(/(<(?:div|fieldset)\b[^>]*>)/, (_, open) => open + `<style data-r6-answer-style>${answerStyleCss}</style>`);
  },
};
