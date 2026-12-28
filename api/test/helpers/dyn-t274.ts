// T274: an auction's Offer rules, a NEW rule whose Save answers late or never. Own pieces only: the POST kept until GO and then answered well, cut
// off, answered 500 or broken off before the server; two clicks before anything is answered; the judges of the rows.
// Everything else comes from ./dyn-t249, ./dyn-t257, ./dyn-t262 and ./dyn-t268.
import { EDITOR } from "./t39-stage";
import { WINDOW, check, inWindow, nameBox, reds, row, settle, until, type Page, type World } from "./dyn-t249";
import { LINES, cameIn, lineFaults, listFaults, newRule, rest, view, type View } from "./dyn-t257";
import { RED, cancel, kept, saveRule, stored, type Open } from "./dyn-t262";

const N = JSON.stringify;
export type End = "well" | "lost" | "error" | "none";

/** Put on the open page, so it is asked before the helpers' own routes. `end`: how the next POST of a rule ends. `hold`: it waits before the server for `go()`.
 *  `gate`: while it is set, no request of the rules goes on. */
export async function net(o: Open) {
  const { p, h, w } = o, n = { end: "well" as End, hold: false, held: false, go: () => {}, gate: null as Promise<void> | null };
  await p.route(u => u.origin === EDITOR && /\/rules(\/[^/]+)?$/.test(u.pathname), async route => {
    const r = route.request(), u = new URL(r.url()); await n.gate;
    if (r.method() !== "POST" || !/\/rules$/.test(u.pathname)) return route.fallback();
    const end = n.end; n.end = "well";
    if (n.hold) { n.hold = false; const go = new Promise<void>(d => { n.go = d; }); n.held = true; o.say("held"); await go; o.say("GO"); }
    if (end === "none") {
      await route.abort("connectionreset"); const e = h.log.filter(e => e.method === "POST" && !e.status).at(-1); if (e) e.status = -1; o.say("POST broken off, not stored"); return;
    }
    if (end === "error") {
      const reply = await w.s.ask(u.pathname + u.search, { method: "POST", headers: await r.allHeaders(), body: r.postData() ?? "" }); await reply.text(); o.say(`stored ${reply.status}, answered 500`);
      await route.fulfill({ status: 500, contentType: "application/json", body: N({ error: "Internal Server Error" }) }).catch(() => {}); return;
    }
    if (end === "lost") o.a.way = "lost";
    await route.fallback();
  });
  return n;
}
export type Net = Awaited<ReturnType<typeof net>>;

/** + New rule with this name, Save rule; with `hold` the POST waits before the server. */
export async function press(o: Open, n: Net, name: string, end: End, hold = false) {
  const { p, w } = o, was = stored(w); await newRule(p); await nameBox(p).fill(name); await send(o, n, end, hold);
  if (hold) check(stored(w) === was, "set-up: nothing is stored while the POST is held", stored(w));
}
/** Save rule in the window that stands there. */
export async function send(o: Open, n: Net, end: End, hold = false) {
  const { p, h } = o, from = h.writes().length; n.end = end; n.hold = hold; n.held = false; await saveRule(p); o.say("Save rule");
  if (hold) { await until(p, () => n.held, Boolean, 6000); check(n.held, "set-up: the POST is held", o.log()); return; }
  await answered(o, from);
}
export async function answered(o: Open, from: number) {
  const all = await until(o.p, () => o.h.writes().slice(from), l => l.length > 0 && l.every(e => e.status !== 0), 6000);
  check(all.length && all.every(e => e.status), "set-up: the request has its end", o.log());
}
export async function go(o: Open, n: Net) { const from = o.h.writes().length - 1; n.go(); await answered(o, from); await rest(o.h); }
/** SLOW, Cancel while the POST is held, GO: lost or never stored. */
export async function late(o: Open, n: Net, name: string, end: End) {
  await press(o, n, name, end, true); await cancel(o); check(!kept(o.w).some(r => r.rule_name === name), "set-up: Cancel comes before the store", stored(o.w)); await go(o, n);
  check(kept(o.w).filter(r => r.rule_name === name).length === (end === "none" ? 0 : 1), "set-up: what the server did with the POST", [end, stored(o.w)]);
}

