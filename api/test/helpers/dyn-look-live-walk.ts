// Walks a funnel as a visitor from its first screen to its end, with the page's own scripts running, on one version of the code,
// and writes down everything a visitor gets: each element's box, style, attributes and words on every screen (one second after it
// comes, after an empty Continue, after the answers, after Back, in an open pop-up), every movement that starts, and what is sent.
// What it blocks: every address outside the funnel's own page is answered here with nothing and written down; pictures are one
// stand-in; the server's own calls (offers) get two made-up offers. No page of a real site is opened.
import { AsyncLocalStorage } from "node:async_hooks";
import { chromium, type Browser, type Page } from "playwright";
import type { Code } from "./dyn-look-live-code";
import { load, type Entry, type Funnels } from "./dyn-look-live-data";
import { makeKvStub } from "./leadgen-analytics-harness";
import { env, type SqliteDb } from "./x06-a2-sqlite";

export type Drawn = { path: string; box: number[]; style: string; before: string; after: string; words: string; attributes: Record<string, string> };
export interface Step { name: string; page: { wide: number; tall: number }; drawn: Drawn[]; moves: string[] }
export interface Sent { from: "page" | "server" | "tag" | "script"; name: string; body: Record<string, string> }
export interface Trace { props: string[]; steps: Step[]; sent: Sent[]; screens: number; end: string }
export interface Side { db: SqliteDb; walk(entry: Entry, width: number): Promise<Trace>; stop(): Promise<void> }

const NOW = new Date("2026-12-14T13:00:00Z"), PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#ccc"/></svg>';
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?<![0-9A-Z])[0-9A-HJKMNP-TV-Z]{26}(?![0-9A-Z])/gi;
/** Ids that stand in the funnel's own rows: they stay, so that a wrong screen or answer is seen. */
const known = new Set<string>();
/** Ids and times that are new on every visit. */
export const plain = (text: string) => text
  .replace(ID, id => known.has(id) ? id : "<id>")
  .replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z?/g, "<time>").replace(/\b1[789]\d{8}(\d{3})?\b/g, "<time>").replace(/\.[0-9a-f]{8}\.js/g, ".js").replace(/\b[0-9a-f]{16,}\b/g, "<id>");
/** A value as "path.to.field" → text, so that a difference has a name. */
export function flat(value: unknown, path = "", out: Record<string, string> = {}): Record<string, string> {
  if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) flat(v, path ? `${path}.${k}` : k, out);
  else out[path || "value"] = plain(String(value));
  return out;
}
function bodyOf(text: string | null): unknown {
  if (!text) return {};
  try { return JSON.parse(text); } catch { return Object.fromEntries(new URLSearchParams(text)); }
}

