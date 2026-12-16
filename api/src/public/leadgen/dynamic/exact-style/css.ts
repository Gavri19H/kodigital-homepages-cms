import { isChildrenBearingType } from "../../components/container-types";
import { accepts, FIELD_INDEX, notApplicable, record, type Ink, type Place, type Shadow, type Styles, type Values } from "./fields";
import { STYLE_TARGETS, styleOwner, targetsFor, type Surface, type Target } from "./targets";

type Owner = ReturnType<typeof styleOwner>;

// Reject the entire override on invalid input, including imported documents
// that never passed the write endpoint. Only vocabulary keys reach selectors.
export function validStyles(value: unknown, owner: Owner): value is Styles {
  if (!record(value)) return false;
  return Object.entries(value).every(([entry, roles]) => {
    if (styleOwner(entry) !== owner || !record(roles)) return false;
    if (!Object.hasOwn(STYLE_TARGETS, entry)) return false;
    const targets = targetsFor(entry);
    return Object.entries(roles).every(([role, values]) => {
      if (!Object.hasOwn(targets, role) || !record(values)) return false;
      return Object.entries(values).every(([key, input]) => {
        const field = FIELD_INDEX.get(key);
        return field && !notApplicable(targets[role]!.surface, field) && accepts(field, input);
      });
    });
  });
}

function ink(value: Ink) {
  return value.alpha === 100 ? value.hex : 'rgb(' + [1, 3, 5].map(i => parseInt(value.hex.slice(i, i + 2), 16)).join(" ") + ' / ' + value.alpha + '%)';
}

