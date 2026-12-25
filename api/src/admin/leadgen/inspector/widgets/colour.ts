import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import {
  baseTokenForRole, FUNNEL_TOKEN_ROLES, THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE, THEME_RECORD_ROLE_TO_TOKEN_ROLE,
} from "../../../../public/leadgen/designs/theme";
import { escapeHtml } from "../../../templates/layout";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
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
  return `<div class="form-group" data-colour-control="${control.id}" data-colour-role="${role}" data-record-group="${group}" data-record-key="${key}" data-role-label="${roleLabel}">
    <label class="form-label"><span data-colour-swatch><input type="color" data-colour-picker aria-label="Pick ${caption}" /></span> ${caption}</label>
    <input type="text" class="form-input" data-colour-code spellcheck="false" aria-label="${caption} colour value" placeholder="Theme default" />
    <button type="button" data-insp-custom-kept disabled aria-pressed="true" hidden>Custom (kept)</button>
  </div>`;
}

const mainId = "theme-colours/main/brand-and-buttons-2";
const linksId = "theme-colours/links/";
const exactId = linksId + "exact-codes/";
const brandChoices = colourControls.find(control => control.id === mainId)!.options!;
const baseColours = Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, baseTokenForRole(getFunnelDesign(), role)]));

export function colourBaseData(): string {
  return `<script type="application/json" data-colour-base>${jsonForScriptTag(baseColours)}</script>`;
}

export function colourModeHtml(oneColour: boolean): string {
  return `<fieldset data-colour-mode data-colour-control="${mainId}"><legend class="form-label">Brand and buttons</legend>
    <div class="studio-segmented lg-insp-chips">
    ${brandChoices.map(({ label }, i) => `<button type="button" data-colour-pair="${i === 0 ? "one" : "separate"}" aria-pressed="${(i === 0) === oneColour}">${escapeHtml(label)}</button>`).join("")}
    </div></fieldset>`;
}

export function colourLinksHtml(includeInline: boolean): string {
  const options = FUNNEL_TOKEN_ROLES.map(role => `<option value="${role}">${escapeHtml(roleNames[role])}</option>`).join("");
  const inline = includeInline ? `<table data-colour-follow-table><caption>Colours that follow another colour</caption>
    <thead><tr><th>Colour</th><th>Follows</th><th>Shows as</th></tr></thead><tbody></tbody></table>` : "";
  return `<section data-colour-links>
    <div data-colour-control="${linksId}colours-that-follow-another-colour">
      ${inline}<p data-colour-record-note>Colour links are kept on funnel themes.</p>
    </div>
    ${includeInline ? `<fieldset data-colour-selects data-colour-control="${linksId}make-a-colour-follow-another"><legend>Make a colour follow another</legend>
      <select class="form-select" data-colour-source aria-label="Make a colour follow another"><option value="">Choose a colour…</option>${options}</select>
      <select class="form-select" data-colour-target aria-label="Colour to follow"><option value="">Choose the colour it follows…</option>${options}</select>
    </fieldset>
    <div class="lg-insp-buttons" data-colour-link-actions data-colour-control="${linksId}btns-3">
      <button type="button" data-colour-break>Break the link (keep today’s colour)</button>
      <button type="button" data-colour-reset>Reset to the base design</button>
    </div>` : ""}
    <details class="lg-insp-group" data-colour-group><summary>Exact codes</summary>
      <table data-colour-exact-table data-colour-control="${tableId}"><caption>All 14 colours</caption><thead><tr><th>Colour</th><th>Code or link</th></tr></thead>
        <tbody>${FUNNEL_TOKEN_ROLES.map(role => `<tr><th scope="row">${escapeHtml(roleNames[role])}</th><td data-colour-exact="${role}"></td></tr>`).join("")}</tbody>
      </table>
      <div data-colour-control="${exactId}btns-2">
        <div class="lg-insp-buttons"><button type="button" data-colour-copy>Copy all codes</button> <button type="button" data-colour-paste>Paste codes</button></div>
        <div data-colour-transfer></div><output data-colour-status aria-live="polite"></output>
      </div>
    </details>
  </section>`;
}

