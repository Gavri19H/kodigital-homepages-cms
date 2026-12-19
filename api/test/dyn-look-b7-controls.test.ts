// R-e (state/S2/spec-fix1.md; CONTRACT §8 row B7: "on 4 controls the editor shows one value and the measured element
// draws another ... confirm or clear each; every control must draw what it saves"; §9 check 7). Owner: "the sections
// are, in the CMS logic, a designless card, and the theme define the design language".
// The four B7 controls: Multi-select › Picked answer colour (props.dyn.multi_style.picked_colour), Choice › More style ›
// Answer text colour (props.choice_text.text_color_role), Button › Corners (design_overrides.corners), Page frame ›
// Width on desktop (section_slot.max_width_px). Each is set the way the editor sets it (R-a's harness,
// helpers/dyn-look-editor-save.ts: the editor's binding from the inspector bootstrap, written by the binder's collect)
// to a value other than the one the page draws before the edit, and saved through the admin router (a part: GET +
// PATCH /sections/:id with If-Match; the frame: GET + PUT /funnels/:id/frame). The stored record is read back, then the
// visitor page (resolved again from the stored rows), the editor preview, the canvas and Play are drawn (check-7
// harness drawPlace) and the computed property of the element the control styles is measured in Chromium at 390 and
// 1280.
// Funnels, picked at run time from the committed fixture (no ids written here): Funnel A = the first funnel the engine
// route reports classic whose served version has a Multi-select, a Choice answer group and a Button part, drawn as
// stored (classic) and, in a database of its own, marked newer-engine (markNewerEngine, draw-api v1 §7); Funnel B = the
// first funnel the engine route reports newer-engine (by its own data) on a saved theme, with the same three parts.
// A test passes when every element the control styles shows the saved value in that place at that width; Width on
// desktop at 390 passes when it draws as before the edit (the value is for desktop only). A save the product refuses
// (the engine guard's 409) stores nothing: it passes when nothing is stored and nothing drawn changes, and is reported
// as refused. Titles `<control> <funnel> <engine> <place> <width>`.
// S0 X58: the cells named in KNOWN (Width on desktop in Play, Funnel A, 1280; G2) pass while they fail as named and fail
// once they draw what they save; any other failing cell fails.
// G2 (S2-T3v): a classic page, the preview and Play draw no saved button corners, so the Studio does not offer Corners on a
// classic funnel: those cells check that the control is hidden there (cornersShown), and describe("G2: Corners") checks it
// is still offered on the newer engine. The canvas cells still measure the drawing (a stored value is still drawn there).
// describe("planted"): a measurement judged against a value the control did not save, and a page whose drawing of the
// element is overridden after the save, must each be flagged.
// Evidence: env LOOKS_B7_EVIDENCE=<file> writes the rows of state/S2/evidence/b7.json (each also printed as b7_row);
// env LOOKS_B7_DUMP=<dir> writes every document drawn after the save, for diagnosis.
// No Chromium → every test is skipped (the gate counts a skip as not passed).
import { existsSync, writeFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { VIEWPORTS, WIDTHS, type Width } from "../scripts/dyn-look/check7";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import type { ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { declareElements } from "../src/public/leadgen/look/index";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { todayRenderer, type Renderer } from "./helpers/dyn-look-base";
import { drawPlace, teardown, type Check7Harness } from "./helpers/dyn-look-check7-pages";
import { Records, call, editorBinding, editorWrite, saveControl, type Target } from "./helpers/dyn-look-editor-save";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { todayAdminRenderer } from "./helpers/dyn-look-preview";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv } from "./helpers/x06-a2-sqlite";
import { createContext, Script } from "node:vm";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import admin from "../src/admin/router";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const TIMEOUT = 600_000;
const THEMES_KEY = "lg-funnel-themes";
const hasBrowser = existsSync(chromium.executablePath());
const test = hasBrowser ? it : it.skip;
if (!hasBrowser) console.log("b7 skipped: no Chromium for Playwright on this machine (npx playwright install chromium)");

type Obj = Record<string, unknown>;
type Row = Record<string, string | number | null>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const parse = (text: unknown): unknown => typeof text === "string" && text !== "" ? JSON.parse(text) : null;
const show = (v: unknown) => JSON.stringify(v) ?? "undefined";

// --- the runs: a funnel on an engine --------------------------------------------------------------------------------

export const PLACES = ["page", "preview", "canvas", "play"] as const;
type Place = (typeof PLACES)[number];
type Engine = "classic" | "newer";
interface Run { id: string; funnel: "Funnel A" | "Funnel B"; engine: Engine }
const RUNS: readonly Run[] = [
  { id: "A-classic", funnel: "Funnel A", engine: "classic" },
  { id: "A-newer", funnel: "Funnel A", engine: "newer" },
  { id: "B-newer", funnel: "Funnel B", engine: "newer" },
];
/** The part types every run's funnel must offer (one per part control below). */
const NEEDED = ["MultiChoiceCardGroup", "ButtonAnswerGroup", "ContinueButton"];

// --- the four controls ---------------------------------------------------------------------------------------------

/** One element kind the control styles, inside the edited part (or the page, for a frame control), and its property. */
interface Probe { name: string; selector: string; prop: string }
/** A value the editor can set, its label as the editor shows it, and the CSS value the page should then draw. */
interface Candidate { control: unknown; label: string; expect: string }
interface Case {
  key: string; label: string; control: string;
  /** The part types the control is set on; null = the funnel's frame. */
  types: readonly string[] | null;
  probes: Probe[];
  /** Answers put in their picked state before measuring (the state the control colours). */
  pick?: string;
  /** A desktop value: at 390 the page draws as before the edit. */
  desktopOnly?: boolean;
  /** Measured where a place draws none of the probes' elements: what that place draws instead. */
  fallback?: Probe[];
  candidates(tokens: Readonly<Record<string, string>>): Candidate[];
}
// Theme colour roles tried for a colour control, in order; the first whose colour differs from the drawing before the
// edit is set (the editor stores the role; the page should draw the funnel's colour for it).
const ROLES = ["error", "success", "accent", "brand_secondary", "text_muted"];
const roleCandidates = (tokens: Readonly<Record<string, string>>): Candidate[] =>
  ROLES.filter(r => typeof tokens[r] === "string" && tokens[r] !== "").map(r => ({ control: r, label: `Theme: ${r}`, expect: tokens[r]! }));

const CASES: readonly Case[] = [
  {
    key: "multi-picked", label: "Multi-select › Picked answer colour", control: "part-multi-select/style/picked-answer-colour",
    types: ["MultiChoiceCardGroup"], pick: ".lg-card-multi",
    probes: [
      { name: "picked answer border", selector: ".lg-card-multi", prop: "border-top-color" },
      { name: "picked answer tick", selector: ".lg-card-multi > .lg-check-badge", prop: "background-color" },
    ],
    candidates: roleCandidates,
  },
  {
    key: "choice-text", label: "Choice › More style › Answer text colour", control: "part-choice/style/more-style/answer-text-colour",
    types: ["ButtonAnswerGroup"],
    probes: declareElements("part-choice").filter(e => e.role === "answer_text").map(e => ({ name: "answer text", selector: e.selector, prop: "color" })),
    candidates: roleCandidates,
  },
  {
    key: "button-corners", label: "Button › Corners", control: "part-button/style/corners", types: ["ContinueButton"],
    probes: [{ name: "button", selector: ".lg-btn", prop: "border-top-left-radius" }],
    // components/presets.ts NODE_CORNERS_RADIUS_PX: sharp / rounded / pill → 0 / 8px / 20px.
    candidates: () => [{ control: "Square", label: "Square", expect: "0px" }, { control: "Rounded", label: "Rounded", expect: "8px" },
      { control: "Pill", label: "Pill", expect: "20px" }],
  },
  {
    key: "frame-width", label: "Page frame › Width on desktop", control: "theme-frame/background/content-area/width-on-desktop",
    types: null, desktopOnly: true,
    probes: [
      { name: "content column", selector: "#lg-funnel-root .lg-frame-slot", prop: "max-width" },
      { name: "column content", selector: "#lg-funnel-root .lg-frame-slot > .lg-content", prop: "max-width" },
    ],
    // Play draws the visitor's frame slot only for some frames (quotes-handlers.ts frameLayout); elsewhere its column is
    // the screen's own content box.
    fallback: [{ name: "content column (no frame slot drawn)", selector: "#lg-funnel-root .lg-content", prop: "max-width" }],
    candidates: () => [560, 520, 600].map(n => ({ control: n, label: `${n} px`, expect: `${n}px` })),
  },
];

// --- setup: one database per run --------------------------------------------------------------------------------------

function* walk(nodes: unknown, path: number[] = []): Generator<[Obj, number[]]> {
  if (!Array.isArray(nodes)) return;
  for (const [i, node] of nodes.entries()) {
    if (!isObj(node)) continue;
    yield [node, [...path, i]];
    yield* walk(node.children, [...path, i]);
  }
}

interface Harness { run: Run; h: Check7Harness; records: Records; tokens: Record<string, string>; engineReply: unknown }

let fetchStubbed = false;
/** The fixture database for one run, its funnel picked and (A-newer) marked, as a check-7 harness. */
async function harnessFor(run: Run, today: Renderer): Promise<Harness> {
  if (!fetchStubbed) { vi.stubGlobal("fetch", () => Promise.reject(new Error("No external requests"))); fetchStubbed = true; }
  const db = createDb();
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  const env = makeEnv(db);
  const { kv, store } = makeKvStub();
  env.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
    async list(o?: { prefix?: string }) {
      return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
    },
  });
  const themesJson = JSON.stringify(themes);
  store.set(THEMES_KEY, themesJson);
  const partial = { db, env, store, themesJson } as unknown as Check7Harness;
  const engineOf = async (funnel: Row) => {
    const res = await call(partial, "GET", `/funnels/${encodeURIComponent(String(funnel.public_id))}/engine`);
    return res.status === 200 ? (JSON.parse(res.text) as { dyn_engine?: unknown }).dyn_engine : undefined;
  };
  const wantNewer = run.funnel === "Funnel B";
  let picked: { funnel: Row; variant: Row; sections: Row[] } | undefined;
  for (const funnel of db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[]) {
    const themeId = (parse(funnel.theme_json) as { theme_id?: unknown } | null)?.theme_id;
    if (wantNewer && !(typeof themeId === "string" && themeId in themes)) continue;
    if (!wantNewer && !funnel.frame_config_json) continue;
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id").get(funnel.id) as Row | undefined;
    if (!variant) continue;
    const sections = db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections v JOIN leadgen_sections s ON s.id=v.section_id
      WHERE v.variant_id=? ORDER BY v.position, v.id`).all(variant.id) as Row[];
    const types = new Set(sections.flatMap(s => [...walk((parse(s.content_json) as Obj | null)?.components)].map(([n]) => String(n.type))));
    if (!NEEDED.every(t => types.has(t))) continue;
    if (await engineOf(funnel) !== wantNewer) continue;
    picked = { funnel, variant, sections };
    break;
  }
  if (!picked) throw new Error(`no ${run.funnel} in the fixture (${wantNewer ? "newer-engine on a saved theme" : "classic with a frame"}, with ${NEEDED.join(", ")})`);
  if (run.id === "A-newer") await markNewerEngine(db, String(picked.funnel.public_id));
  const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(picked.funnel.id) as Row;
  const engineReply = await engineOf(funnel);
  if (engineReply !== (run.engine === "newer")) throw new Error(`${run.id}: the engine route says dyn_engine=${show(engineReply)}`);
  const themeId = (parse(funnel.theme_json) as { theme_id?: unknown } | null)?.theme_id;
  const { variant, sections } = picked;
  const section = [...sections].sort((a, b) => String(b.content_json).length - String(a.content_json).length || Number(a.id) - Number(b.id))[0]!;
  const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
    ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
  const input = await today.resolve(env.DB, site, funnel, variant);
  const design = today.design(variant.funnel_design_id as string | null);
  const canvasShell = studioCanvasFrameSrcdoc(parse(section.content_json) as Parameters<Renderer["canvas"]>[0], design,
    { headline_text: section.headline_text as string, subheadline_text: section.subheadline_text as string });
  const frame = { frame: String(funnel.frame_config_json ?? ""), input };
  const h: Check7Harness = {
    db, env, store, themesJson, themeId: typeof themeId === "string" ? themeId : "", funnel, variant, sections, section, input,
    progress: { bar: frame, steps: frame }, canvasShell, today, admin: await todayAdminRenderer(),
    record: typeof themeId === "string" ? (themes as Record<string, Obj>)[themeId]! : {},
  };
  const tokens = (JSON.parse((await call(h, "GET", `/funnels/${encodeURIComponent(String(funnel.public_id))}/theme`)).text) as
    { effective_tokens?: Record<string, string> }).effective_tokens ?? {};
  return { run, h, records: new Records(h), tokens, engineReply };
}

/** The part the control is set on: the first part of the funnel (screen order) of one of the case's types. */
function targetOf(x: Harness, c: Case): Target {
  if (c.types === null) return { scope: "funnel", section: x.h.section, path: [], qid: "", type: "" };
  for (const section of x.h.sections) {
    for (const [node, path] of walk((parse(section.content_json) as Obj).components)) {
      if (!c.types.includes(String(node.type)) || typeof node.question_id !== "string") continue;
      if (entryForNode(node as { type: string }) !== c.control.split("/")[0]) continue;
      return { scope: "part", section, path, qid: node.question_id, type: String(node.type) };
    }
  }
  throw new Error(`${x.run.funnel} has no ${c.types.join(" / ")} part with a question id`);
}

// --- drawing and measuring ---------------------------------------------------------------------------------------------

/** The four places drawn from the stored rows: the visitor page resolved again, and the edited section (a frame control:
 *  the funnel's largest section) in the preview, the canvas and Play; the saved theme as the store holds it. */
async function drawAll(x: Harness, t: Target): Promise<Record<Place, string>> {
  const h = x.h;
  const record = h.themeId ? (JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>)[h.themeId] ?? null : null;
  const funnel = h.db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as Row;
  const site = h.db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
    ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
  const [input, section, stored] = [h.input, h.section, h.funnel];
  h.input = await h.today.resolve(h.env.DB, site, funnel, h.variant);
  h.funnel = funnel;
  h.section = h.db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(t.section.id) as Row;
  try {
    const out = {} as Record<Place, string>;
    for (const place of PLACES) out[place] = await drawPlace(h, place, record as Obj, undefined, null);
    return out;
  } finally { h.input = input; h.section = section; h.funnel = stored; }
}

interface Drawn { probe: string; prop: string; value: string; width: number; visible: boolean }
interface Measured { drawn: Drawn[]; expected: string[]; roles: Record<string, string>; engine: boolean }
// In the page: settle animations, put the answers in their picked state (pick), then every probe's elements inside the
// edited part (by question id, in the edited section) or the page (frame control), measured; `expect` values computed
// the same way (a probe element given the property), so "#hex", "0" and "rgb()" compare as Chromium draws them.
const MEASURE = `async (arg) => {
  const settle = () => Promise.race([Promise.all(document.getAnimations().filter(a => {
    const end = a.effect && a.effect.getComputedTiming().endTime; return typeof end === "number" && isFinite(end);
  }).map(a => a.finished.catch(() => undefined))), new Promise(r => setTimeout(r, 3000))]);
  await settle();
  let roots = arg.qid ? Array.from(document.querySelectorAll('[data-question-id="' + arg.qid + '"]')) : [document.documentElement];
  if (arg.qid && roots.some(r => r.closest("[data-lg-section-id]"))) roots = roots.filter(r => {
    const s = r.closest("[data-lg-section-id]"); return s && s.getAttribute("data-lg-section-id") === arg.pid; });
  const within = sel => { const out = []; for (const root of roots) {
    if (root.matches(sel) && !out.includes(root)) out.push(root);
    for (const el of root.querySelectorAll(sel)) if (!out.includes(el)) out.push(el);
  } return out; };
  if (arg.pick) { for (const el of within(arg.pick)) { el.setAttribute("aria-checked", "true"); el.classList.add("lg-selected"); }
    await new Promise(r => requestAnimationFrame(() => r())).then(settle); }
  const drawn = [];
  const read = probes => { for (const p of probes) for (const el of within(p.selector)) {
    const r = el.getBoundingClientRect();
    drawn.push({ probe: p.name, prop: p.prop, value: getComputedStyle(el).getPropertyValue(p.prop).trim(),
      width: Math.round(r.width * 100) / 100, visible: el.getClientRects().length > 0 });
  } };
  read(arg.probes);
  if (!drawn.length) read(arg.fallback);
  const probe = document.createElement("div"); probe.style.display = "block"; document.body.appendChild(probe);
  const expected = arg.expect.map(e => { probe.style.cssText = "display:block"; probe.style.setProperty(e.prop, e.value);
    return probe.style.getPropertyValue(e.prop) ? getComputedStyle(probe).getPropertyValue(e.prop).trim() : "(invalid " + e.value + ")"; });
  const roles = {};
  for (const r of arg.roles) { const v = getComputedStyle(roots[0] || document.documentElement).getPropertyValue("--lg-dyn-role-" + r).trim();
    probe.style.cssText = ""; probe.style.color = v; roles[r] = v ? getComputedStyle(probe).color : ""; }
  probe.remove();
  return { drawn, expected, roles, engine: !!document.querySelector("script[data-lg-dyn-engine]") };
}`;

// Each document as served (R-b's probe, helpers/dyn-look-behaviour-probe.ts): at its own address, with the dyn engine
// and the packs it names from their built files (a pack such as Multi-select's adds its sheet from its script); every
// other request 404 (no network).
const ORIGIN = "https://lg-b7.invalid";
const DYN_PATH = "/lg/runtime/dyn/";
const SCRIPTS = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
SCRIPTS.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
const served = new Map<Page, string>();
async function load(page: Page, html: string): Promise<void> {
  if (!served.has(page)) {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === ORIGIN && url.pathname === "/") return route.fulfill({ contentType: "text/html", body: served.get(page)! });
      const js = url.origin === ORIGIN && url.pathname.startsWith(DYN_PATH) ? SCRIPTS.get(url.pathname.slice(DYN_PATH.length)) : undefined;
      return js === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: js });
    });
  }
  served.set(page, html);
  await page.mouse.move(0, 0);
  await page.goto(ORIGIN + "/", { waitUntil: "load" });
  // Animations the engine starts after load (timers) are waited for too (as R-b's probe).
  await page.waitForTimeout(300);
}

async function measure(page: Page, html: string, t: Target, c: Case, expect: readonly string[]): Promise<Measured> {
  await load(page, html);
  const arg = { qid: t.scope === "part" ? t.qid : "", pid: String(t.section.public_id), pick: c.pick ?? "", probes: c.probes,
    fallback: c.fallback ?? [],
    expect: expect.flatMap(value => c.probes.slice(0, 1).map(p => ({ prop: p.prop, value }))), roles: ROLES };
  return await page.evaluate(`(${MEASURE})(${JSON.stringify(arg).replace(/</g, "\\u003c")})`) as Measured;
}

// --- one control on one run ----------------------------------------------------------------------------------------------

interface Cell {
  place: Place; width: Width; property: string; drawn: string; before: string; want: string; problems: string[];
  elements: number; engineMarked: boolean; probes: string; boxWidths: string;
}
interface Outcome {
  run: Run; c: Case; setLabel: string; setValue: unknown; storedPath: string; storedValue: unknown; refused: string | null;
  cells: Cell[]; roleColours: Record<string, string>;
}

const valueAt = (record: unknown, path: string): unknown => path.split(".").reduce<unknown>((at, k) => isObj(at) ? at[k] : undefined, record);
/** The stored value of the control's path at its scope (the part node, or the funnel's frame record). A part that
 *  stores a look reports its old field with its look: on a newer-engine funnel the save of a mapped control is stored
 *  in the part's look with the old field cleared (write-through, fix round 1 S2-B3a), and that is what it stored. */
function storedValue(x: Harness, t: Target, binding: ScalarBinding): unknown {
  if (t.scope === "part") {
    const node = x.records.node(t);
    const look = isObj(node) ? node.look : undefined;
    return look === undefined ? valueAt(node, binding.path) : { [binding.path]: valueAt(node, binding.path) ?? null, look };
  }
  const f = x.h.db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id=?").get(x.h.funnel.id) as Row;
  return valueAt(parse(f.frame_config_json), binding.path);
}

/** The judgement of one place × width: every element of every probe draws `want` (a desktop-only value at 390: draws as
 *  before the edit; a refused save: draws as before the edit). Problems name the saved value and what is drawn. */
export function judge(where: string, label: string, after: readonly Drawn[], before: readonly Drawn[], want: string, keep: boolean): string[] {
  if (!after.length) return [`${where}: no element the control styles is drawn`];
  const problems: string[] = [];
  for (const [i, d] of after.entries()) {
    const target = keep ? before[i]?.value : want;
    if (target === undefined) problems.push(`${where}: ${d.probe} #${i} was not drawn before the edit`);
    else if (d.value !== target) {
      problems.push(keep ? `${where}: ${d.probe} ${d.prop} changed from "${target}" to "${d.value}" though ${label} should not change it here`
        : `${where}: saved "${label}", so ${d.probe} ${d.prop} should be "${target}", but it draws "${d.value}"`);
    }
  }
  return problems;
}

