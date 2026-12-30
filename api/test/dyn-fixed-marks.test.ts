import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chromium, type Page } from "playwright";
import * as layout from "../src/admin/templates/layout";
import { miniDocument } from "./helpers/mini-dom";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { renderVarPickerButton } from "../src/admin/leadgen/dynamic/var-picker";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { lookPanelStyles } from "../src/admin/leadgen/look-panel/style";
import { renderNativeHost } from "../src/admin/leadgen/inspector/native-host";
import { QUOTE_OFFER_SCREEN_TABS, QUOTE_OFFER_SCREENS_SCRIPT } from "../src/admin/leadgen/inspector/quote-offer-screens";
import { QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { offerStyles } from "../src/admin/leadgen/dynamic/l8/offer-look";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import { module as play } from "../src/admin/leadgen/studio/play";
import { sectionViewCss } from "../src/admin/leadgen/studio/section-view";
import { frameElementCss } from "../src/admin/leadgen/studio/frame-element";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { headlineStyle, revealSetting } from "./helpers/dyn-look-style-fields";
import { EDITOR, openKit } from "./helpers/t02-nothing-lost";
import { pressesTo } from "./helpers/quote-tabs";

// Each comma arm is independent. Keep the original call numbers, including the gaps
// for the three smaller :has() calls that must survive inside these selectors.
const original: [number, string][] = [
  [21, ".studio-root:has([data-studio-module=\"different-here\"]:not([hidden]))"],
  [22, "[data-builder-studio] .studio-cell-inspector:has([data-studio-module=\"different-here\"]:not([hidden]))"],
  [39, "[data-insp-root]:has([data-insp-entry]:not([hidden]) [data-developer-link])>[data-insp-developer]"],
  [40, "[data-insp-root]:has([data-insp-entry]:not([hidden]) [data-insp-tab]:not([hidden],[data-insp-tab=\"Content\"]))>[data-insp-developer]"],
  [42, "body:has([data-builder])>:is(#lg-dyn-var-picker,.lg-tpl2-tpl-menu)"],
  [43, "body:has([data-builder])>.lg-board-guard"],
  [44, "body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values]"],
  [45, "body:has([data-builder])>.lg-board-guard"],
  [46, "body:has([data-builder])>.lg-tpl2-tpl-menu"],
  [47, "body:has([data-builder])>#lg-dyn-var-picker button"],
  [501, "body:has([data-builder])>.lg-tpl2-tpl-menu button"],
  [48, "body:has([data-builder])>.lg-board-guard button"],
  [49, "body:has([data-builder])>.lg-board-guard .lg-board-guard-panel"],
  [50, "body:has([data-builder])>.lg-board-guard .lg-board-guard-body"],
  [51, "body:has([data-builder])>.lg-board-guard .btn-primary"],
  [52, "body:has([data-builder])>.lg-board-guard .lg-board-guard-foot"],
  [53, "body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values] .lg-board-guard-foot"],
  [54, "body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values]"],
  [55, "body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values]::backdrop"],
  [56, "body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values] p"],
  [57, "body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values] button"],
  [58, "body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values] .btn-primary"],
  [59, "body:has([data-builder])>.lg-tpl2-tpl-menu button"],
  [60, "body:has([data-builder])>:is(.lg-tpl2-tpl-menu,#lg-dyn-var-picker) button:hover"],
  [61, "body:has([data-builder])>#lg-dyn-var-picker input"],
  [62, "body:has([data-builder])>#lg-dyn-var-picker"],
  [63, "body:has([data-builder])>#lg-dyn-var-picker"],
  [64, "body:has([data-builder])>#lg-dyn-var-picker>input"],
  [65, "body:has([data-builder])>#lg-dyn-var-picker>[data-dyn-var-note]"],
  [66, "body:has([data-builder])>#lg-dyn-var-picker>p[role]"],
  [67, "body:has([data-builder])>#lg-dyn-var-picker>[data-dyn-var-list]"],
  [68, "body:has([data-builder])>#lg-dyn-var-picker>[data-dyn-var-list]:not(:empty)"],
  [69, "body:has([data-builder])>#lg-dyn-var-picker>[data-dyn-var-dialog-preview]"],
  [70, "body:has([data-builder])>#lg-dyn-var-picker h2"],
  [71, "body:has([data-builder])>#lg-dyn-var-picker button"],
  [72, "body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-list] button"],
  [73, "body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-list] button:has(.var-screen)"],
  [75, "body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-list] button:hover"],
  [76, "body:has([data-builder])>#lg-dyn-var-picker button>span"],
  [77, "body:has([data-builder])>#lg-dyn-var-picker .var-screen"],
  [78, "body:has([data-builder])>#lg-dyn-var-picker :is(fieldset,details)"],
  [79, "body:has([data-builder])>#lg-dyn-var-picker fieldset:first-child"],
  [80, "body:has([data-builder])>#lg-dyn-var-picker :is(legend,summary)"],
  [81, "body:has([data-builder])>#lg-dyn-var-picker :is(input,select)"],
  [82, "body:has([data-builder])>#lg-dyn-var-picker select"],
  [83, "body:has([data-builder])>#lg-dyn-var-picker :focus-visible"],
  [84, "body:has([data-builder])>#lg-dyn-var-picker p"],
  [85, "body:has([data-builder])>#lg-dyn-var-picker :is(p[role=alert],[data-sample-error]:not([hidden]))"],
  [86, "body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-preview]"],
  [87, "body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-preview] :is(strong,label,div:has(>output))"],
  [89, "body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-preview] output"],
  [108, "body:has([data-builder-studio]) :is([data-part-card-confirm],.studio-reason,.studio-undo-toast,\n  [data-card-usage-error])"],
  [109, "body:has([data-builder-studio]) :is([data-part-card-confirm]>p,.studio-preview-controls>[data-preview-status],\n  .studio-topbar .studio-usage-list:has(>p+button)>p)"],
  [111, "body:has([data-builder-studio]) :is([data-part-card-confirm],.studio-reason,.studio-undo-toast,\n  .studio-preview-controls) >button"],
  [112, "body:has([data-builder-studio]) :is([data-part-card-confirm],.studio-reason) >button:is(.btn-primary,.is-main)"],
  [155, "[data-builder-studio]:has([data-insp-live-notice]:not([hidden])) .studio-funnel [data-insp-screen=existing-funnels]"],
  [156, "[data-builder-studio]:has([data-funnel-panel]:not([hidden])) .studio-funnel [data-insp-screen][aria-pressed=true]"],
  [157, "[data-builder-studio]:has([data-funnel-panel]:not([hidden])) .studio-funnel [data-insp-screen][aria-pressed=true]>span:first-child"],
  [158, "[data-builder-studio] .studio-cell-inspector:has([data-funnel-panel]:not([hidden]))>:not([data-funnel-panel])"],
  [159, "[data-builder-studio] .builder-grid:has([data-funnel-panel]:not([hidden]))"],
  [214, "body:has([data-builder])>dialog.studio-confirm:not([data-part-card-confirm])"],
  [463, "[data-builder-studio] .studio-cell-inspector:has([data-insp-entry]:not([hidden]))"],
  [471, "[data-builder-studio] .studio-cell-inspector:has([data-frame-panel]:not([hidden])) [data-insp-entry]"],
  // Release 2. Arm 501 above is the second half of the split selector.
  [502, "[data-builder] #lg-quote-editor:has(.lg-themes:not([hidden])) .lg-editor-head"],
  [503, "[data-builder] #lg-quote-editor:has(.lg-qpanel.active[data-fo-hosting=scr-event-plan]) .lg-editor-head #lg-variant-save"],
  [504, "[data-builder-studio]:has([data-studio-canvas-preview-error]) .studio-cell-inspector"],
  [505, "[data-builder-studio] .builder-desk:has(>[data-studio-canvas-preview-error])"],
  [506, "body:has([data-builder-studio]) .lg-media-picker-panel :is(.btn,.studio-tab)"],
  [507, "body:has([data-builder-studio]) .lg-media-picker-panel [data-library-drop]"],
  [508, "body:has([data-builder] #l8-offer)"],
  [509, "body:has(#l8-offer [data-insp-entry]) :is(.admin-main,.admin-content)"],
  [510, "body:has(#l8-offer [data-insp-entry]) :is(.admin-sidebar,.admin-nav)"],
  [511, "body:has(#l8-offer [data-insp-entry]) :is(.admin-sidebar,.admin-nav) :is(.active,[aria-current=page])"],
  [512, "body:has([data-insp-native=\"traffic-split\"]) .lg-bk-err"],
  [513, "body:has([data-insp-native=\"lead-offer\"]) [data-region-rule]"],
  [514, "body:has([data-insp-native=\"lead-offer\"]) [data-region-rule] select"],
  [515, "body:has(.leadgen-quotes-list[data-builder-rows])>[data-kebab-menu]:has([data-quote-duplicate])"],
  [516, ".admin-content:has(>#site-settings)"],
];
const replacements: Record<number, string> = {
  21: ".studio-root[data-builder-studio][data-here-open]",
  22: ".studio-root[data-builder-studio][data-here-open] .studio-cell-inspector",
  39: "[data-insp-root]>[data-insp-entry][data-entry-developer]:not([hidden])~[data-insp-developer]",
  40: "[data-insp-root]>[data-insp-entry][data-other-tab][data-other-tab]:not([hidden])~[data-insp-developer]",
  155: ".studio-root[data-builder-studio][data-live-notice] .studio-funnel [data-insp-screen=existing-funnels]",
  156: "[data-builder-studio] .builder-grid[data-funnel-open] .studio-funnel [data-insp-screen][aria-pressed=true]",
  157: "[data-builder-studio] .builder-grid[data-funnel-open] .studio-funnel [data-insp-screen][aria-pressed=true]>span:first-child",
  158: "[data-builder-studio] .studio-cell-inspector>[data-funnel-panel]:not([hidden])~:not([data-funnel-panel])",
  159: "[data-builder-studio] .builder-grid[data-funnel-open][data-funnel-open]",
  463: "[data-builder-studio] .studio-cell-inspector.studio-cell-inspector:not([data-no-entry])",
  471: "[data-builder-studio] .studio-cell-inspector[data-frame-open][data-frame-open] [data-insp-entry]",
  502: "[data-lg-editor=quote][data-lg-editor] [data-builder] #lg-quote-editor .lg-editor-head",
  503: "[data-builder] #lg-quote-editor[data-connectors-active][data-event-plan][data-event-plan] .lg-editor-head #lg-variant-save",
  504: "[data-builder-studio][data-preview-error] .studio-cell-inspector",
  505: "[data-builder-studio] .builder-desk[data-preview-error]",
  508: "body[data-area]:is(*,#l8-offer)",
  509: "body[data-area]:is(*,#l8-offer) :is(.admin-main,.admin-content)",
  510: "body[data-area]:is(*,#l8-offer) :is(.admin-sidebar,.admin-nav)",
  511: "body[data-area]:is(*,#l8-offer) :is(.admin-sidebar,.admin-nav) :is(.active,[aria-current=page])",
  512: "body[data-area] .lg-bk-err",
  513: "body[data-area] [data-region-rule]",
  514: "body[data-area] [data-region-rule] select",
  515: "body[data-area][data-area]>[data-kebab-menu]:has([data-quote-duplicate])",
  516: ".admin-content:is(*,#site-settings)",
};
const pairs = original.map(([id, old]) => ({
  id, old, current: replacements[id] ?? old
    .replace("body:has([data-builder])", "body[data-area]")
    .replace("body:has([data-builder] #lg-quote-editor)", "body[data-lg-editor=quote]:is(*,#lg-quote-editor)")
    .replace("body:has([data-builder-studio])", "body[data-lg-editor=studio]"),
}));

// Selectors in this list have simple names, attributes, pseudo-elements and
// :is/:not/:has. Recurse on their lists and take the lexicographically heaviest arm.
function weight(selector: string) {
  const tokens = selector.match(/\[[^\]]+\]|::?[\w-]+|[.#]?[\w-]+|[^\s]/g)!;
  let index = 0;
  function list(): number[] {
    const weights: number[][] = [];
    do {
      let ids = 0, classes = 0, types = 0;
      while (index < tokens.length && ![",", ")"].includes(tokens[index]!)) {
        const token = tokens[index++]!;
        if (tokens[index] === "(") {
          expect([":is", ":not", ":has"]).toContain(token);
          index++;
          const nested = list();
          ids += nested[0]!;
          classes += nested[1]!;
          types += nested[2]!;
          expect(tokens[index++]).toBe(")");
        } else if (token.startsWith("#")) ids++;
        else if (token.startsWith("::")) types++;
        else if (/^[.:\[]/.test(token)) classes++;
        else if (!["*", ">", "~", "+"].includes(token)) types++;
      }
      weights.push([ids, classes, types]);
      if (tokens[index] !== ",") break;
      index++;
    } while (index < tokens.length);
    return weights.sort((a, b) => b[0]! - a[0]! || b[1]! - a[1]! || b[2]! - a[2]!)[0]!;
  }
  const result = list();
  expect(index).toBe(tokens.length);
  return result;
}

it("replaces exactly the 78 listed arms in place, with equal weight", () => {
  const sheet = (path: string, name: string) => readFileSync(new URL("../src/admin/" + path + ".ts", import.meta.url), "utf8")
    .split("const " + name + " = `")[1]!.split("`;")[0]!;
  // Count the native sheet once per host. The embedded inspector repeats lookPanelStyles.
  const native = (page: "traffic-split" | "lead-offer") =>
    renderNativeHost(page).match(/<style>\s*\[data-insp-native\][^]*?<\/style>/)![0];
  expect(native("traffic-split")).not.toContain("body[data-area] [data-region-rule]");
  expect(native("lead-offer")).not.toContain("body[data-area] .lg-bk-err");
  expect(renderNativeHost("product-offer")).not.toMatch(/body\[data-area\] (?:\.lg-bk-err|\[data-region-rule\])/);
  const css = [lookPanelStyles, play.css, builderStyles, sectionViewCss, frameElementCss, preview.css,
    offerStyles, native("traffic-split"), native("lead-offer"),
    sheet("leadgen/ui-quotes", "QUOTE_LIST_STYLES"), sheet("templates/settings", "SETTINGS_STYLES")].join("\n");
  expect(pairs).toHaveLength(78);
  expect(new Set(pairs.map(p => p.id)).size).toBe(78);
  const counts = new Map<string, number>();
  for (const { id, old, current } of pairs) {
    expect(weight(current), String(id)).toEqual(weight(old));
    expect(css.includes(old), "old " + id).toBe(false);
    counts.set(current, (counts.get(current) ?? 0) + 1);
  }
  for (const [arm, count] of counts) {
    const literal = arm.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
    expect(css.match(new RegExp("(?:^|,)\\s*" + literal + "\\s*(?=[,{])", "gm"))?.length, arm).toBe(count);
  }
});

const writers: [string, string, string, ...string[]][] = [
  ["looks-copy/studio", "setHereOpen", "root"],
  ["ui-section-studio", "setNoticeHidden", "notice|strip", "studio/section-view"],
  ["inspector/studio-panel", "setPanelOpen", "panel"],
  ["studio/frame-element", "setFrameOpen", "frameElementPanel"],
  ["inspector/engine", "setEntryVisible", "entry|panel|next", "studio/section-view", "inspector/studio-records"],
  ["inspector/fixed-mark", "setOtherTab", "tab|el|nextTab|section\\(\\w+\\)", "inspector/engine", "inspector/studio-records", "inspector/layout"],
];
it.each(writers)("%s uses only %s to write state", (file, setter, receivers, ...related) => {
  const read = (path: string) => readFileSync(new URL("../src/admin/leadgen/" + path + ".ts", import.meta.url), "utf8");
  const tabs = setter === "setOtherTab";
  const source = [file, ...related].map(read).join("\n");
  const body = new RegExp("^( *)function " + setter + "\\([^]*?^\\1}", "m");
  const hidden = String.raw`\b(?:${receivers})\s*(?:\.\s*hidden\s*=(?!=)|\[\s*['"]hidden['"]\s*\]\s*=|\.(?:set|remove|toggle)Attribute\(\s*['"]hidden['"])`;
  const writes = new RegExp(hidden + (tabs ? "|\\.(?:set|remove|toggle)Attribute\\(\\s*['\"]aria-selected['\"]" : ""), "g");
  const outside = (text: string) => text.replace(body, "").match(writes) ?? [];
  expect(outside(source)).toEqual([]);
  expect(source.match(body)?.[0].match(writes)).toHaveLength(tabs ? 2 : 1);
  expect(outside(source + "\n" + receivers.split("|")[0] + ".hidden = true;")).toHaveLength(1);
});

let kit: Awaited<ReturnType<typeof openKit>>;
let saved: string, quote: string, funnel: string, variant: string, product: string;
beforeAll(async () => {
  kit = await openKit();
  const data = await kit.quote("Marks", [{ headline: "Hello", parts: [
    { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
    { type: "ButtonAnswerGroup", question_id: "q_choice", question_key: "colour", internal_field: "colour",
      answer_type: "enum", required: false, props: { label: "Colour" },
      choices: ["Blue", "Red"].map(label => ({ label, value: label, analytics_id: label.toLowerCase() })) },
    { type: "ContinueButton", question_id: "q_next", props: { label: "Continue" } },
  ] }]);
  saved = "sections/" + data.sections[0] + "/edit";
  quote = "quotes/" + data.id + "/edit";
  funnel = data.funnel;
  variant = data.variant;
  await kit.send("POST", "/quotes/" + data.id + "/funnels", { funnel_name: "Second way" });
  kit.live(data);
  // The Save journey must start with a placement that can actually be copied.
  const usage = await kit.send("GET", "/sections/" + data.sections[0] + "/usage");
  expect(usage.live_funnels).toBeGreaterThan(0);
  expect(usage.usage.variants).toContainEqual(expect.objectContaining({ variant_public_id: data.variant, variant_status: "active" }));
  product = (await html("dyn/l8/offers")).match(/href="\/admin\/leadgen\/(dyn\/l8\/offers\/lgpo_\w+)"/)![1]!;
}, 30_000);

const browserGroup = "fixed marks at ";
afterAll(async ({}, file) => {
  await kit?.close();
  kit?.database.close();
  if (process.env.NEED_BROWSER !== "1") return;
  // Count collected cases even when Vitest skips an entire width or filters out one journey.
  const cases = file.tasks.flatMap(task => task.type === "suite" && task.name.startsWith(browserGroup) ? task.tasks : []);
  const ran = cases.filter(test => test.result?.state === "pass" || test.result?.state === "fail").length;
  console.log(`fixed-marks: ${ran} of ${cases.length} ran`);
  expect(cases.length).toBeGreaterThan(0);
  expect(ran, "Skipped fixed-marks browser cases").toBe(cases.length);
});

async function adminHtml(path: string) {
  const response = await kit.ask(path, { method: "GET" });
  expect(response.status, path).toBe(200);
  return response.text();
}

function html(path: string) {
  return adminHtml("/admin/leadgen/" + path);
}

it("serves rules 512–516 only in their own pages’ stylesheets", async () => {
  const auction = kit.database.prepare("SELECT public_id FROM leadgen_auctions ORDER BY id LIMIT 1").get().public_id;
  const offer = kit.database.prepare("SELECT public_id FROM leadgen_offers ORDER BY id LIMIT 1").get().public_id;
  const pages: [string, number[]][] = [
    ["/admin/leadgen/auction/" + auction + "/edit", [512]],
    ["/admin/leadgen/offers/" + offer + "/edit", [513, 514]],
    ["/admin/leadgen/quotes", [515]],
    ["/admin/settings", [516]],
  ];
  for (const [path, expected] of pages) {
    const page = (await adminHtml(path)).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
    const css = Array.from(page.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi), m => m[1]).join("\n");
    const served = pairs.filter(({ id, current }) => id >= 512 && id <= 516 && css.includes(current + "{"));
    expect(served.map(rule => rule.id), path).toEqual(expected);
  }
});

const marks = ["data-lg-editor", "data-here-open", "data-live-notice", "data-funnel-open",
  "data-connectors-active", "data-event-plan", "data-preview-error",
  "data-frame-open", "data-no-entry", "data-entry-developer", "data-other-tab"];
it("preserves c7135e57a layout bytes without an editor kind and serves only each page’s initial marks", async () => {
  // Replay the actual page inputs through both layouts. Developer reuses Studio,
  // so omit its editor kind for the byte comparison and check it separately below.
  const layoutAt = (commit: string): typeof layout => {
    const source = execFileSync("git", ["show", commit + ":api/src/admin/templates/layout.ts"], { encoding: "utf8" });
    return runInNewContext(transformSync(source, { loader: "ts", format: "cjs" }).code + "\nmodule.exports", { module: {} });
  };
  // Old pages stay letter for letter as release 1 (02e566ae6). Without an editor kind its layout differs from
  // c7135e57a only in the message box (showToast) and the row menu's position.
  const newer = layoutAt("c7135e57a"), release1 = layoutAt("02e566ae6");
  const standalone = vi.spyOn(layout, "adminStandalonePage"), admin = vi.spyOn(layout, "adminLayout");
  const developer = "developer?section=" + saved.split("/")[1];
  for (const path of [saved, "sections/new", developer, quote,
    saved + "?inspector=1", "sections/new?inspector=1", quote + "?inspector=1",
    "quotes/new?inspector=1", "sections?inspector=1", "quotes?inspector=1", developer + "&inspector=1",
    "themes?embed=1", product, "sections", "quotes", "dyn/l8/offers", saved]) {
    const studio = [saved, "sections/new", developer].includes(path);
    const editor = studio ? "studio" : path === quote ? "quote" : "";
    standalone.mockClear();
    admin.mockClear();
    const page = await html(path);
    const old = path.includes("inspector=1") ? release1 : newer;
    // A page hands its row menu to the layout as text, so the expected page gets that commit's own menu.
    const withMenu = <T extends { scripts?: string }>(given: T): T =>
      ({ ...given, scripts: given.scripts?.replace(layout.kebabMenuScript, () => old.kebabMenuScript) });
    expect(standalone.mock.calls.length + admin.mock.calls.length, path).toBe(1);
    const options = standalone.mock.calls[0]?.[0];
    if (options) {
      const { leadgenEditor, ...plain } = options;
      expect(leadgenEditor, path).toBe(editor || undefined);
      const actual = leadgenEditor ? layout.adminStandalonePage(plain) : standalone.mock.results[0]!.value;
      expect(actual === old.adminStandalonePage(withMenu(plain)), path).toBe(true);
    } else {
      expect(page === old.adminLayout(withMenu(admin.mock.calls[0]![0])), path).toBe(true);
    }
    const doc = page.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
    const body = doc.match(/<body [^>]*>/)![0];
    expect(body.includes("data-area="), path).toBe(true);
    const builder = /<div [^>]*\bdata-builder[ >]/.test(doc);
    expect(page.includes(builderStyles), path + " builder sheet").toBe(builder);
    expect(page.includes("body[data-area]:is(*,#l8-offer)"), path).toBe(path === product);
    expect(page.includes("body[data-area][data-area]>[data-kebab-menu]"), path).toBe(path === "quotes");
    expect(/<div class="lg-themes"[^>]*>/.test(doc), path).toBe(editor === "quote");
    const expected: string[] = [];
    if (editor) {
      expect(body, path).toContain('data-lg-editor="' + editor + '"');
      expected.push("data-lg-editor");
    }
    if (studio) {
      expect(doc, path).toMatch(/<div class="studio-root"[^>]* data-here-open\b/);
      expect(doc, path).toMatch(/<aside class="studio-cell-inspector"[^>]* data-no-entry\b/);
      expected.push("data-here-open", "data-no-entry");
      const entries = doc.split("<div data-insp-entry=").slice(1);
      expect(entries.length).toBeGreaterThan(10);
      for (const entry of entries) {
        const label = entry.match(/<section data-insp-tab="([^"]+)"/)?.[1];
        const other = !!label && label !== "Content";
        expect(entry.split(">")[0]!.includes("data-other-tab"), path + " " + entry.slice(0, 40)).toBe(other);
        if (other) expected.push("data-other-tab");
      }
    }
    const found = doc.match(new RegExp("\\b(?:" + marks.join("|") + ")\\b", "g")) ?? [];
    expect(found.sort(), path).toEqual(expected.sort());
  }
  standalone.mockRestore();
  admin.mockRestore();
}, 60_000);

it("keeps an entry's developer link and avoids rewriting unchanged marks", () => {
  const markup = renderInspectorV2({ live: false, sectionPublicId: "saved", quoteId: null },
    { entries: ["part-choice", "section-settings"] });
  const document = miniDocument('<html><body><div id="lg-section-editor" data-section-public-id="saved">' +
    '<div data-builder-studio><aside class="studio-cell-inspector" data-no-entry>' + markup + '</aside></div></div></body></html>');
  const window: any = { addEventListener() {} };
  runInNewContext(inspectorClientScript(), { window, document, URLSearchParams });
  const api = window.__LG_INSPECTOR__;
  const entry = document.querySelector('[data-insp-entry="part-choice"]')!;
  const column = document.querySelector(".studio-cell-inspector")!;
  const calls = vi.spyOn(entry, "toggleAttribute"), columnCalls = vi.spyOn(column, "toggleAttribute");
  const choice = { type: "ButtonAnswerGroup", question_id: "choice", choices: [] };
  api.populate("part-choice", choice);
  api.populate("part-choice", choice);
  for (const label of ["Style", "Style", "Animation", "Content", "Content"]) {
    entry.querySelector('[data-insp-tab-btn="' + label + '"]')!.click();
    expect(entry.hasAttribute("data-other-tab")).toBe(label !== "Content");
  }
  expect(entry.querySelectorAll("[data-developer-link]")).toHaveLength(1);
  expect(calls.mock.calls.filter(([key]) => key === "data-entry-developer" || key === "data-other-tab"))
    .toEqual([["data-entry-developer", true], ["data-other-tab", true], ["data-other-tab", false]]);
  api.populate(null, null);
  api.populate(null, null);
  expect(columnCalls.mock.calls.filter(([key]) => key === "data-no-entry"))
    .toEqual([["data-no-entry", false], ["data-no-entry", true]]);
});

// Both tabs in today's Screen settings are non-Content. Give the automatic
// fallback distinct answers so a missing second writer really does fail.
it.each(["Content", "Look"])("updates the mark on automatic fallback to %s", async first => {
  const selected = first === "Look" ? "Content" : "Look";
  const document = miniDocument(`<html><head></head><body data-builder-studio>
    <div data-insp-root><div data-insp-entry="screen-settings"${selected === "Look" ? " data-other-tab" : ""}>
      <div class="studio-tabs">
        <button data-insp-tab-btn="${selected}" aria-selected="true"></button>
        <button data-insp-tab-btn="${first}" aria-selected="false"></button>
      </div>
      <section data-insp-tab="${selected}"><div data-insp-control="remote"></div></section>
      <section data-insp-tab="${first}" hidden><div data-insp-control="local"></div></section>
    </div></div>
    <script id="lg-inspector-bootstrap" type="application/json">{"bindings":{"remote":{"owner":"frame"},"local":{"owner":"section"}}}</script>
  </body></html>`);
  const inspector: any = { studio: {}, records() {} };
  const window = { addEventListener() {}, __LG_INSPECTOR__: inspector, location: { search: "" } };
  runInNewContext(studioRecordsScript(), { window, document, URLSearchParams });
  await inspector.funnelContext();
  expect(document.querySelector('[data-insp-tab="' + first + '"]')!.hidden).toBe(false);
  expect(document.querySelector("[data-insp-entry]")!.hasAttribute("data-other-tab")).toBe(first !== "Content");
});

it("tracks both hosting Event plan and switching away from its tab", () => {
  const document = miniDocument('<div id="lg-quote-editor"><div class="lg-qpanel" data-panel="dyn-connectors"></div></div>');
  const root = document.querySelector("#lg-quote-editor")!;
  const panels = root.querySelectorAll(".lg-qpanel");
  const activate = QUOTE_EDITOR_SCRIPT_V2.match(/^  function activate\(name\) {[^]*?^  }/m)![0];
  const hosting = QUOTE_OFFER_SCREENS_SCRIPT.match(/^  function setHosting\(tab, id\) {[^]*?^  }/m)![0];
  const api = runInNewContext(activate + "\n" + hosting + "\n({ activate, setHosting })", {
    root, panels, tabs: [], window: {}, lgSetHashParam() {}, editorRoot: root,
    HOMES: QUOTE_OFFER_SCREEN_TABS, panelOf: () => panels[0],
  });
  const activePlan = () => root.matches("[data-connectors-active][data-event-plan]");
  api.setHosting("dyn-connectors", "scr-event-plan");
  expect(activePlan()).toBe(false);
  api.activate("dyn-connectors");
  expect(activePlan()).toBe(true);
  api.activate("builder");
  expect(activePlan()).toBe(false);
  api.activate("dyn-connectors");
  api.setHosting("dyn-connectors", "scr-connections");
  expect(activePlan()).toBe(false);
  api.setHosting("dyn-connectors", "scr-event-plan");
  api.setHosting("dyn-connectors", null);
  expect(activePlan()).toBe(false);
});

it("keeps both preview marks until the last failed drawing recovers", async () => {
  const document = miniDocument('<div data-builder-studio><main class="builder-desk"><div class="studio-preview-controls"></div></main></div>');
  const page = await html(saved);
  const fixed = page.match(/function setFixedMark\(owner, name, on\) {[^]*?\n  }/)![0];
  const drawing = page.match(/var failedDrawings = \{\};[^]*?(?=  inspectorApi.studio.drawingFailed =)/)![0];
  const api = runInNewContext(fixed + "\n" + drawing + "\n({ drawingFailed, drawingArrived })", { document });
  api.drawingFailed("canvas", () => {});
  api.drawingFailed("preview", () => {});
  expect(document.querySelectorAll("[data-studio-canvas-preview-error]")).toHaveLength(1);
  api.drawingArrived("canvas");
  expect(document.querySelectorAll("[data-preview-error]")).toHaveLength(2);
  api.drawingArrived("preview");
  expect(document.querySelectorAll("[data-preview-error],[data-studio-canvas-preview-error]")).toHaveLength(0);
});

// Compare identities in document order, even for hidden nodes and covered panels.
// A pseudo-element has no DOM identity. Compare its originating dialog instead.
const owners = {
  "data-area": "body",
  "data-lg-editor": "body",
  "data-here-open": "[data-builder-studio]",
  "data-live-notice": "[data-builder-studio]",
  "data-funnel-open": ".builder-grid",
  "data-frame-open": ".studio-cell-inspector",
  "data-no-entry": ".studio-cell-inspector",
  "data-entry-developer": "[data-insp-entry]:not([hidden])",
  "data-other-tab": "[data-insp-entry]:not([hidden])",
};
type Plant = [keyof typeof owners, "never written" | "never cleared", number, string?];

async function compare(page: Page, step: string, ...plants: Plant[]) {
  const result = await page.evaluate(({ pairs, owners, plants }) => {
    const doc = (globalThis as any).document;
    function matches(selector: string) {
      return doc.querySelectorAll(selector.replace(/::backdrop$/, ""));
    }
    // 508–516 are scoped by the page that emits the sheet. A different page
    // can have the same admin shell without receiving any of those rules.
    const styles = Array.from(doc.querySelectorAll("style"), (node: any) => node.textContent).join("\n");
    const applicable = pairs.filter(pair => pair.id < 508 || styles.includes(pair.current));
    function differences() {
      return applicable.filter(({ old, current }) => {
        const a = matches(old), b = matches(current);
        return a.length !== b.length || Array.from(a).some((node, i) => node !== b[i]);
      }).map(pair => pair.id);
    }
    const actual = differences();
    // These four rules suppress a duplicate. Check its own display even in a folded rail.
    const targets: Record<number, string> = {
      155: ".studio-funnel [data-insp-screen=existing-funnels]",
      471: "[data-insp-entry]:not([hidden])",
      39: "[data-insp-developer]", 40: "[data-insp-developer]",
    };
    const planted = plants.map(([name, how, id, value]) => {
      const node = doc.querySelector(owners[name]);
      const before = node.getAttribute(name);
      const target = targets[id] && doc.querySelector(targets[id]);
      const suppressed = () => (globalThis as any).getComputedStyle(target).display === "none";
      if (targets[id] && suppressed() !== (how === "never written")) throw Error(name + " wrong initial display");
      try {
        if (how === "never written") node.removeAttribute(name);
        else node.setAttribute(name, value ?? "");
        if (targets[id] && suppressed() !== (how === "never cleared")) throw Error(name + " did not change display");
        return differences();
      } finally {
        if (before === null) node.removeAttribute(name);
        else node.setAttribute(name, before);
      }
    });
    return { actual, planted };
  }, { pairs, owners, plants });
  const mismatches = result.actual.map(id => {
    const rule = pairs.find(pair => pair.id === id)!;
    const mark = marks.find(name => rule.current.includes("[" + name)) ?? (id === 158 ? "panel sibling" : "data-area");
    return { id, mark, selector: rule.current };
  });
  expect(mismatches, step + " — mismatched calls").toEqual([]);
  plants.forEach(([name, how, id], i) => {
    expect(result.planted[i], step + " — " + name + " " + how).toContain(id);
  });
}

const active = "[data-insp-entry]:not([hidden])";
const here = '[data-studio-module="different-here"]';
const panel = "[data-funnel-panel]";
const notice = "[data-insp-live-notice]";
const picker = "#lg-dyn-var-picker";
const tab = (name: string) => active + ' [data-insp-tab-btn="' + name + '"]';
const openEntry = (name: string) => '[data-insp-entry="' + name + '"]:not([hidden])';

// The rail can be folded at phone width. Use the same click listener in both layouts.
async function press(page: Page, selector: string) {
  await page.locator(selector).first().evaluate((el: any) => el.click());
}
async function openPage(page: Page, path: string, ready: string, ...plants: Plant[]) {
  const response = await page.goto(EDITOR + "/admin/leadgen/" + path);
  expect(response?.status(), path).toBe(200);
  await page.locator(ready).first().waitFor({ state: "attached" });
  await compare(page, path, ...plants);
}

async function valueWindow(page: Page) {
  const items = Array.from({ length: 90 }, (_, i) => ({
    id: "answer:city" + i, label: "City " + i, screen: "Location " + i,
  }));
  await page.route(/\/dyn\/variables(\?|$)/, r => r.fulfill({ json: { groups: [{ group: "Answers", items }] } }));
  await page.route(/\/variables\/example\?/, r => r.fulfill({ status: 503, json: {} }));
  // A plain host field uses the document's actual picker and its delegated listener.
  await page.evaluate(button => {
    const d = (globalThis as any).document;
    const quote = d.querySelector("[data-frame-pick-quote]");
    if (quote && !quote.value) {
      const option = d.createElement("option");
      option.value = "1";
      quote.appendChild(option);
      quote.value = "1";
    }
    d.body.insertAdjacentHTML("beforeend", '<textarea id="mark-value"></textarea>' + button);
  }, renderVarPickerButton("mark-value", "1"));
  await compare(page, "picker field");
  const trigger = '[data-dyn-var-target="mark-value"]';
  const list = page.locator(picker + " [data-dyn-var-list] button");
  await press(page, trigger);
  await list.nth(89).waitFor({ state: "attached" });
  await compare(page, "long picker", ["data-area", "never written", 62]);
  await page.keyboard.press("Tab");
  await compare(page, "keyboard focus in picker");
  await list.first().hover();
  await compare(page, "hover");
  await page.locator(picker + " input").fill("no-match-9999");
  expect(await list.count()).toBe(0);
  await compare(page, "empty picker");
  await page.locator(picker + " input").fill("");
  await compare(page, "all rows again");
  await list.first().click();
  await compare(page, "value inserted");
  await press(page, trigger);
  await page.locator(picker + " [data-sample-error]:not([hidden])").waitFor({ state: "attached" });
  await compare(page, "sample failed");
  await page.keyboard.press("Escape");
  await compare(page, "picker closed");
}

describe.skipIf(!existsSync(chromium.executablePath())).each([390, 1280])(browserGroup + "%i", width => {
  function journey(name: string, run: (page: Page) => Promise<void>) {
    it(name, async () => {
      const page = await kit.open(width);
      try { await run(page); } finally { await page.context().close(); }
    }, 45_000);
  }

  journey("Q14 — Timing hides Advanced, Content restores it without a developer clone", async page => {
    await openPage(page, saved + "?tab=content", openEntry("section-settings"));
    await press(page, tab("Timing"));
    await compare(page, "Timing", ["data-other-tab", "never written", 40]);
    await press(page, tab("Content"));
    await compare(page, "Content", ["data-other-tab", "never cleared", 40]);
  });

  journey("Q13 — a part's developer link hides Advanced only while that entry is open", async page => {
    await openPage(page, saved + "?tab=content", openEntry("section-settings"));
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.select("q_choice"));
    await page.locator(openEntry("part-choice") + " [data-developer-link]").waitFor({ state: "attached" });
    await compare(page, "part on Content", ["data-entry-developer", "never written", 39]);
    await page.evaluate(() => (globalThis as any).__studio.openSection("Content"));
    await compare(page, "Section again", ["data-entry-developer", "never cleared", 39]);
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.select("q_choice"));
    await compare(page, "return to the clone", ["data-entry-developer", "never written", 39]);
  });

  if (width <= 760) journey("Different here releases the column when no funnel uses the part's section", async page => {
    const section = await kit.send("POST", "/sections", {
      section_name: "Unused", activity: "quote_funnel", vertical: "life", headline_text: "Unused",
      status: "active", continue_mode: "button", content_json: { components: kit.stored(saved.split("/")[1]!) },
    });
    await openPage(page, "sections/" + section.public_id + "/edit?tab=content", openEntry("section-settings"));
    expect(await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.funnelContext())).toBeNull();
    // Capture the open column synchronously, before the plan can report no funnel.
    expect(await page.evaluate(here => {
      const win = globalThis as any;
      win.__LG_INSPECTOR__.studio.select("q_choice");
      const column = win.document.querySelector("[data-here-open] .studio-cell-inspector");
      return { hidden: win.document.querySelector(here).hidden, overflow: column && win.getComputedStyle(column).overflowX };
    }, here)).toEqual({ hidden: false, overflow: "clip" });
    await page.locator(here + " [data-here-role]:enabled").waitFor({ state: "attached" });
    expect(await page.locator(here + "[hidden]").count()).toBe(1);
    await compare(page, "no funnel hides Different here", ["data-here-open", "never cleared", 22]);
    expect(await page.locator(".studio-cell-inspector").evaluate(el => (globalThis as any).getComputedStyle(el).overflowX)).not.toBe("clip");
  });

  journey("Section, Different here, nested Back, deletion and undo", async page => {
    await openPage(page, saved + "?tab=content&funnel=" + funnel, openEntry("section-settings"),
      ["data-lg-editor", "never written", 109], ["data-here-open", "never cleared", 21],
      ["data-no-entry", "never cleared", 463]);
    const select = () => page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.select("q_choice"));
    await select();
    await compare(page, "choice", ["data-here-open", "never written", 22]);
    await press(page, tab("Style"));
    const role = page.locator(here + " select[data-here-role]:enabled");
    await role.waitFor({ state: "attached" });
    await compare(page, "Style");
    await role.evaluate((el: any) => {
      el.selectedIndex = el.selectedIndex === 0 ? 1 : 0;
      el.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true }));
    });
    await role.waitFor({ state: "attached" });
    await compare(page, "another role");
    await page.route("**/looks/plan", r => r.fulfill({ status: 503, json: {} }));
    await role.dispatchEvent("change");
    await page.locator(here).getByText("Look unavailable").waitFor({ state: "attached" });
    await compare(page, "failed look");
    await page.unroute("**/looks/plan");
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.select(null));
    await compare(page, "leave failed look");
    await select();
    await role.waitFor({ state: "attached" });
    await page.locator(here + " label:not([hidden]) [data-here-role]:enabled").waitFor({ state: "attached" });
    await compare(page, "retried look");
    await press(page, tab("Content"));
    await compare(page, "Content covering open module");
    await page.evaluate(() => {
      const api = (globalThis as any).__LG_INSPECTOR__;
      api.openView("part-answers-table", api.studio.selected(), { owner: "part", row: 0 });
    });
    await page.locator(openEntry("part-answers-table")).waitFor({ state: "attached" });
    await compare(page, "nested");
    await press(page, active + " [data-insp-back]");
    await page.locator(openEntry("part-choice")).waitFor({ state: "attached" });
    await compare(page, "Back");
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.remove("q_choice"));
    await compare(page, "delete");
    // select(null) in Studio opens a screen. Exercise the actual empty populate too.
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.populate(null, null));
    expect(await page.locator(active).count()).toBe(0);
    await compare(page, "nothing chosen", ["data-no-entry", "never written", 463]);
    expect(await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.undo())).toBe(true);
    await compare(page, "undo");
    await valueWindow(page);
  });

  // Supply the region hit targets independently of the fixture's optional branding.
  async function pickRegion(page: Page, region: string) {
    await page.evaluate(region => {
      const doc = (globalThis as any).document;
      const hit = doc.createElement("span");
      hit.dataset.frameRegion = region;
      doc.getElementById("lg-studio-canvas").appendChild(hit);
      hit.click();
      hit.remove();
    }, region);
    expect(await page.locator("[data-frame-panel]:not([hidden])").getAttribute("data-frame-element")).toBe(region === "logo" ? "header" : region);
    await compare(page, region, ["data-frame-open", "never written", 471]);
  }

  journey("Q12 — a frame hides entries until Screen settings opens", async page => {
    await openPage(page, saved + "?tab=content", openEntry("section-settings"));
    for (const region of ["header", "logo", "progress", "footer"]) {
      await pickRegion(page, region);
      if (region !== "footer") {
        await press(page, "[data-frame-screen]");
        await compare(page, "Screen settings from " + region, ["data-frame-open", "never cleared", 471]);
      }
    }
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.select("q_title"));
    await compare(page, "part closes footer", ["data-frame-open", "never cleared", 471]);
  });

  journey("linked offers with late replies and a covered frame", async page => {
    await openPage(page, saved + "?tab=content", openEntry("section-settings"));
    await press(page, '.studio-funnel [data-insp-screen="screen-settings"]');
    await page.locator(openEntry("screen-settings")).waitFor({ state: "attached" });
    await compare(page, "Screen settings", ["data-funnel-open", "never cleared", 159]);
    await page.evaluate(() => {
      const win = globalThis as any;
      win.replies = [];
      win.__LG_INSPECTOR__.offerViewIds = () => new Promise(resolve => win.replies.push(resolve));
    });
    const offer = '[data-offer-page-link="offer"]';
    await press(page, offer);
    expect(await page.locator(panel + ":not([hidden])").count()).toBe(1);
    await compare(page, "linked offer pending", ["data-funnel-open", "never written", 156]);
    await press(page, '[data-offer-page-link="productOffer"]');
    expect(await page.evaluate(() => (globalThis as any).replies.length)).toBe(2);
    await compare(page, "changed during read");
    await press(page, "[data-panel-close]");
    expect(await page.locator(panel + "[hidden]").count()).toBe(1);
    await compare(page, "closed before reply");
    await page.evaluate(() => (globalThis as any).replies.splice(0).forEach((reply: any) => reply({ offer: "old", productOffer: "late" })));
    expect(await page.locator(panel + " iframe").count()).toBe(0);
    await compare(page, "late replies");
    await pickRegion(page, "header");
    await press(page, offer);
    expect(await page.locator("[data-frame-panel]:not([hidden])").count()).toBe(1);
    await compare(page, "offer covers the open frame", ["data-frame-open", "never written", 471]);
    await page.locator("[data-panel-close]").dispatchEvent("keydown", { key: "Escape" });
    expect(await page.locator(panel + "[hidden]").count()).toBe(1);
    await compare(page, "Escape");
    await press(page, '[data-offer-page-link="productOffer"]');
    await compare(page, "reopened");
    await page.evaluate(id => (globalThis as any).replies.pop()({ productOffer: id }), product.split("/").pop()!);
    await page.locator(panel + " iframe").waitFor({ state: "attached" });
    await compare(page, "linked page mounted");
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.select("q_title"));
    await compare(page, "part closes panel");
  });

  journey("Q7 — live notice hides Usage & locks through refresh failure, Cancel and Edit a copy", async page => {
    const usage = await kit.send("GET", "/" + saved.replace("/edit", "/usage"));
    expect(usage.live_funnels).toBeGreaterThan(0);
    let mode = "zero";
    await page.route("**/usage", r => mode === "failed" ? r.fulfill({ status: 503, json: {} })
      : r.fulfill({ json: mode === "zero" ? { ...usage, live_funnels: 0 } : usage }));
    const refresh = (next: string) => {
      mode = next;
      return page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.readUsage(true).then(() => true, () => false));
    };
    await openPage(page, saved + "?tab=content", openEntry("section-settings"));
    expect(await refresh("zero")).toBe(true);
    await compare(page, "zero", ["data-live-notice", "never cleared", 155]);
    expect(await refresh("live")).toBe(true);
    await compare(page, "live", ["data-live-notice", "never written", 155]);
    expect(await refresh("failed")).toBe(false);
    expect(await page.locator(notice + ":not([hidden])").count()).toBe(1);
    await compare(page, "failed refresh keeps the notice");
    expect(await refresh("live")).toBe(true);
    await compare(page, "usage recovered");
    await page.locator("#lg-section-headline").evaluate((field: any) => {
      field.value = "A shared change";
      for (const type of ["input", "change"]) field.dispatchEvent(new (globalThis as any).Event(type, { bubbles: true }));
    });
    await compare(page, "unsaved edit");
    const dialog = "dialog.studio-confirm[open]";
    await page.locator("#lg-section-save").click();
    await page.locator(dialog + " [data-insp-save-all]").waitFor();
    await compare(page, "Save for all with a clone");
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.select("q_choice"));
    expect(await page.locator(notice).count()).toBe(2);
    await compare(page, "original reinserted beside clone");
    expect(await refresh("zero")).toBe(true);
    expect(await page.locator(notice + ":not([hidden])").count()).toBe(1);
    await compare(page, "only the clone unhidden");
    await press(page, dialog + " [data-insp-save-cancel]");
    await page.locator(dialog).waitFor({ state: "detached" });
    expect(await page.locator(notice).count()).toBe(1);
    await compare(page, "Cancel restores hidden original", ["data-live-notice", "never cleared", 155]);
    expect(await refresh("live")).toBe(true);
    await compare(page, "live again");
    await page.locator("#lg-section-save").click();
    await page.locator(dialog + " [data-insp-edit-copy]").waitFor();
    await compare(page, "Save for all again");
    await page.locator(dialog + " [data-insp-edit-copy]").click();
    const chooser = page.locator(dialog + " select[data-personal-list]:not([hidden])");
    await chooser.waitFor({ state: "visible" });
    await chooser.click();
    await page.keyboard.press("Enter");
    expect(await chooser.inputValue()).toBe(variant);
    await compare(page, "Edit a copy");

    // Hold the page on the copied section by refusing the follow-up save. No
    // successful usage reply can mask a missed clear at the identity change.
    mode = "failed";
    const copy = "lgs_" + "0".repeat(26);
    await page.route("**/duplicate", r => r.fulfill({ json: {
      public_id: copy, swapped: { variant_public_id: r.request().postDataJSON().for_variant },
    } }));
    await page.route("**/sections/" + copy + "**", r => r.fulfill({ status: 503, json: {} }));
    await page.locator(dialog).getByRole("button", { name: "Copy", exact: true }).click();
    await page.waitForFunction(id => (globalThis as any).__LG_INSPECTOR__.studio.state().public_id === id, copy);
    await compare(page, "copy replaces live original", ["data-live-notice", "never cleared", 155]);
  });

  journey("older engine refusal hides Existing funnels while choosing a copy with no live funnel", async page => {
    const data = await kit.quote("Offline " + width, [{ headline: "Offline", parts: [
      { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
      { type: "ContinueButton", question_id: "q_next", props: { label: "Continue" } },
    ] }]);
    const section = data.sections[0]!;
    // One eligible destination would copy immediately, bypassing the choice.
    const destinations: string[] = [];
    for (const funnel_name of ["North", "South"]) {
      const target = await kit.send("POST", "/quotes/" + data.id + "/funnels", { funnel_name });
      destinations.push(target.variants[0].public_id);
      await kit.send("PUT", "/variants/" + target.variants[0].public_id, { pages: [{ slots: [{ kind: "fixed", section_id: section }] }] });
    }
    await markOlderEngine(kit.database as Parameters<typeof markOlderEngine>[0], data.funnel);
    await openPage(page, "sections/" + section + "/edit?tab=content&funnel=" + data.funnel, openEntry("section-settings"));
    const usage = await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.readUsage());
    expect(usage.live_funnels).toBe(0);
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.select("q_title"));
    // The older engine leaves the original size field in Style. An exact size forces the refusal.
    await page.locator(here + " [data-here-role]:enabled").waitFor({ state: "attached" });
    await press(page, tab("Style"));
    const size = headlineStyle(page).locator('[data-insp-control="part-headline/style/exact-size"] input[data-insp-input]');
    await revealSetting(size);
    await size.fill("31");
    await size.blur();
    await page.locator("#lg-section-save").click();
    const copy = page.locator("#lg-section-error [data-engine-way]", { hasText: "Edit a copy" });
    await copy.waitFor();
    expect(await page.locator(notice + "[hidden]").count()).toBe(1);
    await compare(page, "refused before picking a copy", ["data-live-notice", "never cleared", 155]);
    await copy.click();
    const chooser = page.getByRole("dialog", { name: "Edit a copy" }).locator("select[data-personal-list]");
    await chooser.waitFor();
    expect(await page.locator(notice + ":not([hidden])").count()).toBe(1);
    const choices = await chooser.locator("option").evaluateAll(options => options.map((o: any) => o.value));
    expect(choices.sort()).toEqual(destinations.sort());
    await compare(page, "funnel choice replaces Existing funnels", ["data-live-notice", "never written", 155]);
  });

  journey("unsaved section, unlinked screen, failed boot and ordinary product picker", async page => {
    await openPage(page, "developer?section=" + saved.split("/")[1], active);
    expect(await page.locator("[data-insp-developer]").count()).toBe(0);
    await openPage(page, "sections/new?tab=content", openEntry("section-settings"));
    expect(await page.locator("[data-insp-developer]").count()).toBe(0);
    await press(page, '.studio-funnel [data-insp-screen="screen-settings"]');
    await compare(page, "unsaved screen");
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.funnelContext());
    await page.locator(openEntry("screen-settings") + " [data-insp-funnel-note]").waitFor({ state: "attached" });
    await compare(page, "no funnel after read");
    await page.route("**/inspector-widgets.*.js", r => r.fulfill({ status: 404, body: "" }));
    await openPage(page, saved, "[data-insp-load-failed]");
    expect(await page.locator(active).count()).toBe(0);
    await page.unroute("**/inspector-widgets.*.js");
    await openPage(page, product, picker, ["data-area", "never written", 62]);
  });

  journey("board, quote tabs, own values and picker", async page => {
    await page.route("**/leadgen/themes", r => r.fulfill({ json: { items: [{ id: "next", name: "Next theme" }] } }));
    await page.route("**/funnels/*/theme", r => r.fulfill({ json: {
      theme: { theme_id: "prior" }, own: { roles: { accent: "#205060" } }, own_words: ["Accent"],
    } }));
    await openPage(page, quote, "[data-funnel-kebab]");
    await page.locator("[data-funnel-col]", { hasText: "Second way" }).first().locator("[data-funnel-kebab]").click();
    await compare(page, "board menu");
    const remove = page.locator('[data-board-menu="funnel"] [data-menu-action="delete"]');
    const question = page.locator("body > dialog.studio-confirm[open]");
    await remove.click();
    await question.waitFor();
    await compare(page, "confirm deletion");
    await question.getByRole("button", { name: "Cancel", exact: true }).click();
    await question.waitFor({ state: "detached" });
    await compare(page, "cancel deletion");
    // T453 uses the board guard only for a refusal. The default funnel cannot be deleted.
    await page.locator("[data-funnel-col].is-default [data-funnel-kebab]").click();
    await remove.click();
    await question.getByRole("button", { name: "Delete", exact: true }).click();
    const guard = page.locator("[data-board-guard]");
    await guard.getByText("Make another funnel the default first.", { exact: true }).waitFor();
    await compare(page, "board guard");
    await guard.locator("[data-board-guard-close]").click();
    await guard.waitFor({ state: "hidden" });
    await compare(page, "close guard");
    for (const place of ["templates", "dyn-variables", "builder", "themes"] as const) {
      for (const button of pressesTo(place)) {
        await press(page, button);
        await compare(page, button);
      }
    }
    await page.locator('#lg-theme-preset-select option[value="next"]').waitFor({ state: "attached" });
    await page.locator("#lg-theme-preset-select").evaluate((el: any) => {
      el.value = "next";
      el.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true }));
    });
    await compare(page, "choose theme");
    await press(page, "#lg-theme-preset-apply:enabled");
    await question.getByText("Keep this funnel's own values on the new theme?", { exact: true }).waitFor();
    expect(await question.locator(".studio-confirm-items").innerText()).toBe("Accent");
    await compare(page, "own values", ["data-lg-editor", "never written", 502]);
    await question.getByRole("button", { name: "Cancel", exact: true }).click();
    await question.waitFor({ state: "detached" });
    await compare(page, "cancel theme");
    // T367 removed data-lg-own-values from the editor dialog. Keep testing the
    // older dialog and its backdrop alongside the body-mounted guard and menu.
    await page.evaluate(() => {
      const body = (globalThis as any).document.body;
      body.insertAdjacentHTML("beforeend",
        '<dialog data-lg-own-values><p>Keep own values?</p><div class="lg-board-guard-foot">' +
        '<button class="btn-primary">Keep them</button></div></dialog>' +
        '<div hidden class="lg-tpl2-tpl-menu"><button>Rename</button></div>' +
        '<div hidden class="lg-board-guard"><div class="lg-board-guard-panel"><div class="lg-board-guard-body"></div>' +
        '<div class="lg-board-guard-foot"><button class="btn-primary">Continue</button></div></div></div>');
      body.querySelector("dialog[data-lg-own-values]").showModal();
    });
    await compare(page, "body-mounted dialog, guard and menu", ["data-lg-editor", "never written", 55]);
    await page.locator("dialog[data-lg-own-values]").evaluate((el: any) => el.remove());
    await valueWindow(page);
  });
});
