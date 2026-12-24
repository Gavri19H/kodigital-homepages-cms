// L1 (S2-3.4): lookCss, the only CSS writer for look values, and lookAttrs, the part-scope tag. Owner: "the sections
// are, in the CMS logic, a designless card, and the theme define the design language" — a role is a designless
// element; lookCss turns the design language stored for it into rules aimed at its elements, the same in all four
// drawing places. Pure table tests over synthetic role elements (only roles declared in SYN have elements):
// empty → ""; every value kind; every one of the 107 shape keys (enumerated from shape.v1.json read here) has a
// writer that changes the sheet; shape order (container before child); state rules (a state equal to the base is still
// written; each part of a comma-list pattern carries the root); one trailing @container desktop block after the
// `body:has(<scope>){container:lg-page / inline-size}` rule (so the page root answers it too); the part-scope
// two-selector form; the page element = the root (also under the shared root `:is(#lg-funnel-root,.lg-preview)` the
// places pass); the above_after @scope (X32: the element drawn right above, across wrappers; proven in Chromium); every declaration !important except place.layout's display, which is
// written on `:not([hidden])` without it (hidden parts keep hiding); invalid values skipped; CR-S3-1 chart colour properties; lookAttrs ids; funnelLooksOf;
// mergeThemeLooks (D9: the funnel's own value wins per key); partLookSheet. One sheet is read back through
// dyn-look-i4-four-places' lookDeclarations (imported at run time inside beforeAll, so its suites are not collected
// here). Element model v1 (draw-api §5): "frame"/"page" elements theme scope only, a pseudo-element written last, a
// `within` element under :where(<container>), ancestor-state patterns in both part forms; the two `within` precedence
// rules are proven with a real cascade (Playwright Chromium getComputedStyle; skipped where no browser is installed).
// `planted`: a writer copy with @media, a copy writing answer_text before answer_card, a merge where the saved
// theme wins, a writer copy without !important and one with display back under !important must be caught by the
// desktop, order, D9, !important and display checks; a writer that appends the state after the pseudo-element and one
// that writes the `within` container without :where must be caught by the pseudo check and the part-beats-theme case.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { THEME_RECORD_FONT_STACKS } from "../src/public/leadgen/designs/theme";
import { stepLabelColours } from "../src/public/leadgen/dynamic/l6/progress-colours";
import { LOOK_CSS_TABLE } from "../src/public/leadgen/look/css";
import { __parkLookExtrasForTests } from "../src/public/leadgen/look/extras";
import { LOOK_SCOPE, lookSideCss } from "../src/public/leadgen/look/css";
import {
  ROLES, funnelLooksOf, lookAttrs, lookCss, mergeThemeLooks, partLookSheet, themeLookSheet, validateLook,
  type LookCssOptions, type Looks, type RoleDef,
} from "../src/public/leadgen/look/index";

const API = fileURLToPath(new URL("..", import.meta.url));
const RAW = JSON.parse(readFileSync(join(API, "src/public/leadgen/look/shape.v1.json"), "utf8")) as {
  values: Record<string, unknown>;
  states: { names: string[]; values: Record<string, unknown> };
  motion: { phases: string[]; values: Record<string, unknown> };
  curve: unknown;
};

type I4 = typeof import("./dyn-look-i4-four-places.test");
let i4: I4;
beforeAll(async () => { i4 = await import("./dyn-look-i4-four-places.test"); }, 120_000);

const ROOT = "#lg-funnel-root";
/** The shared scope root every place passes (S2 lead review m3/F4). */
const SCOPE = ":is(#lg-funnel-root,.lg-preview)";
const SHIPPED = structuredClone(ROLES);
/** The shipped role files with every element removed: a role with no elements draws nothing. */
const STUBS = ROLES.map(def => ({ ...def, elements: [] }));
const BP = { desktopMin: "640px" };
const DESKTOP = "@container lg-page (min-width: 640px)";
const container = (scope: string) => `body:has(${scope}){container:lg-page / inline-size!important}`;
const CONTAINER = container(SCOPE);
/** Expected rule text: every declaration !important. */
const R = (sel: string, body: string) => `${sel}{${body.split(";").map(d => `${d}!important`).join(";")}}`;
/** Expected display rule (place.layout): on elements that are not [hidden], without !important. */
const D = (sel: string, display: string) => `${selectorList(sel).map(s => `${s}:not([hidden])`).join(",")}{display:${display}}`;
const CARD = ".lg-card-grid > .lg-card[data-lg-choice]";
const BTN = ".lg-answer-group > .lg-btn.lg-btn-answer[data-lg-choice]";
const TITLE = ".lg-card-title";
const H1 = "h1.lg-headline";
const PROGRESS_ROW = '.lg-frame-region.lg-frame-progress[data-frame-region="progress"]';
const SLOT = '.lg-frame-region[data-frame-region="section_slot"]';
const STANDALONE_CARD = ".lg-question-card:not(.lg-frame-region .lg-question-card)";
const TAG = '[data-lg-look="abc123abc123"]';
// X32: the @scope an above_after value is drawn in (look/css.ts afterScope) for the element selectors of the role
// before; IN: an element inside it (the root or below it).
const SHOWN = ":not([hidden],[type=hidden],script,style,template,:empty:not(img,input))";
const BOXES = ".lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice]";
const AT = (before: string) => {
  const r = `:is(${before})`, open = `:not(${BOXES})`, last = `:nth-last-child(1 of ${SHOWN})`;
  const prev = `:is(${r},*${open}:has(> ${r}${last},> *${last}${open} > ${r}${last}))${SHOWN}`;
  const hidden = ":is([hidden],[type=hidden],script,style,template,:empty:not(img,input))";
  return `@scope (${prev} + *,${prev} + ${hidden} + *,${prev} + .lg-label + *[data-l2-label=hidden],` +
    `${prev} + ${hidden} + .lg-label + *[data-l2-label=hidden]) ` +
    `to (:scope *:not(:nth-child(1 of ${SHOWN})),:scope > * > * > * > * > *,:scope :is(${BOXES}) *,:scope:is(${BOXES}) *)`;
};
const IN = (sel: string) => `${sel}:is(:scope,:scope *)`;

// Synthetic elements and states (draw-api §5 G1 selectors).
const SYN: Record<string, Partial<RoleDef>> = {
  page: { elements: [{ part: "page", selector: ROOT }] },
  progress_row: { elements: [{ part: "frame", selector: PROGRESS_ROW }] },
  progress_label: { elements: [{ part: "frame", selector: ".lg-progress-label", within: "progress_row" },
    { part: "frame", selector: "[data-lg-progress-label]", within: "progress_row" }] },
  column: { elements: [{ part: "frame", selector: SLOT }, { part: "frame", selector: STANDALONE_CARD }] },
  body_text: { elements: [{ part: "part-text", selector: ".lg-text" }] },
  info_card: { elements: [{ part: "part-info", selector: ".lg-info-grid > .lg-info-card" },
    { part: "part-info", selector: ".lg-info-row > .lg-info-card" }] },
  info_card_text: { elements: [{ part: "part-info", selector: ".lg-text", within: "info_card" }] },
  answer_tick: {
    elements: [{ part: "part-choice", selector: ".lg-card-check", pseudo: "::after" }, { part: "part-choice", selector: ".lg-check-badge" }],
    states: { picked: "&.lg-on, .lg-card.lg-selected .lg-check-badge" },
  },
  headline: { elements: [{ part: "part-headline", selector: H1 }] },
  answer_card: {
    elements: [{ part: "part-choice", selector: CARD }, { part: "part-choice", selector: BTN }],
    states: { picked: '&.lg-selected, &[aria-checked="true"]', hover: "&:hover", pressed: "&:active",
      off: '&[aria-disabled="true"]', wrong: ".lg-quiz-done &.lg-wrong" },
  },
  answer_text: { elements: [{ part: "part-choice", selector: TITLE }, { part: "part-choice", selector: BTN }], states: undefined },
  chart_label: { elements: [{ part: "part-bars-chart", selector: ".lg-chart-label" }] },
  chart_drawing: { elements: [{ part: "part-bars-chart", selector: ".lg-chart-bar" }] },
};
const roles: RoleDef[] = STUBS.map(r => ({ ...r, ...SYN[r.id] }));
const NO_SUB: RoleDef[] = roles.map(r => (r.id === "sub_line" ? { ...r, elements: [] } : r)); // sub_line undeclared, whatever its role file holds
const css = (looks: unknown, opts: LookCssOptions = {}, scope = SCOPE) =>
  lookCss(scope, looks as Looks, BP, { roles, ...opts });
const L = (v: unknown) => v as Looks;

// ---------------------------------------------------------------------------------------------------------------------
// Checkers (also run on the planted copies)
// ---------------------------------------------------------------------------------------------------------------------

/** Desktop rule form: exactly one @container lg-page block with the given min width, last in the sheet, right after
 *  the one `<scope>{container:lg-page / inline-size}` rule; no @media. */
function desktopProblems(sheet: string): string[] {
  const out: string[] = [];
  if (/@media\b/.test(sheet)) out.push("the sheet uses @media");
  const blocks = sheet.split("@container").length - 1;
  if (blocks !== 1) out.push(`${blocks} @container blocks, expected 1`);
  const at = sheet.indexOf(`${DESKTOP}{`);
  if (at < 0) out.push(`no "${DESKTOP}{" block`);
  else if (!sheet.endsWith("}}") || sheet.slice(at).split("{").length !== sheet.slice(at).split("}").length) out.push("the desktop block is not last");
  if (sheet.split("{container:").length !== 2 || !sheet.includes(CONTAINER + DESKTOP)) out.push("no single container rule right before the block");
  return out;
}

