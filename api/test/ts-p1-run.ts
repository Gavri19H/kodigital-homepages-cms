// One part or screen: change, save, load again, compare. A flag is narrowed down until it names one field.
import { inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { parts, sample, controls, typeMap } from "./helpers/catalogue-edits";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { EDITOR, type Host, type Obj, type Row, type Tab } from "./ts-p1-host";
import { panel, type Change, type Field, type Job, type Opener, type Panel } from "./ts-p1-panel";

export type Answer = "RIGHT" | "WRONG" | "NOT CHECKED" | "TOO SLOW";
export interface Line { script: "P1"; setting: string; start: string; value: string; width: number; place: string; expected: string; got: string; contract: string; answer: Answer; why?: string; ms: number }
/** Where a run of changes happens: how to open it, put it back, and press its Save. */
export interface Place { name: string; root: string; clean(): void | Promise<void>; keep(): () => void | Promise<void>; open(): Promise<void>; save(): Promise<{ ok: boolean; said: string }>; tab: Tab }
type Say = (l: Omit<Line, "script" | "width" | "place">) => void;

const A2 = "28.A A2", P1 = "28.B P1", C62 = "6.2", F2 = "8 F2";
const short = (v: unknown) => String(v ?? "").slice(0, 120);
const same = (a?: string | null, b?: string | null) => a === b || (a != null && b != null && a !== "" && b !== "" && Number(a) === Number(b));
const until = async (ok: () => boolean, ms: number) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise(r => setTimeout(r, 20)); return ok(); };
export const quiet = (t: Tab, ms = 8000) => until(() => t.pending === 0 && Date.now() - t.last > 120, ms);
/** The limits each number control carries itself (its binding), beside what the box says. */
const limits: Record<string, [number | null, number | null]> = Object.fromEntries(Object.entries((JSON.parse(inspectorBootstrapJson()) as Obj).bindings as Obj).filter(([, b]: any) => b.number && (b.number.min != null || b.number.max != null)).map(([id, b]: any) => [id, [b.number.min ?? null, b.number.max ?? null]]));
export const run = (p: Place, job: Omit<Job, "root">): Promise<Panel> => p.tab.page.evaluate(panel, { limits, ...job, root: p.root });

export async function press(tab: Tab, button: string): Promise<{ ok: boolean; said: string }> {
  await quiet(tab);
  const from = tab.saves.length, b = tab.page.locator(button).first();
  if (await b.isDisabled({ timeout: 1000 }).catch(() => true)) return { ok: false, said: "Save is off" };
  await b.evaluate((e: any) => e.click());
  const sent = () => tab.saves.slice(from).filter(s => s.method !== "POST");
  for (let i = 0; i < 40 && !sent().length; i++) {
    await tab.page.evaluate(() => { const all = [...(globalThis as any).document.querySelectorAll("button")].find((x: any) => x.checkVisibility() && /^\s*Save for all\s*$/.test(x.textContent)); all?.click(); });
    await until(() => sent().length > 0, 60);
  }
  await quiet(tab);
  const bad = sent().find(s => s.status > 299);
  if (bad) return { ok: false, said: bad.text || String(bad.status) };
  if (sent().length) return { ok: true, said: "" };
  const said = await tab.page.evaluate(() => [...(globalThis as any).document.querySelectorAll("[role=alert],.form-error,[role=status]")].filter((e: any) => e.checkVisibility()).map((e: any) => e.textContent.trim()).filter(Boolean).join(" ").slice(0, 300));
  return { ok: false, said: "nothing sent. " + said };
}

interface Turn { did: Panel; saved: { ok: boolean; said: string }; back: Record<string, Field>; locked: Record<string, string> }
export class Runner {
  seen = new Set<string>(); locked: Record<string, string> = {}; done = new Map<string, Answer>();
  private tools = new Set(controls.filter(c => c.t === "btns").map(c => c.id));
  constructor(private say: Say, private over: () => boolean) {}

