// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; the exports are typed for the tests.
// T121: a person's eyes and hands in Look, Themes. Everything is found by words, roles, places and colours; every word stands here on top.
import type { Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { A, B, LONG, NAMES, type World } from "./dyn-t121-world";

/** [stored name, words, common, words of its use as the version before says them] */
export const COLOURS: [string, string, boolean, RegExp][] = [
  ["brand_primary", "Brand", false, /progress|stepper|focus|check mark|icons/i], ["brand_secondary", "Second brand", true, /gradient|emphasis/i], ["accent", "Accent", true, /category|highlight|recommended/i],
  ["success", "Success", true, /reassurance|valid/i], ["error", "Error", false, /error|validation/i], ["page_background", "Page", true, /frame|page|behind/i], ["card_background", "Card", true, /question card|answer card|input|field/i],
  ["surface_wash", "Soft fill", false, /slider|focus/i], ["border", "Border", true, /border|input|progress|line/i], ["text_primary", "Text", true, /body|input/i], ["text_muted", "Muted text", false, /label|disclosure/i],
  ["button_primary_bg", "Button", false, /continue|CTA|background/i], ["button_primary_text", "Button text", false, /continue|CTA|words/i], ["button_secondary_bg", "Second button", false, /benefit|disclosure|bar/i],
];
export const FOURTEEN = COLOURS.map(c => c[1]);
export type Fold = "more" | "type" | "scales" | "buttons" | "fields" | "style" | "cards" | "presets";
export type Where = "top" | Fold;
/** The heads of the folds, in the words of the page's screen list. */
export const FOLDS: Record<Fold, string> = { more: "^more$|colou?rs", type: "^(typography|type|fonts?|text)$", scales: "^scales?$", buttons: "^buttons?$", fields: "^fields?$", style: "^(button )?style$", cards: "^cards?$", presets: "preset" };
/** The sixteen choices and nine sizes of INVENTORY.md: stored place, fold, label, kind, stored values. */
export interface Setting { key: string; where: Where; label: string; values?: string[] }
const FONTS = "poppins space_grotesk fraunces playfair manrope dm_sans work_sans lexend roboto literata sora system".split(" ");
const L = (key: string, where: Where, label: string, values: string | string[]): Setting => ({ key, where, label, values: Array.isArray(values) ? values : values.split(" ") });
export const CHOICES: Setting[] = [
  L("typography.display", "top", "^(display|headline|heading) font$", FONTS), L("typography.body", "top", "^(body|paragraph) font$", FONTS), L("typography.size", "top", "^(body )?(text|body) size$", "s m l"), L("button_defaults.fill", "top", "^(button )?fill$", "fill outline soft"),
  L("typography.display_size", "type", "^(display|headline) size$", "m l xl xxl"), L("scales.spacing", "scales", "^spacing$", "compact regular roomy"), L("scales.radius", "scales", "^corners?$", "sharp soft round"), L("scales.shadow", "scales", "^shadows?$", "none low mid high"),
  L("button_defaults.radius", "buttons", "^(button )?corners?$", "sm md lg xl full"), L("button_defaults.min_height", "buttons", "^(button )?height$", "s m l"), L("button_defaults.casing", "buttons", "^(button )?casing$", "none upper"),
  L("field_defaults.min_height", "fields", "^(field )?height$", "small medium large"), L("button_defaults.layout", "style", "^(answer )?layout$", "grid list card"), L("button_defaults.selected", "style", "^selected( style)?$", "wash mark"),
  L("card_defaults.radius", "cards", "^(card )?corners?$", "sm md lg xl full"), L("card_defaults.shadow", "cards", "^(card )?shadows?$", "none sm md lg xl"),
];
const P = (key: string, where: Where, label: string): Setting => ({ key, where, label });
const PX = "( (in )?(px|pixels))?$";
export const SIZES: Setting[] = [
  P("button_defaults.min_height_px", "buttons", "^(button |exact )?height" + PX), P("button_defaults.padding_px", "buttons", "^(button )?padding" + PX), P("button_defaults.gap_px", "buttons", "^(space between|gap|spacing)" + PX), P("button_defaults.border_width_px", "buttons", "^border( thickness| width)?" + PX), P("button_defaults.radius_px", "buttons", "^(corner radius|radius|exact corners?|corners?)" + PX),
  P("card_defaults.padding_px", "cards", "^(card )?padding" + PX), P("card_defaults.margin_px", "cards", "^(card )?margin" + PX), P("card_defaults.border_width_px", "cards", "^border( thickness| width)" + PX), P("card_defaults.radius_px", "cards", "^(corner radius|radius|exact corners?|corners?)" + PX),
];
export const ROLES: Setting[] = [
  P("button_defaults.background_role", "buttons", "^(button )?background( colou?r)?$"), P("button_defaults.text_role", "buttons", "^(button )?text( colou?r)?$"), P("card_defaults.background_role", "cards", "^(card )?background( colou?r)?$"), P("card_defaults.border_role", "cards", "^(card )?border( colou?r)?$"),
];
export const STEPS = ["Base", "Soft wash", "Darker", "Lighter"];
/** The eleven common settings, in words. */
export const ELEVEN: { label: string; kind: "colour" | "list" }[] = [...COLOURS.filter(c => c[2]).map(c => ({ label: "^" + c[1] + "$", kind: "colour" as const })), ...CHOICES.slice(0, 4).map(c => ({ label: c.label, kind: "list" as const }))];
export const LIGHT = "rgb(234, 240, 246)", NAVY = "rgb(27, 58, 92)";

export const EYES: string = String.raw`window.T121 = (() => {
  const A = ${JSON.stringify(A)}, B = ${JSON.stringify(B)}, FOLDS = ${JSON.stringify(FOLDS)}, STORED = ${JSON.stringify([...Object.values(NAMES), A, B, "Navy", "Insurance", "leadgen", "Home", "Car", "Business Loans", "Walk challenge", "Walking", LONG])}, FOURTEEN = ${JSON.stringify(FOURTEEN)};
  const CLICK = "button, a[href], summary, [role=button], [role=tab], [role=menuitem], [role=menuitemradio], [role=option], [role=radio], [role=link], label:has(input[type=radio])", FIELD = "input:not([type=hidden], [type=radio], [type=checkbox]), select, textarea";
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 && s.clipPath !== "inset(50%)"; };
  const clean = t => (t || "").replace(/[‹›▶►▸▾▼▴▲⌄✓✔●○→\uFE0E\uFE0F]/g, " ").replace(/\s+/g, " ").trim();
  const text = e => clean(e.innerText), own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const base = t => clean(t).split(/\s*(?:[,:·–—(#*…]|\bfollows\b)/i)[0].trim();
  const spoken = e => clean(e.getAttribute("aria-label") || e.getAttribute("title"));
  const is = (e, w) => [text(e), base(text(e)), spoken(e), base(spoken(e))].includes(w) || [...e.querySelectorAll("*")].some(c => own(c) === w && !/^follows/i.test(text(c.parentElement)));
  const q = (sel, root) => [...(root || document).querySelectorAll(sel)].filter(seen);
  const at = k => document.querySelector('[data-t121="' + k + '"]');
  const mark = (k, e, a = "data-t121") => { document.querySelectorAll("[" + a + '="' + k + '"]').forEach(x => x.removeAttribute(a)); if (e) e.setAttribute(a, k); return !!e; };
  const join = L => { let p = L[0]; while (p && !L.every(e => p.contains(e))) p = p.parentElement; return p; };
  const DIALOG = "dialog, [role=dialog], [role=menu], [data-t121=menu]";
  // The three places of the screen.
  const named = w => q("body *").filter(e => own(e) === w && !e.closest("option, " + DIALOG));
  const search = () => q("input").find(e => /search sections/i.test([e.placeholder, spoken(e), ...[...(e.labels || [])].map(text)].join(" ")));
  const rowOf = w => { const s = search(); if (!s) return null; const R = at("lib") || document; const e = [...R.querySelectorAll("*")].find(e => seen(e) && own(e) === w && !e.closest("option") && !(at("col") && at("col").contains(e))); return e ? e.closest(CLICK + ", [tabindex]") || e.parentElement : null; };
  const funnels = () => q("select").find(e => { const o = [...e.options].map(o => clean(o.text)); return o.includes(A) && o.includes(B); }) || q("[aria-haspopup]").find(e => [A, B].some(n => text(e).includes(n)) && !e.closest("header"));
  const frame = () => q("iframe").filter(e => !e.closest(DIALOG)).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
  const places = () => { for (const k of ["lib", "col", "frame"]) mark(k, null); const s = search(), f = funnels(), i = frame();
    if (s) { const r = ${JSON.stringify(Object.values(NAMES))}.map(rowOf).filter(Boolean); mark("lib", join([s, ...(r.length ? r : [s.parentElement])])); }
    if (i) mark("frame", i);
    if (f) { const L = [f]; for (const w of ["Accent", "Text", "Fill"]) { const e = named(w).find(e => !at("lib") || !at("lib").contains(e)); if (e) L.push(e); } const p = q("body *").find(e => /preset/i.test(own(e)) && !e.closest("option, header") && !(at("lib") && at("lib").contains(e))); if (p) L.push(p); mark("col", join(L)); }
    folds(); return { lib: !!at("lib"), col: !!at("col"), frame: !!at("frame") }; };
  // Folds: a head that opens, and what it opens.
  const heads = () => at("col") ? q("summary, [aria-expanded]", at("col")).filter(e => !e.matches("[aria-haspopup]") && !e.closest("[data-t121=menu]")) : [];
  const inside = h => h.matches("summary") ? h.parentElement : document.getElementById(h.getAttribute("aria-controls") || "-") || h.nextElementSibling || h.parentElement.nextElementSibling;
  const folds = () => { document.querySelectorAll("[data-t121-fold]").forEach(e => e.removeAttribute("data-t121-fold")); document.querySelectorAll("[data-t121-head]").forEach(e => e.removeAttribute("data-t121-head"));
    const out = []; for (const h of heads()) { const k = Object.keys(FOLDS).find(k => new RegExp(FOLDS[k], "i").test(base(text(h)))); if (!k) continue; h.setAttribute("data-t121-head", k); const c = inside(h); if (c) c.setAttribute("data-t121-fold", k); out.push({ key: k, open: h.matches("summary") ? h.parentElement.open : h.getAttribute("aria-expanded") === "true" }); } return out; };
  // Where nothing folds, a group is what stands under its heading, up to the next one: a setting under "Cards" is found there too. Headings look like the one that says Cards.
  const titles = () => { const M = q("*", at("col")).filter(e => own(e) && !e.closest("option, label, [data-t121-head], " + CLICK)).map(e => ({ e, key: Object.keys(FOLDS).find(k => new RegExp(FOLDS[k], "i").test(base(own(e)))) })).filter(x => x.key), c = M.find(x => x.key === "cards"); return c ? M.filter(x => ["fontSize", "fontWeight", "color", "textTransform"].every(k => getComputedStyle(x.e)[k] === getComputedStyle(c.e)[k])) : []; };
  const grouped = key => titles().find(x => x.key === key)?.e;
  const under = (e, key, T) => { const L = T.filter(x => x.e.compareDocumentPosition(e) & 4); return L.length > 0 && L[L.length - 1].key === key; };
  // Fourteen loose swatches beside one another are the choices of one setting, not fourteen settings.
  const swatch = e => { const mates = p => [...p.children].filter(c => FOURTEEN.includes(spoken(c) || text(c)) || (c.children.length === 1 && FOURTEEN.includes(spoken(c.firstElementChild) || text(c.firstElementChild)))); return [e.parentElement, e.parentElement?.parentElement].some(p => p && mates(p).length >= 12); };
  const root = where => where === "top" ? at("col") : document.querySelector('[data-t121-fold="' + where + '"]');
  const belongs = (e, where) => !e.closest("option, [data-t121=menu], [data-t121-head]") && (where !== "top" || !e.closest("[data-t121-fold]"));
  // Settings: a control and the words that name it.
  const bars = R => { const S = new Set(q("button[aria-pressed], [role=radio], label:has(input[type=radio])", R).map(e => e.closest("[role=radiogroup], [role=group]") || e.parentElement)); return [...S].filter(g => choicesOf(g).length > 1); };
  const choicesOf = g => q("button, [role=radio], label:has(input[type=radio])", g);
  const isPx = e => e.matches("input[type=number], input[inputmode=numeric]");
  const controls = (R, kind) => !R ? [] : kind === "px" ? q("input", R).filter(isPx) : kind === "list" ? [...q("select, [aria-haspopup=listbox]", R).filter(e => e !== funnels()), ...bars(R)] : q(CLICK, R).filter(e => !swatch(e) && !bars(R).some(b => b.contains(e)) && !e.matches("a, [data-t121-head]"));
  const labelled = e => { const by = (e.getAttribute("aria-labelledby") || "").split(/\s+/).map(i => i && document.getElementById(i)).filter(Boolean); return [...(e.labels || []), ...by]; };
  // A title of more than three words explains, it doesn't name.
  const names = e => [...labelled(e).map(l => own(l) || clean([...l.querySelectorAll("*")].filter(x => !x.closest("select, " + CLICK) || x.closest(CLICK) === l).map(own).join(" ")) || text(l)), clean(e.getAttribute("aria-label")) || (clean(e.title).split(" ").length > 3 ? "" : clean(e.title))].map(base).filter(Boolean);
  const words = (R, where) => q("*", R).filter(e => own(e) && !e.matches(FIELD) && belongs(e, where));
  const find = (label, where, kind) => { const real = root(where), G = real ? [] : titles(), R = real || (G.some(x => x.key === where) ? at("col") : null), re = new RegExp(label, "i"), out = []; if (!R) return out; const mine = e => belongs(e, where) && (!!real || under(e, where, G)), C = controls(R, kind).filter(mine), any = q(CLICK + ", " + FIELD, R).filter(e => !e.matches("[data-t121-head]"));
    for (const c of C) if (names(c).some(n => re.test(n))) out.push([c, labelled(c)[0] || c]);
    for (const l of words(R, where).filter(mine)) { if (!re.test(base(own(l))) || /^follows/i.test(text(l.parentElement))) continue; if (l.control && !C.some(c => c === l.control || c.contains(l.control))) continue;
      let p = l, c; while (p && R.contains(p) && !(c = C.find(x => p.contains(x) || x.contains(p)))) { if (any.some(x => p.contains(x))) break; // it names a control of another kind
         p = p.parentElement; } // the nearest control
      if (c) { const other = words(p, where).some(o => o !== l && !c.contains(o) && !l.contains(o) && (o.compareDocumentPosition(l) & 2) && (c.compareDocumentPosition(o) & 2) && o.matches("label, legend")); if (!other && !out.some(o => o[0] === c)) out.push([c, l]); } }
    return out; };
  const rowBox = (c, l) => c.contains(l) || l.contains(c) ? (l.contains(c) ? l : c) : join([c, l]);
  const hex = c => { const m = (c || "").match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/); return !m || m[4] === "0" ? "" : "#" + [m[1], m[2], m[3]].map(v => Math.round(+v).toString(16).padStart(2, "0")).join(""); };
  const sampleOf = R => [R, ...R.querySelectorAll("*")].filter(e => seen(e) && !text(e) && !e.closest("svg") && (e.matches("[type=color]") || hex(getComputedStyle(e).backgroundColor))).filter(e => { const r = e.getBoundingClientRect(); return r.width >= 6 && r.width <= 40 && r.height >= 6 && r.height <= 40; })[0];
  const look = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return { high: Math.round(r.height), line: s.borderTopWidth + " " + hex(s.borderTopColor), corner: s.borderTopLeftRadius, size: s.fontSize, ground: hex(s.backgroundColor), font: s.fontFamily.split(",")[0].replace(/["']/g, "") }; };
  const press = e => { document.querySelectorAll("[data-t121-press]").forEach(x => x.removeAttribute("data-t121-press")); if (e) e.setAttribute("data-t121-press", ""); return !!e; };
  const setting = (label, where, kind) => { const F = find(label, where, kind); press(F[0] && F[0][0]); return F.map(([c, l]) => { const R = rowBox(c, l), s = sampleOf(R), b = R.getBoundingClientRect(); if (s) s.setAttribute("data-t121-content", "");
    return { says: clean([text(R), names(c).length ? "" : "", c.getAttribute("aria-label"), c.matches("select") ? c.selectedOptions[0]?.text : "", ...q("[aria-label]", R).map(x => x.getAttribute("aria-label"))].filter(Boolean).join(" ")), value: c.value ?? "", sample: s ? (s.matches("[type=color]") ? s.value.toLowerCase() : hex(getComputedStyle(s).backgroundColor)) : "", look: look(c), top: b.top, bottom: b.bottom, titles: [R, ...R.querySelectorAll("[title], [aria-describedby]")].map(x => (x.title || "") + " " + (x.getAttribute("aria-describedby") || "").split(/\s+/).map(i => i && document.getElementById(i)?.textContent || "").join(" ")).join(" "), presses: q(CLICK, R).filter(e => !e.matches("summary.lg-pick-box > button[data-exact-colour][aria-label='Exact colour']")).length + (R.matches(CLICK) ? 1 : 0) }; }); };
  // A colour's own box, opened.
  const old = () => q(CLICK + ", " + FIELD).forEach(e => e.setAttribute("data-t121-old", ""));
  const fresh = sel => q(sel).filter(e => !e.hasAttribute("data-t121-old"));
  const forget = () => document.querySelectorAll("[data-t121-old]").forEach(e => e.removeAttribute("data-t121-old"));
  const menu = W => { mark("menu", null); const N = fresh(CLICK), miss = W.filter(w => !N.some(e => is(e, w))); if (miss.length || !W.length) return { miss, count: N.length };
    let best = null, size = 1e9; for (const f of N.filter(e => is(e, W[0]))) for (let p = f.parentElement; p; p = p.parentElement) { const I = N.filter(e => p.contains(e)); if (W.every(w => I.some(e => is(e, w)))) { if (I.length < size) { best = p; size = I.length; } break; } }
    const pop = best.closest("dialog, [role=dialog], [role=menu], [role=listbox], [popover]"); mark("menu", pop && !pop.contains(at("col")) ? pop : best); return { miss, count: size }; };
  const inMenu = w => { const M = at("menu"), fit = e => w[0] === "/" ? new RegExp(w.slice(1), "i").test(text(e) || spoken(e)) : is(e, w); return press(M && (q(CLICK, M).find(fit) || fresh(CLICK).find(fit))); }; // what came with the opening belongs to it
  const exact = () => q("input").filter(e => !e.matches("[type=number], [type=search], [type=radio], [type=checkbox]") && !(at("lib") && at("lib").contains(e)) && (e.closest("[data-t121=menu]") || /colou?r|hex|#/i.test([e.placeholder, spoken(e), ...[...(e.labels || [])].map(text)].join(" "))));
  // The library.
  // The choice that stands for all: "All activities", or "All" in a filter that is called Activity.
  const isAll = (t, e, kind) => new RegExp("^all " + kind, "i").test(t) || (/^all$/i.test(t) && (() => { const g = e.closest("[role=group], [role=radiogroup]"), c = [...names(e), g ? spoken(g) : ""].join(" "); if (/activit|vertical/i.test(c)) return new RegExp(kind, "i").test(c); const l = q("*", at("lib")).filter(x => /^(activit|vertical)/i.test(own(x)) && !x.closest(CLICK + ", option") && (x.compareDocumentPosition(e) & 4)).pop(); return !!l && new RegExp("^" + kind, "i").test(own(l)); })());
  const said = (t, kind) => /^all$/i.test(t) ? (kind === "vertical" ? "All verticals" : "All activities") : t;
  const filter = kind => { const L = at("lib"); if (!L) return null; const s = q("select", L).find(e => [...e.options].some(o => isAll(clean(o.text), e, kind))); if (s) { press(s); return { kind: "list", options: [...s.options].map(o => said(clean(o.text), kind)), value: clean(s.selectedOptions[0]?.text), look: look(s) }; }
    const first = q(CLICK, L).find(e => isAll(text(e), e, kind)); if (!first) return null; press(first); const g = [...first.parentElement.children].filter(e => seen(e) && e.matches(CLICK)), r = g.map(e => e.getBoundingClientRect());
    return { kind: "bar", options: g.map(e => said(text(e), kind)), rows: new Set(r.map(x => Math.round(x.top))).size, gaps: r.slice(1).map((x, i) => Math.round((x.left - r[i].right) * 10) / 10), round: g.some(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) > 12), cut: g.filter(e => e.scrollWidth > e.clientWidth + 1).map(text), value: g.filter(picked).map(text).join() }; };
  const picked = e => ["aria-pressed", "aria-selected", "aria-checked", "aria-current"].some(a => e.hasAttribute(a) && e.getAttribute(a) !== "false") || ["${LIGHT}", "${NAVY}"].includes(getComputedStyle(e).backgroundColor) || ["Top", "Left", "Bottom"].some(s => getComputedStyle(e)["border" + s + "Color"] === "${NAVY}" && parseFloat(getComputedStyle(e)["border" + s + "Width"]) > 0) || getComputedStyle(e).boxShadow.includes("${NAVY}");
  const inBar = (kind, w) => press(q(CLICK, at("lib")).find(e => text(e) === w && [...e.parentElement.children].some(c => c.matches(CLICK) && isAll(text(c), c, kind))));
  const sections = () => ${JSON.stringify(Object.values(NAMES))}.map(w => [w, rowOf(w)]).filter(x => x[1]).map(([w, e]) => { const r = e.getBoundingClientRect(); const o = e.parentElement; return { name: w, picked: picked(e) || (o.children.length < 3 && picked(o)), high: Math.round(r.height), top: r.top }; });
  const section = w => press(rowOf(w));
  // The preview.
  const measure = D => { const V = D.defaultView, el = w => [...D.querySelectorAll("body *")].filter(e => own(e) === w && e.checkVisibility()).pop(), one = w => { const e = el(w); if (!e) return null; const b = w === "Continue" ? e.closest("button, a") || e : e, r = b.getBoundingClientRect(), s = V.getComputedStyle(b); return { size: s.fontSize, weight: s.fontWeight, font: s.fontFamily, ink: s.color, ground: s.backgroundColor, corner: s.borderTopLeftRadius, left: Math.round(r.left), width: Math.round(r.width), high: Math.round(r.height) }; };
    return { wide: V.innerWidth, words: [...D.querySelectorAll("body *")].filter(e => own(e) && e.checkVisibility() && !e.matches("script, style, noscript, option")).map(own), one }; };
  const drawn = () => { const D = frame()?.contentDocument; if (!D || !D.body) return null; const m = measure(D); return { wide: m.wide, words: m.words, head: m.one("Home Start"), go: m.one("Continue") }; };
  const visitor = () => { const m = measure(document); return { wide: m.wide, words: m.words, head: m.one("Home Start"), go: m.one("Continue") }; };
  const pads = () => { const D = frame()?.contentDocument; if (!D || !D.body) return []; const go = [...D.querySelectorAll("body *")].filter(e => own(e) === "Continue").pop(), out = []; for (let p = go?.parentElement; p; p = p.parentElement) { const s = D.defaultView.getComputedStyle(p); if ([s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].every(v => v === s.paddingTop) && p.querySelector("h1, h2, h3, [class*=headline]")) out.push(s.paddingTop); } return out; };
  const box = k => { const e = at(k); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
  /** What is seen of the preview in the window, and whose it is there. */
  const phone = () => { const e = frame(); if (!e) return { high: 0, mine: false }; const r = e.getBoundingClientRect(), t = Math.max(0, r.top), b = Math.min(innerHeight, r.bottom); if (b <= t) return { high: 0, bottom: 0, wide: r.width }; let lo = b, hi = t; for (let y = t + 4; y < b; y += 8) { const h = document.elementFromPoint((Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, y); if (h === e) { lo = Math.min(lo, y); hi = Math.max(hi, y); } } return { high: Math.max(0, hi - lo), bottom: hi, wide: r.width }; };
  const free = e => { const r = e.getBoundingClientRect(), x = Math.min(innerWidth - 2, r.left + Math.min(r.width / 2, 60)), y = r.top + r.height / 2, h = document.elementFromPoint(x, y); return y > 0 && y < innerHeight && !!h && (h === e || e.contains(h) || h.contains(e)); };
  const content = () => { document.querySelectorAll("body *").forEach(e => { if (STORED.includes(own(e)) && (!e.closest("header") || at("col")?.contains(e)) && !e.matches("option")) e.setAttribute("data-t121-content", ""); if (e.matches("label, legend, summary, .form-label, .lbl, [data-design=label]")) { const c = e.cloneNode(true); c.querySelectorAll("select, svg, input").forEach(x => x.remove()); if (STORED.includes(clean(c.textContent))) e.setAttribute("data-t121-content", ""); } }); for (const e of [...(at("col")?.querySelectorAll("*") || []), ...(at("menu")?.querySelectorAll("*") || [])]) { const r = e.getBoundingClientRect(); if (seen(e) && !text(e) && !e.matches("select, input:not([type=color]), svg, svg *") && !e.children.length && r.width <= 40 && r.height <= 40 && hex(getComputedStyle(e).backgroundColor)) e.setAttribute("data-t121-content", ""); } };
  const says = () => q("body *").filter(e => own(e) && !e.closest("option, script, style")).map(own);
  const fits = e => { if (e.matches("select")) { const s = getComputedStyle(e), c = document.createElement("canvas").getContext("2d"); c.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily; return c.measureText(e.selectedOptions[0].text).width <= e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + 1; } return e.scrollWidth <= e.clientWidth + 1; };
  const funnelName = () => { const L = [funnels(), ...named(A).filter(e => at("col")?.contains(e))].filter(Boolean).filter(e => (e.matches("select") ? clean(e.selectedOptions[0].text) : text(e)).includes(A)); const f = funnels(), t = e => { for (let p = e, i = 0; p && i < 3; p = p.parentElement, i++) if (clean(p.title).includes(A)) return true; return false; }; return { there: L.length, whole: L.filter(e => fits(e) || t(e)).length, high: f ? Math.round(f.getBoundingClientRect().height) : 0 };  };
  const allNames = where => { const R = root(where); if (!R) return []; const C = [...controls(R, "px"), ...controls(R, "list"), ...controls(R, "colour").filter(e => sampleOf(e) || sampleOf(e.parentElement))].filter(e => belongs(e, where)); return [...new Set(C)].map(c => names(c)[0] || base(own(words(rowUp(c), where).find(o => !c.contains(o)) || c))).filter(Boolean); };
  const rowUp = c => { let p = c; while (p.parentElement && !words(p, "x").some(o => !c.contains(o))) p = p.parentElement; return p; };
  const hints = where => { const R = root(where); return !R ? [] : q("*", R).filter(e => belongs(e, where) && own(e).split(" ").filter(w => /\w/.test(w)).length > 3 && !STORED.includes(own(e)) && !e.closest(CLICK + ", " + FIELD)).map(own); };
  return { A, B, spoken, names, q, own, text, base, seen, is, at, mark, search, funnels, places, folds, grouped, heads, setting, controls, choicesOf, old, fresh, forget, menu, inMenu, exact, filter, inBar, sections, section, rowOf, drawn, visitor, pads, box, phone, free, content, says, funnelName, allNames, hints, press, root, find, rowBox, look, CLICK, FIELD, picked, hex };
})();`;

export interface Row { says: string; value: string; sample: string; look: Record<string, string | number>; top: number; bottom: number; titles: string; presses: number }
export interface Drawing { wide: number; words: string[]; head: Record<string, string | number> | null; go: Record<string, string | number> | null }
export const js = <T>(page: Page, code: string): Promise<T> => page.evaluate(code) as Promise<T>;
export const j = JSON.stringify;

/** Polls until the reading is right; gives the last reading back, whatever it is. */
export async function until<T>(page: Page, read: () => Promise<T>, right: (x: T) => boolean, ms = 6000): Promise<T> {
  let x = await read(); const end = Date.now() + ms; while (!right(x) && Date.now() < end) { await page.waitForTimeout(120); x = await read(); } return x;
}
/** No request for 900 ms. */
export async function quiet(w: World, page = w.page): Promise<void> { for (let i = 0; i < 20; i++) { const n = w.all.length; await page.waitForTimeout(900); if (w.all.length === n) return; } }
/** Look, Themes opened by its address; the three places are marked. A place that isn't there is no error here: the row says so. */
export async function openThemes(w: World, second = false, page = w.page): Promise<void> {
  await page.addInitScript({ content: EYES });
  await page.goto(`${w.edit}${second ? `?variant=${w.second}` : ""}#tab=themes`, { waitUntil: "domcontentloaded" }); if (second) await page.reload({ waitUntil: "domcontentloaded" });
  await ready(w, page);
}
export async function ready(w: World, page = w.page): Promise<void> {
  await until(page, () => js<boolean>(page, "!!(window.T121 && T121.search() && T121.funnels())").catch(() => false), Boolean, 15_000);
  await until(page, async () => { await places(page); return (await drawn(page))?.words.length ?? 0; }, n => n > 0, 10_000); await quiet(w, page); await places(page);
}
export const places = (page: Page) => js<Record<string, boolean>>(page, "T121.places()");
export async function reload(w: World): Promise<void> { await quiet(w); await w.page.reload({ waitUntil: "domcontentloaded" }); await ready(w); }
/** One press of the hand on what a finder marked. */
export async function press(page: Page, found: string, what: string): Promise<void> {
  if (!await until(page, () => js<boolean>(page, found), Boolean, 4000)) throw new Error(`${what}: nothing there to press. The page says: ${(await says(page)).join(" | ").slice(0, 1500)}`);
  await page.locator("[data-t121-press]").click({ timeout: 6000 }); await page.waitForTimeout(150);
}
export const says = (page: Page) => js<string[]>(page, "T121.says()");
export async function fold(page: Page, key: Fold): Promise<void> {
  const F = await js<{ key: string; open: boolean }[]>(page, "T121.folds()"), f = F.find(x => x.key === key);
  if (!f && await js<boolean>(page, `!!T121.grouped(${j(key)})`)) return; // it stands open under its heading: the rows that ask for folds say so
  if (!f) throw new Error(`no fold for ${key} (${FOLDS[key]}) in the settings; to open there is ${j(await js(page, "T121.heads().map(T121.text)"))}`);
  if (!f.open) await press(page, `T121.press(document.querySelector('[data-t121-head="${key}"]'))`, "fold " + key);
  await until(page, async () => (await js<{ key: string; open: boolean }[]>(page, "T121.folds()")).some(x => x.key === key && x.open), Boolean, 3000); await page.waitForTimeout(250); await js(page, "T121.folds()");
  // Exact sizes may stand in a fold of their own inside it.
  for (let i = 0; i < 3 && await js<boolean>(page, `T121.press(T121.heads().find(h => h.closest('[data-t121-fold="${key}"]') && !h.hasAttribute("data-t121-head") && /exact|size|pixel|more/i.test(T121.text(h)) && !(h.matches("summary") ? h.parentElement.open : h.getAttribute("aria-expanded") === "true")))`); i++) { await page.locator("[data-t121-press]").click(); await page.waitForTimeout(250); }
}
export const go = async (page: Page, where: Where) => { if (where !== "top") await fold(page, where); };
export const settings = (page: Page, label: string, where: Where, kind: "colour" | "list" | "px") => js<Row[]>(page, `T121.setting(${j(label)}, ${j(where)}, ${j(kind)})`);
/** The row of one of the fourteen, wherever the common/remaining split puts it. */
export async function colour(page: Page, words: string): Promise<Row[]> { const where: Where = COLOURS.find(c => c[1] === words)![2] ? "top" : "more"; await go(page, where); return settings(page, `^${words}$`, where, "colour"); }
/** Opens a colour's box; gives the words back that aren't there with it. */
export async function openBox(page: Page, label: string, where: Where, need: string[]): Promise<string[]> {
  await go(page, where); if (!(await settings(page, label, where, "colour")).length) throw new Error(`no colour box ${label} in ${where}; its settings are ${j(await js(page, `T121.allNames(${j(where)})`))}`);
  await js(page, "T121.forget(); T121.old(), T121.mark('opener', document.querySelector('[data-t121-press]'), 'data-t121-by')"); await page.locator("[data-t121-press]").click({ timeout: 6000 });
  const m = await until(page, () => js<{ miss: string[] }>(page, `T121.menu(${j(need)})`), x => !x.miss.length, 3000); return m.miss;
}
export const openAccent = async (page: Page, need = [...FOURTEEN, ...STEPS, "Apply"]) => { const miss = await openBox(page, "^Accent$", "top", need); if (miss.length) throw new Error("Accent opened lacks " + miss.join(", ")); };
export async function pickIn(page: Page, word: string): Promise<void> { await press(page, `T121.inMenu(${j(word)})`, `${word} in the opened colour box`); }
export async function closeBox(page: Page): Promise<void> { await page.keyboard.press("Escape"); await page.waitForTimeout(200); if (await js(page, "!!T121.at('menu') && T121.seen(T121.at('menu'))")) { await page.mouse.click(5, page.viewportSize()!.height - 5); await page.waitForTimeout(200); }
  if (await js(page, "!!T121.at('menu') && T121.seen(T121.at('menu')) && T121.press(document.querySelector('[data-t121-by=opener]'))")) { await page.locator("[data-t121-press]").click(); await page.waitForTimeout(200); } // one that opens in its row closes by its own press
  await js(page, "T121.mark('menu', null); T121.forget()"); }
/** The hand leaves what it pressed: what still looks picked is picked. */
export async function leave(page: Page): Promise<void> { await page.mouse.move(2, 2); await js(page, "document.activeElement && document.activeElement.blur()"); await page.waitForTimeout(350); }
export async function typeExact(page: Page, value: string): Promise<void> {
  if (!await js(page, "(() => { const M = T121.at('menu'), L = T121.exact().filter(e => M && M.contains(e) && e.type !== 'color'); return T121.press(L[0]); })()")) throw new Error("no box for an exact colour in the opened colour box");
  await page.locator("[data-t121-press]").fill(value); await pickIn(page, "Apply");
}
/** How many choices a list or bar has; picks the one at a place. */
export async function choices(page: Page, s: Setting): Promise<number> {
  const n = (await settings(page, s.label, s.where, "list")).length; if (n !== 1) return -n;
  return js(page, `(() => { const e = document.querySelector("[data-t121-press]"); return e.matches("select") ? e.options.length : T121.choicesOf(e).length; })()`);
}
export async function choose(page: Page, s: Setting, i: number): Promise<void> {
  await settings(page, s.label, s.where, "list"); const e = page.locator("[data-t121-press]");
  if (await e.evaluate(x => x.matches("select"))) await e.selectOption({ index: i }); else { await js(page, `T121.press(T121.choicesOf(document.querySelector("[data-t121-press]"))[${i}])`); await page.locator("[data-t121-press]").click(); }
}
export async function fill(page: Page, s: Setting, value: string): Promise<void> {
  await go(page, s.where); const n = (await settings(page, s.label, s.where, "px")).length; if (n !== 1) throw new Error(`${s.key}: ${n} boxes ${s.label} in ${s.where}; its settings are ${j(await js(page, `T121.allNames(${j(s.where)})`))}`);
  const e = page.locator("[data-t121-press]"); await e.fill(value); await e.press("Tab");
}
export const drawn = (page: Page) => js<Drawing | null>(page, "T121.drawn()");
export const shows = async (page: Page) => (await drawn(page))?.words ?? [];
export async function section(page: Page, name: string): Promise<void> { await press(page, `T121.section(${j(name)})`, "section " + name); await leave(page); }
export interface Filter { kind: "list" | "bar"; options: string[]; value: string; rows: number; gaps: number[]; round: boolean; cut: string[] }
export const filter = (page: Page, kind: "activit" | "vertical") => js<Filter | null>(page, `T121.filter("${kind}")`);
export async function setFilter(page: Page, kind: "activit" | "vertical", word: string): Promise<void> {
  const f = await filter(page, kind); if (!f) throw new Error(`no filter with All ${kind}… in the library`);
  if (f.kind === "list") await page.locator("[data-t121-press]").selectOption({ label: word }); else await press(page, `T121.inBar("${kind}", ${j(word)})`, word); await leave(page);
}
export async function find(page: Page, words: string): Promise<void> { await js(page, "T121.press(T121.search())"); await page.locator("[data-t121-press]").pressSequentially(words); await page.waitForTimeout(500); }
export async function funnel(page: Page, name: string): Promise<void> {
  await js(page, "T121.press(T121.funnels())"); const e = page.locator("[data-t121-press]"); if (await e.evaluate(x => x.matches("select"))) await e.selectOption({ label: name }); else { await e.click(); await press(page, `T121.press(T121.q("[role=option], [role=menuitemradio], [role=menuitem]").find(e => T121.text(e) === ${j(name)}))`, name); }
}
export async function save(w: World): Promise<void> { await press(w.page, `T121.press(T121.q("button").find(e => T121.text(e) === "Save" && !e.closest("dialog, [role=dialog]")))`, "Save"); await quiet(w); }
/** Automatic or pressed writes of a funnel's theme since a place in the list; everything else that was written. */
export const themeWrites = (w: World, from = 0) => w.writes.slice(from).filter(x => x.path.includes(String(w.a.public_id)) && /theme/.test(x.path));
export const otherWrites = (w: World, from = 0) => w.writes.slice(from).filter(x => !(x.path.includes(String(w.a.public_id)) && /theme/.test(x.path))).map(x => `${x.method} ${x.path}`);
/** At 390 the settings start under the phone, which may stay on top: the first setting comes right below it. */
export async function toStart(page: Page): Promise<void> {
  if (page.viewportSize()!.width > 800) return;
  await js(page, `(() => { const f = T121.funnels(); f.scrollIntoView({ block: "start" }); const p = T121.phone(), top = f.getBoundingClientRect().top; if (p.high > 20 && p.bottom > top - 12) scrollBy(0, top - p.bottom - 24); })()`); await page.waitForTimeout(250);
}

// Breaks of the rows: the same reading must find the fault.
const rows: string[] = [];
export async function broken(row: string, what: string, put: () => Promise<unknown>, read: () => Promise<string[]>): Promise<void> {
  await put(); const red = await read(); if (!red.length) throw new Error(`${row}: the break stays unnoticed: ${what}`);
  rows.push(`${row} | ${what} | red: ${red[0]!.slice(0, 300)}`); const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `BROKEN-ROWS-${process.env.VITEST_WORKER_ID ?? 0}-${process.pid}.md`), rows.join("\n") + "\n"); }
}
/** One picture per row and width. */
export async function shot(page: Page, name: string): Promise<void> { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await page.screenshot({ path: join(dir, `${name}-${page.viewportSize()!.width}.png`) }).catch(() => {}); } }
export type { World };
