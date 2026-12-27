// T268: an auction's Offer rules, a list that can't be read. Own pieces only: the answers of the list's GET, Funnel and Variant picked without
// load()'s wait for the rows, and what stands under the three pickers. Everything else comes from ./dyn-t249, ./dyn-t257 and ./dyn-t262.
import { EDITOR, type Tab } from "./t39-stage";
import { AUCTION, notWhole, settle, until, type Here, type Page, type World } from "./dyn-t249";
import { list, rest } from "./dyn-t257";

const N = JSON.stringify;
export const LINE = "Not loaded. Reload the page.";
export type Way = "well" | "unread" | "server words" | "html" | "cut" | "{}" | "items {}" | "never";
export interface Given { way: Way; status: number; at: number }

/** Every GET of the rules' list is answered `way`; each one is kept in `given` (status 0 = no answer ever). Register it before the page opens. */
export async function lists(w: World, p: Tab, first: Way = "well") {
  const it = { way: first, given: [] as Given[], held: [] as unknown[], said: (from = 0) => it.given.slice(from).map(g => g.way === "never" ? "never answered" : `${g.status} ${g.way}`).join(", ") || "none" };
  const json = (status: number, body: unknown) => ({ status, contentType: "application/json", body: N(body) });
  await p.route(u => u.origin === EDITOR && /\/rules$/.test(u.pathname), async route => {
    const r = route.request(), u = new URL(r.url()); if (r.method() !== "GET") return route.fallback();
    const way = it.way, one: Given = { way, status: 0, at: Date.now() }; it.given.push(one);
    if (way === "never") { it.held.push(route); return; }
    const send = (o: { status: number; body: string; contentType?: string; headers?: Record<string, string> }) => { one.status = o.status; return route.fulfill(o).catch(() => {}); };
    if (way === "unread") return send(json(500, { items: [] }));
    if (way === "server words") return send(json(500, { error: "Internal Server Error" }));
    if (way === "html") return send({ status: 500, contentType: "text/html", body: "<!doctype html><html><body><h1>500</h1></body></html>" });
    if (way === "{}") return send(json(200, {})); if (way === "items {}") return send(json(200, { items: {} }));
    const reply = await w.s.ask(u.pathname + u.search, { method: "GET", headers: await r.allHeaders() }), body = await reply.text(), headers = Object.fromEntries(reply.headers) as Record<string, string>;
    // "cut": the first letter comes, then the connection breaks (cutReader of dyn-t249, put in by answers())
    return send(way === "cut" ? { status: reply.status, headers: { ...headers, "x-test-cut": "1", "content-length": String(Buffer.byteLength(body)) }, body: body.slice(0, 1) } : { status: reply.status, headers, body });
  });
  return it;
}
export type Lists = Awaited<ReturnType<typeof lists>>;

/** The page opened or loaded again; Quote, Funnel and Variant picked by hand, no wait for any row. Gives back the red words from before Variant. */
export async function pick(h: Here): Promise<string[]> {
  const { p, w } = h, box = (id: string) => p.locator(id).filter({ visible: true });
  if (p.url() === "about:blank") await p.goto(`${EDITOR}/admin/leadgen/auction/${w.auction}/edit?tab=rules&screen=scr-funnel-offer-rules`); else await p.reload();
  await box("#lg-frr-quote").waitFor(); await rest(h, 3000);
  await box("#lg-frr-quote").selectOption(w.quote); await rest(h, 3000);
  await box("#lg-frr-funnel").selectOption({ label: "Fresh start" }); await rest(h, 3000);
  const before = (await facts(p, [])).others; await box("#lg-frr-variant").selectOption({ label: "A" }); return before;
}

/* ---------- what stands under the pickers ---------- */
export interface Facts { count: number; hits: number; red: boolean; under: boolean; above: boolean; hidden: string; tables: number; heads: number; rows: number; add: number; pick: number; others: string[]; between: string[]; below: string[]; grounds: string[]; open: boolean; texts: string[]; span: { left: number; right: number } | null }
/** Puts data-t268-line and data-t249-line on LINE's own element. `before`: red words that stood there already. `between`: words from the pickers down to LINE's
 *  lower edge (without LINE: down to the list), `below`: words from there on. `grounds`: colours on LINE and on the boxes that hold LINE alone, never on one with a picker. */