/** Every declaration of every rule ends with !important, except display (checked by displayProblems). */
function importantProblems(sheet: string): string[] {
  return [...sheet.matchAll(/\{([^{}]*)\}/g)].flatMap(([, body]) => body!.split(";"))
    .filter(d => !d.endsWith("!important") && !d.startsWith("display:")).map(d => `not !important: ${d}`);
}

function selectorList(prelude: string): string[] {
  return prelude.split(/,(?![^()]*\))(?![^[]*\])/).map(s => s.trim());
}
/** display (place.layout) only alone in a rule whose every selector ends with :not([hidden]) (before a pseudo-element),
 *  never !important: the
 *  hidden attribute and a script's inline display:none keep hiding a laid-out element. */
function displayProblems(sheet: string): string[] {
  const out: string[] = [];
  for (const [, prelude, body] of sheet.matchAll(/(?<=^|[{}])([^{}@]+)\{([^{}]*)\}/g)) {
    const decls = body!.split(";");
    if (!decls.some(d => d.startsWith("display:"))) continue;
    if (decls.length !== 1 || /important/.test(body!)) out.push(`display rule body ${body}`);
    out.push(...selectorList(prelude!).filter(sel => !/:not\(\[hidden\]\)(::before|::after)?$/.test(sel)).map(sel => `display on ${sel}`));
  }
  return out;
}

/** A pseudo-element is the last thing of every selector that has one (nothing appended after it). */
function pseudoProblems(sheet: string): string[] {
  const out: string[] = [];
  for (const [, prelude] of sheet.matchAll(/(?<=^|[{}])([^{}@]+)\{/g)) {
    for (const sel of selectorList(prelude!)) {
      const at = sel.search(/::(before|after)/);
      if (at >= 0 && !/::(before|after)$/.test(sel)) out.push(`after the pseudo-element: ${sel}`);
      if (at >= 0 && sel.indexOf("::", at + 2) >= 0) out.push(`two pseudo-elements: ${sel}`);
    }
  }
  return out;
}

/** Every selector of every rule (top-level comma list) starts with the scope root (the container rule: body:has(root)). */
function rootProblems(sheet: string, scope = SCOPE): string[] {
  const out: string[] = [];
  for (const [, prelude] of sheet.matchAll(/(?:^|[{}])([^{}@]+)\{/g)) {
    for (const sel of selectorList(prelude!)) if (!sel.startsWith(scope) && sel !== `body:has(${scope})`) out.push(sel);
  }
  return out;
}

/** Container before child: answer_card's rules come before answer_text's, and on their shared element (the plain answer
 *  button) the child's text colour wins (read back in cascade order by I4's lookDeclarations). */
function orderProblems(sheet: string, childInk: string): string[] {
  const out: string[] = [];
  const card = sheet.indexOf(`${SCOPE} ${CARD}{`), title = sheet.indexOf(`${SCOPE} ${TITLE}{`);
  if (card < 0 || title < 0 || card > title) out.push(`answer_card rule at ${card}, answer_text rule at ${title}`);
  const shared = i4.lookDeclarations(`<style>${sheet}</style>`, "answer_text", [BTN]).get(`answer_text: ${BTN}`) ?? "";
  if (!shared.includes(`color:${childInk.toLowerCase()}`)) out.push(`shared element draws ${shared}`);
  return out;
}

/** D9: per role and key the funnel's own value wins; the saved theme's other keys stay; inputs untouched. */
function d9Problems(merge: (saved?: Looks, funnel?: Looks) => Looks): string[] {
  const saved = L({ headline: { "text.size": 20, "text.colour": "#111111" }, answer_card: { "box.fill.colour": "#222222" },
    custom_styling: "saved" });
  const funnel = L({ headline: { "text.size": 24, "text.size@desktop": 30 }, page: { "box.fill.colour": "accent" },
    custom_styling: "funnel" });
  const before = JSON.stringify([saved, funnel]);
  const got = merge(saved, funnel);
  const want = {
    headline: { "text.size": 24, "text.colour": "#111111", "text.size@desktop": 30 },
    answer_card: { "box.fill.colour": "#222222" }, page: { "box.fill.colour": "accent" }, custom_styling: "funnel",
  };
  const out: string[] = [];
  if (JSON.stringify(sortKeys(got)) !== JSON.stringify(sortKeys(want))) out.push(`merged ${JSON.stringify(got)}`);
  if (JSON.stringify([saved, funnel]) !== before) out.push("an input was changed");
  return out;
}
const sortKeys = (v: unknown): unknown => v && typeof v === "object" && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys((v as Record<string, unknown>)[k])])) : v;

// ---------------------------------------------------------------------------------------------------------------------

