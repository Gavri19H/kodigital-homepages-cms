// The Routing rules column of the funnel editor's Screens board (T128): short cards with a menu, and the rule window.
// The Studio and the older editor keep renderQuoteRulesRail (ui-rules-builder.ts); the words of a condition, the
// checkpoint and the condition boxes come from there.
import { escapeHtml } from "../templates/layout";
import { NUMBER_BOX_ATTRS, PRICE_BOX } from "./box-limits";
import { TRIM_ROWS } from "./condition-rows";
import { embedFn } from "./embed-fn";
import { QR_TARGET_LABEL } from "./quote-rule-warnings";
import { CHANGED_ELSEWHERE, SAVE_FETCH } from "./save-fetch";
import {
  QR_ENTRY_FIELD_OPTIONS, QUOTE_RULES_SCRIPT, qrActionOptions, qrConditionChips, qrDeriveCheckpoint, qrSortedRules, type QuoteRulesRailData,
} from "./ui-rules-builder";

const UNREAD = "Rules not loaded. Reload the page.";

/** One rule in words and as its card. The server draws the first cards with it, the page every later one. */
function ruleView(rule: any, chips: string[], place: any, data: any, state: any): { card: string; when: string; acts: string; offer: string; warnings: string[][] } {
  const esc = function (text: any) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };
  const byId = function (list: any[], id: any) { return list.filter(function (item) { return item.id === id; })[0]; };
  const has = function (list: any, id: any) { return !!list && list.indexOf(id) >= 0; };
  const always = chips.length === 1 && chips[0] === "Always";
  const when = chips.join(rule.match_mode === "any" ? " or " : " and ").replace(/( is| is not) (?= or | and |\)|$)/g, "$1 \u2026");
  const acts: string[] = [];
  const target = rule.target_funnel_id == null ? null : byId(data.funnels, rule.target_funnel_id);
  if (rule.target_funnel_id != null) acts.push(target ? target.name : "(removed funnel)");
  if (rule.feed_name) acts.push("tag " + rule.feed_name);
  if (rule.value_multiplier != null) acts.push("FB \u00d7" + rule.value_multiplier);
  if (rule.redirect_pct != null || rule.target_offer_id != null || rule.redirect_url) {
    const goal = rule.target_offer_id != null ? (byId(data.offers, rule.target_offer_id) || { name: "(removed offer)" }).name : rule.redirect_url;
    acts.push("redirect " + (rule.redirect_pct == null ? 0 : rule.redirect_pct) + "%" + (goal ? " to " + goal : ""));
  }
  const only = rule.force_offer_id == null ? null : byId(data.offers, rule.force_offer_id);
  if (rule.force_offer_id != null) acts.push("only " + (only ? only.name : "(removed offer)"));

  // Why "Only this offer" would show a visitor nothing.
  let offer = "";
  const seen = target || byId(data.funnels, data.default_funnel_id);
  if (rule.force_offer_id != null && !only) offer = "The only offer was removed. Visitors see no offers.";
  else if (only && only.status !== undefined && only.status !== "active") offer = "\u201c" + only.name + "\u201d is " + only.status + ". Visitors see no offers.";
  else if (only && seen && seen.live_offer_ids && !has(seen.live_offer_ids, only.id)) {
    offer = (has(seen.partly_live_offer_ids, only.id) ? "Live in only some versions of " : "Not a live offer in ") + seen.name + ".";
  }
  const warnings: string[][] = [];
  if (place.unreachable === true) warnings.push(["data-qr-unreachable", data.words.unreachable]);
  else if (place.plane !== "entry" && rule.target_funnel_id == null) warnings.push(["data-qr-needs-funnel", data.words.target]);
  if (offer) warnings.push(["data-qr-present-only-warn", offer]);

  const on = rule.status !== "disabled";
  const name = rule.rule_name && rule.rule_name.trim() ? rule.rule_name : "(unnamed rule)";
  const off = state.busy ? " disabled" : "";
  const card = '<div class="lg-qr-card' + (on ? "" : " disabled") + '" data-qr-card data-rule-public-id="' + esc(rule.public_id) + '" data-rule-priority="' + esc(rule.priority) + '">' +
    '<button type="button" class="lg-qr-head" data-qr-open aria-haspopup="true" aria-expanded="' + (state.open ? "true" : "false") + '">' +
    '<span class="lg-qr-top"><b title="' + esc(name) + '"><span data-qr-prio>' + esc(rule.priority) + '</span> \u00b7 <span data-qr-name>' + esc(name) + "</span></b>" +
    '<span class="lg-qr-status ' + (on ? "active" : "disabled") + '" data-qr-status><span class="lg-qr-dot"></span>' + (on ? "On" : "Off") + "</span></span>" +
    '<span class="lg-qr-line"><span data-qr-cond-summ>' + esc(when) + '</span> \u2192 <span data-qr-act-summ>' + esc(acts.join(", ") || "no action") + "</span></span>" +
    warnings.map(function (one) { return '<span class="lg-qr-warn" role="note" ' + one[0] + ">" + esc(one[1]) + "</span>"; }).join("") +
    (state.error ? '<span class="lg-qr-card-err" data-qr-card-error role="alert">' + esc(state.error) + "</span>" : "") +
    '</button><div class="builder-pop"' + (state.open ? "" : " hidden") + ">" +
    '<button type="button" class="lg-qr-act" title="Edit" data-qr-edit>Edit</button>' +
    '<button type="button" class="lg-qr-act" title="Duplicate" data-qr-duplicate' + off + ">Duplicate</button>" +
    '<label class="lg-qr-act" title="Enabled"><span>Enabled</span><input type="checkbox" role="switch" data-qr-toggle' + (on ? " checked" : "") + off + "></label>" +
    '<button type="button" class="lg-qr-act del" title="Delete" data-qr-delete' + off + ">Delete</button>" +
    "</div></div>";
  return { card: card, when: always ? "For every visitor" : "When " + when, acts: acts.join(", "), offer: offer, warnings: warnings };
}

