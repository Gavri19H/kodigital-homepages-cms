// Look > Templates > Layout in the funnel editor: the settings of ten page elements, each in one place.
// The marks (data-frame-key, data-tplbox-*, data-cta-* …) are those funnel.ts and templates.ts already read and write.
import { escapeHtml } from "../../templates/layout";
import * as frame from "../../../public/leadgen/designs/frames";
import { FUNNEL_TOKEN_ROLES, THEME_RECORD_FONT_NAMES } from "../../../public/leadgen/designs/theme";
import { getFunnelDesign } from "../../../public/leadgen/designs/registry";
import { COLOUR_NAMES } from "../colour-names";
import { MAP_ROWS } from "../../../public/leadgen/look/map/index";
import { clearedByNull } from "../../../public/leadgen/look/write-through";
import { REDIRECT_LOOK_DEFAULTS } from "../../../public/leadgen/redirect/look";
import { enumOptions, iconSelectMarkup, mediaFieldMarkup } from "./shared";

type Words = Readonly<Record<string, string>>;
const SIZES: Words = { s: "Small", m: "Medium", l: "Large" };
const ALIGNS: Words = { left: "Left", center: "Centre", right: "Right" };
const SLOTS: Words = { above_section: "Above the section", below_section: "Below the section", above_header: "Above the header", below_footer: "Below the footer" };
const LIST_STYLES: Words = { unordered: "Bulleted", ordered: "Numbered", check: "Checklist" };

/** Emptied: these go to the server as null (a look taken back), all others are left out of the frame. */
export const TAKEN_BACK: readonly string[] = MAP_ROWS.flatMap(row => clearedByNull(row) ?? []);
const clears = (key: string): string => ` data-el-clear="${TAKEN_BACK.includes(key) ? "null" : "gone"}"`;

const elementField = (label: string, control: string, hint = ""): string =>
  `<div class="form-group"><span class="form-label">${label}</span>${control}${hint && `<span class="lg-el-hint">${hint}</span>`}</div>`;
const options = (words: Words, first = ""): string => first + enumOptions(Object.keys(words), words);
const pick = (label: string, mark: string, words: Words, first = "", hint = ""): string =>
  elementField(label, `<select class="form-select" ${mark} aria-label="${label}">${options(words, first)}</select>`, hint);
/** Two to five fixed choices in a row of an element: the list stays the field, its bar is drawn from it. */
const choice = (label: string, mark: string, words: Words): string => pick(label, `data-bar ${mark}`, words);
const input = (label: string, mark: string, more = "", hint = ""): string =>
  elementField(label, `<input class="form-input" ${mark} aria-label="${label}" ${more}/>`, hint);
const key = (path: string): string => `data-frame-key="${path}"`;
const bar = (label: string, path: string, words: Words | ReadonlyArray<readonly [string, string]>, attribute = "data-frame-key"): string =>
  elementField(label, `<div class="lg-tpl2-seg" role="radiogroup" aria-label="${label}">${(Array.isArray(words) ? words : Object.entries(words)).map(([value, name]) =>
    `<label class="lg-tpl2-seg-item"><input type="radio" name="lg-tpl-seg-${path.replace(/\./g, "-")}" value="${value}" ${attribute}="${path}" data-frame-radio="1" /><span>${name}</span></label>`).join("")}</div>`);
const sw = (label: string, mark: string): string =>
  `<label class="lg-check lg-el-switch"><span>${label}</span><input type="checkbox" ${mark} /></label>`;
/** A switch and what stands under it while it is on. */
const under = (label: string, mark: string, ...settings: string[]): string => `${sw(label, mark)}<div class="lg-el-under">${settings.join("")}</div>`;
const fold = (name: string, ...settings: string[]): string =>
  `<details class="lg-el-fold" data-el-fold><summary>${name}</summary><div>${settings.join("")}</div></details>`;
const pixels = (label: string, path: string, min: number): string =>
  elementField(label, `<span class="lg-el-unit"><input class="form-input" type="number" step="1" min="${min}" placeholder="Auto" ${key(path)}${clears(path)} aria-label="${label}" /><span>px</span></span>`);
const colourBox = (label: string, mark: string, id: string, first: string): string =>
  elementField(label, `<div class="lg-el-colour" data-insp-control="tpl/${id}"><i data-el-spot aria-hidden="true"></i><select class="form-select" data-el-colour ${mark} aria-label="${label}">${first}${
    FUNNEL_TOKEN_ROLES.map(role => `<option value="${role}">${COLOUR_NAMES[role] ?? role}</option>`).join("")}</select></div>`);
/** `follows`: the theme colour it has while nothing is picked. */
const colour = (label: string, path: string, follows?: string): string => colourBox(label, `${key(path)}${follows ? `${clears(path)} data-el-follows="${follows}"` : ""}`, path,
  follows ? `<option value="">Theme: ${COLOUR_NAMES[follows]}</option>` : "");
const media = (label: string, path: string): string => elementField(label, mediaFieldMarkup("data-frame-key", path, label));
const rowMedia = (label: string, name: string): string => elementField(label, mediaFieldMarkup("data-list-field", name, label));

