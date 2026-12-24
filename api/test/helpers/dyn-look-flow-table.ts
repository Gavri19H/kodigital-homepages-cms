// The action table: one line per action of the funnel admin. A line says what the words of its button promise and what must
// stand in the database afterwards. The words, the contract and the approved design give the expected value, never today's
// code. A red is a fault of the product, or its message starts with SETUP. Run it (in api/; it needs Chromium for Playwright):
//   npx vitest run test/dyn-look-flow-*.test.ts            all of it
//   npx vitest run test/dyn-look-flow-money.test.ts        A/B shares, Create A/B arm, Start, Stop, Publish, Draft, Deactivate
//   npx vitest run test/dyn-look-flow-actions-*.test.ts -t save-popups    one action
// The list of actions comes from the code (dyn-look-flow-scan.ts); one without a line turns dyn-look-flow-list red.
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
  // By script: on a low row the open menu can stand outside the window.
  await win.page.locator(`[${attribute}][data-entity-name="${name}"]`).first().evaluate(el => (el as unknown as { click(): void }).click());
}
async function funnelMenu(win: Win, w: World, id: string, action: string) {
  await win.page.locator(`[data-funnel-col][data-funnel-public-id="${id}"] [data-funnel-kebab]`).click();
  await win.page.locator(`[data-menu-action="${action}"]:visible`).click();
}
const section = (w: World, entry: string) => w.sql("SELECT * FROM leadgen_sections WHERE public_id = ?", w.ids.sections[entry]!)[0];
/** The shared first page is filled, so the publish check has no error. */
async function ready(w: World) {
  await w.api("PUT", `/quotes/${w.ids.quote}/shared-page`, { slots: [{ kind: "fixed", section_id: w.ids.sections[SHARED.get(w) ?? "part-choice"] }] });
}
export const live = async (w: World) => { await ready(w); await w.api("PUT", `/quotes/${w.ids.quote}/activation/${SITE}`, { enabled: true, slug: "one" }); };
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
  await win.page.locator('[data-l1-timer-editor] [aria-label="Starts when"]').selectOption({ index: 1 });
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

const question = (content: Obj): Obj => content.components.find((c: Obj) => c.choices);
/** The only screen of the funnel is this one, changed as `edit` says. */
async function own(w: World, entry: string, edit: (content: Obj) => void) {
  const content = json(section(w, entry)!.content_json);
  edit(content);
  w.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), w.ids.sections[entry]!);
  await w.api("PUT", `/variants/${w.ids.variant}`, { pages: [{ name: "one", slots: [{ kind: "fixed", section_id: w.ids.sections["part-timer"] }] }] });
  await w.api("PUT", `/variants/${w.ids.secondVariant}`, { pages: [{ name: "one", slots: [{ kind: "fixed", section_id: w.ids.sections["part-timer"] }] }] });
  await w.api("PUT", `/dyn/l7/settings?quote=${w.ids.quote}`, { rules: [] }); // their screens are gone, so they would hold back Publish
  SHARED.set(w, entry);
}
const THEME_BEFORE = new WeakMap<World, Obj>();
const SHARED = new WeakMap<World, string>(), EMPTY_BEFORE = new WeakMap<World, string[]>();
/** A partner offer with two fields. */
function partner(w: World) {
  const schema = JSON.stringify({ version: 1, root: { type: "object", children: ["count", "garage"].map(name => ({ path: name, name, type: "string", required: false, source: "answer" })) } });
  w.db.prepare(`INSERT INTO leadgen_offers (id, public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type, status) VALUES (1, 'lgo_00000000000000000000000001', 'Partner', 'Sample', 'Sample', 's2s_postback', 'cpl', 'active')`).run();
  w.db.prepare("INSERT INTO leadgen_offer_payload_schemas (id, public_id, offer_id, version, schema_json) VALUES (1, 's', 1, 1, ?)").run(schema);
  w.db.prepare("UPDATE leadgen_offers SET active_payload_schema_id = 1").run();
}
const ROLES = [["button_defaults.background_role", "accent"], ["button_defaults.text_role", "text_primary"], ["card_defaults.background_role", "surface_wash"], ["card_defaults.border_role", "brand_primary"]] as const;
/** What a visitor sees on the first screen: every line of text, and every drawn line or shape of a chart by its kind. */
const seen = (win: Win) => win.page.evaluate(`(() => {
  const root = document.querySelector('#lg-funnel-root') || document.body, out = root.innerText.split('\\n').map(s => s.trim()).filter(Boolean);
  for (const e of root.querySelectorAll('svg path, svg polyline, svg circle, svg rect, svg line')) { const b = e.getBoundingClientRect(); if (e.checkVisibility() && b.width + b.height > 8) out.push('a drawn ' + e.tagName + ' in ' + (e.closest('[class*=lg-]')?.getAttribute('class') || 'the page').split(' ')[0]); }
  return out;
})()`) as Promise<string[]>;
/** Parts that show something, with their words in the Add list and the bench lines they answer for. */
const EMPTY: Record<string, [string, string[]]> = {
  picture: ["Picture", ["B012"]], iconlist: ["Icon list", ["B033"]], reviews: ["Reviews", ["B032"]], scale: ["Scale", ["B138"]], highlight: ["Highlight", ["B139"]], "line-chart": ["Line chart", ["B140"]],
  "in-page-progress": ["In-page progress", []], "bars-chart": ["Bar chart", []], rating: ["Stars", []], table: ["Table", []], trust: ["Trust badges", []], cycle: ["Cycle diagram", []],
  "plan-stages": ["Plan stages", []], story: ["Story slides", []], legal: ["Fine print", []], text: ["Text", []], "loading-steps": ["Loading steps", []],
};

