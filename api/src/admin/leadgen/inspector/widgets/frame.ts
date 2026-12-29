import * as frame from "../../../../public/leadgen/designs/frames";
import { FUNNEL_TOKEN_ROLES, THEME_RECORD_FONT_NAMES } from "../../../../public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { REDIRECT_LOOK_DEFAULTS } from "../../../../public/leadgen/redirect/look";
import { escapeHtml } from "../../../templates/layout";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { dynFrameProgressStyles } from "../../dynamic/slots";
import { IMAGE_PLACE_SCRIPT } from "../../quotes-tabs/element-panels";
import {
  BENEFIT_BAR_ICONS, enumOptions, frameCheck, frameControl, frameInput, frameSelect, frameTextarea,
  mediaFieldMarkup, mediaPickerControl, roleLabel,
} from "../../quotes-tabs/shared";
import {
  backHistoryToggle, BENEFIT_BAR_LABEL, CTA_CONDITION_HELP_HTML, FRAME_HEADER_CONTROLS_SCRIPT, frameHeaderControls,
  FREE_TEXT_LEVEL_DEFAULT, FUNNEL_LOGO_PICK_SCRIPT, hideFooterOnPhonesControl, phoneProgressPositionControl, PROGRESS_STYLE_LABELS, questionCardControl, REMOVE_QUESTION_CARD,
} from "../../quotes-tabs/templates";
import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "frame";

const owns = [
  "header", "progress", "back", "disclosure", "footer", "trust_strip", "benefit_bar",
  "background", "section_slot", "mobile", "free_text", "brand_logos", "cta_slots", "images", "redirect",
  "template", "version",
];

const roleLabels = Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, roleLabel(role)]));
const sizes = { s: "Small", m: "Medium", l: "Large", xl: "Extra large" };

function list(path: string, label: string, add: string): string {
  return `<fieldset><legend>${escapeHtml(label)}</legend>
    <div data-tplbox-list="${path}"></div>
    <button type="button" class="btn btn-sm btn-secondary" data-tplbox-add="${path}">${escapeHtml(add)}</button></fieldset>`;
}

function group(name: string, ...controls: string[]): string {
  return `<details><summary>${escapeHtml(name)}</summary>${controls.join("")}</details>`;
}

function role(label: string, key: string): string {
  return frameSelect(label, key, FUNNEL_TOKEN_ROLES, roleLabels);
}

function renderFrame(): string {
  ensureDynamicRegistered();
  const styles = { ...PROGRESS_STYLE_LABELS, ...Object.fromEntries(dynFrameProgressStyles()
    .filter(s => !Object.hasOwn(PROGRESS_STYLE_LABELS, s.key)).map(s => [s.key, s.label])) };
  const redirect = (key: keyof typeof REDIRECT_LOOK_DEFAULTS, label: string) =>
    frameInput(label, `redirect.${key}`, String(REDIRECT_LOOK_DEFAULTS[key]));
  return [
    group("Background",
      role("Colour", "background.role"),
      frameSelect("Style", "background.style", frame.FRAME_BACKGROUND_STYLES),
      mediaPickerControl("Background image", "background.image_media_id")),
    group("Content area",
      frameSelect("Width on desktop", "section_slot.max_width", frame.FRAME_SIZES, sizes),
      frameSelect("Alignment", "section_slot.align", frame.FRAME_SLOT_ALIGNS),
      questionCardControl(),
      frameSelect("Padding", "section_slot.padding", frame.FRAME_SIZES, sizes),
      frameSelect("Vertical offset", "section_slot.offset_y", frame.FRAME_SLOT_OFFSETS),
      frameCheck("Allow section card", "section_slot.allow_section_card"),
      frameSelect("Transition", "section_slot.transition", frame.FRAME_SLOT_TRANSITIONS),
      frameSelect("Continue button placement", "section_slot.continue_placement", frame.FRAME_CONTINUE_PLACEMENTS),
      frameSelect("Continue button style", "section_slot.continue_style_role", frame.FRAME_CONTINUE_STYLE_ROLES)),
    group("Header", frameHeaderControls()),
    group("Progress",
      frameSelect("Style", "progress.style", Object.keys(styles), styles),
      frameSelect("Marker", "progress.icon", frame.FRAME_PROGRESS_ICONS), mediaPickerControl("Marker image", "progress.icon_media_id"),
      role("Colour", "progress.color_role"), frameCheck("Show the label", "progress.show_label"),
      frameSelect("Alignment", "progress.align", frame.FRAME_PROGRESS_ALIGNS),
      frameSelect("Position", "progress.position", frame.FRAME_PROGRESS_POSITIONS),
      phoneProgressPositionControl(),
      frameSelect("Thickness", "progress.thickness", frame.FRAME_SIZES, sizes),
      frameSelect("Width", "progress.width", frame.FRAME_PROGRESS_WIDTHS),
      frameCheck("Stays on top while scrolling", "progress.sticky")),
    group("Back button",
      frameSelect("Look", "back.style", frame.FRAME_BACK_STYLES, frame.FRAME_BACK_STYLE_LABELS),
      frameSelect("Where", "back.position", frame.FRAME_BACK_POSITIONS, frame.FRAME_BACK_POSITION_LABELS),
      frameInput("Label", "back.label"), backHistoryToggle()),
    group("Disclosure",
      frameCheck("Show the disclosure", "disclosure.enabled"), frameSelect("Where it goes", "disclosure.location", frame.FRAME_DISCLOSURE_LOCATIONS),
      frameInput("Link label", "disclosure.link_label"), frameTextarea("Disclosure text", "disclosure.text"),
      list("disclosure.entries", "More disclosure entries", "Add a disclosure entry")),
    group("Brand logos", `<div data-tplbox-panel="brand_logos">${frameCheck("Show the brand-logos strip", "brand_logos.enabled")}
      ${frameSelect("Layout", "brand_logos.layout", frame.FRAME_BRAND_LOGO_LAYOUTS)}
      ${frameSelect("Where", "brand_logos.slot", frame.FRAME_FREE_TEXT_SLOTS)}
      ${frameSelect("Alignment", "brand_logos.align", frame.FRAME_ELEMENT_ALIGNS)}
      ${frameControl("Show on", `<select class="form-select" data-pt-mode>${enumOptions(frame.FRAME_PAGE_TARGET_MODES)}</select>`)}
      <label>From page <input type="number" min="1" data-pt-from></label>
      <label>To page <input type="number" min="1" data-pt-to></label>
      <label>Specific pages <input data-pt-list placeholder="1, 3"></label>
      ${list("brand_logos.items", "Logos", "Add a logo")}</div>`),
    group("Images", list("images", "Images", "Add an image")),
    group("Trust strip and benefit bar",
      frameCheck("Show the trust strip", "trust_strip.enabled"), frameSelect("Trust strip logos from", "trust_strip.source", frame.FRAME_TRUST_SOURCES),
      frameSelect("Trust strip placement", "trust_strip.placement", frame.FRAME_TRUST_PLACEMENTS),
      frameSelect("Logos on phones", "trust_strip.mobile", frame.FRAME_TRUST_MOBILE_MODES),
      list("trust_strip.logos", "Trust strip logos", "Add a logo"), frameCheck(BENEFIT_BAR_LABEL, "benefit_bar.enabled"),
      frameSelect("Benefit bar placement", "benefit_bar.placement", frame.FRAME_BENEFIT_PLACEMENTS),
      list("benefit_bar.items", "Benefits", "Add a benefit")),
    group("Footer",
      frameCheck("Show the footer", "footer.enabled"), frameSelect("Show on", "footer.show_on", frame.FRAME_FOOTER_SHOW_ON),
      role("Background", "footer.palette_scope.background"), role("Text", "footer.palette_scope.text"), role("Links", "footer.palette_scope.link"),
      frameSelect("Font", "footer.typography_scope.font_family", THEME_RECORD_FONT_NAMES),
      frameSelect("Text size", "footer.typography_scope.size", frame.FRAME_TYPO_SIZES, sizes),
      frameCheck("Underline links", "footer.link_underline"), frameInput("Between links", "footer.link_separator"),
      frameSelect("Space between blocks", "footer.block_gap", frame.FRAME_FOOTER_BLOCK_GAPS),
      list("footer.blocks", "Footer blocks", "Add a footer block"),
      frameSelect("Links source", "footer.links_source", frame.FRAME_FOOTER_LINKS_SOURCES), list("footer.links", "Footer links", "Add a link"),
      frameTextarea("Description", "footer.description"), frameInput("Trust text", "footer.trust_text"),
      frameCheck("Show logo", "footer.show_logo"), hideFooterOnPhonesControl()),
    group("Buttons", list("cta_slots", "Call or link buttons", "Add a button")),
    group("Free text", list("free_text", "Free text", "Add free text")),
    group("Redirect",
      frameCheck("Show the badge", "redirect.badge_on"), redirect("badge_text", "Badge"), redirect("headline", "Headline"),
      frameCheck("Show the message", "redirect.message_on"), redirect("message", "Message"),
      redirect("countdown_line", "Countdown line (must contain {n})"), redirect("stay_label", "“Stay here” label"),
      role("Background", "redirect.background_role"), role("Border", "redirect.border_role"), role("Badge text", "redirect.badge_role"),
      role("Badge fill", "redirect.badge_bg_role"), role("Headline colour", "redirect.headline_role"), role("Text", "redirect.text_role"),
      frameSelect("Corners", "redirect.corners", frame.FRAME_REDIRECT_CORNERS, frame.FRAME_REDIRECT_CORNER_LABELS),
      frameSelect("Headline size", "redirect.headline_size", frame.FRAME_SIZES, sizes), frameCheck("Shadow", "redirect.shadow"),
      frameSelect("Animation", "redirect.animation", frame.FRAME_REDIRECT_ANIMATIONS, frame.FRAME_REDIRECT_ANIMATION_LABELS),
      role("Animation colour", "redirect.animation_role"), role("Animation track", "redirect.track_role"),
      frameSelect("Animation size", "redirect.animation_size", frame.FRAME_SIZES, sizes),
      frameCheck("Show the seconds", "redirect.show_seconds"), redirect("only_headline", "Animation-only headline"),
      redirect("only_message", "Animation-only message"), redirect("only_link", "Animation-only link")),
    group("Mobile",
      frameSelect("Trust strip", "mobile.trust_strip_mobile", frame.FRAME_TRUST_MOBILE_MODES)),
    '<dl data-frame-stored-details></dl>',
  ].join("");
}