const list = (name: string, add: string, row: string): string => `<div class="lg-el-list" data-tplbox-list="${name}"></div>
  <template data-tplbox-tpl="${name}">${row}</template>
  <button type="button" class="lg-el-add" data-tplbox-add="${name}">${add}</button>`;
/** One entry of a list: a line with picture and name, a press opens its settings. `act` is the mark its buttons share. */
const entry = (mark: string, icon: string, name: string, act: string, moves: boolean, ...settings: string[]): string =>
  `<details class="lg-tplbox-row lg-el-entry" ${mark}><summary><span class="lg-tpl-icon" aria-hidden="true">${icon}</span><span data-el-name="${name}" style="flex:none">${name}</span>
    <span data-el-detail hidden style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--a-faint);font-weight:400"></span></summary>
  <div class="lg-el-body">${settings.join("")}<div class="lg-el-acts">${moves
    ? `<button type="button" class="btn" ${act}-up aria-label="Move up">&#8593;</button><button type="button" class="btn" ${act}-down aria-label="Move down">&#8595;</button>` : ""}
    <button type="button" class="lg-el-remove" ${act}-remove>Remove</button></div></div></details>`;
const lineRemove = (mark: string, what: string): string => `<button type="button" class="lg-el-remove" ${mark} aria-label="Remove ${what}">&#10005;</button>`;

const pages = `<div class="lg-tplbox-pagetarget">${pick("Show on", "data-pt-mode", { all: "Every page", first: "First page only", range: "A page range", list: "Specific pages" })}
  <div class="lg-el-range">From <input class="form-input" type="number" min="1" data-pt-from aria-label="From page" /> to <input class="form-input" type="number" min="1" data-pt-to aria-label="To page" /></div>
  <div class="lg-el-pages"><input class="form-input" data-pt-list placeholder="1, 3" aria-label="Specific pages" /></div></div>`;
const tools = (mark: string, kind: string): string => `<div class="lg-tplbox-toolbar" ${mark}>${[["bold", "B"], ["italic", "I"], ["link", "Link"]].map(([fmt, word]) =>
  `<button type="button" class="btn" ${kind}="${fmt}" aria-label="${fmt === "link" ? "Link" : fmt === "bold" ? "Bold" : "Italic"}">${word}</button>`).join("")}</div>`;
const area = (label: string, mark: string, rows = 3, hint = ""): string => elementField(label, `<textarea class="form-input" rows="${rows}" ${mark} aria-label="${label}"></textarea>`, hint);

const socialRow = `<div class="lg-list-row lg-el-line" data-footer-social-row><input class="form-input" data-footer-social-platform placeholder="Name" aria-label="Social name" />
  <input class="form-input" data-footer-social-url placeholder="https://…" aria-label="Social address" />${lineRemove("data-footer-social-remove", "social link")}</div>`;

function background(): string {
  return `${bar("Style", "background.style", { flat: "Flat", brand: "Brand", brand_gradient: "Brand gradient" })}
  ${colour("Colour", "background.role", "page_background")}
  ${media("Picture", "background.image_media_id")}
  ${elementField("Question card", `<select class="form-select" data-bar data-el-own ${key("section_slot.card")}${clears("section_slot.card")} aria-label="Question card">${options({ bare: "None", card: "Card" }, '<option value="">Template</option>')}</select>`)}
  ${under("Benefit bar", key("benefit_bar.enabled"), `<div class="lg-el-list" data-frame-list="benefit_bar.items"></div>
  <template data-frame-list-tpl="benefit_bar.items"><div class="lg-list-row lg-el-line">${iconSelectMarkup("icon", "Icon")}<input class="form-input" data-list-field="text" placeholder="Benefit" aria-label="Benefit" />${lineRemove("data-remove-list-row", "benefit")}</div></template>
  <button type="button" class="lg-el-add" data-add-list-row="benefit_bar.items">+ Add benefit</button>`)}
  ${fold("Size and place", pixels("Content width", "section_slot.max_width_px", 1), pixels("Phone margin", "mobile.side_margin_px", 0),
    bar("Padding", "section_slot.padding", { none: "None", ...SIZES }))}`;
}

function logo(): string {
  return under("Show header", key("header.enabled"),
    pick("Logo", key("header.logo_source"), { site: "Site logo", manual: "Another image", none: "No logo", cms_fallback: "Standard logo" }),
    `<div data-el-if="logo-file">${media("Logo file", "header.logo_media_id")}</div>`,
    bar("Logo size", "header.logo_size", SIZES),
    `<div data-phone-logo><input type="hidden" ${key("mobile.logo_size")} />${bar("Phone size", "mobile.logo_size", [["", "Same"], ...Object.entries(SIZES)], "data-header-choice")}<span class="lg-el-hint" data-phone-logo-kept hidden></span></div>`,
    bar("Alignment", "header.logo_align", ALIGNS),
    fold("Colours", colour("Background", "header.background_role", "page_background")),
    fold("Size and place", sw("Stays on top", key("header.sticky")), pixels("Row height", "header.row_height_px", frame.HEADER_ROW_MIN_PX)),
    fold("Extras",
      bar("Brand name", "header.brand_name_mode", { show: "Show", none: "None" }),
      input("Own brand name", `${key("header.brand_name")}${clears("header.brand_name")}`, 'maxlength="80" placeholder="Site name"'),
      input("Logo description", `${key("header.logo_alt")}${clears("header.logo_alt")}`, 'maxlength="500"'),
      under("Tagline", 'data-header-toggle="header.tagline"', `<input type="hidden" ${key("header.tagline_source")} />`,
        input("Own tagline", key("header.tagline"), 'placeholder="Site tagline"')),
      under("Secure badge", key("header.secure_badge.enabled"),
        input("Badge text", key("header.secure_badge.text"), `placeholder="${escapeHtml(getFunnelDesign().secureFormBadge.exampleCopy)}"`)),
      sw("Disclosure link", key("header.disclosure_link"))),
    fold("Call button", under("Show button", key("header.cta.enabled"),
      input("Button label", key("header.cta.label")), input("Phone number", key("header.cta.tel")),
      input("Link", key("header.cta.href"), 'placeholder="https://…"', "A link wins over the phone."))));
}

