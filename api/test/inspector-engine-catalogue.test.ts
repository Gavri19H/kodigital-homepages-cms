import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generateCatalogue } from "../scripts/inspector/spec-gen";
import { CATALOGUE, CATALOGUE_SHA } from "../src/admin/leadgen/inspector/catalogue.generated";
import { ENTRY_OWNER } from "../src/admin/leadgen/inspector/spec/index";
import type { CatalogueControl, CatalogueEntry } from "../src/admin/leadgen/inspector/types";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { module as play } from "../src/admin/leadgen/studio/play";
import { parseHtml } from "./helpers/mini-dom";

const apiDir = fileURLToPath(new URL("../", import.meta.url));
const approvedDir = resolve(apiDir, "../../funnel-cms-plan/lanes/FINAL/catalogue/specs");
// A worktree can stage approved additions in its own copy before catalogue integration.
const stagedSpecs = process.env.LEADGEN_CATALOGUE_SPECS;
const specsDir = stagedSpecs ?? approvedDir;
const shipped = join(apiDir, "src/admin/leadgen/inspector/catalogue.generated.ts");

function readable(dir: string): boolean {
  try { accessSync(dir, constants.R_OK | constants.X_OK); return true; }
  catch { return false; }
}

function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [control, ...flatten(control.items ?? [])]);
}

