import {
  FUNNEL_TOKEN_ROLES, THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE, THEME_RECORD_ROLE_TO_TOKEN_ROLE,
} from "../../../../public/leadgen/designs/theme";
import { escapeHtml } from "../../../templates/layout";
import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";
import type { CatalogueControl } from "../types";

export const WIDGET_ID = "colour";

const colourControls = CATALOGUE.find(entry => entry.id === "theme-colours")?.controls ?? [];
const tableId = "theme-colours/links/exact-codes/all-14-colours";
const table = colourControls.flatMap(control => control.items ?? []).find(control => control.id === tableId);
const rows = (table?.drawn as { rows?: unknown } | undefined)?.rows;
if (!Array.isArray(rows) || rows.length !== FUNNEL_TOKEN_ROLES.length) {
  throw new Error(`Expected ${FUNNEL_TOKEN_ROLES.length} colour rows in ${tableId}`);
}
const roleNames = Object.fromEntries(FUNNEL_TOKEN_ROLES.map((role, index) => {
  const row: unknown = rows[index];
  if (!Array.isArray(row) || typeof row[0] !== "string" || !row[0]) {
    throw new Error(`Missing colour name for ${role} in ${tableId}`);
  }
  return [role, row[0]] as const;
}));

const tokenRoles = { ...THEME_RECORD_ROLE_TO_TOKEN_ROLE, ...THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE };
// Catalogue control ids identify the rows. Visible captions and their order come from the catalogue.
const recordKeyForSwatch: Readonly<Record<string, keyof typeof tokenRoles>> = {
  page: "page_bg", "cards-and-pop-ups": "card", text: "text", "muted-text": "text_muted",
  "brand-and-buttons": "brand_primary", success: "success", accent: "accent", error: "error",
  "brand-secondary": "brand_secondary", "soft-fill": "surface_wash", border: "border",
  button: "button_primary_bg", "button-text": "button_primary_text", "secondary-button": "button_secondary_bg",
};

function colourRow(control: CatalogueControl): string {
  const key = recordKeyForSwatch[control.id.slice(control.id.lastIndexOf("/") + 1)]!;
  const role = tokenRoles[key];
  const group = Object.hasOwn(THEME_RECORD_ROLE_TO_TOKEN_ROLE, key) ? "roles" : "extra_roles";
  const roleLabel = escapeHtml(roleNames[role]);
  const caption = escapeHtml(control.label);
  return `<div class="form-group" data-colour-role="${role}" data-record-group="${group}" data-record-key="${key}" data-role-label="${roleLabel}">
    <label class="form-label"><span data-colour-swatch><input type="color" data-colour-picker aria-label="Pick ${caption}" /></span> ${caption}</label>
    <input type="text" class="form-input" data-colour-code spellcheck="false" aria-label="${caption} colour value" placeholder="Theme default" />
    <button type="button" data-insp-custom-kept disabled aria-pressed="true" hidden>Custom (kept)</button>
  </div>`;
}

