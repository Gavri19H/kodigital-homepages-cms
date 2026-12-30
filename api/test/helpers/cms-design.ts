// @ts-nocheck -- `measure` runs inside the page, and this build has no DOM types; what is exported below stays typed for the tests.
// cms-design.ts: the eleven design rules of the CMS (contract 31.8, DESIGN.md) as measurements, written once for every test.
// It only measures: `judge` reads one region of a page that stands there now and says what breaks a rule. What to open, which
// settings are common and which names must be there, says the test. Calibrated: nothing on the approved page, the known faults on the old panel.
import type { Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Finding = { rule: string; says: string };
export type Region = {
  /** CSS of the part of the page that is judged: the side panel, the top bar, a menu. */
  root: string;
  /** Where the content of the operator stands (names, texts, pictures, swatches): not judged for words and colours. */
  content?: string;
  /** Operator text to omit from word counts only, including inside a label. */
  authoredText?: string;
  /** Explicit markers on lists of operator-supplied names. Fixed choices never inherit this exception. */
  ownList?: string;
  /** This region is itself an action menu, including menus without an ARIA role. */
  menu?: boolean;
  /** Compare visible column titles and values, including gaps between adjacent columns. */
  tables?: boolean;
  /** Apply the inspector's painted-neighbour limits within this region. */
  panelSpacing?: boolean;
  /** The tabs that must be there, in this order. */
  tabs?: readonly string[];
  tabsAt?: string;
  /** The region must end inside the window. */
  fits?: boolean;
};

/** Everything inside the page is ES2020 without helpers: it is sent over as text. */
function measure(o: Region): Finding[] {
  const out: { rule: string; says: string }[] = [], say = (rule: string, says: string) => { if (!out.some(f => f.rule === rule && f.says === says)) out.push({ rule, says }); };
  const R = document.querySelector(o.root) as HTMLElement | null;
  // The editor owns both rows. The selector still identifies the row when
  // every tab (or the row itself) is missing.
  const editorTabs = o.tabs && (R?.closest(".lg-qtabs, .lg-qgroups, .lg-qrow") ||
    /\.lg-q(?:groups?|row|tabs?)\b/.test(o.root + " " + (o.tabsAt ?? "")) ||
    o.tabs.join("|") === "Screens|Look|Logic|Data|Launch");
  if (!R) return [{ rule: editorTabs ? "Funnel editor" : "Clear", says: `nothing stands at ${o.root}` }];
  const hex = (c: string) => { const m = c.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/); return !m || m[4] === "0" ? "" : "#" + [m[1], m[2], m[3]].map(v => Math.round(Number(v)).toString(16).padStart(2, "0")).join(""); };
  const box = (e: Element) => e.getBoundingClientRect();
  const fullyClipped = (e: Element) => {
    const s = getComputedStyle(e);
    // Only the one-value inset applies to all four sides. A 50% top inset alone leaves half visible.
    return /^inset\((?:50|100)%\)$/.test(s.clipPath) || s.clip === "rect(0px, 0px, 0px, 0px)";
  };
  const seen = (e: Element) => {
    if (!(e as HTMLElement).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = box(e);
    return r.width > 1 && r.height > 1 && !fullyClipped(e);
  };
  const mine = (e: Element) => !!o.content && !!e.closest(o.content);
  const dot = (e: Element) => box(e).width <= 8 && box(e).height <= 8 && parseFloat(getComputedStyle(e).borderTopLeftRadius) > 0 && parseFloat(getComputedStyle(e).fontSize) === 0; // the orange dot of unsaved changes
  const all = [...R.querySelectorAll("*")].filter(e => seen(e) && !e.closest("svg *, option, script, style") && !dot(e));
  const own = (e: Element) => e.matches("input[type=button]") ? (e as HTMLInputElement).value.trim() :
    [...e.childNodes].filter(n => n.nodeType === 3).map(n => (n as Text).data).join(" ").replace(/\s+/g, " ").trim();
  const menuEntry = (e: Element) => e.matches("[role=menuitem], [role=menuitemradio], [role=menuitemcheckbox]") ||
    e.matches("input[type=button], input[type=submit], button, a, [role=button]") && (o.menu || !!e.closest("[role=menu], .builder-pop, .menu"));
  const authored = (e: Element) => o.authoredText && e.matches(o.authoredText);
  const whole = (e: Element, plain = false): string => authored(e) ? "" : [...e.childNodes].map(n => n.nodeType === 3 ? (n as Text).data : n.nodeType === 1 && !(n as Element).matches("select, textarea, button, svg, .inp, .segA") && seen(n as Element) && !(plain && hex(getComputedStyle(n as Element).color) === "#8a93a3") ? whole(n as Element, plain) : "").join(" ").replace(/\s+/g, " ").trim();
  const words = (t: string) => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
  const LOOK_TAB = "[data-look-tab-toggle]"; // a tab of the look panel; its word stands in a label inside it
  const name = (e: Element) => (own(e) || e.matches(LOOK_TAB) && e.textContent!.trim() || e.getAttribute("aria-label") || e.getAttribute("placeholder") || (e as HTMLInputElement).value || e.tagName.toLowerCase()).slice(0, 40);
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;
  const px = (v: string) => Math.round(parseFloat(v) * 2) / 2;

  // Words
  const isLabel = (e: Element) => e.matches("label, legend, summary, .form-label, .lbl, [data-design=label]");
  // A message under a box starts at the box's left edge (27 Dec: 7 px beside it, missed by eye on thirty pictures).
  for (const e of all) {
    if (mine(e) || !e.matches("[role=alert], [role=status], .alert, .form-error") || !(e as HTMLElement).innerText.trim()) continue;
    const s = getComputedStyle(e);
    if (!["", "#ffffff"].includes(hex(s.backgroundColor)) || /right|center|end/.test(s.textAlign)) continue;
    let up = e.previousElementSibling;
    while (up && !seen(up)) up = up.previousElementSibling;
    const boxes = "input:not([type=hidden], [type=checkbox], [type=radio], [type=button]), select, textarea";
    const field = up && (up.matches(boxes) ? up : [...up.querySelectorAll(boxes)].find(seen));
    if (!field) continue;
    const line = document.createRange(); line.selectNodeContents(e);
    const off = Math.round(line.getBoundingClientRect().left - box(field).left);
    if (off && Math.abs(off) < 16) say("Look", `"${(e as HTMLElement).innerText.trim().slice(0, 40)}" starts ${off} px beside its box`);
  }
  // Every refusal looks the same, whatever screen it stands on (27 Dec: black 13, black 11 and grey 11 in one panel, red elsewhere).
  const refusal = /(Try again|Reload the page|reload, then save again)\.$|^(Enter a |Six digits, like|Like #|Not (saved|changed|loaded)\b)/;
  for (const e of all) {
    const t = own(e), s = getComputedStyle(e);
    if (mine(e) || !refusal.test(t) || e.closest("button, label, h1, h2, h3")) continue;
    if (hex(s.color) !== "#c0392b" || !near(px(s.fontSize), 11.5) || Number(s.fontWeight) !== 600) say("Look", `refusal "${t.slice(0, 40)}" in ${hex(s.color)} ${px(s.fontSize)}px/${s.fontWeight} instead of #c0392b 11.5px/600`);
  }
  // "when" marks a condition on a row. A column heading can use the same word.
  for (const e of all) {
    if (mine(e) || own(e).toLowerCase() !== "when" || e.closest("th, [role=columnheader], caption")) continue;
    const s = getComputedStyle(e), ink = hex(s.color), ground = hex(s.backgroundColor);
    if (ink !== "#5b3fd6" || ground !== "#efeaff") say("Look", `"when" in ${ink} on ${ground || "nothing"} instead of #5b3fd6 on #efeaff`);
  }
  for (const e of all) {
    if (mine(e) || authored(e) || e.matches("input:not([type=button]), select, textarea")) continue;
    const t = (isLabel(e) ? whole(e, true) : own(e)).replace(/"[^"]*"|“[^”]*”/g, "…"); // words in quotation marks are the person's own
    if (menuEntry(e) && words(t) > 3) say("Words", `menu entry of ${words(t)} words: ${t}`);
    if (!t) continue;
    const caption = e.closest("[data-insp-entry=part-answers-table]") && e.matches("summary,[data-insp-fold],[data-design=fold]") ?
      t.replace(/^(Answer (?:details|style)): .+$/i, "$1") : t;
    const savedNames = e.closest("[data-insp-entry=part-question-group] :is([data-insp-control$='/saves-to'],[data-insp-control$='/save-the-answer-as'])") && !isLabel(e) && !e.closest("button,select,textarea,input");
    if (savedNames) continue // the operator's field names can wrap
    if (isLabel(e) && words(caption) > 3) say("Words", `label of ${words(t)} words: ${t}`);
    else if (e.matches("[role=tab]") && words(t) > 3) say("Words", `tab of ${words(t)} words: ${t}`);
    else if (words(t) > 12) say("Words", `a paragraph of ${words(t)} words: ${t.slice(0, 60)}`);
    // A placed screen's own name can wrap while its actions are open. It isn't a hint.
    else if (words(caption) > 3 && !e.matches("button, input[type=button], a, b, [role=tab], [data-sec-chip] .lg-sc-name")) {
      // Its own words only: a button beside a refusal stands a pixel lower and is no second line.
      const range = document.createRange();
      const lines = new Set([...e.childNodes].filter(n => n.nodeType === 3 && n.textContent!.trim()).flatMap(n => {
        range.selectNodeContents(n);
        return [...range.getClientRects()].map(r => Math.round(r.top));
      })).size;
      if (lines > (e.closest("[role=alert]") ? 2 : 1)) say("Words", `a hint on ${lines} lines: ${t.slice(0, 60)}`);
    }
    if ((isLabel(e) || e.matches(".hint, .form-hint, [data-design=hint]")) && /\b[a-z]+_[a-z_]+\b|\bundefined\b|\[object|\bnull\b/.test(t)) say("Words", `a name from inside the program: ${t.slice(0, 40)}`);
  }

  for (const e of all) if (!mine(e) && e.matches(".hint, .form-hint, [data-design=hint]") && e.nextElementSibling?.matches(".hint, .form-hint, [data-design=hint]")) say("Words", `two hints in one group: ${name(e)}`);

  // Look: font, sizes, corners and colours of the approved page
  const COLOURS = ["#edf0f4", "#d4dae4", "#ffffff", "#e4e8ef", "#e1e6ee", "#eef1f6", "#1a1f36", "#6b7486", "#8a93a3", "#1b3a5c", "#eaf0f6", "#2a5d93", "#1f8a5b", "#e3f4ec", "#5b3fd6", "#efeaff", "#cfd6e1", "#f7f9fc", "#d6dde8", "#2a3346", "#cbd8e7", "#dfe5ee", "#f3f6fa", "#e6eaf0", "#dfe7f1", "#c0392b", "#cfe0f2", "#e3dbff", "#141b2b", "#f6f3ff", "#c9bdf7", "#f1fbf6", "#bfe3d2", "#2a8c6a"];
  const WARNING = { words: "#8a5a00", ground: "#fbf1dc" }; // the one warning colour of the CMS (S0-0563): no line, no other place
  const SIZES: Record<string, [number[], number[]]> = { timeline: [[11], [400]], tab: [[11, 12], [500, 600, 700]], choice: [[10.5], [600]], button: [[11.5], [600]], box: [[11.5], [400]], number: [[11, 11.5, 12.5], [400, 700]], row: [[9.5, 11.5], [400, 600, 700]], link: [[11, 11.5], [600]], "": [[8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13], [400, 500, 600, 700]], tile: [[10.5], [400, 600]], label: [[10.5, 11.5], [400, 600]], head: [[9.5], [700]] };
  // A whole row that switches: its words left, the switch drawn at its right end.
  const drawn = (e: Element) => { const a = getComputedStyle(e, "::after"); return e.matches("button[role=switch]") && near(parseFloat(a.width), 26) && near(parseFloat(a.height), 15); };
  // Screens buttons can have the same border as an input. Classify by action first.
  const boardAction = (e: Element) => e.matches("button, a, [role=button], summary") && (
    e.matches('[data-add-funnel], [data-add-page], [data-add-rule], [data-pin="8.2-preview"]') ||
    !!e.closest(".lg-board-shell, .lg-editor-head, [data-funnel-col], [data-rules-rail]") &&
    [e.textContent, e.getAttribute("aria-label"), e.title].some(t => /^(?:[+＋]\s*(?:Funnel|Page|Rule)|▶?\s*Preview)$/i.test(t?.trim() ?? "")));
  const boardPencil = (e: Element) => e.matches('[data-sec-chip] :is(.lg-chip-edit,[title="Edit screen"])');
  const boardSearch = (e: Element) => e.matches("input[data-lib-search], .lg-board-left input:is([placeholder='Search sections'],[aria-label='Search sections'])");
  const kind = (e: Element, lookTab = true): string => {
    if (menuEntry(e)) return "menu entry";
    if (e.matches("input[type=button]")) return "button";
    if (drawn(e)) return "";
    if (boardAction(e)) return "button";
    if (boardPencil(e)) return "row";
    if (boardSearch(e)) return "box";
    if (e.matches("[data-timing-part] > [role=button]")) return "timeline";
    if (e.matches("button") && /^(Apply a saved look|Save this look)$/i.test(e.textContent.trim())) return "button";
    if (e.matches(".tile, .studio-part-tiles [data-part-id], button")&&(!e.matches("button") || e.matches(".tile, .studio-part-tiles [data-part-id]") || [...e.querySelectorAll("[data-insp-drawing]")].some(seen))) return "tile"; // a drawing nobody sees makes no tile
    if (e.matches("[role=tab], .a-tabs > b, .ltabs > b, .qt1 > b, .qt2 > b")) return "tab";
    if (e.matches("select, textarea, input:not([type=checkbox], [type=radio], [type=color], [type=range], [type=file], [type=hidden]), .inp")) return e.matches("[type=number], .num, .cond *, [data-design=condition] *, [data-l12-rule] *") || px(getComputedStyle(e).width) < 60 ? "number" : "box";
    if (e.matches(".segA > b, [data-insp-form=joined] > button") || e.matches("button[aria-pressed], [role=radio]")) return "choice";
    if (e.matches("[role=menuitem], [role=menuitemradio], [role=option], .menu *, .li, [aria-haspopup=listbox], [aria-haspopup=dialog], .builder-pop :is(button, a)")) return "row";
    if (lookTab && e.matches(`${LOOK_TAB}, [data-look-tab-label]`)) return "tab";
    if (parseFloat(getComputedStyle(e).borderTopLeftRadius) > 99) return ""; // a round label that can be pressed
    if (e.matches("button, [role=button]") && hex(getComputedStyle(e).borderTopColor) === "#e1e6ee" && parseFloat(getComputedStyle(e).borderTopWidth) > 0) return "box";
    if (e.matches("button, a, [role=button], .a-btn, .link, .add")) {
      const s = getComputedStyle(e);
      return s.borderTopStyle !== "none" && parseFloat(s.borderTopWidth) > 0 && hex(s.borderTopColor) || (hex(s.backgroundColor) && hex(s.backgroundColor) !== "#ffffff") ? "button" : "link";
    }
    return !isLabel(e) || !/[\p{L}\p{N}]/u.test(own(e)) ? "" : getComputedStyle(e).textTransform === "uppercase" ? "head" : "label"; // the heads in small capitals over groups: 9.5
  };
  // Tabs that touch and share one line are ONE bar: 7 at its two ends, 0 between. Says on which sides a tab is joined; null = a loose tab.
  const rowOf = (x: Element) => { let p = x.parentElement; while (p && getComputedStyle(p).display === "contents") p = p.parentElement; return p; };
  const joined = (e: Element) => {
    if (!e.matches(LOOK_TAB)) return null;
    const line = (x: Element, d: string) => { const s = getComputedStyle(x) as any; return parseFloat(s[`border${d}Width`]) > 0 && s[`border${d}Style`] !== "none" && hex(s[`border${d}Color`]) ? [s[`border${d}Width`], s[`border${d}Style`], s[`border${d}Color`]].join(" ") : ""; };
    const touch = (a: Element, b: Element) => {
      const A = box(a), B = box(b), gap = B.left - A.right;
      return gap > -0.1 && gap < 1.1 && Math.abs(A.top - B.top) < 0.1 && Math.abs(A.bottom - B.bottom) < 0.1 &&
        ["Top", "Bottom"].every(d => line(a, d) && line(a, d) === line(b, d)) && !(line(a, "Right") && line(b, "Left"));
    };
    const T = all.filter(x => x !== e && x.matches(LOOK_TAB) && rowOf(x) === rowOf(e));
    const left = T.some(x => touch(x, e)), right = T.some(x => touch(e, x));
    return left || right ? { left, right } : null;
  };
  // Part of a joined row: joined itself, or alone on its line while others of its row are joined (the last tab of a broken bar).
  const inBar = (e: Element) => {
    if (joined(e)) return true;
    const T = all.filter(x => x !== e && x.matches(LOOK_TAB) && rowOf(x) === rowOf(e)), b = box(e);
    return T.some(joined) && T.every(x => box(x).bottom <= b.top + 1 || box(x).top >= b.bottom - 1);
  };
  // The round knob of the approved switch: one white spot with a hard edge, no wider than the switch is high. Every other gradient is a colour run.
  const knob = (e: Element) => {
    const m = e.matches("input[type=checkbox], [role=switch]") &&
      getComputedStyle(e).backgroundImage.match(/^radial-gradient\(circle at [\d.]+px [\d.]+(?:px|%), rgb\(255, 255, 255\) ([\d.]+)px, rgba\(\d+, \d+, \d+, 0\) ([\d.]+)px\)$/);
    return !!m && +m[1]! <= 7.5 && +m[2]! >= +m[1]! && +m[2]! - +m[1]! <= 1;
  };
  for (const e of all) {
    const s = getComputedStyle(e), t = own(e), k = kind(e), v = (k === "box" || k === "number") && (e as HTMLInputElement).value || t;
    if (!mine(e)) {
      if (v && !/^["']?Inter\b/.test(s.fontFamily)) say("Look", `font ${s.fontFamily.split(",")[0]}: ${name(e)}`);
      const swatch = e.matches("[type=color], [data-design=swatch]") || !e.children.length && !t && box(e).width <= 24;
      if (/gradient/.test(s.backgroundImage) && !knob(e) && !swatch && !e.matches("select") && !e.matches(".a-canvas, .tr")) say("Look", `a colour run: ${name(e)}`);
      if (t && (+s.opacity < 0.4 || /, 0?\.[0-3]\d*\)$/.test(s.color))) say("Look", `words hardly to be seen: ${name(e)}`);
      if (!swatch) for (const c of [["words", t || v ? s.color : ""], ["ground", s.backgroundColor]] as const) { const h = hex(c[1]); if (h && !COLOURS.includes(h) && h !== WARNING[c[0]]) say("Look", `${c[0]} in ${h}: ${name(e)}`); }
      if (!swatch) for (const d of ["Top", "Right", "Bottom", "Left"]) if (parseFloat((s as any)[`border${d}Width`]) > 0 && (s as any)[`border${d}Style`] !== "none") { const h = hex((s as any)[`border${d}Color`]); if (h && !COLOURS.includes(h)) say("Look", `line in ${h}: ${name(e)}`); }
    }
    if (k === "menu entry" && !mine(e)) {
      if (parseFloat(s.fontSize) !== 11.5 || s.fontWeight !== "600")
        say("Look", `menu entry in ${s.fontSize}/${s.fontWeight} instead of 11.5px/600: ${name(e)}`);
      if (s.paddingTop !== "4px" || s.paddingBottom !== "4px" || s.paddingLeft !== "7px" || s.paddingRight !== "7px")
        say("Look", `menu entry inside ${s.padding} instead of 4px 7px: ${name(e)}`);
    }
    // A joined row of look tabs is one bar (S0-1042): letters as choices in a bar. Half a pixel counts here: 10.5 in the bar, 11 or 12 loose.
    const look = k === "tab" ? e.closest(LOOK_TAB) : null;
    const want = look && inBar(look) ? SIZES.choice : SIZES[k];
    if (want && !mine(e) && (k === "box" || k === "number" ? v : t)) {
      if (/[\p{L}\p{N}]/u.test(k === "box" || k === "number" ? v : t) && !want[0].some(n => look ? px(s.fontSize) === n : near(px(s.fontSize), n))) say("Look", `${k || "words"} in ${px(s.fontSize)} px instead of ${want[0].join(" or ")}: ${name(e)}`);
      else if (!want[1].includes(Number(s.fontWeight))) say("Look", `${k || "words"} at ${s.fontWeight} instead of ${want[1].join(" or ")}: ${name(e)}`);
    }
    if (!mine(e) && boardPencil(e) && Number(s.fontWeight) !== 600)
      say("Look", `pencil at ${s.fontWeight} instead of 600: ${name(e)}`);
    if (!mine(e) && (boardSearch(e) || boardAction(e))) {
      const search = boardSearch(e);
      const framed = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && hex(s.borderTopColor);
      if (search || framed) {
        const padding = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft];
        const want = search ? [6, 8, 6, 32] : [5, 12, 5, 12];
        if (padding.some((v,i) => parseFloat(v) !== want[i]))
          say("Look", `${search ? "search" : "button"} inside ${padding.join(" ")} instead of ${want.join(" ")}: ${name(e)}`);
        if ([s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius].some(r => r !== "7px"))
          say("Look", `corner ${s.borderRadius} instead of 7: ${name(e)}`);
      }
    } else if (!mine(e) && (k === "box" && parseFloat(s.borderTopWidth) > 0 || k === "button" && /[\p{L}\p{N}]/u.test(t) && near(px(s.borderTopLeftRadius), 7))) { const w = k === "box" ? [6, 8] : [5, 12]; if (!near(px(s.paddingTop), w[0]!) || !near(px(s.paddingLeft), w[1]!)) say("Look", `${k} inside ${s.paddingTop} x ${s.paddingLeft} instead of ${w.join(" x ")}: ${name(e)}`); }
    const condition = e.matches("[data-inspector-reqcond], [data-reqcond-wrap] :is(input,select)");
    if (k === "number" && !mine(e) && parseFloat(s.borderTopWidth) > 0 && !(condition ? [5] : [5, 7]).some(n => near(px(s.borderTopLeftRadius), n))) say("Look", `corner ${s.borderTopLeftRadius} instead of 5: ${name(e)}`);
    const shape = e.matches(LOOK_TAB) ? kind(e, false) : k; // the corner of a look tab goes by how it is drawn
    if (!mine(e) && (shape === "button" || shape === "box" || shape === "tile") && !(e.parentElement as HTMLElement).matches("[data-design=row]")) {
      const r = px(s.borderTopLeftRadius), line = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" || shape !== "box";
      const radius = condition ? 5 : 7;
      const bar = joined(e);
      if (bar) {
        const is = [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius], l = bar.left ? 0 : 7, r = bar.right ? 0 : 7, want = [l, r, r, l];
        if (is.some((c, i) => !near(px(c), want[i]!))) say("Look", `corner ${is.join(" ")} instead of ${want.join(" ")} in a joined row: ${name(e)}`);
      } else if (line && !near(r, radius) && !(shape === "button" && near(r, 6))) say("Look", `corner ${s.borderTopLeftRadius} instead of ${radius}: ${name(e)}`);
    }
  }

  // The look panel's tabs: one row, one height, no word cut. A loose tab is 3 x 8 inside; a joined
  // row keeps its 5 x 2 (S0-1068), so its padding is named only where a word is cut or the row breaks.
  const lookTabs = all.filter(e => e.matches(LOOK_TAB) && !mine(e));
  for (const row of new Set(lookTabs.map(rowOf))) {
    const T = lookTabs.filter(e => rowOf(e) === row), lines: Element[][] = [];
    for (const e of [...T].sort((a, b) => box(a).top - box(b).top)) {
      const line = lines[lines.length - 1];
      if (line && box(e).top < Math.min(...line.map(x => box(x).bottom)) - 1) line.push(e); else lines.push([e]);
    }
    if (lines.length > 1) say("Phone and computer", `tabs in ${lines.length} rows`);
    if (lines.some(line => line.some(e => !near(box(e).height, box(line[0]!).height)))) say("Phone and computer", `tabs of different heights: ${T.map(name).join(", ").slice(0, 60)}`);
    const clipped = (e: Element) => [e, ...e.querySelectorAll("*")].some(x => getComputedStyle(x).overflowX !== "visible" && x.scrollWidth > x.clientWidth + 1); // named below, with every other cut word
    const spills = (e: Element) => { const range = document.createRange(), b = box(e); range.selectNodeContents(e); return [...range.getClientRects()].some(q => q.width > 0 && (q.left < b.left - 1 || q.right > b.right + 1)); };
    for (const e of T) if (!clipped(e) && spills(e)) say("Phone and computer", `cut off: ${name(e)}`);
    const inside = (e: Element) => { const s = getComputedStyle(e); return [px(s.paddingTop), px(s.paddingLeft)] as const; };
    const bar = T.filter(joined);
    if (bar.length && (lines.length > 1 || T.some(e => clipped(e) || spills(e)))) for (const p of new Set(bar.map(e => inside(e).join("x")))) say("Look", `tab padding ${p}`);
    for (const e of T) {
      if (inBar(e)) continue;
      const [y, x] = inside(e);
      if (!near(y, 3) || !near(x, 8)) say("Look", `tab inside ${y}px x ${x}px instead of 3 x 8: ${name(e)}`);
    }
  }

  // Controls: only the approved kinds. A choice of one is a bar of 2 to 5 or a list, never loose round buttons.
  const groups = new Set(all.filter(e => kind(e) === "choice").map(e => e.parentElement as HTMLElement));
  for (const g of groups) {
    const L = [...g.children].filter(e => seen(e) && kind(e) === "choice");
    if (L.length < 2) continue;
    if (L.length > 5) say("Controls", `${L.length} choices as buttons instead of a list: ${L.map(name).join(", ").slice(0, 60)}`);
    if (L.some(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) > 20)) say("Controls", `round loose choices instead of a bar: ${L.map(name).join(", ").slice(0, 60)}`);
    if (new Set(L.map(e => Math.round(box(e).top))).size > 1) say("Phone and computer", `choices in several rows: ${L.map(name).join(", ").slice(0, 60)}`);
  }
  for (const g of new Set(all.filter(e => kind(e) === "button" && !mine(e)).map(e => e.parentElement as HTMLElement))) {
    const buttons = [...g.children].filter(e => seen(e) && kind(e) === "button");
    const picture = ["Upload", "Library", "AI image"].every(label => buttons.some(e => name(e) === label));
    const L = buttons.filter(e => !picture || !/^(Remove|Clear)$/.test(name(e)));
    const y = L.map(e => box(e).top + box(e).height / 2);
    if (picture) {
      const [upload, library, ai] = ["Upload","Library","AI image"].map(t => box(L.find(e => name(e) === t)!));
      const gap = ai!.top - Math.max(upload!.bottom,library!.bottom);
      const room = g!.clientWidth - px(getComputedStyle(g!).paddingLeft) - px(getComputedStyle(g!).paddingRight);
      const need = upload!.width + library!.width + ai!.width + (o.panelSpacing ? 6 : 8);
      if (Math.abs(upload!.top-library!.top)>1 || library!.left<upload!.right ||
          (Math.abs(ai!.top-upload!.top)>1 ? need<=room || (o.panelSpacing ? gap<3 || gap>16 : Math.abs(gap-6)>.5) : ai!.left<library!.right) ||
          buttons.some(e => !L.includes(e) && box(e).bottom <= upload!.top))
        say("Phone and computer", "picture actions out of line");
      continue;
    }
    if (/flex/.test(getComputedStyle(g).display) && getComputedStyle(g).flexWrap === "wrap" && Math.max(...y) - Math.min(...y) > 4) say("Phone and computer", `buttons in several rows: ${L.map(name).join(", ").slice(0, 60)}`);
  }
  for (const e of all) if (!mine(e) && e.matches("input[type=range], input[type=file], select[multiple], select[size]:not([size='1'])")) say("Controls", `not an approved control: ${e.getAttribute("type") || "open list"}`);
  for (const e of all) if (!mine(e) && e.matches("input[type=radio], input[type=checkbox], [role=switch]")) {
    const s = getComputedStyle(e);
    if (e.matches("input") && s.appearance !== "none") say("Controls", `a ${e.getAttribute("type")} of the browser: ${name(e.closest("label") || e)}`);
    else if (e.matches("[type=checkbox], [role=switch]") && !drawn(e) && !(near(box(e).width, 26) && near(box(e).height, 15))) say("Controls", `switch of ${px(s.width)} x ${px(s.height)} instead of 26 x 15`);
  }

  // Tabs, and rows of buttons
  if (o.tabs) {
    const T = [...document.querySelectorAll(o.tabsAt ?? `${o.root} [role=tab]`)].filter(seen), names = T.map(e => (e.textContent || "").trim());
    if (names.join("|") !== o.tabs.join("|")) say(editorTabs ? "Funnel editor" : "Side panel", `tabs ${names.join(", ")} instead of ${o.tabs.join(", ")}`);
    if (new Set(T.map(e => Math.round(box(e).top))).size > 1) say("Phone and computer", `tabs in ${new Set(T.map(e => Math.round(box(e).top))).size} rows`);
  }

  // Measure the inspector column itself, even when judging one of its tabs.
  if (innerWidth === 390) {
    const column = R.closest(".studio-cell-inspector");
    for (const panel of column ? [column] : R.querySelectorAll(".studio-cell-inspector")) {
      if (seen(panel) && innerWidth - box(panel).width >= 1)
        say("Layout", `side panel is ${box(panel).width} px wide in ${innerWidth}`);
    }
  }

  // Phone and computer: nothing cut, covered, past the edge
  const W = document.documentElement;
  if (W.scrollWidth > innerWidth + 1) say("Phone and computer", `the page scrolls sideways: ${W.scrollWidth} px in ${innerWidth}`);
  const rr = box(R), at = [scrollX, scrollY], held: [Element, number][] = [];
  for (let e: Element | null = R; e; e = e.parentElement) held.push([e, e.scrollTop]);
  const scroller = (e: Element, x = false) => { for (let p = e.parentElement; p && p !== R.parentElement; p = p.parentElement) { const s = getComputedStyle(p); if (/auto|scroll/.test(x ? s.overflowX : s.overflowY) && (x ? p.scrollWidth > p.clientWidth + 1 : p.scrollHeight > p.clientHeight + 1)) return p; } return null; };
  for (const e of all) if (e.scrollHeight > e.clientHeight) held.push([e, e.scrollTop]);
  const point = document.head.appendChild(document.createElement("style")); point.textContent = "* { pointer-events: auto !important }";
  const low = Math.max(...all.map(e => box(e).bottom));
  for (const e of all) {
    const t = own(e) || (e.matches("select") ? (e as HTMLSelectElement).selectedOptions[0]?.text ?? "" : ""), r = box(e), s = getComputedStyle(e);
    if (!t && !e.matches("input, textarea, button, a, [role=button]")) continue;
    if (!scroller(e, true) && (r.right > rr.right + 1 || r.left < rr.left - 1)) say("Phone and computer", `stands past the edge: ${name(e)}`);
    if (!mine(e) && s.overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1 && !e.matches("input, textarea") && !(s.textOverflow === "ellipsis" && !isLabel(e) && !e.matches("button, [role=tab], [data-look-tab-label]"))) say("Phone and computer", `cut off: ${name(e)}`);
    // A list whose words stand whole beside it (a colour box: spot, name, list) isn't cut.
    const twin = e.matches("select") && [...(e.closest("[data-studio-colour], [data-look-control=colour]")?.querySelectorAll("*") ?? [])].some(x => x !== e && !x.matches("option, select") && seen(x) && own(x) === t && x.scrollWidth <= x.clientWidth + 1);
    const unseen = /, 0\)$|^transparent$/.test(s.color); // its words are transparent: the box beside it carries them and is measured itself
    if (e.matches("input") && !["color", "range", "checkbox", "radio", "file"].includes((e as HTMLInputElement).type) && e.closest("[data-studio-colour], [data-look-control=colour]") && e.scrollWidth > e.clientWidth + 1) say("Phone and computer", `cut off in its box: ${name(e)}`);
    const destination = /^Go to:\s+/.test(t) && e.matches("select") && !!e.selectedOptions.length;
    const fullName = e.title.trim(), display = t.trim();
    const dots = e.matches("select") &&
      (e.matches("[data-own-entry],[data-personal-list]") || o.ownList && e.matches(o.ownList) ||
       e.selectedOptions[0]?.matches("[data-own-entry]") || destination) &&
      [display, ...(destination ? [display.replace(/^Go to:\s+/, "")] : [])].some(value =>
        s.textOverflow === "ellipsis" && fullName === value && !/(?:…|\.{3})$/.test(value) ||
        /(?:…|\.{3})$/.test(value) && !/(?:…|\.{3})$/.test(fullName) && fullName.length > value.replace(/(?:…|\.{3})$/, "").length &&
        fullName.startsWith(value.replace(/(?:…|\.{3})$/, "").trimEnd())); // a long name of the person's own: … and whole in the title
    if (e.matches("select") && !twin && !unseen && !dots) {
      const c = document.createElement("canvas").getContext("2d")!; c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      if (c.measureText(t).width > e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + 1) say("Phone and computer", `cut off in its box: ${t.slice(0, 40)}`);
    }
    // A screen-reader heading can have full-size text ranges inside a zero-area clip.
    let parent = e.parentElement;
    while (parent && !fullyClipped(parent)) parent = parent.parentElement;
    if (parent) continue;
    if (r.bottom > innerHeight || r.top < 0) e.scrollIntoView({ block: "center" });
    for (const again of [false, true]) { let hit = ""; if (again) e.scrollIntoView({ block: "center" });
    // Where its own words stand (a field: its middle): left end, middle, right end.
    const range = document.createRange(), spots: [number, number][] = [];
    const add = (q: DOMRect) => { if (q.width > 1) for (const x of [q.left + 1.5, q.left + q.width / 2, q.right - 1.5]) spots.push([x, q.top + q.height / 2]); };
    if (!own(e) || e.matches("input[type=button]")) add(box(e)); else for (const n of e.childNodes) if (n.nodeType === 3 && (n as Text).data.trim()) { range.selectNodeContents(n); for (const q of range.getClientRects()) add(q); }
    for (const [x, y] of spots) {
      const eb = box(e);
      if (x < Math.max(0, eb.left) || y < 0 || x >= Math.min(innerWidth, eb.right) || y >= innerHeight) continue; // an end cut with … is no cover
      const top = document.elementFromPoint(x, y);
      if (!top || !seen(top) || top === e || !own(e) && e.contains(top) || top.closest("[role=menu], [role=listbox], [role=dialog], .menu") && !e.closest("[role=menu], [role=listbox], [role=dialog], .menu") || top.contains(e) || (e.closest("label") && e.closest("label") === top.closest("label") && !e.contains(top))) continue;
      hit = `covered by ${name(top)}: ${name(e)}`; break;
    }
    if (!hit) break; if (again) say("Phone and computer", hit);
    }
  }
  point.remove(); scrollTo(at[0]!, at[1]!); held.forEach(([e, y]) => { e.scrollTop = y; });

  if (o.tables) for (const table of all.filter(e => e.matches("table,[role=table]"))) {
    const rows = [...table.querySelectorAll("tr,[role=row]")].filter(e => seen(e) && e.closest("table,[role=table]") === table);
    const cells = row => [...row.children].filter(e => seen(e) && e.matches("th,td,[role=columnheader],[role=cell]"));
    const heads = rows.find(row => cells(row).some(e => e.matches("thead th,th[scope=col],[role=columnheader]")) ||
      cells(row).length > 1 && cells(row).every(e => e.matches("th")));
    if (!heads) continue;
    const bounds = cell => {
      const colour = "[data-studio-colour],[data-look-control=colour]";
      const rects = [], walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT), range = document.createRange();
      for (let n; (n = walker.nextNode());) {
        if (!n.data.trim() || n.parentElement.closest("select,textarea,button,option," + colour)) continue;
        let owner = n.parentElement;
        while (owner && getComputedStyle(owner).display === "contents") owner = owner.parentElement;
        if (!owner || !seen(owner)) continue;
        range.selectNodeContents(n);
        rects.push(...[...range.getClientRects()].filter(r => r.width && r.height));
      }
      // One composite control contributes its outer border to the column.
      rects.push(...[...cell.querySelectorAll("input,select,textarea,button,[role=switch]," + colour)]
        .filter(e => !e.parentElement.closest(colour) && seen(e)).map(box));
      return rects.length ? { left: Math.min(...rects.map(r => r.left)), right: Math.max(...rects.map(r => r.right)) } : null;
    };
    const columns = cells(heads), edges = columns.map(bounds);
    const splitWords = table.closest("[data-insp-entry=part-text]") &&
      columns.slice(0,3).map(c => c.innerText.trim().toLowerCase()).join("/") === "words/how/colour";
    columns.forEach((cell,i) => {
      const style = getComputedStyle(cell), start = box(cell).left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
      if (edges[i] && !near(start,edges[i].left)) say("Phone and computer", `head ${cell.innerText} at ${edges[i].left}, expected left at ${start}`);
    });
    for (const row of rows) {
      const fields = cells(row);
      if (fields.length !== columns.length || fields.some(c => c.colSpan > 1)) continue;
      const spans = row === heads ? edges : fields.map(bounds);
      if (splitWords && row !== heads) {
        const remove = [...row.querySelectorAll("button")].find(b => seen(b) && /^remove$/i.test(b.innerText.trim()));
        // Words is a text node next to Remove. Its cell spans the whole first line.
        const walker = document.createTreeWalker(fields[0], NodeFilter.SHOW_TEXT), range = document.createRange();
        let words: DOMRect | undefined;
        for (let n; (n=walker.nextNode());) {
          if (!n.data.trim() || n.parentElement.closest("button,select,option") || !seen(n.parentElement)) continue;
          range.selectNodeContents(n);
          words = range.getBoundingClientRect();
          if (words.width) break;
        }
        const how = box(fields[1]), colour = box(fields[2]);
        if (!words || !remove || Math.min(words.bottom,box(remove).bottom) <= Math.max(words.top,box(remove).top) ||
            words.right > box(remove).left || Math.min(how.top,colour.top) < Math.max(words.bottom,box(remove).bottom) ||
            !near(how.top,colour.top) || Math.abs(how.width-colour.width)>1)
          say("Phone and computer","highlighted words need Words and Remove above equal How and Colour boxes "+JSON.stringify(fields.map(box)));
      }
      spans.forEach((span, i) => {
        if (!span) return;
        const start = edges[i]?.left, gap = span.left - spans[i-1]?.right;
        if (start != null && !near(start, span.left)) say("Phone and computer", `head ${columns[i].innerText} at ${start}, column at ${span.left}`);
        if (splitWords && i === 1 || !i || !spans[i-1]) return;
        // A short word in a wide column is not the edge of a painted box.
        const framed = cell => parseFloat(getComputedStyle(cell).borderLeftWidth)>0 ||
          [...cell.querySelectorAll("input,select,textarea,button,[role=switch],[data-studio-colour],[data-look-control=colour]")].some(seen);
        if (o.panelSpacing ? gap < 3 || gap > 16 && framed(fields[i-1]) && framed(fields[i]) : gap < 7.5)
          say("Phone and computer", `gap before ${columns[i].innerText} is ${gap}px, need ${o.panelSpacing ? "3–16" : "8"}px`);
      });
    }
  }

  // Minimal
  if (o.fits) { if (low > innerHeight + 1) say("Minimal", `ends ${Math.round(low - innerHeight)} px under the window`); for (const e of [R, ...all]) if (!mine(e) && !e.matches("textarea, select") && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1) say("Minimal", `scrolls inside: ${e.scrollHeight} px in ${e.clientHeight}`); }
  return out;
}