function assertCatalogue(entries: readonly CatalogueEntry[]): void {
  expect(entries).toHaveLength(101);
  expect(new Set(entries.map(e => e.id))).toEqual(new Set(Object.keys(ENTRY_OWNER)));
  const nodes = entries.flatMap(entry => {
    const controls = flatten(entry.controls);
    expect(controls.filter(c => !entry.tabs.includes(c.tab)).map(c => c.id)).toEqual([]);
    return controls;
  });
  expect(new Set(nodes.map(c => c.id)).size).toBe(nodes.length);
  const notes = nodes.filter(c => c.t === "note");
  // R5-A4: owner-approved "Circle side" row + its note on Choice and Multi-select (2026-12-10): +2 notes, +2 new controls.
  // R7-K4 adds a relative date hint and the answer media group on Picture answers.
  // R7-K6 turns two layout notes into controls (Card colour on Group, On phones on Columns): -2 notes.
  // R7 V1 documents the additional signal icons.
  // R7 V3 explains when the separate final value becomes available.
  // #11 adds 11 notes on the traffic split (the click choice and moved-settings lines, the Share page, the rule form,
  // Card look) and drops the mixed-payout warning note from Settings. #11 review: the Rules tab is gone (its rules open
  // on the share page), so its "Rules for" note and the "No buckets yet" note go: -2.
  // S7 F4 (CR-S7-1): the Pixel tab note.
  expect(notes).toHaveLength(890);
  expect(notes.map(c => c.id)).toContain("part-date/content/leave-blank-for-no-default-zero-starts-on-today-s-date");
  expect(notes.every(c => c.id.split("/").at(-1)!.length <= 60)).toBe(true);
  const groups = nodes.filter(c => c.t === "group");
  expect(groups).toHaveLength(249);
  expect(groups.map(c => c.id)).toContain("part-picture-answers/style/pictures-and-icons-on-the-answers");
  const controls = nodes.filter(c => c.t !== "group" && c.t !== "note");
  // W2-G: Ring loader "Ring" + Line chart "A dot travels along the line" / "Running value label": +3 new controls.
  // W2-J (C-8): Screen settings "Back button" (Theme / Hide on this screen): +1 new control (approved specs regenerated in R6-INT).
  // R7 K1 adds three text box, three answer toast, two progress and one button control.
  // R7 K2: seven exact sizes, Text speed and section vertical position.
  // R7 K3: six Button style settings and three Continue settings on the section.
  // R7-K4 adds 14 new controls and reuses the three existing media controls.
  // R7 K5 adds four header and two screen settings. Arrow only extends the Back look.
  // R7 K6: seven layout, card and picture controls.
  // R7-K7: four Cycle styles, four ranked-list bar toggles and the step names list.
  // R7-INT: the slices together add 66 controls (63 new-marked) to the approved catalogue.
  // R7 X2 adds two text settings, thirteen shared badge settings and one end marker colour.
  // R7-X3 adds Corner radius on three answer parts and Compare-at price on Add-on offer.
  // R7 Y2 adds desktop picture height, exact group gap and three add-on display controls.
  // R7 V1 adds 42 opt-in question, button and pop-up controls.
  // R7 V2 adds a Button pulse period, 20 rank colours and 24 other local overrides.
  // R7 V3 adds 15 chart and loader settings and 9 add-on settings.
  // R7 FB4 adds four optional sheet defaults to the theme.
  // WF 35 adds an optional live value above the Number field.
  // Independent photo tile dimensions.
  // Optional progress, live number, picture, introduction and auction settings.
  // Independent card, number and column controls, and exact Subheadline size.
  // #11 on the traffic split: +1 When a card is clicked, +14 Share page (13 settings + Save), +3 rule form (Companies,
  // From offer, If none of them is there; "Wins over other rules" renamed "Overrides other rules"); -16 moved Settings
  // fields, -2 rule fields (Share of visitors, Card match), -5 Card look (Cards made and its four boxes), -1 New split
  // Type. Net -6; 19 marked new (the renamed toggle included). #11 review: the Rules tab's "Rules for" picker goes (the
  // share page's trail says which share is open): -1.
  // S7 F4 (CR-S7-1): Pixel tab Platform, Name, Script address, Pixel ID: +4.
  // B5 fields: +8, each one a saved value that draws on the visitor page and had no setting (S0, REQUESTS.csv lines 1545, 1580 and 2794).
  const b5 = ["part-choice/content/question-label", "part-picture-answers/content/question-label", "part-multi-select/content/question-label",
    "part-yes-no/content/question-label", "part-tick-box/content/question-label", "part-bars-chart/content/changing-messages-under-it-up-to-8",
    "part-bars-chart/animation/all-bars-take", "part-bars-chart/action/pause-while-any-pop-up-is-open"];
  expect(controls.map(c => c.id).filter(id => b5.includes(id)).sort()).toEqual([...b5].sort());
  expect(controls).toHaveLength(3661); // the eight above; +3 Loading steps (card 025); +1 the Icon list's space between icon and words, +1 the progress row's width on desktop (S0, 24 Dec); CR-S8-10 (CONTRACT §8 F8): +5 "when-picked-set"; +1 CRB-006, Choice's answer type (S0, REQUESTS.csv line 2190)
  const added = controls.filter(c => c.isNew);
  expect(added).toHaveLength(713); // CR-S8-10 (CONTRACT §8 F8)
  expect(added.map(c => c.id)).toEqual(expect.arrayContaining([
    ...["choice", "picture-answers", "multi-select", "yes-no", "car"].flatMap(part =>
      ["exact-card-width", "exact-card-height", "card-colour"].map(row => "part-" + part + "/style/" + row)),
    "part-picture/style/column-side-space", "part-beforeafter/style/column-side-space",
    "part-picture/style/column-width", "part-beforeafter/style/column-width", "part-subheadline/style/exact-size",
    "part-slider/style/number-size", "part-slider/style/number-colour",
    "part-number/style/number-size", "part-number/style/number-colour", "part-amount/style/number-size", "part-amount/style/number-colour",
    "theme-progress/look/width-on-desktop", "theme-progress/look/sticky-row-minimum-height", "theme-progress/look/space-above-sticky-row",
    "theme-progress/look/sticky-row-vertical-padding", "part-number/style/live-value-size",
    "part-number/style/live-value-colour", "part-number/style/space-above-live-value", "part-number/style/space-below-live-value",
    "part-picture/style/allow-picture-past-padding", "fn-board/funnel-settings/show-lander-as-a-pop-up-on-dynamic-pages",
    "scr-traffic-split/settings/use-card-timing-and-slot-filling-on-dynamic-pages",
    "part-picture-answers/style/exact-tile-width", "part-picture-answers/style/exact-tile-height",
    "part-number/style/show-live-value-above-the-number-field",
    "theme-popups/pop-up-frame/sheet-font", "theme-popups/pop-up-frame/backdrop-fade",
    "theme-popups/pop-up-frame/sheet-slides-up", "theme-popups/pop-up-frame/sheet-slides-down",
    "part-button/style/disabled-fill", "part-number/style/switch-order", "screen-settings/look/sheet-font",
    "part-button/animation/pulse-period", "part-reviews/style/more-style/star-colour",
    "part-ring-loader/style/exact-number-size", "part-line-chart/content/fixed-bottom-labels",
    "part-bars-chart/style/gradient-inside-each-bar", "part-loading-steps/style/bar-end-colour",
    "part-addon-offer/action/value-multiplier-if-bought", "part-addon-offer/action/finalize-here-from-raw-plan-value",
    "part-choice/style/corner-radius", "part-picture-answers/style/corner-radius",
    "part-multi-select/style/corner-radius", "part-addon-offer/content/compare-at-price",
    "part-picture/style/height-on-desktop", "part-group/style/exact-gap",
    "part-addon-offer/style/badge-colour", "part-addon-offer/style/badge-text-colour", "part-addon-offer/style/whole-amounts",
  ]));
  expect(controls.filter(c => c.label === "")).toHaveLength(58);
}