export const COLOUR_TOOLS_STYLE = `
  [data-colour-mode], [data-colour-selects] { border:0; padding:0; margin:0 0 .75rem; min-width:0; }
  [data-colour-mode] .lg-insp-chips, [data-colour-tabs] { display:flex; flex-wrap:wrap; gap:4px; }
  [data-colour-pair], [data-colour-tabs] button { padding:4px 9px; font:inherit; color:inherit; background:transparent; cursor:pointer; }
  [data-colour-pair] { border:1px solid var(--c-border,currentColor); border-radius:999px; }
  [data-colour-pair][aria-pressed="true"] { background:var(--insp-navy,var(--c-primary,#1B3A5C)); color:white; }
  [data-colour-tabs] button { border:0; }
  [data-colour-tabs] [aria-pressed="true"] { font-weight:700; box-shadow:inset 0 -2px currentColor; }
  [data-colour-follow-table], [data-colour-exact-table], [data-colour-transfer] textarea { width:100%; }
  :is([data-colour-follow-table], [data-colour-exact-table]) :is(th,td,caption) { text-align:start; padding:.25rem; }
  [data-colour-link-actions][hidden] { display:none; }
  [data-colour-transfer] output { display:block; white-space:pre-line; }
`;

function colourHtml(): string {
  const more = colourControls.find(control => control.id === "theme-colours/main/more-colours-8")!;
  const mainRows = colourControls.filter(control => control.tab === "Main" && control.t === "color");
  return `<style>
    [data-colour-swatch] { display:inline-flex; vertical-align:middle; width:24px; height:24px; border:1px solid currentColor; border-radius:4px; }
    [data-colour-swatch]:focus-within { outline:2px solid currentColor; outline-offset:2px; }
    [data-colour-picker] { opacity:0; width:100%; height:100%; cursor:pointer; }
    ${COLOUR_TOOLS_STYLE}
  </style>${colourBaseData()}<div data-colour-tabs></div><div data-colour-main>${mainRows.map(colourRow).join("")}
  <details class="lg-insp-group" data-colour-group${more.open ? " open" : ""}><summary>${escapeHtml(more.label)}</summary>
    ${more.items!.map(colourRow).join("")}
  </details>${colourModeHtml(false)}</div>${colourLinksHtml(true)}`;
}