  /** `from` puts the stored state; null = the page that is open now already shows it. */
  async turn(p: Place, job: Omit<Job, "root">, from: (() => void | Promise<void>) | null = p.clean): Promise<Turn> {
    const at = Date.now(), laps: number[] = [], lap = () => laps.push(Date.now() - at);
    if (from) { await from(); await p.open(); }
    lap();
    const did = await run(p, job); lap();
    this.note(did);
    const saved = await p.save(); lap();
    if (!saved.ok && !/nothing sent|is off/.test(saved.said)) { this.trace(p, job, did, saved, laps); return { did, saved, back: {}, locked: {} }; } // refused: nothing new is stored
    await p.open(); lap();
    const back = await run(p, { mode: "read" }); lap();
    this.trace(p, job, did, saved, laps);
    this.note(back);
    return { did, saved, back: back.fields, locked: back.locked };
  }
  private trace(p: Place, job: Omit<Job, "root">, did: Panel, saved: Turn["saved"], laps: number[]): void {
    if (process.env.P1_TRACE) console.log(`TRACE ${p.name} ${job.mode} ${job.only?.length ?? "all"} fields ${Object.keys(did.changes).length} open/set/save/open/read ${laps.join("/")} ${saved.ok ? "saved" : saved.said.slice(0, 160)}`);
  }
  note(x: Panel): void { x.controls.forEach(c => this.seen.add(c)); Object.assign(this.locked, x.locked); }

  /** The rule for one field. `alone`: nothing else was changed, so what is seen is the field's own. */
  judge(key: string, c: Change, t: Turn, empty: boolean): { answer: Answer; got: string; why?: string } {
    const end = t.did.fields[key]?.value ?? c.set, after = t.back[key]?.value;
    if (c.skip) return { answer: "NOT CHECKED", got: "", why: c.skip };
    const kept = same(end, after), took = end != null && !same(end, c.before);
    const unsent = !t.saved.ok && /nothing sent|is off/.test(t.saved.said);
    if ((t.saved.ok || unsent) && kept && took && (same(end, c.wanted) || empty || c.kind === "choice" || c.kind === "text" && !!c.words)) return { answer: "RIGHT", got: short(after) };
    if (empty && t.saved.ok && took && same(after, c.before) === false && t.did.fields[key] === undefined) return { answer: "RIGHT", got: "gone with its value" };
    if (empty && unsent && same(after, this.start[key])) return { answer: "RIGHT", got: "goes back to its start: " + short(after) };
    if (unsent && took && c.kind === "choice" && this.tools.has(key.split("#")[0]!)) return { answer: "NOT CHECKED", got: "", why: "a tool for the text picked in the box, not a stored value" };
    const b = bindingOf(key.split("#")[0]!);
    if (unsent && took && !(b?.kind === "scalar" && b.path || b?.owns?.length)) return { answer: "NOT CHECKED", got: "Save sends nothing", why: "its binding names no stored place: a try-out or a filter, or a value that is lost" };
    if (c.words) return empty || !c.limits ? { answer: empty ? "RIGHT" : "NOT CHECKED", got: "refused in words: " + short(c.words), why: empty ? undefined : "refused in words; its limits are not stated on the field" }
      : { answer: "WRONG", got: "a value inside its limits is refused: " + short(c.words) };
    if (!t.saved.ok) {
      const said = short(t.saved.said);
      if (!took && /nothing sent|is off/.test(said)) return { answer: empty ? "RIGHT" : "WRONG", got: empty ? "stays as it was: " + short(end) : "did not take: " + short(end) };
      if (/is off|nothing sent\. $/.test(said)) return { answer: "WRONG", got: "changed, but Save sends nothing; after loading again: " + short(after) };
      if (empty) return { answer: "RIGHT", got: "refused in words: " + said };
      const names = [...said.matchAll(/"path":"([^"]+)"|"((?:content|frame|theme|dyn)[\w.[\]]+)":/g)].map(m => (m[1] ?? m[2])!), own = String(b?.path ?? "");
      if (own && names.length && !names.some(x => x.endsWith(own))) return { answer: "NOT CHECKED", got: "save refused in words: " + said, why: "another setting must be set first: " + names[0] };
      if ((c.opened ?? 0) > 0 || !c.limits) return { answer: "NOT CHECKED", got: "save refused in words: " + said, why: "needs more, or a limit the field does not state" };
      return { answer: "WRONG", got: "save refused: " + said };
    }
    if (empty && t.saved.ok && same(after, this.start[key])) return { answer: "RIGHT", got: "goes back to its start: " + short(after) };
    if (empty && !took) return { answer: "RIGHT", got: "goes back to " + short(end) };
    if (!took) return { answer: "WRONG", got: "did not take: " + short(end) };
    if (after === undefined) return { answer: "WRONG", got: "not on the panel after loading again" };
    if (!kept) return { answer: "WRONG", got: "after loading again: " + short(after) };
    return { answer: "WRONG", got: "changed silently: " + short(end) };
  }

