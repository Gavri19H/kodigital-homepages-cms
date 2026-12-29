import { afterEach, describe, expect, it } from "vitest";
import { judge, noteBreak } from "./helpers/cms-design";
import { check, print, saveButton, WAIT } from "./helpers/dyn-t244-offer";
import { openLead, reload, showPartner, stored, write, type Lead } from "./helpers/dyn-t270";
import { lineCount, notWhole, settle, toTop } from "./helpers/dyn-t270-pieces";
import { middle, shot } from "./helpers/dyn-t258-new-offer";
import { typeIn } from "./helpers/dyn-t277";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;

// T294: the last fold of Partner on a stored lead offer. Everything is found by its place in the fold, so the version before is measured too.
const TITLE = "Facebook click event";
const NAMES = ["Send on click", "Dataset ID", "Facebook event", "Value multiplier", "Fixed value", "Test event code", "Facebook status"] as const;
const SAID = "Fixed value: enter a price like 1299.00.";
// T346.2.4 keeps one hint in this fold. Fixed value already explains the multiplier.
const HINTS: Record<number, string> = { 4: "USD, empty = bid × multiplier" };
const LINE = "rgb(225, 230, 238)", THIN = "rgb(238, 241, 246)", ON = "rgb(27, 58, 92)", RING = "rgb(140, 169, 206)";
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const q = (value: unknown) => JSON.stringify(value);

interface Box { left: number; right: number; top: number; bottom: number }
interface Name extends Box { words: string; size: number; caps: boolean }
interface Words extends Box { words: string; size: number; lines: number }
interface Row { toggle: boolean; name: Name | null; aloud: string; at: Box; size: number; radius: string; line: string; value: string; others: Words[]; end: number }
interface Fold {
  title: { words: string; size: number; bottom: number; wordsBottom: number }; names: Name[]; rows: Row[]; toggles: number;
  track: (Box & { bg: string; on: boolean }) | null; thin: { color: string; from: number; to: number }[]; status: Words[] | null; height: number;
}