/** Inter must actually be loaded at the weights used by visible text. */
function missingInter(root: string): string | undefined {
  const used = new Set<number>();
  for (const e of [document.querySelector(root), ...document.querySelectorAll(root + " *")]) {
    if (!e?.checkVisibility()) continue;
    const buttonText = e.matches("input[type=button]") && (e as HTMLInputElement).value.trim();
    if (!buttonText && ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue;
    const style = getComputedStyle(e);
    if (/^["']?Inter\b/.test(style.fontFamily)) used.add(+style.fontWeight);
  }
  const loaded = [...document.fonts].filter(f => /^["']?Inter["']?$/.test(f.family) && f.status === "loaded")
    .map(f => f.weight.split(" ").map(w => ({ normal: 400, bold: 700 })[w] || +w));
  const missing = [400, 600, 700].filter(w => used.has(w) && !loaded.some(([low, high = low]) => w >= low && w <= high));
  if (missing.length) return `Inter is named and not loaded, weight ${missing.join(", ")}`;
}

/** Also callable within a test's single in-page pass over an open panel. */
async function judgeRegion(region: Region, read: typeof measure, checkInter: typeof missingInter): Promise<Finding[]> {
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await document.fonts.ready;
  const found = read(region);
  const says = checkInter(region.root);
  if (says) found.push({ rule: "Look", says });
  return found;
}

export function judgeSource(): string {
  return `(region => (${judgeRegion.toString()})(region, ${measure.toString()}, ${missingInter.toString()}))`;
}

/** What breaks a rule in this region, as it stands now. */
export async function judge(page: Page, region: Region): Promise<Finding[]> {
  return page.evaluate(`{ const __name = f => f; ${judgeSource()}(${JSON.stringify(region)}) }`) as Promise<Finding[]>;
}
/** One place: every label of all tabs and folds of one part, given by the test after it opened them. */
export function twice(labels: readonly string[]): Finding[] {
  const n = new Map<string, number>();
  for (const l of labels) { const k = l.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").trim(); if (k) n.set(k, (n.get(k) ?? 0) + 1); }
  return [...n].filter(([, c]) => c > 1).map(([l, c]) => ({ rule: "One place", says: `${l} stands there ${c} times` }));
}
/** The labels a person sees in the region now, for `twice`. */
export async function labels(page: Page, root: string): Promise<string[]> {
  return page.evaluate(`(() => {
    const words = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").trim();
    return [...document.querySelectorAll(${JSON.stringify(root + " :is(label, legend, summary, .form-label)")})]
      .filter(e => e.checkVisibility()).map(e => {
        // As in T136, the visible row label distinguishes Title Show from Subtitle Show.
        const label = words(e), head = e.closest(".studio-title-row")?.querySelector("label[for]");
        return head && head !== e && head.checkVisibility() && label ? words(head) + " " + label : label;
      }).filter(Boolean);
  })()`) as Promise<string[]>;
}
async function pictureProblem(checkInter: typeof missingInter): Promise<string | undefined> {
  await document.fonts.ready;
  if (document.querySelector("[data-studio-topbar]")) {
    const visible = (e: Element) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1;
    for (const frame of document.querySelectorAll("iframe")) {
      const doc = frame.contentDocument; // null for a cross-origin frame
      if (!doc || !visible(frame) || frame.getBoundingClientRect().width <= 0) continue;
      for (const hint of doc.querySelectorAll<HTMLElement>("[data-lg-editor-only], [data-admin-preview-hint], .lg-frame-logo-fallback")) {
        if (!visible(hint)) continue;
        const words = (hint.innerText ?? hint.textContent ?? "").trim();
        if (words) return `the canvas shows words a visitor never sees: ${words}`;
      }
    }
  }
  // Every refusal on every picture looks the same: red, 11.5 px, 600.
  const refusal = /(Try again|Reload the page|reload, then save again)\.$|^(Enter a |Six digits, like|Like #|Not (saved|changed|loaded)\b)/;
  if (document.querySelector("[data-builder]")) for (const e of document.querySelectorAll<HTMLElement>("[data-builder] *")) {
    if (e.closest("button, label, h1, h2, h3, svg, script, style, option")) continue;
    const words = [...e.childNodes].filter(n => n.nodeType === 3).map(n => (n as Text).data).join(" ").replace(/\s+/g, " ").trim();
    if (!refusal.test(words) || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.getBoundingClientRect().height <= 1) continue;
    const s = getComputedStyle(e);
    if (s.color !== "rgb(192, 57, 43)" || Math.abs(parseFloat(s.fontSize) - 11.5) > 0.5 || s.fontWeight !== "600") return `refusal "${words.slice(0, 50)}" in ${s.color} ${s.fontSize}/${s.fontWeight} instead of rgb(192, 57, 43) 11.5px/600`;
  }
  return checkInter("body");
}

/** One picture per screen and width, for the reviewer and for S0. */
export async function picture(page: Page, screen: string): Promise<void> {
  const dir = process.env.DESIGN_PICS;
  if (dir) await page.evaluate("for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish(); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"); // no picture half way through a change
  const problem = await page.evaluate(`{ const __name = f => f; (${pictureProblem.toString()})(${missingInter.toString()}) }`);
  if (problem) throw new Error(problem);
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${screen}-${page.viewportSize()!.width}.png`) });
}
const broken: string[] = [];
/** For a check of your own (Layout, Funnel editor, One place, Canvas): the break it noticed, with its red message. */
export function noteBreak(rule: string, what: string, says: string): void {
  broken.push(`${rule} | ${what} | red: ${says}`); const dir = process.env.DESIGN_PICS;
  if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "BROKEN.md"), broken.join("\n") + "\n"); }
}
/** Puts a fault into the loaded page, asks the same measurement again, notes the message, takes the fault out. False = the check didn't notice. */
export async function breakIt(page: Page, region: Region, rule: string, what: string, put: string, undo: string): Promise<boolean> {
  const old = (await judge(page, region)).map(f => f.says); // the page's own faults don't prove that the check saw this one
  await page.evaluate(put); const red = (await judge(page, region)).find(f => f.rule === rule && !old.includes(f.says)); await page.evaluate(undo);
  if (red) noteBreak(rule, what, red.says);
  return !!red;
}
