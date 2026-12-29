import { afterEach, describe, expect, it } from "vitest";
import { judge, noteBreak } from "./helpers/cms-design";
import { check, print, saveButton, WAIT } from "./helpers/dyn-t244-offer";
import { cardBox, openLead, reload, showPartner, stored, write, type Lead } from "./helpers/dyn-t270";
import { notWhole, settle, toTop } from "./helpers/dyn-t270-pieces";
import { middle, shot } from "./helpers/dyn-t258-new-offer";
import { typeIn } from "./helpers/dyn-t277";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;

// T292: the tab Card of a stored lead offer, its settings before the fold. Boxes, buttons and their names are found by place, so the version before is measured too.
const NAMES = ["Fixed price (bid)", "Price currency", "Fixed-price order", "Click link", "Link values", "Backup click link"] as const;
/** The five boxes by place. */
const BOXES = [NAMES[0], NAMES[1], NAMES[2], NAMES[3], NAMES[5]] as const;
const COMMON = [0, 1, 3, 4], HIGH = [30, 30, 30, 46, 30], BUTTONS = ["+ Value", "From last reply ›"];
const SAID = "Fixed price (bid): enter a price like 1299.00.";
const LINK = "https://partner.example.com/c?cid={click_id}", LONG = (LINK + "&page=" + "partner-offer-".repeat(12)).slice(0, 150);
const LINE = "rgb(225, 230, 238)", RING = "rgb(140, 169, 206)", FIELD_RING = "rgb(27, 58, 92)", POINTED = "rgb(145, 164, 186)";
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const q = (value: unknown) => JSON.stringify(value);

interface Box { left: number; right: number; top: number; bottom: number }
interface Name extends Box { words: string; size: number; caps: boolean; before: number | null }
interface Row { drawn: boolean; name: Name | null; aloud: string; at: Box; size: number; radius: string; line: string; value: string }
interface Press extends Box { words: string; size: number; radius: string; colors: string; cut: boolean }
interface Tab { names: Name[]; rows: Row[]; link: Name | null; buttons: Press[]; values: Press[]; others: string[]; window: number; sideways: string[]; from: number; to: number }