  private late(key: string, start: string, value: string): void { this.say({ setting: key, start, value: short(value), expected: short(value), got: "", contract: A2, answer: "NOT CHECKED", why: "time was up before it was tried alone", ms: 0 }); }

  /** Changes `only` together; whatever isn't right is tried again in smaller groups, at last alone. */
  async settle(p: Place, mode: "set" | "empty", only: string[] | null, start: string, first: Opener[] = [], from?: () => void | Promise<void>, ready?: Turn): Promise<Turn> {
    const t0 = Date.now(), t = ready ?? await this.turn(p, { mode, only, first, skip: only || mode === "empty" ? [] : [...this.done.keys()] }, from), keys = Object.keys(t.did.changes), bad: string[] = [];
    const ms = Math.round((Date.now() - t0) / Math.max(1, keys.length));
    const tell = (key: string, c: Change, r: ReturnType<Runner["judge"]>) => {
      if (mode === "set") this.done.set(key, r.answer);
      this.say({ setting: key, start, value: mode === "empty" ? "(empty)" : short(c.wanted), expected: mode === "empty" ? "stays empty, goes back to its start, or is refused in words" : short(c.wanted), got: r.got, contract: mode === "empty" ? P1 : A2, answer: r.answer, why: r.why, ms });
    };
    // A number whose limits stand only in the refusal is tried once more inside them.
    const told = /(\d+(?:\.\d+)?)\s*(?:to|and|–|-)\s*(\d+(?:\.\d+)?)/.exec(t.saved.said || (keys[0] ? t.did.changes[keys[0]]!.words : ""));
    if (only?.length === 1 && mode === "set" && !ready && told && t.did.changes[only[0]!]?.kind === "number") {
      const id = only[0]!.split("#")[0]!, range: [number, number] = [+told[1]!, +told[2]!];
      if (limits[id]?.[0] !== range[0] || limits[id]?.[1] !== range[1]) { limits[id] = range; return this.settle(p, mode, only, start, first, from); }
    }
    for (const key of keys) {
      const r = this.judge(key, t.did.changes[key]!, t, mode === "empty");
      if (r.answer === "RIGHT" || t.did.changes[key]!.skip || only?.length === 1) tell(key, t.did.changes[key]!, r); else bad.push(key);
    }
    for (const key of only ?? []) if (!t.did.changes[key] && only!.length === 1) this.say({ setting: key, start, value: "", expected: "", got: "", contract: A2, answer: "NOT CHECKED", why: "only there beside another change", ms });
    if (!bad.length) return t;
    // A refused save names the stored place it refuses: what writes there is tried alone, all the rest together.
    if (!t.saved.ok && bad.length > 2) {
      const places = [...t.saved.said.matchAll(/(?:props|design_overrides|layout)\.[\w.]+/g)].map(m => m[0]), near = (path: string) => places.some(x => { const a = x.split("."), b = path.split("."); let n = 0; while (n < a.length && a[n] === b[n]) n++; return n >= Math.min(3, a.length, b.length); });
      const suspects = bad.filter(k => { const b = bindingOf(k.split("#")[0]!); return b?.path && near(b.path); });
      if (suspects.length && suspects.length < bad.length && suspects.length <= 8 && !this.over()) {
        const from2 = (keys: string[]) => this.settle(p, mode, keys, start, first, from).catch(() => null);
        await from2(bad.filter(k => !suspects.includes(k)));
        for (const k of suspects) if (!this.over()) await from2([k]); else this.late(k, start, t.did.changes[k]!.wanted);
        return t;
      }
    }
    const size = bad.length <= 6 && t.saved.ok ? 1 : t.saved.ok ? 6 : Math.max(1, Math.ceil(bad.length / 2));
    for (let i = 0; i < bad.length; i += size) {
      const group = bad.slice(i, i + size);
      if (this.over()) { for (const key of group) this.late(key, start, t.did.changes[key]!.wanted); continue; }
      await this.settle(p, mode, group, start, first, from).catch(e => { for (const key of group) this.say({ setting: key, start, value: "", expected: "", got: "", contract: A2, answer: "NOT CHECKED", why: "the editor did not answer: " + short(e.message), ms: 0 }); });
    }
    return t;
  }