function buttons(conditionRow: string): string {
  return list("cta_slots", "+ Add button", entry("data-cta-row", "☏", "New button", "data-cta", false,
    input("Label", "data-cta-label", 'placeholder="Call now"'), input("Phone number", "data-cta-tel"),
    input("Link", "data-cta-href", 'placeholder="https://…"', "A link wins over the phone."),
    pick("Where", "data-cta-slot", { header_right: "Header (right)", under_header: "Under the header", section_bottom: "Bottom of the section", footer: "Footer" }),
    choice("Alignment", "data-cta-align", ALIGNS),
    `<button type="button" class="lg-el-add" data-cta-cond-toggle aria-expanded="false">+ Add condition</button>
    <div class="lg-tplbox-cond lg-hidden" data-cta-cond-box><span class="form-label"><b class="lg-el-when">when</b></span>
    ${choice("Match", "data-cta-cond-match", { all: "All", any: "Any" })}<div data-cta-cond-rows></div>
    <button type="button" class="lg-el-add" data-cta-cond-add>+ Add condition</button></div>`))
    + `<template data-tplbox-tpl="cta_cond_row">${conditionRow}</template>`;
}

function disclosure(): string {
  return under("Show disclosure", key("disclosure.enabled"),
    pick("Where", key("disclosure.location"), { top_bar: "Bar above the header", header: "In the header", footer: "In the footer (plain text)", modal: "Centred pop-up" }),
    input("Link label", key("disclosure.link_label"), 'placeholder="Advertising Disclosure"'),
    area("Text", key("disclosure.text"), 4, "No text, no link."))
    + fold("More entries", list("disclosure.entries", "+ Add entry", entry("data-disc-entry-row", "§", "New entry", "data-disc-entry", false,
      choice("Where", "data-disc-location", { top: "Top", bottom: "Bottom" }), choice("Shows", "data-disc-mode", { full: "Always", hover: "On hover" }),
      input("Link label", "data-disc-link-label"), choice("Alignment", "data-disc-align", ALIGNS), area("Text", "data-disc-text", 2))));
}

function freeText(): string {
  return list("free_text", "+ Add text", entry("data-ft-entry-row", "¶", "New text", "data-ft-entry", false,
    `<input type="hidden" data-ft-entry-id /><div data-ft-blocks></div><button type="button" class="lg-el-add" data-ft-block-add>+ Add block</button>`,
    pick("Where", "data-ft-slot", SLOTS), choice("Alignment", "data-ft-align", ALIGNS),
    fold("Colour and size", pick("Text size", "data-ft-typo-size", { ...SIZES, xl: "Extra large" }, '<option value="">Theme</option>'),
      colourBox("Text colour", "data-ft-typo-color", "free_text", '<option value="">Theme</option>')),
    fold("Pages", pages)))
    + `<template data-tplbox-tpl="free_text_block"><div class="lg-tplbox-block" data-ft-block-row>${choice("Block", "data-ft-block-type", { paragraph: "Paragraph", heading: "Heading", list: "List" })}
    <div data-ft-heading-level>${pick("Heading level", "data-ft-block-level", { 1: "1", 2: "2", 3: "3", 4: "4" }, '<option value="">Standard (2)</option>')}</div>
    ${choice("List style", "data-ft-block-liststyle", LIST_STYLES)}${tools("data-ft-block-toolbar", "data-ft-fmt")}
    ${area("Text", "data-ft-block-text")}${area("Items", "data-ft-block-items", 3, "One item per line.")}
    <button type="button" class="lg-el-remove" data-ft-block-remove>Remove block</button></div></template>`;
}

