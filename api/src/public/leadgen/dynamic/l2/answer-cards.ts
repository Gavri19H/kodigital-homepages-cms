import { isFunnelTokenRole } from "../../designs/theme";
import { isChoiceType } from "./shared/answer-label";
import { sidePicturePixels } from "./shared/media-markup";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

// These rules are also embedded in a style element. Escape both CSS and HTML delimiters.
function attr(name: string, value: unknown): string {
  const escaped = String(value).replace(/[^a-zA-Z0-9_-]/gu, ch => "\\" + ch.codePointAt(0)!.toString(16) + " ");
  return `[${name}="${escaped}"]`;
}

const picked = ':is(.lg-selected,[aria-checked="true"],[aria-pressed="true"],[data-selected="true"])';
const words = ":is(.lg-btn-label,.lg-card-title,.lg-card-desc,.lg-tscard-title,.lg-tscard-subtitle,.lg-l2-sub,.lg-answer-label)";
const brand = "var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary,#1b3a5c)))";

// The dynamic page sheet is also used by the Studio preview and Play. The theme's
// classic card rules stay byte-stable. A band with its own tick already marks the
// selection, and a rising photo over a pill already carries its circular crop.
export function photoCardCss(setting: unknown): string {
  const look = record(setting);
  const grid = '.lg-card-grid[data-component-type="ImageCardAnswerGrid"]';
  if (look.picture === "round_pop" && look.label === "pill") {
    return `${grid} > button.lg-card:has(> .lg-card-img)::before{content:none}`;
  }
  if (look.label === "band" && look.selected_tick === true) {
    return `${grid}:not([data-r6-answer-picked]) > button.lg-card${picked}:has(> .lg-card-img){` +
      "border-color:transparent;box-shadow:none;background:var(--lg-answer-bg,var(--lg-dyn-role-card_background,#fff))}";
  }
  return "";
}

