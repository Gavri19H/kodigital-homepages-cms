import { funnelColourCss, isFunnelColour } from "../../designs/colour";
import { inputCss, switchCss, whole } from "../r6-p03/appearance";
import { baseTokenForRole, isFunnelTokenRole, readButtonStyle, type EffectiveFunnelDesign } from "../../designs/theme";
import type { ThemeDyn } from "../../designs/theme-dyn";
import { defaultFunnelDesign } from "../../designs/default-funnel/tokens";
import { answerGridWidthCss } from "../l3/section-layout";
import { isChoiceType } from "./shared/answer-label";
import { sidePicturePixels, TILE_SIZE_PX } from "./shared/media-markup";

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

// The picked tick is on when the look shows it, or when no look hides it and the theme field is on.
const pickedTick = (field: unknown, tick: unknown) => tick === "show" || (tick !== "hide" && field === true);

// The dynamic page sheet is also used by the Studio preview and Play. The theme's
// classic card rules stay byte-stable. A band with its own tick already marks the
// selection, and a rising photo over a pill already carries its circular crop.
// `tick` = the effective answer_card state.picked.tick look value: "show" / "hide" overrides the theme field.
export function photoCardCss(setting: unknown, tick?: unknown): string {
  const look = record(setting);
  const grid = '.lg-card-grid[data-component-type="ImageCardAnswerGrid"]';
  if (look.picture === "round_pop" && look.label === "pill") {
    return `${grid} > button.lg-card:has(> .lg-card-img)::before{content:none}`;
  }
  if (look.label === "band" && pickedTick(look.selected_tick, tick)) {
    return `${grid}:not([data-r6-answer-picked]) > button.lg-card${picked}:has(> .lg-card-img){` +
      "border-color:transparent;box-shadow:none;background:var(--lg-answer-bg,var(--lg-dyn-role-card_background,#fff))}";
  }
  return "";
}

// With units the display sits inside the proxy. Otherwise it precedes
// the native input or its icon wrapper. Scope each option to its own field.
function liveValueCss(root: string, look: Record<string, unknown>, design: EffectiveFunnelDesign) {
  const live = "[data-l2-live-value]";
  const target = `:is(${root} + .l2-number > ${live},${live}:has(+ ${root},+ .lg-field-box ${root}))`;
  const size = whole(look.live_value_size, 8, 160) ? look.live_value_size + "px" : design.rangeQuestion.valueFontSize;
  const colour = isFunnelColour(look.live_value_colour) ? look.live_value_colour : "text_muted";
  const ink = funnelColourCss(colour, `var(--lg-role-${colour},${baseTokenForRole(design, colour)})`);
  const above = whole(look.live_value_above, 0, 320) ? look.live_value_above + "px" : "var(--lg-space-md)";
  const below = whole(look.live_value_below, 0, 320) ? look.live_value_below + "px" : "var(--lg-space-sm)";
  return `${target}{display:block;margin-block:${above} ${below};text-align:center;font-size:${size};` +
    `font-weight:${design.rangeQuestion.valueFontWeight};line-height:1.2;color:${ink};overflow-wrap:anywhere}` +
    `${target} small{font-size:${design.input.fontSize};font-weight:inherit}` +
    `${target}:has(+ [hidden]){display:none}`;
}

