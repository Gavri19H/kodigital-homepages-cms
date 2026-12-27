import type { Page, Request } from "playwright";
import { API } from "./t02-nothing-lost";
import { WINTER, fill, js, until } from "./dyn-t128-page";
import { picture } from "./cms-design";

export const LINE = "Changed in another window. Copy your change, reload, then save again.";
export const priority = (p: Page, value: number) => fill(p, "T128.field(/^Priority/)", String(value), "Priority");
export const trial = { timeout: 65_000 };

export function check(ok: unknown, what: string, saw: unknown): asserts ok {
  if (!ok) throw new Error(what + " — saw " + JSON.stringify(saw));
}
export async function withEvidence(p: Page, name: string, body: () => Promise<void>) {
  try { await body(); }
  catch (e) { await picture(p, "red-" + name); throw e; }
}

// Keep reads too. In particular a retry or a background refresh must not
// replace a stale editor's revision after the browser received a refusal.
export function requests(p: Page) {
  type Entry = { method: string; path: string; body: string | null; match?: string; status?: number };
  const log = new Map<Request, Entry>();
  p.on("request", r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith(API) && !/\/preview\b/.test(u.pathname))
      log.set(r, { method:r.method(), path:u.pathname, body:r.postData(), match:r.headers()["if-match"] });
  });
  p.on("response", r => { const entry = log.get(r.request()); if (entry) entry.status = r.status(); });
  const all = () => [...log.values()];
  let frozen: number | undefined;
  function quiet() {
    if (frozen !== undefined) check(log.size === frozen, "request after 412 before the next press", all().slice(frozen));
  }
  async function send(press: () => Promise<unknown>, conflict = false) {
    quiet();
    frozen = undefined;
    const start = log.size;
    await press();
    const writes = () => all().slice(start).filter(x => x.method !== "GET");
    const done = await until(p, writes, list => list.some(x => x.status));
    const one = done[0], status = one?.status;
    check(done.length === 1 && status && (conflict ? status === 412 : status >= 200 && status < 300),
      conflict ? "expected one 412" : "expected one stored change", all().slice(start));
    if (conflict) frozen = all().indexOf(one!) + 1;
    await p.waitForTimeout(400);
    quiet();
  }
  return { send, quiet, resume() { quiet(); frozen = undefined; } };
}

export type Place = "edit" | "card" | "first";
export async function output(p: Page, place: Place, name = WINTER) {
  return js<{ lines:number; local:boolean; red:string[]; draft:string[]; text:string }>(p, `(() => {
    const t=T128, line=${JSON.stringify(LINE)}, hits=t.at(line), place=${JSON.stringify(place)};
    const root=place==="edit"? t.panel() : place==="card"? t.card(${JSON.stringify(name)},[${JSON.stringify(name)}]) : t.q("[data-funnel-col]")[0];
    const red=t.q("body *").filter(e=>!e.closest("option,script,style") && t.own(e) && t.rgb(getComputedStyle(e).color)==="#c0392b").map(t.own);
    return {lines:document.body.innerText.replace(/\\s+/g," ").split(line).length-1,
      local:!!root && hits.length===1 && (place==="first"? t.box(hits[0]).bottom<=t.box(root).top+1 : root.contains(hits[0])),
      red,draft:[t.field(/^Rule name/)?.value,t.field(/^Priority/)?.value], text:root?.innerText || document.body.innerText};
  })()`);
}
export async function refused(p: Page, place: Place, before: string[], draft?: string, name = WINTER) {
  const saw = await until(p, () => output(p, place, name), o => o.lines > 0, 1800);
  const kept = !draft || saw.draft[/^\d+$/.test(draft) ? 1 : 0] === draft;
  check(saw.lines === 1 && saw.local && saw.red.filter(x => x === LINE).length === 1 &&
    saw.red.every(x => x === LINE || before.includes(x)) && kept, "one LINE in " + place + (draft ? ", keeping " + draft : ""), saw);
}
export async function clear(p: Page, before: string[] = []) {
  const saw = await output(p, "first");
  check(saw.lines === 0 && saw.red.every(x => before.includes(x)), "no LINE or new red words", saw);
}