export async function facts(p: Page, before: string[]): Promise<Facts> {
  const f = await p.evaluate(`(() => {
    const LINE = ${N(LINE)}, before = ${N(before)}, clean = t => (t || "").replace(/\\s+/g, " ").trim(), box = e => e.getBoundingClientRect();
    const seen = e => { const r = box(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
    const q = css => [...document.querySelectorAll(css)].filter(seen), own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
    const red = e => { const m = getComputedStyle(e).color.match(/[\\d.]+/g).map(Number); return m[3] !== 0 && m[0] >= 150 && m[1] <= 90 && m[2] <= 90; };
    const all = q("body *").filter(e => !e.closest("option, script, style, svg")), is = e => clean(e.innerText) === LINE;
    const hits = all.filter(e => is(e) && ![...e.children].some(c => seen(c) && is(c))), e = hits[0];
    for (const x of document.querySelectorAll("[data-t268-line]")) { x.removeAttribute("data-t268-line"); x.removeAttribute("data-t249-line"); }
    if (e) { e.setAttribute("data-t268-line", ""); e.setAttribute("data-t249-line", ""); }
    // its place sideways is read before anything is scrolled to it: scrolling would bring it back from beside the window
    for (let x = e; x; x = x.parentElement) x.scrollLeft = 0;
    const span = e ? { left: box(e).left, right: box(e).right } : null;
    const pickers = ["#lg-frr-quote", "#lg-frr-funnel", "#lg-frr-variant"].map(c => document.querySelector(c)).filter(x => x && seen(x)), low = Math.max(...pickers.map(x => box(x).bottom)), left = Math.min(...pickers.map(x => box(x).left));
    const rows = q("[data-frr-row]"), tables = q("table, [role=table], [role=grid]"), heads = all.filter(x => x.matches("th, [role=columnheader]") || /priority \\(1 = highest\\)/i.test(own(x)));
    const top = Math.min(...[...rows, ...tables, ...heads].map(x => box(x).top)), words = all.filter(x => own(x));
    const mine = x => hits.some(h => h === x || h.contains(x)), edge = (e ? box(e).bottom : top) - 1, part = words.filter(x => !mine(x) && box(x).top >= low - 1 && box(x).left >= left - 24), grounds = [];
    for (let x = e; x && is(x) && !pickers.some(y => x.contains(y)); x = x.parentElement) { const m = getComputedStyle(x).backgroundColor.match(/[\\d.]+/g).map(Number), g = "#" + m.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join(""); if (m[3] !== 0 && g !== "#ffffff") grounds.push(g); }
    return { count: clean(document.body.innerText).split(LINE).length - 1, hits: hits.length, red: !!e && red(e), under: !!e && pickers.length === 3 && box(e).top >= low - 1, above: !!e && box(e).bottom <= top + 1,
      tables: tables.length, heads: heads.length, rows: rows.length, add: q("button, a").filter(x => /^\\+\\s*New rule$/i.test(clean(x.innerText))).length, pick: words.filter(x => /pick a quote/i.test(own(x))).length,
      others: words.filter(x => red(x) && !mine(x) && !(x.closest("[data-frr-row]") && (x.closest("button, a") || /^(active|disabled)$/i.test(own(x)))) && !before.includes(own(x))).map(own),
      between: part.filter(x => box(x).top < edge).map(own), below: part.filter(x => box(x).top >= edge).map(own), grounds,
      open: !!document.querySelector("#lg-frr-name") && seen(document.querySelector("#lg-frr-name")), texts: rows.map(r => clean(r.innerText)), span };
  })()`) as Facts;
  f.hidden = ""; if (f.hits !== 1) return f;
  const at = p.locator("[data-t268-line]"); await at.evaluate((e: any) => { e.scrollIntoView({ block: "nearest" }); }); await settle(p); f.hidden = await notWhole(at); return f;
}
/** Read on the good list: the words that stand between the pickers and the list at all times, without + New rule. */
export const stood = (f: Facts) => f.between.filter(t => !/^\+\s*New rule$/i.test(t));
/** Words between the pickers and LINE that didn't stand there on the good list, or stand there more often now. */
export const added = (f: Facts, old: string[]) => { const left = [...old]; return f.between.filter(t => { const i = left.indexOf(t); if (i < 0) return true; left.splice(i, 1); return false; }); };
const line = (f: Facts): string[] => { const out: string[] = [];
  if (f.count !== 1 || f.hits !== 1) out.push(`LINE stands there ${f.count} times, not once`);
  if (f.hits) { if (!f.red) out.push("LINE isn't red"); if (!f.under) out.push("LINE doesn't stand under the three pickers"); if (f.hits === 1 && f.hidden) out.push(`LINE isn't in sight: ${f.hidden}`); }
  if (f.others.length) out.push(`other red words: ${N(f.others)}`); return out; };