const line = (key: string) => `<p class="lg-qr-error" data-qr-error="${key}" role="alert" hidden></p>`;
const action = (key: string, name: string, box: string) =>
  `<div class="lg-qr-arow" data-qr-action="${key}"><label class="lg-qr-swrow"><span>${name}</span><input type="checkbox" role="switch" data-qr-action-toggle></label>` +
  `<div class="lg-qr-abox" data-qr-box hidden>${box}</div>${line(key)}</div>`;
const bar = (attr: string, choices: readonly (readonly [string, string])[]) =>
  choices.map(([value, words]) => `<button type="button" class="lg-qr-segitem" ${attr}="${value}">${words}</button>`).join("");

function ruleWindow(data: QuoteRulesRailData): string {
  const options = qrActionOptions(data);
  return `<div class="lg-qr-overlay" id="lg-qr-modal" role="dialog" aria-modal="true" aria-labelledby="lg-qr-modal-title" hidden><div class="lg-qr-modal">` +
    `<div class="lg-qr-modal-head"><h3 id="lg-qr-modal-title">New rule</h3><button type="button" class="lg-qr-x" data-qr-cancel aria-label="Close">×</button></div>` +
    `<div class="lg-qr-modal-body">` +
    `<div class="lg-qr-names"><div><label for="lg-qr-name">Rule name</label><input id="lg-qr-name" type="text" maxlength="80" data-qr-modal-name>${line("rule_name")}</div>` +
    `<div><label for="lg-qr-priority">Priority</label><input id="lg-qr-priority" type="text" inputmode="numeric" min="1" max="100" step="1" data-qr-modal-priority><span class="lg-qr-hint">1 is first</span></div></div>` +
    line("priority") +
    `<div class="lg-qr-part"><b>Conditions</b><div class="lg-qr-seg" role="group" aria-label="Match" data-qr-matchmode>${bar("data-qr-match", [["all", "Match all"], ["any", "Match any"]])}</div></div>` +
    `<div id="lg-qr-cond-mount"></div><input type="hidden" data-qr-cond-out>${line("conditions_json")}` +
    `<p class="lg-qr-warn" data-qr-modal-place role="note" hidden></p>` +
    `<div class="lg-qr-part"><b>Actions</b></div>` +
    action("target_funnel", "Target funnel", `<select data-qr-target-funnel aria-label="Target funnel"><option value="">Choose a funnel</option>${options.funnels}</select>`) +
    action("feed_name", "Traffic tag", `<input type="text" maxlength="64" list="lg-qr-feeds" data-qr-feed-name aria-label="Traffic tag"><datalist id="lg-qr-feeds">${options.tags}</datalist><span class="lg-qr-hint" data-qr-feed-preview hidden></span>`) +
    action("force_offer", "Only this offer", `<select data-qr-force-offer aria-label="Only this offer"><option value="">Choose an offer</option>${options.only}</select><p class="lg-qr-warn" data-qr-force-warn role="note" hidden></p>`) +
    `<details class="lg-qr-more" data-qr-more><summary>More actions</summary>` +
    action("value_multiplier", "FB multiplier", `<input ${NUMBER_BOX_ATTRS} data-qr-multiplier aria-label="FB multiplier">`) +
    action("redirect_pct", "Redirect %", `<input ${NUMBER_BOX_ATTRS} data-qr-redirect-pct aria-label="Redirect %">`) +
    action("redirect_target", "Redirect target",
      `<div class="lg-qr-seg" role="group" aria-label="Redirect target" data-qr-target-mode>${bar("data-qr-mode", [["offer", "Offer"], ["url", "Allowed URL"]])}</div>` +
      `<select data-qr-target-offer aria-label="Redirect offer"><option value="">Choose an offer</option>${options.redirect}</select>` +
      `<input type="text" data-qr-redirect-url aria-label="Allowed URL" placeholder="https://…">`) +
    `</details>${line("actions")}<p class="lg-qr-sentence" data-qr-sentence></p></div>` +
    `<div class="lg-qr-modal-foot">` +
    `<button type="button" class="btn btn-primary" data-qr-save>Save rule</button><button type="button" class="btn" data-qr-cancel>Cancel</button><button type="button" class="btn btn-danger" data-qr-remove>Delete</button>` +
    `<p class="lg-qr-error" data-qr-modal-error role="alert" hidden></p></div>` +
    `</div></div>`;
}

/** A question without words of its own is called by its code: only its section's name is shown, unless two would read alike. */
function named(fields: QuoteRulesRailData["answer_fields"]): QuoteRulesRailData["answer_fields"] {
  const names = fields.map((one) => one.label.replace(` \u00b7 ${one.internal_field}`, ""));
  return fields.map((one, i) => ({ ...one, label: names[i]!, ...(names.filter((name) => name === names[i]).length > 1 ? { full: one.label } : {}) }));
}

export function renderScreensRulesRail(raw: QuoteRulesRailData): string {
  const data = { ...raw, answer_fields: named(raw.answer_fields) };
  const blob = {
    ...data, rules: qrSortedRules(data.rules), entry_fields: QR_ENTRY_FIELD_OPTIONS,
    words: { unreachable: "Needs a funnel with this question.", target: QR_TARGET_LABEL }, // one line each on a card
  };
  const cards = blob.rules.map((rule) => ruleView(rule, qrConditionChips(rule, data), qrDeriveCheckpoint(rule, data), blob, {}).card).join("");
  return `<div class="lg-qr-rail" id="lg-qr-rail" data-qr-screens data-quote-public-id="${escapeHtml(data.quote_public_id)}">` +
    `<div class="lg-qr-title">Routing rules</div><div class="lg-qr-list" id="lg-qr-list"><div data-qr-cards>${cards}</div>` +
    `<p class="lg-qr-error" data-qr-rail-error role="alert"${data.rules_unread ? "" : " hidden"}>${data.rules_unread ? UNREAD : ""}</p>` +
    `<button type="button" class="lg-qr-newbtn" data-qr-new>+ Rule</button></div>${ruleWindow(data)}` +
    `<script id="lg-qr-data" type="application/json">${JSON.stringify(blob).replace(/</g, "\\u003c")}</script></div>`;
}