/** Save rule twice, back to back: nothing of the rules is answered or read before the second click is done. */
export async function twice(o: Open, n: Net): Promise<number> {
  const { p } = o; let open = () => {}, clicks = 0, at: { x: number; y: number; width: number; height: number } | null = null; n.gate = new Promise<void>(d => { open = d; });
  for (let i = 0; i < 2; i++) {
    if (await inWindow(p, "Save rule").count() === 1) at = await inWindow(p, "Save rule").boundingBox() ?? at; // the button may have moved with the red words, or say something else while it works
    if (at) { await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2); clicks++; }
  }
  o.say(`${clicks} clicks on Save rule`); await p.waitForTimeout(200); n.gate = null; open(); return clicks;
}

/* ---------- the judges: empty = right ---------- */
/** How far the window's boxes are scrolled; with `to` they are scrolled first. */
export const scrolled = (p: Page, to = -1) => p.evaluate(`(() => { const win = [...document.querySelectorAll(${N(WINDOW)})].find(e => e.checkVisibility()); if (!win) return "no window";
  return [win, ...win.querySelectorAll("*")].filter(e => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)).map(e => { if (${to} >= 0) e.scrollTop = ${to}; return Math.round(e.scrollTop); }).join(); })()`) as Promise<string>;
/** The window after the good answer: Edit rule, the typed words, the caret, the scroll place, no red words. */
export function staysFaults(v: View, was: View, name: string): string[] {
  if (!v.open) return [`the window closed, the typed name "${name}" is lost`];
  const out: string[] = [], more = cameIn(v, was);
  if (v.title !== "Edit rule") out.push(`the window's title is "${v.title}", not "Edit rule"`);
  if (v.name !== name) out.push(`the name box holds "${v.name}", the typed "${name}" is lost`);
  if (!v.focus || v.caret !== was.caret) out.push(`the caret stood at ${was.caret}, now focus ${v.focus}, caret ${v.caret}`);
  if (more.length) out.push(`words came into the window: ${N(more)}`);
  return out;
}
/** Winter and No renters as they were, and beside them exactly these names. */
export function storeFaults(w: World, names: string[]): string[] {
  const out: string[] = [], got = kept(w).map(r => r.rule_name); if (N(got) !== N(["Winter", "No renters", ...names])) out.push(`stored: Winter, No renters${names.map(n => ", " + n).join("")} wanted, saw ${got.join(", ") || "nothing"}`);
  if (N(w.one(w.winter)) !== N(w.first.winter) || N(w.one(w.renters)) !== w.first.renters) out.push(`Winter and No renters aren't as they were: ${stored(w)}`); return out;
}
const mine = (names: string[]) => ({ Winter: 1, "No renters": 1, Spring: names.filter(n => n === "Spring").length, "Spring two": names.filter(n => n === "Spring two").length });
export const rowsFaults = (p: Page, names: string[], when: string) => listFaults(p, mine(names), when, 2 + names.length);
/** No window, no red words above the list or anywhere outside a row. */
export async function calmFaults(p: Page, outside: string[]): Promise<string[]> {
  const v = await until(p, () => view(p, outside), v => !v.open && !v.outside.length, 2000), out: string[] = [];
  if (v.open) out.push(`the window still stands there: ${v.title}, "${v.name}", red ${N(v.inside.filter(x => x.red).map(x => x.text))}`);
  if (v.outside.length) out.push(`red words outside the window: ${N(v.outside.map(x => x.text))}`); return out;
}
/** RED once, above the list, in sight. */
export async function redFaults(p: Page, outside: string[], when: string): Promise<string[]> {
  const v = await view(p, outside, true); if (await p.locator(LINES).count() === 1) { await p.locator(LINES).evaluate((e: any) => { e.scrollIntoView({ block: "nearest" }); }); await settle(p); }
  const out = await lineFaults(p, outside); if (!out.length && v.outside[0]!.text !== RED) out.push(`the red line says "${v.outside[0]!.text}", not "${RED}"`); return out.map(x => `${when}: ${x}`);
}
/** Place for place what stands there: window, red words, store, list. */
export async function stands(o: Open): Promise<string> {
  const v = await view(o.p), rows = (await o.p.locator("[data-frr-row]").filter({ visible: true }).allInnerTexts()).map(x => x.replace(/\s+/g, " ").trim().slice(0, 50));
  return `window: ${v.open ? `${v.title}, "${v.name}"` : "none"} | red: ${N(await reds(o.p))} | stored: ${stored(o.w)} | list: ${rows.join(" / ")}`;
}
export const inSight = async (p: Page, name: string) => { const at = row(p, name).first(); if (await at.count()) { await at.evaluate((e: any) => { e.scrollIntoView({ block: "center" }); }); await settle(p); } };