const TOOLS = String.raw`
const near = v => Math.round(v * 10) / 10, clean = s => s.replace(/\s+/g, ' ').trim(), css = e => getComputedStyle(e);
const drawn = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
const host = e => { while (css(e).display === 'contents') e = e.parentElement; return e; };
const mark = (e, n) => { document.querySelectorAll('[data-t292=' + n + ']').forEach(o => { if (o !== e) o.removeAttribute('data-t292'); }); e?.setAttribute('data-t292', n); };
const by = n => document.querySelector('[data-t292=' + n + ']');
const ALERT = '[role=alert], .form-error', HARD = 'select, option, textarea, script, style, svg, [aria-hidden=true]', SKIP = HARD + ', ' + ALERT;
const shape = (s, e) => { const t = css(e).textTransform; return t === 'uppercase' ? s.toUpperCase() : t === 'lowercase' ? s.toLowerCase() : t === 'capitalize' ? s.replace(/(^|\s)\S/g, c => c.toUpperCase()) : s; };
const texts = (root, skip = SKIP) => { const out = [], w = document.createTreeWalker(root, 4);
  for (let n; (n = w.nextNode());) { const e = n.parentElement; if (!n.data.trim() || e.closest(skip) || !drawn(host(e))) continue;
    const g = document.createRange(); g.selectNodeContents(n); const rects = [...g.getClientRects()].filter(r => r.width > 0); if (rects.length) out.push({ e, words: shape(n.data, e), rects }); }
  return out; };
const words = root => clean(texts(root).map(t => t.words).join(' ')).replace(/^[▸▾▶▼›⌄]\s*/, '');
const lineBox = t => { const lh = parseFloat(css(t.e).lineHeight), a = t.rects[0], z = t.rects.at(-1), more = r => Number.isFinite(lh) ? (lh - r.height) / 2 : 0;
  return { left: Math.min(...t.rects.map(r => r.left)), right: Math.max(...t.rects.map(r => r.right)), top: a.top - more(a), bottom: z.bottom + more(z) }; };
const plain = r => ({ left: near(r.left), right: near(r.right), top: near(r.top), bottom: near(r.bottom) });
const own = (e, control, skip) => { const c = css(e); if ((!control || !e.contains(control)) && !/^(inline|contents)$/.test(c.display)) return plain(e.getBoundingClientRect());
  const all = texts(e, skip).map(lineBox); return plain({ left: Math.min(...all.map(r => r.left)), right: Math.max(...all.map(r => r.right)), top: Math.min(...all.map(r => r.top)), bottom: Math.max(...all.map(r => r.bottom)) }); };
const after = (a, b) => !!(a.compareDocumentPosition(b) & 4);
const isBox = e => !['checkbox', 'radio', 'hidden', 'file'].includes(e.type) && drawn(e);
const theFold = () => { const old = by('fold'); if (old && drawn(old)) return old; const FOLD = /^Card the visitor sees/i, price = document.querySelector('[data-t292-price]');
  let d = [...document.querySelectorAll('summary')].filter(e => drawn(e) && FOLD.test(words(e))).at(-1)?.closest('details') ?? null;
  if (!d && price) { d = [...document.querySelectorAll('body *')].filter(e => drawn(e) && FOLD.test(words(e))).at(-1) ?? null; while (d && !d.parentElement.contains(price)) d = d.parentElement; }
  if (d) mark(d, 'fold'); return d; };
const parts = () => { const d = theFold(), price = document.querySelector('[data-t292-price]'); if (!d || !price) throw new Error('SET-UP: no ' + (d ? 'price box' : 'fold') + ' on Card');
  let root = d.parentElement; while (!root.contains(price)) root = root.parentElement;
  const inTab = e => root.contains(e) && !e.contains(d) && !d.contains(e) && after(e, d);
  let boxes = [0, 1, 2, 3, 4].map(i => by('box' + i)); if (!boxes.every(Boolean)) { boxes = [...root.querySelectorAll('input, select, textarea')].filter(e => inTab(e) && isBox(e)); boxes.forEach((e, i) => mark(e, 'box' + i)); }
  const pressable = [...root.querySelectorAll('button, [role=button]')].filter(e => inTab(e) && drawn(e) && boxes[3] && after(boxes[3], e) && (!boxes[4] || after(e, boxes[4])));
  let buttons = [by('btn0'), by('btn1')]; if (!buttons.every(Boolean)) { const c = pressable.filter(e => e.hasAttribute('aria-controls')); buttons = (c.length >= 2 ? c : pressable).slice(0, 2); buttons.forEach((e, i) => mark(e, 'btn' + i)); }
  const values = pressable.filter(e => !buttons.includes(e)); document.querySelectorAll('[data-t292^=val]').forEach(e => { if (!values.includes(e)) e.removeAttribute('data-t292'); }); values.forEach((e, i) => e.setAttribute('data-t292', 'val' + i));
  const group = t => t.e.closest('.form-label') ?? t.e.closest('label, legend, h1, h2, h3, h4, h5, h6, .card-title') ?? t.e;
  const found = [...new Set(texts(root).filter(t => inTab(t.e) && !t.e.closest('button, [role=button]')).map(group))].map(e => ({ e, words: words(e) })).filter(n => n.words);
  const sentence = w => /[.!?]$/.test(w) || w.split(' ').length > 8, names = found.filter(n => !sentence(n.words)), others = found.filter(n => sentence(n.words));
  const alerts = [...root.querySelectorAll(ALERT)].filter(e => inTab(e) && drawn(host(e)) && texts(e, HARD).length);
  let tab = price; while (tab.parentElement && !tab.parentElement.contains(d)) tab = tab.parentElement; if (tab !== price && (!boxes[4] || tab.contains(boxes[4]))) mark(tab, 'tab'); else mark(root, 'tab');
  return { d, root, boxes, buttons, values, names, others, alerts }; };
const measureName = (n, p) => { const t = texts(n.e), c = css(t[0].e), control = p.boxes.find(b => n.e.contains(b));
  const ends = [...p.boxes, ...p.buttons, ...p.values].filter(e => drawn(e) && after(e, n.e) && !n.e.contains(e)).map(e => e.getBoundingClientRect().bottom);
  for (const o of [...p.names, ...p.others]) if (o.e !== n.e && after(o.e, n.e) && !o.e.contains(n.e)) ends.push(own(o.e, p.boxes.find(b => o.e.contains(b))).bottom);
  for (const a of p.alerts) if (after(a, n.e)) ends.push(own(a, null, HARD).bottom);
  return { words: n.words, size: parseFloat(c.fontSize), caps: t.some(x => css(x.e).textTransform !== 'none' || css(x.e).fontVariantCaps !== 'normal') || /[a-z]/i.test(n.words) && n.words === n.words.toUpperCase(), ...own(n.e, control), before: ends.length ? near(Math.max(...ends)) : null }; };
const read = () => { const p = parts(), { root, boxes, buttons, values, names } = p, controls = [...boxes, ...buttons].filter(Boolean);
  const over = (c, n) => { const prior = controls.filter(o => o !== c && after(o, c)).at(-1) && controls.filter(o => o !== c && after(o, c)).sort((a, b) => after(a, b) ? -1 : 1).at(-1);
    const hit = names.filter(x => after(x.e, c) && (!prior || after(prior, x.e))).at(-1); if (hit) mark(hit.e, n); return hit ? measureName(hit, p) : null; };
  const pressed = e => { const r = e.getBoundingClientRect(), g = css(e), t = texts(e); return { words: clean(t.map(x => x.words).join(' ')), size: t[0] ? parseFloat(css(t[0].e).fontSize) : 0, radius: g.borderRadius, colors: g.color + ' on ' + g.backgroundColor + ' line ' + g.borderTopColor,
    cut: !t.length || e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 || t.some(x => x.rects.some(o => o.left < r.left - 1 || o.right > r.right + 1)), ...plain(r) }; };
  const rows = boxes.map((c, i) => { const g = css(c), by2 = c.getAttribute('aria-labelledby');
    return { drawn: drawn(c), name: over(c, 'name' + i), aloud: clean(c.getAttribute('aria-label') || (by2 ? by2.split(/\s+/).map(n => document.getElementById(n)?.textContent ?? '').join(' ') : '') || [...(c.labels ?? [])].map(x => x.textContent).join(' + ')),
      at: plain(c.getBoundingClientRect()), size: parseFloat(g.fontSize), radius: g.borderRadius, line: g.borderColor, value: c.value }; });
  const sideways = []; for (let e = root; e; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && (e === document.documentElement || /auto|scroll/.test(css(e).overflowX))) sideways.push(e.tagName + '.' + String(e.className).slice(0, 40) + ' ' + e.scrollWidth + ' in ' + e.clientWidth);
  const all = names.map(n => measureName(n, p)).sort((a, b) => Math.abs(a.top - b.top) > 3 ? a.top - b.top : a.left - b.left);
  return { names: all, rows, link: buttons[0] ? over(buttons[0], 'nameV') : null, buttons: buttons.filter(e => e && drawn(e)).map(pressed), values: values.map(pressed), others: p.others.map(o => o.words), window: innerWidth, sideways,
    from: all[0]?.top ?? 0, to: boxes[4] ? near(boxes[4].getBoundingClientRect().bottom) : 0 }; };
const sum = root => { const o = root.getBoundingClientRect(), all = [root, ...root.querySelectorAll('*')].filter(drawn);
  let h = 2166136261; for (const e of all) { const r = e.getBoundingClientRect(), c = css(e), t = [...e.childNodes].filter(n => n.nodeType === 3).map(n => clean(n.data)).join(' ');
    for (const ch of [e.tagName, t, near(r.left - o.left), near(r.top - o.top), near(r.width), near(r.height), c.color, c.fontSize, c.fontWeight, c.fontFamily, c.textTransform].join('|')) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0; }
  return all.length + ' elements | ' + near(o.width) + ' x ' + near(o.height) + ' | ' + h.toString(16); };
`;
const inPage = <T>(l: Lead, code: string) => l.page.evaluate(`(() => { ${TOOLS} ${code} })()`) as Promise<T>;
const at = (l: Lead, which: string) => l.page.locator(`[data-t292="${which}"]`);
async function measure(l: Lead): Promise<Tab> {
  if (!await l.page.locator("[data-t292-price]").count()) await cardBox(l.page).evaluate((e: any) => e.setAttribute("data-t292-price", ""));
  return inPage<Tab>(l, "return read();");
}
async function until<T>(ask: () => Promise<T>, right: (seen: T) => boolean, ms: number): Promise<T> {
  let seen = await ask();
  for (const end = Date.now() + ms; !right(seen) && Date.now() < end; seen = await ask()) await nap(80);
  return seen;
}
const calm = async (l: Lead) => { await l.page.mouse.move(1, 1); await l.page.evaluate("document.activeElement?.blur()"); await settle(l.page); };

