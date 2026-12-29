// T271: Save on top with a typed reading of the reply: its requests recorded, held or refused, the boxes, the store and the one sentence read.
// Written blind, from the order. The world is T253's; versions, the box and the reload are T267's.
import type { Page } from "playwright";
import { click, until } from "./dyn-t03-rows";
import { look, PRESS, settle, where, type Here, type World } from "./dyn-t253";
import { partnerKey, versions } from "./dyn-t267";

// T346.4.4 gives the empty reading one sentence, including when Save sends it with the offer.
export const SENTENCE = "Reading the reply: map at least one field.", AT_TOP = SENTENCE;
export const KEY = '[data-parse-field="provider_id"] [data-parse-input]', LONGEST = 19_000;
const N = JSON.stringify, nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export const wait = async (good: () => boolean | Promise<boolean>, ms: number) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await good()) return true; await nap(30); } return good(); };

/* ---------- the QUESTION ---------- */
export interface Ask { seen: string[]; answer: "stay" | "accept" }
/** The kit's page accepts every dialog by itself: that listener goes, each question is counted and answered as `answer` says. */
export function questions(p: Page): Ask {
  const ask: Ask = { seen: [], answer: "stay" }; p.removeAllListeners("dialog");
  p.on("dialog", d => { ask.seen.push(d.type()); (ask.answer === "accept" ? d.accept() : d.dismiss()).catch(() => {}); });
  return ask;
}
/** A reload whose question is accepted: what was asked, and whether a new page came. */
export async function reloadAccept(p: Page, ask: Ask): Promise<{ asked: string[]; gone: boolean }> {
  const from = ask.seen.length; ask.answer = "accept";
  const came = p.waitForEvent("load", { timeout: 10_000 }).then(() => true, () => false); p.reload({ timeout: 10_000 }).catch(() => {});
  const gone = await came; ask.answer = "stay"; return { asked: ask.seen.slice(from), gone };
}

/* ---------- the requests ---------- */
type Obj = Record<string, any>;
export type Kind = "offer" | "version";
export interface Req { kind: Kind; zip: string; key: string; body: string; status: number }
export interface Wire { reqs: Req[]; story: string[]; loads: () => number; held: (k: Kind) => number; late: () => boolean; letGo: (k?: Kind) => void; of: (k: Kind) => Req[] }
const parsed = (v: unknown): Obj => { try { return (typeof v === "string" ? JSON.parse(v) : v) ?? {}; } catch { return {}; } };
const kindOf = (method: string, url: string): Kind | null => { const path = new URL(url).pathname;
  return method === "POST" && /\/payload-schemas$/.test(path) ? "version" : /^(PATCH|PUT)$/.test(method) && /\/offers\/[^/]+$/.test(path) ? "offer" : null; };
/** Records the offer's and the version's sends. `hold`: those wait for letGo. `refuse`: the first POST of a version is answered by the test. */
export async function wire(p: Page, plan: { hold?: Kind[]; refuse?: { status: number; error: string } } = {}): Promise<Wire> {
  const reqs: Req[] = [], story: string[] = [], of = new Map<unknown, Req>(), count = { offer: 0, version: 0 }, open = new Set<Kind>(), waiting: { kind: Kind; go: () => void }[] = [];
  let loads = 0, late = false, refuse = plan.refuse; p.on("load", () => { loads++; story.push("page loaded"); });
  p.on("request", r => { const kind = kindOf(r.method(), r.url()); if (!kind) return; const body = r.postData() ?? "", b = parsed(body);
    const e: Req = { kind, zip: String((parsed(b.schema_json).root?.children as Obj[] | undefined)?.find(k => k.name === "zip")?.label ?? ""), key: String(parsed(b.carrier_parse_json).fields?.provider_id ?? ""), body, status: 0 };
    reqs.push(e); of.set(r, e); story.push(`${kind} sent`); });
  p.on("response", r => { const e = of.get(r.request()); if (e) { e.status = r.status(); story.push(`${e.kind} ${e.status}`); } });
  await p.route(u => /\/offers\/[^/]+(\/payload-schemas)?$/.test(u.pathname), async route => {
    const r = route.request(), kind = kindOf(r.method(), r.url()); if (!kind) return route.fallback();
    if (kind === "version" && refuse) { const say = refuse; refuse = undefined; return route.fulfill({ status: say.status, contentType: "application/json", body: N({ error: say.error }) }).catch(() => {}); }
    if (plan.hold?.includes(kind) && !open.has(kind)) { count[kind]++; story.push(`${kind} held`);
      await new Promise<void>(done => { const t = setTimeout(() => { late = true; done(); }, LONGEST); waiting.push({ kind, go: () => { clearTimeout(t); done(); } }); }); }
    await route.fallback().catch(() => {});
  });
  const letGo = (k?: Kind) => { for (const one of k ? [k] : ["offer", "version"] as Kind[]) { if (!open.has(one) && count[one]) story.push(`${one} let go`); open.add(one); waiting.filter(x => x.kind === one).forEach(x => x.go()); } };
  return { reqs, story, loads: () => loads, held: k => count[k], late: () => late, letGo, of: k => reqs.filter(e => e.kind === k) };
}

