// T132. Signed-in Chromium against the admin router and an isolated copy of the CMS drafts.
// No publishing, visitor, or external requests. The folds and pickers all edit the same
// rule, so save outcomes are exercised on the shared page with that rule open.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import type { Locator, Page, Route } from "playwright";
import { EDITOR, next, openStage, words, type Obj, type Stage } from "./helpers/t39-stage";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const lines = {
  unloaded: "Not loaded. Reload the page.",
  seconds: "Enter between 1 and 600 seconds.",
  refused: "Not saved. Try again.",
  unsure: "Save not confirmed. Try again.",
  conflict: "Changed in another window. Copy your change, reload, then save again.",
  saved: "Saved.",
};
const overlap = "If another pop-up is open";
const longName = "Welcome back to the walking challenge after a long weekend away from the city";
const longAnswer = "Lemon and mint tea with fresh ginger and orange blossom honey";
const seven = ["Milk", "Coffee", "Juice", "Cocoa", "Soda", "Lime", longAnswer];
const bad = "zebra".repeat(40);
function check(right: unknown, what: string, seen: unknown): asserts right {
  if (!right) throw new Error(what + " saw " + JSON.stringify(seen));
}
function same(got: unknown, wanted: unknown, what: string) {
  check(isDeepStrictEqual(got, wanted), what, { got, wanted });
}
const settle = (p: Page) => p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
const root = "[data-t132-root]";
const pageErrors = (p: { said: string[] }) => p.said.filter(t =>
  !t.startsWith("Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag."));
const region: Region = {
  root, tabs: ["Screens", "Look", "Logic", "Data", "Launch"], tabsAt: ".lg-qtabs .lg-qgroup",
  ownList: "[data-t132-own]", content: "[data-t132-name], [data-t132-message]",
};

