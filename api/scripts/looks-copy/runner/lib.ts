// Port of the mission measuring tool helpers (lib2): full per-element look inventory, animation log,
// motion sampler, screen key. These run inside the page. They are kept as exact source strings (not TS
// functions) because tsx compiles with keepNames, which would insert a helper the page does not have.
// Never writes anything to the site.
// Rig-sync verbatim check (run from api/ after any rig change; MISSION = the mission folder): every in-page string here, in walker.ts and in guard.ts
// (minus the stub's first two lines, which take the block pattern from the hosts file) must be a verbatim piece of the current rig files:
// RIG=$MISSION/tools/measure node -e 'const fs=require("fs"),rig=["lib2","walker2","guard2","common"].map(f=>fs.readFileSync(process.env.RIG+"/"+f+".cjs","utf8")).join("\n");let ok=0;const bad=[];for(const f of fs.readdirSync("scripts/looks-copy/runner").filter(x=>/^(lib|guard|w[a-z]+)\.ts$/.test(x)).map(x=>x.slice(0,-3)))for(const[,b]of fs.readFileSync("scripts/looks-copy/runner/"+f+".ts","utf8").matchAll(/String\.raw`([^`]*)`/g)){const ls=f==="guard"?b.split("\n").slice(2).map(x=>x.trim()):[b];if(ls.every(l=>rig.includes(l)))ok++;else bad.push(f+": "+b.slice(0,50))}console.log("verbatim",ok,"not verbatim",bad.length,bad);process.exit(bad.length?1:0)'

/** Calls an in-page function source with one JSON argument (or none) as a page.evaluate expression. */
export const call = (src: string, arg?: unknown): string => "(" + src + ")(" + (arg === undefined ? "" : JSON.stringify(arg)) + ")";

// Init script: logs every Web Animation / CSS animation / CSS transition the moment it appears, with timing;
// motion sampler of visible leaf-ish elements while window.__samp is on; call it with the sampler spacing in ms (MOTION_MS, default 100).
export const ANIM_HOOK: string = String.raw`(motionMs) => {  // motionMs: sampler spacing (MOTION_MS env in walker2; default 100 = 12-17 captures)
  if (window.__planHook) return; window.__planHook = 1;
  window.__anims = []; const seen = new WeakMap();
  const lab = e => { if (!e || !e.tagName) return '?'; const t = (e.getAttribute && (e.getAttribute('aria-label') || e.getAttribute('alt'))) || (e.childElementCount === 0 ? (e.textContent || '').trim() : ''); const c = typeof e.className === 'string' ? e.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : ''; return e.tagName.toLowerCase() + (c ? '.' + c : '') + (t ? ' "' + t.slice(0, 30) + '"' : ''); };
  const poll = () => {
    try {
      for (const a of document.getAnimations()) {
        if (seen.has(a)) continue; seen.set(a, 1);
        const ef = a.effect; let kf = []; try { kf = ef && ef.getKeyframes ? ef.getKeyframes() : []; } catch (e) {}
        const tm = ef && ef.getTiming ? ef.getTiming() : {};
        const props = [...new Set(kf.flatMap(k => Object.keys(k).filter(x => !['offset', 'easing', 'composite', 'computedOffset'].includes(x))))];
        const fl = props.map(p => p + ':' + String(kf[0] && kf[0][p] !== undefined ? kf[0][p] : '').slice(0, 40) + '→' + String(kf[kf.length - 1] && kf[kf.length - 1][p] !== undefined ? kf[kf.length - 1][p] : '').slice(0, 40));
        window.__anims.push({ at: Math.round(performance.timeOrigin + performance.now()), kind: a.constructor.name, name: a.animationName || a.transitionProperty || a.id || '', target: lab(ef && ef.target), dur: tm.duration, delay: tm.delay, easing: tm.easing, iter: tm.iterations, fill: tm.fill, kfEasing: kf.map(k => k.easing).filter(x => x && x !== 'linear').slice(0, 2), props: fl.slice(0, 6) });
        if (window.__anims.length > 4000) window.__anims.splice(0, 1000);
      }
    } catch (e) {}
  };
  setInterval(poll, 40);
  // motion sampler: effective opacity / position / transform of visible leaf-ish elements, every motionMs while __samp is on.
  // < 100 ms → requestAnimationFrame sampling (one sample per frame at most every motionMs), ring sized for ≥ 3.5 s.
  const MS = +motionMs || 100, RING = Math.max(80, Math.ceil(3500 / MS));
  window.__samp = false; window.__sm = [];
  const eop = e => { let o = 1; for (let x = e; x && x.nodeType === 1; x = x.parentElement) o *= parseFloat(getComputedStyle(x).opacity); return Math.round(o * 100) / 100; };
  const sample = () => {
    if (!window.__samp) return;
    const t = Math.round(performance.timeOrigin + performance.now()); const rec = {};
    let n = 0;
    for (const e of document.querySelectorAll('body *')) {
      if (n > 260) break;
      if (!(e.childElementCount === 0 || /^(IMG|svg|CANVAS|BUTTON|VIDEO|INPUT)$/i.test(e.tagName))) continue;
      const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0 && r.top < innerHeight + 50 && r.bottom > -50)) continue;
      n++; let k = lab(e), j = 1; while (rec[k] !== undefined) k = lab(e) + '#' + (++j);
      const cs = getComputedStyle(e);
      rec[k] = [eop(e), Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), cs.transform === 'none' ? '' : cs.transform.slice(0, 60), cs.color, cs.backgroundColor];
    }
    window.__sm.push([t, rec]); if (window.__sm.length > RING) window.__sm.shift();
  };
  if (MS >= 100) setInterval(sample, MS);
  else { let last = 0; const f = now => { if (now - last >= MS - 1) { last = now; sample(); } requestAnimationFrame(f); }; requestAnimationFrame(f); }
}`;