/** Two versions that share the visitors half and half, and a test that runs. */
export async function halves(w: World) {
  await live(w);
  const test = await w.api("POST", `/quotes/${w.ids.quote}/experiments`, {});
  await w.api("POST", `/experiments/${test.public_id}/start`);
  const other = await w.api("POST", `/variants/${w.ids.variant}/fork`);
  await w.api("POST", `/experiments/${test.public_id}/stop`);
  for (const id of [w.ids.variant, other.public_id as string]) await w.api("PUT", `/variants/${id}`, { traffic_allocation_bp: 5000 });
  await w.api("POST", `/experiments/${test.public_id}/start`);
}
export const shares = (w: World) => ({ shares: w.sql("SELECT v.traffic_allocation_bp bp FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.id", w.ids.funnel).map(v => v.bp / 100), test: tests(w).map(t => t.status) });
const AB = /^leadgen_funnel(_ab_tests|_variant\w*|_page\w*|_rules|s)\//; // a new version comes with its own pages

const NEW = new WeakMap<World, { section: string; quote: string }>();
const addPart = async (win: Win, part: string) => {
  await win.page.locator('[data-rail-tab="add"]').click();
  const tile = win.page.locator(`[data-part-id="part-${part}"]`).first();
  await tile.evaluate(el => { for (let up: any = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; });
  await tile.click();
};
const lookNumber = (win: Win, key: string) => win.page.locator(`[data-look-kind="answer_card"] [data-look-key="${key}"] input`).first();
const cardLook = (w: World): Obj => themes(w).find(t => t.id === w.ids.theme)?.looks?.answer_card ?? {};
const TOLD = new WeakSet<World>();
const pressArm = async (win: Win, w: World) => {
      await win.page.locator("#lg-tpl-ab-btn").click();
      await win.page.locator("#lg-tpl-ab-template-select").selectOption({ label: "Minimal" });
      if (/visitors/i.test(await win.page.locator("#lg-tpl-ab-dialog").innerText()) && /start/i.test(await win.page.locator("#lg-tpl-ab-dialog").innerText())) TOLD.add(w);
      await win.page.locator("#lg-tpl-ab-confirm-btn").click();
};
/** The same two versions, the test stopped. */
export async function halvesStopped(w: World) { await halves(w); await w.api("POST", `/experiments/${w.sql("SELECT public_id FROM leadgen_funnel_ab_tests")[0]!.public_id}/stop`); }
/** A test runs, but its versions don't make 100 %. */
export const brokenTest = (w: World) => shares(w).test.includes("running") && shares(w).shares.reduce((a: number, b: number) => a + b, 0) !== 100;
const deleteB = async (win: Win) => { await win.page.locator('[data-tab="ab"]').click(); await win.page.locator('[data-delete-variant][data-variant-label="B"]').click(); };
const lander = (w: World) => w.sql("SELECT lander_headline h FROM leadgen_funnel_variants WHERE public_id = ?", w.ids.variant)[0]!.h;
const typeLander = async (win: Win) => { await win.page.locator('[data-tab="builder"]').click(); await inner(win, "Funnel settings"); await win.page.locator("#lg-lander-headline").fill("Flow lander"); };
const saveLander = async (win: Win) => { await win.page.locator("[data-funnel-settings-save]").click(); };
const pressStart = async (win: Win) => { await inner(win, "Test"); await win.page.locator("[data-start-experiment]").click(); };
const typeShares = async (win: Win) => { const boxes = win.page.locator("[data-alloc-input]"); await boxes.nth(0).fill("70"); await boxes.nth(1).fill("30"); };
const addVersion = async (win: Win) => { await inner(win, "Test"); await win.page.locator("button:visible", { hasText: /^Add a version$/ }).click({ timeout: 3_000 }); };
const publish = async (win: Win) => {
  await win.page.locator("[data-site-slug]").fill("one");
  await win.page.locator("[data-site-enabled]").check();
  await win.page.locator("[data-save-activation]").click();
  await win.page.locator("[data-publish-anyway]").click({ timeout: 3_000 });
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
  { id: "save-screen", words: "Save", promise: "the answer's new words are stored", source: `${LOST}; ${OVERLAP}`,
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
  { id: "ab-template-arm", once: true, words: "Create A/B arm", promise: "a second version exists; visitors get it only after Start or a question", source: "B178: a question, or the test waits for Start", bench: ["B178"],
    code: ["quotes-tabs/templates.ts POST /funnels/:/experiments", "quotes-tabs/templates.ts POST /experiments/:/start", "quotes-tabs/templates.ts POST /variants/:/fork", "quotes-tabs/templates.ts PUT /variants/:"],
    before: live, at: w => quote(w, "templates"),
    press: pressArm, sends: /^PUT \/variants\/|^POST \/variants\/[^/]+\/fork/,
    steps: [/^POST \/funnels\/[^/]+\/experiments/, /^POST \/experiments\/[^/]+\/start/, /^POST \/variants\/[^/]+\/fork/, /^PUT \/variants\//],
    other: { do: async (win, w) => { await pressArm(win, w); await quiet(win, w); }, read: w => shares(w).shares.length, want: () => 2, alone: true },
    // Told = the dialog says before the press that the test starts and visitors get the new version.
    read: w => { const { shares: s, test } = shares(w), runs = test.includes("running"); return { versions: s.length, "a test runs that nobody was told of": runs && !TOLD.has(w), "a test runs without a new version": runs && s.length === 1 }; },
    want: () => ({ versions: 2, "a test runs that nobody was told of": false, "a test runs without a new version": false }), may: may(/^leadgen_funnel\w*\//) },
  { id: "save-version-lander", words: "Save (Funnel settings)", promise: "the headline of version A is stored; the shares stay what another window made of them", source: LOST, code: [], only: ["done", "crossed by Add a version"],
    before: live, at: w => quote(w, "ab"), type: typeLander, press: saveLander, sends: /^PUT \/variants\/[^/]+$/,
    read: lander, want: () => "Flow lander", may: may(AB), crossed: [{ by: "Add a version", act: addVersion, read: shares, want: { shares: [50, 50], test: ["running"] } }] },
  { id: "save-version-lander-in-test", words: "Save (Funnel settings)", promise: "the headline of version A is stored; the shares stay what another window saved", source: LOST, code: [], only: ["done", "crossed by Save allocations 70/30"],
    before: halves, at: w => quote(w, "ab"), type: typeLander, press: saveLander, sends: /^PUT \/variants\/[^/]+$/,
    read: lander, want: () => "Flow lander", may: may(AB), crossed: [{ by: "Save allocations 70/30", act: async win => { await win.page.locator('[data-tab="ab"]').click(); await typeShares(win); await win.page.locator("#lg-save-allocations").click(); }, read: shares, want: { shares: [70, 30], test: ["running"] } }] },
  { id: "delete-version", words: "Delete variant", promise: "version B is gone, after a question that names it; no test ever runs on one half", source: LOST, code: ["quotes-tabs/funnel.ts DELETE /variants/:", "quotes-tabs/ab.ts «Delete variant»"],
    before: halvesStopped, at: w => quote(w, "ab"), press: deleteB, sends: /^DELETE \/variants\//, asks: /variant B/, read: w => shares(w).shares.length, want: () => 1, may: may(AB, /^leadgen_auctions\//),
    crossed: [{ by: "Start A/B test", act: pressStart, read: brokenTest, want: false }] },
  { id: "start-crossed-by-delete", words: "Start A/B test", promise: "a test never runs on one half", source: LOST, code: [], only: ["crossed by Delete variant B"],
    before: halvesStopped, at: w => quote(w, "ab"), press: pressStart, sends: /^POST \/experiments\/[^/]+\/start/, read: w => shares(w).test, want: () => ["running"], may: may(AB),
    crossed: [{ by: "Delete variant B", act: deleteB, read: brokenTest, want: false }] },
  { id: "start-after-shares", words: "Start A/B test", promise: "the test runs with the shares another window saved in between", source: `the words; ${LOST}`, code: [], only: ["done", "second window"],
    before: async w => { await halves(w); await w.api("POST", `/experiments/${w.sql("SELECT public_id FROM leadgen_funnel_ab_tests")[0]!.public_id}/stop`); }, at: w => quote(w, "ab"),
    press: pressStart, sends: /^POST \/experiments\/[^/]+\/start/, read: w => shares(w).test, want: () => ["running"], may: may(AB),
    other: { do: async (win, w) => { await typeShares(win); await win.page.locator("#lg-save-allocations").click(); await quiet(win, w); }, read: w => shares(w).shares, want: () => [70, 30] } },
  { id: "shares-while-start", words: "Save allocations", promise: "the shares are stored and the test another window starts meanwhile runs with them", source: OVERLAP, code: [], only: ["during"],
    before: async w => { await halves(w); await w.api("POST", `/experiments/${w.sql("SELECT public_id FROM leadgen_funnel_ab_tests")[0]!.public_id}/stop`); }, at: w => quote(w, "ab"),
    type: typeShares, press: async win => { await win.page.locator("#lg-save-allocations").click({ timeout: 2_000 }); }, sends: /^PUT \/(variants\/|funnels\/[^/]+\/traffic)/, read: w => shares(w).shares, want: () => [70, 30], may: may(AB),
    during: { do: async (_, w) => {
      const second = await w.open(quote(w, "ab"));
      await pressStart(second);
      const end = Date.now() + 5_000;
      while (tests(w)[0]!.status !== "running" && Date.now() < end) await second.page.waitForTimeout(50);
    }, read: w => shares(w).test, want: () => ["running"] } },
  { id: "board-add-version", once: true, words: "Add a version", promise: "a second version gets half of the visitors, after a question that says so", source: "the words of its question: start or use the test and split traffic equally with a new version B", code: [],
    before: live, at: w => quote(w, "ab"), press: addVersion, sends: /^POST \/variants\/[^/]+\/fork/, asks: /new version B/,
    steps: [/^POST \/funnels\/[^/]+\/experiments/, /^POST \/experiments\/[^/]+\/start/, /^POST \/variants\/[^/]+\/fork/],
    other: { do: async (win, w) => { await addVersion(win); await quiet(win, w); }, read: w => shares(w).shares.length, want: () => 2, alone: true },
    read: shares, want: () => ({ shares: [50, 50], test: ["running"] }), may: may(AB) },
  { id: "second-funnel-test", words: "A/B, then Create A/B test", promise: "the test belongs to the funnel whose badge was pressed", source: "B157: the A/B split of the second funnel", bench: ["B157"], code: ["quotes-tabs/funnel.ts POST /quotes/:/experiments"], only: ["done"],
    at: w => quote(w, "builder"), type: async (win, w) => { await win.page.locator(`[data-funnel-col][data-funnel-public-id="${w.ids.second}"] [data-ab-badge]`).click(); await quiet(win, w); },
    press: async win => { await inner(win, "Test"); await win.page.locator("#lg-create-experiment:visible").click(); }, sends: /^POST \/(quotes|funnels)\/[^/]+\/experiments/,
    read: w => tests(w).map(t => t.funnel === w.ids.second ? "second funnel" : "first funnel"), want: () => ["second funnel"], may: may(AB) },
  { id: "publish", once: true, words: "Publish anyway", promise: "the funnel is on for that site", source: "the words", code: [],
    before: ready, at: w => quote(w, "activation"), press: publish, sends: /^PUT \/quotes\/[^/]+\/activation\//, read: w => w.sql("SELECT enabled, slug FROM leadgen_site_quotes").map(r => ({ ...r })), want: () => [{ enabled: 1, slug: "one" }],
    may: may(/^leadgen_site_quotes\//, /^leadgen_quotes\//), other: "same" },
  { id: "ab-badge", words: "A/B", promise: "opens the A/B split of the funnel whose badge it is", source: "B157: the A/B split of the second funnel", bench: ["B157"], code: [],
    at: w => quote(w, "builder"), press: async (win, w) => { await win.page.locator(`[data-funnel-col][data-funnel-public-id="${w.ids.second}"] [data-ab-badge]`).click(); }, sends: null,
    read: () => null, want: () => null, may: may(), shows: async win => win.page.locator("[data-alloc-input]").evaluateAll(all => all.map(e => e.getAttribute("data-variant-id"))), shown: w => [w.ids.secondVariant] },
  { id: "start-test", once: true, words: "Start A/B test", promise: "the test runs", source: "the words", code: ["quotes-tabs/funnel.ts POST /experiments/:/start", "quotes-tabs/ab.ts «Start A/B test»"],
    before: async w => { await w.api("POST", `/quotes/${w.ids.quote}/experiments`, {}); }, at: w => quote(w, "ab"),
    press: async win => { await inner(win, "Test"); await win.page.locator("[data-start-experiment]").click(); }, sends: /^POST \/experiments\/[^/]+\/start/,
    read: w => tests(w).map(t => t.status), want: () => ["running"], may: may(/^leadgen_funnel(_ab_tests|_variants|s)\//), other: "same" },
  { id: "save-shares", once: true, words: "Save allocations", promise: "both new shares are stored and the test runs on", source: `the words; ${LOST}`, code: ["quotes-tabs/funnel.ts PUT /variants/:", "quotes-tabs/ab.ts «Save allocations»"],
    before: halves, at: w => quote(w, "ab"), type: async win => { const boxes = win.page.locator("[data-alloc-input]"); await boxes.nth(0).fill("70"); await boxes.nth(1).fill("30"); },
    press: async win => { await win.page.locator("#lg-save-allocations").click(); }, sends: /^PUT \/(variants\/|funnels\/[^/]+\/traffic)/,
    steps: [/^POST \/experiments\/[^/]+\/stop/, /^PUT \/variants\//, /^POST \/experiments\/[^/]+\/start/],
    other: { do: async (win, w) => { await inner(win, "Test"); await win.page.locator("[data-stop-experiment]").click(); await quiet(win, w); }, read: w => shares(w).test, want: () => ["stopped"], alone: true },
    read: shares, want: () => ({ shares: [70, 30], test: ["running"] }), may: may(AB),
    typed: win => win.page.locator("[data-alloc-input]").evaluateAll(all => all.map(e => (e as unknown as { value: string }).value)),
    shows: win => win.page.locator("[data-alloc-input]").evaluateAll(all => all.map(e => (e as unknown as { value: string }).value)), shown: () => ["70", "30"] },
  { id: "make-draft", once: true, words: "Draft", promise: "the funnel is off on every site, after a question that names them", source: "the words", code: [],
    before: live, at: w => quote(w, "activation"), press: async win => { await inner(win, "Status"); await win.page.locator('[data-publish-status="draft"]').click(); }, sends: /^PUT \/quotes\/[^/]+\/activation\//, asks: /Sample site/,
    read: w => w.sql("SELECT enabled FROM leadgen_site_quotes WHERE enabled = 1").length, want: () => 0, may: may(/^leadgen_site_quotes\//, /^leadgen_quotes\//) },
  { id: "undo-theme", words: "Undo (after “Apply to this funnel”)", promise: "the funnel has the theme it had before, with its own looks", source: `the words; ${COPY.replace("“Save as a new theme”", "Apply")}`, code: ["quotes-tabs/theme-preset-resolve.ts PUT :", "quotes-tabs/theme-preset-resolve.ts «Undo»"],
    before: async w => {
      await w.api("PUT", `/funnels/${w.ids.funnel}/theme`, { looks: { headline: { "text.size": 47 } } });
      const { id: _, ...theme } = (await w.api("GET", `/themes/${w.ids.theme}`)).item;
      await w.api("POST", "/themes", { ...theme, name: "Second theme" });
      THEME_BEFORE.set(w, json(funnel(w, w.ids.funnel)!.theme_json));
    }, at: w => quote(w, "themes"), type: async (win, w) => {
      await win.page.locator("#lg-theme-preset-select").selectOption({ label: "Second theme" });
      await win.page.locator("#lg-theme-preset-apply").click();
      const box = win.page.locator("dialog[open] button").first();
      if (await box.waitFor({ timeout: 2_000 }).then(() => true, () => false)) await box.click();
      await win.page.locator("[data-lg-theme-undo]").waitFor();
      if (json(funnel(w, w.ids.funnel)!.theme_json).theme_id === w.ids.theme) throw new Error("SETUP (not a red): the other theme was not applied");
    }, press: async win => { await win.page.locator("[data-lg-theme-undo]").click(); }, sends: /^PUT \/funnels\/[^/]+\/theme/, afterType: true,
    read: w => json(funnel(w, w.ids.funnel)!.theme_json), want: w => THEME_BEFORE.get(w), may: may(/^leadgen_funnel(s|_variants)\//) },
  { id: "stop-test", once: true, words: "Stop A/B test", promise: "the test no longer runs", source: "the words", code: ["quotes-tabs/funnel.ts POST /experiments/:/stop", "quotes-tabs/ab.ts «Stop A/B test»"],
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
  { id: "deactivate-site", once: true, words: "Deactivate", promise: "the funnel is off on that site", source: "the words", code: ["quotes-tabs/funnel.ts DELETE /quotes/:/activation/:", "quotes-tabs/activation.ts «Deactivate»"],
    before: live, at: w => quote(w, "activation"), press: async win => { await win.page.locator("[data-deactivate]").click(); }, sends: /^DELETE \/quotes\/[^/]+\/activation\//,
    read: w => w.sql("SELECT enabled FROM leadgen_site_quotes WHERE enabled = 1").length, want: () => 0, may: may(/^leadgen_site_quotes\//, /^leadgen_quotes\//), other: "same" },

  // The screen editor -------------------------------------------------------------------------------------------------------
  { id: "duplicate-screen", words: "Duplicate", promise: "a copy whose question is its own, with its own save name", source: "B044: its own question with its own save name", bench: ["B044"], code: ["sections-list-shared.ts POST /sections/:/duplicate"],
    at: () => "/admin/leadgen/sections", press: win => rowMenu(win, "All parts: part-choice", "data-section-duplicate"), sends: /^POST \/sections\/[^/]+\/duplicate$/,
    read: w => {
      const own = question(json(section(w, "part-choice")!.content_json));
      return w.sql("SELECT content_json FROM leadgen_sections WHERE section_name LIKE '%part-choice%' AND public_id <> ?", w.ids.sections["part-choice"]!).map(r => question(json(r.content_json)))
        .map(q => ({ "own save name": q.internal_field !== own.internal_field, "own question": q.question_id !== own.question_id }));
    }, want: () => [{ "own save name": true, "own question": true }], may: may(/^leadgen_section/) },
  { id: "rename-save-name", words: "Save", promise: "the partner fields follow the new save name", source: "B045: the partner field follows the new name", bench: ["B045"], code: ["ui-section-studio.ts PATCH :"], only: ["done"],
    before: async w => {
      partner(w);
      const q = question(json(section(w, "part-choice")!.content_json)), id = section(w, "part-choice")!.id;
      const map = w.db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id, section_id, question_id, question_key, internal_field, answer_type, offer_id, payload_schema_id, payload_schema_public_id,
        offer_payload_field_path, provider_expected_type, output_value_map_json, mapping_status, validation_status) VALUES (?, ?, ?, ?, ?, 'enum', 1, 1, 's', ?, 'string', NULL, 'complete', 'ok')`);
      map.run("m1", id, q.question_id, q.question_id, q.internal_field, "count");
      map.run("m2", id, q.question_id, q.question_id, q.internal_field, "garage");
    }, at: screen("part-choice"), type: async win => { const field = win.page.locator('[data-insp-entry]:visible [aria-label="Saves to"]').first(); await field.fill("flow_field"); await field.blur(); },
    press: saveScreen, sends: /^PATCH \/sections\/[^/]+$/, read: w => w.sql("SELECT internal_field f FROM leadgen_section_answer_maps ORDER BY public_id").map(r => r.f), want: () => ["flow_field", "flow_field"], may: may(/^leadgen_section/) },
  { id: "delete-answer", words: "Delete choice, then Save", promise: "the answer goes with all its settings", source: "B046: the emoji setting goes with the answer", bench: ["B046"], code: ["ui-section-studio.ts «Delete choice»", "studio/workspace.ts «Delete»"], only: ["done"],
    before: async w => {
      const content = json(section(w, "part-choice")!.content_json), q = question(content), emoji = (glyph: string) => ({ kind: "emoji", emoji: glyph });
      q.choices = ["calm", "moody", "tired"].map(value => ({ label: value, value, analytics_id: value }));
      q.props = { ...q.props, dyn: { answer_media: { place: "left", size: "s", items: { calm: emoji("\u{1F34E}"), moody: emoji("\u{1F621}"), tired: emoji("\u{1F350}") } } } };
      delete q.look;
      w.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), w.ids.sections["part-choice"]!);
    }, at: screen("part-choice"), type: async win => {
      await win.page.frameLocator("#lg-studio-canvas-frame").locator('[data-lg-choice="moody"]').first().click();
      await win.page.locator('[data-choice-act="delete"]').first().evaluate(el => (el as unknown as { click(): void }).click());
    }, press: saveScreen, sends: /^PATCH \/sections\/[^/]+$/, read: w => { const q = question(json(section(w, "part-choice")!.content_json)); return { answers: q.choices.map((c: Obj) => c.value), pictures: Object.keys(q.props?.dyn?.answer_media?.items ?? {}) }; },
    want: () => ({ answers: ["calm", "tired"], pictures: ["calm", "tired"] }), may: may(/^leadgen_section/) },
  { id: "answer-leads-nowhere", words: "Save", promise: "an answer that leads to a deleted screen is refused, with the reason", source: "B017: refused with a reason, Checks names it", bench: ["B017"], code: ["ui-section-studio.ts PATCH :"], only: ["done"],
    before: async w => {
      const made = await w.api("POST", "/sections", { section_name: "Gone screen", activity: "Sample", vertical: "Sample", headline_text: "Gone", status: "active", content_json: { components: [{ type: "ContinueButton", question_id: "q_gone_next", props: { label: "Next" } }] } });
      const content = json(section(w, "part-choice")!.content_json), q = question(content);
      q.props = { ...q.props, dyn: { after_answer: { then: "go_to", go_to: { option_1: made.public_id } } } };
      w.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), w.ids.sections["part-choice"]!);
      w.db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(made.public_id);
    }, at: screen("part-choice"), type: async win => { await label(win).fill("Flow answer"); await label(win).blur(); }, press: saveScreen, sends: /^PATCH \/sections\/[^/]+$/,
    read: firstAnswer, want: () => "1 m", says: /screen|section|leads|next/i, may: may() },
  { id: "look-typed-then-save", words: "Save (look panel)", promise: "the number typed a moment before is stored at the first press", source: "B041: saved at the first press", code: [], only: ["done"],
    at: screen("part-button"), type: async win => {
      await win.page.locator('[data-outline-row="part"]').nth(1).click();
      await win.page.locator('[data-insp-tab-btn="Style"]:visible').first().click();
      await win.page.locator('[data-look-tab-toggle="box"]:visible').first().waitFor();
    }, press: async win => {
      // The number stands in its field, not left yet; Save is where the person sees it before the press.
      const save = win.page.locator("[data-look-save]:visible").first(), number = win.page.locator('[data-look-key="box.border.width"]:visible input').first();
      await number.scrollIntoViewIfNeeded();
      await number.click();
      await win.page.keyboard.press("ControlOrMeta+a");
      await win.page.keyboard.type("7");
      await save.scrollIntoViewIfNeeded();
      const box = (await save.boundingBox())!;
      await win.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }, sends: /^PATCH \/sections\/[^/]+$/, read: w => /"box\.border\.width[^"]*":7\b/.test(section(w, "part-button")!.content_json), want: () => true, may: may(/^leadgen_section/) },
  { id: "theme-look-save", words: "Save (look panel of a theme)", promise: "the number is stored; one typed while the save runs is stored with the next", source: `B128: both changes are stored; ${OVERLAP}`, code: ["ui-theme-manager.ts PATCH /themes/:"],
    at: () => "/admin/leadgen/themes", type: async win => {
      await win.page.locator('[data-insp-screen="part-defaults"]').click();
      await win.page.locator('[data-insp-tab-btn="Answers"]:visible').first().click();
      const kind = win.page.locator('[data-look-kind="answer_card"]');
      await kind.locator("[data-look-kind-toggle]").click();
      await lookNumber(win, "box.border.width").fill("2");
      await lookNumber(win, "box.border.width").blur();
    }, press: async win => { await win.page.locator('[data-look-kind="answer_card"] [data-look-save]').click(); }, sends: /^PATCH \/themes\/[^/]+$/,
    read: w => cardLook(w)["box.border.width"], want: () => 2, may: may(/^kv\/lg-funnel-themes/), typed: win => lookNumber(win, "box.border.width").inputValue(),
    holds: /^POST \/looks\/plan|^PATCH \/themes\//,
    during: { do: async win => { await lookNumber(win, "box.pad.top").fill("12"); await lookNumber(win, "box.pad.top").blur(); }, read: w => cardLook(w)["box.pad.top"], want: () => 12 } },
  { id: "whole-funnel-look", words: "Use for whole funnel", promise: "the funnel holds this look, after a question; the other funnel stays", source: "the words; contract section 6 rule 2: each value is stored once", code: ["inspector/studio-records.ts «Use for whole funnel»", "inspector/studio-records.ts POST /dyn/r6-m02/funnel-look"],
    at: w => `${screen("part-button")(w)}&funnel=${w.ids.funnel}`, type: async win => { await win.page.locator('[data-outline-row="part"]').nth(1).click(); await win.page.locator('[data-insp-tab-btn="Style"]:visible').first().click(); await win.page.locator('[data-insp-entry="part-button"] [data-insp-option="Soft"]:visible').first().click(); },
    press: async win => { await win.page.locator('[data-insp-action="look-funnel-default"]:visible').first().click(); }, sends: /^POST \/dyn\/r6-m02\/funnel-look|^PUT \/dyn\/r6-m02\/part-looks|^PUT \/funnels\/[^/]+\/theme/, asks: /button in/i,
    read: w => ({ "this funnel is Soft": /"soft"/.test(funnel(w, w.ids.funnel)!.theme_json), "the other funnel": /"soft"/.test(funnel(w, w.ids.second)!.theme_json ?? "") }),
    want: () => ({ "this funnel is Soft": true, "the other funnel": false }), may: may(/^leadgen_section/, /^leadgen_funnels\/1\//, AREA) },
  { id: "move-into-foldout", words: "Move into a group, then Save", promise: "the text folds with the fold-out", source: "B016, B174: it folds, or a word says why not", bench: ["B016", "B174"], code: [], only: ["done"],
    before: async w => {
      await own(w, "part-foldout", content => { content.components.find((c: Obj) => c.children).children = []; content.components.splice(1, 0, { type: "TextBlock", question_id: "q_flow_text", props: { role: "body", text: "Flow words" } }); });
      await live(w);
    }, at: screen("part-foldout"), type: async win => {
      const row = win.page.locator('[data-outline-qid="q_flow_text"]').first();
      await row.locator("[data-outline-row]").first().click();
      await row.locator("summary").first().click();
      const pick = row.locator("[data-outline-move-into]").first(), options = await pick.locator("option").evaluateAll(all => all.map(o => (o as unknown as { value: string }).value));
      await pick.selectOption(options.filter(Boolean)[0]!);
    }, press: saveScreen, sends: /^PATCH \/sections\/[^/]+$/,
    read: w => JSON.stringify(json(section(w, "part-foldout")!.content_json).components.filter((c: Obj) => c.children)).includes("q_flow_text"), want: () => true, may: may(/^leadgen_section/),
    visits: true, shows: async win => ({ "Flow words are on the page": await win.page.getByText("Flow words").count() > 0, "open before a tap": await win.page.getByText("Flow words").first().isVisible() }), shown: () => ({ "Flow words are on the page": true, "open before a tap": false }) },
  { id: "undo-typed", words: "Undo", promise: "the last change is gone and nothing is sent", source: "the words", code: ["studio/workspace.ts «Undo»"], only: ["done"],
    at: screen("part-choice"), type: async win => { await label(win).fill("Flow answer"); await label(win).blur(); }, press: async win => {
      await win.page.locator('summary:has-text("⋯"):visible').first().click();
      await win.page.locator('[data-studio-act="undo"]:visible').click();
    }, sends: null, read: firstAnswer, want: () => "1 m", may: may(), shows: win => label(win).inputValue(), shown: () => "1 m" },
  { id: "delete-asked-field", words: "Delete, then Save", promise: "the check before publishing names the rule that asks the deleted question", source: "B133: the check names the rule", bench: ["B133"], code: ["studio/outline.ts «Delete»"], only: ["done"],
    before: async w => {
      await ready(w);
      await w.api("POST", `/quotes/${w.ids.quote}/routing-rules`, { rule_name: "Flow rule", conditions: { groups: [{ field: question(json(section(w, "part-choice")!.content_json)).internal_field, op: "eq", value: "option_1" }] }, target_funnel_id: funnel(w, w.ids.second)!.id });
    }, at: screen("part-choice"), type: async win => {
      const row = win.page.locator('[data-outline-qid="q_allparts_3"]').first();
      await row.locator("summary").first().click();
      await row.locator('[data-outline-act="delete"]').first().click();
    }, press: saveScreen, sends: /^PATCH \/sections\/[^/]+$/, read: w => question(json(section(w, "part-choice")!.content_json)) === undefined, want: () => true, may: may(/^leadgen_section/),
    shows: async (_, w) => JSON.stringify((await w.api("GET", `/quotes/${w.ids.quote}/activation`)).activation_preflight).includes("Flow rule"), shown: () => true },

  { id: "add-product", words: "Add product, then Save offer", promise: "a product whose kind went to One-time and back is stored as a subscription", source: "B147: saved without touching the period", bench: ["B147"], code: ["dynamic/l8/ui-offers.ts «Save offer»"], only: ["done"],
    at: () => "/admin/leadgen/dyn/l8/offers/new", type: async win => {
      await win.page.locator('[name="offer_name"]').fill("Flow offer");
      await win.page.locator('[data-l8-action="add-product"]').click();
      const card = win.page.locator("[data-l8-product]").last();
      await card.locator('[name="product_name"]').fill("Flow product");
      await card.locator('[name="regular"]').fill("9.00");
      for (const kind of ["one_time", "subscription"]) await card.locator('[name="kind"]').selectOption(kind);
      await card.locator("details").first().evaluate(el => { (el as unknown as { open: boolean }).open = true; });
      await card.locator('[name="provider_ref"]').fill("price_flow");
    }, press: async win => { await win.page.locator("button:visible", { hasText: /^Save offer$/ }).click(); }, sends: /^(POST|PUT|PATCH) \/dyn\/l8\/offers/,
    read: w => w.sql("SELECT * FROM leadgen_dyn_products").filter(r => r.name === "Flow product").map(r => r.kind), want: () => ["subscription"], may: may(/^leadgen_dyn_/) },

  // The themes and the funnel's own settings --------------------------------------------------------------------------------
  { id: "theme-values", words: "Save", promise: "every changed theme value is stored at the first press", source: "B053: all stored, or the true reason", code: ["quotes-tabs/themes.ts PUT :"], only: ["done"],
    before: async w => { await w.api("PUT", `/funnels/${w.ids.funnel}/theme`, { theme_json: { palette: { accent: "#c2571a" } } }); },
    at: w => quote(w, "themes"), type: async win => {
      await win.page.locator('[data-theme-key="button_defaults.min_height_px"]:visible').first().fill("57");
      for (const [path, role] of ROLES) await win.page.locator(`[data-role-pick-for="theme:${path}"][data-role-pick="${role}"]:visible`).first().click();
    }, press: topSave, sends: /^PUT \/funnels\/[^/]+\/theme|^PUT \/variants/,
    read: w => { const t = json(funnel(w, w.ids.funnel)!.theme_json); return Object.fromEntries([...ROLES, ["button_defaults.min_height_px", 57] as const].map(([path]) => [path, path.split(".").reduce((o: any, k) => o?.[k], t) ?? null])); },
    want: () => Object.fromEntries([...ROLES, ["button_defaults.min_height_px", 57]]), may: may(/^leadgen_funnel(s|_variants)\//) },
  { id: "switch-on-page-logo", words: "Publish anyway", promise: "the visitor page is live and shows no note meant for the editor", source: "B171: nothing where the logo would be", bench: ["B171"], code: ["quotes-tabs/funnel.ts PUT /quotes/:/activation/:", "quotes-tabs/activation.ts «Save»"],
    before: async w => {
      await ready(w);
      await w.api("PUT", `/funnels/${w.ids.funnel}/theme`, { theme_json: {} });
      await w.api("PUT", `/funnels/${w.ids.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", header: { enabled: true, logo_source: "site" } } });
    }, at: w => quote(w, "activation"),
    press: async win => {
      await win.page.locator("[data-site-slug]").fill("one");
      await win.page.locator("[data-site-enabled]").check();
      await win.page.locator("[data-save-activation]").click();
      await win.page.locator("[data-publish-anyway]").click({ timeout: 3_000 });
    }, sends: /^PUT \/quotes\/[^/]+\/activation\//, read: w => w.sql("SELECT enabled FROM leadgen_site_quotes WHERE enabled = 1").length, want: () => 1, may: may(/^leadgen_site_quotes\//, /^leadgen_quotes\//),
    visits: true, shows: async win => (await win.page.evaluate("document.body.innerText") as string).match(/[^\n]*(No logo|Site settings|set it in)[^\n]*/gi) ?? [], shown: () => [] },
  { id: "open-quote", words: "Edit", promise: "opens the editor of the approved picture: its five tabs and the way back", source: "design/prototype/proto-1280-quote.png; B020", bench: ["B020"], code: [],
    at: () => "/admin/leadgen/quotes", press: async win => { await win.page.locator('tr:has-text("All parts") >> text=/^Edit$/').first().click(); await win.page.waitForLoadState(); }, sends: null, read: () => null, want: () => null, may: may(),
    shows: async win => ({ tabs: await win.page.locator(".lg-qtab:visible").allInnerTexts(), "way back": await win.page.getByRole("link", { name: /Quotes/ }).filter({ visible: true }).count() > 0 }), shown: () => ({ tabs: ["Screens", "Look", "Logic", "Data", "Launch"], "way back": true }) },

  { id: "progress-in-new-funnel", words: "Add › In-page progress, then Save", promise: "the visitor page shows no name that only the editor knows", source: "B142; contract 27.7 item 23: no stray editor marker", code: [], only: ["done"],
    // A funnel as a person starts it: one screen with a name of its own, no progress settings.
    before: async w => {
      const made = await w.api("POST", "/sections", { section_name: "Editor only name", activity: "Sample", vertical: "Sample", headline_text: "Your plan", status: "active",
        content_json: { components: [{ type: "QuestionHeadline", question_id: "q_new_title", bind: "section_headline" }, { type: "ContinueButton", question_id: "q_new_next", props: { label: "Next" } }] } });
      const next = await w.api("POST", "/quotes", { quote_name: "New funnel", funnel_name: "New funnel", activity: "Sample", verticals: ["Sample"], status: "active" });
      await w.api("PUT", `/quotes/${next.public_id}/shared-page`, { slots: [{ kind: "fixed", section_id: made.public_id }] });
      await w.api("PUT", `/variants/${next.funnels[0].variants[0].public_id}`, { pages: [{ name: "two", slots: [{ kind: "fixed", section_id: w.ids.sections["part-text"] }] }] });
      await w.api("PUT", `/quotes/${next.public_id}/activation/${SITE}`, { enabled: true, slug: "one" });
      NEW.set(w, { section: made.public_id, quote: next.public_id });
    }, at: w => `/admin/leadgen/sections/${NEW.get(w)!.section}/edit?quote_id=${NEW.get(w)!.quote}`, type: win => addPart(win, "in-page-progress"), press: saveScreen, sends: /^PATCH \/sections\/[^/]+$/,
    read: w => /InPageProgress/.test(w.sql("SELECT content_json FROM leadgen_sections WHERE public_id = ?", NEW.get(w)!.section)[0]!.content_json), want: () => true, may: may(/^leadgen_section/),
    visits: true, shows: async win => (await seen(win)).filter(t => t.includes("Editor only name")), shown: () => [] },
  { id: "version-names", words: "Save flow settings (names of the A/B versions)", promise: "the report calls each version by the name typed for it, and no two versions the same", source: "B132: the report shows the typed names", bench: ["B132"], code: [], only: ["done"],
    before: async w => {
      await halves(w);
      const day = new Date().toISOString().slice(0, 10), put = w.db.prepare(`INSERT INTO leadgen_analytics_quote (quote_public_id, funnel_id, funnel_name, funnel_variant_id, variant_label, date, visits, completions) VALUES (?, ?, 'All parts', ?, ?, ?, ?, 5)`);
      w.sql("SELECT v.public_id id, v.variant_label label FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.id", w.ids.funnel).forEach((v, i) => put.run(w.ids.quote, w.ids.funnel, v.id, v.label, day, 40 + i));
    }, at: w => quote(w, "ab"), type: async win => { await inner(win, "Names"); await win.page.locator('[name="ab_name"]:visible').first().fill("Flow name"); }, press: async win => { await win.page.locator("[data-l12-save]:visible").click(); }, sends: /^PUT \/dyn\/l12\/flow/,
    read: w => (area(w, "flow").ab_names ?? []).map((n: Obj) => n.name), want: () => ["Flow name"], may: may(AREA),
    shows: async (win, w) => {
      await win.page.locator('[data-tab="analytics"]').click();
      await quiet(win, w);
      const report = await win.page.locator('[data-panel="analytics"]').innerText();
      return { "the typed name": report.includes("Flow name"), "“Version A” at most once": (report.match(/Version A\b/g) ?? []).length <= 1 };
    }, shown: () => ({ "the typed name": true, "“Version A” at most once": true }) },

  // Parts added and left as they are: nothing the person did not type may stand on the visitor page ---------------------------
  ...Object.entries(EMPTY).map(([part, [words, bench]]): Line => ({ id: `add-${part}`, words: `Add › ${words}, then Save`, promise: "the part stands before the button, and the page shows nothing the person did not type",
    source: "contract 27.7 item 23: no sample words, no stray editor marker; B012: lands before Continue", bench, code: [], only: ["done"],
    before: async w => { await own(w, "part-text", () => {}); await live(w); EMPTY_BEFORE.set(w, await seen(await w.visit())); },
    at: screen("part-text"), type: win => addPart(win, part), press: saveScreen, sends: /^PATCH \/sections\/[^/]+$/,
    read: w => { const types = json(section(w, "part-text")!.content_json).components as Obj[], button = types.findIndex(c => c.type === "ContinueButton"); return { parts: types.length, "before the button": button === types.length - 1 }; },
    want: () => ({ parts: 4, "before the button": true }), may: may(/^leadgen_section/),
    visits: true, shows: async (win, w) => { const had = EMPTY_BEFORE.get(w)!; return (await seen(win)).filter(t => !had.includes(t)); }, shown: () => [] })),
];

/** What turns visitors or money: these lines also run on their own (dyn-look-flow-money.test.ts). */
export const MONEY = ["save-version-lander", "save-version-lander-in-test", "delete-version", "start-crossed-by-delete", "save-shares", "start-after-shares", "shares-while-start", "ab-template-arm", "board-add-version", "ab-badge", "second-funnel-test", "start-test", "stop-test", "publish", "publish-no-way-on", "make-draft", "deactivate-site"];