// CR-S9-17: these cases start from "nothing registered"; real lanes register extras when the dyn lanes load.
let unpark = () => {};
beforeEach(() => { unpark = __parkLookExtrasForTests(); });
afterEach(() => unpark());
describe("lookCss (L1)", () => {
  it("keeps roles outside SYN empty and leaves the shipped registry intact", () => {
    for (const { id } of SHIPPED) {
      if (Object.hasOwn(SYN, id)) continue;
      const look = L({ [id]: { "text.size": 20 } });
      expect(roles.find(r => r.id === id)?.elements, id).toEqual([]);
      expect(css(look), id).toBe("");
      expect(lookAttrs({ look }, { roles }), id).toEqual({});
    }
    expect(ROLES).toEqual(SHIPPED);
  });

  it("draws X40 label colours within the progress row and X41 column padding on the synthetic frame", () => {
    for (const id of ["progress_row", "progress_label", "column"]) {
      const frames = SHIPPED.find(r => r.id === id)!.elements.filter(e => e.part === "frame");
      expect(frames.length, id).toBeGreaterThan(0);
      expect(roles.find(r => r.id === id)?.elements, id).toEqual(frames);
    }

    const label = { progress_label: { "text.colour": "#7A90AB" } };
    const row = `${SCOPE} :where(${PROGRESS_ROW})`;
    expect(css(label)).toBe(R(`${row} .lg-progress-label`, "color:#7A90AB;opacity:1") +
      R(`${row} [data-lg-progress-label]`, "color:#7A90AB;opacity:1"));
    const noRow = roles.map(r => r.id === "progress_row" ? { ...r, elements: [] } : r);
    expect(css(label, { roles: noRow })).toBe("");

    const stored = { column: { "box.pad.left": 20, "box.pad.right": 20 } };
    const padding = "padding-right:20px;padding-left:20px";
    expect(css(stored)).toBe(R(`${SCOPE} ${SLOT}`, padding) + R(`${SCOPE} ${STANDALONE_CARD}`, padding));
    const sides = lookSideCss(SCOPE, stored, BP, { roles });
    const card = `${SCOPE} :where(:is(${SLOT},${STANDALONE_CARD}) .lg-question-card)`;
    for (const side of ["left", "right"]) expect(sides).toContain(R(card, `margin-${side}:0`));
  });

  it("is empty when nothing is drawable, and never throws", () => {
    for (const looks of [{}, { custom_styling: "a{b:c}" }, { headline: {} }, { nope: { "text.size": 20 } }, null, undefined,
      42, "x", [], { headline: null }, { headline: [] }, { headline: "x" }]) {
      expect(css(looks), JSON.stringify(looks)).toBe("");
    }
    // A role file with no elements: nothing to aim at.
    expect(lookCss(SCOPE, L({ headline: { "text.size": 20 } }), BP, { roles: STUBS })).toBe("");
    expect(css({ sub_line: { "text.size": 20 } }, { roles: NO_SUB })).toBe("");
    // A stored solid fill type alone writes nothing of its own.
    expect(css({ headline: { "box.fill.type": "solid" } })).toBe("");
    expect(() => lookCss(SCOPE, L({ headline: { "text.size@desktop": 20 } }), undefined as never, { roles })).not.toThrow();
  });

  it("writes every value kind, every declaration !important", () => {
    const stack = THEME_RECORD_FONT_STACKS.Inter;
    const cases: [Record<string, unknown>, string, string?][] = [
      [{ "text.colour": "accent" }, "color:var(--lg-dyn-role-accent)"],
      [{ "text.colour": "#2A6B4C" }, "color:#2A6B4C"],
      [{ "text.colour": "#2A6B4C80" }, "color:#2A6B4C80"],
      [{ "text.font": "Inter" }, `font-family:${stack}`],
      [{ "text.size": 19 }, "font-size:19px"],
      [{ "text.weight": 700 }, "font-weight:700"],
      [{ "text.letter_spacing": -0.5 }, "letter-spacing:-0.5px"],
      [{ "text.line_height": "1.3x" }, "line-height:1.3"],
      [{ "text.line_height": "24px" }, "line-height:24px"],
      [{ "text.case": "upper" }, "text-transform:uppercase"],
      [{ "text.case": "lower" }, "text-transform:lowercase"],
      [{ "text.case": "title" }, "text-transform:capitalize"],
      [{ "text.case": "none" }, "text-transform:none"],
      [{ "text.italic": true }, "font-style:italic"],
      [{ "text.italic": false }, "font-style:normal"],
      [{ "text.decoration": "strike" }, "text-decoration-line:line-through"],
      [{ "text.decoration": "underline" }, "text-decoration-line:underline"],
      [{ "text.align": "center" }, "text-align:center"],
      [{ "size.width": "fill" }, "width:100%"],
      [{ "size.width": "auto" }, "width:auto"],
      [{ "size.width": "50%" }, "width:50%"],
      [{ "size.width": "320px" }, "width:320px"],
      [{ "size.height": "80px" }, "height:80px"],
      [{ "size.min_height": 47 }, "min-height:47px"],
      [{ "size.max_width": 613 }, "max-width:613px"],
      [{ "box.fill.colour": "card_background" }, "background-color:var(--lg-dyn-role-card_background)"],
      [{ "box.fill.type": "gradient", "box.fill.colour": "#111111", "box.fill.colour2": "accent", "box.fill.angle": 45 },
        "background-color:#111111;background-image:linear-gradient(45deg, #111111, var(--lg-dyn-role-accent))"],
      [{ "box.fill.type": "gradient" }, "background-image:linear-gradient(180deg, transparent, transparent)"],
      [{ "box.overlay.colour": "#000000", "box.overlay.direction": "bottom" },
        "--lg-look-overlay-colour:#000000;--lg-look-overlay-direction:bottom"],
      [{ "box.border.width": 3, "box.border.colour": "border", "box.border.style": "dashed" },
        "border-width:3px;border-color:var(--lg-dyn-role-border);border-style:dashed"],
      [{ "box.corners.tl": 20, "box.corners.all": 8 }, "border-radius:8px;border-top-left-radius:20px"],
      [{ "box.corners.br": 4, "box.corners.bl": 5, "box.corners.tr": 6 },
        "border-top-right-radius:6px;border-bottom-right-radius:4px;border-bottom-left-radius:5px"],
      [{ "box.shadow.y": 4, "box.shadow.colour": "#00000033" }, "box-shadow:0px 4px 0px 0px #00000033"],
      [{ "box.shadow.blur": 8 }, "box-shadow:0px 0px 8px 0px currentColor"],
      [{ "box.shadow.x": 1, "box.shadow.y": 2, "box.shadow.blur": 3, "box.shadow.spread": -1, "box.shadow.colour": "text_primary" },
        "box-shadow:1px 2px 3px -1px var(--lg-dyn-role-text_primary)"],
      [{ "box.pad.top": 21, "box.pad.right": 1, "box.pad.bottom": 2, "box.pad.left": 3 },
        "padding-top:21px;padding-right:1px;padding-bottom:2px;padding-left:3px"],
      [{ "place.above": 17, "place.below": -15, "place.left": 1, "place.right": 2 },
        "margin-top:17px;margin-bottom:-15px;margin-left:1px;margin-right:2px"],
      [{ "place.layout": "stack" }, "flex-direction:column", "flex"],
      [{ "place.layout": "row" }, "flex-direction:row", "flex"],
      [{ "place.layout": "grid", "place.columns": 3, "place.gap": 13, "place.align": "center" },
        "align-items:center;gap:13px;grid-template-columns:repeat(3,minmax(0,1fr))", "grid"],
    ];
    for (const [look, body, display] of cases) {
      expect(validateLook({ headline: look }, "theme"), JSON.stringify(look)).toEqual([]);
      const sheet = css({ headline: look });
      expect(sheet, JSON.stringify(look)).toBe(R(`${SCOPE} ${H1}`, body) + (display ? D(`${SCOPE} ${H1}`, display) : ""));
      expect(importantProblems(sheet)).toEqual([]);
      expect(displayProblems(sheet)).toEqual([]);
    }
  });

  it("every one of the 107 shape keys has a writer that changes the sheet", () => {
    // The table covers exactly the shape's value, state and motion lists.
    // text.balance is v2's (c890cd907: balanced lines), not in shape.v1.json.
    expect(LOOK_CSS_TABLE.values.flatMap(e => e.keys).sort()).toEqual([...Object.keys(RAW.values), "text.balance"].sort());
    // text_weight is v2's (506e21763: the picked and the coming progress step), not in shape.v1.json.
    expect(Object.keys(LOOK_CSS_TABLE.states).sort()).toEqual([...Object.keys(RAW.states.values), "text_weight"].sort());
    expect(Object.keys(LOOK_CSS_TABLE.motion).sort()).toEqual(Object.keys(RAW.motion.values).sort());
    const keys = [
      ...Object.keys(RAW.values).map(k => [k.replace("<role>", "headline"), RAW.values[k]] as const),
      ...RAW.states.names.flatMap(n => Object.entries(RAW.states.values).map(([v, s]) => [`state.${n}.${v}`, s] as const)),
      ...RAW.motion.phases.flatMap(p => Object.entries(RAW.motion.values).map(([v, s]) => [`motion.${p}.${v}`, s] as const)),
    ];
    expect(keys).toHaveLength(107);
    // Parts of the gradient are drawn with the gradient type.
    const context = (key: string): Record<string, unknown> =>
      key === "box.fill.colour2" || key === "box.fill.angle" ? { "box.fill.type": "gradient" } : {};
    const missing: string[] = [];
    for (const [key, spec] of keys) {
      const value = sample(spec);
      const look = { ...context(key), [key]: value };
      expect(validateLook({ answer_card: look }, "theme"), `${key}=${JSON.stringify(value)}`).toEqual([]);
      const sheet = css({ answer_card: look });
      if (sheet === css({ answer_card: context(key) })) missing.push(key);
      missing.push(...[...importantProblems(sheet), ...displayProblems(sheet), ...rootProblems(sheet)].map(p => `${key}: ${p}`));
      // and its desktop twin goes into the desktop block
      if (!css({ answer_card: { [`${key}@desktop`]: value, ...context(key) } }).includes(DESKTOP)) missing.push(`${key}@desktop`);
    }
    expect(missing).toEqual([]);
  });

  it("writes roles in shape order: a container's rules before its child's, so the child wins on a shared element", () => {
    const sheet = css({ answer_text: { "text.colour": "#222222" }, answer_card: { "text.colour": "#111111", "box.fill.colour": "#EEEEEE" } });
    expect(sheet).toBe(R(`${SCOPE} ${CARD}`, "background-color:#EEEEEE;color:#111111") +
      R(`${SCOPE} ${BTN}`, "background-color:#EEEEEE;color:#111111") +
      R(`${SCOPE} ${TITLE}`, "color:#222222") + R(`${SCOPE} ${BTN}`, "color:#222222"));
    expect(orderProblems(sheet, "#222222")).toEqual([]);
    // Shape order overall: page, headline, chart_label, chart_drawing, answer_card.
    const all = css({ answer_card: { "text.size": 11 }, headline: { "text.size": 12 }, page: { "text.size": 13 },
      chart_drawing: { "text.size": 14 }, chart_label: { "text.size": 15 } });
    const at = [SCOPE, `${SCOPE} ${H1}`, `${SCOPE} .lg-chart-label`, `${SCOPE} .lg-chart-bar`, `${SCOPE} ${CARD}`].map(sel => all.indexOf(`${sel}{`));
    expect(at.every(i => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it("writes base rules, then one rule per state (also a state equal to the base), then the motion properties", () => {
    const sheet = css({ answer_card: {
      "motion.out.curve": "ease-in", "motion.in.type": "fade", "motion.in.duration_ms": 300, "motion.in.delay_ms": 50,
      "motion.in.distance": -12, "motion.in.curve": [0.2, 0, 0.2, 1],
      "state.hover.fill": "#111111", "box.fill.colour": "#111111",
      "state.picked.fill": "brand_primary", "state.picked.border_colour": "#123456", "state.picked.border_width": 2,
      "state.picked.shadow": { x: 0, y: 2, blur: 6, spread: 0, colour: "#00000040" }, "state.picked.text_colour": "#FFFFFF",
      "state.picked.opacity": 0.83, "state.picked.scale": 1.02, "state.picked.tick": "show", "state.picked.time_ms": 200,
      "state.picked.curve": "ease-out", "state.off.shadow": "none", "state.wrong.opacity": 0.5,
    } });
    const both = (suffix: string) => `${SCOPE} ${CARD}${suffix},${SCOPE} ${BTN}${suffix}`;
    expect(sheet).toBe(
      R(`${SCOPE} ${CARD}`, "background-color:#111111") + R(`${SCOPE} ${BTN}`, "background-color:#111111") +
      // A comma-list pattern: each part gets the element and the root.
      R(`${SCOPE} ${CARD}.lg-selected,${SCOPE} ${CARD}[aria-checked="true"],${SCOPE} ${BTN}.lg-selected,${SCOPE} ${BTN}[aria-checked="true"]`,
        "background-color:var(--lg-dyn-role-brand_primary);border-color:#123456;border-width:2px;box-shadow:0px 2px 6px 0px #00000040;" +
        "color:#FFFFFF;opacity:0.83;transform:scale(1.02);--lg-look-tick:show;transition-duration:200ms;transition-timing-function:ease-out") +
      R(both(":hover"), "background-color:#111111") +
      R(both('[aria-disabled="true"]'), "box-shadow:none") +
      // A pattern whose "&" is not first still starts with the root.
      R(`${SCOPE} .lg-quiz-done ${CARD}.lg-wrong,${SCOPE} .lg-quiz-done ${BTN}.lg-wrong`, "opacity:0.5") +
      R(`${SCOPE} ${CARD},${SCOPE} ${BTN}`, "--lg-look-motion-in-type:fade;--lg-look-motion-in-distance:-12px;" +
        "--lg-look-motion-in-duration_ms:300ms;--lg-look-motion-in-delay_ms:50ms;--lg-look-motion-in-curve:cubic-bezier(0.2,0,0.2,1);" +
        "--lg-look-motion-out-curve:ease-in"));
    expect(rootProblems(sheet)).toEqual([]);
    expect(rootProblems(`${SCOPE} .a.x, .b.x{c:d!important}`)).toEqual([".b.x"]);
    // A state the role has no pattern for is not drawable.
    expect(css({ answer_text: { "state.picked.fill": "#111111" } })).toBe("");
    // Part scope: every part of the pattern, in both part forms, carries the root.
    const part = css({ answer_card: { "state.picked.opacity": 0.5 } }, { partScope: TAG });
    expect(part.startsWith(`${SCOPE} .lg-card-grid${TAG} > .lg-card[data-lg-choice].lg-selected,` +
      `${SCOPE} ${TAG} ${CARD}.lg-selected,${SCOPE} .lg-card-grid${TAG} > .lg-card[data-lg-choice][aria-checked="true"],` +
      `${SCOPE} ${TAG} ${CARD}[aria-checked="true"],`)).toBe(true);
    expect(rootProblems(part)).toEqual([]);
  });

  it("puts every @desktop key into ONE trailing @container lg-page block after the container rule; never @media", () => {
    const sheet = css({
      headline: { "text.size@desktop": 27, "text.size": 19, "state.hover.text_colour@desktop": "#6E2C91" },
      answer_card: { "text.colour@desktop": "#6E2C91", "state.hover.fill@desktop": "#111111", "motion.in.type@desktop": "slide" },
    });
    expect(desktopProblems(sheet)).toEqual([]);
    expect(sheet).toBe(`${R(`${SCOPE} ${H1}`, "font-size:19px")}${CONTAINER}${DESKTOP}{${R(`${SCOPE} ${H1}`, "font-size:27px")}` +
      R(`${SCOPE} ${CARD}`, "color:#6E2C91") + R(`${SCOPE} ${BTN}`, "color:#6E2C91") +
      R(`${SCOPE} ${CARD}:hover,${SCOPE} ${BTN}:hover`, "background-color:#111111") +
      `${R(`${SCOPE} ${CARD},${SCOPE} ${BTN}`, "--lg-look-motion-in-type:slide")}}`);
    // No @desktop key: no container rule (pages without one keep their bytes).
    expect(css({ headline: { "text.size": 19 } })).not.toContain("container");
    // A desktop-only look is the container rule and the block; a desktop rule that rewrites a whole property keeps
    // the mobile parts.
    expect(css({ headline: { "text.size@desktop": 27 } })).toBe(`${CONTAINER}${DESKTOP}{${R(`${SCOPE} ${H1}`, "font-size:27px")}}`);
    const composite = css({ headline: {
      "box.shadow.x": 2, "box.shadow.y": 4, "box.shadow.colour": "#000000", "box.shadow.blur@desktop": 12,
      "box.corners.all": 8, "box.corners.tl": 20, "box.corners.all@desktop": 12,
      "box.fill.type": "gradient", "box.fill.colour": "#111111", "box.fill.colour2": "#222222", "box.fill.colour@desktop": "#333333",
    } });
    expect(composite.slice(composite.indexOf(DESKTOP))).toBe(`${DESKTOP}{${R(`${SCOPE} ${H1}`, "background-color:#333333;" +
      "background-image:linear-gradient(180deg, #333333, #222222);border-radius:12px;border-top-left-radius:20px;" +
      "box-shadow:2px 4px 12px 0px #000000")}}`);
    expect(desktopProblems(composite)).toEqual([]);
    expect(importantProblems(composite)).toEqual([]);
    // The container rule is written once per sheet, on the scope given.
    expect(css({ headline: { "text.size@desktop": 27 } }, {}, ROOT)).toBe(
      `${container(ROOT)}${DESKTOP}{${R(`${ROOT} ${H1}`, "font-size:27px")}}`);
    // No usable desktop width: no block, no container rule (mobile rules unchanged).
    expect(lookCss(SCOPE, L({ headline: { "text.size": 19, "text.size@desktop": 27 } }), { desktopMin: "x{}" }, { roles }))
      .toBe(R(`${SCOPE} ${H1}`, "font-size:19px"));
  });

  it("part scope: two selectors per element (tagged root = the element's first compound, or an ancestor)", () => {
    const sheet = css({ answer_card: { "box.fill.colour": "#111111", "state.hover.fill": "#222222" },
      answer_text: { "text.size": 15 }, custom_styling: "x" }, { partScope: TAG });
    const card = [`${SCOPE} .lg-card-grid${TAG} > .lg-card[data-lg-choice]`, `${SCOPE} ${TAG} ${CARD}`];
    const btn = [`${SCOPE} .lg-answer-group${TAG} > .lg-btn.lg-btn-answer[data-lg-choice]`, `${SCOPE} ${TAG} ${BTN}`];
    const title = [`${SCOPE} ${TITLE}${TAG}`, `${SCOPE} ${TAG} ${TITLE}`];
    expect(sheet).toBe(R(card.join(","), "background-color:#111111") + R(btn.join(","), "background-color:#111111") +
      R([...card, ...btn].map(s => `${s}:hover`).join(","), "background-color:#222222") +
      R(title.join(","), "font-size:15px") + R(btn.join(","), "font-size:15px"));
    expect(importantProblems(sheet)).toEqual([]);
    expect(rootProblems(sheet)).toEqual([]);
  });

  it("writes the page element as the root itself (shared :is root and a plain root)", () => {
    const look = { page: { "box.fill.colour": "page_background", "text.size@desktop": 18 } };
    const body = "background-color:var(--lg-dyn-role-page_background)";
    expect(css(look)).toBe(`${R(SCOPE, body)}${CONTAINER}${DESKTOP}{${R(SCOPE, "font-size:18px")}}`);
    expect(css(look, {}, ROOT)).toBe(`${R(ROOT, body)}${container(ROOT)}${DESKTOP}{${R(ROOT, "font-size:18px")}}`);
    const fill = { page: { "box.fill.colour": "page_background" } };
    expect(css(fill, {}, `.lg-shell ${ROOT}`)).toBe(R(`.lg-shell ${ROOT}`, body));
    expect(css(fill, {}, '[data-funnel-design="d"]')).toBe(R(`[data-funnel-design="d"] ${ROOT}`, body));
    // An element whose first compound is one of the root's alternatives starts at the root.
    const column = roles.map(r => r.id === "column" ? { ...r, elements: [{ part: "frame", selector: `${ROOT} > main.lg-content` }] } : r);
    expect(lookCss(SCOPE, L({ column: { "box.pad.top": 4 } }), BP, { roles: column })).toBe(R(`${SCOPE} > main.lg-content`, "padding-top:4px"));
    expect(lookCss(":where(.a,#lg-funnel-root)", L(fill), BP, { roles })).toBe(R(":where(.a,#lg-funnel-root)", body));
    expect(css({ headline: { "text.size": 19 } }, {}, '[data-funnel-design="d"]')).toBe(R(`[data-funnel-design="d"] ${H1}`, "font-size:19px"));
    // A "page" element is theme scope only: nothing with a part scope.
    expect(css(fill, { partScope: TAG })).toBe("");
    // The page element given as the shared root itself (draw-api §5) is the root too.
    const asRoot = roles.map(r => r.id === "page" ? { ...r, elements: [{ part: "page", selector: SCOPE }] } : r);
    expect(lookCss(SCOPE, L(fill), BP, { roles: asRoot })).toBe(R(SCOPE, body));
  });

  it("an element laid out by place.layout keeps hiding when it has [hidden] (display only on :not([hidden]), no !important)", () => {
    const sheet = css({ answer_card: { "place.layout": "row", "place.gap": 8, "place.layout@desktop": "grid" } });
    expect(sheet).toBe(R(`${SCOPE} ${CARD}`, "gap:8px;flex-direction:row") + D(`${SCOPE} ${CARD}`, "flex") +
      R(`${SCOPE} ${BTN}`, "gap:8px;flex-direction:row") + D(`${SCOPE} ${BTN}`, "flex") +
      `${CONTAINER}${DESKTOP}{${D(`${SCOPE} ${CARD}`, "grid")}${D(`${SCOPE} ${BTN}`, "grid")}}`);
    expect(displayProblems(sheet)).toEqual([]);
    expect(importantProblems(sheet)).toEqual([]);
    expect(sheet).not.toMatch(/display:[^;}]*!important/);
    // No selector writes display on a [hidden] element; every display selector excludes it.
    for (const [, prelude] of sheet.matchAll(/(?:^|[{}])([^{}@]+)\{display:/g)) {
      for (const sel of selectorList(prelude!)) expect(sel.endsWith(":not([hidden])"), sel).toBe(true);
    }
    const part = css({ answer_card: { "place.layout": "stack" } }, { partScope: TAG });
    expect(part).toContain(D(`${SCOPE} .lg-card-grid${TAG} > .lg-card[data-lg-choice],${SCOPE} ${TAG} ${CARD}`, "flex"));
    expect(displayProblems(part)).toEqual([]);
  });

  it("the page role's @desktop rule sits under a body container, so the root answers the query", () => {
    const sheet = css({ page: { "text.size@desktop": 18, "box.pad.top@desktop": 4 } });
    expect(sheet).toBe(`body:has(${SCOPE}){container:lg-page / inline-size!important}${DESKTOP}{${R(SCOPE, "padding-top:4px;font-size:18px")}}`);
    // The container is body (an ancestor of the root), never the root itself.
    expect(sheet).not.toContain(`${SCOPE}{container:`);
    expect(desktopProblems(sheet)).toEqual([]);
  });

  it("place.above_after.<role> is an @scope rule after the element's own place.above (X32: the element drawn right above)", () => {
    const sheet = css({ answer_card: { "place.above_after.headline": 24, "place.above": 10, "place.above_after.sub_line": 5 } }, { roles: NO_SUB });
    expect(sheet).toBe(R(`${SCOPE} ${CARD}`, "margin-top:10px") + R(`${SCOPE} ${BTN}`, "margin-top:10px") +
      `${AT(H1)}{${R(`${IN(`${SCOPE} ${CARD}`)},${IN(`${SCOPE} ${BTN}`)}`, "margin-top:24px")}}`);
    expect(css({ headline: { "place.above_after.answer_card": -8 } })).toBe(
      `${AT(`${CARD},${BTN}`)}{${R(IN(`${SCOPE} ${H1}`), "margin-top:-8px")}}`);
    expect(css({ headline: { "place.above_after.headline": 3 } }, { partScope: TAG })).toBe(
      `${AT(H1)}{${R(`${IN(`${SCOPE} ${H1}`)}${TAG},${SCOPE} ${TAG} ${IN(H1)}`, "margin-top:3px")}}`);
  });

  it("skips a value that fails validateLook and keeps the rest", () => {
    const look = { "text.size": 999, "text.colour": "red", "text.bogus": 1, "text.weight": 450, "text.letter_spacing": 1.3,
      "text.font": "Comic Sans", "size.width": "fill%", "box.fill.colour@desktop": "#12345", "state.hover.nope": 1 };
    expect(css({ headline: look })).toBe(R(`${SCOPE} ${H1}`, "letter-spacing:1.3px"));
    expect(css({ headline: { "text.size": 999 } })).toBe("");
  });

  it("writes the chart colours as --lg-dyn-visuals-* in the same rule (CR-S3-1)", () => {
    // S0-0167: the box behind the chart is painted only beside a colour of the words or a gradient (dyn-look-p01-chart-box).
    expect(css({ chart_drawing: { "box.fill.colour": "accent" } })).toBe(R(`${SCOPE} .lg-chart-bar`, "--lg-dyn-visuals-fill:var(--lg-dyn-role-accent)"));
    expect(css({ chart_drawing: { "box.fill.colour": "accent", "box.border.colour": "#112233", "text.colour": "#000000" } })).toBe(
      R(`${SCOPE} .lg-chart-bar`, "background-color:var(--lg-dyn-role-accent);--lg-dyn-visuals-fill:var(--lg-dyn-role-accent);" +
        "border-color:#112233;--lg-dyn-visuals-line:#112233;color:#000000"));
    expect(css({ chart_label: { "text.colour": "#445566", "box.fill.colour": "#000000", "text.colour@desktop": "#778899" } })).toBe(
      R(`${SCOPE} .lg-chart-label`, "background-color:#000000;color:#445566;--lg-dyn-visuals-labels:#445566") +
      `${CONTAINER}${DESKTOP}{${R(`${SCOPE} .lg-chart-label`, "color:#778899;--lg-dyn-visuals-labels:#778899")}}`);
    expect(css({ headline: { "box.fill.colour": "accent", "text.colour": "accent" } })).not.toContain("--lg-dyn-visuals");
    expect(css({ chart_drawing: { "text.size": 12 } })).not.toContain("--lg-dyn-visuals");
  });

  it("reads back through I4's lookDeclarations: role selectors found, scope root dropped, places compare equal", () => {
    const look = { answer_card: { "box.fill.colour": "#13579B", "box.fill.colour@desktop": "#6E2C91", "state.picked.opacity": 0.83 },
      page: { "box.fill.colour": "#13579B" } };
    const read = (scope: string, role: string, sels: string[]) => i4.lookDeclarations(`<style>${css(look, {}, scope)}</style>`, role, sels);
    const page = read(SCOPE, "answer_card", [CARD, BTN]);
    expect(Object.fromEntries(page)).toEqual({
      [`answer_card: ${CARD}`]: "background-color:#13579b!important",
      [`answer_card: ${BTN}`]: "background-color:#13579b!important",
      [`answer_card: ${CARD}.lg-selected`]: "opacity:0.83!important",
      [`answer_card: ${CARD}[aria-checked="true"]`]: "opacity:0.83!important",
      [`answer_card: ${BTN}.lg-selected`]: "opacity:0.83!important",
      [`answer_card: ${BTN}[aria-checked="true"]`]: "opacity:0.83!important",
      [`answer_card: ${DESKTOP} ${CARD}`]: "background-color:#6e2c91!important",
      [`answer_card: ${DESKTOP} ${BTN}`]: "background-color:#6e2c91!important",
    });
    const canvas = read('[data-funnel-design="default-funnel"]', "answer_card", [CARD, BTN]);
    expect(i4.declarationDifferences({ page, canvas })).toEqual([]);
    // The page rule: found under a plain root by the element selector, under the shared root only by the root itself
    // (the container rule is on body, not on the root).
    const root = "background-color:#13579b!important";
    expect(Object.fromEntries(read(ROOT, "page", [ROOT]))).toEqual({ [`page: ${ROOT}`]: root });
    expect(read(SCOPE, "page", [ROOT]).size).toBe(0);
    expect(Object.fromEntries(read(SCOPE, "page", [SCOPE]))).toEqual({ [`page: ${SCOPE}`]: root });
  });
});

describe("element model v1 (L1)", () => {
  const CHECK = ".lg-card-check", BADGE = ".lg-check-badge";
  it("a pseudo-element is written last, in base, sibling, state, display and desktop rules", () => {
    const sheet = css({ answer_tick: { "box.fill.colour": "#111111", "place.above_after.headline": 6, "place.layout": "row",
      "state.picked.fill": "#222222", "box.fill.colour@desktop": "#333333" } });
    expect(sheet).toBe(R(`${SCOPE} ${CHECK}::after`, "background-color:#111111;flex-direction:row") +
      `${SCOPE} ${CHECK}:not([hidden])::after{display:flex}` +
      R(`${SCOPE} ${BADGE}`, "background-color:#111111;flex-direction:row") + `${SCOPE} ${BADGE}:not([hidden]){display:flex}` +
      `${AT(H1)}{${R(`${IN(`${SCOPE} ${CHECK}`)}::after,${IN(`${SCOPE} ${BADGE}`)}`, "margin-top:6px")}}` +
      R(`${SCOPE} ${CHECK}.lg-on::after,${SCOPE} ${BADGE}.lg-on,${SCOPE} .lg-card.lg-selected ${BADGE}`, "background-color:#222222") +
      `${CONTAINER}${DESKTOP}{${R(`${SCOPE} ${CHECK}::after`, "background-color:#333333")}${R(`${SCOPE} ${BADGE}`, "background-color:#333333")}}`);
    expect(pseudoProblems(sheet)).toEqual([]);
    expect(displayProblems(sheet)).toEqual([]);
  });

  it("an ancestor-state pattern is written for the element it ends with, in theme scope and in both part forms", () => {
    const theme = css({ answer_tick: { "state.picked.opacity": 0.5 } });
    expect(theme).toBe(R(`${SCOPE} ${CHECK}.lg-on::after,${SCOPE} ${BADGE}.lg-on,${SCOPE} .lg-card.lg-selected ${BADGE}`, "opacity:0.5"));
    const part = css({ answer_tick: { "state.picked.opacity": 0.5 } }, { partScope: TAG });
    expect(part).toBe(R([
      `${SCOPE} ${CHECK}${TAG}.lg-on::after`, `${SCOPE} ${TAG} ${CHECK}.lg-on::after`,
      `${SCOPE} ${BADGE}${TAG}.lg-on`, `${SCOPE} ${TAG} ${BADGE}.lg-on`,
      // the tag on the pattern's FIRST compound (form 1), or in front (form 2)
      `${SCOPE} .lg-card.lg-selected${TAG} ${BADGE}`, `${SCOPE} ${TAG} .lg-card.lg-selected ${BADGE}`,
    ].join(","), "opacity:0.5"));
    expect(rootProblems(part)).toEqual([]);
    expect(pseudoProblems(part)).toEqual([]);
  });

  it("a within element: :where(<each container element>) <selector>; frame/page elements only in theme scope", () => {
    const sheet = css({ info_card_text: { "text.colour": "#222222", "state.hover.text_colour": "#000000" } });
    expect(sheet).toBe(R(`${SCOPE} :where(.lg-info-grid > .lg-info-card) .lg-text`, "color:#222222") +
      R(`${SCOPE} :where(.lg-info-row > .lg-info-card) .lg-text`, "color:#222222"));
    const part = css({ info_card_text: { "text.colour": "#222222" } }, { partScope: TAG });
    expect(part).toBe(R(`${SCOPE} :where(.lg-info-grid > .lg-info-card)${TAG} .lg-text,${SCOPE} ${TAG} :where(.lg-info-grid > .lg-info-card) .lg-text`,
      "color:#222222") + R(`${SCOPE} :where(.lg-info-row > .lg-info-card)${TAG} .lg-text,${SCOPE} ${TAG} :where(.lg-info-row > .lg-info-card) .lg-text`,
      "color:#222222"));
    // A frame element next to a part element in one role: both in theme scope, only the part one with a part scope.
    const mixed = roles.map(r => r.id === "header_row" ? { ...r, elements: [{ part: "frame", selector: ".lg-frame-header" },
      { part: "part-header", selector: ".lg-header-bar" }] } : r);
    expect(lookCss(SCOPE, L({ header_row: { "box.pad.top": 2 } }), BP, { roles: mixed })).toBe(
      R(`${SCOPE} .lg-frame-header`, "padding-top:2px") + R(`${SCOPE} .lg-header-bar`, "padding-top:2px"));
    expect(lookCss(SCOPE, L({ header_row: { "box.pad.top": 2 } }), BP, { roles: mixed, partScope: TAG })).toBe(
      R(`${SCOPE} .lg-header-bar${TAG},${SCOPE} ${TAG} .lg-header-bar`, "padding-top:2px"));
    expect(lookAttrs({ look: L({ header_row: { "box.pad.top": 2 } }) }, { roles: mixed.map(r => r.id === "header_row"
      ? { ...r, elements: r.elements.filter(e => e.part === "frame") } : r) })).toEqual({});
  });
});

// The two `within` precedence rules of CR-S4-2, in a real cascade: the theme sheet then the part sheet, as the places
// write them, on one tiny page; colours read with getComputedStyle.
const hasBrowser = existsSync(chromium.executablePath());
let browser: Browser | undefined;
afterAll(async () => { await browser?.close(); });
async function computed(sheets: string, ids: string[]): Promise<Record<string, string>> {
  browser ??= await chromium.launch();
  const page = await browser.newPage();
  try {
    await page.setContent(`<!doctype html><style>.lg-card-check::after{content:""}</style><style>${sheets}</style>
      <body><div id="lg-funnel-root">
        <p class="lg-text" id="plain">plain</p>
        <div class="lg-info-grid"><div class="lg-info-card" ${TAG.slice(1, -1)}><p class="lg-text" id="inner">inner</p></div></div>
        <div class="lg-card lg-selected"><span class="lg-check-badge" id="badge">b</span></div>
        <span class="lg-card-check lg-on" id="check">c</span>
      </div></body>`);
    // A page-side expression (this program has no DOM types): the computed colour per "<id>" or "<id>::<pseudo>".
    return await page.evaluate(`Object.fromEntries(${JSON.stringify(ids)}.map(id => { const [el, pseudo] = id.split("::");
      return [id, getComputedStyle(document.getElementById(el), pseudo ? "::" + pseudo : null).color]; }))`) as Record<string, string>;
  } finally { await page.close(); }
}
const RGB = { "#111111": "rgb(17, 17, 17)", "#222222": "rgb(34, 34, 34)", "#333333": "rgb(51, 51, 51)", "#444444": "rgb(68, 68, 68)" };
const themeWithin = () => css({ body_text: { "text.colour": "#111111" }, info_card_text: { "text.colour": "#222222" } });
const partPlain = () => css({ body_text: { "text.colour": "#333333" } }, { partScope: TAG });
/** Part-beats-theme: a part's plain-role value beats the theme's `within` value on the same element. */
async function partBeatsTheme(theme: string): Promise<string[]> {
  const got = await computed(theme + partPlain(), ["inner"]);
  return got.inner === RGB["#333333"] ? [] : [`inner text draws ${got.inner}, the part's value is ${RGB["#333333"]}`];
}

describe.skipIf(!hasBrowser)("within precedence in a real cascade (Chromium)", () => {
  it("at the same level the within role beats the plain role on the same element", async () => {
    expect(await computed(themeWithin(), ["plain", "inner"])).toEqual({ plain: RGB["#111111"], inner: RGB["#222222"] });
  }, 60_000);

  it("a part-level plain role beats a theme within role", async () => {
    expect(await partBeatsTheme(themeWithin())).toEqual([]);
  }, 60_000);

  it("the pseudo picked rule and the ancestor-state picked rule apply", async () => {
    const sheet = css({ answer_tick: { "state.picked.text_colour": "#444444" } });
    expect(await computed(sheet, ["check::after", "badge"])).toEqual({ "check::after": RGB["#444444"], badge: RGB["#444444"] });
  }, 60_000);

  it("planted: a writer that writes the within container without :where is caught by the part-beats-theme case", async () => {
    const noWhere = themeWithin().replace(/:where\(([^()]*)\) /g, "$1 ");
    expect(noWhere).not.toBe(themeWithin());
    expect((await partBeatsTheme(noWhere)).length).toBeGreaterThan(0);
  }, 60_000);
});

// X40: the steps script dims a step label with no colour of its own (stepLabelColours → inline opacity 0.6). Before X34
// the frame's upcoming colour undimmed it; since X34 that colour is progress_label text.colour, so the look's colour
// rule also draws the label at full opacity. Drawn with the script's own inline style, in the progress row.
async function upcomingOpacity(sheet: string): Promise<string> {
  browser ??= await chromium.launch();
  const page = await browser.newPage();
  const ink = stepLabelColours(false, "#7a90ab");
  try {
    await page.setContent(`<!doctype html><style>${sheet}</style><body><div id="lg-funnel-root">
      <div class="lg-frame-region lg-frame-progress" data-frame-region="progress"><div data-lg-progress-label id="up"
      style="color:${ink.color};opacity:${ink.opacity}">YOUR BODY</div></div></div></body>`);
    return await page.evaluate(`getComputedStyle(document.getElementById("up")).opacity`) as string;
  } finally { await page.close(); }
}

describe.skipIf(!hasBrowser)("X40 upcoming step label (Chromium)", () => {
  it("a stored progress_label colour draws the upcoming label at full opacity; without one it stays dimmed", async () => {
    expect(stepLabelColours(false, "#7a90ab").opacity).toBe("0.6");
    const sheet = css({ progress_label: { "text.colour": "#7A90AB" } });
    expect(await upcomingOpacity(sheet)).toBe("1");
    expect(await upcomingOpacity(css({ progress_label: { "text.size": 10 } }))).toBe("0.6");
    expect(css({ headline: { "text.colour": "#7A90AB" } })).not.toContain("opacity");
    // Planted: the colour rule without its opacity leaves the label dimmed.
    expect(await upcomingOpacity(sheet.replace(/;opacity:1!important/g, ""))).toBe("0.6");
  }, 60_000);
});

// X41: the design's question card cancels .lg-content's side padding with negative side margins (default-funnel
// styles.ts). A column with stored side padding zeroes the padding of the wrappers inside it, so it zeroes that
// card's side margins too: else the card sticks out past the column by the padding it cancelled (round 3, card 005).
describe.skipIf(!hasBrowser)("X41 column side padding and the question card (Chromium)", () => {
  const page = `<style>body{margin:0} .lg-content{padding:0 24px} .lg-question-card{background:#fff;margin:0 -24px}
    h1{margin:0}</style><div class="lg-frame-region" data-frame-region="section_slot" id="slot" style="width:430px;margin-left:100px;box-sizing:border-box">
    <main class="lg-content"><section><div class="lg-question-card" id="qc"><h1 class="lg-headline" id="hl">a</h1></div></section></main></div>`;
  const boxes = async (sheet: string) => {
    browser ??= await chromium.launch();
    const p = await browser.newPage();
    try {
      await p.setContent(`<!doctype html><style>${sheet}</style><body><div id="lg-funnel-root">${page}</div></body>`);
      return await p.evaluate(`Object.fromEntries(["slot", "qc", "hl"].map(id => { const r = document.getElementById(id).getBoundingClientRect();
        return [id, [Math.round(r.left), Math.round(r.width)]]; }))`) as Record<string, [number, number]>;
    } finally { await p.close(); }
  };
  const both = (looks: unknown) => css(looks) + lookSideCss(SCOPE, L(looks), BP);
  const stored = { column: { "box.pad.left": 20, "box.pad.right": 20 } };
  it("the card and its headline sit inside the column's stored padding; without it the card fills the column", async () => {
    expect(await boxes(both({}))).toEqual({ slot: [100, 430], qc: [100, 430], hl: [100, 430] });
    expect(await boxes(both(stored))).toEqual({ slot: [100, 430], qc: [120, 390], hl: [120, 390] });
    // Planted: the side zeroes without the card's margins: the card sticks out 24 px past the padding on each side.
    const planted = both(stored).replace(/[^{}]*\.lg-question-card\)\{margin-(left|right):0!important\}/g, "");
    expect(planted).not.toBe(both(stored));
    expect((await boxes(planted)).qc).toEqual([96, 438]);
  }, 60_000);
  it("round 5: a stored column fill is the box; the card inside draws no fill of its own", async () => {
    const fillOf = async (sheet: string) => {
      browser ??= await chromium.launch();
      const p = await browser.newPage();
      try {
        await p.setContent(`<!doctype html><style>${sheet}</style><body><div id="lg-funnel-root">${page}</div></body>`);
        return await p.evaluate(`getComputedStyle(document.getElementById("qc")).backgroundColor`) as string;
      } finally { await p.close(); }
    };
    expect(await fillOf(both(stored))).toBe("rgb(255, 255, 255)");
    const filled = both({ column: { ...stored.column, "box.fill.colour": "#EEEEEE" } });
    expect(await fillOf(filled)).toBe("rgba(0, 0, 0, 0)");
    // Planted: without the rule the card's own white covers the column's stored fill.
    expect(await fillOf(filled.replace(/[^{}]*\.lg-question-card\)\{background:none!important\}/, ""))).toBe("rgb(255, 255, 255)");
  }, 60_000);
});

// X41 (d): round 3, card 005: an empty subheadline (its own 30 px bottom margin) and a question label the answer
// group hides (data-l2-label=hidden) sit between the headline and the answer cards. answer_card's
// place.above_after.headline is drawn there: X32 skips both and the empty one's margin is no part of the gap.
describe.skipIf(!hasBrowser)("X41 above_after past an empty element and a hidden label (Chromium)", () => {
  const style = `<style>body{margin:0} h1{margin:0 0 9px;line-height:32px} .lg-subheadline{margin:0 0 30px}
    .lg-card-grid{display:grid;margin-top:18px} .lg-card{display:block;padding:6px;margin:0}
    .lg-label:has(+[data-l2-label=hidden]){position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden}</style>`;
  const page = (label: boolean) => `${style}<h1 class="lg-headline" id="hl">a</h1><p class="lg-subheadline"></p>` +
    `${label ? `<span class="lg-label">Activity level</span>` : ""}<div class="lg-card-grid"${label ? " data-l2-label=hidden" : ""}>` +
    `<button class="lg-card" data-lg-choice id="c1">x</button></div>`;
  const gap = async (sheet: string, label = true) => {
    browser ??= await chromium.launch();
    const p = await browser.newPage();
    try {
      await p.setContent(`<!doctype html><style>${sheet}</style><body><div id="lg-funnel-root">${page(label)}</div></body>`);
      return await p.evaluate(`Math.round(document.getElementById("c1").getBoundingClientRect().top - document.getElementById("hl").getBoundingClientRect().bottom)`) as number;
    } finally { await p.close(); }
  };
  const both = (looks: unknown) => css(looks) + lookSideCss(SCOPE, L(looks), BP);
  const stored = { answer_card: { "place.above_after.headline": 20 } };
  it("draws the stored 20 past both (30 without it), and past the empty element alone", async () => {
    expect(await gap(both({}))).toBe(30);
    expect(await gap(both(stored))).toBe(20);
    expect(await gap(both({}), false)).toBe(30);
    expect(await gap(both(stored), false)).toBe(20);
    // Planted: an X32 that does not skip the hidden label keeps the design's 30.
    const planted = both(stored).replaceAll(".lg-label + ", ".lg-nolabel + ");
    expect(planted).not.toBe(both(stored));
    expect(await gap(planted)).toBe(30);
  }, 60_000);
});

describe("I4 planted flow on a lookCss sheet (headline with its 3.5a element)", () => {
  // dyn-look-i4-four-places' planted cases draw this exact look with the shipped headline role; until slice 3.5a gives
  // it its element they get "" (nothing drawable). Same steps here with the element, so the writer side is proven now.
  const sheet = () => lookCss(ROOT, L({ headline: { "text.letter_spacing": 1.3, "text.colour": "#2A6B4C", "text.letter_spacing@desktop": 2.1 } }),
    BP, { roles });
  it("a canvas writer that drops letter spacing is reported", () => {
    const page = i4.lookDeclarations(`<style>${sheet()}</style>`, "headline", [H1]);
    expect(page.size).toBeGreaterThan(0);
    expect(i4.declarationDifferences({ page, canvas: i4.lookDeclarations(`<div></div><style>${sheet()}</style>`, "headline", [H1]) })).toEqual([]);
    const dropped = sheet().replace(/letter-spacing\s*:[^;}]*;?/g, "");
    const found = i4.declarationDifferences({ page, canvas: i4.lookDeclarations(`<style>${dropped}</style>`, "headline", [H1]) });
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(p => p.includes("letter-spacing"))).toBe(true);
  });
  it("a place missing the desktop block is reported", () => {
    const page = i4.lookDeclarations(`<style>${sheet()}</style>`, "headline", [H1]);
    const cut = sheet().slice(0, sheet().indexOf("@container lg-page"));
    const found = i4.declarationDifferences({ page, preview: i4.lookDeclarations(`<style>${cut}</style>`, "headline", [H1]) });
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(p => p.includes("@container lg-page") && p.includes("preview draws nothing"))).toBe(true);
  });
});