// Row controls use the Templates tab’s field attributes so the same code can
// populate its real row templates and the inspector’s independent slots.
const rowChoices = {
  align: frame.FRAME_ELEMENT_ALIGNS, slots: frame.FRAME_FREE_TEXT_SLOTS, sizes: frame.FRAME_SIZES,
  cta: frame.FRAME_CTA_SLOTS, locations: frame.FRAME_DISCLOSURE_V2_LOCATIONS, modes: frame.FRAME_DISCLOSURE_MODES,
  pages: frame.FRAME_PAGE_TARGET_MODES, blocks: frame.FRAME_FREE_TEXT_BLOCK_TYPES, styles: frame.FRAME_FREE_TEXT_LIST_STYLES,
  typeSizes: frame.FRAME_TYPO_SIZES, roles: { "": "Theme default", ...roleLabels },
  icons: Object.fromEntries(BENEFIT_BAR_ICONS.map(i => [i.value, i.label])),
  footer: frame.FRAME_FOOTER_BLOCK_TYPES, linkSources: frame.FRAME_FOOTER_LINK_ROW_SOURCES,
};

const script = String.raw`
  var choices = ${jsonForScriptTag(rowChoices)};
  var rowMedia = {
    media_id: ${jsonForScriptTag(mediaFieldMarkup("data-list-field", "media_id", "Image"))},
    logo_media_id: ${jsonForScriptTag(mediaFieldMarkup("data-list-field", "logo_media_id", "Logo image"))}
  };
  var progressLabels = ${jsonForScriptTag(PROGRESS_STYLE_LABELS)};
  var redirectDefaults = ${jsonForScriptTag(REDIRECT_LOOK_DEFAULTS)};
  var ownerGroups = ${jsonForScriptTag(owns)};
  var templateCards = ${jsonForScriptTag(Object.fromEntries(Object.entries(frame.FRAME_TEMPLATES).map(([id, t]) => [id, t.defaults.section_slot.card])))};
  var templateHeaders = ${jsonForScriptTag(Object.fromEntries(Object.entries(frame.FRAME_TEMPLATES).map(([id, t]) => [id, t.defaults.header])))};
  var inspector = window.__LG_INSPECTOR__;
  ${FUNNEL_LOGO_PICK_SCRIPT}
  ${FRAME_HEADER_CONTROLS_SCRIPT}
  ${IMAGE_PLACE_SCRIPT}

  function each(scope, selector, visit) {
    Array.prototype.forEach.call(scope.querySelectorAll(selector), visit);
  }
  function copy(value) { return value === undefined ? value : JSON.parse(JSON.stringify(value)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function get(root, path) {
    return path.split('.').reduce(function (v, k) {
      return v != null && Object.prototype.hasOwnProperty.call(v, k) ? v[k] : undefined;
    }, root);
  }
  function put(root, path, value) {
    var keys = path.split('.');
    var last = keys.pop();
    keys.forEach(function (k) {
      if (!object(root[k])) root[k] = {};
      root = root[k];
    });
    root[last] = copy(value);
  }

  // Apply only differences between two readings of the same controls. Fields
  // without controls, explicit nulls, and original key order survive row edits.
  function patch(original, before, after) {
    if (same(before, after)) return copy(original);
    if (!object(after) || !object(before)) return copy(after);
    var result = object(original) ? copy(original) : {};
    Object.keys(before).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(after, key)) return;
      if (object(result[key]) && object(before[key])) {
        var remainder = patch(result[key], before[key], {});
        if (Object.keys(remainder).length) { result[key] = remainder; return; }
      }
      delete result[key];
    });
    Object.keys(after).forEach(function (key) {
      if (!same(before[key], after[key])) result[key] = patch(result[key], before[key], after[key]);
    });
    return result;
  }
  function element(tag, label) {
    var el = document.createElement(tag);
    if (label !== undefined) el.textContent = label;
    return el;
  }
  function option(input, value, label) {
    var el = element('option', label);
    el.value = value;
    input.appendChild(el);
    return el;
  }
  function clearKept(parent) {
    each(parent, '[data-frame-kept]', function (el) { el.parentNode.removeChild(el); });
  }
  function keptLabel(key, value) {
    return key === 'progress.style' ? (progressLabels[value] || String(value)) : 'Custom (kept) · ' + value;
  }
  function fillControl(el, value, key) {
    var type = el.getAttribute('type');
    if (type === 'checkbox') { el.checked = value === true; return; }
    if (type === 'radio') { el.checked = String(value) === el.value; return; }
    var shown = value == null ? '' : String(value);
    if (el.tagName === 'SELECT' && shown !== '' &&
        !Array.prototype.some.call(el.querySelectorAll('option'), function (o) { return o.value === shown; })) {
      var kept = option(el, shown, keptLabel(key, shown));
      kept.setAttribute('data-frame-kept', '');
      kept.setAttribute('disabled', '');
    }
    if (el.value !== shown) el.value = shown;
  }
  function addButton(parent, title, action, attr) {
    var button = element('button', title);
    button.setAttribute('type', 'button');
    button.className = 'btn btn-sm btn-outline';
    if (attr) button.setAttribute('data-' + attr, '');
    button.addEventListener('click', action);
    parent.appendChild(button);
    return button;
  }
  function notify(state) {
    if (inspector.onInput && state.controlId) inspector.onInput(state.controlId);
  }

  function listEditor(state, box, kind, originals, changed) {
    function read() {
      return Array.prototype.map.call(box.children, function (row) { return row.frameRead(); })
        .filter(function (value) { return value !== null; });
    }
    function add(original) {
      var row = rowEditor(state, kind, original, changed);
      box.appendChild(row);
      // The standalone frame editor also mounts this widget without the V2 palette.
      if (inspector.colourTools) each(row, 'select[data-ft-typo-color]', inspector.colourTools);
      function move(delta) {
        var rows = Array.prototype.slice.call(box.children);
        var index = rows.indexOf(row);
        if (index + delta < 0 || index + delta >= rows.length) return;
        rows.splice(index, 1);
        rows.splice(index + delta, 0, row);
        rows.forEach(function (item) { box.appendChild(item); });
        changed(true);
      }
      addButton(row, 'Move up', function () { move(-1); }, row.frameAction + '-up');
      addButton(row, 'Move down', function () { move(1); }, row.frameAction + '-down');
      addButton(row, 'Remove', function () { box.removeChild(row); changed(true); }, row.frameAction + '-remove');
    }
    box.textContent = '';
    (originals || []).forEach(add);
    box.frameAdd = function () { add(null); changed(true); };
    return read;
  }

  var rowAttributes = {
    cta_slots: 'cta', 'disclosure.entries': 'disc-entry', free_text: 'ft-entry', free_text_block: 'ft-block',
    'brand_logos.items': 'bl-item', 'footer.blocks': 'footer-block', images: 'img-item', cta_cond_row: 'cta-cond-row',
    footer_link_row: 'footer-link', footer_pick_row: 'footer-pick', footer_social: 'footer-social',
    'footer.links': 'footer-link', 'trust_strip.logos': 'trust-logo', 'benefit_bar.items': 'benefit-item'
  };
  var rowReaders = {
    cta_slots: ctaSlot, cta_cond_row: ctaCondition, 'disclosure.entries': disclosureEntry, free_text: freeTextEntry,
    free_text_block: textBlock, 'footer.blocks': textBlock, footer_pick_row: footerPick,
    'brand_logos.items': imageEntry, images: imageEntry
  };

  function withPages(item, readPages) {
    var pt = readPages();
    if (pt) item.pages = pt;
    return item;
  }
  function optional(item, key, value) { if (value !== '') item[key] = value; }
  function lines(value) {
    return value.split('\n').map(function (part) { return part.trim(); }).filter(Boolean);
  }

  function ctaSlot(form, source) {
    // quotes-tabs/funnel.ts:3093 collectCtaSlots and collectCtaCondition.
    if (source.id) form.details('Button ID', source.id);
    var placement = form.input('cta-slot', 'Where', source.slot || 'header_right', choices.cta);
    var label = form.input('cta-label', 'Label', source.label);
    var phone = form.input('cta-tel', 'Phone', source.tel);
    var href = form.input('cta-href', 'Link', source.href);
    var align = form.input('cta-align', 'Alignment', source.align || 'left', choices.align);
    var condition = source.condition;
    var group = condition && Array.isArray(condition.conditions);
    var match = form.input('cta-cond-match', 'Match', group && condition.match || 'all', { all: 'All', any: 'Any' });
    var conditions = form.rows('cta_cond_row', 'Condition', group ? condition.conditions : condition ? [condition] : [], 'cta-cond-add');
    return function () {
      if (!href() && !phone()) return null;
      var item = { slot: placement(), label: label(), align: align() };
      optional(item, 'tel', phone()); optional(item, 'href', href());
      var rules = conditions();
      if (rules.length) item.condition = rules.length === 1 && !group ? rules[0] : { match: match(), conditions: rules };
      return item;
    };
  }

  function ctaCondition(form, source) {
    if (Array.isArray(source.conditions)) {
      var nestedMatch = form.input('cta-cond-match', 'Match', source.match || 'all', { all: 'All', any: 'Any' });
      var nestedRules = form.rows('cta_cond_row', 'Condition', source.conditions, 'cta-cond-add');
      return function () { return { match: nestedMatch(), conditions: nestedRules() }; };
    } else {
      var when = form.input('cta-cond-field', 'Field', source.when || '__state', form.answerFields);
      var op = form.input('cta-cond-op', 'Comparison', source.op || 'eq', { eq: 'is', neq: 'is not' });
      var val = form.input('cta-cond-value', 'Value', object(source.value) || Array.isArray(source.value) ? JSON.stringify(source.value) : source.value);
      ['values', 'from', 'to'].forEach(function (key) { if (source[key] !== undefined) form.details(key, source[key]); });
      return function () { return { when: when(), op: op(), value: val() }; };
    }
  }

  function disclosureEntry(form, source) {
    var location = form.input('disc-location', 'Where it goes', source.location || 'bottom', choices.locations);
    var mode = form.input('disc-mode', 'Mode', source.mode || 'full', choices.modes);
    var link = form.input('disc-link-label', 'Link label', source.link_label);
    var alignment = form.input('disc-align', 'Alignment', source.align || 'left', choices.align);
    var disclosure = form.input('disc-text', 'Entry text', source.text, null, null, true);
    return function () {
      if (!disclosure() && !link()) return null;
      var entry = { location: location(), mode: mode(), text: disclosure(), align: alignment() };
      optional(entry, 'link_label', link());
      return entry;
    };
  }

  function freeTextEntry(form, source) {
    // quotes-tabs/funnel.ts:3250 collectFreeText, including its stable ID and nested blocks.
    var ftId = source.id || newId('ft');
    var ftSlot = form.input('ft-slot', 'Where', source.slot || 'above_section', choices.slots);
    var ftAlign = form.input('ft-align', 'Alignment', source.align || 'left', choices.align);
    var typo = source.typography || {};
    var size = form.input('ft-typo-size', 'Text size', typo.size || '', [''].concat(choices.typeSizes));
    var colour = form.input('ft-typo-color', 'Colour', typo.color || '', choices.roles);
    var ftPages = form.pages();
    var blocks = form.rows('free_text_block', 'Text block', source.blocks, 'ft-block-add');
    if (source.id) form.details('Free-text ID', source.id);
    if (typo.align) form.details('Text alignment', typo.align);
    return function () {
      var content = blocks();
      if (!content.length) return null;
      var item = { id: ftId, slot: ftSlot(), blocks: content, align: ftAlign() };
      if (size() || colour()) {
        item.typography = {};
        optional(item.typography, 'size', size()); optional(item.typography, 'color', colour());
      }
      return withPages(item, ftPages);
    };
  }

  function textBlock(form, source) {
    var footer = form.kind === 'footer.blocks';
    var prefix = footer ? 'footer-block-' : 'ft-block-';
    var type = form.input(prefix + 'type', 'Block type', source.type || (footer ? 'about_paragraph' : 'paragraph'), footer ? choices.footer : choices.blocks);
    var is = function (t) { return function () { return type() === t; }; };
    var hasBody = function () { return ['paragraph', 'heading', 'address', 'about_paragraph', 'disclosure'].indexOf(type()) >= 0; };
    var body = form.input(prefix + 'text', 'Text', source.html || source.text, null, hasBody, true);
    var items = form.input(prefix + 'items', 'List items, one per line', (source.items || []).join('\n'), null, is('list'), true);
    var style = form.input(prefix + 'liststyle', 'List style', source.list_style || source.style || 'unordered', choices.styles, is('list'));
    var defaultLevel = footer ? 3 : '';
    var levelChoices = footer ? ['1','2','3','4','5','6'] : ['', '1','2','3','4'];
    var level = form.input(prefix + 'level', 'Heading level', source.level == null ? defaultLevel : source.level, levelChoices, is('heading'));
    if (source.html && source.text && source.html.replace(/<[^>]*>/g, '') !== source.text) form.details('Plain text', source.text);
    if (footer) {
      var blockAlign = form.input(prefix + 'align', 'Alignment', source.align || 'left', choices.align, function () { return type() !== 'divider'; });
      var logoSource = form.input(prefix + 'logosource', 'Logo source', source.logo_source || 'site', { site: 'Site logo', manual: 'Manual' }, is('logo'));
      var manualLogo = function () { return type() === 'logo' && logoSource() === 'manual'; };
      var media = form.input('list-field="logo_media_id"', 'Logo image', source.logo_media_id, null, manualLogo);
      var logoUrl = form.input(prefix + 'logourl', 'Logo URL', source.logo_url, null, manualLogo);
      var logoAlt = form.input(prefix + 'logoalt', 'Logo alt text', source.logo_alt, null, is('logo'));
      var linksSource = form.input(prefix + 'linksource', 'Links source', source.links_source || 'site', choices.linkSources, is('link_row'));
      var links = form.rows('footer_link_row', 'Link', source.links, 'footer-block-link-add', function () { return type() === 'link_row' && linksSource() === 'manual'; });
      var picks = form.rows('footer_pick_row', 'Page', source.picks, 'footer-pick-add', function () { return type() === 'link_row' && linksSource() === 'picked'; });
      var socials = form.rows('footer_social', 'Social link', source.socials, 'footer-social-add', is('socials'));
    }
    // quotes-tabs/funnel.ts:3509 collectFooterBlocks and collectFooterBlocksRaw:
    // a divider carries only its type. Rich text and its plain projection are separate fields.
    return function () {
      var b = { type: type() };
      if (type() === 'divider') return b;
      if (footer) b.align = blockAlign();
      if (hasBody()) {
        if (!body()) return null;
        if (type() !== 'address') b.html = body();
        if (footer && type() !== 'heading') b.text = type() === 'address' ? body() : body().replace(/<[^>]*>/g, '');
        if (type() === 'heading' && level() !== '') b.level = Number(level());
      } else if (type() === 'list') {
        b.items = lines(items());
        if (!b.items.length) return null;
        b[footer ? 'list_style' : 'style'] = style();
      } else if (type() === 'logo') {
        b.logo_source = logoSource();
        if (b.logo_source === 'manual') {
          optional(b, 'logo_media_id', media()); optional(b, 'logo_url', logoUrl());
        }
        optional(b, 'logo_alt', logoAlt());
      } else if (type() === 'link_row') {
        b.links_source = linksSource();
        if (b.links_source === 'manual') { b.links = links(); if (!b.links.length) return null; }
        if (b.links_source === 'picked') { b.picks = picks(); if (!b.picks.length) return null; }
      } else if (type() === 'socials' && socials().length) { b.socials = socials(); }
      return b;
    };
  }

  function footerPick(form, source) {
    var pageType = form.input('footer-pick-pagetype', 'Page type', source.page_type);
    var slug = form.input('footer-pick-slug', 'Page address', source.slug);
    var pickLabel = form.input('footer-pick-label', 'Link label', source.label);
    var fallback = form.input('footer-pick-manualurl', 'Fallback URL', source.manual_url);
    return function () {
      if (!pageType() || !pickLabel()) return null;
      var pick = { page_type: pageType(), label: pickLabel() };
      optional(pick, 'slug', slug()); optional(pick, 'manual_url', fallback());
      return pick;
    };
  }

  function imageEntry(form, source) {
    // quotes-tabs/funnel.ts:3328 collectBrandLogos and :3679 collectImages.
    var image = form.kind === 'images';
    var imgPrefix = image ? 'img-item-' : 'bl-item-';
    var mediaId = form.input('list-field="media_id"', image ? 'Image' : 'Logo image', source.media_id);
    var url = form.input(imgPrefix + 'url', 'Image URL', source.url);
    var alt = form.input(imgPrefix + 'alt', 'Alt text', source.alt);
    var imgSize = form.input(imgPrefix + 'size', 'Size', source.size || 'm', choices.sizes);
    if (image) {
      var imgId = source.id || newId('img');
      var imgSlot = form.input(imgPrefix + 'slot', 'Where', source.slot || 'above_section', choices.slots);
      var shown = imageShown(source.align);
      var imgAlign = form.input(imgPrefix + 'align', 'Alignment', shown, choices.align);
      var tooltip = form.input(imgPrefix + 'tooltip', 'Hover caption', source.tooltip);
      var imgPages = form.pages();
      if (source.id) form.details('Image ID', source.id);
    }
    return function () {
      if (!mediaId() && !url() && !alt()) return null;
      var item = { alt: alt(), size: imgSize() };
      optional(item, 'media_id', mediaId()); optional(item, 'url', url());
      if (image) {
        item.id = imgId; item.slot = imgSlot(); item.align = imgAlign();
        optional(item, 'tooltip', tooltip());
        imagePlace({ elImage: { align: source.align, shown: shown, tip: source.tooltip || '', wrap: source.tooltip_wrap } }, item);
        withPages(item, imgPages);
      }
      return item;
    };
  }

  function simpleEntry(form, source) {
    // The original flat lists use data-list-field (funnel.ts collectList).
    var fields = {
      'footer.links': [['label', 'Link label'], ['href', 'Web address']],
      footer_link_row: [['label', 'Link label', 'footer-link-label'], ['href', 'Web address', 'footer-link-href']],
      footer_social: [['platform', 'Platform'], ['url', 'Web address']],
      'trust_strip.logos': [['media_id', 'Logo image'], ['alt', 'Alt text']],
      'benefit_bar.items': [['icon', 'Icon'], ['text', 'Benefit']]
    }[form.kind];
    var readers = fields.map(function (f) {
      return form.input(f[2] || 'list-field="' + f[0] + '"', f[1], source[f[0]], f[0] === 'icon' ? choices.icons : null);
    });
    return function () {
      var item = {};
      fields.forEach(function (f, i) { item[f[0]] = readers[i](); });
      return readers.some(function (read) { return read() !== ''; }) ? item : null;
    };
  }

  function rowEditor(state, kind, original, changed) {
    var source = original || {};
    var template = state.templates[kind];
    var controls = template && document.importNode(template.content, true);
    var row = element('div');
    row.className = 'lg-tplbox-row';
    row.frameAction = rowAttributes[kind];
    row.setAttribute('data-' + (kind === 'cta_cond_row' ? 'cta-cond' : row.frameAction) + '-row', '');
    var shownWhen = [];
    function refresh() {
      shownWhen.forEach(function (item) { item.container.hidden = !item.show(); });
    }
    function watch(container, show) { if (show) shownWhen.push({ container: container, show: show }); }

    // Read only fields that received an edit. A second control in this row may
    // still show an inherited, rounded, or text-only view of a stored value.
    function input(marker, label, value, options, show, multiline) {
      var selector = '[data-' + marker + ']';
      var el = controls && controls.querySelector(selector);
      var mediaKey = marker === 'list-field="media_id"' ? 'media_id' : marker === 'list-field="logo_media_id"' ? 'logo_media_id' : null;
      var media = el && el.closest('[data-media-field]');
      if (mediaKey && !media) {
        var holder = element('div');
        holder.innerHTML = rowMedia[mediaKey];
        media = holder.querySelector('[data-media-field]');
        el = media.querySelector('input');
      }
      if (!el) {
        el = element(options ? 'select' : multiline ? 'textarea' : 'input');
        var attr = marker.split('=');
        el.setAttribute('data-' + attr[0], attr.length === 1 ? '' : attr[1].replace(/"/g, ''));
        if (options) {
          var blank = marker === 'ft-block-level' ? ${jsonForScriptTag(FREE_TEXT_LEVEL_DEFAULT)} : 'Theme default';
          (Array.isArray(options) ? options : Object.keys(options)).forEach(function (key) {
            option(el, key, Array.isArray(options) ? (key ? key.replace(/_/g, ' ') : blank) : options[key]);
          });
        }
      }
      var wrap = element(media ? 'div' : 'label', label + ' ');
      if (!media && el.getAttribute('type') === 'hidden') el.setAttribute('type', 'text');
      el.className = options ? 'form-select' : 'form-input';
      el.setAttribute('aria-label', label);
      fillControl(el, value, marker);
      var current = el.value;
      el.frameEdit = function () {
        current = el.value;
        if (media) syncMedia(el);
        refresh();
        changed();
      };
      wrap.appendChild(media || el);
      row.appendChild(wrap);
      if (media) prepareMedia(el, state);
      watch(wrap, show);
      // The shared picker writes its hidden input directly after Choose.
      return function () { return el.framePicking ? el.value : current; };
    }
    function rows(key, label, items, addAttr, show) {
      var wrap = element('fieldset');
      var legend = element('legend', label);
      if (key === 'cta_cond_row') legend.innerHTML = ${jsonForScriptTag(CTA_CONDITION_HELP_HTML)};
      wrap.appendChild(legend);
      var box = element('div');
      wrap.appendChild(box);
      row.appendChild(wrap);
      var read = listEditor(state, box, key, items, changed);
      addButton(wrap, 'Add ' + label.toLowerCase(), box.frameAdd, addAttr);
      watch(wrap, show);
      return read;
    }
    function pages() {
      var pt = source.pages || {};
      var mode = input('pt-mode', 'Show on', pt.mode || 'all', choices.pages);
      var range = function () { return mode() === 'range'; };
      var from = input('pt-from', 'From page', pt.from, null, range);
      var to = input('pt-to', 'To page', pt.to, null, range);
      var specific = input('pt-list', 'Specific pages', (pt.pages || []).join(', '), null,
        function () { return mode() === 'list'; });
      return function () { return pageTarget(mode(), from(), to(), specific()); };
    }
    function details(key, value) {
      var text = typeof value === 'string' ? value : JSON.stringify(value);
      row.appendChild(element('p', key + ' · ' + text));
    }

    var draw = rowReaders[kind] || simpleEntry;
    var readFields = draw({ kind: kind, input: input, pages: pages, rows: rows, details: details, answerFields: state.answerFields }, source);
    var baseline = readFields();
    row.frameRead = function () {
      var value = readFields();
      if (original && same(baseline, value)) return copy(original);
      if (!original || !value || (source.type && value.type !== source.type)) return value;
      var result = patch(original, baseline, value);
      if (kind === 'free_text_block' && value.html !== undefined && (!baseline || value.html !== baseline.html) &&
          Object.prototype.hasOwnProperty.call(original, 'text')) delete result.text;
      return result;
    };
    refresh();
    return row;
  }
  function newId(prefix) { return prefix + '_' + Date.now() + '_' + Math.floor(Math.random() * 100000); }
  function pageTarget(mode, from, to, specific) {
    if (!mode || mode === 'all') return null;
    var result = { mode: mode };
    if (mode === 'range') { result.from = from ? Number(from) : 1; result.to = to ? Number(to) : result.from; }
    if (mode === 'list') result.pages = specific.split(',').map(function (v) { return v.trim(); })
      .filter(function (v) { return v !== '' && isFinite(Number(v)); }).map(Number);
    return result;
  }

  function projection(record, config, unmatched) {
    var base = config && config.effective_frame;
    if (!base) {
      var blob = document.getElementById('lg-quote-data');
      // templates.ts loadBoot / currentEffectiveFrameForDraft. Prefer the
      // binding's current target on pages that can switch between funnels.
      var boot = blob && JSON.parse(blob.textContent || '{}');
      var frame = boot && boot.frame;
      if (frame && (frame.frame_config === undefined || same(frame.frame_config || {}, record || {}))) {
        base = frame.effective_frame;
        unmatched.push.apply(unmatched, frame.unmatched_presets || []);
        unmatched.notes = frame.unmatched_notes;
      }
    }
    function overlay(target, source) {
      Object.keys(source || {}).forEach(function (key) {
        var value = source[key];
        var existing = Object.prototype.hasOwnProperty.call(target, key) && target[key];
        var merged = object(value) ? overlay(object(existing) ? existing : {}, value) : copy(value);
        Object.defineProperty(target, key, { value: merged, writable: true, enumerable: true, configurable: true });
      });
      return target;
    }
    return overlay(copy(base || {}), record);
  }

  var brandDefaults = { enabled: false, layout: 'row', slot: 'below_section', align: 'left' };
  function displayValue(state, path) {
    var value = get(state.effective, path);
    if (value === undefined && path.indexOf('header.') === 0) {
      var family = state.effective.template;
      if (!Object.prototype.hasOwnProperty.call(templateHeaders, family)) family = '${frame.DEFAULT_FRAME_TEMPLATE_ID}';
      return get(templateHeaders[family], path.slice('header.'.length));
    }
    if (value === undefined && path === 'section_slot.card') {
      return get(templateCards, state.effective.template || '') || templateCards['${frame.DEFAULT_FRAME_TEMPLATE_ID}'];
    }
    if (path === 'footer.hide_on_mobile') return value === true || get(state.effective, 'mobile.hide_footer') === true;
    if (value === undefined && path === 'back.history_fallback') {
      return ${frame.FRAME_TEMPLATES[frame.DEFAULT_FRAME_TEMPLATE_ID].defaults.back.history_fallback};
    }
    if (value == null && path.indexOf('redirect.') === 0) {
      var key = path.slice('redirect.'.length);
      var fallback = redirectDefaults[key];
      // Templates uses placeholder copy for text, and resolved choices for the design switches.
      if (typeof fallback === 'boolean' || ['corners','headline_size','animation','animation_size'].indexOf(key) >= 0 ||
          /_role$/.test(path)) return fallback;
    }
    if (value === undefined && path.indexOf('brand_logos.') === 0) return brandDefaults[path.slice('brand_logos.'.length)];
    return value;
  }
  // quotes-tabs/funnel.ts:2123 controlValueOf and :2745 populateAllControls.
  function scalarValue(el, path) {
    if (el.getAttribute('type') === 'checkbox') return el.checked;
    if (el.value !== '') return el.value;
    return ['back.label','disclosure.text','disclosure.link_label','header.cta.label'].indexOf(path) >= 0 ? '' : null;
  }
  function syncMedia(el) {
    var media = el.closest('[data-media-field]');
    if (!media) return;
    var thumb = media.querySelector('[data-media-thumb]');
    var clear = media.querySelector('[data-media-clear]');
    if (thumb) {
      if (el.value) thumb.setAttribute('src', /^(\/|https?:\/\/|data:)/i.test(el.value) ? el.value : '/media/' + el.value);
      else thumb.removeAttribute('src');
      thumb.className = el.value ? 'lg-media-thumb' : 'lg-media-thumb lg-hidden';
    }
    if (clear) clear.classList[el.value ? 'remove' : 'add']('lg-hidden');
  }
  function prepareMedia(el, state) {
    var media = el.closest('[data-media-field]');
    if (!media) return;
    // The native chooser belongs to the quote editor. A separately mounted
    // inspector can still show and edit the stored media reference.
    el.framePicking = false;
    el.setAttribute('type', state.quotePicker ? 'hidden' : 'text');
    if (el.getAttribute('data-frame-key') === 'header.logo_media_id') el.readOnly = !state.quotePicker;
    media.querySelector('[data-media-choose]').hidden = !state.quotePicker;
    syncMedia(el);
  }
  function paint(state, path, value) {
    var controls = state.controls[path] || [];
    var unmatched;
    var matched = false;
    if (state.kept[path]) {
      state.kept[path].parentNode.removeChild(state.kept[path]);
      delete state.kept[path];
    }
    controls.forEach(function (el) {
      if (el.tagName === 'SELECT') clearKept(el);
      if (el.hasAttribute('data-role-pick')) {
        var selected = el.getAttribute('data-role-pick') === value;
        el.classList[selected ? 'add' : 'remove']('selected');
        el.setAttribute('aria-pressed', String(selected));
        matched = matched || selected;
        unmatched = unmatched || el.closest('[data-role-strip]');
      } else {
        fillControl(el, value, path);
        if (el.getAttribute('type') === 'radio') {
          var tile = el.closest('.lg-tpl2-ptype, .lg-tpl2-seg-item');
          if (tile) tile.classList[el.checked ? 'add' : 'remove']('active');
          matched = matched || el.checked;
          unmatched = unmatched || el.closest('[role="radiogroup"]') || el.parentNode;
        }
        if (el.closest('[data-media-field]')) syncMedia(el);
      }
    });
    if (value != null && value !== '' && unmatched && !matched) {
      var kept = element('span', keptLabel(path, value));
      kept.setAttribute('data-frame-kept', path);
      unmatched.appendChild(kept);
      state.kept[path] = kept;
    }
    if (path === 'progress.style') {
      state.progressStyle = value;
      if (value && value !== 'hidden') state.lastStyle = value;
      var toggle = state.slot.querySelector('#lg-tpl-progress-show-checkbox');
      if (toggle) toggle.checked = value !== 'hidden';
      each(state.slot, '[data-dyn-progress-controls]', function (block) {
        block.hidden = block.getAttribute('data-dyn-progress-controls') !== value;
      });
    }
    if (path === 'progress.icon') state.progressIcon = value;
    if (path === 'progress.style' || path === 'progress.icon') {
      // Templates tab syncProgressIconRow: the numbered label is part of the style.
      var iconStyle = state.progressStyle === 'icon_on_track';
      var visible = {
        'lg-tpl-progress-icon-row': iconStyle, 'lg-tpl-progress-icon-media-row': iconStyle && state.progressIcon === 'custom',
        'lg-tpl-progress-showlabel-row': state.progressStyle !== 'numbered', 'lg-tpl-progress-numbered-note': state.progressStyle === 'numbered'
      };
      Object.keys(visible).forEach(function (id) {
        var container = state.slot.querySelector('#' + id);
        if (container) container.classList[visible[id] ? 'remove' : 'add']('lg-hidden');
      });
    }
  }
  function remember(state, path, value, explicit) {
    state.edits[path] = function () { return value; };
    state.edits[path].explicit = explicit;
    paint(state, path, value);
  }
  function mount(slot) {
    slot.paintFrameHeader = wireHeaderAndPhoneControls(slot, function (input, explicit) {
      var state = slot.frameState;
      if (!state) return;
      var path = input.getAttribute('data-frame-key');
      remember(state, path, scalarValue(input, path), explicit);
      notify(state);
    });
    var logoFile = slot.querySelector('[data-frame-key="header.logo_media_id"]');
    if (logoFile) onFunnelLogoPicked(logoFile, function (value) {
      var state = slot.frameState;
      if (!state || !logoFile.framePicking) return;
      state.pickedLogo = value;
      remember(state, 'header.logo_source', 'manual');
      notify(state);
    });
    function edited(event) {
      var state = slot.frameState;
      var el = event.target;
      if (!state || el.disabled) return;
      if (el.frameEdit) { el.frameEdit(); return; }
      if (el.id === 'lg-tpl-progress-show-checkbox') {
        remember(state, 'progress.style', el.checked ? state.lastStyle || 'bar' : 'hidden');
        return;
      }
      var key = el.framePath;
      if (!key || (el.getAttribute('type') === 'radio' && !el.checked)) return;
      if (key === 'section_slot.card') {
        if (event.type === 'input') return;
        var previous = state.edits[key] ? state.edits[key]() : state.initial[key];
        if (previous === 'card' && el.value === 'bare' && !window.confirm(${jsonForScriptTag(REMOVE_QUESTION_CARD)})) {
          paint(state, key, previous);
          return;
        }
      }
      remember(state, key, scalarValue(el, key));
    }
    slot.addEventListener('input', edited);
    slot.addEventListener('change', edited);
    slot.addEventListener('click', function (event) {
      var state = slot.frameState;
      var button = event.target.closest('button');
      if (!state || !button || button.disabled) return;
      if (button.hasAttribute('data-role-pick') && button.framePath) {
        remember(state, button.framePath, button.getAttribute('data-role-pick'));
        notify(state);
      }
      var listKey = button.getAttribute('data-tplbox-add') || button.getAttribute('data-add-list-row');
      if (listKey && state.boxes[listKey]) state.boxes[listKey].frameAdd();
      // The quote media picker sets the hidden input directly (funnel.ts
      // writeMediaFieldValue). A cancelled pick compares equal at collection.
      if (button.hasAttribute('data-media-choose') || button.hasAttribute('data-media-clear')) {
        var media = button.closest('[data-media-field]');
        var field = media && media.querySelector('input');
        if (!field || (!field.framePath && !field.frameEdit)) return;
        if (field === logoFile && button.hasAttribute('data-media-clear')) {
          var source = state.controls['header.logo_source'];
          if (source && source[0].value === 'manual') remember(state, 'header.logo_source', 'site');
        }
        if (button.hasAttribute('data-media-clear')) { field.value = ''; syncMedia(field); }
        field.framePicking = true;
        if (field.frameEdit) field.frameEdit();
        else state.edits[field.framePath] = function () { return scalarValue(field, field.framePath); };
        notify(state);
      }
    });
  }
  function populate(record, slot, ctx) {
    clearKept(slot);
    var config = ctx && ctx.config, unmatched = [];
    var state = {
      slot: slot, controlId: ctx && ctx.controlId, record: record, effective: projection(record, config, unmatched), unmatched: unmatched,
      inheritsBrandPages: get(record, 'brand_logos.pages') === undefined,
      controls: Object.create(null), kept: Object.create(null), initial: Object.create(null),
      edits: Object.create(null), boxes: Object.create(null), templates: Object.create(null),
      quotePicker: !!(slot.closest('#lg-quote-editor') && document.getElementById('lg-media-picker')),
      answerFields: { __state: 'State', __device: 'Device', __hour: 'Hour', __weekday: 'Weekday', __page: 'Page number' }
    };
    (config && config.answerFields || []).forEach(function (f) { state.answerFields[f.internal_field] = f.label; });
    slot.frameState = state;
    function control(el, path) {
      if (ownerGroups.indexOf(path.split('.')[0]) < 0) return;
      el.framePath = path;
      (state.controls[path] || (state.controls[path] = [])).push(el);
    }
    each(slot, '[data-frame-key]', function (el) {
      if (el.closest('[data-media-field]')) prepareMedia(el, state);
      control(el, el.getAttribute('data-frame-key'));
    });
    each(slot, '[data-role-pick-for]', function (el) { control(el, el.getAttribute('data-role-pick-for')); });
    each(slot, '[data-footer-hide-mobile]', function (el) {
      control(el, 'footer.hide_on_mobile');
      state.initial['mobile.hide_footer'] = get(state.effective, 'mobile.hide_footer');
    });
    var brand = slot.querySelector('[data-tplbox-panel="brand_logos"]');
    if (brand) Object.keys(brandDefaults).forEach(function (key) {
      var el = brand.querySelector('[data-bl-' + key + ']');
      if (el && !el.hasAttribute('data-frame-key')) control(el, 'brand_logos.' + key);
    });
    Object.keys(state.controls).forEach(function (path) {
      var value = displayValue(state, path);
      paint(state, path, value);
      var first = state.controls[path][0];
      state.initial[path] = first.getAttribute('type') === 'radio' || first.hasAttribute('data-role-pick')
        ? value : scalarValue(first, path);
    });
    if (slot.paintFrameHeader) slot.paintFrameHeader(true);
    // Brand-logo targeting belongs to the strip, independently of its items.
    if (brand && brand.querySelector('[data-pt-mode]')) {
      var pt = get(state.effective, 'brand_logos.pages') || {};
      var pageInputs = ['mode', 'from', 'to', 'list'].map(function (key) { return brand.querySelector('[data-pt-' + key + ']'); });
      var values = [pt.mode || 'all', pt.from, pt.to, (pt.pages || []).join(', ')];
      function readPages() { return pageTarget(values[0], values[1], values[2], values[3]); }
      pageInputs.forEach(function (el, i) {
        fillControl(el, values[i], 'brand_logos.pages');
        values[i] = el.value;
        el.frameEdit = function () { values[i] = el.value; state.edits['brand_logos.pages'] = readPages; };
      });
      state.initial['brand_logos.pages'] = readPages();
    }
    each(slot, 'template[data-tplbox-tpl], template[data-frame-list-tpl]', function (el) {
      state.templates[el.getAttribute('data-tplbox-tpl') || el.getAttribute('data-frame-list-tpl')] = el;
    });
    each(slot, '[data-tplbox-list], [data-frame-list]', function (box) {
      var path = box.getAttribute('data-tplbox-list') || box.getAttribute('data-frame-list');
      if (!Object.prototype.hasOwnProperty.call(rowAttributes, path)) return;
      state.boxes[path] = box;
      var items = get(state.effective, path) || [];
      state.initial[path] = items;
      var read = listEditor(state, box, path, items, function (buttonEdit) {
        state.edits[path] = read;
        if (buttonEdit) notify(state);
      });
    });

    // Show stored settings for which this surface has no editor (including
    // metadata and settings of older frames). Never register them as edits.
    var details = slot.querySelector('[data-frame-stored-details]');
    if (!details) { details = element('dl'); details.setAttribute('data-frame-stored-details', ''); slot.appendChild(details); }
    details.textContent = '';
    function describe(value, path) {
      if (Object.prototype.hasOwnProperty.call(state.initial, path)) return;
      if (object(value) && Object.keys(value).length) {
        Object.keys(value).forEach(function (key) { describe(value[key], path ? path + '.' + key : key); });
      } else if (path) {
        details.appendChild(element('dt', path.replace(/[._]/g, ' ')));
        details.appendChild(element('dd', typeof value === 'string' ? value : JSON.stringify(value)));
      }
    }
    describe(record || {}, '');
    // FULL-U3 (SB-6): the frame record loads after the panel's populate; a panel drawing rows from these inputs
    // (Back button › Where) repaints when they hold the stored values.
    if (slot.dispatchEvent && typeof Event === 'function') slot.dispatchEvent(new Event('lg:frame-populated', { bubbles: true }));
  }
  function collect(scratch, slot) {
    var state = slot.frameState;
    if (!state) return;
    var needsFrameMetadata = false;
    Object.keys(state.edits).forEach(function (path) {
      var value = state.edits[path]();
      if (!state.edits[path].explicit && same(value, state.initial[path])) return;
      if ((path === 'mobile.logo_size' || path === 'mobile.progress_position') && value === null) {
        if (get(scratch, path) !== undefined) {
          clearPhoneOverride(scratch, path.slice('mobile.'.length));
          needsFrameMetadata = true;
        }
        return;
      }
      if (path === 'header.logo_source' && value === 'manual' && !get(scratch, 'header.logo_media_id')) {
        var readFile = state.edits['header.logo_media_id'];
        var file = readFile && readFile();
        if (!file || (file === state.initial['header.logo_media_id'] && file !== state.pickedLogo)) return;
        put(scratch, 'header.logo_media_id', file);
      }
      if (path === 'footer.hide_on_mobile' && !value && get(state.effective, 'mobile.hide_footer') === true) {
        put(scratch, 'mobile.hide_footer', false);
      } else if (same(value, get(scratch, path))) return;
      // validateBrandLogos requires these three fields together on creation.
      // Optional siblings (slot, align, pages) stay sparse.
      if (path.indexOf('brand_logos.') === 0 && !object(scratch.brand_logos)) {
        scratch.brand_logos = {
          enabled: displayValue(state, 'brand_logos.enabled'), layout: displayValue(state, 'brand_logos.layout'),
          items: copy(get(state.effective, 'brand_logos.items') || [])
        };
      }
      if (path === 'brand_logos.pages' && !value) {
        // Removing an inherited range would reveal that same range again.
        if (state.inheritsBrandPages) scratch.brand_logos.pages = { mode: 'all' };
        else delete scratch.brand_logos.pages;
      }
      else put(scratch, path, value);
      if (path !== 'back.history_fallback') needsFrameMetadata = true;
    });
    // The first-screen Back setting validates on its own. Other frame edits
    // carry the template and version from quotes-tabs/funnel.ts writeConfigValue.
    if (needsFrameMetadata) {
      if (scratch.template === undefined) scratch.template = state.effective.template || '${frame.DEFAULT_FRAME_TEMPLATE_ID}';
      scratch.version = 1;
    }
  }
  inspector.widget('${WIDGET_ID}', { mount: mount, populate: populate, collect: collect });`;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "8b",
  owns,
  source: { kind: "script", html: renderFrame, script },
});