  /** The change itself. What else is asked of a setting comes back as work for later, so every part gets its change first. */
  async all(p: Place, o: { more: boolean }): Promise<() => Promise<void>> {
    const later: (() => Promise<void>)[] = [];
    await p.clean(); await p.open();
    const before = await run(p, { mode: "read" });
    this.note(before);
    for (const [k, f] of Object.entries(before.fields)) this.start[k] ??= f.value;
    let found: Panel | null = null;
    if (!o.more && before.controls.every(c => this.seen.has(c)) && this.full) return async () => {};
    let ready = !Object.keys(before.fields).some(k => !this.done.has(k)), swaps: string[] = [];
    if (!ready) {
      const t = await this.turn(p, { mode: "set", skip: [...this.done.keys()] }, null), filled = p.keep();
      swaps = t.did.swaps;
      if (o.more && t.saved.ok) { await this.reset(p, before.fields, t.back); await this.buttons(p).catch(() => p.open()); }
      ready = t.saved.ok;
      found = ready ? await run(p, { mode: "openers" }) : null; // on the page as it stands
      await this.settle(p, "set", null, "as added", [], undefined, t);
      if (o.more && t.saved.ok) later.push(async () => { await this.settle(p, "empty", null, "filled", [], filled); });
    }
    this.full = true;
    const known = found, turned = swaps;
    later.unshift(() => this.hidden(p, known, turned));
    return async () => { for (const work of later) if (!this.over()) await work(); };
  }
  private async hidden(p: Place, found: Panel | null, swaps: string[]): Promise<void> {
    if (!found) { await p.clean(); await p.open(); found = await run(p, { mode: "openers" }); }
    this.note(found);
    for (const key of new Set([...found.swaps, ...swaps])) if (!this.done.has(key) && !this.over()) await this.settle(p, "set", [key], "as added, alone: it changes the kind of part");
    // Hidden choices: in every round the picks that bring up most of what was not seen yet, one pick per field.
    let open = found.openers, path: Opener[] = [];
    for (let round = 0; round < 4 && !this.over(); round++) {
      const news = (x: { shows: string[] }) => x.shows.filter(k => !this.done.has(k)).length, picks: Opener[] = [], used = new Set<string>();
      for (const x of open.filter(news).sort((a, b) => news(b) - news(a))) if (!used.has(x.key)) { used.add(x.key); picks.push({ key: x.key, option: x.option }); }
      if (!picks.length) break;
      const want = [...new Set(open.filter(x => picks.some(q => q.key === x.key && q.option === x.option)).flatMap(x => x.shows))].filter(k => !this.done.has(k));
      path = picks;
      const start = "with " + path.map(q => q.option).join(", ").slice(0, 100), t = await this.turn(p, { mode: "set", only: want, first: path });
      if (round === 0 && t.saved.ok && !this.over()) { // what the new fields bring up themselves; the page shows them now
        const deeper = await run(p, { mode: "openers" }).catch(() => null);
        if (deeper) open = [...open, ...deeper.openers.filter(d => d.shows.length)];
      }
      await this.settle(p, "set", want, start, path, undefined, t);
      for (const k of want) if (!this.done.has(k)) this.done.set(k, "NOT CHECKED"); // tried; told as not reached when nothing was said of it
    }
  }
  private full = false; private start: Record<string, string> = {};

