// One SMALL page. ORDER=1 for emission order, ORDER=2 for a seeded permutation.
// zz-h-why registers its own suite and exports nothing. Keep a local snapshot of
// its lexer, marker, source matching, opening and CSSOM walk for this experiment.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { Script } from "node:vm";
import { list, parse } from "postcss";
import admin from "../src/admin/router";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { clearTimeout, setTimeout } from "node:timers";
import type { CDPSession, Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { loadFixture } from "./helpers/dyn-look-p05-fixture-load";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { fixture, startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const whole = 40 * 60_000;
const order = process.env.ORDER ?? "1";
if (!["1","2"].includes(order)) throw new Error("ORDER must be 1 or 2");
const prefix = process.env.SEEN_AS ?? "local";
const live = prefix === "live";
const border = live ? '[data-insp-control$="/style/border-colour"]' : '[data-look-key="box.border.colour"]';
function log(kind: string, ...fields: unknown[]) {
  process.stdout.write([prefix + " " + kind, ...fields].map(x => String(x).replace(/[\r\n]+/g, " ")).join(" | ") + "\n");
}
const reason = (e: unknown) => String(e).split("\n").slice(0, 3).join(" ").slice(0, 350);
async function limit<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const alarm = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("exceeded " + ms + " ms")), ms);
  });
  try { return await Promise.race([work, alarm]); }
  finally { clearTimeout(timer!); }
}

// The fixture fulfills routes in-process. Intercept the real response before
// Playwright receives a single byte, retaining the fixture's DB, KV and headers.
async function withEmission(path: string, load: () => Promise<unknown>) {
  const request = admin.request.bind(admin);
  let html = "", error: unknown;
  const spy = vi.spyOn(admin, "request").mockImplementation(async (...args) => {
    const res = await request(...args);
    if (args[0] !== path) return res;
    try {
      const body = await res.text();
      html = body;
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      return new Response(body, { status: res.status, headers });
    } catch (e) {
      error = e;
      return new Response("Variant failed", { status: 500 });
    }
  });
  try {
    await load();
    if (error) throw error;
    if (!html) throw new Error("Missed edit response " + path);
    return sourceIndex(styleRules(html));
  } finally { spy.mockRestore(); }
}

type Weight = [number,number,number];
type Has = { start:number; end:number; arg:string; weight:Weight };
// One selector arm. The lexer consumes strings, escapes and comments before
// interpreting punctuation. Locations refer to the unmodified CSSOM string.
function inspect(text: string) {
  const found: Has[] = [];
  let depth = 0, pos = 0;
  const ident = /(?:[-\w\u0080-\uFFFF]|\\(?:[\da-fA-F]{1,6}\s?|[^\n]))+/y;
  const fail = (): never => { throw new Error("unparsable at "+pos+" in "+text); };
  function name() {
    ident.lastIndex = pos;
    const value = ident.exec(text)?.[0] ?? fail();
    pos += value.length;
    return value;
  }
  function skip(end: string) {
    while (pos < text.length) {
      const c = text[pos++]!;
      if (c === end) return;
      if (c === "\\") pos++;
      else if (end !== '"' && end !== "'") {
        if (c === '"' || c === "'") skip(c);
        if (c === "(") skip(")");
      }
    }
    fail();
  }
  function scan(nested: boolean): Weight {
    let best: Weight = [0,0,0], w: Weight = [0,0,0];
    function finish() {
      if ((w[0]-best[0] || w[1]-best[1] || w[2]-best[2]) > 0) best = w;
      w = [0,0,0];
    }
    function add(a: Weight) { w[0]+=a[0]; w[1]+=a[1]; w[2]+=a[2]; }
    while (pos < text.length) {
      const start = pos, c = text[pos++]!;
      if (c === ")") { if (!nested) fail(); finish(); return best; }
      if (c === ",") { finish(); continue; }
      if (c === "/" && text[pos] === "*") {
        const end = text.indexOf("*/",pos+1);
        if (end < 0) fail();
        pos = end+2;
        continue;
      }
      if (/[\s>+~|]/.test(c)) continue;
      if (c === "*" || c === "&") continue;
      if (c === "#" || c === ".") { name(); w[c === "#" ? 0 : 1]++; continue; }
      if (c === "[") {
        skip("]");
        w[1]++;
        continue;
      }
      if (c !== ":") {
        pos--; name();
        if (text[pos] !== "|") w[2]++;
        continue;
      }
      const pseudo = text[pos] === ":";
      if (pseudo) pos++;
      const kind = name().toLowerCase();
      const element = pseudo || ["before","after","first-letter","first-line"].includes(kind);
      const fn = text[pos] === "(";
      if (!fn || !["has","not","is","where"].includes(kind)) w[element ? 2 : 1]++;
      if (!fn) continue;
      const from = ++pos;
      if (kind === "has") {
        if (depth) fail();
        depth++;
        const weight = scan(true);
        depth--;
        const arg = text.slice(from,pos-1);
        if (list.comma(arg).some(x => !x) || !arg.trim()) fail();
        found.push({ start,end:pos,arg,weight });
        add(weight);
      } else if (["is","not","where","host","host-context","slotted"].includes(kind)) {
        const weight = scan(true);
        if (kind !== "where") add(weight);
      } else if (/^nth-(last-)?child$/.test(kind) && /^[^()]*?\s+of\s+/i.test(text.slice(pos))) {
        pos += /^[^()]*?\s+of\s+/i.exec(text.slice(pos))![0].length;
        add(scan(true));
      } else skip(")");
    }
    if (nested) fail();
    finish();
    return best;
  }
  const weight = scan(false);
  return {found,weight};
}
// :where supplies a zero-weight test when the argument has no class units.
// Each :is(*,...) always matches, contributing exactly one ID or type.
function marker(attr: string, [ids,classes,types]: Weight) {
  const test = "["+attr+"]";
  return (classes ? test.repeat(classes) : ":where("+test+")") +
    ":is(*, #h-weight)".repeat(ids) + ":is(*, h-weight)".repeat(types);
}

// The report is the manifest. Use the entire arm (including the anchor and
// target), never just the relative test. Identical copies have separate IDs.
const catalog = readFileSync(new URL("./zz-has-back.md",import.meta.url),"utf8")
  .split(/^## W(?=\d)/m).slice(1).flatMap(section => {
    const group = Number(section[0]);
    return section.split("\n").filter(line=>/^\| \d{3} \|/.test(line)).map(line=>{
      const [,id,source,,selector] = line.split("|").map(s=>s.trim().replace(/^`|`$/g,""));
      return {id:Number(id),source:source!,selector:selector!,group};
    });
  }).sort((a,b)=>a.id-b.id);
type Arm = typeof catalog[number];

// Keep the audit as the single partition. Fail closed on missing, reordered
// or duplicate rows, including copies with identical source locations.
const abc = readFileSync(new URL("./zz-has-abc.md",import.meta.url),"utf8")
  .split("\n").filter(line=>/^\| \d{3} \|/.test(line)).map((line,i)=>{
    const [,id,source,letter] = line.split("|").map(s=>s.trim().replace(/^`|`$/g,""));
    if (Number(id)!==catalog[i]?.id || source!==catalog[i]?.source || !letter || !/^[ABC]$/.test(letter))
      throw new Error("Invalid ABC row "+(i+1));
    return letter;
  });
if (abc.length!==catalog.length) throw new Error("Incomplete ABC inventory");

