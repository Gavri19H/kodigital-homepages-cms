import { productOfferHost } from "./product-offer-host";
// FULL-FN (conductor ruling C-27, approved catalogue 60-offers.js + 70-auction.js group "Offers and auction (their own
// CMS tabs)"): the lead offer, traffic split (with the funnel's eligibility and redirect rules), product offer and
// product-offer split screens live on their OWN CMS pages, not in the funnel Studio. By default each
// of those pages draws the new inspector over its own records, with the page's existing
// editor (the "legacy DOM") still on the page: the offers-legacy blocks move that editor's own forms into the panel, the
// offer screens' record owners read and write the page's own record (widgets/r6/p17.ts providers, ruling C-22), and
// this module adds what only a native page has:
//   - the "offer" owner (the old editors' own forms; on the traffic split page also the New split draft),
//   - the traffic split's six readouts, each from an existing admin route or from the page's own simulator result,
//   - the page's action buttons, pressing that editor's own buttons,
//   - one Save: the inspector's changes first (each sends only its changed keys), then, only when a moved block of
//     the page's own form was edited, that form's own save (its own checks and messages),
//   - after an inspector write, the page's own (now hidden) inputs for that key are set to the saved value, so a later
//     save of the page's own form never sends an older value back.
// The emergency fallback (?inspector=1) omits this host.
import { CHANGED_ELSEWHERE } from "../save-fetch";
import { escapeHtml } from "../../templates/layout";
import { PRICE_BOX, REFUSED_BOX } from "../box-limits";
import { builderCount } from "../builder-design";
import { inspectorClientScript } from "./engine";
import { renderScreenHost, screenHostScript } from "./screen-host";

// FIX-X4 (B3, C-27): the Offers list screen (scr-offers-list) is drawn on the offers list page itself.
export type NativePage = "lead-offer" | "traffic-split" | "product-offer" | "product-split" | "offers-list";

export const NATIVE_SCREEN_ENTRIES: Readonly<Record<NativePage, readonly string[]>> = {
  "lead-offer": ["scr-lead-offer"],
  // The funnel eligibility and redirect rules panel is on the split page's ?tab=rules, labelled Who goes where (ui-auctions.ts).
  "traffic-split": ["scr-traffic-split", "scr-funnel-offer-rules"],
  "product-offer": ["scr-product-offer"],
  "product-split": ["scr-product-offer-split"],
  "offers-list": ["scr-offers-list"],
};

// The element whose children (other than the host's own ancestors) are hidden once the blocks have moved.
const NATIVE_ROOTS: Readonly<Record<NativePage, string>> = {
  "lead-offer": "#lg-offer-editor",
  "traffic-split": "#lg-auction-editor",
  "product-offer": "#l8-offer",
  "product-split": "#l8-auction",
  // The host itself: nothing else of the list page is hidden (its tabs, pager and windows stay where they are).
  "offers-list": '[data-insp-native="offers-list"]',
};

// The page's own form whose single save covers the moved blocks inside it (null: every block saves itself).
const NATIVE_FORMS: Readonly<Record<NativePage, string | null>> = {
  "lead-offer": "#lg-editor-form",
  "traffic-split": "#lg-a-fieldmap",
  "product-offer": "#l8-offer",
  "product-split": null,
  "offers-list": null,
};

const NATIVE_STYLE = `<style>
.lg-insp-native{margin:0 0 16px;min-width:0;max-width:100%}
.lg-insp-native .lg-insp-host{min-width:0}
.lg-insp-native [data-insp-widget-slot]{min-width:0;max-width:100%;overflow-x:auto}
[data-insp-native-hidden]{display:none!important}
</style>`;

// Way back, name, unsaved dot, stored state and the menu; leadOfferHeadScript keeps them up to date.
function leadOfferHead(title: string, state: string): string {
  const name = escapeHtml(title);
  return `<div class="offer-head"><a class="builder-crumb lg-top-back" href="/admin/leadgen/offers" title="Offers" aria-label="Back to Offers">‹</a>`
    + `<b title="${name}">${name}</b><span class="studio-unsaved" role="status" title="Unsaved changes" hidden>Unsaved changes</span>`
    + `<span class="offer-state" data-state="${escapeHtml(state)}">${escapeHtml(state.charAt(0).toUpperCase() + state.slice(1))}</span>`
    + `<details class="builder-menu builder-context"><summary title="Offer actions">Offer ⋯</summary><div class="builder-pop"></div></details></div>`;
}

/** The inspector host drawn on the page. */
export function renderNativeHost(page: NativePage, title?: string, total: number | null = null, state = ""): string {
  const [list, href] = {
    "lead-offer": ["Offers", "offers"], "traffic-split": ["Auctions", "auction"],
    "product-offer": ["Product offers", "dyn/l8/offers"], "product-split": ["Auctions", "auction"],
    "offers-list": ["Offers", "offers"],
  }[page];
  const back = `<a class="builder-crumb" href="/admin/leadgen/${href}">‹<span> ${list}</span></a>`;
  const whole = title && page.endsWith("-split") ? ` title="${escapeHtml(title)}"` : "";
  const heading = title && page === "lead-offer" ? leadOfferHead(title, state) : title && page === "product-split" ? `${back}<b${whole}>${escapeHtml(title)}</b>` : title ? `<b${whole}>${escapeHtml(title)}</b>${back}` : `<h1>${list}</h1>${builderCount(total)}`;
  return `<section class="lg-insp-native" data-insp-native="${escapeHtml(page)}" aria-label="Settings">${NATIVE_STYLE}<style>
[data-insp-native] [data-insp-root] .studio-tabs,.lg-insp-native .studio-tabs[role=tablist]{display:flex;flex-wrap:nowrap!important;overflow-x:auto;gap:3px}
.lg-insp-native .studio-tabs [data-insp-tab-btn]{flex:none;white-space:nowrap}
[data-insp-native="traffic-split"] :is([data-chips-for],.btn-group,.lg-date-presets,[role=group]){display:flex;flex-wrap:wrap;gap:3px}
body:has([data-insp-native="traffic-split"]) .lg-bk-err{background:transparent;border:none;padding:0;color:#C0392B;font-size:14px}
body:has([data-insp-native="lead-offer"]) [data-region-rule]{display:flex;flex-wrap:wrap;gap:8px}
body:has([data-insp-native="lead-offer"]) [data-region-rule] select{flex:1 0 115px;min-width:0}
[data-insp-native="lead-offer"] .offer-head{gap:6px;min-width:0}
[data-insp-native="lead-offer"] :is(pre,code,textarea){font-family:inherit;overflow-wrap:anywhere;white-space:pre-wrap}
</style>`
    + renderScreenHost({ sectionPublicId: null, quoteId: null, live: false }, NATIVE_SCREEN_ENTRIES[page], { heading }) + `</section>`;
}

/** The scripts that follow the page's own scripts: the engine, this page's owners and actions, the host, then the rest. */
export function nativeHostScripts(page: NativePage): string {
  return "\n;\n" + inspectorClientScript() + "\n;\n" + nativeOwnersScript(page) + "\n;\n" + screenHostScript(false)
    + "\n;\n" + nativeAfterHostScript(page);
}