  async reset(p: Place, before: Record<string, Field>, filled: Record<string, Field>): Promise<void> {
    const t0 = Date.now(), t = await this.turn(p, { mode: "reset" }, null);
    if (!t.did.changes["reset"]) return;
    const keys = Object.keys(before).filter(k => filled[k] && !same(filled[k]!.value, before[k]!.value) && t.did.fields[k]), ms = Math.round((Date.now() - t0) / Math.max(1, keys.length));
    for (const k of keys) {
      const now = t.did.fields[k]!.value, after = t.back[k]?.value, was = before[k]!.value;
      const line = { setting: k, start: "filled", value: "(reset)", expected: short(was), got: short(after), contract: F2, ms };
      if (same(now, filled[k]!.value) && same(after, now)) this.say({ ...line, answer: "NOT CHECKED", why: "the reset leaves it; the contract does not say which values it keeps" });
      else this.say({ ...line, answer: t.saved.ok && same(after, was) ? "RIGHT" : "WRONG", got: t.saved.ok ? line.got : "save refused: " + short(t.saved.said) });
    }
  }

  /** Pressed one after the other on the page as it stands; nothing is saved. */
  async buttons(p: Place): Promise<void> {
    const t0 = Date.now(), t = await run(p, { mode: "press" }), keys = Object.keys(t.changes), ms = Math.round((Date.now() - t0) / Math.max(1, keys.length));
    for (const k of keys) {
      const c = t.changes[k]!;
      this.say({ setting: k, start: "as it stands", value: "(pressed)", expected: "", got: c.set ?? "", contract: "", ms, answer: "NOT CHECKED",
        why: c.skip ?? (c.set === "nothing" ? "nothing happens at all; no contract line says what it does" : "it does something; no contract line says what") });
    }
  }
}

// ---- the parts ---------------------------------------------------------------------------------------------------------
const QID = "q_p1";
export interface Item { entry: string; type: string; more: boolean }
export const items = (entries: readonly { id: string; kind: string }[]): Item[] => entries.filter(e => e.kind === "part").flatMap(e => {
  const keys = parts(e.id, {});
  return (keys.length ? [...new Set(keys)].slice(0, 5) : [""]).map((type, i) => ({ entry: e.id, type, more: i === 0 }));
});
export const settingsOf = (entry: string): string[] => controls.filter(c => c.id.startsWith(entry + "/")).map(c => c.id);

/** One funnel per tab: a question before the tested screen, a pop-up, and a product offer, so choices that name another thing have one. */
export async function funnelFor(h: Host, n: number) {
  const must = async (m: string, path: string, body?: unknown) => { const r = await h.api(m, path, body); if (r.status > 299) throw new Error(`${m} ${path}: ${r.status} ${r.text.slice(0, 300)}`); return r.json; };
  const quote = await must("POST", "/quotes", { quote_name: "Example " + n, activity: "quote_funnel", verticals: ["life"] });
  const full = await must("GET", "/quotes/" + quote.public_id), funnel = full.funnels[0].public_id as string, variant = full.funnels[0].variants[0].public_id as string;
  await markNewerEngine(h.db, funnel);
  const make = async (name: string, components: Obj[], more: Obj = {}) => must("POST", "/sections", { section_name: `${name} ${n}`, activity: "quote_funnel", vertical: "life", headline_text: name, continue_mode: "button", content_json: { components }, ...more });
  const choices = ["one", "two"].map(value => ({ value, label: "Answer " + value, analytics_id: value }));
  const ask = (id: string): Obj => ({ type: "ButtonAnswerGroup", question_id: id, internal_field: "field_" + id, choices, props: {} });
  const next = { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } };
  const first = await make("First screen", [ask("q_first"), next]), tested = await make("Tested screen", [ask("q_source"), next]), last = await make("Last screen", [{ type: "TextBlock", question_id: "q_end", props: { role: "body", text: "Thanks" } }]);
  await make("Example pop-up", [{ type: "ContinueButton", question_id: "q_ok", props: { label: "Close" } }], { display_mode: "popup" }).catch(() => null);
  await must("PUT", "/variants/" + variant, { sections: [first, tested, last].map((s, position) => ({ section_id: s.id, position })) });
  const plan = (key: string, addon: boolean, i: number) => ({ key, name: "Example " + key, kind: "subscription", addon, regular_cents: 1800 + i * 100, interval: { unit: "week", count: 4 }, provider_ref: "price_" + key, app_plan_id: "app_" + key, labels: [] });
  const offer = await h.api("POST", "/dyn/l8/offers", { name: "Example plans " + n, provider: "stripe", mode: "test", products: [plan("plan_a", false, 0), plan("plan_b", false, 1), plan("extra_a", true, 2), plan("extra_b", true, 3)],
    price_lists: [{ key: "sale", name: "Example sale", kind: "sale", items: [{ product: "plan_a", price_cents: 1200, provider_ref: "price_sale" }] }], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: true, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 300, timeout_ms: 1500 } }, payment_settings: { app_api_base: "https://example.com" } });
  if (offer.status > 299 && n === 0) console.log("product offer refused: " + offer.text.slice(0, 300));
  return { quote: quote.public_id as string, quoteNo: full.id ?? quote.id, funnel, section: tested.public_id as string, offer: offer.json.id as string, ask, next };
}
export type Funnel = Awaited<ReturnType<typeof funnelFor>>;