function brandLogos(): string {
  return under("Show logos", "data-bl-enabled",
    list("brand_logos.items", "+ Add logo", entry("data-bl-item-row", "⧉", "New logo", "data-bl-item", true,
      rowMedia("Picture", "media_id"), input("Picture address", "data-bl-item-url", 'placeholder="https://…"'),
      input("Description", "data-bl-item-alt", "", "Every logo needs one."), choice("Size", "data-bl-item-size", SIZES))),
    `<button type="button" class="lg-el-add" data-bl-upload-btn>Upload file</button>
    <input type="file" class="lg-hidden" data-bl-upload-input accept="image/svg+xml,image/png,image/jpeg" aria-label="Upload a logo file" /><p class="form-help lg-hidden" data-bl-upload-error role="alert"></p>`,
    pick("Layout", "data-bar data-bl-layout", { row: "Row", grid: "Grid" }, "", "Row is for Desktop. Phones use Grid."),
    pick("Where", "data-bl-slot", SLOTS), choice("Alignment", "data-bl-align", ALIGNS),
    fold("Pages", pages))
    + fold("Trust logos", under("Show trust logos", key("trust_strip.enabled"), bar("Logos from", "trust_strip.source", { site_logo_set: "Site settings", manual: "Brand logos" })));
}

/** For the Save and the preview alike: a colour picked for the page is drawn on phones too, one saved before is not. */
export const PAGE_COLOUR_PICK = "if (el.getAttribute('data-frame-key') === 'background.role' && el.hasAttribute('data-el-colour') && el.value !== '') { return 'phone_' + el.value; }";

/** For the Save and the preview alike: a theme colour picked for a free text is drawn, one saved before goes back as it was. */
export const TEXT_COLOUR_SCRIPT = `
  function textColour(select) {
    var was = select.elColour || ['', ''], now = select.value;
    if (now !== was[0]) { select.elColour = was = [now, now === '' || now.indexOf('own_') === 0 ? now : 'drawn_' + now]; }
    return was[1];
  }`;

/** For the Save and the preview alike. An image saved before stands in the centre whatever its align says: the panel names
 *  that, and its align and caption go back as they were until another is picked or typed. */
export const IMAGE_PLACE_SCRIPT = `
  function imageShown(align) { return align === 'at_left' ? 'left' : align === 'at_right' ? 'right' : 'center'; }
  function imagePlace(row, item) {
    var was = row.elImage || {}, tip = item.tooltip || '';
    if (item.align !== was.shown) { item.align = item.align === 'center' ? 'center' : 'at_' + item.align; }
    else if (was.align) { item.align = was.align; }
    else { delete item.align; }
    if (tip !== '' && (was.wrap || tip !== was.tip)) { item.tooltip_wrap = true; }
  }`;
const PERSONAS: Words = { old_person: "Older person", young_salesman: "Young salesman", young_woman: "Young woman", mid_age_professional: "Mid-age professional",
  friendly_advisor: "Friendly advisor", senior_expert: "Senior expert", casual_millennial: "Casual millennial", warm_grandmother: "Warm grandmother" };
function images(): string {
  return list("images", "+ Add image", entry("data-img-item-row", "▣", "New image", "data-img-item", true,
    `<input type="hidden" data-img-item-id />`, rowMedia("Picture", "media_id"), input("Picture address", "data-img-item-url", 'placeholder="https://…"'),
    input("Description", "data-img-item-alt", "", "Every image needs one."),
    fold("AI portrait", pick("Person", "data-img-item-persona", PERSONAS, '<option value="">Choose a person</option>'),
      `<button type="button" class="btn" data-img-item-generate>Generate</button><p class="form-help lg-hidden" data-img-item-gen-error role="alert"></p>`),
    pick("Where", "data-img-item-slot", SLOTS), choice("Size", "data-img-item-size", SIZES), choice("Alignment", "data-img-item-align", ALIGNS).replace('value="center"', 'value="center" selected'),
    fold("Pages", pages), fold("More", input("Hover caption", "data-img-item-tooltip"))));
}

function back(): string {
  return `${pick("Look", key("back.style"), frame.FRAME_BACK_STYLE_LABELS)}
  <div class="lg-el-back">${pick("Where", key("back.position"), { ...frame.FRAME_BACK_POSITION_LABELS, beside_progress: "Beside the progress" })}
  ${input("Label", key("back.label"))}
  ${fold("More", sw("First screen too", key("back.history_fallback")), '<span class="lg-el-hint">Goes to the page before the funnel.</span>')}</div>`;
}

