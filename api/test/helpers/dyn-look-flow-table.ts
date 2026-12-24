// The action table: one line per action of the funnel admin. A line says what the words of its button promise and what must
// stand in the database afterwards. The words, the contract and the approved design give the expected value, never today's
// code. The list of actions comes from the code (dyn-look-flow-scan.ts); one without a line turns dyn-look-flow-list red.
import type { Line } from "./dyn-look-flow-engine";
import { quiet } from "./dyn-look-flow-engine";
import { SITE, type Obj, type Win, type World } from "./dyn-look-flow-world";

// Where a promise stands when the words alone don't say it.
const SAVED = "contract 25.3 step 3: “Saved” never shows while a setting was refused or dropped";
const LOST = "contract 27 rule 2: lost work blocks";
const OVERLAP = "contract 27.7 items 10 and 15: typed at once and during a save, two overlapping saves";
const COPY = "contract 27.7 item 16: “Save as a new theme” loses no value without asking";

const quote = (w: World, tab: string) => `/admin/leadgen/quotes/${w.ids.quote}/edit#tab=${tab}`;
const json = (text: unknown): Obj => JSON.parse(typeof text === "string" && text ? text : "{}");
const area = (w: World, name: string): Obj => json(w.sql("SELECT json FROM leadgen_dyn_quote_settings WHERE area = ? AND quote_id = 1", name)[0]?.json);
const funnel = (w: World, id: string): Obj | undefined => w.sql("SELECT * FROM leadgen_funnels WHERE public_id = ?", id)[0];
const themes = (w: World): Obj[] => { const all = JSON.parse(w.stored().get("kv/lg-funnel-themes") ?? "[]"); return Array.isArray(all) ? all : all.items ?? Object.values(all); };
const AREA = /^leadgen_dyn_quote_settings\//;
/** Counters and the list of emptied pages, which every stored change moves. */
const VERSION = /\/(content_version|revision|lock_version)\b|^cache_purge_log\//;
const may = (...parts: RegExp[]) => new RegExp([VERSION, ...parts].map(p => p.source).join("|"));

const topSave = async (win: Win) => { await win.page.locator("#lg-variant-save").click(); };
/** A tab inside a settings panel that is on screen. */
const inner = async (win: Win, name: string) => { await win.page.locator(`[data-insp-tab-btn="${name}"]:visible`).first().click(); };
const text = (win: Win, css: string) => win.page.locator(css).allInnerTexts();
/** The ⋮ menu of a row in a list, and one of its words. */
async function rowMenu(win: Win, name: string, attribute: string) {
  await win.page.locator(`tr[data-entity-name="${name}"] [data-kebab-toggle], tr:has-text("${name}") [data-kebab-toggle]`).first().click();
  await win.page.locator(`[${attribute}]:visible`).first().click();
}
async function funnelMenu(win: Win, w: World, id: string, action: string) {
  await win.page.locator(`[data-funnel-col][data-funnel-public-id="${id}"] [data-funnel-kebab]`).click();
  await win.page.locator(`[data-menu-action="${action}"]:visible`).click();
}
const section = (w: World, entry: string) => w.sql("SELECT * FROM leadgen_sections WHERE public_id = ?", w.ids.sections[entry]!)[0];
/** The shared first page is filled, so the publish check has no error. */
async function ready(w: World) {
  await w.api("PUT", `/quotes/${w.ids.quote}/shared-page`, { slots: [{ kind: "fixed", section_id: w.ids.sections["part-choice"] }] });
}
const live = async (w: World) => { await ready(w); await w.api("PUT", `/quotes/${w.ids.quote}/activation/${SITE}`, { enabled: true, slug: "one" }); };
const tests = (w: World) => w.sql("SELECT t.status, f.public_id funnel FROM leadgen_funnel_ab_tests t JOIN leadgen_funnels f ON f.id = t.funnel_id");

