import type { Locator, Page } from "playwright";
import { EDITOR, type Stage, type Tab } from "./t39-stage";
type At = Page | Locator;
type Mine = (method: string, path: string) => boolean;
const N = JSON.stringify, nap = (ms: number) => new Promise(r => setTimeout(r, ms));
export function check(ok: unknown, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(what + " — saw " + N(saw)); }
// 1 OPEN
export const settle = (p: Page) => p.evaluate(`(async () => { await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
export async function openAt(s: Stage, url: string, width: number, ready: string, before?: (p: Tab) => Promise<unknown>): Promise<Tab> {
  const p = await s.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(6000); p.setDefaultNavigationTimeout(15000);
  await before?.(p); // answers() goes here: its script must be in the page before the page loads
  await p.goto(url); await p.locator(ready).filter({ visible: true }).first().waitFor(); await settle(p); return p; }
export async function openTab(p: Page, tabs: string, name: string) { const tab = await byName(p, name, tabs);
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click(); await settle(p);
  check(await tab.getAttribute("aria-selected") === "true", "tab " + name + " is open", await tab.getAttribute("aria-selected")); }
// 2 NAMES
export async function byName(area: At, name: string, css = "button, a, summary, [role=button], [role=tab], [role=menuitem]") {
  const all = area.locator(css), names = await all.evaluateAll((es: any[]) => es.map(e => {
    const out: string[] = [], walker = e.ownerDocument.createTreeWalker(e, 4);
    for (let n; (n = walker.nextNode());) if (n.data.trim() && !n.parentElement.closest("svg, [aria-hidden=true]") &&
      n.parentElement.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) out.push(n.data);
    return out.join(" ").replace(/\s+/g, " ").trim(); })); const hit = names.flatMap((n, i) => n === name ? [i] : []);
  check(hit.length === 1, `one "${name}" in sight`, names.filter(Boolean)); return all.nth(hit[0]!); }

import { API, editSection, openStage } from "./t39-stage";
import { markNewerEngine } from "./dyn-look-engine-marker";
export const ready = "[data-outline-current-section]", panel = ".studio-cell-inspector";
export const at = (p: At, selector: string) => p.locator(selector).filter({ visible: true }).first();
export const name = (p: Page) => at(p, "#lg-section-name");
export const save = (p: Page) => at(p, "#lg-section-save");
export const entry = (p: Page) => at(p, panel + " [data-insp-entry]");
export const tab = async (p: Page, label: string) => {
  const t = at(p, panel + ' [data-insp-tab-btn="' + label + '"]');
  if (await t.getAttribute("aria-selected") !== "true") await t.click();
  await settle(p);
};
export async function part(p: Page, id: "body" | "title" | "address" | "choice") {
  const kind = { body: "text", title: "headline", address: "address", choice: "choice" }[id];
  await at(p, '[data-outline-qid="' + id + '"] > [data-outline-row]').click();
  await at(p, panel + ' [data-insp-entry="part-' + kind + '"]').waitFor();
  await tab(p, "Content");
}
// Open only folds on the path to this control. An ancestor may itself be folded.
export async function show(p: Page, target: Locator) {
  await target.first().waitFor({ state: "attached" });
  await expand(target, p);
  await target.filter({ visible: true }).first().waitFor();
}
async function expand(target: Locator, p: Page) {
  for (let i = 0; i < 6; i++) {
    const fold = target.first().locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
    if (!await fold.isVisible()) break;
    await fold.click();
    await settle(p);
  }
}
export const textField = (p: Page) => at(entry(p), '[data-insp-control="part-text/content/text"] :is(textarea,input,[contenteditable=true])');
export const answerBox = (p: Page, i: number) => entry(p).locator('[data-choice-field="label"]').filter({ visible: true }).nth(i);
export async function choices(p: Page) {
  await part(p, "choice");
  await show(p, entry(p).locator('[data-choice-field="label"]'));
}
export async function fixture(s: Stage) {
    const id = await s.section("Lake", [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
      { type: "TextBlock", question_id: "body", props: { role: "body", text: "Water" }, look: { body_text: { "place.above": "md", "place.below": "md" } } },
      { type: "AddressAutocompleteQuestion", question_id: "address", question_key: "home", internal_field: "home", answer_type: "object", required: false, props: { label: "Home", fields: [{ field: "city", mode: "manual" }, { field: "state", mode: "manual" }] } },
      {
        type: "ButtonAnswerGroup", question_id: "choice", question_key: "travel", internal_field: "travel", answer_type: "enum", required: false, props: { label: "Travel" },
        choices: ["Car", "Train"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() }))
      },
      { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }
    ]);
    const q = await s.send("POST", "/quotes", { quote_name: "Lake", funnel_name: "Lake", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const f = q.funnels[0];
    await s.pages(f.variants[0].public_id, [id]);
    await markNewerEngine(s.db as never, f.public_id);
    const url = editSection(id, q.public_id ?? q.quote.public_id);
    return { id, url, path: API + "/sections/" + id };
}
// 4 MESSAGES AND THE DOT
export const line = (at: At, words: string) => at.getByText(words, { exact: true }).filter({ visible: true });
export async function stands(it: Locator, ms = 5000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end && await it.count() !== 1;) await nap(40); const first = await it.count();
  await nap(500); await settle(it.page()); const then = await it.count();
  return first === 1 && then === 1 ? "" : `the line stood ${first} times, half a second later ${then} times. The page: ${(await it.page().locator("body").innerText()).slice(0, 600)}`;
}
export async function gone(it: Locator, ms = 1000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end && await it.count();) await nap(50); const left = await it.count();
  await nap(500); await settle(it.page()); const back = await it.count();
  return left ? `after ${ms} ms the line still stands ${left} times` : back ? "the line came back" : ""; }
export async function dot(p: Page, wanted: boolean, ms = 2000): Promise<string> {
  const read = () => p.locator(".studio-unsaved").evaluateAll((es: any[]) => es.filter(e =>
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0)
    .map(e => (globalThis as any).getComputedStyle(e).backgroundColor + " " + e.getBoundingClientRect().width));
  const right = (d: string[]) => wanted ? d.length === 1 && d[0] === "rgb(196, 122, 0) 6" : !d.length;
  if (!wanted) await nap(400); // the page draws the dot about 300 ms after the change: none yet is no proof
  let seen = await read(); for (const end = Date.now() + ms; Date.now() < end && !right(seen);) { await nap(40); seen = await read(); }
  return right(seen) ? "" : `${wanted ? "one orange dot" : "no dot"} expected, saw ${N(seen)}`; }
// 5 THE SAVE AND ITS ANSWER
export type Way = "right" | "refused" | "lost" | "late";
export interface Asked { way: Way; path: string; body: string; match: string; status: number }
function cutReader() { const win = globalThis as any, real = win.fetch.bind(win); win.fetch = async (...args: any[]) => {
    const reply = await real(...args); if (!reply.headers.has("x-test-cut")) return reply; const bytes = new Uint8Array(await reply.arrayBuffer());
    let sent = false; return new win.Response(new win.ReadableStream({ pull(c: any) {
      if (!sent) { sent = true; c.enqueue(bytes); } else c.error(new TypeError("network error"));
    } }, { highWaterMark: 0 }), { status: reply.status, headers: reply.headers }); }; }
export async function answers(s: Stage, p: Tab, mine: Mine, refusal = () => Response.json({ error: "x".repeat(200) }, { status: 422 })) {
  const it = { way: "right" as Way, asked: [] as Asked[], release: () => {} }; await p.addInitScript(cutReader);
  await p.route(u => u.origin === EDITOR, async route => { const r = route.request(), u = new URL(r.url());
    if (!mine(r.method(), u.pathname)) return route.fallback(); const way = it.way, headers = await r.allHeaders(), body = r.postData() ?? "";
    it.way = "right"; // one press, one answer: the next Save is an ordinary one again
    const one: Asked = { way, path: u.pathname, body, match: headers["if-match"] ?? "", status: 0 };
    const held = way === "late" ? new Promise<void>(done => { it.release = done; }) : null;
    it.asked.push(one); p.sent.push({ method: r.method(), path: u.pathname + u.search, status: 0, body });
    const reply = way === "refused" ? refusal() : await s.ask(u.pathname + u.search, { method: r.method(), headers, body });
    const words = await reply.text(); one.status = p.sent.at(-1)!.status = reply.status; // from here on it is stored
    await held; const cut: Record<string, string> = way === "lost" ? { "x-test-cut": "1", "content-length": String(Buffer.byteLength(words)) } : {};
    await route.fulfill({ status: reply.status, headers: { ...Object.fromEntries(reply.headers), ...cut }, body: way === "lost" ? words.slice(0, 1) : words }).catch(() => {});
  }); return it; }
export async function pressAndHear(p: Page, press: Locator, mine: Mine, said: Locator): Promise<string> { let heard = false;
  const answer = p.waitForResponse(r => mine(r.request().method(), new URL(r.url()).pathname), { timeout: 10_000 }).finally(() => { heard = true; });
  const [res] = await Promise.all([answer, press.click().then(async () => { // a screen in a live funnel asks first
    const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
    for (; !heard; await nap(50)) if (await all.count()) return all.click(); })]);
  await Promise.race([res.finished().catch(() => null), nap(3000)]); // an answer cut on the wire never "finishes"
  return stands(said); }
export const writes = (p: Tab) => p.sent.filter(w => !/preview|\/plan\b|check-save|double-count|compare/.test(w.path));
export function countRows(s: Stage, table: string) { s.db.exec(`CREATE TEMP TABLE IF NOT EXISTS test_writes(t TEXT);
    CREATE TEMP TRIGGER IF NOT EXISTS test_u_${table} AFTER UPDATE ON ${table} BEGIN INSERT INTO test_writes VALUES('${table}'); END;
    CREATE TEMP TRIGGER IF NOT EXISTS test_i_${table} AFTER INSERT ON ${table} BEGIN INSERT INTO test_writes VALUES('${table}'); END;`);
  return () => Number((s.db.prepare("SELECT count(*) AS n FROM test_writes WHERE t = ?").get(table) as { n: number }).n); }
export async function otherWindow(s: Stage, url: string, width: number, ready: string, mine: Mine, change: (p: Tab) => Promise<unknown>, save: (p: Tab) => Promise<unknown>) {
  const p = await openAt(s, url, width, ready); try { const n = writes(p).length; await change(p); await save(p);
    const own = writes(p).slice(n).filter(w => mine(w.method, w.path));
    check(own.length === 1 && own[0]!.status === 200, "the other window saved once", own); } finally { await p.context().close(); } }

import { picture } from "./cms-design";
import { it } from "vitest";

export const saved = "Saved.", lost = "Save not confirmed. Try again.";
export const start = { name: "Lake", text: "Water", car: "Car", train: "Train" };
export type Values = Partial<typeof start>;
export function same(label: string, actual: unknown, expected: unknown) {
  check(N(actual) === N(expected), label + " expected " + N(expected), actual);
}
export async function mark(p: Page, wanted = true) {
  same("unsaved indicator", await dot(p, wanted, 5000), "");
}
// Plant the loss of the dirty state while later edits or a retry are pending.
export async function proveMark(p: Page) {
  await mark(p);
  const el = (await at(p, "[data-studio-topbar] .studio-unsaved").elementHandle())!;
  const style = await el.getAttribute("style");
  try {
    await el.evaluate((e: any) => e.style.setProperty("display", "none", "important"));
    await settle(p);
    check(await dot(p, true, 0), "missed planted loss of the dot", await el.isVisible());
  } finally {
    await el.evaluate((e: any, old) => old === null ? e.removeAttribute("style") : e.setAttribute("style", old), style);
  }
  await mark(p);
}
export async function edit(p: Page, change: Values) {
  if (change.name) await name(p).fill(change.name);
  if (change.text) { await part(p, "body"); await textField(p).fill(change.text); }
  if (change.car || change.train) {
    await choices(p);
    if (change.car) await answerBox(p, 0).fill(change.car);
    if (change.train) await answerBox(p, 1).fill(change.train);
  }
  await settle(p);
}
export async function panelValues(p: Page, want: Values) {
  const title = await name(p).inputValue();
  await part(p, "body");
  const text = await textField(p).inputValue();
  await choices(p);
  same("open fields", { name: title, text, car: await answerBox(p, 0).inputValue(), train: await answerBox(p, 1).inputValue() }, { ...start, ...want });
}
export async function reload(p: Page, want: Values) {
  await p.reload(); await at(p, ready).waitFor(); await settle(p);
  await panelValues(p, want);
  await mark(p, false);
  const frame = p.frameLocator("#lg-studio-canvas-frame");
  for (const value of [want.text ?? start.text, want.car ?? start.car, want.train ?? start.train])
    await frame.getByText(value, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15000 });
}
export type Trial = Awaited<ReturnType<typeof trial>>;
async function trial(s: Stage, width: number) {
  const { id, url, path } = await fixture(s);
  const mine = (m: string, u: string) => m === "PATCH" && u === path;
  let a!: Awaited<ReturnType<typeof answers>>;
  const fault = { reply: () => Response.json({ error: "zebra".repeat(40) }, { status: 422 }) };
  const p = await openAt(s, url, width, ready, async p => { a = await answers(s, p, mine, () => fault.reply()); });
  p.setDefaultTimeout(15000);
  const row = () => s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(id);
  const stored = (want: Values) => {
    const r = row(), parts: { question_id: string; props: { text: string }; choices: { label: string }[] }[] = JSON.parse(r.content_json).components;
    const labels = parts.find(x => x.question_id === "choice")!.choices;
    same("stored", { name: r.section_name, text: parts.find(x => x.question_id === "body")!.props.text,
      car: labels[0]!.label, train: labels[1]!.label }, { ...start, ...want });
  };
  return { s, p, width, url, path, mine, a, fault, row, stored };
}
export async function confirm(t: Trial, want: Values) {
  const { p, mine, a } = t, n = a.asked.length;
  check(await save(p).isEnabled(), "Save enabled", await p.locator("body").innerText());
  same("confirmed", await pressAndHear(p, save(p), mine, line(p, saved)), "");
  await p.waitForLoadState("load"); await at(p, ready).waitFor();
  await mark(p, false);
  same("one successful press", a.asked.slice(n).map(x => x.status), [200]);
  t.stored(want);
}
export function row(width: number, no: number, after: number, body: (t: Trial) => Promise<string>) {
  const id = "T359.1-" + no;
  it(id + " after " + after + " " + width, async () => {
    let s: Stage | undefined, t: Trial | undefined;
    try {
      s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
      t = await trial(s, width);
      const finding = await body(t);
      console.log("CASE " + id + " " + width + " RIGHT: " + finding);
    } catch (error) {
      if (t) {
        t.a.release();
        await picture(t.p, id);
        console.log(id, N({ sent: t.a.asked, dialogs: t.p.asked, errors: t.p.said, bar: await at(t.p,"[data-studio-topbar]").ariaSnapshot() }));
      }
      console.log("CASE " + id + " " + width + " RED: " + String(error).replace(/\n/g, " "));
      throw error;
    } finally { await s?.close(); }
  }, 240000);
}