let browser: Promise<Browser> | undefined;
let pages: Promise<Record<Width, Page>> | undefined;
function pagesOf(): Promise<Record<Width, Page>> {
  return pages ??= (async () => {
    const out = {} as Record<Width, Page>;
    for (const width of WIDTHS) {
      out[width] = await (await (browser ??= chromium.launch())).newPage({ viewport: VIEWPORTS[width] });
    }
    return out;
  })();
}

const harnesses = new Map<string, Promise<Harness>>();
const harnessOf = (run: Run) => {
  let pending = harnesses.get(run.id);
  if (!pending) harnesses.set(run.id, pending = todayRenderer().then(today => harnessFor(run, today)));
  return pending;
};

let queue: Promise<unknown> = Promise.resolve();
const jobs = new Map<string, Promise<Outcome>>();
/** One control on one run: drawn before the edit, set + saved as the editor does, read back, drawn again, measured. */
function jobOf(run: Run, c: Case): Promise<Outcome> {
  const id = `${run.id} ${c.key}`;
  let pending = jobs.get(id);
  if (!pending) {
    jobs.set(id, pending = queue.then(async () => {
      const x = await harnessOf(run);
      const tabs = await pagesOf();
      const binding = editorBinding(c.control);
      if (!binding) throw new Error(`the editor has no scalar binding for ${c.control}`);
      const t = targetOf(x, c);
      if (t.scope === "part") x.records.remember(t.section);
      x.records.reset(null);
      const candidates = c.candidates(x.tokens);
      if (!candidates.length) throw new Error(`${c.label}: no value to set on ${run.funnel}`);
      const beforeDocs = await drawAll(x, t);
      const before = {} as Record<Width, Partial<Record<Place, Measured>>>;
      for (const width of WIDTHS) {
        before[width] = {};
        for (const place of PLACES) before[width][place] = await measure(tabs[width], beforeDocs[place], t, c, candidates.map(k => k.expect));
      }
      // The value set: the first candidate whose drawing differs from the page's before the edit (at 1280 for a desktop
      // value, else at 390), on every element the page draws.
      const ref = before[c.desktopOnly ? 1280 : 390].page!;
      const firstProbe = ref.drawn.filter(d => d.probe === c.probes[0]!.name);
      const at = candidates.findIndex((_, i) => firstProbe.every(d => d.value !== ref.expected[i]));
      const set = candidates[at < 0 ? 0 : at]!;
      const want = ref.expected[at < 0 ? 0 : at]!;
      const prior = storedValue(x, t, binding);
      const refused = await saveControl(x.h, t, record => editorWrite(record, c.control, binding, set.control));
      const stored = storedValue(x, t, binding);
      const afterDocs = await drawAll(x, t);
      const dump = process.env.LOOKS_B7_DUMP;
      if (dump) for (const place of PLACES) writeFileSync(`${dump}/${run.id}-${c.key}-${place}.html`, afterDocs[place]);
      const cells: Cell[] = [];
      for (const width of WIDTHS) {
        for (const place of PLACES) {
          const m = await measure(tabs[width], afterDocs[place], t, c, [set.expect]);
          const b = before[width][place]!;
          const keep = refused !== null || (c.desktopOnly === true && width === 390);
          const where = `${place} ${width}`;
          const problems = judge(where, set.label, m.drawn, b.drawn, m.expected[0]!, keep);
          if (refused === null && show(stored) === show(prior)) problems.push(`${where}: the save stored nothing (${binding.path} = ${show(stored)})`);
          if (refused !== null && show(stored) !== show(prior)) problems.push(`${where}: the refused save still stored ${binding.path} = ${show(stored)}`);
          cells.push({ place, width, property: [...new Set(m.drawn.map(d => d.prop))].join(" / ") || c.probes[0]!.prop,
            drawn: [...new Set(m.drawn.map(d => d.value))].join(" | "), before: [...new Set(b.drawn.map(d => d.value))].join(" | "),
            want: keep ? "as before the edit" : m.expected[0]!, problems, elements: m.drawn.length, engineMarked: m.engine,
            probes: [...new Set(m.drawn.map(d => d.probe))].join(" / "), boxWidths: [...new Set(m.drawn.map(d => `${d.width}px`))].join(" | ") });
        }
      }
      return { run, c, setLabel: set.label, setValue: set.control, storedPath: `${t.scope === "part" ? `part ${t.type} ` : "funnel frame "}${binding.path}`,
        storedValue: stored, refused, cells, roleColours: before[390].page!.roles };
    }));
    queue = pending.catch(() => undefined);
  }
  return pending;
}