describe("lookAttrs (L1)", () => {
  const look = L({ headline: { "text.size": 19, "text.colour": "#111111" } });
  it("is {} without a drawable look, else one stable data-lg-look id", () => {
    expect(lookAttrs({}, { roles })).toEqual({});
    expect(lookAttrs({ look: L({}) }, { roles })).toEqual({});
    expect(lookAttrs({ look: L({ sub_line: { "text.size": 19 } }) }, { roles: NO_SUB })).toEqual({});
    expect(lookAttrs({ look: L({ headline: { "text.size": 999 } }) }, { roles })).toEqual({});
    expect(lookAttrs(null as never, { roles })).toEqual({});
    // Roles with no elements: every node keeps its bytes.
    expect(lookAttrs({ look }, { roles: STUBS })).toEqual({});
    const node = { type: "QuestionHeadline", look };
    const id = lookAttrs(node, { roles })["data-lg-look"];
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    expect(lookAttrs(structuredClone(node), { roles })).toEqual({ "data-lg-look": id });
    const other = { type: "Text", look: L({ headline: { "text.colour": "#111111", "text.size": 19 } }) };
    expect(lookAttrs(other, { roles })).toEqual({ "data-lg-look": id });
    expect(lookAttrs({ look: L({ headline: { "text.size": 20, "text.colour": "#111111" } }) }, { roles })["data-lg-look"]).not.toBe(id);
  });
});