// --- Variables, Pop-ups and Flow: their own Save and the Save at the top -------------------------------------------------
const renameTimer = async (win: Win) => {
  await inner(win, "Timer");
  await win.page.locator('[data-l1-row="timer:t1"] .table-actions button', { hasText: "Edit" }).click();
  await win.page.locator('[data-l1-timer-editor] [aria-label="Timer name"]').fill("Flow timer");
  await win.page.locator("[data-l1-save-timer]").click();
};
const newTimer = async (win: Win, w: World) => {
  await inner(win, "Timer");
  await win.page.locator("[data-l1-new-timer]").click();
  await win.page.locator('[data-l1-timer-editor] [aria-label="Timer name"]').fill("Other timer");
  await win.page.locator('[data-l1-timer-editor] [aria-label="Seconds"]').fill("30");
  await win.page.locator("[data-l1-save-timer]").click();
  await win.page.locator("[data-l1-save]").click();
  await quiet(win, w);
};
const variables = {
  at: (w: World) => quote(w, "dyn-variables"), type: renameTimer, sends: /^PUT \/dyn\/l1\/variables/, may: may(AREA),
  read: (w: World) => area(w, "variables").timers?.find((t: Obj) => t.id === "t1")?.label, want: () => "Flow timer",
  typed: async (win: Win) => (await win.page.locator('[data-l1-row="timer:t1"]').innerText()).includes("Flow timer"),
  shows: async (win: Win) => { await inner(win, "Timer"); return (await win.page.locator('[data-l1-row="timer:t1"]').innerText()).includes("Flow timer"); }, shown: () => true,
  other: { do: newTimer, read: (w: World) => area(w, "variables").timers?.some((t: Obj) => t.label === "Other timer"), want: () => true },
};
const rule = (win: Win, id: string) => win.page.locator(`[data-l7-rule="${id}"]`);
const popups = {
  at: (w: World) => quote(w, "dyn-popups"), sends: /^PUT \/dyn\/l7\/settings/, may: may(AREA),
  type: async (win: Win) => { await rule(win, "theme-popups").getByLabel("Shape").selectOption({ label: "Centre card" }); },
  read: (w: World) => area(w, "popups").rules?.find((r: Obj) => r.id === "theme-popups")?.shape, want: () => "card",
  typed: (win: Win) => rule(win, "theme-popups").getByLabel("Shape").inputValue(),
  shows: (win: Win) => rule(win, "theme-popups").getByLabel("Shape").inputValue(),
  other: {
    do: async (win: Win, w: World) => { await rule(win, "part-popup").getByLabel("Panel colour").selectOption({ label: "Page background" }); await win.page.locator("[data-l7-save]").click(); await quiet(win, w); },
    read: (w: World) => area(w, "popups").rules?.find((r: Obj) => r.id === "part-popup")?.panel !== "button_primary_bg", want: () => true,
  },
};
const flow = {
  at: (w: World) => quote(w, "dyn-flow"), sends: /^PUT \/dyn\/l12\/flow/, may: may(AREA),
  type: async (win: Win) => { await win.page.locator('[data-l12-flow] input[name="remember"]').check(); },
  read: (w: World) => area(w, "flow").remember !== undefined, want: () => true,
  typed: (win: Win) => win.page.locator('[data-l12-flow] input[name="remember"]').isChecked(),
  shows: (win: Win) => win.page.locator('[data-l12-flow] input[name="remember"]').isChecked(),
  other: {
    do: async (win: Win, w: World) => { await win.page.locator('[data-l12-flow] input[name="codes"]').check(); await win.page.locator("[data-l12-save]").click(); await quiet(win, w); },
    read: (w: World) => area(w, "flow").codes !== undefined, want: () => true,
  },
};

// --- The screen editor ---------------------------------------------------------------------------------------------------
const screen = (entry: string) => (w: World) => `/admin/leadgen/sections/${w.ids.sections[entry]}/edit?quote_id=${w.ids.quote}`;
const saveScreen = async (win: Win) => {
  await win.page.locator("#lg-section-save").click();
  const all = win.page.locator("[data-insp-save-all]");
  await win.page.waitForTimeout(300); // The question “Save for all” comes without a request.
  if (await all.isVisible().catch(() => false)) await all.click();
};
const NAME = "#lg-section-name";
const label = (win: Win) => win.page.locator("[data-insp-entry]:visible").getByLabel("Label", { exact: true }).first();
const firstAnswer = (w: World) => json(section(w, "part-choice")?.content_json).components.find((c: Obj) => c.choices)?.choices[0].label;
const rename = async (win: Win) => {
  if (!await win.page.locator(NAME).isVisible()) await win.page.locator('[data-outline-row="section"]').first().click();
  await win.page.locator(NAME).fill("Renamed screen");
};