function nativeOwnersScript(page: NativePage): string {
  return String.raw`
(function () {
  var inspector = window.__LG_INSPECTOR__;
  var host = document.querySelector('[data-insp-native]');
  if (!inspector || !inspector.records || !host) return;
  var page = ${JSON.stringify(page)};
  var api = '/api/admin/leadgen';
  function request(url, method, body) {
    var init = { method: method || 'GET', credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    return fetch(url, init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        if (!res.ok) throw new Error(json && typeof json.error === 'string' ? json.error : 'The request failed (' + res.status + ').');
        return json;
      });
    });
  }
  function pathId(re) {
    var match = String(window.location && window.location.pathname || '').match(re);
    return match ? decodeURIComponent(match[1]) : null;
  }
  var ids = {
    offer: pathId(/\/admin\/leadgen\/offers\/([^/]+)\/edit/),
    auction: pathId(/\/admin\/leadgen\/auction\/([^/]+)\/edit/) || pathId(/\/admin\/leadgen\/dyn\/l8\/auctions\/([^/]+)/),
    productOffer: pathId(/\/admin\/leadgen\/dyn\/l8\/offers\/([^/]+)/),
    productSplit: pathId(/\/admin\/leadgen\/dyn\/l8\/auctions\/([^/]+)/) || pathId(/\/admin\/leadgen\/auction\/([^/]+)\/edit/)
  };
  // Read by the offer screens' providers (widgets/r6/p17.ts p17ViewIds): on its own page a screen edits this record.
  inspector.nativePage = { page: page, ids: ids };
  function field(id) { return document.querySelector('[data-insp-control="' + id + '"]'); }
  function status(id, text) {
    var el = field(id);
    if (!el) return;
    var line = el.querySelector('[data-native-status]');
    if (!line) {
      line = document.createElement('p');
      line.className = 'form-help';
      line.setAttribute('data-native-status', '');
      line.setAttribute('role', 'status');
      el.appendChild(line);
    }
    line.textContent = text;
  }
  function press(selector) {
    var el = document.querySelector(selector);
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }
  // A window of the page's own editor lives in the panel (moved by offers-legacy): show its tab and open its groups.
  function reveal(selector) {
    var el = document.querySelector(selector);
    if (!el) return;
    var section = el.closest('[data-insp-tab]');
    var view = el.closest('[data-insp-entry]');
    var button = section && view && view.querySelector('[data-insp-tab-btn="' + section.getAttribute('data-insp-tab') + '"]');
    if (button && section.hidden) button.click();
    for (var node = el.parentElement; node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
  }
  function caption(ctx) { return String(ctx && ctx.caption || '').replace(/\s+/g, ' ').trim(); }
  function go(url) { window.location.assign(url); }

  // "offer": the page's own forms, moved into the panel by offers-legacy; they save through their own buttons and
  // never through this record. On the traffic split page it is also the New split draft (List › New split), which
  // is created (POST /auctions, as the split list's New page does) when saved.
  var newSplitKeys = ['auction_name', 'quote_id'];
  function createSplit(record) {
    var name = String(record.auction_name || '').trim();
    var quote = parseInt(record.quote_id, 10);
    if (!name) return Promise.reject(new Error('New split: the name is required.'));
    if (!(quote > 0)) return Promise.reject(new Error('New split: pick the quote it belongs to.'));
    return request(api + '/auctions', 'POST', { auction_name: name, quote_id: quote })
      .then(function (created) {
        if (created && created.public_id) go('/admin/leadgen/auction/' + encodeURIComponent(created.public_id) + '/edit');
      });
  }
  inspector.records('offer', {
    label: page === 'traffic-split' ? 'New split' : 'This page',
    read: function () { return {}; },
    write: function (record, paths) {
      if (page !== 'traffic-split') return;
      if (paths.some(function (path) { return newSplitKeys.indexOf(String(path).split('.')[0]) !== -1; })) return createSplit(record);
    }
  });
  inspector.nativeCreateSplit = function () {
    var others = ['lead-offer', 'traffic-split', 'offer-banner', 'product-offer', 'section', 'part', 'theme', 'funnel-theme', 'frame', 'site'];
    return inspector.saveOwners({ except: others }).then(function (report) {
      var line = document.querySelector('[data-native-new-split-status]');
      if (line) {
        line.textContent = report.failed.length ? report.failed.map(function (f) { return f.message; }).join(' ')
          : report.saved.length ? 'Creating…' : 'Fill in the New split fields above first.';
        line.hidden = false;
      }
      return report;
    });
  };

  // After an inspector write the page's own (hidden) input for that key shows the saved value.
  function setInput(el, value) {
    if (!el) return;
    if (el.type === 'checkbox') el.checked = value === true || value === 1 || value === '1';
    else if (el.type === 'radio') el.checked = String(el.value) === String(value);
    else el.value = value === null || value === undefined ? '' : String(value);
  }
  function setNamed(scope, name, value) {
    if (!scope) return;
    Array.prototype.forEach.call(scope.querySelectorAll('[name="' + name + '"]'), function (el) {
      if (el.closest('[data-insp-native]') && !el.closest('[data-insp-widget-slot="offers-legacy"]')) return;
      setInput(el, value);
    });
  }
  // #11: who wins and the card counts moved to the share page, which saves through its own Save (auction-share-buttons).
  var splitInputs = { auction_name: 'lg-a-name', quote_id: 'lg-a-quote', render_mode: 'lg-a-render', click_behavior: 'lg-a-click',
    carrier_normalization_version: 'lg-a-norm-version', banner_design_id: 'lg-a-banner-design' };
  inspector.afterRecordWrite = function (owner, record, paths) {
    paths.forEach(function (path) {
      var parts = String(path).split('.');
      var key = parts[0];
      if (owner === 'lead-offer') setNamed(document.getElementById('lg-editor-form'), key, record[key]);
      else if (owner === 'traffic-split' && splitInputs[key]) {
        if (key === 'auction_name') {
          var heading = document.querySelector('[data-insp-native="traffic-split"] b[title]');
          if (heading) heading.textContent = heading.title = record[key];
        }
        setInput(document.getElementById(splitInputs[key]), record[key]);
        Array.prototype.forEach.call(document.querySelectorAll('[data-chips-for="' + splitInputs[key] + '"] [data-insp-option]'), function (b) { var on = b.getAttribute('data-insp-option') === String(record[key]); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.classList.toggle('btn-primary', on); b.classList.toggle('btn-secondary', !on); }); }
      else if (owner === 'offer-banner') {
        if (key === 'banner_config_json') {
          var config = record.banner_config_json || {};
          Array.prototype.forEach.call(document.querySelectorAll('[data-banner-config]'), function (el) {
            setInput(el, config[el.getAttribute('data-banner-config')]);
          });
        }
      } else if (owner === 'product-offer') {
        var form = document.getElementById('l8-offer');
        if (key === 'name') setNamed(form, 'offer_name', record.name);
        else if (key === 'provider' || key === 'mode') setNamed(form, key, record[key]);
        else if (key === 'payment_settings') {
          var payment = record.payment_settings || {};
          if (parts[1]) setNamed(form, parts[1], payment[parts[1]] || (parts[1] === 'identity' ? 'email' : parts[1] === 'plan_source' ? 'offer' : ''));
        }
      }
    });
  };

  // A select the catalogue draws without choices (the split's quote, its card design, New split's
  // quote) offers the same choices as the page's own select for that column.
  if (page === 'traffic-split') {
    var boot = document.getElementById('lg-inspector-bootstrap');
    var bindings = boot ? JSON.parse(boot.textContent).bindings : {};
    Array.prototype.forEach.call(host.querySelectorAll('select[data-insp-input]'), function (select) {
      var control = select.closest('[data-insp-control]');
      var binding = control && bindings[control.getAttribute('data-insp-control')];
      if (!binding || binding.kind !== 'scalar' || binding.valueMap || !splitInputs[binding.path]) return;
      var own = document.getElementById(splitInputs[binding.path]);
      if (!own || own.tagName !== 'SELECT') return;
      Array.prototype.forEach.call(own.options, function (option) {
        if (!option.value || Array.prototype.some.call(select.options, function (o) { return o.value === option.value; })) return;
        var copy = document.createElement('option');
        copy.value = option.value;
        copy.textContent = option.textContent;
        select.appendChild(copy);
      });
    });
    // #11: Fill from offer moved to the share page, whose own select lists the split's offers.
  }

  // One cached readout per describe: the provider returns what it has and re-registers itself when a load finishes.
  function cachedReadout(describe, load) {
    var state = { rows: null, loading: false };
    function provider() {
      if (!state.rows && !state.loading) {
        state.loading = true;
        Promise.resolve().then(load).then(function (rows) { state.rows = rows; }, function (error) {
          state.rows = [['Could not load', error && error.message || 'The request failed.']];
        }).then(function () { state.loading = false; inspector.readonly(describe, provider); });
      }
      return state.rows ? { rows: state.rows } : { rows: [['Loading…']] };
    }
    inspector.readonly(describe, provider);
  }

  if (page === 'traffic-split') {
    var splitLoad = null;
    function split() {
      if (!splitLoad) splitLoad = request(api + '/auctions/' + encodeURIComponent(ids.auction));
      return splitLoad;
    }
    var ops = { eq: 'is', neq: 'is not', in: 'is one of', not_in: 'is none of', gt: 'is more than', gte: 'is at least',
      lt: 'is less than', lte: 'is at most', contains: 'contains', between: 'is between' };
    // Who goes where › Answer values the buckets read: GET /dyn/l8/quotes/:quote_id/answer-buckets (L9b-08), the
    // comparisons of this split's buckets. A value is edited on its source question (lock.ts reads the same route).
    cachedReadout('answer-buckets', function () {
      return split().then(function (a) {
        if (!a.quote_id) return [['This split belongs to no quote, so no answer is read.']];
        return request(api + '/dyn/l8/quotes/' + encodeURIComponent(a.quote_id) + '/answer-buckets').then(function (body) {
          var rows = [];
          (body.fields || []).forEach(function (f) {
            (f.buckets || []).forEach(function (b) {
              if (b.auction_public_id !== a.public_id) return;
              rows.push([f.field, b.bucket_name + ' · ' + (ops[b.op] || b.op), '🔒 ' + (f.values || []).join(', ')]);
            });
          });
          return rows.length ? rows : [['No bucket of this split reads an answer.']];
        });
      });
    });
    // Used by › Funnel versions using this split: GET /auctions/:id/usage (variants_referencing).
    cachedReadout('variants_referencing', function () {
      return request(api + '/auctions/' + encodeURIComponent(ids.auction) + '/usage').then(function (body) {
        var kind = (body.usage && body.usage.kinds || []).filter(function (k) { return k.kind === 'variants_referencing'; })[0];
        var items = kind && kind.items || [];
        return items.length ? items.map(function (item) { return [item.name, item.link]; }) : [['No funnel version uses this split.']];
      });
    });
    // Reports: GET /auctions/:id/analytics (from, to and the 16 numbers, in the order the split's Analytics tab shows them).
    var analyticsLoad = null;
    function analytics() {
      if (!analyticsLoad) analyticsLoad = request(api + '/auctions/' + encodeURIComponent(ids.auction) + '/analytics')
        .then(function (body) { return body.analytics || {}; });
      return analyticsLoad;
    }
    function num(v) { return v === null || v === undefined ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
    function money(v) { return v === null || v === undefined ? '—' : '$' + Number(v).toFixed(2); }
    function pct(v) { return v === null || v === undefined ? '—' : (Number(v) * 100).toFixed(1).replace(/\.0$/, '') + '%'; }
    cachedReadout('auction-analytics', function () {
      return analytics().then(function (a) {
        return [[num(a.auctions), num(a.impressions), num(a.avg_imp_per_auction), money(a.avg_bid), money(a.avg_rpc),
          num(a.avg_clicks_per_auction), pct(a.fill_rate), pct(a.unfilled_rate), pct(a.timeout_rate), pct(a.below_floor_rate),
          pct(a.malformed_response_rate), pct(a.no_bid_rate), pct(a.carrier_ctr),
          a.average_latency === null || a.average_latency === undefined ? '—' : Math.round(a.average_latency) + ' ms',
          pct(a.provider_error_rate), money(a.revenue)]];
      });
    });
    var rangeText = null;
    function rangeProvider() {
      if (rangeText === null) {
        rangeText = '';
        analytics().then(function (a) {
          var days = Math.round((Date.parse(a.to) - Date.parse(a.from)) / 86400000) + 1;
          var today = new Date().toISOString().slice(0, 10);
          var named = { 1: 'Today', 3: 'Last 3 days', 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' };
          rangeText = a.to === today && named[days] ? named[days] : (a.from + ' – ' + a.to);
        }, function () { rangeText = 'Could not load the time range.'; }).then(function () { inspector.readonly('auction-analytics-range', rangeProvider); });
      }
      return rangeText;
    }
    inspector.readonly('auction-analytics-range', rangeProvider);
    // Try a visitor › Step by step and Each offer: the last run of the split's own simulator (POST /simulate), as its
    // result panel words it (renderSimulate, ui-auctions.ts): the summary, bucket and share, waterfall and per-offer rows.
    function simHost() { return document.getElementById('lg-sim-results'); }
    function traceRows() {
      var results = simHost();
      if (!results || results.hidden || !results.firstChild) return [['Press Try to run this visitor through the split.']];
      var rows = [];
      Array.prototype.forEach.call(results.children, function (child) {
        if (child.hasAttribute('data-sim-offer')) return;
        var spans = child.querySelectorAll(':scope > span');
        if (spans.length) Array.prototype.forEach.call(spans, function (span) { rows.push([span.textContent]); });
        else if (child.tagName === 'UL') Array.prototype.forEach.call(child.children, function (li) { rows.push([li.textContent]); });
        else if (String(child.textContent || '').trim()) rows.push([child.textContent.trim()]);
      });
      return rows;
    }
    // One row per offer card of the run (renderSimOffer): offer, placement, verdict, reason.
    function offerRows() {
      var results = simHost();
      if (!results || results.hidden || !results.firstChild) return [['Press Try to see each offer’s result.']];
      var cards = results.querySelectorAll('[data-sim-offer]');
      if (!cards.length) return [['No offers considered.']];
      function text(el) { return el ? String(el.textContent || '').trim() : ''; }
      return Array.prototype.map.call(cards, function (card) {
        var head = card.querySelector('.lg-sim-offer-head');
        var placement = text(head && head.querySelector('.form-help')).replace(/^placement /, '');
        var reason = text(card.querySelector('.lg-sim-reason:not([data-sim-send-only])')).replace(/^Reason: /, '');
        return [text(head && head.querySelector('strong')), placement || '—', text(card.querySelector('[data-sim-verdict]')), reason || '—'];
      });
    }
    inspector.readonly('auction-simulate-trace', function () { return { rows: traceRows() }; });
    inspector.readonly('offers_payload_explain', function () { return { rows: offerRows() }; });
    var results = simHost();
    if (results && typeof MutationObserver === 'function') {
      new MutationObserver(function () {
        inspector.readonly('auction-simulate-trace', function () { return { rows: traceRows() }; });
        inspector.readonly('offers_payload_explain', function () { return { rows: offerRows() }; });
      }).observe(results, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    }

    // The split's action rows press the split editor's own buttons (same checks, requests and messages).
    function builderButton(text) {
      var builder = document.getElementById('lg-a-rule-builder');
      if (!builder) return null;
      var found = Array.prototype.filter.call(builder.querySelectorAll('button'), function (b) {
        var label = String(b.textContent || '').replace(/\s+/g, ' ').trim();
        return text === 'Remove condition' ? b.getAttribute('aria-label') === 'Remove condition' : label === text;
      });
      return found.length ? found[found.length - 1] : null;
    }
    function splitStatus(ctx, next) {
      return window.__studio.messages.confirmStep({ title: next === 'archived' ? 'Archive this auction?' : 'Reactivate this auction?', body: '', confirm: next === 'archived' ? 'Archive' : 'Reactivate', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        return request(api + '/auctions/' + encodeURIComponent(ids.auction), 'PATCH', { status: next }).then(function () {
          status(ctx.controlId, next === 'archived' ? 'Archived.' : 'Reactivated.');
          window.location.reload();
        }, function (error) { status(ctx.controlId, error.message); });
      });
    }
    inspector.action('lg-a-offer-search-btn', function () { press('#lg-a-offer-search-btn'); });
    inspector.action('auction-offer-buttons', function (ctx) {
      var text = caption(ctx);
      if (text.indexOf('Traffic splits') !== -1) return go('/admin/leadgen/auction');
      if (text.indexOf('Product offers') === 0) return go('/admin/leadgen/dyn/l8/auctions/' + encodeURIComponent(ids.auction));
      return inspector.hostSave();
    });
    inspector.action('auction-bucket-buttons', function (ctx) {
      var form = document.getElementById('lg-bk-form');
      if (caption(ctx) === 'Cancel') { if (!press('#lg-bk-cancel')) status(ctx.controlId, 'Nothing is being edited, so there is nothing to cancel.'); return; }
      if (!form || form.hidden || !press('#lg-bk-save')) status(ctx.controlId, 'Open a bucket first (Buckets › Edit, or + Add bucket).');
    });
    inspector.action('auction-share-buttons', function (ctx) {
      if (!press('#lg-s-save')) status(ctx.controlId, 'Open a share first (Who goes where › Edit bucket › Open).');
    });
    inspector.action('auction-rule-buttons', function (ctx) {
      if (caption(ctx) === 'Cancel') { if (!press('#lg-a-rule-cancel:not([hidden])')) status(ctx.controlId, 'Nothing is being edited, so there is nothing to cancel.'); return; }
      press('#lg-a-rule-add');
    });
    inspector.action('auction-condition-buttons', function (ctx) {
      var button = builderButton(caption(ctx));
      if (button && !button.disabled) button.click();
      else status(ctx.controlId, 'Add a condition first.');
    });
    inspector.action('lg-a-simulate', function () { press('#lg-a-simulate'); });
    inspector.action('lg-a-save', function () { return inspector.hostSave(); });
    inspector.action('lg-a-banner-save', function () { return inspector.hostSave(); });
    inspector.action('auction-status-buttons', function (ctx) {
      var text = caption(ctx);
      if (text.indexOf('Delete') === 0) {
        if (!press('[data-native-auction-delete]')) status(ctx.controlId, 'Could not open the Delete window.');
        else reveal('#lg-auction-delete-modal');
        return;
      }
      return splitStatus(ctx, text === 'Reactivate' ? 'active' : 'archived');
    });
    inspector.action('auction-delete-buttons', function (ctx) {
      var text = caption(ctx);
      var modal = '#lg-auction-delete-modal:not([hidden]) ';
      var pressed = text === 'Cancel' ? press(modal + '[data-adel-cancel]')
        : text === 'Archive instead' ? press(modal + '[data-adel-archive]:not([hidden])')
        : press(modal + '[data-adel-submit]');
      if (!pressed) status(ctx.controlId, text === 'Delete' ? 'Open the Delete window with Delete… and type the name first.'
        : 'Open the Delete window with Delete… first.');
    });
  }

  if (page === 'lead-offer') {
    // Partner › Page buttons on the offer's own page: Save = this page's one Save (the inspector's changes, then the
    // offer form when one of its moved blocks was edited); the rest press the page's own buttons.
    inspector.action('p17-offer-page', function (ctx) {
      var text = caption(ctx);
      if (text === '← Offers') return go('/admin/leadgen/offers');
      if (text === 'Save') return inspector.hostSave();
      if (text === 'Archive') { if (!press('#lg-editor-archive')) status(ctx.controlId, 'This offer is already archived.'); return; }
      var kind = text.indexOf('Duplicate') === 0 ? 'duplicate' : 'delete';
      if (!press('[data-native-offer-' + kind + ']')) status(ctx.controlId, 'Could not open the ' + kind + ' window.');
      else reveal(kind === 'duplicate' ? '#lg-offer-duplicate-modal' : '#lg-offer-delete-modal');
    });
  }
}());`;
}

