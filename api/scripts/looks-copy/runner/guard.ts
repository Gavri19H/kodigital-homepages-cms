// Port of the mission measuring tool's hard guard (guard2 + the P0 route guard it builds on): route guard +
// CDP Network.setBlockedURLs on every page + in-page stubs (sendBeacon / fetch / XHR to event, tracking, pay
// and api paths) + service workers blocked (set by the caller). Counts what left.
// Every host, path and event pattern comes from a mission-side hosts file (--hosts); none live in this repo.
import { readFileSync } from 'node:fs';
import type { BrowserContext, Page } from 'playwright';

export interface HostRe { source: string; flags: string }
export interface RunnerHosts {
  track_hosts: string[]; our_paths: string[];
  events_re: HostRe; stub_bad_re: HostRe;
  p0_track_re: HostRe; p0_account_re: HostRe; p0_ourpath_re: HostRe; p0_our_hosts_re: HostRe;
  payframe_re: HostRe;
  local_host?: string; // only for TARGET=local (walker.ts)
  cta_extra?: string[]; // a funnel's own button words, added to the CTA list (walker.ts)
}
export interface Blocked { method: string; url: string; bodyKeys?: unknown; layer?: string }

const RE_KEYS = ['events_re', 'stub_bad_re', 'p0_track_re', 'p0_account_re', 'p0_ourpath_re', 'p0_our_hosts_re', 'payframe_re'] as const;

/** Reads and checks the hosts file; throws when any list or pattern is missing. */
export function loadHosts(file: string): RunnerHosts {
  const h = JSON.parse(readFileSync(file, 'utf8')) as RunnerHosts;
  if (!Array.isArray(h.track_hosts) || !h.track_hosts.length || !Array.isArray(h.our_paths) || !h.our_paths.length) throw new Error('hosts file: track_hosts / our_paths missing');
  for (const k of RE_KEYS) { const r = h[k]; if (!r || typeof r.source !== 'string' || typeof r.flags !== 'string') throw new Error('hosts file: ' + k + ' missing'); new RegExp(r.source, r.flags); }
  if (h.cta_extra !== undefined && (!Array.isArray(h.cta_extra) || h.cta_extra.some(x => typeof x !== 'string'))) throw new Error('hosts file: cta_extra must be a list of words');
  if (h.local_host !== undefined && (typeof h.local_host !== 'string' || !h.local_host)) throw new Error('hosts file: local_host must be a non-empty string');
  return h;
}
export const toRe = (r: HostRe): RegExp => new RegExp(r.source, r.flags);
export const patterns = (H: RunnerHosts): string[] => [...H.our_paths, ...H.track_hosts].map(x => '*' + x + '*');

function shape(b: string | null): unknown { if (!b) return null; try { const j = JSON.parse(b); return Array.isArray(j) ? ['[array]'] : Object.keys(j); } catch { return 'non-json len ' + b.length; } }

/** P0 route guard: aborts tracking hosts, account paths and our own event/pay/api paths. */
export async function guard(ctx: BrowserContext, log: Blocked[], H: RunnerHosts): Promise<void> {
  const TRACK = toRe(H.p0_track_re), ACCOUNT = toRe(H.p0_account_re), OURPATH = toRe(H.p0_ourpath_re), OURHOST = toRe(H.p0_our_hosts_re);
  const ourHost = (h: string) => OURHOST.test(h);
  await ctx.route('**/*', route => {
    const r = route.request(), u = new URL(r.url());
    const bad = TRACK.test(r.url()) || ACCOUNT.test(u.pathname) || (ourHost(u.hostname) && OURPATH.test(u.pathname));
    if (bad) { log.push({ method: r.method(), url: r.url(), bodyKeys: shape(r.postData()) }); return route.abort(); }
    return route.continue();
  });
}

