// Contracts for the full caller inventory, including branches that never run on a draft.
import { describe, it } from "vitest";
import { report, source } from "./helpers/dyn-t453-check";
import { CHANGED_ELSEWHERE } from "../src/admin/leadgen/save-fetch";

const widgets = "inspector/widgets/r6/";
const studio = "ui-section-studio";
const rules = "ui-rules-builder";
type Site = [string, RegExp?];
const questions: [string, Site[]][] = [
  ["T453.1-1 S0:ASK-AUCTIONS", [["ui-auctions"], ["dynamic/l8/ui-auction"], ["inspector/native-host", /Auction/i], [widgets + "fm-traffic-split"]]],
  ["T453.1-5 S0:ASK-FUNNEL", [["quotes-tabs/funnel", /Switch all visitors|Make this funnel a draft/], ["looks-move/compare-view"], ["dynamic/l11/connectors-ui", /Move Facebook/]]],
  ["T453.1-7 S0:ASK-LISTS", [["ui-quotes"], ["sections-list-shared"]]],
  ["T453.1-8 S0:ASK-LOOKS", ["m01", "p09", "p11", "p13", "p14"].map(x => [widgets + x, /look/i])],
  ["T453.1-9 S0:ASK-OFFERS", [["ui-offers"], ["ui-payload-builder"], ["dynamic/l8/ui-offer-script"], [rules, /Delete this rule/]]],
  ["T453.1-10 S0:ASK-PARTS", [[widgets + "p04"], [widgets + "p06"], [widgets + "p16-bindings"], ["inspector/spec/parts-offers"], ["dynamic/l3/container"], ["studio/add-part"]]],
  ["T453.1-11 S0:ASK-RAW-DATA", ["inspector/widgets/advanced", studio, ...["p09","p11","p13","p14"].map(x => widgets + x)].map(x => [x, /raw (data|component)|JSON/i])],
];