// The lead offer's Fixed value per click and Fixed price (bid): the panel holds and sends the amount readPrice() took, or
// Save stops at the first of the two boxes, from top to bottom of the page. The page's own hidden inputs hold the stored
// amounts (afterRecordWrite), so an amount nobody changed is never asked.
// Reading the reply in short words. The older editor draws the same panel and keeps its own. An offer that asks the
// partner for a price (the stored way) keeps its first sentence and what its empty boxes say.
const leadOfferReading = String.raw`
  (function () {
    var rows = document.getElementById('lg-parse-rows');
    if (!rows) return;
    var card = rows.parentElement;
    function word(node, text) { if (node) node.textContent = text; }
    word(document.querySelector('label[for="lg-parse-carriers-path"]'), 'Card list');
    word(card.querySelector(':scope>h4'), 'Reply fields');
    word(document.querySelector('#lg-parse-chips>.form-help'), 'Send a test first, then pick from its reply.');
    word(document.getElementById('lg-parse-save'), 'Save the reading');
    var asks = document.getElementById('lg-edit-mode-2');
    function explain() {
      var dynamic = asks && asks.checked;
      word(card.querySelector(':scope>.form-help'), dynamic
        ? 'Where each value stands in the reply. First match wins.'
        : 'Enter text or a reply field like {response:title}.');
      var where = document.getElementById('lg-parse-carriers-path');
      if (where) where.placeholder = 'Optional';
      Array.prototype.forEach.call(rows.querySelectorAll('[data-parse-input]'), function (box) {
        box.placeholder = dynamic ? 'Path in the reply' : 'Text or reply field';
      });
    }
    explain();
    document.addEventListener('change', function () { setTimeout(explain, 0); });
  }());
`;

