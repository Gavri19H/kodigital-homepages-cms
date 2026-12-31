#!/usr/bin/env node
// Why does the list of a colour row not count as open on Linux, when another row's list does? No verdict: it prints what the page sees.
// node api/scripts/looks-checks/probe-list.cjs <version folder> [--width=390]   Under two minutes. Nothing is saved after the first value.
// Each list is opened on a new page in several manners; the first is check 5's own. One line per manner, then the events in order.
const W = require("./shown-saved-page.cjs"), C = require("./unfinished-step.cjs");
const ROWS = ["part-button/action/on-tap", "part-button/style/disabled-fill"], END = Date.now() + 115e3;

/** Runs in the page: writes down every event at the list, and per frame what changed. */
function watch() {
  const list = document.querySelector("[data-step-checked]"), row = document.querySelector("[data-step-row]"), t0 = performance.now(), log = [];
  const name = e => !e ? "nothing" : e === list ? "THE LIST" : e === document ? "document" : e === window ? "window" : e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.getAttribute("aria-label") ? ` "${e.getAttribute("aria-label")}"` : "");
  const say = words => log.push(`${Math.round(performance.now() - t0)} ms ${words}`);
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "pointercancel", "focus", "blur", "keydown", "input", "change", "resize", "scroll"])
    window.addEventListener(type, e => say(`${type} on ${name(e.target)}${e.clientX !== undefined ? ` at ${Math.round(e.clientX)},${Math.round(e.clientY)}` : ""}${e.key ? ` key ${e.key}` : ""}${e.defaultPrevented ? " (prevented)" : ""}`), true);
  window.addEventListener("mousedown", e => { if (e.defaultPrevented) say("the press was prevented by the page"); });
  // Who moves the page: each call that scrolls, with the page's own lines that made it.
  const from = () => (Error().stack ?? "").split("\n").slice(3, 7).map(l => l.trim().replace(/^at /, "").replace(/https?:\/\/[^/]+/, "")).join(" < ");
  for (const [on, k] of [[Element.prototype, "scrollIntoView"], [Element.prototype, "scrollTo"], [Element.prototype, "scrollBy"], [window, "scrollTo"], [window, "scrollBy"]]) {
    const real = on[k]; on[k] = function (...a) { say(`${k} of ${name(this)} ${this.className ?? ""} ${JSON.stringify(a)} by ${from()}`); return real.apply(this, a); };
  }
  let drawn = 0, changed = new Set();
  new MutationObserver(all => { for (const m of all) { drawn++; if (list.contains(m.target)) changed.add(`the list's ${m.type === "attributes" ? m.attributeName : "options"}`); else if (m.type === "attributes") changed.add(`${name(m.target)} ${m.attributeName}`); else changed.add(`${name(m.target)} content`); } })
    .observe(row, { subtree: true, childList: true, characterData: true, attributes: true });
  let was = "", frame = 0; window.probe = { log, frames: () => frame, everOpen: false };
  const look = () => {
    frame++; if (drawn) { say(`${drawn} redraws in the row: ${[...changed].slice(0, 6).join(", ")}`); drawn = 0; changed.clear(); }
    const r = list.getBoundingClientRect(), open = list.matches(":open"); probe.everOpen ||= open;
    const now = `:open ${open ? "YES" : "no"}, cursor in ${name(document.activeElement)}, value "${list.value}", in the page ${list.isConnected ? "yes" : "NO"}, place ${[r.left, r.top, r.width, r.height].map(Math.round).join(" ")}`;
    if (now !== was) say(`frame ${frame}: ${was = now}`);
    requestAnimationFrame(look);
  };
  look(); const s = getComputedStyle(list), r = list.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return `options ${list.options.length}, look ${s.appearance}, colour ${s.color}, font ${s.fontSize}, disabled ${list.disabled}, on top at its middle: ${name(at)}; window ${innerWidth}x${innerHeight}, screen ${screen.width}x${screen.height} (free ${screen.availWidth}x${screen.availHeight}), window stands at ${screenX},${screenY}, zoom ${visualViewport.scale}, dots ${devicePixelRatio}`;
}
const frames = (p, n) => p.evaluate(n => new Promise(go => { const next = () => n-- > 0 ? requestAnimationFrame(next) : go(); next(); }), n);
const isOpen = p => p.evaluate(() => document.querySelector("[data-step-checked]").matches(":open"));