export function nodeFor(f: Funnel, item: Item): Obj {
  const node: Obj = sample(item.type, item.entry);
  node.question_id = QID;
  if (node.type === "Checkout") {
    const names = node.props.mode === "one_tap" ? ["extra_a", "extra_b"] : ["plan_a", "plan_b"];
    Object.assign(node.props, { source: { offer: f.offer }, products: names, ...(node.props.picked_first && { picked_first: names[1] }), ...(node.props.items && { items: Object.fromEntries(names.map(k => [k, { name: "Example " + k }])) }) });
  }
  return node;
}

export function partPlace(h: Host, tab: Tab, f: Funnel, item: Item, node: Obj): Place & { put(n: Obj): void; stored(): Obj | undefined } {
  const all = (table: string, col: string, id: string) => h.db.prepare(`SELECT * FROM ${table} WHERE ${col}=?`).get(id) as Row;
  const back = (table: string, row: Row) => { const cols = Object.keys(row).filter(c => c !== "id"); h.db.prepare(`UPDATE ${table} SET ${cols.map(c => `"${c}"=?`).join(",")} WHERE id=?`).run(...cols.map(c => row[c]), row.id); };
  const areas = () => h.db.prepare("SELECT * FROM leadgen_dyn_quote_settings WHERE quote_id=?").all(f.quoteNo) as Row[];
  const section = all("leadgen_sections", "public_id", f.section), funnel = all("leadgen_funnels", "public_id", f.funnel), set = areas();
  const restore = (s: Row, u: Row, a: Row[]) => {
    back("leadgen_sections", s); back("leadgen_funnels", u);
    h.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=?").run(f.quoteNo);
    for (const r of a) { const cols = Object.keys(r); h.db.prepare(`INSERT INTO leadgen_dyn_quote_settings (${cols.map(c => `"${c}"`)}) VALUES (${cols.map(() => "?")})`).run(...cols.map(c => r[c])); }
  };
  const put = (n: Obj) => restore({ ...section, content_json: JSON.stringify({ components: [f.ask("q_source"), n, f.next] }) }, funnel, set);
  const root = `[data-insp-entry="${item.entry}"]`;
  return {
    name: item.type || item.entry, root, tab, put, clean: () => put(node),
    keep: () => { const s = all("leadgen_sections", "public_id", f.section), u = all("leadgen_funnels", "public_id", f.funnel), a = areas(); return () => restore(s, u, a); },
    stored: () => { const find = (l: any): Obj | undefined => { for (const c of l ?? []) { if (c?.question_id === QID) return c; const d = find(c?.children); if (d) return d; } return undefined; }; return find(JSON.parse(all("leadgen_sections", "public_id", f.section).content_json).components); },
    save: () => press(tab, "#lg-section-save"),
    open: async () => {
      const url = `${EDITOR}/admin/leadgen/sections/${f.section}/edit?quote_id=${f.quote}`;
      await tab.page.goto(url, { waitUntil: "domcontentloaded" }).catch(() => tab.page.goto(url, { waitUntil: "domcontentloaded" }));
      const line = `.studio-outline-line[data-outline-qid="${QID}"] .studio-outline-name`;
      await tab.page.waitForSelector(line);
      // The list can be drawn again just after the first press; then the press is made again.
      const there = () => tab.page.evaluate(q => (globalThis as any).__LG_INSPECTOR__?.studio?.selected?.()?.question_id === q && [...(globalThis as any).document.querySelectorAll('[data-insp-entry^="part-"]')].some((e: any) => e.checkVisibility()), QID);
      for (let i = 0; i < 20 && !await there(); i++) {
        await tab.page.evaluate(q => (globalThis as any).document.querySelector(q)?.click(), line);
        for (let k = 0; k < 10 && !await there(); k++) await tab.page.waitForTimeout(50);
      }
      if (!await there()) throw new Error("the part's panel does not open from the outline");
      await quiet(tab);
    },
  };
}

