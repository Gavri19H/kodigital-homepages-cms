import { embedFn } from "../embed-fn";
import { installPlayOffers } from "./play";

// The edit canvas runs no page scripts, so the server's drawing lacks everything the visitor's Checkout script adds: the part's own
// looks, its order summary lines and the hidden Continue. As for the charts (r6-p10/canvas.ts), the page's own packs run in a hidden
// helper frame, here on the page's own markup. The canvas gets a copy without handlers. No screen is entered: no payment form, no event.
export const paintCheckoutCanvas = `window.__LG_INSPECTOR__.paintCheckouts = (function () {
  var packs = ['l1', 'l1-calc', 'l6-text', 'l9', 'l9-payment', 'l9-layout', 'l9-onetap'], helper;
  var last = {}, sheetCss = '', rootMarks = {};
  // The payment company draws its form itself; the canvas shows a still picture of one and asks the company nothing.
  var field = function (name) { return '<span class="lg-input" style="display:block;box-sizing:border-box;flex:1 1 8em;opacity:.7">' + name + '</span>'; };
  // The space above it is the page's payment form's own (l10/client/ui.ts).
  var form = '<div data-l9-still-form aria-hidden="true" style="display:flex;flex-wrap:wrap;gap:var(--lg-space-sm);padding-block-start:var(--lg-space-md)"><span style="flex:1 0 100%">' +
    field('Card number') + '</span>' + field('MM / YY') + field('CVC') + '<span class="lg-btn" style="flex:1 0 100%;box-sizing:border-box;text-align:center">Pay</span></div>';
  var hosts = '[data-lg-dyn="Checkout"]', all = Array.prototype.forEach;
  // A repaint of the canvas brings the server's first drawing back: the last copy stands in its place until the new one is there.
  paint.keep = function (doc, region) {
    all.call(region.querySelectorAll(hosts), function (host) {
      var copy = last[host.dataset.lgDynId];
      if (!copy || !host.querySelector('[data-l9-priced]')) return;
      put(host, copy);
      sheets(doc);
    });
  };
  paint.restore = restore;
  return paint;
  function unmark(host) {
    all.call(Array.prototype.slice.call(host.attributes), function (a) { if (/^data-l9-/.test(a.name)) host.removeAttribute(a.name); });
  }
  // The server's drawing again, without the marks and colours of the copy that stood in its place.
  function back(host) {
    if (!host.l9Server) return;
    unmark(host);
    host.style.cssText = host.l9Style;
    host.innerHTML = host.l9Server;
    host.l9Server = null;
  }
  function restore(region) {
    all.call(region.querySelectorAll(hosts), back);
    last = {};
  }
  function paint(doc, region, preview, current) {
    if (helper) helper.remove();
    helper = null;
    var offers = preview.studio_offers;
    if (!offers || !Object.keys(offers).length) return restore(region);
    var page = new DOMParser().parseFromString(preview.events_html, 'text/html');
    var config = JSON.parse(page.getElementById('lg-config').textContent);
    all.call(page.querySelectorAll('script'), function (script) {
      var pack = script.getAttribute('data-lg-dyn-pack');
      if (script.type !== 'application/json' && !script.hasAttribute('data-lg-dyn-engine') && packs.indexOf(pack) < 0) script.remove();
    });
    all.call(page.querySelectorAll('style'), function (style) { style.setAttribute('data-l9-base', ''); });
    var feed = page.createElement('script');
    feed.textContent = '(' + ${JSON.stringify(embedFn(installPlayOffers)).replace(/<\/script/gi, "<\\/script")} + ')(' + JSON.stringify(offers).replace(/</g, '\\\\u003c') + ');';
    page.head.insertBefore(feed, page.head.firstChild);
    var own = helper = document.createElement('iframe');
    own.setAttribute('aria-hidden', 'true');
    own.setAttribute('tabindex', '-1');
    own.setAttribute('data-l9-canvas-helper', '');
    own.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;z-index:-1';
    own.addEventListener('load', function () {
      var from = own.contentDocument, win = own.contentWindow, tries = 0;
      if (helper !== own || !win.__LG_DYN__) return;
      (function leaves(nodes, out) {
        nodes.forEach(function (part) { if (part && Array.isArray(part.children)) leaves(part.children, out); else if (part) out.push(part); });
        return out;
      })(config.sections[0].components, config.sections[0].components = []);
      win.__LG_DYN__.c('boot', { config: config, answers: function () { return {}; }, current: function () { return 0; },
        sectionEl: function (index) { return index === 0 ? from.querySelector('[data-lg-section]') : null; } });
      (function wait() {
        if (helper !== own || !current()) return;
        var drawn = Array.prototype.slice.call(from.querySelectorAll(hosts));
        if (drawn.some(function (host) { return !host.dataset.l9State || host.dataset.l9State === 'loading'; }) && tries++ < 100) return setTimeout(wait, 30);
        copy(doc, region, from, drawn);
        own.remove();
        helper = null;
      })();
    });
    own.srcdoc = '<!doctype html>' + page.documentElement.outerHTML;
    document.body.appendChild(own);
  }
  function put(host, copy) {
    if (host.querySelector('[data-l9-priced]')) { host.l9Server = host.innerHTML; host.l9Style = host.style.cssText; }
    Object.keys(copy.marks).forEach(function (name) { host.setAttribute(name, copy.marks[name]); });
    Object.keys(copy.vars).forEach(function (name) { host.style.setProperty(name, copy.vars[name]); });
    host.innerHTML = copy.html;
    // An add-on charges the stored card: the page shows no form there.
    if (host.getAttribute('data-l9-mode') === 'buy') all.call(host.querySelectorAll('[data-l9-pay]:empty'), function (slot) { slot.innerHTML = form; });
    all.call(host.querySelectorAll('button,input,[tabindex]'), function (el) { el.tabIndex = -1; });
  }
  function sheets(doc) {
    Object.keys(rootMarks).forEach(function (name) { doc.documentElement.setAttribute(name, rootMarks[name]); });
    var sheet = doc.getElementById('lg-l9-canvas') || doc.head.appendChild(doc.createElement('style'));
    sheet.id = 'lg-l9-canvas';
    if (sheet.textContent !== sheetCss) sheet.textContent = sheetCss;
  }
  function copy(doc, region, from, drawn) {
    var marks = function (el) { var out = {}; all.call(el.attributes, function (a) { if (/^data-l9-/.test(a.name)) out[a.name] = a.value; }); return out; };
    var next = {};
    drawn.forEach(function (source) {
      if (source.dataset.l9State !== 'ready') return;
      var vars = {};
      all.call(source.style, function (name) { if (/^--/.test(name)) vars[name] = source.style.getPropertyValue(name); });
      next[source.dataset.lgDynId] = { marks: marks(source), vars: vars, html: source.innerHTML };
    });
    all.call(region.querySelectorAll(hosts), function (host) {
      var now = next[host.dataset.lgDynId];
      if (!now) return back(host);
      unmark(host);
      put(host, now);
    });
    last = next;
    if (!Object.keys(next).length) return;
    var css = '';
    rootMarks = marks(from.documentElement);
    all.call(from.querySelectorAll('style:not([data-l9-base])'), function (style) { css += style.textContent + '\\n'; });
    sheetCss = css.replaceAll('#lg-funnel-root', '#lg-studio-canvas-render');
    sheets(doc);
  }
})();`;