// Full look inventory of what is visible now (viewport + full page), one row per styled or text-bearing element.
export const INVENTORY: string = String.raw`() => {
  const hex = c => { const m = (c || '').match(/rgba?\(([^)]+)\)/); if (!m) return c; const p = m[1].split(',').map(s => parseFloat(s)); if (p.length > 3 && p[3] === 0) return 'none'; const h = '#' + p.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase(); return p.length > 3 && p[3] < 1 ? h + '@' + (Math.round(p[3] * 100) / 100) : h; };
  const eop = e => { let o = 1; for (let x = e; x && x.nodeType === 1; x = x.parentElement) o *= parseFloat(getComputedStyle(x).opacity); return Math.round(o * 100) / 100; };
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
  const rows = [];
  // Reserve space for the stored identity and its hydration type before truncating hints.
  const hints = (el, ancestor) => {
    const identity = a => /^(data-lg-part|data-lg-section-id)$/.test(a.name);
    const attrs = [...el.attributes].filter(a => identity(a) || a.value.length < (ancestor ? 50 : 60) &&
      (ancestor ? /^data-(component-type|part|block|kind|type|lg|role|id|screen|section|answer-type|question-key)/ : /^data-/).test(a.name));
    const limit = ancestor ? 2 : 6;
    if (attrs.length > limit && attrs.some(identity)) {
      const priority = a => identity(a) ? 2 : /^(data-component-type|data-lg-dyn)$/.test(a.name) ? 1 : 0;
      attrs.sort((a, b) => priority(b) - priority(a));
    }
    return attrs.slice(0, limit).map(a => a.name + '=' + a.value).join(ancestor ? ',' : ' ');
  };
  const all = [...document.querySelectorAll('body *')];
  for (const e of all) {
    if (rows.length > 1300) break;
    const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) continue;
    const op = eop(e); if (op < 0.02) continue;
    const tag = e.tagName.toLowerCase();
    const t = own(e);
    const media = /^(img|svg|canvas|video|picture|input|button|select|textarea|iframe)$/.test(tag);
    const bg = hex(cs.backgroundColor), bgi = cs.backgroundImage !== 'none' ? cs.backgroundImage.replace(/url\("?([^")]*)"?\)/g, (m, u) => 'url(' + u.split('/').pop().slice(0, 40) + ')').slice(0, 120) : '';
    const bw = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map(parseFloat);
    const hasB = bw.some(x => x > 0) && cs.borderTopStyle !== 'none';
    const styled = bg !== 'none' || bgi || hasB || cs.boxShadow !== 'none' || parseFloat(cs.borderTopLeftRadius) > 0 || /fixed|sticky/.test(cs.position) || cs.animationName !== 'none';
    const hasPs = ['::before', '::after'].some(ps => { const c = getComputedStyle(e, ps).content; return c && c !== 'none' && c !== 'normal'; });
    if (!t && !media && !styled && !hasPs) continue;
    const row = {
      tag, role: e.getAttribute('role') || '', cls: typeof e.className === 'string' ? e.className.split(/\s+/).filter(Boolean).slice(0, 3).join('.') : '',
      t: t.slice(0, 80), box: [r.x, r.y + scrollY, r.width, r.height].map(v => Math.round(v)), op,
    };
    if (t || /^(button|input|select|textarea)$/.test(tag)) Object.assign(row, { ff: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), fs: cs.fontSize, fw: cs.fontWeight, sm: cs.webkitFontSmoothing, lh: cs.lineHeight, ls: cs.letterSpacing, tt: cs.textTransform === 'none' ? '' : cs.textTransform, al: cs.textAlign, c: hex(cs.color), fst: cs.fontStyle === 'normal' ? '' : cs.fontStyle, td: cs.textDecorationLine === 'none' ? '' : cs.textDecorationLine });
    if (bg !== 'none') row.bg = bg; if (bgi) row.bgi = bgi;
    if (t) { /* words box tb: the element's own text nodes only (a read: Range rects, no layout change), so words pair with words (G2) */
      const rg = document.createRange(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const n of e.childNodes) { if (n.nodeType !== 3 || !n.textContent.trim()) continue; rg.selectNodeContents(n); for (const q of rg.getClientRects()) if (q.width > 0 && q.height > 0) { x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom); } }
      if (x1 > x0) row.tb = [x0, y0 + scrollY, x1 - x0, y1 - y0].map(v => Math.round(v)); }
    if (hasB) row.b = bw.join('/') + ' ' + cs.borderTopStyle + ' ' + hex(cs.borderTopColor) + (cs.borderTopColor !== cs.borderBottomColor ? '|' + hex(cs.borderBottomColor) : '');
    const rad = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius]; if (rad.some(x => parseFloat(x) > 0)) row.br = [...new Set(rad)].join('/');
    if (cs.boxShadow !== 'none') row.sh = cs.boxShadow.replace(/rgba?\([^)]+\)/g, m => hex(m)); /* every layer (G2 pre-step; was cut at 90 chars) */
    const pad = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat); if (pad.some(x => x)) row.pad = pad.join('/');
    if (/flex|grid/.test(cs.display)) { row.disp = cs.display + (cs.flexDirection !== 'row' ? ' ' + cs.flexDirection : '') + (cs.gap !== 'normal' ? ' gap ' + cs.gap : '') + (cs.justifyContent !== 'normal' ? ' j:' + cs.justifyContent : '') + (cs.alignItems !== 'normal' ? ' a:' + cs.alignItems : ''); if (cs.display.includes('grid')) row.cols = cs.gridTemplateColumns.slice(0, 60); }
    if (/fixed|sticky/.test(cs.position)) row.pos = cs.position + ' z' + cs.zIndex;
    if (cs.transform !== 'none') row.tf = cs.transform.slice(0, 60);
    if (cs.filter !== 'none') row.fl = cs.filter.slice(0, 60); if (cs.backdropFilter && cs.backdropFilter !== 'none') row.bdf = cs.backdropFilter;
    if (cs.animationName !== 'none') row.anim = cs.animationName + ' ' + cs.animationDuration + ' ' + cs.animationTimingFunction + ' d' + cs.animationDelay + ' x' + cs.animationIterationCount;
    if (cs.transitionDuration !== '0s') row.tr = cs.transitionProperty.slice(0, 50) + ' ' + cs.transitionDuration + ' ' + cs.transitionTimingFunction.slice(0, 40) + ' d' + cs.transitionDelay;
    if (tag === 'img') { row.src = (e.currentSrc || e.src || '').split('?')[0].split('/').pop().slice(0, 50); row.fit = cs.objectFit; row.nat = [e.naturalWidth, e.naturalHeight]; }
    if (tag === 'svg') { row.svg = e.querySelectorAll('path,circle,rect,line,polyline,polygon').length; }
    if (tag === 'input' || tag === 'textarea' || tag === 'select') { row.type = e.type; row.ph = (e.placeholder || '').slice(0, 40); row.val = (e.value || '').slice(0, 30); }
    if (e.disabled || e.getAttribute('aria-disabled') === 'true') row.dis = 1;
    if (e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-pressed') === 'true' || e.checked) row.sel = 1;
    if (cs.cursor === 'pointer') row.ptr = 1;
    if (t && styled) row.self = 1; // v2: the text's own element carries its box (R5 self-box)
    // Keep hints for eight ancestors, then only part roots and their section.
    { const lc = typeof e.className === 'string' ? e.className.split(/\s+/).filter(x => /^(lg|l2|l4)[-_]/.test(x)) : []; if (lc.length) row.lc = lc.slice(0, 8).join(' ');
      const da = hints(e, false); if (da) row.da = da;
      const anc = [];
      for (let x = e.parentElement, k = 0; x && x !== document.body; x = x.parentElement, k++) {
        if (k >= 8 && x.getAttribute('data-lg-part') == null && x.getAttribute('data-lg-section-id') == null) continue;
        const c2 = typeof x.className === 'string' ? x.className.split(/\s+/).filter(y => /^(lg|l2|l4)[-_]/.test(y)).slice(0, 3).join('.') : '';
        const d2 = hints(x, true);
        if (c2 || d2) anc.push(c2 + (d2 ? '[' + d2 + ']' : ''));
      }
      if (anc.length) row.anc = anc.join(' < '); }
    rows.push(row);
    // v2: ::before / ::after (ticks, radio dots, bullets, overlays)
    for (const ps of ['::before', '::after']) { const q = getComputedStyle(e, ps); const ct = q.content; if (!ct || ct === 'none' || ct === 'normal') continue; if (q.display === 'none' || q.visibility === 'hidden') continue;
      const pbg = hex(q.backgroundColor), pbgi = q.backgroundImage !== 'none' ? q.backgroundImage.replace(/url\("?([^")]*)"?\)/g, (m, u) => 'url(' + u.split('/').pop().slice(0, 40) + ')').slice(0, 100) : ''; const pbw = [q.borderTopWidth, q.borderRightWidth, q.borderBottomWidth, q.borderLeftWidth].map(parseFloat); const phb = pbw.some(x => x > 0) && q.borderTopStyle !== 'none';
      const txt = ct.replace(/^["']|["']$/g, ''); if (!txt.trim() && pbg === 'none' && !pbgi && !phb && q.boxShadow === 'none') continue;
      const pr = { tag: tag + ps, pseudo: 1, cls: row.cls, host: t.slice(0, 40) || row.cls, t: txt.slice(0, 20), box: row.box, w: q.width, h: q.height, pos: q.position === 'static' ? '' : q.position, at: [q.top, q.left].join(','), c: hex(q.color), fs: q.fontSize, op: parseFloat(q.opacity) };
      if (pbg !== 'none') pr.bg = pbg; if (pbgi) pr.bgi = pbgi; if (phb) pr.b = pbw.join('/') + ' ' + q.borderTopStyle + ' ' + hex(q.borderTopColor); const prad = [q.borderTopLeftRadius, q.borderTopRightRadius, q.borderBottomRightRadius, q.borderBottomLeftRadius]; if (prad.some(x => parseFloat(x) > 0)) pr.br = [...new Set(prad)].join('/'); if (q.boxShadow !== 'none') pr.sh = q.boxShadow.slice(0, 80); if (q.transform !== 'none') pr.tf = q.transform.slice(0, 50); if (row.lc) pr.lc = row.lc; if (row.anc) pr.anc = row.anc;
      rows.push(pr); }
  }
  const de = document.documentElement;
  return { sy: Math.round(scrollY), iw: innerWidth, ih: innerHeight, sw: de.scrollWidth, sh: Math.max(de.scrollHeight, document.body.scrollHeight), htmlBg: hex(getComputedStyle(de).backgroundColor), bodyBg: hex(getComputedStyle(document.body).backgroundColor), bodyFont: getComputedStyle(document.body).fontFamily.slice(0, 60), title: document.title, url: location.href.replace(/[?#].*/, ''), rows };
}`;

