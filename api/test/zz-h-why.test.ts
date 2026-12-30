// Frozen :has() matches on SMALL. Only C2 touches the emitted script.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { list, parse } from "postcss";
import { Script } from "node:vm";
import admin from "../src/admin/router";
import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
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

const whole = 45 * 60_000;
const families = ["G1","G2","G3","G4","G5","G6"] as const;
const defaults = ["BASE","H","H115","HREST","H115+C2","H+C2",...families,"BASE"] as const;
const wakeModes = ["H-W1","H-W2","H-W3","H-W4","H-W5","H-only-W1W2","H-only-W1W2W3","H-only-W1toW4"] as const;
type WakeMode = typeof wakeModes[number];
const abcSets = {
  "H-only-A":"A", "H-only-B":"B", "H-only-AB":"AB", "H-only-C":"C",
  "H-A":"BC", "H-B":"AC", "H-C":"AB",
} as const;
type ABCMode = keyof typeof abcSets;
const sizeModes = ["BIG5000","BIG500","BIG50","REST500","ONE-BODY","ONE-PANEL","ONE-ROW"] as const;
type SizeMode = typeof sizeModes[number];
type Subset = WakeMode | ABCMode;
const abcModes = Object.keys(abcSets) as ABCMode[];
const subsets: Subset[] = [...wakeModes,...abcModes];
type Search = "HALVE" | "HALVE-AB";
type Mode = typeof defaults[number] | Subset | Search | SizeMode;
const allowed: readonly Mode[] = [...defaults,...subsets,...sizeModes,"HALVE","HALVE-AB"];
const selected = process.env.SWITCHES?.split(",").map(s => s.trim()).filter(Boolean).map(name => {
  if (!allowed.includes(name as Mode) || name === "BASE") throw new Error("Invalid SWITCHES entry " + name);
  return name as Mode;
});
const isSearch = (mode: Mode): mode is Search => mode === "HALVE" || mode === "HALVE-AB";
const halve = selected?.find(isSearch);
if (halve && selected?.length !== 1) throw new Error("Run SWITCHES="+halve+" on its own");
const isSubset = (mode: Mode): mode is Subset => subsets.some(m => m === mode);
const isSize = (mode: Mode): mode is SizeMode => sizeModes.some(m=>m===mode);
const bracket = (choices: readonly Mode[]): Mode[] => ["BASE","H",...choices.filter(m=>m!=="H"),"H","BASE"];
const modes: readonly Mode[] = !selected?.length ? bracket(sizeModes)
  : halve || selected.some(isSubset) || selected.some(isSize) ? bracket(selected) : ["BASE",...selected,"BASE"];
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

function swap(text: string, from: string, to: string) {
  if (!text.includes(from)) throw new Error("Missing source " + from.slice(0,90));
  return text.replaceAll(from, () => to);
}

// C excluded the fold itself via closest('details:not([open])'). In particular
// the painted(previousSibling) test at layout.ts:1039 never set data-after-setting
// on closed folds. panel-pieces.ts:27 assigns 6px per such boundary. Email
// loses Size and Shadow (after open Border), Choice loses Colour (after Size).
// Keep structural tests live (including empty -> populated). Defer row work
// until reveal. The existing MutationObserver processes open/hidden before
// paint. Include changes to the other visibility flags in the same delivery.
function repairedC() {
  let script = swap(inspectorLayoutScript, "'hidden','open','style'",
    "'hidden','open','aria-hidden','data-insp-off','data-insp-empty','data-studio-blank','style'");
  // filled() and hasSetting() decide what can open. They must also see rows
  // that were empty on the previous pass, including controls in inactive tabs.
  for (const prefix of ["[data-insp-control]:not([data-insp-control$=", "details[data-insp-group],details[data-part-fold]"]) {
    script = swap(script, "scan(entry, '" + prefix, "entry.querySelectorAll('" + prefix);
  }
  return swap(script, "if (context.closest(concealed)) return false;", `if (el.matches('details')) context = el.parentElement;
        if (el.matches('details > summary')) context = el.parentElement.parentElement;
        if (context.closest(concealed)) return false;`);
}

function emitted(html: string, mode: Mode) {
  return mode.endsWith("+C2") ? swap(html,inspectorLayoutScript,repairedC()) : html;
}

