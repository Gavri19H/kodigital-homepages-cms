// The theme look panel (CONTRACT §8 F1; S2 spec decision 2, host corrected at 3.6b). Owner: "the sections are, in the
// CMS logic, a designless card, and the theme define the design language" — the theme defines the design language:
// one look per element kind, edited on the Themes page (the saved theme, scope "theme") and in the quote editor (the
// funnel's own looks beside theme_id, scope "funnel", D9/B3; the saved theme is untouched).
// Host: themeScreenClientScript (screens-theme.ts) appends lookPanelScript(), so the panel shows on both pages, at the
// top of Part defaults › Answers. It is drawn in the browser only (a note row draws no markup, and a binding would
// change the inspector bootstrap of every editor page), so the served HTML changes by this script alone.
// Every read and every save plan comes from POST /api/admin/leadgen/looks/plan (plan-route.ts); Save sends exactly the
// requests that route returns, in order — nothing else writes. An older-engine funnel shows one plain sentence and
// nothing to edit.
// Mounts (draw-api §10 CR-S9-7): "theme-look-top" and "theme-look-end", two empty boxes at the top and the end of the
// panel. registerLookPanelMount adds a script that runs once per page with (box, { scope, targetId, engine }).
import { embedFn } from "../embed-fn";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { lookPanelKinds, type LookPanelRole } from "./model";
import { kindsSource } from "./kinds/index";
import { lookTabs } from "./shell";

export type LookPanelMountName = "theme-look-top" | "theme-look-end";
export const LOOK_PANEL_MOUNTS: readonly LookPanelMountName[] = ["theme-look-top", "theme-look-end"];

export interface LookPanelMount {
  mount: LookPanelMountName;
  /** Unique per mount use (S9: e.g. "looks-move"). */
  key: string;
  /** Browser code, run as the body of function (box, ctx) { … } once the panel knows its scope. */
  script: string;
}

const mounts: LookPanelMount[] = [];
/** CR-S9-7: puts a script into one of the panel's mounts. Nothing registered = the panel's bytes are unchanged. */
export function registerLookPanelMount(mount: LookPanelMount): void {
  if (!LOOK_PANEL_MOUNTS.includes(mount.mount)) throw new Error(`Unknown look panel mount "${mount.mount}".`);
  if (mounts.some(m => m.key === mount.key)) throw new Error(`Look panel mount "${mount.key}" is registered twice.`);
  mounts.push(mount);
}

/** The sentence an older-engine funnel shows instead of the panel. */
export const LOOK_PANEL_OLDER_ENGINE_TEXT =
  "Looks are drawn only by the newer page engine. This funnel still runs on the older engine, so there is nothing to change here.";

// Embedded on both hosts. The inspector's private saveOwners chain cannot take a look plan.
// Start an idle page immediately and let the next Save plan even if its predecessor failed.
export function pageSaves(inspector: any) {
  let tail: Promise<unknown> | undefined;
  async function enqueue<T>(save: () => Promise<T>) {
    const result = tail ? tail.then(save, save) : save();
    tail = result;
    try { return await result; }
    finally { if (tail === result) tail = undefined; }
  }
  // Bound each fetch including its response body. A late plan must never start a write.
  async function request<T>(send: (signal?: AbortSignal) => Promise<T>) {
    if (typeof setTimeout !== "function") return send();
    const controller = typeof AbortController === "function" ? new AbortController() : undefined;
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("The request timed out. Try again."));
        controller?.abort();
      }, 20_000);
    });
    try { return await Promise.race([send(controller?.signal), timeout]); }
    finally { if (typeof clearTimeout === "function") clearTimeout(timer!); }
  }
  const saves = { enqueue, request };
  return (inspector.lookSaves ??= saves) as typeof saves;
}

/** Both panels use the labels from the model the person edited, even on a 400 without a model. */
export function lookRefusals(model: LookPanelRole, reply: { refused?: { key: string; reason: string; held?: boolean }[]; requests?: unknown[] },
  changes: Record<string, unknown>) {
  if (!reply.refused || !reply.refused.length) return null;
  var names: Record<string, string> = {};
  model.tabs.forEach(function (tab) {
    tab.keys.forEach(function (k) {
      names[k.key] = k.label;
      names[k.key + "@desktop"] = k.label + " on desktop";
    });
  });
  var pending: Record<string, unknown> = {};
  // A setting held back because of another one stays to be saved, and has no reason of its own.
  reply.refused.forEach(function (issue) { pending[issue.key] = changes[issue.key]; });
  var reasons = reply.refused.filter(function (issue) { return !issue.held; }).map(function (issue) {
    var name = names[issue.key];
    return name && issue.reason.toLowerCase().indexOf(name.toLowerCase()) < 0 ? name + ": " + issue.reason : issue.reason;
  }).join(" ");
  if (!reply.requests || !reply.requests.length) throw new Error(reasons);
  return { pending: pending, message: "Not saved: " + reasons + " Your other changes are saved." };
}