// Shared by the saved-theme island and the inspector. read() returns the raw
// stored or pending value. write() receives one batch in token-role names.
export const COLOUR_TOOLS_SCRIPT = `
  var colourLabels = ${jsonForScriptTag(roleNames)};
  var colourRoles = Object.keys(colourLabels);
  function isAlias(value) {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(colourLabels, value);
  }
  // themes-handlers.ts:64 and theme.ts:2705 accept different literal formats.
  function isHex(value, inline) {
    if (typeof value !== 'string') return false;
    return inline ? /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)
      : /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value);
  }

  function mountColourTabs(root, prefix) {
    var strip = root.querySelector('[data-colour-tabs]');
    var panels = [root.querySelector('[data-colour-main]'), root.querySelector('[data-colour-links]')];
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', 'Colour settings');
    var buttons = ['Main', 'Links'].map(function (name, index) {
      var button = document.createElement('button');
      var id = prefix + '-' + name.toLowerCase();
      button.setAttribute('type', 'button');
      button.setAttribute('id', id + '-tab');
      button.setAttribute('aria-controls', id);
      button.textContent = name;
      panels[index].setAttribute('id', id);
      panels[index].setAttribute('role', 'region');
      panels[index].setAttribute('aria-labelledby', id + '-tab');
      strip.appendChild(button);
      button.addEventListener('click', function () { select(index); });
      return button;
    });
    function select(index) {
      buttons.forEach(function (button, i) {
        button.setAttribute('aria-pressed', String(i === index));
        panels[i].hidden = i !== index;
      });
    }
    select(0);
  }

  function mountColourTools(root, read, write) {
    var one = root.querySelector('[data-colour-pair="one"]');
    var separate = root.querySelector('[data-colour-pair="separate"]');
    var table = root.querySelector('[data-colour-follow-table]');
    var note = root.querySelector('[data-colour-record-note]');
    var selects = root.querySelector('[data-colour-selects]');
    var source = root.querySelector('[data-colour-source]');
    var target = root.querySelector('[data-colour-target]');
    var actions = root.querySelector('[data-colour-link-actions]');
    var unlink = root.querySelector('[data-colour-break]');
    var reset = root.querySelector('[data-colour-reset]');
    var exact = root.querySelectorAll('[data-colour-exact]');
    var transfer = root.querySelector('[data-colour-transfer]');
    var status = root.querySelector('[data-colour-status]');
    var inline, base, separated, pasteInput, preview, confirm;
    var transferVersion = 0;

    function valid(value) { return isHex(value, inline) || (inline && isAlias(value)); }
    function brandValue() {
      var value = read('brand_primary');
      return inline && value === undefined ? 'brand_primary' : value;
    }
    function paired() {
      var brand = brandValue(), button = read('button_primary_bg');
      if (!valid(brand) || !valid(button)) return false;
      return inline ? brand === button : brand.toLowerCase() === button.toLowerCase();
    }
    function code(role) {
      var value = read(role);
      return value === undefined ? base[role] : value;
    }
    function apply(changes, origin) {
      Object.keys(changes).forEach(function (role) {
        if (read(role) === changes[role]) delete changes[role];
      });
      if (Object.keys(changes).length) write(changes, origin);
      refresh();
    }
    function edit(role, value, origin) {
      var changes = {};
      changes[role] = value;
      if (role === 'brand_primary' && !separated && paired()) {
        changes.button_primary_bg = inline && value === undefined ? 'brand_primary' : value;
      }
      apply(changes, origin);
    }
    one.addEventListener('click', function () {
      if (!valid(brandValue()) || (paired() && !separated)) return;
      separated = false;
      apply({ button_primary_bg: brandValue() });
    });
    separate.addEventListener('click', function () {
      separated = true;
      refresh();
    });
    if (source) {
      source.addEventListener('change', showSelection);
      target.addEventListener('change', function () {
        if (inline && isAlias(source.value) && isAlias(target.value)) edit(source.value, target.value, target);
      });
      unlink.addEventListener('click', function () {
        var alias = read(source.value);
        if (!inline || !isAlias(alias) || !isHex(base[alias], true)) return;
        var changes = {};
        // resolveTokens (theme.ts:1464-1466) follows exactly one base-design role.
        changes[source.value] = base[alias];
        apply(changes);
      });
      reset.addEventListener('click', function () {
        if (!inline || !isAlias(source.value)) return;
        var changes = {};
        changes[source.value] = undefined;
        apply(changes);
      });
    }
    function showSelection() {
      var selected = source.value;
      var value = read(selected);
      target.disabled = !selected;
      target.value = isAlias(value) ? value : '';
      unlink.disabled = !isAlias(value) || !isHex(base[value], true);
      reset.disabled = !selected || value === undefined;
    }
    function closeTransfer() {
      transferVersion++;
      transfer.textContent = '';
      status.textContent = '';
      pasteInput = null;
    }
    function textArea(label, value) {
      var input = document.createElement('textarea');
      input.setAttribute('aria-label', label);
      input.setAttribute('rows', '8');
      input.className = 'form-input';
      input.value = value;
      transfer.appendChild(input);
      input.focus();
      return input;
    }
    root.querySelector('[data-colour-copy]').addEventListener('click', function () {
      closeTransfer();
      var version = transferVersion;
      var text = colourRoles.map(function (role) { return colourLabels[role] + ': ' + code(role); }).join('\\n');
      function copyManually() {
        if (version !== transferVersion) return;
        var box = textArea('Copy all colour codes', text);
        box.readOnly = true;
        if (box.select) box.select();
        status.textContent = 'Select and copy these codes.';
      }
      var clipboard = window.navigator && window.navigator.clipboard;
      if (clipboard && clipboard.writeText) {
        clipboard.writeText(text).then(function () {
          if (version === transferVersion) status.textContent = 'Copied all 14 codes.';
        }, copyManually);
      } else copyManually();
    });

    function pasteChanges() {
      var changes = {}, seen = {};
      pasteInput.value.split(/\\r?\\n/).forEach(function (line) {
        if (!line.trim()) return;
        var colon = line.indexOf(':');
        var label = line.slice(0, colon).trim().toLowerCase();
        var role = colourRoles.find(function (key) { return colourLabels[key].toLowerCase() === label; });
        if (colon < 0 || !role) throw new Error('Use a label from All 14 colours followed by a colon and its value.');
        if (seen[role]) throw new Error('There are two lines for ' + colourLabels[role] + '.');
        seen[role] = true;
        var value = line.slice(colon + 1).trim();
        if (value === code(role)) return;
        if (!valid(value)) throw new Error('Enter a hex colour' + (inline ? ' or a colour role' : '') + ' for ' + colourLabels[role] + '.');
        changes[role] = value;
      });
      return changes;
    }
    function previewPaste() {
      confirm.disabled = true;
      try {
        var changes = pasteChanges();
        var lines = Object.keys(changes).map(function (role) {
          return colourLabels[role] + ': ' + code(role) + ' → ' + changes[role];
        });
        preview.textContent = lines.length ? lines.join('\\n') : 'No changes.';
        confirm.disabled = !lines.length;
        return changes;
      } catch (err) { preview.textContent = err.message; }
    }
    var paste = root.querySelector('[data-colour-paste]');
    paste.addEventListener('click', function () {
      closeTransfer();
      var version = transferVersion, typed = false;
      pasteInput = textArea('Paste colour codes', '');
      pasteInput.placeholder = 'Paste colour codes here';
      preview = document.createElement('output');
      preview.setAttribute('aria-live', 'polite');
      transfer.appendChild(preview);
      confirm = document.createElement('button');
      confirm.setAttribute('type', 'button');
      confirm.textContent = 'Apply changes';
      confirm.disabled = true;
      transfer.appendChild(confirm);
      pasteInput.addEventListener('input', function () { typed = true; previewPaste(); });
      confirm.addEventListener('click', function () {
        var changes = previewPaste();
        if (!changes || confirm.disabled) return;
        closeTransfer();
        apply(changes);
        paste.focus();
      });
      var cancel = document.createElement('button');
      cancel.setAttribute('type', 'button');
      cancel.textContent = 'Cancel';
      cancel.addEventListener('click', function () { closeTransfer(); paste.focus(); });
      transfer.appendChild(cancel);
      var clipboard = window.navigator && window.navigator.clipboard;
      if (clipboard && clipboard.readText) {
        clipboard.readText().then(function (text) {
          if (version !== transferVersion || typed || !text) return;
          pasteInput.value = text;
          previewPaste();
        }, function () {
          // The focused textarea also accepts a native paste.
        });
      }
    });

    function refresh() {
      var matches = paired();
      if (!matches) separated = false;
      one.setAttribute('aria-pressed', String(matches && !separated));
      one.disabled = !valid(brandValue());
      separate.setAttribute('aria-pressed', String(!matches || separated));
      Array.prototype.forEach.call(exact, function (cell) {
        var value = code(cell.getAttribute('data-colour-exact'));
        cell.textContent = inline && isAlias(value) ? '→ ' + colourLabels[value] : String(value);
      });
      if (inline && table) {
        var body = table.querySelector('tbody');
        body.textContent = '';
        colourRoles.forEach(function (role) {
          var alias = read(role);
          if (!isAlias(alias)) return;
          var row = document.createElement('tr');
          row.setAttribute('aria-label', colourLabels[role] + ' follows ' + colourLabels[alias]);
          [colourLabels[role], colourLabels[alias], base[alias]].forEach(function (value) {
            var cell = document.createElement('td');
            cell.textContent = value;
            row.appendChild(cell);
          });
          body.appendChild(row);
        });
        showSelection();
      }
      if (pasteInput) previewPaste();
    }
    return {
      edit: edit, refresh: refresh,
      populate: function (isInline, baseTokens) {
        inline = isInline;
        base = baseTokens;
        separated = false;
        closeTransfer();
        note.hidden = inline;
        if (table) {
          table.hidden = selects.hidden = actions.hidden = !inline;
          source.value = '';
        }
        refresh();
      }
    };
  }`;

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
    script: `${COLOUR_TOOLS_SCRIPT}
  function expandedHex(hex) {
    var digits = hex.slice(1);
    if (digits.length <= 4) digits = digits.replace(/./g, '$&$&');
    return '#' + digits.toLowerCase();
  }
  function fieldText(row, value) {
    if (isHex(value, row.colourInline)) return value;
    return row.colourInline && isAlias(value) ? 'Follows ' + colourLabels[value] : '';
  }
  function swatchColour(row, value) {
    if (value === undefined) return row.colourBase[row.getAttribute('data-colour-role')];
    return row.colourInline && isAlias(value) ? row.colourBase[value] : value;
  }
  function paintRow(row, origin) {
    var value = row.colourValue;
    var text = fieldText(row, value);
    var code = row.querySelector('[data-colour-code]');
    if (code !== origin) code.value = text;
    var custom = value !== undefined && !text;
    code.placeholder = row.colourKept ? 'Empty: the colour stays as it was' : custom ? 'Hex code' : 'Theme default';
    var kept = row.querySelector('[data-insp-custom-kept]');
    kept.hidden = !custom || row.colourInvalid;
    if (custom) kept.setAttribute('title', typeof value === 'string' ? value : JSON.stringify(value));
    else kept.removeAttribute('title');
    var hex = swatchColour(row, value);
    row.querySelector('[data-colour-swatch]').style.backgroundColor = !row.colourInvalid && isHex(hex, row.colourInline) ? hex : '';
    row.colourPickerValue = isHex(hex, row.colourInline) ? expandedHex(hex).slice(0, 7) : '#000000';
    row.querySelector('[data-colour-picker]').value = row.colourPickerValue;
  }
  function editColour(event, row, tools) {
    var input = event.target, value = input.value;
    var code = row.querySelector('[data-colour-code]');
    var stored = row.colourStored;
    row.colourKept = false;
    if (input.hasAttribute('data-colour-picker')) {
      if (!row.colourInvalid && value === row.colourPickerValue) return;
      var originalHex = swatchColour(row, stored);
      if (isHex(originalHex, row.colourInline) && expandedHex(originalHex).slice(0, 7) === value) value = stored;
    } else if (input === code) {
      if (value === fieldText(row, row.colourValue)) value = row.colourValue;
      else if (value === fieldText(row, stored)) value = stored;
      else if (isHex(value, row.colourInline) && isHex(stored, row.colourInline) && expandedHex(value) === expandedHex(stored)) value = stored;
      else if (row.colourInline && !value.trim()) value = undefined; // emptied: the level above, as Reset does
      else if (!value.trim() && row.colourGroup === 'extra_roles') { value = stored; row.colourKept = true; } // a saved theme's further colour can't be taken out
      else if (!isHex(value, row.colourInline) && !(row.colourInline && isAlias(value))) {
        row.colourInvalid = true;
        paintRow(row, input);
        return;
      }
    } else return;
    row.colourInvalid = false;
    if (value !== row.colourValue) tools.edit(row.getAttribute('data-colour-role'), value, input);
    else paintRow(row, input);
  }
  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var rows = Object.create(null);
      slot.colourRows = rows;
      slot.colourBlocks = [];
      slot.colourBase = JSON.parse(slot.querySelector('[data-colour-base]').textContent);
      var tools = mountColourTools(slot, function (role) { return rows[role] && rows[role].colourValue; }, function (changes, origin) {
        Object.keys(changes).forEach(function (role) {
          var row = rows[role];
          row.colourInvalid = false;
          row.colourValue = changes[role];
          paintRow(row, origin);
        });
        if (!origin) slot.dispatchEvent(new Event('change', { bubbles: true }));
      });
      slot.colourTools = tools;
      Array.prototype.forEach.call(slot.querySelectorAll('[data-colour-role]'), function (row) {
        rows[row.getAttribute('data-colour-role')] = row;
        function edited(event) { editColour(event, row, tools); }
        row.addEventListener('input', edited);
        row.addEventListener('change', edited);
      });
      // A bound screen supplies the actual Main and Links fields, including the
      // Exact codes disclosure. Keep one set of inputs and one draft across tabs.
      if (ctx.covered && ctx.covered['${linksId}colours-that-follow-another-colour']) {
        Array.prototype.forEach.call(slot.querySelectorAll('[data-colour-control]'), function (block) {
          var host = ctx.covered[block.getAttribute('data-colour-control')];
          if (!host) return;
          slot.colourBlocks.push(block);
          var source = host.querySelector('[data-lg-source]');
          host.textContent = '';
          host.appendChild(block);
          if (source) host.appendChild(source);
        });
        Array.prototype.forEach.call(slot.querySelectorAll('[data-colour-group]'), function (group) {
          group.hidden = !group.querySelector('[data-colour-control]');
        });
      } else mountColourTabs(slot, ctx.controlId || 'inspector-colours');
    },
    populate: function (record, slot, ctx) {
      var kind = ctx.config && ctx.config.record;
      slot.hidden = kind !== 'inline' && kind !== 'theme-record';
      slot.colourBlocks.forEach(function (block) { block.hidden = slot.hidden; });
      if (slot.hidden) return;
      var inline = kind === 'inline';
      var base = Object.assign({}, slot.colourBase, ctx.config.base_tokens);
      colourRoles.forEach(function (role) {
        var row = slot.colourRows[role];
        row.colourInline = inline;
        row.colourBase = base;
        row.colourGroup = inline ? 'palette' : row.getAttribute('data-record-group');
        row.colourKey = inline ? role : row.getAttribute('data-record-key');
        var group = record[row.colourGroup];
        row.colourStored = group && Object.prototype.hasOwnProperty.call(group, row.colourKey) ? group[row.colourKey] : undefined;
        row.colourValue = row.colourStored;
        row.colourInvalid = false;
        paintRow(row);
      });
      slot.colourTools.populate(inline, base);
    },
    collect: function (scratch, slot) {
      if (slot.hidden) return;
      var edits = colourRoles.map(function (role) { return slot.colourRows[role]; }).filter(function (row) {
        if (row.colourInvalid && !row.querySelector('[data-colour-code]').value.trim()) throw new Error(row.getAttribute('data-role-label') + ' can\\u2019t be empty: a saved theme needs this colour, nothing stands above it.');
        if (row.colourInvalid) throw new Error('Enter a hex colour such as #1B3A5C for ' + row.getAttribute('data-role-label') + '.');
        return row.colourValue !== row.colourStored;
      });
      edits.forEach(function (row) {
        var group = row.colourGroup;
        if (row.colourValue === undefined) {
          if (scratch[group]) delete scratch[group][row.colourKey];
        } else {
          if (scratch[group] === undefined) scratch[group] = {};
          scratch[group][row.colourKey] = row.colourValue;
        }
      });
    }
  });`,
  },
});