// The fold Facebook click event in short words, on the screen and for reading aloud. The catalogue and the older editor
// keep theirs. The rows are drawn once, by the server: nothing sets these names again.
const leadOfferFacebook = String.raw`
  (function () {
    var tab = host.querySelector('[data-insp-tab="Partner"]');
    var title = tab && tab.querySelector('details>summary');
    if (!title) return;
    title.textContent = 'Facebook click event';
    var names = {
      'send-a-facebook-event-on-every-click-of-this-offer': 'Send on click',
      'facebook-dataset-pixel-id': 'Dataset ID',
      'fixed-value-per-click': 'Fixed value',
      'facebook-test-event-code': 'Test event code'
    };
    Object.keys(names).forEach(function (key) {
      var row = tab.querySelector('[data-insp-control="scr-lead-offer/partner/facebook-event-on-every-click/' + key + '"]');
      var label = row && row.querySelector('.form-label'), box = row && row.querySelector('[data-insp-input]');
      if (label) label.textContent = names[key];
      if (box) box.setAttribute('aria-label', names[key]);
    });
  }());
`;

// The open settings of the tab Partner in short words. The older editor draws the same blocks and keeps its own.
const leadOfferPartner = String.raw`
  (function () {
    var tab = host.querySelector('[data-insp-tab="Partner"]');
    if (!tab) return;
    function name(id, text) {
      var row = tab.querySelector('[data-insp-control="' + id + '"]');
      if (!row) return;
      row.querySelector('.form-label').textContent = text;
      var spoken = row.querySelector('[data-insp-input][aria-label],[role="group"][aria-label]');
      if (spoken) spoken.setAttribute('aria-label', text);
    }
    var at = 'scr-lead-offer/partner/';
    name(at + 'how-the-partner-reports-a-sale', 'Sale report');
    name(at + 'how-it-gets-a-price', 'Price');
    name(at + 'placements-the-partner-s-feed-ids', 'Placements');
    Array.prototype.forEach.call(tab.querySelectorAll('[data-placement-field="label"]'), function (box) { box.placeholder = 'Label'; });
    ['Fixed price', 'Fixed, sends lead', 'Asks partner'].forEach(function (text, index) {
      var way = document.getElementById('lg-edit-mode-' + index);
      if (!way) return;
      way.parentElement.title = way.parentElement.textContent.trim();
      way.nextSibling.textContent = text;
    });
  }());
`;

// The settings of the tab Card before its fold, in short words. The older editor and New lead offer keep their own.
const leadOfferCard = String.raw`
  (function () {
    var card = host.querySelector('[data-insp-tab="Card"]');
    if (!card) return;
    function word(selector, text) { var node = card.querySelector(selector); if (node) node.textContent = text; }
    var order = '[data-insp-control="scr-lead-offer/card/order-among-fixed-price-offers"]';
    word(order + ' .form-label', 'Fixed-price order');
    var box = card.querySelector(order + ' [data-insp-input]');
    if (box) box.setAttribute('aria-label', 'Fixed-price order');
    word('#lg-link-values-label', 'Link values');
    word('[aria-controls="lg-link-reply-values"]', 'From last reply ›');
    var logo = card.querySelector('#lg-edit-logo');
    if (logo) logo.placeholder = 'Pick a picture or paste a link';
  }());
`;

// The head follows the typed name, the stored state and what is unsaved. The page's own hidden inputs hold what is stored
// (afterRecordWrite). On a phone the tabs without room in the row are entries of the menu; "Who can get it" stays the key.
const leadOfferHeadScript = String.raw`
  (function () {
    var head = host.querySelector('.offer-head');
    if (!head) return;
    var title = head.querySelector('b'), dot = head.querySelector('.studio-unsaved'), state = head.querySelector('.offer-state');
    var name = host.querySelector('[data-insp-control="scr-lead-offer/partner/offer-name"] input');
    var storedName = document.getElementById('lg-edit-name'), storedState = document.getElementById('lg-edit-status');
    function paint() {
      title.textContent = title.title = name && name.value.trim() || storedName.value;
      var now = storedState.value;
      state.setAttribute('data-state', now);
      state.textContent = now.charAt(0).toUpperCase() + now.slice(1);
      dot.hidden = !inspector.canSave();
    var saved = host.querySelector('[data-insp-host-status]');
    if (!dot.hidden && saved && saved.textContent === 'Saved.') saved.textContent = '';
    }
    if (name) name.addEventListener('input', paint);
    inspector.on('changes', paint);

    var menu = head.querySelector('.builder-menu'), pop = menu.querySelector('.builder-pop');
    var tabs = document.createElement('div'), whole = document.createElement('p'), entries = [];
    tabs.className = 'offer-menu-tabs';
    tabs.appendChild(whole);
    ['Request', 'Who can get it', 'Used by', 'Reports', 'List'].forEach(function (key) {
      var tab = host.querySelector('[data-insp-tab-btn="' + key + '"]');
      if (!tab) return;
      if (key === 'Who can get it') tab.textContent = 'Who gets it';
      tab.setAttribute('data-tab-more', '');
      var entry = document.createElement('button');
      entry.type = 'button';
      entry.textContent = tab.textContent;
      entry.addEventListener('click', function () { menu.open = false; tab.click(); tab.focus(); });
      tabs.appendChild(entry);
      entries.push({ tab: tab, entry: entry });
    });
    pop.appendChild(tabs);
  head.addEventListener('focusout', function () {
    setTimeout(function () { if (!menu.contains(document.activeElement)) menu.open = false; }, 0);
  });
    // Under its button and inside the window.
    function place() {
      if (!menu.open) return;
      var at = menu.getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(at.left, document.documentElement.clientWidth - pop.offsetWidth - 8)) - at.left + 'px';
      pop.style.maxHeight = Math.max(80, window.innerHeight - at.bottom - 13) + 'px';
    }
    menu.addEventListener('toggle', function () {
      whole.textContent = title.textContent;
      entries.forEach(function (item) { item.entry.hidden = item.tab.hidden; });
      place();
    });
    window.addEventListener('resize', place);
  }());
`;