// The fixture fulfills routes in-process. Intercept the real response before
// Playwright receives a single byte, retaining the fixture's DB, KV and headers.
async function withEmission(path: string, mode: Mode, load: () => Promise<unknown>) {
  const request = admin.request.bind(admin);
  let html = "", error: unknown;
  const spy = vi.spyOn(admin, "request").mockImplementation(async (...args) => {
    const res = await request(...args);
    if (args[0] !== path) return res;
    try {
      const body = emitted(await res.text(), mode);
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

// Generated from git show 7316fa2c3 vs 7316fa2c3^1 (9d0c3f6c9, after 7428a89a4).
// Expand local template constants in sectionViewCss and builderStyles, parse with
// PostCSS, split with list.comma, subtract parent arms per file, then deduplicate.
// 130 + 1 new occurrences. Other added :has strings in the diff are JS queries.
const studio = "[data-builder-studio] [data-insp-root] :is([data-insp-entry^=part-],[data-insp-entry=section-settings])";
const added115 = [
  "[data-builder-studio] [data-insp-entry=section-settings] [data-timing-inside]:not([aria-current],:has([data-timing-alert]))",
  "[data-builder-studio] [data-insp-entry=section-settings] [data-insp-tab=Timing][data-one-by-one] [data-screen-timeline]:not(:has([data-timing-alert]))",
  "[data-builder-studio] [data-insp-entry=section-settings] [data-insp-tab=Timing][data-one-by-one] [data-timing-rows] :is([data-timing-part]:not(:has([data-timing-alert])),footer,[data-timing-track])",
  studio + " input[type=number]:has(+.form-help)",
  studio + " :is(.lg-inspector-conditional:not([data-reqcond-closed]),[data-cond-extra-row],[data-reqcond-extra-row]):not(fieldset:has(>legend))",
  studio + " [data-insp-form=joined]>label:has(>input[type=radio])",
  studio + " [data-insp-form=joined]>label:has(>input[type=radio]:checked)",
  studio + " [data-insp-form=list]>label:has(>input[type=radio])",
  studio + " [role=radiogroup]:has([data-l4=move-on])>.form-help",
  studio + " [data-look-key]:is(:has([data-here-dot]),[data-look-editing*=\"@desktop\"]) [data-part-shortcut=original]",
  studio + " [data-look-key]:has([data-part-shortcut=original]:not([hidden])):not(:has([data-here-dot]),[data-look-editing*=\"@desktop\"])>[data-look-input]",
  studio + " [data-insp-tab=Animation]:has([data-insp-control$=\"/count-up-when-shown\"] input:not(:checked)) [data-look-key^=\"motion.count.\"]:not(:has([data-here-dot]))",
  studio + " [data-look-input]:has([data-look-control=colour])",
  studio + " [data-look-key]:not(:has([data-here-dot])) [data-look-input] select",
  studio + " .studio-segmented:not([data-insp-form],[data-studio-switches],[data-insp-several],.lg-insp-pics):has(>button.active)",
  studio + " .studio-segmented:not([data-insp-form],[data-studio-switches],[data-insp-several],.lg-insp-pics):has(>button.active)>button",
  studio + " label:has(>input[type=checkbox]):not([hidden])",
  studio + " label:has(>input[type=checkbox])",
  studio + " label:has(>input[type=checkbox]) .form-label",
  studio + " .lg-insp-colour:has([data-studio-colour])",
  studio + " .lg-insp-colour:has([data-studio-colour]) [data-insp-swatch]",
  studio + " [data-studio-colour]:has(>select[hidden])",
  studio + " :is([data-studio-colour],[data-look-control=colour]):has(output:not(:empty))",
  studio + " fieldset:has(>legend)",
  studio + " [data-insp-type=toggle]:not([hidden]):has(>.form-label + [data-insp-widget-slot] input[type=checkbox])",
  studio + " [data-insp-type=toggle]:has(>[data-insp-widget-slot] input[type=checkbox])>.form-label",
  studio + " [data-insp-type=toggle]>[data-insp-widget-slot]:has(input[type=checkbox])",
  studio + " [data-address-row]:has(details:not([open]))",
  studio + " li.studio-pair:has(button)",
  studio + ">.builder-group:has(>b)",
  studio + ">.builder-group>b:has([data-outline-words])",
  studio + " table:has([data-message-label],[data-p08-column])",
  studio + " table:has([data-message-label],[data-p08-column]) tbody",
  studio + " table:has([data-message-label],[data-p08-column]) thead",
  studio + " tr:has([data-message-label],[data-p08-column])",
  studio + " tr:has([data-message-label],[data-p08-column]) :is(td,th)",
  studio + " tr:has([data-p08-column]) td:last-child",
  studio + " tr:has([data-p08-column]) button",
  studio + " [data-look-key]:has([data-fold-repeat]):not(:has([data-look-desktop]))>[data-look-reset]:not([hidden])",
  studio + " select:has(+[data-choice-bar])",
  "[data-builder-studio] [data-insp-root] [data-insp-entry^=part-] [data-insp-tab=\"Show when\"] [data-insp-control]:has([data-reqcond-wrap]:not([hidden]))>.form-label",
  studio + " label.lg-insp-toggle:has(>input[type=checkbox])",
  studio + " .studio-title-row label:has(>input[type=checkbox])",
  studio + " [data-insp-type=toggle]:not([hidden]):has(>.form-label):has(label.lg-insp-toggle>.form-label)",
  studio + " [data-insp-type=toggle]:has(label.lg-insp-toggle>.form-label)>.form-label",
  studio + " [data-insp-type=toggle] [data-insp-widget-slot]:has(label.lg-insp-toggle>.form-label)",
  studio + " [data-insp-type=toggle] [data-insp-widget-slot] label.lg-insp-toggle:has(>.form-label)",
  "[data-builder-studio] [data-insp-entry=section-settings] table+details:has([data-screen-role])",
  "[data-builder-studio] [data-insp-entry=section-settings] table:has([data-screen-role]) :is(th,td):nth-child(2)",
  studio + " .lg-choice-row:not(:has([data-answer-more][open])) [data-answer-format]",
  studio + " table:not(:has([data-stage-label],[data-message-label],[data-screen-role])) :is(td,th)+:is(td,th)",
  studio + " table:not(:has([data-stage-label],[data-message-label])) th",
  studio + " :is([data-studio-colour],[data-look-control=colour]):has(:focus-visible):not(:has([data-colour-menu] :focus-visible))",
  studio + " :is([data-picture-row-actions],.studio-pair:has(>:is([data-picture-row-action],[data-ai-upload])))",
  studio + " .studio-pair:has(>[data-ai-upload])>button",
  studio + " table:has([data-account-input])",
  studio + " table:has([data-account-input]) :is(td,th)",
  studio + " table:has([data-account-input]) :is(td,th):first-child",
  studio + " table:has([data-account-input]) button",
  studio + " table:has([data-account-input]) input",
  studio + " [data-insp-control$=\"/plans-shown\"] label:has(>input[type=checkbox])",
  studio + " [data-size-pixels]:not(:has([data-here-dot]))>[data-part-caption]",
  studio + ":has([data-insp-control$=\"/question-label-on-the-page\"]:not([hidden]) [data-insp-option]) [data-insp-control=\"part-car/style/on-phones\"] label:has([data-l2=look-label])",
  studio + ":has([data-insp-control$=\"/show-each-answer-s-small-line-under-its-label\"]:not([hidden]) input) [data-insp-control=\"part-car/style/on-phones\"] [data-l2=look-subtitles-field]",
  studio + " [data-insp-control=\"part-car/style/on-phones\"]:has([data-l2=look-phone-cols-field]:not([hidden]))>.form-label",
  studio + " [data-insp-control] label:has(>input[type=checkbox]):not([hidden])",
  studio + " [data-insp-control$=\"/count-up-when-shown\"]:has(.lg-check)>.form-label",
  studio + " [data-insp-control$=\"/count-up-when-shown\"]>[data-insp-widget-slot]:has(.lg-check)",
  studio + " .studio-row-between:has(>.lg-check>input[type=checkbox])",
  studio + " table:has([data-p05-items],[data-plan-key])",
  studio + " table:has([data-p05-items],[data-plan-key]) tbody",
  studio + " table:has([data-p05-items],[data-plan-key]) thead",
  studio + " table:has([data-plan-key]) [data-plan-key] td+td",
  studio + " [data-plan-key] td:has([data-l1-value-button])",
  studio + " [data-insp-control]:has(>[data-plain-value])>:is(.form-help,input)",
  studio + " [data-insp-tab] [data-insp-control$=\"/saved-looks\"] :is(.lg-insp-buttons,[data-m01-actions],div:has(>button+button))",
  studio + " table:has([data-p06-row-how]) :is(thead,tbody)",
  studio + " table:has([data-p06-row-how]) tr",
  studio + " table:has([data-p06-row-how]) :is(th,td)",
  studio + " table:has([data-p06-row-how]) tr>:first-child",
  studio + ":is([data-insp-entry=part-loading-steps],[data-insp-entry=part-timer]) [data-insp-control$=\"/values-from-answers\"]:not(:has([data-l1-span]))",
  studio + "[data-insp-entry=part-plan-cards] :is(td,[data-insp-widget-slot],div):has(> [data-l1-value-button])",
  studio + "[data-insp-entry=part-plan-cards] :has(> [data-l1-value-button])>:is(input,textarea)",
  studio + " [data-insp-control=\"part-table/content/rows\"] label:has(>[data-dyn-var-target])",
  studio + " [data-insp-control=\"part-table/content/rows\"] label:has(>[data-dyn-var-target])>:is(input,.form-label)",
  studio + " [data-plan-key]:not(:has([data-plan-copy][open])) td:nth-child(n+3)",
  studio + " [data-insp-tab=Timing] ol:has(>li[draggable])",
  studio + " :is(.form-label,legend):not(:has(>input[type=checkbox]))",
  studio + " :is([data-switch-row],label:has(>input[type=checkbox]),.studio-row-between:has(>.lg-check>input[type=checkbox])):not([hidden],[data-insp-off],[data-insp-empty])",
  studio + " :is([data-switch-row],.studio-row-between:has(>.lg-check>input[type=checkbox]))>[data-insp-widget-slot]",
  studio + " :is([data-switch-row]>.form-label,.studio-row-between:has(>.lg-check>input[type=checkbox])>label,label:has(>input[type=checkbox]),label:has(>input[type=checkbox])>span,[data-insp-type=toggle]:has(input[type=checkbox])>.form-label)",
  studio + " :is(.studio-title-row,label:has(>input[type=checkbox]))",
  studio + " .studio-title-row:has([data-bound-toggle])",
  studio + " .studio-title-row label:has(>[data-bound-toggle])",
  studio + " .form-group:has(>#lg-l3-limit-gap)::after",
  studio + " [data-insp-tab] details[open]>summary+* >label:has(>input[type=checkbox]):first-child",
  studio + " [data-insp-tab] :is(td,div,label):has(>.form-label):has(>[data-l1-value-button])",
  studio + "[data-insp-entry=part-plan-cards] :has(>[data-l1-value-button])>.form-label",
  studio + " [data-insp-tab] :is(td,div,label):has(>.form-label)>:is(textarea,input:not([type=checkbox]))",
  studio + " [data-insp-tab] [data-insp-control] :is(div,span):has(>button[aria-pressed]+button[aria-pressed]):not([data-insp-form],[data-studio-switches],.studio-segmented,[data-look-control],[role])",
  studio + " .studio-row-between:has(>.form-label):not(:has(input))",
  studio + " [data-look-key]:has([data-part-shortcut=choices]:not([hidden]))>[data-look-input]",
  studio + " [data-look-control=switch]>span:has(>[data-look-control=number])",
  studio + " :is(div:has(>table:last-child),textarea+.form-help,ul+.form-help)+:is(button,.lg-insp-buttons)",
  studio + " [data-insp-widget-slot]:has(>button+button):not([data-insp-form],[role],:has(>button:is([aria-pressed],[data-l1-value-button])))",
  studio + " :is(.lg-insp-buttons,.studio-pair,.studio-row-between,[data-insp-widget-slot],li,td,details,fieldset,div):has(>button):not(.lg-choice-emoji-palette,[data-insp-form],[data-choice-bar],[role=menu],[data-look-control],[data-insp-own],[data-colour-menu],:has(>[data-l1-value-button]))",
  studio + " :is(.lg-insp-buttons,.studio-pair,[data-insp-widget-slot],li,div):has(>button+button):not(.lg-choice-emoji-palette,.studio-pair,[draggable],[hidden],[role],[data-insp-form],[data-studio-switches],[data-insp-own],[data-colour-menu],.studio-segmented,.lg-insp-chips,:has(>:not(button,output)),:has(>button:is([role=tab],[aria-pressed],[data-l1-value-button])))",
  studio + " :is([data-look-key],[data-look-preset]):has(>button[data-look-desktop])",
  studio + " [data-timing-part]:has(>[data-timing-alert])",
  studio + " :is([data-insp-widget-slot],.lg-insp-control,.form-group,li,td,fieldset,details,div):not([data-insp-form=joined],[role=menu],[data-look-control],[data-look-key],[data-look-preset],[data-studio-colour],.lg-l6-actions,.lg-choice-emoji-palette)\n >:is(input:not([type=hidden],[type=radio],[type=checkbox]),textarea,select,[data-insp-form],.studio-pair,ol,ul,table,[data-insp-list],.lg-choice-list,.lg-insp-buttons,[data-studio-colour],div:has(>button:last-child),div:has(>input:last-child)):not([hidden])\n +:is(input:not([type=hidden],[type=checkbox],[type=radio]),select,textarea,.studio-pair,.lg-insp-buttons,[data-insp-form],[data-studio-colour],button:not([data-l1-value-button],[data-l1-format-button],[data-dyn-var-target],[role=switch]),a[data-studio-jump]):not([hidden])",
  studio + " :is([data-insp-widget-slot],div,td,fieldset):has(>select+button+button):not([data-insp-form])>button+button",
  studio + " li.studio-pair:has(>[data-part-name])",
  studio + " [data-insp-widget-slot]:has(>ol)>ol",
  studio + " [data-insp-widget-slot]:has(>button[data-insp-option=\"← 4 px\"])",
  studio + " [data-insp-tab] :is(button.btn-primary:not([aria-pressed],[data-studio-jump]),[data-insp-widget-slot]:has(>button[data-insp-option=\"← 4 px\"])>button[data-insp-option])",
  studio + " [data-insp-tab] [data-insp-control] [data-insp-form=joined] label:has(input:checked)",
  studio + " label:has(>[data-l9-compare-at])",
  studio + " [data-insp-tab] .lg-insp-control:has([data-insp-list],.lg-choice-list)+[data-studio-jump]",
  studio + " [data-insp-list] li:has(>.studio-pair+.studio-pair)",
  studio + " [data-insp-list] li>.studio-pair:has(>input:only-of-type[data-insp-values])",
  studio + " [data-insp-list] li>.studio-pair:has(>input:only-of-type[data-insp-values])>:is([data-l1-value-button],[data-l1-format-button])",
  studio + " [data-insp-tab] input[type=number]:has(+span:not([hidden]))",
  studio + " [data-insp-form=joined]>label:has(>input[type=radio]:checked) :is(span,b)",
  "[data-builder-studio] .studio-cell-inspector:has([data-insp-entry]:not([hidden]))",
  studio + " [data-answer-more]>button+label.form-label:has(>input[type=checkbox])",
  studio + " .lg-insp-buttons:has(>[data-m02-use])",
  studio + " .lg-insp-buttons:has(>button[data-insp-action]+button[data-insp-action]):not([data-insp-form])",
  studio + " [data-insp-tab] .lg-choice-row [data-answer-more]>label.lg-check:has(>input[type=checkbox])",
  "[data-builder] :is(:focus-visible,label:has(>input[type=radio]:focus-visible),.lg-override-switch>label:focus-within,.lg-pick-row:focus-within)",
];

type Weight = [number,number,number];
type Has = { start:number; end:number; arg:string; weight:Weight };
// One selector arm. The lexer consumes strings, escapes and comments before
// interpreting punctuation. Locations refer to the unmodified CSSOM string.
function inspect(text: string) {
  const found: Has[] = [];
  const names: string[] = [], states: string[] = [];
  let plain = true, depth = 0, pos = 0;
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
  // Keep selector boundaries at their own nesting level. Whitespace in an
  // attribute or a relative list must never split an outer compound.
  type Scope = { separators:number[]; functions:{start:number; end:number; kind:string; inner:Scope}[] };
  const scope = ():Scope => ({separators:[],functions:[]});
  const root = scope();
  function scan(nested: boolean, level = scope()): Weight {
    let best: Weight = [0,0,0], w: Weight = [0,0,0];
    function finish() {
      if ((w[0]-best[0] || w[1]-best[1] || w[2]-best[2]) > 0) best = w;
      w = [0,0,0];
    }
    function add(a: Weight) { w[0]+=a[0]; w[1]+=a[1]; w[2]+=a[2]; }
    while (pos < text.length) {
      const start = pos, c = text[pos++]!;
      if (c === ")") { if (!nested) fail(); finish(); return best; }
      if (c === ",") { level.separators.push(start); finish(); continue; }
      if (c === "/" && text[pos] === "*") {
        const end = text.indexOf("*/",pos+1);
        if (end < 0) fail();
        pos = end+2;
        continue;
      }
      if (/[\s>+~|]/.test(c)) { level.separators.push(start); continue; }
      if (depth && /[#*:&\[]/.test(c)) plain = false;
      if (c === "*" || c === "&") continue;
      if (c === "#" || c === ".") { name(); w[c === "#" ? 0 : 1]++; continue; }
      if (c === "[") {
        skip("]");
        if (depth) names.push(text.slice(start+1,pos-1).trim().toLowerCase().split(/[\s~|^$*=]/)[0]!);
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
      if (depth) states.push(kind);
      const element = pseudo || ["before","after","first-letter","first-line"].includes(kind);
      const fn = text[pos] === "(";
      if (!fn || !["has","not","is","where"].includes(kind)) w[element ? 2 : 1]++;
      if (!fn) continue;
      const inner = scope(), from = ++pos;
      if (kind === "has") {
        if (depth) fail();
        depth++;
        const weight = scan(true,inner);
        depth--;
        const arg = text.slice(from,pos-1);
        if (list.comma(arg).some(x => !x) || !arg.trim()) fail();
        found.push({ start,end:pos,arg,weight });
        add(weight);
      } else if (["is","not","where","host","host-context","slotted"].includes(kind)) {
        const weight = scan(true,inner);
        if (kind !== "where") add(weight);
      } else if (/^nth-(last-)?child$/.test(kind) && /^[^()]*?\s+of\s+/i.test(text.slice(pos))) {
        pos += /^[^()]*?\s+of\s+/i.exec(text.slice(pos))![0].length;
        add(scan(true));
      } else skip(")");
      level.functions.push({start,end:pos,kind,inner});
    }
    if (nested) fail();
    finish();
    return best;
  }
  const weight = scan(false,root);
  function anchor(call:Has, level=root, from=0, to=text.length):string {
    const carrier = level.functions.find(f=>f.start<=call.start && f.end>=call.end);
    if (!carrier) throw new Error("Missing carrier in "+text);
    const left = (level.separators.filter(i=>i<carrier.start).at(-1) ?? from-1)+1;
    const right = level.separators.find(i=>i>=carrier.end) ?? to;
    // Preserve the complete path up to this compound, including earlier
    // ancestor tests. On the carrier ignore relational predicates, positive
    // or negative. A call inside a list belongs only to its own branch.
    let compound = text.slice(left,right).replace(/::[-\w]+$/,"");
    for (const f of level.functions.slice().reverse()) {
      if (f.start<left || f.end>right || !text.slice(f.start,f.end).includes(":has(")) continue;
      let keep = "";
      if (f.kind!=="has") {
        const begin = f.start+f.kind.length+2;
        if (f.kind==="not") {
          const other = list.comma(text.slice(begin,f.end-1)).filter(s=>!s.includes(":has("));
          if (other.length) keep = ":not("+other.join(", ")+")";
        }
        if (f===carrier) {
          const branch = anchor(call,f.inner,begin,f.end-1);
          if (branch!=="*") keep += ":is("+branch+")";
        }
      }
      compound = compound.slice(0,f.start-left)+keep+compound.slice(f.end-left);
    }
    const comma = level.separators.filter(i=>i<left && text[i]===",").at(-1);
    return text.slice(comma===undefined ? from : comma+1,left).trimStart()+(compound || "*");
  }
  const form = /^(?:checked|disabled|enabled|focus(?:-visible|-within)?|indeterminate|required|optional|valid|invalid|user-valid|user-invalid|in-range|out-of-range|read-only|read-write|placeholder-shown|autofill|default|active|hover)$/;
  const group: typeof families[number] = names.includes("hidden") ? "G1" : states.some(s => form.test(s)) ? "G2"
    : names.some(s => s.startsWith("data-look-")) ? "G3" : names.some(s => s.startsWith("data-insp-")) ? "G4"
    : plain ? "G5" : "G6";
  return { found,weight,group,anchor };
}

// :where supplies a zero-weight test when the argument has no class units.
// Each :is(*,...) always matches, contributing exactly one ID or type.
function marker(attr: string, [ids,classes,types]: Weight) {
  const test = "["+attr+"]";
  return (classes ? test.repeat(classes) : ":where("+test+")") +
    ":is(*,#h-weight)".repeat(ids) + ":is(*,h-weight)".repeat(types);
}
const key = (s: string) => s.replace(/\[([-\w]+)([~|^$*]?=)(["'])([-\w]+)\3\]/g,"[$1$2$4]")
  .replace(/\s*([>+~,])\s*/g,"$1").replace(/\s+/g," ").trim();
const historical = new Set(added115.map(key));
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
const wakeSets: Record<WakeMode,number[]> = {
  "H-W1":[2,3,4,5], "H-W2":[1,3,4,5], "H-W3":[1,2,4,5], "H-W4":[1,2,3,5], "H-W5":[1,2,3,4],
  "H-only-W1W2":[1,2], "H-only-W1W2W3":[1,2,3], "H-only-W1toW4":[1,2,3,4],
};
// Keep the audit as the single partition. Fail closed on missing, reordered
// or duplicate rows, including copies with identical source locations.
const audit = readFileSync(new URL("./zz-has-abc.md",import.meta.url),"utf8")
  .split("\n").filter(line=>/^\| \d{3} \|/.test(line)).map((line,i)=>{
    const [,id,source,letter] = line.split("|").map(s=>s.trim().replace(/^`|`$/g,""));
    if (Number(id)!==catalog[i]?.id || source!==catalog[i]?.source || !letter || !/^[ABC]$/.test(letter))
      throw new Error("Invalid ABC row "+(i+1));
    const attributes = [...line.matchAll(/`(data-has-[-\w]+)`/g)].map(m=>m[1]!);
    return {letter,attributes};
  });
const abc = audit.map(row=>row.letter);
if (abc.length!==catalog.length) throw new Error("Incomplete ABC inventory");
const isABC = (mode: Subset): mode is ABCMode => mode in abcSets;
function replacement(mode: Subset) {
  if (isABC(mode)) return catalog.filter(a=>abcSets[mode].includes(abc[a.id-1]!));
  return catalog.filter(a=>wakeSets[mode].includes(a.group));
}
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
  const index = Object.assign(new Map<string,Arm[]>(),{parents:new Map<number,string[]>()});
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
    index.parents.set(arm.id,parents);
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

// Stable one-based call numbers, in manifest order even when Chromium
// moves a stylesheet. Only the local ordinal depends on the matched arm.
let serial = 0;
const callsByArm = catalog.map(arm=>inspect(arm.selector).found.map(({arg},i)=>({
  number:++serial, arm, ordinal:i+1, arg, attribute:audit[arm.id-1]!.attributes[i]!, letter:abc[arm.id-1]!,
})));
const calls = callsByArm.flat();
type Call = typeof calls[number];
function anchors(index:ReturnType<typeof sourceIndex>) {
  return catalog.flatMap(arm=>{
    const parsed = inspect(arm.selector);
    return parsed.found.map(part=>{
      let query = parsed.anchor(part);
      for (const parent of index.parents.get(arm.id) ?? []) {
        const nested = query.includes("&") ? query : "& "+query;
        query = nested.replaceAll("&",()=>":is("+parent+")");
      }
      if (query.includes("&")) throw new Error("Unresolved nesting #"+arm.id+" "+query);
      return query;
    });
  });
}

type Size = {anchors:number; biggest:number; sum:number};
type Sized = Call & Size;

// One synchronous snapshot. Count all attached light DOM nodes, including
// text and comments, excluding each anchor itself. Nested anchors overlap.
function census(queries:string[]):Size[] {
  const doc = (globalThis as any).document;
  const sizes = new Map<any,number>(), cache = new Map<string,Size>();
  function count(node:any):number {
    let below = 0;
    for (let child=node.firstChild;child;child=child.nextSibling) below += count(child);
    if (node.nodeType===1) sizes.set(node,below);
    return below+1;
  }
  count(doc);
  return queries.map(query=>{
    const known = cache.get(query);
    if (known) return known;
    const row = {anchors:0,biggest:0,sum:0};
    for (const el of doc.querySelectorAll(query)) {
      const n = sizes.get(el);
      if (n===undefined) throw new Error("Detached anchor "+query);
      row.anchors++;
      row.biggest = Math.max(row.biggest,n);
      row.sum += n;
    }
    cache.set(query,row);
    return row;
  });
}

function choose(mode:SizeMode, rows:Sized[]) {
  if (mode.startsWith("BIG") || mode==="REST500") {
    const rest = mode==="REST500", threshold = rest ? 500 : Number(mode.slice(3));
    return new Set(rows.filter(r=>rest ? r.biggest<=threshold : r.biggest>threshold).map(r=>r.number));
  }
  const single = rows.filter(r=>r.anchors && callsByArm[r.arm.id-1]!.length===1);
  const give = mode==="ONE-ROW"
    ? single.filter(r=>r.biggest<50).sort((a,b)=>Number(!a.biggest)-Number(!b.biggest) || a.number-b.number).slice(0,50)
    : single.filter(r=>r.arm.id===(mode==="ONE-BODY" ? 103 : 36) && r.biggest>5000);
  if (give.length!==(mode==="ONE-ROW" ? 50 : 1)) throw new Error("Insufficient matching anchors for "+mode);
  const live = new Set(give.map(r=>r.number));
  return new Set(rows.filter(r=>!live.has(r.number)).map(r=>r.number));
}

function sized(stats:Size[]):Sized[] {
  if (stats.length!==477 || calls.length!==477) throw new Error("Incomplete census");
  return calls.map((call,i)=>({...call,...stats[i]!}));
}
function printSizes(rows:Sized[]) {
  for (const r of rows.slice().sort((a,b)=>b.biggest-a.biggest || b.sum-a.sum || a.number-b.number))
    log("SIZE",r.number,r.arm.source,r.letter,r.anchors,r.biggest,r.sum);
  for (const n of [5000,500,50]) {
    const high = rows.filter(r=>r.biggest>n);
    log("OVER",n,high.length,...["A","B","C"].map(l=>l+"="+high.filter(r=>r.letter===l).length));
  }
}

function checkMain(p:ReturnType<typeof plan>, expected?:number) {
  if (p.errors.length || p.unmatched.length || p.arms!==440 || p.occurrences!==477 ||
      (expected!==undefined && p.changed!==expected))
    throw new Error("Incomplete main document "+totals(p));
}

const highPage = new URL("./zz-has-high.md",import.meta.url);
function report(rows:Sized[], page:string) {
  const replacements = new Map<string,string>();
  for (const line of page.split("<!-- settled -->")[0]!.split("\n")) {
    const m = /^\| [ABC] \| [^|]+ \| `([^`]+)` \| (.+) \|$/.exec(line);
    if (m) replacements.set(key(m[1]!),m[2]!);
  }
  const high = rows.filter(r=>r.biggest>500);
  const distinct = (rs:Sized[])=>new Set(rs.map(r=>key(r.arg)));
  const lines = ["## Settled BASE above 500","",
    high.length+" calls ask **"+distinct(high).size+" different questions** across all letters.",""];
  for (const letter of ["A","B","C"]) {
    const group = high.filter(r=>r.letter===letter);
    const tests = distinct(group);
    lines.push("### "+letter+" · "+group.length+" calls · "+tests.size+" questions","",
      "| SIZE numbers | Arm.call | Relative test | Replacement |","|---|---|---|---|");
    for (const test of tests) {
      const hits = group.filter(r=>key(r.arg)===test), first = hits[0]!;
      const mark = "`["+first.attribute+"]`";
      const suggestion = replacements.get(test) ?? (letter==="A" ? "Emit "+mark+" on the anchor at render."
        : "Set or clear "+mark+" on the anchor when "+(letter==="B" ? "mounting the children." : "the tested state changes."));
      lines.push("| "+hits.map(r=>r.number).join(", ")+" | "+hits.map(r=>r.arm.id+"."+r.ordinal).join(", ")+
        " | `"+first.arg+"` | "+suggestion+" |");
    }
    lines.push("");
  }
  return lines.join("\n");
}
function publishSizes(rows:Sized[]) {
  const page = readFileSync(highPage,"utf8");
  const [before,old,after] = page.split("<!-- settled -->");
  if (!before || old===undefined || after===undefined) throw new Error("Missing report boundaries");
  const table = report(rows,page);
  for (const line of table.split("\n")) log("HIGH",line);
  writeFileSync(highPage,before+"<!-- settled -->\n"+table+"<!-- settled -->"+after);
}

function plan(selectors: string[], mode: Mode, frozen?: readonly Arm[], index?:Map<string,Arm[]>, byCall?:ReadonlySet<number>) {
  const ids = frozen && new Set(frozen.map(a=>a.id));
  if (isSize(mode) && !byCall) throw new Error("Missing size selection");
  const source = index ? matchSource(index) : ids ? matchSource(sourceIndex([])) : undefined;
  const unmatched:string[] = [];
  const args = new Map<string,string>(), kept = new Set<string>();
  const counts = { G1:0,G2:0,G3:0,G4:0,G5:0,G6:0 };
  let arms = 0, occurrences = 0, t115 = 0, changed = 0;
  const errors: string[] = [];
  const output = selectors.map(selector => list.comma(selector).map(arm => {
    if (!/:has\(/i.test(arm)) return arm;
    try {
      const { found,weight,group } = inspect(arm);
      if (!found.length) return arm;
      arms++; counts[group]++;
      occurrences += found.length;
      const old = historical.has(key(arm));
      if (old) { t115++; kept.add(key(arm)); }
      const which = mode.split("+")[0];
      const match = source?.(arm);
      if (source && !match) unmatched.push(arm);
      const replace = ids ? !match || ids.has(match.id)
        : which === "H" || which === group || (which === "H115" && old) || (which === "HREST" && !old);
      if (match && found.length!==callsByArm[match.id-1]!.length) throw new Error("Call count changed #"+match.id);
      if (!replace && !byCall) return arm;
      let result = arm;
      let edits = 0;
      for (let i=found.length-1;i>=0;i--) {
        if (byCall && (!match || !byCall.has(callsByArm[match.id-1]![i]!.number))) continue;
        const part = found[i]!;
        edits++;
        if (!args.has(part.arg)) args.set(part.arg,"data-h-"+args.size);
        result = result.slice(0,part.start)+marker(args.get(part.arg)!,part.weight)+result.slice(part.end);
      }
      const after = inspect(result);
      if (after.found.length!==found.length-edits || String(after.weight) !== String(weight)) throw new Error("specificity changed: "+result);
      changed += edits;
      return result;
    } catch (e) { errors.push(arm+" => "+String(e)); return arm; }
  }).join(", "));
  return { unmatched, output, marks:[...args], errors, counts, arms, occurrences, changed, t115, distinct:kept.size };
}
function totals(p:ReturnType<typeof plan>) {
  return ["replaced="+p.changed,"gaveBack="+(p.occurrences-p.changed),"total="+p.occurrences,
    "unmatched="+p.unmatched.length,...p.unmatched].join(" ");
}
function inventory(label: string, p: ReturnType<typeof plan>) {
  log("HAS",label,"selectors="+p.arms,...families.map(g=>g+"="+p.counts[g]),"T115="+p.t115,
    "distinct="+p.distinct+"/"+historical.size,"in="+p.occurrences,totals(p),"unparsable="+p.errors.length);
  for (const error of p.errors) log("UNPARSABLE",label,error);
  expect(p.errors).toEqual([]);
}

it("checks the preliminary question groups and renders the measured section in memory",()=>{
  const page = readFileSync(highPage,"utf8");
  const [audit,,tail] = page.split("<!-- settled -->");
  expect(tail).toBeDefined();
  const ids = new Set<number>();
  for (const row of audit!.matchAll(/^\| ([ABC]) \| ([\d, –]+) \| `([^`]+)` \|/gm)) {
    for (const range of row[2]!.split(", ")) {
      const [lo,hi=lo] = range.split("–").map(Number);
      for (let n=lo!;n<=hi!;n++) {
        const c = calls[n-1]!;
        expect([ids.has(n),c.letter,key(c.arg)],"SIZE "+n).toEqual([false,row[1],key(row[3]!)]);
        ids.add(n);
      }
    }
  }
  const sample = sized(calls.map(c=>{
    const biggest = ids.has(c.number) ? 501 : 500;
    return {anchors:1,biggest,sum:biggest};
  }));
  const table = report(sample,page);
  expect(table).toContain("107 calls ask **40 different questions**");
  for (const label of ["A · 49 calls · 5","B · 17 calls · 10","C · 41 calls · 28"])
    expect(table).toContain(label+" questions");
  expect(table).not.toContain("[data-has-");
});

it("counts text, nested anchors and empty matches without touching the tree",()=>{
  const leaf = {nodeType:1}, inner = {nodeType:1,firstChild:leaf,nextSibling:{nodeType:3}};
  const outer = {nodeType:1,firstChild:inner};
  const querySelectorAll = vi.fn((q:string)=>q==="both" ? [outer,inner] : q==="leaf" ? [leaf] : []);
  const read:typeof census = new Script("("+census.toString()+")").runInNewContext({
    document:{firstChild:outer,querySelectorAll},
  });
  const both = {anchors:2,biggest:3,sum:4};
  expect(read(["both","leaf","none","both"])).toEqual([both,{anchors:1,biggest:0,sum:0},{anchors:0,biggest:0,sum:0},both]);
  expect(querySelectorAll).toHaveBeenCalledTimes(3);
});

it("preserves specificity on 20 hard selector arms", () => {
  const cases: [string,Weight][] = [
    ["a:has(> b)",[0,0,2]], [".a:has(+ .b)",[0,2,0]], ["#a:has(~ #b)",[2,0,0]],
    ["div:has(*)",[0,0,1]], ["p:has(:where(#x, .a))",[0,0,1]],
    ["a:has(.b.c.d, #x)",[1,0,1]], ["b:has(>p.a ~ span, + .b.c)",[0,2,1]],
    [":not(:has([hidden]))",[0,1,0]], [":is(.a, :has(> label:focus-within))",[0,1,1]],
    [":where(:not(:has(> #x))) > em",[0,0,1]],
    ["a:has(:is(#x, .y):not([hidden]))::before",[1,1,2]],
    ["input:has(+label):not(:has(~ .err))",[0,1,2]],
    ['[title="a):has(fake),"]:has([x="),("])',[0,2,0]],
    [".a\\,b:has(.x\\)y)",[0,2,0]], ["li:has(:nth-child(2n + 1 of .a, #x))",[1,1,1]],
    ["div:has(> ul li:nth-last-child(odd))",[0,1,3]],
    ["section:has(> #a #b + input:checked, .a.b.c.d)",[2,1,2]],
    [":is(.a,:not(:has(> :where(.a,.b) + label[for])))",[0,1,1]],
    ["a:has(> .a + .b > #x:hover):has([hidden])",[1,4,1]],
    [":has(+ a, ~ b > c, > d e f)",[0,0,3]],
  ];
  for (const [arm,weight] of cases) {
    const p = plan([arm],"H");
    expect(p.errors,arm).toEqual([]);
    expect(p.changed,arm).toBeGreaterThan(0);
    expect(inspect(arm).weight,arm).toEqual(weight);
    expect(inspect(p.output[0]!).weight,arm).toEqual(weight);
  }
  expect(plan(["div:has(> .x"],"H").errors[0]).toContain("div:has(");
  log("SPECIFICITY",cases.length,"passed");
});

// CSSOM spelling for the selectors in SMALL. Serialize each nested list
// member independently, including implicit descendants under grouping rules.
function cssomText(selector:string, nested=false) {
  return list.comma(selector).map(arm=>{
    const text = nested && !arm.includes("&") ? "& "+arm : arm;
    return text.replace(/\[([-\w]+)([~|^$*]?=)(?:'([^']*)'|([-\w]+))\]/g,
      (_,name,op,quoted,bare)=>"["+name+op+'"'+(quoted ?? bare)+'"]')
      .replace(/\s*([>+~])(?![=])\s*/g," $1 ").replace(/\(\s+/g,"(").replace(/,\s*/g,", ").trim();
  }).join(", ");
}

function memoryPage(selectors:string[]) {
  class CSSStyleRule {
    constructor(private text:string) {}
    get selectorText() { return this.text; }
    set selectorText(value:string) { this.text = cssomText(value); }
  }
  const marks = new Set<string>();
  const document = {
    styleSheets:[{cssRules:selectors.map(s=>new CSSStyleRule(s))}],adoptedStyleSheets:[],
    querySelector:(attr:string)=>marks.has(attr.slice(1,-1)) ? {} : null,
    querySelectorAll:()=>[{setAttribute:(name:string)=>marks.add(name)}],
  };
  const sheet:ReturnType<typeof sheets> = new Script("("+sheets.toString()+")()")
    .runInNewContext({CSSStyleRule,document});
  return {sheet,marks};
}

it("checks all emitted section styles and C2 without Chromium", async () => {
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
    expect(emitted(html,"H+C2")).toContain(repairedC());
    new Script(repairedC());
    const rules = styleRules(html);
    const index = sourceIndex(rules);
    const selectors = rules.map(r=>r.selector);
    const queries = anchors(index);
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
    const p = plan(selectors,"H");
    inventory("release source",p);
    const total = selectors.join("\n").match(/:has\(/gi)!.length;
    expect(p.changed).toBe(total);
    const out = p.output.flatMap(s=>list.comma(s)).filter(s=>/\[data-h-\d+\]/.test(s));
    expect(out.length).toBe(p.arms);
    log("REWRITE","selector arms in="+p.arms,"out="+out.length,"occurrences="+total,"replaced="+p.changed);
    expect(p.arms).toBe(440); // cross-check against E's original CSSOM census
    expect(catalog.map(a=>a.id)).toEqual(Array.from({length:p.arms},(_,i)=>i+1));
    const input = selectors.flatMap(s=>list.comma(s)).filter(s=>s.includes(":has("));
    expect(catalog.map(a=>key(a.selector))).toEqual(input.map(key));
    expect([1,2,3,4,5].map(g=>catalog.filter(a=>a.group===g).length)).toEqual([52,91,58,45,194]);
    const files = new Map<string,string[]>();
    for (const {source,selector} of catalog) {
      const [file,line] = source.split(":") as [string,string];
      if (!files.has(file)) files.set(file,readFileSync(new URL("../src/admin/leadgen/"+file,import.meta.url),"utf8").split("\n"));
      expect(files.get(file)![Number(line)-1],source).toContain(":has("+inspect(selector).found[0]!.arg+")");
    }
    // The two injected pairStyle copies need independent switches. The
    // preview style may precede them, and CSSOM quotes attribute values.
    const cssom = selectors.map((s,i)=>cssomText(s,!!rules[i]?.parents.length));
    const arms = cssom.flatMap(s=>list.comma(s)).filter(s=>s.includes(":has("));
    // Literal UNPARSABLE arms from 224-speed__H_W1_H_W2_.log.
    expect(arms.slice(233,240).filter((_,i)=>i!==5)).toEqual([
      "& .lg-board:has(> [data-page-conflict])",
      "& .lg-sec-chip:is(:hover, :focus-within, :has([data-board-opener]))",
      "& .lg-sec-chip:is(:hover, :focus-within, :has([data-board-opener])) .lg-sc-name",
      "& .lg-page-card:not(:hover, :focus-within, :has([data-board-opener])) :is(.lg-page-grip, .lg-page-kebab, .lg-add-section)",
      "& .lg-sec-chip:not(:hover, :focus-within, :has([data-board-opener])) :is(.lg-chip-grip, .lg-chip-kebab, .lg-map-dot)",
      "& .lg-menu-item:has(.lg-menu-name)",
    ]);
    const one = plan([...arms.slice(0,-5),arms.at(-1)!,...arms.slice(-5,-1)],"HALVE",[catalog[437]!],index);
    expect(one.errors).toEqual([]);
    expect(one.unmatched).toEqual([]);
    expect(one.output.flatMap((s,i)=>s.includes("[data-h-") ? [i] : [])).toEqual([438]);
    expect(matchSource(index)(':is([data-builder] #lg-quote-editor [data-board-menu = "funnel"]) .lg-menu-item:has(.lg-menu-name)')?.id).toBe(240);
    expect(matchSource(index)("[data-builder] #lg-quote-editor .lg-board-shell .lg-board:has( > [data-page-conflict] )")?.id).toBe(234);
    expect(sourceKey("[b][a='x y']:has(:is(.a, .b))")).toBe(sourceKey('[a="x y"][b]:has(.a,.b)'));
    const parentList = sourceIndex([{selector:input[233]!,parents:[".a, [b][c=foo]"]}]);
    const expanded = ':is(.a, [c="foo"][b]) .lg-board:has(> [data-page-conflict])';
    const match = matchSource(parentList);
    expect(match(expanded)?.id).toBe(234);
    expect(match(arms[233]!)).toBeUndefined(); // the same copy cannot be matched twice
    expect(sourceKey("[a] [b]")).not.toBe(sourceKey("[b][a]"));
    expect(sourceKey("&:has(.x)")).not.toBe(sourceKey("& :has(.x)"));

    expect(queries).toHaveLength(477);
    expect(calls.every(c=>!!c.attribute)).toBe(true);
    const paths = (id:number)=>callsByArm[id-1]!.map(c=>queries[c.number-1]);
    expect(paths(36)).toEqual(["[data-insp-root]"]);
    expect(paths(103)).toEqual(["body"]);
    expect(paths(70)[1]).toMatch(/^body:has\(.+\)>#lg-dyn-var-picker .+ button$/);
    expect(paths(234)[0]).toBe(":is([data-builder] #lg-quote-editor .lg-board-shell) .lg-board");
    expect(paths(188)[0]).toContain("#lg-quote-editor:has(");
    expect(paths(95)[0]).toMatch(/>\*$/);
    expect(new Set(paths(381)).size).toBe(3);
    expect(paths(288)[0]).toMatch(/:is\(fieldset\)$/);
    expect(paths(411)[0]).toMatch(/>:is\(div\):not\(\[hidden\]\)$/);
    expect(queries.some(q=>!q || /&|::/.test(q))).toBe(false);

    function rewrite(mode:Mode,frozen?:Arm[],mask?:Set<number>) {
      const {sheet,marks} = memoryPage(cssom);
      const variant = plan(sheet.selectors,mode,frozen,index,mask);
      checkMain(variant,mask?.size);
      inventory(mode+" CSSOM",variant);
      expect(variant.unmatched,mode).toEqual([]);
      expect(variant.occurrences).toBe(477);
      const errors = sheet.apply(variant);
      const actual = sheet.read();
      verifyRewrite(sheet.selectors,actual,errors);
      expect(errors,mode).toEqual([]);
      expect([...marks]).toEqual(variant.marks.map(([,attr])=>attr));
      const live = actual.join("\n").match(/:has\(/gi)?.length ?? 0;
      expect(variant.changed+live,mode).toBe(477);
      if (mask) {
        const out = actual.flatMap(s=>list.comma(s)).filter(s=>/:has\(|\[data-h-\d+\]/.test(s));
        expect(out.map(s=>inspect(s).found.map(part=>key(part.arg))),mode).toEqual(
          callsByArm.map(parts=>parts.filter(c=>!mask.has(c.number)).map(c=>key(cssomText(c.arg)))));
      }
      if (frozen) {
        const out = actual.flatMap(s=>list.comma(s)).filter(s=>/:has\(|\[data-h-\d+\]/.test(s));
        expect(out.map(s=>s.includes("[data-h-")),mode).toEqual(catalog.map(a=>frozen.includes(a)));
        expect(variant.changed).toBe(frozen.reduce((n,a)=>n+inspect(a.selector).found.length,0));
      }
    }
    // Synthetic boundaries only. Use the real CSSOM spelling, source index,
    // marker writes, selector readback and specificity checks for every mode.
    const fake = sized(queries.map((q,i)=>{
      const biggest = q==="body" ? 60000 : q==="[data-insp-root]" ? 48000 :
        [0,1,49,50,51,500,501,5000,5001][i%9]!;
      return {anchors:biggest ? 1 : 0,biggest,sum:biggest};
    }));
    for (const mode of sizeModes) {
      const mask = choose(mode,fake);
      const live = fake.filter(c=>!mask.has(c.number));
      if (mode==="ONE-ROW") {
        expect(live).toHaveLength(50);
        expect(live.every(c=>c.anchors && c.biggest<50 && callsByArm[c.arm.id-1]!.length===1)).toBe(true);
      } else if (mode==="ONE-BODY" || mode==="ONE-PANEL") {
        expect(live.map(c=>queries[c.number-1])).toEqual([mode==="ONE-BODY" ? "body" : "[data-insp-root]"]);
      } else {
        expect(live).toEqual(fake.filter(c=>mode==="REST500" ? c.biggest>500 : c.biggest<=Number(mode.slice(3))));
      }
      rewrite(mode,undefined,mask);
    }
    expect(()=>checkMain(plan(cssom.slice(1),"BASE",undefined,index))).toThrow("Incomplete main");
    for (const mode of new Set(defaults)) rewrite(mode);
    for (const mode of subsets) rewrite(mode,replacement(mode));
    for (const search of ["HALVE","HALVE-AB"] as const) {
      await narrow(async (mode,frozen)=>{
        rewrite(mode,frozen);
        return "pass";
      },()=>{},search);
    }

    const unknown = "& .new:has(> a):not(:has(+ b))";
    const {sheet} = memoryPage([...cssom,unknown]);
    const fallback = plan(sheet.selectors,"H-W5",replacement("H-W5"),index);
    expect(fallback.errors).toEqual([]);
    expect(fallback.unmatched).toEqual([unknown]);
    expect(totals(fallback)).toBe("replaced=284 gaveBack=195 total=479 unmatched=1 "+unknown);
    expect(sheet.apply(fallback)).toEqual([]);
    expect(sheet.read().at(-1)).toBe(cssomText(fallback.output.at(-1)!));
    expect(sheet.read().at(-1)).not.toContain(":has(");
    expect(p.output.flatMap(s=>list.comma(s))).toHaveLength(selectors.flatMap(s=>list.comma(s)).length);
    expect(p.output.join("\n")).not.toMatch(/:has\(/i);
    expect(plan(selectors,"H115").changed+plan(selectors,"HREST").changed).toBe(total);
    expect(families.reduce((n,g)=>n+plan(selectors,g).changed,0)).toBe(total);
    expect(plan(added115,"H").errors).toEqual([]);
  } finally { db.close(); }
},30_000);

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
function section(editor:Editor,mode:Mode) {
  return { page:editor.page,mode,...seedSmall(editor),index:sourceIndex([]) };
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

async function open(mode: Mode) {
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
        await page.addInitScript(name => {
          const w = globalThis as any;
          if (w.top === w) w.__TIDY_SWITCH__ = name;
        }, mode.endsWith("+C2") ? "C" : "BASE");
        await page.setViewportSize({ width: 1280, height: 1000 });
        const path = `/admin/leadgen/sections/${ids.sections[email]}/edit?quote_id=${ids.quote}`;
        s.index = await withEmission(path,mode,() => page.goto("https://studio.test"+path, {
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
      if (probe?.name !== (mode.endsWith("+C2") ? "C" : "BASE") || probe.removed !== 0)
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

type Press = 1 | 2 | 3;
type Action = { entry: string; label: string; value?: string; event: "pointerdown" | "keydown"; run(): Promise<void> };
const colours = ["#C2185B", "#27836A", "#5731AD"];
const merged = '[data-look-key="box.border.colour"]';
async function prepare(s: Screen, press: Press, i: number): Promise<Action> {
  const { page } = s;
  const entry = press <= 2 ? email : choice;
  async function click(control: Locator, label: string): Promise<Action> {
    await control.click({ trial: true });
    return { entry, label, event: "pointerdown", run: () => control.click() };
  }
  async function type(box: Locator, value: string, path: string): Promise<Action> {
    if (!await box.isEditable()) throw new Error("not editable " + path);
    await box.click();
    await page.keyboard.press("ControlOrMeta+a");
    if (!await box.evaluate((el: any) => el === el.ownerDocument.activeElement)) throw new Error("focus lost " + path);
    return { entry, value, label: path + " " + value, event: "keydown", async run() {
      for (const key of value) await page.keyboard.press(key);
      await page.keyboard.press("Tab");
      // Tab may land in another editable field, indefinitely holding the
      // answer in idlePanel. Always finish outside fields for this probe.
      await page.evaluate(() => {
        const field = (globalThis as any).document.activeElement;
        if (field?.matches("input,textarea,select,[contenteditable]")) field.blur();
      });
    } };
  }
  const style = entry === choice ? await choiceStyle(s,press,i) : await tabFor(s, entry, "Style");
  if (press === 3) {
    const { row } = await reveal(style, ['[data-insp-control$="/minimum-answer-height"] input[type=number]'], "answer_text");
    return type(row, ["140", "162", "184"][i]!, "Answer text / Minimum answer height");
  }
  const input = await picker(style).locator('option[value="input"]').count() ? "input" : undefined;
  if (input) await role(style, input);
  const { row, selector } = await reveal(style, [merged], input);
  if (press === 1) {
    const box = row.locator("input[type=text]:visible").first();
    const more = row.locator("details[data-insp-own]:not([open]) > summary:visible").first();
    if (!await box.isVisible() && await more.isVisible()) await more.click();
    return type(box, colours[i]!, selector);
  }
  return click(row.locator(":scope > button[data-look-reset]:visible"), "Border colour Reset");
}

type Result = {
  start: number; closedReads: number;
  gap1: number; gap2: number; draft: number | null; tasks: number; max: number; sum: number;
  canvas: number | null; frames: number; probe: number; status: string;
};
type Probe = { press: Press; id: string; entry: string; event: Action["event"]; value: string };

// This function runs entirely in the main document, including the clock and
// the stop condition. Only the finished result travels back to the runner.
async function arm({ press, id, entry, event, value }: Probe) {
  const w = globalThis as any, doc = w.document, api = w.__LG_INSPECTOR__, studio = api.studio;
  const now = () => w.performance.now() as number;
  let start = -1, last = 0, raf = 0, timer = 0, done = false;
  const result: Result = { start: -1, closedReads: 0, gap1: 0, gap2: 0, draft: null, tasks: 0, max: 0, sum: 0, canvas: null, frames: 0, probe: 0, status: "" };
  let finish!: (r: Result) => void;
  const finished = new Promise<Result>(resolve => { finish = resolve; });

  // Same selected-node draft projection as the press-speed probe.
  function draft() {
    const node = studio.selected();
    if (node?.question_id !== id) return undefined;
    const edit = api.collect(node);
    const part = edit.changed ? edit.record : node;
    const props = part.props, look = part.look;
    if (press <= 2) return JSON.stringify([look?.input?.["box.border.colour"],
      props?.dyn?.field_appearance?.border_colour, part.design_overrides?.border_color]);
    return JSON.stringify([props?.dyn?.choice_look?.min_height, look?.answer_card?.["size.min_height"]]);
  }
  const before = draft();
  if (before === undefined) throw new Error("no draft for " + entry);

  // Reuse the target between draws. Avoid layout/geometry polling. A new
  // document or replaced node gets an immediate read, in-place CSS at 10 Hz.
  let frame = doc.getElementById("lg-studio-canvas-frame"), child: any, target: any, next = 0;
  const q = '[data-lg-question="' + id + '"]';
  const selector = press <= 2 ? "input.lg-input" + q + ", " + q + " input.lg-input"
    : q + " [data-lg-choice]";
  function canvas(t: number): string | undefined {
    if (!frame?.isConnected) frame = doc.getElementById("lg-studio-canvas-frame");
    const d = frame?.contentDocument;
    if (!d || d.readyState === "loading") return;
    if (d !== child || !target?.isConnected) {
      if (child === d && !target && t < next) return;
      child = d;
      target = d.querySelector(selector);
    } else if (t < next) return;
    next = t + 100;
    if (!target) return;
    const style = d.defaultView.getComputedStyle(target);
    return press <= 2 ? style.borderTopColor : style.minHeight;
  }
  function readCanvas(t: number) {
    try { return canvas(t); } catch { return undefined; } // frame navigating
  }
  const prior = readCanvas(now());
  // Catch direct measurements as well as layoutRead(). Use the same hooks
  // on every visit. Hidden tabs in the active panel aren't closed entries.
  const undo: (() => void)[] = [];
  function instrument(owner: any, keys: string[]) {
    for (const key of keys) {
      const desc = Object.getOwnPropertyDescriptor(owner,key);
      if (!desc?.configurable) continue;
      const field = desc.get ? "get" : "value";
      const wrapped = new Proxy(desc[field], {
        apply(fn, self, args) {
          const el = key === "getComputedStyle" ? args[0] : self;
          if (start >= 0 && el?.closest?.("[data-insp-root] [data-insp-entry][hidden]") && now() < start + 5000)
            result.closedReads++;
          return Reflect.apply(fn,self,args);
        },
      });
      Object.defineProperty(owner,key,{ ...desc, [field]:wrapped });
      undo.push(() => Object.defineProperty(owner,key,desc));
    }
  }
  instrument(w,["getComputedStyle"]);
  instrument(w.Element.prototype,["getClientRects","getBoundingClientRect","checkVisibility",
    "clientWidth","clientHeight","clientTop","clientLeft","scrollWidth","scrollHeight","scrollTop","scrollLeft"]);
  instrument(w.HTMLElement.prototype,["offsetWidth","offsetHeight","offsetTop","offsetLeft","offsetParent","innerText"]);
  const rgb = press === 1 && value ? "rgb(" + value.slice(1).match(/../g)!.map(hex => parseInt(hex, 16)).join(", ") + ")" : "";
  function visible(v: string) {
    if (press === 1) return v === rgb;
    if (press === 3) return v === value + "px";
    return !!prior && v !== prior;
  }

  function tally(entries: any[]) {
    if (start < 0) return;
    for (const item of entries) {
      // The task dispatching the first input started before our capture handler.
      if (item.startTime + item.duration <= start || item.startTime >= start + 5000) continue;
      result.tasks++;
      result.max = Math.max(result.max, item.duration);
      result.sum += item.duration;
    }
  }
  const observer = new w.PerformanceObserver((list: any) => tally(list.getEntries()));
  observer.observe({ type: "longtask" });
  function stop() {
    if (done) return;
    done = true;
    for (const restore of undo) restore();
    w.removeEventListener(event, begin, true);
    w.cancelAnimationFrame(raf);
    w.clearTimeout(timer);
    tally(observer.takeRecords());
    observer.disconnect();
    w.__TIDY_PROBE__?.end();
    if (start >= 0 && last < start+5000) {
      const tail = Math.min(now(),start+5000)-last;
      if (tail > result.gap1) { result.gap2 = result.gap1; result.gap1 = tail; }
      else result.gap2 = Math.max(result.gap2,tail);
    }
    if (start < 0) result.status = "no trusted " + event;
    else {
      try {
        const after = draft();
        if (after !== undefined && after !== before && result.draft === null && now()-start <= 5000) result.draft = now()-start;
        result.status = after === undefined ? "lost selection" : after === before ? "unchanged"
          : "draft=" + after;
      } catch { result.status = "final draft unavailable"; }
    }
    finish(result);
  }
  function tick() {
    const t = now();
    if (start >= 0) {
      const gap = Math.max(0,Math.min(start+5000,t) - last);
      if (gap >= result.gap1) { result.gap2 = result.gap1; result.gap1 = gap; }
      else if (gap > result.gap2) result.gap2 = gap;
      result.frames++;
      if (t - start <= 5000) {
        if (result.draft === null) {
          try {
            const v = draft();
            if (v !== undefined && v !== before) {
              result.draft = now() - start;
            }
          } catch { /* e.g. a temporarily incomplete number */ }
        }
        if (result.canvas === null) {
          const v = readCanvas(t);
          if (v && visible(v)) result.canvas = now() - start;
        }
      }
      result.probe += now() - t;
    }
    last = t;
    raf = w.requestAnimationFrame(tick);
  }
  function begin(e?: any) {
    if (start >= 0 || (e && !e.isTrusted)) return;
    result.start = last = start = now();
    timer = w.setTimeout(stop, 5000);
    w.__TIDY_PROBE__?.begin(start);
  }
  // Start the frame clock before dispatch, then clip gaps to the press.
  await new Promise<void>(resolve => w.requestAnimationFrame(() => { tick(); resolve(); }));
  w.addEventListener(event, begin, true);
  return { finished, check() { if (start < 0) stop(); }, stop };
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

// CDP Nodes includes detached nodes and other documents. Count attached DOM
// nodes separately, outside the performance interval, including text nodes.
async function attached(page: Page) {
  return page.evaluate(() => {
    const doc = (globalThis as any).document;
    function count(root: any) {
      if (!root) return 0;
      const walker = doc.createTreeWalker(root);
      let n = 1;
      while (walker.nextNode()) n++;
      return n;
    }
    return { page: count(doc), panel: count(doc.querySelector("[data-insp-root]")) };
  });
}

async function measure(s: Screen, press: Press, action: Action, trial: number) {
  const { page, mode } = s, entry = action.entry;
  const config: Probe = { press, entry, id: s.ids[entry]!, event: action.event, value: action.value ?? "" };
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Performance.enable");
    const dom = await attached(page);
    const probe = await page.evaluateHandle(arm, config);
    try {
      const a = await performanceMetrics(cdp);
      // Read as soon as the five-second timer fires even if Playwright is
      // still waiting on the last keyboard event or post-click work.
      const [result,b] = await Promise.all([
        probe.evaluate(x => x.finished).then(async result => [result,await performanceMetrics(cdp)] as const),
        action.run().then(() => probe.evaluate(x => x.check())),
      ]).then(([row]) => row);
      if (result.start < 0) throw new Error(result.status);
      const start = a.origin + result.start/1000;
      const after = await attached(page);
      const rounds = b.rounds-a.rounds, ms = 1000*(b.style-a.style);
      log("ROUNDS",mode,press,rounds,round(ms),rounds ? round(ms/rounds) : "NA",b.layouts-a.layouts,
        round(1000*(b.layout-a.layout)),round(1000*(b.script-a.script)),
        "Nodes="+a.nodes+"->"+b.nodes,"page="+dom.page+"->"+after.page,"panel="+dom.panel+"->"+after.panel,
        "try="+trial,"window="+round(1000*(b.time-a.time)),"lead="+round(1000*(start-a.time)));
      return { result, rounds, per: rounds ? ms/rounds : NaN };
    } finally {
      await probe.evaluate(x => x.stop()).catch(() => {});
      await probe.dispose().catch(() => {});
    }
  } finally {
    await cdp.detach().catch(() => {});
  }
}

const metrics = ["gap1", "gap2", "draft", "tasks", "max", "sum", "canvas", "frames", "probe"] as const;
function fields(result: Result) {
  return metrics.map(key => key + "=" + (result[key] === null ? "NA" : round(result[key])));
}

// The old trace stopped at select[data-here-role]:enabled. Keep tab,
// picker and role waits separate. Intervene only after the full timeout.
async function choiceStyle(s: Screen, press: Press, i: number) {
  const { page, mode } = s;
  const where = [mode, size, press, i + 1];
  const owner = panel(page, choice);
  const style = owner.locator('[data-insp-tab="Style"]').first();
  const enabled = style.locator("select[data-here-role]:enabled").first();
  const started = Date.now();
  let stage = "select Choice", tabAt = 0, pickerAt = 0, recovered = false;
  const seconds = (from: number) => ((Date.now() - from) / 1000).toFixed(3) + "s";
  page.setDefaultTimeout(30_000);
  try {
    await selectPart(s, choice);
    stage = "Style tab";
    if (!await style.isVisible()) await owner.locator('[data-insp-tab-btn="Style"]:visible').first().click();
    await style.waitFor({ timeout: 30_000 });
    tabAt = Date.now();
    stage = "enabled role picker";
    try {
      await enabled.waitFor({ state: "attached", timeout: 5000 });
    } catch (e) {
      const state = await style.evaluate((el: any) => {
        const list = el.querySelector("select[data-here-role]");
        const field = el.ownerDocument.activeElement;
        const inside = field?.closest("[data-insp-entry]") === el.closest("[data-insp-entry]");
        return { picker: list ? list.value : "absent", disabled: list?.disabled,
          status: el.querySelector("[data-look-status]")?.textContent,
          focus: field?.tagName, row: field?.closest("[data-insp-control]")?.dataset.inspControl,
          canBlur: inside && field.matches("input,textarea,select,[contenteditable]") };
      }).catch(() => null);
      log("CHOICE", ...where, stage, seconds(tabAt), "TIMEOUT", JSON.stringify(state));
      if (!state) throw e;
      if (!state.canBlur || !state.disabled) {
        await enabled.waitFor({ state: "attached", timeout: 25_000 });
      } else {
        stage = "picker after blur";
        const blurAt = Date.now();
        await page.evaluate(() => (globalThis as any).document.activeElement.blur());
        await enabled.waitFor({ state: "attached", timeout: 5000 });
        log("CHOICE", ...where, "enabled after blur in " + seconds(blurAt), "consistent with idlePanel waiting for focus to leave");
        recovered = true;
      }
    }
    pickerAt = Date.now();
    stage = "choose answer_text";
    await ready(page, { most: 500 });
    await role(style, "answer_text");
    log("CHOICE", ...where, "to Style=" + (tabAt - started) / 1000 + "s",
      "picker=" + (pickerAt - tabAt) / 1000 + "s", "role=" + seconds(pickerAt), "total=" + seconds(started),
      recovered ? "required blur probe" : pickerAt - tabAt > 5000 ? "slow picker" : "picker ready within 5s");
    return style;
  } catch (e) {
    log("CHOICE", ...where, "blocked at " + stage, "total=" + seconds(started), reason(e));
    throw e;
  } finally { page.setDefaultTimeout(12_000); }
}

const round = (ms: number) => Number(ms.toFixed(2));
function median(values: number[]) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a,b) => a-b);
  return (sorted[Math.floor(sorted.length/2)]! + sorted[Math.floor((sorted.length-1)/2)]!) / 2;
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
  return {
    selectors:entries.map(e=>e.original),
    read:()=>entries.map(e=>String(e.rule.selectorText)),
    apply({output,marks}: Pick<ReturnType<typeof plan>,"output"|"marks">) {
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
it("keeps nested rules in place and queries complete arguments before marking",()=>{
  class CSSStyleRule { constructor(public selectorText:string) {} }
  const first = new CSSStyleRule("a:has(> b, + .c), a.other");
  const second = new CSSStyleRule("div:not(:has(~ label))");
  const layer = {cssRules:[first,{cssRules:[second]}]};
  const marked:string[] = [], queried:string[] = [];
  const doc = {
    styleSheets:[{cssRules:[layer]}],adoptedStyleSheets:[],
    querySelector:()=>null,
    querySelectorAll:(selector:string)=>{
      expect(marked).toEqual([]);
      queried.push(selector);
      return [{setAttribute:(name:string)=>marked.push(name)}];
    },
  };
  const sheet:ReturnType<typeof sheets> = new Script("("+sheets.toString()+")()")
    .runInNewContext({CSSStyleRule,document:doc});
  expect(sheet.apply(plan(sheet.selectors,"H"))).toEqual([]);
  expect(queried).toEqual([":has(> b, + .c)",":has(~ label)"]);
  expect(marked).toEqual(["data-h-0","data-h-1"]);
  expect(sheet.read()).toEqual(["a[data-h-0], a.other","div:not(:where([data-h-1]):is(*,h-weight))"]);
});

function verifyRewrite(selectors:string[],actual:string[],errors:string[]) {
  for (const [i,selector] of actual.entries()) {
    if (selector === selectors[i]) continue;
    try {
      const weights = (text:string) => list.comma(text).map(s=>inspect(s).weight.join(",")).join("/");
      if (weights(selector) !== weights(selectors[i]!)) errors.push("specificity "+selectors[i]+" -> "+selector);
    } catch (e) { errors.push(selector+" "+e); }
  }
}

type Run = {sizes?:Sized[]};
async function freeze({page,mode,index:source}: Screen, run:Run, frozen?: readonly Arm[]) {
  let summary = "";
  if (!await ready(page)) throw new Error("Page did not settle before freeze");
  for (const [index,frame] of [page.mainFrame(),...page.frames().filter(f=>f!==page.mainFrame())].entries()) {
    const handle = await frame.evaluateHandle(sheets);
    try {
      const selectors = await handle.evaluate(x=>x.selectors);
      if (!selectors.length && index) continue;
      // H also freezes the preview frames. Hold these constant across add-backs.
      const mask = !index && isSize(mode) ? choose(mode,run.sizes!) : undefined;
      const p = plan(selectors,index && (frozen || isSize(mode)) ? "H" : mode,
        index ? undefined : frozen,index ? undefined : source,mask);
      inventory(mode+" frame="+index,p);
      if (!index) {
        checkMain(p,mask?.size);
        summary = totals(p);
        if (mode==="BASE" && !run.sizes && modes.some(isSize)) {
          run.sizes = sized(await page.evaluate(census,anchors(source)));
          printSizes(run.sizes);
        }
      }
      if (!p.changed) continue;
      const errors = await handle.evaluate((x,args)=>x.apply(args),{output:p.output,marks:p.marks});
      const actual = await handle.evaluate(x=>x.read());
      verifyRewrite(selectors,actual,errors);
      for (const error of errors) log("UNPARSABLE",mode,index,error);
      if (errors.length) throw new Error("Incomplete freeze "+errors.length);
    } finally { await handle.dispose(); }
  }
  if (!await ready(page)) throw new Error("Page did not settle after freeze");
  return summary;
}

// Document order and painted values only. No outerHTML, generated ids or
// marker attributes. Include offscreen boxes, text runs and form values.
function drawn() {
  const w = globalThis as any, doc = w.document;
  const rows: {panel:boolean; tag:string; fields:Record<string,string>}[] = [];
  const boxes = (el:any) => JSON.stringify(Array.from<any>(el.getClientRects()).map(r=>[r.x,r.y,r.width,r.height]));
  for (const el of doc.querySelectorAll("*")) {
    if (!el.checkVisibility({visibilityProperty:true,opacityProperty:true,contentVisibilityAuto:true})) continue;
    const css = w.getComputedStyle(el);
    const fields: Record<string,string> = { box:boxes(el) };
    for (const k of ["display","color","backgroundColor","backgroundImage","opacity","fill","stroke","boxShadow",
      "outline","borderTop","borderRight","borderBottom","borderLeft","borderRadius","borderImage",
      "fontFamily","fontSize","fontWeight","fontStyle","fontStretch","fontVariant","lineHeight","letterSpacing",
      "textAlign","textTransform","textDecoration","textShadow","whiteSpace","visibility","transform"])
      fields[k] = css[k];
    const text = [];
    for (const node of el.childNodes) if (node.nodeType === 3) {
      const range = doc.createRange();
      range.selectNodeContents(node);
      if (range.getClientRects().length) text.push([node.data,boxes(range)]);
    }
    // Option values and checkbox values can be per-fixture database IDs.
    // Compare the labels and states the user actually sees.
    if (el.matches("select")) text.push(Array.from<any>(el.selectedOptions).map(o=>o.label));
    else if (el.matches("input[type=checkbox],input[type=radio]")) text.push([el.checked,el.indeterminate]);
    else if (el.matches("input,textarea")) text.push([el.value,el.value ? "" : el.placeholder]);
    fields.text = JSON.stringify(text);
    for (const pseudo of ["::before","::after"]) {
      const style = w.getComputedStyle(el,pseudo);
      if (!["none","normal"].includes(style.content))
        fields[pseudo] = JSON.stringify([style.content,style.display,style.color,style.background,style.border,style.font,style.width,style.height]);
    }
    rows.push({panel:!!el.closest("[data-insp-root]"),tag:el.localName,fields});
  }
  return rows;
}
async function snapshot(page: Page) {
  const rows = (await Promise.all(page.frames().map(frame=>frame.evaluate(drawn)))).flat();
  if (!rows.some(r=>r.panel)) throw new Error("No drawn inspector");
  return rows;
}
type Shot = Awaited<ReturnType<typeof snapshot>>;
function compare(base: Shot | undefined, shot: Shot, panelOnly: boolean) {
  if (!base) return ["missing first BASE"];
  const a = panelOnly ? base.filter(e=>e.panel) : base;
  const b = panelOnly ? shot.filter(e=>e.panel) : shot;
  const out: string[] = [];
  for (let i=0; i<Math.max(a.length,b.length) && out.length<3; i++) {
    const x = a[i], y = b[i];
    if (x?.tag !== y?.tag || x?.panel !== y?.panel) {
      out.push(i+" "+x?.tag+" -> "+y?.tag);
      continue;
    }
    if (!x || !y) continue;
    for (const k of new Set([...Object.keys(x.fields),...Object.keys(y.fields)])) {
      if (x.fields[k] === y.fields[k]) continue;
      out.push(i+" "+x.tag+" "+k+" "+x.fields[k]?.slice(0,160)+" -> "+y.fields[k]?.slice(0,160));
      if (out.length === 3) break;
    }
  }
  return out;
}

const folder = process.env.PLAYWRIGHT_BROWSERS_PATH;
const offline = !!folder && folder !== "0" && existsSync(folder) && !readdirSync(folder).length;
type Trial = Awaited<ReturnType<typeof measure>> & { panelSame:boolean; pageSame:boolean };
const presses = [1,2,3] as const;
const pair = [1,2] as const;
type Visit = { mode:string; rows:Record<Press,Trial[]>; valid:boolean; rewrites:Set<string> };
function medians(v: Pick<Visit,"rows"|"valid">) {
  return pair.flatMap(p => {
    const rows = v.rows[p];
    if (!v.valid || rows.length !== 3 || !rows.every(t=>t.panelSame && t.pageSame)) return [NaN,NaN];
    return [median(rows.map(t=>t.result.gap1)),median(rows.map(t=>t.result.sum))];
  });
}
function withinH(values:number[], h:number[]) {
  return values.length === 4 && values.every((v,i)=>Number.isFinite(v) && Number.isFinite(h[i])
    && Math.abs(v-h[i]!) <= h[i]!*0.15);
}

// Test the smallest distinct replacement sets first. H-W5 and H-only-W1toW4
// are the same experiment. H itself is the fallback if no smaller seed passes.
const seeds = wakeModes.filter(m=>m!=="H-W5").sort((a,b)=>replacement(a).length-replacement(b).length);
type ProbeResult = "pass" | "fail" | "stop";
async function narrow(
  probe:(mode:Subset|Search, frozen:Arm[])=>Promise<ProbeResult>,
  report:(step:number, decision:string, frozen:Arm[])=>void,
  search:Search = "HALVE",
) {
  let kept = catalog, step = 0;
  report(0,"H",kept);
  async function test(mode:Subset|Search, candidate:Arm[]) {
    const result = await probe(mode,candidate);
    if (result === "pass") kept = candidate;
    report(++step,mode+" "+result,kept);
    return result;
  }
  const abFirst = search === "HALVE-AB";
  const initial: Subset[] = abFirst ? ["H-only-AB"] : seeds;
  for (const seed of initial) {
    const result = await test(seed,replacement(seed));
    if (result === "stop") return kept;
    if (result === "pass") break;
  }
  // If both halves matter, split each failed half again. Always subtract
  // from the most recently accepted set, never resurrect a discarded arm.
  const halves = (block:Arm[]) => {
    const mid = Math.ceil(block.length/2);
    return [block.slice(0,mid),block.slice(mid)].filter(part=>part.length);
  };
  // On a failed AB probe H is still the last good set. Split AB and C
  // separately so no probe gives back parts of both populations at once.
  const queue = abFirst && kept === catalog
    ? [...halves(replacement("H-only-AB")), ...halves(replacement("H-only-C"))]
    : halves(kept);
  while (queue.length) {
    const giveBack = new Set(queue.shift()!);
    const result = await test(search,kept.filter(a=>!giveBack.has(a)));
    if (result === "stop") break;
    if (result === "fail" && giveBack.size>1) queue.push(...halves([...giveBack]));
  }
  return kept;
}

function printRemaining(step:number, decision:string, frozen:Arm[]) {
  log(halve ?? "HALVE",step,decision,"remaining="+frozen.length);
  for (let i=0; i<frozen.length; i+=16)
    log("REMAINING",step,i+1+"-"+Math.min(i+16,frozen.length)+"/"+frozen.length,
      ...frozen.slice(i,i+16).map(a=>"#"+a.id+" "+a.source));
}

it("gates on all four medians and identical panel and page starts", () => {
  const rows = [100,1000,110].map(gap1=>({panelSame:true,pageSame:true,result:{gap1,sum:gap1*2}} as Trial));
  const v = {mode:"H",valid:true,rows:{1:rows,2:rows.slice(),3:[]}};
  const h = medians(v);
  expect(h).toEqual([110,220,110,220]);
  expect(withinH([115,85,85,115],[100,100,100,100])).toBe(true);
  for (let i=0;i<4;i++) expect(withinH(h.map((x,j)=>i===j ? x*1.16 : x),h)).toBe(false);
  v.rows[2][1] = {...rows[1]!,pageSame:false};
  expect(withinH(medians(v),h)).toBe(false);
  v.rows[2][1] = {...rows[1]!,panelSame:false};
  expect(withinH(medians(v),h)).toBe(false);
  v.rows[2][1] = rows[1]!;
  v.rows[2].pop();
  expect(withinH(medians(v),h)).toBe(false);
});

it("keeps independent blockers in different halves and reports the last good set on stop", async () => {
  const chosen = replacement("H-only-W1W2W3");
  const required = [chosen[0]!,chosen.at(-1)!,chosen.find(a=>a.group===3)!];
  const reports:Arm[][] = [];
  const result = await narrow(async (_,arms)=>required.every(a=>arms.includes(a)) ? "pass" : "fail",
    (_,__,arms)=>reports.push(arms));
  expect(result).toEqual(chosen.filter(a=>required.includes(a)));
  expect(reports[1]).toBe(catalog);
  expect(reports[2]).toEqual(chosen);
  expect(reports.at(-1)).toBe(result);
  let calls = 0;
  const stopped = await narrow(async ()=>++calls===3 ? "stop" : "pass",()=>{});
  expect(stopped).toEqual(replacement(seeds[0]!).slice(Math.ceil(replacement(seeds[0]!).length/2)));
});

it("partitions all arms and gives back exactly one letter", () => {
  if (halve || modes.some(isSize) || selected?.some(isSubset)) {
    expect(modes.slice(0,2)).toEqual(["BASE","H"]);
    expect(modes.slice(-2)).toEqual(["H","BASE"]);
  }
  for (const letter of ["A","B","C"] as const) {
    const only = replacement(`H-only-${letter}`);
    expect(only.length).toBeGreaterThan(0);
    expect(replacement(`H-${letter}`)).toEqual(catalog.filter(a=>!only.includes(a)));
  }
  expect(replacement("H-only-AB")).toEqual(replacement("H-C"));
});

it("probes AB first and only splits C separately after a valid miss", async () => {
  const ab = replacement("H-only-AB"), c = replacement("H-only-C");
  for (const needC of [false,true]) {
    const needed = [ab[0]!,ab.at(-1)!,...(needC ? [c[0]!] : [])];
    let previous = catalog, calls = 0;
    const result = await narrow(async (mode,arms)=>{
      if (!calls++) {
        expect(mode).toBe("H-only-AB");
        expect(arms).toEqual(ab);
      } else {
        expect(mode).toBe("HALVE-AB");
        const removed = previous.filter(a=>!arms.includes(a));
        expect(arms.length+removed.length).toBe(previous.length);
        expect(new Set(removed.map(a=>c.includes(a))).size).toBe(1);
        if (!needC) expect(arms.some(a=>c.includes(a))).toBe(false);
      }
      if (!needed.every(a=>arms.includes(a))) return "fail";
      previous = arms;
      return "pass";
    },()=>{},"HALVE-AB");
    expect(result).toEqual(catalog.filter(a=>needed.includes(a)));
  }
  const stop = vi.fn(async ():Promise<ProbeResult>=>"stop");
  expect(await narrow(stop,()=>{},"HALVE-AB")).toBe(catalog);
  expect(stop).toHaveBeenCalledTimes(1);
});

it.skipIf(offline)("measures SMALL with :has matches frozen at the start", async () => {
  const deadline = Date.now()+whole-15_000;
  const failures = new Set<string>(), references = new Map<string,Shot>();
  const visits:Visit[] = [];
  const run:Run = {};
  log("UNITS","5s from trusted input","medians of 3","% of mean of first and last BASE medians");
  async function visit(mode:Mode, frozen?:Arm[], label:string=mode, until=deadline) {
    const remaining = () => Math.max(0,until-Date.now());
    const index = visits.length;
    const v:Visit = {mode:label,rewrites:new Set(),rows:{1:[],2:[],3:[]},valid:true};
    visits.push(v);
    const reject = (message:string) => {
      v.valid = false;
      if (until===deadline) failures.add(message);
      log("EXCLUDED",label,message);
    };
    log("VISIT",index+1,label);
    if (isSize(mode)) {
      if (!run.sizes || !visits[0]!.valid || !visits[1]!.valid) {
        reject("Invalid opening controls");
        return v;
      }
      const mask = choose(mode,run.sizes);
      if (mode.startsWith("ONE-")) log("GIVE BACK",mode,...run.sizes.filter(r=>!mask.has(r.number)).map(r=>r.number));
    }
    // Fresh SMALL and one freeze per try. Reset inherits the colour press's
    // original marks. Never refresh marks on mutation, even on a redraw.
    const groups = halve ? [pair] : [pair,[3] as const];
    trials: for (let i=0; i<3; i++) for (const group of groups) {
      if (remaining()<10_000) { reject("time limit"); break trials; }
      const opening = open(mode);
      let opened: Awaited<typeof opening>;
      try {
        opened = await limit(opening,remaining());
        if (!opened) throw new Error("Could not open SMALL");
        const {editor,s} = opened;
        await limit((async () => {
          let start!: {panelSame:boolean; pageSame:boolean};
          for (const press of group) {
            const where = [label,size,press,i+1];
            const check = async (phase:string) => {
              const key = [phase,press,i].join("/");
              const shot = await snapshot(s.page);
              if (!index) references.set(key,shot);
              const base = references.get(key);
              const panel = compare(base,shot,true), page = compare(base,shot,false);
              for (const [name,diff] of [["PANEL",panel],["PAGE",page]] as const)
                log(name,...where,phase,diff.length ? "DIFFERENT "+diff.join(" / ") : "SAME",index ? "vs BASE" : "reference");
              return {panelSame:!panel.length,pageSame:!page.length};
            };
            const action = await prepare(s,press,i);
            if (press === group[0]) {
              v.rewrites.add(await freeze(s,run,frozen));
              start = await check("START");
              if (!start.panelSame || !start.pageSame) reject("start "+where.join("/"));
            }
            const trial = await measure(s,press,action,i+1);
            log("SPEED",...where,...fields(trial.result),action.label,trial.result.status);
            v.rows[press].push({...trial,...start});
            if (!trial.result.status.startsWith("draft=") || !trial.rounds) reject("input "+where.join("/"));
            await check("AFTER");
          }
        })(),Math.min(remaining(),150_000));
        if (editor.errors.length) throw new Error(editor.errors[0]);
      } catch (e) {
        if (!opened) void opening.then(late=>late?.editor.stop()).catch(()=>{});
        reject([index+1,label,group,i+1].join("/"));
        log("INCOMPLETE",mode,group.join(","),i+1,reason(e));
        if (/browserType.launch|Executable doesn't exist/.test(String(e))) throw e;
      } finally {
        if (opened) await limit(opened.editor.stop(),5000).catch(e=>log("STOP",mode,reason(e)));
      }
    }
    const values = medians(v);
    log("MEDIANS",label,v.valid ? "valid" : "EXCLUDED","press 1 gap/sum, press 2 gap/sum",...values.map(round),...v.rewrites);
    if (frozen && v.valid) {
      const h = medians(visits[1]!);
      log("VS H",label,withinH(values,h) ? "within 15%" : "outside 15%",
        ...values.map((value,i)=>h[i] ? round(100*value/h[i]!)+"%" : "NA"));
    }
    return v;
  }

  for (const mode of modes) {
    if (!isSearch(mode)) {
      await visit(mode,isSubset(mode) ? replacement(mode) : undefined);
      continue;
    }
    const h = medians(visits[1]!);
    if (!visits[0]!.valid || !withinH(h,h)) {
      failures.add("Invalid opening BASE or H");
      continue;
    }
    const end = Math.min(Date.now()+30*60_000,deadline-6*60_000);
    let step = 0;
    const started = Date.now();
    let accepted = visits[1]!.rewrites;
    const kept = await narrow(async (name,frozen)=>{
      if (end-Date.now()<45_000) return "stop";
      const label = name+"#"+(++step);
      log("TRY",label,"candidate arms="+frozen.length,"budget ms="+(end-Date.now()));
      const v = await visit(name,frozen,label,end);
      if (Date.now()>=end || (mode==="HALVE-AB" && !v.valid)) return "stop";
      if (!withinH(medians(v),h)) return "fail";
      accepted = v.rewrites;
      return "pass";
    },printRemaining,mode);
    log(mode+" END","steps="+step,"elapsed ms="+(Date.now()-started),"remaining="+kept.length,...accepted);
    if (!visits.slice(2).some(v=>v.valid)) failures.add("No valid "+mode+" measurements");
  }
  if (halve || modes.some(isSize) || selected?.some(isSubset)) {
    const first = medians(visits[1]!), last = medians(visits.at(-2)!);
    log("H CHECK","press 1 gap/sum, press 2 gap/sum",...first.map(round),"closing",...last.map(round),
      withinH(last,first) ? "within 15%" : "DRIFT or invalid");
  }
  for (const press of halve ? pair : presses) {
    log("TABLE","SMALL press "+press);
    log("TABLE","switch","gap ms","SUM long tasks ms","rounds","ms per round","panel at start","page at start","main document :has calls and unmatched arms");
    const columns = [(t:Trial)=>t.result.gap1,(t:Trial)=>t.result.sum,(t:Trial)=>t.rounds,(t:Trial)=>t.per];
    const values = visits.map(({rows,valid})=>columns.map(f=>valid && rows[press].length === 3 ? median(rows[press].map(f)) : NaN));
    const means = values[0]!.map((v,j)=>(v+values.at(-1)![j]!)/2);
    for (const [index,{mode,rows,rewrites}] of visits.entries()) {
      const trials = rows[press];
      const cells = values[index]!.map((v,j)=>{
        const mean = means[j]!;
        return Number.isFinite(v) ? round(v)+" ("+(mean>0 ? round(100*v/mean)+"%" : "NA")+")" : "NA";
      });
      const status = (key:"panelSame"|"pageSame") => trials.length !== 3 ? "INCOMPLETE "+trials.length+"/3"
        : trials.every(t=>t[key]) ? "SAME" : "DIFFERENT";
      log("TABLE",mode,...cells,status("panelSame"),status("pageSame"),...rewrites);
    }
  }
  expect([...failures],"Incomplete press or different initial appearance").toEqual([]);
  if (run.sizes) publishSizes(run.sizes);
},whole);