// Protect attribute values before folding combinator whitespace. Only reorder
// adjacent attributes on the same compound, never across a descendant space.
function sourceKey(selector:string) {
  const normalized = selector.replace(/\[\s*([-\w]+)\s*(?:([~|^$*]?=)\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([-\w]+))\s*)?\]/g,
    (_,name,op,double,single,bare)=>"["+name+(op ? op+encodeURIComponent(double ?? single ?? bare) : "")+"]")
    .replace(/(?:\[[^\]]+\]){2,}/g,run=>run.match(/\[[^\]]+\]/g)!.sort().join(""))
    .replace(/\s*([>+~,])\s*/g,"$1").replace(/\(\s+/g,"(").replace(/\s+\)/g,")")
    .replace(/\s+/g," ").trim().replaceAll(":is(&)","&");
  // A whole argument list can be wrapped in :is(). Keep partial lists,
  // combinators and the distinction between &:has and & :has intact.
  return normalized.replace(/:(has|not|is|where)\(:is\(((?:[^()]|\([^()]*\))*)\)\)/g,":$1($2)");
}

type StyleRule = {selector:string; parents:string[]};
function styleRules(html:string) {
  const rules:StyleRule[] = [];
  for (const match of html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    parse(match[1]!).walkRules(rule=>{
      if (!/:has\(/i.test(rule.selector)) return;
      const parents:string[] = [];
      for (let p=rule.parent; p && p.type!=="root"; p=p.parent) if (p.type==="rule") parents.push(p.selector);
      rules.push({selector:rule.selector,parents});
    });
  }
  return rules;
}

// Bind expanded forms to their actual enclosing style rules (through e.g.
// @media). A parent list is one :is() selector, not a set of extra copies.
function sourceIndex(rules:StyleRule[]) {
  const index = new Map<string,Arm[]>();
  function add(selector:string, arm:Arm) {
    const k = sourceKey(selector);
    if (!index.has(k)) index.set(k,[]);
    const bucket = index.get(k)!;
    if (!bucket.includes(arm)) bucket.push(arm);
  }
  for (const arm of catalog) add(arm.selector,arm);
  const original = matchSource(index);
  for (const {selector,parents} of rules) for (const child of list.comma(selector)) {
    if (!child.includes(":has(")) continue;
    const arm = original(child);
    if (!arm || !parents.length) continue;
    let forms = [child];
    for (const parent of parents) {
      const prefixes = [":is("+parent+")"];
      if (list.comma(parent).length===1) prefixes.push(parent);
      forms = forms.flatMap(form=>{
        const nested = form.includes("&") ? form : "& "+form;
        add(nested,arm);
        return prefixes.map(prefix=>nested.replaceAll("&",()=>prefix));
      });
      for (const form of forms) add(form,arm);
    }
  }
  return index;
}
function matchSource(index:Map<string,Arm[]>) {
  const used = new Set<number>();
  return (selector:string) => {
    const match = index.get(sourceKey(selector))?.find(a=>!used.has(a.id));
    if (match) used.add(match.id);
    return match;
  };
}

function cssomText(selector:string, nested=false) {
  return list.comma(selector).map(arm=>{
    const text = nested && !arm.includes("&") ? "& "+arm : arm;
    return text.replace(/\[([-\w]+)([~|^$*]?=)(?:'([^']*)'|([-\w]+))\]/g,
      (_,name,op,quoted,bare)=>"["+name+op+'"'+(quoted ?? bare)+'"]')
      .replace(/\s*([>+~])(?![=])\s*/g," $1 ").replace(/\(\s+/g,"(").replace(/,\s*/g,", ").trim();
  }).join(", ");
}

async function emittedSmall() {
  const db = createDb();
  try {
    const bindings = {...env(db),CACHE:makeKvStub().kv};
    Object.assign(bindings.MEDIA,{ get:async ()=>null });
    const ids = await loadFixture(async (method,path,body)=>{
      const response = await admin.request("/api/admin/leadgen"+path,{
        method, headers:{"content-type":"application/json"}, body:body === undefined ? undefined : JSON.stringify(body),
      },bindings);
      return {status:response.status,text:await response.text()};
    },fixture(),id=>markOlderEngine(db,id));
    seedSmall({db,ids,part(entry) {
      const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
        .get(ids.sections[entry]!) as {content_json:string};
      return JSON.parse(row.content_json).components[1];
    }});
    const path = "/admin/leadgen/sections/"+ids.sections[email]+"/edit?quote_id="+ids.quote;
    const res = await admin.request(path,{},bindings);
    expect(res.status).toBe(200);
    const html = await res.text();

    const rules = styleRules(html);
    const index = sourceIndex(rules);
    const selectors = rules.map(r=>r.selector);
    // dynamic/l1/studio-vars.ts emits pairStyle once for each group
    // (vars and vars_section). Only !section installs the preview rule.
    // Read the emitted CSS literals without executing the client script.
    const dynamic = new Set<string>();
    for (const m of html.matchAll(/(?:style\.textContent\s*=|\+)\s*'([^'\n]*:has\([^'\n]*\{[^'\n]*\})'/g)) {
      const css = m[1]!;
      if (css.startsWith(".lg-choice-cell:has(")) selectors.push(css.split("{")[0]!);
      if (css.includes(":has(~ [data-l1-preview-for])")) dynamic.add(css.split("{")[0]!);
    }
    selectors.push(...dynamic);

    return {index,selectors:selectors.map((s,i)=>cssomText(s,!!rules[i]?.parents.length))};
  } finally { db.close(); }
}
const size = "SMALL";
const email = "part-email", choice = "part-choice", headline = "part-headline";
const core = [headline, "part-text", choice, email, "part-button"];
function seedSmall(editor: Pick<Editor,"db"|"ids"|"part">) {
  const ids: Record<string, string> = {};
  const components = core.map(entry => {
    const node = editor.part(entry);
    ids[entry] = node.question_id;
    delete node.look;
    delete node.layout;
    delete node.design_overrides;
    node.props = entry === "part-text" ? { role: "body", text: "Choose a trail." }
      : entry === "part-button" ? { label: "Continue" } : {};
    if (entry === choice) node.choices = ["Mist", "Pine", "Fern", "Brook"].map((label, i) => ({
      label, value: "option_" + (i + 1), analytics_id: "option_" + (i + 1),
    }));
    return node;
  });
  editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components }), editor.ids.sections[email]!);
  return { ids,count:components.length };
}
function section(editor:Editor,mode:"BASE") {
  return { page:editor.page,mode,...seedSmall(editor),index:new Map<string,Arm[]>() };
}
type Screen = ReturnType<typeof section>;
const panel = (page: Page, entry: string) => page.locator(`[data-insp-entry="${entry}"]:visible`).first();
const outline = (s: Screen, entry: string) =>
  s.page.locator(`[data-outline-qid="${s.ids[entry]}"] [data-outline-row]:visible`).first();
const picker = (style: Locator) => style.locator("select[data-here-role]").first();

async function settle(tab: Locator) {
  if (await picker(tab).count()) {
    // idlePanel defers the reply while a form field has focus.
    await tab.evaluate((el: any) => {
      const field = el.ownerDocument.activeElement;
      if (el.contains(field) && field.matches("input,textarea,select,[contenteditable]")) field.blur();
    });
    await tab.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached", timeout: 15_000 });
  }
  await ready(tab.page(), { most: 500 });
}

