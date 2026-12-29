import { embedFn } from "../embed-fn";

type Row = Record<string, any>;

/** The words after the dot in the Theme list: the saved theme a quote's version shows. */
export function quoteThemeName(funnel: Row | undefined, version: Row | undefined, themes: ReadonlyArray<{ id: string; name: string }>): string {
  var id = (version && version.frame_overrides_json && version.frame_overrides_json.theme_id) ||
    (funnel && funnel.theme_json && funnel.theme_json.theme_id);
  var theme = id && themes.filter(function (item) { return item.id === id; })[0];
  if (theme) return theme.name;
  var own = funnel && funnel.theme_json && Object.keys(funnel.theme_json).some(function (key) { return key !== "theme_id" && key !== "version"; });
  return own ? "own theme" : "Navy (default)";
}

/**
 * The visitor page as one of the overlay's two pages. The page is drawn whole, so its frame grows to the content:
 * viewport heights are fixed to the device first, or the page would grow with its own frame. The policy matches Play's
 * (studio/play.ts playShell): nothing is sent, and no form leaves the page.
 * A page with pop-ups or Skip (data-preview-opens, studio/play.ts) takes presses for those actions and answers.
 * Continue stays put. The frame stays as high as the device, where a pop-up opens in sight,
 * and the page scrolls inside without a scroll bar, which would narrow it.
 */
export function overlayDocument(html: string, height: number): string {
  function px(css: string) {
    return css.replace(/(\d*\.?\d+)[sld]?vh\b/g, function (_all, value) { return Number(value) * height / 100 + "px"; });
  }
  var policy = "default-src 'none'; frame-src about:; connect-src 'none'; form-action 'none'; base-uri 'none'; script-src 'unsafe-inline'; " +
    "script-src-attr 'none'; style-src 'unsafe-inline' https: http:; img-src https: http: data: blob:; font-src https: http: data:; " +
    "media-src https: http: data: blob:";
  // The root includes the visitor page's margins outside the body.
  var report = "(function(){var last=0;function send(){var h=document.documentElement.scrollHeight;if(h===last)return;last=h;" +
    "var bg='';[document.documentElement,document.body,document.getElementById('lg-funnel-root')].forEach(function(e){" +
    "var c=e&&getComputedStyle(e).backgroundColor;if(!bg&&c&&!/, 0\\)$/.test(c))bg=c});" +
    "parent.postMessage({type:'lg-overlay-height',height:h,backdrop:bg},'*')}" +
    "new ResizeObserver(send).observe(document.body);addEventListener('load',send,true);send()})();";
  var presses = "(function(){var d=document,skipping=false,data=d.getElementById('lg-config'),config=JSON.parse(data.textContent);" +
    "var actions=config.sections.map(function(section){var does=Object.create(null);(function walk(v){if(!v||typeof v!=='object')return;" +
    "var a=v.dyn&&v.dyn.button_action;if(a)[v.question_id,v.dyn_id].forEach(function(id){if(id)does[id]=a.do});if(a)delete a.then_screen;" +
    // Its "Then go to" screen is not in this page: the engine, which starts after this, would say it is unavailable.
    "Object.keys(v).forEach(function(k){walk(v[k])})})(section);return does});data.textContent=JSON.stringify(config);" +
    "function passes(e){var t=e.target;if(!t.closest)return false;var q=t.closest('[data-lg-question],input,select,textarea,label');" +
    // The second press of a quick pair lands on the pop-up that the first one opened.
    "if(e.detail>1&&!q)return false;" +
    "var section=t.closest('[data-lg-section]'),does=section&&actions[section.getAttribute('data-lg-index')];" +
    "for(var p=t;does&&p;p=p.parentElement){var a=does[p.getAttribute('data-question-id')]||does[p.getAttribute('data-lg-dyn-id')];" +
    // Skip clears the answers and goes to the next visible screen. At the end it calls next() synchronously.
    "if(a==='skip'){skipping=true;setTimeout(function(){skipping=false},0);return true}" +
    "if(a==='popup_open'||a==='popup_close')return true;if(a&&a!=='continue')return false}" +
    "if(t.closest('a[href],area[href]'))return false;if(t.closest('[data-lg-back],.lg-dyn-popup-host'))return true;" +
    "return !!q&&!t.closest('[data-lg-continue],[data-lg-vgo]')}" +
    "addEventListener('click',function(e){if(passes(e))return;e.preventDefault();e.stopImmediatePropagation()},true);" +
    "addEventListener('keydown',function(e){if(e.key!=='Escape'||d.querySelector('[data-lg-dyn-popup-open]'))return;" +
    "e.preventDefault();parent.postMessage({type:'lg-overlay-escape'},'*')},true);" +
    "window.__LG_DYN__.register('preview-hold',{beforeNext:function(){if(!skipping)return false}})})();";
  var opens = /<html[^>]* data-preview-opens/.test(html), script = (opens ? presses : "") + report;
  return html.replace(/<style[^>]*>[\s\S]*?<\/style>/g, px).replace(/ style="[^"]*"/g, px)
    // Bleed a sheet by one source pixel so scaling the iframe cannot expose the page at its bottom edge.
    .replace("<head>", function () { return '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">' + (opens ? "<style>html{scrollbar-width:none}.lg-dyn-popup-host.lg-dyn-popup--sheet{bottom:-1px}</style>" : ""); })
    .replace(/<\/body>(?![\s\S]*<\/body>)/, function () { return "<script>" + script + "</script></body>"; });
}

