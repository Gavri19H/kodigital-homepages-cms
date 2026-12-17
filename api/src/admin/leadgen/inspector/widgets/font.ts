import { LEADGEN_SELF_HOSTED_FONT_FAMILIES, selfHostedFontFaceCss } from "../../../../public/leadgen/designs/fonts.generated";
import {
  isThemeRecordFontName, THEME_FONT_IDS, THEME_FONT_STACKS, THEME_RECORD_FONT_NAMES, THEME_RECORD_FONT_STACKS,
  type ThemeRecordFontName,
} from "../../../../public/leadgen/designs/theme";
import { escapeHtml } from "../../../templates/layout";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";

export const WIDGET_ID = "font";

// B1: every offered theme-record font is served
export const THEME_RECORD_FONT_LEGACY_NAMES: ReadonlySet<ThemeRecordFontName> = new Set();
export const FONT_NOT_SERVED_NOTE = "Shows as default font";
export const THEME_FONT_PREVIEW_CSS = selfHostedFontFaceCss(LEADGEN_SELF_HOSTED_FONT_FAMILIES);
const fontScreen = CATALOGUE.find(entry => entry.id === "theme-fonts")!;
const headingPictures = fontScreen.controls.find(control => control.id === "theme-fonts/fonts/heading-font")!;
export const THEME_HEADING_FONT_PICTURES: readonly ThemeRecordFontName[] =
  headingPictures.options!.map(option => option.label).filter(isThemeRecordFontName);

const inlineFonts = Object.fromEntries(THEME_FONT_IDS.map(id => {
  const family = THEME_FONT_STACKS[id].split(",")[0]!.replace(/^'|'$/g, "");
  return [id === "system" ? "Phone’s own font" : family, id];
}));
const recordFonts = Object.fromEntries(THEME_RECORD_FONT_NAMES.map(name => [name, name]));
const fallbackFonts = [
  ...THEME_RECORD_FONT_LEGACY_NAMES,
  ...Object.entries(inlineFonts).filter(([name]) => !LEADGEN_SELF_HOSTED_FONT_FAMILIES.includes(name)).map(([, id]) => id),
];
const formats = {
  inline: { heading: "display", body: "body", fonts: inlineFonts },
  "theme-record": { heading: "headline_font", body: "body_font", fonts: recordFonts },
};