async function selectPart(s: Screen, entry: string, direct = false) {
  const { page, ids } = s;
  const id = ids[entry]!;
  if (direct) await page.evaluate(q => (globalThis as any).__LG_INSPECTOR__.studio.select(q), id);
  else for (let i = 0; i < 20 && !await panel(page, entry).isVisible(); i++) {
    const line = outline(s, entry);
    if (await line.isVisible()) await line.click();
    else await page.evaluate(q => (globalThis as any).__LG_INSPECTOR__.studio.select(q), id);
    if (!await panel(page, entry).isVisible()) await page.waitForTimeout(100);
  }
  await page.waitForFunction(q => (globalThis as any).__LG_INSPECTOR__.studio.selected()?.question_id === q, id);
  await panel(page, entry).waitFor();
}
async function tabFor(s: Screen, entry: string, name: string) {
  await selectPart(s, entry);
  const owner = panel(s.page, entry);
  const tab = owner.locator(`[data-insp-tab="${name}"]`).first();
  if (!await tab.isVisible()) await owner.locator(`[data-insp-tab-btn="${name}"]:visible`).first().click();
  await tab.waitFor();
  await settle(tab);
  return tab;
}

async function open(mode: "BASE") {
  for (const route of ["outline", "studio"]) {
    const end = Date.now() + 60_000;
    const starting = startEditor();
    let editor: Editor;
    try { editor = await limit(starting, 60_000); }
    catch (e) {
      log("OPEN FAILED", mode, size, route, reason(e));
      void starting.then(late => late.stop()).catch(() => {});
      if (/browserType.launch|Executable doesn't exist/.test(String(e))) throw e;
      continue;
    }
    const { page, ids } = editor;
    const pending: Request[] = [];
    const track = (r: Request) => {
      const path = new URL(r.url()).pathname;
      if (path.endsWith("/looks/plan") || path.endsWith("/quotes/" + ids.quote)) pending.push(r);
    };
    page.on("request", track);
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(60_000);
    try {
      const s = section(editor, mode);
      await limit((async () => {
        await page.addInitScript(isolateMutations);
        if (!live) await page.addInitScript(name => {
          const w = globalThis as any;
          if (w.top === w) w.__TIDY_SWITCH__ = name;
        }, mode);
        await page.setViewportSize({ width: 1280, height: 1000 });
        const path = `/admin/leadgen/sections/${ids.sections[email]}/edit?quote_id=${ids.quote}`;
        const navigate = () => page.goto("https://studio.test"+path, {
          waitUntil: route === "outline" ? "load" : "domcontentloaded",
        });
        if (live) await navigate();
        else s.index = await withEmission(path,navigate);
        await page.waitForFunction(id => {
          const studio = (globalThis as any).__LG_INSPECTOR__?.studio;
          return !!studio?.select && studio.state().public_id === id;
        }, ids.sections[email]!);
        await selectPart(s, email, route === "studio");
        const style = await tabFor(s, email, "Style");
        let answered = 0;
        do {
          await settle(style);
          while (answered < pending.length) {
            const request = pending[answered++]!;
            const response = await request.response();
            if (!response || await response.finished()) log("REQUEST FAILED", size, new URL(request.url()).pathname);
          }
          await settle(style);
        } while (answered < pending.length);
        await style.waitFor();
      })(), end - Date.now());
      if (live) {
        log("OPENED", mode, size, route, s.count + " parts", "1280x1000");
        return { editor, s };
      }
      const probe = await page.evaluate(() => {
        const w = globalThis as any, p = w.__TIDY_PROBE__;
        const closed = Array.from<any>(w.document.querySelectorAll("[data-builder-studio] [data-insp-root] [data-insp-entry][hidden]"));
        const styles = closed.map(el => w.getComputedStyle(el));
        return p && { name: p.mode, removed: p.removedRules, closed: closed.length,
          none: styles.filter(s => s.display === "none").length,
          skipped: styles.filter(s => s.contentVisibility === "hidden").length };
      });
      if (probe?.name !== mode || probe.removed !== 0)
        throw new Error("unexpected instrumentation " + JSON.stringify(probe));
      log("OPENED", mode, size, route, s.count + " parts", "1280x1000", "closed="+probe.closed,
        "display:none="+probe.none,"content-visibility:hidden="+probe.skipped);
      if (!probe.closed)
        throw new Error("unexpected closed panels " + JSON.stringify(probe));
      return { editor, s };
    } catch (e) {
      log("OPEN FAILED", mode, size, route, reason(e));
    }
    finally { page.off("request", track); page.setDefaultTimeout(12_000); }
    await limit(editor.stop(), 5000).catch(e => log("STOP", size, reason(e)));
  }
}

async function role(style: Locator, value: string) {
  const select = picker(style);
  const bar = style.locator("select[data-here-role] + [data-choice-bar]:visible").first();
  await style.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached" });
  const items = await select.locator("option").evaluateAll(nodes =>
    nodes.map((o: any) => ({ label: String(o.label), value: String(o.value) })));
  const to = items.findIndex(o => o.value === value);
  if (to < 0) throw new Error("missing role " + value);
  for (let i = 0; i < items.length; i++) {
    const from = await select.evaluate((el: any) => Number(el.selectedIndex));
    if (from === to) return;
    if (await bar.isVisible()) await bar.getByRole("button", { name: items[to]!.label, exact: true }).click();
    else {
      // A hidden picker can still own the role. Selecting by value avoids
      // waiting on the disabled intermediate roles during an arrow sequence.
      await select.selectOption({ value }, { force: true });
    }
    await settle(style);
  }
  throw new Error("role did not settle on " + value);
}

// Re-resolve after a plan reply. Even a remove/reinsert of the same input
// restarts the quiet period. Disconnect before starting any measurement.
async function reveal(tab: Locator, selectors: string[], expectedRole?: string) {
  const end = Date.now() + 12_000;
  while (Date.now() < end) {
    for (const selector of selectors) {
      const row = tab.locator(selector + ":not([data-insp-empty] *)").first();
      if (!await row.count()) continue;
      const toggles = row.locator("xpath=ancestor::details[not(@open)]/summary")
        .or(row.locator("xpath=ancestor::*[@data-look-tab]/*[@data-look-tab-toggle][@aria-expanded='false']"))
        .filter({ visible: true });
      for (let n = 0; n < 8 && !await row.isVisible() && await toggles.count(); n++) await toggles.first().click();
      if (!await row.isVisible()) continue;
      await row.scrollIntoViewIfNeeded();
      const stable = await row.evaluate(async (el: any, role) => {
        const w = el.ownerDocument.defaultView, start = w.performance.now();
        const tab = el.closest("[data-insp-tab]");
        let removed = false;
        const observer = new w.MutationObserver((records: any[]) => {
          if (records.some(r => Array.from<any>(r.removedNodes).some(n => n.contains(el)))) removed = true;
        });
        observer.observe(tab, { childList: true, subtree: true });
        try {
          do {
            await new Promise(w.requestAnimationFrame.bind(w));
            const list = tab.querySelector("select[data-here-role]");
            if (removed || !el.isConnected || !el.getClientRects().length ||
                (role && (list?.value !== role || list.disabled))) return false;
          } while (w.performance.now() - start < (role === "answer_text" ? 1500 : 1000));
          return true;
        } finally { observer.disconnect(); }
      }, expectedRole);
      if (stable && await row.isVisible()) return { row, selector };
    }
    const size = tab.locator('details[data-part-fold="Size"]:not([open]) > summary:visible')
      .or(tab.locator('button[data-look-tab-toggle][aria-expanded=false]:visible').filter({ hasText: /^\s*Size\b/ })).first();
    if (expectedRole === "answer_text" && await size.isVisible()) await size.click();
    else await tab.page().waitForTimeout(100);
  }
  throw new Error("missing or unstable " + selectors.join(" or ") + " at " + (expectedRole ?? "Content"));
}

async function performanceMetrics(cdp: CDPSession) {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const get = (name: string) => {
    const metric = metrics.find(m => m.name === name);
    if (!metric) throw new Error("missing CDP metric " + name);
    return metric.value;
  };
  return { origin:get("NavigationStart"), time:get("Timestamp"), rounds:get("RecalcStyleCount"),
    style:get("RecalcStyleDuration"), layouts:get("LayoutCount"), layout:get("LayoutDuration"),
    script:get("ScriptDuration"), nodes:get("Nodes") };
}

function median(values: number[]) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a,b) => a-b);
  const ms = (sorted[Math.floor(sorted.length/2)]! + sorted[Math.floor((sorted.length-1)/2)]!) / 2;
  return Math.round(ms*1e6)/1e6;
}