const rename = p => p.locator("#lg-section-name").fill("Probed " + Date.now());
const middle = async it => { const b = await it.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const seen = (p, it) => it.evaluate(e => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
const MANNERS = [
  ["A as check 5: another change, then a click", async (p, it) => { await rename(p); return () => it.click(); }],
  ["B pressed, held for 30 frames, then let go", async (p, it) => async say => {
    await p.mouse.move(...await middle(it)); await p.mouse.down(); await frames(p, 30); say(`while held: open ${await isOpen(p)}`); await p.mouse.up(); }],
  ["C by keyboard: the cursor in it, then Space", async (p, it) => async () => { await it.focus(); await p.keyboard.press("Space"); }],
  ["D a window 2000 high, where nothing can go out of sight, then a click", async (p, it) => { await p.setViewportSize({ width: p.viewportSize().width, height: 2000 }); await frames(p, 6); return () => it.click(); }],
  ["E the cursor in it first, then back in sight, then a click", async (p, it) => async say => {
    await it.focus(); await frames(p, 10); say(`with the cursor in it: in sight ${await seen(p, it)}`); await it.scrollIntoViewIfNeeded(); await it.click(); await frames(p, 10); say(`after the click: in sight ${await seen(p, it)}`); }],
];

async function main() {
  const args = W.readArgs(), kit = await W.load(args.api); let walk;
  try {
    walk = await W.openWalk(kit, args.widths.length === 1 ? args.widths[0] : 390); const { p } = walk;
    p.setDefaultTimeout(C.LIMIT);
    console.log(`PROBE | ${process.platform} | Chromium ${p.context().browser().version()} | width ${walk.width}`);
    for (const id of ROWS) {
      const row = W.listRows(kit, { only: id }).find(r => r.control.id === id), h = await W.openRow(walk, row); if (h.why) throw Error(`${id}: ${h.why}`);
      const steps = await C.stepsOf(h), step = steps.find(s => s.kind === "menu"); if (!step) throw Error(id + " has no list");
      if (await C.fill(h, steps)) { await rename(p); await kit.shared.saveSection(p); }
      for (const [manner, ready] of id === ROWS[0] ? MANNERS.slice(0, 2) : MANNERS) {
        const size = p.viewportSize();
        if (Date.now() > END) { console.log(`NOT TRIED | ${id} | ${manner} | the two minutes are over`); continue; }
        const notes = [];
        try {
          await W.reopen(h); const it = await C.find(h, step); await it.scrollIntoViewIfNeeded();
          const go = await ready(p, it); await frames(p, 2); const facts = await p.evaluate(watch);
          await go(w => notes.push(w)); await frames(p, 45);
          const got = await p.evaluate(() => ({ log: probe.log, ever: probe.everOpen })), open = await isOpen(p);
          console.log(`${open ? "OPEN" : got.ever ? "OPENED AND CLOSED" : "NEVER OPEN"} | ${id} | ${manner}${notes.map(n => " | " + n).join("")}\n    ${facts}`);
          for (const l of got.log) console.log("    " + l);
        } catch (e) { console.log(`STOPPED | ${id} | ${manner} | ${String(e.message).replace(/\s+/g, " ").slice(0, 260)}`); }
        await p.setViewportSize(size);
      }
    }
  } finally { await walk?.close(); await kit.stop(); }
}
main().then(() => process.exit(0), e => { console.error("STOPPED | " + String(e.message).slice(0, 300)); process.exit(2); });