// --- evidence --------------------------------------------------------------------------------------------------------------

/** The cause of a confirmed control, by control × engine (file:line), from the diagnosis of this test's red runs; shown
 *  only beside a confirmed verdict (it never decides one). */
const CAUSES: Record<string, string> = {
  "button-corners classic": "components/presets.ts:4732 renderContinueButton draws design_overrides.corners only when " +
    "ctx.picture_branding is set (a newer-engine visitor page, serve.ts:1323 pictureEnabled; the canvas, " +
    "sections-handlers.ts:2746-2747 picture_editor) or the theme sets a button radius / part shape; a classic page, the " +
    "Preview pane and Play leave the saved corners out and draw the theme's radius (the canvas draws them)",
  "button-corners newer": "components/presets.ts:4732 (same gate): the Preview pane and Play requests carry no " +
    "picture_editor, so sections-handlers.ts:2746-2747 leaves ctx.picture_branding unset on a newer-engine funnel too; " +
    "with no theme button radius the saved corners are dropped there (the page and the canvas draw them)",
  "frame-width classic": "admin/leadgen/quotes-handlers.ts:6261 frameLayout (play_frame :6335) only for a newer-engine " +
    "frame with a card choice, and studio/play.ts:842-858 adds the visitor's frame slot only then; otherwise Play draws " +
    "the screen's own column (.lg-content) and never the saved width",
  "frame-width newer": "admin/leadgen/quotes-handlers.ts:6261 frameLayout (play_frame :6335) only for a newer-engine " +
    "frame with a card choice (this frame has none), and studio/play.ts:842-858 adds the visitor's frame slot only then; " +
    "otherwise Play draws the screen's own column (.lg-content) and never the saved width",
};

