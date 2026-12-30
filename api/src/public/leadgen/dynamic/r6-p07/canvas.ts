import { cornerRoom } from "../l3/corner-room";
import { rankBarCss, rankBarWidth } from "../l3/rank-bar";

// The Worker embeds this function as source. Its program uses the Workers
// library, so describe only the elements the canvas painter uses here.
interface CanvasElement {
  parentElement?: CanvasElement | null;
  parentNode?: { removeChild(child: CanvasElement): unknown } | null;
  textContent: string | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild<T extends CanvasElement>(el: T): T;
  querySelector<T extends CanvasElement = CanvasElement>(sel: string): T | null;
  querySelectorAll(sel: string): ArrayLike<CanvasElement>;
  addEventListener(name: string, fn: () => void): void;
  removeEventListener(name: string, fn: () => void): void;
  previousElementSibling?: CanvasElement | null;
  getBoundingClientRect(): { height: number; width: number; top: number; bottom: number; left: number; right: number };
}
interface CanvasImage extends CanvasElement { src: string; currentSrc: string; alt: string }
interface CanvasDocument {
  head: CanvasElement | null;
  documentElement?: CanvasElement;
  defaultView?: {
    MutationObserver?: new (callback: () => void) => {
      observe(el: CanvasElement, options: { childList: boolean; characterData: boolean; subtree: boolean }): void;
      disconnect(): void;
    };
    ResizeObserver?: new (callback: () => void) => { observe(el: CanvasElement): void; disconnect(): void };
    setTimeout(fn: () => void, ms: number): number;
    clearTimeout(id?: number): void;
    getComputedStyle?(el: CanvasElement): { getPropertyValue(name: string): string };
  } | null;
  createElement(name: "img"): CanvasImage;
  createElement(name: "button"): CanvasElement & { type: string };
  createElement(name: string): CanvasElement;
  querySelectorAll(selector: string): ArrayLike<CanvasElement>;
}

// Studio's edit and review frames render authored HTML with scripts disabled.
// Apply scoped presentation to those existing nodes. The visitor and Play run
// the interactive L3 packs and use their own navigation and answer state.
type Part = { question_id: string; type?: string; props?: Record<string, any>; children?: readonly Part[] };
type LayoutPreview = {
  css?: string; timer?: string;
  sample?(span: { var: string; format?: string }, position: number, count: number, answers: Record<string, unknown>): string | undefined;
};

