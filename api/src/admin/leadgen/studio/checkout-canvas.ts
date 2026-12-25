import { embedFn } from "../embed-fn";
import { installPlayOffers } from "./play";

// The edit canvas runs no page scripts, so the server's drawing lacks everything the visitor's Checkout script adds: the part's own
// looks, its order summary lines and the hidden Continue. As for the charts (r6-p10/canvas.ts), the page's own packs run in a hidden
// helper frame, here on the page's own markup. The canvas gets a copy without handlers. No screen is entered: no payment form, no event.
export const paintCheckoutCanvas = `window.__LG_INSPECTOR__.paintCheckouts = (function () {
  var packs = ['l1', 'l1-calc', 'l6-text', 'l9', 'l9-payment', 'l9-layout', 'l9-onetap'], helper;
  var hosts = '[data-lg-dyn="Checkout"]', all = Array.prototype.forEach;
  return function (doc, region, preview, current) {
    if (helper) helper.remove();
    helper = null;
    var offers = preview.studio_offers;
    if (!offers || !Object.keys(offers).length) return;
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
  };
  function copy(doc, region, from, drawn) {
    var done = false;
    drawn.forEach(function (source) {
      if (source.dataset.l9State !== 'ready') return;
      var host = region.querySelector(hosts + '[data-lg-dyn-id="' + CSS.escape(source.dataset.lgDynId) + '"]');
      if (!host) return;
      done = true;
      all.call(source.attributes, function (attr) { if (/^data-l9-/.test(attr.name)) host.setAttribute(attr.name, attr.value); });
      all.call(source.style, function (name) { if (/^--/.test(name)) host.style.setProperty(name, source.style.getPropertyValue(name)); });
      host.innerHTML = source.innerHTML;
      all.call(host.querySelectorAll('button,input,[tabindex]'), function (el) { el.tabIndex = -1; });
    });
    if (!done) return;
    all.call(from.documentElement.attributes, function (attr) { if (/^data-l9-/.test(attr.name)) doc.documentElement.setAttribute(attr.name, attr.value); });
    var sheet = doc.getElementById('lg-l9-canvas') || doc.head.appendChild(doc.createElement('style')), css = '';
    sheet.id = 'lg-l9-canvas';
    all.call(from.querySelectorAll('style:not([data-l9-base])'), function (style) { css += style.textContent + '\\n'; });
    sheet.textContent = css.replaceAll('#lg-funnel-root', '#lg-studio-canvas-render');
  }
})();`;