const overlaySizeButton = (key: string, label: string) =>
  `<button type="button" class="studio-chip-fit" data-overlay-show="${key}" aria-pressed="${key === "both"}" title="${label}">${label}</button>`;

export const previewOverlayHtml = `<div class="studio-pv" data-preview-overlay role="dialog" aria-modal="true" aria-label="Preview" hidden>
    <div class="studio-pv-bar">
      <b>Preview</b><span class="studio-pv-name" data-overlay-name></span><i class="studio-pv-space"></i>
      <label>Theme <select data-overlay-theme aria-label="Theme"></select></label>
      <div class="studio-pv-seg" role="group" aria-label="Pages">${overlaySizeButton("both", "Both")}${overlaySizeButton("phone", "Phone")}${overlaySizeButton("desktop", "Desktop")}</div>
      <button type="button" class="studio-chip-fit studio-pv-replay" data-overlay-replay title="Replay">↻ Replay</button>
      <button type="button" class="studio-pv-close" data-overlay-close aria-label="Close" title="Close">×</button>
    </div>
    <div class="studio-pv-note" data-overlay-note hidden><p role="alert"></p></div>
    <div class="studio-pv-pages" data-overlay-pages data-show="both">
      <div class="studio-pv-phone" data-overlay-page="phone"></div>
      <div class="studio-pv-desktop" data-overlay-page="desktop"><div class="studio-pv-chrome" aria-hidden="true"><i></i><i></i><i></i></div></div>
    </div>
  </div>`;

