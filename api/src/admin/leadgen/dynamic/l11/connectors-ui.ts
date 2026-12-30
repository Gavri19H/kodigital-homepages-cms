import { PIXEL_PRESET_KEYS, type Connector, type ConnectorKind, type PresetKey } from "../../../../public/leadgen/dynamic/l11/shared/model";
import { PIXEL_PRESETS } from "../../../../public/leadgen/dynamic/l11/shared/pixel-presets";
import { PRESETS } from "../../../../public/leadgen/dynamic/l11/shared/presets";
import { DYN_MOMENT_LABELS } from "../../../../public/leadgen/dynamic/shared/moments";
import { PLAN_MOMENT_LABELS, V2_PLAN_MOMENT_LABELS } from "./moment-labels";
import { escapeHtml } from "../../../templates/layout";
import { confirmEs5 } from "../../studio/messages";
import { PLAIN_JSON_SCRIPT } from "../slots";
import { SAVE_FETCH } from "../../save-fetch";
import { ROWS_EDIT, ROWS_FIELD, ROWS_KEYS, ROWS_LIST, ROWS_OPEN, ROWS_SENDS, ROWS_SHELL, ROWS_WORDS } from "./connector-rows";

export const L11_AREA_GLOBAL = "__L11_AREA__";

// Keep inline JSON safe to embed without loading the offer editor during lane registration.
export function jsonForScriptTag(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

type Choice = {
  key: string;
  kind: ConnectorKind;
  preset?: PresetKey;
  label: string;
  help?: string;
  settings: Partial<Pick<Connector, "web" | "facebook" | "google_ads" | "applovin" | "app_account" | "pixel">>;
  keyFields?: Array<{ name: string; label: string }>;
};

const choices: Choice[] = [
  { key: "web", kind: "web", label: "Send to a web address", settings: { web: { method: "POST", url: "", headers: [], body: "json" } } },
  ...Object.values(PRESETS).map(({ key, kind, label, help, defaults, facebook, keyFields }) => ({
    key, kind, preset: key, label, help, keyFields,
    settings: kind === "app_account" ? { app_account: { base_url: defaults.url } } : { web: defaults, facebook },
  })),
  { key: "google_ads", kind: "google_ads", label: "Google Ads", settings: { google_ads: { tag_id: "" } } },
  { key: "applovin", kind: "applovin", label: "AppLovin", settings: { applovin: { event_key: "" } } },
  // One Pixel connection; the platforms are saved presets of it (shared/pixel-presets.ts).
  { key: "pixel", kind: "pixel", label: "Pixel",
    help: `Any browser pixel: a script address, a pixel ID and the event plan. Ready-made: ${PIXEL_PRESET_KEYS.map(key => PIXEL_PRESETS[key].label).join(", ")}; Custom takes any script.`,
    settings: { pixel: { preset: PIXEL_PRESET_KEYS[0], script_url: PIXEL_PRESETS[PIXEL_PRESET_KEYS[0]!].script_url, pixel_id: "", call: PIXEL_PRESETS[PIXEL_PRESET_KEYS[0]!].call } } },
];

const callNames = {
  register: "Register", profile: "Save profile", checkout_opened: "Checkout opened", set_password: "Set password",
} satisfies Record<keyof NonNullable<typeof PRESETS.app_account.operations>, string>;

function card(id: string, name: string, kindLabel: string): string {
  return `<article class="card" data-l11-card="${escapeHtml(id)}">
    <h3 class="card-title" data-l11-name>${escapeHtml(name)}</h3>
    <p data-l11-kind>${escapeHtml(kindLabel)}</p>
    <div class="table-actions"><button type="button" class="btn btn-sm btn-secondary" data-l11-edit>Edit</button>
    <button type="button" class="btn btn-sm btn-outline" data-l11-remove>Remove</button></div>
  </article>`;
}

export function renderConnectorControls(
  connectors: readonly Connector[],
  measurementIds: ReadonlyArray<{ label: string; id: string | null }> = [],
): string {
  const cards = connectors.map(connector => {
    const choice = choices.find(item => item.key === (connector.preset ?? connector.kind))
      ?? choices.find(item => item.kind === connector.kind);
    return card(connector.id, connector.name, choice?.label ?? "Connector");
  });
  const buttons = choices.map(({ key, label, help }) => {
    const helpId = "l11-help-" + key;
    return `<div class="form-group"><button type="button" class="btn btn-secondary" data-l11-choice="${escapeHtml(key)}"${help ? ` aria-describedby="${helpId}"` : ""}>${escapeHtml(label)}</button>
      ${help ? `<p class="form-help" id="${helpId}">${escapeHtml(help)}</p>` : ""}</div>`;
  });
  const dialogStyle = "margin:auto;width:min(34rem,92vw);max-height:90vh;overflow:auto";
  const siteRows = measurementIds.map(({ label, id }) =>
    `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(id ?? "none: no Google Analytics on this funnel there")}</td></tr>`);
  const callRows = Object.entries(PRESETS.app_account.operations!).map(([op, call]) =>
    `<tr data-l11-call="${escapeHtml(op)}"><th scope="row" title="${escapeHtml(call.method + " " + call.path)}">${callNames[op as keyof typeof callNames]}</th><td data-l11-when></td><td data-l11-sends></td></tr>`);
  return `<div data-l11-list>${cards.join("")}</div>
    <template data-l11-card-template>${card("", "", "")}</template>
    <template data-l11-account-calls>
      <table class="table"><caption>Calls</caption>
        <thead><tr><th scope="col">Call</th><th scope="col">When</th><th scope="col">Sends</th></tr></thead>
        <tbody>${callRows.join("")}</tbody>
      </table>
    </template>
    <template data-l11-measurement-ids>
      <table class="table"><caption>Measurement ID (from Publish › Per site, read-only)</caption>
        <thead><tr><th scope="col">Site</th><th scope="col">Measurement ID</th></tr></thead>
        <tbody>${siteRows.join("") || '<tr><td colspan="2">No sites linked to this funnel.</td></tr>'}</tbody>
      </table>
      <p class="form-help">One home: the per-site Analytics ID in Publish › Per site. Empty there means no Google Analytics on the funnel; there is no fallback to the site. <a href="#tab=activation" target="_blank" rel="noopener">Edit it in Publish ›</a></p>
    </template>
    <dialog class="card" style="${dialogStyle}" data-l11-picker aria-labelledby="l11-picker-title">
      <h3 class="card-title" id="l11-picker-title">Choose a connector</h3>${buttons.join("")}
      <button type="button" class="btn btn-outline" data-l11-cancel>Cancel</button>
    </dialog>
    <dialog class="card" style="${dialogStyle}" data-l11-editor aria-labelledby="l11-connector-title">
      <h3 class="card-title" id="l11-connector-title"></h3>
      <div data-l11-fields></div>
      <p data-l11-editor-status role="status"></p>
      <div class="table-actions"><button type="button" class="btn btn-primary" data-l11-done>Done</button>
      <button type="button" class="btn btn-outline" data-l11-cancel>Cancel</button></div>
    </dialog>`;
}

// Which moment, connection, event and field was refused, in the server's words: the Event plan's own Save (its batch is T131).
const ISSUES_TEXT = String.raw`  // R6B-30: says where a refused value is. The path counts in the area that was sent.
  function issueText(issue, sent) {
    var at = /^(connectors|plan)\[(\d+)\](?:\.cells\[(\d+)\](?:\.fields\[(\d+)\])?)?/.exec(issue.path || '');
    var item = at && (sent[at[1]] || [])[at[2]];
    if (!item) return issue.message;
    if (at[1] === 'connectors') return !item.name || issue.message.indexOf(item.name + ':') === 0 ? issue.message : item.name + ': ' + issue.message;
    var place = row(item.moment);
    var cell = at[3] && item.cells[at[3]];
    if (cell) {
      var owner = sent.connectors.find(function (connector) { return connector.id === cell.connector_id; });
      if (owner) place += ' \u203a ' + owner.name;
      if (cell.event) place += ', event "' + cell.event + '"';
      var field = at[4] && cell.fields[at[4]];
      if (field && field.name) place += ', field "' + field.name + '"';
    }
    return place + ': ' + issue.message;
    function row(moment) { return planMomentLabels[moment] || moment; }
  }
  function issuesText(issues, sent) {
    var lines = issues.map(function (issue) { return issueText(issue, sent); });
    return lines.slice(0, 5).concat(lines.length > 5 ? 'And ' + (lines.length - 5) + ' more.' : []).join('\n');
  }`;

function connectorsScript(full: boolean) {
  return String.raw`(function () {
  var panel = document.querySelector('[data-l11-connectors]');
  if (!panel) return;
  function find(selector) { return panel.querySelector(selector); }
  var choices = ${jsonForScriptTag(choices)};
  var momentLabels = ${jsonForScriptTag(DYN_MOMENT_LABELS)};
  var planMomentLabels = ${jsonForScriptTag(full ? V2_PLAN_MOMENT_LABELS : PLAN_MOMENT_LABELS)};
  var pixelKeys = ${jsonForScriptTag(PIXEL_PRESET_KEYS)};
  var pixelPresets = ${jsonForScriptTag(PIXEL_PRESETS)};
  var pixelIds = JSON.parse(find('[data-l11-pixel-ids]').textContent);
  var endingLabels = new Map(JSON.parse(find('[data-l11-loops-endings]').textContent));
  var unmatchedEndings = new Map(JSON.parse(find('[data-l11-loops-unmatched]').textContent));
  var pixelProblems = JSON.parse(find('[data-l11-pixel-problems]').textContent);
${full ? ROWS_SHELL.slice(1) + "\n  " + SAVE_FETCH + "\n" : ""}  var list = find('[data-l11-list]');
  var picker = find('[data-l11-picker]');
  var editor = find('[data-l11-editor]');
  var fields = find('[data-l11-fields]');
  var status = find('[data-l11-status]');
  var editorStatus = find('[data-l11-editor-status]');
  var areaMessage = status.textContent;
  var pendingKeyMessage = ${full ? "'Save the key first.'" : "'Choose Save key for each entered key before continuing.'"};
  var save = find('[data-l11-save]');
  var listeners = new Set();
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  ${full ? "function confirmStep(step) { return window.__studio.messages.confirmStep(step); }" : `var confirmStep = ${confirmEs5};`}
  function vaultPath(id) { return '/api/admin/leadgen/dyn/vault/connector/' + encodeURIComponent(id); }
  // Track attempted key names while a UUID minted here is known to be local.
  var freshKeys = new Map();
  var submitting = new Map();
  var keyWrites = new Map();
  var discards = new Map();
  var area = JSON.parse(find('[data-l11-area]').textContent);
  var revision = 0;
  var savedRevision = 0;${full ? String.raw`
  var savedArea = clone(area);
  save.storedConnections = function () { return savedArea.connectors; };
  ${PLAIN_JSON_SCRIPT}
  // Taken back by hand is as stored: a moment without cells and a test switch that is off say the same as none.
  function plainArea(value) {
    return plainJson(JSON.parse(JSON.stringify(value, function (key, part) {
      if (key === 'test_addresses_only' && !part) return undefined;
      if (key !== 'plan' || !Array.isArray(part)) return part;
      return part.filter(function (row) { return row.cells.length; }).sort(function (a, b) { return a.moment < b.moment ? -1 : a.moment > b.moment ? 1 : 0; });
    })));
  }
  // For the funnel editor's table of panels.
  save.unsaved = function () { return !!unconfirmed || lostFields.size > 0 || plainArea(area) !== plainArea(savedArea) || keyWrites.size > 0 || discards.size > 0; };
  // Which of its two tabs that is: Event plan, or Funnel connections (which also answers when neither differs).
  save.unsavedParts = function () {
    var now = JSON.parse(plainArea(area)), was = JSON.parse(plainArea(savedArea));
    var plan = JSON.stringify(now.plan) !== JSON.stringify(was.plan);
    delete now.plan; delete was.plan;
    return { plan: plan, connections: JSON.stringify(now) !== JSON.stringify(was) || keyWrites.size > 0 || discards.size > 0 || !plan && save.unsaved() };
  };

  function confirmFacebookMove(next) {
    function facebook(connector) { return connector.kind === 'facebook'; }
    function populated(value) { return value.plan.some(function (row) { return row.cells.length > 0; }); }
    if (!pixelIds.length) return true;
    var added = next.connectors.some(function (connector) {
      return facebook(connector) && !savedArea.connectors.some(function (old) { return facebook(old) && old.id === connector.id; });
    });
    if (!added && populated(savedArea) === populated(next)) return true;
    var publish = document.querySelector('#lg-publish-status');
    return !publish || publish.getAttribute('data-effective-status') !== 'active' ||
      confirmStep({ title: 'Move Facebook tracking?', body: populated(next) ? 'The funnel pixel switches off. Cancel leaves your changes unsaved.' : 'The funnel pixel switches on. Cancel leaves your changes unsaved.', confirm: 'Move', cancel: 'Cancel' });
  }` : ""}
  var fieldNumber = 0;
  var applyEditor;
  var cancelEditor;

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', function (event) {
      if (${full ? "save.unsaved()" : "revision !== savedRevision || keyWrites.size || discards.size"}) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
  }

  function choiceFor(connector) {
    return choices.find(function (item) { return item.key === (connector.preset || connector.kind); }) ||
      choices.find(function (item) { return item.kind === connector.kind; });
  }

${full ? ROWS_LIST : String.raw`  function renderList() {
    list.textContent = '';
    var template = find('[data-l11-card-template]');
    area.connectors.forEach(function (connector) {
      var row = document.importNode(template.content, true);
      row.querySelector('[data-l11-card]').setAttribute('data-l11-card', connector.id);
      row.querySelector('[data-l11-name]').textContent = connector.name;
      row.querySelector('[data-l11-kind]').textContent = choiceFor(connector).label;
      list.appendChild(row);
    });
  }`}

  var access = window[${JSON.stringify(L11_AREA_GLOBAL)}] = {
    get: function () { return area; },
    set: function (next) {
      area = next;
      revision++;
      renderList();
      showStatus(${full ? "!save.unsaved() ? '' : " : ""}'Unsaved changes');
      listeners.forEach(function (fn) { fn(area); });
    },
    changed: function (fn) { listeners.add(fn); }
  };

  function element(parent, tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return parent.appendChild(node);
  }

  function button(parent, text, action) {
    var control = element(parent, 'button', 'btn btn-sm btn-secondary', text);
    control.setAttribute('type', 'button');
    control.addEventListener('click', action);
    return control;
  }

${full ? ROWS_FIELD : String.raw`  function field(parent, label, name, type, value, options) {
    var row = element(parent, 'div', 'form-group');
    var id = 'l11-connector-field-' + (++fieldNumber);
    var caption = element(row, 'label', 'form-label', label);
    caption.setAttribute('for', id);
    var select = type === 'select';
    var control = element(row, select ? 'select' : 'input',
      select ? 'form-select' : type === 'checkbox' ? '' : 'form-input');
    control.setAttribute('id', id);
    control.setAttribute('name', name);
    if (select) {
      options.forEach(function (option) { element(control, 'option', '', option[1]).value = option[0]; });
    } else {
      control.setAttribute('type', type);
      if (type === 'password') control.setAttribute('autocomplete', 'off');
    }
    if (type === 'checkbox') control.checked = Boolean(value);
    else if (value !== undefined) control.value = value;
    return control;
  }`}

${full ? ROWS_OPEN : String.raw`  function openDialog(dialog) {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function closeDialog(dialog) {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    if (dialog === editor) {
      fields.querySelectorAll('input[type="password"]').forEach(function (input) { input.value = ''; });
      fields.textContent = '';
      applyEditor = undefined;
      cancelEditor = undefined;
      showStatus();
    }
  }`}

  function pendingKeyInput() {
    return Array.from(fields.querySelectorAll('input[type="password"]')).find(function (input) { return !!input.value; });
  }

  function showStatus(message) {
    if (message !== undefined) areaMessage = message;
    status.textContent = pendingKeyInput() ? pendingKeyMessage : ${full ? "areaMessage === 'Saved' ? 'Saved.' : " : ""}areaMessage;
${full ? "    status.classList.toggle('is-bad', !/^(|Saved[.]|Saving\\u2026|Unsaved changes)$/.test(status.textContent));\n    status.setAttribute('role', status.classList.contains('is-bad') ? 'alert' : 'status');\n    status.toggleAttribute('data-l11-refused', !!save.refusal && status.textContent === save.refusal);\n" : ""}  }

  function keysReady() {
    var input = pendingKeyInput();
    if (!input) return true;
    editorStatus.textContent = pendingKeyMessage;
    showStatus();
    ${full ? "if (onPlan()) {\n      status.textContent = area.connectors.concat(openNew || []).find(function (item) { return item.id === openId; }).name + ': ' + pendingKeyMessage;\n      return false;\n    }\n    reveal(input);\n    " : ""}input.focus();
    return false;
  }

  function pendingWrites(id) {
    var pending = [];
    keyWrites.forEach(function (owner, write) { if (owner === id) pending.push(write); });
    return pending;
  }

${full ? ROWS_KEYS : String.raw`  function listKeys(id) {
    return fetch(vaultPath(id), { credentials: 'same-origin' }).then(function (response) {
      if (!response.ok) throw new Error();
      return response.json();
    });
  }

  function putKey(id, name, value) {
    var keys = freshKeys.get(id);
    if (keys) keys.add(name);
    var write = fetch(vaultPath(id) + '/' + encodeURIComponent(name), {
      method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: value })
    }).then(function (response) { return response.ok; }, function () { return false; });
    keyWrites.set(write, id);
    write.then(function () { keyWrites.delete(write); });
    return write;
  }`}

  function discardFresh(id, scope, finish, refresh) {
    if (discards.has(id)) return;
    var keys = freshKeys.get(id);
    var pending = pendingWrites(id);
    if (submitting.has(id)) pending.push(submitting.get(id));
    if (!keys || (!keys.size && !pending.length)) {
      freshKeys.delete(id);
      finish();
      return;
    }
    var controls = Array.from(scope.querySelectorAll('button')).filter(function (control) { return !control.disabled; });
    controls.forEach(function (control) { control.disabled = true; });
    function note(message) {
      if (scope === editor) editorStatus.textContent = message;
      else showStatus(message);
    }
    note('Removing connector\u2026');
    var discard = Promise.all(pending).then(function () {
      if (!freshKeys.has(id) || !keys.size) return;
      return listKeys(id).then(function (rows) {
        return rows.reduce(function (previous, row) {
          if (!keys.has(row.name)) return previous;
          return previous.then(function () {
            return ${full ? "saveFetch" : "fetch"}(vaultPath(id) + '/' + encodeURIComponent(row.name), { method: 'DELETE', credentials: 'same-origin' });
          }).then(function (response) {
            if (!response.ok) throw new Error();
            keys.delete(row.name);
          });
        }, Promise.resolve());
      });
    }).then(function () {
      freshKeys.delete(id);
      finish();
      return true;
    }).catch(function () {
      note('Could not remove all saved keys. Try again.');
      if (refresh) refresh();
      return false;
    }).finally(function () {
      controls.forEach(function (control) { control.disabled = false; });
      discards.delete(id);
    });
    discards.set(id, discard);
  }

${full ? '  var sendLogView = 0;' : String.raw`  // Each open editor owns its inputs and metadata requests. A late response for
  // another connector cannot update these labels or put a key into the area.
  function keyControls(connectorId) {
    var hints = new Set();
    var metadata;
    var metadataError = false;
    var request = 0;
    function refresh() {
      var sequence = ++request;
      var pending = pendingWrites(connectorId);
      function read() { return listKeys(connectorId); }
      return (pending.length ? Promise.all(pending).then(read) : read()).then(function (rows) {
        if (sequence !== request) return;
        metadata = rows;
        metadataError = false;
        hints.forEach(function (show) { show(); });
      }).catch(function () {
        if (sequence !== request) return;
        metadataError = true;
        hints.forEach(function (show) { show(); });
      });
    }
    function description(name) {
      if (!name) return '';
      if (metadataError) return 'Could not check saved keys.';
      if (!metadata) return 'Checking saved keys\u2026';
      var row = metadata.find(function (key) { return key.name === name; });
      if (!row) return 'Key missing';
      return row.last4 ? 'Saved \u00b7 ends in ' + row.last4 : 'Saved';
    }
    function addKey(parent, label, inputName, readName) {
      var input = field(parent, label, inputName, 'password');
      var line = element(parent, 'span', 'form-help');
      line.setAttribute('role', 'status');
      var message = '';
      function show() {
        line.textContent = message || (input.value ? 'Unsaved key' : description(readName()));
      }
      hints.add(show);
      show();
      if (!request) refresh();
      input.addEventListener('input', function () {
        message = '';
        show();
        showStatus();
      });
      var submit = button(parent, 'Save key', function () {
        if (discards.has(connectorId)) return;
        var keyName = readName();
        var value = input.value;
        if (!keyName || !value) {
          message = keyName ? 'Enter a key value.' : 'Enter a key name.';
          show();
          return;
        }
        submit.disabled = true;
        message = 'Saving key\u2026';
        show();
        putKey(connectorId, keyName, value).then(function (ok) {
          if (!ok) throw new Error();
          if (readName() === keyName && input.value === value) input.value = '';
          message = '';
          if (input.closest('[data-l11-editor]') === editor) {
            if (!pendingKeyInput()) editorStatus.textContent = '';
            showStatus();
          }
          return refresh();
        }).catch(function () {
          message = 'Could not save the key. Check the key name and try again.';
        }).finally(function () {
          submit.disabled = false;
          show();
        });
      });
      return {
        input: input, update: show,
        remove: function () { input.value = ''; hints.delete(show); }
      };
    }
    return { addKey: addKey, refresh: refresh };
  }

  function headerRows(parent, headers, presetNames, addKey) {
    element(parent, 'h4', '', 'Headers');
    var rows = element(parent, 'div');
    var readers = new Map();
    function add(header) {
      var row = element(rows, 'div', 'card');
      var name = field(row, 'Header name', 'header_name', 'text', header.name);
      // A preset may wrap its saved key in fixed text (e.g. the Loops Bearer header).
      var wrapped = typeof header.value === 'string' &&
        /^([^{}]*)\{\{vault:([a-z][a-z0-9_]{1,47})\}\}([^{}]*)$/.exec(header.value);
      var savedName = header.vault || (wrapped && wrapped[2]) || '';
      var source = field(row, 'Header value source', 'header_source', 'select', savedName ? 'vault' : 'value',
        [['value', 'Plain value'], ['vault', 'Use a saved key']]);
      var details = element(row, 'div');
      var read;
      var keyControl;
      function showSource() {
        if (keyControl && keyControl.input.value) {
          source.value = 'vault';
          keysReady();
          return;
        }
        if (keyControl) keyControl.remove();
        keyControl = undefined;
        details.textContent = '';
        if (source.value === 'value') {
          var plain = field(details, 'Header value', 'header_value', 'text', savedName ? '' : header.value);
          read = function () { return { name: name.value, value: plain.value }; };
          return;
        }
        var key = field(details, 'Key name', 'key_name', 'text', savedName);
        var secret = element(details, 'div');
        function readName() { return key.value; }
        function bindName() {
          if (keyControl && (keyControl.input.value || !presetNames.has(key.value))) {
            keyControl.update();
          } else if (keyControl) {
            keyControl.remove();
            keyControl = undefined;
            secret.textContent = '';
          } else if (!presetNames.has(key.value)) {
            keyControl = addKey(secret, 'Key value', 'header_key', readName);
          }
        }
        bindName();
        key.addEventListener('input', bindName);
        key.addEventListener('change', bindName);
        read = function () {
          return wrapped ? { name: name.value, value: wrapped[1] + '{{vault:' + key.value + '}}' + wrapped[3] }
            : { name: name.value, vault: key.value };
        };
      }
      showSource();
      source.addEventListener('change', showSource);
      var initial = read();
      readers.set(row, function () {
        var next = read();
        if (next.value === initial.value && next.vault === initial.vault) {
          return next.name === initial.name ? header : Object.assign({}, header, { name: next.name });
        }
        return ('vault' in next) === ('vault' in header) ? Object.assign({}, header, next) : next;
      });
      button(row, 'Remove header', function () {
        if (keyControl) keyControl.remove();
        readers.delete(row);
        rows.removeChild(row);
      });
    }
    headers.forEach(add);
    button(parent, 'Add header', function () { add({ name: '', value: '' }); });
    return function () { return Array.from(readers.values(), function (read) { return read(); }); };
  }

  function pixelRows(parent, ids) {
    var rows = element(parent, 'div');
    function add(value) {
      var row = element(rows, 'div', 'form-group');
      field(row, 'Pixel ID', 'pixel_id', 'text', value);
      button(row, 'Remove pixel ID', function () { rows.removeChild(row); check(); });
    }
    (ids.length ? ids : ['']).forEach(add);
    button(parent, 'Add pixel ID', function () { add(''); });
    var funnelPixel = element(parent, 'dl', 'form-group');
    element(funnelPixel, 'dt', 'form-label', 'Funnel pixel (from Funnels board \u203a Funnel settings)');
    element(funnelPixel, 'dd', '', pixelIds.join(', ') || 'None');
    var warnings = element(parent, 'div');
    warnings.setAttribute('aria-live', 'polite');
    var sequence = 0;
    function read() {
      return Array.from(rows.querySelectorAll('[name="pixel_id"]'), function (input) { return input.value.trim(); }).filter(Boolean);
    }
    function check() {
      var current = ++sequence;
      warnings.textContent = '';
      // Funnel settings and the connector both accept pixel IDs of 5 to 20 digits.
      var pixels = Array.from(new Set(pixelIds.concat(read()).filter(function (id) { return /^\d{5,20}$/.test(id); })));
      var requests = [];
      // The Conversions check accepts six IDs. Cover every pixel of a larger quote.
      for (var i = 0; i < pixels.length; i += 6) {
        requests.push(fetch('/api/admin/conversions/double-count-check', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ destination_connection_ids: [], offer_scope: { type: 'all', value: 'all' },
            product_scope: 'leadgen', pixel_ids: pixels.slice(i, i + 6) })
        }).then(function (response) {
          if (!response.ok) throw new Error();
          return response.json();
        }));
      }
      Promise.all(requests).then(function (replies) {
        if (current !== sequence) return;
        var matches = replies.flatMap(function (reply) { return reply && Array.isArray(reply.warnings) ? reply.warnings : []; })
          .filter(function (match) { return match && typeof match.message === 'string' && match.message; });
        if (!matches.length) return;
        element(warnings, 'strong', '', 'Facebook may count the same event twice');
        var list = element(warnings, 'ul');
        matches.forEach(function (match) { element(list, 'li', '', match.message); });
      }).catch(function () { /* The advisory check is optional for this editor. */ });
    }
    rows.addEventListener('change', check);
    check();
    return read;
  }

  function accountCalls(parent, connectorId) {
    var table = document.importNode(find('[data-l11-account-calls]').content, true);
    table.querySelectorAll('[data-l11-call]').forEach(function (tr) {
      var op = tr.getAttribute('data-l11-call');
      var moments = new Set();
      var names = new Set();
      area.plan.forEach(function (row) {
        row.cells.forEach(function (cell) {
          if (cell.connector_id !== connectorId || cell.op !== op) return;
          moments.add(momentLabels[row.moment]);
          cell.fields.forEach(function (field) { names.add(field.name); });
        });
      });
      tr.querySelector('[data-l11-when]').textContent = Array.from(moments).join(', ') || 'not in the event plan';
      tr.querySelector('[data-l11-sends]').textContent = Array.from(names).join(', ') || '\u2014';
    });
    parent.appendChild(table);
  }`}

  function purchaseCells(plan, connectorId) {
    return plan.filter(function (row) { return row.moment === 'purchase'; }).flatMap(function (row) {
      return row.cells.filter(function (cell) { return cell.connector_id === connectorId; });
    });
  }

  var answerLabels = {
    accepted: 'Accepted', refused: 'Refused', retrying: 'Will retry', not_sent: 'Not sent',
    browser_sent: 'Sent from browser', browser_failed: 'Browser failed'
  };
${full ? "" : "  var sendLogView = 0;\n"}
  // R4-14: the moments without a cell of this connection in the event plan. Nothing is ever sent for them, so the log says so.
  function unwiredMoments(parent, connectorId) {
    var wired = area.plan.filter(function (row) {
      return row.cells.some(function (cell) { return cell.connector_id === connectorId; });
    }).map(function (row) { return row.moment; });
    var names = Object.keys(momentLabels).filter(function (moment) { return wired.indexOf(moment) === -1; });
    if (!names.length) return;
    var box = element(parent, 'details');
    box.setAttribute('data-l11-unwired', '');
    element(box, 'summary', '', names.length + ${full ? "' not wired'" : "(names.length === 1 ? ' moment is not wired' : ' moments are not wired')"});
    var list = element(box, 'ul');
    names.forEach(function (moment) { element(list, 'li', '', momentLabels[moment]${full ? "" : " + ' \\u00b7 not wired'"}); });
  }

${full ? ROWS_SENDS : String.raw`  // F7: the last sends of a saved connection, under its fields; a late answer for another editor is dropped.
  function sendLog(parent, connector) {
    var view = sendLogView;
    var quote = encodeURIComponent(panel.getAttribute('data-quote-public-id'));
    fetch('/api/admin/leadgen/dyn/l11/quotes/' + quote + '/connectors/' + encodeURIComponent(connector.id) + '/sends', {
      credentials: 'same-origin'
    }).then(function (response) {
      if (!response.ok) throw new Error('sends');
      return response.json();
    }).then(function (rows) { return { rows: rows }; }, function () { return { failed: true }; }).then(function (result) {
      if (view !== sendLogView) return;
      var wrap = element(parent, 'div');
      wrap.setAttribute('style', 'overflow-x:auto');
      wrap.setAttribute('data-l11-send-log', '');
      var table = element(wrap, 'table', 'table');
      element(table, 'caption', '', 'Last 50 sends');
      var head = element(element(table, 'thead'), 'tr');
      var columns = ['Time (UTC)', 'Moment', 'Event', 'Answer', 'Reason', 'Test'];
      columns.forEach(function (name) {
        element(head, 'th', '', name).setAttribute('scope', 'col');
      });
      var body = element(table, 'tbody');
      var rows = result.rows || [];
      unwiredMoments(parent, connector.id);
      if (!rows.length) {
        element(element(body, 'tr'), 'td', 'form-help', result.failed ? 'Could not load the sends.' : 'No sends yet.').setAttribute('colspan', '6');
        return;
      }
      rows.forEach(function (row) {
        var tr = element(body, 'tr');
        var answer = row.outcome === 'accepted' && connector.preset === 'ga4_server' ? 'Received' : answerLabels[row.outcome] || '';
        [new Date(row.at).toISOString().slice(0, 19).replace('T', ' '), momentLabels[row.moment] || '', row.event,
          answer, row.reason || '', row.test ? 'Test' : ''].forEach(function (text, i) { element(tr, 'td', '', text).setAttribute('data-label', columns[i]); });
      });
    });
  }`}

  // A new Pixel connection takes its preset's default cells, one new row per moment it has none in.
  function withPresetCells(plan, connector) {
    var cells = pixelPresets[connector.pixel.preset].cells;
    var next = plan.slice();
    Object.keys(cells).forEach(function (moment) {
      var added = cells[moment].map(function (cell) {
        return { key: crypto.randomUUID(), connector_id: connector.id, event: cell.event, fields: clone(cell.fields || []), rules: {} };
      });
      var index = next.findIndex(function (row) { return row.moment === moment; });
      if (index < 0) next.push({ moment: moment, cells: added });
      else next[index] = Object.assign({}, next[index], { cells: next[index].cells.concat(added) });
    });
    return next;
  }

${full ? ROWS_EDIT : String.raw`  function edit(draft, choice, isNew) {
    fields.textContent = '';
    editorStatus.textContent = '';
    editor.querySelector('h3').textContent = choice.label;
    var platform = draft.kind === 'pixel' ? field(fields, 'Platform', 'pixel_preset', 'select', draft.pixel.preset || '',
      pixelKeys.map(function (key) { return [key, pixelPresets[key].label]; }).concat([['', 'Custom']])) : undefined;
    var name = field(fields, 'Name', 'name', 'text', draft.name);
    var initialName = name.value;
    var readers = [];
    var label;
    var originalLabel;
    if (draft.preset === 'ga4_server' || draft.kind === 'google_ads') {
      fields.appendChild(document.importNode(find('[data-l11-measurement-ids]').content, true));
    }
    var facebook = draft.kind === 'facebook';
    var original = isNew ? undefined : JSON.stringify(draft);
    var web = facebook ? draft.web || clone(choice.settings.web)
      : draft.kind === 'web' ? draft.web : undefined;
    if (draft.preset === 'loops') {
      var only = field(fields, 'Test mode: only send for test email addresses', 'test_addresses_only', 'checkbox', web.test_addresses_only);
      var pattern = web.test_address_pattern;
      var endings = field(fields, 'Test email endings', 'test_address_pattern', 'text', endingLabels.has(pattern) ? endingLabels.get(pattern) : pattern);
      var initialEndings = endings.value;
      endings.placeholder = '@example.com, @test.com';
      var help = element(endings.parentNode, 'p', 'form-help', 'Separate endings with commas, for example @walk.invalid, @example.com.');
      help.setAttribute('id', endings.id + '-help');
      endings.setAttribute('aria-describedby', help.id);
      if (unmatchedEndings.has(pattern)) {
        var unmatched = element(endings.parentNode, 'p', 'form-help',
          'These never match an email address: ' + unmatchedEndings.get(pattern) + '. Replace them with plain endings, for example @example.com.');
        unmatched.setAttribute('id', endings.id + '-unmatched');
        endings.setAttribute('aria-describedby', help.id + ' ' + unmatched.id);
        endings.addEventListener('input', function () { unmatched.hidden = endings.value !== initialEndings; });
      }
      readers.push(function () {
        if (only.checked || web.test_addresses_only !== undefined) web.test_addresses_only = only.checked;
        if (endings.value === initialEndings) return;
        if (endings.value.trim()) web.test_address_pattern = endings.value.trim();
        else delete web.test_address_pattern;
      });
    }

    var keyFields = choice.keyFields || [];
    var keys = keyControls(draft.id);
    keyFields.forEach(function (key) {
      keys.addKey(fields, key.label, key.name, function () { return key.name; });
    });
    if (web) {
      var url = field(fields, 'Address', 'url', 'url', web.url);
      if (!facebook) {
        var method = field(fields, 'Method', 'method', 'select', web.method, [['GET', 'GET'], ['POST', 'POST'], ['PUT', 'PUT']]);
        var body = field(fields, 'Body type', 'body', 'select', web.body,
          [['json', 'JSON'], ['query', 'Address parameters'], ['form', 'Form']]);
        readers.push(function () { web.method = method.value; web.body = body.value; });
      }
      var headers = headerRows(fields, web.headers, new Set(keyFields.map(function (key) { return key.name; })), keys.addKey);
      // Read-only tracking details must preserve an omitted web spec and the saved header encoding.
      var initialHeaders = JSON.stringify(headers());
      var initialUrl = url.value;
      readers.push(function () {
        var nextHeaders = headers();
        var headersChanged = JSON.stringify(nextHeaders) !== initialHeaders;
        if (!headersChanged && url.value === initialUrl) return;
        if (headersChanged) web.headers = nextHeaders;
        if (url.value !== initialUrl) web.url = url.value;
        draft.web = web;
      });
    }
    if (draft.kind === 'facebook') {
      var fb = draft.facebook;
      var pixels = pixelRows(fields, isNew ? pixelIds : fb.pixel_ids);
      var browser = field(fields, 'Send from the browser', 'browser', 'checkbox', fb.browser);
      var server = field(fields, 'Send from the server', 'server', 'checkbox', fb.server);
      readers.push(function () { Object.assign(fb, { pixel_ids: pixels(), browser: browser.checked, server: server.checked }); });
    }
    if (draft.kind === 'google_ads') {
      var tag = field(fields, 'Tag ID', 'tag_id', 'text', draft.google_ads.tag_id);
      readers.push(function () { draft.google_ads.tag_id = tag.value; });
      var labels = new Set(purchaseCells(area.plan, draft.id).map(function (cell) { return cell.event; }));
      label = field(fields, 'Conversion label', 'conversion_label', 'text', labels.size === 1 ? Array.from(labels)[0] : '');
      originalLabel = label.value;
      label.setAttribute('maxlength', '60');
      if (labels.size > 1) label.setAttribute('placeholder', 'Custom (kept)');
      if (!labels.size) {
        label.disabled = true;
        element(label.parentNode, 'p', 'form-help', 'Add a Purchase cell for this connector in the event plan to set its conversion label.');
      }
    }
    if (draft.kind === 'applovin') {
      var key = field(fields, 'Event key', 'event_key', 'text', draft.applovin.event_key);
      var initialKey = key.value;
      readers.push(function () { if (key.value !== initialKey) draft.applovin.event_key = key.value; });
    }
    if (draft.kind === 'app_account') {
      var base = field(fields, 'Address of the app account system', 'base_url', 'url', draft.app_account.base_url);
      var initialBase = base.value;
      readers.push(function () { if (base.value !== initialBase) draft.app_account.base_url = base.value; });
      accountCalls(fields, draft.id);
    }
    if (draft.kind === 'pixel') {
      var px = draft.pixel;
      var call = px.call;
      var platformHelp = element(platform.parentNode, 'p', 'form-help');
      var script = field(fields, 'Script address', 'script_url', 'text', px.script_url);
      var pixelId = field(fields, 'Pixel ID', 'pixel_id', 'text', px.pixel_id);
      var custom = element(fields, 'div');
      var globalName = field(custom, 'Global name', 'pixel_global', 'text', call.global);
      var style = field(custom, 'Call style', 'pixel_style', 'select', call.style,
        [['fn', 'Function calls'], ['method', 'Method calls'], ['push', 'Queue calls']]);
      var initVerb = field(custom, 'Init verb', 'pixel_init', 'text', call.init || '');
      var trackVerb = field(custom, 'Track verb', 'pixel_track', 'text', call.track);
      var initial = { platform: platform.value, script: script.value, id: pixelId.value };
      // A stored value that never works keeps saving; the warning stays while it is there.
      [['script_url', script], ['global', globalName], ['name_var', globalName], ['init', initVerb]].forEach(function (entry) {
        pixelProblems.forEach(function (problem) {
          if (problem.id !== draft.id || problem.key !== entry[0]) return;
          var control = entry[1];
          var warning = element(control.parentNode, 'p', 'form-help', problem.message);
          warning.setAttribute('id', control.id + '-' + problem.key);
          control.setAttribute('aria-describedby', ((control.getAttribute('aria-describedby') || '') + ' ' + warning.id).trim());
          function show() { warning.hidden = problem.key !== 'name_var' && control.value !== problem.value; }
          control.addEventListener('input', show);
          show();
        });
      });
      var shown = platform.value;
      var showPlatform = function () {
        var preset = pixelPresets[platform.value];
        platformHelp.textContent = preset ? preset.help : 'Any script address; {id} in it is replaced by the pixel ID.';
        custom.hidden = !!preset;
      };
      if (isNew && pixelPresets[shown] && name.value === choice.label) name.value = pixelPresets[shown].label;
      platform.addEventListener('change', function () {
        var preset = pixelPresets[platform.value];
        if (preset) {
          if (pixelPresets[shown] && name.value === pixelPresets[shown].label) name.value = preset.label;
          call = clone(preset.call);
          script.value = preset.script_url;
          globalName.value = call.global;
          style.value = call.style;
          initVerb.value = call.init || '';
          trackVerb.value = call.track;
        }
        shown = platform.value;
        showPlatform();
      });
      showPlatform();
      readers.push(function () {
        if (script.value !== initial.script) px.script_url = script.value.trim();
        if (pixelId.value !== initial.id) px.pixel_id = pixelId.value.trim();
        if (platform.value) {
          if (platform.value === initial.platform) return;
          px.preset = platform.value;
          px.call = call;
          return;
        }
        delete px.preset;
        // Custom edits the four verbs on top of the call it started from.
        var next = Object.assign({}, call, { global: globalName.value.trim(), style: style.value, track: trackVerb.value.trim() });
        if (initVerb.value.trim()) next.init = initVerb.value.trim();
        else delete next.init;
        if (JSON.stringify(next) !== JSON.stringify(px.call)) px.call = next;
      });
    }
    applyEditor = function () {
      if (discards.has(draft.id) || !keysReady()) return false;
      var plan = area.plan;
      if (label && !label.disabled && label.value !== originalLabel) {
        if (!label.value.trim() || label.value.length > 60) {
          editorStatus.textContent = 'Enter a conversion label of 1 to 60 characters.';
          label.focus();
          return false;
        }
        plan = clone(plan);
        purchaseCells(plan, draft.id).forEach(function (cell) { cell.event = label.value; });
      }
      if (name.value !== initialName) draft.name = name.value;
      readers.forEach(function (read) { read(); });
      if (isNew && draft.kind === 'pixel' && draft.pixel.preset) plan = withPresetCells(plan, draft);
      if (!isNew && plan === area.plan && JSON.stringify(draft) === original) {
        closeDialog(editor);
        return true;
      }
      var connectors = isNew ? area.connectors.concat(draft) : area.connectors.map(function (item) {
        return item.id === draft.id ? draft : item;
      });
      access.set(Object.assign({}, area, { connectors: connectors, plan: plan }));
      closeDialog(editor);
      return true;
    };
    cancelEditor = function () {
      if (isNew) discardFresh(draft.id, editor, function () { closeDialog(editor); }, keys.refresh);
      else closeDialog(editor);
    };
    sendLogView++;
    if (!isNew) sendLog(fields, draft);
    openDialog(editor);
    name.focus();
  }

  find('[data-l11-add]').addEventListener('click', function () { openDialog(picker); });
  picker.querySelectorAll('[data-l11-choice]').forEach(function (control) {
    control.addEventListener('click', function () {
      var choice = choices.find(function (item) { return item.key === control.getAttribute('data-l11-choice'); });
      var draft = Object.assign({ id: crypto.randomUUID(), name: choice.label, kind: choice.kind }, clone(choice.settings));
      freshKeys.set(draft.id, new Set());
      if (choice.preset) draft.preset = choice.preset;
      closeDialog(picker);
      edit(draft, choice, true);
    });
  });
  [picker, editor].forEach(function (dialog) {
    function cancel() { if (dialog === editor && cancelEditor) cancelEditor(); else closeDialog(dialog); }
    dialog.querySelector('[data-l11-cancel]').addEventListener('click', cancel);
    dialog.addEventListener('cancel', function (event) { event.preventDefault(); cancel(); });
  });
  editor.querySelector('[data-l11-done]').addEventListener('click', function () { if (applyEditor) applyEditor(); });
  list.addEventListener('click', function (event) {
    var action = event.target.closest('button');
    if (!action) return;
    var card = action.closest('[data-l11-card]');
    var id = card.getAttribute('data-l11-card');
    if (discards.has(id)) return;
    if (action.hasAttribute('data-l11-edit')) {
      var connector = area.connectors.find(function (item) { return item.id === id; });
      if (connector) edit(clone(connector), choiceFor(connector), false);
    } else if (action.hasAttribute('data-l11-remove')) {
      var removed = area.connectors.find(function (item) { return item.id === id; });
      if (!removed) return;
      confirmStep({
        title: 'Remove \u201c' + removed.name + '\u201d from this funnel?',
        body: 'Its settings and what the event plan sends to it go. ' + (freshKeys.has(id)
          ? 'It was not saved yet: its keys are gone for good at once.'
          : 'It stops with the next Save. Its keys are then gone for good, unless another funnel uses them.'),
        confirm: 'Remove', cancel: 'Cancel'
      }).then(function (yes) {
        if (!yes || !area.connectors.some(function (item) { return item.id === id; })) return;
        discardFresh(id, card, function () {
          access.set(Object.assign({}, area, {
            connectors: area.connectors.filter(function (item) { return item.id !== id; }),
            plan: area.plan.map(function (row) {
              return Object.assign({}, row, { cells: row.cells.filter(function (cell) { return cell.connector_id !== id; }) });
            })
          }));
        });
      });
    }
  });`}

${ISSUES_TEXT}${full ? "\n" + ROWS_WORDS : ""}

  function saveArea(approved) {
    // A removed connector's pending key write must finish before the server
    // checks shared references and deletes the last owner's keys.
    if (keyWrites.size || discards.size) {
      return Promise.all([Promise.all(keyWrites.keys()), Promise.all(discards.values())]).then(function (results) {
        if (results[1].indexOf(false) < 0) return saveArea(approved);
        showStatus('Could not remove all saved keys. Try again.');
      });
    }
    if (!keysReady()) return;
    var sentRevision = revision;
    var submitted = access.get();
    // A populated saved area has nothing to write after viewing its settings.
    if (submitted.connectors.length && sentRevision === savedRevision${full ? " && !unconfirmed && !lostFields.size" : ""}) {
      ${full ? "planStored();" : "showStatus('Saved');"}
      return;
    }
    ${full ? String.raw`var body = JSON.stringify(submitted);
    var repeat = unconfirmed;
    if (repeat) {
      // Settle the previous PUT against its original version before sending newer edits.
      body = repeat.body;
      submitted = JSON.parse(body);
      sentRevision = repeat.revision;
    } else if (approved !== body) {
      return Promise.resolve(confirmFacebookMove(submitted)).then(function (yes) {
        if (yes) return saveArea(body);
        showStatus('');
      });
    }
    var version = repeat ? Promise.resolve(unconfirmed.tag) : possibleTags();
    ` : ""}var localIds = submitted.connectors.map(function (connector) { return connector.id; }).filter(function (id) { return freshKeys.has(id); });
    var quote = encodeURIComponent(panel.getAttribute('data-quote-public-id'));
    var request = ${full ? String.raw`version.then(function (tag) {
      var url = '/api/admin/leadgen/dyn/l11/quotes/' + quote + '/connectors';
      function writeArea(tag) {
        var headers = { 'Content-Type': 'application/json', 'If-Match': tag };
        var previous = unconfirmed;
        unconfirmed = { body: body, tag: tag, revision: sentRevision, versions: Array.from(new Set([body].concat(previous ? previous.versions : []))).slice(0, 63), previous: previous };
        return saveFetch(url, { method: 'PUT', credentials: 'same-origin', headers: headers, body: body });
      }
      if (!unconfirmed) return writeArea(tag);
      // Read before retrying. Only advance the version for our own unanswered save.
      return saveFetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store' }).then(function (reply) {
        if (!reply.ok) throw new Error();
        return reply.json().then(function (current) {
          if (!current || current.v !== 1 || !Array.isArray(current.connectors) || !Array.isArray(current.plan)) throw new Error();
          if (plainArea(current) === plainArea(submitted)) return { ok: true, status: 200, json: function () { return Promise.resolve(current); } };
          return writeArea(tag);
        });
      });
    })` : String.raw`fetch('/api/admin/leadgen/dyn/l11/quotes/' + quote + '/connectors', {
      method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(submitted)
    })`};
    // Input, access and missing-quote rejections precede the write. Every other
    // outcome, including a lost response, may already have committed.
    var ownership = request.then(function (response) {
      return [400, 401, 403, 404${full ? ", 409, 412" : ""}].indexOf(response.status) < 0;
    }, function () { return true; }).then(function (mayBeSaved) {
      localIds.forEach(function (id) {
        if (mayBeSaved) freshKeys.delete(id);
        submitting.delete(id);
      });
    });
    localIds.forEach(function (id) { submitting.set(id, ownership); });
    return ownership.then(function () { return request; }).then(function (response) {
      ${full ? String.raw`// A cut or foreign answer proves nothing: only the stored list itself does.
      if (response.ok) return response.json().then(function (stored) {
        if (!stored || stored.v !== 1 || !Array.isArray(stored.connectors) || !Array.isArray(stored.plan)) throw new Error();
        unconfirmed = undefined;
        lostFields.clear();
        savedArea = stored;
        savedRevision = sentRevision;
        if (repeat && body !== JSON.stringify(access.get())) return saveArea();
        if (repeat) savedRevision = revision;
        planStored();
      });
      if (ended(response) === 'refused') unconfirmed = unconfirmed.previous;
      return Promise.resolve(saveEnd(response, submitted)).then(showStatus);` : String.raw`if (response.ok) {
        savedRevision = sentRevision;
        showStatus(savedRevision === revision ? 'Saved' : 'Unsaved changes');
        return;
      }
      return response.json().then(function (result) {
        showStatus(sentRevision === revision
          ? issuesText(result.issues || [], submitted) || result.error || 'Could not save the connectors.'
          : 'Unsaved changes');
      });`}
    });
  }

  save.addEventListener('click', function () {
${full ? "    newPress();\n    var held = document.activeElement === save;\n" : ""}    if (applyEditor && !applyEditor()) return;
    save.disabled = true;
    showStatus('Saving\u2026');
    ${full ? "saving = " : ""}Promise.resolve().then(saveArea).catch(function () {
      showStatus(${full ? "plainRefusal(unsure)" : "'Could not save the connectors. Try again.'"});
    }).finally(function () {
      ${full ? "saving = undefined;\n      " : ""}save.disabled = false;
${full ? "      // Switched off while it ran, the button lost the focus.\n      if (held && (save.refusal || !areaMessage) && document.activeElement === document.body) save.focus({ preventScroll: true });\n" : ""}    });
  });
})();`;
}

export const CONNECTORS_SCRIPT = connectorsScript(false);
export const V2_CONNECTORS_SCRIPT = connectorsScript(true);