/** THEN of row 1. Empty = right. */
export function firstFaults(f: Facts): string[] { const out = line(f);
  if (f.tables || f.heads || f.rows) out.push(`a table stands there: ${f.tables} tables, ${f.heads} heads, ${f.rows} rows`);
  if (f.add) out.push("+ New rule stands there"); if (f.pick) out.push("'Pick a quote ...' stands there"); return out; }
/** THEN of rows 2 and 3: LINE alone above the list, exactly these rows. */
export const laterFaults = (f: Facts, got: Record<string, number>, want: Record<string, number>): string[] => { const out = line(f);
  if (f.hits && f.rows && !f.above) out.push("LINE doesn't stand above the list"); if (f.open) out.push("the window is open"); return [...out, ...rowFaults(f, got, want)]; };
/** The list read well: exactly these rows, no LINE, no new red words. */
export const wellFaults = (f: Facts, got: Record<string, number>, want: Record<string, number>): string[] => [...f.count ? [`LINE stands there ${f.count} times, not at all`] : [], ...f.others.length ? [`other red words: ${N(f.others)}`] : [], ...rowFaults(f, got, want)];
function rowFaults(f: Facts, got: Record<string, number>, want: Record<string, number>): string[] {
  const total = Object.values(want).reduce((a, b) => a + b, 0); return N(got) === N(want) && f.rows === total ? [] : [`rows: wanted ${N(want)}, ${total} in all, saw ${N(got)}, ${f.rows} in all`]; }

/** Read until it is right, at most `ms`; then once more after 300 ms: what stands there must stay. */
export async function judge(p: Page, before: string[], names: string[], say: (f: Facts, got: Record<string, number>) => string[], ms = 2500) {
  const read = async () => { const f = await facts(p, before), got = await list(p, names); return { f, got, faults: say(f, got) }; };
  await until(p, read, x => !x.faults.length, ms); await p.waitForTimeout(300); return read();
}
export const where = (f: Facts) => `${f.count}${f.hits ? ` ${f.under ? "under the pickers" : "NOT under the pickers"}${f.rows ? f.above ? ", above the list" : ", NOT above the list" : ""}` : ""}`;

/** A right page made by hand from the good list, the same on every version: for the faults planted in the test itself. */
export const standIn = (p: Page, kind: "first" | "later") => p.evaluate(`(() => {
  const seen = e => e.checkVisibility(), row = [...document.querySelectorAll("[data-frr-row]")].find(seen), add = [...document.querySelectorAll("button, a")].filter(e => seen(e) && /^\\s*\\+\\s*New rule\\s*$/i.test(e.innerText));
  let list = row.closest("table") || row.parentElement; const e = document.createElement("p"); e.textContent = ${N(LINE)};
  while (list.parentElement && /auto|scroll|hidden/.test(getComputedStyle(list.parentElement).overflowX) && !list.parentElement.querySelector("#lg-frr-variant")) list = list.parentElement;
  e.setAttribute("style", "color:#c0392b;font:600 11.5px/17px Inter;margin:0;padding:0;background:none;border:0;text-align:left;text-transform:none;letter-spacing:normal"); list.before(e);
  if (${N(kind)} === "first") { list.style.setProperty("display", "none", "important"); for (const b of add) b.style.setProperty("display", "none", "important");
    const low = e.getBoundingClientRect().bottom; let root = e.parentElement; while (!root.querySelector("#lg-frr-variant")) root = root.parentElement;
    for (const x of [...root.querySelectorAll("*")]) if (x !== e && !x.contains(e) && seen(x) && x.getBoundingClientRect().top >= low - 1) x.style.setProperty("display", "none", "important"); }
})()`);
export const TOP = ["Back", AUCTION, "Save"].join();