export const TABLE: Line[] = [
  // Work that can be lost ---------------------------------------------------------------------------------------------------
  { id: "top-save-variables", words: "Save", promise: "the timer's new name is stored", source: SAVED, bench: ["HEAD-SAVE"], code: ["ui-quotes.ts «Save»"], ...variables, press: topSave },
  { id: "top-save-popups", words: "Save", promise: "the pop-up's new shape is stored", source: SAVED, bench: ["HEAD-SAVE"], code: ["ui-quotes.ts «Save»"], ...popups, press: topSave },
  { id: "top-save-flow", words: "Save", promise: "“Remember progress” is stored", source: SAVED, bench: ["HEAD-SAVE"], code: ["ui-quotes.ts «Save»"], ...flow, press: topSave },
  { id: "save-variables", words: "Save values", promise: "the timer's new name is stored", source: LOST, code: ["dynamic/l1/variables-tab.ts PUT :", "dynamic/l1/variables-tab.ts «Save variables»", "dynamic/l1/variables-tab.ts «Save timer»"],
    ...variables, press: async win => { await win.page.locator("[data-l1-save]").click(); } },
  { id: "save-popups", words: "Save", promise: "the pop-up's new shape is stored", source: LOST, code: ["dynamic/l7/popups-tab-script.ts PUT :", "dynamic/l7/popups-tab.ts «Save»"],
    ...popups, press: async win => { await win.page.locator("[data-l7-save]").click(); } },
  { id: "save-flow", words: "Save flow settings", promise: "“Remember progress” is stored", source: LOST, code: ["dynamic/l12/flow-tab.ts «Save flow settings»"],
    ...flow, press: async win => { await win.page.locator("[data-l12-save]").click(); } },
  { id: "save-screen", words: "Save", promise: "the answer's new words are stored", source: `${LOST}; ${OVERLAP}`, bench: ["B128"],
    code: ["ui-section-studio.ts PATCH :", "ui-section-studio.ts «Save»", "studio/workspace.ts «Save»", "inspector/engine.ts «Save for all»"],
    at: screen("part-choice"), sends: /^PATCH \/sections\/[^/]+$/, may: may(/^leadgen_section/),
    type: async win => { await label(win).fill("Flow answer"); await label(win).blur(); }, press: saveScreen,
    read: firstAnswer, want: () => "Flow answer",
    typed: win => label(win).inputValue(), shows: win => label(win).inputValue(),
    other: { do: async (win, w) => { await rename(win); await saveScreen(win); await quiet(win, w); }, read: w => section(w, "part-choice")?.section_name, want: () => "Renamed screen" },
    during: { do: rename, read: w => section(w, "part-choice")?.section_name, want: () => "Renamed screen" } },
  { id: "delete-funnel", words: "Delete", promise: "that funnel is gone, after a question that names it", source: `B155: a question that names it and says it is for good; ${LOST}`, bench: ["B155", "B158"],
    code: ["quotes-tabs/funnel.ts DELETE /funnels/:", "quotes-tabs/funnel.ts «Delete»"],
    at: w => quote(w, "builder"), press: (win, w) => funnelMenu(win, w, w.ids.second, "delete"), sends: /^DELETE \/funnels\//, asks: /Second funnel/,
    read: w => w.sql("SELECT funnel_name FROM leadgen_funnels ORDER BY id").map(f => f.funnel_name), want: () => ["All parts"], may: may(/^leadgen_funnel\w*\//),
    shows: win => text(win, "[data-funnel-col] [data-funnel-name]"), other: "same" },
  { id: "theme-as-new", words: "Save as a new theme", promise: "a new theme holds the funnel's own looks too", source: COPY, bench: ["B050", "B059"],
    code: ["quotes-tabs/themes.ts «Save as a new theme»", "quotes-tabs/themes.ts POST /themes"],
    before: async w => { await w.api("PUT", `/funnels/${w.ids.funnel}/theme`, { looks: { headline: { "text.size": 47 } } }); },
    at: w => quote(w, "themes"), press: async win => { await win.page.locator("#lg-theme-save-new").click(); }, sends: /^POST \/themes$/,
    read: w => themes(w).filter(t => t.id !== w.ids.theme && t.name === "All parts").map(t => t.looks?.headline ?? "no look"), want: () => [{ "text.size": 47 }], may: may(/^kv\/lg-funnel-themes/) },
  { id: "delete-template-in-use", words: "Delete", promise: "a template a funnel starts from is not deleted, and the page says where it is used", source: "B052: a sentence that says where it is used", bench: ["B052"],
    code: ["quotes-tabs/templates.ts DELETE /frame-template-records/:", "quotes-tabs/templates.ts «Delete»"],
    before: async w => {
      const made = await w.api("POST", "/frame-template-records", { name: "Own template", frame_json: { version: 1, template: "centered" } });
      await w.api("PATCH", `/quotes/${w.ids.quote}`, { default_template_id: made.id });
    },
    at: w => quote(w, "templates"), press: async win => {
      await win.page.locator(".lg-tpl2-tpl-chip", { hasText: "Own template" }).locator("[data-tpl-more]").click();
      await win.page.locator(".lg-tpl2-tpl-menu button", { hasText: "Delete" }).click();
    }, sends: /^DELETE \/frame-template-records\//,
    read: w => w.sql("SELECT name FROM leadgen_frame_templates WHERE name = 'Own template'").length, want: () => 1, says: /All parts/, may: may() },
  { id: "delete-template", words: "Delete", promise: "that template is gone, after a question that names it", source: `every other Delete of the admin asks (the lists, the theme, the variant); ${LOST}`,
    code: ["quotes-tabs/templates.ts DELETE /frame-template-records/:", "quotes-tabs/templates.ts «Delete»"],
    before: async w => { await w.api("POST", "/frame-template-records", { name: "Own template", frame_json: { version: 1, template: "centered" } }); },
    at: w => quote(w, "templates"), press: async win => {
      await win.page.locator(".lg-tpl2-tpl-chip", { hasText: "Own template" }).locator("[data-tpl-more]").click();
      await win.page.locator(".lg-tpl2-tpl-menu button", { hasText: "Delete" }).click();
    }, sends: /^DELETE \/frame-template-records\//, asks: /Own template/,
    read: w => w.sql("SELECT name FROM leadgen_frame_templates WHERE name = 'Own template'").length, want: () => 0, may: may(/^leadgen_frame_templates\//), other: "same" },
  { id: "ab-template-arm", words: "Create A/B arm", promise: "a second version exists; visitors get it only after Start or a question", source: "B178: a question, or the test waits for Start", bench: ["B178"],
    code: ["quotes-tabs/templates.ts POST /funnels/:/experiments", "quotes-tabs/templates.ts POST /experiments/:/start", "quotes-tabs/templates.ts POST /variants/:/fork", "quotes-tabs/templates.ts PUT /variants/:"],
    before: live, at: w => quote(w, "templates"),
    press: async win => {
      await win.page.locator("#lg-tpl-ab-btn").click();
      await win.page.locator("#lg-tpl-ab-template-select").selectOption({ label: "Minimal" });
      await win.page.locator("#lg-tpl-ab-confirm-btn").click();
    }, sends: /^PUT \/variants\//,
    read: w => ({ versions: w.sql("SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ?", w.ids.funnel).length, "tests that run": tests(w).filter(t => t.status === "running").length }),
    want: () => ({ versions: 2, "tests that run": 0 }), may: may(/^leadgen_funnel\w*\//) },
  { id: "ab-badge", words: "A/B", promise: "opens the A/B split of the funnel whose badge it is", source: "B157: the A/B split of the second funnel", bench: ["B157"], code: [],
    at: w => quote(w, "builder"), press: async (win, w) => { await win.page.locator(`[data-funnel-col][data-funnel-public-id="${w.ids.second}"] [data-ab-badge]`).click(); }, sends: null,
    read: () => null, want: () => null, may: may(), shows: async win => win.page.locator("[data-alloc-input]").evaluateAll(all => all.map(e => e.getAttribute("data-variant-id"))), shown: w => [w.ids.secondVariant] },
  { id: "start-test", words: "Start A/B test", promise: "the test runs", source: "the words", code: ["quotes-tabs/funnel.ts POST /experiments/:/start", "quotes-tabs/ab.ts «Start A/B test»"],
    before: async w => { await w.api("POST", `/quotes/${w.ids.quote}/experiments`, {}); }, at: w => quote(w, "ab"),
    press: async win => { await inner(win, "Test"); await win.page.locator("[data-start-experiment]").click(); }, sends: /^POST \/experiments\/[^/]+\/start/,
    read: w => tests(w).map(t => t.status), want: () => ["running"], may: may(/^leadgen_funnel(_ab_tests|_variants|s)\//), other: "same" },
  { id: "stop-test", words: "Stop A/B test", promise: "the test no longer runs", source: "the words", code: ["quotes-tabs/funnel.ts POST /experiments/:/stop", "quotes-tabs/ab.ts «Stop A/B test»"],
    before: async w => { const t = await w.api("POST", `/quotes/${w.ids.quote}/experiments`, {}); await w.api("POST", `/experiments/${t.public_id}/start`); }, at: w => quote(w, "ab"),
    press: async win => { await inner(win, "Test"); await win.page.locator("[data-stop-experiment]").click(); }, sends: /^POST \/experiments\/[^/]+\/stop/,
    read: w => tests(w).map(t => t.status), want: () => ["stopped"], may: may(/^leadgen_funnel(_ab_tests|_variants|s)\//), other: "same" },
  { id: "publish-no-way-on", words: "Publish anyway", promise: "a draft whose screen has no way on is refused, with the reason", source: "B002: refused, with the reason", bench: ["B002"], code: ["ui-quotes.ts «Publish anyway»"],
    before: async w => {
      await ready(w);
      const content = json(section(w, "part-choice")!.content_json);
      content.components = content.components.filter((c: Obj) => c.choices || !/button/i.test(c.type)).map((c: Obj) => c.choices ? { ...c, props: { ...c.props, auto_advance: false } } : c);
      w.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), w.ids.sections["part-choice"]!);
    }, at: w => quote(w, "activation"),
    press: async win => {
      await win.page.locator("[data-site-enabled]").check();
      await win.page.locator("[data-save-activation]").click();
      await win.page.locator("[data-publish-anyway]").click({ timeout: 2_000 }).catch(() => {}); // Not there when it is refused at once.
    }, sends: /^PUT \/quotes\/[^/]+\/activation\//, read: w => w.sql("SELECT enabled FROM leadgen_site_quotes WHERE enabled = 1").length, want: () => 0, says: /no way forward/i, blocked: true, may: may() },
  { id: "archive-screen", words: "Archive", promise: "the screen is archived, after a question", source: "the words", code: ["sections-list-shared.ts PATCH /sections/:", "ui-sections.ts «Archive»"],
    at: () => "/admin/leadgen/sections", press: win => rowMenu(win, "All parts: part-text", "data-section-archive"), sends: /^PATCH \/sections\//, asks: /Archive/,
    read: w => section(w, "part-text")?.status, want: () => "archived", may: may(/^leadgen_sections\//), other: "same" },
  { id: "delete-screen-in-use", words: "Delete", promise: "a screen a funnel shows is not deleted, and the page says where it is used", source: LOST, code: ["sections-list-shared.ts DELETE /sections/:", "ui-sections.ts «Delete»"],
    at: () => "/admin/leadgen/sections", press: win => rowMenu(win, "All parts: part-text", "data-section-delete"), sends: /^DELETE \/sections\//, asks: /part-text/,
    read: w => section(w, "part-text")?.status, want: () => "active", says: /used|All parts|Second funnel/i, may: may() },
  { id: "archive-quote", words: "Archive", promise: "the funnel is archived, after a question", source: "the words", code: ["ui-quotes.ts PATCH /quotes/:", "ui-quotes.ts «Archive»"],
    at: () => "/admin/leadgen/quotes", press: win => rowMenu(win, "All parts", "data-quote-archive"), sends: /^PATCH \/quotes\//, asks: /Archive/,
    read: w => w.sql("SELECT status FROM leadgen_quotes")[0]!.status, want: () => "archived", may: may(/^leadgen_quotes\//), other: "same" },
  { id: "deactivate-site", words: "Deactivate", promise: "the funnel is off on that site", source: "the words", code: ["quotes-tabs/funnel.ts DELETE /quotes/:/activation/:", "quotes-tabs/activation.ts «Deactivate»"],
    before: live, at: w => quote(w, "activation"), press: async win => { await win.page.locator("[data-deactivate]").click(); }, sends: /^DELETE \/quotes\/[^/]+\/activation\//,
    read: w => w.sql("SELECT enabled FROM leadgen_site_quotes WHERE enabled = 1").length, want: () => 0, may: may(/^leadgen_site_quotes\//, /^leadgen_quotes\//), other: "same" },
];