// Browser-side observations are plain script because the worker build has no DOM globals.
// Identify the loaded area by its actions, rows by the names from the saved plan,
// controls by their label or their actual choices. No assumptions about new CSS classes.
const eyes = String.raw`window.P132 = (() => {
  const seen = e => !!e && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1 && e.getBoundingClientRect().width > 1;
  const all = (s, r = document) => [...r.querySelectorAll(s)].filter(seen);
  const clean = t => (t || "").replace(/[▼▲▶▴▸▾▿⌄›‹→✓]/g, " ").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const text = e => clean(e?.innerText);
  const click = 'button,summary,a,[role=button],[aria-expanded]';
  const switches = 'input[type=checkbox],[role=switch]';
  const rect = e => e.getBoundingClientRect();
  const css = e => getComputedStyle(e);
  function painted(e) {
    let { left, right, top, bottom } = rect(e);
    for (let a = e.parentElement; a; a = a.parentElement) {
      const s = css(a), b = rect(a);
      if (/auto|scroll|hidden|clip/.test(s.overflowY)) { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom) }
      if (/auto|scroll|hidden|clip/.test(s.overflowX)) { left = Math.max(left, b.left); right = Math.min(right, b.right) }
    }
    return { left, right, top, bottom };
  }
  const screenName = t => /^(?:Details|Welcome|Walk \d+ .+|WF \d+ .+)$/.test(t);
  const area = () => document.querySelector('[data-t132-root]') || document.body;
  const choices = e => e.matches("select") ? [...e.options].map(o => clean(o.text)) : all('[aria-pressed],[role=radio]', e).map(text);
  const selected = e => e.matches("select") ? clean(e.selectedOptions[0]?.text) : text(e.querySelector('[aria-pressed=true],[aria-checked=true]'));
  const controls = () => [...all('select', area()), ...new Set(all('[aria-pressed],[role=radio]', area()).map(e => e.parentElement))];
  const groups = re => controls().filter(e => choices(e).some(t => re.test(t)));
  const field = re => all("*", area()).find(e => re.test(own(e)) && !e.closest("thead,[role=columnheader],option"));
  const action = re => all(click, area()).find(e => re.test(text(e)) || re.test(clean(e.getAttribute("aria-label"))));
  function locate() {
    const r = document.querySelector('.lg-qpanel[data-panel="dyn-popups"]');
    if (!seen(r)) return false;
    r.setAttribute('data-t132-root', '');
    return true;
  }
  function mark(names, messages) {
    locate();
    const r = area();
    for (const e of all('*', r)) {
      const t = own(e);
      e.toggleAttribute('data-t132-name', names.includes(t) || t.length > 1 && t.endsWith('…') && names.some(n => n.startsWith(t.slice(0, -1))));
      if (messages.includes(own(e))) e.setAttribute('data-t132-message', '');
      if (e.matches("select") && choices(e).some(n => names.includes(n))) e.setAttribute('data-t132-own', '');
    }
  }
  function rows() {
    const r = area(), tables = all("table,[role=table],[data-l7-table]", r);
    const scope = tables[0] || r;
    const entries = all("tr,[role=row],summary,button,[role=button],[aria-expanded],[tabindex],[data-l7-rule]", scope)
      .filter(e => !e.closest("thead,[data-l7-parts]") && !all('select,input', e).length && !e.querySelector("th[scope=col],[role=columnheader]") &&
        (e.querySelector('[data-t132-name]') || e.matches('[data-t132-name]')) && !e.closest("[role=listbox]"));
    return entries.filter(e => !entries.some(b => b !== e && b.contains(e)));
  }
  function summary() {
    return rows().map(e => {
      const range = document.createRange(), tree = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      const ys = [];
      for (let n; n = tree.nextNode();) {
        if (!n.data.trim() || !seen(n.parentElement) || !/[\p{L}\p{N}]/u.test(n.data)) continue;
        range.selectNodeContents(n);
        for (const b of range.getClientRects()) if (b.width > 1 && !ys.some(y => Math.abs(y - (b.top + b.bottom) / 2) < 5)) ys.push((b.top + b.bottom) / 2);
      }
      return {
        dots: [e, ...all("*", e)].reduce((n, x) => n + ([own(x), ...["::before", "::after"].map(p => getComputedStyle(x, p).content)].join("").match(/·/g) || []).length, 0),
        words: text(e), name: own(e.querySelector('[data-t132-name]') || e), height: rect(e).height, lines: ys.length,
        arrow: !!e.querySelector("svg") || /[⌄›▸▾▼▶→▲▴▿⌃〉❯]/.test(e.innerText) || [e, ...all("*", e)].some(x => ["::before", "::after"].some(p => !["none", "normal"].includes(getComputedStyle(x, p).content)))
      };
    });
  }
  function labels() {
    const result = [], entries = rows();
    for (const e of area().querySelectorAll('label,legend,summary,.form-label,[data-design=label],span,div,b,strong,h3,h4,button')) {
      if (e.closest("thead,[role=columnheader]") || entries.some(r => r.contains(e))) continue;
      const t = own(e);
      if (!t || !/^(pop-up|open|when|where|how often|shape|panel colou?r|only when|seconds|percent|timer|answer|question|if another pop-up is open|look)$/i.test(t) && !e.matches('label,legend,summary,.form-label,[data-design=label]')) continue;
      // A named screen in Where is a choice, not another setting with that name.
      if (screenName(t) && (e.closest("label")?.querySelector(switches) || e.matches("summary,button"))) continue;
      const n = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim());
      const range = document.createRange(); range.selectNodeContents(n);
      if ((seen(e) || css(e).display === "contents" && seen(e.parentElement)) && range.getBoundingClientRect().width > 1) result.push(t);
    }
    return result;
  }
  function common() {
    const entries = rows();
    const items = [groups(/^Wait$/), groups(/presses back|time on a screen|a timer ends/i), groups(/once per visitor/i),
    all(click, area()).filter(e => /^(Details|Walk \d+ .+|WF \d+ .+|\d+ screens|All screens)$/i.test(text(e)) && !entries.some(r => r.contains(e)))];
    return items.map(g => g.map(e => ({ value: selected(e) || text(e), box: rect(e).toJSON() })));
  }
  function extra() {
    const faults = [], say = (rule, says, data) => faults.push({ rule, says: says + " " + JSON.stringify(data) });
    const buttons = all('a,button,[role=button]', document.querySelector('.lg-editor-head') || document.createElement('div'));
    const names = buttons.map(e => [e.innerText, e.title, e.getAttribute("aria-label")].join(" "));
    for (const re of [/back|quotes/i, /preview/i, /publish/i, /\bsave\b/i]) if (!names.some(t => re.test(t))) say('Funnel editor', 'Missing ' + re, names);
    const top = buttons.filter((_, i) => /back|quotes|preview|publish|\bsave\b/i.test(names[i]));
    const y = top.map(e => rect(e).top + rect(e).height / 2);
    if (Math.max(...y) - Math.min(...y) > 4) say("Phone and computer", "top actions on different lines", y);
    if (!document.querySelector('.lg-qgroup[data-qgroup="Logic"][aria-selected=true]') || !seen(document.querySelector('.lg-qtab[data-tab="dyn-popups"]')))
      say("Funnel editor", "expected Logic and Pop-ups", all(".lg-qgroup[aria-selected=true],.lg-qtab").map(text));
    const add = action(/^\+\s*Pop-up rule$/i), save = action(/^Save$/i);
    if (add && save) {
      const a = rect(add), b = rect(save);
      if (b.left < a.right + 3 || Math.abs(a.top + a.height / 2 - b.top - b.height / 2) > 4)
        say("Phone and computer", "Add and Save must share one row with Save on the right", [a, b]);
    }
    for (const e of all("thead th,[role=columnheader]", area())) {
      const s = css(e);
      if (innerWidth >= 900 && text(e) && (s.fontSize !== "9.5px" || s.fontWeight !== "700" || s.textTransform !== "uppercase" && text(e) !== text(e).toUpperCase()))
        say("Look", "table heading", [text(e), s.fontSize, s.fontWeight, s.textTransform]);
    }
    for (const bar of new Set(all('[aria-pressed],[role=radio]', area()).map(b => b.parentElement))) {
      const cells = all('[aria-pressed],[role=radio]', bar);
      if (cells.length < 2) continue;
      const picked = cells.filter(b => b.matches('[aria-pressed=true],[aria-checked=true]'));
      if (picked.length > 1) say("Controls", "multiple picks in one bar", picked.map(text));
      for (const b of picked) if (css(b).backgroundColor !== "rgb(27, 58, 92)" || css(b).color !== "rgb(255, 255, 255)")
        say("Look", "selected choice must be white on navy", [text(b), css(b).color, css(b).backgroundColor]);
    }
    for (const e of all('select', area())) {
      const opts = choices(e), s = css(e);
      if (!selected(e)) say("Controls", "empty list", opts);
      if (!e.closest('[data-studio-colour],[data-look-control=colour]') && parseFloat(s.borderTopLeftRadius) === 7 &&
        (s.fontSize !== "11.5px" || s.borderTopColor !== "rgb(225, 230, 238)" || s.backgroundColor !== "rgb(255, 255, 255)"))
        say("Look", "box font, line, fill", [selected(e), s.fontSize, s.borderTopColor, s.backgroundColor]);
      if (opts.length >= 2 && opts.length <= 5 && opts.some(t => /once per visitor|bottom sheet|skip this time/i.test(t))) {
        const c = document.createElement("canvas").getContext("2d"); c.font = "600 10.5px Inter";
        const need = opts.reduce((w, t) => w + c.measureText(t).width + 16, 2);
        if (need <= e.clientWidth) say("Controls", "short fixed choices fit in a bar", [opts, need, e.clientWidth]);
      }
    }
    for (const e of all(switches, area())) {
      const r = e.closest('label,[role=switch]') || e.parentElement;
      if (e !== r && rect(r).width > 50 && rect(e).left < rect(r).left + rect(r).width / 2) say("Controls", "switch on left", text(r));
    }
    const fields = all('select,input,textarea,button,a[href]', area()).filter(e => !e.closest('[data-studio-colour],[data-look-control=colour],[role=menu],[role=listbox]'));
    for (const [i, a] of fields.entries()) for (const b of fields.slice(i + 1)) {
      if (a.contains(b) || b.contains(a) || a.closest('[role=dialog]') !== b.closest('[role=dialog]')) continue;
      const x = painted(a), z = painted(b);
      if (x.bottom - x.top < 1 || z.bottom - z.top < 1 || x.right - x.left < 1 || z.right - z.left < 1) continue;
      const dx = Math.min(x.right, z.right) - Math.max(x.left, z.left), dy = Math.min(x.bottom, z.bottom) - Math.max(x.top, z.top);
      if (dx >= 1 && dy >= 1) say("Phone and computer", "controls overlap", [text(a) || a.value, text(b) || b.value, x, z]);
      if (a.parentElement === b.parentElement && !a.matches('[aria-pressed],[role=radio]') && !b.matches('[aria-pressed],[role=radio]') &&
        (dx >= 1 && dy <= 0 && dy > -3 || dy >= 1 && dx <= 0 && dx > -3)) say("Phone and computer", "touching controls", [x, z]);
    }
    for (const e of all('label,.form-label,[data-design=label]', area())) {
      if (!own(e) || e.querySelector(switches) || e.closest('thead')) continue;
      const s = css(e);
      if (s.fontSize !== "10.5px" || s.fontWeight !== "600") say("Look", "setting label", [own(e), s.fontSize, s.fontWeight]);
    }
    return faults;
  }
  function condition() {
    const boxes = all('.lg-rb-row,[data-lg-rb-row]', area());
    return boxes.filter(e => !boxes.some(x => x !== e && e.contains(x))).map(e => {
      const fields = all("input:not([type=checkbox]),select", e);
      const remove = all(click, e).find(b => text(b) === "Remove");
      if (!remove) return { missing: "Remove condition", words: text(e) };
      const ys = [];
      for (const item of fields.concat(remove)) {
        const y = rect(item).top + rect(item).height / 2;
        if (!ys.some(a => Math.abs(a - y) < 5)) ys.push(y);
      }
      return {
        ground: css(e).backgroundColor, lines: ys.length, removeInRow: Math.abs(Math.min(...ys) - rect(remove).top - rect(remove).height / 2) < 5,
        fields: fields.map(x => [css(x).backgroundColor, css(x).borderTopLeftRadius, selected(x) || x.value]),
        answers: all(switches, e).map(x => [text(x.closest("label") || x.parentElement), x.checked || x.getAttribute("aria-checked") === "true"]),
        switches: all(switches, e).length, scroll: [e, ...all("*", e)].some(x => /auto|scroll/.test(css(x).overflowY) && x.scrollHeight > x.clientHeight + 1 && all(switches, x).length === 7)
      };
    });
  }
  // S0's table and the four repairs found by eye. The same observations run
  // after each fault is planted. Targets are marked only for the duration of a test.
  function review(screen = "") {
    const findings = [], targets = {}, r = area(), entries = rows(), wide = innerWidth > 900;
    const add = action(/^\+\s*Pop-up rule$/i), save = action(/^Save$/i);
    const note = (key, rule, e, ok, got) => {
      if (e && !targets[key]) targets[key] = e;
      if (!ok) findings.push({ key, rule, says: key + " saw " + JSON.stringify(got) });
    };
    const near = (a, b) => Math.abs(a - b) < 1;
    const pad = s => [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat);
    const ink = "rgb(26, 31, 54)", faint = "rgb(138, 147, 163)", thin = "rgb(238, 241, 246)";
    const heads = all('thead th,[role=columnheader]', r).filter(x => text(x));
    const table = all("table,[role=table],[data-l7-table]", r)[0];
    let card = table?.parentElement;
    while (card && card !== r && (!card.contains(save) || add && !card.contains(add))) card = card.parentElement;
    let box = card;
    while (box && box !== r && !parseFloat(css(box).borderTopWidth)) box = box.parentElement;
    if (box && box !== r) card = box;
    if (table && card) {
      const s = css(card), b = rect(card), inside = pad(s);
      const border = ["Top", "Right", "Bottom", "Left"].map(side => [s["border" + side + "Color"], s["border" + side + "Width"], s["border" + side + "Style"]]);
      note("card", "Look", card, s.backgroundColor === "rgb(255, 255, 255)" && border.every(([c, w, l]) => c === "rgb(225, 230, 238)" && w === "1px" && l === "solid") &&
        ["TopLeft", "TopRight", "BottomLeft", "BottomRight"].every(c => s["border" + c + "Radius"] === "9px") && inside.join() === "10,12,10,12",
        [s.backgroundColor, border, s.borderRadius, inside]);
      note("actions", "Controls", add, !!save && card.contains(save) && near(rect(save).right, b.right - 13) && rect(save).top >= rect(table).bottom - 1 &&
        (!add && entries.length === 20 || add && near(rect(add).left, b.left + 13) && card.contains(add) && ["rgb(27, 58, 92)", "rgb(42, 93, 147)"].includes(css(add).color) &&
          !parseFloat(css(add).borderTopWidth) && !["rgb(27, 58, 92)", "rgb(42, 93, 147)"].includes(css(add).backgroundColor)),
        [b, add && rect(add), save && rect(save), add && css(add).color]);
    } else if (entries.length) note("card", "Controls", table, false, "no card containing the actions");
    if (wide && entries.length) note("columns", "Controls", heads[0], heads.map(e => text(e).toLowerCase()).join() === "pop-up,when,where,how often", heads.map(text));
    if (wide) for (const e of heads) {
      const s = css(e);
      note("heading", "Look", e, s.fontSize === "9.5px" && s.fontWeight === "700" && s.textTransform === "uppercase" &&
        Math.abs(parseFloat(s.letterSpacing) - .665) < .02 && s.color === faint && pad(s).join() === "5,6,5,6" &&
        [s, css(e.parentElement)].some(t => parseFloat(t.borderBottomWidth) >= 1), [text(e), s.letterSpacing, s.color, pad(s), s.borderBottom]);
    }
    let arrowX;
    for (const [i, row] of entries.entries()) {
      const cells = all("td,[role=cell]", row);
      if (wide && cells.length < 4) note("cell", "Look", cells[0], false, [i, "missing cells", text(row)]);
      const arrow = [row, ...all("*", row)].find(e => /^[▸▾]$/.test(e.innerText?.trim()) && !all("*", e).some(c => /^[▸▾]$/.test(c.innerText?.trim())));
      const expanded = [row, ...all("[aria-expanded]", row)].some(e => e.getAttribute("aria-expanded") === "true") ||
        seen(row.nextElementSibling?.querySelector("select[name=popup]"));
      const style = arrow && css(arrow), x = arrow && rect(arrow).right;
      if (arrowX === undefined) arrowX = x;
      note("arrow", "Look", arrow, arrow && style.fontSize === "10px" && style.color === "rgb(107, 118, 136)" &&
        arrow.innerText.trim() === (expanded ? "▾" : "▸") && near(x, arrowX) && x > rect(row).left + rect(row).width * .8,
        [i, expanded, arrow?.innerText, style?.fontSize, style?.color, x, arrowX]);
      const freq = [cells[3], ...all("*", row)].find(e => e && /^(once|every time|always)/i.test(own(e).replace(/^·\s*/, "")));
      const summaryText = text(row);
      note("frequency", "Phone and computer", freq, !!freq && /\b(once|every time|always)\b/i.test(text(freq)) &&
        (wide || rect(freq).top > rect(row).top + 5), [i, summaryText, freq && rect(freq)]);
      for (const [j, cell] of cells.slice(0, 4).entries()) {
        const e = all("*", cell).find(n => own(n)) || cell, s = css(e);
        if (wide) {
          const t = css(cell), h = heads[j];
          note("cell", "Look", cell, s.fontSize === "11.5px" && s.fontWeight === (j ? "400" : "600") && s.color === ink &&
            pad(t).every(n => n === 6) && [t, css(row)].some(x => parseFloat(x.borderBottomWidth) === 1 && x.borderBottomColor === thin) &&
            h && near(rect(h).left + parseFloat(css(h).paddingLeft), rect(cell).left + parseFloat(t.paddingLeft)),
            [i, j, s.fontSize, s.fontWeight, s.color, t.padding, t.borderBottom, h && rect(h).left, rect(cell).left]);
        }
      }
    }
    const seconds = field(/^Seconds$/i), input = all('input[name=seconds],input[type=number]', r)[0];
    if (seconds && input) {
      const range = document.createRange(), n = [...seconds.childNodes].find(n => n.nodeType === 3 && n.data.trim());
      range.selectNodeContents(n);
      const a = range.getBoundingClientRect(), b = rect(input);
      // Use the line box for a stacked label and the last glyph for an inline label.
      const gap = b.top >= a.bottom ? b.top - (seconds.contains(input) ? a.bottom : rect(seconds).bottom) : b.left - a.right;
      note("seconds gap", "Look", input, near(gap, 6), [gap, a, b]);
    }
    const trigger = groups(/time on a screen/i)[0], question = groups(/^Flavour$|^Drink$|^Weight goal$/i)[0];
    if (trigger && /after.*answer/i.test(selected(trigger))) {
      const answer = all('select[name=value]', r)[0] || groups(/^Tea$|^Lose 1|^Lemon and mint/i)[0];
      const boxes = [trigger, question, answer].filter(Boolean).map(e => rect(e));
      const tops = boxes.map(b => b.top);
      note("answer alignment", "Look", trigger, boxes.length === 3 && (wide ? Math.max(...tops) - Math.min(...tops) < 1 :
        boxes.slice(1).every((b, i) => near(b.top, boxes[i].top) || b.top >= boxes[i].bottom + 3)), boxes);
    }
    const caption = field(/^Copy a theme colour$/i);
    if (caption) {
      const list = caption.closest("[data-insp-saved-colours]") || caption;
      const menu = list.closest("[data-colour-menu],[role=menu],.builder-pop") || list.parentElement;
      const swatch = all("button,[role=menuitem]", list)[0] || all("button,[role=menuitem]", caption.parentElement)[0];
      const range = document.createRange();
      range.selectNodeContents([...caption.childNodes].find(n => n.nodeType === 3 && n.data.trim()));
      const a = range.getBoundingClientRect(), b = swatch && rect(swatch);
      note("palette gap", "Look", swatch, !!b && range.getClientRects().length === 1 && b.top - a.bottom >= 3 && b.top - a.bottom <= 16, [a, b]);
      if (menu && save) {
        const mb = rect(menu);
        for (const button of [save, add].filter(Boolean)) {
          const bb = rect(button);
          note("palette placement", "Phone and computer", menu, Math.min(bb.bottom, mb.bottom) - Math.max(bb.top, mb.top) < 1 ||
            Math.min(bb.right, mb.right) - Math.max(bb.left, mb.left) < 1, [mb, bb]);
        }
      }
    }
    if (screen.startsWith("popup-overlap-")) {
      const choice = groups(/skip this time/i)[0], line = all("[data-t132-message]", r).find(e => /^(Not saved|Save not confirmed|Changed in another)/.test(text(e)));
      const a = choice && rect(choice), b = line && rect(line);
      note("overlap feedback", "Phone and computer", line, a && b && b.top >= a.bottom - 1 && b.top - a.bottom <= 16 && b.right > a.left && b.left < a.right, [a, b]);
    }
    if (screen.includes("condition-summary")) {
      const summary = all("[data-l7-trigger-summary],[data-l7-show-summary]", r).find(e => /Drink/i.test(text(e))) ||
        all("*", r).reverse().find(e => /Drink.*Tea/i.test(text(e)) && all("*", e).some(m => /^when$/i.test(own(m))));
      const marks = summary ? [summary, ...all("*", summary)].filter(e => /^when$/i.test(own(e))) : [];
      const colours = marks.map(e => [css(e).color, css(e).backgroundColor]);
      note("condition mark", "Look", marks[0], marks.length > 0 && colours.every(([c, b]) => c === "rgb(91, 63, 214)" && b === "rgb(239, 234, 255)"), [colours, text(r)]);
    }
    const advanced = all(".lg-rb-advanced[open] pre,[data-lg-rb-advanced][open] pre", r)[0];
    if (advanced) note("advanced condition", "Controls", advanced, css(advanced).color !== "rgba(0, 0, 0, 0)" && ["Tea", "Milk", "Water", "Coffee"].every(value => advanced.textContent.includes(value)), [css(advanced).color, advanced.textContent]);
    for (const e of all(".lg-rb-row,[data-lg-rb-row]", r)) {
      const fields = all("select,input:not([type=checkbox])", e), remove = all(click, e).find(x => text(x) === "Remove");
      note("condition fields", "Look", fields[0], css(e).backgroundColor === "rgb(247, 249, 252)" && fields.length >= 2 && fields.every(f =>
        css(f).backgroundColor === "rgb(255, 255, 255)" && css(f).borderRadius === "5px"), fields.map(f => [css(f).backgroundColor, css(f).borderRadius]));
      const info = condition()[0];
      note("condition layout", "Phone and computer", remove, info?.removeInRow && info.lines === (wide ? 1 : 2), [info, remove && rect(remove)]);
      if (all(switches, e).length) note("answer switches", "Controls", all(switches, e)[0], info.switches === 7 && info.scroll, info);
    }
    window.plants132 = targets;
    return findings;
  }
  function hit(e) {
    document.querySelectorAll('[data-t132-hit]').forEach(x => x.removeAttribute('data-t132-hit'));
    e?.setAttribute('data-t132-hit', ''); return !!e;
  }
  return { review, seen, all, own, text, area, locate, mark, rows, summary, labels, extra, condition, common, groups, choices, selected, field, action, hit, click, switches, rect, css };
})()`;
const read = <T = any>(p: Page, expr: string) => p.evaluate(`(({seen,all,own,text,area,rows,summary,labels,extra,condition,common,groups,choices,selected,field,action,hit,click,switches,rect,css})=>${expr})(P132)`) as Promise<T>;
async function target(p: Page, expr: string): Promise<Locator> {
  check(await read(p, `hit(${expr})`), "Missing " + expr, await p.locator(root).allInnerTexts());
  return p.locator("[data-t132-hit]");
}
const rules = ["Funnel editor", "Words", "Controls", "Look", "Phone and computer", "Minimal", "One place"];
// S0 T3. Keep the shared ruler unchanged. Exceptions are specific to painted
// content on this tab, not to an entire finding category or group of controls.
async function popupJudge(p: Page, r: Region) {
  // Use the shared ruler's condition setting for the small operand boxes.
  await p.locator(r.root).locator(".lg-rb-row,[data-lg-rb-row]").evaluateAll((boxes: any[]) => boxes.forEach(e => e.setAttribute("data-design", "condition")));
  const result = await judge(p, r);
  const allowed = await read<string[]>(p, String.raw`(()=>{
    const ok=[];
    const caption=field(/^Copy a theme colour$/i);
    const palette=caption?.closest("[data-colour-menu],[role=menu],.builder-pop,[role=dialog]")||caption?.parentElement;
    const hex=c=>{const m=c.match(/^rgb\((\d+), (\d+), (\d+)\)$/);return m?"#"+m.slice(1).map(v=>(+v).toString(16).padStart(2,"0")).join(""):""};

    for(const e of all("*",area())){
      const t=own(e);
      if(palette?.contains(e)){
        const s=css(e), title=(t||e.getAttribute("aria-label")||e.getAttribute("placeholder")||e.value||e.tagName.toLowerCase()).slice(0,40);
        for(const [which,c] of [["words",s.color],["ground",s.backgroundColor],...["Top","Left","Bottom","Right"].map(side=>["line",s["border"+side+"Color"]])])
          if(hex(c))ok.push(which+" in "+hex(c)+": "+title);
      }
      const glyph=e.firstChild?.nodeType===3&&e.firstChild.data.trim();
      if(/^[▸▾]$/.test(glyph)&&e.closest("tr,[role=row]"))ok.push("words in #6b7688: "+glyph);
      if(/^When$/i.test(t)&&!e.closest(".lg-rb-row")) {
        if(e.closest("thead,th,[role=columnheader],label,.form-label")||e.parentElement.querySelector("select[name=kind],select[aria-label=When]")||groups(/time on a screen/i).some(s=>e.parentElement.contains(s)&&!e.parentElement.querySelector("table")))
          ok.push('"when" in '+hex(css(e).color)+' on '+(hex(css(e).backgroundColor)||'nothing')+' instead of #5b3fd6 on #efeaff');
      }
      if(/^(?:WF|Walk) \d+ /.test(t))ok.push("a name from inside the program: "+t.slice(0,40));
      if(t==="Remove"&&css(e).color==="rgb(163, 48, 42)")ok.push("words in #a3302a: Remove");
      if(t==="Copy a theme colour"){
        const range=document.createRange();
        for(const n of e.childNodes)if(n.nodeType===3&&n.data.trim()){
          range.selectNodeContents(n);
          if(range.getClientRects().length===1)ok.push("palette caption");
        }
      }
      if(e.matches("select")){
        const wrapper=e.closest(".popup-selection")||e.parentElement;
        const face=wrapper.closest(".popup-selection")||all(".popup-selection",wrapper.parentElement).find(x=>text(x)===selected(e));
        if(!face)continue;
        const label=e.getAttribute("aria-label")||e.name;
        for(const x of [face,...all("*",face)])if(own(x)&&own(x)===selected(e)){
          const b=rect(e),a=rect(x);
          if(Math.min(b.right,a.right)>Math.max(b.left,a.left)&&Math.min(b.bottom,a.bottom)>Math.max(b.top,a.top))
            ok.push("covered by "+own(x).slice(0,40)+": "+label.slice(0,40));
        }
      }
    }
    return ok;
  })()`);
  return result.filter(({ rule, says }) => {
    if (rule === "Words" && /^label of \d+ words: (?:If another pop-up is open|Set on parts · \d+)$/.test(says)) return false;
    if (rule === "Words" && allowed.includes("palette caption") && /^a hint on \d+ lines: Copy a theme colour$/.test(says)) return false;
    return !allowed.includes(says);
  });
}