// Size and selected_marker predate dynamic option groups. Read the same fields in the
// public DTO and in Studio, without adding a pack or changing the classic renderer.
export function answerCardCss(nodes: unknown): string {
  if (!Array.isArray(nodes)) return "";
  let css = "";
  for (const value of nodes) {
    const node = record(value);
    css += answerCardCss(node.children);
    if (!node.question_id) continue;
    const root = attr("data-component-type", node.type) + attr("data-question-id", node.question_id);
    const design = record(node.design_overrides);
    const size = record(design.size);
    const props = record(node.props);
    const dyn = record(node.dyn ?? props.dyn);
    if (node.type === "NumberInputQuestion") {
      // The converted inputs are siblings of the hidden native field. Only
      // the single-value proxy takes its preset. Feet and inches keep 80px.
      const width = size.width === "s" ? 84 : size.width === "m" ? 140 : size.width === "l" ? 200 : undefined;
      if (dyn.units && record(dyn.field_appearance).look === "underline") {
        const digits = root + " + .l2-number[data-unit-position=beside] .l2-digits";
        if (width) css += `${digits} input[data-l2-proxy=value]{flex-basis:${width}px;width:${width}px}`;
        // Box height on the hidden source cannot size the converted cm, ft and in inputs.
        // Remove the ordinary field padding and leading so the line sits just below the digits.
        const height = size.height === "small" ? 48 : size.height === "medium" ? 56 : size.height === "large" ? 64
          : size.width === "s" ? 52 : undefined;
        if (height) css += `${digits} input.lg-input{box-sizing:border-box;height:${height}px;min-height:0;padding-block:0;line-height:1}`;
      }
      continue;
    }
    if (node.type === "DropdownQuestion" || node.type === "SearchableDropdownQuestion") {
      if (size.width) css += `${root},${root} select.lg-dropdown,.lg-field-boxed:has(> ${root}){box-sizing:border-box;max-width:100%;min-width:0}`;
      const width = size.width === "s" ? 140 : size.width === "m" ? 200 : size.width === "l" ? 280 : undefined;
      if (width) css += `${root},${root} select.lg-dropdown{display:block;width:${width}px!important;margin-inline:auto}`;
      // Large box text needs the same breathing room as a 16px label on the large preset.
      if (size.height === "large") {
        const box = `select${root}[data-lg-box-size]:not([hidden]),${root}[data-lg-box-size] select.lg-dropdown:not([hidden])`;
        css += `${box}{min-height:calc(1em + 50px)!important;padding-block:0!important}`;
        // The touch theme uses base-select. Its selected text is a flex item until the
        // width preset switches it to block. Restore that alignment only for this picker.
        css += "@media(pointer:coarse){@supports (appearance:base-select) and (not ((-webkit-touch-callout:none) or (font:-apple-system-body))){" +
          `${box}{display:flex;align-items:center}` +
          `:is(${box}):is([data-l1-align=centre],[data-l1-align=centre] *){justify-content:center;padding-inline:40px}}}`;
      }
      continue;
    }
    if (!isChoiceType(node.type) && node.type !== "TwoButtonYesNo") continue;
    const look = record(dyn.choice_look);
    const button = root + " > button[data-lg-choice]";
    const choices = node.type === "TwoButtonYesNo"
      ? [{ value: true, style: props.yesStyle }, { value: false, style: props.noStyle }]
      : Array.isArray(node.choices) ? node.choices : [];
    // The card's inline choice_text alignment is horizontal for a column of photo
    // and text. In the right-picture grid that axis is vertical. The shared look
    // already centres cards with no inline alignment.
    if (look.look === "picture_right" && (record(props.choice_text).align || choices.some(item => record(record(item).style).align))) {
      css += `${root}[data-l2-look="picture_right"] > button[data-lg-choice]{align-items:center!important}`;
    }
    if (record(dyn.answer_style).look === "round_pop") {
      // Focus has its own outline. The transparent border must not shrink the photo.
      css += `${root}[data-r6-answer-look="round_pop"]:not(.lg-error) > button[data-lg-choice][aria-checked="false"]:not(${picked}){border-width:0!important}`;
    }
    if (look.look === "picture_right" && dyn.answer_media) {
      const media = record(dyn.answer_media);
      const px = sidePicturePixels(media.size);
      const photo = ":is(.lg-card-img,[data-l2-media=picture])";
      css += `${button} > ${photo}{width:${px}px!important;height:${px}px!important;max-height:none!important;margin:0!important}`;
      if (media.bleed === true) css += `${button}:has(> ${photo}){padding-block:0!important;padding-right:0!important;overflow:hidden}`;
    }
    const ownSizes: string[] = [];
    const ownMarkers: string[] = [];
    const ownFilled: string[] = [];
    for (const item of choices) {
      const choice = record(item);
      const style = record(choice.style);
      if (style.size === undefined && !style.selected_marker) continue;
      const selector = attr("data-lg-choice", choice.value);
      if (style.size !== undefined) ownSizes.push(selector);
      if (style.selected_marker) ownMarkers.push(selector);
      if (style.selected_marker === "wash") ownFilled.push(selector);
    }
    const height = size.height === "small" ? 52 : size.height === "medium" ? 68 : size.height === "large" ? 96 : undefined;
    if (height) {
      const sized = ownSizes.length ? button + `:not(${ownSizes.join(",")})` : button;
      css += `${sized}{box-sizing:border-box;min-height:${height}px!important}`;
    }
    if (look.no_border === true) css += `${root}:not(.lg-error) > button[data-lg-choice]:not(${picked}){border:none!important}`;
    const radius = look.corner_radius;
    if (typeof radius === "number" && Number.isInteger(radius) && radius >= 0 && radius <= 48) {
      css += `${button}{border-radius:${radius}px!important}`;
    }
    if (look.shadow === "none" || look.shadow === "soft") {
      const shadow = look.shadow === "soft" ? "0 2px 10px rgb(28 47 77 / .12)" : "none";
      // The first choice receives focus on entry. Keyboard focus uses outline.
      css += `${button}:not(${picked}){box-shadow:${shadow}!important}`;
    }
    if (look.look === "list_circles" && look.circle_size) {
      css += `${button}::before{width:var(--lg-circle-size)!important;height:var(--lg-circle-size)!important}`;
    }

    const inherited = ownMarkers.length ? button + `:not(${ownMarkers.join(",")})` : button;
    const fill = ownFilled.map(selector => button + selector);
    if (props.selected_marker === "wash") fill.push(inherited);
    const colour = design.buttonBackground;
    const base = isFunnelTokenRole(colour) ? `var(--lg-dyn-role-${colour},var(--lg-role-${colour},${brand}))` : brand;
    const ink = `var(--lg-r6-picked,var(--multi-picked,var(--lg-sel-bg,${base})))`;
    if (fill.length) {
      const selected = (fill.length === 1 ? fill[0] : `:is(${fill.join(",")})`) + picked;
      css += `${selected}{--lg-picked-fill:${ink};background:var(--lg-picked-fill)!important;color:#fff!important;border-color:var(--lg-picked-fill)!important;box-shadow:none!important}` +
        `${selected} > ${words}{background:transparent!important;color:#fff!important}`;
    }
    if (props.selected_marker === "mark" && node.type === "ImageCardAnswerGrid") {
      css += `${inherited}${picked}{border-color:transparent!important;box-shadow:none!important;background:var(--lg-answer-bg,var(--lg-dyn-role-card_background,#fff))!important}` +
        `${inherited}${picked} > .lg-card-check{background:${ink}!important}`;
    }
  }
  return css;
}