// Written with ES5 tokens (var / function, no const, let or arrows): the inspector's inline script embeds this source
// (widgets/r6/p07.ts embedFn) and the inspector-engine-client gate refuses those tokens.
export function paintLayoutCanvas(doc: CanvasDocument, nodes: readonly Part[], answers: Record<string, unknown> = {},
  barWidth = rankBarWidth, barRules = rankBarCss, preview: LayoutPreview = {}, visitorParts = false, roomFor = cornerRoom): () => void {
  function partId(el: CanvasElement) { return el.getAttribute("data-question-id") || el.getAttribute("data-lg-dyn-id")!; }
  var hosts = new Map(Array.from(doc.querySelectorAll("[data-question-id],[data-lg-dyn-id]"), function (el) { return [partId(el), el] as [string, CanvasElement]; }));
  var selectors = new Map<CanvasElement, string>();
  var added: CanvasElement[] = [];
  var cleanup: (() => void)[] = [];
  var rules: string[] = [];
  var rankVariables = new Set<CanvasElement>();
  var barRows: CanvasElement[] = [];
  var sampleWidths = new Map<CanvasElement, string>();
  var corners: { slot: CanvasElement; above: CanvasElement; edge: string; side: string; pad: string; base: string; full: boolean; host: CanvasElement; fit: boolean; row: CanvasElement }[] = [];
  if (preview.css) rules.push(preview.css);
  function selector(el: CanvasElement) {
    var id = selectors.get(el);
    if (!id) {
      id = String(selectors.size + 1);
      selectors.set(el, id);
      el.setAttribute("data-studio-layout-node", id);
    }
    return '[data-studio-layout-node="' + id + '"]';
  }
  function style(el: CanvasElement, css: string, suffix?: string) { rules.push(selector(el) + (suffix || "") + "{" + css + "}"); }
  // Keep the editable tokens intact. The displayed number and its bar use the
  // same per-row calculation even when Studio replaces a chip after drawing.
  function sampleText(part: Part, row?: CanvasElement, position = 0, count = 0) {
    if (!preview.sample) return;
    var props = part.props, host = hosts.get(part.question_id);
    var spans = props && props.dyn && props.dyn.vars && props.dyn.vars.spans;
    if (host && spans && props && typeof props.text === "string") {
      var text = props.text.replace(/\{\{v:([a-zA-Z0-9_-]+)\}\}/g, function (token: string, key: string) {
        var span = spans[key];
        if (!span || typeof span.var !== "string") return token;
        var value = preview.sample!(span, position, count, answers);
        if (!value || !/^-?[0-9]+(?:\.[0-9]+)?$/.test(value)) return token;
        var chip = '[data-question-id] :is([data-l1-chip="' + key + '"],[data-l1-sample-chip="' + key + '"])';
        style(host!, "font-size:0!important;background:none!important;border:0!important;padding:0!important", chip);
        style(host!, 'content:"' + value + '";font-size:' + (row ? "1rem" : "28px"), chip + "::after");
        return value;
      });
      var width = barWidth(text);
      if (row && width) sampleWidths.set(row, width);
    }
    if (part.children) part.children.forEach(function (child) { sampleText(child, row, position, count); });
  }
  function add(host: CanvasElement, kind: string, name: string) {
    var el = doc.createElement(kind);
    el.setAttribute("data-studio-layout-" + name, "");
    host.appendChild(el);
    added.push(el);
    return el;
  }
  function role(name: unknown, fallback: string) {
    if (typeof name === "string" && /^own_[0-9a-fA-F]{6}$/.test(name)) return "#" + name.slice(4);
    return typeof name === "string" && /^[a-z][a-z_]*$/.test(name) ? "var(--lg-dyn-role-" + name + "," + fallback + ")" : fallback;
  }
  function deck(host: CanvasElement, items: CanvasElement[], show: Record<string, any>) {
    if (!items.length) return;
    var spaces: Record<string, string> = { small: "sm", medium: "md", large: "lg" };
    var gap = "var(--lg-space-" + (spaces[show.space_between_slides] || "sm") + ",.75rem)";
    if (show.scroll_s) {
      style(host, "display:flex;overflow:hidden;column-gap:" + gap);
      items.forEach(function (el, i) {
        var start = items.length - i - 1;
        var step = " * (100% + " + gap + "))";
        style(el, "flex:0 0 85%;animation:studio-layout-round " + Number(show.scroll_s) + "s linear infinite;" +
          "animation-delay:-" + Number(show.scroll_s) * start / items.length + "s;--studio-layout-from:calc(" + start + step +
          ";--studio-layout-to:calc(" + (-i - 1) + step);
      });
      return;
    }
    style(host, "display:grid;grid-template-columns:minmax(0,1fr);gap:" + gap);
    var peek = show.peek && show.start_s;
    var tabs = show.nav === "tabs" && (show.tab_track_colour || show.tab_border);
    var dashes = show.nav === "dashes";
    var rise = show.transition === "fade" && show.fade_rise_px !== undefined;
    if (peek) style(host, "overflow:hidden");
    var colour = role(show.dot_tab_colour, "var(--lg-primary,currentColor)");
    var nav = show.nav !== "swipe" ? add(host, "div", "slide-nav") : null;
    if (nav) style(nav, "grid-row:2;display:flex;align-items:center;justify-content:center;gap:.4em;color:" + colour);
    if (nav && tabs) style(nav, "grid-row:1;padding:.2em;border-radius:999px;background:" +
      role(show.tab_track_colour, "var(--lg-dyn-ink-wash,var(--lg-card))") +
      (show.tab_border === "none" ? ";border:0" : ";border:1px solid var(--lg-border)"));
    var buttons: CanvasElement[] = [];
    var active = 0, held = false, timer: number | undefined;
    var win = doc.defaultView;
    function schedule() {
      if (win) win.clearTimeout(timer);
      var delay = active < 0 ? Number(show.start_s) : Number((show.times && show.times[active]) || show.autoplay_s || 0);
      if (!held && delay > 0 && active + 1 < items.length && win) timer = win.setTimeout(function () { select(active + 1); }, delay * 1000);
    }
    function select(index: number, waiting = false) {
      active = waiting ? -1 : Math.max(0, Math.min(index, items.length - 1));
      items.forEach(function (el, i) {
        el.setAttribute("data-studio-layout-slide", i === active ? "current" :
          peek && active >= 0 && i === active + 1 ? "next" : i < active ? "before" : "after");
      });
      buttons.forEach(function (el, i) {
        el.setAttribute("aria-current", String(i === active));
        if (dashes) el.setAttribute("data-studio-filled", String(i <= active));
      });
      schedule();
    }
    function button(label: string, click: () => void) {
      if (!nav) return;
      var el = doc.createElement("button");
      el.type = "button";
      el.textContent = label;
      el.addEventListener("click", click);
      nav.appendChild(el);
      return el;
    }
    var transition = show.transition === "up" ? "translateY(2rem)" : show.transition === "across" ? "translateX(100%)" : "none";
    items.forEach(function (el, i) {
      var duration = Number(show.transition_s || .3) + "s";
      style(el, "grid-area:" + (tabs ? 2 : 1) + "/1;min-width:0;transition:opacity " + duration +
        ",transform " + duration + (rise || peek ? ",visibility 0s " + duration : ""));
      if (rise || peek) style(el, "transition-delay:0s", "[data-studio-layout-slide=current]");
      if (peek) {
        style(el, "width:85%;box-sizing:border-box");
        style(el, "transform:translateX(102.353%);transition-delay:0s", "[data-studio-layout-slide=next]");
        style(el, "opacity:0;visibility:hidden;transform:" + transition, ":is([data-studio-layout-slide=after],[data-studio-layout-slide=before])");
      } else {
        style(el, "opacity:0;visibility:hidden;transform:" + transition, ":not([data-studio-layout-slide=current])");
        if (rise) style(el, "--studio-rise:" + Number(show.fade_rise_px) + "px;animation:studio-layout-rise " +
          duration + " ease-out", "[data-studio-layout-slide=current]");
      }
      if (nav && show.nav !== "arrows") {
        var tab = show.nav === "tabs";
        var choice = button(tab ? String((show.labels && show.labels[i]) || i + 1) : dashes ? "" : "●", function () { select(i); })!;
        choice.setAttribute("aria-label", "Slide " + (i + 1));
        style(choice, "background:none;border:0;color:inherit;opacity:.5");
        style(choice, "font-weight:700;opacity:1", "[aria-current=true]");
        if (tabs) {
          style(choice, "flex:1 1 0;padding:.4em .25em;border-radius:inherit;opacity:1;color:inherit");
          style(choice, "background:" + colour + ";color:var(--lg-dyn-role-button_primary_text,white)", "[aria-current=true]");
        }
        if (dashes) {
          style(choice, "width:1.5em;height:.375em;padding:0;border-radius:999px;background:var(--lg-dyn-role-border,#d8dde6)");
          style(choice, "opacity:1;background:" + colour, "[data-studio-filled=true]");
        }
        buttons.push(choice);
      }
    });
    if (show.nav === "arrows") { button("‹", function () { select(active - 1); }); button("›", function () { select(active + 1); }); }
    if (show.pause_while_touched) {
      var pause = function () { held = true; schedule(); };
      var resume = function () { held = false; schedule(); };
      ([["pointerdown", pause], ["pointerup", resume], ["pointercancel", resume], ["focusin", pause], ["focusout", resume]] as [string, () => void][])
        .forEach(function (pair) {
          host.addEventListener(pair[0], pair[1]);
          cleanup.push(function () { host.removeEventListener(pair[0], pair[1]); });
        });
    }
    select(0, !!((peek || rise || dashes) && show.start_s && win));
    cleanup.push(function () { if (win) win.clearTimeout(timer); items.forEach(function (el) { el.removeAttribute("data-studio-layout-slide"); }); });
  }
  // "Overlap corner", as l3/client/place.ts placeOnCorner does on the page. There both parts move into one frame. Here
  // they stay where they are, because selection, drag and Layers know each part's own wrapper: only styles lay it over.
  function onCorner(host: CanvasElement, at: unknown, type?: string) {
    var place = /^(top|bottom)_(left|right)$/.exec(String(at));
    if (!place) return;
    // The page draws a Card and Columns as wide as their content (place.ts fitOnCorner).
    var slot = host, full = type === "CardPanel" || type === "Columns";
    while (slot.parentElement && (/(^|\s)lg-el(\s|$)/.test(slot.parentElement.getAttribute("class") || "") ||
      slot.parentElement.getAttribute("data-selection-wrap") !== null)) slot = slot.parentElement;
    var above = slot.previousElementSibling;
    while (above && !hosts.has(partId(above)) && !above.querySelector("[data-question-id],[data-lg-dyn-id]")) above = above.previousElementSibling;
    // The page's own frame is already there, or there is nothing above.
    if (!above || slot.getAttribute("data-lg-corner") !== null) return;
    var under = corners.find(function (one) { return one.slot === above; });
    if (under) above = under.above;
    var row = under ? under.row : above;
    // The first corner part decides how the page frames the part above.
    var fit = full && (!under || under.fit);
    while (fit && !under && (/(^|\s)lg-el(\s|$)/.test(above.getAttribute("class") || "") || above.getAttribute("data-selection-wrap") !== null)) {
      var inside: CanvasElement[] = Array.from(above.querySelectorAll(":scope > :not([data-selection-chrome],[data-m04-height-handle],[data-container-chip],[data-canvas-name])"));
      if (inside.length !== 1) break;
      above = inside[0]!;
    }
    var view = doc.defaultView;
    var pad = above.querySelector("img,svg,video,canvas,picture") || !(above.textContent || "").trim() ? "" : "padding-" + place[2];
    var base = pad && view && view.getComputedStyle ? view.getComputedStyle(above).getPropertyValue(pad) : "";
    corners.push({ slot: slot, above: above, edge: place[1]!, side: place[2]!, pad: pad, base: base || "0px", full: full, host: host, fit: fit, row: row });
  }
  type Corner = (typeof corners)[number];
  // The same steps as place.ts fitOnCorner. The returned step puts each part on its corner, once everything has its size.
  function fitCorners(fits: Corner[], put: (css: string) => void) {
    var view = doc.defaultView;
    var read = function (el: CanvasElement, name: string) { return view && view.getComputedStyle ? view.getComputedStyle(el).getPropertyValue(name) : ""; };
    var wide = function (el: CanvasElement) { return el.getBoundingClientRect().width; };
    var set = function (el: CanvasElement, css: string) { put(selector(el) + "{" + css + "}"); };
    var groups = new Map<CanvasElement, Corner[]>();
    fits.forEach(function (one) { groups.set(one.above, (groups.get(one.above) || []).concat(one)); });
    groups.forEach(function (group, above) {
      var text = !!group[0]!.pad, full = wide(above);
      var on = function (side: string) { return group.filter(function (one) { return one.side === side; }); };
      var most = full / (text && on("left").length && on("right").length ? 3 : 2);
      group.forEach(function (one) {
        var caps = [one.slot].concat(one.host === one.slot ? [] : one.host).map(function (el) { return { el: el, own: read(el, "max-width") }; });
        set(one.slot, "max-width:none!important");
        var mine = wide(one.slot);
        // Fills its row: as wide as the content instead. An exact width of its own stays.
        put(selector(one.slot) + "{width:100%!important}");
        var fills = Math.abs(mine - wide(one.slot)) < 1;
        set(one.slot, "width:" + (fills ? "fit-content" : mine + "px") + "!important;position:absolute!important;inset:auto!important;top:0!important;left:0!important;" +
          "grid-area:auto!important;margin:0!important;z-index:1");
        caps.forEach(function (cap) {
          set(cap.el, "max-width:" + (cap.own && cap.own !== "none" ? "min(" + cap.own + "," + most + "px)" : most + "px") + "!important");
        });
      });
      if (text) {
        var room = ["left", "right"].map(function (side) {
          return on(side).length ? "padding-" + side + ":calc(" + (read(above, "padding-" + side) || "0px") + " + " +
            Math.max.apply(null, on(side).map(function (one) { return wide(one.slot); })) + "px + 12px)!important;" : "";
        }).join("");
        set(above, room + "box-sizing:border-box!important;overflow-wrap:anywhere!important");
        if (Math.abs(wide(above) - full) > .5) set(above, "max-width:none!important;width:" + full + "px!important");
      }
      // A corner part that is taller: its height goes around a text, or inside any other part, as on the page.
      var host = text ? group[0]!.row : above, tall = above.getBoundingClientRect().height;
      var more = roomFor(group.map(function (one) { return { edge: one.edge, height: one.slot.getBoundingClientRect().height }; }), tall, host === above);
      if (!more.top && !more.bottom) return;
      set(host, (more.top ? "padding-top:calc(" + (read(host, "padding-top") || "0px") + " + " + more.top + "px)!important;" : "") +
        (more.bottom ? "padding-bottom:calc(" + (read(host, "padding-bottom") || "0px") + " + " + more.bottom + "px)!important;" : "") +
        (host === above && read(host, "box-sizing") === "border-box" ? "min-height:" + (tall + more.top + more.bottom) + "px!important" : ""));
    });
    return function () {
      put(fits.map(function (one) {
        var mine = one.slot.getBoundingClientRect(), over = one.above.getBoundingClientRect();
        return selector(one.slot) + "{top:" + (one.edge === "top" ? over.top - mine.top : over.bottom - mine.bottom) + "px!important;left:" +
          (one.side === "left" ? over.left - mine.left : over.right - mine.right) + "px!important}";
      }).join(""));
    };
  }
  function layCorners() {
    if (!corners.length || !doc.head) return;
    var sheet = add(doc.head, "style", "corners");
    var write = function (css: string) { if (sheet.textContent !== css) sheet.textContent = css; };
    var lay = function () {
      var css = "";
      // Measured once a round, without any corner's rules: the room below widens a part above, and must not count again.
      write(css);
      var fits = corners.filter(function (one) { return one.fit; });
      var roomy = fits.length ? fitCorners(fits, function (more) { css += more; write(css); }) : null;
      var wides = corners.map(function (one) { return one.above.getBoundingClientRect().width; });
      // The first frame pads the text. Later frames pad the preceding
      // frame, shifting its contents but leaving the outer corner fixed.
      var framed = new Set<CanvasElement>();
      var offsets = new Map<CanvasElement, number>();
      fits.forEach(function (one) { framed.add(one.above); });
      corners.forEach(function (one, index) {
        if (one.fit) return;
        var before = css, room = "", wide = wides[index]! / (one.full ? 2 : 1);
        var put = function (top: number, left: number) {
          css = before + room + selector(one.slot) + "{position:absolute!important;inset:auto!important;top:" + top + "px!important;left:" + left +
            "px!important;width:fit-content!important;max-width:" + wide +
            "px!important;grid-area:auto!important;margin:0!important;z-index:1}";
          write(css);
        };
        put(0, 0);
        if (one.pad) {
          var width = one.slot.getBoundingClientRect().width;
          if (!framed.has(one.above)) {
            framed.add(one.above);
            room = selector(one.above) + "{" + one.pad + ":calc(" + one.base + " + " + width + "px)!important}";
          } else if (one.side === "left") {
            offsets.set(one.above, (offsets.get(one.above) || 0) + width);
          }
          put(0, 0);
        }
        var mine = one.slot.getBoundingClientRect(), over = one.above.getBoundingClientRect();
        put(one.edge === "top" ? over.top - mine.top : over.bottom - mine.bottom,
          one.side === "left" ? over.left - mine.left : over.right - mine.right);
      });
      // Shift only after measuring every corner against the same frame.
      offsets.forEach(function (left, above) {
        css += selector(above) + "{translate:" + left + "px 0!important}";
      });
      if (roomy) roomy();
      write(css);
    };
    lay();
    // Phone / Desktop, a picture that arrives, a text that wraps: everything that moves the corner changes one of these.
    var Observer = doc.defaultView && doc.defaultView.ResizeObserver;
    if (!Observer) return;
    var watcher = new Observer(lay);
    var watched = new Set<CanvasElement>();
    corners.forEach(function (one) {
      watched.add(one.slot);
      for (var el: CanvasElement | null | undefined = one.above; el; el = el.parentElement) watched.add(el);
    });
    watched.forEach(function (el) { watcher.observe(el); });
    cleanup.push(function () { watcher.disconnect(); });
  }
  function visit(node: Part) {
    if (node.children) node.children.forEach(visit);
    var dyn = node.props && node.props.dyn;
    var host = hosts.get(node.question_id);
    if (!dyn || !host) return;
    var motion = dyn.motion;
    if (motion) {
      var animations = [];
      var delay = Number(motion.delay_s || 0);
      if (motion.enter === "fade_down") {
        animations.push("studio-layout-down var(--lg-dyn-motion-ms,.4s) ease-out " + delay + "s backwards");
        delay += .4;
      }
      if (motion.loop === "pulse" && motion.pulse_s) {
        animations.push("studio-layout-pulse " + Number(motion.pulse_s) + "s ease-in-out " + delay + "s infinite");
      }
      if (animations.length) style(host, "animation:" + animations.join(","));
    }
    if (dyn.corner) onCorner(host, dyn.corner.at, node.type);
    if (!visitorParts && node.type === "Reviews" && dyn.show_as && dyn.show_as.peek && dyn.show_as.start_s) {
      var reviews = Array.from(host.querySelectorAll("[data-lg-review-card]")).filter(function (card) {
        return card.getAttribute("hidden") === null;
      });
      if (node.props && node.props.card === "outline") reviews.forEach(function (card) {
        style(card, "background:none!important;border:1px solid var(--lg-dyn-role-border,var(--lg-border))");
      });
      deck(host, reviews, dyn.show_as);
    }
    if (["GridContainer", "Columns", "CardPanel", "Stack"].indexOf(node.type || "") === -1) return;
    if (preview.timer === node.question_id) sampleText(node);
    var box = host;
    var children = node.children || [];
    var items = children.map(function (n) { return hosts.get(n.question_id); }).filter(function (el): el is CanvasElement { return !!el; });
    var direct = items.map(function (el) {
      var slot = el;
      while (slot.parentElement && slot.parentElement !== box) slot = slot.parentElement;
      return slot;
    });
    var slots = direct.filter(function (slot, i) { return direct.indexOf(slot) === i; });
    var picture = children.find(function (n) { return n.type === "ImageBlock"; });
    var pictureHost = picture && hosts.get(picture.question_id);
    var source = pictureHost && pictureHost.querySelector<CanvasImage>("img");
    if (dyn.scratch && !visitorParts) {
      style(host, "position:relative;isolation:isolate");
      var cover = add(host, "div", "cover");
      cover.textContent = dyn.scratch.text || "";
      style(cover, "position:absolute;inset:0;display:grid;place-content:center;isolation:isolate;z-index:2;pointer-events:none;font-weight:700;color:" +
        role("button_primary_text", "white") + ";background:" + role(dyn.scratch.cover === "picture" ? "brand_primary" : dyn.scratch.cover, "var(--lg-primary)"));
      if (dyn.scratch.cover === "picture" && source) {
        var img = cover.appendChild(doc.createElement("img"));
        img.src = source.currentSrc || source.src;
        img.alt = "";
        style(img, "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1");
      }
      if (dyn.scratch.hint) {
        var hint = add(cover, "span", "hint");
        hint.textContent = "☞";
        hint.setAttribute("aria-hidden", "true");
        style(hint, "text-align:center;font-size:2em;animation:studio-layout-hint 1.6s ease-in-out infinite alternate");
      }
    } else if (dyn.over_picture && dyn.over_picture.picture === "first" && source) {
      style(host, "display:grid;position:relative;isolation:isolate;align-content:" +
        (dyn.over_picture.place === "middle" ? "center" : dyn.over_picture.place === "bottom" ? "end" : "start"));
      var image = pictureHost!;
      style(image, "position:absolute;inset:0;height:100%;width:100%;z-index:-1");
      style(source, "width:100%;height:100%;object-fit:cover");
      if (dyn.over_picture.backing === "card") items.filter(function (el) { return el !== image; }).forEach(function (el) { style(el,
        "background:" + role("card_background", "var(--lg-card,white)") + ";border-radius:var(--lg-radius-lg,14px);padding:var(--lg-space-md,1rem)"); });
    }
    if (dyn.steps) slots.slice(1).forEach(function (el) { style(el, "border-block-start:1px solid " + role(dyn.steps.colour || "border", "var(--lg-border)")); });
    if (dyn.limit && dyn.limit.ranked) {
      var ref = dyn.limit.tap_order as string | undefined;
      var taps = ref && (answers[ref] || answers[ref.slice("answer:".length)]);
      var links = dyn.limit.tap_rows || {};
      var order = items.map(function (el, index) { return { el: el, index: index, slot: direct[index]!, choice: links[partId(el)] }; });
      if (Array.isArray(taps)) {
        var tapped = taps;
        var linked = order.filter(function (item) { return item.choice; });
        var positions = linked.map(function (item) { return item.index; });
        linked.sort(function (a, b) {
          var left = tapped.indexOf(a.choice), right = tapped.indexOf(b.choice);
          return (left < 0 ? Infinity : left) - (right < 0 ? Infinity : right);
        });
        linked.forEach(function (item, i) { order[positions[i]!] = item; });
        order.forEach(function (item, i) { style(item.slot, item.choice && tapped.indexOf(item.choice) === -1 ? "display:none" : "order:" + i); });
      }
      var shown = order.filter(function (item) { return !item.choice || !Array.isArray(taps) || taps.indexOf(item.choice) !== -1; });
      var view = doc.defaultView;
      var palette = doc.documentElement && view && view.getComputedStyle ? view.getComputedStyle(doc.documentElement) : undefined;
      var tones = ["bad", "mid", "highlight", "line", "good"];
      var defaults = ["error", "accent", "accent", "primary", "success"];
      var limit = dyn.limit;
      if (limit.bar_behind_label) {
        host.setAttribute("data-lg-rank-bars", "");
        cleanup.push(function () { host!.removeAttribute("data-lg-rank-bars"); });
      }
      if (limit.bar_behind_label || limit.rank_colours) {
        shown = shown.filter(function (item) { return item.el.getAttribute("hidden") === null; });
        if (limit.max) {
          shown.slice(limit.max).forEach(function (item) { style(item.slot, "display:none!important"); });
          shown = shown.slice(0, limit.max);
        }
      }
      shown.forEach(function (item, i) {
        var el = item.el;
        Array.from(el.querySelectorAll('[data-lg-var="ready:rank_position"],[data-lg-var="ready:rank_count"]')).forEach(function (variable) {
          // A nested ranked list owns its own values.
          if (rankVariables.has(variable)) return;
          rankVariables.add(variable);
          var previous = variable.textContent;
          variable.textContent = String(variable.getAttribute("data-lg-var") === "ready:rank_position" ? i + 1 : shown.length);
          cleanup.push(function () { variable.textContent = previous; });
        });
        if (limit.bar_behind_label) {
          barRows.push(el);
          var child = children.find(function (n) { return n.question_id === partId(el); });
          if (child) sampleText(child, el, i + 1, shown.length);
        }
        if (!limit.colour_by_position) return;
        var tone = i % tones.length;
        var picked = palette ? palette.getPropertyValue("--lg-dyn-visuals-" + tones[tone]).trim() : "";
        var token = picked && /^(?:[a-z][a-z0-9_-]*|#[a-fA-F0-9]{3,8})$/.test(picked) ? picked : defaults[tone]!;
        var colour = token === "text" ? "currentColor" : token.indexOf("#") === 0 ? token : "var(--lg-" + token + ")";
        var rankColour = limit.rank_colours ? role(limit.rank_colours["p" + (i + 1)], colour) : colour;
        style(el, "--lg-dyn-visual-line:" + colour + (limit.bar_behind_label ? ";--lg-rank-colour:" + rankColour : ""));
        style(el, "color:" + rankColour + "!important", " :is(.lg-text-hl,[data-lg-var])");
      });
    }
    if (dyn.limit && dyn.limit.reveal === "one_by_one") {
      var gapS = Number(dyn.limit.gap_s === undefined || dyn.limit.gap_s === null ? .4 : dyn.limit.gap_s);
      slots.forEach(function (el, i) { style(el, "animation:studio-layout-appear .3s ease-out " + (gapS * i) + "s backwards"); });
    }
    var show = visitorParts ? undefined : dyn.show_as;
    if (show && show.mode === "slides") deck(host, slots, show);
    if (show && show.mode === "collapsible" && dyn.display_details) {
      var size: Record<string, string> = { small: ".875rem", medium: "1rem", large: "1.25rem" };
      var details = dyn.display_details;
      slots.forEach(function (slot, i) {
        var title = slot.querySelector('[data-component-type="TextBlock"],[data-component-type="QuestionHeadline"],[data-component-type="Subheadline"]');
        if (title && details.title_size_px) style(title, "font-size:var(--lg-fold-title-size)!important");
        else if (title && size[details.title_size]) style(title, "font-size:" + size[details.title_size] + "!important");
        if (title && details.title_weight) style(title, "font-weight:var(--lg-fold-title-weight)!important");
        if (details.line_colour && (i || show.fold_look === "cards")) style(slot, "border-block-start:1px solid " + role(details.line_colour, "var(--lg-border)"));
      });
    }
    if (dyn.stick) {
      var edge = dyn.stick.to === "top" ? "top" : "bottom";
      // Studio's selection outline writes an inline position:relative on the selected node.
      style(host, "position:sticky!important;" + edge + ":0;z-index:2");
      if (dyn.stick.leave_room === false) style(host, "margin-block-" + (edge === "top" ? "end" : "start") + ":-" + host.getBoundingClientRect().height + "px");
    }
  }
  nodes.forEach(visit);
  if (barRows.length && doc.head) {
    var bars = add(doc.head, "style", "bars");
    var paintBars = function () {
      var widths = barRows.map(function (el) {
        var width = sampleWidths.get(el) || barWidth(el.textContent || "");
        if (!width) { el.removeAttribute("data-lg-rank-bar"); return ""; }
        el.setAttribute("data-lg-rank-bar", "");
        return selector(el) + "{--lg-rank-bar:" + width + "}";
      });
      bars.textContent = barRules + widths.join("");
    };
    paintBars();
    // Studio replaces chips with formatted samples asynchronously.
    var Observer = doc.defaultView && doc.defaultView.MutationObserver;
    var watcher = Observer ? new Observer(paintBars) : null;
    if (watcher) barRows.forEach(function (el) {
      watcher!.observe(el, { childList: true, characterData: true, subtree: true });
    });
    cleanup.push(function () {
      if (watcher) watcher.disconnect();
      barRows.forEach(function (el) { el.removeAttribute("data-lg-rank-bar"); });
    });
  }
  if (rules.length && doc.head) {
    var sheet = add(doc.head, "style", "styles");
    sheet.textContent = rules.join("\n") + "@keyframes studio-layout-round{from{transform:translateX(var(--studio-layout-from))}to{transform:translateX(var(--studio-layout-to))}}" +
      "@keyframes studio-layout-hint{to{transform:translateX(.5em) rotate(10deg)}}@keyframes studio-layout-appear{from{opacity:0}}" +
      "@keyframes studio-layout-down{from{opacity:0;transform:translateY(-16px)}}@keyframes studio-layout-pulse{50%{transform:scale(1.04)}}" +
      "@keyframes studio-layout-rise{from{transform:translateY(var(--studio-rise))}}" +
      "@media(prefers-reduced-motion:reduce){[data-studio-layout-node]{animation:none!important;transition:none!important}}";
  }
  // After the rules above: they decide the sizes that are measured here.
  layCorners();
  return function () {
    cleanup.forEach(function (fn) { fn(); });
    added.forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
    selectors.forEach(function (_id, el) { el.removeAttribute("data-studio-layout-node"); });
  };
}