// Called in each frame. Keep CSSRule objects in place, even under imports,
// nesting, media, supports and layers. Query the original tree for every
// relative list before setting any attribute or assigning any selector.
function sheets() {
  const w = globalThis as any, doc = w.document, seen = new Set<any>();
  const entries: { rule:any; original:string }[] = [];
  function visit(sheet: any) {
    if (seen.has(sheet)) return;
    seen.add(sheet);
    try { walk(sheet); }
    catch (e) { throw new Error("Unreadable stylesheet "+(sheet.href ?? "inline")+" "+e); }
  }
  function walk(owner: any) {
    for (const rule of owner.cssRules) {
      if (rule.styleSheet) visit(rule.styleSheet);
      if (rule instanceof w.CSSStyleRule && /:has\(/i.test(rule.selectorText))
        entries.push({ rule,original:rule.selectorText });
      if (rule.cssRules) walk(rule);
    }
  }
  for (const sheet of [...doc.styleSheets,...doc.adoptedStyleSheets]) visit(sheet);

  return { entries,
    selectors:entries.map(e=>e.original),
    read:()=>entries.map(e=>String(e.rule.selectorText)),
    apply({output,marks}: Freeze) {
      const errors: string[] = [];
      const sets = marks.map(([arg,attr]) => {
        try {
          if (doc.querySelector("["+attr+"]")) throw new Error("existing "+attr);
          return Array.from<any>(doc.querySelectorAll(":has("+arg+")"));
        } catch (e) { errors.push(":has("+arg+") "+e); return []; }
      });
      if (errors.length) return errors;
      for (const [i,nodes] of sets.entries()) for (const node of nodes) node.setAttribute(marks[i]![1],"");

      for (const [i,{rule,original}] of entries.entries()) {
        const next = output[i]!;
        if (next === original) continue;
        try {
          rule.selectorText = next;
          // CSSOM can silently reject the assignment or a forgiving list arm.
          const tokens = (s: string) => s.match(/data-h-\d+|:has\(/gi)?.join(",") ?? "";
          if (tokens(rule.selectorText) !== tokens(next)) throw new Error("CSSOM returned "+rule.selectorText);
        } catch (e) {
          rule.selectorText = original;
          errors.push(original+" -> "+next+" "+e);
        }
      }
      return errors;
    },
  };
}

function verifyRewrite(selectors:string[],actual:string[],errors:string[]) {
  for (const [i,selector] of actual.entries()) {
    if (selector === selectors[i]) continue;
    try {
      const weights = (text:string) => list.comma(text).map(s=>inspect(s).weight.join(",")).join("/");
      if (weights(selector) !== weights(selectors[i]!)) errors.push("specificity "+selectors[i]+" -> "+selector);
    } catch (e) { errors.push(selector+" "+e); }
  }
}

const folder = process.env.PLAYWRIGHT_BROWSERS_PATH;
const offline = !!folder && folder !== "0" && existsSync(folder) && !readdirSync(folder).length;

// Make the H dictionary once. Even when two rules share an argument, returning
// one never changes the other's mark number or overwrites another comma arm.
type Freeze = { output:string[]; marks:[string,string][] };
type Patch = [number,string];
const all = catalog.map(a=>a.id);
const letterA = all.filter(id=>abc[id-1]==="A");
const proofIds = [3,7,9,39,83,183,234,381,406,438];
function marked(text:string, dictionary:Map<string,string>) {
  let result = text;
  for (const part of inspect(text).found.reverse()) {
    if (!dictionary.has(part.arg)) dictionary.set(part.arg,"data-h-"+dictionary.size);
    result = result.slice(0,part.start)+marker(dictionary.get(part.arg)!,part.weight)+result.slice(part.end);
  }
  return result;
}
function freezePlan(selectors:string[]):Freeze {
  const dictionary = new Map<string,string>();
  const output = selectors.map(s=>list.comma(s).map(t=>marked(t,dictionary)).join(", "));
  const errors:string[] = [];
  verifyRewrite(selectors,output,errors);
  if (errors.length || output.some(s=>s.includes(":has("))) throw new Error("Invalid H "+errors.join("\n"));
  return {output,marks:[...dictionary]};
}
function bind(selectors:string[], index:Map<string,Arm[]>) {
  const match = matchSource(index), h = freezePlan(selectors);
  const slots = new Map<number,{rule:number; arm:number; text:string}>();
  const unmatched:string[] = [];
  selectors.forEach((selector,rule)=>list.comma(selector).forEach((text,arm)=>{
    if (!text.includes(":has(")) return;
    const source = match(text);
    if (!source) unmatched.push(text);
    else slots.set(source.id,{rule,arm,text});
  }));
  const missing = all.filter(id=>!slots.has(id));
  const calls = (ids:number[])=>ids.reduce((n,id)=>n+inspect(slots.get(id)!.text).found.length,0);
  if (missing.length || unmatched.length || slots.size!==440 || calls(all)!==477 || calls(letterA)!==82)
    throw new Error(JSON.stringify({missing,unmatched,size:slots.size}));
  const frozen = h.output.map(s=>list.comma(s));
  function patches(ids:number[]):Patch[] {
    const delta = new Map<number,string[]>();
    for (const id of ids) {
      const {rule,arm,text} = slots.get(id)!;
      if (!delta.has(rule)) delta.set(rule,[...frozen[rule]!]);
      delta.get(rule)![arm] = text;
    }
    return [...delta].map(([rule,parts])=>[rule,parts.join(", ")]);
  }
  // Independent reference: rewrite the entire original text, skipping one
  // occurrence. Neither the slot map nor the cached H output selects the arm.
  function reference(id:number) {
    const lookup = matchSource(index), dict = new Map(h.marks);
    return selectors.map(s=>list.comma(s).map(t=>
      t.includes(":has(") && lookup(t)?.id===id ? t : marked(t,dict)).join(", "));
  }
  return {h,slots,patches,reference};
}

// Prefix of the branch leading to a call. A preceding comma in an enclosing
// :is/:where/:not starts a new alternative, not a new top-level selector.
// Count candidate anchors before testing this call (including negative uses).
function anchor(text:string, start:number) {
  const before = text.slice(0,start);
  const stack:{outer:string; branch:number}[] = [];
  for (const m of before.matchAll(/\[(?:"[^"]*"|'[^']*'|[^\]"'])*\]|:[\w-]+\(|[(),]/g)) {
    if (m[0].endsWith("(")) stack.push({outer:before.slice(stack.at(-1)?.branch??0,m.index),branch:m.index!+m[0].length});
    else if (m[0]===")") stack.pop();
    else if (m[0]==="," && stack.length) stack.at(-1)!.branch=m.index!+1;
  }
  let prefix = before.slice(stack.at(-1)?.branch??0).trimStart();
  for (const {outer} of stack.reverse()) {
    prefix = outer.trimStart()+(!/[\s>+~]$/.test(outer) && outer && /^[a-z]/i.test(prefix) ? ":is("+prefix+")" : prefix);
  }
  return !prefix || /[\s>+~]$/.test(prefix) ? prefix+"*" : prefix;
}
function describe(text:string) {
  const calls = inspect(text).found;
  const anchors = calls.map(c=>anchor(text,c.start));
  const args = calls.map(c=>c.arg.replace(/\[[^\]]*\]/g,"[attr]"));
  const flags = {
    universal: anchors.some(s=>/(^|[\s>+~])\*$/.test(s)) || args.some(s=>s.includes("*")),
    sibling: args.some(s=>/[+~]/.test(s)),
    ":not inside": args.some(s=>s.includes(":not(")),
    "on body": anchors.some(s=>/(?:^|[\s>+~])body$/.test(s)),
    list: calls.some(c=>list.comma(c.arg).length>1),
    "universal anchor": anchors.some(s=>/(^|[\s>+~])\*$/.test(s)),
    "explicit * inside": args.some(s=>s.includes("*")),
    "bare negative": args.some(s=>/(^|[\s>+~,]):not\(/.test(s)),
    "multiple calls": calls.length>1,
    "child": args.some(s=>s.includes(">")),
    "hidden": calls.some(c=>c.arg.includes("[hidden]")),
  };
  return {anchors,flags,forms:Object.keys(flags).filter(k=>flags[k as keyof typeof flags])};
}
function sequence(which:string) {
  const ids = [...all];
  if (which==="2") {
    let seed = 230;
    for (let i=ids.length-1;i>0;i--) {
      seed = (Math.imul(1664525,seed)+1013904223)>>>0;
      const j = Math.floor(seed/2**32*(i+1));
      [ids[i],ids[j]]=[ids[j]!,ids[i]!];
    }
  }
  return ids;
}

// Independently parse and rewrite all marked rules in the enclosing block.
// Use their order, since equal selector strings can be different occurrences.
function rewriteText(css:string,indices:number[],h:Freeze,expected:string[]) {
  const root = parse(css);
  let n = 0;
  root.walkRules(rule=>{
    if (!/\[data-h-\d+\]/.test(rule.selector)) return;
    const j = indices[n++]!;
    if (rule.selector!==h.output[j]) throw new Error("Text order mismatch at "+j);
    rule.selector = expected[j]!;
  });
  if (n!==indices.length) throw new Error("Missing marked rules in text comparison");
  return root.toString();
}

it.runIf(offline && !live)("matches all SMALL Chromium-style arms and restores exactly their own calls",async()=>{
  const {selectors,index} = await emittedSmall();
  const {h,slots,patches,reference} = bind(selectors,index);
  expect([...slots.keys()]).toEqual(all);
  expect(sequence(order).sort((a,b)=>a-b)).toEqual(all);
  const grouped = (texts:string[])=>"@media screen { .outer {\n"+
    texts.map((s,i)=>s+" { --rule: "+i+"; }").join("\n")+"\n} }";
  const indices = selectors.map((_,i)=>i);
  const frozenText = grouped(h.output);
  for (const id of sequence(order)) {
    const delta = patches([id]), slot = slots.get(id)!;
    expect(delta).toHaveLength(1);
    const [rule,text] = delta[0]!;
    const live = list.comma(text).filter(s=>s.includes(":has("));
    expect(live).toEqual([slot.text]);
    expect(inspect(text).found.length).toBe(inspect(catalog[id-1]!.selector).found.length);
    for (const query of describe(slot.text).anchors) inspect(query);
    if (proofIds.includes(id)) {
      const actual = [...h.output];
      actual[rule] = text;
      const expected = reference(id);
      expect(actual).toEqual(expected);
      expect(rewriteText(frozenText,indices,h,expected)).toBe(grouped(actual));
    }
  }
  const restored = [...h.output];
  for (const [i,text] of patches(all)) restored[i]=text;
  expect(restored).toEqual(selectors);
  expect(describe(slots.get(3)!.text).anchors).toEqual(["[data-insp-root] [data-insp-empty]"]);
  expect(describe(slots.get(9)!.text).forms).toEqual(expect.arrayContaining(["sibling",":not inside"]));
  expect(describe(slots.get(83)!.text).forms).toEqual(expect.arrayContaining(["on body","list"]));
  expect(describe(slots.get(188)!.text).anchors).toEqual(["& *"]);
  expect(describe(slots.get(229)!.text).flags.universal).toBe(true);
  expect(describe(slots.get(381)!.text).anchors).toHaveLength(4);
  log("LOAD","ORDER="+order,"SMALL Chromium spelling","440 arms","477 calls","A=82 calls","unmatched=0","10/10 text plans");
},30_000);

// Only filter the reversible probe mutations. Otherwise the editor's observer
// runs another entire tidy before CDP can take the second counter snapshot.
function isolateMutations() {
  const w = globalThis as any;
  if (w.top!==w) return;
  const Native = w.MutationObserver;
  w.MutationObserver = class extends Native {
    constructor(fn:Function) {
      super(function(this:any,records:any[],observer:any) {
        const target = w.__oneRuleTarget;
        if (target) records = records.filter(r=>{
          if (r.target!==target.row) return true;
          if (r.type==="attributes") return r.attributeName!=="hidden";
          return [...r.addedNodes,...r.removedNodes].some(n=>n!==target.span && n!==target.button);
        });
        if (records.length) fn.call(this,records,observer);
      });
    }
  };
}

type Tree = ReturnType<typeof sheets>;
type Axis = "attribute"|"children";
type Times = [number,number];
const axes = ["attribute","children"] as const;
const fmt = (t:Times)=>t.map(x=>x.toFixed(3)).join(" / ");
const med = (values:Times[]):Times=>[median(values.map(t=>t[0])),median(values.map(t=>t[1]))];

// Executed in the page once, retaining the same row, marks and rule objects.
function instrument(tree:Tree, selector:string) {
  const w = globalThis as any, doc = w.document;
  const tab = '[data-insp-entry="part-email"]:not([hidden]) [data-insp-tab="Style"]:not([hidden])';
  const row = Array.from<any>(doc.querySelectorAll(tab+' '+selector))
    .find(el=>!el.matches("[hidden],[data-insp-empty]") &&
      el.getClientRects().length && w.getComputedStyle(el).visibility==="visible");
  if (!row) throw new Error("No painted Email Style row");
  const span = doc.createElement("span"), button = doc.createElement("button");
  button.type = "button";
  w.__oneRuleTarget = {row,span,button};
  const now = w.performance.now.bind(w.performance);
  const frozen = tree.read();
  let active:number[] = [];
  function assign(i:number, text:string) {
    const rule = tree.entries[i]!.rule;
    if (!rule.parentStyleSheet) throw new Error("Detached rule "+i);
    rule.selectorText = text;
    if (rule.selectorText!==text) throw new Error("CSSOM refused #"+i+" "+text+" => "+rule.selectorText);
  }
  function flush() {
    if (!row.isConnected || row.hidden || !row.closest(tab) || !row.getClientRects().length)
      throw new Error("Lost the Email Style row");
    void row.offsetHeight;
  }
  function reset() {
    for (const i of active) assign(i,frozen[i]!);
    active = [];
    flush();
  }
  function set(delta:Patch[]) {
    if (active.length) throw new Error("Missing H reset");
    for (const [i,text] of delta) {
      active.push(i);
      assign(i,text);
    }
    // Force the expensive stylesheet invalidation and layout outside the timer.
    flush();
  }
  function rounds(kind:Axis, n:number) {
    const times:number[] = [];
    for (let k=0;k<n;k++) {
      const on = k%2===0;
      if (kind==="attribute") row.hidden = on;
      else if (on) row.append(span,button);
      else { span.remove(); button.remove(); }
      const start = now();
      const display = w.getComputedStyle(kind==="children" && on ? button : row).display;
      const end = now();
      if (!display) throw new Error("No computed style");
      times.push(end-start);
    }
    return times;
  }
  function prepare(delta:Patch[]) {
    set(delta);
    rounds("attribute",2);
    rounds("children",2);
    flush();
  }
  function measure(delta:Patch[], n=20) {
    try {
      prepare(delta);
      return [rounds("attribute",n),rounds("children",n)];
    } finally { reset(); }
  }
  // Reparse the complete text of the containing top-level rule in a detached
  // sheet, preserving nesting and sibling order even under grouping rules.
  function top(rule:any) {
    while (rule.parentRule) rule = rule.parentRule;
    return rule;
  }
  function containing(i:number) {
    const root = top(tree.entries[i]!.rule);
    const indices = tree.entries.flatMap(({rule},j)=>top(rule)===root ? [j] : []);
    return {css:String(root.cssText),indices};
  }
  function proof(delta:Patch[], css:string, expected:string[]) {
    const i = delta[0]![0];
    const root = top(tree.entries[i]!.rule);
    const reference = new w.CSSStyleSheet();
    reference.replaceSync(css);
    try {
      set(delta);
      if (reference.cssRules.length!==1 || root.cssText!==reference.cssRules[0].cssText ||
          tree.read().some((s,j)=>s!==expected[j])) throw new Error("CSSOM vs text mismatch "+i);
    } finally { reset(); }
  }
  return {prepare,reset,rounds,measure,containing,proof,
    label:row.outerHTML.split(">")[0].slice(0,220)};
}

async function prepareRow(s:Screen) {
  const {page} = s;
  const style = await tabFor(s,email,"Style");
  const input = await picker(style).locator('option[value="input"]').count() ? "input" : undefined;
  if (input) await role(style,input);
  await reveal(style,[border],input);
  if (!await ready(page)) throw new Error("SMALL did not settle");
  return page.evaluateHandle(sheets);
}

async function install(s:Screen) {
  const {page,index} = s;
  const main = await prepareRow(s);
  const plan = bind(await main.evaluate(t=>t.selectors),index);
  for (const frame of page.frames()) {
    const root = frame===page.mainFrame();
    const handle = root ? main : await frame.evaluateHandle(sheets);
    const original = await handle.evaluate(t=>t.selectors);
    const h = root ? plan.h : freezePlan(original);
    const errors = await handle.evaluate((t,args)=>t.apply(args),h);
    const actual = await handle.evaluate(t=>t.read());
    verifyRewrite(original,actual,errors);
    if (errors.length) throw new Error(errors.join("\n"));
    if (root) expect(actual).toEqual(h.output);
    else await handle.dispose();
  }
  if (!await ready(page)) throw new Error("H did not settle");
  const probe = await main.evaluateHandle(instrument,border);
  for (const id of proofIds) {
    const expected = plan.reference(id);
    const delta = plan.patches([id]);
    const [i,text] = delta[0]!;
    expect(expected[i]).toBe(text);
    const {css,indices} = await probe.evaluate((p,i)=>p.containing(i),i);
    const rewritten = rewriteText(css,indices,plan.h,expected);
    await probe.evaluate((p,a)=>p.proof(a.delta,a.css,a.expected),{delta,css:rewritten,expected});
  }
  log("CSSOM","440 arms, unmatched=0, 10/10 text reparses",proofIds,"row",await probe.evaluate(p=>p.label));
  return {probe,plan};
}
type Setup = Awaited<ReturnType<typeof install>>;

async function checked({probe}:Setup,cdp:CDPSession,delta:Patch[],id:number,failures:string[]):Promise<Times> {
  await probe.evaluate((p,d)=>p.prepare(d),delta);
  try {
    const results:Times = [0,0];
    for (const [j,axis] of axes.entries()) {
      for (let attempt=0;attempt<3;attempt++) {
        const before = await performanceMetrics(cdp);
        const times = await probe.evaluate((p,k)=>p.rounds(k,20),axis);
        const after = await performanceMetrics(cdp);
        const rounds = after.rounds-before.rounds;
        const total = times.reduce((a,b)=>a+b,0);
        const style = 1000*(after.style-before.style);
        const exact = rounds===20;
        const close = Math.abs(total-style)<=Math.max(0.25*style,2);
        log("CDP","#"+id,axis,"RecalcStyleCount="+rounds,"RecalcStyleDuration ms="+style.toFixed(3),
          "read total ms="+total.toFixed(3),"median="+median(times).toFixed(3),
          "CDP ms/round="+(style/rounds).toFixed(3),exact && close ? "OK" : "CHECK MISMATCH");
        results[j] = median(times);
        if (exact && close) break;
        // Finish all five checks and preserve the sweep even on a noisy page.
        if (attempt===2) failures.push("#"+id+" "+axis);
      }
    }
    return results;
  } finally { await probe.evaluate(p=>p.reset()); }
}

const liveFile = process.env.LIVE_FILE ?? "LIVE.json";
const setFile = process.env.SET_FILE ?? "SET.json";
const searchFile = process.env.SEARCH_FILE ?? "search.json";
const phase = process.env.PHASE ?? "all";
if (!["all","search","cross","report"].includes(phase)) throw new Error("Unknown PHASE "+phase);

function stats(times:number[]) {
  if (times.length!==200 || times.some(t=>!Number.isFinite(t) || t<0)) throw new Error("Invalid LIVE samples");
  return {median:median(times),p90:Number([...times].sort((a,b)=>a-b)[179]!.toFixed(6))};
}
async function measureLive(s:Screen) {
  const main = await prepareRow(s);
  // Untouched live CSS, same warm-up, two reversible writes and timed reads.
  const probe = await main.evaluateHandle(instrument,border);
  const series = await probe.evaluate(p=>p.measure([],200));
  const result = {order,rounds:200,attribute:stats(series[0]!),children:stats(series[1]!)};
  log("RULER",await probe.evaluate(p=>p.label),"ms",JSON.stringify(result));
  writeFileSync(liveFile,JSON.stringify(result,null,2)+"\n");
}
function readLive():Times {
  const data = JSON.parse(readFileSync(liveFile,"utf8"));
  if (data.order!==order || data.rounds!==200 || !axes.every(k=>
    Number.isFinite(data[k]?.median) && data[k].median>=0 &&
    Number.isFinite(data[k]?.p90) && data[k].p90>=data[k].median))
    throw new Error("Invalid live ruler "+liveFile);
  return [data.attribute.median,data.children.median];
}
function caps(ruler:Times,h:Times):Times {
  return [Math.max(ruler[0],h[0]+1),Math.max(ruler[1],h[1]+1)];
}
const fits = (t:Times,cap:Times)=>t[0]<=cap[0] && t[1]<=cap[1];
type Measure = (ids:number[])=>Promise<Times>;
type Price = {id:number; selector:string; ms:Times};
// Stable sorting preserves each machine's sweep order for ties.
const byPrice = (a:Price,b:Price)=>Math.max(...a.ms)-Math.max(...b.ms);

// The accepted prefix can have holes. Always measure the whole candidate
// on H, including earlier successes even when descending into a right half.
async function giveBack(cheap:number[], measure:Measure, cap:Times, trace=log) {
  const kept:number[] = [], failed:number[] = [], set:number[] = [];
  let step = 0;
  async function tryBlock(block:number[], retry=false):Promise<void> {
    const candidate = kept.concat(block);
    const t = await measure(candidate);
    const ok = fits(t,cap);
    trace(retry ? "RETRY" : "BLOCK",++step,"kept="+kept.length,"try="+block.length,
      fmt(t),ok ? "KEEP" : block.length>1 ? "SPLIT" : "MISS",block);
    if (ok) kept.push(...block);
    else if (block.length===1) (retry ? set : failed).push(block[0]!);
    else {
      const mid = Math.floor(block.length/2);
      await tryBlock(block.slice(0,mid));
      await tryBlock(block.slice(mid));
    }
  }
  if (cheap.length) await tryBlock(cheap);
  for (const id of failed.reverse()) await tryBlock([id],true);
  return {kept,set};
}

it.runIf(offline)("recovers seven interacting rules from 440 cheap singles and retries misses in reverse",async()=>{
  const planted = [7,39,111,143,234,381,438];
  const ids = sequence(order);
  // Each planted rule only becomes expensive in combination with another
  // rule. Alternate which limit is exceeded. All singles cost the same.
  const ordinary = ids.find(id=>!planted.includes(id))!;
  const cheap = [ordinary,...ids.filter(id=>id!==ordinary)];
  const cap = caps([3,0.2],[0.5,0.25]);
  expect(cap).toEqual([3,1.25]);
  const price = (active:number[]):Times=>{
    const i = planted.findIndex(id=>active.includes(id));
    return i<0 || active.length===1 ? cap : i%2 ? [3.1,1] : [1,1.3];
  };
  expect(cheap.every(id=>fits(price([id]),cap))).toBe(true);
  const attempts:number[] = [];
  const result = await giveBack(cheap,async active=>{
    expect(new Set(active).size).toBe(active.length);
    attempts.push(active.at(-1)!);
    return price(active);
  },cap,()=>{});
  expect(result.kept).toEqual(cheap.filter(id=>!planted.includes(id)));
  expect(result.set).toEqual(cheap.filter(id=>planted.includes(id)).reverse());
  expect(attempts.slice(-7)).toEqual(result.set);
  // A pure seven-way interaction needs just one replacement.
  const joint = await giveBack(cheap,async active=>planted.every(id=>active.includes(id)) ? [4,1] : cap,cap,()=>{});
  expect(joint.set).toEqual([result.set[0]]);
  expect(joint.kept).toHaveLength(439);
  let missed = false;
  const retry = await giveBack([1,2,3],async active=>{
    if (active.includes(3)) return [1,2];
    if (active.includes(1) && !missed) { missed=true; return [4,1]; }
    return cap;
  },cap,()=>{});
  expect(retry).toEqual({kept:[2,1],set:[3]});
  expect(stats(Array.from({length:200},(_,i)=>200-i))).toEqual({median:100.5,p90:180});
});

function describeSet(prices:Price[],set:number[]) {
  const distinct = new Set<string>();
  const byLetter:Record<string,number> = {A:0,B:0,C:0};
  const byForm:Record<string,number> = {other:0};
  const rules = prices.filter(p=>set.includes(p.id)).reverse().map(({id,selector,ms})=>{
    const {anchors,forms,flags} = describe(selector);
    const letter = abc[id-1]!, source = catalog[id-1]!.source;
    byLetter[letter] = byLetter[letter]!+1;
    for (const key of Object.keys(flags)) byForm[key] ??= 0;
    if (!forms.length) forms.push("other");
    for (const key of forms) byForm[key] = byForm[key]!+1;
    const questions = inspect(selector).found.map((call,i)=>{
      const anchor = anchors[i]!, question = selector.slice(call.start,call.end);
      distinct.add(JSON.stringify([anchor,question]));
      return {anchor,question};
    });
    return {id,source,letter,forms,questions,attribute:ms[0],children:ms[1],selector};
  });
  return {rules,summary:{count:rules.length,byLetter,byForm,differentQuestions:distinct.size}};
}

it.runIf(offline)("ranks by peak milliseconds and counts unique anchor/question pairs",()=>{
  const prices:Price[] = [
    {id:3,selector:".a:has(> input)",ms:[1,3]},
    {id:4,selector:".a:has(> input) span",ms:[4,1]},
    {id:5,selector:".b:has(> input)",ms:[2,1]},
    {id:6,selector:".b:has(button)",ms:[1,2]},
  ];
  prices.sort(byPrice);
  expect(prices.map(p=>p.id)).toEqual([5,6,3,4]);
  const {rules,summary} = describeSet(prices,[3,4,5]);
  expect(rules.map(r=>r.id)).toEqual([4,3,5]);
  expect(summary).toMatchObject({count:3,byLetter:{C:3},byForm:{child:3},differentQuestions:2});
});

function report({prices,set,cap,ruler,h,confirmation}:SearchResult) {
  const {rules,summary} = describeSet(prices,set);
  log("SET",JSON.stringify(summary),"forms can overlap");
  log("COLUMNS","id","file:line","letter","anchor and :has question(s)","ms attribute / children","forms");
  for (const r of rules) log("SET RULE","#"+r.id,r.source,r.letter,JSON.stringify(r.questions),fmt([r.attribute,r.children]),r.forms);
  writeFileSync(setFile,JSON.stringify({order,...summary,rules,ruler,h,cap,confirmation},null,2)+"\n");
}

async function search(s:Screen,setup:Setup,measure:Measure,ruler:Times) {
  const {plan} = setup;
  const samples:Times[] = [], prices:Price[] = [];
  const base = await measure(all);
  const initial = await measure([]);
  const plant = await measure(letterA);
  log("CONTROL","BASE="+fmt(base),"H="+fmt(initial),"A="+fmt(plant),"ms attribute / children");
  if (!initial.every(v=>v>0) || !initial.some((v,i)=>Math.min(base[i]!,plant[i]!)>v))
    throw new Error("Unfit ruler or letter A did not reproduce the dear cost");
  samples.push(initial);
  log("SWEEP","main document varies, frames held at H","ORDER="+order,order==="2" ? "seed=230" : "source order","20 alternating rounds per mutation");
  const checks = new Set([3,39,183,381,438]);
  const failures:string[] = [];
  const cdp = await s.page.context().newCDPSession(s.page);
  try {
    await cdp.send("Performance.enable");
    for (const [i,id] of sequence(order).entries()) {
      const ms = checks.has(id) ? await checked(setup,cdp,plan.patches([id]),id,failures) : await measure([id]);
      prices.push({id,selector:plan.slots.get(id)!.text,ms});
      log("ONE",i+1,"#"+id,fmt(ms));
      if ((i+1)%100===0 || i+1===all.length) {
        const sample = await measure([]);
        samples.push(sample);
        log("H","after "+(i+1),fmt(sample));
      }
    }
  } finally { await cdp.detach(); }
  expect(failures,"CDP count or duration mismatch after three attempts").toEqual([]);
  const h = med(samples), cap = caps(ruler,h);
  if (h.some(v=>v<=0)) throw new Error("H below timer resolution");
  log("LIMIT","LIVE="+fmt(ruler),"H="+fmt(h),"max(LIVE,H+1 ms)="+fmt(cap));
  prices.sort(byPrice);
  const {kept,set} = await giveBack(prices.map(p=>p.id),measure,cap);
  const confirmation = [];
  for (let turn=1;turn<=3;turn++) {
    const BASE = await measure(all), SET = await measure(kept), H = await measure([]);
    confirmation.push({BASE,SET,H});
    log("CONFIRM",turn,"BASE="+fmt(BASE),"SET="+fmt(SET),"H="+fmt(H),fits(SET,cap) ? "PASS" : "OVER");
  }
  const typical = med(confirmation.map(c=>c.SET));
  log("CONFIRM MEDIAN","SET="+fmt(typical),"limit="+fmt(cap),fits(typical,cap) ? "PASS" : "OVER");
  return {order,prices,set,ruler,h,cap,confirmation};
}
type SearchResult = Awaited<ReturnType<typeof search>>;
function readSearch():SearchResult {
  const data:SearchResult = JSON.parse(readFileSync(searchFile,"utf8"));
  if (data.order!==order || data.prices.length!==all.length ||
      data.prices.map(p=>p.id).sort((a,b)=>a-b).some((id,i)=>id!==all[i]) ||
      data.set.some(id=>!all.includes(id)) || new Set(data.set).size!==data.set.length)
    throw new Error("Invalid search result "+searchFile);
  return data;
}
async function crossCheck({prices,cap}:SearchResult,measure:Measure) {
  for (const n of [10,20,40,80,160]) {
    const t = await measure(prices.slice(0,-n).map(p=>p.id));
    log("CROSS","BASE minus "+n+" dearest",fmt(t),"limit="+fmt(cap),fits(t,cap) ? "PASS" : "OVER",
      prices.slice(-n).reverse().map(p=>p.id));
  }
}
async function benchmark(s:Screen) {
  if (live) return measureLive(s);
  const ruler = readLive();
  const setup = await install(s);
  const {probe,plan} = setup;
  const measure:Measure = async ids=>{
    const series = await probe.evaluate((p,d)=>p.measure(d),plan.patches(ids));
    return [median(series[0]!),median(series[1]!)];
  };
  if (phase==="cross") return crossCheck(readSearch(),measure);
  const result = await search(s,setup,measure,ruler);
  if (phase==="search") writeFileSync(searchFile,JSON.stringify(result));
  else {
    await crossCheck(result,measure);
    report(result);
  }
}

it.skipIf(offline)("measures SMALL Email Style rounds and finds the replacement set",async()=>{
  if (!live && phase==="report") return report(readSearch());
  const deadline = Date.now()+whole-8000;
  const opened = await open("BASE");
  if (!opened) throw new Error("Could not open SMALL");
  try {
    await limit(benchmark(opened.s),Math.max(1,deadline-Date.now()));
    expect(opened.editor.errors).toEqual([]);
  } finally { await limit(opened.editor.stop(),5000); }
},whole);

// Run the same serialized functions Playwright receives. This exercises the
// CSSOM update/reset path and read boundaries, without claiming any timing.
it.runIf(offline && !live)("cycles 440 arms in memory with one mark pass and one read per mutation",async()=>{
  const {selectors,index} = await emittedSmall();
  const {h,patches} = bind(selectors,index);
  let writes = 0, reads = 0, toggles = 0, insertions = 0, removals = 0;
  let hidden = false, attached = 0, clock = 0;
  class CSSStyleRule {
    parentStyleSheet = {};
    constructor(private text:string) {}
    get selectorText() { return this.text; }
    set selectorText(text:string) { this.text = cssomText(text); writes++; }
  }
  const rules = selectors.map(s=>new CSSStyleRule(s));
  const marks = new Set<string>();
  const row = {
    outerHTML:"<div>",isConnected:true,closest:()=>true,matches:()=>false,getClientRects:()=>[1],
    get hidden() { return hidden; },
    set hidden(on:boolean) {
      if (on===hidden || attached) throw new Error("non-alternating toggle");
      hidden=on; toggles++;
    },
    append(...nodes:any[]) {
      if (hidden || attached || nodes.map(n=>n.tag).join()!=="span,button") throw new Error("bad insertion");
      attached=2; insertions++;
    },
  };
  const document = {
    styleSheets:[{cssRules:rules}],adoptedStyleSheets:[],
    querySelector:(q:string)=>marks.has(q.slice(1,-1)) ? {} : null,
    querySelectorAll:(q:string)=>q.startsWith(":has(")
      ? [{setAttribute:(name:string)=>marks.add(name)}] : [row],
    createElement:(tag:string)=>({tag,remove(){ if (--attached===0) removals++; }}),
  };
  const context = {document,CSSStyleRule,performance:{now:()=>clock},getComputedStyle:()=>{
    if (attached===1) throw new Error("read between sibling writes");
    reads++;
    clock+=hidden ? 1 : attached ? 2 : 3;
    return {display:hidden ? "none" : "block",visibility:"visible"};
  }};
  const tree:Tree = new Script("("+sheets.toString()+")()").runInNewContext(context);
  const instrumented = new Script("("+instrument.toString()+")(tree,selector)");
  const original:ReturnType<typeof instrument> = instrumented.runInNewContext({
    ...context,tree,selector:'[data-insp-control$="/style/border-colour"]',
  });
  const ruler = original.measure([],200);
  expect(stats(ruler[0]!)).toEqual({median:2,p90:3});
  expect(stats(ruler[1]!)).toEqual({median:2.5,p90:3});
  expect({writes,toggles,insertions,removals}).toEqual({writes:0,toggles:202,insertions:101,removals:101});
  toggles=insertions=removals=0;
  expect(tree.apply(h)).toEqual([]);
  expect(tree.read()).toEqual(h.output);
  expect([...marks]).toEqual(h.marks.map(([,attr])=>attr));
  const page:ReturnType<typeof instrument> = instrumented.runInNewContext({...context,tree,selector:border});
  writes=reads=0;
  for (const id of sequence(order)) {
    const series = page.measure(patches([id]));
    expect(series[0]).toEqual(Array.from({length:20},(_,i)=>i%2 ? 3 : 1));
    expect(series[1]).toEqual(Array.from({length:20},(_,i)=>i%2 ? 3 : 2));
  }
  expect({writes,reads,toggles,insertions,removals}).toEqual({
    writes:880,reads:440*44,toggles:440*22,insertions:440*11,removals:440*11,
  });
  expect(tree.read()).toEqual(h.output);
},30_000);