describe("shipped inspector catalogue", () => {
  it("contains every registered entry and all its controls in their declared tabs", () => {
    assertCatalogue(CATALOGUE);
  });

  // Rewrite 8 (P07 M3): the panel a person sees, from the prototype (proto-1280-insp.png and proto-375-insp.png):
  // "Every part: Content · Style · Animation · Show when", with no Part id and no raw data (they stand on the developer page).
  // The developer page draws the same panel, so a row may also leave the Studio through the Studio's own style: such rows are taken out here first.
  const parts = CATALOGUE.filter(e => e.kind === "part").map(e => e.id);
  const hidden = [...play.css!.matchAll(/html:not\(\[data-developer\]\) :is\(([\s\S]*?)\)\{display:none!important\}/g)]
    .flatMap(m => m[1]!.split(",")).flatMap(s => /^\s*\[data-insp-control\$="([^"]+)"\]\s*$/.exec(s)?.[1] ?? []);
  it("has parts to draw", () => { expect(parts.length).toBeGreaterThan(0); });
  it.each(parts)("draws %s with the prototype's four tabs, no Part id and no raw data", id => {
    const panel = parseHtml(renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [id] }))
      .querySelector(`[data-insp-entry="${id}"]`)!;
    for (const row of panel.querySelectorAll("[data-insp-control]")) {
      if (hidden.some(end => row.getAttribute("data-insp-control")!.endsWith(end))) row.parentNode!.removeChild(row);
    }
    expect(panel.querySelectorAll("[data-insp-tab-btn]").map(b => b.textContent.trim())).toEqual(["Content", "Style", "Animation", "Show when"]);
    expect(panel.querySelectorAll("[data-insp-control]").map(c => c.getAttribute("data-insp-control")!)
      .filter(c => /\/(part-id|raw-part-data)$/.test(c))).toEqual([]);
    // No words on the panel: the page's styles and scripts (the first panel carries them), and the start buttons of Checkout's
    // "Warnings on this part", which its own script replaces by the warnings before a person sees them (widgets/advanced.ts, warningsView).
    for (const gone of panel.querySelectorAll("style,script,[data-insp-covers]")) {
      const covers = gone.getAttribute("data-insp-covers");
      if (covers === null || covers.endsWith("/warnings-on-this-part")) gone.parentNode!.removeChild(gone);
    }
    expect(panel.textContent).not.toMatch(/\bPart id\b|\braw (part )?data\b/i);
  });

  it("preserves the Button's picture choices and per-option new flag", () => {
    const button = CATALOGUE.find(e => e.id === "part-button")!;
    const controls = new Map(flatten(button.controls).map(c => [c.id, c]));
    // catalogue drawings ship (W0 review M5)
    expect(controls.get("part-button/style/look")?.options).toEqual([
      { label: "Filled", isNew: false, m: "m-bf" },
      { label: "Outline", isNew: false, m: "m-bo" },
      { label: "Soft", isNew: false, m: "m-bs" },
      { label: "Text link", isNew: false, m: "m-bl" },
    ]);
    expect(controls.get("part-button/action/can-be-tapped")?.options).toContainEqual({
      label: "When the answers on this screen are valid", isNew: true,
    });
  });

  it("numbers repeat ids in order and uses parent-list positions for unlabelled controls", () => {
    const colours = CATALOGUE.find(e => e.id === "theme-colours")!;
    expect(colours.controls.filter(c => c.label === "Brand and buttons").map(c => c.id)).toEqual([
      "theme-colours/main/brand-and-buttons", "theme-colours/main/brand-and-buttons-2",
    ]);
    function checkPositions(list: readonly CatalogueControl[]): void {
      list.forEach((c, index) => {
        if (c.label === "") expect(c.id.split("/").at(-1)).toBe(`${c.t}-${index + 1}`);
        if (c.items) checkPositions(c.items);
      });
    }
    for (const entry of CATALOGUE) {
      for (const tab of entry.tabs) checkPositions(entry.controls.filter(c => c.tab === tab));
    }
  });
});