const dimensions = { width: "width", height: "height", minWidth: "min-width", maxWidth: "max-width", minHeight: "min-height", maxHeight: "max-height" } as const;
const pixels = {
  padding: "padding", paddingTop: "padding-top", paddingRight: "padding-right", paddingBottom: "padding-bottom",
  paddingLeft: "padding-left", above: "margin-top", below: "margin-bottom", gap: "gap", corners: "border-radius",
  size: "font-size", lineHeight: "line-height", spacing: "letter-spacing",
};
const effects: Record<string, string> = {
  fade: "from{opacity:0;--lg-fade:0}", slide: "from{translate:var(--lg-travel,16px) 0}",
  rise: "from{translate:0 var(--lg-travel,16px)}", pulse: "50%{scale:1.06}",
};
const important = (key: string, value: string | number) => key + ":" + value + "!important;";
function declarations(surface: Surface, v: Values, desktop: boolean) {
  let css = "";
  function set(key: string, value: string | number) { css += important(key, value); }
  const stroke = ["line", "progress", "area", "point", "rect"].includes(surface);
  const suffix = desktop ? "Desktop" : "";
  const w = v["width" + suffix], h = v["height" + suffix];
  if (w !== undefined && surface !== "point") {
    if (v.minWidth === undefined && (!desktop || v.minWidthDesktop === undefined)) set("min-width", "0");
    if (v.maxWidth === undefined && (!desktop || v.maxWidthDesktop === undefined)) set("max-width", "none");
    set("flex", "0 0 auto");
  }
  if (h !== undefined) {
    if (v.minHeight === undefined && (!desktop || v.minHeightDesktop === undefined)) set("min-height", "0");
    if (v.maxHeight === undefined && (!desktop || v.maxHeightDesktop === undefined)) set("max-height", "none");
  }
  if ((w !== undefined || h !== undefined) && !stroke) set("box-sizing", "border-box");
  for (const [key, property] of Object.entries(dimensions)) {
    const size = v[key + suffix];
    if (typeof size !== "string") continue;
    if (surface === "point") set("r", "calc(" + size + " / 2)");
    else set(property, size);
  }
  if (desktop) return css;
  // A single fixed iteration order keeps individual padding edges above the shorthand.
  for (const [key, property] of Object.entries(pixels)) if (v[key] !== undefined) set(key === "corners" && surface === "rect" ? "rx" : property, v[key] + "px");
  if (v.background) {
    if (!stroke) set("background-image", "none");
    set(stroke ? "fill" : "background-color", ink(v.background as Ink));
  }
  if (v.border) set(stroke ? "stroke" : "border-color", ink(v.border as Ink));
  if (v.borderWidth !== undefined) {
    set(stroke ? "stroke-width" : "border-width", v.borderWidth + "px");
    if (!stroke && !v.borderStyle) set("border-style", "solid");
  }
  if (typeof v.borderStyle === "string") {
    if (!stroke) set("border-style", v.borderStyle);
    else if (v.borderStyle === "none") set("stroke", "none");
    // The live dash length and offset encode progress. Pattern the mask, never the measured stroke.
    else set(surface === "progress" ? "--lg-progress-pattern" : "stroke-dasharray", v.borderStyle === "dashed" ? "6 4" : v.borderStyle === "dotted" ? "1 3" : "none");
  }
  if (v.shadow) {
    const s = v.shadow as Shadow;
    set("box-shadow", v.shadow === "none" ? "none" :
      (s.inset ? "inset " : "") + [s.x, s.y, s.blur, s.spread].map(n => n + "px").join(" ") + " " + ink(s));
  }
  if (v.opacity !== undefined) {
    // Keep priority over inline preset opacity. Animate a separate multiplier
    // because a keyframe cannot replace an important declaration directly.
    const alpha = Number(v.opacity) / 100;
    set("opacity", v.motion === "fade" ? "calc(" + alpha + " * var(--lg-fade,1))" : alpha);
  }
  if (v.colour) set(surface === "glyph" ? "fill" : "color", ink(v.colour as Ink));
  if (v.weight) set("font-weight", Number(v.weight));
  if (v.capitals) set("text-transform", String(v.capitals));
  if (typeof v.align === "string") {
    const align = v.align;
    if (surface === "glyph") set("text-anchor", align === "right" ? "end" : align === "center" ? "middle" : "start");
    else {
      set("text-align", align === "stretch" ? "justify" : align);
      const side = align === "right" ? "end" : align === "left" ? "start" : align;
      set("justify-self", side);
      if (surface === "group" || surface === "container") set("justify-content", side);
      set("margin-left", align === "right" || align === "center" ? "auto" : "0");
      set("margin-right", align === "left" || align === "center" ? "auto" : "0");
    }
  }
  if (v.vertical) {
    set("align-self", String(v.vertical));
    if (surface === "group" || surface === "container") set("align-items", String(v.vertical));
  }
  if (typeof v.position === "string") {
    const bottom = v.position === "bottom" || v.position === "stickyBottom";
    const pin = v.position === "top" || v.position === "bottom";
    set("position", pin ? "fixed" : v.position === "flow" ? "static" : "sticky");
    set("inset", "auto");
    if (v.position !== "flow") {
      set(bottom ? "bottom" : "top", (v.offset ?? 0) + "px");
      set("z-index", "10");
      if (pin) {
        set("inset-inline", "0");
        if (!v.align) set("margin-inline", "auto");
      }
    }
  } else if (v.offset !== undefined) set("inset-block-start", v.offset + "px");
  if (v.fit) set("object-fit", String(v.fit));
  if (v.ratio) {
    set("aspect-ratio", String(v.ratio));
    if (h === undefined) set("height", "auto");
  }
  if (v.place) {
    const p = v.place as Place;
    set("object-position", p.x + "% " + p.y + "%");
  }
  if (v.motion) {
    set("animation-name", v.motion === "none" ? "none" : "lg-exact-" + v.motion);
    if (v.duration === undefined) set("animation-duration", "300ms");
    set("animation-fill-mode", "backwards");
  }
  if (v.duration !== undefined) {
    set("animation-duration", v.duration + "ms");
    set("transition-duration", v.duration + "ms");
  }
  if (v.delay !== undefined) set("animation-delay", v.delay + "ms");
  if (v.distance !== undefined) set("--lg-travel", v.distance + "px");
  if (v.easing) set("animation-timing-function", String(v.easing));
  return css;
}

// Identical settings can share a rule even across screens. IDs in imported
// sections need not be unique and must never be interpolated into CSS.
function token(styles: Styles) {
  const str = JSON.stringify(styles);
  let a = 2166136261, b = 5381;
  for (let i = 0; i < str.length; ++i) {
    const n = str.charCodeAt(i);
    a = Math.imul(a ^ n, 16777619);
    b = Math.imul(b, 33) ^ n;
  }
  return (a >>> 0).toString(36) + "-" + (b >>> 0).toString(36);
}

