// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types.
// T215 repair 1 (rows L1 to L6): a pop-up on a long screen opens in sight. Written from the order page alone.
// Inside a page everything is measured in the page's own pixels, what a person sees in the window's pixels.
import { exactWait } from "./helpers/page-ready";
import { appendFileSync } from "node:fs";
import { afterEach, describe, it } from "vitest";
import { look, overlay, pageIn, shot, shown, stage, verdict } from "./helpers/dyn-t215-rig";

const T = 240_000, NAMES = ["Phone", "Desktop"], DEVICE = [[390, 844], [1280, 800]], LINES = Array.from({ length: 45 }, (_, i) => `Line ${i + 1}`);
/** What 7165791cd showed (this file's first run): the short Welcome (L4) and the long one without a pop-up button (L5). */
const POPS = { "Phone": {"shape":"sheet","panel":{"left":0,"top":733,"width":390,"height":111},"cover":{"left":16,"top":777,"width":358,"height":51},"close":{"left":346,"top":733,"width":44,"height":44}},"Desktop":{"shape":"sheet","panel":{"left":360,"top":689,"width":560,"height":111},"cover":{"left":376,"top":733,"width":528,"height":51},"close":{"left":876,"top":689,"width":44,"height":44}} };
const OLD: Record<string, unknown> = {
  "L4 390": { pages: [{"size":[390,844],"content":860,"k":0.6359,"x":71,"y":133.8,"h":536.7},{"size":[1280,800],"content":816,"k":0.2625,"x":27,"y":708.8,"h":210}], ...POPS },
  "L4 1280": { pages: [{"size":[390,844],"content":860,"k":0.6359,"x":229,"y":80,"h":536.7},{"size":[1280,800],"content":816,"k":0.4359,"x":499,"y":92,"h":348.8}], ...POPS },
  "L5 390": { pages: [{"size":[390,1899],"content":1915,"k":0.6359,"x":71,"y":133.8,"h":1207.6},{"size":[1280,2041],"content":2057,"k":0.2625,"x":27,"y":1379.8,"h":535.8}] },
  "L5 1280": { pages: [{"size":[390,1899],"content":1915,"k":0.6359,"x":229,"y":80,"h":1207.6},{"size":[1280,2041],"content":2057,"k":0.4359,"x":499,"y":92,"h":889.7}] },
};
const SCALE = { 390: [.6359, .2625], 1280: [.6359, .4359] };
let me;
afterEach(async () => { await me?.s.close(); me = undefined; }, 60_000);
const say = (what: string, v) => console.log(`T215LONG ${what} ${JSON.stringify(v)}`);
const body = (at) => at.locator("body");