/** S0 X58: named known failures, by `<case key> <funnel> <engine> <place> <width>`, with the reason. Such a cell passes
 *  while it still fails as named, and fails once it draws what it saves (then it leaves this list). */
const G2_PLAY_WIDTH = "G2: Play draws no frame slot for non-card frames (quotes-handlers.ts:6261, play.ts:844); S5 frame_background row";
const KNOWN: Record<string, string> = {
  "frame-width Funnel A classic play 1280": G2_PLAY_WIDTH,
  "frame-width Funnel A newer play 1280": G2_PLAY_WIDTH,
};

// --- G2 (S2-T3v): Button › Corners is offered only where the page draws it -------------------------------------------------

const CORNERS = "part-button/style/corners";
/** Places where a classic page draws no saved button corners (presets.ts:4732), so Corners is not offered there. */
const cornersHidden = (c: Case, run: Run, place: Place) => c.key === "button-corners" && run.engine === "classic" && place !== "canvas";
const shown = new Map<string, Promise<{ shown: boolean; engineCalls: number }>>();
/** Whether the Studio inspector (mini-dom, as test/z4-editor-load-failures.test.ts), with the admin router answering on
 *  the run's database, still offers Corners after its engine check. The Studio asks the engine when a theme row's record
 *  is first read (studio-records.ts checkEngine, FULL-INT3) and opening a Button asks nothing
 *  (test/inspector-engine-ext-funnel-look.test.ts), so the run's Choice part is opened first, then its Button part.
 *  `ignoreFlag` (planted): the bootstrap's classic-hidden flag is turned off first. */