// In the page -------------------------------------------------------------------------------------------------------------
const INIT = `(() => {
  { const c = globalThis.__pwClock?.controller; performance.now(); if (typeof c?._now?.ticks !== 'number') throw new Error('the stopped clock cannot be set'); c._now.ticks = 0; }
  let seed = 7; const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  Math.random = next;
  crypto.getRandomValues = a => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(next() * 256); return a; };
  crypto.randomUUID = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ Math.floor(next() * 256) & 15 >> c / 4).toString(16));
  navigator.sendBeacon = (url, body) => { fetch(url, { method: 'POST', body }).catch(() => {}); return true; };
  window.open = url => { fetch('https://window-open.invalid/?' + encodeURIComponent(String(url))).catch(() => {}); return null; };
  const seen = new WeakSet(); let moves = [];
  const path = e => { const out = []; for (; e && e !== document.documentElement; e = e.parentElement) { const all = e.parentElement ? [...e.parentElement.children].filter(c => c.localName === e.localName) : [];
    const cls = [...e.classList].find(c => /^lg-/.test(c)); out.unshift(e.localName + (cls ? '.' + cls : '') + (all.length > 1 ? ':' + (all.indexOf(e) + 1) : '')); } return out.join(' > '); };
  const props = () => [...getComputedStyle(document.documentElement)].filter(p => !/^(width|height|inline-size|block-size|perspective-origin|transform-origin|-webkit-locale)$/.test(p));
  const styles = new Map(), styleOf = (e, p, pseudo) => { const s = getComputedStyle(e, pseudo); if (pseudo && (s.content === 'none' || s.content === 'normal')) return 0;
    const text = p.map(n => s.getPropertyValue(n)).join('\\u0001'); if (!styles.has(text)) styles.set(text, styles.size + 1); return styles.get(text); };
  let sentStyles = 0;
  window.__live = {
    props,
    // A transition is not told: its length hangs on when the mouse left; its settings are compared with the styles.
    // Every movement that has started since the last look; a finite one is then brought to its end, an endless one stopped at its first moment.
    look(at) {
      for (const a of document.getAnimations()) {
        const e = a.effect; if (!e || !e.target) continue;
        const t = e.getComputedTiming(), endless = t.endTime === Infinity;
        if (!seen.has(a)) { seen.add(a); if (!(a instanceof CSSTransition)) moves.push(at + ' ms ' + path(e.target) + (e.pseudoElement || '') + ' ' + (a.animationName || a.transitionProperty || 'move') + ' ' + JSON.stringify({ duration: t.duration, delay: t.delay, times: String(t.iterations), direction: t.direction, fill: t.fill, easing: e.getTiming().easing, frames: e.getKeyframes().map(({ computedOffset, offset, composite, ...f }) => ({ at: computedOffset, ...f })) })); }
        if (endless) { a.pause(); a.currentTime = 0; } else if (a.playState !== 'finished') a.finish();
      }
    },
    read() {
      const p = props(), drawn = [];
      const walk = e => {
        if (/^(script|style|template|noscript|link|meta)$/.test(e.localName) || !e.checkVisibility()) return;
        const r = e.getBoundingClientRect(), attributes = {};
        for (const a of e.attributes) if (a.name !== 'style') attributes[a.name] = a.value;
        if ('value' in e && /^(input|select|textarea)$/.test(e.localName)) { attributes['(value)'] = String(e.value); attributes['(checked)'] = String(!!e.checked); }
        drawn.push({ path: path(e), box: [r.x + scrollX, r.y + scrollY, r.width, r.height].map(n => Math.round(n * 4) / 4), style: styleOf(e, p), before: styleOf(e, p, '::before'), after: styleOf(e, p, '::after'),
          words: [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data.replace(/\\s+/g, ' ').trim()).filter(Boolean).join(' '), attributes });
        for (const c of e.children) walk(c);
      };
      if (document.body) walk(document.body);
      const fresh = [...styles.keys()].slice(sentStyles); sentStyles = styles.size;
      const started = moves; moves = [];
      return { drawn, fresh, moves: started, wide: document.documentElement.scrollWidth, tall: document.documentElement.scrollHeight };
    },
    tags: () => JSON.stringify({ dataLayer: window.dataLayer, fbq: window.fbq && [...(window.fbq.queue || [])].map(a => [...a]), ttq: Array.isArray(window.ttq) ? window.ttq.map(a => [...a]) : undefined }),
  };
})()`;
const SHOWN = "[data-lg-section]:not([hidden])";
const POPUP = 'dialog[open], [role="dialog"]:not([hidden]), [aria-modal="true"]:not([hidden])';
/** Which screens stand on the page now, and whether a pop-up is open. */
const WHERE = `JSON.stringify([[...document.querySelectorAll('${SHOWN}')].filter(e => e.checkVisibility()).map(e => e.getAttribute('data-lg-index')).join('+'), [...document.querySelectorAll('${POPUP}')].filter(e => e.checkVisibility()).length])`;

