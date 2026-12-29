// Port of the mission measuring walker (walker2). Captures every card: frames, settled + full shots, full look
// inventory, animations with timing, motion samples, network per card, first-load speed; v2: picks after a tap
// (150 / 600 ms), hover at desktop width, invalid value first, after-CTA look.
// usage: npx tsx scripts/looks-copy/runner/walker.ts <name> <width 390|1280> <url> [hints.json] --out <dir> [--hosts <file>]
// env: GUARD=1 -> our live funnels: hard guard (tracking/API/sign-up aborted), STOP at an email field (never typed/sent);
//               needs --hosts (the mission-side host/path lists), refuses to run without it
//      EMAIL=<made-up address> -> type it on email cards (references only, owner-authorised)
//      MAX=<cards> (default 90); also STOPEMAIL, ACT_AT/ACT, LITE, DL, BROWSER as in the original
//      TARGET=local -> map the hosts file's local_host to 127.0.0.1:LOCAL_PORT (default 9711; Chromium only) + media route;
//                      needs --hosts and a media cache folder (MEDIA_DIR env or the mediaDir option; no default)
//      FIXED_NOW=<ms epoch> -> freeze the page clock (ctx.clock.setFixedTime)   MOTION_MS -> motion sampler spacing (default 16, as the rig)
// Output: cards.json, log.txt and the jpg files go straight into --out (same names as the original).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as PW from 'playwright';
import type { BrowserContext, Locator, Page } from 'playwright';
import { hardGuard, loadHosts, toRe, type Blocked, type HardGuard } from './guard';
import { ANIM_HOOK, INVENTORY, KEY, VIS, call } from './lib';

/* eslint-disable @typescript-eslint/no-explicit-any */
// type-only: `document` below is read inside a locator.evaluate callback that runs in the page
declare const document: any;
export interface WalkOptions { name: string; width: number; url: string; hints?: string; out: string; guard: boolean; email?: string; max?: number; hosts?: string; mediaDir?: string }
interface NetRow { t: number; m: string; u: string; rt: string; st?: number; fail?: string }

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const FR = [0, 150, 400, 800, 1500, 3000];
// CTA words: the generic list; a funnel's own button words (e.g. a "get my plan" variant) come from the hosts file's
// `cta_extra`, inserted where the rig's list has them, so the public repo carries no funnel's words.
const ctaRe = (extra: string[] = []) => new RegExp("^\\s*(continue|next|get started|start( now| quiz)?|got it|ok(ay)?|let'?s (go|do (it|this))|see (my )?(results?|plan)|" + extra.map(x => x + "|").join("") + "sure|i'?m in|claim|get (my )?(plan|results?)|show (me )?|take the quiz|go|proceed|submit|yes|done|skip|i understand|sounds good|ready|confirm|i'?m ready|count me in|keep going|unlock)\\b", "i");
let CTA = ctaRe();
const NOGO = /download|app store|google play|install the app|apple pay|paypal|pay now|complete (purchase|order)|place order|subscribe now|start (my )?trial|buy now/i;
const NEVER = /(?!)/;

// ---- in-page code (exact source strings: tsx keepNames would insert a helper the page does not have) ----
function summarizeMotion(sm: any[], z: number) {
      const mo: Record<string, any> = {}; let prev: any = null;
      for (const [t, rec] of sm) { if (prev) for (const lab in rec) { const a = prev[lab], c = rec[lab]; if (a && JSON.stringify(a) !== JSON.stringify(c)) { const m = mo[lab] || (mo[lab] = { from: a, to: c, first: prev.__t - z, last: t - z }); m.to = c; m.last = t - z; } } prev = { ...rec, __t: t }; }
      return Object.entries(mo).slice(0, 60).map(([lab, m]) => ({ lab, first: m.first, last: m.last, from: m.from, to: m.to }));
}
// The sampler stamps page epoch time. Keep pick opacity independent of earlier
// colour/selection changes and of the next card's entry (even for repeated labels).
export function pickMotion(samples: any[], tap: number, gone: number | null, animations: any[] = []) {
  const frames = samples.filter(([t]) => t >= tap && (gone == null || t <= tap + gone));
  const opacity = frames.map(([t, rec]) => [t, Object.fromEntries(Object.entries(rec).map(([key, v]) => {
    const [op, x, y] = v as number[];
    return [key, [op, x, y]];
  }))]);
  return summarizeMotion(opacity, tap).map(m => {
    // The last painted frame can precede removal by one refresh. Prefer
    // the measured CSS duration when the sampled fade agrees to two frames.
    const css = animations.find(a => a.props?.includes("opacity:1→0") && a.at >= tap &&
      Math.abs(a.dur - (m.last - m.first)) <= 40 && Math.abs(a.at + (a.delay || 0) - tap - m.first) <= 80);
    if (css && m.from[0] - m.to[0] >= .8) {
      m.first = Math.round(m.first / 50) * 50;
      m.last = m.first + css.dur;
    }
    return m;
  });
}
const S_SAMP_ON = String.raw`() => { window.__samp = true; window.__sm = []; }`;
const S_SAMP_OFF = String.raw`() => { window.__samp = false; return window.__sm; }`;
const S_SPEED = String.raw`() => new Promise(res => { let lcp = 0; try { new PerformanceObserver(l => { for (const e of l.getEntries()) lcp = Math.max(lcp, e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {} setTimeout(() => { const n = performance.getEntriesByType('navigation')[0] || {}; const fcp = (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime; res({ ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), fcp: Math.round(fcp || 0), lcp: Math.round(lcp), resources: performance.getEntriesByType('resource').length, htmlBytes: n.encodedBodySize }); }, 300); })`;
const S_HOVER_TARGETS = String.raw`({ cta }) => { const CT = new RegExp(cta, 'i');
      const ok = e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 40 && r.height > 28 && r.top >= 0 && r.bottom <= innerHeight && cs.visibility !== 'hidden'; };
      const tx = e => (e.innerText || '').trim();
      const ans = [...document.querySelectorAll('[role=radio],[role=checkbox],[role=option],label,button,li,a,div')].filter(e => ok(e) && getComputedStyle(e).cursor === 'pointer' && tx(e).length > 0 && tx(e).length < 90 && !CT.test(tx(e)) && !/back|privacy|terms|policy|cookie|log ?in|sign ?in|menu/i.test(tx(e)));
      const a1 = ans.filter(e => !ans.some(o => o !== e && o.contains(e)))[0];
      const btns = [...document.querySelectorAll('button,a,[role=button]')].filter(e => ok(e) && CT.test(tx(e))); const b1 = btns[btns.length - 1];
      const o = []; for (const [k, e] of [['answer', a1], ['button', b1]]) if (e) { const r = e.getBoundingClientRect(); o.push({ k, x: r.x + r.width / 2, y: r.y + r.height / 2, box: [r.x, r.y, r.width, r.height].map(Math.round), t: tx(e).slice(0, 40) }); }
      return o; }`;