const BLOCKS: Words = { about_paragraph: "Company details", link_row: "Link row", disclosure: "Disclosure", logo: "Logo", address: "Address", socials: "Social links", heading: "Heading", list: "List", divider: "Divider line" };
function footer(): string {
  const block = entry("data-footer-block-row", "▂", "New block", "data-footer-block", true,
    pick("Block", "data-footer-block-type", BLOCKS),
    tools("data-footer-block-toolbar", "data-footer-fmt"), area("Text", "data-footer-block-text"),
    pick("Heading level", "data-footer-block-level", { 1: "1", 2: "2", 3: "3", 4: "4", 5: "5", 6: "6" }).replace('value="3"', 'value="3" selected'),
    choice("List style", "data-footer-block-liststyle", LIST_STYLES), area("Items", "data-footer-block-items", 3, "One item per line."),
    `<div class="lg-hidden" data-footer-block-linkrow>${pick("Links from", "data-footer-block-linksource", { site: "Site settings", manual: "Typed by hand", picked: "Picked pages" })}
    <div data-el-links="manual"><div data-footer-block-links></div><button type="button" class="lg-el-add" data-footer-block-link-add>+ Add link</button></div>
    <div data-el-links="picked" data-footer-block-pickedrow><div data-footer-block-picks></div><button type="button" class="lg-el-add" data-footer-picks-load>Load pages</button><span class="lg-el-hint" data-el-picks role="status"></span></div></div>
    <div class="lg-hidden" data-footer-block-logo>${choice("Logo from", "data-footer-block-logosource", { site: "Site logo", manual: "Own picture" })}
    <div data-el-links="own">${rowMedia("Picture", "logo_media_id")}${input("Picture address", "data-footer-block-logourl", 'placeholder="https://…"')}</div>
    ${input("Link", "data-footer-block-logohref", 'placeholder="https://…"')}${input("Description", "data-footer-block-logoalt")}</div>
    <div data-el-social>${choice("Links from", "data-footer-social-source", { site: "Site settings", manual: "This funnel" })}
    <div data-el-links="manual"><div data-footer-socials></div><button type="button" class="lg-el-add" data-footer-social-add>+ Add social link</button></div></div>`,
    choice("Alignment", "data-footer-block-align", ALIGNS));
  return under("Show footer", key("footer.enabled"),
    list("footer.blocks", "+ Add block", block),
    `<template data-tplbox-tpl="footer_link_row"><div class="lg-list-row lg-el-line" data-footer-link-row><input class="form-input" data-footer-link-label placeholder="Label" aria-label="Link label" />
    <input class="form-input" data-footer-link-href placeholder="https://…" aria-label="Link address" />${lineRemove("data-footer-link-remove", "link")}</div></template>
    <template data-tplbox-tpl="footer_social_row">${socialRow}</template>
    <template data-tplbox-tpl="footer_pick_row"><div class="lg-el-pick" data-footer-pick-row><label class="lg-check lg-el-switch"><span data-footer-pick-title></span><input type="checkbox" data-footer-pick-checked /></label>
    <input type="hidden" data-footer-pick-pagetype /><input type="hidden" data-footer-pick-slug />
    <div class="lg-el-under">${input("Label", "data-footer-pick-label")}${input("Fallback address", "data-footer-pick-manualurl", 'placeholder="https://…"')}</div></div></template>`,
    sw("Underline links", key("footer.link_underline")), sw("Hide on phones", "data-footer-hide-mobile"),
    colour("Background", "footer.palette_scope.background", "surface_wash"), colour("Text", "footer.palette_scope.text", "text_primary"),
    colour("Links", "footer.palette_scope.link", "text_muted"),
    fold("Size and place",
      pick("Font", `${key("footer.typography_scope.font_family")}${clears("footer.typography_scope.font_family")}`, Object.fromEntries(THEME_RECORD_FONT_NAMES.map(name => [name, name])), '<option value="">Same as body</option>'),
      bar("Text size", "footer.typography_scope.size", { ...SIZES, xl: "Extra large" }),
      bar("Block spacing", "footer.block_gap", { xs: "XS", s: "S", m: "M", l: "L", xl: "XL" }),
      input("Between links", key("footer.link_separator"), 'placeholder="|"')));
}

function redirect(): string {
  const words = (label: string, name: keyof typeof REDIRECT_LOOK_DEFAULTS, hint = ""): string =>
    input(label, key(`redirect.${name}`), `maxlength="${frame.FRAME_REDIRECT_TEXT_MAX}" placeholder="${escapeHtml(String(REDIRECT_LOOK_DEFAULTS[name]))}"`, hint);
  return `${under("Show badge", key("redirect.badge_on"), words("Badge", "badge_text"))}
  ${words("Headline", "headline")}
  ${under("Show message", key("redirect.message_on"), words("Message", "message"))}
  ${words("Countdown line", "countdown_line", "{brand} = offer, {n} = seconds left.")}
  ${words("Stay label", "stay_label")}
  ${fold("Colours", colour("Background", "redirect.background_role"), colour("Border", "redirect.border_role"), colour("Badge text", "redirect.badge_role"),
    colour("Badge fill", "redirect.badge_bg_role"), colour("Headline", "redirect.headline_role"), colour("Text", "redirect.text_role"))}
  ${fold("Size and place", bar("Corners", "redirect.corners", { theme: "Theme", square: "Square", rounded: "Rounded" }), bar("Headline size", "redirect.headline_size", SIZES), sw("Shadow", key("redirect.shadow")))}
  ${fold("Animation", pick("Style", key("redirect.animation"), frame.FRAME_REDIRECT_ANIMATION_LABELS), colour("Colour", "redirect.animation_role"), colour("Track", "redirect.track_role"),
    bar("Size", "redirect.animation_size", SIZES), sw("Show seconds", key("redirect.show_seconds")))}
  ${fold("Animation texts", words("Headline", "only_headline"), words("Message", "only_message"), words("Link text", "only_link"))}
  <div class="lg-el-acts lg-tpl2-rd-actions"><button type="button" class="btn" data-rd-preview="banner" aria-pressed="false">Preview banner</button>
    <button type="button" class="btn" data-rd-preview="animation" aria-pressed="false">Preview animation</button></div>
  <div class="lg-el-acts"><button type="button" class="btn" id="lg-tpl-redirect-reset">Reset to defaults</button></div>
  <p class="lg-el-hint" id="lg-tpl-redirect-status" role="status"></p>`;
}