function cornersShown(run: Run, ignoreFlag = false): Promise<{ shown: boolean; engineCalls: number }> {
  const key = `${run.id} ${ignoreFlag}`;
  let pending = shown.get(key);
  if (!pending) shown.set(key, pending = (async () => {
    const x = await harnessOf(run);
    const t = targetOf(x, CASES.find(k => k.key === "button-corners")!);
    const choice = targetOf(x, CASES.find(k => k.key === "choice-text")!);
    const nodeOf = (at: Target) =>
      at.path.reduce<Obj>((n, i, k) => ((k === 0 ? (parse(at.section.content_json) as Obj).components : n.children) as Obj[])[i]!, {});
    let html = renderInspectorV2({ quoteId: Number(x.h.funnel.quote_id), sectionPublicId: String(t.section.public_id), live: true },
      { entries: ["part-choice", "part-button"] });
    if (ignoreFlag) html = html.split('"classicHidden":true').join('"classicHidden":false');
    const document = miniDocument(html);
    const engineCalls: string[] = [];
    const fetch = (url: string, init: RequestInit = {}) => {
      if (/\/funnels\/[^/]+\/engine$/.test(url)) engineCalls.push(url);
      return admin.request(url, init, x.h.env);
    };
    const location = { search: "?funnel=" + String(x.h.funnel.public_id) };
    const window = { location, confirm: () => true } as unknown as { __LG_INSPECTOR__: { populate(e: string, n: unknown): void } };
    const quiet = { error() {}, warn() {}, log() {}, info() {} };
    // The C-37 note goes just before the first hidden row (mini-dom has no insertBefore).
    const had = Object.hasOwn(MiniNode.prototype, "insertBefore");
    if (!had) Object.defineProperty(MiniNode.prototype, "insertBefore", { configurable: true, value(this: MiniNode, child: MiniNode, ref: MiniNode) {
      this.appendChild(child);
      this.childNodes.pop();
      this.childNodes.splice(this.childNodes.indexOf(ref), 0, child);
      return child;
    } });
    try {
      const context = createContext({ document, window, location, URLSearchParams, fetch, console: quiet });
      new Script(inspectorClientScript()).runInContext(context);
      new Script(studioRecordsScript()).runInContext(context);
      window.__LG_INSPECTOR__.populate("part-choice", nodeOf(choice));
      window.__LG_INSPECTOR__.populate("part-button", nodeOf(t));
      await vi.waitFor(() => { if (!engineCalls.length) throw new Error("no engine check"); }, { timeout: 5000 }).catch(() => undefined);
      for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
      const row = document.querySelector(`[data-insp-control="${CORNERS}"]`) as MiniNode | null;
      if (!row) throw new Error(`the Button panel has no ${CORNERS} row`);
      return { shown: !row.hasAttribute("data-insp-engine-only"), engineCalls: engineCalls.length };
    } finally { if (!had) Reflect.deleteProperty(MiniNode.prototype, "insertBefore"); }
  })());
  return pending;
}

