// S9-c3 (CONTRACT §8 F11; owner D3: "theme only, hidden by default, styles only (no scripts, no outside files), applied
// inside the funnel page only, newer engine only"). The editor box "Advanced · Custom styling": a closed <details> at
// the end of the look panel where an editor types custom styles. It loads and saves through the panel's one server
// call, POST /api/admin/leadgen/looks/plan (plan-route.ts, shape asked in CR-S9-16): load = { scope, targetId }, the
// reply carries customStyling; save = { scope, targetId, customStyling }, the reply's requests are sent in order, as
// the panel's own Save does. Refusals (400 / 409 older engine) show in the status line. An older-engine funnel draws
// nothing.
// Wired by the lane file through registerLookPanelMount (look-panel/panel.ts, draw-api CR-S9-7); this file only
// builds the argument. The script is browser code run as the body of function (box, ctx), ctx = { scope, targetId,
// engine }. It writes text with textContent / value only, never innerHTML, so stored text cannot inject markup.
import type { LookPanelMount } from "../look-panel/panel";

export const CUSTOM_STYLING_SUMMARY_TEXT = "Advanced · Custom styling";
export const CUSTOM_STYLING_HELP_TEXT = "Styles only. No scripts or outside files. Applied inside the funnel page only.";
export const CUSTOM_STYLING_SAVE_TEXT = "Save styling";
export const CUSTOM_STYLING_MAX_LENGTH = 20000;
/** Shown while the plan route does not yet answer customStyling (CR-S9-16 not landed). */
export const CUSTOM_STYLING_NOT_READY_TEXT =
  "Custom styling needs an update to the look panel's server; it cannot be loaded yet.";

export const customStylingPanelMount: LookPanelMount = {
  mount: "theme-look-end",
  key: "custom-styling",
  script: `if (!box || !ctx || (ctx.scope === 'funnel' && ctx.engine === 'classic')) return;
var planUrl = '/api/admin/leadgen/looks/plan';
var headers = { 'Accept': 'application/json', 'Content-Type': 'application/json' };
function read(reply) {
  return reply.text().then(function (text) {
    var body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
    if (!reply.ok) throw new Error((body && body.error) || ('The save failed (HTTP ' + reply.status + ').'));
    return body;
  });
}
function plan(extra) {
  var body = { scope: ctx.scope, targetId: ctx.targetId };
  Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
  return fetch(planUrl, { method: 'POST', credentials: 'same-origin', headers: headers, body: JSON.stringify(body) }).then(read);
}
function sendAll(requests) {
  return requests.reduce(function (chain, r) {
    return chain.then(function () {
      var h = {};
      Object.keys(headers).forEach(function (k) { h[k] = headers[k]; });
      Object.keys(r.headers || {}).forEach(function (k) { h[k] = r.headers[k]; });
      return fetch(r.url, { method: r.method, credentials: 'same-origin', headers: h, body: JSON.stringify(r.body) }).then(read);
    });
  }, Promise.resolve());
}
var details = document.createElement('details');
details.setAttribute('data-lg-custom-styling', '');
var summary = document.createElement('summary');
summary.textContent = ${JSON.stringify(CUSTOM_STYLING_SUMMARY_TEXT)};
var help = document.createElement('p');
help.setAttribute('style', 'margin:4px 0');
help.textContent = ${JSON.stringify(CUSTOM_STYLING_HELP_TEXT)};
var area = document.createElement('textarea');
area.setAttribute('rows', '10');
area.setAttribute('maxlength', ${JSON.stringify(String(CUSTOM_STYLING_MAX_LENGTH))});
area.setAttribute('aria-label', 'Custom styling');
area.setAttribute('spellcheck', 'false');
area.setAttribute('data-lg-custom-styling-text', '');
area.setAttribute('style', 'display:block;width:100%;box-sizing:border-box;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace');
var save = document.createElement('button');
save.setAttribute('type', 'button');
save.setAttribute('data-lg-custom-styling-save', '');
save.textContent = ${JSON.stringify(CUSTOM_STYLING_SAVE_TEXT)};
save.disabled = true;
var status = document.createElement('p');
status.setAttribute('role', 'status');
status.setAttribute('data-lg-custom-styling-status', '');
status.setAttribute('style', 'margin:4px 0');
[summary, help, area, save, status].forEach(function (node) { details.appendChild(node); });
box.appendChild(details);
var loaded = false, stored = '', running = false, again = false;
function unsaved() { return String(area.value == null ? '' : area.value) !== stored; }
function load() {
  loaded = true;
  area.readOnly = true; // the answer fills the box
  status.textContent = 'Loading…';
  return plan({}).then(function (reply) {
    if (!reply || !Object.prototype.hasOwnProperty.call(reply, 'customStyling')) {
      status.textContent = ${JSON.stringify(CUSTOM_STYLING_NOT_READY_TEXT)};
      save.disabled = true;
      return;
    }
    area.value = typeof reply.customStyling === 'string' ? reply.customStyling : '';
    stored = String(area.value);
    area.readOnly = false;
    status.textContent = '';
    save.disabled = false;
  }).catch(function (error) { loaded = false; status.textContent = error.message; });
}
details.addEventListener('toggle', function () { if (details.open && !loaded) load(); });
area.addEventListener('input', function () {
  if (area.readOnly) return;
  // While a save runs, Save is on again for what was typed after its press; that press waits for the answer.
  if (running) { if (!again) save.disabled = false; return; }
  status.textContent = unsaved() ? 'Unsaved changes.' : '';
});
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('beforeunload', function (event) {
  if (running || unsaved()) { event.preventDefault(); event.returnValue = ''; }
});
var inspector = typeof window !== 'undefined' && window.__LG_INSPECTOR__;
function send() {
  var text = String(area.value == null ? '' : area.value);
  function write() {
    return plan({ customStyling: text.trim() === '' ? null : text })
      .then(function (reply) { return sendAll((reply && reply.requests) || []); });
  }
  running = true;
  save.disabled = true;
  status.textContent = 'Saving…';
  return (inspector && inspector.enqueue ? inspector.enqueue(write) : write())
    .then(function () { stored = text; return ''; }, function (error) { return error.message; })
    .then(function (refusal) {
      running = false;
      if (again) { again = false; if (unsaved()) return send(); }
      save.disabled = false;
      status.textContent = refusal || (unsaved() ? 'Unsaved changes.' : 'Saved.');
    });
}
save.addEventListener('click', function () {
  if (running) { again = false; save.disabled = true; return; }
  send();
});`,
};