/** Sent over as text. Marks: fold, box0 … box5 (by place), track, name0 … name5, hint3, hint4. */
const TOOLS = String.raw`
const near = v => Math.round(v * 10) / 10, clean = s => s.replace(/\s+/g, ' ').trim(), css = e => getComputedStyle(e);
const drawn = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
const host = e => { while (css(e).display === 'contents') e = e.parentElement; return e; };
const mark = (e, n) => { document.querySelectorAll('[data-t294=' + n + ']').forEach(o => { if (o !== e) o.removeAttribute('data-t294'); }); e?.setAttribute('data-t294', n); };
const by = n => document.querySelector('[data-t294=' + n + ']');
const SKIP = 'select, option, textarea, script, style, svg, [aria-hidden=true], [role=alert], .form-error';
const shape = (s, e) => { const t = css(e).textTransform; return t === 'uppercase' ? s.toUpperCase() : t === 'lowercase' ? s.toLowerCase() : t === 'capitalize' ? s.replace(/(^|\s)\S/g, c => c.toUpperCase()) : s; };
const texts = root => { const out = [], w = document.createTreeWalker(root, 4);
  for (let n; (n = w.nextNode());) { const e = n.parentElement; if (!n.data.trim() || e.closest(SKIP) || !drawn(host(e))) continue;
    const g = document.createRange(); g.selectNodeContents(n); const rects = [...g.getClientRects()].filter(r => r.width > 0); if (rects.length) out.push({ e, words: shape(n.data, e), rects }); }
  return out; };
const words = root => clean(texts(root).map(t => t.words).join(' ')).replace(/^[▸▾▶▼›⌄]\s*/, '');
const lineBox = t => { const lh = parseFloat(css(t.e).lineHeight), a = t.rects[0], z = t.rects.at(-1), more = r => Number.isFinite(lh) ? (lh - r.height) / 2 : 0;
  return { left: Math.min(...t.rects.map(r => r.left)), right: Math.max(...t.rects.map(r => r.right)), top: a.top - more(a), bottom: z.bottom + more(z) }; };
const plain = r => ({ left: near(r.left), right: near(r.right), top: near(r.top), bottom: near(r.bottom) });
const own = (e, control) => { const c = css(e); if (!control || !e.contains(control)) if (!/^(inline|contents)$/.test(c.display)) return plain(e.getBoundingClientRect());
  const all = texts(e).map(lineBox); return plain({ left: Math.min(...all.map(r => r.left)), right: Math.max(...all.map(r => r.right)), top: Math.min(...all.map(r => r.top)), bottom: Math.max(...all.map(r => r.bottom)) }); };
const lines = list => { const l = []; for (const t of list) for (const r of t.rects) if (!l.some(o => Math.min(o.bottom, r.bottom) - Math.max(o.top, r.top) >= 1)) l.push(r); return l.length; };
const theFold = () => { const old = by('fold'); if (old && drawn(old)) return old;
  const d = [...document.querySelectorAll('summary')].filter(drawn).at(-1)?.closest('details') ?? null; if (d) mark(d, 'fold'); return d; };
const nameOf = (e, control) => { const t = texts(e); if (!t.length) return null; const c = css(t[0].e);
  return { words: words(e), size: parseFloat(c.fontSize), caps: t.some(x => css(x.e).textTransform !== 'none' || css(x.e).fontVariantCaps !== 'normal'), ...own(e, control) }; };
const others = (root, label) => { const groups = new Map(); for (const t of texts(root)) if (!label?.contains(t.e) && !t.e.closest('button')) groups.set(t.e, [...(groups.get(t.e) ?? []), t]);
  return [...groups].map(([e, t]) => ({ e, words: clean(t.map(x => x.words).join(' ')), size: parseFloat(css(e).fontSize), lines: lines(t), ...plain({ left: Math.min(...t.map(x => lineBox(x).left)), right: Math.max(...t.map(x => lineBox(x).right)), top: Math.min(...t.map(x => lineBox(x).top)), bottom: Math.max(...t.map(x => lineBox(x).bottom)) }) })); };
const parts = () => { const d = theFold(); if (!d) throw new Error('no fold on this tab'); const s = d.querySelector(':scope > summary');
  const labels = [...d.querySelectorAll('.form-label')].filter(e => !s.contains(e) && texts(e).length);
  const boxes = [...d.querySelectorAll('input, select, textarea')].filter(e => !s.contains(e) && !['checkbox', 'radio', 'hidden'].includes(e.type) && drawn(e));
  const toggles = [...d.querySelectorAll('[role=switch], input[type=checkbox]')].filter(e => !s.contains(e) && (drawn(e) || drawn(host(e.parentElement))));
  const all = [...toggles.slice(0, 1), ...boxes].sort((a, b) => a.compareDocumentPosition(b) & 4 ? -1 : 1);
  const block = c => { let b = c; for (let up; (up = b.parentElement) && up !== d && !all.some(o => o !== c && up.contains(o)) && labels.filter(l => up.contains(l)).length <= 1;) b = up; return b; };
  return { d, s, labels, toggles, all, block }; };
const read = () => { const { d, s, labels, toggles, all, block } = parts(), names = labels.map(l => ({ e: l, ...nameOf(l, all.find(c => l.contains(c))) }));
  let track = null;
  const rows = all.map((c, i) => { const b = block(c), toggle = toggles.includes(c), label = labels.find(l => b.contains(l)) ?? c.labels?.[0] ?? null, st = css(c); mark(c, 'box' + i); if (label) mark(label, 'name' + i);
    if (toggle) { if (label && !labels.includes(label)) names.push({ e: label, ...nameOf(label, c) });
      const list = [c, ...b.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(), g = css(e); return drawn(e) && !texts(e).length && r.width >= 16 && r.width <= 70 && r.height >= 10 && r.height <= 40 && r.width > r.height + 3 && parseFloat(g.borderTopLeftRadius) >= r.height / 2 - 1 && g.backgroundColor !== 'rgba(0, 0, 0, 0)'; });
      const t = list.sort((x, y) => y.getBoundingClientRect().width - x.getBoundingClientRect().width)[0] ?? c; if (t !== c) mark(t, 'track');
      track = { ...plain(t.getBoundingClientRect()), bg: css(t).backgroundColor, on: c.type === 'checkbox' ? c.checked : c.getAttribute('aria-checked') === 'true' }; }
    const rest = others(b, label); if (rest[0] && (i === 3 || i === 4)) mark(rest[0].e, 'hint' + i);
    const by2 = c.getAttribute('aria-labelledby'), r = c.getBoundingClientRect();
    const aloud = clean(c.getAttribute('aria-label') || (by2 ? by2.split(/\s+/).map(n => document.getElementById(n)?.textContent ?? '').join(' ') : '') || (c.labels?.[0] ? texts(c.labels[0]).map(t => t.e.closest('.form-label') || !c.labels[0].querySelector('.form-label') ? t.words : '').join(' ') : ''));
    return { toggle, name: label ? nameOf(label, c) : null, aloud, at: plain(r), size: parseFloat(st.fontSize), radius: st.borderRadius, line: st.borderColor, value: toggle ? '' : c.value, others: rest.map(({ e, ...o }) => o), end: near(Math.max(r.bottom, ...rest.map(o => o.bottom))) }; });
  const thin = []; for (const e of d.querySelectorAll('*')) { const r = e.getBoundingClientRect(), g = css(e); if (s.contains(e) || all.includes(e) || !e.checkVisibility() || r.width < 100) continue;
    if (parseFloat(g.borderBottomWidth) > 0 && g.borderBottomStyle !== 'none') thin.push({ color: g.borderBottomColor, from: near(r.bottom - parseFloat(g.borderBottomWidth)), to: near(r.bottom) });
    if (parseFloat(g.borderTopWidth) > 0 && g.borderTopStyle !== 'none') thin.push({ color: g.borderTopColor, from: near(r.top), to: near(r.top + parseFloat(g.borderTopWidth)) });
    if (r.height > 0 && r.height <= 2 && g.backgroundColor !== 'rgba(0, 0, 0, 0)') thin.push({ color: g.backgroundColor, from: near(r.top), to: near(r.bottom) }); }
  const last = labels.filter(l => all.length && all.at(-1).compareDocumentPosition(l) & 4 && !l.contains(all.at(-1))).at(-1); let status = null;
  if (last) { let b = last; for (let up; (up = b.parentElement) && up !== d && !all.some(o => up.contains(o)) && labels.filter(l => up.contains(l)).length <= 1;) b = up; status = others(b, last).map(({ e, ...o }) => o); }
  const st = texts(s).filter(t => /[a-z]/i.test(t.words));
  names.sort((a, b) => a.e === b.e ? 0 : a.e.compareDocumentPosition(b.e) & 4 ? -1 : 1);
  return { title: { words: words(s), size: st[0] ? parseFloat(css(st[0].e).fontSize) : 0, bottom: near(s.getBoundingClientRect().bottom), wordsBottom: st[0] ? near(lineBox(st[0]).bottom) : 0 },
    names: names.map(({ e, ...n }) => n), rows, toggles: toggles.length, track, thin, status, height: near(d.getBoundingClientRect().height) }; };
`;
const inPage = <T>(l: Lead, code: string) => l.page.evaluate(`(() => { ${TOOLS} ${code} })()`) as Promise<T>;
const measure = (l: Lead) => inPage<Fold>(l, "return read();");
const at = (l: Lead, which: string) => l.page.locator(`[data-t294=${which}]`);
async function until<T>(ask: () => Promise<T>, right: (seen: T) => boolean, ms: number): Promise<T> {
  let seen = await ask();
  for (const end = Date.now() + ms; !right(seen) && Date.now() < end; seen = await ask()) await nap(80);
  return seen;
}

/** Partner, its last fold opened, the stored amount in its box, nothing focused. */
async function openFold(l: Lead, amount: number): Promise<Fold> {
  await showPartner(l);
  const closed = await inPage<{ all: string[]; open: boolean }>(l, "document.querySelectorAll('[data-t294]').forEach(e => e.removeAttribute('data-t294')); const d = theFold(); return { all: [...document.querySelectorAll('summary')].filter(drawn).map(words), open: !!d?.open };");
  print(`T294 | folds in sight | ${l.width} | ${q(closed.all)} | the last one is ${closed.open ? "open" : "closed"}`);
  if (!closed.all.length) throw new Error("SET-UP: no fold on Partner. The page: " + (await l.page.locator("body").innerText()).slice(-1200));
  if (!closed.open) await at(l, "fold").locator("summary").first().click();
  const seen = await until(() => measure(l), f => f.rows.length === 6 && Number(f.rows[4]!.value) === amount && f.rows[4]!.value !== "", 5000);
  await l.page.mouse.move(1, 1);
  await l.page.evaluate("document.activeElement?.blur()");
  await settle(l.page);
  if (seen.rows.length !== 6 || !seen.rows[0]!.toggle) throw new Error(`SET-UP: wanted a switch and five boxes in the fold, saw ${q(seen)} ${await at(l, "fold").evaluate((e: any) => e.outerHTML.slice(0, 5000))}`);
  return measure(l);
}