/** A fresh offer as the page's set-up says, Card open, nothing pressed. */
async function openCard(width: 390 | 1280): Promise<{ l: Lead; tab: Tab }> {
  const l = await openLead(width);
  try {
    await write(l, { static_order: 1, static_bid_currency: "USD", banner_url_template: LINK });
    await reload(l);
    const tab = await until(() => measure(l), t => t.rows.length === 5 && Number(t.rows[2]!.value) === 1 && t.rows[3]!.value !== "", 5000);
    if (q(tab.rows.map((r, i) => i === 0 || i === 2 ? Number(r.value) : r.value)) !== q([12.5, "USD", 1, LINK, ""]) || tab.buttons.length !== 2 || tab.values.length)
      throw new Error(`SET-UP: wanted five boxes with 12.5, USD, 1, the link and nothing, two buttons and no open list; saw ${q(tab).slice(0, 3000)}`);
    await calm(l);
    return { l, tab: await measure(l) };
  } catch (error) { await l.close(); throw error; }
}
async function openList(l: Lead): Promise<Tab> {
  await middle(at(l, "btn0"));
  await at(l, "btn0").click();
  const tab = await until(() => measure(l), t => t.values.length > 0, 3000);
  await calm(l);
  return tab.values.length ? measure(l) : tab;
}

const off = (a: number, b: number) => Math.abs(a - b) > 1;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Row 1: names, their order, the two buttons. */
function wordFaults(t: Tab): string[] {
  const bad: string[] = [], names = t.names.map(n => n.words);
  for (const n of NAMES) { const count = names.filter(x => x === n).length; if (count !== 1) bad.push(`name ${q(n)} stands ${count} times`); }
  if (q(names) !== q(NAMES)) bad.push(`names in order ${q(names)}, wanted ${q(NAMES)}`);
  for (const n of names) { const count = n.split(" ").length; if (count > 3) bad.push(`name of ${count} words: ${q(n)}`); }
  for (const i of COMMON) if (!t.rows[i]?.drawn || !t.names.some(n => same(n.words, BOXES[i]!))) bad.push(`common setting ${q(BOXES[i])} doesn't stand open`);
  if (q(t.buttons.map(b => b.words)) !== q(BUTTONS)) bad.push(`buttons ${q(t.buttons.map(b => b.words))}, wanted ${q(BUTTONS)}`);
  if (t.link?.words !== "Link values") bad.push(`over the two buttons stands ${q(t.link?.words ?? null)}, wanted "Link values"`);
  const [a, b] = t.buttons;
  if (!a || !b || off(a.top, b.top) || off(a.bottom, b.bottom) || b.left < a.right) bad.push(`the two buttons are not in one row: ${q(t.buttons.map(({ left, right, top, bottom }) => ({ left, right, top, bottom })))}`);
  return bad;
}
/** The third box is also spoken by its name; asked of the browser's own rules for spoken names. */
async function spokenFaults(l: Lead, t: Tab): Promise<string[]> {
  const by = (role: "spinbutton" | "textbox") => l.page.getByRole(role, { name: NAMES[2], exact: true });
  const hits = await by("spinbutton").or(by("textbox")).and(at(l, "box2")).count();
  return hits === 1 ? [] : [`the order's box isn't spoken "${NAMES[2]}", but ${q(t.rows[2]!.aloud)}`];
}
/** Row 2, TAB: sizes, gaps, widths. */
function sizeFaults(t: Tab, width: number): string[] {
  const bad: string[] = [], full = width === 390 ? 334 : 540;
  const nameFaults = (n: string, name: Name | null, top: number, first: boolean) => {
    if (!name) { bad.push(`${n}: no name over it`); return; }
    if (name.size !== 10.5) bad.push(`${n}: name ${name.size} px, wanted 10.5`);
    if (name.caps) bad.push(`${n}: name painted in capitals ${q(name.words)}`);
    if (off(top - name.bottom, 3)) bad.push(`${n}: name ${(top - name.bottom).toFixed(1)} px above, wanted 3`);
    if (!first && (name.before === null || off(name.top - name.before, 9))) bad.push(`${n}: name ${name.before === null ? "with nothing before it" : (name.top - name.before).toFixed(1) + " px under the row before"}, wanted 9`);
  };
  t.rows.forEach((r, i) => {
    const n = BOXES[i]!;
    if (!r.drawn) { bad.push(`${n}: its box is not drawn`); return; }
    if (i !== 4 || !t.values.length) nameFaults(n, r.name, r.at.top, i === 0);
    if (off(r.at.right - r.at.left, full)) bad.push(`${n}: box ${(r.at.right - r.at.left).toFixed(1)} px wide, wanted ${full}`);
    if (off(r.at.bottom - r.at.top, HIGH[i]!)) bad.push(`${n}: box ${(r.at.bottom - r.at.top).toFixed(1)} px high, wanted ${HIGH[i]}`);
    if (r.at.left < 0 || r.at.right > t.window) bad.push(`${n}: box from ${r.at.left} to ${r.at.right}, outside the window of ${t.window}`);
    if (r.size !== 11.5) bad.push(`${n}: box letters ${r.size} px, wanted 11.5`);
    if (r.radius !== "7px") bad.push(`${n}: corners ${r.radius}, wanted 7px`);
    if (r.line !== LINE) bad.push(`${n}: line ${r.line}, wanted ${LINE}`);
  });
  if (t.buttons[0]) nameFaults("Link values", t.link, Math.min(...t.buttons.map(b => b.top)), false);
  if (t.buttons.length !== 2) bad.push(`${t.buttons.length} buttons under Link values, wanted 2`);
  t.buttons.forEach((b, i) => {
    if (b.size !== 11.5) bad.push(`button ${i + 1}: ${b.size} px, wanted 11.5`);
    if (off(b.bottom - b.top, 28)) bad.push(`button ${i + 1}: ${(b.bottom - b.top).toFixed(1)} px high, wanted 28`);
    if (b.radius !== "7px") bad.push(`button ${i + 1}: corners ${b.radius}, wanted 7px`);
    if (b.cut) bad.push(`button ${i + 1}: its words are cut`);
  });
  if (t.sideways.length) bad.push("scrolls sideways: " + t.sideways.join(", "));
  return bad;
}
/** Row 2, the list of + Value. */
function listFaults(t: Tab, width: number): string[] {
  const bad: string[] = [], full = width === 390 ? 334 : 540, v = t.values, edge = t.rows[3]!.at;
  const some = (what: string, wrong: (p: Press) => boolean, say: (p: Press) => unknown) => { const hits = v.filter(wrong); if (hits.length) bad.push(`${what}: ${hits.length} of ${v.length}, first ${q(hits[0]!.words)} ${say(hits[0]!)}`); };
  if (v.length !== 34) bad.push(`${v.length} values in the list, wanted 34`);
  if (!v.length) return bad;
  if (v[0]!.words !== "Click ID" || v.at(-1)!.words !== "Traffic tag") bad.push(`the list runs from ${q(v[0]!.words)} to ${q(v.at(-1)!.words)}, wanted "Click ID" to "Traffic tag"`);
  some("values not 10.5 px", p => p.size !== 10.5, p => p.size);
  some("values not 21 high", p => off(p.bottom - p.top, 21), p => (p.bottom - p.top).toFixed(1));
  some("values without corners 7", p => p.radius !== "7px", p => p.radius);
  some("values cut", p => p.cut, p => `${p.right - p.left} px wide`);
  some("values wider than the boxes or beside them", p => p.right - p.left > full + 1 || p.left < edge.left - 1 || p.right > edge.left + full + 1, p => `${p.left} to ${p.right}`);
  const lines: Press[][] = [];
  for (const p of v) { const last = lines.at(-1); if (last && !off(last[0]!.top, p.top)) last.push(p); else lines.push([p]); }
  const gaps = lines.flatMap(one => one.slice(1).map((p, i) => p.left - one[i]!.right)), under = lines.slice(1).map((one, i) => Math.min(...one.map(p => p.top)) - Math.max(...lines[i]!.map(p => p.bottom)));
  if (gaps.some(g => off(g, 4))) bad.push(`values beside each other ${q([...new Set(gaps.map(g => g.toFixed(1)))])} px apart, wanted 4`);
  if (under.some(g => off(g, 4))) bad.push(`lines of values ${q([...new Set(under.map(g => g.toFixed(1)))])} px apart, wanted 4`);
  const first = Math.min(...lines[0]!.map(p => p.top)) - Math.max(...t.buttons.map(b => b.bottom));
  if (off(first, 6)) bad.push(`the list begins ${first.toFixed(1)} px under the buttons, wanted 6`);
  return bad;
}