function verdictOf(o: Outcome, cell: Cell): string {
  // Record ids in the product's reply are replaced (no production ids in the evidence).
  if (o.refused !== null) return `refused: the save is refused (${o.refused.replace(/\blg[a-z]{0,3}_[0-9A-Za-z]{8,}\b/g, "<funnel id>").slice(0, 200)}); nothing stored, nothing drawn changes`;
  if (!cell.problems.length) return cell.want === "as before the edit" ? "draws what it saves (desktop value: phone drawing unchanged)" : "draws what it saves";
  return `confirmed: saved ${show(o.storedValue)} (${o.setLabel}, should draw ${cell.want}), draws ${cell.drawn || "nothing"}`;
}

afterAll(async () => {
  const rows: Obj[] = [];
  for (const [id, pending] of jobs) {
    const o = await pending.catch((e: Error) => e);
    if (o instanceof Error) { console.log(`b7 ${id} not run: ${o.message}`); continue; }
    for (const cell of o.cells) {
      const verdict = verdictOf(o, cell);
      rows.push({ control: o.c.label, funnel: o.run.funnel, engine: o.run.engine, set_value: o.setLabel, stored_path: o.storedPath,
        stored_value: o.storedValue ?? null, place: cell.place, width: cell.width, element: cell.probes, drawn_property: cell.property, drawn_value: cell.drawn,
        drawn_box_width: cell.boxWidths,
        drawn_before_edit: cell.before, expected: cell.want, elements: cell.elements, verdict,
        cause: verdict.startsWith("confirmed") ? CAUSES[`${o.c.key} ${o.run.engine}`] ?? "" : "" });
      rows.at(-1)!.known_failure = KNOWN[`${o.c.key} ${o.run.funnel} ${o.run.engine} ${cell.place} ${cell.width}`] ?? null;
    }
    console.log(`b7_roles ${o.run.id} ${JSON.stringify(o.roleColours)}`);
  }
  for (const r of rows) console.log(`b7_row ${JSON.stringify(r)}`);
  const out = process.env.LOOKS_B7_EVIDENCE;
  if (out) writeFileSync(out, JSON.stringify(rows, null, 1) + "\n");
  console.log(`b7_json ${JSON.stringify({ rows: rows.length, jobs: jobs.size, confirmed: rows.filter(r => String(r.verdict).startsWith("confirmed")).length })}`);
  for (const p of Object.values((await pages?.catch(() => undefined)) ?? {})) await p.close();
  await (await browser?.catch(() => undefined))?.close();
  for (const pending of harnesses.values()) (await pending.catch(() => undefined))?.h.db.close();
  await teardown();
}, TIMEOUT);