const leadOfferPrice = String.raw`${REFUSED_BOX}${PRICE_BOX}
  // The refusal that stands at Save. An earlier Save's answer comes later: it never writes over it.
  var refusalAtSave = '';
  if (hostStatus && typeof MutationObserver === 'function') {
    new MutationObserver(function () {
      if (!refusalAtSave || (hostStatus.textContent === refusalAtSave && !hostStatus.hidden)) return;
      hostStatus.setAttribute('role', 'alert');
      say(refusalAtSave);
    }).observe(hostStatus, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  }
  // While it stands, no green corner message of an earlier Save says the opposite.
  var pageToast = window.showToast;
  if (pageToast) window.showToast = function (message, type) {
    if (type !== 'success' || !refusalAtSave) return pageToast.apply(window, arguments);
  };
  // A refused box: the line under it and at Save, the mark, and the box in sight with the focus. "wrong" says whether
  // the text as it stands is one the page refuses by itself.
  function boxNote(box, field, view, noteId, wrong) {
    var line = null, server = false, refusedText = '';
    function clear() {
      if (!line) return;
      if (refusalAtSave === line.textContent) refusalAtSave = '';
      if (hostStatus && hostStatus.textContent === line.textContent) {
        hostStatus.textContent = '';
        hostStatus.hidden = true;
        hostStatus.removeAttribute('data-elsewhere');
      }
      line.remove();
      line = null;
      box.removeAttribute('aria-invalid');
      box.removeAttribute('aria-describedby');
    }
    function mark(message, fromServer) {
      clear();
      server = !!fromServer;
      refusedText = box.value;
      line = document.createElement('span');
      line.id = noteId;
      line.className = 'form-error';
      line.setAttribute('role', 'alert');
      line.textContent = message;
      // Under the box and its unit.
      var unit = box.nextElementSibling;
      (box.closest('.lg-logo-row') || (unit && unit.matches('.form-help') ? unit : box)).insertAdjacentElement('afterend', line);
      box.setAttribute('aria-invalid', 'true');
      box.setAttribute('aria-describedby', line.id);
    }
    function stop(message, fromServer) {
      mark(message, fromServer);
      refusalAtSave = message;
      var sends = window.lgPayloadBuilder;
      if (hostStatus) hostStatus.setAttribute('role', 'alert');
      if (fromServer && hostStatus && sends && sends.showElsewhere) sends.showElsewhere(hostStatus, message);
      else say(message);
      var section = box.closest('[data-insp-tab]');
      var button = section && section.hidden && view.querySelector('[data-insp-tab-btn="' + section.getAttribute('data-insp-tab') + '"]');
      if (button) button.click();
      for (var node = box.parentElement; node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
      box.focus({ preventScroll: true });
      field.scrollIntoView({ block: 'center' });
    }
    // The server's refusal stands until its box holds another text.
    function check() { if (line && !(server && box.value === refusedText) && !wrong()) clear(); }
    if (inspector.on) inspector.on('changes', check);
    return { clear: clear, mark: mark, stop: stop, check: check, shown: function () { return boxShown(view, box); } };
  }
  function leadPrice(control, storedId, noteId) {
    var priceBox = host.querySelector('[data-insp-control="' + control + '"] [data-insp-input][data-price-box]');
    var priceStored = document.getElementById(storedId);
    if (!priceBox || !priceStored) return null;
    var priceField = priceBox.closest('[data-insp-control]'), priceView = priceBox.closest('[data-insp-entry]');
    var priceTyped = false, priceSeen = '';
    function priceEdited() { return priceBox.value.trim() !== priceStored.value; }
    // What readPrice() says of the text as it stands, without touching the box someone is typing in.
    function priceWrong() {
      var says = '';
      if (priceEdited()) readPrice({ value: priceBox.value, hasAttribute: function (name) { return priceBox.hasAttribute(name); },
        getAttribute: function (name) { return priceBox.getAttribute(name); },
        setCustomValidity: function (text) { says = text; } });
      return !!says && boxShown(priceView, priceBox);
    }
    function tellPanel() { priceBox.dispatchEvent(new Event('input', { bubbles: true })); }
    function takePrice() {
      if (priceEdited()) readPrice(priceBox); else priceBox.setCustomValidity('');
      if (priceTyped && priceBox.value !== priceSeen) tellPanel();
      priceTyped = false;
    }
    var note = boxNote(priceBox, priceField, priceView, noteId, priceWrong);
    document.addEventListener('input', function (event) {
      if (event.target !== priceBox) return;
      priceTyped = true;
      priceSeen = priceBox.value;
      // A text with a comma is no change to the panel yet; Save opens all the same.
      window.setTimeout(function () { if (inspector.refreshChanges) inspector.refreshChanges(true); }, 0);
    }, true);
    // After PRICE_BOX's own listeners, which put the dot in.
    ['focusout', 'keydown'].forEach(function (type) {
      document.addEventListener(type, function (event) {
        if (event.target === priceBox && (type === 'focusout' || event.key === 'Enter')) takePrice();
      }, true);
    });
    return {
      take: takePrice,
      note: note,
      clear: note.clear,
      stop: note.stop,
      refused: function () { return priceEdited() ? refusedBox(priceField, {}) : null; },
      shown: note.shown,
      restore: function () { priceBox.value = priceStored.value; priceBox.setCustomValidity(''); tellPanel(); },
      // A refused price can be the stored number (1.300 over 1.3), no change to the panel: Save opens, to stop at the box.
      opensSave: function () {
        return priceWrong() || (priceEdited() && isNaN(Number(priceBox.value)) && boxShown(priceView, priceBox));
      }
    };
  }
  var clickValue = leadPrice('scr-lead-offer/partner/facebook-event-on-every-click/fixed-value-per-click', 'lg-edit-clickout-meta-value', 'lg-insp-click-value-refusal');
  var fixedBid = leadPrice('scr-lead-offer/card/fixed-price-bid', 'lg-edit-bid-value', 'lg-insp-price-refusal');
  var multiplier = leadPrice('scr-lead-offer/partner/facebook-event-on-every-click/value-multiplier', 'lg-edit-clickout-meta-multiplier', 'lg-insp-multiplier-refusal');
  var leadPrices = [multiplier, clickValue, fixedBid].filter(Boolean);
  var logoBox = host.querySelector('#lg-edit-logo'), logoNote = null;
  if (logoBox) {
    logoNote = boxNote(logoBox, logoBox.closest('[data-insp-control]') || logoBox, logoBox.closest('[data-insp-entry]'), 'lg-insp-logo-refusal',
      function () { return !/^(\/[^/].*|https:\/\/.+)?$/.test(logoBox.value.trim()); });
    ['input', 'change'].forEach(function (type) { logoBox.addEventListener(type, logoNote.check); });
  }
  // The boxes the server can refuse, in the order of the page, with the page's own words.
  var serverBoxes = [
    { key: 'clickout_meta_value', note: clickValue && clickValue.note, words: 'Fixed value: enter a price, or pick Lead.' },
    { key: 'static_bid_value', note: fixedBid && fixedBid.note, words: 'Fixed price (bid): enter a price like 1299.00.' },
    { key: 'static_logo_url', note: logoNote, words: 'Logo: pick a picture or paste an https:// link.' }
  ];
  // Shows the server's refusal at its boxes. Returns the first one's sentence, or '' when it is about none of them.
  inspector.boxRefused = function (fields) {
    var hit = serverBoxes.filter(function (item) { return fields[item.key] && item.note && item.note.shown(); });
    if (!hit.length) return '';
    hit.slice(1).forEach(function (item) { item.note.mark(item.words, true); });
    // A later press was refused meanwhile: its line at Save and the focus stay.
    if (refusalAtSave) hit[0].note.mark(hit[0].words, true); else hit[0].note.stop(hit[0].words, true);
    return hit[0].words;
  };
  // What this page has read of each setting, with the row's number: a setting saved alone sends it along, and the server
  // refuses when someone else stored that setting since. "unsure": what was sent without a sure answer.
  var offerRead = null, unsure = {};
  var addOffer = inspector.records;
  inspector.records = function (owner, provider) {
    var read = owner === 'lead-offer' && provider && provider.read;
    if (read) provider.read = function () {
      return read().then(function (record) {
        if (record && !offerRead) offerRead = JSON.parse(JSON.stringify(record));
        return record;
      });
    };
    return addOffer.apply(this, arguments);
  };
  // This page stored these settings, alone or with its form (ui-offers.ts).
  inspector.tookOffer = function (body, stored) {
    Object.keys(body).forEach(function (key) {
      delete unsure[key];
      if (offerRead && stored[key] !== undefined) offerRead[key] = stored[key];
    });
    if (!offerRead) return;
    if (stored.updated_at) offerRead.updated_at = stored.updated_at;
    // Another way to get the price ends "send the lead only" in the same write.
    if (stored.send_only_json === null && ('bid_source' in body || 'calls_provider_api' in body)) offerRead.send_only_json = null;
  };
  inspector.unsureOffer = function (body) {
    Object.keys(body).forEach(function (key) { (unsure[key] = unsure[key] || []).push(body[key]); });
  };
  // A setting that may be stored was set back since: the server may hold what this page no longer shows. The page form
  // brings what is shown (below, formUnsure). Not the Status when all that is open of it is an Archive without an answer:
  // only the operator makes the offer active again.
  var underway = []; // on their way now: no change of the panel, and not set back either
  inspector.setBack = function () {
    var form = document.getElementById('lg-editor-save'), archive = !!(form && form.lgArchiveOpen && form.lgArchiveOpen()) &&
      (unsure.status || []).every(function (value) { return value === 'archived'; });
    var open = Object.keys(unsure).filter(function (key) { return !(archive && key === 'status') && underway.indexOf(key) === -1; });
    if (!open.length) return false;
    var changed = [];
    inspector.collectOwners().forEach(function (item) {
      if (item.owner === 'lead-offer') changed = item.paths.map(function (path) { return path.split('.')[0]; });
    });
    return open.some(function (key) { return changed.indexOf(key) === -1; });
  };
  // The panel's own PATCH of the lead offer (as p17.ts sends it), here because a refusal names its boxes.
  var withPageForm = inspector.saveWithPageForm;
  inspector.saveWithPageForm = function (owner, body, paths) {
    var together = withPageForm(owner, body, paths);
    var id = window.location.pathname.match(/\/offers\/([^/]+)/);
    if (together || owner !== 'lead-offer' || !id) return together;
    var form = document.getElementById('lg-editor-save'), keys = Object.keys(body);
    // For the page's form, which goes on from what this stored (ui-offers.ts).
    function alone() {
      var sent = Object.assign({}, body, { read: {} });
      // Another way to get the price can end "send the lead only" in the same write.
      var written = 'bid_source' in body || 'calls_provider_api' in body ? keys.concat('send_only_json') : keys;
      written.forEach(function (key) { sent.read[key] = offerRead && offerRead[key] !== undefined ? offerRead[key] : null; });
      return sent;
    }
    function send(again) {
      var sent = alone(), lost = [];
      keys.forEach(function (key) {
        (unsure[key] || []).forEach(function (value) { var one = {}; one[key] = value; lost.push(one); });
      });
      return fetch('/api/admin/leadgen/offers/' + id[1], { method: 'PATCH', credentials: 'same-origin',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-Look-Version': '1' },
        body: JSON.stringify(offerRead ? Object.assign({}, body, { read: Object.assign({ updated_at: offerRead.updated_at }, sent.read), lost: lost }) : body)
      }).then(function (res) {
        return res.json().catch(function () { return null; }).then(function (json) {
          if (res.status >= 500 || (res.ok && !json)) throw new Error();
          return { ok: res.ok, status: res.status, json: json || {} };
        });
      }).catch(function () {
        inspector.unsureOffer(body);
        if (form && form.lgAlone) form.lgAlone(sent);
        throw new Error('Save not confirmed. Try again.');
      }).then(function (res) {
        // Other settings were stored since, or this page's own Save without an answer: once more, from what is stored now.
        if (res.status !== 412 || !res.json.moved || !offerRead || again > 3) return res;
        offerRead.updated_at = res.json.updated_at;
        Object.assign(offerRead, res.json.stored);
        return send(again + 1);
      });
    }
    underway = keys;
    return send(0).then(function (res) {
      underway = [];
      return Promise.resolve(res.json).then(function (json) {
        if (res.ok && form && form.lgTook) form.lgTook(json, alone());
        if (res.ok) { inspector.tookOffer(body, json); return json; }
        if (res.status === 412) throw new Error(${JSON.stringify(CHANGED_ELSEWHERE)});
        var fields = json && json.fields || {};
        throw new Error(inspector.boxRefused(fields) || Object.keys(fields).map(function (key) { return fields[key]; }).join(' ') ||
          (json && typeof json.error === 'string' ? json.error : 'The request failed (' + res.status + ').'));
      });
    }, function (error) { underway = []; throw error; });
  };
  if (leadPrices.length) {
    var canSavePrice = inspector.canSave;
    inspector.canSave = function () {
      return canSavePrice() || leadPrices.some(function (price) { return price.opensSave(); });
    };
    var savePrice = inspector.hostSave;
    inspector.hostSave = function () {
      leadPrices.forEach(function (price) { price.take(); });
      leadPrices.forEach(function (price) { price.clear(); });
      if (logoNote) logoNote.clear();
      for (var i = 0; i < leadPrices.length; i++) {
        var stopped = leadPrices[i].refused();
        if (!stopped || !leadPrices[i].shown()) continue;
        leadPrices[i].stop(stopped.message);
        return Promise.resolve({ saved: [], failed: [{ owner: 'lead-offer', message: stopped.message }] });
      }
      // Refused in a box that is no longer there: the stored price stays.
      leadPrices.forEach(function (price) { if (price.refused()) price.restore(); });
      return savePrice();
    };
  }
`;