function colourHtml(): string {
  const more = colourControls.find(control => control.id === "theme-colours/main/more-colours-8")!;
  const mainRows = colourControls.filter(control => control.tab === "Main" && control.t === "color");
  return `<style>
    [data-colour-swatch] { display:inline-flex; vertical-align:middle; width:24px; height:24px; border:1px solid currentColor; border-radius:4px; }
    [data-colour-swatch]:focus-within { outline:2px solid currentColor; outline-offset:2px; }
    [data-colour-picker] { opacity:0; width:100%; height:100%; cursor:pointer; }
  </style>${mainRows.map(colourRow).join("")}
  <details class="lg-insp-group"${more.open ? " open" : ""}><summary>${escapeHtml(more.label)}</summary>
    ${more.items!.map(colourRow).join("")}
  </details>`;
}

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "8b",
  owns: [
    ...Object.keys(THEME_RECORD_ROLE_TO_TOKEN_ROLE).map(key => `roles.${key}`),
    ...Object.keys(THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE).map(key => `extra_roles.${key}`),
    ...Object.values(tokenRoles).map(role => `palette.${role}`),
  ],
  source: {
    kind: "script",
    html: colourHtml,
    script: `
  // Inline literals follow theme.ts:2705. Saved literals follow themes-handlers.ts:64.
  function isHex(value, inline) {
    if (typeof value !== 'string') return false;
    return inline ? /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)
      : /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value);
  }
  // Compare spellings as wireHexInputs does (ui-theme-manager.ts:1758-1759).
  // Keep the stored spelling and compare the alpha digits too on an inline theme.
  function expandedHex(hex) {
    var digits = hex.slice(1);
    if (digits.length <= 4) digits = digits.replace(/./g, '$&$&');
    return '#' + digits.toLowerCase();
  }
  function showSwatch(row, value) {
    var hex = isHex(value, row.colourInline);
    row.querySelector('[data-colour-swatch]').style.backgroundColor = hex ? value : '';
    row.querySelector('[data-colour-picker]').value = hex ? expandedHex(value).slice(0, 7) : '#000000';
  }
  function editColour(event) {
    var input = event.target;
    if (!input.hasAttribute('data-colour-code') && !input.hasAttribute('data-colour-picker')) return;
    var row = input.closest('[data-colour-role]');
    var code = row.querySelector('[data-colour-code]');
    var initialHex = row.colourInitialHex;
    if (input !== code) {
      if (isHex(code.value, row.colourInline) && expandedHex(code.value).slice(0, 7) === input.value) return;
      code.value = initialHex && initialHex.slice(0, 7) === input.value ? row.colourInitial : input.value;
    }
    var unchanged = code.value === row.colourInitial ||
      (initialHex && isHex(code.value, row.colourInline) && expandedHex(code.value) === initialHex);
    row.colourEdit = unchanged ? undefined : code.value;
    row.querySelector('[data-insp-custom-kept]').hidden = !row.colourCustom || row.colourEdit !== undefined;
    showSwatch(row, code.value);
  }
  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot) {
      slot.addEventListener('input', editColour);
      slot.addEventListener('change', editColour);
    },
    populate: function (record, slot, ctx) {
      var kind = ctx.config && ctx.config.record;
      slot.hidden = kind !== 'inline' && kind !== 'theme-record';
      if (slot.hidden) return;
      var inline = kind === 'inline';
      var rows = slot.querySelectorAll('[data-colour-role]');
      var labels = Object.create(null);
      Array.prototype.forEach.call(rows, function (row) {
        labels[row.getAttribute('data-colour-role')] = row.getAttribute('data-role-label');
      });
      Array.prototype.forEach.call(rows, function (row) {
        row.colourInline = inline;
        row.colourGroup = inline ? 'palette' : row.getAttribute('data-record-group');
        row.colourKey = row.getAttribute(inline ? 'data-colour-role' : 'data-record-key');
        var group = record[row.colourGroup];
        var value = group && Object.prototype.hasOwnProperty.call(group, row.colourKey) ? group[row.colourKey] : undefined;
        var alias = inline && typeof value === 'string' && labels[value];
        var hex = isHex(value, inline);
        row.colourInitialHex = hex ? expandedHex(value) : '';
        row.colourInitial = hex ? value : alias ? 'Follows ' + alias : '';
        row.colourCustom = value !== undefined && !hex && !alias;
        row.colourEdit = undefined;
        var code = row.querySelector('[data-colour-code]');
        code.value = row.colourInitial;
        code.placeholder = row.colourCustom ? 'Hex code' : 'Theme default';
        var kept = row.querySelector('[data-insp-custom-kept]');
        kept.hidden = !row.colourCustom;
        if (row.colourCustom) kept.setAttribute('title', typeof value === 'string' ? value : JSON.stringify(value));
        else kept.removeAttribute('title');
        showSwatch(row, value);
      });
    },
    collect: function (scratch, slot) {
      if (slot.hidden) return;
      var edits = Array.prototype.filter.call(slot.querySelectorAll('[data-colour-role]'), function (row) {
        if (row.colourEdit === undefined) return false;
        if (!isHex(row.colourEdit, row.colourInline)) {
          throw new Error('Enter a hex colour such as #1B3A5C for ' + row.getAttribute('data-role-label') + '.');
        }
        return true;
      });
      edits.forEach(function (row) {
        var group = row.colourGroup;
        if (scratch[group] === undefined) scratch[group] = {};
        scratch[group][row.colourKey] = row.colourEdit;
      });
    }
  });`,
  },
});