const off = (a: number, b: number) => Math.abs(a - b) > 1;
/** Row 1: words, order, the switch. */
function wordFaults(f: Fold): string[] {
  const bad: string[] = [], names = f.names.map(n => n.words), sw = f.rows[0]!, dataset = f.rows[1]!;
  if (f.title.words !== TITLE) bad.push(`the fold says ${q(f.title.words)}, wanted ${q(TITLE)}`);
  for (const n of NAMES) { const count = names.filter(x => x === n).length; if (count !== 1) bad.push(`name ${q(n)} stands ${count} times`); }
  if (q(names) !== q(NAMES)) bad.push(`names in order ${q(names)}, wanted ${q(NAMES)}`);
  // The list Facebook event has had no name for reading aloud since before T294 and no row asks for one: empty is printed, a wrong one is red.
  f.rows.forEach((r, i) => { if (!(i === 2 && r.aloud === "") && r.aloud !== NAMES[i] && r.aloud !== `${NAMES[i]} ${HINTS[i]}`) bad.push(`read aloud, place ${i + 1}: ${q(r.aloud)}, wanted ${q(NAMES[i])}`); });
  if (f.toggles !== 1) bad.push(`${f.toggles} switches in the fold, wanted 1`);
  if (!f.track || !sw.name) return [...bad, "no switch with words"];
  if (!f.track.on) bad.push("the switch is off, wanted on");
  if (sw.name.right > f.track.left || off(f.track.right, dataset.at.right)) bad.push(`switch place: words end at ${sw.name.right}, switch ${f.track.left} to ${f.track.right}, wanted right of the words, ending at the boxes' ${dataset.at.right}`);
  const mid = (f.track.top + f.track.bottom) / 2;
  if (mid < sw.name.top || mid > sw.name.bottom) bad.push(`the switch (middle ${mid}) is not in the line of its words (${sw.name.top} to ${sw.name.bottom})`);
  return bad;
}
/** Row 2: sizes, gaps, widths. */
function sizeFaults(f: Fold, width: number): string[] {
  const bad: string[] = [], full = width === 390 ? 334 : 540, sw = f.rows[0]!;
  if (f.title.size !== 11.5) bad.push(`the fold's title ${f.title.size} px, wanted 11.5`);
  if (sw.name?.size !== 11.5) bad.push(`words of Send on click ${sw.name?.size} px, wanted 11.5`);
  if (sw.name && off(sw.name.top - f.title.bottom, 9) && off(sw.name.top - f.title.wordsBottom, 9)) bad.push(`Send on click ${sw.name.top - f.title.bottom} px under the title (${sw.name.top - f.title.wordsBottom} under its words), wanted 9`);
  const thin = f.thin.filter(t => sw.name && t.from >= sw.name.bottom - 1 && t.to <= (f.rows[1]!.name?.top ?? 0) + 1);
  if (!thin.some(t => t.color === THIN && t.to - t.from <= 1.1)) bad.push(`line under Send on click ${q(thin)}, wanted 1 px ${THIN}`);
  if (f.track && (off(f.track.right - f.track.left, 26) || off(f.track.bottom - f.track.top, 15) || f.track.bg !== ON)) bad.push(`switch ${f.track.right - f.track.left} x ${f.track.bottom - f.track.top} ${f.track.bg}, wanted 26 x 15 ${ON}`);
  f.rows.forEach((r, i) => {
    if (!i) return;
    const n = NAMES[i]!, name = r.name, want = i === 3 || i === 4 ? full / 2 : full, end = i === 1 && thin.length ? Math.max(...thin.map(t => t.to)) : Math.max(f.rows[i - 1]!.end, i === 1 ? f.track?.bottom ?? 0 : 0);
    if (!name) bad.push(`${n}: no name over its box`);
    else {
      if (name.size !== 10.5) bad.push(`${n}: name ${name.size} px, wanted 10.5`);
      if (name.caps || /[a-z]/i.test(name.words) && name.words === name.words.toUpperCase()) bad.push(`${n}: name painted in capitals ${q(name.words)}`);
      if (off(r.at.top - name.bottom, 3)) bad.push(`${n}: name ${(r.at.top - name.bottom).toFixed(1)} px over its box, wanted 3`);
      if (off(name.top - end, 9)) bad.push(`${n}: name ${(name.top - end).toFixed(1)} px under the row before, wanted 9`);
    }
    if (off(r.at.right - r.at.left, want)) bad.push(`${n}: box ${(r.at.right - r.at.left).toFixed(1)} px wide, wanted ${want}`);
    if (r.size !== 11.5) bad.push(`${n}: box letters ${r.size} px, wanted 11.5`);
    if (r.radius !== "7px") bad.push(`${n}: corners ${r.radius}, wanted 7px`);
    if (r.line !== LINE) bad.push(`${n}: line ${r.line}, wanted ${LINE}`);
    const hint = HINTS[i];
    if (i === 3 && r.others.some(o => o.words === "× bid")) bad.push("Value multiplier repeats the bid hint");
    if (hint) {
      const h = r.others.find(o => o.words === hint);
      if (!h) bad.push(`${n}: no hint ${q(hint)}, saw ${q(r.others)}`);
      else if (h.lines !== 1 || h.left < r.at.right - 1 || (h.top + h.bottom) / 2 < r.at.top || (h.top + h.bottom) / 2 > r.at.bottom) bad.push(`${n}: hint not beside its box in one line: ${q(h)}, box ${q(r.at)}`);
    }
  });
  const last = f.names.at(-1), before = f.rows[5]!;
  if (f.names.length > 6 && last) {
    if (last.size !== 10.5 || last.caps) bad.push(`Facebook status: name ${last.size} px${last.caps ? " in capitals" : ""}, wanted 10.5 without`);
    if (off(last.top - before.end, 9)) bad.push(`Facebook status: ${(last.top - before.end).toFixed(1)} px under the row before, wanted 9`);
  }
  if (!f.status || f.status.some(s => s.size !== 11.5) || f.status.reduce((sum, s) => sum + s.lines, 0) !== 2) bad.push(`Facebook status: ${q(f.status)}, wanted two lines of 11.5 px`);
  return bad;
}

