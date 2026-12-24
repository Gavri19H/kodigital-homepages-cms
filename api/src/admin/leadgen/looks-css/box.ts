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

export const CUSTOM_STYLING_NO_ANSWER_TEXT = "No answer from the server, so it isn't sure that this is stored. Save again.";

export const customStylingPanelMount: LookPanelMount = {
  mount: "theme-look-end",
  key: "custom-styling",
  script: `if (!box || !ctx || (ctx.scope === 'funnel' && ctx.engine === 'classic')) return;
var planUrl = '/api/admin/leadgen/looks/plan';
var headers = { 'Accept': 'application/json', 'Content-Type': 'application/json' };
// No answer, or half of one: the save may be stored or not.
function lost() { return new Error(${JSON.stringify(CUSTOM_STYLING_NO_ANSWER_TEXT)}); }
function read(reply) {
  return reply.text().catch(function () { throw lost(); }).then(function (text) {
    var body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { if (reply.ok) throw lost(); }
    if (!reply.ok) {
      var refusal = new Error((body && body.error) || ('The save failed (HTTP ' + reply.status + ').'));
      refusal.refused = reply.status < 500;
      refusal.stale = reply.status === 412;
      throw refusal;
    }
    return body;
  });
}
function send(url, method, h, body) {
  return fetch(url, { method: method, credentials: 'same-origin', headers: h, body: JSON.stringify(body) })
    .catch(function () { throw lost(); }).then(read);
}
function plan(extra) {
  var body = { scope: ctx.scope, targetId: ctx.targetId };
  Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
  return send(planUrl, 'POST', headers, body);
}
function sendAll(requests) {
  return requests.reduce(function (chain, r) {
    return chain.then(function () {
      var h = {};
      Object.keys(headers).forEach(function (k) { h[k] = headers[k]; });
      Object.keys(r.headers || {}).forEach(function (k) { h[k] = r.headers[k]; });
      return send(r.url, r.method, h, r.body);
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
var loaded = false;
var stored = ''; // the text of the last good answer: anything else in the box is not saved yet. null = unknown, then every text is
var seen = '', sent; // the stored text this box last knew of, and a text whose save had no good answer: anything else is somebody else's
function unsaved() { return loaded && area.value !== stored; }
if (window.addEventListener) window.addEventListener('beforeunload', function (event) { if (unsaved()) { event.preventDefault(); event.returnValue = ''; } });
function load() {
  loaded = true;
  status.textContent = 'Loading…';
  return plan({}).then(function (reply) {
    if (!reply || !Object.prototype.hasOwnProperty.call(reply, 'customStyling')) {
      status.textContent = ${JSON.stringify(CUSTOM_STYLING_NOT_READY_TEXT)};
      save.disabled = true;
      return;
    }
    area.value = stored = seen = typeof reply.customStyling === 'string' ? reply.customStyling : '';
    status.textContent = '';
    save.disabled = false;
  }).catch(function (error) {
    loaded = false;
    status.textContent = error.message === ${JSON.stringify(CUSTOM_STYLING_NO_ANSWER_TEXT)} ? 'It could not be loaded. Close and open this box to try again.' : error.message;
  });
}
details.addEventListener('toggle', function () { if (details.open && !loaded) load(); });
area.addEventListener('input', function () { if (!save.disabled) status.textContent = unsaved() ? 'Not saved yet.' : ''; });
save.addEventListener('click', function () {
  var text = String(area.value == null ? '' : area.value);
  save.disabled = true;
  status.textContent = 'Saving…';
  var tries = 0, kept = text.trim() === '' ? '' : text; // spaces alone are stored as no styling
  function attempt() {
    return plan({ customStyling: kept || null }).then(function (reply) {
      if (!reply || !Array.isArray(reply.requests)) throw lost();
      // The box holds one text: somebody else's newer one is said once, and the next Save knowingly keeps this one.
      var now = typeof reply.customStyling === 'string' ? reply.customStyling : '';
      if (Object.prototype.hasOwnProperty.call(reply, 'customStyling') && now !== seen && now !== kept && now !== sent) {
        seen = now;
        var clash = new Error('Someone else changed this setting. Save again to use yours.');
        clash.refused = true;
        throw clash;
      }
      return sendAll(reply.requests).catch(function (error) {
        if (!error.stale) throw error;
        if (tries++ < 3) return attempt(); // saved in between: look again
        error.message = 'Something else was saved here at the same moment, so nothing was stored. Save again.';
        throw error;
      });
    });
  }
  attempt()
    .then(function () {
      save.disabled = false;
      stored = text;
      seen = kept;
      sent = undefined;
      status.textContent = area.value === text ? 'Saved.' : 'Saved, but not what you typed since. Save again to keep it.';
    })
    .catch(function (error) {
      save.disabled = false;
      if (!error.refused) { stored = null; sent = kept; }
      status.textContent = error.message;
    });
});`,
};
