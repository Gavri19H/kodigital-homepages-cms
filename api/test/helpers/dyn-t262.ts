// T262: an auction's Offer rules, the person's own Save whose answer got lost. Own pieces only: the list's answers held, the press held until
// Cancel is done, a row found by its rule's id. World, page, windows and cut answers come from ./dyn-t249 and ./dyn-t257.
import { exactWait } from "./page-ready";
import { EDITOR, type Tab } from "./t39-stage";
import { LINE, answers, check, here, inWindow, nameBox, row, short, until, type Here, type Page, type Rule, type World } from "./dyn-t249";
import { listFaults, rest, view } from "./dyn-t257";

const N = JSON.stringify;
export const RED = "Network error saving the rule.";
const isPress = (m: string, path: string) => m === "PATCH" && /\/rules\/[^/]+$/.test(path) || m === "POST" && /\/rules$/.test(path);

/** The auction's page. `c.list`: from now on each answer of the list's GET waits 1.5 s (`c.apart`: and comes at least 1.1 s after the one before;
 *  the first one also waits for `c.first`). `c.hold`: the next press waits, before the server sees it, for `c.go()`.
 *  `c.drop`: the connection breaks on the next request of this kind, the server never sees it (status -1 in the log). */
export async function open(w: World, width: number) {
  const t0 = Date.now(), order: { what: string; at: number }[] = [], say = (what: string) => { order.push({ what, at: Date.now() - t0 }); };
  const c = { list: false, apart: false, first: null as Promise<void> | null, asked: 0, waiting: 0, out: [] as number[], chain: Promise.resolve(), hold: false, held: false, go: () => {}, cut: 0, drop: "" as "" | "PATCH" | "DELETE" };
  let a!: Awaited<ReturnType<typeof answers>>;
  const h = await here(w, width, async (p: Tab) => {
    a = await answers(w.s, p, isPress);
    await p.route(u => u.origin === EDITOR && /\/rules$/.test(u.pathname), async route => {
      const r = route.request(), u = new URL(r.url()); if (r.method() !== "GET" || !c.list) return route.fallback();
      const n = ++c.asked, came = Date.now(), before = c.chain; let done = () => {}; c.chain = new Promise<void>(d => { done = d; }); c.waiting++; say(`list ${n} asked`);
      const reply = await w.s.ask(u.pathname + u.search, { method: "GET", headers: await r.allHeaders() }), text = await reply.text(); // read now, only its way back is slow
      if (c.apart) { if (n === 1) await c.first; await before; }
      const wait = Math.max(came + 1500, c.apart && c.out.length ? c.out.at(-1)! + 1100 : 0) - Date.now(); if (wait > 0) await new Promise(d => setTimeout(d, wait));
      c.out.push(Date.now()); c.waiting--; say(`list ${n} answered`); done();
      await route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body: text }).catch(() => {});
    });
    await p.route(u => u.origin === EDITOR, async route => {
      if (!c.hold || !isPress(route.request().method(), new URL(route.request().url()).pathname)) return route.fallback();
      c.hold = false; const go = new Promise<void>(d => { c.go = d; }); c.held = true; say("held"); await go; await route.fallback();
    });
    await p.route(u => u.origin === EDITOR, async route => {
      const kind = route.request().method(); if (!c.drop || kind !== c.drop) return route.fallback();
      c.drop = ""; say(`${kind} broken off, not stored`); await route.abort("connectionreset"); const e = h.log.filter(e => e.method === kind).at(-1); if (e) e.status = -1;
    });
    p.on("response", r => { if (r.headers()["x-test-cut"]) { say(`stored ${r.status()}`); say("cut"); c.cut++; } });
  });
  await h.load();
  // LINE seen for a moment counts too: read about 16 times a second.
  await h.p.evaluate(`(() => { window.__t262line = 0; window.__t262watch = setInterval(() => { if (document.body.innerText.replace(/\\s+/g, " ").includes(${N(LINE)})) window.__t262line++; }, 60); })()`);
  return { w, h, a, c, p: h.p, order, say, log: () => order.map(o => `${(o.at / 1000).toFixed(2)} ${o.what}`).join(", ") };
}
export type Open = Awaited<ReturnType<typeof open>>;
export const lineSeen = (p: Page) => p.evaluate("window.__t262line") as Promise<number>;
export const unwatch = (p: Page) => p.evaluate("clearInterval(window.__t262watch)");
export const saveRule = (p: Page) => inWindow(p, "Save rule").click();
export const windowGone = async (p: Page) => !await until(p, () => nameBox(p).isVisible(), v => !v, 3000);
export async function cancel(o: Open) { await inWindow(o.p, "Cancel").click(); check(await windowGone(o.p), "set-up: Cancel closes the window", (await view(o.p)).title); o.say("Cancel"); }