describe("R-e: the four B7 controls draw what they save (classic and newer engine, page / preview / canvas / Play)", () => {
  for (const c of CASES) {
    for (const run of RUNS) {
      for (const place of PLACES) {
        for (const width of WIDTHS) {
          test(`${c.label} ${run.funnel} ${run.engine} ${place} ${width}`, async () => {
            if (cornersHidden(c, run, place)) {
              const { shown, engineCalls } = await cornersShown(run);
              expect(shown, `${c.label} is still offered on ${run.funnel} ${run.engine} (engine checks: ${engineCalls})`).toBe(false);
              return;
            }
            const o = await jobOf(run, c);
            const cell = o.cells.find(k => k.place === place && k.width === width)!;
            const known = KNOWN[`${c.key} ${run.funnel} ${run.engine} ${place} ${width}`];
            if (known !== undefined) {
              if (!cell.problems.length) throw new Error(`${c.label} ${run.funnel} ${run.engine} ${place} ${width}: a named ` +
                `known failure now draws what it saves (${cell.drawn}); take it out of KNOWN (${known})`);
              console.log(`b7_known ${c.key} ${run.funnel} ${run.engine} ${place} ${width}: ${known} — ${cell.problems.join("; ")}`);
              return;
            }
            if (cell.problems.length) {
              const cause = CAUSES[`${c.key} ${run.engine}`];
              throw new Error(`${c.label} ${run.funnel} ${run.engine} ${place} ${width} (${o.storedPath} = ${show(o.storedValue)}):\n` +
                cell.problems.join("\n") + (cause ? `\ncause: ${cause}` : ""));
            }
          }, TIMEOUT);
        }
      }
    }
  }
});