export const elementHead = (icon: string, name: string): string => `<h3><span class="lg-tpl-icon" aria-hidden="true">${icon}</span>${name}</h3>`;
/** `icons` and `names` by element, `progress` as its own file draws it. */
export function builderElementPanels(icons: Words, names: Words, conditionRow: string, progress: string): string {
  const drawn: Record<string, string> = { background: background(), logo: logo(), cta: buttons(conditionRow), disclosure: disclosure(), free_text: freeText(),
    brand_logos: brandLogos(), images: images(), back: back(), footer: footer(), redirect: redirect() };
  return `<div class="lg-tplbox-editor" id="lg-tplbox-editor">${Object.keys(names).map(name => name === "progress"
    ? progress.replace(/<h3>[^<]*<\/h3>/, elementHead(icons[name]!, names[name]!))
    : `<div class="lg-inspector-panel lg-panel-card" data-tplbox-panel="${name}">${elementHead(icons[name]!, names[name]!)}${drawn[name]}</div>`).join("")}</div>`;
}

/** The condition of a button: one light box, "when" in front, Remove in its row. */
export const conditionRow = (fields: string, comparisons: string): string => `<div class="lg-el-cond" data-cta-cond-row>
  <select class="form-select" data-cta-cond-field aria-label="Condition field">${fields}</select><select class="form-select" data-cta-cond-op aria-label="Comparison">${comparisons}</select>
  <input class="form-input" data-cta-cond-value placeholder="Value" aria-label="Condition value" /><button type="button" class="lg-el-remove" data-cta-cond-row-remove>Remove</button></div>`;

/** What both collectors add to a footer block: a logo's link and the social links (the server keeps both). */
export const FOOTER_EXTRAS = `
  function footerExtras(row, block) {
    var href = row.querySelector('[data-footer-block-logohref]');
    if (block.type === 'logo' && href && href.value.trim()) { block.logo_href = href.value.trim(); }
    if (block.type !== 'socials') { return block; }
    var from = row.querySelector('[data-footer-social-source]'), links = [];
    if (from && !(from.value === 'manual' && from.hasAttribute('data-el-unset'))) { block.socials_source = from.value; }
    Array.prototype.forEach.call(row.querySelectorAll('[data-footer-social-row]'), function (line) {
      line.elAt = links.length;
      var name = line.querySelector('[data-footer-social-platform]').value.trim(), url = line.querySelector('[data-footer-social-url]').value.trim();
      if (name || url) { links.push({ platform: name, url: url }); }
    });
    if (links.length) { block.socials = links; }
    return block;
  }`;