/** A piece of the window as it is painted: the colour of one CSS pixel, counted from the piece's corner. */
async function painted(l: Lead, clip: { x: number; y: number; width: number; height: number }): Promise<(x: number, y: number) => number[]> {
  const b64 = (await l.page.screenshot({ clip, scale: "css" })).toString("base64");
  const pic = await l.page.evaluate(`(async () => { const img = await createImageBitmap(new Blob([Uint8Array.from(atob(${q(b64)}), x => x.charCodeAt(0))])), c = new OffscreenCanvas(img.width, img.height).getContext('2d'); c.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, d: [...c.getImageData(0, 0, img.width, img.height).data] }; })()`) as { w: number; h: number; d: number[] };
  if (pic.w !== clip.width || pic.h !== clip.height) throw new Error(`SET-UP: a picture of ${pic.w} x ${pic.h}, wanted ${q(clip)}`);
  return (x, y) => pic.d.slice((y * pic.w + x) * 4, (y * pic.w + x) * 4 + 3);
}
const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
const light = (c: number[]) => (c[0]! * 2 + c[1]! * 7 + c[2]!) / 10;

interface Knob { box: Box; ground: string; knobs: { which: string; width: number; height: number; top: string; left: string; transform: string }[] }
/** Row 2, the switch: one knob of 11 px, 2 px from the edges, on and off. Off is only shown (no event reaches the page) and put back. */
async function knobFaults(l: Lead): Promise<string[]> {
  const bad: string[] = [];
  const was = await inPage<boolean>(l, "read(); document.activeElement?.blur(); const c = by('box0'); (by('track') ?? c).scrollIntoView({ block: 'center', behavior: 'instant' }); return !!c.checked;");
  for (const on of [true, false]) {
    await inPage(l, `by('box0').checked = ${on};`);
    await settle(l.page);
    const k = await inPage<Knob>(l, String.raw`const c = by('box0'), t = by('track') ?? c, r = t.getBoundingClientRect();
      const knobs = [...new Set([c, t])].flatMap(e => ['::before', '::after'].map(which => ({ which, g: getComputedStyle(e, which) }))).filter(({ g }) => g.content !== 'none' && g.content !== 'normal' && g.display !== 'none' && g.visibility === 'visible' && +g.opacity > 0
        && parseFloat(g.width) > 0 && parseFloat(g.height) > 0 && !/^rgba\(.*, 0\)$/.test(g.backgroundColor)).map(({ which, g }) => ({ which, width: parseFloat(g.width), height: parseFloat(g.height), top: g.top, left: g.left, transform: g.transform }));
      return { box: { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }, ground: css(t).backgroundColor, knobs };`);
    const w = k.box.right - k.box.left, h = k.box.bottom - k.box.top, state = `switch ${on ? "on" : "off"}`;
    const color = await painted(l, { x: k.box.left, y: k.box.top, width: w, height: h }), half = (light(rgb(k.ground)) + 255) / 2;
    // Only what lies inside the switch's own round ends; the page beside them is white too.
    const inside = (x: number, y: number) => h / 2 - Math.hypot(x + .5 - Math.min(Math.max(x + .5, h / 2), w - h / 2), y + .5 - h / 2) >= .49;
    const midX = on ? w - 7.5 : 7.5, midY = 7.5, rows: string[] = [], xs: number[] = [], ys: number[] = [];
    let wrong = 0;
    for (let y = 0; y < h; y++) {
      let row = "";
      for (let x = 0; x < w; x++) {
        const white = inside(x, y) && light(color(x, y)) > half, far = Math.hypot(x + .5 - midX, y + .5 - midY) - 5.5;
        if (white) { xs.push(x); ys.push(y); }
        if (inside(x, y) && (white ? far > 1 : far < -1)) wrong++;
        row += !inside(x, y) ? " " : white ? "O" : ".";
      }
      rows.push(row);
    }
    const free = { left: Math.min(...xs), right: w - 1 - Math.max(...xs), top: Math.min(...ys), bottom: h - 1 - Math.max(...ys) }, wide = w - free.left - free.right, high = h - free.top - free.bottom;
    print(`T294 KNOB | ${l.width} | ${state} | drawn ${q(k.knobs)} | on ${k.ground} | white ${xs.length ? `${wide} x ${high}, free ${q(free)}` : "nowhere"}, ${wrong} pixels off the round\n${rows.join("\n")}`);
    if (k.knobs.length !== 1) bad.push(`${state}: draws ${k.knobs.length} knobs ${q(k.knobs)}, wanted 1`);
    for (const one of k.knobs) if (one.width !== 11 || one.height !== 11) bad.push(`${state}: its ${one.which} is ${one.width} x ${one.height}, wanted 11 x 11`);
    if (!xs.length) bad.push(`${state}: painted without a knob`);
    else if (off(wide, 11) || off(high, 11) || free.top !== 2 || free.bottom !== 2 || free[on ? "right" : "left"] !== 2 || wrong) bad.push(`${state}: painted knob ${wide} x ${high}, free ${q(free)}, ${wrong} pixels off the round, wanted 11 x 11 with 2 px above, below and ${on ? "right" : "left"}`);
  }
  await inPage(l, `by('box0').checked = ${was};`);
  await settle(l.page);
  return bad;
}