// The condition's words and the checkpoint, exactly as the other rail's script has them.
const [from, to] = ["  // ---- small helpers", "  // ---- sentence (plain language)"].map((mark) => QUOTE_RULES_SCRIPT.indexOf(mark)) as [number, number];
if (from < 0 || to < from) throw new Error("rules-rail: the shared words of QUOTE_RULES_SCRIPT moved");
const SHARED_WORDS = QUOTE_RULES_SCRIPT.slice(from, to);
const VIEW = embedFn(ruleView).replace(/\b(?:const|let) /g, "var ");

// One controller for the page. It looks for the rail at every event, so a rail the board drew again needs no binding of
// its own and one press stays one action.
export const SCREENS_RULES_SCRIPT = `(function () {
  'use strict';
  var API = '/api/admin/leadgen';
  var NOT_SAVED = 'Not saved. Try again.', UNSURE = 'Save not confirmed. Try again.', UNREAD = '${UNREAD}';
  var ELSEWHERE = '${CHANGED_ELSEWHERE}';
  var NO_FIELD = 'Choose what the condition looks at.', BOTH = 'A redirect needs both Redirect % and Redirect target.';
  var ONLY_REDIRECT = 'Only this offer can\\u2019t go with a redirect.';
  var root = null, data = null, quotePublicId = '', rules = [], funnels = [], entryFields = [], answerFields = [], offers = [], sharedFields = [], defaultFunnelId = null;
  var modal = null, cardsEl = null, builder = null, win = null;
  var busy = {}, errs = {}, copies = {}, unread = false, railLine = '', reads = 0, openPub = '', focusOn = null, condLine = null;
${SHARED_WORDS}
  var view = ${VIEW};
  function confirmStep(step) { return window.__studio.messages.confirmStep(step); }
  // saveFetch tells a broken-off answer from no answer only by what is noted here.
  function fetch(url, options) { return window.fetch(url, options).then(function (reply) { options.seen(reply.status); return reply; }); }
  ${SAVE_FETCH}
  ${PRICE_BOX}

  /** The rail the page shows now. */
  function rail() {
    var now = document.getElementById('lg-qr-rail');
    if (!now || !now.hasAttribute('data-qr-screens')) { return false; }
    if (now === root) { return true; }
    try { data = JSON.parse(document.getElementById('lg-qr-data').textContent); } catch (e) { return false; }
    var kept = data.rules_unread === true && quotePublicId === data.quote_public_id;
    root = now; quotePublicId = data.quote_public_id; if (!kept) { rules = data.rules; } funnels = data.funnels; entryFields = data.entry_fields;
    answerFields = data.answer_fields; offers = data.offers; sharedFields = data.shared_page_fields; defaultFunnelId = data.default_funnel_id;
    unread = data.rules_unread === true;
    modal = document.getElementById('lg-qr-modal'); cardsEl = qs(root, '[data-qr-cards]');
    condLine = qs(modal, '[data-qr-error="conditions_json"]');
    win = null; builder = null; openPub = '';
    if (!kept) { settle(); }
    // The server drew the same cards. Only what it can't know is drawn, and never under a press.
    if (kept || railLine || Object.keys(errs).length || Object.keys(busy).length) { window.setTimeout(drawCards, 0); }
    return true;
  }
  function findRule(pub) { return rules.filter(function (rule) { return rule.public_id === pub; })[0] || null; }
  function looked(rule, state) { return view(rule, conditionChips(rule), deriveCheckpoint(conditionFieldsOf(rule.conditions_json)), data, state || {}); }

  // ---- requests: saved, refused or unsure -------------------------------------
  function ask(method, url, body, tag) {
    var status = 0;
    var options = { method: method, credentials: 'same-origin', headers: { accept: 'application/json' }, seen: function (now) { status = now; } };
    if (method === 'PATCH' || method === 'DELETE') {
      if (!tag) { return Promise.resolve({ refused: true, unloaded: true }); }
      options.headers['If-Match'] = tag;
    }
    if (body) { options.headers['content-type'] = 'application/json'; options.body = JSON.stringify(body); }
    function end(answer) {
      var refused = status >= 400 && status < 500;
      var saved = status >= 200 && status < 300 && !!answer && typeof answer === 'object';
      if (saved && method === 'PATCH') {
        saved = !!answer.etag;
        // Keep the returned card and revision together even if the list read fails.
        // Replace the object so an open window or confirmation keeps its original tag.
        var card = saved && findRule(answer.public_id);
        if (card && card.etag === tag) { rules[rules.indexOf(card)] = answer; }
      }
      return { made: method === 'POST', saved: saved, refused: refused, status: status, body: answer };
    }
    return saveFetch(API + url, options).then(function (reply) { return reply.json(); }).then(end, function () { return end(null); });
  }
  function ruleUrl(pub) { return '/routing-rules/' + encodeURIComponent(pub); }
  function listUrl() { return '/quotes/' + encodeURIComponent(quotePublicId) + '/routing-rules'; }
  /** A rule's id in the server's own form (ids.ts): time, then chance. */
  function newId() {
    var signs = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', time = Date.now(), id = '', i, chance = window.crypto.getRandomValues(new Uint8Array(16));
    for (i = 0; i < 10; i++) { id = signs.charAt(time % 32) + id; time = Math.floor(time / 32); }
    for (i = 0; i < 16; i++) { id += signs.charAt(chance[i] % 32); }
    return 'lgqr_' + id;
  }
  /** Reads the list again. The old cards stay when it can't be read. */
  function reload() {
    var mine = ++reads, quote = quotePublicId;
    return ask('GET', listUrl()).then(function (res) {
      if (mine !== reads || !rail() || quote !== quotePublicId) { return; }
      unread = !(res.saved && isArr(res.body.items));
      if (!unread) { rules = res.body.items; stale = {}; settle(); }
      drawCards();
    });
  }
  /** What the list itself now answers needs no message any more. */
  function settle() {
    Object.keys(copies).forEach(function (pub) { if (findRule(copies[pub])) { delete copies[pub]; delete errs[pub]; } });
    Object.keys(errs).forEach(function (pub) { var rule = findRule(pub); if (!rule || errs[pub].want === rule.status) { delete errs[pub]; } });
  }

  // ---- cards -------------------------------------------------------------------
  function drawCards() {
    var at = document.activeElement;
    var card = at && cardsEl.contains(at) ? at.closest('[data-qr-card]') : null;
    if (card) { focusOn = { pub: card.getAttribute('data-rule-public-id'), sel: spot(at) }; }
    rules.sort(function (a, b) { return a.priority - b.priority; });
    var was = openCard(), up = !!was && qs(was, '.builder-pop').classList.contains('up');
    cardsEl.innerHTML = rules.map(function (rule) {
      var pub = rule.public_id;
      return looked(rule, { busy: busy[pub], error: errs[pub] && errs[pub].text, open: pub === openPub }).card;
    }).join('');
    var said = qs(root, '[data-qr-rail-error]'), words = unread ? UNREAD : railLine;
    said.hidden = !words; txt(said, words);
    if (focusOn && (card || at === document.body || !at)) { focusCard(); }
    var open = openCard(); if (open && up) { qs(open, '.builder-pop').classList.add('up'); } // where it stood: the page never jumps by itself
  }
  function spot(node) {
    return ['data-qr-edit', 'data-qr-duplicate', 'data-qr-toggle', 'data-qr-delete', 'data-qr-open'].filter(function (attr) { return node.hasAttribute(attr); }).map(function (attr) { return '[' + attr + ']'; })[0] || '[data-qr-open]';
  }
  function cardOf(pub) { return qs(cardsEl, '[data-rule-public-id="' + pub + '"]'); }
  function focusCard() {
    var card = cardOf(focusOn.pub), node = card ? qs(card, focusOn.sel) : qs(root, '[data-qr-new]');
    if (node && !node.disabled) { node.focus({ preventScroll: true }); }
  }
  function openCard() { var head = qs(cardsEl, '[aria-expanded=true]'); return head ? head.parentNode : null; }
  function closeMenu(back) {
    var open = openCard();
    openPub = '';
    if (!open) { return; }
    var head = qs(open, '[data-qr-open]');
    head.setAttribute('aria-expanded', 'false'); qs(open, '.builder-pop').hidden = true;
    if (back) { head.focus({ preventScroll: true }); }
  }
  function openMenu(card, pub) {
    openPub = pub;
    qs(card, '[data-qr-open]').setAttribute('aria-expanded', 'true'); qs(card, '.builder-pop').hidden = false;
    placeMenu();
  }
  /** The menu stands whole in sight: under its card, else above it, else scrolled to. */
  function placeMenu() {
    var card = openCard(), menu = card && qs(card, '.builder-pop');
    if (!menu) { return; }
    function covered() {
      var box = menu.getBoundingClientRect(), x = box.left + box.width / 2;
      return [box.top + 3, box.bottom - 3].some(function (y) { return !menu.contains(document.elementFromPoint(x, y)); });
    }
    menu.classList.remove('up');
    if (!covered()) { return; }
    menu.classList.add('up');
    if (covered()) { menu.classList.remove('up'); menu.scrollIntoView({ block: 'center' }); }
  }
  /** One action on one rule at a time. Its buttons stay off until the list is read again. */
  function act(pub, want, send, done) {
    if (busy[pub]) { return; }
    busy[pub] = true; delete errs[pub]; railLine = '';
    drawCards();
    send().then(function (res) {
      if (!rail()) { delete busy[pub]; return; }
      if (res.saved) { done(); return reload().then(function () { delete busy[pub]; if (rail()) { drawCards(); } }); }
      delete busy[pub];
      if (res.status === 404) { railLine = NOT_SAVED; return reload(); }
      if (!res.refused) { stale[pub] = true; }
      errs[pub] = { text: res.refused ? refusal(res) : UNSURE, want: want };
      drawCards();
      var card = cardOf(pub); if (card) { card.scrollIntoView({ block: 'nearest' }); }
    });
  }
  function refusal(res) {
    if (res.unloaded) { return 'Not loaded. Reload the page.'; }
    if (!res.made && (res.status === 409 || res.status === 412)) { return ELSEWHERE; }
    return res.body && res.body.fields && res.body.fields.traffic_share ? 'Shares of traffic pass 100%.' : NOT_SAVED;
  }
  function duplicateRule(pub) {
    if (!copies[pub]) { copies[pub] = newId(); }
    act(pub, null, function () { return ask('POST', ruleUrl(pub) + '/duplicate', { public_id: copies[pub] }).then(function (res) { if (res.status === 409) { delete copies[pub]; } return res; }); }, function () {
      delete copies[pub]; openPub = ''; focusOn = { pub: pub, sel: '[data-qr-open]' };
    });
  }
  function toggleRule(rule) {
    var want = rule.status === 'disabled' ? 'active' : 'disabled';
    act(rule.public_id, want, function () { return ask('PATCH', ruleUrl(rule.public_id), { status: want }, rule.etag); }, function () {});
  }
  function deleteRule(rule) {
    var pub = rule.public_id;
    confirmStep({ title: 'Delete \\u201c' + rule.rule_name + '\\u201d?', body: '', confirm: 'Delete', cancel: 'Cancel' }).then(function (yes) {
      if (!yes || !rail()) { return; }
      act(pub, null, function () {
        function remove(tag) { return ask('DELETE', ruleUrl(pub), null, tag).then(function (res) { return res.status === 404 ? { saved: true } : res; }); }
        if (!stale[pub]) { return remove(rule.etag); }
        // A press before got no answer: read what is stored. Only its switch may differ from the card this window showed.
        return ask('GET', listUrl()).then(function (res) {
          if (!res.saved || !isArr(res.body.items)) { return { refused: false }; }
          var now = res.body.items.filter(function (one) { return one.public_id === pub; })[0];
          if (!now) { return { saved: true }; }
          return touched({ was: rule }, { status: now.status }, now) ? { refused: true, status: 412 } : remove(now.etag);
        });
      }, function () { openPub = ''; focusOn = { pub: '', sel: '' }; });
    });
  }

  // ---- the window ----------------------------------------------------------------
  function inWin(sel) { return qs(modal, sel); }
  function row(name) { return inWin('[data-qr-action="' + name + '"]'); }
  function isOn(name) { return qs(row(name), '[data-qr-action-toggle]').checked; }
  function setOn(name, on) { qs(row(name), '[data-qr-action-toggle]').checked = on; qs(row(name), '[data-qr-box]').hidden = !on; }
  function setBar(sel, attr, value) {
    Array.prototype.forEach.call(qsa(inWin(sel), '[' + attr + ']'), function (button) {
      var on = button.getAttribute(attr) === value;
      button.classList.toggle('active', on); button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function barValue(sel, attr) { return qs(inWin(sel), '.active').getAttribute(attr); }
  function setMode(mode) {
    setBar('[data-qr-target-mode]', 'data-qr-mode', mode);
    inWin('[data-qr-target-offer]').hidden = mode !== 'offer'; inWin('[data-qr-redirect-url]').hidden = mode !== 'url';
  }
  /** Picks a stored value; one the list no longer has is shown as removed and stays stored. */
  function pick(sel, value, gone) {
    var list = inWin(sel), old = qs(list, '[data-qr-gone]');
    if (old) { old.remove(); }
    list.value = value;
    if (value !== '' && list.value !== value) {
      var option = el('option'); option.value = value; option.setAttribute('data-qr-gone', ''); txt(option, gone);
      list.appendChild(option); list.value = value;
    }
  }
  function fields() {
    var out = answerFields.map(function (one) { return { internal_field: one.internal_field, label: 'Answer: ' + (one.full || one.label), choices: one.choices || null }; });
    return out.concat(entryFields);
  }
  /** A press on this rule got no answer: its tag may be an old one, so the list is read again first. */
  var stale = {};
  function editRule(pub) {
    if (!stale[pub]) { var rule = findRule(pub); if (rule) { openWindow(rule); } return; }
    reload().then(function () {
      if (win || !rail()) { return; }
      if (!stale[pub]) { editRule(pub); return; }
      errs[pub] = { text: UNSURE }; drawCards();
    });
  }
  function openWindow(rule) {
    var was = rule || { priority: 100 }, url = was.redirect_url || '', funnel = was.target_funnel_id;
    closeMenu(false);
    if (rule && errs[rule.public_id] && errs[rule.public_id].text === ELSEWHERE) {
      delete errs[rule.public_id]; drawCards();
    }
    win = { was: was, etag: was.etag, id: rule ? rule.public_id : newId(), isNew: !rule, base: null, sent: null, unsure: false, busy: false, back: rule ? rule.public_id : '' };
    inWin('[data-qr-remove]').hidden = !rule;
    txt(inWin('#lg-qr-modal-title'), rule ? 'Edit rule' : 'New rule');
    inWin('[data-qr-modal-name]').value = was.rule_name || '';
    inWin('[data-qr-modal-priority]').value = String(was.priority);
    setBar('[data-qr-matchmode]', 'data-qr-match', was.match_mode === 'any' ? 'any' : 'all');
    setOn('target_funnel', funnel != null); pick('[data-qr-target-funnel]', funnel == null ? '' : funnelPublicById(funnel) || String(funnel), '(removed funnel)');
    setOn('feed_name', !!was.feed_name); inWin('[data-qr-feed-name]').value = was.feed_name || '';
    setOn('force_offer', was.force_offer_id != null); pick('[data-qr-force-offer]', was.force_offer_id == null ? '' : String(was.force_offer_id), '(removed offer)');
    setOn('value_multiplier', was.value_multiplier != null); inWin('[data-qr-multiplier]').value = was.value_multiplier == null ? '' : String(was.value_multiplier);
    setOn('redirect_pct', was.redirect_pct != null); inWin('[data-qr-redirect-pct]').value = was.redirect_pct == null ? '' : String(was.redirect_pct);
    setOn('redirect_target', was.target_offer_id != null || url !== '');
    pick('[data-qr-target-offer]', was.target_offer_id == null ? '' : String(was.target_offer_id), '(removed offer)');
    inWin('[data-qr-redirect-url]').value = url; setMode(url ? 'url' : 'offer');
    inWin('[data-qr-more]').open = moreOn();
    var mount = inWin('#lg-qr-cond-mount'), raw = was.conditions_json ? JSON.stringify(was.conditions_json) : '';
    inWin('[data-qr-cond-out]').value = raw; mount.textContent = '';
    builder = window.lgRulesBuilder.mount(mount, raw, inWin('[data-qr-cond-out]'), { fields: fields(), match: matchNow() });
    if (builder.state.mode === 'raw') { txt(qs(mount, '.lg-rb-warning'), 'These conditions can\\u2019t be edited here. They stay as stored.'); }
    else { txt(builder.state.addBtn, '+ Condition'); trimRows(); }
    clearLines(); setBusy(false); live();
    win.base = typed();
    modal.hidden = false; inWin('.lg-qr-modal-body').scrollTop = 0; inWin('[data-qr-modal-name]').focus();
  }
${TRIM_ROWS}  function moreOn() { return isOn('value_multiplier') || isOn('redirect_pct') || isOn('redirect_target'); }
  function matchNow() { return barValue('[data-qr-matchmode]', 'data-qr-match'); }
  function stored() { try { return JSON.parse(inWin('[data-qr-cond-out]').value); } catch (e) { return { groups: [] }; } }
  /** A number typed with a comma or a dot; null when it can't be read. */
  function decimal(sel) { var read = plainNumber(inWin(sel).value); return read.says ? null : num(read.text); }
  function unreadable(key) { if (isOn(key) && inWin(PLACE[key]).value.trim().charAt(0) === '-') { return 'Enter a positive number.'; } var box = inWin(PLACE[key]), says = isOn(key) && plainNumber(box.value).says; return says ? box.getAttribute('aria-label') + ': ' + says + '.' : ''; }
  /** The window's values as the server takes them. */
  function typed() {
    var url = barValue('[data-qr-target-mode]', 'data-qr-mode') === 'url', to = isOn('redirect_target');
    return {
      rule_name: inWin('[data-qr-modal-name]').value.trim(), priority: num(inWin('[data-qr-modal-priority]').value), match_mode: matchNow(), conditions_json: stored(),
      target_funnel_id: isOn('target_funnel') ? inWin('[data-qr-target-funnel]').value || null : null,
      feed_name: isOn('feed_name') ? slugifyTag(inWin('[data-qr-feed-name]').value) || null : null,
      value_multiplier: isOn('value_multiplier') ? decimal('[data-qr-multiplier]') : null,
      redirect_pct: isOn('redirect_pct') ? decimal('[data-qr-redirect-pct]') : null,
      target_offer_id: to && !url ? num(inWin('[data-qr-target-offer]').value) : null,
      redirect_url: to && url ? inWin('[data-qr-redirect-url]').value.trim() || null : null,
      force_offer_id: isOn('force_offer') ? num(inWin('[data-qr-force-offer]').value) : null
    };
  }
  /** Every condition of the window, also one that has no field yet and would not be stored. */
  function shown(now) {
    var groups = now.conditions_json;
    if (builder.state.mode !== 'raw') {
      groups = JSON.parse(window.lgRulesBuilder.serializeRows(builder.state.rows.map(function (one) { return one.field === '' ? Object.assign({}, one, { field: '(no field)' }) : one; })));
    }
    return Object.assign({}, now, { conditions_json: groups, target_funnel_id: now.target_funnel_id === null ? null : (funnels.filter(function (f) { return f.public_id === now.target_funnel_id; })[0] || { id: -1 }).id });
  }
  function live() {
    trimRows();
    var now = typed(), rule = shown(now), said = looked(Object.assign({}, rule, { conditions_json: now.conditions_json })), tag = inWin('[data-qr-feed-name]').value.trim();
    var place = said.warnings.filter(function (one) { return one[0] !== 'data-qr-present-only-warn'; })[0];
    // A field typed by hand has no name of its own: the sentence says what was typed.
    var known = fieldLabel;
    fieldLabel = function (field) { var label = known(field); return label === '(removed field)' ? field : label; };
    said = looked(rule);
    fieldLabel = known;
    put('[data-qr-modal-place]', place ? place[1] : ''); put('[data-qr-force-warn]', said.offer);
    put('[data-qr-feed-preview]', now.feed_name && now.feed_name !== tag ? 'Saved as ' + now.feed_name : '');
    txt(inWin('[data-qr-sentence]'), said.when + ', ' + (said.acts || 'no action yet') + '.');
  }
  function put(sel, words) { var node = inWin(sel); node.hidden = !words; txt(node, words); }
  function clearLines() {
    inWin('[data-qr-cond-out]').after(condLine);
    Array.prototype.forEach.call(qsa(modal, '.lg-qr-error'), function (node) { node.hidden = true; txt(node, ''); });
    Array.prototype.forEach.call(qsa(modal, '[data-qr-bad]'), function (node) { node.removeAttribute('data-qr-bad'); node.removeAttribute('aria-invalid'); });
  }
  var PLACE = { rule_name: '[data-qr-modal-name]', priority: '[data-qr-modal-priority]', conditions_json: '', actions: '', target_funnel: '[data-qr-target-funnel]', feed_name: '[data-qr-feed-name]',
    force_offer: '[data-qr-force-offer]', value_multiplier: '[data-qr-multiplier]', redirect_pct: '[data-qr-redirect-pct]', redirect_target: '[data-qr-redirect-url]' };
  /** Each refusal at its field, the first one in sight. */
  function sayLines(lines) {
    var first = null;
    Object.keys(PLACE).forEach(function (key) {
      if (!lines[key]) { return; }
      var node = key === 'conditions_json' ? condLine : inWin('[data-qr-error="' + key + '"]'), box = key === 'conditions_json' ? emptyField() : PLACE[key] ? inWin(PLACE[key]) : null;
      var fold = node.closest('details'); if (fold) { fold.open = true; }
      if (node === condLine && box) { box.closest('.lg-rb-row').appendChild(node); }
      node.hidden = false; txt(node, lines[key]);
      if (box) { box.setAttribute('aria-invalid', 'true'); box.setAttribute('data-qr-bad', ''); }
      first = first || { node: node, box: box };
    });
    if (first) { if (first.box) { first.box.focus(); } first.node.scrollIntoView({ block: 'nearest' }); }
    return !!first;
  }
  function emptyField() { return Array.prototype.filter.call(qsa(modal, '.lg-rb-field-custom'), function (box) { return !box.hidden && (box.value.trim() === '' || box.getAttribute('aria-invalid') === 'true'); })[0] || null; }
  /** What is missing, seen before anything is sent. */
  function missing(now) {
    var lines = {}, empty = emptyField(), redirect = isOn('redirect_pct') || isOn('redirect_target');
    if (!now.rule_name) { lines.rule_name = 'Enter a rule name.'; }
    if (empty) { lines.conditions_json = empty.value.trim() ? 'A rule has one share of traffic.' : NO_FIELD; }
    if (isOn('target_funnel') && now.target_funnel_id === null) { lines.target_funnel = 'Choose a funnel.'; }
    if (isOn('feed_name') && now.feed_name === null) { lines.feed_name = 'Enter a tag with letters or digits.'; }
    if (isOn('value_multiplier') && now.value_multiplier === null) { lines.value_multiplier = unreadable('value_multiplier') || 'Enter a number above 0.'; }
    if (isOn('force_offer') && now.force_offer_id === null) { lines.force_offer = 'Choose an offer.'; }
    if (isOn('force_offer') && redirect) { lines.force_offer = ONLY_REDIRECT; }
    else if (redirect && (now.redirect_pct === null || (now.target_offer_id === null && now.redirect_url === null))) { lines.redirect_pct = BOTH; }
    if (unreadable('redirect_pct')) { lines.redirect_pct = unreadable('redirect_pct'); }
    if (!Object.keys(PLACE).slice(4).some(isOn)) { lines.actions = 'Switch on at least one action.'; }
    return lines;
  }
  /** The server's refusal by its field, in the window's own words. */
  function refusedLines(at, now) {
    var lines = {};
    if (at.rule_name) { lines.rule_name = 'Enter a rule name.'; }
    if (at.priority) { lines.priority = 'Priority is a whole number from 1 to 100.'; }
    if (at.traffic_share) { lines.conditions_json = 'Shares of traffic pass 100%.'; }
    if (at.conditions_json) { lines.conditions_json = conditionFieldsOf(now.conditions_json).indexOf('traffic_share') >= 0 ? 'Share of traffic is 0.01 to 100%.' : 'Check the conditions.'; }
    if (at.target_funnel_id) { lines.target_funnel = 'Choose a funnel of this board.'; }
    if (at.feed_name) { lines.feed_name = 'Enter a tag with letters or digits.'; }
    if (at.value_multiplier) { lines.value_multiplier = 'Enter a number above 0.'; }
    if (at.redirect_pct) { lines.redirect_pct = now.redirect_pct === null || (now.target_offer_id === null && now.redirect_url === null) ? BOTH : 'Redirect % is 0 to 100.'; }
    if (at.target_offer_id) { lines.redirect_target = 'Choose an offer with its own URL.'; }
    if (at.redirect_url) { lines.redirect_target = 'This URL is not an allowed address.'; }
    if (at.force_offer_id) {
      var only = offerById(now.force_offer_id);
      lines.force_offer = now.redirect_pct !== null || now.target_offer_id !== null || now.redirect_url !== null ? ONLY_REDIRECT :
        !only || (only.status !== undefined && only.status !== 'active') || now.target_funnel_id !== null ? 'Choose an active offer.' : 'With an answer condition, also choose a Target funnel.';
    }
    if (at.actions) { lines.actions = 'Switch on at least one action.'; }
    return lines;
  }
  function setBusy(on) { Array.prototype.forEach.call(qsa(modal, '[data-qr-save],[data-qr-cancel]'), function (button) { button.disabled = on; }); }
  /** Only what the person changed is sent. */
  function changes(mine, now) {
    var send = {};
    Object.keys(now).forEach(function (key) { if (JSON.stringify(now[key]) !== JSON.stringify(mine.base[key])) { send[key] = now[key]; } });
    return send;
  }
  /** With no sure answer the next press sends the very same request once more; what was typed since goes after it. */
  /** After a lost answer: does the stored rule hold more than this window sent? Then another window changed it since. */
  function touched(mine, send, body) {
    if (mine.isNew) {
      return body.status !== 'active' || Object.keys(send).some(function (key) {
        var is = key === 'target_funnel_id' && body[key] != null ? funnelPublicById(body[key]) : body[key];
        if (key === 'match_mode' && is === null) { is = 'all'; }
        return key !== 'conditions_json' && JSON.stringify(is == null ? null : is) !== JSON.stringify(send[key]);
      });
    }
    return Object.keys(mine.was).some(function (key) {
      if (key in send || key === 'etag' || key === 'updated_at' || (key === 'conditions_hash' && 'conditions_json' in send) || (key === 'redirect_url_allowlisted' && 'redirect_url' in send)) { return false; }
      return JSON.stringify(body[key]) !== JSON.stringify(mine.was[key]);
    });
  }
  function write(mine, now) {
    // Another window's change stands under this one: every further press is refused, though the server would take equal values.
    if (mine.elsewhere) { return Promise.resolve({ refused: true, status: 412, body: null }); }
    var again = mine.sent, send = again || (mine.isNew ? now : changes(mine, now));
    return (mine.isNew ? ask('POST', listUrl(), Object.assign({ public_id: mine.id }, send)) : ask('PATCH', ruleUrl(mine.id), send, mine.etag)).then(function (res) {
      mine.sent = res.saved || res.refused ? null : send;
      if (mine.sent) { return res; }
      if (again && res.saved && touched(mine, send, res.body)) {
        mine.elsewhere = true;
        return write(mine, now);
      }
      if (res.saved) {
        // A first no-op can reflect someone else's change. Keep the open draft's revision.
        if (again || !res.body.unchanged) { mine.etag = res.body.etag; }
        mine.was = res.body; mine.isNew = false; mine.base = Object.assign({}, mine.base, send);
        return Object.keys(changes(mine, now)).length ? write(mine, now) : res;
      }
      // The id is taken elsewhere: nothing was stored, the next try goes with a new one.
      if (mine.isNew && res.status === 409) { mine.id = newId(); }
      // The repeated request is refused for its values, so it stored nothing: what stands in the window now goes instead.
      return again && res.status === 400 && JSON.stringify(send) !== JSON.stringify(mine.isNew ? now : changes(mine, now)) ? write(mine, now) : res;
    });
  }
  function windowValues() {
    return JSON.stringify(Array.prototype.map.call(qsa(modal, 'input,textarea,select'), function (box) {
      return [box.value, box.checked, box.validity && box.validity.badInput];
    }));
  }
  function save() {
    if (!win || win.busy) { return; }
    clearLines();
    var now = typed(), mine = win;
    if (!/^[0-9]+$/.test(inWin('[data-qr-modal-priority]').value.trim()) || now.priority < 1 || now.priority > 100) {
      sayLines(refusedLines({ priority: true }, now));
      return;
    }
    if (sayLines(missing(now))) { return; }
    var submitted = windowValues();
    mine.busy = true; setBusy(true);
    write(mine, now).then(function (res) {
      mine.busy = false; rail();
      if (win !== mine && res.status === 412) {
        errs[mine.id] = { text: refusal(res) }; drawCards(); return;
      }
      if (win !== mine) { if (!res.saved) { railLine = res.refused ? NOT_SAVED : UNSURE; } reload(); return; } // the board or the window is another one by now
      setBusy(false);
      if (res.saved) {
        win.unsure = false; railLine = ''; delete errs[win.id];
        if (submitted === windowValues() && JSON.stringify(typed()) === JSON.stringify(now)) { win.back = win.id; closeWindow(); }
        else { win.base = now; txt(inWin('#lg-qr-modal-title'), 'Edit rule'); } // typed while it was saved
        reload();
        return;
      }
      if (!res.refused) { win.unsure = true; put('[data-qr-modal-error]', UNSURE); }
      else if (res.status === 412 || !sayLines(refusedLines(res.body && res.body.fields || {}, now))) { put('[data-qr-modal-error]', refusal(res)); }
      if (res.status === 404) { reload(); }
      var at = document.activeElement; if (!at || at === document.body) { inWin('[data-qr-save]').focus(); }
    });
  }
  function closeWindow() {
    if (win.busy) { return; }
    var unsure = win.unsure;
    if (unsure) { stale[win.id] = true; }
    focusOn = { pub: win.back, sel: '[data-qr-open]' };
    modal.hidden = true; win = null;
    focusCard();
    if (unsure) { reload(); }
  }

  // ---- events ----------------------------------------------------------------------
  function hit(ev, attr) { return ev.target.closest ? ev.target.closest('[' + attr + ']') : null; }
  document.addEventListener('click', function (ev) {
    if (!rail()) { return; }
    var open = openCard();
    if (open && !open.contains(ev.target) && !(ev.target.closest && ev.target.closest('dialog'))) { closeMenu(false); }
    if (!root.contains(ev.target)) { return; }
    if (modal.contains(ev.target)) { inWindow(ev); return; }
    focusOn = null;
    if (hit(ev, 'data-qr-new')) { openWindow(null); return; }
    var card = hit(ev, 'data-qr-card'), rule = card && findRule(card.getAttribute('data-rule-public-id'));
    if (!rule) { return; }
    var again = ev.detail > 1; // the second half of a double click
    if (hit(ev, 'data-qr-open')) { if (again) { ev.preventDefault(); } else if (open === card) { closeMenu(false); } else { openMenu(card, rule.public_id); } return; }
    if (hit(ev, 'data-qr-toggle')) { ev.preventDefault(); if (!again) { window.setTimeout(function () { closeMenu(true); toggleRule(rule); }, 0); } return; }
    if (again) { return; }
    if (hit(ev, 'data-qr-duplicate') || hit(ev, 'data-qr-delete')) { closeMenu(true); }
    if (hit(ev, 'data-qr-edit')) { editRule(rule.public_id); }
    else if (hit(ev, 'data-qr-duplicate')) { duplicateRule(rule.public_id); }
    else if (hit(ev, 'data-qr-delete')) { deleteRule(rule); }
  }, true);
  function inWindow(ev) {
    if (!win) { return; }
    var match = hit(ev, 'data-qr-match'), mode = hit(ev, 'data-qr-mode');
    if (hit(ev, 'data-qr-cancel')) { closeWindow(); }
    else if (hit(ev, 'data-qr-remove') && win && !win.busy && !win.isNew) { var rule = win.was; closeWindow(); deleteRule(rule); }
    else if (hit(ev, 'data-qr-save')) { save(); }
    else if (match) { setBar('[data-qr-matchmode]', 'data-qr-match', match.getAttribute('data-qr-match')); if (builder.setMatch) { builder.setMatch(matchNow()); } changed(); }
    else if (mode) { setMode(mode.getAttribute('data-qr-mode')); changed(); }
  }
  function changed() { clearLines(); live(); }
  function onChange(ev) {
    if (!win || !rail() || !win || !modal.contains(ev.target)) { return; }
    if (ev.target.hasAttribute('data-qr-action-toggle')) { setOn(hit(ev, 'data-qr-action').getAttribute('data-qr-action'), ev.target.checked); }
    changed();
  }
  document.addEventListener('input', onChange);
  document.addEventListener('change', onChange);
  // Leaving the tag shows it as it is saved.
  document.addEventListener('focusout', function (ev) {
    if (!win || !ev.target.hasAttribute || !ev.target.hasAttribute('data-qr-feed-name')) { return; }
    var tag = slugifyTag(ev.target.value); if (tag) { ev.target.value = tag; live(); }
  });
  // A stored action never hides in the fold.
  document.addEventListener('toggle', function (ev) {
    if (win && ev.target === inWin('[data-qr-more]')) { if (!ev.target.open && moreOn()) { ev.target.open = true; } }
  }, true);
  document.addEventListener('keydown', function (ev) {
    if (!rail()) { return; }
    var open = openCard();
    if (ev.key === 'Enter' && ev.target.matches && ev.target.matches('#lg-qr-rail input[role=switch]')) { ev.preventDefault(); ev.target.click(); return; }
    if (win) {
      if (ev.key === 'Escape') { ev.preventDefault(); closeWindow(); }
      if (ev.key === 'Tab') {
        var stops = Array.prototype.filter.call(qsa(modal, 'button,input,select,summary'), function (node) { return !node.disabled && node.getClientRects().length > 0; });
        var edge = ev.shiftKey ? stops[0] : stops[stops.length - 1];
        if (document.activeElement === edge || !modal.contains(document.activeElement)) { ev.preventDefault(); stops[ev.shiftKey ? stops.length - 1 : 0].focus(); }
      }
    } else if (ev.key === 'Escape' && open && !document.querySelector('dialog[open]')) { closeMenu(true); }
  });
  rail();
  // A board drawn again is taken over at once, not at the next press.
  new MutationObserver(function () { if (document.getElementById('lg-qr-rail') !== root) { rail(); } }).observe(document.body, { childList: true, subtree: true });
})();
`;