/** In the funnel editor's own Templates script (templates.ts, builder): draws bars, colour boxes and names from the fields, opens what holds something. */
export const ELEMENT_SCRIPT = String.raw`
  var EL_NULLS = ${JSON.stringify(TAKEN_BACK)};
  var logoPhone = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: ${getFunnelDesign().breakpoints.mobileMax})');
  function elPanel() { return q(panelRoot(), '.lg-tpl2-right'); }
  function elPicked(select) { var option = select.options[select.selectedIndex]; return option && option.value ? option.textContent : ''; }
  function elBar(select) {
    var bar = select.nextElementSibling;
    if (!bar || !bar.hasAttribute('data-el-bar') || bar.children.length !== select.options.length) {
      if (bar && bar.hasAttribute('data-el-bar')) { bar.parentNode.removeChild(bar); }
      bar = document.createElement('div');
      bar.className = 'lg-tpl2-seg';
      bar.setAttribute('data-el-bar', '');
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', select.getAttribute('aria-label'));
      toArray(select.options).forEach(function (option) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'lg-tpl2-seg-item';
        button.setAttribute('data-value', option.value);
        button.textContent = option.textContent;
        bar.appendChild(button);
      });
      select.parentNode.insertBefore(bar, select.nextSibling);
    }
    // A phone always draws two columns. Keep the desktop value in the
    // select, even when the operator edits a logo in the phone view.
    if (select.hasAttribute('data-bl-layout')) {
      var phone = logoPhone && logoPhone.matches && !q(panelRoot(), '[data-builder-device="desktop"][aria-pressed="true"]');
      q(bar, '[data-value="row"]').style.display = phone ? 'none' : '';
    }
    toArray(bar.children).forEach(function (button) {
      var on = String(button.getAttribute('data-value') === select.value);
      if (button.getAttribute('aria-pressed') !== on) { button.setAttribute('aria-pressed', on); }
    });
  }
  function elColour(select) {
    var inspector = window.__LG_INSPECTOR__, tools = select.inspectorColours;
    if (!tools && inspector && inspector.colourTools) {
      inspector.colourTools(select);
      tools = select.inspectorColours;
      if (tools) { var more = tools.host.querySelector('summary'); more.textContent = '\u22ef'; more.setAttribute('aria-label', 'Off theme · ' + select.getAttribute('aria-label')); }
    }
    if (tools && select.elSynced !== select.value) { select.elSynced = select.value; tools.sync(); }
    var spot = q(select.parentNode, '[data-el-spot]'), root = byId('lg-quote-editor');
    var picked = select.options[select.selectedIndex], role = select.value && !(picked && picked.hasAttribute('data-insp-absent')) ? select.value : select.getAttribute('data-el-follows') || select.value || '';
    var own = /^own_[0-9a-f]{6}$/i.test(role) ? '#' + role.slice(4) : role && root && root.roleColour ? root.roleColour(role) : '';
    if (spot && spot.getAttribute('data-el-spot') !== own) { spot.setAttribute('data-el-spot', own); spot.style.background = own; }
    // The picker starts from the colour that is on; setting it stores nothing.
    var picker = tools && tools.host.querySelector('input[type=color]'), full = own.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3').toLowerCase();
    if (picker && document.activeElement !== picker && /^#[0-9a-f]{6}$/.test(full) && picker.value !== full) { picker.value = full; }
  }
  function elPicks(button, words) { var line = q(button.parentNode, '[data-el-picks]'); if (line) { line.textContent = words; } }
  function elPlain(value) { return String(value || '').replace(/<[^>]*>/g, '').trim(); }
  function paintEntryName(row) {
    var shown = q(row, '[data-el-name]'), detail = q(row, '[data-el-detail]'), fallback = shown.getAttribute('data-el-name');
    var kind = q(row, '[data-footer-block-type]'), own = ['[data-cta-label]', '[data-disc-link-label]', '[data-disc-text]', '[data-bl-item-alt]', '[data-img-item-alt]', '[data-footer-block-text]', '[data-ft-block-text]', '[data-ft-block-items]']
      .map(function (mark) { return elPlain(valOf(row, mark)); }).filter(Boolean)[0];
    if (kind && ['about_paragraph', 'disclosure', 'address', 'heading'].indexOf(kind.value) === -1) { own = ''; }
    var name = kind ? elPicked(kind) || fallback : own ? fallback.replace(/^New (.)/, function (_, first) { return first.toUpperCase(); }) : fallback;
    if (shown.textContent !== name) { shown.textContent = name; }
    if (detail.textContent !== (own || '')) { detail.textContent = detail.title = own || ''; }
    detail.hidden = !own;
  }
  function paintElements() {
    var panel = elPanel();
    paintContentWidth();
    qa(panel, 'select[data-bar]').forEach(elBar);
    qa(panel, 'select[data-el-colour]').forEach(elColour);
    // Not stored: shown as what visitors get, a name of one's own or none.
    var modes = qa(panel, '[data-frame-key="header.brand_name_mode"]'), brand = q(panel, 'input[data-frame-key="header.brand_name"]');
    if (modes.length && !modes.some(function (mode) { return mode.checked; })) { modes.forEach(function (mode) { mode.checked = mode.value === (brand && brand.value ? 'show' : 'none'); }); }
    qa(panel, '.lg-el-entry').forEach(paintEntryName);
  }
  var elWaiting = false;
  function elSoon() {
    if (elWaiting) { return; }
    elWaiting = true;
    window.setTimeout(function () { elWaiting = false; paintElements(); }, 0);
  }
  // A fold with something of the funnel's own in it stands open when the funnel is opened; after that it stays as the person left it.
  function openHeld() {
    var stored = (boot && boot.frame && boot.frame.frame_config) || {};
    qa(elPanel(), '[data-el-fold]').forEach(function (fold) {
      fold.open = qa(fold, '[data-frame-key]').some(function (el) { var value = getPath(stored, el.getAttribute('data-frame-key')); return value !== undefined && value !== null && value !== false; }) ||
        qa(fold, '[data-tplbox-list]').some(function (list) { return list.children.length > 0; }) ||
        qa(fold, '[data-pt-mode]').some(function (mode) { return mode.value !== 'all'; }) ||
        qa(fold, '[data-ft-typo-size],[data-ft-typo-color],[data-img-item-tooltip]').some(function (el) { return el.value !== ''; });
    });
  }
  var EL_FIELDS = { tel: '[data-cta-tel]', href: '[data-cta-href],[data-footer-link-href]', label: '[data-cta-label],[data-footer-link-label]', url: '[data-bl-item-url],[data-img-item-url],[data-footer-social-url]',
    alt: '[data-bl-item-alt],[data-img-item-alt]', text: '[data-disc-text],[data-footer-block-text],[data-list-field="text"]', html: '[data-footer-block-text],[data-ft-block-text]', link_label: '[data-disc-link-label]',
    icon: '[data-list-field="icon"]', logo_href: '[data-footer-block-logohref]', logo_url: '[data-footer-block-logourl]', platform: '[data-footer-social-platform]', manual_url: '[data-footer-pick-manualurl]',
    value: '[data-cta-cond-value]', from: '[data-pt-from]', to: '[data-pt-to]', pages: '[data-pt-list]' };
  var EL_INNER = { blocks: '[data-ft-block-row]', links: '[data-footer-link-row]', picks: '[data-footer-pick-row]', socials: '[data-footer-social-row]', conditions: '[data-cta-cond-row]' };
  // Empty rows are not sent. Each collector in funnel.ts notes on a row how many went before it (elAt), so of those with one number the last is the one sent.
  function elSent(rows, index) {
    if (!rows.some(function (row) { return row.elAt !== undefined; })) { return rows[index]; }
    return rows.filter(function (row) { return row.elAt === index; }).pop();
  }
  function elRefusal(el, leaf) {
    if (leaf === 'countdown_line') { return 'Keep {n} in this line.'; }
    if (el.type === 'number') { return leaf === 'from' || leaf === 'to' ? 'Use page numbers from 1.' : 'Use whole pixels, ' + (el.getAttribute('min') || 0) + ' or more.'; }
    if (leaf === 'tel') { return 'Enter a phone number.'; }
    if (/href|url/.test(leaf)) { return 'Enter a web address or /page.'; }
    if (leaf === 'alt') { return 'Add a description.'; }
    return el.value ? 'Check this setting.' : 'Fill this in.';
  }
  // The server names the setting by its path: a red line under its box, folds around it open. Answers what the bar says.
  function elementRefused(body) {
    var refused = ((body && body.problems) || []).filter(function (problem) { return problem && problem.severity === 'error' && problem.path; })[0];
    if (!refused) { return ''; }
    var panel = elPanel(), path = String(refused.path).replace(/^frame\./, '').replace(/^header\.cta$/, 'header.cta.tel'), leaf = path.split('.').pop().replace(/\[\d+\]$/, ''), row = path.match(/^([a-z_.]+)\[(\d+)\]/), el = q(panel, '[data-frame-key="' + path + '"]');
    if (!el && row) {
      var list = q(panel, '[data-tplbox-list="' + row[1] + '"],[data-frame-list="' + row[1] + '"]');
      var at = list && elSent(toArray(list.children), Number(row[2]));
      var inner = path.slice(row[0].length).match(/([a-z_]+)\[(\d+)\]/);
      if (at && inner && EL_INNER[inner[1]]) { at = elSent(qa(at, EL_INNER[inner[1]]), Number(inner[2])) || at; }
      el = at && EL_FIELDS[leaf] ? q(at, EL_FIELDS[leaf]) : null;
      if (!el && at) { el = q(at, 'input:not([type=hidden]),select'); }
    }
    if (!el && path.indexOf('brand_logos.') === 0 && EL_FIELDS[leaf]) { el = q(q(panel, '[data-tplbox-panel="brand_logos"]'), '.lg-tplbox-pagetarget ' + EL_FIELDS[leaf]); }
    if (!el) { return 'Not saved. Check Templates.'; }
    for (var up = el.parentNode; up && up !== panel; up = up.parentNode) { if (up.tagName === 'DETAILS') { up.open = true; } }
    var box = el.closest('.form-group') || el.parentNode, line = document.createElement('p'), home = el.closest('[data-tplbox-panel]');
    qa(panel, '.lg-el-refused').forEach(function (old) { old.parentNode.removeChild(old); });
    line.className = 'lg-el-refused';
    line.setAttribute('role', 'alert');
    line.textContent = elRefusal(el, leaf);
    box.appendChild(line);
    var card = home && q(panelRoot(), '[data-tplbox-pick="' + home.getAttribute('data-tplbox-panel') + '"]');
    if (card) { card.click(); }
    return 'Not saved. Check ' + (home ? q(home, 'h3').lastChild.textContent : 'Templates') + '.';
  }
  function wireElements() {
    var panel = elPanel(), root = byId('lg-quote-editor');
    if (!panel) { return; }
    if (logoPhone && logoPhone.addEventListener) logoPhone.addEventListener('change', elSoon);
    if (root) { root.paintElements = elSoon; root.elementRefused = elementRefused; }
    if (typeof MutationObserver === 'function') { new MutationObserver(function (changes) {
      // What the painters and the colour tools write themselves is no reason to paint again.
      if (changes.some(function (change) { return !change.target.closest('select,[data-insp-own],[data-el-bar],[data-el-name],[data-el-detail]'); })) { elSoon(); }
    }).observe(panel, { childList: true, subtree: true }); }
    ['input', 'change'].forEach(function (name) {
      panel.addEventListener(name, function (ev) {
        elSoon();
        var box = ev.target.closest && ev.target.closest('.form-group'), line = q(box, '.lg-el-refused');
        if (line) { line.parentNode.removeChild(line); }
        if (ev.target.hasAttribute && ev.target.hasAttribute('data-footer-social-source')) { ev.target.removeAttribute('data-el-unset'); }
      });
    });
    panel.addEventListener('click', function (ev) {
      var button = ev.target.closest && ev.target.closest('button');
      if (!button) { return; }
      if (button.parentNode.hasAttribute('data-el-bar')) {
        var select = button.parentNode.previousElementSibling, value = button.getAttribute('data-value');
        if (select.value !== value) { select.value = value; rdFire(select, 'change'); }
        return;
      }
      var add = button.getAttribute('data-tplbox-add');
      if (add) {
        window.setTimeout(function () {
          var row = tplListEl(add).lastElementChild, first;
          if (!row) { return; }
          row.open = true;
          paintElements();
          first = q(row, 'summary');
          if (first) { first.focus(); }
        }, 0);
      }
    });
    document.addEventListener('lg:target-funnel-frame', function () { window.setTimeout(function () { openHeld(); paintElements(); }, 0); });
    window.addEventListener('load', elSoon);
    openHeld();
    paintElements();
  }`;