function withCopy(run: (copy: string, out: string) => void): void {
  const temp = mkdtempSync(join(tmpdir(), "inspector-catalogue-"));
  try {
    const copy = join(temp, "specs");
    cpSync(specsDir, copy, { recursive: true });
    run(copy, join(temp, "catalogue.generated.ts"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function cli(copy: string, out: string, ...flags: string[]): void {
  execFileSync(process.execPath, ["--import", "tsx", "scripts/inspector/spec-gen.ts", copy, "--out", out, ...flags],
    { cwd: apiDir, encoding: "utf8", stdio: "pipe" });
}

function changeLabel(file: string, before: string, after: string): void {
  const source = readFileSync(file, "utf8");
  const updated = source.replace(`label:'${before}'`, `label:'${after}'`);
  expect(updated).not.toBe(source);
  writeFileSync(file, updated);
}

// Extend the staged expectation in place. The order, metadata and options of every
// pre-existing row must still match exactly, including the nested settings.
function withContentAdditions(control: CatalogueControl): CatalogueControl {
  const { id } = control;
  if (id === "part-line-chart/content/fixed-bottom-labels" && control.placeholder === "One per point, one per line. Leave blank for the automatic labels.") {
    return { ...control, placeholder: "One per point, separated by commas or new lines. Leave blank for automatic labels." };
  }
  if (id === "part-text/style/alignment" && !control.options?.some(o => o.label === "Inherit")) {
    expect(control.drawn).toBe("Left");
    return { ...control, drawn: "Inherit", options: [{ label: "Inherit", isNew: false }, ...control.options!] };
  }
  // S2 F6 (CR-S2-40): the theme pop-up frame offers the side drawer shape after "Full screen".
  if (id === "theme-popups/pop-up-frame/shape" && control.options && !control.options.some(o => o.label === "Side drawer")) {
    const options = [...control.options];
    options.splice(3, 0, { label: "Side drawer", isNew: false, html: '<span style="width:40%;height:24px;margin-left:auto;border-radius:4px 0 0 4px;background:#8A93A3"></span>' });
    return { ...control, options };
  }
  const choice = id.endsWith("/animation/how-it-appears") &&
    !/^part-(answer-toast|popup|exit-offer|create-account)\//.test(id) && control.options?.some(o => o.label === "Fade up")
    ? [3, "Fade down"] as const
    : ["part-text/style/weight", "part-trust/style/weight"].includes(id) ? [1, "Light"] as const
    : /^part-(choice|picture-answers|multi-select|car)\/style\/gap-between-answers$/.test(id) ? [0, "None"] as const
    : id === "part-card/style/inner-space" ? [0, "None"] as const
    : id === "part-slides/style/move-between-slides-with" ? [1, "Progress dashes"] as const
    : id === "scr-connections/web-address/add-a-connection" ? [7, "Pixel"] as const : undefined;
  if (choice && control.options && !control.options.some(o => o.label === choice[1])) {
    const options = [...control.options];
    options.splice(choice[0], 0, { label: choice[1], isNew: choice[1] === "Progress dashes" });
    return { ...control, options };
  }
  if (!control.items) return control;
  const items = [...control.items];
  function row(label: string, ...choices: string[]): CatalogueControl {
    return { id: id + "/" + label.toLowerCase().replaceAll(" ", "-"), label, groupPath: [control.label],
      tab: control.tab, isNew: true, ...(choices.length
        ? { t: "chips" as const, drawn: choices[0], options: choices.map(label => ({ label, isNew: false })) }
        : { t: "color" as const, drawn: "Automatic", swatch: "#FFFFFF" }) };
  }
  if (/^part-(card|group|columns|grid)\/content\/settings-for-the-chosen-way$/.test(id) &&
      !items.some(item => item.label === "Rank 1 colour")) {
    items.splice(5, 0, ...[1, 2, 3, 4, 5].map(i => row("Rank " + i + " colour")));
  }
  if (id === "part-reviews/style/more-style" && !items.some(item => item.label === "Star colour")) {
    items.splice(2, 0, row("Star colour"), row("Star position", "Separate row", "Beside name"), row("Star style", "Boxed", "Unboxed"));
  }
  return { ...control, items };
}

// S7 F4 (CR-S7-1): the one Pixel connection adds a tab before "Web address" and its platforms to the search words.
function withEntryAdditions(entry: CatalogueEntry): CatalogueEntry {
  // P07 M3: the approved outline names this part "Slides" (catalogue patch of 20-content.js); once approved, the name is already there.
  if (entry.id === "part-slides" && entry.name !== "Slides") {
    expect(entry.name).toBe("Slides (carousel)");
    return { ...entry, name: "Slides" };
  }
  if (entry.id !== "scr-connections" || entry.tabs.includes("Pixel")) return entry;
  const tabs = [...entry.tabs];
  tabs.splice(tabs.indexOf("Web address"), 0, "Pixel");
  const find = entry.find.replace("facebook pixel ", "facebook pixel tiktok snapchat pinterest bing reddit quora ");
  expect(find).not.toBe(entry.find);
  return { ...entry, tabs, find };
}

describe.skipIf(stagedSpecs === undefined && !readable(specsDir))("approved catalogue sources", () => {
  it("reproduces the shipped bytes and hashes all nine chapters in load order", () => {
    const { entries, sha, text } = generateCatalogue(specsDir);
    assertCatalogue(entries);
    if (specsDir !== approvedDir && readable(approvedDir)) {
      // The pending additions must preserve every approved row in its original order.
      const approved = generateCatalogue(approvedDir).entries.map(withEntryAdditions).map(entry => ({ ...entry, controls: entry.controls.map(withContentAdditions) }));
      const ids = new Set(approved.flatMap(entry => entry.controls.map(control => control.id)));
      expect(entries.map(entry => ({ ...entry, controls: entry.controls.filter(control => ids.has(control.id)) }))).toEqual(approved);
    }
    const chapters = readdirSync(specsDir).filter(f => f.endsWith(".js")).sort();
    expect(chapters).toHaveLength(9);
    const hash = createHash("sha256");
    for (const file of chapters) hash.update(readFileSync(join(specsDir, file)));
    expect(sha).toBe(hash.digest("hex"));
    expect(sha).toBe(CATALOGUE_SHA);
    expect(Buffer.from(text).equals(readFileSync(shipped))).toBe(true);
  });

  it("checks equal bytes and reports the first stale entry after one copied label changes", () => {
    withCopy((copy, out) => {
      cli(copy, out);
      const original = readFileSync(out);
      expect(original.equals(readFileSync(shipped))).toBe(true);
      cli(copy, out, "--check");
      changeLabel(join(copy, "00-sample.js"), "Label", "LABEL");
      const line = original.toString("utf8").split("\n").findIndex(s => s.includes('"id":"part-button"')) + 1;
      expect(() => cli(copy, out, "--check")).toThrow(expect.objectContaining({
        status: 1, stderr: expect.stringMatching(new RegExp(`stale at line ${line}\\n[\\s\\S]*"label":"LABEL"`)),
      }));
      expect(readFileSync(out).equals(original)).toBe(true);
    });
  });

  it("exits 1 and names an id that still collides after numbering", () => {
    withCopy((copy, out) => {
      changeLabel(join(copy, "40-theme.js"), "Success", "Brand and buttons 2");
      expect(() => cli(copy, out)).toThrow(expect.objectContaining({
        status: 1, stderr: expect.stringContaining('Duplicate catalogue id "theme-colours/main/brand-and-buttons-2"'),
      }));
    });
  });
});