// A screen is marked on its card, a part on its hydration root. & may also
// reach a sibling (for example the below-unit Continue slot). Never expand
// persisted strings into selectors.
export function selectorFor(owner: Owner, target: Pick<Target, "selector">, marker: string) {
  const scope = owner === "part" ? '[data-lg-exact="' + marker + '"]' :
    owner === "section" ? '[data-lg-exact-screen="' + marker + '"]' : ":is(#lg-funnel-root,.lg-preview)";
  const sel = target.selector;
  return sel.includes("&") ? sel.replaceAll("&", scope) : scope + " " + sel;
}

// Marker artwork is a background on a separate pseudo-element. Built-in
// glyphs use the same geometry with a mask instead of a photograph.
function backgroundPicture(v: Values) {
  const sizes: Record<string, string> = { contain: "contain", cover: "cover", fill: "100% 100%", none: "auto", "scale-down": "auto" };
  const point = v.place as Place | undefined;
  const place = point && point.x + "% " + point.y + "%";
  const size = typeof v.fit === "string" && sizes[v.fit];
  return (size ? important("background-size", size) + important("mask-size", size) : "") +
    (place ? important("background-position", place) + important("mask-position", place) : "");
}

function compile(styles: Styles, owner: Owner, marker = "") {
  let base = "", wide = "", reduced = "", layout = "";
  const extras = new Set<string>();
  const part = '[data-lg-exact="' + marker + '"]';
  const animations = new Set<string>();
  for (const [entry, roles] of Object.entries(styles)) {
    // State variants follow their base even when the operator edited them first.
    for (const [role, target] of Object.entries(targetsFor(entry))) {
      const v = roles[role];
      if (!v) continue;
      const selector = selectorFor(owner, target, marker);
      const effects = target.effects ? selectorFor(owner, { selector: target.effects }, marker) : selector;
      const foreground: Values = {};
      let box = v;
      if (target.effects || target.backgroundImage) {
        box = { ...v };
        for (const key of Object.keys(v)) {
          // The cover host contains the prize. Inheritable lettering, the
          // alignment and the bitmap's crop belong only to its paint plane.
          const group = FIELD_INDEX.get(key)?.group;
          const caption = role === "cover" && (group === "Text" || key === "align" || key === "fit" || key === "place");
          if (target.effects && (caption || key === "opacity" || group === "Motion")) {
            foreground[key] = v[key]!;
            delete box[key];
          }
          if (target.backgroundImage && (key === "fit" || key === "place")) delete box[key];
        }
      }
      const css = declarations(target.surface, box, false);
      const desktop = declarations(target.surface, v, true);
      if (css) base += selector + "{" + css + "}";
      if (target.effects) {
        const paint = declarations(target.surface, foreground, false);
        if (paint) base += effects + "{" + paint + "}";
      }
      if (target.backgroundImage && (v.fit || v.place)) {
        const image = selectorFor(owner, { selector: target.backgroundImage }, marker);
        base += image + "{" + backgroundPicture(v) + "}";
        // A background has no scale-down mode. On pages that need it the
        // frame supplies a replaced element with real intrinsic dimensions.
        const art = image.replace(/::before$/, ">[data-lg-marker-art]");
        base += art + "{" + declarations("picture", { fit: v.fit!, place: v.place! }, false) + "}";
      }
      // Native select chrome clamps line-height to normal. Allow an
      // authored line height to reach the selected text as well.
      if (v.lineHeight && /\bselect\b|\[data-lg-other-panel\]/.test(target.selector)) {
        extras.add("select:is(" + selector + "){appearance:none!important}");
      }
      if (target.rules) extras.add(target.rules(part, selector, v));
      if (target.surface === "illustration" && (v.fit || v.ratio || v.place)) {
        // Pictures on mixed text/media surfaces live inside the selected box.
        // The bitmap painter reads the same computed values on the cover itself.
        base += ":is(" + selector + ") > img{width:100%!important;height:100%!important;" +
          (v.fit ? "object-fit:inherit!important;" : "") + (v.place ? "object-position:inherit!important;" : "") + "}";
      }
      if (owner === "part" && target.selector === "&" && v.gap !== undefined) {
        // The section sheet also reaches the unit-only Studio canvas.
        layout = part + ".lg-card-panel:not([hidden],:empty){display:flex;flex-direction:column}" +
          part + ":is(.lg-stack,.lg-card-panel,.lg-columns,.lg-grid-container)>:not([data-lg-part-space]){margin-block:0!important}";
      }
      // Some icon paths carry individual fill colours. Honour a single
      // requested ink while retaining the transparent parts of a glyph.
      if (target.surface === "icon" && v.colour) {
        base += ":is(" + selector + ") [fill]:not([fill=none]){fill:currentColor!important;}";
      }
      if (target.letters) {
        const text = Object.fromEntries(Object.entries(v).filter(([key]) => FIELD_INDEX.get(key)?.group === "Text"));
        const child = declarations("text", text, false);
        if (child) base += ":is(" + selector + ") " + target.letters + "{" + child + "}";
      }
      if (desktop) wide += selector + "{" + desktop + "}";
      if (v.motion && v.motion !== "none") {
        animations.add(String(v.motion));
        reduced += effects + "{animation:none!important}";
      }
    }
  }
  if (!base && !wide) return "";
  // Important declarations inside named layers outrank unlayered preset CSS.
  // This order also makes a part win over a screen and a screen over its theme.
  return "@layer lg-part,lg-section,lg-theme;@layer lg-" + owner + "{" + base + [...extras].join("") +
    (wide ? "@media(min-width:640px){" + wide + "}" : "") +
    Array.from(animations, name => "@keyframes lg-exact-" + name + "{" + effects[name] + "}").join("") +
    (reduced ? "@media(prefers-reduced-motion:reduce){" + reduced + "}" : "") + "}" +
    (layout ? "@layer lg-layout{" + layout + "}" : "") +
    (animations.has("fade") ? '@property --lg-fade{syntax:"<number>";inherits:false;initial-value:1}' : "");
}