interface Ring { mine: boolean; style: string; width: number; color: string; offset: number; box: Box; cut: string[]; window: boolean }
/** Row 2, the title reached by Tab: its ring outside its words and arrow, whole. */
async function ringFaults(l: Lead): Promise<string[]> {
  const bad: string[] = [];
  await at(l, "fold").locator("summary").first().focus();
  await l.page.keyboard.press("Shift+Tab");
  await l.page.keyboard.press("Tab");
  await settle(l.page);
  const r = await inPage<Ring>(l, String.raw`const s = theFold().querySelector(':scope > summary'), g = css(s), b = s.getBoundingClientRect(), width = g.outlineStyle === 'none' ? 0 : parseFloat(g.outlineWidth), offset = parseFloat(g.outlineOffset), o = Math.max(0, width + offset);
    const ring = { left: b.left - o, right: b.right + o, top: b.top - o, bottom: b.bottom + o }, cut = [], outside = ring.left < 0 || ring.top < 0 || ring.right > innerWidth || ring.bottom > innerHeight;
    if (outside) cut.push('the window');
    for (let p = s.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) { const c = css(p); if (c.display === 'contents' || c.display === 'inline') continue;
      const v = p.getBoundingClientRect(), x = v.left + p.clientLeft, y = v.top + p.clientTop, all = /paint|content|strict/.test(c.contain) || c.clipPath !== 'none';
      if ((all || c.overflowX !== 'visible') && (ring.left < x - .75 || ring.right > x + p.clientWidth + .75) || (all || c.overflowY !== 'visible') && (ring.top < y - .75 || ring.bottom > y + p.clientHeight + .75)) cut.push(p.tagName.toLowerCase() + '.' + String(p.className).slice(0, 60));
      if (c.position === 'fixed') break; }
    return { mine: document.activeElement === s && s.matches(':focus-visible'), style: g.outlineStyle, width, color: g.outlineColor, offset, box: { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom) }, cut, window: outside };`);
  const gaps: string[] = [];
  if (r.width && !r.window) {
    // The four sides as painted: every 4 px along a side the ring's colour is looked for where the ring lies, 1 px of play.
    const view = await l.page.evaluate("({ w: innerWidth, h: innerHeight })") as { w: number; h: number }, o = Math.ceil(Math.max(0, r.offset + r.width)) + 1;
    const x0 = Math.max(0, r.box.left - o), y0 = Math.max(0, r.box.top - o), x1 = Math.min(view.w, r.box.right + o), y1 = Math.min(view.h, r.box.bottom + o);
    const color = await painted(l, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }), want = rgb(r.color);
    const hit = (x: number, y: number) => x >= x0 && x < x1 && y >= y0 && y < y1 && color(x - x0, y - y0).every((c, i) => Math.abs(c - want[i]!) <= 12);
    const reach = Math.round(r.offset + r.width), deep = Array.from({ length: Math.round(r.width) + 2 }, (_, i) => i - 1 - reach);
    const side = (name: string, from: number, to: number, seen: (along: number, d: number) => boolean) => {
      let all = 0, gone = 0;
      for (let a = from + 4; a < to - 4; a += 4) { all++; if (!deep.some(d => seen(a, d))) gone++; }
      if (!all || gone) gaps.push(`${name} ${gone} of ${all} places without it`);
    };
    side("top", r.box.left, r.box.right, (a, d) => hit(a, r.box.top + d));
    side("bottom", r.box.left, r.box.right, (a, d) => hit(a, r.box.bottom - 1 - d));
    side("left", r.box.top, r.box.bottom, (a, d) => hit(r.box.left + d, a));
    side("right", r.box.top, r.box.bottom, (a, d) => hit(r.box.right - 1 - d, a));
  }
  print(`T294 RING | ${l.width} | the title | ${r.mine ? "reached by Tab" : "NOT reached by Tab"} | ${r.style} ${r.width}px ${r.color}, offset ${r.offset}px | title ${q(r.box)} | cut by ${q(r.cut)} | painted: ${r.window ? "not looked at" : gaps.join("; ") || "all four sides"}`);
  if (!r.mine) bad.push("the title isn't reached by Tab");
  if (r.style !== "solid" || r.width !== 2 || r.color !== RING) bad.push(`the title's ring is ${r.style} ${r.width} px ${r.color}, wanted solid 2 px ${RING}`);
  if (!(r.offset >= 1)) bad.push(`the title's ring lies ${r.offset} px outside, wanted 1 or more`);
  if (r.cut.length) bad.push(`the title's ring is cut by ${r.cut.join(", ")}`);
  if (gaps.length) bad.push(`the title's ring isn't painted whole: ${gaps.join("; ")}`);
  return bad;
}

interface Said extends Box { words: string; inRow: boolean }
/** Every place in sight where the refusal of 1,299 stands; the one under the box is marked. */
const refusals = (l: Lead) => inPage<Said[]>(l, String.raw`const { all, block } = parts(), row = block(all[4]), say = e => clean(e.innerText ?? ''), fits = e => /^Fixed value.*enter a price like 1299\.00\.$/.test(say(e));
  mark(all[4], 'box4'); const hits = [...document.querySelectorAll('body *')].filter(e => fits(e) && drawn(host(e)) && ![...e.children].some(fits)); const inside = hits.find(e => row.contains(e)); if (inside) mark(inside, 'said');
  return hits.map(e => ({ words: say(e), inRow: row.contains(e), ...plain(e.getBoundingClientRect()) }));`);