/** Save rule, stored, its answer cut off; with `held` Cancel is done before the server sees the press, and the log proves the order. */
export async function lostSave(o: Open, held: boolean) {
  const { a, c, p, w } = o, was = N(w.rules()), from = o.order.length; a.way = "lost"; c.hold = held; await saveRule(p);
  if (held) {
    await until(p, () => c.held, Boolean, 6000); check(c.held, "set-up: the press is held", o.log());
    await cancel(o); check(N(w.rules()) === was, "set-up: nothing is stored while the press is held", w.rules().map(short)); await p.waitForTimeout(200); c.go();
  }
  await until(p, () => c.cut, Boolean, 6000); const of = o.order.slice(from).map(x => x.what).filter(x => !x.startsWith("list"));
  check(c.cut === 1 && N(w.rules()) !== was && N(of.map(x => x.split(" ")[0])) === N(held ? ["held", "Cancel", "stored", "cut"] : ["stored", "cut"]), "set-up: stored, then its answer cut off", [of, w.rules().map(short)]);
  if (!held) await until(p, async () => (await view(p)).inside.some(x => /not confirmed/i.test(x.text)), Boolean, 1200); else await p.waitForTimeout(150);
}

/** The visible row that carries this rule's id; brought into sight, the middle of its Edit. */
const spot = (id: string) => `(() => { const rows = [...document.querySelectorAll("[data-frr-row]")].filter(r => r.checkVisibility()), r = rows.find(r => r.outerHTML.includes(${N(id)}));
  if (!r) return { why: "no row with the id " + ${N(id)} + ": " + rows.map(r => r.outerHTML.replace(/\\s+/g, " ").slice(0, 160)).join(" / ") };
  const b = [...r.querySelectorAll("button, a")].find(b => b.checkVisibility() && /^\\s*Edit\\s*$/.test(b.innerText)); if (!b) return { why: "no Edit in the row: " + r.innerText.replace(/\\s+/g, " ") };
  b.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }); const q = b.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2, on = document.elementFromPoint(x, y);
  return b.contains(on) ? { x, y, why: "" } : { why: "Edit is covered by " + (on ? on.outerHTML.slice(0, 120) : "nothing") }; })()`;
export interface Opened { open: boolean; dead: number; name: string; first: string; ms: number; waiting: number; between: number; why: string }
/** Edit in the rule's row about every 250 ms, at most 5 s, until its window stands there. */
export async function pressEdit(o: Open, id: string): Promise<Opened> {
  const { p, c } = o, start = Date.now(), out: Opened = { open: false, dead: 0, name: "", first: "", ms: 0, waiting: 0, between: 0, why: "" }; let presses = 0;
  while (Date.now() - start < 5000 * (process.env.GITHUB_ACTIONS === "true" ? 3 : 1) && !out.open) {
    const at = await p.evaluate(spot(id)) as { x: number; y: number; why: string }, since = Date.now(), between = c.out.length === 1 && c.waiting > 0;
    if (at.why) out.why = at.why; else { await p.mouse.click(at.x, at.y); presses++; if (between) out.between++; }
    do { if (await nameBox(p).isVisible()) { out.open = true; break; } await exactWait(p, 40); } while (Date.now() - since < 250);
  }
  out.dead = presses - (out.open ? 1 : 0); out.ms = Date.now() - start; out.waiting = c.waiting; check(presses, "set-up: Edit in the row can be pressed", out.why);
  if (out.open) { out.first = await nameBox(p).inputValue(); await p.waitForTimeout(300); out.name = await nameBox(p).inputValue(); }
  o.say(out.open ? `Edit opened "${out.first}" after ${out.dead} dead presses, ${c.waiting} list answers still on their way` : `Edit never opened, ${out.dead} dead presses`); return out;
}

/* ---------- the store, the list, the requests ---------- */
export const kept = (w: World) => w.rules().filter(r => !r.deleted_at && !/deleted|archived/.test(r.status)) as Rule[];
export const stored = (w: World) => kept(w).map(short).join(" / ") || "nothing";
export const asked = (h: Here) => h.writes().map(e => `${e.method} ${/"rule_name":"([^"]*)"/.exec(e.body ?? "")?.[1] ?? ""} ${e.status > 0 ? e.status : "no answer"}`).join(", ") || "none";
const NAMES = ["Winter", "Winter two", "Winter three", "No renters", "Renters two", "Autumn"];
/** The list shows the store: each name as often, each row with its Priority, not one row more. */
export async function listIsStore(p: Page, w: World): Promise<string[]> {
  const all = kept(w), want: Record<string, number> = {}; for (const n of NAMES) want[n] = all.filter(r => r.rule_name === n).length;
  const out = await listFaults(p, want, "against the store", all.length); if (out.length) return out;
  for (const r of all) { const words = (await row(p, r.rule_name).innerText()).replace(/\s+/g, " "); if (!new RegExp(`(?<![\\d.:])${r.priority}(?![\\d.:])`).test(words)) out.push(`the list against the store: ${r.rule_name}'s row doesn't show Priority ${r.priority}: ${words}`); }
  return out;
}
export const tagFaults = (h: Here) => h.writes().filter(e => e.method !== "POST" && (!e.match || e.match.includes("*"))).map(e => `${e.method} ${e.match ? "with a star" : "without If-Match"}`);