/** Where a page stands in the window: its frame's inside, its scale, the part of it a person sees, and what scrolls round it. */
async function where(p, at) {
  if (!at.owner) { const v = p.viewportSize(); return { k: 1, box: { x: 0, y: 0, w: v.width, h: v.height }, sight: { l: 0, t: 0, r: v.width, b: v.height }, around: [], area: { l: 0, t: 0, r: v.width, b: v.height } }; }
  return at.owner().evaluate(e => {
    const r = e.getBoundingClientRect(), k = r.width / e.offsetWidth, box = { x: r.left + e.clientLeft * k, y: r.top + e.clientTop * k, w: e.clientWidth * k, h: e.clientHeight * k };
    const c = { l: 0, t: 0, r: innerWidth, b: innerHeight }, around = []; let area = null;
    for (let a = e.parentElement; a; a = a.parentElement) {
      const s = getComputedStyle(a), q = a.getBoundingClientRect();
      if (/auto|scroll|hidden|clip/.test(`${s.overflowX} ${s.overflowY}`)) { c.l = Math.max(c.l, q.left); c.t = Math.max(c.t, q.top); c.r = Math.min(c.r, q.right); c.b = Math.min(c.b, q.bottom); }
      if (!area && (/auto|scroll/.test(s.overflowY) && a.scrollHeight > a.clientHeight + 1 || a.matches("dialog, [role=dialog]"))) area = { l: Math.max(0, q.left), t: Math.max(0, q.top), r: Math.min(innerWidth, q.right), b: Math.min(innerHeight, q.bottom) };
      if (/auto|scroll/.test(s.overflowY) && a.scrollHeight > a.clientHeight + 1) around.push({ top: Math.round(a.scrollTop), max: a.scrollHeight - a.clientHeight, left: Math.round(a.scrollLeft) });
      if (a.matches("dialog, [role=dialog]")) break;
    }
    return { k, box, around, area, sight: { l: Math.max(c.l, box.x), t: Math.max(c.t, box.y), r: Math.min(c.r, box.x + box.w), b: Math.min(c.b, box.y + box.h) } };
  });
}
const toWindow = (w, r) => ({ l: w.box.x + r.left * w.k, t: w.box.y + r.top * w.k, r: w.box.x + (r.left + r.width) * w.k, b: w.box.y + (r.top + r.height) * w.k });
const inSight = (w, r) => { const q = toWindow(w, r); return q.l >= w.sight.l - 1 && q.t >= w.sight.t - 1 && q.r <= w.sight.r + 1 && q.b <= w.sight.b + 1; };
/** The page itself: its size and scroll, and the pop-up in it: the whole panel, the cover, its own Close. */
const inside = (at) => body(at).evaluate(b => {
  const d = b.ownerDocument, win = d.defaultView, root = d.scrollingElement, box = e => { const r = e.getBoundingClientRect(); return { left: +r.left.toFixed(1), top: +r.top.toFixed(1), width: +r.width.toFixed(1), height: +r.height.toFixed(1) }; };
  const seen = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim(), all = [...b.querySelectorAll("*")].filter(e => !e.matches("script, style, template") && seen(e));
  const host = all.find(e => /lg-dyn-popup--/.test(String(e.className))) ?? all.find(e => e.matches("dialog, [role=dialog], [aria-modal=true]"));
  const cover = all.find(e => /^Scratch to reveal$/i.test(e.getAttribute("aria-label") ?? "") || /^Scratch to reveal$/i.test(own(e)));
  const shut = host && all.find(e => (host.contains(e) || e.closest("[aria-modal=true]")) && e.matches("button, [role=button]") && /^(×|✕|Close.*)$/.test(e.getAttribute("aria-label") ?? e.textContent.trim()));
  let panel = cover && shut ? cover : null; while (panel && !panel.contains(shut)) panel = panel.parentElement;
  while (panel && panel !== host && panel.parentElement && panel.parentElement !== b) { const r = panel.parentElement.getBoundingClientRect(); if (r.width * r.height > .97 * win.innerWidth * win.innerHeight) break; panel = panel.parentElement; }
  b.querySelectorAll("[data-t215-panel]").forEach(e => e.removeAttribute("data-t215-panel")); panel?.setAttribute("data-t215-panel", "");
  const second = [d.documentElement, b, ...b.querySelectorAll("*")].filter(e => e !== root && (e !== b || win.getComputedStyle(d.documentElement).overflowY !== "visible") && /auto|scroll/.test(win.getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && seen(e)).map(e => `${e.tagName}.${e.className}`.slice(0, 80));
  return { size: [win.innerWidth, win.innerHeight], content: root.scrollHeight, y: Math.round(win.scrollY), x: Math.round(win.scrollX), wide: root.scrollWidth, room: root.clientWidth, second,
    shape: host ? /lg-dyn-popup--([\w-]+)/.exec(String(host.className))?.[1] ?? "?" : "", panel: panel ? box(panel) : null, cover: cover ? box(cover) : null, close: shut ? box(shut) : null };
});
async function still(p, at) { let was = "", now = await inside(at); for (let i = 0; i < 24 && JSON.stringify(now) !== was; i++) { was = JSON.stringify(now); await p.waitForTimeout(250); now = await inside(at); } return now; }
const named = (at, name) => shown(at.getByRole("button", { name, exact: true })).first().evaluate(e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; });
/** One real wheel turn, the pointer over the page ("page") or over the overlay's edge beside it ("edge"). */
async function turn(p, at, by: number, over: string, side = 0) {
  const w = await where(p, at), s = w.sight;
  if (over === "page" && s.b - s.t > 40) await p.mouse.move((s.l + s.r) / 2, (s.t + s.b) / 2);
  else await p.mouse.move(w.area.l + 4, (w.area.t + w.area.b) / 2);
  await p.mouse.wheel(side, by); await p.waitForTimeout(160);
}
/** Wheel until this button stands whole in sight; false = it never came. */
async function seek(p, at, name: string, over: string) {
  let was = "", stuck = 0;
  for (let i = 0; i < 90; i++) {
    const w = await where(p, at), r = await named(at, name), q = toWindow(w, r);
    if (inSight(w, r)) return true;
    const now = JSON.stringify(q); if (now === was) { if (++stuck > 3) return false; await p.waitForTimeout(700); } else stuck = 0; was = now;
    await turn(p, at, q.b > w.sight.b ? 100 : -100, over);
  }
  return false;
}
/** The overlay scrolled to the page as a person does: whole if it fits, else until the button is in sight. */
async function reach(p, at, name = "Gift") {
  if (!at.owner) return seek(p, at, name, "page");
  for (let i = 0; i < 12; i++) {
    const { box, area } = await where(p, at); if (box.h > area.b - area.t - 8) return seek(p, at, name, "edge");
    const by = box.y + box.h > area.b - 4 ? box.y + box.h - area.b + 4 : box.y < area.t ? box.y - area.t : 0;
    if (Math.abs(by) < 1) break;
    await turn(p, at, by, "edge");
  }
  return seek(p, at, name, "page");
}
/** The wheel turned over the page until the page stands at its very end; false = it never got there. */
async function toEnd(p, at) {
  for (let i = 0; i < 40; i++) { const v = await inside(at); if (v.y + v.size[1] >= v.content - 1) return true; await turn(p, at, 100, "page"); }
  return false;
}
/** A real press at the button's place in the window; false = that place is not in sight. */
async function hit(p, at, rect) {
  const w = await where(p, at), q = toWindow(w, rect), x = (q.l + q.r) / 2, y = (q.t + q.b) / 2;
  if (x < w.sight.l || x > w.sight.r || y < w.sight.t || y > w.sight.b) return false;
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.up(); return true;
}
/** Gift pressed (once more if nothing stands there after 2 seconds); what stands then. */
async function gift(p, at) {
  let landed = true;
  for (const time of [1, 2]) {
    landed = await hit(p, at, await named(at, "Gift"));
    for (let i = 0; i < (time === 1 ? 8 : 20); i++) { if ((await inside(at)).cover) return { landed, time, ...await still(p, at) }; await exactWait(p, 250); }
  }
  return { landed, time: 2, ...await still(p, at) };
}
async function shut(p, at) {
  const v = await inside(at); if (!v.close || !await hit(p, at, v.close)) return false;
  for (let i = 0; i < 16 && (await inside(at)).shape; i++) await p.waitForTimeout(250);
  return !(await still(p, at)).shape;
}
/** The frame is as high as the device's screen (a long page), never higher. */
async function height(at, i: number) {
  const v = await inside(at), [w, h] = DEVICE[i], k = (await where(me.p, at)).k, old = SCALE[me.width][i];
  if (Math.abs(k - old) > .002) return [`${NAMES[i]}: the page is scaled ${k}, on 7165791cd ${old}`];
  return Math.abs(v.size[1] - h) <= 1 && Math.abs(v.size[0] - w) <= 1 ? [] : [`${NAMES[i]}: the frame is ${v.size.join(" x ")}, the device ${w} x ${h} (content ${v.content})`];
}
/** The open pop-up: whole in the visible part of the frame, and at the visitor's place. */
async function place(p, at, i: number, seen, what = "") {
  const v = await inside(at), w = await where(p, at), bad = [], say1 = `${NAMES[i]}${what && ` ${what}`}`;
  for (const k of ["panel", "cover", "close"]) {
    if (!v[k]) { bad.push(`${say1}: no ${k} stands after Gift`); continue; }
    if (!inSight(w, v[k])) bad.push(`${say1}: the ${k} is not whole in sight: ${JSON.stringify(toWindow(w, v[k]))} of ${JSON.stringify(w.sight)}`);
    const off = ["left", "top", "width", "height"].filter(d => Math.abs(v[k][d] - seen[k][d]) > 3);
    if (off.length) bad.push(`${say1}: the ${k} stands ${JSON.stringify(v[k])}, on the visitor's page ${JSON.stringify(seen[k])}`);
  }
  return bad;
}
/** The visitor's own page in a window of the device's size, Gift pressed there. */
async function visitor(i: number, shape: string, pic = "") {
  const v = await me.visitor(...DEVICE[i]);
  if (!await reach(v, v)) throw new Error("set-up: Gift never in sight on the visitor's page");
  const got = await gift(v, v), mid = got.panel && got.panel.top + got.panel.height / 2, sheet = got.panel && got.panel.top + got.panel.height > DEVICE[i][1] - 40;
  if (pic) await shot(v, pic); say(`visitor ${NAMES[i]} ${shape}`, got);
  if (!got.panel || !got.cover || !got.close || (shape === "sheet" ? got.shape !== "sheet" || !sheet : got.shape === "sheet" || Math.abs(mid - DEVICE[i][1] / 2) > 40)) throw new Error(`set-up: the visitor's page shows no ${shape}: ${JSON.stringify(got)}`);
  await v.close(); return got;
}
/** The wheel turned over a page until nothing moves any more (or the page has left the sight): what came into sight on the way. */
async function walk(p, at, dir: number) {
  const seen = new Set(), out = { lines: 0, missing: [], end: false, start: false, scrolled: 0, movedOn: false, left: false, y: 0 };
  let was = "", stuck = 0;
  for (let n = 0; n < 160; n++) {
    const w = await where(p, at), v = await inside(at);
    const rows = await body(at).evaluate(b => [...b.querySelectorAll("*")].filter(e => !e.children.length && /^(Welcome|Line \d+)$/.test(e.textContent.trim()) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).map(e => { const g = e.ownerDocument.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return { word: e.textContent.trim(), left: r.left, top: r.top, width: r.width, height: r.height }; }));
    rows.filter(r => inSight(w, r)).forEach(r => seen.add(r.word));
    const foot = w.box.y + (v.content - v.y) * w.k, atEnd = v.y + v.size[1] >= v.content - 1;
    if (atEnd && foot <= w.sight.b + 1 && foot > w.sight.t) out.end = true;
    if (v.y <= 0 && w.box.y >= w.sight.t - 1 && w.box.y < w.sight.b) out.start = true;
    if (dir > 0 ? atEnd : v.y <= 0) { if (out.at === undefined) { out.at = w.around.map(a => a.top); out.left = w.around.some(a => dir > 0 ? a.top < a.max - 1 : a.top > 1); } else if (JSON.stringify(out.at) !== JSON.stringify(w.around.map(a => a.top))) out.movedOn = true; }
    out.scrolled = Math.max(out.scrolled, v.y); out.y = v.y;
    if (w.sight.b - w.sight.t < 60 && n) break;
    const now = JSON.stringify([v.y, w.around]); if (now === was) { if (++stuck > 2) break; await p.waitForTimeout(700); } else stuck = 0; was = now;
    await turn(p, at, dir * 100, "page");
  }
  out.missing = LINES.filter(l => !seen.has(l)); out.lines = 45 - out.missing.length; out.welcome = seen.has("Welcome");
  return out;
}
const walked = (v, i: number, down: boolean) => {
  const bad = [], what = `${NAMES[i]}, wheel ${down ? "down" : "up again"}`;
  if (v.missing.length) bad.push(`${what}: ${v.missing.length} lines never came into sight: ${v.missing.join(", ")}`);
  if (down && !v.end) bad.push(`${what}: the end of the page never came into sight`);
  if (down && v.scrolled < 100) bad.push(`${what}: the page does not scroll inside its frame (${v.scrolled} px)`);
  if (!down && (v.y || !v.start || !v.welcome)) bad.push(`${what}: the page's top did not come back (${JSON.stringify(v)})`);
  if (v.left && !v.movedOn) bad.push(`${what}: at the page's ${down ? "end" : "top"} the wheel does not move the overlay on`);
  return bad;
};
/** The numbers L4 and L5 compare with 7165791cd, both pages as the overlay opens. */
const numbers = async (p) => Promise.all([0, 1].map(async i => { const at = pageIn(p, i), v = await still(p, at), w = await where(p, at); return { size: v.size, content: v.content, k: +w.k.toFixed(4), x: +w.box.x.toFixed(1), y: +w.box.y.toFixed(1), h: +w.box.h.toFixed(1) }; }));
const apart = (now, old, path = "") => typeof old === "number" ? (Math.abs(now - old) > (path.endsWith(".k") ? .002 : 1) ? [`${path}: ${now}, on 7165791cd ${old}`] : []) : old && typeof old === "object" ? Object.keys(old).flatMap(k => apart(now?.[k], old[k], `${path}.${k}`)) : now === old ? [] : [`${path}: ${now}, on 7165791cd ${old}`];
const same = (bad, row: string, width: number, now) => { say(`NUMBERS ${row} ${width}`, now); const old = OLD[`${row} ${width}`]; if (old) bad.push(...apart(now, old, row)); else say(`${row} ${width}`, "nothing to compare with yet"); };

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it("L1 Gift above the lines: the whole pop-up in sight, at the visitor's place", async () => {
    me = await stage(width, "above"); await me.load(); await me.make(); const { p } = me, bad = [];
    for (const shape of ["sheet", "card"]) {
      await me.shape(shape); const seen = [];
      for (const i of [0, 1]) seen[i] = await visitor(i, shape, `row-L1-visitor-${shape}-${NAMES[i]}-${width}`);
      for (const i of [0, 1]) {
        await me.preview(); const at = pageIn(p, i), what = shape === "card" ? "Centre card" : "sheet";
        if (!await reach(p, at)) bad.push(`${NAMES[i]} ${what}: Gift never came into sight`);
        bad.push(...await height(at, i)); const v = await gift(p, at); say(`L1 ${width} ${NAMES[i]} ${shape}`, { ...v, where: await where(p, at) });
        await shot(p, i === 0 ? `long-${shape}-${width}` : shape === "sheet" ? `long-desktop-${width}` : `row-L1-desktop-card-${width}`);
        if (v.shape !== seen[i].shape) bad.push(`${NAMES[i]} ${what}: shape ${v.shape}`);
        bad.push(...await place(p, at, i, seen[i], what));
        if ((await look(pageIn(p, 1 - i))).pops) bad.push(`${NAMES[i]} ${what}: a pop-up stands in the other page too`);
        if (v.close && !await shut(p, at)) bad.push(`${NAMES[i]} ${what}: its own Close could not be pressed in sight, or did not close it`);
        await me.close();
      }
    }
    verdict(bad);
  }, T);

  it("L2 Gift is the last part: wheel to it, press, Close, press again", async () => {
    me = await stage(width, "last"); await me.load(); await me.make(); const { p } = me, bad = [], seen = [];
    for (const i of [0, 1]) seen[i] = await visitor(i, "sheet");
    for (const i of [0, 1]) {
      await me.preview(); const at = pageIn(p, i);
      if (!await reach(p, at)) bad.push(`${NAMES[i]}: Gift never came into sight`);
      bad.push(...await height(at, i));
      let before = { page: (await still(p, at)).y, overlay: (await where(p, at)).around.map(a => a.top) }; say(`L2 ${width} ${NAMES[i]} before`, before);
      for (const time of ["first", "again", "at the page's end"]) {
        if (time.startsWith("at")) {
          if (!await toEnd(p, at)) bad.push(`${NAMES[i]}: the wheel never reached the page's end`);
          await p.waitForTimeout(300); before = { page: (await still(p, at)).y, overlay: (await where(p, at)).around.map(a => a.top) };
        }
        const v = await gift(p, at); say(`L2 ${width} ${NAMES[i]} ${time}`, { ...v, sight: (await where(p, at)).sight }); if (time !== "again") await shot(p, `row-L2-${time === "first" ? "" : "end-"}${NAMES[i]}-${width}`);
        bad.push(...await place(p, at, i, seen[i], time));
        if (!v.close) break;
        if (!await shut(p, at)) { bad.push(`${NAMES[i]} ${time}: its own Close could not be pressed in sight, or did not close it`); break; }
        const w = await where(p, at), after = { page: (await still(p, at)).y, overlay: w.around.map(a => a.top) };
        if ([after.page - before.page, ...after.overlay.map((n, k) => n - before.overlay[k])].some(n => Math.abs(n) > 1)) bad.push(`${NAMES[i]} ${time}: after Close the page stands ${JSON.stringify(after)}, before ${JSON.stringify(before)}`);
        if (!inSight(w, await named(at, "Gift"))) bad.push(`${NAMES[i]} ${time}: after Close Gift is out of sight`);
      }
      await me.close();
    }
    verdict(bad);
  }, T);

  it("L3 the wheel over the page brings every line into sight, then moves the overlay on", async () => {
    me = await stage(width, "above"); await me.load(); await me.make(); await me.preview(); const { p } = me, bad = [];
    for (const i of [0, 1]) {
      const at = pageIn(p, i); await reach(p, at); bad.push(...await height(at, i));
      const down = await walk(p, at, 1); say(`L3 ${width} ${NAMES[i]} down`, down); bad.push(...walked(down, i, true)); await shot(p, `row-L3-${NAMES[i]}-${width}`);
      const up = await walk(p, at, -1); say(`L3 ${width} ${NAMES[i]} up`, up); bad.push(...walked(up, i, false));
      await reach(p, at); const w0 = await where(p, at); await turn(p, at, 0, "page", 150); await p.waitForTimeout(300);
      const v = await inside(at), w = await where(p, at); say(`L3 ${width} ${NAMES[i]} bars`, { room: v.room, size: v.size, wide: v.wide, second: v.second, around: w.around });
      if (v.x || v.wide > v.room + 1 || w.around.some((a, k) => a.left !== w0.around[k]?.left)) bad.push(`${NAMES[i]}: it scrolls sideways: ${JSON.stringify([v.x, v.wide, v.room, w.around])}`);
      if (v.second.length || w.around.length > 1) bad.push(`${NAMES[i]}: a second thing scrolls: ${JSON.stringify([v.second, w.around])}`);
    }
    verdict(bad);
  }, T);

  it("L4 the short Welcome stands as before", async () => {
    me = await stage(width); await me.load(); await me.make(); await me.preview(); const { p } = me, bad = [], now: Record<string, unknown> = { pages: await numbers(p) }; await shot(p, `row-L4-${width}`);
    for (const i of [0, 1]) {
      const at = pageIn(p, i); if (!await reach(p, at)) bad.push(`${NAMES[i]}: Gift never came into sight`); const v = await gift(p, at);
      if (!v.panel) bad.push(`${NAMES[i]}: no pop-up after Gift`);
      now[NAMES[i]] = { shape: v.shape, panel: v.panel, cover: v.cover, close: v.close }; if (v.panel && !await shut(p, at)) bad.push(`${NAMES[i]}: Close does not close it`);
    }
    same(bad, "L4", width, now); verdict(bad);
  }, T);

  it("L5 a long Welcome without a pop-up button: whole length, no press, Tab passes by", async () => {
    me = await stage(width, "plain"); await me.load(); await me.preview(); const { p } = me, bad = [], pages = await numbers(p); await shot(p, `row-L5-${width}`);
    same(bad, "L5", width, { pages });
    const focus = () => p.evaluate(() => { const e = document.activeElement; return `${e?.tagName} ${(e?.getAttribute("aria-label") ?? e?.textContent ?? "").trim().slice(0, 20)}`; }), way = [];
    for (let n = 0; n < 14; n++) { await p.keyboard.press("Tab"); way.push(await focus()); }
    say(`L5 ${width} Tab`, way); if (way.some(x => /^IFRAME/.test(x))) bad.push(`Tab stops in a page: ${JSON.stringify(way)}`);
    for (const i of [0, 1]) {
      const at = pageIn(p, i); if (pages[i].content < 1300 || await at.getByText("Line 45", { exact: true }).evaluate(e => e.getBoundingClientRect().bottom) > pages[i].size[1]) bad.push(`${NAMES[i]}: not the whole length: ${JSON.stringify(pages[i])}`);
      if (!await seek(p, at, "Continue", "edge")) { bad.push(`${NAMES[i]}: Continue never came into sight`); continue; }
      await body(at).evaluate(b => { const w = b.ownerDocument.defaultView; w.__came = 0; w.addEventListener("pointerdown", () => { w.__came++; }, true); });
      await hit(p, at, await named(at, "Continue")); await p.waitForTimeout(1200);
      const came = await body(at).evaluate(b => b.ownerDocument.defaultView.__came), v = await look(at);
      if (came || /^IFRAME/.test(await focus()) || v.pops || !v.words.includes("Line 45") || v.words.includes("Next")) bad.push(`${NAMES[i]}: a press goes into the page: ${JSON.stringify([came, await focus(), v.pops])}`);
    }
    verdict(bad);
  }, T);

  it("L6 the frame keeps the device's height through every control", async () => {
    me = await stage(width, "above"); await me.load(); await me.make(); await me.preview(); const { p } = me, bad = [];
    const list = shown(overlay(p).locator("select")).first(), press = (name) => shown(overlay(p).getByRole("button", { name })).first().click();
    const check = async (what: string, want: number[]) => {
      await p.waitForTimeout(1500); const frames = shown(overlay(p).locator("iframe")), got = [];
      for (let n = 0; n < await frames.count(); n++) { const at = frames.nth(n).contentFrame(); await shown(at.getByText("Welcome", { exact: true })).first().waitFor(); got.push((await still(p, at)).size); }
      say(`L6 ${width} ${what}`, got);
      if (got.length !== want.length || got.some((g, n) => Math.abs(g[0] - DEVICE[want[n]][0]) > 1 || Math.abs(g[1] - DEVICE[want[n]][1]) > 1)) bad.push(`${what}: the frames are ${got.map(g => g.join(" x ")).join(" and ")}, not ${want.map(n => DEVICE[n].join(" x ")).join(" and ")}`);
    };
    await check("opened", [0, 1]);
    await press(/Replay/); await check("Replay", [0, 1]);
    const was = await list.inputValue(), others = (await list.locator("option").evaluateAll(l => l.filter(o => !o.disabled).map(o => o.value))).filter(v => v !== was);
    if (!others.length) throw new Error("set-up: only one theme in the list");
    await list.selectOption(others[0]); await check("another theme", [0, 1]); if (await list.inputValue() !== others[0]) bad.push("the other theme did not stay chosen");
    await press(/^Phone$/); await check("Phone only", [0]);
    await press(/^Desktop$/); await check("Desktop only", [1]);
    await press(/^Both$/); await check("Both", [0, 1]);
    verdict(bad);
  }, T);

  it("Planted faults: each turns its check red", async () => {
    const i = width === 390 ? 0 : 1, bad = [], lines = [];
    me = await stage(width, "above"); await me.load(); await me.make(); const { p } = me, seen = await visitor(i, "sheet");
    await me.preview(); const at = pageIn(p, i); await reach(p, at);
    const fault = async (what: string, check, plant, heal) => {
      const clean = await check(); if (clean.length) return void bad.push(`${what}: not judged, red before the fault: ${clean[0]}`);
      await plant(); await p.waitForTimeout(400); const red = await check(); await heal(); await p.waitForTimeout(400);
      if (!red.length) return void bad.push(`${what}: UNNOTICED`);
      lines.push(`Phone and computer | ${what} | red: ${red[0]}`);
    };
    await fault("the frame made as high as its content", () => height(at, i), async () => { const h = (await inside(at)).content; await at.owner().evaluate((e, h) => { e.dataset.was = e.style.cssText; e.style.setProperty("height", `${h}px`, "important"); e.style.setProperty("max-height", "none", "important"); }, h); }, () => at.owner().evaluate(e => { e.style.cssText = e.dataset.was; }));
    await reach(p, at); await gift(p, at);
    await fault("the pop-up moved below the frame's visible part", () => place(p, at, i, seen), () => body(at).evaluate(b => { const e = b.querySelector("[data-t215-panel]"); e.style.setProperty("translate", `0 ${b.ownerDocument.defaultView.innerHeight}px`, "important"); }), () => body(at).evaluate(b => b.querySelectorAll("*").forEach(e => e.style?.removeProperty("translate"))));
    if (!await shut(p, at)) bad.push("Close does not close it after the second fault");
    await fault("the page's own scrolling switched off", async () => { await reach(p, at); return walked(await walk(p, at, 1), i, true); }, async () => { await walk(p, at, -1); await body(at).evaluate(b => { for (const e of [b, b.ownerDocument.documentElement]) e.style.setProperty("overflow", "hidden", "important"); }); }, () => body(at).evaluate(b => { for (const e of [b, b.ownerDocument.documentElement]) e.style.removeProperty("overflow"); }));
    lines.forEach(l => console.log(`T215LONG BROKEN ${l}`));
    if (process.env.DESIGN_PICS && lines.length) appendFileSync(`${process.env.DESIGN_PICS}/BROKEN.md`, lines.map(l => `${l}\n`).join(""));
    verdict(bad);
  }, T);
});