/* ---------- typing and pressing ---------- */
/** Here and Partner key as the row names them, nothing pressed; stands on What it sends with zip open. */
export async function typed(h: Here, zip: string | null, key: string | null) { if (zip !== null) await h.type(zip); if (key !== null) await partnerKey(h.p, key); await h.zip(); }
const refusedSeen = (p: Page) => p.evaluate(`[...document.querySelectorAll("body *")].some(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && /Could not save/.test(n.data)))`).then(Boolean, () => false);
/** One press on Save on top, until the page has loaded anew, or has refused. Says what came; "off" when the button can't be pressed. */
export async function top(h: Here, wr: Wire): Promise<string> {
  const it = h.p.locator(PRESS.a).filter({ visible: true }).first(), from = wr.reqs.length, was = wr.loads();
  if (!await wait(() => it.isEnabled().catch(() => false), 2000)) return "off";
  const before = await refusedSeen(h.p); await it.click({ timeout: 5000 }); await h.p.mouse.move(2, 2);
  const mine = () => wr.reqs.slice(from), refused = async () => mine().some(e => e.status >= 300) || !before && await refusedSeen(h.p);
  const ended = await wait(async () => wr.loads() > was || await refused(), 9000);
  if (wr.loads() > was) { await h.p.waitForLoadState("load"); await settle(h.p); }
  else if (ended) { await wait(async () => (await refusedSeen(h.p) || (await look(h.p)).count > 0) && await it.isEnabled().catch(() => false), 3000); await settle(h.p); }
  return `${mine().map(e => `${e.kind} ${e.status}`).join(", ") || "nothing sent"}; ${wr.loads() > was ? "page loaded anew" : ended ? "refused" : "neither loaded nor refused in 9 s"}`;
}

/* ---------- what the boxes show ---------- */
export async function openReply(p: Page) {
  const key = p.locator(KEY).first(), tab = await key.locator("xpath=ancestor::*[@data-insp-tab][1]").getAttribute("data-insp-tab").catch(() => null);
  if (tab) await until(p, p.locator(`[data-insp-tab="${tab}"]`).first(), () => click(p, `[data-insp-tab-btn="${tab}"]`));
  for (const d of await key.locator("xpath=ancestor::details").all()) if (await d.getAttribute("open") === null) await d.locator(":scope > summary").click();
  await key.waitFor(); return key;
}
/** zip's Field label and Partner key, each read in its visible box; ends on What it sends with zip open. */
export async function boxes(h: Here): Promise<string[]> { await h.zip(); const zip = await h.kept(), key = await (await openReply(h.p)).inputValue(); await h.zip(); return [zip, key]; }
/** city's Field label: the last visible Field label once city is opened. */
export async function cityBox(h: Here, want: string): Promise<string> { await h.zip(); await click(h.p, '[data-pb-select="city"]');
  const last = h.p.locator('[data-pb-field="label"]').filter({ visible: true }).last(); await wait(async () => await last.inputValue().catch(() => "") === want, 2000); return last.inputValue(); }

/* ---------- the store ---------- */
export const lastOf = (w: World) => versions(w).at(-1)!.v;
export const newer = (w: World, last: number) => versions(w).filter(v => v.v > last).map(({ zip, key, used }) => ({ zip, key, used }));

/* ---------- the sentence ---------- */
export interface Said { words: string; side: string; px: number }
/** Every place where the sentence can be read now: in the tab of Reading the reply, or outside of it (Save on top). Marked data-t271 for measuring. */
export async function sentences(p: Page): Promise<{ top: Said[]; reply: Said[] }> {
  const l = await look(p), all = await p.evaluate(`(() => { const S = ${N(SENTENCE)}, tidy = t => (t || "").replace(/\\s+/g, " ").trim(), pane = document.querySelector(${N(KEY)})?.closest("[data-insp-tab]");
    document.querySelectorAll("[data-t271]").forEach(e => e.removeAttribute("data-t271"));
    const hits = [], visible = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    // A contents wrapper has no box. Pass a match through it, so an outer
    // box never repeats the text (even a transparent child's innerText).
    function visit(e) {
      if (e.matches("script,style,template")) return false;
      let below = false;
      for (const child of e.children) if (visit(child)) below = true;
      if (below) return true;
      if (!tidy(e.innerText).includes(S) || getComputedStyle(e).display === "contents") return false;
      if (visible(e)) hits.push(e);
      return true;
    }
    for (const e of document.body.children) visit(e);
    return hits.map(e => { const place = pane && pane.contains(e) ? "reply" : "top";
      if (tidy(e.innerText) === S && place === "top" && visible(e.parentElement) && tidy(e.parentElement.innerText) === "Could not save: " + S) e = e.parentElement;
      e.setAttribute("data-t271", place); const r = e.getBoundingClientRect(); return { place, words: tidy(e.innerText), box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }; }); })()`) as { place: "top" | "reply"; words: string; box: NonNullable<typeof l.line> }[];
  const of = (place: string) => all.filter(a => a.place === place).map(a => { const at = where({ ...l, line: a.box }, "a"); return { words: a.words, side: at.side, px: at.px }; });
  return { top: of("top"), reply: of("reply") };
}
/** What is wrong with the sentence at one place; [] = once, in its words, at Save on top or in Reading the reply. */
export async function sentenceSays(p: Page, place: "top" | "reply"): Promise<string[]> {
  const all = (await sentences(p))[place], one = all[0]; if (all.length !== 1) return [`the sentence stands ${all.length} times ${place === "top" ? "at Save on top" : "in Reading the reply"}`];
  const bad: string[] = [], want = place === "top" ? AT_TOP : SENTENCE; if (one!.words !== want) bad.push(`its words: ${one!.words}`);
  if (place === "top" && (one!.side === "elsewhere" || one!.px > 60)) bad.push(`it isn't at Save on top: ${one!.side} ${one!.px} px`);
  return bad;
}