type ReviewFinding = Finding & { key: string };
const patches: Record<string, [string, string]> = {
  columns: ["display", "none"], card: ["border-radius", "1px"], actions: ["transform", "translateX(35px)"], heading: ["letter-spacing", "3px"],
  cell: ["padding-left", "27px"], arrow: ["font-size", "25px"], frequency: ["visibility", "hidden"],
  "overlap feedback": ["top", "65px"], "condition mark": ["color", "red"],
  "seconds gap": ["transform", "translate(23px, 23px)"], "answer alignment": ["top", "96px"],
  "palette gap": ["transform", "translateY(45px)"], "palette placement": ["transform", "none"],
  "condition fields": ["border-radius", "13px"], "condition layout": ["top", "65px"],
  "answer switches": ["visibility", "hidden"], "advanced condition": ["color", "transparent"],
};
async function reviewChecks(p: Page, id: string) {
  const measure = () => p.evaluate(`P132.review(${JSON.stringify(id)})`) as Promise<ReviewFinding[]>;
  const before = await measure(), out: Finding[] = [...before];
  const targets = await p.evaluate("Object.keys(window.plants132)") as string[];
  const needed: Record<string, string[]> = {
    "logic-popups": ["card", "actions", "frequency", "arrow", ...(p.viewportSize()!.width === 1280 ? ["heading", "cell", "columns"] : [])],
    "popup-colour": ["palette gap", "palette placement"],
    "popup-rule-long": ["answer alignment"], "popup-when": ["answer alignment"],
    "popup-rule-unsaved": ["seconds gap"], "popup-rule-typing": ["seconds gap"],
    "popup-condition-advanced": ["advanced condition"],
  };
  const screen = id.split(" ")[0]!;
  const expected = needed[screen] ?? [];
  if (/^popup-(?:only-when|condition(?:-list|-not-in)?)$/.test(screen)) {
    expected.push("condition fields", "condition layout");
    if (/-list|-not-in/.test(screen)) expected.push("answer switches");
  }
  if (screen.startsWith("popup-overlap-")) expected.push("overlap feedback");
  for (const key of expected) if (!targets.includes(key)) out.push({ rule: "Controls", says: "missing " + key + " in " + id });
  // Do not rely on a pre-existing red finding to prove a planted break.
  for (const key of targets) {
    const [name, value] = patches[key]!;
    const e = await p.evaluateHandle(`window.plants132[${JSON.stringify(key)}]`);
    const old = await e.evaluate((el: any) => el.getAttribute("style"));
    try {
      await e.evaluate((el: any, [k, v, which]: string[]) => {
        el.style.setProperty("transition", "none", "important");
        if (k === "top") el.style.setProperty("position", "relative", "important");
        el.style.setProperty(k, v, "important");
        if (which === "palette placement") {
          const button = (globalThis as any).P132.action(/^Save$/i).getBoundingClientRect();
          const box = el.getBoundingClientRect();
          el.style.setProperty("transform", "translate(" + (button.left - box.left) + "px," + (button.top - box.top) + "px)", "important");
        }
      }, [name, value, key]);
      await settle(p);
      const red = (await measure()).find(f => f.key === key && !before.some(old => old.says === f.says));
      const fault = key === "palette placement" ? "moved the colour menu over Save" : key + " " + name + " " + value;
      if (red) noteBreak(red.rule, id + " " + fault, red.says);
      else out.push({ rule: "Controls", says: "missed " + key + " " + name + " " + value });
    } finally {
      await e.evaluate((el: any, style: string | null) => style === null ? el.removeAttribute("style") : el.setAttribute("style", style), old);
      await e.dispose();
      await measure();
    }
  }
  return out;
}
async function design(p: Page, screen: string, names: string[], problem?: string) {
  const width = p.viewportSize()!.width;
  const findings: Finding[] = [];
  const id = screen + " " + width;
  await p.evaluate(([n, m]) => (globalThis as any).P132.mark(n, m), [names, Object.values(lines)]);
  await p.evaluate(`P132.all('*',P132.area()).filter(e=>P132.own(e)===${JSON.stringify(longAnswer)}).forEach(e=>e.setAttribute("data-t132-name",""))`);
  const r = await p.locator(root).count() ? region : { ...region, root: "body" };
  if (problem) findings.push({ rule: "Controls", says: problem });
  if (screen === "popup-condition-advanced") await p.locator(root).locator(".lg-rb-advanced pre").evaluateAll((pres: any[]) => pres.forEach(e => e.setAttribute("data-t132-name", "")));
  await picture(p, screen).catch(e => findings.push({ rule: "Look", says: String(e) }));
  if (await p.locator("select[data-t132-menu]").count()) await p.keyboard.press("Escape");
  findings.push(...await popupJudge(p, r), ...await read<Finding[]>(p, "extra()"), ...await reviewChecks(p, id));
  if (await p.locator(".lg-editor-head").count()) findings.push(...await judge(p, { root: ".lg-editor-head" }));
  const one = async () => twice(await read<string[]>(p, "labels()"));
  findings.push(...await one());
  // A long list may scroll. Only the common settings have to fit together.
  const minimal = async (): Promise<Finding[]> => {
    const bounds = await read<number[][]>(p, `common().flat().map(x=>[x.box.top,x.box.bottom]).concat(all('[data-t132-far]',area()).map(e=>[rect(e).top,rect(e).bottom]))`);
    const height = p.viewportSize()!.height;
    if (bounds.length && Math.max(...bounds.map(x => x[1]!)) - Math.min(...bounds.map(x => x[0]!)) > height + 1)
      return [{ rule: "Minimal", says: "common settings outside one window " + JSON.stringify(bounds) }];
    if (screen === "popup-rule" && (bounds.length !== 4 || bounds.some(([a, b]) => a! < -1 || b! > height + 1)))
      return [{ rule: "Minimal", says: "expected four visible settings " + JSON.stringify(bounds) }];
    return [];
  };
  findings.push(...await minimal());
  if (screen === "popup-rule") {
    await read(p, `common().flat().forEach((item,i)=>{
      const e=all('button,select,summary,[role=button]',area()).find(x=>rect(x).top===item.box.top&&rect(x).left===item.box.left);
      if(e)e.setAttribute("data-t132-common",String(i));
    })`);
    for (const control of await p.locator("[data-t132-common]").all()) {
      const selector = `[data-t132-common="${await control.getAttribute("data-t132-common")}"]`;
      findings.push(...(await judge(p, { root: selector, fits: true })).filter(f => f.rule === "Minimal"));
    }
  }
  const put = (html: string, style: Obj = {}) => `(() => { const x=document.createElement("div"); x.id="fault132"; x.innerHTML=${JSON.stringify(html)};
    const box=P132.all(".lg-rb-row,[data-lg-rb-row]",P132.area())[0];
    (box||document.querySelector('${r.root}')).append(x);
    for(const [k,v] of Object.entries(${JSON.stringify({ transition: "none", ...style })})) x.style.setProperty(k,v,"important");
    return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))) })()`;
  const undo = `document.getElementById("fault132")?.remove()`;
  const plants = [
    ["Words", "four-word label", put("<label>Four words stand here</label>")],
    ["Controls", "range slider", put('<input type="range">')],
    ["Look", "pink text", put("Wrong ink", { color: "#ff00ab" })],
    ["Phone and computer", "Logic tab on another line", `(()=>{
      const e=document.querySelector('.lg-qgroup[data-qgroup="Logic"]');
      window.old132=e.getAttribute("style");
      for(const [k,v] of Object.entries({transition:"none",position:"relative",top:"42px"})) e.style.setProperty(k,v,"important");
      return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))})()`],
    ["Funnel editor", "sixth tab", `(()=>{const x=document.createElement('button');x.className='lg-qgroup';x.id='fault132';x.innerText='Sixth';document.querySelector('.lg-qtabs').append(x);x.style.setProperty("display","block","important")})()`],
  ] as const;
  for (const [rule, what, plant] of plants) {
    const back = rule === "Phone and computer" ? `(()=>{
      const e=document.querySelector('.lg-qgroup[data-qgroup="Logic"]');
      if(window.old132===null)e.removeAttribute("style");else e.setAttribute("style",window.old132)})()`: undo;
    if (!await breakIt(p, r, rule, id + " " + what, plant, back)) findings.push({ rule, says: "missed " + what });
  }
  for (const [rule, what, plant, measure] of [
    ["One place", "two copies of Seconds", put('<label>Seconds<input type="number" value="5"></label>'.repeat(2)), one],
    ["Minimal", "common settings two windows apart", put('<div data-t132-far>When</div><div data-t132-far style="position:relative!important;top:200vh!important">Where</div>'), minimal],
  ] as const) {
    const was = await measure();
    await p.evaluate(plant);
    const red = (await measure()).find(f => !was.some(x => x.says === f.says));
    await p.evaluate(undo);
    if (red) noteBreak(rule, id + " " + what, red.says);
    else findings.push({ rule, says: "missed " + what });
  }
  return findings;
}