// In-page stub (source string: tsx keepNames would break a TS function in the page). BAD comes from the hosts file.
const STUB = String.raw`(BAD_SRC, BAD_FLAGS) => {
  const BAD = new RegExp(BAD_SRC, BAD_FLAGS);
  const hp = u => { try { const x = new URL(u, location.href); return x.host + x.pathname; } catch (e) { return String(u); } };
  window.__gb = { beacon: 0, fetch: 0, xhr: 0 };
  const sb = function () { window.__gb.beacon++; return true; };
  try { Object.defineProperty(Navigator.prototype, 'sendBeacon', { value: sb, configurable: true, writable: true }); } catch (e) {}
  try { navigator.sendBeacon = sb; } catch (e) {}
  const of = window.fetch; window.fetch = function (i, o) { const u = typeof i === 'string' ? i : (i && i.url) || String(i); if (BAD.test(hp(u))) { window.__gb.fetch++; return Promise.reject(new TypeError('blocked by capture guard')); } return of.apply(this, arguments); };
  const oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { this.__blk = BAD.test(hp(u)); if (this.__blk) window.__gb.xhr++; return oo.apply(this, arguments); };
  const os = XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.send = function () { if (this.__blk) return; return os.apply(this, arguments); };
}`;

export interface GuardStats {
  cdp: boolean; pages: number; cdpMode: string; eventsSeen: number; eventsBlocked: number; eventsLeft: number; leftSample: string[]; pwEventsRequests: number;
  routeAborted?: number; eventsFailedOther?: number; armErr?: string; pending?: () => number;
}
export interface HardGuard { stats: GuardStats; ready: (pg: Page) => Promise<void> }

export async function hardGuard(ctx: BrowserContext, blocked: Blocked[], browserName: string, H: RunnerHosts): Promise<HardGuard> {
  const PATTERNS = patterns(H); const EVENTS_RE = toRe(H.events_re);
  const stats: GuardStats = { cdp: browserName === 'chromium', pages: 0, cdpMode: '', eventsSeen: 0, eventsBlocked: 0, eventsLeft: 0, leftSample: [], pwEventsRequests: 0 };
  await guard(ctx, blocked, H);
  // second route layer (registered last, so it runs first): abort every path in the block list, any method
  const RB = new RegExp(PATTERNS.map(x => x.replace(/^\*|\*$/g, '').replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')).join('|'), 'i');
  stats.routeAborted = 0; await ctx.route(u => RB.test(u.href || String(u)), r => { stats.routeAborted!++; blocked.push({ method: r.request().method(), url: r.request().url(), layer: 'v2-route' }); return r.abort(); });
  await ctx.addInitScript('(' + STUB + ')(' + JSON.stringify(H.stub_bad_re.source) + ', ' + JSON.stringify(H.stub_bad_re.flags) + ')');
  const arm = async (pg: Page) => {
    stats.pages++;
    pg.on('request', r => { if (EVENTS_RE.test(r.url())) stats.pwEventsRequests++; });
    if (browserName !== 'chromium') return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s: any = await ctx.newCDPSession(pg); await s.send('Network.enable');
    try { await s.send('Network.setBlockedURLs', { urlPatterns: PATTERNS.map(p => ({ urlPattern: p, block: true })) }); stats.cdpMode = 'urlPatterns'; }
    catch (e) { await s.send('Network.setBlockedURLs', { urls: PATTERNS }); stats.cdpMode = 'urls'; }
    const ids = new Map<string, string>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    s.on('Network.requestWillBeSent', (e: any) => { if (EVENTS_RE.test(e.request.url)) { stats.eventsSeen++; ids.set(e.requestId, e.request.method + ' ' + e.request.url.slice(0, 90)); } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    s.on('Network.loadingFailed', (e: any) => { if (ids.has(e.requestId)) { if (e.blockedReason) stats.eventsBlocked++; else { stats.eventsFailedOther = (stats.eventsFailedOther || 0) + 1; } ids.delete(e.requestId); } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    s.on('Network.responseReceived', (e: any) => { if (ids.has(e.requestId)) { stats.eventsLeft++; if (stats.leftSample.length < 5) stats.leftSample.push(ids.get(e.requestId) + ' -> ' + e.response.status); ids.delete(e.requestId); } });
    stats.pending = () => ids.size;
  };
  const armed = new Map<Page, Promise<void>>();
  ctx.on('page', pg => { armed.set(pg, arm(pg).catch(e => { stats.armErr = String(e).slice(0, 120); })); });
  return { stats, ready: pg => armed.get(pg) || Promise.resolve() };
}