function fontHtml(): string {
  const buttons = THEME_HEADING_FONT_PICTURES.map(name => {
    const label = escapeHtml(name);
    return `<button type="button" data-font-picture="${label}" aria-pressed="false" style="font-family:${escapeHtml(THEME_RECORD_FONT_STACKS[name])}"><span data-insp-drawing aria-hidden="true" style="font-size:15px;font-weight:700">Aa</span>${label}</button>`;
  }).join("");
  return `<style>${THEME_FONT_PREVIEW_CSS}</style><div class="studio-segmented lg-insp-pics" role="group" aria-label="Heading font">${buttons}</div>
    <label><span class="form-label">All heading fonts</span><select class="form-select" data-font-field="heading"></select></label>
    <label><span class="form-label">Body font</span><select class="form-select" data-font-field="body"></select></label>`;
}

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "8b",
  owns: ["typography.headline_font", "typography.body_font", "typography.display", "typography.body"],
  source: {
    kind: "script",
    html: fontHtml,
    script: `
  var formats = ${jsonForScriptTag(formats)};
  var stacks = ${jsonForScriptTag({ ...THEME_FONT_STACKS, ...THEME_RECORD_FONT_STACKS })};
  var fallbackFonts = ${jsonForScriptTag(fallbackFonts)};

  function addOption(select, value, label) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    option.style.fontFamily = stacks[value] || '';
    select.appendChild(option);
    return option;
  }

  function previewFont(select) {
    var value = select.value === 'same_as_headings' ? select.inspectorHeading.value : select.value;
    select.style.fontFamily = stacks[value] || '';
    select.inspectorFontNote.hidden = fallbackFonts.indexOf(value) === -1;
  }

  function fillSelect(select, fonts, stored) {
    select.textContent = '';
    var matched = false;
    Object.keys(fonts).forEach(function (label) {
      addOption(select, fonts[label], label);
      if (fonts[label] === stored) matched = true;
    });
    if (!matched && stored !== undefined) {
      var kept = addOption(select, '', 'Custom (kept)');
      kept.setAttribute('disabled', '');
      kept.setAttribute('data-insp-custom-kept', '');
      kept.setAttribute('title', typeof stored === 'string' ? stored : JSON.stringify(stored));
    }
    select.value = matched ? stored : '';
    previewFont(select);
    select.inspectorStoredFont = stored;
    select.inspectorPickedFont = undefined;
  }

  function showHeading(slot, heading) {
    Array.prototype.forEach.call(slot.querySelectorAll('[data-font-picture]'), function (button) {
      button.setAttribute('aria-pressed', String(!button.disabled && button.value === heading.value));
    });
  }

  function fontSelect(slot, ctx, field, controlId) {
    var local = slot.querySelector('[data-font-field="' + field + '"]');
    var row = ctx.covered && ctx.covered[controlId];
    var select = row && row.querySelector('select[data-insp-input]');
    if (select) slot.removeChild(local.parentNode);
    else select = local;
    var note = document.createElement('small');
    note.className = 'form-help';
    note.setAttribute('data-font-note', field);
    note.textContent = ${jsonForScriptTag(FONT_NOT_SERVED_NOTE)};
    note.hidden = true;
    select.parentNode.appendChild(note);
    select.inspectorFontNote = note;
    return select;
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var heading = fontSelect(slot, ctx, 'heading', 'theme-fonts/fonts/all-heading-fonts');
      var body = fontSelect(slot, ctx, 'body', 'theme-fonts/fonts/body-font');
      slot.inspectorFontFields = { heading: heading, body: body };
      body.inspectorHeading = heading;
      slot.addEventListener('click', function (event) {
        var picture = event.target.closest('[data-font-picture]');
        if (!picture || picture.disabled || heading.value === picture.value) return;
        heading.value = picture.value;
        heading.dispatchEvent(new Event('change', { bubbles: true }));
      });
      function edited(event) {
        var select = event.target;
        if (select.disabled || !select.value) return;
        previewFont(select);
        select.inspectorPickedFont = select.value;
        var kept = select.querySelector('[data-insp-custom-kept]');
        if (kept) select.removeChild(kept);
        if (select === heading) {
          showHeading(slot, heading);
          if (body.value === 'same_as_headings') previewFont(body);
        }
      }
      [heading, body].forEach(function (select) {
        select.addEventListener('input', edited);
        select.addEventListener('change', edited);
      });
    },
    populate: function (record, slot, ctx) {
      var kind = ctx.config && ctx.config.record;
      var format = Object.prototype.hasOwnProperty.call(formats, kind) && formats[kind];
      var fonts = format ? format.fonts : {};
      var typography = record.typography || {};
      var fields = slot.inspectorFontFields;
      Object.keys(fields).forEach(function (field) {
        var select = fields[field];
        var key = format && format[field];
        select.inspectorFontKey = key;
        select.disabled = !format;
        var inherits = field === 'body' && format && ctx.config.inheritBody;
        var options = inherits ? Object.assign({ 'Same as headings': 'same_as_headings' }, fonts) : fonts;
        var stored = inherits && typography.body_follows_heading === true ? 'same_as_headings' : format && typography[key];
        fillSelect(select, options, stored);
      });
      Array.prototype.forEach.call(slot.querySelectorAll('[data-font-picture]'), function (button) {
        button.value = fonts[button.getAttribute('data-font-picture')] || '';
        button.disabled = !button.value;
      });
      showHeading(slot, fields.heading);
    },
    collect: function (scratch, slot) {
      var fields = slot.inspectorFontFields;
      Object.keys(fields).forEach(function (field) {
        var select = fields[field];
        var picked = select.inspectorPickedFont;
        if (picked === undefined) return;
        var key = select.inspectorFontKey;
        if (field === 'body') {
          if (picked === 'same_as_headings') {
            if (select.inspectorStoredFont !== picked) {
              if (!scratch.typography) scratch.typography = {};
              scratch.typography.body_follows_heading = true;
            }
            return;
          }
          if (scratch.typography) delete scratch.typography.body_follows_heading;
        }
        // A full scratch can carry a newly saved value. A sparse PATCH starts empty.
        var current = scratch.typography && scratch.typography[key];
        if (current === undefined) current = select.inspectorStoredFont;
        if (current === picked) return;
        if (scratch.typography === undefined) scratch.typography = {};
        scratch.typography[key] = picked;
      });
    }
  });`,
  },
});