// Size and selected_marker predate dynamic option groups. Read the same fields in the
// public DTO and in Studio, without adding a pack or changing the classic renderer.
export function answerCardCss(
  nodes: unknown, theme: EffectiveFunnelDesign = defaultFunnelDesign, sectionId?: string, themeDyn?: ThemeDyn, tick?: unknown,
): string {
  if (!Array.isArray(nodes)) return "";
  // Copied screens can retain the same question ids. The Studio canvas contains a single section.
  const scope = sectionId ? attr("data-lg-section-id", sectionId) + " " : "";
  let css = "";
  for (const value of nodes) {
    const node = record(value);
    css += answerCardCss(node.children, theme, sectionId, themeDyn, tick);
    if (!node.question_id) continue;
    const root = attr("data-component-type", node.type) + attr("data-question-id", node.question_id);
    const design = record(node.design_overrides);
    const size = record(design.size);
    const props = record(node.props);
    const dyn = record(node.dyn ?? props.dyn);
    // Field icons may be a sibling of the input or a descendant of a
    // composite field. Trust badges and answer media can also arrive at boot.
    if (isFunnelColour(design.iconColor)) {
      const ink = funnelColourCss(design.iconColor);
      if (["TrustBar", "LogoStrip", "TextBlock"].includes(String(node.type))) {
        css += `${root} :is(.lg-trustbar-icon,.lg-badge-icon,.lg-secure-badge-icon){color:${ink}!important}`;
      } else if (node.type === "NameFieldsGroup" || String(node.type).endsWith("Question")) {
        // On the visitor's page the date's box stands deeper beside its icon than in the canvas.
        css += `.lg-field-box:has(${node.type === "DateQuestion" ? "" : "> "}${root}) > .lg-field-icon,${root} .lg-field-icon{color:${ink}!important}`;
      }
    }
    if (node.type === "ContinueButton") {
      const fill = record(dyn.button_look).disabled_fill;
      if (isFunnelColour(fill)) {
        const ink = readButtonStyle(theme)?.fill === "outline" ? ";--lg-outline-ink:initial!important" : "";
        css += `${root}:is(:disabled,[aria-disabled="true"]){opacity:1!important;background:${funnelColourCss(fill)}!important${ink}}`;
      }
      continue;
    }
    if (node.type === "EmailInputQuestion" || node.type === "FreeTextQuestion" || node.type === "PhoneInputQuestion") {
      css += inputCss(root, record(dyn.field_appearance));
      continue;
    }
    if (node.type === "NumberInputQuestion" || node.type === "CurrencyInputQuestion" || node.type === "NumberRangeQuestion") {
      // Keep the value separate from unit labels, switch text and the optional readout.
      // The proxy inputs are rebuilt on every change of unit, including split feet/inches.
      const field = record(dyn.field_appearance);
      const size = whole(field.number_size, 16, 160) ? `font-size:${field.number_size}px!important;` : "";
      const colour = isFunnelColour(field.number_colour) ? `color:${funnelColourCss(field.number_colour)}!important;` : "";
      if (size || colour) {
        const digits = node.type === "NumberRangeQuestion"
          ? `${scope}${root} :is(.lg-range-value,.lg-range-handle-value,.lg-range-from,.lg-range-to)`
          : `${scope}:is(input${root},${root} input.lg-input,${root} + .l2-number .l2-digits input)`;
        css += `${digits}{${size}${colour}}`;
        if (colour) css += `${digits}::placeholder{${colour}opacity:1}`;
      }
    }
    if (node.type === "NumberInputQuestion") {
      if (dyn.live_value === true) css += liveValueCss(root, record(dyn.field_appearance), theme);
      if (dyn.units) css += switchCss(root, record(dyn.field_appearance));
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
    // The card's inline choice_text alignment is horizontal for a column. In a row that axis is vertical, so "Left" would mean the top
    // edge. Rows: the lists with their "Other" card, a Buttons answer unless its media stands on top, any answer with media beside its words.
    const media = record(dyn.answer_media);
    const { place } = media, own = "button[data-lg-choice]", withMedia = ":has(> :is(.lg-l2-media,.lg-card-icon:not(:empty),.lg-card-img))", list = look.look === "picture_right" ? '[data-l2-look="picture_right"]' : look.look === "list_circles" || look.look === "list_ticks" ? "" : undefined;
    const rows = list !== undefined ? [`${list} > ${own}`, `${list} > button[data-lg-other-trigger]`] : record(dyn.multi_style).buttons === true ? [` > ${own}${place === "top" || place === "background" ? `:not(${withMedia})` : ""}`]
      : (place === "left" || place === "right") && !record(dyn.answer_style).look ? [` > ${own}${withMedia}`] : [];
    if (record(props.choice_text).align || choices.some(item => record(record(item).style).align)) css += rows.map(row => `${root}${row}{align-items:center!important}`).join("");
    // Beside a picture on the right the words fill their own column, and Center or Right moves each line inside it. Left draws as nothing
    // stored. No !important on the words: an alignment stored as a look goes first.
    const partAlign = record(props.choice_text).align;
    if (look.look === "picture_right" && [partAlign, ...choices.map(item => record(record(item).style).align)].some(align => align === "center" || align === "right")) {
      const beside = `${root}[data-l2-look="picture_right"][data-l2-look]`, answer = `${beside} > button:is(.lg-btn-answer,.lg-card)[data-lg-choice]:not([hidden])`;
      css += `${answer}{justify-items:stretch}${answer} > :is(.lg-card-title,.lg-tscard-title,.lg-card-desc,.lg-tscard-subtitle,.lg-l2-sub){text-align:inherit}`;
      if (partAlign === "center" || partAlign === "right") css += `${beside} > button[data-lg-other-trigger]:not([hidden]){justify-content:${partAlign === "right" ? "flex-end" : "center"}}`;
    }
    // Order 220: the theme's Pill or Band under a picture stands in the middle (l5/card-look.ts); a stored Left or Right moves it.
    // Auto margins work in every arrangement of the card. An answer style of the part's own draws its own label.
    const label = record(themeDyn?.card_look).label;
    if (node.type === "ImageCardAnswerGrid" && (label === "pill" || label === "band") && !record(dyn.answer_style).look) {
      if (label === "pill" && media.tile_size === "fill_row") {
        css += `${scope}${root}.lg-card-grid[data-l2-tile=fill_row] > button.lg-card[data-lg-choice] > .lg-card-img + .lg-card-title{width:fit-content;padding-inline:0}`;
      }
      const move = (align: unknown) => (label === "pill"
        ? `margin-inline:${align === "left" ? "0 auto" : align === "right" ? "auto 0" : "auto"}`
        : `justify-content:${align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center"}`) + `;text-align:${String(align)}`;
      const aligned = (value: unknown) => value === "left" || value === "center" || value === "right" ? value : undefined;
      const all = aligned(partAlign) ?? "center";
      const words = (answer: string) => `${scope}${root} > ${answer} > .lg-card-img + .lg-card-title`;
      if (all !== "center") css += `${words(".lg-card")}{${move(all)}}`;
      for (const item of choices.map(record)) {
        const one = aligned(record(item.style).align);
        if (one && one !== all) css += `${words(`.lg-card${attr("data-lg-choice", item.value)}`)}{${move(one)}}`;
      }
    }
    if (record(dyn.answer_style).look === "round_pop") {
      // Focus has its own outline. The transparent border must not shrink the photo.
      css += `${root}[data-r6-answer-look="round_pop"]:not(.lg-error) > button[data-lg-choice][aria-checked="false"]:not(${picked}){border-width:0!important}`;
    }
    if (isFunnelColour(design.iconColor)) {
      css += `${button} > [data-l2-media=icon]{color:${funnelColourCss(design.iconColor)}!important}`;
    }
    if (node.type !== "ButtonAnswerGroup" && isFunnelColour(design.buttonBackground)) {
      css += `${button}${picked}{background:var(--lg-answer-bg,${funnelColourCss(design.buttonBackground)})}`;
    }
    const cardWidth = whole(look.card_width, 8, 640) ? look.card_width : undefined;
    const cardHeight = whole(look.card_height, 8, 640) ? look.card_height : undefined;
    // With independent card dimensions a fixed preset still belongs to the picture.
    // Otherwise keep the original exact-width wrapping and its content-box border.
    const sizedCard = cardWidth || cardHeight;
    const preset = media.tile_size;
    const pictureWidth = sizedCard && (preset === "small" || preset === "medium" || preset === "large")
      ? TILE_SIZE_PX[preset] : undefined;
    const tileWidth = whole(media.tile_width, 8, 640) ? media.tile_width : pictureWidth;
    const tileHeight = whole(media.tile_height, 8, 640) ? media.tile_height : undefined;
    if (node.type === "ImageCardAnswerGrid" && label === "band" && !record(dyn.answer_style).look &&
        !sizedCard && !media.tile_size && !tileWidth && !tileHeight) {
      css += `${scope}${root} > .lg-card > .lg-card-img{align-self:center!important;justify-self:center!important}`;
    }
    if (look.look !== "picture_right" && (tileWidth || tileHeight)) {
      const tile = (sizedCard ? scope : "") + button + ":has(> :is(.lg-card-img,[data-l2-media=picture]))";
      const image = tile + " > :is(.lg-card-img,[data-l2-media=picture])";
      if (tileWidth && !sizedCard) css += `${tile}{width:${tileWidth}px!important;box-sizing:content-box!important;justify-self:center;max-width:100%}`;
      if (cardHeight && !cardWidth && tileWidth) css += `${tile}{width:fit-content!important;justify-self:center;max-width:100%}`;
      if (sizedCard) css += `${image}{align-self:center;justify-self:center!important}`;
      const size = [tileWidth && `width:${tileWidth}px!important`, tileHeight && `height:${tileHeight}px!important`].filter(Boolean).join(";");
      css += `${image}{${size};max-height:none!important;max-width:100%;flex:none;padding:0;margin:0;box-sizing:border-box}` +
        `${tile} > [data-l2-media=picture] > img{width:100%;height:100%}`;
    }
    const width = whole(look.picture_width, 8, 320) ? look.picture_width : undefined;
    const heightPx = whole(look.picture_height, 8, 320) ? look.picture_height : undefined;
    const customPhoto = width !== undefined || heightPx !== undefined;
    if ((look.look === "picture_right" && (dyn.answer_media || customPhoto)) ||
        (customPhoto && (media.place === "right" || media.place === "left") && !media.tile_size && !tileWidth && !tileHeight)) {
      const px = sidePicturePixels(media.size);
      const photo = ":is(.lg-card-img,[data-l2-media=picture])";
      css += `${button} > ${photo}{width:${width ?? px}px!important;height:${heightPx ?? px}px!important;max-height:none!important;margin:0!important}`;
      if (customPhoto) {
        const fit = record(dyn.answer_style).fit === "contain" ? "contain" : "cover";
        css += `${button} > .lg-card-img,${button} > [data-l2-media=picture] > img{width:100%;height:100%;object-fit:${fit}!important}`;
      }
      if (media.bleed === true) css += `${button}:has(> ${photo}){padding-block:0!important;padding-right:0!important;overflow:hidden}`;
    }
    const ownSizes: string[] = [];
    const ownMarkers: string[] = [];
    const ownFilled: string[] = [];
    const ownMarks: string[] = [];
    for (const item of choices) {
      const choice = record(item);
      const style = record(choice.style);
      if (style.size === undefined && !style.selected_marker) continue;
      const selector = attr("data-lg-choice", choice.value);
      if (style.size !== undefined) ownSizes.push(selector);
      if (style.selected_marker) ownMarkers.push(selector);
      if (style.selected_marker === "wash") ownFilled.push(selector);
      if (style.selected_marker === "mark") ownMarks.push(selector);
    }
    const exact = whole(look.min_height, 24, 320) ? look.min_height : undefined;
    const height = exact ?? (size.height === "small" ? 52 : size.height === "medium" ? 68 : size.height === "large" ? 96 : undefined);
    if (height && !cardHeight) {
      const sized = ownSizes.length ? button + `:not(${ownSizes.join(",")})` : button;
      css += `${sized}{box-sizing:border-box;min-height:${height}px!important}`;
      if (exact) css += `${sized}{height:auto!important;padding-block:0!important;white-space:normal;overflow-wrap:anywhere}`;
    }
    // Apply the outer dimensions last, including to dynamically populated vehicle slots.
    // The grid track still caps the width on narrow screens. A fixed height supersedes the minimum.
    const cardColour = isFunnelColour(look.card_colour) ? funnelColourCss(look.card_colour) : undefined;
    if (cardWidth || cardHeight || cardColour) {
      const card = scope + root + " > button:is([data-lg-choice],[data-lg-other-trigger],[data-lg-vslot])";
      if (cardWidth) css += answerGridWidthCss(scope + root) +
        `${card}{box-sizing:border-box!important;width:${cardWidth > 300 ? `min(${cardWidth}px,100cqi)` : `${cardWidth}px`}!important;min-width:0;max-width:100%;justify-self:center}`;
      if (cardHeight) css += `${card}{box-sizing:border-box!important;height:${cardHeight}px!important;min-height:0!important;padding-block:0}`;
      if (cardColour) {
        // Only a filled selection replaces the surface. A row's own marker overrides
        // the part, which in turn overrides the theme, including its outline ring.
        const themeMark = readButtonStyle(theme)?.selected === "mark" ||
          (node.type === "ImageCardAnswerGrid" && pickedTick(themeDyn?.card_look?.selected_tick, tick));
        const marker = props.selected_marker ?? record(dyn.field_appearance).marker ?? record(dyn.answer_style).picked ??
          record(dyn.multi_style).picked_look ?? record(dyn.binary_look).picked ?? (themeMark ? "mark" : themeDyn?.motion?.selected);
        let state = `:not(${picked})`;
        if (marker === "mark" || marker === "outline" || marker === "tick") {
          state = ownFilled.length ? `:not(${picked}:is(${ownFilled.join(",")}))` : "";
        } else if (ownMarks.length) {
          state = `:is(${state},${ownMarks.join(",")})`;
        }
        // Outrank the picture marker and picked-colour pack without changing their shared rules.
        css += `:is(#lg-funnel-root,.lg-preview) ${card}${state}{background-color:var(--lg-answer-bg,${cardColour})!important}`;
      }
    }
    if (look.no_border === true) css += `${root}:not(.lg-error) > button[data-lg-choice]:not(${picked}){border:none!important}`;
    const radius = look.corner_radius;
    if (typeof radius === "number" && Number.isInteger(radius) && radius >= 0 && radius <= 48) {
      css += `${button}{border-radius:${radius}px!important}`;
    } else if (look.look === "pills" && !look.car_look && !design.corners) {
      // The shared attribute deliberately omits the default button layout.
      // An explicit pill still needs round ends under square-corner themes.
      css += `${button}{border-radius:999px!important}`;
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