export function exactPosition(options: unknown) {
  return record(options) && validStyles(options.exact_style, "part") &&
    Object.values(options.exact_style).some(roles => roles.root?.position !== undefined);
}

export function exactThemeCss(value: unknown) {
  return validStyles(value, "theme") ? compile(value, "theme") : "";
}

export function exactPartMarkup(value: unknown, html: string): string {
  if (!validStyles(value, "part")) return html;
  const marker = token(value);
  const attr = ' data-lg-exact="' + marker + '"';
  html = html.replace(/<[a-z][^<>]* data-(?:component-type|lg-dyn)="[^"]+"[^<>]*>/,
    tag => tag.slice(0, -1) + attr + ">");
  html = html.replace(" data-lg-preview-switch", attr);
  const prepared = new Set<Target["partMarkup"]>();
  for (const [entry, roles] of Object.entries(value)) {
    for (const [role, { partMarkup }] of Object.entries(targetsFor(entry))) {
      if (!partMarkup || !roles[role] || prepared.has(partMarkup)) continue;
      html = partMarkup(html, marker);
      prepared.add(partMarkup);
    }
  }
  return html;
}

type Node = { type?: string; props?: unknown; children?: readonly Node[] };
export function exactSectionStyles(nodes: readonly Node[], screen: unknown) {
  const rules = new Map<string, string>();
  function visit(node: unknown) {
    if (!record(node)) return;
    if (record(node.props) && record(node.props.dyn)) {
      const value = node.props.dyn.exact_style;
      if (validStyles(value, "part")) {
        const key = token(value);
        if (!rules.has(key)) rules.set(key, compile(value, "part", key));
      }
    }
    if (isChildrenBearingType(node.type) && Array.isArray(node.children)) node.children.forEach(visit);
  }
  nodes.forEach(visit);
  const css = Array.from(rules.values()).join("");
  if (!validStyles(screen, "section")) return { css, attr: "" };
  const key = token(screen);
  return { css: css + compile(screen, "section", key), attr: ' data-lg-exact-screen="' + key + '"' };
}