const S_ANIMS = String.raw`z => window.__anims.filter(a => a.at >= z - 60).slice(0, 150).map(a => ({ ...a, at: a.at - z }))`;
const S_PAYCHECK = String.raw`re => { const R = new RegExp(re, 'i'); const f = [...document.querySelectorAll('iframe')].filter(x => { const r = x.getBoundingClientRect(); return r.width > 100 && r.height > 30 && R.test(x.src || x.name || ''); }).length; const cc = document.querySelector('input[autocomplete="cc-number"],input[name*="card" i]'); const f2 = [...document.querySelectorAll('iframe')].filter(x => { const r = x.getBoundingClientRect(); return r.width > 100 && r.height > 30 && /pay|card|checkout/i.test((x.src || '') + ' ' + (x.name || '') + ' ' + (x.title || '')); }).length; const txt = /card ?number|cardholder|expir(y|ation) date|\bcvv\b|\bcvc\b|security code/i.test(document.body.innerText); return f > 0 || f2 > 0 || txt || !!(cc && cc.getBoundingClientRect().width); }`;
const S_BODY_TEXT = String.raw`() => document.body.innerText`;
const S_CAND = String.raw`({ cta }) => { const CT = new RegExp(cta, 'i'); const els = [...document.querySelectorAll('[role=radio],[role=checkbox],[role=option],label,button,li,a,div,span')].filter(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); const t = (e.innerText || '').trim(); return r.width > 40 && r.height > 28 && r.top < innerHeight - 10 && r.bottom > 0 && cs.visibility !== 'hidden' && t.length > 0 && t.length < 90 && (cs.cursor === 'pointer' || /radio|checkbox|option/.test(e.getAttribute('role') || '') || e.tagName === 'LABEL') && !CT.test(t) && !/back|privacy|terms|policy|cookie|log ?in|sign ?in|menu/i.test(t); });
            const keep = els.filter(e => !els.some(o => o !== e && o.contains(e) === false && e.contains(o) && (o.innerText || '').trim() === (e.innerText || '').trim()) );
            return keep.slice(0, 20).map((e, i) => { e.setAttribute('data-plan-opt', String(i)); return (e.innerText || '').trim().slice(0, 40); }); }`;
const S_BOXES = String.raw`({ cta }) => { const CT = new RegExp(cta, 'i'); const pb = getComputedStyle(document.body).backgroundColor; return [...document.querySelectorAll('div,li,label,button,a,section')].filter(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); const t = (e.innerText || '').trim(); const boxed = (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== pb) || cs.boxShadow !== 'none'; return boxed && r.width > innerWidth * 0.35 && r.height >= 36 && r.height < 220 && r.top > 60 && r.bottom < innerHeight && t.length > 0 && t.length < 90 && !CT.test(t); }).filter((e, i, a) => !a.some(o => o !== e && e.contains(o))).slice(0, 12).map(e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, (e.innerText || '').trim().slice(0, 40)]; }); }`;
const S_LINES = String.raw`({ cta }) => { const CT = new RegExp(cta, 'i'); const hs = [...document.querySelectorAll('h1,h2,h3,p,span,div')].filter(e => e.childElementCount === 0 && (e.textContent || '').trim().length > 1); const big = hs.map(e => [e, parseFloat(getComputedStyle(e).fontSize)]).sort((a, b) => b[1] - a[1])[0]; const top = big ? big[0].getBoundingClientRect().bottom + 20 : 120; return hs.filter(e => { const r = e.getBoundingClientRect(); const t = e.textContent.trim(); return r.top > top && r.bottom < innerHeight - 90 && r.width > 20 && t.length < 60 && !CT.test(t) && !/privacy|terms|policy|cookie/i.test(t); }).slice(0, 10).map(e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, e.textContent.trim().slice(0, 40)]; }); }`;
const S_IFRAMES = String.raw`() => [...document.querySelectorAll('iframe')].map(f => { const r = f.getBoundingClientRect(); return (f.src || f.name || '').slice(0, 80) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height); })`;
const S_DIALOGS = String.raw`() => [...document.querySelectorAll('[role=dialog],dialog,[aria-modal=true]')].map(d => (d.innerText || '').slice(0, 80))`;
// X45: tap time for pickSnap (init script)
const S_TAP_WATCH = String.raw`() => { let pd = -1e9; document.addEventListener('pointerdown', () => { pd = window.__tapAt = performance.now(); }, true); document.addEventListener('click', () => { if (performance.now() - pd > 1000) window.__tapAt = performance.now(); }, true); }`;
// X45: in-page rAF watcher: __goneAt = ms after the tap when an anchor text is gone; returns ms since the tap now
const S_PICK_WATCH = String.raw`a => { window.__goneAt = null; const tap = window.__tapAt; const z = tap == null ? performance.now() : tap; const norm = s => s.replace(/[0-9]/g, '').replace(/\s+/g, ' '); const ks = a.map(x => norm(x).trim().slice(0, 40)); const f = () => { if (window.__goneAt !== null) return; const t = norm(document.body.innerText); if (ks.some(k => !t.includes(k))) { window.__goneAt = performance.now() - z; return; } if (performance.now() - z < 3000) requestAnimationFrame(f); }; f(); return performance.now() - z; }`;
const S_GONE_AT = String.raw`() => window.__goneAt`;
const S_PAGE_NOW = String.raw`() => performance.timeOrigin + performance.now()`;
const S_GB = String.raw`() => window.__gb`;

