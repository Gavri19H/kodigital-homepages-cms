// Contracts for the full caller inventory, including branches that never run on a draft.
// The old pages (?inspector=1) stay letter for letter as in release 1 (84deeef36), so a file may still hold release 1's window
// or note in its old branch. What counts is what the two pages print: see oldPageOnly and printed.
import { afterAll, beforeAll, describe, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { report, source } from "./helpers/dyn-t453-check";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { CHANGED_ELSEWHERE } from "../src/admin/leadgen/save-fetch";

type Group = "auctions" | "offers" | "funnels";
const drawn: Record<"old" | "builder", Record<Group, string>> = { old: { auctions: "", offers: "", funnels: "" }, builder: { auctions: "", offers: "", funnels: "" } };
let db: SqliteDb;

beforeAll(async () => {
  ensureDynamicRegistered();
  db = createDb();
  const send = async (method: string, path: string, body: unknown) => {
    const { status, json } = await call(db, method, "/api/admin/leadgen" + path, body);
    if (status >= 300) throw new Error(method + " " + path + " " + status + " " + JSON.stringify(json).slice(0, 200));
    return json as Record<string, any>;
  };
  const draw = async (group: Group, path: string) => {
    const url = "/admin/leadgen" + path;
    drawn.builder[group] += plain(await page(db, url)) + "\n";
    drawn.old[group] += plain(await page(db, url + (url.includes("?") ? "&" : "?") + "inspector=1")) + "\n";
  };
  const offer = (offer_name: string, offer_type: string) => send("POST", "/offers", {
    offer_name, activity: "Leisure", provider: "Acme", vertical: "Boat", verticals: ["Boat"], offer_type, status: "active", bid_source: "static",
    static_bid: 2, auction_mode: "static", conversion_tracking_method: "s2s_postback", calls_provider_api: false, cap_enabled: false, placements: ["p1"],
  });
  const oak = await offer("Oak", "cpc"), elm = await offer("Elm", "cpl");
  const quote = await send("POST", "/quotes", { quote_name: "Main", funnel_name: "Main", activity: "Leisure", verticals: ["Boat"], status: "draft" });
  const auction = "/auctions/" + (await send("POST", "/auctions", { auction_name: "Pair", auction_type: "static", quote_id: quote.id })).public_id;
  await send("PUT", auction + "/offers", { offers: [oak, elm].map((o, i) =>
    ({ offer_placement_id: i + 1, offer_id: o.id, enabled: true, static_order: i + 1, static_bid_override: 2.5 })) });
  const bucket = await send("POST", auction + "/buckets", { name: "Everyone", shares: [{ name: "All", share_pct: 100 }] });
  const club = await send("POST", "/dyn/l8/offers", { name: "Club", provider: "stripe", mode: "test", status: "active", price_lists: [],
    products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900, interval: { unit: "week", count: 4 },
      app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }],
    codes: { from_link: false, items: [] }, settings: { wallets: { apple_pay: false, google_pay: false, paypal: false },
      currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } } });
  const editor = auction.replace("auctions", "auction") + "/edit", lead = "/offers/" + oak.public_id + "/edit";
  for (const path of ["/auction", "/auction/new", editor, editor + "?share=lgas_none", editor + "?share=" + bucket.shares[0].public_id, "/dyn/l8" + auction])
    await draw("auctions", path);
  for (const path of ["/offers", "/offers/new", lead, "/dyn/l8/offers/new", "/dyn/l8/offers/" + club.id]) await draw("offers", path);
  await draw("funnels", "/quotes/" + quote.public_id + "/edit");
  db.prepare("UPDATE leadgen_offers SET calls_provider_api = 1 WHERE public_id = ?").run(oak.public_id!);
  await draw("offers", lead + "?duplicated_from=Elm&pending=1"); // a copy, blocked from the auction
  db.prepare("INSERT INTO leadgen_offer_payload_schemas (public_id, offer_id, version, schema_json, carrier_parse_json, source) VALUES ('lgp_ready', ?, 1, ?, ?, 'manual')")
    .run(oak.id, JSON.stringify({ version: 1, root: { type: "object", children: [{ path: "ip", name: "ip", type: "string", source: "macro", macro: "ip" }] } }),
      JSON.stringify({ carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid", click_url: "url" } }));
  db.prepare("UPDATE leadgen_offers SET active_payload_schema_id = (SELECT id FROM leadgen_offer_payload_schemas WHERE public_id = 'lgp_ready'), last_test_status = 'passed', "
    + "last_test_at = unixepoch(), last_test_source = 'test', endpoint_production = 'https://provider.example/quote' WHERE id = ?").run(oak.id);
  await draw("offers", lead); // ready for the auction
}, 120_000);
afterAll(() => db?.close());

/** Text without its escapes, so that a source line and what it prints read alike. */
const plain = (text: string) => text.replace(/\\+u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\/g, "");
const all = (who: "old" | "builder") => Object.values(drawn[who]).join("\n");

/** This source line's old text is printed by an old page and by no page of the builder. Never drawn at all is not enough. */
function oldPageOnly(line: string, old: RegExp): boolean {
  // `${flag ? "new" : "old"}` reads as the old page has it; a template's own marks end the printed text.
  const pieces = line.replace(/\$\{!?\w+ \? (?:"[^"]*"|'[^']*') : (?:"([^"]*)"|'([^']*)')\}/g, (_, a, b) => a ?? b).split(/`|\$\{/);
  const hits = pieces.filter(piece => old.test(piece)).map(piece => plain(piece.slice(piece.search(old))).trim());
  return hits.length > 0 && hits.every(text => all("old").includes(text) && !all("builder").includes(text));
}

/** What the group's pages print: nothing old on the builder's, each state really drawn, and release 1's words on the old one. */
function printed(group: Group, old: RegExp, states: (string | RegExp)[], release1: string[]): string[] {
  return [
    ...drawn.builder[group].split("\n").filter(line => !/^\s*\/\//.test(line) && old.test(line))
      .map(line => "the builder's " + group + " page prints " + line.slice(Math.max(0, line.search(old) - 20)).trim().slice(0, 110)),
    ...states.filter(state => typeof state === "string" ? !drawn.builder[group].includes(state) : !state.test(drawn.builder[group])).map(state => "the builder's " + group + " page was not drawn with " + state),
    ...release1.filter(text => !drawn.old[group].includes(plain(text))).map(text => "the old " + group + " page lost release 1's " + text),
  ];
}

// Release 1's own words (84deeef36), never taken from newer code.
const RELEASE_1_ASKS: Record<string, [Group, string[]]> = {
  "T453.1-5 S0:ASK-FUNNEL": ["funnels", ["!window.confirm('Switch all visitors from version ' + before.label + ' to version ' + after.label + '?')) return false;",
    "!window.confirm('Make this funnel a draft? It will turn off on ' + names.join(', ') + '.')) return;"]],
  "T453.1-1 S0:ASK-AUCTIONS": ["auctions", ["if (!window.confirm('Archive this Auction?')) { return; }", "if (!window.confirm('Reactivate this Auction?')) { return; }",
    "!window.confirm('Offer ' + editingMissing.join(', ') + ' no longer runs in this auction. Save without it?')) { return; }",
    "if (!window.confirm('Delete this rule?')) { return; }", "if (!window.confirm('Delete the Bucket \"' + (del.getAttribute('data-bucket-name') || '') + '\"? Its shares and "
      + "their rules stop running. The rules stay saved, but no visitor gets them.')) { return; }",
    "if (!window.confirm('Remove this rule for good?\\n\\n' + row.querySelector('span').textContent)) { return; }"]],
  "T453.1-9 S0:ASK-OFFERS": ["offers", ["if (dirty && !window.confirm('Discard unsaved offer changes?')) { return; }",
    "if (!window.confirm('Archive offer \"' + name + '\"? It can be re-activated from the editor.')) { return; }",
    "if (!window.confirm('Archive offer \"' + name + '\"? It can be re-activated from the Partner tab.')) { return; }",
    "if (!save && !window.confirm('Remove the key \\u201c' + row.querySelector('label').textContent.trim() + '\\u201d for good?"]],
};

const widgets = "inspector/widgets/r6/";
const studio = "ui-section-studio";
const rules = "ui-rules-builder";
type Site = [string, RegExp?];
const questions: [string, Site[]][] = [
  ["T453.1-1 S0:ASK-AUCTIONS", [["ui-auctions"], ["dynamic/l8/ui-auction"], ["inspector/native-host", /Auction/i], [widgets + "fm-traffic-split"]]],
  ["T453.1-5 S0:ASK-FUNNEL", [["quotes-tabs/funnel", /Switch all visitors|Make this funnel a draft/], ["looks-move/compare-view"], ["dynamic/l11/connectors-ui", /Move Facebook|Save Facebook tracking/]]],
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
        if (/^\s*\/\//.test(line) || !/\bwindow\.confirm\s*\(/.test(line) || (target && !target.test(line))
          || oldPageOnly(line, /\bwindow\.confirm\s*\(/)) return;
        issues.push(file + ":" + (index + 1) + " " + line.trim().slice(0, 95) + " opens a browser window, expected confirmStep");
      });
    }
    const asks = RELEASE_1_ASKS[name];
    // The funnel page has questions of other cases too: there only this case's own two. "this funnel" is a part's own question.
    const own = asks?.[0] === "funnels" ? /\bwindow\.confirm\s*\(.*(?:Switch all visitors|Make this funnel a draft)/ : /\bwindow\.confirm\s*\((?!.*this funnel)/;
    if (asks) issues.push(...printed(asks[0], own, ["__studio.messages.confirmStep("], asks[1]));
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
  // The builder's pages in the states that show each note, and release 1's own classes on the old ones.
  const pages: Record<string, [Group, RegExp, (string | RegExp)[], string[]]> = {
    "T453.2-15 S0:NOTE-AUCTIONS": ["auctions", /<(?=[^>]*(?:data-share-missing|data-mixed-payout-warn|l8-price-list-gaps))[^>]*class="[^"]*(?:alert-warning|lg-warn\b)|className = 'alert alert-warning'/,
      [" data-share-missing>", " data-mixed-payout-warn>", 'id="l8-price-list-gaps"', "note.className = "],
      ['<p class="alert alert-warning" data-share-missing>', '<div class="lg-warn" data-mixed-payout-warn>',
        '<div id="l8-price-list-gaps" class="alert alert-warning" role="status"', "note.className = 'alert alert-warning';"]],
    "T453.2-18 S0:NOTE-OFFERS": ["offers", /<[^>]*class="[^"]*lg-(?:eligibility-banner|dup-banner)/,
      // each of the three is the shared note itself, in any tone
      [/<(?=[^>]* data-eligibility-banner="eligible")[^>]* class="studio-note\b/, /<(?=[^>]* data-eligibility-banner="blocked")[^>]* class="studio-note\b/,
        /<(?=[^>]* data-dup-banner\b)[^>]* class="studio-note\b/],
      ['<div class="lg-eligibility-banner lg-eligible"', '<div class="lg-eligibility-banner lg-blocked"', '<div class="lg-dup-banner" data-dup-banner']],
  };
  for (const [key, rows] of places) it(key + " — T230 places", () => {
    const problems: string[] = [];
    for (const [file, old] of rows) {
      const code = source(file);
      code.split("\n").forEach((s, i) => {
        if (!/^\s*\/\//.test(s) && old.test(s) && !oldPageOnly(s, old)) problems.push(file + ":" + (i + 1) + " draws " + s.trim().slice(0,110) + ", expected shared note");
      });
      if (!/panelNote|studio-note|messages\.note|render\w*Note/i.test(code)) problems.push(file + " has no T230 note renderer");
    }
    if (pages[key]) problems.push(...printed(...pages[key]));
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
