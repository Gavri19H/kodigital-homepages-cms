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
import { lookPanelKinds, shadowEdit, type LookPanelRole } from "./model";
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
  "Looks are drawn only by the newer page engine. A version of this funnel still runs on the older engine, so there is nothing to change here.";

declare const window: any;
declare const document: any;

// One shared tail, including pages without the inspector. Start an idle page at the press.
export function pageSaves(inspector: any) {
  let tail: Promise<unknown> | undefined;
  let active: { stopped: boolean } | undefined;
  let finished = 0;
  async function enqueue<T>(save: () => T | Promise<T>): Promise<T> {
    async function run() {
      active = { stopped: false };
      try { return await save(); }
      finally { active = undefined; finished++; }
    }
    const result = tail ? tail.then(run, run) : run();
    tail = result;
    try { return await result; }
    finally { if (tail === result) tail = undefined; }
  }
  const unconfirmed = "We couldn't confirm the save. Reload to check.";
  const missed = "The request timed out. Your changes were not saved.";
  const gone = "This theme has been deleted.";
  const timeout = "The request timed out. Try again.";
  // The change is known not to be stored, and these words are for the person (the pages show a refusal as it stands).
  function refusal(message: string) { return Object.assign(new Error(message), { refused: true }); }
  async function request<T>(send: (signal?: AbortSignal) => Promise<T>) {
    if (typeof setTimeout !== "function") return send();
    const controller = typeof AbortController === "function" ? new AbortController() : undefined;
    let timer: ReturnType<typeof setTimeout>;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(Object.assign(new Error(timeout), { timedOut: true }));
        controller?.abort();
      }, 20_000);
    });
    try { return await Promise.race([send(controller?.signal), limit]); }
    finally { if (typeof clearTimeout === "function") clearTimeout(timer!); }
  }
  // One Save, several records: names the ones that are stored and the ones that are not.
  function partly(saved: string[], left: string[]) {
    const names: Record<string, string> = { section: "The section", frame: "The funnel layout", theme: "The shared theme", variant: "The funnel version" };
    const settings = "The funnel settings";
    const label = (owner: string) => names[owner] ?? settings;
    const open = [...new Set(left.map(label))], done = [...new Set(saved.map(label))].filter(name => !open.includes(name));
    return done.length ? done.map(name => name + (name === settings ? " are saved." : " is saved."))
      .concat(open.map(name => name + (name === settings ? " were not saved." : " was not saved."))).join(" ") : missed;
  }
  // Only compare the submitted keys of a merge. A null clears a stored key.
  function matches(record: any, patch: any): boolean {
    if (patch == null) return record == null;
    if (typeof patch === "boolean" && typeof record === "number") return record === Number(patch);
    if (typeof patch !== "object" || Array.isArray(patch)) return JSON.stringify(record) === JSON.stringify(patch);
    return Object.keys(patch).every(key => matches(record?.[key], patch[key]));
  }
  // Only the fetch and body read race the clock. Caller continuations (including the next PUT) never do.
  function receive(url: string, init: RequestInit & { credentials?: string }) {
    return request(async signal => {
      const response = await fetch(url, { ...init, signal });
      if (!response.text) return response;
      const text = await response.text();
      const read = { ok: response.ok, status: response.status, statusText: response.statusText, headers: response.headers,
        text: async () => text, json: async () => JSON.parse(text), clone: () => read };
      return read;
    });
  }
  async function confirmWrite(url: string, init: RequestInit) {
    const sent = init.body ? JSON.parse(String(init.body)) : {};
    // The server stores a name without outer spaces.
    for (const key of ["name", "funnel_name", "quote_name"]) if (typeof sent[key] === "string") sent[key] = sent[key].trim();
    const template = /^(.*\/frame-template-records)\/([^/]+)$/.exec(url);
    const move = url.includes("/dyn/looks-move/");
    const duplicate = /\/funnels\/[^/]+\/duplicate$/.test(url);
    const board = duplicate && JSON.parse(document.getElementById("lg-board-data")!.textContent || "{}");
    const readUrl = duplicate ? "/api/admin/leadgen/quotes/" + encodeURIComponent(board.quote_public_id) + "/funnels"
      : sent.looks && url.endsWith("/theme") ? url + "?looks=1"
      : template ? template[1]!
      : move ? url.replace("/dyn/looks-move/", "/funnels/") + "/engine"
      : url.replace(/\/apply-template$/, "").replace(/\/funnel-order$/, "/funnels");
    // The frame editor shows values from looks too. A plan clearing a field needs the stored frame.
    const headers: Record<string, string> = { Accept: "application/json" };
    if (url.endsWith("/frame")) headers["X-Look-Version"] = "1";
    const reply = await receive(readUrl, { credentials: "same-origin", headers });
    if (init.method === "DELETE" && reply.status === 404) return { ok: true, json: async () => ({}) };
    if (!reply.ok) throw new Error(unconfirmed);
    const data = await reply.json();
    if (!data || typeof data !== "object") throw new Error(unconfirmed);
    if (template) {
      const row = data.items.find((item: any) => item.public_id === decodeURIComponent(template[2]!));
      return (init.method === "DELETE" ? !row : row && matches(row, sent)) ? { ok: true, json: async () => ({ item: row }) } : null;
    }
    if (/\/themes\/[^/]+$/.test(url) && !data.item) throw new Error(unconfirmed);
    if (init.method === "DELETE") return null;
    if (move) return data.dyn_engine ? reply : null;
    if (url.endsWith("/apply-template")) {
      const target = sent.variant_id ? data.variants.find((v: any) => v.public_id === sent.variant_id) : data;
      return target.frame_template_id === sent.template_id ? reply : null;
    }
    // The list comes by row number; the board shows display_order.
    if (sent.order) return matches(data.items.sort((a: any, b: any) => (a.display_order || a.id) - (b.display_order || b.id)).map((row: any) => row.public_id), sent.order) ? reply : null;
    if (duplicate) {
      const source = data.items.find((item: any) => url.endsWith("/" + item.public_id + "/duplicate"));
      const copies = data.items.filter((item: any) => item.funnel_name === source.funnel_name + " (copy)" &&
        !board.funnels.some((prior: any) => prior.public_id === item.public_id));
      if (copies.length > 1) throw new Error(unconfirmed);
      return copies.length ? reply : null;
    }
    if (url.endsWith("/themes") || url.endsWith("/funnels")) {
      const { id, ...values } = sent;
      const found = data.items.filter((item: any) => item.id !== id && matches(item, values));
      if (!found.length) return null;
      if (found.length !== 1) throw new Error(unconfirmed);
      return { ok: true, json: async () => ({ item: found[0] }) };
    }
    if (url.endsWith("/theme")) {
      if (!("theme" in data)) throw new Error(unconfirmed);
      const actual = { ...data.theme, ...data.own };
      if (sent.looks) actual.looks = data.looks;
      if (!matches(actual, sent.theme_json ?? sent)) return null;
      // An inline PUT replaces omitted fields, except for the separately owned dyn group.
      if (sent.theme_json && !sent.theme_json.theme_id) {
        if (!("dyn" in sent.theme_json)) delete actual.dyn;
        if (!matches(sent.theme_json, actual)) return null;
      }
      return reply;
    }
    if (url.endsWith("/frame")) {
      if (!("frame_config" in data)) throw new Error(unconfirmed);
      const frame = sent.frame_config_json;
      const stored = data.frame_record && JSON.parse(data.frame_record.frame_config_json);
      return [stored, data.frame_config].some(value => matches(value, frame) && matches(frame, value)) ? reply : null;
    }
    // A quiz answers with its template's public id and takes the row number as well.
    if (typeof sent.default_template_id === "number") {
      const records = await receive("/api/admin/leadgen/frame-template-records", { credentials: "same-origin", headers });
      const row = (await records.json()).items.find((item: any) => item.id === sent.default_template_id);
      if (row && data.default_template_id !== row.id) sent.default_template_id = row.public_id;
    }
    if (matches(data.item ?? data, sent)) return reply;
    // Elsewhere the server may store a value in its own form: a difference is no proof that nothing arrived.
    if (!/\/(funnels|quotes|variants|themes)\/[^/]+$|\/check-preference$/.test(url)) throw new Error(unconfirmed);
    return null;
  }
  async function saveFetch(url: string, init: RequestInit = {}) {
    const write = init.method && init.method !== "GET" && !url.endsWith("/looks/plan") &&
      !url.endsWith("/preview") && !url.endsWith("/double-count-check") &&
      !(url.endsWith("/apply-template") && JSON.parse(String(init.body)).dry_run);
    const turn = active;
    if (turn?.stopped) throw refusal(missed);
    try {
      const reply = await receive(url, init);
      if (reply.status === 404 && ((write && /\/themes\/[^/]+$/.test(url)) ||
        (url.endsWith("/looks/plan") && JSON.parse(String(init.body)).scope === "theme"))) throw refusal(gone);
      return reply;
    } catch (error: any) {
      if (!error.timedOut || !write || !turn) throw error;
      turn.stopped = true;
      const confirmed = await confirmWrite(url, init).catch(() => { throw new Error(unconfirmed); });
      if (!confirmed) throw refusal(missed);
      return confirmed;
    }
  }
  const saves = { enqueue, request, fetch: saveFetch, busy: () => !!tail, finished: () => finished, stopped: () => !!active?.stopped,
    unconfirmed, missed, partly, gone, matches };
  const page = typeof window === "undefined" ? inspector : window;
  page.__LG_LOOK_SAVES__ ??= inspector.lookSaves ?? saves;
  return (inspector.lookSaves = page.__LG_LOOK_SAVES__) as typeof saves;
}