describe("funnelLooksOf, mergeThemeLooks, themeLookSheet, partLookSheet (L1)", () => {
  it("funnelLooksOf reads theme_json.looks beside theme_id or inside an inline theme", () => {
    const looks = { headline: { "text.size": 20 } };
    const cases: [unknown, unknown][] = [
      [null, undefined], [undefined, undefined], ["", undefined], ["not json", undefined], [42, undefined],
      ['{"theme_id":"t"}', undefined], [{ theme_id: "t" }, undefined], [{ theme_id: "t", looks: "x" }, undefined],
      [{ theme_id: "t", looks: [] }, undefined], ["[]", undefined],
      [JSON.stringify({ theme_id: "t", looks, engine: "dyn" }), looks], [{ theme_id: "t", looks }, looks],
      [{ dyn: { palette: {} }, looks }, looks], [JSON.stringify({ dyn: {}, looks }), looks],
    ];
    for (const [input, want] of cases) expect(funnelLooksOf(input), JSON.stringify(input)).toEqual(want);
  });

  it("mergeThemeLooks: per role and key the funnel's own value wins (D9); themeLookSheet draws the merge", () => {
    expect(d9Problems(mergeThemeLooks)).toEqual([]);
    expect(mergeThemeLooks()).toEqual({});
    expect(mergeThemeLooks(L({ headline: { "text.size": 1 } }))).toEqual({ headline: { "text.size": 1 } });
    const saved = L({ headline: { "text.size": 20, "text.colour": "#111111" } });
    const funnel = L({ headline: { "text.size": 24 } });
    expect(themeLookSheet(SCOPE, { saved, funnel }, BP, { roles })).toBe(R(`${SCOPE} ${H1}`, "font-size:24px;color:#111111"));
    expect(themeLookSheet(SCOPE, { saved, funnel }, BP, { roles })).toBe(css(mergeThemeLooks(saved, funnel)));
    expect(themeLookSheet(SCOPE, {}, BP, { roles })).toBe("");
  });

  it("partLookSheet walks children, writes each drawable look once under its tag", () => {
    const a = L({ headline: { "text.size": 19 } });
    const b = L({ answer_text: { "text.colour": "#222222" } });
    const nodes = [
      { type: "QuestionHeadline", look: a },
      { type: "Stack", children: [{ type: "Text", look: structuredClone(a) }, { type: "Row", children: [{ type: "X", look: b }] }] },
      { type: "Text", look: L({ sub_line: { "text.size": 3 } }) }, { type: "Text" }, null, "x",
    ];
    const idA = lookAttrs({ look: a }, { roles })["data-lg-look"]!, idB = lookAttrs({ look: b }, { roles })["data-lg-look"]!;
    const sheet = partLookSheet(SCOPE, nodes, BP, { roles: NO_SUB });
    expect(sheet).toBe(css(a, { partScope: `[data-lg-look="${idA}"]` }) + css(b, { partScope: `[data-lg-look="${idB}"]` }));
    expect(sheet.split(`[data-lg-look="${idA}"]`)).toHaveLength(3);
    expect(partLookSheet(SCOPE, nodes, BP, { roles: STUBS })).toBe("");
    for (const bad of [null, undefined, "x", 1, {}]) expect(partLookSheet(SCOPE, bad, BP, { roles })).toBe("");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Planted (green = the check catches the violation)
// ---------------------------------------------------------------------------------------------------------------------

describe("planted", () => {
  it("a writer copy that puts desktop keys in @media is caught by the desktop check", () => {
    const sheet = css({ headline: { "text.size": 19, "text.size@desktop": 27 } });
    const media = sheet.replace("@container lg-page (min-width:", "@media (min-width:");
    expect(desktopProblems(sheet)).toEqual([]);
    expect(desktopProblems(media).length).toBeGreaterThan(0);
  });

  it("a writer copy that writes answer_text before answer_card is caught by the order check", () => {
    const look = { answer_text: { "text.colour": "#222222" }, answer_card: { "text.colour": "#111111" } };
    const childFirst = css({ answer_text: look.answer_text }) + css({ answer_card: look.answer_card });
    expect(orderProblems(css(look), "#222222")).toEqual([]);
    expect(orderProblems(childFirst, "#222222").length).toBeGreaterThan(0);
  });

  it("a merge copy where the saved theme wins is caught by the D9 check", () => {
    expect(d9Problems((saved, funnel) => mergeThemeLooks(funnel, saved)).length).toBeGreaterThan(0);
  });

  it("a writer copy that puts display back under !important is caught by the display check", () => {
    const sheet = css({ headline: { "place.layout": "grid", "text.size": 19 } });
    expect(displayProblems(sheet)).toEqual([]);
    const important = sheet.replace(/display:([^;}]*)\}/g, "display:$1!important}");
    expect(important).not.toBe(sheet);
    expect(displayProblems(important).length).toBeGreaterThan(0);
    const merged = sheet.replace(`}${SCOPE} ${H1}:not([hidden]){display:grid}`, ";display:grid!important}");
    expect(merged).not.toBe(sheet);
    expect(displayProblems(merged).length).toBeGreaterThan(0);
  });

  it("a writer that appends the state after the pseudo-element is caught by the pseudo check", () => {
    const sheet = css({ answer_tick: { "state.picked.fill": "#222222" } });
    expect(pseudoProblems(sheet)).toEqual([]);
    const late = sheet.replace(".lg-on::after", "::after.lg-on");
    expect(late).not.toBe(sheet);
    expect(pseudoProblems(late).length).toBeGreaterThan(0);
  });

  it("a writer copy without !important is caught by the !important check", () => {
    const sheet = css({ answer_card: { "text.size": 19, "state.hover.fill": "#111111", "text.size@desktop": 27 } });
    expect(importantProblems(sheet)).toEqual([]);
    expect(importantProblems(sheet.replaceAll("!important", "")).length).toBeGreaterThan(0);
  });
});

/** A valid sample value for a shape spec (stored string forms for oneOf with `stored`). */
function sample(spec: unknown, stored = false): unknown {
  if (spec === "colour") return "#13579B";
  if (spec === "font") return "Inter";
  if (spec === "bool") return true;
  if (spec === "curve") return "ease-in";
  const s = spec as Record<string, unknown>;
  if (Array.isArray(s.enum)) return s.enum.at(-1);
  const [lo, hi] = (s.px ?? s.int ?? s.num ?? s.pct ?? [0, 0]) as [number, number];
  const step = typeof s.step === "number" ? s.step : undefined;
  const n = step ? lo + step * Math.round((hi - lo) / 2 / step) : Math.round(Math.min(Math.max(7, lo), hi));
  const num = Number(n.toFixed(4));
  if (s.px) return stored ? `${num}px` : num;
  if (s.pct) return stored ? `${num}%` : num;
  if (s.num) return stored ? `${num}${String(s.unit ?? "")}` : num;
  if (s.int) return num;
  if (Array.isArray(s.oneOf)) return sample(s.oneOf[0], typeof s.stored === "string");
  return null;
}

// X30 named residual (S0; look/css.ts SKIP): the zero on the element before a spaced one skips a question label
// (.lg-label, visually hidden over a choice group with choice_look label:hidden). A CSS selector cannot tell whether that
// label is shown, so past a SHOWN label it also zeroes the margin of the element before the label. This test pins the
// ceiling: when the selector learns to skip only a hidden label, it fails and the residual comment goes too.
describe("X30 residual: a shown question label", () => {
  it("the zero before a spaced answer card reaches past a question label, shown or not", () => {
    const css = lookSideCss(LOOK_SCOPE, mergeThemeLooks({ answer_card: { "place.above": 17 } } as Looks), { desktopMin: "1024px" });
    const past = css.split("}").filter(r => /:has\(\+ :is\([^{]*\.lg-label,[^{]*\) \+ /.test(r) && r.endsWith("{margin-bottom:0!important"));
    expect(past.length, "a margin-bottom zero past any question label").toBeGreaterThan(0);
  });
});

// S0 X32 (CONTRACT §7): place.above_after.<role> is the gap below the element drawn right above, across wrappers
// (never past a shown element, never into a box), drawn as an @scope; read back in Chromium on a tiny page.
describe.skipIf(!hasBrowser)("X32: place.above_after follows the drawn order (Chromium)", () => {
  const look = { answer_card: { "place.above": 10, "place.above_after.headline": 24 } };
  const card = (id: string) => `<div class="lg-card" data-lg-choice id="${id}">x</div>`;
  const body = `<h1 class="lg-headline">a</h1><div class="lg-card-grid">${card("opens")}${card("second")}</div>
    <h1 class="lg-headline">a</h1><span class="lg-label"></span><div class="lg-card-grid">${card("past_empty_label")}</div>
    <h1 class="lg-headline">a</h1><span class="lg-label">Pick one</span><div class="lg-card-grid">${card("after_label")}</div>
    <div><h1 class="lg-headline">a</h1></div><div class="lg-card-grid">${card("after_wrapper")}</div>
    <div class="lg-card-grid"><span>shown</span>${card("not_first")}</div>`;
  const ids = ["opens", "second", "past_empty_label", "after_label", "after_wrapper", "not_first"];
  async function margins(sheet: string): Promise<Record<string, string>> {
    browser ??= await chromium.launch();
    const page = await browser.newPage();
    try {
      await page.setContent(`<!doctype html><style>${sheet}</style><body><div id="lg-funnel-root">${body}</div></body>`);
      return await page.evaluate(`Object.fromEntries(${JSON.stringify(ids)}.map(id => [id, getComputedStyle(document.getElementById(id)).marginTop]))`) as Record<string, string>;
    } finally { await page.close(); }
  }
  it("draws below a headline drawn right above: across the grid it opens, past an empty label, after a wrapper ending with it", async () => {
    expect(await margins(css(look))).toEqual({ opens: "24px", second: "10px", past_empty_label: "24px", after_label: "10px",
      after_wrapper: "24px", not_first: "10px" });
  }, 60_000);
  // S0 (X32 condition): a browser without @scope (Safari < 17.4, Chrome < 118) skips every @scope block. With both
  // sheets drawn (lookCss + lookSideCss) on a page with built-in spacing (margins, flex and grid gaps) and every
  // @scope block removed, each box sits exactly where it sits when the value is not stored: no overlap, no collapse.
  it("fallback: without @scope the page draws as if the above_after values were not stored", async () => {
    const page = `<style>#lg-funnel-root{display:flex;flex-direction:column;row-gap:12px} h1{margin:0 0 16px}
      .lg-card-grid,.lg-answer-group{display:flex;flex-direction:column;gap:9px} .lg-card{padding:6px}</style>
      <h1 class="lg-headline" id="h1">a</h1><h1 class="lg-headline" id="h2">b</h1>
      <div class="lg-card-grid" id="grid">${card("c1")}${card("c2")}</div>
      <div class="lg-answer-group"><h1 class="lg-headline" id="h3">c</h1><button class="lg-btn lg-btn-answer" data-lg-choice id="b1">x</button></div>
      <p id="end">end</p>`;
    const at = ["h1", "h2", "grid", "c1", "c2", "h3", "b1", "end"];
    const both = (looks: unknown) => css(looks) + lookSideCss(SCOPE, L(looks), BP, { roles });
    const tops = async (sheet: string) => {
      browser ??= await chromium.launch();
      const p = await browser.newPage();
      try {
        await p.setContent(`<!doctype html><style>${sheet}</style><body><div id="lg-funnel-root">${page}</div></body>`);
        return await p.evaluate(`Object.fromEntries(${JSON.stringify(at)}.map(id => [id, Math.round(document.getElementById(id).getBoundingClientRect().top)]))`) as Record<string, number>;
      } finally { await p.close(); }
    };
    // Every @scope block cut out, as such a browser drops the at-rule with its block.
    const dropScope = (sheet: string) => {
      let out = "", i = 0;
      for (let at = sheet.indexOf("@scope", i); at >= 0; at = sheet.indexOf("@scope", i)) {
        let j = sheet.indexOf("{", at);
        for (let depth = 0; j < sheet.length; j++) if (sheet[j] === "{") depth++; else if (sheet[j] === "}" && --depth === 0) break;
        out += sheet.slice(i, at);
        i = j + 1;
      }
      return out + sheet.slice(i);
    };
    // No place.above here: its own zeroes (X30) would hide a stray above_after zero left outside the @scope blocks.
    const stored = { headline: { "place.above_after.headline": 7 }, answer_card: { "place.above_after.headline": 24 } };
    const without = {};
    const full = both(stored);
    expect(dropScope(full)).not.toBe(full);
    const fallback = await tops(dropScope(full));
    expect(fallback).toEqual(await tops(both(without)));
    // The full sheets do draw the values (so the fallback is not equal by accident).
    expect(await tops(full)).not.toEqual(fallback);
  }, 60_000);
  it("planted: a drawing limited to the element's own row (X29's sibling rule) misses the grid it opens", async () => {
    const sheet = css(look);
    const limited = sheet.replaceAll(" to (:scope *:not(", " to (:scope *,:scope *:not(");
    expect(limited).not.toBe(sheet);
    expect((await margins(limited)).opens).toBe("10px");
  }, 60_000);
});