/** A piece of the window as it is painted: the colour of one CSS pixel, counted from the piece's corner. */
async function painted(l: Lead, clip: { x: number; y: number; width: number; height: number }, style?: string): Promise<(x: number, y: number) => number[]> {
  const b64 = (await l.page.screenshot({ clip, scale: "css", style })).toString("base64");
  const pic = await l.page.evaluate(`(async () => { const img = await createImageBitmap(new Blob([Uint8Array.from(atob(${q(b64)}), x => x.charCodeAt(0))])), c = new OffscreenCanvas(img.width, img.height).getContext('2d'); c.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, d: [...c.getImageData(0, 0, img.width, img.height).data] }; })()`) as { w: number; h: number; d: number[] };
  if (pic.w !== clip.width || pic.h !== clip.height) throw new Error(`SET-UP: a picture of ${pic.w} x ${pic.h}, wanted ${q(clip)}`);
  return (x, y) => pic.d.slice((y * pic.w + x) * 4, (y * pic.w + x) * 4 + 3);
}
const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
const light = (c: number[]) => (c[0]! * 2 + c[1]! * 7 + c[2]!) / 10;


interface Line { mine: boolean; lines: { how: string; width: number; color: string; inside: boolean }[]; box: Box; view: { w: number; h: number } }
/** The ring (by Tab) or the inner line (pointed at) of one control: as asked, inside, painted on all four sides, the ring on no letter. */
async function lineFaults(l: Lead, which: string, name: string, kind: "ring" | "line"): Promise<string[]> {
  const bad: string[] = [], want = kind === "ring" ? { width: 2, color: which.startsWith("box") ? FIELD_RING : RING } : { width: 1, color: POINTED }, what = `${name}: its ${kind === "ring" ? "ring by Tab" : "inner line when pointed at"}`;
  await nap(350);
  const r = await inPage<Line>(l, String.raw`const e = by('${which}'), g = css(e), b = e.getBoundingClientRect(), lines = [];
    if (g.outlineStyle !== 'none') lines.push({ how: 'outline ' + g.outlineStyle + ' offset ' + g.outlineOffset, width: parseFloat(g.outlineWidth), color: g.outlineColor, inside: g.outlineStyle === 'solid' && parseFloat(g.outlineOffset) + parseFloat(g.outlineWidth) <= .01 });
    for (const s of g.boxShadow === 'none' ? [] : g.boxShadow.split(/,(?![^(]*\))/)) { const n = s.replace(/rgba?\([^)]*\)/, '').match(/-?[\d.]+px/g).map(parseFloat); lines.push({ how: 'shadow' + s.replace(/rgba?\([^)]*\)/, ''), width: n[3] ?? 0, color: s.match(/rgba?\([^)]*\)/)?.[0] ?? '', inside: /inset/.test(s) && !n[0] && !n[1] && !n[2] }); }
    if (${kind === "line"}) lines.push({ how: 'border', width: parseFloat(g.borderTopWidth), color: g.borderColor, inside: true });
    return { mine: ${kind === "ring"} ? document.activeElement === e && e.matches(':focus-visible') : e.matches(':hover'), lines, box: { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom) }, view: { w: innerWidth, h: innerHeight } };`);
  const hit = r.lines.find(o => o.color === want.color && o.width === want.width && o.inside), painted4: string[] = [];
  const x0 = Math.max(0, r.box.left - 3), y0 = Math.max(0, r.box.top - 3), x1 = Math.min(r.view.w, r.box.right + 3), y1 = Math.min(r.view.h, r.box.bottom + 3);
  if (x1 - x0 < 8 || y1 - y0 < 8) return [`${what}: the control is not in the window ${q(r.box)}`];
  const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, color = await painted(l, clip), goal = rgb(want.color);
  // T266's navy outline can match pixels inside the letters. Recolour just the
  // focused outline to identify its footprint, even over identically coloured text.
  const probe = kind === "ring" && hit?.how.startsWith("outline")
    ? await painted(l, clip, "[data-t292]:focus-visible { outline-color: #ff00ff !important; transition: none !important }")
    : undefined;
  const is = (x: number, y: number) => x >= x0 && x < x1 && y >= y0 && y < y1 &&
    color(x - x0, y - y0).every((c, i) => Math.abs(c - goal[i]!) <= 12) &&
    (!probe || probe(x - x0, y - y0)[0]! > goal[0]! + 12);
  const side = (label: string, from: number, to: number, place: (along: number, deep: number) => [number, number]) => {
    let all = 0, gone = 0, out = 0;
    for (let a = from + 8; a < to - 7; a += 4) { all++; if (![-1, 0, 1, 2, 3].some(d => is(...place(a, d)))) gone++; if (is(...place(a, -2)) || is(...place(a, -3))) out++; }
    if (!all || gone) painted4.push(`${label} ${gone} of ${all} places without it`);
    if (out) painted4.push(`${label} ${out} of ${all} places outside the control`);
  };
  side("top", r.box.left, r.box.right, (a, d) => [a, r.box.top + d]);
  side("bottom", r.box.left, r.box.right, (a, d) => [a, r.box.bottom - 1 - d]);
  side("left", r.box.top, r.box.bottom, (a, d) => [r.box.left + d, a]);
  side("right", r.box.top, r.box.bottom, (a, d) => [r.box.right - 1 - d, a]);
  let letters = 0;
  if (which === "box3" || which === "btn0") { const tr = await at(l, which).evaluate((e: any) => (globalThis as any).getComputedStyle(e).transition); console.log("ZZ", which, tr, q(clip)); await l.page.screenshot({ clip, path: "/private/tmp/claude-501/s/157177713071/scratchpad/zz-six-" + which + ".png" }); }
  if (kind === "ring") { // the same piece without the ring: dark pixels where the ring lay are letters under it
    await l.page.evaluate("document.activeElement?.blur()");
    await nap(350);
    const bare = await painted(l, clip);
    for (let y = 0; y < clip.height; y++) for (let x = 0; x < clip.width; x++) if (is(x + x0, y + y0) && light(bare(x, y)) < 140) { letters++; console.log("ZZ letter", which, x, y, q(clip), "bare", q(bare(x, y)), "ring", q(color(x, y)), "probe", q(probe?.(x, y)), "around", q([[-1,0],[1,0],[0,-1],[0,1]].map(([i,j]) => bare(x+i!, y+j!)))); await l.page.screenshot({ clip, path: "/private/tmp/claude-501/s/157177713071/scratchpad/zz-six-bare-" + which + ".png" }); }
    await at(l, which).evaluate((e: any) => e.focus({ preventScroll: true }));
  }
  print(`T292 ${kind === "ring" ? "RING" : "POINTED"} | ${l.width} | ${name} | ${r.mine ? "reached" : "NOT reached"} | ${q(r.lines)} | painted: ${painted4.join("; ") || "all four sides"} | letters under it: ${letters}`);
  if (!r.mine) bad.push(`${what}: the control isn't reached`);
  if (!hit) bad.push(`${what} is ${q(r.lines)}, wanted ${want.width} px ${want.color} inside`);
  if (hit && painted4.length) bad.push(`${what} isn't painted whole: ${painted4.join("; ")}`);
  if (letters) bad.push(`${what} lies on ${letters} dark pixels of letters`);
  return bad;
}
/** Goes to a control with the Tab key from the one before it. */
async function tabTo(l: Lead, which: string) {
  await l.page.keyboard.press("Tab");
  await at(l, which).evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" }));
}
async function ringFaults(l: Lead): Promise<string[]> {
  const bad: string[] = [];
  await at(l, "box0").focus();
  await l.page.keyboard.press("Shift+Tab");
  for (const [which, name] of [["box0", BOXES[0]], ["box1", BOXES[1]], ["box2", BOXES[2]], ["box3", BOXES[3]], ["btn0", BUTTONS[0]!], ["btn1", BUTTONS[1]!], ["val0", "the first value"]] as const) { await tabTo(l, which); bad.push(...await lineFaults(l, which, name, "ring")); }
  await l.page.locator("[data-t292^=val]").last().evaluate((e: any) => e.focus());
  await tabTo(l, "box4");
  bad.push(...await lineFaults(l, "box4", BOXES[4], "ring"));
  return bad;
}
async function pointedFaults(l: Lead): Promise<string[]> {
  const bad: string[] = [];
  await calm(l);
  for (const [which, name] of [["btn0", BUTTONS[0]!], ["btn1", BUTTONS[1]!], ["val0", "the first value"]] as const) { await middle(at(l, which)); await at(l, which).hover(); bad.push(...await lineFaults(l, which, name, "line")); }
  await calm(l);
  return bad;
}
/** The plant's ring: + Value alone, reached by Tab from the box before. */
async function buttonRing(l: Lead): Promise<string[]> { await at(l, "box3").focus(); await tabTo(l, "btn0"); return lineFaults(l, "btn0", BUTTONS[0]!, "ring"); }