type Draft = { id: string; edit: string; rules: Obj[]; names: string[] };
const settings = (id: string) => "/dyn/l7/settings?quote=" + id;
const timers = (id: string) => "/dyn/l1/variables?quote_id=" + id;
const pathRules = /\/dyn\/l7\/settings\b/;
// The Variables tab has its own L1 load. The picker uses the shared variables catalogue.
const pathTimers = /\/dyn\/variables\b/;
const bookmark = "#tab=dyn-popups";
const back = EDITOR + "/admin/leadgen/quotes";
const question = (label: string, answers: string[]) => ({
  type: "ButtonAnswerGroup", question_id: "q_" + label.toLowerCase(), question_key: label.toLowerCase(), internal_field: label.toLowerCase(),
  answer_type: "enum", required: true, props: { label, auto_advance: false },
  choices: answers.map((value, i) => ({ label: value, value, analytics_id: "pick_" + i })),
});
const tea = { when: "drink", op: "eq", value: "Tea" };
async function world(s: Stage) {
  const popup = (name: string) => s.section(name, [words(name), next()], { display_mode: "popup" });
  const wait = await popup("Wait"), later = await popup("Later"), long = await popup(longName);
  const welcome = await s.section("Welcome", [words("Welcome"), next()]);
  const details = await s.section("Details", [words("Details"), question("Drink", ["Water", "Tea"]), question("Flavour", seven), next()]);
  const inventory = () => s.db.prepare("SELECT public_id,section_name FROM leadgen_sections WHERE display_mode='popup' AND status='active'").all() as Obj[];
  for (let i = inventory().length; i < 200; i++) await popup("Stop " + String(i + 1).padStart(3, "0"));
  const active = inventory();
  same(active.length, 200, "active pop-ups");
  const names = active.map(x => String(x.section_name));
  const saved = async (id: string): Promise<Obj[]> => (await s.send("GET", settings(id))).rules;
  const draft = async (id: string, edit: string): Promise<Draft> => ({ id, edit, rules: await saved(id), names });
  const fixture = async (num: number) => {
    const { id, f } = s.db.prepare("SELECT q.public_id id,f.public_id f FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id=q.id WHERE q.id=?").get(num) as Obj;
    return draft(id, EDITOR + "/admin/leadgen/quotes/" + id + "/edit?funnel=" + f);
  };
  const basic = { id: "first", popup: wait, trigger: { kind: "back_press" }, where: [details], once: true };
  const time = { ...basic, trigger: { kind: "time_on_screen", seconds: 5 } };
  const clock = { ...basic, id: "second", popup: later, trigger: { kind: "timer_end", timer: "timer:t1" } };
  const withTea = { ...basic, show_when: tea };
  const condition = { ...basic, trigger: { kind: "condition", condition: tea } };
  const after = { ...basic, trigger: { kind: "after_answer", question: "drink", value: "Tea" }, once: "screen_visit", panel: "button_primary_bg" };
  async function walkFit() {
    const copy = await s.send("POST", "/quotes/17/duplicate", { quote_name: "Walk-fit style copy", copy_sections: false });
    const data = await s.send("GET", settings(copy.public_id));
    const q = data.questions.find((x: Obj) => x.choices?.length);
    const rule = {
      ...after, popup: data.rules[0].popup, where: [data.screens[0].section_public_id],
      trigger: { kind: "after_answer", question: q.question_key, value: q.choices[0].value }
    };
    await s.send("PUT", settings(copy.public_id), { rules: [rule] });
    return fixture(copy.id);
  }
  async function make(name: string, list: Obj[], own = [details]) {
    const q = await s.funnel(name, welcome, own);
    if (list.some(x => x.trigger.kind === "timer_end")) {
      await s.send("PUT", timers(q.id), { v: 1, calcs: [], samples: {}, timers: [{ id: "t1", label: "Clock", start: details, seconds: 600 }] });
    }
    if (list.length) await s.send("PUT", settings(q.id), { rules: list });
    // The earlier settings panel writes the same rules endpoint, keyed by saved id.
    if (["Back", "Tea", "Condition", "After answer", "Clock"].includes(name)) {
      const [first] = await saved(q.id);
      same(first?.id, basic.id, "rule saved before overlap");
      list = list.map(x => x.id === first!.id ? { ...x, if_another_open: "skip_time" } : x);
      await s.send("PUT", settings(q.id), { rules: list });
    }
    const d = await draft(q.id, q.edit);
    same(d.rules, list, name + " saved rules");
    return d;
  }
  const plans = {
    walk: () => fixture(16), original: () => fixture(17),
    fit: walkFit, answer: () => make("After answer", [after]),
    empty: () => make("No rules", []), basic: () => make("Back", [basic]), tea: () => make("Tea", [withTea]),
    condition: () => make("Condition", [condition]),
    many: () => make("Full plan", Array.from({ length: 20 }, (_, i) => ({ ...basic, id: "slot" + i, popup: i === 0 ? long : active.at(-i)!.public_id }))),
    long: () => make("Long words", [{ ...after, trigger: { kind: "after_answer", question: "flavour", value: longAnswer }, popup: long }]),
    // A disjunction of two conjunctions cannot be flattened into this builder's rows.
    advanced: () => make("Earlier comparison", [{ ...condition, trigger: {
      kind: "condition", condition: { match: "any", conditions: [
        { match: "all", conditions: [tea, { when: "flavour", op: "eq", value: "Milk" }] },
        { match: "all", conditions: [{ ...tea, value: "Water" }, { when: "flavour", op: "eq", value: "Coffee" }] },
      ] },
    } }]),
    list: () => make("Seven answers", [{ ...basic, trigger: { kind: "condition", condition: { when: "flavour", op: "in", values: seven.slice(0, 2) } } }]),
    timer: () => make("Clock", [time, clock]),
    percent: () => make("Percent", [{ ...basic, trigger: { kind: "part_percent", part: "q_drink", percent: 35 } }]),
    parts: async () => {
      const part = await s.section("Details with button", [words("Details"), question("Drink", ["Water", "Tea"]),
      { ...next(2), props: { label: "Open", dyn: { button_action: { do: "popup_open", popup: wait } } } }, next()]);
      return make("Part opens Wait", [{ ...basic, where: [part] }], [part]);
    },
  };
  type Plan = keyof typeof plans;
  const cache = new Map<Plan, Draft>();
  async function get(key: Plan) {
    if (!cache.has(key)) cache.set(key, await plans[key]());
    return cache.get(key)!;
  }
  let serial = 0;
  async function fresh() {
    const d = await make("Seconds " + ++serial, [time]);
    same(d.rules[0]?.trigger.seconds, 5, "starting Seconds");
    return d;
  }
  const pair = () => make("Pair " + ++serial, [{ ...basic, id: "other", popup: later, if_another_open: "wait_then_open" },
  { ...time, if_another_open: "wait_then_open" }]);
  const blank = () => make("New plan " + ++serial, []);
  return { s, get, fresh, pair, blank, saved, active, names, wait, details };
}
type World = Awaited<ReturnType<typeof world>>;
type Plan = Parameters<World["get"]>[0];