export const previewOverlayCss = `
    [data-builder-studio] .studio-pv{position:fixed;inset:12px;z-index:60;overflow:auto;background:#1a2130;color:#fff;border-radius:12px;padding:10px;font-size:12.5px;box-shadow:0 0 0 100vmax rgba(20,28,46,.42)}
    [data-builder-studio] .studio-pv-bar{display:flex;align-items:center;gap:6px;margin-bottom:10px}
    [data-builder-studio] .studio-pv-bar>*{flex:none}
    [data-builder-studio] .studio-pv-bar b{font-size:13px}
    [data-builder-studio] .studio-pv-bar>.studio-pv-name{flex:0 1 auto;opacity:.7;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    [data-builder-studio] .studio-pv-bar>.studio-pv-space{flex:1 0 0}
    [data-builder-studio] .studio-pv-bar label{display:flex;align-items:center;gap:6px;min-width:0;color:#fff;font:600 10.5px/1.45 var(--a-font)}
    [data-builder-studio] .studio-pv-bar label select:not([multiple]){border:1px solid #e1e6ee;border-radius:7px;background-color:#fff;color:#1a1f36;font-size:11.5px;min-height:29px;padding:6px 24px 6px 8px;min-width:0;max-width:300px}
    [data-builder-studio] .studio-pv-seg{display:flex;border:1px solid #e4e8ef;border-radius:7px;overflow:hidden;background:#fff}
    [data-builder-studio] .studio-pv-seg button.studio-chip-fit{min-height:0;padding:5px 10px;border:0;border-radius:0;background:#fff;color:#1a1f36;font:600 10.5px/15px var(--a-font);white-space:nowrap}
    [data-builder-studio] .studio-pv-seg button.studio-chip-fit+button{border-left:1px solid #e4e8ef}
    [data-builder-studio] .studio-pv-seg button.studio-chip-fit[aria-pressed=true]{background:#1b3a5c;color:#fff}
    [data-builder-studio] .studio-pv .studio-pv-bar button:is([aria-pressed=true],.studio-pv-close):focus-visible{outline-color:#fff}
    [data-builder-studio] .studio-pv-replay.studio-chip-fit{min-height:0;padding:5px 12px;border:1px solid #e4e8ef;border-radius:7px;background:#fff;color:#1a1f36;font:600 11.5px/15px var(--a-font);white-space:nowrap}
    [data-builder-studio] .studio-pv button.studio-pv-close{width:29px;height:29px;padding:0;border:0;border-radius:7px;background:none;color:#fff;font-size:18px;line-height:1}
    [data-builder-studio] .studio-pv-note{--refusal-gap:0px;margin:0 0 10px;padding:5px 8px;border-radius:7px;background:#fff}
    [data-builder-studio] .studio-pv-pages{display:flex;align-items:flex-start;justify-content:center;gap:14px;padding:14px;border-radius:9px;background:#eaf0f6}
    [data-builder-studio] .studio-pv .studio-pv-pages iframe{display:block;max-width:none;border:0;background:#fff;transform-origin:0 0}
    [data-builder-studio] .studio-pv .studio-pv-pages iframe[inert]{pointer-events:none}
    [data-builder-studio] .studio-pv-phone{flex:0 0 262px;border:7px solid #0b0f18;border-radius:28px;overflow:hidden;background:#fff}
    [data-builder-studio] .studio-pv-desktop{flex:0 1 560px;min-width:0;border:1px solid #c8d1de;border-radius:8px;overflow:hidden;background:#fff}
    [data-builder-studio] .studio-pv-chrome{display:flex;gap:4px;padding:6px;background:#e7ebf1}
    [data-builder-studio] .studio-pv-chrome i{width:6px;height:6px;border-radius:50%;background:#c3cbd7}
    [data-builder-studio] .studio-pv-pages[data-show=phone] .studio-pv-desktop,[data-builder-studio] .studio-pv-pages[data-show=desktop] .studio-pv-phone{display:none}
    @media(max-width:700px){
      [data-builder-studio] .studio-pv{inset:6px}
      [data-builder-studio] .studio-pv-bar{position:relative;flex-wrap:wrap}
      [data-builder-studio] .studio-pv-bar b{line-height:29px}
      [data-builder-studio] .studio-pv-bar>.studio-pv-space{flex:0 0 100%;height:0;margin-top:-6px}
      [data-builder-studio] .studio-pv-bar>.studio-pv-name{max-width:calc(100% - 100px)}
      [data-builder-studio] .studio-pv-bar>label{flex:0 0 100%}
      [data-builder-studio] .studio-pv-bar label select:not([multiple]){flex:1;max-width:none}
      [data-builder-studio] .studio-pv button.studio-pv-close{position:absolute;top:0;right:0}
      [data-builder-studio] .studio-pv-pages{flex-direction:column;align-items:center;padding:10px;gap:12px}
      [data-builder-studio] .studio-pv-pages .studio-pv-phone{flex:none;width:262px}
      [data-builder-studio] .studio-pv-pages .studio-pv-desktop{flex:none;width:100%}
    }`;