const findLast = <T>(a: T[], f: (x: T) => boolean): T | undefined => { for (let i = a.length - 1; i >= 0; i--) if (f(a[i]!)) return a[i]; return undefined; };

export async function walk(o: WalkOptions): Promise<void> {
  const NAME = o.name, W = +o.width, URL0 = o.url, HINTS = o.hints;
  const GUARD = !!o.guard, EMAIL = o.email || '', MAX = +(o.max || 90);
  const H = o.hosts ? loadHosts(o.hosts) : null;
  CTA = ctaRe(H?.cta_extra);
  if (GUARD && !H) throw new Error('GUARD needs the mission-side hosts file (--hosts); refusing to run');
  const PAYFRAME = H ? toRe(H.payframe_re) : NEVER;
  const BROWSER = (process.env.BROWSER || 'chromium') as 'chromium' | 'firefox' | 'webkit';
  // TARGET=local: the hosts file's local_host is mapped to 127.0.0.1:LOCAL_PORT; /media + /cdn-cgi/image are served from the live
  // site's public files (plain GET via node fetch), cached on disk in MEDIA_DIR so later runs are offline and identical.
  const TARGET = process.env.TARGET || '', LOCAL_PORT = +(process.env.LOCAL_PORT || 9711), FIXED_NOW = process.env.FIXED_NOW;
  if (TARGET && TARGET !== 'local') throw new Error('TARGET must be "local" or unset');
  if (TARGET === 'local' && BROWSER !== 'chromium') throw new Error('TARGET=local needs BROWSER=chromium (the host mapping is a Chromium flag)');
  const LHOST = H && H.local_host ? H.local_host : '';
  if (TARGET === 'local' && !LHOST) throw new Error('TARGET=local needs local_host from the hosts file (--hosts)');
  const MEDIA_DIR = o.mediaDir || process.env.MEDIA_DIR || '';
  if (TARGET === 'local' && !MEDIA_DIR) throw new Error('TARGET=local needs a media cache folder (MEDIA_DIR or mediaDir)');
  const MEDIA_HOST = new RegExp('127\\.0\\.0\\.1|' + LHOST.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const mediaCache = new Map<string, { status: number; ct: string; body: Buffer }>();
  const liveMedia = async (ctx: BrowserContext) => {
    await ctx.route(u => /^\/(media|cdn-cgi\/image)\//.test(new URL(u).pathname) && MEDIA_HOST.test(new URL(u).hostname), async r => {
      const pu = new URL(r.request().url()); const key = pu.pathname + pu.search;
      try {
        const f = path.join(MEDIA_DIR, crypto.createHash('sha256').update(key).digest('hex'));
        if (!mediaCache.has(key) && fs.existsSync(f + '.json')) mediaCache.set(key, { ...JSON.parse(fs.readFileSync(f + '.json', 'utf8')), body: fs.readFileSync(f) });
        if (!mediaCache.has(key)) { const res = await fetch(['https:', '', LHOST].join('/') + key); const m = { status: res.status, ct: res.headers.get('content-type') || 'application/octet-stream', body: Buffer.from(await res.arrayBuffer()) };
          mediaCache.set(key, m); if (m.status === 200) { fs.mkdirSync(MEDIA_DIR, { recursive: true }); fs.writeFileSync(f, m.body); fs.writeFileSync(f + '.json', JSON.stringify({ status: m.status, ct: m.ct, key })); } }
        const m = mediaCache.get(key)!; return r.fulfill({ status: m.status, contentType: m.ct, body: m.body });
      } catch (e) { return r.fulfill({ status: 502, body: '' }); }
    });
  };
  const OUT = o.out; fs.mkdirSync(OUT, { recursive: true });
  const STOPEMAIL = !!process.env.STOPEMAIL, ACT_AT = +(process.env.ACT_AT || 0), LITE = !!process.env.LITE; const TOUCH = W < 1000;
  const hints: any[] = HINTS ? JSON.parse(fs.readFileSync(HINTS, 'utf8')) : [];
  const out: any = { name: NAME, w: W, url: URL0, guard: GUARD, email: EMAIL ? 'made-up (owner-authorised)' : '', start: new Date().toISOString(), cards: [], stop: '', speed: null };
  let HGlive: HardGuard | null = null;
  const save = () => { if (HGlive) { const st = HGlive.stats; out.guardLive = { eventsSeen: st.eventsSeen, eventsBlocked: st.eventsBlocked, eventsLeft: st.eventsLeft, pwEventsRequests: st.pwEventsRequests, cdpMode: st.cdpMode, pages: st.pages }; } fs.writeFileSync(path.join(OUT, 'cards.json'), JSON.stringify(out)); };
  const log = (s: string) => { fs.appendFileSync(path.join(OUT, 'log.txt'), new Date().toISOString().slice(11, 23) + ' ' + s + '\n'); };
  try {
    const b = await PW[BROWSER].launch(TARGET === 'local' ? { args: [`--host-resolver-rules=MAP ${LHOST} 127.0.0.1:${LOCAL_PORT}`] } : {});
    const opt = W < 700 ? { viewport: { width: W, height: W === 360 ? 780 : 844 }, userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : W < 1000 ? { viewport: { width: W, height: 1024 }, userAgent: IPAD, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 800 } };
    out.browser = BROWSER;
    const ctx = await b.newContext({ ...opt, ...(GUARD ? { serviceWorkers: 'block' as const } : {}) });
    if (FIXED_NOW) { await ctx.clock.setFixedTime(new Date(+FIXED_NOW)); out.fixedNow = +FIXED_NOW; }
    const blocked: Blocked[] = []; let HG: HardGuard | null = null; if (GUARD) { HG = await hardGuard(ctx, blocked, BROWSER, H!); HGlive = HG; }
    if (TARGET === 'local') { await liveMedia(ctx); out.target = 'local:' + LOCAL_PORT; } // after the guard: routes added last run first
    // motion sampler spacing: 16 ms unless MOTION_MS says otherwise -- the rig's own default (tools/measure.sh exports MOTION_MS=16
    // before calling walker2; walker2's bare 100 ms default is never what the rig runs, and 100 ms misses short moves)
    await ctx.addInitScript(call(ANIM_HOOK, +(process.env.MOTION_MS || 0) || 16));
    await ctx.addInitScript(call(S_TAP_WATCH)); // X45: tap time for pickSnap
    let p: Page = await ctx.newPage(); if (HG) { await HG.ready(p); out.guardArmedAt = new Date().toISOString(); }
    const ev = (src: string, arg?: unknown): Promise<any> => p.evaluate(call(src, arg));
    const net: NetRow[] = []; const T = () => Date.now();
    const attach = (pg: Page) => { pg.on('request', r => net.push({ t: T(), m: r.method(), u: r.url().slice(0, 160), rt: r.resourceType() })); pg.on('requestfailed', r => { const n = findLast(net, x => x.u === r.url().slice(0, 160)); if (n) n.fail = (r.failure() || { errorText: '' }).errorText || 'failed'; }); pg.on('response', r => { const n = findLast(net, x => x.u === r.url().slice(0, 160) && !x.st); if (n) n.st = r.status(); }); };
    p.on('request', r => net.push({ t: T(), m: r.method(), u: r.url().slice(0, 160), rt: r.resourceType() }));
    p.on('requestfailed', r => { const n = findLast(net, x => x.u === r.url().slice(0, 160)); if (n) n.fail = (r.failure() || { errorText: '' }).errorText || 'failed'; });
    p.on('response', r => { const n = findLast(net, x => x.u === r.url().slice(0, 160) && !x.st); if (n) n.st = r.status(); });
    let bytes = 0; if (BROWSER === 'chromium') { const cdp: any = await ctx.newCDPSession(p); await cdp.send('Network.enable'); cdp.on('Network.loadingFinished', (e: any) => { bytes += e.encodedDataLength || 0; }); }
    const tap = async (l: Locator) => { await l.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {}); try { if (TOUCH) await l.tap({ timeout: 3000 }); else await l.click({ timeout: 3000 }); } catch (e) { try { await l.click({ force: true, timeout: 2000 }); } catch (e2) { await l.evaluate((el: any) => el.click(), null, { timeout: 3000 }); } } };
    const key = async (): Promise<string> => { try { return await ev(KEY); } catch (e) { return '__nav__'; } };
    const vis = async (l: Locator) => { try { return await l.isVisible(); } catch (e) { return false; } };
    const shot = (f: string, quality: number, fullPage?: boolean) => p.screenshot({ path: path.join(OUT, f), type: 'jpeg', quality, ...(fullPage ? { fullPage: true } : {}) });
    // ---------- first load + speed ----------
    const t0 = T(); await p.goto(URL0, { waitUntil: 'load', timeout: 60000 }); const loadMs = T() - t0;
    await p.waitForTimeout(2500);
    out.speed = await ev(S_SPEED);
    out.speed.wallLoadMs = loadMs; out.speed.bytesFirst2s = bytes;
    // cookie banners
    for (const re of [/^(accept( all)?|agree|allow all|i agree|got it|ok)$/i]) { const c = p.getByRole('button', { name: re }).first(); if (await vis(c)) { await tap(c).catch(() => {}); log('cookie banner accepted'); await p.waitForTimeout(800); } }
    const DL = (process.env.DL || '').split(',').filter(Boolean); let inDL = false;
    let prevKey = ''; let stuck = 0; let anchor: string[] = []; let settledModal = ''; let sampling = true; let actT = t0;
    const nextDL = async () => { const id = DL.shift(); const u = URL0.replace(/\?.*/, '') + '?lg_screen=' + id + '&_dl=' + Date.now(); log('deep link (same visitor session, GET) ' + id); const np = await ctx.newPage(); attach(np); await p.close().catch(() => {}); p = np; await p.goto(u, { waitUntil: 'load' }); await p.waitForTimeout(1500); inDL = true; anchor = []; };

    // ---------- v2 helpers: hover (desktop), invalid value first, after-CTA look ----------
    const hoverSnap = async (card: any) => {
      if (TOUCH || LITE) return;
      const targets: any[] = await ev(S_HOVER_TARGETS, { cta: CTA.source }).catch(() => []);
      card.hover = [];
      const inside = (inv: any, h: any) => inv ? inv.rows.filter((r: any) => r.box[0] >= h.box[0] - 4 && r.box[1] - inv.sy >= h.box[1] - 4 && r.box[0] + r.box[2] <= h.box[0] + h.box[2] + 4 && r.box[1] - inv.sy + r.box[3] <= h.box[1] + h.box[3] + 4) : [];
      for (const h of targets) {
        await p.mouse.move(2, 2); await p.waitForTimeout(300); const before = await ev(INVENTORY).catch(() => null);
        await p.mouse.move(h.x, h.y, { steps: 3 }); await p.waitForTimeout(500);
        const f = `${card.n}-hover-${h.k}.jpg`; await shot(f, 70).catch(() => {});
        const inv = await ev(INVENTORY).catch(() => null);
        card.hover.push({ ...h, shot: f, rest: inside(before, h), hov: inside(inv, h) });
      }
      await p.mouse.move(2, 2); await p.waitForTimeout(250);
    };
    let left = async (): Promise<boolean> => true;
    const errTry = async (card: any, loc: Locator, bad: string): Promise<string> => {
      if (card.err || LITE) return ''; card.err = { bad };
      try {
        await tap(loc); await loc.fill(''); await loc.pressSequentially(String(bad), { delay: 35 }); await p.waitForTimeout(900);
        let f = `${card.n}-err-typed.jpg`; await shot(f, 70);
        card.err.typed = { shot: f, inv: await ev(INVENTORY).catch(() => null) };
        const c = p.locator('button:visible, a:visible, [role=button]:visible').filter({ hasText: CTA }).last();
        const en = (await vis(c)) && await c.isEnabled().catch(() => false); card.err.ctaEnabled = en;
        if (en) { await tap(c); await p.waitForTimeout(1000);
          if (await left()) { card.err.accepted = true; log(card.n + ' invalid value ' + bad + ' was ACCEPTED (card left)'); return 'left'; }
          f = `${card.n}-err-submit.jpg`; await shot(f, 70); card.err.submit = { shot: f, inv: await ev(INVENTORY).catch(() => null) }; }
        await loc.fill('').catch(() => {}); await p.waitForTimeout(200);
      } catch (e) { card.err.e = String(e).slice(0, 160); }
      return '';
    };
    const ctaSnap = async (card: any) => { if (LITE) return; try { await p.waitForTimeout(90); if (await left()) return; const f = `${card.n}-cta-100.jpg`; await shot(f, 70); card.ctaShot = { shot: f, inv: await ev(INVENTORY).catch(() => null) }; } catch (e) {} };
    await ev(S_SAMP_ON).catch(() => {});
    for (let i = 0; i < MAX; i++) {
      // ---- wait for a new card: the previous card's anchor texts are gone, or a new overlay opened ----
      left = async () => { if (!anchor.length) return true; const v = await ev(VIS).catch(() => ({ txt: [], modal: '' })); const goneA = anchor.some(a => !v.txt.includes(a)); const newModal = v.modal && v.modal !== settledModal && !anchor.some(a => v.modal.includes(a)); return goneA || newModal; };
      // X45: both frames timed by the page's own clock from the tap, each shot taken AT its target with no check before it; whether
      // the card had left is answered by the in-page rAF watcher (__goneAt); a frame taken after that moment is not kept.
      // at[] = ms after the tap when each kept shot started; inventories are read only after the last frame.
      const pickSnap = async (cd: any, what: string) => { try { if (!anchor.length) return; const since: number = await ev(S_PICK_WATCH, anchor).catch(() => 0); const t0 = T() - since; const k1 = cd.n + '-pick' + (cd.picks.length + 1); const shots: string[] = [], at: number[] = []; for (const ms of [150, 600]) { const w = t0 + ms - T(); if (w > 0) await p.waitForTimeout(w); const s0 = T() - t0; await shot(`${k1}-${ms}.jpg`, 70); const s1 = T() - t0; const gone = await ev(S_GONE_AT).catch(() => null); if (gone !== null && gone <= s1) { fs.rmSync(path.join(OUT, `${k1}-${ms}.jpg`), { force: true }); break; } shots.push(`${k1}-${ms}.jpg`); at.push(Math.round(s0)); }
        const inv = LITE || shots.length < 2 ? null : await ev(INVENTORY).catch(() => null);
        // The second picture is not the end of the hold. Follow the tap watch
        // until the card leaves or its 3 s observation window closes.
        const trace = await ev(`() => new Promise(resolve => {
          const tap = window.__tapAt;
          function read() {
            if (tap != null && window.__goneAt == null && performance.now() - tap < 3000) {
              requestAnimationFrame(read); return;
            }
            resolve(tap == null ? null : [performance.timeOrigin + tap, window.__sm, window.__goneAt, window.__anims]);
          }
          read();
        })`).catch(() => null);
        const motion = trace ? pickMotion(trace[1], trace[0], trace[2], trace[3]) : [];
        if (!shots.length && !motion.length) return;
        const v = await ev(VIS).catch(() => ({})); cd.picks.push({ what, motion, shots, at, inv150: null, inv, modal: v.modal || '' }); } catch (e) {} };
      let tw = T(); while (!(await left()) && T() - tw < 40000) await p.waitForTimeout(50);
      if (!(await left())) { out.stop = 'no new card within 40 s after: ' + prevKey; log(out.stop); break; }
      let k = await key(); tw = T(); while (!k && T() - tw < 5000) { await p.waitForTimeout(50); k = await key(); }
      const n = String(i + 1).padStart(3, '0'); const e0 = T();
      if (!sampling) { await ev(S_SAMP_ON); actT = e0; }
      const card: any = { picks: [], n, key: k, at: e0 - t0, tapToEntryMs: e0 - actT, url: p.url().replace(/\?.*/, ''), frames: [], autoLeftMs: null };
      anchor = []; settledModal = '';
      for (const ms of FR) { const w = e0 + ms - T(); if (w > 0) await p.waitForTimeout(w); if (anchor.length && await left()) { card.autoLeftMs = T() - e0; card.leftTo = await key(); break; } const f = `${n}-f${ms}.jpg`; await shot(f, 55).catch(() => {}); card.frames.push([ms, T() - e0, f]); if (ms === 400) { try { card.inv400 = await ev(INVENTORY); } catch (e) {} const kk = await key(); anchor = kk.split(' | ').filter(x => x.length > 4 && !CTA.test(x) && !/^(back|skip)$/i.test(x)).slice(0, 2); const v = await ev(VIS).catch(() => ({ modal: '' })); settledModal = v.modal; } }
      const sm: any[] = await ev(S_SAMP_OFF).catch(() => []); sampling = false;
      // page stamps use the page clock, which ctx.clock (FIXED_NOW) fakes, origin included: map actT onto it (error <= half a round trip)
      const off = await (async () => { const t1 = T(); const pn: number | null = await ev(S_PAGE_NOW).catch(() => null); return pn === null ? 0 : (t1 + T()) / 2 - pn; })(); const z = actT - off;
      // motion summary: elements whose opacity/position/size/transform changed during the first 3 s, with first/last change ms
      card.motion = summarizeMotion(sm, z);
      card.anims = await ev(S_ANIMS, z).catch(() => []); card.timesFrom = 'motion/anims ms are from the tap that left the previous card (or from load for card 1)';
      if (card.autoLeftMs === null) {
        { const kk = await key(); card.key = kk || card.key; const a2 = kk.split(' | ').filter(x => x.length > 4 && !CTA.test(x) && !/^(back|skip)$/i.test(x)).slice(0, 2); if (a2.length) anchor = a2; const v = await ev(VIS).catch(() => ({ modal: '' })); settledModal = v.modal; }
        try { card.inv = await ev(INVENTORY); } catch (e) { card.invErr = String(e).slice(0, 120); }
        await shot(`${n}-settled.jpg`, 70).catch(() => {});
        await shot(`${n}-full.jpg`, 60, true).catch(() => {});
      }
      card.net = net.filter(x => x.t >= e0 - 200).map(x => [x.t - e0, x.m, x.u.replace(/^https?:\/\//, '').slice(0, 110), x.st || x.fail || '', x.rt]).filter(x => !/^(image|font|stylesheet|media)$/.test(x[4] as string) || x[1] !== 'GET');
      out.cards.push(card); save(); log(`${n} key="${k.slice(0, 90)}" auto=${card.autoLeftMs} anims=${card.anims.length} motion=${card.motion.length}`);
      prevKey = card.key;
      if (card.autoLeftMs !== null) { await ev(S_SAMP_ON); sampling = true; actT = T() - card.autoLeftMs + card.autoLeftMs; continue; }
      if (inDL) { card.deepLink = true; if (DL.length) { await nextDL(); continue; } }
      // ---- stop conditions ----
      const payCheck = (): Promise<boolean> => ev(S_PAYCHECK, PAYFRAME.source).catch(() => false);
      const pay = await payCheck();
      if (pay) { out.stop = 'payment form reached (nothing typed)'; card.payment = true; save(); log(out.stop); break; }
      if (ACT_AT && +n >= ACT_AT && !card.deepLink) { const A = process.env.ACT || 'back'; const r: any = { act: A, atCard: n, before: { url: p.url(), key: card.key } };
        if (A === 'back') await p.goBack({ waitUntil: 'load', timeout: 15000 }).catch(e => { r.err = String(e).slice(0, 120); }); else await p.reload({ waitUntil: 'load', timeout: 30000 }).catch(e => { r.err = String(e).slice(0, 120); });
        for (const ms of [800, 3000]) { await p.waitForTimeout(ms === 800 ? 800 : 2200); const f = `${n}-after-${A}-${ms}.jpg`; await shot(f, 70).catch(() => {}); r['t' + ms] = { url: p.url(), key: await key(), shot: f }; }
        out.action = r; out.stop = 'action test done: ' + A; save(); log(JSON.stringify(r)); break; }
      await hoverSnap(card);
      // ---- act ----
      let acted = ''; let kNow = ''; await ev(S_SAMP_ON).catch(() => {}); sampling = true; actT = T();
      const bt: string = await ev(S_BODY_TEXT).catch(() => ''); kNow = (await key()) || k; const k2 = kNow.split(' | ').slice(0, 2).join(' | '); const h = hints.find(x => new RegExp(x.re, 'i').test(k2)) || hints.find(x => x.body && new RegExp(x.re, 'i').test(bt));
      try {
        const em = p.locator('input[type=email]:visible, input[name*=mail i]:visible, input[placeholder*=mail i]:visible, input[autocomplete=email]:visible').first();
        if (await vis(em)) {
          if (GUARD || !EMAIL || STOPEMAIL) { card.emailGate = true; if (DL.length && !inDL) { log('email card: not typed; continuing with deep links'); await nextDL(); continue; } out.stop = 'email card: our funnel, stop here (never typed or sent)'; save(); log(out.stop); break; }
          if ((await errTry(card, em, 'abc')) === 'left') { acted += 'invalid-email-accepted;'; } else { await tap(em); await em.fill(EMAIL); acted += 'email;'; } await p.waitForTimeout(500);
          const cb = p.locator('input[type=checkbox]:visible').first(); if (await vis(cb) && !(await cb.isChecked().catch(() => true))) { /* leave marketing boxes unticked */ }
        }
        if (h) {
          for (const s of h.steps) {
            if (s.click) { const l = p.getByText(new RegExp(s.click, 'i')).locator('visible=true').first(); if (s.opt && !(await vis(l))) continue; await tap(l); acted += 'click ' + s.click + ';'; await pickSnap(card, 'click ' + s.click); await p.waitForTimeout(s.wait || 200); }
            if (s.role) { const l = p.getByRole(s.role, { name: new RegExp(s.name, 'i') }).locator('visible=true').last(); if (s.opt && !(await vis(l))) continue; for (let j = 0; j < 60 && !(await l.isEnabled().catch(() => true)); j++) await p.waitForTimeout(250); await tap(l); acted += s.role + ' ' + s.name + ';'; await pickSnap(card, s.role + ' ' + s.name); await p.waitForTimeout(s.wait || 200); }
            if (s.type !== undefined) { const l = p.locator('input:visible:not([type=radio]):not([type=checkbox]):not([type=hidden])').nth(s.idx || 0); if (!card.err && (await errTry(card, l, '999')) === 'left') { acted += 'invalid-accepted;'; break; } await tap(l); await l.fill(''); await l.pressSequentially(String(s.type), { delay: 35 }); acted += 'type ' + s.type + ';'; await p.waitForTimeout(300); }
            if (s.select) { const l = p.locator('select:visible').first(); await l.selectOption(s.select); acted += 'select;'; }
            if (s.fill) { const l = p.locator(s.sel || 'input:visible').first(); await l.fill(s.fill); acted += 'fill;'; }
            if (s.wait && !s.click && !s.role) await p.waitForTimeout(s.wait);
            if (s.waitChange) { const tt = T(); while (T() - tt < s.waitChange && !(await left())) await p.waitForTimeout(100); acted += 'waited;'; }
          }
        } else if (!acted) {
          // generic: inputs, selects, an option, then a CTA
          const inputs = await p.locator('input:visible:not([type=checkbox]):not([type=radio]):not([type=hidden])').all();
          for (const inp of inputs) { const ty = await inp.getAttribute('type'); const ctxText = (await inp.evaluate((e: any) => ((e.labels && e.labels[0] && e.labels[0].innerText) || '') + ' ' + (e.placeholder || '') + ' ' + (e.name || '') + ' ' + (e.closest('form,section,main,div') || document.body).innerText.slice(0, 300))).toLowerCase();
            let v = '40'; if (ty === 'date') v = '2027-03-01'; else if (/height|tall|cm\b/.test(ctxText)) v = /ft|feet/.test(ctxText) && !/cm/.test(ctxText) ? '5' : '178'; else if (/goal|target|desired|dream/.test(ctxText)) v = '82'; else if (/weigh|kg|lb/.test(ctxText)) v = '90'; else if (/year/.test(ctxText)) v = '1985'; else if (/name/.test(ctxText)) v = 'Alex'; else if (/zip|postal/.test(ctxText)) v = '10001';
            if (ty !== 'date' && /^[0-9]+$/.test(v) && !card.err && (await errTry(card, inp, '999')) === 'left') { acted += 'invalid-accepted;'; break; }
            if (ty === 'date') await inp.fill(v); else { await tap(inp); await inp.fill(''); await inp.pressSequentially(v, { delay: 30 }); } acted += 'input ' + v + ';'; await p.waitForTimeout(250); }
          const sel = p.locator('select:visible').first(); if (await vis(sel)) { const opts = await sel.locator('option').allTextContents(); await sel.selectOption({ index: Math.floor(opts.length / 2) }); acted += 'select;'; }
          if (!inputs.length) {
            const cand: string[] = await ev(S_CAND, { cta: CTA.source }).catch(() => []);
            if (cand.length) { const idx = cand.length >= 3 ? 1 : 0; await tap(p.locator(`[data-plan-opt="${idx}"]`).first()).catch(() => {}); acted += 'option "' + cand[idx] + '";'; await pickSnap(card, 'option ' + cand[idx]); await p.waitForTimeout(700); }
            else { // fallback: boxed option cards (border or filled background, rounded, wide) -> tap by coordinates
              const boxes: any[] = await ev(S_BOXES, { cta: CTA.source }).catch(() => []);
              if (boxes.length) { const b2 = boxes[boxes.length >= 3 ? 1 : 0]; if (TOUCH) await p.touchscreen.tap(b2[0], b2[1]); else await p.mouse.click(b2[0], b2[1]); acted += 'box "' + b2[2] + '";'; await p.waitForTimeout(1300); }
              else { // last resort: plain text lines in the middle of the screen (answers drawn without boxes)
                const tl: any[] = await ev(S_LINES, { cta: CTA.source }).catch(() => []);
                if (tl.length) { const b3 = tl[tl.length >= 3 ? 1 : 0]; if (TOUCH) await p.touchscreen.tap(b3[0], b3[1]); else await p.mouse.click(b3[0], b3[1]); acted += 'line "' + b3[2] + '";'; await p.waitForTimeout(1300); }
              }
            }
          }
        }
        // CTA if still on the same card (give a hint's own tap time to leave first)
        if (h) { const tq = T(); while (T() - tq < 1500 && !(await left())) await p.waitForTimeout(80); }
        if (!(await left())) {
          const ctas = p.locator('button:visible, a:visible, [role=button]:visible').filter({ hasText: CTA });
          const c = ctas.last();
          if (await vis(c)) { const txt = (await c.innerText().catch(() => '')).trim(); if (NOGO.test(txt)) { out.stop = 'next step is a store/payment button: ' + txt; save(); log(out.stop); break; } for (let j = 0; j < 60 && !(await c.isEnabled().catch(() => true)); j++) await p.waitForTimeout(250); await tap(c).catch(() => {}); acted += 'cta "' + txt.slice(0, 30) + '";'; await ctaSnap(card); }
        }
      } catch (e) { acted += 'ERR ' + String(e).slice(0, 140); }
      card.acted = acted; card.actKey = typeof kNow === 'string' ? kNow : ''; save(); log(`${n} acted: ${acted}`);
      // nothing happened -> maybe a timed card; give it 30 s, then count as stuck
      const ta = T(); while (T() - ta < 30000 && !(await left())) await p.waitForTimeout(100);
      if (!(await left()) && await payCheck()) { // checkout opened in place (sheet / inline form): record it as the checkout card and stop
        const n2 = String(i + 2).padStart(3, '0'); const ck: any = { picks: [], n: n2, key: 'checkout form (opened in place) | ' + ((await key()) || ''), at: T() - t0, url: p.url().replace(/\?.*/, ''), frames: [], autoLeftMs: null, payment: true, inPlace: true };
        await p.waitForTimeout(2500); ck.inv = await ev(INVENTORY).catch(() => null); await shot(`${n2}-settled.jpg`, 70).catch(() => {}); await shot(`${n2}-full.jpg`, 60, true).catch(() => {});
        out.cards.push(ck); out.stop = 'payment form reached in place (nothing typed)'; save(); log(out.stop); break; }
      if (!(await left())) { await shot(`${n}-stuck${stuck}.jpg`, 60).catch(() => {});
        card.diag = card.diag || []; card.diag.push({ pages: ctx.pages().map(x => x.url().slice(0, 100)), url: p.url().slice(0, 100), frames: p.frames().map(f => f.url().slice(0, 100)).slice(0, 12), iframes: await ev(S_IFRAMES).catch(() => []), dialogs: await ev(S_DIALOGS).catch(() => []), lastNet: net.slice(-12).map(x => x.m + ' ' + x.u.slice(0, 80) + ' ' + (x.st || x.fail || '')) }); save();
        stuck++; anchor = []; await ev(S_SAMP_ON).catch(() => {}); sampling = true; actT = T(); if (stuck >= 2) { out.stop = 'stuck on: ' + k; save(); log(out.stop); break; } } else stuck = 0;
    }
    out.end = new Date().toISOString(); if (HG) { await new Promise(r => setTimeout(r, 1500)); out.guardStats = { ...HG.stats, pending: HG.stats.pending ? HG.stats.pending() : null, jsStubs: await ev(S_GB).catch(() => null) }; } out.blocked = blocked.length; out.blockedSample = [...new Set(blocked.map(x => x.method + ' ' + x.url.replace(/\?.*/, '').slice(0, 100)))].slice(0, 60);
    out.netAll = net.map(x => [x.t - t0, x.m, x.u.replace(/^https?:\/\//, '').slice(0, 120), x.st || x.fail || '', x.rt]);
    save(); await ctx.close(); await b.close(); console.log('done', NAME, W, out.cards.length, 'cards; stop:', out.stop);
  } catch (e) { out.fatal = String(e).slice(0, 400); save(); throw e; }
}

// ---------- CLI ----------
function cli(argv: string[]): WalkOptions {
  const pos: string[] = []; let outDir = '', hosts = '';
  for (let i = 0; i < argv.length; i++) { const a = argv[i]!; if (a === '--out') outDir = argv[++i] || ''; else if (a === '--hosts') hosts = argv[++i] || ''; else pos.push(a); }
  const [name, w, url, hints] = pos;
  if (!name || !w || !url || !outDir) { console.error('usage: walker.ts <name> <width> <url> [hints.json] --out <dir> [--hosts <file>]'); process.exit(2); }
  const guard = !!process.env.GUARD;
  if (guard && !hosts) { console.error('GUARD=1 needs --hosts <mission-side hosts file>; refusing to run'); process.exit(2); }
  return { name, width: +w, url, hints, out: outDir, guard, ...(process.env.MEDIA_DIR ? { mediaDir: process.env.MEDIA_DIR } : {}), email: process.env.EMAIL || '', max: +(process.env.MAX || 90), ...(hosts ? { hosts } : {}) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  walk(cli(process.argv.slice(2))).catch(e => { console.log('FATAL', e); process.exit(1); });
}