type Fault = "untagged" | "overlap" | "refused" | "field" | "unknown field" | "empty refusal" | "broken refusal" | "plain refusal" | "server" | "offline" | "partial" | "empty" | "plain" | "unconfirmed" | "lost" | "timeout" | "slow stored";
type Wire = { method: string; path: string; body: string; version?: string; returned?: string; status?: number; stored?: boolean };
function latch() {
  let release!: () => void;
  const wait = new Promise<void>(done => { release = done });
  return { wait, release };
}
async function open(w: World, width: number, d: Draft, options: { fail?: RegExp; fault?: Fault; holdTimer?: boolean; history?: boolean } = {}) {
  const p = await w.s.open(width, width === 390 ? 844 : 900);
  p.setDefaultTimeout(2500);
  p.setDefaultNavigationTimeout(12000);
  const gate = {
    hold: false, reply: undefined as Fault | undefined, arrived: false, started: 0, allow: latch(), timer: latch(), requests: [] as Wire[],
    reads: [] as string[], changes: 0, errors: [] as string[], failedRead: false, failRefresh: false, faults: new Map<number, Fault>()
  };
  if (!options.holdTimer) gate.timer.release();
  const fail = async (route: Route, fault: Fault) => {
    const status = /refus|field|overlap/.test(fault) ? 400 : fault === "server" ? 503 : 200;
    if (["offline", "lost", "timeout", "slow stored"].includes(fault)) return route.abort("connectionreset");
    const body = fault.startsWith("empty") ? "" : /plain/.test(fault) ? bad : /partial|broken/.test(fault) ? '{"saved":true,"error":"' + bad :
      JSON.stringify({
        error: bad, ...(fault === "overlap" && { issues: [{ path: "rules[1].if_another_open", code: "invalid_if_another_open", message: bad }] }), code: "unknown_code", message: bad, detail: bad, ...(fault.includes("field") &&
          { issues: [{ path: "rules[0].trigger.seconds", code: fault === "field" ? "invalid_seconds" : "unknown_code", message: bad }] })
      });
    await route.fulfill({ status, body, contentType: "application/json" });
  };
  await p.addInitScript(eyes);
  // Also catch a message removed by a later repaint or background check.
  await p.addInitScript(String.raw`(() => {
    const leaks=window.leaks132=[];
    new MutationObserver(changes=>{
      for(const change of changes)for(const node of change.type==='characterData'?[change.target]:change.addedNodes){
        const e=node.nodeType===3?node.parentElement:node;
        if(!e?.closest?.('.lg-qpanel[data-panel="dyn-popups"],[role=alert],[role=status]')||!e.checkVisibility())continue;
        const words=e.innerText||"";
        if(/zebra|unknown_code|unexpected (token|end)|networkerror|failed to fetch|aborterror|syntaxerror/i.test(words)) leaks.push(words);
      }
    }).observe(document,{subtree:true,childList:true,characterData:true});
  })()`);
  await p.route("**/api/admin/leadgen/**", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search, method = req.method();
    try {
      if (method === "GET") {
        // The settings host also requests the question index, with an explicit JSON Accept.
        if (pathTimers.test(path) && req.headers().accept === "application/json") return await route.fallback();
        gate.reads.push(path);
        if (gate.failRefresh && pathRules.test(path) && gate.changes) return await fail(route, "server");
        if (pathTimers.test(path)) await gate.timer.wait;
        if (options.fail?.test(path)) {
          gate.failedRead = true;
          if (options.fault === "untagged") {
            const response = await w.s.ask(path, { method, headers: req.headers() });
            const headers = new Headers(response.headers);
            if (!response.ok || !headers.has("etag")) gate.errors.push("expected a tagged opening read, got " + response.status);
            headers.delete("etag");
            return await route.fulfill({ status: response.status, headers: Object.fromEntries(headers), body: Buffer.from(await response.arrayBuffer()) });
          }
          return await fail(route, options.fault!);
        }
        return await route.fallback();
      }
      if (/preview|example|sample|check-save|double-count|compare|\/plan\b/.test(path)) return await route.fallback();
      const body = req.postData() ?? "", hit: Wire = { method, path, body, version: req.headers()["if-match"] };
      gate.started = Date.now();
      gate.requests.push(hit);
      if (pathRules.test(path) && (!hit.version || hit.version.trim() === "*")) gate.errors.push("unprotected rule write " + JSON.stringify(hit));
      const reply = gate.faults.get(gate.requests.length) ?? gate.reply;
      gate.reply = undefined;
      const after = reply === "lost" || reply === "slow stored";
      const send = async () => {
        const before = await w.saved(d.id);
        const res = await w.s.ask(path, { method, headers: req.headers(), body });
        hit.status = res.status; hit.returned = res.headers.get("etag") ?? undefined;
        hit.stored = !isDeepStrictEqual(before, await w.saved(d.id));
        if (hit.stored) gate.changes++;
        return res;
      };
      const res = after ? await send() : undefined;
      gate.arrived = true;
      if (gate.hold || reply === "timeout" || reply === "slow stored") await gate.allow.wait;
      if (reply && reply !== "untagged") return await fail(route, reply);
      const answer = res ?? await send();
      const headers = new Headers(answer.headers);
      if (reply === "untagged") headers.delete("etag");
      await route.fulfill({ status: answer.status, headers: Object.fromEntries(headers), body: Buffer.from(await answer.arrayBuffer()) });
    } catch (e) { if (!p.isClosed()) { gate.errors.push(String(e)); await route.abort().catch(() => { }); } }
  });
  const close = async () => { gate.timer.release(); gate.allow.release(); await p.context().close() };
  async function ready() {
    await p.waitForFunction("P132.locate()", undefined, { timeout: 5000 });
    if (!options.fail?.test(settings(d.id)) && d.rules.length) {
      const first = w.active.find(x => x.public_id === d.rules[0]!.popup)!.section_name;
      await p.waitForFunction(`P132.all("*",P132.area()).some(e=>P132.own(e).startsWith(${JSON.stringify(first.slice(0, 6))}))||P132.groups(/^Wait$/).length>0`, undefined, { timeout: 5000 });
    } else if (!options.fail) {
      await p.waitForFunction(String.raw`!!P132.action(/^(?:\+\s*)?(?:Add (?:a )?)?Pop-up rule$/i)`);
    }
    await settle(p);
    await p.evaluate(([n, m]) => (globalThis as any).P132.mark(n, m), [d.names, Object.values(lines)]);
  }
  async function reload() { await p.reload({ waitUntil: "load" }); await ready() }
  try {
    if (options.history) await p.goto(back, { waitUntil: "load" });
    await p.goto(d.edit + bookmark, { waitUntil: "load" });
    await ready();
    return { w, p, d, gate, close, reload };
  } catch (e) {
    const got = await p.locator("body").innerText().catch(() => "no document");
    await close();
    throw new Error("Logic, Pop-ups " + JSON.stringify({ got, errors: pageErrors(p), reads: gate.reads, stopped: String(e) }));
  }
}
type View = Awaited<ReturnType<typeof open>>;
const mark = async ({ p, d }: View) => p.evaluate(([n, m]) => (globalThis as any).P132.mark(n, m), [d.names, Object.values(lines)]);
async function inspect(v: View, press: number = 0) {
  const { p } = v;
  await mark(v);
  const row = await target(p, `rows()[${press}]`);
  await row.click();
  await settle(p);
  await mark(v);
  const common = await read<Obj[][]>(p, "common()");
  check(common.every(g => g.length === 1), "one set of Pop-up, When, How often, Where", common);
  const rule = v.d.rules[press]!;
  const selected = await read(p, `groups(/^Wait$/)[0].value`);
  same(selected, rule.popup, "selected pop-up");
  if (rule.where.length === 1) {
    const screen = v.w.s.db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(rule.where[0]).section_name;
    same(common[3]![0]!.value, screen, "chosen screen");
  }
}
async function dialogFor(p: Page, kind: "timer" | "condition" | "only") {
  if (kind === "timer") {
    if (!await read(p, "groups(/Clock/).length")) await press(p, /^Set timer$/i);
    await p.waitForFunction("P132.groups(/Clock/).length>0");
    return;
  }
  const name = kind === "only" ? /^(?:Set|Edit) (?:only when|condition)$/i : /^Set condition$/i;
  const setter = p.locator(root).locator(kind === "only" ? "[data-l7-show-set]:visible" : "[data-l7-trigger-set]:visible");
  if (await setter.count() === 1) await setter.click();
  else await press(p, name);
  await settle(p);
  await p.locator(root).locator(".lg-rb-row:visible,[data-lg-rb-row]:visible,.lg-rb-advanced:visible").first().waitFor();
  for (const label of ["Done", "Cancel"]) check(await read(p, `!!action(/^${label}$/i)`), "open condition needs " + label, await p.locator(root).innerText());
}
const press = async (p: Page, re: RegExp) => {
  await (await target(p, `action(${re})`)).click(); await settle(p);
};
async function picker(p: Page, re: RegExp) {
  const expr = `groups(${re})`;
  const options = await read<string[][]>(p, expr + ".map(choices)");
  check(options.length === 1, "one picker " + re, options);
  return target(p, expr + "[0]");
}
const popups = /^Wait$/;
const triggers = /presses back|time on a screen|a timer ends/i;
const frequency = /once per visitor/i;
const shape = /bottom sheet/i;
const where = /^(Details|Walk \d+ .+|WF \d+ .+|\d+ screens|All screens)$/i;
async function choose(p: Page, re: RegExp, want: RegExp) {
  const group = await picker(p, re);
  if (await group.evaluate((e: any) => e.tagName === "SELECT")) {
    const opts = await group.locator("option").allTextContents();
    const index = opts.findIndex(x => want.test(x.trim()));
    check(index >= 0, "choice " + want, opts);
    await group.selectOption({ index });
  } else await group.getByText(want).click();
  await settle(p);
}
const seconds = (p: Page) => p.locator(root).locator('input[type=number]:visible');
const save = (p: Page) => p.locator(root).getByRole("button", { name: /^Save(?: rules| pop-ups)?$/i }).filter({ visible: true });
async function edit(v: View, n: number) {
  // On the earlier editor the fields are already exposed. Exercise the Save
  // behaviour there too, independently of the missing disclosure rows.
  if (!await seconds(v.p).count()) await inspect(v);
  same(await seconds(v.p).inputValue(), "5", "Seconds on opening");
  await seconds(v.p).fill(String(n));
}
async function message(v: View, key: keyof typeof lines, timeout = 3000) {
  const { p, gate } = v, wanted = lines[key];
  const body = p.locator("body");
  await p.waitForFunction(t => (globalThis as any).document.body.innerText.includes(t), wanted, { timeout }).catch(() => { });
  await settle(p);
  const shown = (await body.innerText()).replace(/\s+/g, " ");
  const state = { asked: p.asked, said: pageErrors(p), gate: gate.errors, writes: gate.requests, shown };
  same(await p.evaluate("window.leaks132"), [], "no server text, even during repaint");
  check(!/zebra|unknown_code|unexpected (token|end)|networkerror|failed to fetch|aborterror|\[object|syntaxerror|undefined\b/i.test(shown) && !p.asked.length && !pageErrors(p).length && !gate.errors.length, "private or browser words", state);
  same(Object.values(lines).flatMap(t => Array(shown.split(t).length - 1).fill(t)), [wanted], "one message " + JSON.stringify(state));
  const bounds = await read<number[]>(p, `(()=>{const e=all("*").reverse().find(x=>text(x).includes(${JSON.stringify(wanted)}));if(!e)return [];
    const b=rect(e);return [b.height,parseFloat(css(e).lineHeight)||parseFloat(css(e).fontSize)*1.4,b.left,b.right]})()`);
  check(bounds.length && bounds[0]! <= bounds[1]! * (p.viewportSize()!.width === 390 ? 2 : 1) + 2 && bounds[2]! >= 0 && bounds[3]! <= p.viewportSize()!.width + 1, "message fits", bounds);
}
async function unchanged(v: View) {
  await settle(v.p);
  same([v.gate.requests, v.gate.errors, v.p.asked, pageErrors(v.p)], [[], [], [], []], "no writes, warnings or errors");
  same(await v.w.saved(v.d.id), v.d.rules, "saved plan");
}
async function stored(v: View, n: number) {
  const actual = await v.w.saved(v.d.id);
  same(actual.map(r => r.trigger.seconds), [n], "stored seconds");
}
async function hold(v: View, reply?: Fault) {
  v.gate.hold = true; v.gate.reply = reply;
  const button = save(v.p);
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  await button.click();
  await expect.poll(() => v.gate.arrived, { timeout: 4000, message: "Save reached the gate" }).toBe(true);
  return box;
}
function release(v: View) { v.gate.hold = false; v.gate.allow.release() }
async function look(v: View, name: string) {
  const faults = await design(v.p, name, v.d.names);
  for (const rule of rules) {
    const found = faults.filter(f => f.rule === rule);
    expect.soft(found.length, `Design ${rule} ${name} ${v.p.viewportSize()!.width} ${JSON.stringify(found)}`).toBe(0);
  }
}


function replayed(v: View, next?: number) {
  const req = v.gate.requests;
  const sent = ({ method, path, body, version }: Wire) => ({ method, path, body, version });
  same(req.length, next === undefined ? 2 : 3, "calls including the one exact retry " + JSON.stringify(req));
  same(sent(req[1]!), sent(req[0]!), "uncertain request first, with original ETag");
  if (next !== undefined) {
    check(req[1]!.returned && req[2]!.version === req[1]!.returned, "fresh version for changed draft", req);
    same(JSON.parse(req[2]!.body).rules[0].trigger.seconds, next, "current draft second");
  }
}

const settingsSave = (p: Page) => p.getByRole("button", { name: "Save settings", exact: true }).filter({ visible: true });
async function changeOverlap(v: View, skip = true) {
  await choose(v.p, /skip this time/i, skip ? /skip this time/i : /wait.*open/i);
}
async function overlapLine(v: View, key: "unsure" | "refused" | "conflict") {
  await message(v, key);
  const state = await read(v.p, `(()=>{
    const choice=groups(/skip this time/i)[0], line=all("*",area()).reverse().find(e=>text(e)===${JSON.stringify(lines[key])});
    return {picked:choice&&selected(choice),bar:choice&&rect(choice),message:line&&rect(line)}
  })()`);
  const { message: b, bar: a } = state;
  check(/skip this time/i.test(state.picked) && b && a && b.top >= a.bottom - 1 && b.top - a.bottom <= 16 && b.right > a.left && b.left < a.right,
    "one house line under the changed overlap bar", state);
}
async function table(v: View) {
  const { p, d } = v;
  await mark(v);
  const rows = await read<Obj[]>(p, "summary()");
  const words = await p.locator(root).innerText();
  const count = await read<number>(p, `all('table,[role=table],[data-l7-table]',area()).length`);
  check(count === 1 && rows.length === d.rules.length, "one table with one line per rule", { count, rows, words });
  const wide = p.viewportSize()!.width === 1280;
  if (wide) {
    const heads = await read<string[]>(p, `all('thead th,[role=columnheader]',area()).map(text).filter(Boolean).map(t=>t.toLowerCase())`);
    same(heads, ["pop-up", "when", "where", "how often"], "column heads");
  }
  for (const [i, row] of rows.entries()) {
    const rule = d.rules[i]!;
    const expected = v.w.active.find(x => x.public_id === rule.popup)?.section_name;
    check(row.name === expected || row.name.endsWith("…") && expected?.startsWith(row.name.slice(0, -1)), "row name", { row, expected });
    check(row.lines === (wide ? 1 : 2) && (wide ? Math.abs(row.height - 32) <= 1 : row.dots === 2) && row.arrow, "row layout", row);
    const trigger: Record<string, RegExp> = { leave_pointer: /leav|pointer/i, condition: /condition|when|answer/i, back_press: /back/i, after_answer: /answer|drink|flavour/i, time_on_screen: /time|second|\ds\b/i, timer_end: /timer|clock/i, manual: /manual|part|tap|button|link/i };
    if (trigger[rule.trigger.kind]) check(trigger[rule.trigger.kind]!.test(row.words), "trigger on row", row);
    if (rule.where.length === 1) {
      const name = v.w.s.db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(rule.where[0]).section_name;
      check(row.words.includes(name) || row.words.includes(name.slice(0, 8)), "screen on row", { name, row });
    }
    check((rule.once === false ? /every|always/i : rule.once === true ? /visitor/i : /\bvisit\b/i).test(row.words), "frequency on row", row);
  }
  check(!/Where and how often|^Opens$/im.test(words) && !await read(p, "all('select',area()).length"), "no second rule picker", words);
  check((d.rules.length === 20 || await read(p, String.raw`!!action(/^\+\s*Pop-up rule$/i)`)) && await save(p).count() === 1, "Add and Save under table", words);
}
async function inventory(v: View) {
  const p = v.p;
  await press(p, /^Look$/i);
  await press(p, /^Only when\b/i);
  await dialogFor(p, "only");
  const shown = await p.locator(root).innerText();
  const labels = await read<string[]>(p, "labels()");
  same(twice(labels), [], "each setting once " + JSON.stringify(labels));
  for (const label of ["When", "Where", "How often", "Shape", "Panel colour", "Only when", overlap])
    check(labels.some(t => t === label || t.startsWith(label + " ")), "missing " + label, { labels, shown });
  const layout = await read<Obj>(p, `(()=>{
    const item=common().map(g=>g[0].box), choice=groups(/skip this time/i)[0], edit=action(/^Edit pop-up$/i);
    const remove=all(click,area()).filter(e=>text(e)==="Remove"&&!e.closest(".lg-rb-row,[data-lg-rb-row]")).at(-1);
    return {item,overlap:choice&&rect(choice),edit:edit?.getAttribute("href"),remove:remove&&rect(remove),
      removeInk:remove&&css(remove).color,linkInk:edit&&css(edit).color};
  })()`);
  const [open, when, often, where] = layout.item;
  check(layout.overlap?.top >= often.bottom - 1 && layout.overlap?.top < layout.remove?.top, "overlap under How often, inside rule", layout);
  check(layout.edit?.includes(v.w.wait) && layout.linkInk === "rgb(42, 93, 147)" && ["rgb(163, 48, 42)", "rgb(192, 57, 43)"].includes(layout.removeInk), "blue Edit and red Remove", layout);
  if (p.viewportSize()!.width === 390)
    check(open.bottom <= when.top + 1 && when.bottom <= often.top + 1 && often.bottom <= where.top + 1, "one column in build order", layout);
  else {
    const lefts: number[] = [];
    for (const item of layout.item) if (!lefts.some(x => Math.abs(item.left - x) < 10)) lefts.push(item.left);
    check(lefts.length === 2, "two columns", layout);
  }
  for (const [re, all] of [
    [popups, [/^Wait$/, /^Later$/]], [frequency, [/once.*visit/i, /every time/i, /once.*screen/i]],
    [triggers, [/back/i, /leav|pointer/i, /condition/i, /after.*answer/i, /time on/i, /timer/i, /button|manual|linked/i]],
    [shape, [/default/i, /bottom sheet/i, /centre card/i, /toast/i, /phone.*card/i]], [/skip this time/i, [/skip this time/i, /wait.*open/i]],
  ] as const) {
    await picker(p, re);
    const opts = await read<string[]>(p, `choices(groups(${re})[0])`);
    for (const option of all) check(opts.some(t => option.test(t)), "missing " + option, opts);
    if (re === triggers) check(opts.filter(t => t && !/choose|select/i.test(t)).length >= 8, "eight triggers", opts);
  }
  check(await read(p, `/skip this time/i.test(selected(groups(/skip this time/i)[0]))`), "stored overlap", shown);
  check(await read(p, `!!action(/^Edit pop-up$/i) && !!action(/^Remove$/i) && !!action(/^Save settings$/i)`), "rule actions", shown);
  return read(p, `[labels(),all('select,input,textarea,[aria-pressed]',area()).map(e=>[e.value,e.checked,e.getAttribute('aria-pressed')])]`);
}
async function whereList(v: View) {
  await press(v.p, where);
  const got = await read<Obj>(v.p, `(()=>{
    const inputs=all(switches,area()), start=inputs[0];
    let r=start;
    while(r && r!==area() && !(/auto|scroll/.test(css(r).overflowY)&&r.scrollHeight>r.clientHeight+1)) r=r.parentElement;
    return {count:inputs.length,first:start?.checked||start?.getAttribute('aria-checked')==='true',
      search:all('input[type=search],input[placeholder],input[type=text]',area()).length,
      height:r&&r!==area()?rect(r).height:0, names:inputs.map(e=>text(e.closest('label')||e.parentElement))};
  })()`);
  check(got.first && got.count > 1 && got.search && (got.count < 8 || got.height > 0 && got.height <= 241), "Where, chosen first with search and internal scroll", got);
  return got;
}
async function conditionBox(p: Page, list = false) {
  const boxes = await read<Obj[]>(p, "condition()");
  same(boxes.length, 1, "one light condition box with Remove " + JSON.stringify(boxes));
  const box = boxes[0]!;
  check(box.ground === "rgb(247, 249, 252)" && box.fields.length >= 2 && box.removeInRow && box.lines === (p.viewportSize()!.width === 390 ? 2 : 1) && box.fields.every(([c, r]: string[]) => c === "rgb(255, 255, 255)" && r === "5px"), "white condition fields, 5px, one or two lines with Remove", box);
  if (list) {
    check(box.switches === 7 && box.scroll, "seven switches scroll inside the condition", box);
    same(box.answers.map(([name]: [string]) => name).sort(), [...seven].sort(), "seven authored answers inside the box");
  }
  else check(box.fields.length >= 3 && /\bis\b|=/.test(box.fields[1][2]) && /Tea/.test(JSON.stringify(box.fields)) && /Drink/i.test(JSON.stringify(box.fields)), "Drink is Tea", box);
}
async function showPicker(p: Page, re: RegExp) {
  const item = await picker(p, re);
  if (await item.evaluate((e: any) => e.tagName === "SELECT")) {
    await item.evaluate((e: any) => e.setAttribute("data-t132-menu", ""));
    await item.focus();
    await item.press("Alt+ArrowDown");
    // Keep it open through picture(). Native chrome may be outside the bitmap.
  } else await item.locator("button").first().focus();
}
const screens = {
  "logic-popups": "walk", "popup-rule": "walk", "popup-open": "many", "popup-colour": "fit", "popup-shape": "walk",
  "popup-frequency": "walk", "popup-where": "walk", "popup-when": "fit", "popup-only-when": "tea",
  "popup-condition": "condition", "popup-timer": "timer", "logic-popups-empty": "empty", "logic-popups-many": "many",
  "popup-condition-summary": "condition", "popup-only-condition-summary": "tea",
  "popup-rule-long": "long", "popup-condition-advanced": "advanced", "popup-condition-list": "list", "popup-rule-parts": "parts",
} as const;
async function show(v: View, screen: keyof typeof screens) {
  const p = v.p;
  if (screen.startsWith("logic-popups")) return;
  if (screen === "popup-rule-parts") return press(p, /Set on parts/i);
  await inspect(v, screen === "popup-timer" ? 1 : 0);
  if (screen === "popup-shape" || screen === "popup-colour") await press(p, /^Look$/i);
  switch (screen) {
    case "popup-open": return showPicker(p, popups);
    case "popup-frequency": return showPicker(p, frequency);
    case "popup-shape": return showPicker(p, shape);
    case "popup-when": return showPicker(p, triggers);
    case "popup-timer":
      await dialogFor(p, "timer");
      return showPicker(p, /Clock/);
    case "popup-only-when": await press(p, /^Only when\b/i); await dialogFor(p, "only"); return conditionBox(p);
    case "popup-where": await whereList(v); return;
    case "popup-colour": {
      const box = await target(p, `(()=>{let e=field(/^Panel colour$/i);while(e&&e!==area()&&!e.querySelector("select,input[type=color],button"))e=e.parentElement;return e})()`);
      const parts = await box.evaluate((e: any) => ({ words: e.innerText, html: e.innerHTML }));
      check(/…|⋯|\.\.\./.test(parts.html) && /select|▾|▼|svg/i.test(parts.html) && /background|swatch|type="color"/i.test(parts.html), "one colour box with spot, name, more and arrow", parts);
      const menu = box.locator("button:visible").filter({ hasText: /…|⋯|\.\.\./ });
      await menu.first().click();
      await p.waitForFunction("!!P132.field(/^Copy a theme colour$/i)");
      return;
    }
    case "popup-condition-summary": case "popup-only-condition-summary": {
      const only = screen === "popup-only-condition-summary";
      if (only) await press(p, /^Only when\b/i);
      await dialogFor(p, only ? "only" : "condition");
      await press(p, /^Cancel$/);
      const summary = await p.locator(root).innerText();
      check(/Drink.*Tea/i.test(summary.replace(/\s+/g, " ")), "restored condition", summary);
      return;
    }
    case "popup-condition-advanced": {
      await dialogFor(p, "condition");
      const advanced = p.locator(root).locator("details.lg-rb-advanced:visible,details[data-lg-rb-advanced]:visible");
      same(await advanced.count(), 1, "one readable Advanced fold");
      check(!await advanced.evaluate((e: any) => e.open), "Advanced starts closed", await advanced.innerText());
      await advanced.locator("summary").click();
      const original = await advanced.locator("pre:visible").innerText();
      same(JSON.parse(original), v.d.rules[0]!.trigger.condition, "readable original condition");
      await unchanged(v);
      return;
    }
    case "popup-condition": case "popup-condition-list":
      await dialogFor(p, "condition");
      return conditionBox(p, screen === "popup-condition-list");
  }
}

for (const width of [390, 1280]) describe(width + "px", () => {
  let w: World, s: Stage;
  beforeAll(async () => {
    s = await openStage({ runtimeAssets: true, usVisitor: true, ordinaryBrowser: true });
    w = await world(s);
  }, 90_000);
  afterAll(async () => { await s?.close() }, 20_000);
  const visit = async (plan: Plan | "fresh" | "pair" | "blank", body: (v: View) => Promise<void>, opts?: Parameters<typeof open>[3]) => {
    const d = plan === "fresh" || plan === "pair" || plan === "blank" ? await w[plan]() : await w.get(plan);
    const v = await open(w, width, d, opts);
    try { await body(v) } finally { await v.close() }
  };

  for (const plan of ["walk", "fit", "original", "parts", "many"] as const)
    it("T132.1 row 1 one line per rule, " + plan, () => visit(plan, async v => {
      same(v.d.rules.length, { walk: 3, fit: 1, original: 7, parts: 1, many: 20 }[plan], "inventory");
      await table(v);
      if (plan === "parts") {
        const p = v.p;
        const more = /Set on parts\s*·\s*1/i;
        await press(p, more);
        check((await p.locator(root).innerText()).includes("Details with button"), "part row", await p.locator(root).innerText());
        same(await read(p, "all('select,input',area()).length"), 0, "read only");
      }
      await unchanged(v);
    }), 20_000);

  it("T132.1 row 1 P3 card, links, frequency and disclosure arrows", () => visit("walk", async v => {
    await table(v);
    for (const open of [false, true]) {
      if (open) await inspect(v);
      await mark(v);
      const seen = await v.p.evaluate("P132.review()");
      same(seen, [], open ? "open table" : "closed table");
    }
    await unchanged(v);
  }), 20_000);

  for (const plan of ["walk", "fit", "timer", "percent"] as const)
    it("T132.1 row 2 four groups together, " + plan, () => visit(plan, async v => {
      for (const [i, rule] of v.d.rules.entries()) {
        await inspect(v, i);
        const actual = await read<Obj[][]>(v.p, "common()");
        const values = actual.map(g => g[0]!.value);
        check(actual.flat().every(x => x.box.top >= -1 && x.box.bottom <= (width === 390 ? 845 : 901)), "common settings in window", actual);
        const labels = await read<string[]>(v.p, "labels()");
        check(labels.includes("Look") && labels.some(t => /^Only when/.test(t)) && !labels.includes("Shape") && !labels.includes("Panel colour"), "Look and Only when folded", labels);
        check((rule.once === false ? /every time/i : rule.once === true ? /visitor/i : /\bvisit\b/i).test(values[2]), "saved frequency", values);
        const kind: Record<string, RegExp> = {
          leave_pointer: /pointer|leaves/i, condition: /condition/i, back_press: /back/i,
          after_answer: /answer/i, timer_end: /timer/i, time_on_screen: /time on/i,
        };
        if (kind[rule.trigger.kind]) check(kind[rule.trigger.kind]!.test(values[1]), "stored trigger", { rule, values });
        if (plan === "walk") {
          await press(v.p, /^Look$/i);
          const selected = await read(v.p, `selected(groups(${shape})[0])`);
          check((rule.shape === "sheet" ? /^Bottom sheet$/i : /^Centre card$/i).test(selected), "stored shape", { rule, selected });
          await press(v.p, /^Look$/i);
        }
        if (plan === "percent") {
          const shown = await read(v.p, `[text(area()),...all("input,select",area()).map(e=>selected(e)||e.value)]`);
          check(/percent|%/i.test(shown.join(" ")) && /35/.test(shown.join(" ")), "stored percent stays", shown);
        }
        if (plan === "fit") {
          await press(v.p, /^Look$/i);
          const colour = await read(v.p, `[...all("select",area()).map(selected),...all("*",area()).map(own)].filter(Boolean)`);
          check(colour.includes("Button"), "stored panel colour", colour);
        }
      }
      await unchanged(v);
    }), 20_000);

  it("T132.1 row 3 every fold, overlap and choices once", () => visit("tea", async v => {
    await inspect(v); await inventory(v); await conditionBox(v.p);
    for (const re of [/^Done$/i, /^Cancel$/i, /^Always$/i]) check(await read(v.p, `!!action(${re})`), "missing " + re, await v.p.locator(root).innerText());
    await unchanged(v);
  }), 20_000);
  it("T132.1 row 3 overlap belongs to saved id across both saves", () => visit("pair", async v => {
    const p = v.p;
    await inspect(v, 1); await seconds(p).fill("6"); await save(p).click(); await message(v, "saved");
    await mark(v);
    if (!await read(p, `groups(/skip this time/i).length`)) await inspect(v, 1);
    await choose(p, /skip this time/i, /skip this time/i);
    await press(p, /^Save settings$/i);
    await expect.poll(() => v.gate.requests.filter(x => x.status && x.status < 300).length).toBe(2);
    await v.reload(); await inspect(v, 1);
    same((await w.saved(v.d.id)).map(x => [x.id, x.trigger.seconds, x.if_another_open]),
      [["other", undefined, "wait_then_open"], ["first", 6, "skip_time"]], "both settings on second id");
    check(await read(p, `/skip this time/i.test(selected(groups(/skip this time/i)[0]))`), "overlap after reload", v.gate.requests);
    check(v.gate.requests[1]!.body.includes(v.d.rules[1]!.id), "settings refer to rule id", v.gate.requests);
  }), 20_000);
  it("T132.1 row 3 typed answer choices and the saved value", () => visit("answer", async v => {
    await inspect(v);
    const q = await picker(v.p, /^Drink$/i);
    same(await q.evaluate((e: any) => e.selectedOptions[0].text), "Drink", "question list");
    const choices = await picker(v.p, /^Tea$/);
    const values = await choices.locator("option").allTextContents();
    check(values.includes("Tea") && values.includes("Water"), "Drink answer choices", values);
    same(await choices.evaluate((e: any) => e.selectedOptions[0].text), "Tea", "answer list");
    await unchanged(v);
  }), 20_000);
  it("T132.1 row 4 reload restores entries, values and closed folds", () => visit("tea", async v => {
    await inspect(v); const first = await inventory(v);
    await v.reload(); await table(v); await inspect(v);
    same(await read(v.p, "all('details[open]',area()).filter(e=>/^(Look|Only when)/.test(text(e))).length"), 0, "closed extras");
    same(await inventory(v), first, "values after reload");
    await unchanged(v);
  }), 20_000);
  it("T132.1 row 5 double press a closed rule", () => visit("timer", async v => {
    const row = await target(v.p, "rows()[0]");
    await row.dblclick(); await settle(v.p); await mark(v);
    same(await read(v.p, "rows().length"), 2, "rule count");
    if (!await seconds(v.p).count()) await inspect(v);
    same(await seconds(v.p).inputValue(), "5", "current value");
    await unchanged(v);
  }), 20_000);
  it("T132.1 row 6 shared timer read arrives after switching", () => visit("timer", async v => {
    const { p, gate } = v;
    await inspect(v, 1);
    if (await read(p, "!!action(/^Set timer$/i)?.matches(':enabled')")) await press(p, /^Set timer$/i);
    await expect.poll(() => gate.reads.filter(t => pathTimers.test(t)).length).toBe(1);
    await inspect(v, 0);
    const before = await read(p, "common().flat().map(e=>e.value)");
    const answer = p.waitForResponse(r => pathTimers.test(r.url()));
    gate.timer.release(); await (await answer).finished(); await settle(p);
    same(await read(p, "common().flat().map(e=>e.value)"), before, "late timer answer");
    same(await seconds(p).inputValue(), "5", "current seconds");
    same(await read(p, "groups(/Clock/).length"), 0, "only time on a screen");
    same(gate.reads.filter(t => pathTimers.test(t)).length, 1, "shared timer read");
    await unchanged(v);
  }, { holdTimer: true }), 20_000);
  it("T132.1 row 7 Back leaves without warning", () => visit("basic", async v => {
    await inspect(v); await press(v.p, /^Look$/i);
    await v.p.goBack({ waitUntil: "load" });
    same(v.p.url(), back, "history destination");
    await unchanged(v);
  }, { history: true }), 20_000);
  for (const fail of [pathRules, pathTimers]) for (const fault of ["refused", "server", "plain", "partial", "empty", "offline"] as const)
    it(`T132.1 row 8 ${fail === pathRules ? "rules" : "timers"} ${fault}`, () => visit("timer", async v => {
      const { p, gate } = v;
      if (fail === pathTimers) {
        await inspect(v, 1);
        if (await read(p, "!!action(/^Set timer$/i)?.matches(':enabled')")) await press(p, /^Set timer$/i);
      }
      await message(v, "unloaded");
      const active = await read<string[]>(p, `all("select:enabled,input:enabled,button:enabled,[role=switch]:not([aria-disabled=true])",area()).map(e=>e.getAttribute("aria-label")||selected(e)||text(e)||e.placeholder||e.tagName)`);
      if (fail === pathRules) check(!active.length, "rules disabled", active);
      else {
        check(await (await picker(p, triggers)).isEnabled(), "non-timer choices", active);
        const disabled = await read(p, `all('select:disabled,button:disabled,[aria-disabled=true]',area()).some(e=>/timer|clock|load/i.test(e.parentElement.innerText+" "+e.getAttribute("aria-label")))`);
        check(disabled && !active.some(t => /Clock/.test(t)), "timer list alone off", active);
      }
      check(gate.failedRead, "read reached stand-in", gate.reads);
      same(gate.reads.filter(t => fail.test(t)).length, 1, "no silent retry");
      if (fault === "refused") await look(v, "logic-popups-unloaded-" + (fail === pathRules ? "rules" : "timers"));
      await unchanged(v);
    }, { fail, fault }), 20_000);


  it("T132.1 row 9 field refusal stays by Seconds", () => visit("fresh", async v => {
    await edit(v, 601); await save(v.p).click(); await message(v, "seconds");
    same(await seconds(v.p).inputValue(), "601", "typed Seconds");
    const box = await seconds(v.p).boundingBox(), line = await v.p.getByText(lines.seconds, { exact: true }).boundingBox();
    check(box && line && line.y >= box.y - 20 && line.y <= box.y + box.height + 16, "beside Seconds", { box, line });
    await look(v, "popup-rule-refused-local");
    await unchanged(v);
  }), 20_000);
  it("T132.1 row 10 second press before the first answer", () => visit("fresh", async v => {
    await edit(v, 6); await look(v, "popup-rule-unsaved");
    const box = await hold(v);
    check(box, "Save press location", box);
    await v.p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await settle(v.p); release(v);
    await message(v, "saved");
    same(v.gate.requests.length, 1, "writes");
    await stored(v, 6); await look(v, "popup-rule-saved");
    if (!await seconds(v.p).count()) await inspect(v);
    await seconds(v.p).fill("8");
    check(!(await v.p.locator("body").innerText()).includes(lines.saved), "Saved clears on edit", await v.p.locator(root).innerText());
    await v.reload(); await inspect(v);
    same(await seconds(v.p).inputValue(), "6", "reloaded Seconds");
  }), 25_000);
  it("T132.1 row 10 typing while Save runs", () => visit("fresh", async v => {
    await edit(v, 6); await hold(v); await seconds(v.p).fill("7");
    await look(v, "popup-rule-typing");
    const answer = v.p.waitForResponse(r => pathRules.test(r.url()) && r.request().method() === "PUT");
    release(v);
    await (await answer).finished();
    await settle(v.p); await stored(v, 6);
    same(await seconds(v.p).inputValue(), "7", "newer work");
    check(!(await v.p.locator("body").innerText()).includes(lines.saved), "no false Saved", await v.p.locator(root).innerText());
    await save(v.p).click(); await message(v, "saved"); await stored(v, 7);
  }), 20_000);
  it("T132.1 row 10 stored rule survives a failed list refresh", () => visit("fresh", async v => {
    await edit(v, 6); v.gate.failRefresh = true;
    await save(v.p).click();
    await message(v, "saved"); await stored(v, 6);
    await mark(v);
    same(await read(v.p, "rows().length"), 1, "existing list stays available");
    if (!await seconds(v.p).count()) await inspect(v);
    same(await seconds(v.p).inputValue(), "6", "still showing stored seconds");
  }), 20_000);
  for (const fault of ["server", "offline", "partial", "plain", "empty", "unconfirmed", "lost", "timeout", "slow stored"] as const)
    it("T132.1 row 11 retry exactly once after " + fault, () => visit("fresh", async v => {
      await edit(v, 6);
      const after = fault === "lost" || fault === "slow stored", slow = fault === "timeout" || fault === "slow stored";
      await hold(v, fault);
      if (!slow) release(v);
      await message(v, "unsure", slow ? 18000 : 3000);
      if (slow) check(Date.now() - v.gate.started >= 14_500, "unsure before 15 s at the request", Date.now() - v.gate.started);
      release(v);
      await stored(v, after ? 6 : 5);
      same(await seconds(v.p).inputValue(), "6", "unsure keeps edit");
      same(v.gate.requests.length, 1, "no automatic second write");
      if (fault === "lost") await look(v, "popup-rule-lost");
      await save(v.p).click(); await message(v, "saved"); await stored(v, 6);
      const { requests, changes } = v.gate;
      same(requests.length, 2, "one retry");
      const payload = ({ method, path, body, version }: Wire) => ({ method, path, body, version });
      same(payload(requests[1]!), payload(requests[0]!), "same retry request");
      same(changes, 1, "stored changes");
    }), 30_000);
  it("T132.1 row 11 lost stored write, undo, refusal and ordinary Save", () => visit("fresh", async v => {
    await edit(v, 6); await hold(v, "lost"); release(v); await message(v, "unsure");
    await seconds(v.p).fill("5");
    await stored(v, 6);
    // Refuse the correction, after the first request has recovered its tag.
    v.gate.faults.set(3, "refused");
    await save(v.p).click(); await message(v, "refused"); await stored(v, 6);
    replayed(v, 5);
    same(await seconds(v.p).inputValue(), "5", "undo kept");
    check(await read(v.p, '/unsaved/i.test(document.body.innerText)||!!document.querySelector(".studio-unsaved,[aria-label*=Unsaved]")'), "refused correction remains dirty", await v.p.locator("body").innerText());
    await save(v.p).click(); await message(v, "saved"); await stored(v, 5);
  }), 20_000);
  for (const fault of ["lost", "offline", "untagged"] as const)
    for (const n of [5, 7]) it(`T132.1 row 11 P1/P2 ${fault}, replay 6 before ${n}`, () => visit("fresh", async v => {
      await edit(v, 6);
      await hold(v, fault); release(v);
      await message(v, "unsure");
      await stored(v, fault === "offline" ? 5 : 6);
      if (fault === "untagged") check(v.gate.requests[0]?.status === 200 && v.gate.requests[0]?.returned, "only the response ETag removed", v.gate.requests);
      same(v.gate.requests.length, 1, "no silent reconciliation");
      await seconds(v.p).fill(String(n));
      await save(v.p).click(); await message(v, "saved");
      replayed(v, n);
      await stored(v, n);
      await v.reload(); await inspect(v);
      same(await seconds(v.p).inputValue(), String(n), "corrected draft after reload");
    }), 20_000);

  for (const fault of ["lost", "untagged"] as const)
    it("T132.1 row 12 P1/P2 another writer before the uncertain retry " + fault, () => visit("fresh", async a => {
      await edit(a, 6); await hold(a, fault); release(a); await message(a, "unsure");
      await stored(a, 6);
      const b = await open(w, width, a.d);
      try {
        await inspect(b);
        same(await seconds(b.p).inputValue(), "6", "intervening window saw the stored change");
        await seconds(b.p).fill("7");
        await save(b.p).click(); await message(b, "saved"); await stored(b, 7);
        await seconds(a.p).fill("5");
        await save(a.p).click(); await message(a, "conflict");
        replayed(a);
        same(a.gate.requests[1]!.status, 412, "retry refused before correction");
        same(await seconds(a.p).inputValue(), "5", "current draft survives the conflict");
        await stored(a, 7);
      } finally { await b.close() }
    }), 25_000);

  it("T132.1 row 8 P2 unversioned opening list cannot write", () => visit("fresh", async v => {
    await message(v, "unloaded");
    check(v.gate.failedRead, "removed opening ETag", v.gate.reads);
    same(v.gate.reads.filter(t => pathRules.test(t)).length, 1, "one untagged read");
    same(await read(v.p, `all("input:enabled,select:enabled,button:enabled,[role=switch]:not([aria-disabled=true])",area()).map(e=>text(e)||e.name)`), [], "no unguarded edit");
    await look(v, "logic-popups-no-tag");
    await unchanged(v);
  }, { fail: pathRules, fault: "untagged" }), 20_000);

  for (const fault of ["refused", "overlap", "server", "lost", "offline", "untagged", "partial", "plain", "empty", "unconfirmed"] as const)
    it("T132.1 row 3 P5 overlap " + fault, () => visit("pair", async v => {
      await inspect(v, 1);
      await changeOverlap(v);
      v.gate.reply = fault;
      await settingsSave(v.p).click();
      const refused = fault === "refused" || fault === "overlap";
      await overlapLine(v, refused ? "refused" : "unsure");
      same((await w.saved(v.d.id)).map(r => r.if_another_open), ["wait_then_open", fault === "lost" || fault === "untagged" ? "skip_time" : "wait_then_open"], "isolated overlap save");
      if (fault === "refused" || fault === "lost") await look(v, "popup-overlap-" + fault);
      await settingsSave(v.p).click();
      await expect.poll(() => v.gate.requests[1]?.status).toBe(200);
      if (!refused) replayed(v);
      same(v.gate.errors, [], "guarded overlap write");
      await v.reload(); await inspect(v, 1);
      same((await w.saved(v.d.id)).map(r => r.if_another_open), ["wait_then_open", "skip_time"], "retry stored only that rule");
    }), 25_000);

  it("T132.1 row 3 P5 overlap and another window", () => visit("pair", async a => {
    const b = await open(w, width, a.d);
    try {
      await inspect(a, 1); await inspect(b, 1);
      await changeOverlap(b);
      await seconds(a.p).fill("7");
      await save(a.p).click(); await message(a, "saved");
      await settingsSave(b.p).click(); await overlapLine(b, "conflict");
      await look(b, "popup-overlap-conflict");
      const rule = (await w.saved(a.d.id))[1]!;
      same([rule.trigger.seconds, rule.if_another_open], [7, "wait_then_open"], "earlier change survives");
    } finally { await b.close() }
  }), 25_000);

  for (const lost of [false, true]) it("T132.1 row 3 P5 undo overlap " + (lost ? "after lost answer" : "while saving"), () => visit("pair", async v => {
    await inspect(v, 1); await changeOverlap(v);
    v.gate.hold = true;
    if (lost) v.gate.reply = "lost";
    await settingsSave(v.p).click();
    await expect.poll(() => v.gate.arrived).toBe(true);
    if (lost) { release(v); await overlapLine(v, "unsure") }
    await changeOverlap(v, false);
    if (!lost) {
      const response = v.p.waitForResponse(r => pathRules.test(r.url()) && r.request().method() === "PUT");
      release(v); await (await response).finished(); await settle(v.p);
    }
    check(await read(v.p, `/wait.*open/i.test(selected(groups(/skip this time/i)[0]))&&!document.body.innerText.includes("Saved.")`),
      "later choice stays unsaved", await v.p.locator(root).innerText());
    await settingsSave(v.p).click();
    await expect.poll(async () => (await w.saved(v.d.id))[1]!.if_another_open).toBe("wait_then_open");
    same(v.gate.errors, [], "guarded correction");
    if (lost) {
      const req = v.gate.requests;
      same(req.length, 3, "overlap replay then correction");
      same([req[1]?.body, req[1]?.version, req[2]?.version], [req[0]?.body, req[0]?.version, req[1]?.returned], "overlap retry versions");
    }
  }), 20_000);
  it("T132.1 row 11 unanswered creation keeps its id on retry", () => visit("blank", async v => {
    const { p } = v;
    await press(p, /^\+\s*Pop-up rule$/i);
    await choose(p, popups, /^Wait$/);
    await choose(p, triggers, /^(?:Presses )?back$/i);
    await hold(v, "lost"); release(v); await message(v, "unsure");
    const first = await w.saved(v.d.id);
    check(first.length === 1 && first[0]!.popup === w.wait, "one new rule", first);
    await save(p).click(); await message(v, "saved");
    same(await w.saved(v.d.id), first, "no second rule");
    same(v.gate.changes, 1, "only one creation");
  }), 20_000);
  it("T132.1 row 12 other setting changed in a second window", () => visit("fresh", async a => {
    const b = await open(w, width, a.d);
    try {
      await edit(a, 6); await inspect(b);
      await choose(b.p, frequency, /every time/i);
      await save(b.p).click(); await message(b, "saved");
      await save(a.p).click();
      await a.p.waitForFunction("document.body.innerText.includes('Changed in another window.') || document.body.innerText.includes('Saved.')");
      const stored = await w.saved(a.d.id);
      same(stored[0]!.once, false, "first frequency stays");
      if (stored[0]!.trigger.seconds === 6) await message(a, "saved");
      else {
        await message(a, "conflict");
        same(await seconds(a.p).inputValue(), "6", "second keeps typed work");
      }
    } finally { await b.close() }
  }), 25_000);
  for (const first of [6, 7]) it("T132.1 row 12 two windows, first " + first, () => visit("fresh", async a => {
    const b = await open(w, width, a.d);
    try {
      await edit(a, 6); await edit(b, 7);
      const [winner, loser] = first === 6 ? [a, b] as const : [b, a] as const;
      await save(winner.p).click(); await message(winner, "saved"); await stored(winner, first);
      await save(loser.p).click(); await message(loser, "conflict");
      same(await seconds(loser.p).inputValue(), String(13 - first), "second edit stays");
      await stored(loser, first);
      if (first === 6) await look(loser, "popup-rule-conflict");
    } finally { await b.close() }
  }), 25_000);
  for (const fault of ["refused", "field", "unknown field", "empty refusal", "plain refusal", "broken refusal"] as const)
    it("T132.1 row 13 server refusal, " + fault, () => visit("fresh", async v => {
      await edit(v, 6); v.gate.reply = fault;
      await save(v.p).click(); await message(v, fault === "field" ? "seconds" : "refused");
      same(await seconds(v.p).inputValue(), "6", "edit kept");
      await stored(v, 5);
      if (fault === "refused") await look(v, "popup-rule-refused-server");
    }), 20_000);

  it("T132.2 row 1 long names, long answer and keyboard focus", () => visit("long", async v => {
    const { p } = v;
    const name = await target(p, `rows()[0]?.querySelector('[data-t132-name]')||rows()[0]`);
    const closed = await name.evaluate((e: any) => ({ title: e.closest("[title]")?.title, words: e.innerText, style: (globalThis as any).getComputedStyle(e).textOverflow, over: e.scrollWidth > e.clientWidth }));
    check(closed.title === longName && (closed.words.endsWith("…") || closed.style === "ellipsis" && closed.over), "closed ellipsis and title", closed);
    await inspect(v);
    for (const t of [longName, longAnswer]) {
      const full = await read(p, `(()=>{
        const value=${JSON.stringify(t)}, entries=rows();
        return all('*',area()).some(e=>{
          if(e.closest("option")||entries.some(r=>r.contains(e)))return false;
          if(e.matches("select")&&selected(e)===value){
            const c=document.createElement("canvas").getContext("2d"),s=css(e);
            c.font=s.fontWeight+" "+s.fontSize+" "+s.fontFamily;
            return c.measureText(value).width<=e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)-12;
          }
          return own(e)===value&&e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1;
        });
      })()`);
      check(full, "whole " + t, await p.locator(root).innerText());
    }
    const control = await picker(p, popups);
    await control.focus(); await p.keyboard.press("Tab"); await p.keyboard.press("Shift+Tab");
    const focus = await read<Obj>(p, `(()=>{const e=document.activeElement,r=rect(e),s=css(e),w=parseFloat(s.outlineWidth)+parseFloat(s.outlineOffset);
      const clipped=all('*').some(x=>x!==e&&x.contains(e)&&/hidden|auto|clip/.test(css(x).overflow)&&
        (r.left-w<rect(x).left-1||r.right+w>rect(x).right+1||r.top-w<rect(x).top-1||r.bottom+w>rect(x).bottom+1));
      const covered=[];
      for(const x of all('*',area()))if(!e.contains(x)&&own(x)){
        if(x.closest(".popup-selection")&&e.matches("select")&&own(x)===selected(e))continue;
        const range=document.createRange();
        for(const n of x.childNodes)if(n.nodeType===3&&n.data.trim()){
          range.selectNodeContents(n);
          for(const b of range.getClientRects())if(Math.min(r.right+w,b.right)-Math.max(r.left-w,b.left)>=1&&
            Math.min(r.bottom+w,b.bottom)-Math.max(r.top-w,b.top)>=1)covered.push(n.data);
        }
      }
      return {visible:e.matches(':focus-visible'),outline:s.outlineStyle,shadow:s.boxShadow,clipped,covered,w}})()`);
    check(focus.visible && !focus.clipped && !focus.covered.length && (focus.outline !== "none" || focus.shadow !== "none"), "whole focus ring", focus);
    await look(v, "popup-open-focus");
    await unchanged(v);
  }), 20_000);
  it("T132.2 row 2 Where search and selected screens", () => visit("walk", async v => {
    await inspect(v); const list = await whereList(v);
    const { screens } = await w.s.send("GET", settings(v.d.id));
    check(list.count === 43 && /Walk 38 paywall/i.test(list.names[0]) && screens.every((x: Obj) => list.names.some((t: string) => t.includes(x.name))), "all screens, selected first", list);
    const search = v.p.locator(root).locator('input[type=search]:visible,input[placeholder]:visible:not([type=checkbox])').first();
    await search.fill("motivation");
    await expect.poll(() => read(v.p, "all(switches,area()).length")).toBeLessThan(list.count);
    check(await read(v.p, `all(switches,area()).some(e=>/motivation/i.test(text(e.closest("label")||e.parentElement)))`), "search result", await v.p.locator(root).innerText());
    await unchanged(v);
  }), 20_000);
  for (const plan of ["condition", "tea", "list"] as const)
    it("T132.2 row 2 condition " + plan, () => visit(plan, async v => {
      await inspect(v);
      if (plan === "tea") await press(v.p, /^Only when\b/i);
      await dialogFor(v.p, plan === "tea" ? "only" : "condition");
      await conditionBox(v.p, plan === "list");
      const faults = await popupJudge(v.p, region);
      same(faults.filter(f => f.rule === "Words"), [], "labels and hints");
      await unchanged(v);
      if (plan === "list") {
        const [box] = await read<Obj[]>(v.p, "condition()");
        same(box!.answers.filter(([, on]: [string, boolean]) => on).map(([name]: [string]) => name).sort(), ["Coffee", "Milk"], "saved picks");
        await choose(v.p, /not (?:in list|one of)/i, /not (?:in list|one of)/i);
        await conditionBox(v.p, true);
        await look(v, "popup-condition-not-in");
      }
    }), 20_000);
  for (const plan of ["tea", "condition"] as const)
    it("T132.2 row 2 P7 Remove only this condition and Cancel " + plan, () => visit(plan, async v => {
      await inspect(v);
      const slot = plan === "tea" ? "only" : "condition";
      if (slot === "only") await press(v.p, /^Only when\b/i);
      await dialogFor(v.p, slot);
      const box = v.p.locator(root).locator(".lg-rb-row:visible,[data-lg-rb-row]:visible");
      await box.getByText("Remove", { exact: true }).click();
      await settle(v.p);
      same(await box.count(), 0, "condition removed");
      await mark(v);
      same(await read(v.p, "rows().length"), 1, "rule still present");
      await press(v.p, /^Cancel$/);
      await dialogFor(v.p, slot);
      await conditionBox(v.p);
      await press(v.p, /^Done$/);
      same(await box.count(), 0, "Done closes the editor");
      await unchanged(v);
    }), 20_000);
  it("T132.2 row 3 controls, colours and every earlier shape", () => visit("fit", async v => {
    await inspect(v); await press(v.p, /^Look$/i);
    const opts = await read<string[]>(v.p, `choices(groups(${shape})[0])`);
    check(opts.length >= 3 && opts.some(x => /centre|center/i.test(x)) && opts.some(x => /bottom/i.test(x)), "shapes", opts);
    const faults = [...await popupJudge(v.p, region), ...await read<Finding[]>(v.p, "extra()")];
    same(faults, [], "approved controls");
  }), 20_000);
  it("T132.2 row 4 all 200 entries in one list, first and last reachable at capacity", () => visit("many", async v => {
    await inspect(v);
    const list = await picker(v.p, popups);
    const values = await list.locator("option").evaluateAll((options: any[]) => options.filter(o => o.value && !o.disabled).map(o => o.value));
    same([...values].sort(), w.active.map(x => x.public_id).sort(), "all active choices");
    for (const value of [values[0]!, values.at(-1)!, values[1]!, values.at(-2)!]) {
      const field = await picker(v.p, popups);
      await field.selectOption(value);
      same(await (await picker(v.p, popups)).inputValue(), value, "selected");
    }
    const add = await read(v.p, String.raw`action(/^\+\s*Pop-up rule$/i)?.matches(':enabled:not([aria-disabled=true])')`);
    const rowsBefore = await read(v.p, `all("tbody tr,[role=row],[data-l7-rule]",area()).length`);
    if (add) await press(v.p, /^\+\s*Pop-up rule$/i);
    await mark(v);
    same(await read(v.p, `all("tbody tr,[role=row],[data-l7-rule]",area()).length`), rowsBefore, "no extra blank row");
    same(await read(v.p, "rows().length"), 20, "no twenty-first rule");
    await unchanged(v);
  }), 20_000);

  // One navigation, picture and measurement per screen. A setup miss is reported on
  // that screen and never suppresses a later group, including on the older version.
  for (const screen of Object.keys(screens) as (keyof typeof screens)[]) {
    let result: Finding[] | undefined;
    for (const rule of rules) it(`Design ${rule} ${screen} ${width}`, async () => {
      if (!result) {
        await visit(screens[screen], async v => {
          let problem: string | undefined;
          try { await show(v, screen) } catch (e) { problem = String(e) }
          result = await design(v.p, screen, v.d.names, problem);
        });
      }
      same(result!.filter(f => f.rule === rule), [], `Design ${rule} ${screen} ${width}`);
    }, 25_000);
  }
});