// ---- an older stored value beside the new one (6.2) ------------------------------------------------------------------------
const bindings = (JSON.parse(inspectorBootstrapJson()) as Obj).bindings as Obj;
export const bindingOf = (id: string): Obj | undefined => bindings[id];
const at = (o: any, path: string) => path.split(".").reduce((v, k) => v?.[k], o);
function setAt(o: Obj, path: string, v: unknown) { const k = path.split("."), last = k.pop()!; k.reduce((x: any, key) => x[key] ??= {}, o)[last] = v; }

export async function older(r: Runner, p: ReturnType<typeof partPlace>, item: Item, node: Obj, shown: Record<string, Field>, say: Say, over: () => boolean): Promise<void> {
  type Case = { id: string; path: string; label: string; stored: unknown; role: string; look: Obj };
  const cases: Case[] = [];
  for (const row of MAP_ROWS as any[]) {
    const b = bindingOf(row.control), f = shown[row.control];
    if (row.entry !== item.entry || row.kind !== "look" || b?.kind !== "scalar" || (b.owner ?? "part") !== "part" || row.desktop || !f || cases.some(c => c.id === row.control)) continue;
    const path = b.typePaths?.[node.type] ?? b.path, map = (b.valueMap ?? []).filter((v: Obj) => !v.path && row.options[typeof v.stored === "string" ? v.stored : JSON.stringify(v.stored)]);
    const pick = map.find((v: Obj) => v.option !== f.value), other = map.find((v: Obj) => v !== pick);
    if (pick && other && !path.includes("$")) cases.push({ id: row.control, path, label: pick.option, stored: pick.stored, role: row.role, look: row.options[typeof other.stored === "string" ? other.stored : JSON.stringify(other.stored)] });
  }
  if (!cases.length) return;
  const old = (list: Case[]) => () => { const n = structuredClone(node); for (const c of list) { setAt(n, c.path, c.stored); } p.put(n); };
  let t0 = Date.now();
  const beside = async (list: Case[]): Promise<void> => {
    t0 = Date.now();
    const t = await r.turn(p, { mode: "set", only: list.map(c => c.id) }, old(list)), kept = p.stored(), again: Case[] = [];
    for (const c of list) {
      const ch = t.did.changes[c.id], after = t.back[c.id]?.value, look = kept?.look?.[c.role] ?? {};
      const two = at(kept, c.path) !== undefined && Object.keys(c.look).some(k => k in look), good = !!ch && !ch.skip && t.saved.ok && same(after, ch.wanted) && !two;
      const showed = !!ch && ch.before === c.label;
      if ((!good || !showed) && list.length > 1 && !over()) { again.push(c); continue; }
      say({ setting: c.id, start: "older stored value", value: short(JSON.stringify(c.stored)), expected: c.label, got: ch ? short(ch.before) : "", contract: C62, answer: showed ? "RIGHT" : ch ? "WRONG" : "NOT CHECKED", why: ch ? undefined : "not on the panel with this value", ms: 0 });
      say({ setting: c.id, start: "beside an older stored value", value: short(ch?.wanted), expected: "the picked value, stored once", got: !t.saved.ok ? "save refused: " + short(t.saved.said) : short(after) + (two ? ", stored in two places" : ""), contract: C62,
        answer: good ? "RIGHT" : !ch || ch.skip ? "NOT CHECKED" : "WRONG", why: ch ? ch.skip : "not on the panel", ms: Math.round((Date.now() - t0) / list.length) });
    }
    for (const c of again) await beside([c]);
  };
  if (!over()) await beside(cases);
}
export { typeMap };