describe("piece 1", () => {
  for (const [name, sites] of questions) it(name + " — all callers", () => {
    const issues: string[] = [];
    for (const [file, target] of sites) {
      source(file).split("\n").forEach((line, index) => {
        if (/^\s*\/\//.test(line) || !/\bwindow\.confirm\s*\(/.test(line) || (target && !target.test(line))) return;
        issues.push(file + ":" + (index + 1) + " " + line.trim().slice(0, 95) + " opens a browser window, expected confirmStep");
      });
    }
    if (name.includes("ASK-PARTS") && /dialog\.showModal\(\)/.test(source("studio/add-part")))
      issues.push("Add card opens its own dialog, expected confirmStep");
    if (name.includes("ASK-LOOKS") && /cancel:\s*'Keep it'|Somebody changed it since it was made/.test(source("studio/new-popup")))
      issues.push("+ Pop-up still says Keep it or has a paragraph, expected Cancel and a single short consequence");
    report(name, issues);
  });

  it("T453.1-6 S0:ASK-OLDER-TESTS", () => {
    const failures: string[] = [];
    for (const id of ["dyn-look-b5-delete-asks", "dyn-look-b6-ab-tab", "dyn-look-p05-box", "dyn-look-p05-elsewhere",
      "fbc-2-10-screen-actions", "fbc-10-publish-confirm-status", "full-u1-button-funnel-look", "inspector-engine-ext-funnel-look"]) {
      const test = source("../../../test/" + id + ".test");
      const cms = /studio-confirm|confirmStep|lookQuestion|dyn-t229-question|dialog\[open\]|getByRole\(["']dialog|answerQuestion/.test(test);
      if (!cms && /\.on\(["']dialog|confirm\.mockReturnValueOnce|data-board-guard/.test(test))
        failures.push(id + " answers the old window, expected a CMS question driver");
    }
    report("Answer Delete, Draft or Use", failures);
  });

  it("T453.1-13 S0:WINDOW-SHADE-ONE-COLOUR — shared source", () => {
    const issues: string[] = [];
    let copies = 0;
    for (const file of ["studio/messages", "builder-design", "quotes-tabs/shared", studio]) {
      for (const row of source(file).split("\n")) {
        if (!/backdrop|\.lg-board-guard\s*\{/.test(row)) continue;
        const color = row.replace(/\s/g, "").match(/background(?:-color)?:rgba\(([^)]+)\)/)?.[1];
        if (!color) continue;
        if (!/^26,31,54,0?\.42$/.test(color)) issues.push(file + " has " + color + ", expected 26,31,54,.42");
        else copies++;
      }
    }
    if (copies > 1) issues.push(copies + " literal shades, expected one shared value");
    report("Open CMS overlays", issues);
  });

  it("T453.2-20 S0:ELSEWHERE-ONE-SENTENCE", () => {
    const issues: string[] = [];
    const line = "Changed in another window. Copy your change, reload, then save again.";
    if (CHANGED_ELSEWHERE !== line) issues.push("shared sentence reads " + CHANGED_ELSEWHERE + ", expected " + line);
    for (const path of ["dynamic/l11/connector-rows", "dynamic/l12/flow-tab", "dynamic/l8/offer-save", studio, "quotes-tabs/templates",
      "inspector/screen-host", "inspector/studio-records", widgets + "p09"]) {
      const body = source(path).split("\n").filter(s => !/^\s*\/\//.test(s)).join("\n");
      const old = body.match(/Changed in another window\.|Someone else changed this setting|These settings changed in another tab|This pop-up rule changed in another editor/);
      if (old || !/CHANGED_ELSEWHERE|changedElsewhere|SAVE_FETCH/.test(body))
        issues.push(path + " uses " + (old?.[0] ?? "no shared conflict sentence") + ", expected CHANGED_ELSEWHERE");
    }
    report("Save after another window", issues);
  });
});

// These templates are independent of width. Exercise all hard-to-reach branches,
// including warnings produced before any controls have been mounted.
describe("piece 4", () => {
  const places: [string, [string, RegExp][]][] = [
    ["T453.2-15 S0:NOTE-AUCTIONS", [["ui-auctions", /alert alert-warning[^>]*data-share-missing|lg-warn[^>]*data-mixed-payout-warn|note\.className = 'alert alert-warning'/],
      ["dynamic/l8/ui-auction", /l8-price-list-gaps[^>]*alert-warning/]]],
    ["T453.2-16 S0:NOTE-LOGIC-RULES", [[rules, /lg-qr-callout warn|lg-qr-warn-icon/],
      ["dynamic/l7/popups-tab-script", /append\(warnings, 'p'.*placed on a page/]]],
    ["T453.2-17 S0:NOTE-MAPS-FOLD", [[studio, /alert alert-warning[^>]*data-maps-zero-job-banner|Pick at least one job for Maps/]]],
    ["T453.2-18 S0:NOTE-OFFERS", [["ui-offers", /class="lg-(?:eligibility-banner|dup-banner)/],
      ["ui-payload-builder", /alert alert-warning[^>]*(?:data-pb-rename-impact|data-pb-main-warn|data-vm-unmapped-warning|data-lg-send-only-field-warning)|lg-client-mode-warning[^>]*alert-warning/]]],
    ["T453.2-21 S0:NOTE-SAVE-PROBLEMS", [["ui-sections", /alert alert-warning[^>]*data-studio-save-problems|lg-section-usage-warning[^>]*alert-warning/],
      [studio, /box\.className\s*=\s*['"]alert alert-warning/]]],
  ];
  for (const [key, rows] of places) it(key + " — T230 places", () => {
    const problems: string[] = [];
    for (const [file, old] of rows) {
      const code = source(file);
      code.split("\n").forEach((s, i) => {
        if (!/^\s*\/\//.test(s) && old.test(s)) problems.push(file + ":" + (i + 1) + " draws " + s.trim().slice(0,110) + ", expected shared note");
      });
      if (!/panelNote|studio-note|messages\.note|render\w*Note/i.test(code)) problems.push(file + " has no T230 note renderer");
    }
    report(key, problems);
  });

  it("T453.1-14 S0:REMOVE-SHARED-KEY-SILENT — Keys and test", () => {
    const html = source("dynamic/l8/ui-offer-keys"), script = source("dynamic/l8/ui-offer-script");
    const unconditional = /\$\{ui.button\("Save key", "save-key"\)\}\$\{ui.button\("Remove key", "remove-key"\)\}/.test(html);
    const explained = /(?:shared key|key is shared)[^\n]{0,55}(?:managed|saved|stored|set |change |remove |belongs)/i;
    const guarded = /remove-key[^\n]{0,90}(hidden|remove\(|disabled)/;
    report("Choose a shared key", unconditional && !explained.test(html + script) && !guarded.test(script + source(widgets + "p17"))
      ? ["Remove key is offered unconditionally, expected no removal or a line locating the shared key"] : []);
  });
});