const press = (l: Lead) => saveButton(l.page).first().click();
const patches = (l: Lead) => l.sent.filter(s => s.method === "PATCH").length;
async function type(l: Lead, place: number, text: string) {
  await measure(l);
  await middle(at(l, "box" + place));
  await typeIn(l.page, at(l, "box" + place), text);
  const got = await at(l, "box" + place).inputValue();
  if (got !== text) throw new Error(`SET-UP: typed ${text} at place ${place + 1}, the box shows ${q(got)}`);
}
/** The stored offer as the server gives it, flat, without the fixed value and the times of writing. */
async function rest(l: Lead): Promise<Record<string, unknown>> {
  const all = await l.page.evaluate(`fetch("/api/admin/leadgen/offers/${l.id}").then(r => r.json())`), out: Record<string, unknown> = {};
  const walk = (v: unknown, path: string): void => { if (typeof v === "string" && /^\s*[{[]/.test(v)) try { return walk(JSON.parse(v), path); } catch { /* plain words */ } if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}/${k}`); else out[path] = v; };
  walk(all, "");
  return Object.fromEntries(Object.entries(out).filter(([k]) => !/\/clickout_meta_value$|updated|modified|revision/.test(k)));
}
function changed(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => q(a[k]) !== q(b[k])).map(k => `${k}: ${q(a[k])} became ${q(b[k])}`).slice(0, 12);
}
const shown = (f: Fold) => [f.track?.on, ...f.rows.map(r => r.value)].filter((_, i) => i !== 5);
/** Row 3, its end: stored and in the box after the reload. */
async function kept(l: Lead, amount: number): Promise<{ bad: string[]; fold: Fold }> {
  await reload(l);
  const have = Number((await stored(l)).click), fold = await openFold(l, have), bad: string[] = [];
  if (have !== amount) bad.push(`after the reload ${have} is stored, wanted ${amount}`);
  if (Number(fold.rows[4]!.value) !== amount) bad.push(`after the reload the box shows ${q(fold.rows[4]!.value)}, wanted ${amount}`);
  return { bad, fold };
}
/** Presses SAVE with 1,299 in the box and waits for the refusal. */
async function refuse(l: Lead): Promise<Said[]> {
  await type(l, 4, "1,299");
  await press(l);
  const seen = await until(() => refusals(l), all => all.some(s => s.inRow), 5000);
  await settle(l.page);
  return seen.length ? refusals(l) : seen;
}
/** Everything drawn in the tab above the fold, as one short sum for comparing two versions. */
const above = (l: Lead) => inPage<string>(l, String.raw`const d = theFold(); let root = d; while (root.parentElement !== document.body && !root.parentElement.querySelector('button[data-insp-host-save]') && ![...root.parentElement.querySelectorAll('button, a, [role=tab]')].some(e => drawn(e) && /^Request\W*$/.test(clean(e.textContent)))) root = root.parentElement;
  const o = root.getBoundingClientRect(), all = [...root.querySelectorAll('*')].filter(e => d.compareDocumentPosition(e) & 2 && !e.contains(d) && drawn(e));
  let h = 2166136261; for (const e of all) { const r = e.getBoundingClientRect(), c = css(e), t = [...e.childNodes].filter(n => n.nodeType === 3).map(n => clean(n.data)).join(' ');
    for (const ch of [e.tagName, t, near(r.left - o.left), near(r.top - o.top), near(r.width), near(r.height), c.color, c.fontSize, c.fontWeight, c.fontFamily, c.textTransform].join('|')) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0; }
  return root.tagName.toLowerCase() + '.' + String(root.className).slice(0, 60) + ' | ' + all.length + ' elements | ' + h.toString(16);`);
const oldLook = async (l: Lead, screen: string) => {
  for (const one of (await judge(l.page, { root: "[data-t294=fold]" })).slice(0, 40)) print(`T294 OLD LOOK | ${screen} | ${l.width} | ${one.rule}: ${one.says}`);
};
const toEnd = async (l: Lead) => { await at(l, "fold").evaluate((e: any) => e.scrollIntoView({ block: "end", behavior: "instant" })); await l.page.evaluate("document.activeElement?.blur()"); await settle(l.page); };

/** Each plant: its place made right first, then the fault, then everything back; so it is proven on the version before too. */
const SET = String.raw`const undo = window.__t294 = window.__t294 ?? [];
  const style = (e, o) => { const was = e.getAttribute('style'); undo.push(() => was === null ? e.removeAttribute('style') : e.setAttribute('style', was)); for (const [k, v] of Object.entries({ transition: 'none', ...o })) e.style.setProperty(k, v, 'important'); };
  const say = (e, t) => { const ns = []; const w = document.createTreeWalker(e, 4); for (let n; (n = w.nextNode());) if (n.data.trim() && !n.parentElement.closest('select, option')) ns.push([n, n.data]); undo.push(() => ns.forEach(([n, d]) => { n.data = d; })); ns.forEach(([n], i) => { n.data = i ? '' : t; }); };
  const move = (e, x, y) => { e.style.setProperty('transition', 'none', 'important'); e.style.setProperty('translate', 'none', 'important'); const r = e.getBoundingClientRect(); style(e, { translate: (x(r) - r.left) + 'px ' + (y(r) - r.top) + 'px' }); };
  const keep = e => { const was = e.getAttribute('style'); undo.push(() => was === null ? e.removeAttribute('style') : e.setAttribute('style', was)); };
  read(); const R = e => e.getBoundingClientRect(), track = by('track') ?? by('box0'), hint = by('hint4');`;
const WIDE = (n: string) => `{ width: '${n}', 'min-width': '${n}', 'max-width': '${n}', 'box-sizing': 'border-box', flex: 'none' }`;
type Plant = [rule: string, what: string, row: 1 | 2, says: RegExp, right: (full: number) => string, wrong: string];
const PLANTS: Plant[] = [
  ["Look", "a name in capitals", 2, /^Dataset ID: name painted in capitals/, () => "say(by('name1'), 'Dataset ID'); style(by('name1'), { 'text-transform': 'none' }); by('name1').querySelectorAll('*').forEach(e => style(e, { 'text-transform': 'none' }));", "style(by('name1'), { 'text-transform': 'uppercase' });"],
  ["One place", "Dataset ID twice", 1, /^name "Dataset ID" stands 2 times/, () => "say(by('name1'), 'Dataset ID'); style(by('name1'), { 'text-transform': 'none' });", "const two = document.createElement('div'); two.className = 'form-label'; two.style.setProperty('text-transform', 'none', 'important'); two.textContent = 'Dataset ID'; by('name1').before(two); undo.push(() => two.remove());"],
  ["Controls", "the switch left of its words", 1, /^switch place/, () => "keep(track); move(track, r => R(by('box1')).right - r.width, r => r.top);", "keep(track); style(by('name0'), { 'margin-left': '60px' }); move(track, r => R(by('fold')).left, r => r.top);"],
  ["Look", "a box of 958", 2, /^Dataset ID: box .* px wide/, full => `style(by('box1'), ${WIDE(full + "px")});`, `style(by('box1'), ${WIDE("958px")});`],
  ["Layout", "the hint of Fixed value on a second line", 2, /^Fixed value: (hint not beside|no hint)/, () => "keep(hint); style(hint, { 'white-space': 'nowrap', display: 'inline-block' }); move(hint, () => R(by('box4')).right + 8, r => (R(by('box4')).top + R(by('box4')).bottom - r.height) / 2);", "keep(hint); move(hint, () => R(by('box4')).left, () => R(by('box4')).bottom + 4);"],
  ["Look", "13 px in a box", 2, /^Dataset ID: box letters/, () => "style(by('box1'), { 'font-size': '11.5px' });", "style(by('box1'), { 'font-size': '13px' });"],
];
/** A sheet for the switch's own ::before and ::after, which no style of an element reaches. */
const SHEET = (text: string) => `const sheet = new CSSStyleSheet(); sheet.replaceSync(${q(text)}); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; undo.push(() => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(o => o !== sheet); });`;
const KNOB = (left: number, top: number) => `content:""!important;display:block!important;position:absolute!important;box-sizing:border-box!important;left:${left}px!important;top:${top}px!important;width:11px!important;height:11px!important;margin:0!important;padding:0!important;border:0!important;border-radius:50%!important;background:#fff!important;transform:none!important;transition:none!important`;
/** The two plants of the switch and of the title's ring; every one of `says` has to be seen. */
const OWN: [what: string, faults: (l: Lead) => Promise<string[]>, says: RegExp[], right: string, wrong: string][] = [
  ["a second knob in the switch", knobFaults, [/^switch on: draws 2 knobs/, /^switch on: painted/], SHEET(`[data-t294=box0]{position:relative!important}[data-t294=box0]::before{content:none!important}[data-t294=box0]::after{${KNOB(13, 2)}}`), SHEET(`[data-t294=box0]::before{${KNOB(11, 0)}}`)],
  ["the title's ring 2 px inside", ringFaults, [/^the title's ring lies/], "style(by('fold').querySelector(':scope > summary'), { 'outline-offset': '1px' });", "style(by('fold').querySelector(':scope > summary'), { 'outline-offset': '-2px' });"],
];

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let open: Lead | undefined;
  const start = async () => { const l = await openLead(width); open = l; return { l, fold: await openFold(l, 7.5) }; };
  afterEach(async () => { const old = open; open = undefined; if (old) check(await old.close(), [], "unexpected requests"); }, WAIT);
  const end = (row: string, bad: string[]) => { print(`T294 | ${row} | ${width} | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}`); expect(bad, `${row} at ${width}: ${bad.join("; ")}`).toEqual([]); };
  const LIMIT = 115_000;

  it(`T294.1 row 1 at ${width}`, async () => {
    const { fold } = await start();
    print(`T294 | row 1 | ${width} | title ${q(fold.title)} | names ${q(fold.names.map(n => n.words))} | aloud ${q(fold.rows.map(r => r.aloud))} | switch ${q(fold.track)} | boxes end at ${fold.rows[1]!.at.right}`);
    end("row 1", wordFaults(fold));
  }, LIMIT);

  it(`T294.1 row 2 at ${width}`, async () => {
    const { l, fold } = await start(), bad = sizeFaults(fold, width);
    print(`T294 | row 2 | ${width} | open fold ${fold.height} px high | ${q({ title: fold.title, rows: fold.rows, thin: fold.thin, status: fold.status }).slice(0, 6000)}`);
    bad.push(...await knobFaults(l), ...await ringFaults(l));
    await at(l, "fold").locator("summary").first().focus();
    for (let i = 0; i < 6; i++) {
      await l.page.keyboard.press("Tab");
      await settle(l.page);
      const ring = await inPage<{ mine: boolean; ring: string }>(l, `read(); const c = by('box${i}') ?? by('track'), a = document.activeElement, say = e => css(e).outlineStyle + ' ' + css(e).outlineWidth + ' ' + css(e).outlineColor + ' / ' + css(e).boxShadow;
        return { mine: a === c || c?.contains(a) || !!a && parts().all[${i}] === a, ring: ${i} ? say(c) : [a, by('track')].filter(Boolean).map(say).join(' + ') };`);
      print(`T294 RING | ${width} | ${NAMES[i]} | ${ring.mine ? "reached by Tab" : "NOT the next one by Tab"} | ${ring.ring}`);
      // T266 gives switches the navy focus outline. The fold title retains RING.
      if (!i && !(ring.mine && ring.ring.includes(ON) && /\b2px\b/.test(ring.ring))) bad.push(`ring of the switch by Tab ${q(ring)}, wanted 2 px ${ON}`);
    }
    end("row 2", bad);
  }, LIMIT);

  it(`T294.1 row 3 at ${width}`, async () => {
    const { l, fold } = await start(), bad: string[] = [], before = await rest(l), none = patches(l), said = await refuse(l), under = said.filter(s => s.inRow);
    await nap(1500);
    const now = await measure(l), box = now.rows[4]!;
    print(`T294 | row 3 | ${width} | typed 1,299 | writes ${patches(l) - none} | stored ${q(await stored(l))} | box ${q(box.at)} | said ${q(said)}`);
    if (patches(l) !== none) bad.push(`1,299 was sent to the offer: ${q(l.sent.slice(-1))}`);
    if (Number((await stored(l)).click) !== 7.5) bad.push(`after 1,299 ${q(await stored(l))} is stored, wanted 7.5`);
    bad.push(...changed(before, await rest(l)).map(c => "after 1,299 " + c));
    if (under.length !== 1) bad.push(`the refusal stands ${under.length} times in the row of Fixed value, wanted once`);
    for (const s of said) if (s.words !== SAID) bad.push(`refusal ${s.inRow ? "under the box" : "elsewhere"} ${q(s.words)}, wanted ${q(SAID)}`);
    if (under[0]) {
      const ends = Math.max(box.at.bottom, ...box.others.filter(o => o.words === HINTS[4]).map(o => o.bottom));
      if (under[0].top < ends - 1) bad.push(`the refusal begins at ${under[0].top}, the box and its hint end at ${ends}`);
      await middle(at(l, "said"));
      const cut = await notWhole(at(l, "said"));
      if (cut) bad.push("the refusal is not whole: " + cut);
    }
    const asked = patches(l), heard = l.answered;
    await type(l, 4, "8.25");
    await press(l);
    await until(async () => l.answered, n => n > heard, 12_000);
    await nap(1500);
    if (patches(l) !== asked + 1) bad.push(`8.25: ${patches(l) - asked} writes to the offer, wanted 1`);
    const last = await kept(l, 8.25);
    bad.push(...last.bad, ...changed(before, await rest(l)).map(c => "after 8.25 " + c));
    if (q(shown(last.fold)) !== q(shown(fold))) bad.push(`the other settings show ${q(shown(last.fold))}, before ${q(shown(fold))}`);
    print(`T294 | row 3 | ${width} | typed 8.25 | writes ${patches(l) - asked} | stored ${q(await stored(l))} | after the reload the box shows ${q(last.fold.rows[4]!.value)} | the others ${q(shown(last.fold))}`);
    end("row 3", bad);
  }, LIMIT);

  it(`picture lead-offer-partner-facebook at ${width}`, async () => {
    const { l } = await start();
    print(`T294 ABOVE | ${width} | ${await above(l)}`);
    await toEnd(l);
    await shot(l.page, "lead-offer-partner-facebook");
    print(`T294 PICTURE | lead-offer-partner-facebook | ${width}`);
    await oldLook(l, "lead-offer-partner-facebook");
  }, LIMIT);

  it(`picture state-facebook-full at ${width}`, async () => {
    const { l } = await start(), bad: string[] = [];
    await type(l, 1, "1234567890123456");
    const said = (await refuse(l)).filter(s => s.inRow);
    await toEnd(l);
    await shot(l.page, "states/state-facebook-full");
    print(`T294 PICTURE | state-facebook-full | ${width} | refusal ${q(said)}`);
    await oldLook(l, "state-facebook-full");
    if (said.length !== 1) bad.push(`the refusal stands ${said.length} times under Fixed value, wanted once`);
    else print(`T294 | state-facebook-full | ${width} | the refusal takes ${await lineCount(at(l, "said"))} lines`);
    const sideways = await inPage<string[]>(l, "const out = []; for (let e = theFold(); e; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && (e === document.documentElement || /auto|scroll/.test(css(e).overflowX))) out.push(e.tagName + '.' + e.className + ' ' + e.scrollWidth + ' in ' + e.clientWidth); return out;");
    if (sideways.length) bad.push("scrolls sideways: " + sideways.join(", "));
    // Every line of words, every box and the switch, each brought to the middle; a long value may run on inside its own box.
    const count = await inPage<number>(l, String.raw`read(); const { d, all } = parts(), block = e => { while (/^(inline|contents)$/.test(css(e).display)) e = e.parentElement; return e; };
      const set = new Set([...texts(d).map(t => block(t.e)), ...all.slice(1), by('track') ?? by('box0'), by('said')].filter(Boolean)); let n = 0; document.querySelectorAll('[data-t294-whole]').forEach(e => e.removeAttribute('data-t294-whole')); for (const e of set) e.setAttribute('data-t294-whole', n++); return n;`);
    for (let i = 0; i < count; i++) {
      const one = l.page.locator(`[data-t294-whole="${i}"]`);
      await one.evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" }));
      const cut = await notWhole(one);
      if (cut) bad.push(`${await one.evaluate((e: any) => e.tagName + " " + (e.innerText || e.value || "").slice(0, 60))}: ${cut}`);
    }
    print(`T294 | state-facebook-full | ${width} | ${count} pieces looked at`);
    await toTop(at(l, "fold"));
    end("state-facebook-full", bad);
  }, LIMIT);

  it(`planted looks at ${width}`, async () => {
    const { l } = await start(), bad: string[] = [], all = async () => { await settle(l.page); const f = await measure(l); return { 1: wordFaults(f), 2: sizeFaults(f, width) }; }, untouched = q(await all());
    for (const [rule, what, row, says, right, wrong] of PLANTS) {
      await inPage(l, SET + right(width === 390 ? 334 : 540));
      const good = (await all())[row].find(x => says.test(x));
      await inPage(l, SET + wrong);
      const red = (await all())[row].find(x => says.test(x));
      await l.page.evaluate("for (const back of window.__t294.reverse()) back(); window.__t294 = [];");
      const back = q(await all()) === untouched;
      print(`T294 | planted ${what} | ${width} | made right: ${good ?? "not red"} | planted: ${red ?? "NOT SEEN"} | ${back ? "back" : "NOT BACK"}`);
      if (good) bad.push(`${what}: still red where the place is right: ${good}`);
      if (red) noteBreak(rule, `${what} at ${width}`, red); else bad.push(`${what}: the measure of row ${row} didn't see it`);
      if (!back) bad.push(`${what}: the page is not as it was`);
    }
    for (const [what, faults, says, right, wrong] of OWN) {
      const before = q(await faults(l));
      await inPage(l, SET + right);
      const good = (await faults(l)).filter(x => says.some(s => s.test(x)));
      await inPage(l, SET + wrong);
      const seen = await faults(l), red = says.map(s => seen.find(x => s.test(x)));
      await l.page.evaluate("for (const back of window.__t294.reverse()) back(); window.__t294 = [];");
      const back = q(await faults(l)) === before;
      print(`T294 | planted ${what} | ${width} | made right: ${good.join("; ") || "not red"} | planted: ${red.map(r => r ?? "NOT SEEN").join("; ")} | ${back ? "back" : "NOT BACK"}`);
      if (good.length) bad.push(`${what}: still red where the place is right: ${good.join("; ")}`);
      if (red.every(Boolean)) noteBreak("Controls", `${what} at ${width}`, red.join("; ")); else bad.push(`${what}: the measure of row 2 saw only ${q(seen)}`);
      if (!back) bad.push(`${what}: the page is not as it was`);
    }
    end("planted looks", bad);
  }, LIMIT);

  it(`planted store at ${width}`, async () => {
    const { l } = await start(), bad: string[] = [];
    await write(l, { clickout_meta_value: 8.25 });
    bad.push(...(await kept(l, 8.25)).bad.map(x => "8.25 is stored, yet: " + x));
    await write(l, { clickout_meta_value: 7.5 });
    const red = (await kept(l, 8.25)).bad;
    print(`T294 | planted 8.25 not there after the reload | ${width} | ${red.join("; ") || "NOT SEEN"}`);
    if (red.length === 2) noteBreak("Clear", `the stored value 8.25 not there after the reload at ${width}`, red.join("; ")); else bad.push(`8.25 is gone, the measure of row 3 says only ${q(red)}`);
    await write(l, { clickout_meta_value: 8.25 });
    bad.push(...(await kept(l, 8.25)).bad.map(x => "put back, yet: " + x));
    end("planted store", bad);
  }, LIMIT);
});