// Screen key: the 3 largest visible texts in the viewport, digits removed (so counters/loaders keep one key).
export const KEY: string = String.raw`() => {
  const out = [];
  for (const e of document.querySelectorAll('body *')) {
    const t = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
    if (t.length < 2) continue;
    const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0)) continue;
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden') continue;
    let o = 1; for (let x = e; x && x.nodeType === 1; x = x.parentElement) o *= parseFloat(getComputedStyle(x).opacity); if (o < 0.5) continue;
    out.push([parseFloat(cs.fontSize) * (parseInt(cs.fontWeight) >= 600 ? 1.1 : 1), t.replace(/[0-9]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)]);
  }
  out.sort((a, b) => b[0] - a[0]);
  return out.filter(x => x[1].length > 2).slice(0, 5).map(x => x[1]).join(' | ');
}`;

// All visible texts (opacity > 0.05), digits removed, and the text of any overlay (dialog / big fixed layer).
export const VIS: string = String.raw`() => {
  const txt = [];
  for (const e of document.querySelectorAll('body *')) {
    const t = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
    if (t.length < 2) continue; const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) continue;
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden') continue;
    let o = 1; for (let x = e; x && x.nodeType === 1; x = x.parentElement) o *= parseFloat(getComputedStyle(x).opacity); if (o < 0.05) continue;
    txt.push(t.replace(/[0-9]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60));
  }
  let modal = '';
  for (const e of document.querySelectorAll('[role=dialog],[aria-modal=true],dialog[open],body *')) { if (!(e.getAttribute('role') === 'dialog' || e.getAttribute('aria-modal') === 'true' || e.tagName === 'DIALOG' || (parseInt(getComputedStyle(e).zIndex) || 0) >= 50)) continue;
    const cs = getComputedStyle(e); if (!(/fixed/.test(cs.position) || e.getAttribute('role') === 'dialog' || e.getAttribute('aria-modal') === 'true')) continue;
    const r = e.getBoundingClientRect(); if (r.width * r.height < innerWidth * innerHeight * 0.25) continue; if (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.3) continue;
    const t = (e.innerText || '').replace(/[0-9]/g, '').replace(/\s+/g, ' ').trim(); if (t.length > 3) { modal = t.slice(0, 80); break; }
  }
  return { txt, modal };
}`;
