// One SMALL page. ORDER=1 for emission order, ORDER=2 for a seeded permutation.
// zz-h-why registers its own suite and exports nothing. Keep a local snapshot of
// its lexer, marker, source matching, opening and CSSOM walk for this experiment.
import { existsSync, readdirSync, readFileSync } from "node:fs";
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
        await page.addInitScript(name => {
          const w = globalThis as any;
          if (w.top === w) w.__TIDY_SWITCH__ = name;
        }, mode);
        await page.setViewportSize({ width: 1280, height: 1000 });
        const path = `/admin/leadgen/sections/${ids.sections[email]}/edit?quote_id=${ids.quote}`;
        s.index = await withEmission(path,() => page.goto("https://studio.test"+path, {
          waitUntil: route === "outline" ? "load" : "domcontentloaded",
        }));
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
  return Math.round(ms*1e6)/1e6; // eliminate subtraction noise at exactly 3x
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

it.runIf(offline)("matches all SMALL Chromium-style arms and restores exactly their own calls",async()=>{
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
const score = (t:Times,h:Times)=>Math.round(1e6*Math.max(t[0]/h[0],t[1]/h[1]))/1e6;

// Executed in the page once, retaining the same row, marks and rule objects.
function instrument(tree:Tree) {
  const w = globalThis as any, doc = w.document;
  const tab = '[data-insp-entry="part-email"]:not([hidden]) [data-insp-tab="Style"]:not([hidden])';
  const row = Array.from<any>(doc.querySelectorAll(tab+' [data-look-key="box.border.colour"]'))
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
  function measure(delta:Patch[]) {
    try {
      prepare(delta);
      return [rounds("attribute",20),rounds("children",20)];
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
  function census(queries:{rule:number; anchors:string[]}[]) {
    const sizes = new Map<any,number>();
    function below(el:any):number {
      if (!sizes.has(el)) {
        let n = 0;
        for (const child of el.childNodes) n+=1+below(child);
        sizes.set(el,n);
      }
      return sizes.get(el)!;
    }
    const cache = new Map<string,any[]>();
    return queries.map(({rule,anchors})=>{
      const unique = new Set<any>();
      for (let query of anchors) {
        for (let p=tree.entries[rule]!.rule.parentRule;p;p=p.parentRule) {
          if (!p.selectorText) continue;
          const parent = ":is("+p.selectorText+")";
          query = query.includes("&") ? query.replaceAll("&",()=>parent) : parent+" "+query;
        }
        if (!cache.has(query)) cache.set(query,Array.from(doc.querySelectorAll(query)));
        for (const el of cache.get(query)!) unique.add(el);
      }
      let largest = 0;
      for (const el of unique) largest = Math.max(largest,below(el));
      return {largest,count:unique.size};
    });
  }
  return {prepare,reset,rounds,measure,containing,proof,census,
    label:row.outerHTML.split(">")[0].slice(0,220)};
}

async function install(s:Screen) {
  const {page,index} = s;
  const style = await tabFor(s,email,"Style");
  const input = await picker(style).locator('option[value="input"]').count() ? "input" : undefined;
  if (input) await role(style,input);
  await reveal(style,['[data-look-key="box.border.colour"]'],input);
  if (!await ready(page)) throw new Error("SMALL did not settle");
  const main = await page.evaluateHandle(sheets);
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
  const probe = await main.evaluateHandle(instrument);
  const info = all.map(id=>{
    const {text,rule} = plan.slots.get(id)!;
    return {rule,...describe(text)};
  });
  const counts = await probe.evaluate((p,args)=>p.census(args),info.map(({rule,anchors})=>({rule,anchors})));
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
  return {probe,plan,counts,info};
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

type TestGroup = (ids:number[])=>Promise<boolean>;
type Minimum = {ids:number[]; status:string};

// Try both halves, then complements at progressively finer granularity.
// Complement tests keep the opposite half live for cross-half interactions.
// Never return a failed candidate on timeout. For A, check smaller cardinalities
// in increasing order if halving did not already attain the lower bound.
async function minimize(seed:number[], test:TestGroup, expired:()=>boolean, exhaustive:boolean):Promise<Minimum> {
  let best = seed;
  const lower = exhaustive ? 2 : 1; // the A fallback follows 440 cheap singles
  const seen = new Map<string,boolean>();
  const probe = async (part:number[])=>{
    if (part.length<lower || part.length>=best.length) return false;
    const key = part.join(",");
    if (!seen.has(key)) seen.set(key,await test(part));
    if (!seen.get(key)) return false;
    best = part;
    return true;
  };
  const stopped = ():Minimum=>({ids:best,status:"TIME LIMIT, upper bound"});
  let chunks = 2;
  while (best.length>lower) {
    const group = best;
    const width = Math.ceil(group.length/chunks);
    const parts:number[][] = [];
    for (let i=0;i<group.length;i+=width) parts.push(group.slice(i,i+width));
    for (const part of parts) {
      if (expired()) return stopped();
      if (await probe(part)) break;
    }
    if (best===group && parts.length>2) for (const part of parts) {
      if (expired()) return stopped();
      if (await probe(group.filter(id=>!part.includes(id)))) break;
    }
    if (best!==group) chunks = 2;
    else if (width===1) break;
    else chunks = Math.min(group.length,chunks*2);
  }
  if (exhaustive) {
    // A pair anywhere beats even a deletion-minimal triple. Do not materialize
    // all combinations, and label an interrupted search as an upper bound.
    const search = async (start:number,part:number[],size:number):Promise<boolean>=>{
      if (expired()) return false;
      if (part.length===size) return probe(part);
      for (let i=start;i<=seed.length-size+part.length;i++) {
        if (expired()) return false;
        if (await search(i+1,[...part,seed[i]!],size)) return true;
      }
      return false;
    };
    for (let n=2;n<best.length;n++) {
      if (await search(0,[],n)) break;
      if (expired()) return stopped();
    }
  }
  return {ids:best,status:exhaustive || best.length===1 ? "smallest" : "deletion-minimal"};
}

it.runIf(offline)("retains cross-half pairs, smaller competing groups and the last dear set on timeout",async()=>{
  const seed = all.slice(0,12);
  const interaction = async (ids:number[])=>ids.includes(1) && ids.includes(12);
  expect((await minimize(seed,interaction,()=>false,true)).ids).toEqual([1,12]);
  const mixed = async (ids:number[])=>[3,4,5].every(id=>ids.includes(id)) || await interaction(ids);
  expect((await minimize(seed,mixed,()=>false,true)).ids).toEqual([1,12]);
  expect((await minimize(seed,async ids=>ids.includes(11),()=>false,false)).ids).toEqual([11]);
  const partial = await minimize(seed,interaction,()=>true,true);
  expect(partial.ids).toEqual(seed);
  expect(partial.status).toContain("upper bound");
});

function report(setup:Setup, singles:Map<number,Times>, h:Times) {
  const {info,counts,plan} = setup;
  const ratio = (id:number)=>score(singles.get(id)!,h);
  const dear = all.filter(id=>ratio(id)>3).sort((a,b)=>ratio(b)-ratio(a) || a-b);
  const cheap = all.filter(id=>ratio(id)<=3);
  log("DEAR",dear.length,"either median >3x H","H ms (i)/(ii)="+fmt(h),"sorted by larger multiple");
  log("COLUMNS","id","ms (i) / (ii)","peak/H","file:line","letter","selector",
    "most descendant nodes","distinct candidate anchors","form");
  function row(kind:string,id:number,t:Times) {
    const {largest,count} = counts[id-1]!;
    log(kind,"#"+id,fmt(t),score(t,h).toFixed(2),catalog[id-1]!.source,abc[id-1],
      plan.slots.get(id)!.text,largest,count,info[id-1]!.forms.join(", ") || "other");
  }
  for (const id of dear) row("DEAR",id,singles.get(id)!);
  const names = [...Object.keys(info[0]!.flags),"other"];
  for (const name of names) {
    const count = (ids:number[])=>ids.filter(id=>{
      const forms = info[id-1]!.forms;
      return name==="other" ? !forms.length : forms.includes(name);
    }).length;
    const d = count(dear), c = count(cheap);
    log("FORM",name,"DEAR "+d+"/"+dear.length,"cheap "+c+"/"+cheap.length,
      d && d===dear.length && !c ? "all DEAR, no cheap" : d && !c ? "only among DEAR" : "");
  }
  return {dear,row};
}

async function benchmark(s:Screen, deadline:number) {
  const setup = await install(s);
  const {probe,plan} = setup;
  const samples:Times[] = [], singles = new Map<number,Times>();
  const cdp = await s.page.context().newCDPSession(s.page);
  await cdp.send("Performance.enable");
  const measure = async (ids:number[]):Promise<Times>=>{
    const series = await probe.evaluate((p,d)=>p.measure(d),plan.patches(ids));
    return [median(series[0]!),median(series[1]!)];
  };
  const drift = (label:string,first:Times,last:Times)=>{
    const change = last.map((v,i)=>100*(v/first[i]!-1));
    log("DRIFT",label,change.map(v=>v.toFixed(1)+"%").join(" / "),
      change.some(v=>Math.abs(v)>25) ? "WARNING >25%" : "within 25%");
  };
  async function ruler(name:string) {
    const h = await measure([]);
    samples.push(h);
    log("H",name,fmt(h));
    if (samples.length>1) drift("H "+name+" vs start",samples[0]!,h);
    return h;
  }
  const base = await measure(all);
  const initial = await measure([]);
  const plant = await measure(letterA);
  // No cost conclusions or per-selector timings before the positive control.
  const valid = initial.every(v=>v>0) && score([Math.min(base[0],plant[0]),Math.min(base[1],plant[1])],initial)>3;
  log(valid ? "A CONTROL PASS" : "UNFIT — STOP BEFORE SWEEP","A 82 calls="+fmt(plant),
    "BASE start="+fmt(base),"H start="+fmt(initial),"ms (i) hidden / (ii) span+button",
    "require nonzero H and A & BASE >3x H on a common mutation");
  if (!valid) throw new Error("Unfit ruler or letter A did not reproduce the dear cost");
  samples.push(initial);
  log("SWEEP","main document varies, frames held at H","ORDER="+order,order==="2" ? "seed=230" : "source order","20 alternating rounds per mutation");
  const checks = new Set([3,39,183,381,438]);
  const failures:string[] = [];
  for (const [i,id] of sequence(order).entries()) {
    if (Date.now()>=deadline-15_000) throw new Error("40 minute limit during sweep at "+i);
    const t = checks.has(id) ? await checked(setup,cdp,plan.patches([id]),id,failures) : await measure([id]);
    singles.set(id,t);
    log("ONE",i+1,"#"+id,fmt(t));
    if ((i+1)%100===0) await ruler("after "+(i+1));
  }
  await cdp.detach();
  log("CDP CHECK",failures.length ? "UNVERIFIED timings on "+failures.join(", ") : "5 rules, both mutations verified");
  await ruler("after 440");
  const h = med(samples);
  if (h.some(v=>v<=0)) throw new Error("H below timer resolution, unable to classify");
  const {dear,row} = report(setup,singles,h);
  const removed = new Set(dear);
  const end = Math.min(deadline-15_000,Date.now()+25*60_000);
  let step = 0;
  const expired = ()=>Date.now()>=end;
  async function reduce(seed:number[],label:string,exact:boolean,until:number) {
    const result = await minimize(seed,async ids=>{
      const t = await measure(ids);
      const hit = score(t,h)>3;
      log("STEP",++step,label,"live="+ids.length,fmt(t),hit ? "DEAR" : "cheap",
        "remaining ms="+Math.max(0,until-Date.now()),ids);
      return hit;
    },()=>Date.now()>=until,exact);
    log("GROUP",label,result.status,"n="+result.ids.length,result.ids);
    for (const id of result.ids) {
      removed.add(id);
      row("MEMBER (single ms)",id,singles.get(id)!);
    }
  }
  if (!dear.length) {
    const confirm = await measure(letterA);
    log("A RECHECK",fmt(confirm));
    if (score(confirm,h)<=3) throw new Error("A no longer dear against median H");
    await reduce(letterA,"A",true,end-30_000);
  }
  let rest = all.filter(id=>!removed.has(id));
  let residual = await measure(rest);
  const comparison = (label:string)=>log(label,"removed="+removed.size,"BASE="+fmt(base),
    "H="+fmt(h),"BASE minus removed="+fmt(residual),score(residual,h)>3 ? "still DEAR" : "cheap");
  comparison(dear.length ? "BASE minus DEAR" : "BASE minus A group");
  while (rest.length && score(residual,h)>3 && !expired()) {
    await reduce(rest,"residual",false,end);
    rest = all.filter(id=>!removed.has(id));
    residual = await measure(rest);
    comparison("RESIDUAL");
  }
  if (expired() && score(residual,h)>3) log("SEARCH TIME LIMIT","remaining DEAR",rest);
  const lastH = await ruler("end");
  const lastBase = await measure(all);
  log("END","BASE="+fmt(lastBase),"H="+fmt(lastH),"residual="+fmt(residual),"removed",Array.from(removed));
  drift("BASE end vs start",base,lastBase);
  expect(failures,"CDP count or duration mismatch after three attempts").toEqual([]);
}

it.skipIf(offline)("isolates each SMALL Email Style :has arm in one page",async()=>{
  const deadline = Date.now()+whole-8000;
  const opened = await open("BASE");
  if (!opened) throw new Error("Could not open SMALL");
  try {
    await limit(benchmark(opened.s,deadline),Math.max(1,deadline-Date.now()));
    expect(opened.editor.errors).toEqual([]);
  } finally { await limit(opened.editor.stop(),5000); }
},whole);

// Run the same serialized functions Playwright receives. This exercises the
// CSSOM update/reset path and read boundaries, without claiming any timing.
it.runIf(offline)("cycles 440 arms in memory with one mark pass and one read per mutation",async()=>{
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
  expect(tree.apply(h)).toEqual([]);
  expect(tree.read()).toEqual(h.output);
  expect([...marks]).toEqual(h.marks.map(([,attr])=>attr));
  const page:ReturnType<typeof instrument> = new Script("("+instrument.toString()+")(tree)")
    .runInNewContext({...context,tree});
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