/** Runs inside the preview module's mount (studio/preview.ts): root, studio, read, picker, variant, the loaded quotes. */
export const previewOverlayScript = `
    (function () {
      var overlay = document.querySelector('[data-preview-overlay]');
      var show = root.querySelector('[data-preview-show]');
      if (!overlay || !show) return;
      var themeName = ${embedFn(quoteThemeName)};
      var pageHtml = ${embedFn(overlayDocument)};
      var bar = overlay.querySelector('.studio-pv-bar');
      var list = overlay.querySelector('[data-overlay-theme]');
      var note = overlay.querySelector('[data-overlay-note]');
      var pagesBox = overlay.querySelector('[data-overlay-pages]');
      var sizes = { phone: { device: 'mobile', width: 390, height: 844 }, desktop: { device: 'desktop', width: 1280, height: 800 } };
      var keys = Object.keys(sizes);
      var looks = [], request, opening = 0;
      function box(key) { return overlay.querySelector('[data-overlay-page="' + key + '"]'); }
      function say(text) { note.firstChild.textContent = text; note.hidden = !text; }
      function fit(key) {
        var page = sizes[key];
        if (!page.frame) return;
        var room = box(key).clientWidth;
        if (!room) return;
        var scale = room / page.width, height = Math.max(page.height, page.frame.inert && page.content || 0);
        page.frame.style.width = page.width + 'px';
        page.frame.style.height = height + 'px';
        page.frame.style.transform = 'scale(' + scale + ')';
        page.frame.style.marginBottom = Math.ceil(height * scale) - height + 'px';
      }
      function fitAll() { keys.forEach(fit); }
      // A page may not leave the preview by itself (a timed "open a link"): the page that holds a frame decides where it
      // may go. Only the Studio's own admin frames stay allowed, so a link to a live funnel page is never opened.
      function holdPages() {
        if (document.querySelector('[data-overlay-policy]')) return;
        var policy = document.createElement('meta');
        policy.setAttribute('data-overlay-policy', '');
        policy.setAttribute('http-equiv', 'Content-Security-Policy');
        policy.setAttribute('content', "frame-src about: blob: data: " + window.location.origin + "/admin/");
        document.head.appendChild(policy);
      }
      // A new frame starts the page from its first moment, so Replay puts both in again.
      function put(key) {
        var page = sizes[key];
        if (!page.html) return;
        var frame = document.createElement('iframe');
        frame.setAttribute('title', key === 'phone' ? 'Phone page' : 'Desktop page');
        frame.setAttribute('sandbox', 'allow-scripts');
        // Only a page with pop-ups or Skip takes presses.
        if (!/<html[^>]* data-preview-opens/.test(page.html)) {
          frame.setAttribute('tabindex', '-1');
          frame.setAttribute('inert', '');
        }
        frame.setAttribute('srcdoc', page.html);
        if (page.frame) box(key).replaceChild(frame, page.frame);
        else box(key).appendChild(frame);
        page.frame = frame;
        fit(key);
      }
      function clear() {
        if (request) request.abort();
        request = null;
        keys.forEach(function (key) {
          if (sizes[key].frame) box(key).removeChild(sizes[key].frame);
          sizes[key].frame = sizes[key].html = null;
          sizes[key].content = 0;
        });
      }
      function nameList() { list.title = list.selectedOptions[0].textContent; }
      function draw() {
        var look = looks[Number(list.value)];
        if (!look) return;
        nameList();
        if (request) request.abort();
        var controller = request = new AbortController();
        overlay.setAttribute('aria-busy', 'true');
        Promise.all(keys.map(function (key) {
          return window.__LG_INSPECTOR__.visitorPage(Object.assign({ alone: true, device: sizes[key].device, signal: controller.signal }, look));
        })).then(function (pages) {
          if (request !== controller) return;
          pages.forEach(function (html, i) {
            sizes[keys[i]].content = 0;
            sizes[keys[i]].html = pageHtml(html, sizes[keys[i]].height);
          });
          keys.forEach(put);
          say('');
        }).catch(function () {
          if (request !== controller) return;
          clear();
          request = controller;
          say('Could not load the preview. Close it and try again.');
        }).then(function () { if (request === controller) overlay.removeAttribute('aria-busy'); });
      }
      function version(funnel, id) {
        var rows = (funnel && funnel.variants) || [];
        return rows.find(function (row) { return row.public_id === id; }) || rows.find(function (row) { return row.status === 'active'; }) || rows[0];
      }
      // Every saved quote with its theme, then the library. A library theme is shown on the section's own quote.
      function fill(catalogue, usage, themes) {
        looks = [];
        list.textContent = '';
        function group(label) {
          var el = document.createElement('optgroup');
          el.setAttribute('label', label);
          list.appendChild(el);
          return el;
        }
        function add(parent, label, look) {
          var option = document.createElement('option');
          option.value = String(looks.push(look) - 1);
          option.textContent = label;
          parent.appendChild(option);
          return option.value;
        }
        var home = { funnel: '' }, start;
        var quotes = group('Saved quotes');
        catalogue.quotes.forEach(function (quote) {
          if (quote.status === 'archived') return;
          var rows = catalogue.groups[quote.public_id] || [];
          var uses = !usage.length || usage.some(function (row) { return row.quote_public_id === quote.public_id; });
          var picked = uses && rows.find(function (row) { return row.public_id === picker.value; });
          var placed = usage.find(function (row) { return row.quote_public_id === quote.public_id && row.funnel_public_id; });
          var funnel = picked || (placed && rows.find(function (row) { return row.public_id === placed.funnel_public_id; })) ||
            rows.find(function (row) { return row.status === 'active'; }) || rows[0];
          var arm = version(funnel, picked ? variant.value : placed && placed.variant_public_id);
          var look = arm ? { funnel: funnel.public_id, variant: arm.public_id, theme: '' } : { funnel: '', theme: null };
          var value = add(quotes, quote.quote_name + ' · ' + themeName(funnel, arm, themes), look);
          if (picked || (start === undefined && usage[0] && usage[0].quote_public_id === quote.public_id)) {
            start = value;
            home = { funnel: look.funnel, variant: look.variant, overrides: arm && arm.frame_overrides_json };
          }
        });
        var library = group('Theme library');
        var plain = add(library, 'Navy (default)', Object.assign({}, home, { theme: null }));
        themes.forEach(function (theme) { add(library, theme.name, Object.assign({}, home, { theme: theme.id })); });
        list.value = start === undefined ? plain : start;
      }
      function openOverlay() {
        overlay.hidden = false;
        holdPages();
        var field = document.getElementById('lg-section-name');
        var name = overlay.querySelector('[data-overlay-name]'), turn = ++opening;
        name.title = name.textContent = (field && field.value.trim()) || 'New section';
        list.focus();
        overlay.setAttribute('aria-busy', 'true');
        Promise.all([choicesLoaded, read('/themes')]).then(function (loaded) {
          if (overlay.hidden || turn !== opening) return;
          fill(loaded[0][0], loaded[0][1], loaded[1].items);
          draw();
        }).catch(function () {
          if (overlay.hidden || turn !== opening) return;
          overlay.removeAttribute('aria-busy');
          looks = [];
          list.textContent = '';
          list.appendChild(document.createElement('option')).textContent = 'Unavailable';
          nameList();
          say('Could not load themes. Close and retry.');
        });
      }
      function closeOverlay() {
        overlay.hidden = true;
        clear();
        say('');
        show.focus();
      }
      show.addEventListener('click', openOverlay);
      overlay.querySelector('[data-overlay-close]').addEventListener('click', closeOverlay);
      overlay.querySelector('[data-overlay-replay]').addEventListener('click', function () { keys.forEach(put); });
      list.addEventListener('change', draw);
      Array.prototype.forEach.call(bar.querySelectorAll('[data-overlay-show]'), function (button) {
        button.addEventListener('click', function () {
          Array.prototype.forEach.call(bar.querySelectorAll('[data-overlay-show]'), function (other) { other.setAttribute('aria-pressed', String(other === button)); });
          pagesBox.setAttribute('data-show', button.getAttribute('data-overlay-show'));
          fitAll();
        });
      });
      // Escape closes the overlay before any menu or editing shortcut sees it. The Studio behind it takes no keys.
      if (window.addEventListener) {
        window.addEventListener('keydown', function (event) {
          if (overlay.hidden) return;
          if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeOverlay(); }
          else if (!overlay.contains(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); list.focus(); }
          else {
            event.stopPropagation();
            if (event.key !== 'Tab') return;
            // Tab goes round: the browser would leave for the Studio after the last control and before the first.
            var stops = Array.prototype.filter.call(overlay.querySelectorAll('button,select,iframe:not([inert])'), function (el) { return !el.disabled && el.offsetParent !== null; });
            var at = stops.indexOf(document.activeElement), end = event.shiftKey ? 0 : stops.length - 1;
            if (stops.length && (at === end || (at < 0 && event.shiftKey))) { event.preventDefault(); stops[stops.length - 1 - end].focus(); }
          }
        }, true);
        // Tab out of a page that takes presses would land in the Studio behind.
        document.addEventListener('focusin', function (event) { if (!overlay.hidden && (event.target === overlay || !overlay.contains(event.target))) list.focus(); });
        window.addEventListener('resize', fitAll);
        window.addEventListener('message', function (event) {
          var data = event.data;
          if (data && data.type === 'lg-overlay-escape' && keys.some(function (key) { return sizes[key].frame && event.source === sizes[key].frame.contentWindow; })) return closeOverlay();
          if (!data || data.type !== 'lg-overlay-height') return;
          keys.forEach(function (key) {
            if (!sizes[key].frame || event.source !== sizes[key].frame.contentWindow) return;
            sizes[key].content = Math.min(Number(data.height) || 0, 20000);
            pagesBox.style.backgroundColor = String(data.backdrop || '');
            fit(key);
          });
        });
      }
    }());`;