// Islands can also run on their own. Resolve at the press because the inspector boots last.
export const SAVE_ACCESS = `
  function pageWrites() {
    return window.__LG_LOOK_SAVES__ || { enqueue: function (save) { return save(); }, fetch: function (url, init) { return fetch(url, init); } };
  }
`;

export function standaloneSaves() {
  return `;${embedFn(pageSaves)}({});\n`;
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
  const mountCode = mounts.map(m => {
    let script = m.script;
    // The standalone styling box supplies its own transport. Here its entire plan and
    // send belong to one turn. Keep the UI and its success/error handlers unchanged.
    if (m.key === "custom-styling") {
      const start = script.indexOf("  plan({ customStyling:");
      const end = script.indexOf("    .then(function () { save.disabled", start);
      if (start < 0 || end < 0) throw new Error("Missing styling save");
      script = script.slice(0, start) + "  saves.enqueue(function () { return " + script.slice(start, end).trim() + "; })\n" + script.slice(end);
    }
    const transport = m.key === "looks-move" ? "moveFetch" : "saves.fetch";
    return `{ mount: ${jsonForScriptTag(m.mount)}, run: function (box, ctx, fetch) {\n${script.replace(/<\/script/gi, "<\\/script")}\n}, fetch: ${transport} }`;
  });
  return `;(function () {
  var inspector = window.__LG_INSPECTOR__;
  var section = document.querySelector('[data-insp-entry="part-defaults"] [data-insp-tab="Answers"]');
  // Feature check: a page (or a test's small DOM) without these draws no panel and is left exactly as it was.
  if (!inspector) return;
  var saves = ${embedFn(pageSaves)}(inspector);
  if (!section || typeof section.insertBefore !== 'function' || typeof fetch !== 'function') return;
  var lookTabs = ${embedFn(lookTabs)};
  var refusals = ${embedFn(lookRefusals)};
  var shadowEdit = ${embedFn(shadowEdit)};
  var lookKinds = ${kindsSource().replace(/<\/script/gi, "<\\/script")};
  var kinds = ${jsonForScriptTag(lookPanelKinds())};
  function moveFetch(url, init) {
    if (init.method === 'GET' || url.endsWith('/preview')) return saves.fetch(url, init);
    return saves.enqueue(function () { return saves.fetch(url, init); });
  }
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
      if (reply.status === 404 && ctx.scope === 'theme') throw new Error(saves.gone);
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
    var init = { method: method, credentials: 'same-origin',
      headers: Object.assign({ 'Accept': 'application/json', 'Content-Type': 'application/json' }, headers || {}),
      body: JSON.stringify(body) };
    if (body.frame_config_json) return saves.fetch(url, init).then(function (reply) { return read(reply); });
    return saves.request(function (signal) {
      init.signal = signal;
      return fetch(url, init).then(function (reply) { return read(reply, body.changes); });
    });
  }
  var ctx = null;
  function plan(body) { return call('POST', api + '/looks/plan', Object.assign({ scope: ctx.scope, targetId: ctx.targetId }, body)); }
  function ownerOf(r) { return r.url.endsWith('/frame') ? 'frame' : r.url.indexOf('/themes/') !== -1 ? 'theme' : 'funnel-theme'; }
  function sendAll(requests, role) {
    var done = [];
    return requests.reduce(function (chain, r) {
      return chain.then(function () {
        var owner = ownerOf(r);
        return call(r.method, r.url, r.body, r.headers).then(function () { done.push(owner); }, function (error) {
          if (error.message === saves.missed) error.message = saves.partly(done, [owner]);
          if (!error.timedOut) throw error;
          return plan({ role: role, confirm: true }).then(function (current) {
            if (!current || !('stored' in current)) throw new Error(saves.unconfirmed);
            var sent = (r.body.looks || r.body.theme_json && r.body.theme_json.looks || {})[role];
            if (!saves.matches(current.stored, sent) || (r.body.theme_json && !saves.matches(sent, current.stored))) {
              throw new Error(saves.partly(done, [owner]));
            }
            // Stored, but nothing more goes out after a timeout: the rest of this save is still to be sent.
            var next = requests[requests.indexOf(r) + 1];
            if (next) throw new Error(saves.partly(done.concat(owner), [ownerOf(next)]));
            return current;
          }, function () { throw new Error(saves.unconfirmed); });
        });
      });
    }, Promise.resolve());
  }
  var reloads = [];
  function kind(k) {
    var item = el('div', { 'data-look-kind': k.role });
    var head = el('button', { type: 'button', 'data-look-kind-toggle': k.role, 'aria-expanded': 'false' }, k.label);
    var body = el('div', { 'data-look-kind-body': '' });
    var tabs = el('div');
    var save = el('button', { type: 'button', 'data-look-save': '' }, 'Save');
    var status = el('output', { 'data-look-status': '' });
    var pending = {}, back = {}, server, unsure = false, notes = {}, model, open = false, saving = false, typing = false, keepEditing, seen = {}, sent = {};
    body.hidden = true;
    save.disabled = true;
    [tabs, save, status].forEach(function (node) { body.appendChild(node); });
    item.appendChild(head);
    item.appendChild(body);
    function ready() { save.disabled = saving || (!typing && !Object.keys(pending).length); }
    function load(confirmed) {
      return (confirmed ? Promise.resolve(confirmed) : plan({ role: k.role })).then(function (reply) {
        model = reply.model;
        notes = reply.notes || {};
        var values = reply.values || {};
        seen = Object.assign({}, values);
        sent = {};
        function overlay(target) {
          Object.keys(pending).forEach(function (key) {
            if (pending[key] === null) delete target[key]; else target[key] = pending[key];
          });
        }
        server = model.levels && Object.assign({}, model.levels.own);
        if (server) model.levels.stored = Object.assign({}, server);
        Object.keys(back).forEach(function (key) { if (!(key in pending)) delete back[key]; });
        unsure = false;
        overlay(values);
        var said = Object.assign({}, notes);
        Object.keys(pending).forEach(function (key) { delete said[key]; });
        if (model.levels) overlay(model.levels.own);
        if (keepEditing && keepEditing(values, !!Object.keys(pending).length, model.levels)) return true;
        keepEditing = lookTabs(tabs, { role: k.role, model: model, values: values, notes: said, kinds: lookKinds, shadowEdit: shadowEdit, scope: 'theme',
          onTyping: function (active) { typing = active; ready(); },
          onChange: function (key, value, takenBack) {
            pending[key] = value;
            back[key] = !!takenBack && back[key] !== false; // a Cards setting taken away stays so until the next reading
            ready();
            status.textContent = '';
          }
        });
      });
    }
    reloads.push(function () { if (model) load().catch(function (error) { status.textContent = error.message; }); });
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
      // What was taken back to the stored value is nothing to write, unless the last save failed in part or its answer got lost: then what is stored was not read again.
      if (server && !unsure) changes = Object.fromEntries(Object.entries(changes).filter(function (e) { return !back[e[0]] || (e[1] === null ? undefined : e[1]) !== server[e[0]]; }));
      if (!Object.keys(changes).length) { status.textContent = 'Saved.'; ready(); return; }
      var takenBack = Object.keys(changes).filter(function (key) { return changes[key] === null && back[key]; });
      saving = save.disabled = true;
      status.textContent = 'Saving…';
      saves.enqueue(function () {
        return plan(Object.assign({ role: k.role, changes: changes }, takenBack.length && { takenBack: takenBack })).then(function (reply) {
          // The same setting saved elsewhere since this panel showed it: said once, and a second Save knowingly keeps this one.
          var now = reply.values || seen; // a refused plan reads nothing
          var clash = Object.keys(changes).some(function (key) {
            var stored = JSON.stringify(now[key]);
            return stored !== JSON.stringify(seen[key]) && stored !== JSON.stringify(changes[key] === null ? undefined : changes[key])
              // Stored by this panel's own save whose answer got lost.
              && !(key in sent && stored === JSON.stringify(sent[key] === null ? undefined : sent[key]));
          });
          seen = Object.assign({}, now);
          if (clash) throw new Error('Someone else changed this setting. Save again to use yours.');
          var refused = refusals(model, reply, changes);
          Object.assign(sent, changes);
          return sendAll(reply.requests || [], k.role).then(function (confirmed) {
            // Stored by this panel: its next save never takes that for somebody else's change.
            if (confirmed && confirmed.values) seen = Object.assign({}, confirmed.values);
            else Object.keys(changes).forEach(function (key) {
              if (refused && Object.prototype.hasOwnProperty.call(refused.pending, key)) return;
              if (changes[key] === null) delete seen[key]; else seen[key] = changes[key];
            });
            // The reset took a Cards setting away: its open row reads the funnel again.
            if (inspector.rereadTheme && Object.keys(changes).some(function (key) { return changes[key] === null && notes[key]; })) inspector.rereadTheme();
            if (!refused && saves.stopped()) {
              unsure = true; // not read again
              status.textContent = typing || Object.keys(pending).length ? '' : 'Saved.';
              return;
            }
            if (!refused) return load(confirmed).then(function (editing) { status.textContent = editing || Object.keys(pending).length ? '' : 'Saved.'; });
            pending = Object.assign(refused.pending, pending);
            unsure = true;
            status.textContent = refused.message;
          });
        });
      }).catch(function (error) {
        pending = Object.assign(changes, pending);
        unsure = true;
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
        try { m.run(m.mount === 'theme-look-top' ? top : end, { scope: ctx.scope, targetId: ctx.targetId, engine: ctx.engine }, m.fetch); }
        catch (error) { if (typeof console !== 'undefined') console.error('Look panel mount', m.mount, error); }
      });
      if (reply.engine === 'classic') { say(olderEngine); return; }
      kinds.forEach(function (k) { list.appendChild(kind(k)); });
    }).catch(function (error) { say(error.message); });
  }
  saves.themeDeleted = function (id) {
    if (!ctx || ctx.scope !== 'theme' || ctx.targetId !== id) return;
    say(saves.gone);
    Array.prototype.forEach.call(root.querySelectorAll('[data-look-status], [data-lg-custom-styling-status]'), function (line) {
      if (line.textContent === 'Saved.') line.textContent = '';
    });
  };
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
  // The other way round: a value saved in the Cards panel shows in the open rows here.
  var saveOwners = inspector.saveOwners;
  if (typeof saveOwners === 'function') inspector.saveOwners = function () {
    return saveOwners.apply(inspector, arguments).then(function (report) {
      if (ctx && ctx.scope === 'funnel' && report.saved.some(function (name) { return name === 'theme' || name === 'funnel-theme'; })) {
        reloads.forEach(function (reload) { reload(); });
      }
      return report;
    });
  };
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