/** The panel's browser script (the host appends it to themeScreenClientScript). */
export function lookPanelScript(): string {
  const mountCode = mounts.map(m =>
    `{ mount: ${jsonForScriptTag(m.mount)}, run: function (box, ctx) {\n${m.script.replace(/<\/script/gi, "<\\/script")}\n} }`);
  return `;(function () {
  var inspector = window.__LG_INSPECTOR__;
  var section = document.querySelector('[data-insp-entry="part-defaults"] [data-insp-tab="Answers"]');
  // Feature check: a page (or a test's small DOM) without these draws no panel and is left exactly as it was.
  if (!inspector || !section || typeof section.insertBefore !== 'function' || typeof fetch !== 'function') return;
  var saves = ${embedFn(pageSaves)}(inspector);
  // Let saveOwners snapshot the header fields on press. The provider then reads, plans and writes
  // from inside the same queue as the elements, keeping later edits in the inspector's draft.
  var records = inspector.records;
  if (records) inspector.records = function (name, provider, saved) {
    if (name !== 'theme' && name !== 'funnel-theme') return records.apply(inspector, arguments);
    var queued = Object.assign({}, provider, { write: function (record, paths) {
      return saves.enqueue(function () {
        return saves.request(function (signal) { return provider.write(record, paths, signal); });
      });
    } });
    return records.call(inspector, name, queued, saved);
  };
  var lookTabs = ${embedFn(lookTabs)};
  var refusals = ${embedFn(lookRefusals)};
  var lookKinds = ${kindsSource().replace(/<\/script/gi, "<\\/script")};
  var kinds = ${jsonForScriptTag(lookPanelKinds())};
  var mounts = [${mountCode.join(", ")}];
  var olderEngine = ${jsonForScriptTag(LOOK_PANEL_OLDER_ENGINE_TEXT)};
  var api = '/api/admin/leadgen';
  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) { node.setAttribute(name, attrs[name]); });
    if (text !== undefined) node.textContent = text;
    return node;
  }
  var root = el('div', { 'data-look-panel': '' });
  var top = el('div', { 'data-look-mount': 'theme-look-top' });
  var message = el('p', { 'data-look-message': '', role: 'status' });
  var list = el('div', { 'data-look-kinds': '' });
  var end = el('div', { 'data-look-mount': 'theme-look-end' });
  [el('h3', {}, 'Looks of the page elements'), top, message, list, end].forEach(function (node) { root.appendChild(node); });
  message.hidden = true;
  if (section.firstChild) section.insertBefore(root, section.firstChild); else section.appendChild(root);
  function say(text) { message.textContent = text; message.hidden = !text; }
  function read(reply, saving) {
    return reply.text().then(function (text) {
      var body = null;
      try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
      if (saving && reply.status === 400 && body && body.refused && body.refused.length) return { refused: body.refused };
      if (!reply.ok) {
        var refusal = new Error((body && body.error) || ('The save failed (HTTP ' + reply.status + ').'));
        refusal.fields = body && body.fields;
        throw refusal;
      }
      return body;
    });
  }
  // A refused save says which setting and why: the server's reason, with the panel's own name of the setting (or of the
  // page element, when its settings are not open here) in front where the reason leaves it out.
  function whyRefused(error) {
    var fields = error.fields && typeof error.fields === 'object' ? error.fields : {};
    return Object.keys(fields).map(function (path) {
      var reason = String(fields[path]);
      var at = /^looks\\.([\\w-]+)(?:\\.([\\w.-]+)(@desktop)?)?$/.exec(path);
      if (!at) return reason;
      var row = at[2] && list.querySelector('[data-look-kind="' + at[1] + '"] [data-look-key="' + at[2] + '"] span');
      var element = kinds.filter(function (k) { return k.role === at[1]; })[0];
      var name = row ? row.textContent.trim() + (at[3] ? ' on desktop' : '') : element ? element.label : '';
      return !name || reason.toLowerCase().indexOf(name.toLowerCase()) >= 0 ? reason : name + ': ' + reason;
    }).join(' ') || error.message;
  }
  function call(method, url, body, headers) {
    return saves.request(function (signal) {
      return fetch(url, { method: method, credentials: 'same-origin', signal: signal,
        headers: Object.assign({ 'Accept': 'application/json', 'Content-Type': 'application/json' }, headers || {}),
        body: JSON.stringify(body) }).then(function (reply) { return read(reply, body.changes); });
    });
  }
  var ctx = null;
  function plan(body) { return call('POST', api + '/looks/plan', Object.assign({ scope: ctx.scope, targetId: ctx.targetId }, body)); }
  function sendAll(requests) {
    return requests.reduce(function (chain, r) {
      return chain.then(function () { return call(r.method, r.url, r.body, r.headers); });
    }, Promise.resolve());
  }
  function kind(k) {
    var item = el('div', { 'data-look-kind': k.role });
    var head = el('button', { type: 'button', 'data-look-kind-toggle': k.role, 'aria-expanded': 'false' }, k.label);
    var body = el('div', { 'data-look-kind-body': '' });
    var tabs = el('div');
    var save = el('button', { type: 'button', 'data-look-save': '' }, 'Save');
    var status = el('output', { 'data-look-status': '' });
    var pending = {}, model, open = false, saving = false, typing = false, keepEditing;
    body.hidden = true;
    save.disabled = true;
    [tabs, save, status].forEach(function (node) { body.appendChild(node); });
    item.appendChild(head);
    item.appendChild(body);
    function ready() { save.disabled = saving || (!typing && !Object.keys(pending).length); }
    function load() {
      return plan({ role: k.role }).then(function (reply) {
        model = reply.model;
        var values = reply.values || {};
        function overlay(target) {
          Object.keys(pending).forEach(function (key) {
            if (pending[key] === null) delete target[key]; else target[key] = pending[key];
          });
        }
        overlay(values);
        if (model.levels) overlay(model.levels.own);
        if (keepEditing && keepEditing(values, model, !!Object.keys(pending).length)) return true;
        keepEditing = lookTabs(tabs, { role: k.role, model: model, values: values, kinds: lookKinds, scope: 'theme',
          onTyping: function (active) { typing = active; ready(); },
          onChange: function (key, value) {
            pending[key] = value;
            ready();
            status.textContent = '';
          }
        });
      });
    }
    head.addEventListener('click', function () {
      open = !open;
      body.hidden = !open;
      head.setAttribute('aria-expanded', String(open));
      if (open && !model) load().catch(function (error) { status.textContent = error.message; });
    });
    save.addEventListener('click', function () {
      var changes = pending;
      if (saving || !Object.keys(changes).length) return;
      pending = {};
      saving = save.disabled = true;
      status.textContent = 'Saving…';
      saves.enqueue(function () {
        return plan({ role: k.role, changes: changes }).then(function (reply) {
          var refused = refusals(model, reply, changes);
          return sendAll(reply.requests || []).then(function () {
            if (!refused) return load().then(function (editing) { status.textContent = editing || Object.keys(pending).length ? '' : 'Saved.'; });
            pending = Object.assign(refused.pending, pending);
            status.textContent = refused.message;
          });
        });
      }).catch(function (error) {
        pending = Object.assign(changes, pending);
        status.textContent = whyRefused(error);
      }).finally(function () { saving = false; ready(); });
    });
    return item;
  }
  function start(scope, targetId) {
    ctx = { scope: scope, targetId: targetId, engine: null };
    plan({}).then(function (reply) {
      ctx.engine = reply.engine;
      ctx.targetId = reply.targetId;
      mounts.forEach(function (m) {
        try { m.run(m.mount === 'theme-look-top' ? top : end, { scope: ctx.scope, targetId: ctx.targetId, engine: ctx.engine }); }
        catch (error) { if (typeof console !== 'undefined') console.error('Look panel mount', m.mount, error); }
      });
      if (reply.engine === 'classic') { say(olderEngine); return; }
      kinds.forEach(function (k) { list.appendChild(kind(k)); });
    }).catch(function (error) { say(error.message); });
  }
  var started = false;
  function boot(record) {
    if (started) return;
    // The Themes page lists the funnels that use the theme (ui-theme-manager.ts themePageFunnelsScript).
    if (Array.isArray(window.__LG_THEME_FUNNELS__)) {
      var themeId = record && typeof record.id === 'string' ? record.id : window.__LG_THEME_ID__;
      if (typeof themeId !== 'string') return;
      started = true;
      start('theme', themeId);
      return;
    }
    if (typeof inspector.funnelContext !== 'function') return;
    started = true;
    inspector.funnelContext().then(function (row) {
      if (row && row.public_id) start('funnel', row.public_id);
      else say('Open a funnel to change its looks.');
    }).catch(function (error) { say(error.message); });
  }
  ['populate', 'openView'].forEach(function (method) {
    var open = inspector[method];
    if (typeof open !== 'function') return;
    inspector[method] = function (entry, record) {
      var result = open.apply(inspector, arguments);
      // The panel never breaks the editor: a failure stays in the panel.
      if (entry === 'part-defaults') {
        try { boot(record); } catch (error) { if (typeof console !== 'undefined') console.error('Look panel', error); }
      }
      return result;
    };
  });
}());`;
}