// The planted cases use Button › Corners on Funnel A newer: its measured drawing, judged against a value the control
// did not save, and its page after the save with the button's corners overridden by a planted rule.
describe("planted", () => {
  const c = CASES.find(k => k.key === "button-corners")!;
  const run = RUNS.find(r => r.id === "A-newer")!;

  test("a measurement judged against a value the control did not save is flagged", async () => {
    const o = await jobOf(run, c);
    const cell = o.cells.find(k => k.place === "page" && k.width === 390)!;
    const drawn: Drawn[] = cell.drawn.split(" | ").map(value => ({ probe: "button", prop: cell.property, value, width: 0, visible: true }));
    const other = ["0px", "8px", "20px"].find(v => !cell.drawn.split(" | ").includes(v))!;
    const red = judge("page 390", `not saved ${other}`, drawn, drawn, other, false);
    expect(red.length, "a value the control did not save").toBeGreaterThan(0);
    expect(red[0]).toMatch(/should be "(0px|8px|20px)", but it draws/);
  }, TIMEOUT);

  for (const width of WIDTHS) {
    test(`a page whose drawing of the element is overridden after the save is flagged (page ${width})`, async () => {
      const o = await jobOf(run, c);
      const x = await harnessOf(run);
      const tabs = await pagesOf();
      const t = targetOf(x, c);
      const docs = await drawAll(x, t);
      const saved = o.cells.find(k => k.place === "page" && k.width === width)!;
      expect(o.refused, "the planted cases need a saved value").toBeNull();
      const other = ["8px", "20px", "0px"].find(v => v !== saved.want)!;
      const planted = docs.page.replace(/<\/body>(?![\s\S]*<\/body>)/, `<style>[data-question-id="${t.qid}"].lg-btn{border-radius:${other}!important}</style></body>`);
      expect(planted, "the page carries the planted rule").not.toBe(docs.page);
      const m = await measure(tabs[width], planted, t, c, []);
      const red = judge(`page ${width}`, o.setLabel, m.drawn, m.drawn, saved.want, false);
      expect(red.length, "the planted drawing is reported").toBeGreaterThan(0);
      expect(red[0]).toContain(`draws "${other}"`);
    }, TIMEOUT);
  }
});

describe("G2: Corners", () => {
  for (const run of RUNS) {
    const hidden = run.engine === "classic";
    test(`Button › Corners ${run.funnel} ${run.engine}: ${hidden ? "not offered" : "still offered"} in the Studio`, async () => {
      const { shown, engineCalls } = await cornersShown(run);
      expect(engineCalls, "the Studio asks the engine once").toBe(1);
      expect(shown).toBe(!hidden);
    }, TIMEOUT);
  }
  // Planted: the same check on a rows list whose classic-hidden flag is ignored offers Corners on the classic funnel, so
  // the assertion above would fail.
  test("planted: with the flag ignored, Corners is offered on the classic funnel", async () => {
    const { shown } = await cornersShown(RUNS.find(r => r.engine === "classic")!, true);
    expect(shown).toBe(true);
  }, TIMEOUT);
});