function nativeAfterHostScript(page: NativePage): string {
  return String.raw`
(function () {
  var inspector = window.__LG_INSPECTOR__;
  var host = document.querySelector('[data-insp-native]');
  if (!inspector || !host || !inspector.hostSave) return;
  var formSelector = ${JSON.stringify(NATIVE_FORMS[page])};
  if (host.getAttribute('data-insp-native') === 'traffic-split') {
    var splitHelp = document.querySelector('[data-bk-split-help]');
    if (splitHelp) splitHelp.textContent = 'Use one share per offer.';
    var conditions = document.getElementById('lg-bk-conditions');
    if (conditions && conditions.parentElement) {
      var hint = conditions.parentElement.querySelector('.form-help');
      if (hint) hint.textContent = 'Leave empty to include everyone.';
    }
    var lockRows = function () {
      Array.prototype.forEach.call(host.querySelectorAll('td'), function (cell) {
        if (cell.textContent.indexOf('🔒 ') !== 0) return;
        cell.textContent = cell.textContent.slice(3);
        cell.insertAdjacentHTML('afterbegin', '<svg role="img" aria-label="Locked" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="#6B7486" stroke-width="1.5" style="margin-right:6px;vertical-align:middle"><rect x="3" y="7" width="10" height="8" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>');
      });
    };
    new MutationObserver(lockRows).observe(host, { subtree:true, childList:true });
    lockRows();
  }
  var rootSelector = ${JSON.stringify(NATIVE_ROOTS[page])};
  if (formSelector === '#lg-editor-form') {
    var add = document.getElementById('lg-placement-add');
    var placements = document.getElementById('lg-placements-rows');
    if (placements && add) placements.after(add);
    function shorten(selector, words) {
      var el = document.querySelector(selector);
      if (el) el.textContent = words;
    }
    shorten('label[for="lg-token-value"]', 'Token');
    shorten('label[for="lg-token-placement"]', 'Token location');
    shorten('label[for="lg-token-param"]', 'Name');
    shorten('#lg-token-value ~ .form-help', 'Leave blank to keep a saved token.');
    shorten('.card:has(> #lg-headers-rows) > .form-help', '');
    ['lg-headers-rows','lg-token-placement'].forEach(function (id) {
      var el = document.getElementById(id);
      var card = el && el.closest('.card');
      var heading = card && card.querySelector('.card-header');
      if (heading && card.closest('details')) heading.hidden = true;
    });
  }
  var legacyDirty = false;
  var root = document.querySelector(rootSelector);
  var participation = root && root.participation;
  function offersChanged() { return !!participation && participation.changed(); }
  if (participation) {
    // The page header is the single Save for these three records. Keep the
    // remaining navigation, search and independent rule/bucket actions.
    var offersButton = host.querySelector('[data-insp-action="auction-offer-buttons"]');
    if (offersButton) offersButton.remove();
    ['lg-a-save', 'lg-a-banner-save'].forEach(function (key) {
      var button = host.querySelector('[data-insp-action="' + key + '"]');
      if (button) button.closest('[data-insp-control]').hidden = true;
    });
    var list = document.getElementById('lg-a-participating-list');
    function refreshOffers() { if (inspector.refreshChanges) inspector.refreshChanges(true); }
    if (list) {
      list.addEventListener('input', refreshOffers);
      list.addEventListener('change', refreshOffers);
      if (typeof MutationObserver === 'function') new MutationObserver(refreshOffers).observe(list, { childList:true });
    }
  }
  // The moved blocks of the page's own form, as their fields now stand (every input, select and text box in them, and
  // how many there are, so an added or removed row counts). It differs from the opening state only after a real edit:
  // opening a picker or a window, or undoing an edit, leaves Save off.
  // On a page with one form save, only the blocks that came out of that form count (offers-legacy marks their slot);
  // the split's card look counts its field map block.
  function legacyFields() {
    var form = formSelector && document.querySelector(formSelector);
    if (!form) return [];
    var fields = [];
    var scope = form.tagName === 'FORM' ? '[data-offers-legacy-form="' + form.id + '"] ' : '';
    Array.prototype.forEach.call(form.querySelectorAll(scope ? scope + 'input, ' + scope + 'select, ' + scope + 'textarea' : 'input, select, textarea'), function (el) {
      var slot = el.closest('[data-insp-widget-slot="offers-legacy"]');
      if (!slot || el.type === 'file' || el.closest('dialog, [role="dialog"]')) return;
      // FULL-U1 (sweep SB-1): a moved picker that is a column of an inspector record (Day ends at → the lead offer
      // row) saves with that record, never as an edit of the page's own form.
      if (slot.hasAttribute('data-offers-legacy-record')) return;
      // Versioned inputs have their own comparison, including fields rebuilt on selection.
      if (form.id === 'lg-editor-form' && el.closest('[data-pb-shell],[data-pb-field],[data-parse-input],#lg-parse-carriers-path')) return;
      if (form.id === 'l8-offer' && el.matches('[name=plan_source],[name=identity],[name=app_api_base],[data-l8-id-picker],[data-l8-keys] *')) return;
      var name = el.name || el.id || '';
      if (form.id === 'l8-offer' && (name === 'product_name' || name === 'list_name')) {
        // A replacement with identical text is still a new row. Keep its original key across savedKeys.
        if (!el.offerRowKey) el.offerRowKey = el.closest('[data-row-key]').getAttribute('data-row-key');
        name += ':' + el.offerRowKey;
      }
      fields.push({ el: el, text: name + '=' + (el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value) });
    });
    return fields;
  }
  function legacyState() {
    var values = legacyFields().map(function (field) { return field.text; });
    return values.length + '|' + values.join('\u0001');
  }
  // The lead offer's "What it sends" has its own store, and the older form's Save sends it too.
  // After a half Save the reading of the reply counts too: it may be all that is still unsaved.
  var halfSaved = false;
  function treeChanged() {
    var sends = window.lgPayloadBuilder;
    return !!sends && (sends.unsaved ? sends.unsaved() : sends.dirty());
  }
  // The older form still has to be sent: it went out without an answer (ui-offers.ts), or a setting was set back after one.
  function formUnsure() {
    var button = legacySave();
    return !!(button && button.lgUnsure && button.lgUnsure()) || !!(inspector.setBack && inspector.setBack());
  }
  var legacyOpened = null, legacyOpenedFields = [];
  function legacyCheck() {
    if (legacyOpened === null) return;
    var dirty = legacyState() !== legacyOpened || treeChanged() || formUnsure();
    if (dirty === legacyDirty && !dirty) return;
    legacyDirty = dirty;
    if (inspector.refreshChanges) inspector.refreshChanges(true);
  }
  // Z2: the pane's "Changes waiting to save" counts the page form's own edits too, so its count and its
  // "Save is off" line match the Save button (which these edits turn on).
  function legacyChanges() {
    if (!legacyDirty) return [];
    var now = legacyFields(), names = [];
    function name(el) {
      var label = el.labels && el.labels[0];
      var row = el.closest('[data-insp-control]');
      var text = label ? label.textContent : row && row.querySelector('label, .lg-insp-label') ? row.querySelector('label, .lg-insp-label').textContent : el.name || el.id;
      return String(text || '').replace(/\s+/g, ' ').trim();
    }
    if (now.length !== legacyOpenedFields.length) return ['A page setting'];
    now.forEach(function (field, index) {
      if (field.text === legacyOpenedFields[index]) return;
      var label = name(field.el) || 'A page setting';
      if (names.indexOf(label) === -1) names.push(label);
    });
    if (treeChanged()) names.push('What it sends');
    return names.length ? names : ['A page setting'];
  }
  var summary = document.querySelector('[data-insp-changes]');
  function paintSummary(list) {
    if (!summary) return;
    Array.prototype.forEach.call(summary.querySelectorAll('[data-insp-legacy-change]'), function (row) { row.remove(); });
    var extra = legacyChanges();
    if (offersChanged()) extra.push('Offers in this split');
    var last = summary.lastElementChild;
    extra.forEach(function (label) {
      var row = document.createElement('li');
      row.setAttribute('data-insp-legacy-change', '');
      row.appendChild(document.createTextNode(label + ' '));
      var value = document.createElement('span');
      value.textContent = 'changed';
      row.appendChild(value);
      summary.insertBefore(row, last);
    });
    var count = (list ? list.length : 0) + extra.length;
    var label = document.querySelector('[data-insp-save-label]');
    var none = document.querySelector('[data-insp-no-changes]');
    if (label) label.textContent = 'Save ' + count + (count === 1 ? ' change' : ' changes');
    if (none) none.hidden = count > 0;
  }
  if (inspector.on) inspector.on('changes', paintSummary);
  // The blocks move on open; take the opening state once the page's own scripts have drawn them.
  window.setTimeout(function () {
    if (window.lgPayloadBuilder) window.lgPayloadBuilder.onStored = legacyCheck;
    legacyOpened = legacyState();
    legacyOpenedFields = legacyFields().map(function (field) { return field.text; });
  }, 0);
  ['input', 'change', 'click'].forEach(function (type) {
    document.addEventListener(type, function () { window.setTimeout(legacyCheck, 0); }, true);
  });
  var canSave = inspector.canSave;
  // A setting typed back after a lost answer counts in the same turn, as every typed change of the panel does.
  inspector.canSave = function () { return offersChanged() || legacyDirty || formUnsure() || (canSave ? canSave() : false); };
  // Typing is compared one turn later, so it is compared here first.
  if (formSelector === '#lg-editor-form') window.addEventListener('beforeunload', function (event) {
    legacyCheck();
    if (inspector.canSave()) { event.preventDefault(); event.returnValue = ''; }
  });
  function legacySave() {
    if (formSelector === '#lg-editor-form') return document.getElementById('lg-editor-save');
    if (formSelector === '#lg-a-fieldmap') return document.getElementById('lg-a-banner-save');
    var form = document.getElementById('l8-offer');
    return form && form.querySelector('button[type="submit"]');
  }
  // Sends the older form; only the server's yes makes what was sent the saved state, also when What it sends is
  // refused after it (lgStored). Null: nothing to send.
  function sendForm(also) {
    var button = legacyDirty ? legacySave() : null;
    if (!button || button.disabled || !button.lgSave) return null;
    var state = legacyState(), fields = legacyFields().map(function (field) { return field.text; });
    button.lgStored = false;
    return button.lgSave(also).then(function (refusal) {
      if (!refusal || button.lgStored) {
        halfSaved = !!refusal;
        legacyOpened = state;
        legacyOpenedFields = fields;
        legacyDirty = legacyState() !== state || treeChanged();
        if (inspector.refreshChanges) inspector.refreshChanges(true);
      }
      if (refusal) throw new Error(refusal);
    });
  }
  // The lead offer's row is written by the panel and by the older form. Edited in both, it is one request: the form
  // collects while its own inputs hold the panel's edits, and gets them back at once, so a refusal leaves no trace.
  // What it sends can be refused after the row is stored: then the inputs and the panel take what was sent as stored.
${page === "traffic-split" ? `  // The panel's fields show the values the tags of this window were made of, not a newer reading.
  var addRecords = inspector.records;
  inspector.records = function (owner, provider) {
    var shown = root && root.shownRecords && root.shownRecords[owner];
    var read = provider && provider.read;
    if (shown && read) provider.read = function () {
      return read().then(function (record) { return record && Object.assign({}, record, JSON.parse(JSON.stringify(shown))); });
    };
    return addRecords.apply(this, arguments);
  };
` : ""}  inspector.saveWithPageForm = function (owner, body, paths) {
${page === "traffic-split" ? `    // An auction in two windows: with the tag of what this window showed (auction-tags.ts).
    if (root && root.sendTagged && (owner === 'traffic-split' || owner === 'offer-banner')) {
      var settings = owner === 'traffic-split';
      return root.sendTagged(settings ? 'settings' : 'banner', root.auctionApi + (settings ? '' : '/banner'), {
        method: settings ? 'PATCH' : 'PUT', headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (json) {
          var reasons = !res.ok && json && json.fields ? Object.keys(json.fields).map(function (key) { return json.fields[key]; }).join(' ') : '';
          if (!res.ok) throw new Error(reasons || (json && typeof json.error === 'string' ? json.error : 'The request failed (' + res.status + ').'));
          return json;
        });
      });
    }
