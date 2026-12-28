// T336: WHAT IS PAINTED. Runs inside a page (or, through the editor, inside the canvas's own frame) and gives back every painted
// thing with its colour as numbers: words, borders, backgrounds and their gradients, SVG fills, lines and stops, shadows, underlines.
// What a thing is, is told by its words, its place and its shape; `hint` is for the printed line alone.
export interface Hit {
  /** the element's own words */ words: string; tag: string; /** "", "::before", "::after" or the part of a box the browser draws itself */ pseudo: string;
  prop: string; rgb: [number, number, number]; /** 0 to 1 */ a: number;
  x: number; y: number; w: number; h: number;
  /** the words of the nearest thing round it that has any */ near: string; /** the words of the button, link or answer it stands in */ button: string;
  /** that answer is picked */ picked: boolean; /** a round thing */ round: boolean; /** thickness of a border, a line or an underline */ thick: number;
  /** inside the part under test */ mine: boolean; /** struck through, by itself or by what holds it */ struck: boolean; link: boolean; order: number; hint: string;
}
export const PAINT = String.raw`((frame, q) => {
  const top = frame ? document.querySelector(frame).contentDocument : document, win = top.defaultView;
  const cv = document.createElement("canvas"); cv.width = cv.height = 1; const cx = cv.getContext("2d", { willReadFrequently: true }), known = {};
  const num = c => { if (known[c]) return known[c]; let m = c.match(/^rgba?\(([^)]+)\)$/), v;
    if (m) { v = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); v = [v[0], v[1], v[2], v[3] ?? 1]; }
    else if ((m = c.match(/^color\(srgb ([^)]+)\)$/))) { v = m[1].split(/[\s\/]+/).filter(Boolean).map(t => t === "none" ? 0 : Number(t)); v = [v[0] * 255, v[1] * 255, v[2] * 255, v[3] ?? 1]; }
    else if (!CSS.supports("color", c)) return null;
    else { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; v = [d[0], d[1], d[2], d[3] / 255]; }
    return known[c] = [Math.round(v[0]), Math.round(v[1]), Math.round(v[2]), Math.round(v[3] * 100) / 100]; };
  // the colours inside a longer value (a gradient, a shadow), whole brackets at a time
  const inside = t => { const o = []; for (const m of t.matchAll(/(rgba?|color|oklab|oklch|lab|lch|hsla?)\((?:[^()]|\([^()]*\))*\)|#[0-9a-f]{3,8}\b/gi)) o.push(m[0]); return o; };
  const walk = root => [...root.querySelectorAll("*")].flatMap(e => [e, ...(e.shadowRoot ? walk(e.shadowRoot) : [])]);
  const up = e => e.parentElement ?? e.getRootNode().host ?? null, clean = t => (t ?? "").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const all = walk(top), sight = new Map(), opacity = e => { if (!e) return 1; if (sight.has(e)) return sight.get(e); const v = Number(win.getComputedStyle(e).opacity) * opacity(up(e)); sight.set(e, v); return v; };
  const up1 = (e, sel) => { for (let a = e; a; a = up(a)) if (a.matches(sel)) return a; return null; }, svg = "http://www.w3.org/2000/svg";
  const parts = all.filter(e => e.getAttribute("data-question-id") === q || e.getAttribute("data-lg-dyn-id") === q).filter(e => e.checkVisibility() && e.getBoundingClientRect().width), hits = []; let order = 0;
  const words = e => { for (let a = e; a; a = up(a)) { const t = clean(a.innerText ?? a.textContent); if (t) return t.slice(0, 160); } return ""; };
  const add = (e, pseudo, prop, colour, more = {}) => { const c = typeof colour === "string" ? num(colour) : colour; if (!c || c[3] < .02) return;
    const r = more.box ?? e.getBoundingClientRect(); if (r.width < .5 && r.height < .5) return;
    const b = up1(e, "button,a,label,[role=button],[role=radio],[role=checkbox],[data-lg-choice]"), s = win.getComputedStyle(e), n = v => Math.round(v * 10) / 10;
    const state = b && (b.matches("[aria-checked=true],[aria-pressed=true],[aria-selected=true]") || !!b.querySelector("input:checked,[aria-checked=true]"));
    let struck = false; for (let a = e, i = 0; a && i < 3; a = up(a), i++) if (/line-through/.test(win.getComputedStyle(a).textDecorationLine) || a.matches("s,del")) struck = true;
    const rad = parseFloat(s.borderTopLeftRadius) || 0;
    hits.push({ words: own(e).slice(0, 120), tag: e.tagName.toLowerCase(), pseudo, prop, rgb: c.slice(0, 3), a: c[3], x: n(r.left + win.scrollX), y: n(r.top + win.scrollY), w: n(r.width), h: n(r.height), near: words(e),
      button: b ? clean(b.innerText || b.getAttribute("aria-label")).slice(0, 120) : "", picked: !!state, round: e.tagName.toLowerCase() === "circle" || /%/.test(s.borderTopLeftRadius) && rad >= 50 || rad >= Math.min(r.width, r.height) / 2 - .6 && rad > 0,
      thick: more.thick ?? 0, mine: !parts.length || parts.some(p => { for (let a = e; a; a = up(a)) if (a === p) return true; return false; }), struck, link: !!up1(e, "a"), order: order++, hint: (e.getAttribute("class") ?? "").slice(0, 60) }); };
  const box = (e, pseudo, s, more = {}) => {
    add(e, pseudo, "background-color", s.backgroundColor, more); if (s.backgroundImage !== "none") for (const c of inside(s.backgroundImage)) add(e, pseudo, "gradient", c, more);
    for (const k of ["Top", "Right", "Bottom", "Left"]) { const w = parseFloat(s["border" + k + "Width"]); if (w > 0 && !/none|hidden/.test(s["border" + k + "Style"])) add(e, pseudo, "border-" + k.toLowerCase(), s["border" + k + "Color"], { ...more, thick: w }); }
    if (parseFloat(s.outlineWidth) > 0 && s.outlineStyle !== "none") add(e, pseudo, "outline", s.outlineColor, { ...more, thick: parseFloat(s.outlineWidth) });
    if (s.boxShadow !== "none") for (const c of inside(s.boxShadow)) add(e, pseudo, "shadow", c, more); };
  const line = (e, pseudo, s, more = {}) => { if (s.textDecorationLine !== "none") add(e, pseudo, /through/.test(s.textDecorationLine) ? "strike" : "underline", s.textDecorationColor, { ...more, thick: parseFloat(s.textDecorationThickness) || 1 }); };
  // the browser's own parts of a box (the handle and the track of a slider) can't be asked: their rules are read and worked out on a stand-in
  const rules = []; const gather = list => { for (const r of list) { if (r.cssRules?.length && !r.selectorText) { if (!r.media || win.matchMedia(r.media.mediaText).matches) gather(r.cssRules); } else if (/::-webkit-slider/.test(r.selectorText ?? "")) rules.push(r); } };
  for (const sheet of [...top.styleSheets, ...all.filter(e => e.shadowRoot).flatMap(e => [...e.shadowRoot.styleSheets])]) try { gather(sheet.cssRules); } catch {}
  for (const e of all) { if (e.closest("script,style,template,head,defs") || !e.checkVisibility({ visibilityProperty: true }) || opacity(e) < .05) continue;
    const s = win.getComputedStyle(e), t = own(e), isSvg = e.namespaceURI === svg, name = e.tagName.toLowerCase();
    if (isSvg && name !== "svg") { if (!/^(path|rect|circle|ellipse|line|polyline|polygon|text|tspan|use)$/.test(name) || /^(text|tspan)$/.test(name) && !t) continue;
      const wide = parseFloat(s.strokeWidth) || 0;
      for (const k of ["fill", "stroke"]) { if (k === "fill" && name === "line" || k === "stroke" && !wide) continue; const v = s[k]; if (v === "none") continue; const dim = Number(s[k + "Opacity"]); if (dim < .02) continue;
        const id = v.match(/url\(["']?[^#]*#([^"')]+)/)?.[1];
        if (id) { const g = e.getRootNode().querySelector("#" + win.CSS.escape(id)), stops = [...(g?.querySelectorAll("stop") ?? [])]; stops.forEach((st, i) => { const c = num(win.getComputedStyle(st).stopColor); if (c) add(e, "", k + " stop " + (i === 0 ? "first" : i === stops.length - 1 ? "last" : "middle"), [c[0], c[1], c[2], Math.max(.02, c[3] * Number(win.getComputedStyle(st).stopOpacity))], { thick: k === "stroke" ? wide : 0 }); }); }
        else { const c = num(v); if (c) add(e, "", k, [c[0], c[1], c[2], c[3] * dim], { thick: k === "stroke" ? wide : 0 }); } }
      continue; }
    if (t || /^(input|select|textarea)$/.test(name) && !/^(range|checkbox|radio|hidden)$/.test(e.type)) add(e, "", "color", s.color); line(e, "", s); box(e, "", s);
    if (name === "input" && /^(range|checkbox|radio)$/.test(e.type) && s.accentColor !== "auto") add(e, "", "accent-color", s.accentColor);
    if (name === "input" && e.type === "range") { const st = top.createElement("span"), r = e.getBoundingClientRect(); for (const k of e.style) if (k.startsWith("--")) st.style.setProperty(k, e.style.getPropertyValue(k));
      for (const part of ["thumb", "runnable-track"]) { const mine = rules.filter(x => x.selectorText.split(",").some(sel => sel.includes("::-webkit-slider-" + part) && (() => { try { return e.matches(sel.replace(/::-webkit-slider-[a-z-]+.*$/, "").trim() || "*"); } catch { return false; } })())); if (!mine.length) continue;
        const own = st.cloneNode(); own.style.cssText += ";position:absolute;display:block;" + mine.map(x => x.style.cssText).join(";"); e.parentElement.append(own);
        const share = (Number(e.value) - Number(e.min || 0)) / ((Number(e.max || 100) - Number(e.min || 0)) || 1), size = part === "thumb" ? own.getBoundingClientRect() : r;
        const bx = part === "thumb" ? { left: r.left + (r.width - size.width) * share, top: r.top + (r.height - size.height) / 2, width: size.width, height: size.height } : r; box(e, part, win.getComputedStyle(own), { box: bx }); own.remove(); } }
    for (const k of ["::before", "::after"]) { const z = win.getComputedStyle(e, k); if (z.content === "none" || z.content === "normal" || z.display === "none" || z.visibility === "hidden" || Number(z.opacity) < .05) continue;
      const w = parseFloat(z.width) || 0, h = parseFloat(z.height) || 0, r = e.getBoundingClientRect(), more = { box: { left: r.left + (parseFloat(z.left) || 0), top: r.top + (parseFloat(z.top) || 0), width: w || 1, height: h || 1 } };
      if (/[^"\s]/.test(z.content.replace(/url\([^)]*\)/g, ""))) add(e, k, "color", z.color, more); line(e, k, z, more); box(e, k, z, more); } }
  return hits; })`;