const calls = new AsyncLocalStorage<(sent: Sent) => void>();
/** What every offer answers: two made-up offers, at the places where the stored offers read them. */
let offers = "{}";
function answerOf(rows: Record<string, unknown>[]): string {
  let body: any = {};
  const put = (path: string, value: unknown) => {
    const keys = path.replace(/^[{\s]*(response\.)?|[}\s]+$/g, "").replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
    if (!keys.length || keys.some(k => /^(__proto__|constructor|prototype)$/.test(k))) return;
    if (/^\d+$/.test(keys[0]!) && !Array.isArray(body) && !Object.keys(body).length) body = [];
    let at = body;
    keys.forEach((key, i) => {
      if (i === keys.length - 1) { if (at[key] === undefined) at[key] = value; return; }
      if (at[key] === null || typeof at[key] !== "object") at[key] = /^\d+$/.test(keys[i + 1]!) ? [] : {};
      at = at[key];
    });
  };
  for (const row of rows) {
    let parse: { carriers_path?: string; fields?: Record<string, unknown> };
    try { parse = typeof row["carrier_parse_json"] === "string" ? JSON.parse(row["carrier_parse_json"]) : row["carrier_parse_json"] ?? {}; } catch { continue; }
    for (const [name, path] of Object.entries(parse.fields ?? {})) if (typeof path === "string" && path) for (const n of parse.carriers_path ? [0, 1] : [0])
      put(`${parse.carriers_path ? `${parse.carriers_path}.${n}.` : ""}${path}`, name === "bid" ? 5 - n : name === "bid_currency" ? "USD" : name === "click_url" ? `https://offer.example/go/${n + 1}` : name === "carrier_logo" ? `https://offer.example/logo-${n + 1}.png` : `Sample ${name} ${n + 1}`);
  }
  return JSON.stringify(body);
}
let original: typeof fetch | undefined;
/** The server's own calls never leave: written down, answered with made-up offers. */
function holdServerCalls(): void {
  if (original) return;
  original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const note = calls.getStore();
    if (!note) return original!(input, init);
    const url = new URL(input instanceof Request ? input.url : String(input)), body = init?.body ?? (input instanceof Request ? await input.clone().text() : null);
    note({ from: "server", name: `${init?.method ?? "GET"} an outside address`, body: { ...flat({ address: url.origin + url.pathname, query: Object.fromEntries(url.searchParams) }), ...flat(bodyOf(typeof body === "string" ? body : null), "body") } });
    return new Response(offers, { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

let browser: Promise<Browser> | undefined;
export const closeBrowser = async () => { await (await browser)?.close(); browser = undefined; };

export function startSide(code: Code, funnels: Funnels): Side {
  holdServerCalls();
  for (const rows of funnels.tables.values()) for (const id of JSON.stringify(rows).match(ID) ?? []) known.add(id);
  offers = answerOf(funnels.tables.get("leadgen_offer_payload_schemas") ?? []);
  const db = load(funnels), { kv, store } = makeKvStub();
  Object.assign(kv, { getWithMetadata: async () => ({ value: null, metadata: null, cacheStatus: null }), list: async () => ({ keys: [], list_complete: true, cacheStatus: null }) });
  for (const [key, value] of funnels.kv) store.set(key, value);
  const keys = [...JSON.stringify([...funnels.tables.values()]).matchAll(/secret_ref\\*"\s*:\s*\\*"([A-Za-z0-9_]+)/g)].map(m => [m[1]!, "sample"]);
  const bindings = { ...Object.fromEntries(keys), ...env(db), CACHE: kv, EDGE_INNER: "1", IP_HASH_SALT: "sample" };
  return {
    db,
    async walk(entry, width) {
      browser ??= chromium.launch({ args: ["--disable-threaded-animation"] });
      const context = await (await browser).newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, deviceScaleFactor: 1, timezoneId: "UTC", locale: "en-US", isMobile: false });
      const trace: Trace = { props: [], steps: [], sent: [], screens: 0, end: "" }, home = new URL(entry.url);
      const styles: string[] = [""];
      let under = 0, left = "";
      const note = (s: Sent) => { trace.sent.push(s); };
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        page.on("pageerror", e => { note({ from: "script", name: `an error: ${e.name}`, body: { message: plain(e.message) } }); if (process.env.LIVE_DEBUG) console.log(plain(e.stack ?? "")); });
        page.on("dialog", d => { note({ from: "script", name: `a ${d.type()} box`, body: { message: d.message() } }); d.dismiss().catch(() => {}); });
        await page.clock.install({ time: new Date(NOW.getTime() - 3_600_000) });
        await page.clock.pauseAt(NOW);
        await page.addInitScript(INIT);
        const answer = async (request: { url: string; method: string; headers: Record<string, string>; body: string | null; kind: string }) => {
          const url = new URL(request.url);
          if (url.host !== home.host) {
            note({ from: "page", name: `${request.method} an outside address (${request.kind})`, body: { ...flat({ address: url.origin + url.pathname, query: Object.fromEntries(url.searchParams) }), ...flat(bodyOf(request.body), "body") } });
            if (request.kind === "document") left = "it left for an outside address";
            return request.kind === "image" ? { status: 200, headers: { "content-type": "image/svg+xml" }, body: Buffer.from(PICTURE) }
              : { status: 200, headers: { "content-type": request.kind === "document" ? "text/html" : request.kind === "script" ? "text/javascript" : "application/json", "access-control-allow-origin": "*" }, body: Buffer.from(/fetch|xhr|ping/.test(request.kind) ? "{}" : "") };
          }
          if (url.pathname.startsWith("/media/") || request.kind === "image") return { status: 200, headers: { "content-type": "image/svg+xml" }, body: Buffer.from(PICTURE) };
          const later: Promise<unknown>[] = [];
          const res = await calls.run(note, async () => {
            const got = await code.fetch(request.url, { method: request.method, headers: { ...request.headers, cookie: "ko_sid=live-page-layer", "cf-ipcountry": "US" }, body: request.body ?? undefined },
              bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } });
            await Promise.allSettled(later);
            return got;
          });
          const body = Buffer.from(await res.arrayBuffer());
          if (request.method !== "GET" || /fetch|xhr|ping/.test(request.kind)) {
            const sent = bodyOf(request.body) as { events?: Record<string, unknown>[] }, name = `${request.method} ${plain(url.pathname).replace(/\/lg\/(lc|px|config)\/.*/, "/lg/$1/…")}`;
            if (Array.isArray(sent.events)) for (const e of sent.events) note({ from: "page", name: `event ${String(e["event_type"] ?? e["event"] ?? e["name"])}`, body: flat(e) });
            else note({ from: "page", name, body: { ...flat({ query: Object.fromEntries(url.searchParams) }), ...flat(sent, "body"), answer: String(res.status) } });
          }
          return { status: res.status, headers: Object.fromEntries([...res.headers].filter(([k]) => !/^(set-cookie|content-security-policy|content-encoding|content-length)$/i.test(k))), body };
        };
        await context.route("**/*", async route => {
          const r = route.request();
          under++;
          try { await route.fulfill(await answer({ url: r.url(), method: r.method(), headers: r.headers(), body: r.postData(), kind: r.resourceType() })); }
          catch (e) { if (!/closed|canceled|aborted|handled/i.test(String(e))) note({ from: "script", name: "a request that could not be answered", body: { message: plain(String(e).slice(0, 200)) } }); await route.abort().catch(() => {}); }
          finally { under--; }
        });
        let since = 0;
        /** The page's clock goes on by `ms`; before each piece everything asked for has arrived. */
        const go = async (ms: number) => {
          for (let t = 0; t < ms || t === 0; t += 250) {
            for (let i = 0; under > 0; i++) { if (i > 4_000) throw new Error("a request had no answer in 20 s"); await new Promise(r => setTimeout(r, 5)); }
            if (left) return;
            await page.evaluate(`document.fonts.ready.then(() => window.__live?.look(${since}))`).catch(() => {});
            await page.clock.runFor(Math.min(250, Math.max(ms, 1)));
            since += 250;
          }
          await page.evaluate(`window.__live?.look(${since})`).catch(() => {});
        };
        const where = async () => JSON.parse(await page.evaluate(WHERE).catch(() => '["",0]') as string) as [string, number];
        const snap = async (name: string) => {
          if (left) return;
          const got = await page.evaluate("window.__live.read()") as { drawn: (Omit<Drawn, "style" | "before" | "after"> & { style: number; before: number; after: number })[]; fresh: string[]; moves: string[]; wide: number; tall: number };
          styles.push(...got.fresh);
          trace.steps.push({ name, page: { wide: got.wide, tall: got.tall }, moves: got.moves.map(plain), drawn: got.drawn.map(d => ({ ...d, words: plain(d.words), style: styles[d.style]!, before: styles[d.before]!, after: styles[d.after]!,
            attributes: Object.fromEntries(Object.entries(d.attributes).map(([k, v]) => [k, plain(v)])) })) });
        };
        /** Presses the middle of the first of these that can be seen, with the mouse. */
        const press = async (css: string, inside = "document"): Promise<boolean> => {
          const at = await page.evaluate(`(() => { const e = [...${inside}.querySelectorAll(${JSON.stringify(css)})].find(e => e.checkVisibility() && !e.disabled && e.getAttribute('aria-disabled') !== 'true' && e.getBoundingClientRect().width > 0);
            if (!e) return null; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`) as [number, number] | null;
          if (!at) return false;
          await page.mouse.click(at[0], at[1]);
          await page.mouse.move(0, 0);
          return true;
        };
        const CONTINUE = "[data-lg-continue]", BACK = "[data-lg-back]";
        /** Answers every question on the screen: the first choice, or a plain value of the field's own kind. */
        const answerAll = async (name: string) => {
          const at = (await where())[0], count = await page.evaluate(`document.querySelectorAll('${SHOWN} [data-lg-question]').length`) as number;
          for (let i = 0; i < count && !left; i++) {
            const q = `[...document.querySelectorAll('${SHOWN} [data-lg-question]')][${i}]`;
            const kind = await page.evaluate(`(() => { const q = ${q}; if (!q || !q.checkVisibility()) return ''; const c = q.querySelector('[data-lg-choice]'); return c && c.checkVisibility() ? 'choice' : 'field'; })()`) as string;
            if (kind === "choice") {
              await press("[data-lg-choice]", q);
              await go(0);
              await snap(`${name}, answered ${i + 1}`);
            } else if (kind === "field") {
              const all = `[${q}, ...${q}.querySelectorAll('*')].filter(e => e.matches('input, select, textarea'))`, fields = await page.evaluate(`${all}.length`) as number;
              for (let f = 0; f < fields; f++) {
                const field = await page.evaluateHandle(`${all}[${f}]`), e = field.asElement();
                if (!e || !await e.isVisible() || !await e.isEnabled()) continue;
                const about = await e.evaluate(n => { const i = n as unknown as { localName: string; type: string; min: string; max: string; maxLength: number; inputMode: string; autocomplete: string; options?: { value: string; disabled: boolean }[]; name: string };
                  return { tag: i.localName, type: i.type, min: i.min, max: i.max, long: i.maxLength, mode: i.inputMode, auto: i.autocomplete ?? "", options: i.options ? [...i.options].filter(o => o.value && !o.disabled).map(o => o.value) : [] }; });
                if (about.tag === "select") { if (about.options[0]) await e.selectOption(about.options[0]); }
                else if (about.type === "checkbox" || about.type === "radio") await e.click();
                else if (about.type === "range") { await e.focus(); await page.keyboard.press("ArrowRight"); }
                else {
                  const value = about.type === "email" || about.mode === "email" || /email/.test(about.auto) ? "visitor@example.com" : about.type === "tel" || about.mode === "tel" || /tel/.test(about.auto) ? "2015550123" : about.type === "date" ? "1980-05-17"
                    : /postal/.test(about.auto) || about.long === 5 ? "10001" : about.type === "number" || /numeric|decimal/.test(about.mode) ? String(about.min && Number(about.min) > 0 ? Number(about.min) + 1 : 40) : "Sample";
                  await e.click().catch(() => {});
                  await e.fill(value).catch(async () => { await page.keyboard.type(value); });
                  await page.keyboard.press("Tab");
                }
              }
            }
            await go(500);
            if ((await where())[0] !== at) return; // it moved on by itself
          }
        };
        const popup = async (name: string) => {
          if (!(await where())[1]) return;
          await go(1_000);
          await snap(`${name}, pop-up`);
          const box = `[...document.querySelectorAll('${POPUP}')].filter(e => e.checkVisibility()).at(-1)`;
          for (const css of ['[aria-label*="lose" i], [data-l7-close], [class*="close"]', "button", "a"]) {
            if (!(await where())[1] || left) break;
            if (await press(css, box)) await go(1_000);
          }
          if ((await where())[1] && !left) { await page.keyboard.press("Escape"); await go(1_000); }
        };

        await page.goto(entry.url, { waitUntil: "load" });
        trace.props = await page.evaluate("window.__live.props()") as string[];
        const visits = new Map<string, number>();
        for (let n = 1; n <= 80 && !left; n++) {
          since = 0;
          await go(1_000);
          const [here, open] = await where(), name = `screen ${n}`;
          trace.screens = n;
          await snap(name);
          if (open) await popup(name);
          if (left) break;
          const times = (visits.get(here) ?? 0) + 1;
          visits.set(here, times);
          if (times > 3) { trace.end = "it goes round in a circle"; break; }
          // Once back and forward again: the screen before is drawn anew, with its answers.
          if (n > 1 && times === 1 && await press(BACK)) {
            since = 0;
            await go(1_000);
            if ((await where())[0] !== here) {
              await snap(`${name}, back from it`);
              if (!await press(CONTINUE, `(document.querySelector('${SHOWN}')?.closest('#lg-funnel-root') ?? document)`)) await answerAll(`${name}, forward`);
              for (let t = 0; t < 20 && (await where())[0] !== here && !left; t++) await go(500);
              if ((await where())[0] !== here) { trace.end = "it did not come forward again after Back"; break; }
            }
          }
          // A pointer that leaves the page opens what waits for it.
          await page.evaluate("document.dispatchEvent(new MouseEvent('mouseleave', { clientY: -1 })); document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientY: -1 }))");
          await go(300);
          await popup(name);
          // Notices and captions of the page: each opened once, those of the frame on the first screen.
          if (times === 1 && !left) {
            const notes = `[...document.querySelectorAll('details:not([open]) > summary, [role="tooltip"]')].filter(e => (${n === 1} || e.closest('[data-lg-section]')) && (e.localName === 'summary' ? e : e.parentElement).checkVisibility())`;
            for (let i = 0, count = await page.evaluate(`(window.__notes = ${notes}).length`) as number; i < count; i++) {
              const at = await page.evaluate(`(() => { const e = window.__notes[${i}], t = e.localName === 'summary' ? e : e.parentElement; t.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = t.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, e.localName === 'summary' ? 1 : 0]; })()`) as [number, number, number];
              if (at[2]) await page.mouse.click(at[0], at[1]); else await page.mouse.move(at[0], at[1]);
              await go(500);
              await snap(`${name}, notice ${i + 1}`);
              if (at[2]) await page.mouse.click(at[0], at[1]);
              await page.mouse.move(0, 0);
              await go(250);
            }
          }
          const moved = async () => left !== "" || (await where())[0] !== here;
          if (await moved()) continue;
          const asks = await page.evaluate(`document.querySelectorAll('${SHOWN} [data-lg-question]').length > 0`);
          if (asks && await press(CONTINUE)) { // empty: what the page says about it
            await go(500);
            if (await moved()) continue;
            await snap(`${name}, continued empty`);
          }
          await answerAll(name);
          await go(250);
          if (!await moved()) { await snap(`${name}, all answered`); await press(CONTINUE); }
          for (let t = 0; t < 120 && !await moved(); t++) { await go(500); if ((await where())[1]) await popup(`${name}, later`); }
          if (!await moved()) { await snap(`${name}, the end`); trace.end = "it stays on its last screen"; break; }
        }
        if (left) trace.end = left;
        else {
          note({ from: "tag", name: "what the tags were told", body: flat(JSON.parse(await page.evaluate("window.__live.tags()") as string)) });
          await page.goto("about:blank").catch(() => {}); // the last events are sent when a visitor leaves
          for (let i = 0; under > 0 && i < 400; i++) await new Promise(r => setTimeout(r, 5));
        }
        return trace;
      } finally { await context.close(); }
    },
    async stop() { db.close(); code.free(); },
  };
}