` : ""}    var form = owner === 'lead-offer' && legacyDirty && document.querySelector(formSelector);
    if (!form) return null;
    var button = legacySave();
    var before = Array.prototype.map.call(form.querySelectorAll('input, select, textarea'), function (el) {
      return { el: el, value: el.value, checked: el.checked };
    });
    inspector.afterRecordWrite(owner, body, Object.keys(body));
    var sent = sendForm(body);
    before.forEach(function (was) {
      if (was.el.type === 'file') return;
      if (was.el.value !== was.value) was.el.value = was.value;
      if (was.el.checked !== was.checked) was.el.checked = was.checked;
    });
    return sent && sent.catch(function (error) {
      if (button.lgStored) {
        inspector.afterRecordWrite(owner, body, paths);
        error.stored = { record: body, paths: paths };
      }
      throw error;
    });
  };
  function say(text) {
    if (!hostStatus) return;
    hostStatus.textContent = text;
    hostStatus.hidden = false;
  }
  var hostSave = inspector.hostSave;
  inspector.hostSave = function () {
    var sends = window.lgPayloadBuilder;
    if (sends && sends.clearElsewhere) sends.clearElsewhere();
    legacyCheck(); // typing is compared one turn later: a press right after it sends the form too
    return hostSave().then(function (report) {
      var sent = report.failed.length ? null : sendForm();
      if (!sent) return report;
      return sent.then(function () {
        report.saved.push('page-form');
        say('Saved.');
      }, function (error) {
        report.failed.push({ owner: 'page-form', message: error.message });
        if (hostStatus && formSelector === '#lg-editor-form') hostStatus.setAttribute('role', 'alert');
        say('Could not save: ' + error.message);
      }).then(function () { return report; });
    }).then(function (report) {
      if (report.failed.length || !offersChanged()) return report;
      return participation.save().then(function (message) {
        report.saved.push('participating-offers');
        if (hostStatus) hostStatus.textContent = message || 'Saved.';
      }, function (error) {
        report.failed.push({ owner:'participating-offers', message:error.message });
        if (hostStatus) hostStatus.textContent = 'Could not save offers: ' + error.message;
      }).then(function () {
        if (hostStatus) hostStatus.hidden = false;
        if (inspector.refreshChanges) inspector.refreshChanges(true);
        return report;
      });
    }).then(function (report) {
      legacyCheck(); // set back while this Save ran, and its answer lost: nothing else asks again
      // What it sends was changed in another window or is not confirmed: that sentence alone, in place of any other.
      var own = hostStatus && sends && sends.ownLines && report.failed.filter(function (failure) { return sends.ownLines.indexOf(failure.message) !== -1; })[0];
      if (own) sends.showElsewhere(hostStatus, own.message);
      return report;
    })${page === "traffic-split" ? `.then(function (report) {
      // Another window's change is said once, in its own words.
      var changed = ${JSON.stringify(CHANGED_ELSEWHERE)};
      if (hostStatus && report.failed.some(function (failure) { return failure.message === changed; })) {
        var rest = hostStatus.textContent.split('Could not save offers: ' + changed).join('').split('Could not save: ' + changed).join('');
        say((rest.trim() + ' ' + changed).trim());
        hostStatus.setAttribute('role', 'alert');
      }
      return report;
    })` : ""};
  };
  // A window of the page's own editor (moved into the panel) opened from any tab, e.g. a list row's Delete: show the
  // tab and the groups that hold it, so it is never opened out of sight.
  if (typeof MutationObserver === 'function') {
    Array.prototype.forEach.call(host.querySelectorAll('[role="dialog"]'), function (dialog) {
      new MutationObserver(function () {
        if (dialog.hidden || dialog.style.display === 'none' || dialog.getAttribute('aria-hidden') === 'true') return;
        var section = dialog.closest('[data-insp-tab]');
        var view = dialog.closest('[data-insp-entry]');
        var button = section && view && view.querySelector('[data-insp-tab-btn="' + section.getAttribute('data-insp-tab') + '"]');
        if (button && section.hidden) button.click();
        for (var node = dialog.parentElement; node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
      }).observe(dialog, { attributes: true, attributeFilter: ['hidden', 'style', 'class', 'aria-hidden'] });
    });
  }
  // The product offer form's own save reports in its status line, which sits in the hidden part of the page.
  var ownStatus = document.getElementById('l8-offer-status');
  var hostStatus = document.querySelector('[data-insp-host-status]');
  ${page === "product-offer" ? productOfferHost : ""}${page === "lead-offer" ? leadOfferPrice + leadOfferPartner + leadOfferReading + leadOfferFacebook + leadOfferCard + leadOfferHeadScript : ""}
  if (ownStatus && hostStatus && typeof MutationObserver === 'function') {
    new MutationObserver(function () {
      // Only Duplicate and Archive still publish through the hidden status.
      if (formSelector === '#l8-offer' && pending) return;
      var text = String(ownStatus.textContent || '').trim();
      if (!text) return;
      hostStatus.textContent = text;
      hostStatus.hidden = false;
    }).observe(ownStatus, { childList: true, characterData: true, subtree: true });
  }
  // Keep the mounted controls and their listeners together in the list toolbar.
  if (${JSON.stringify(page)} === 'offers-list') {
    var create = host.querySelector('.lg-offer-create');
    var title = host.querySelector('.builder-head');
    if (create && title) {
      var field = create.closest('[data-insp-control]');
      var add = document.createElement('details');
      add.className = 'builder-menu builder-create';
      var addLabel = document.createElement('summary');
      addLabel.textContent = '+ New offer';
      var choices = document.createElement('div');
      choices.className = 'builder-pop';
      choices.appendChild(create);
      add.appendChild(addLabel);
      add.appendChild(choices);
      title.appendChild(add);
      if (field) field.hidden = true;
    }
    var bar = document.querySelector('.lg-offers-toolbar');
    var extras = document.querySelector('[data-offer-filters]');
    var table = host.querySelector('[data-builder-rows]');
    var search = host.querySelector('form.toolbar-search');
    var show = host.querySelector('[aria-label="Show"]');
    if (bar && extras && table && search && show) {
      bar.className = 'builder-filters';
      bar.appendChild(search.closest('[data-insp-control]'));
      bar.appendChild(show.closest('[data-insp-control]'));
      bar.appendChild(bar.querySelector('[data-filter=show]'));
      bar.appendChild(extras.querySelector('.lg-offer-filters'));
      bar.appendChild(extras.querySelector('[data-lg-dw]'));
      var columns = table.closest('[data-insp-control]');
      columns.parentNode.insertBefore(bar, columns);
      extras.hidden = true;
      var oldCard = document.querySelector('#lg-offers-root > .card');
      if (oldCard) oldCard.hidden = true;
    }
  }
  // Retain the existing action owners and expose their commands in the context menu.
  var menu = host.querySelector('.builder-head .builder-context');
  var pageActions = host.querySelector('[data-insp-control="scr-lead-offer/partner/page-buttons"]');
  if (menu && pageActions) {
    var pop = menu.querySelector('.builder-pop');
    var actions = Array.prototype.slice.call(pageActions.querySelectorAll('[data-insp-action]'));
    ['Duplicate…', 'Delete…', 'Archive'].forEach(function (text) {
      var button = actions.filter(function (action) { return action.textContent === text; })[0];
      if (!button) return;
      var item = document.createElement('button');
      item.type = 'button';
      if (text === 'Delete…') item.className = 'danger';
      item.textContent = button.textContent;
      item.addEventListener('click', function () { menu.open = false; button.click(); });
      pop.appendChild(item);
    });
    pageActions.hidden = true;
  }
  // Answer mapping opens the real offer Test controls, with the same
  // visibility check as the editor's own navigation.
  if (pageActions && window.location && new URLSearchParams(window.location.search).get('tab') === 'test') {
    var test = host.querySelector('[data-insp-tab-btn="Test"]') || document.querySelector('[data-lg-tab-btn="test"]');
    if (test && !test.hidden) test.click();
    else if (hostStatus) { hostStatus.textContent = 'No provider test panel'; hostStatus.hidden = false; }
  }
  // Enter in a field never submits the page's own form as a page load.
  var form = formSelector && document.querySelector(formSelector);
  if (form && form.tagName === 'FORM' && form.id === 'lg-editor-form') form.addEventListener('submit', function (event) { event.preventDefault(); });
  // Only the inspector shows: every other part of the page's editor is hidden (its blocks are in the panel now);
  // messages and windows stay where the page's own scripts show them.
  function keep(el) {
    return typeof el.matches !== 'function' || el.matches('script, style, template, dialog, [role="dialog"], [role="alert"], [role="status"], .alert, .modal, [data-native-keep]');
  }
  if (root && typeof root.contains === 'function' && root.contains(host)) {
    for (var node = host; node && node !== root && node.parentElement; node = node.parentElement) {
      Array.prototype.forEach.call(node.parentElement.children, function (sibling) {
        if (sibling !== node && !keep(sibling)) sibling.setAttribute('data-insp-native-hidden', '');
      });
    }
  }
}());`;
}