interface Said extends Box { words: string; under: boolean }
/** Every place in sight where the refusal of the price stands; the one under its box is marked. */
async function refusals(l: Lead): Promise<Said[]> {
  await measure(l);
  return inPage<Said[]>(l, String.raw`const { root, d, boxes } = parts(), b = boxes[0].getBoundingClientRect(), next = by('name1')?.getBoundingClientRect().top ?? boxes[1].getBoundingClientRect().top, say = e => clean(e.innerText ?? ''), fits = e => /^\W*Fixed price.*enter a price like 1299\.00\.$/.test(say(e));
    const hits = [...document.querySelectorAll('body *')].filter(e => fits(e) && drawn(host(e)) && ![...e.children].some(fits)), below = e => { const r = e.getBoundingClientRect(); return root.contains(e) && !d.contains(e) && r.top >= b.bottom - 1 && r.bottom <= next + 1 && r.left < b.right && r.right > b.left; };
    const one = hits.find(below); if (one) mark(one, 'said'); return hits.map(e => ({ words: say(e), under: below(e), ...plain(e.getBoundingClientRect()) }));`);
}
const press = (l: Lead) => saveButton(l.page).first().click();
const patches = (l: Lead) => l.sent.filter(s => s.method === "PATCH").length;
async function type(l: Lead, place: number, text: string) {
  await measure(l);
  await middle(at(l, "box" + place));
  await typeIn(l.page, at(l, "box" + place), text);
  const got = await at(l, "box" + place).inputValue();
  if (got !== text) throw new Error(`SET-UP: typed ${text} at place ${place + 1}, the box shows ${q(got)}`);
}
/** Presses SAVE with 1,299 as the price and waits for the refusal. */
async function refuse(l: Lead): Promise<Said[]> {
  await type(l, 0, "1,299");
  await press(l);
  const seen = await until(() => refusals(l), all => all.some(s => s.under), 5000);
  await settle(l.page);
  return seen.length ? refusals(l) : seen;
}
function saidFaults(said: Said[]): string[] {
  const under = said.filter(s => s.under).length, bad = under === 1 ? [] : [`the refusal stands ${under} times under Fixed price (bid), wanted once; seen ${q(said)}`];
  for (const s of said) if (s.words !== SAID) bad.push(`refusal ${s.under ? "under the box" : "elsewhere"} ${q(s.words)}, wanted ${q(SAID)}`);
  return bad;
}
/** The stored offer as the server gives it, flat, without the price, the order and the times of writing. */
async function flat(l: Lead): Promise<Record<string, unknown>> {
  const all = await l.page.evaluate(`fetch("/api/admin/leadgen/offers/${l.id}").then(r => r.json())`), out: Record<string, unknown> = {};
  const walk = (v: unknown, path: string): void => { if (typeof v === "string" && /^\s*[{[]/.test(v)) try { return walk(JSON.parse(v), path); } catch { /* plain words */ } if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}/${k}`); else out[path] = v; };
  walk(all, "");
  return Object.fromEntries(Object.entries(out).filter(([k]) => !/updated|modified|revision/.test(k)));
}
function changed(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => q(a[k]) !== q(b[k])).map(k => `${k}: ${q(a[k])} became ${q(b[k])}`).slice(0, 12);
}
const OURS = /\/static_(bid_value|order)$/;
const without = (all: Record<string, unknown>) => Object.fromEntries(Object.entries(all).filter(([k]) => !OURS.test(k)));
const orderOf = (all: Record<string, unknown>) => Object.entries(all).find(([k]) => k.endsWith("/static_order"))?.[1];
/** Row 3, its end: both numbers stored and in their boxes after the reload. */
async function kept(l: Lead, price: number, order: number): Promise<{ bad: string[]; tab: Tab }> {
  await reload(l);
  const have = (await stored(l)).price, ordered = orderOf(await flat(l)), bad: string[] = [];
  const tab = await until(() => measure(l), t => t.rows.length === 5 && t.rows[2]!.value !== "" && t.rows[3]!.value !== "", 5000);
  if (have !== price) bad.push(`after the reload the price ${q(have)} is stored, wanted ${price}`);
  if (ordered !== order) bad.push(`after the reload the order ${q(ordered)} is stored, wanted ${order}`);
  if (tab.rows[0]!.value === "" || Number(tab.rows[0]!.value) !== price) bad.push(`after the reload the price box shows ${q(tab.rows[0]!.value)}, wanted ${price}`);
  if (tab.rows[2]!.value === "" || Number(tab.rows[2]!.value) !== order) bad.push(`after the reload the order box shows ${q(tab.rows[2]!.value)}, wanted ${order}`);
  return { bad, tab };
}
const oldLook = async (l: Lead, screen: string) => {
  await measure(l);
  for (const one of (await judge(l.page, { root: "[data-t292=tab]" })).slice(0, 40)) print(`T292 OLD LOOK | ${screen} | ${l.width} | ${one.rule}: ${one.says}`);
};
const toEnd = async (l: Lead) => { await at(l, "box4").evaluate((e: any) => e.scrollIntoView({ block: "end", behavior: "instant" })); await calm(l); };

/** Each plant: its place made right first, then the fault, then everything back; so it is proven on the version before too. */
const SET = String.raw`const undo = window.__t292 = window.__t292 ?? [];
  const style = (e, o) => { const was = e.getAttribute('style'); undo.push(() => was === null ? e.removeAttribute('style') : e.setAttribute('style', was)); for (const [k, v] of Object.entries({ transition: 'none', ...o })) e.style.setProperty(k, v, 'important'); };
  const say = (e, t) => { const ns = []; const w = document.createTreeWalker(e, 4); for (let n; (n = w.nextNode());) if (n.data.trim() && !n.parentElement.closest('select, option')) ns.push([n, n.data]); undo.push(() => ns.forEach(([n, d]) => { n.data = d; })); ns.forEach(([n], i) => { n.data = i ? '' : t; }); };
  const move = (e, x, y) => { e.style.setProperty('transition', 'none', 'important'); e.style.setProperty('translate', 'none', 'important'); const r = e.getBoundingClientRect(); style(e, { translate: (x(r) - r.left) + 'px ' + (y(r) - r.top) + 'px' }); };
  const keep = e => { const was = e.getAttribute('style'); undo.push(() => was === null ? e.removeAttribute('style') : e.setAttribute('style', was)); };
  read(); const R = e => e.getBoundingClientRect(), vals = [...document.querySelectorAll('[data-t292^=val]')];`;
const WIDE = (n: string) => `{ width: '${n}', 'min-width': '${n}', 'max-width': '${n}', 'box-sizing': 'border-box', flex: 'none' }`;
type Plant = [rule: string, what: string, row: 1 | 2, says: RegExp, right: (full: number) => string, wrong: string];
const PLANTS: Plant[] = [
  ["Look", "a name in capitals", 2, /^Price currency: name painted in capitals/, () => "say(by('name1'), 'Price currency'); [by('name1'), ...by('name1').querySelectorAll('*')].forEach(e => style(e, { 'text-transform': 'none' }));", "style(by('name1'), { 'text-transform': 'uppercase' }); by('name1').querySelectorAll('*').forEach(e => style(e, { 'text-transform': 'uppercase' }));"],
  ["One place", "Click link twice", 1, /^name "Click link" stands 2 times/, () => "say(by('name3'), 'Click link'); [by('name3'), ...by('name3').querySelectorAll('*')].forEach(e => style(e, { 'text-transform': 'none' }));", "const two = document.createElement('div'); two.className = 'form-label'; two.style.cssText = 'text-transform:none!important;display:block!important'; two.textContent = 'Click link'; by('name3').before(two); undo.push(() => two.remove());"],
  ["Look", "a box of 958", 2, /^Price currency: box .* px wide/, full => `style(by('box1'), ${WIDE(full + "px")});`, `style(by('box1'), ${WIDE("958px")});`],
  ["Layout", "the two buttons under each other", 1, /^the two buttons are not in one row/, () => "keep(by('btn1')); const h = R(by('btn0')).height; style(by('btn1'), { height: h + 'px', 'min-height': '0', 'box-sizing': 'border-box', 'white-space': 'nowrap' }); move(by('btn1'), () => R(by('btn0')).right + 6, () => R(by('btn0')).top);", "keep(by('btn1')); move(by('btn1'), () => R(by('btn0')).left, () => R(by('btn0')).bottom + 4);"],
  ["Look", "13 px in a box", 2, /^Price currency: box letters/, () => "style(by('box1'), { 'font-size': '11.5px' });", "style(by('box1'), { 'font-size': '13px' });"],
  ["Controls", "a value 31 px high", 2, /^values not 21 high/, () => "vals.forEach(e => style(e, { height: '21px', 'min-height': '0', 'box-sizing': 'border-box' }));", "style(vals[0], { height: '31px' });"],
  ["Controls", "a value cut", 2, /^values cut/, () => "vals.forEach(e => style(e, { height: 'auto', width: 'auto', 'max-width': 'none', padding: '2px 8px', 'line-height': '1.4', 'white-space': 'nowrap' }));", "style(vals[0], { width: '24px', 'min-width': '0', 'max-width': '24px', flex: 'none', overflow: 'hidden', 'white-space': 'nowrap' });"],
  ["Minimal", "Click link moved into a closed fold", 1, /^common setting "Click link" doesn't stand open/, () => "", "let row = by('box3'); while (!row.contains(by('name3'))) row = row.parentElement; const shut = document.createElement('details'), head = document.createElement('summary'); head.textContent = 'More'; row.before(shut); shut.append(head, row); undo.push(() => { shut.before(row); shut.remove(); });"],
  ["Words", "a name of five words", 1, /^name of 5 words/, () => "say(by('name2'), 'Fixed-price order');", "say(by('name2'), 'Order among all fixed offers');"],
];
const WIDER: Plant = ["Phone and computer", "a box wider than the page", 2, /^Price currency: box .* outside the window/, full => `style(by('box1'), ${WIDE(full + "px")});`, `style(by('box1'), ${WIDE("480px")});`];
const BACK = "for (const back of window.__t292.reverse()) back(); window.__t292 = [];";

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let open: Lead | undefined;
  const start = async () => { const got = await openCard(width); open = got.l; return got; };
  afterEach(async () => { const old = open; open = undefined; if (old) check(await old.close(), [], "unexpected requests"); }, WAIT);
  const end = (row: string, bad: string[]) => { print(`T292 | ${row} | ${width} | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}`); expect(bad, `${row} at ${width}: ${bad.join("; ")}`).toEqual([]); };
  const LIMIT = 115_000;

  it(`T292.1 row 1 at ${width}`, async () => {
    const { l, tab } = await start();
    print(`T292 | row 1 | ${width} | names ${q(tab.names.map(n => n.words))} | aloud ${q(tab.rows.map(r => r.aloud))} | buttons ${q(tab.buttons)} | sentences ${q(tab.others)}`);
    end("row 1", [...wordFaults(tab), ...await spokenFaults(l, tab)]);
  }, LIMIT);

  it(`T292.1 row 2 at ${width}`, async () => {
    const { l, tab } = await start(), bad = sizeFaults(tab, width);
    print(`T292 | row 2 | ${width} | from ${tab.from} to ${tab.to}, ${(tab.to - tab.from).toFixed(1)} high | ${q({ rows: tab.rows, link: tab.link, buttons: tab.buttons }).slice(0, 5000)}`);
    const list = await openList(l);
    bad.push(...listFaults(list, width));
    print(`T292 | row 2, the list | ${width} | ${list.values.length} values | first ${q(list.values[0])} | widest ${Math.max(0, ...list.values.map(v => v.right - v.left))} | Backup click link ${list.rows[4]!.name?.before == null ? "?" : (list.rows[4]!.name.top - list.rows[4]!.name.before).toFixed(1)} px under the list`);
    if (list.values.length) bad.push(...await ringFaults(l), ...await pointedFaults(l));
    end("row 2", bad);
  }, LIMIT);

  it(`T292.1 row 3 at ${width}`, async () => {
    const { l, tab } = await start(), bad: string[] = [], before = await flat(l), none = patches(l);
    await type(l, 2, "3");
    const said = await refuse(l);
    await nap(1500);
    print(`T292 | row 3 | ${width} | typed 1,299 and 3 | writes ${patches(l) - none} | stored ${q(await stored(l))} | said ${q(said)}`);
    if (patches(l) !== none) bad.push(`1,299 was sent to the offer: ${q(l.sent.slice(-1))}`);
    bad.push(...changed(before, await flat(l)).map(c => "after 1,299 " + c), ...saidFaults(said));
    if (said.some(s => s.under)) { await middle(at(l, "said")); const cut = await notWhole(at(l, "said")); if (cut) bad.push("the refusal is not whole: " + cut); }
    const asked = patches(l), heard = l.answered;
    await type(l, 0, "8.25");
    await press(l);
    await until(async () => l.answered, n => n > heard, 12_000);
    await nap(1500);
    if (patches(l) !== asked + 1) bad.push(`8.25: ${patches(l) - asked} writes to the offer, wanted 1`);
    const last = await kept(l, 8.25, 3), others = (t: Tab) => q(t.rows.filter((_, i) => i !== 0 && i !== 2).map(r => r.value));
    bad.push(...last.bad, ...changed(without(before), without(await flat(l))).map(c => "after 8.25 " + c));
    if (others(last.tab) !== others(tab)) bad.push(`the other boxes show ${others(last.tab)}, before ${others(tab)}`);
    print(`T292 | row 3 | ${width} | typed 8.25 | writes ${patches(l) - asked} | stored ${q(await stored(l))}, order ${q(orderOf(await flat(l)))} | after the reload the boxes show ${q(last.tab.rows.map(r => r.value))}`);
    end("row 3", bad);
  }, LIMIT);

  it(`picture lead-offer-card at ${width}`, async () => {
    const { l, tab } = await start();
    await toTop(at(l, "box0"));
    await shot(l.page, "lead-offer-card");
    print(`T292 PICTURE | lead-offer-card | ${width} | the settings ${(tab.to - tab.from).toFixed(1)} high`);
    await oldLook(l, "lead-offer-card");
    print(`T292 FOLD | ${width} | ${await inPage<string>(l, "return sum(theFold());")}`);
    await showPartner(l);
    print(`T292 PARTNER | ${width} | ${await inPage<string>(l, String.raw`const d = [...document.querySelectorAll('summary')].filter(drawn).at(-1); if (!d) return 'no fold on Partner'; let root = d;
      while (root.parentElement !== document.body && !root.parentElement.querySelector('button[data-insp-host-save]') && ![...root.parentElement.querySelectorAll('button, a, [role=tab]')].some(e => drawn(e) && /^Request\W*$/.test(clean(e.textContent)))) root = root.parentElement; return sum(root);`)}`);
  }, LIMIT);

  it(`picture lead-offer-card-values at ${width}`, async () => {
    const { l } = await start(), list = await openList(l);
    await toEnd(l);
    await shot(l.page, "lead-offer-card-values");
    print(`T292 PICTURE | lead-offer-card-values | ${width} | ${list.values.length} values`);
    await oldLook(l, "lead-offer-card-values");
    end("lead-offer-card-values", list.values.length ? [] : ["the list of + Value didn't open"]);
  }, LIMIT);

  it(`picture state-card-full at ${width}`, async () => {
    const { l } = await start(), bad: string[] = [];
    await type(l, 3, LONG);
    await refuse(l);
    const full = await openList(l), said = await refusals(l), next = full.rows[1]!.name, mine = said.find(s => s.under);
    await toEnd(l);
    await shot(l.page, "states/state-card-full");
    print(`T292 PICTURE | state-card-full | ${width} | link of ${LONG.length} letters | ${full.values.length} values | refusal ${q(said)} | the next name ${q(next)}`);
    await oldLook(l, "state-card-full");
    bad.push(...saidFaults(said));
    if (!full.values.length) bad.push("the list of + Value isn't open");
    if (full.rows[3]!.value !== LONG) bad.push(`Click link shows ${q(full.rows[3]!.value)}`);
    if (mine && (!next || off(next.top - mine.bottom, 9))) bad.push(`the next name ${next ? (next.top - mine.bottom).toFixed(1) + " px" : "is not"} under the refusal, wanted 9`);
    const now = await measure(l);
    if (now.sideways.length) bad.push("scrolls sideways: " + now.sideways.join(", "));
    // Every name, box, button, value and the refusal, each brought to the middle; a long value may run on inside its own box.
    const count = await inPage<number>(l, String.raw`const p = parts(), block = e => { while (/^(inline|contents)$/.test(css(e).display)) e = e.parentElement; return e; };
      const set = new Set([...[...p.names, ...p.others].map(n => block(n.e)), ...p.boxes, ...p.buttons, ...p.values, ...p.alerts.map(block)].filter(Boolean)); let n = 0; for (const e of set) e.setAttribute('data-t292-whole', n++); return n;`);
    for (let i = 0; i < count; i++) {
      const one = l.page.locator(`[data-t292-whole="${i}"]`);
      await one.evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" }));
      const cut = await notWhole(one);
      if (cut) bad.push(`${await one.evaluate((e: any) => e.tagName + " " + (e.innerText || e.value || "").slice(0, 60))}: ${cut}`);
    }
    print(`T292 | state-card-full | ${width} | ${count} pieces looked at`);
    end("state-card-full", bad);
  }, LIMIT);

  it(`planted looks at ${width}`, async () => {
    const { l } = await start(), bad: string[] = [], full = width === 390 ? 334 : 540;
    if (!(await openList(l)).values.length) throw new Error("SET-UP: the list of + Value didn't open");
    const all = async () => { await settle(l.page); const t = await measure(l); return { 1: wordFaults(t), 2: [...sizeFaults(t, width), ...listFaults(t, width)] }; }, untouched = q(await all());
    for (const [rule, what, row, says, right, wrong] of width === 390 ? [...PLANTS, WIDER] : PLANTS) {
      await inPage(l, SET + right(full));
      const good = (await all())[row].find(x => says.test(x));
      await inPage(l, SET + wrong);
      const red = (await all())[row].find(x => says.test(x));
      await l.page.evaluate(BACK);
      const back = q(await all()) === untouched;
      print(`T292 | planted ${what} | ${width} | made right: ${good ?? "not red"} | planted: ${red ?? "NOT SEEN"} | ${back ? "back" : "NOT BACK"}`);
      if (good) bad.push(`${what}: still red where the place is right: ${good}`);
      if (red) noteBreak(rule, `${what} at ${width}`, red); else bad.push(`${what}: the measure of row ${row} didn't see it`);
      if (!back) bad.push(`${what}: the page is not as it was`);
    }
    const ring = (px: number) => `style(by('btn0'), { outline: '${px}px solid ${RING}', 'outline-offset': '-${px}px', 'box-shadow': 'none' });`, says = /^\+ Value: its ring by Tab is /, before = q(await buttonRing(l));
    await inPage(l, SET + ring(2));
    const good = await buttonRing(l);
    await inPage(l, SET + ring(1));
    const red = (await buttonRing(l)).find(x => says.test(x));
    await l.page.evaluate(BACK);
    const back = q(await buttonRing(l)) === before;
    print(`T292 | planted ring of 1 px | ${width} | made right: ${good.join("; ") || "not red"} | planted: ${red ?? "NOT SEEN"} | ${back ? "back" : "NOT BACK"}`);
    if (good.length) bad.push(`ring of 1 px: still red where the ring is right: ${good.join("; ")}`);
    if (red) noteBreak("Controls", `the ring of a button 1 px at ${width}`, red); else bad.push("ring of 1 px: the measure of row 2 didn't see it");
    if (!back) bad.push("ring of 1 px: the page is not as it was");
    end("planted looks", bad);
  }, LIMIT);

  it(`planted store at ${width}`, async () => {
    const { l } = await start(), bad: string[] = [];
    await write(l, { static_bid_value: 8.25, static_order: 3 });
    bad.push(...(await kept(l, 8.25, 3)).bad.map(x => "8.25 is stored, yet: " + x));
    await write(l, { static_bid_value: 12.5 });
    const red = (await kept(l, 8.25, 3)).bad;
    print(`T292 | planted 8.25 not there after the reload | ${width} | ${red.join("; ") || "NOT SEEN"}`);
    if (red.length === 2) noteBreak("Clear", `the stored value 8.25 not there after the reload at ${width}`, red.join("; ")); else bad.push(`8.25 is gone, the measure of row 3 says only ${q(red)}`);
    await write(l, { static_bid_value: 8.25 });
    bad.push(...(await kept(l, 8.25, 3)).bad.map(x => "put back, yet: " + x));
    end("planted store", bad);
  }, LIMIT);
});
