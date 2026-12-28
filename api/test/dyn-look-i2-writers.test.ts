// Rule test R-h (CONTRACT §6 rule 4: "S2 routes every call through one decision function"; X19: "§6 rule 4 says
// 'every' path"): EVERY writer of a stored engine input refuses a save that would switch a served funnel's engine.
// (a) The writer list is rebuilt at test time by the search of state/S2/fix1d-greps.md item 2 (SQL writes to the engine
//     input tables, and the saved-theme store writes), keyed by file + enclosing function. Every write found must sit in
//     WRITERS, and every WRITERS entry must still be found.
// (b) Each guarded route, driven through the real admin router on a classic served funnel of the production-config
//     fixture with a change that would switch its engine: 409 with the guard's refusal, and every stored engine input
//     (rows with updated_at, the saved-theme store) unchanged.
// Planted: the guard call taken out of one route turns its case red; a new write line to an engine-input table is red
// until classified.
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { stateToken } from "../src/admin/leadgen/looks-move/token";
import { DYN_THEME, PLAIN_THEME, findWrites, storedInputs, themeRecords, world, type Row, type World } from "./helpers/dyn-look-i2-writers";

type Class = "guarded route" | "new rows only" | "column the engine never reads" | "guarded by another rule" | "script";
const G = "guarded route", NEW = "new rows only", COL = "column the engine never reads", OTHER = "guarded by another rule";
const A = "admin/leadgen/", Q = A + "quotes-handlers.ts::", F = A + "frame-handlers.ts::", S = A + "sections-handlers.ts::";
const P = "public/leadgen/dynamic/";
// key → [class, route (guarded) or reason]. A route is "METHOD /path" under /api/admin/leadgen.
const WRITERS: Record<string, [Class, string]> = {
  [A + "dynamic/l1/variables-routes.ts::putVariables"]: [G, "PUT /dyn/l1/variables"],
  [A + "dynamic/l11/routes.ts::putConnectors"]: [G, "PUT /dyn/l11/quotes/:quote/connectors"],
  [A + "dynamic/l12/flow-routes.ts::putFlow"]: [G, "PUT /dyn/l12/flow"],
  [A + "dynamic/l6/progress-handlers.ts::handler"]: [G, "PUT /dyn/l6/progress"],
  [A + "dynamic/l7/new-popup-handler.ts::handler"]: [G, "POST /dyn/l7/new-popup/remove"],
  [A + "dynamic/l7/settings-handlers.ts::handler"]: [G, "PUT /dyn/l7/settings"],
  [A + "looks-header/settings.ts::handler"]: [OTHER, "F6: headerDisplayModeIssues refuses classic funnels before engineSwitchRefusal; guard called too"],
  [F + "putFunnelFrameHandler"]: [G, "PUT /funnels/:id/frame"],
  [F + "putFunnelThemeHandler"]: [G, "PUT /funnels/:id/theme"],
  [F + "putFunnelOwnDyn"]: [OTHER, "the funnel's own dyn groups never decide the engine (C-37), the rest of theme_json is kept; guard called too"],
  [F + "frameTemplateVersionBump"]: [COL, "content_version: a cache counter"],
  [F + "createFrameTemplateHandler"]: [NEW, "a new template, used by no funnel"],
  [F + "updateFrameTemplateHandler"]: [G, "PATCH /frame-template-records/:id"],
  [F + "duplicateFrameTemplateHandler"]: [NEW, "a new template, used by no funnel"],
  [F + "setDefaultFrameTemplateHandler"]: [COL, "is_default: the engine never reads it"],
  [F + "deleteFrameTemplateHandler"]: [G, "DELETE /frame-template-records/:id"],
  [F + "applyFrameTemplateToVariant"]: [G, "POST /funnels/:id/apply-template (version)"],
  [F + "applyFrameTemplateToFunnelHandler"]: [G, "POST /funnels/:id/apply-template"],
  [F + "undoTemplateApply"]: [G, "POST /funnels/:id/apply-template (undo)"],
  [A + "offers-handlers.ts::auctionClickScriptBump"]: [COL, "content_version: a cache counter"],
  [Q + "createQuoteHandler"]: [NEW, "a new quote and funnel"],
  [Q + "patchQuoteHandler"]: [G, "PATCH /quotes/:id"],
  [Q + "copyQuote"]: [NEW, "a new quote (copy)"],
  [Q + "createQuoteFunnelHandler"]: [NEW, "a new funnel"],
  [Q + "patchFunnelHandler"]: [G, "PATCH /funnels/:id"],
  [Q + "deleteFunnelHandler"]: [OTHER, "the funnel goes away: no page to keep"],
  [Q + "duplicateFunnelHandler"]: [NEW, "a new funnel (copy)"],
  [Q + "reorderQuoteFunnelsHandler"]: [COL, "display_order"],
  [Q + "bumpQuoteActiveVariants"]: [COL, "content_version: a cache counter"],
  [Q + "guardSharedPage"]: [OTHER, "T228 transactional guard. A stale placement attempts a NULL public_id and aborts the batch."],
  [Q + "createSharedPage"]: [G, "POST /quotes/:id/shared-page"],
  [Q + "updateSharedPage"]: [G, "PUT /quotes/:id/shared-page"],
  [Q + "deleteSharedPageHandler"]: [G, "DELETE /quotes/:id/shared-page"],
  [Q + "createVariantUnderFunnel"]: [G, "POST /funnels/:id/variants"], // U3 (also POST /quotes/:id/variants)
  [Q + "pushSectionPageWrapStatements"]: [G, "PUT /variants/:id (pages)"],
  [Q + "pushPageCloneStatements"]: [G, "POST /variants/:id/fork"], // also copyQuote / duplicateFunnelHandler: new rows
  [Q + "insertPage"]: [G, "POST /funnels/:id/place-section"],
  [Q + "insertFixedSlot"]: [G, "POST /funnels/:id/place-section"],
  [Q + "pushLibraryPlacement"]: [G, "POST /funnels/:id/place-section"],
  [Q + "putVariant"]: [G, "PUT /variants/:id"], // its page rename before the guard writes a name only (never read)
  [Q + "putFunnelTrafficHandler"]: [COL, "traffic_allocation_bp: the share of visitors, not what a page is drawn with"],
  [Q + "forkVariant"]: [G, "POST /variants/:id/fork"],
  [Q + "deleteVariantHandler"]: [G, "DELETE /variants/:id"],
  [Q + "bumpVariantContentVersionStatement"]: [COL, "content_version: a cache counter"],
  [Q + "activeVariantVersionBump"]: [COL, "content_version: a cache counter"],
  [S + "dynamicSectionWrites"]: [G, "PATCH /sections/:id"], // also createSectionHandler / prepareSectionDuplicate: new rows
  [S + "createSectionHandler"]: [NEW, "a new section, placed nowhere"],
  [S + "patchSectionHandler"]: [G, "PATCH /sections/:id"],
  [S + "deleteSectionHandler"]: [OTHER, "deletes only a section no funnel uses (unusedSectionSql)"],
  [S + "prepareSectionDuplicate"]: [NEW, "a new section (copy)"],
  [S + "commitSectionSwap"]: [OTHER, "puts an exact copy in the section's place (same engine inputs); guard called too"],
  [A + "themes-handlers.ts::createThemeHandler"]: [G, "POST /themes"], // U4
  [A + "themes-handlers.ts::updateThemeHandler"]: [G, "PATCH /themes/:id"],
  [A + "themes-handlers.ts::deleteThemeHandler"]: [OTHER, "refused while any funnel references the theme"],
  [P + "l1/clone.ts::(top level)"]: [NEW, "quote copy clone step"],
  [P + "l11/server/clone.ts::onQuoteCopy"]: [NEW, "quote copy clone step"],
  [P + "l12/clone.ts::onQuoteCopy"]: [NEW, "quote copy clone step"],
  [P + "l4/clone.ts::onQuoteCopy"]: [NEW, "quote copy clone step"],
  [P + "l6/clone.ts::(top level)"]: [NEW, "quote copy clone step"],
  [P + "l6/clone.ts::onQuoteCopy"]: [NEW, "quote copy clone step"],
  [P + "l7/clone.ts::onQuoteCopy"]: [NEW, "quote copy clone step"],
  [P + "r6-m02/index.ts::onQuoteCopy"]: [NEW, "quote copy clone step"],
  [P + "r6-m02/routes.ts::handler"]: [G, "PUT /dyn/r6-m02/part-looks"],
  [P + "r6-p12/timer-links.ts::handler"]: [OTHER, "needs a stored timer, which already puts the page on the newer engine; adds only; guard called too"],
  [P + "r6-p14/flow.ts::patchRegistrationFlow"]: [G, "PATCH /dyn/r6-p14/flow"],
  [P + "r6-p15/board-ab-server.ts::patchAb"]: [G, "PATCH /dyn/r6-p15/funnels/:id/ab"], // U1 (its ab_editor area is not registered)
  [P + "r6-p15/board-ab-server.ts::patchLander"]: [COL, "lander_hero_media_url"],
  [P + "r6-p15/check-preference.ts::checkPreference"]: [COL, "area check_preferences is not registered"],
  [P + "r6-p16/connector-field.ts::saveConnectorField"]: [OTHER, "edits one field of a stored connection (404 when none): the area's presence, which the engine reads, never changes; I2 'quote connector field PATCH (dyn r6-p16, unguarded)' proves both engines stay the same (S0 12-18; lead 23:30Z)"],
  ["public/leadgen/look/engine.ts::writeEngineMarker"]: [OTHER, "the engine marker: written only by the guard and F5"],
  ["scripts/capture-p3a-presplit.ts::seedSection"]: ["script", "one-off capture script"],
  ["scripts/leadgen-rework-migration-report.ts::insertFixtureSection"]: ["script", "one-off report script"],
};

describe("R-h (a) the writer list, rebuilt by search", () => {
  it("every write to a stored engine input is classified, and every entry is still found", () => {
    const writes = findWrites(join(import.meta.dirname, "..", "src"));
    const keys = [...new Set(writes.map(w => w.key))];
    const byClass = Object.entries(WRITERS).reduce<Record<string, number>>((n, [key, [cls]]) =>
      ({ ...n, [cls]: (n[cls] ?? 0) + writes.filter(w => w.key === key).length }), {});
    console.info(`R-h writers: ${writes.length} lines (${writes.filter(w => w.kind === "sql").length} SQL + `
      + `${writes.filter(w => w.kind === "theme store").length} theme store) in ${keys.length} functions; by class ${JSON.stringify(byClass)}`);
    expect(keys.filter(key => !WRITERS[key]).map(key => key + " :" + writes.filter(w => w.key === key).map(w => w.line)),
      "unclassified writers").toEqual([]);
    expect(Object.keys(WRITERS).filter(key => !keys.includes(key)), "stale entries").toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
let w: World;
let older: { id: number; publicId: string; url: string };
const MOTION = { speed: "quick", enter: "fade_up", screen: "fade", selected: "filled", reduce: true };
const NEWER_SECTION = { dyn: { reveal: { reveal: "one_by_one" } } };
const parse = (text: unknown) => (typeof text === "string" && text !== "" ? JSON.parse(text) : null);
const one = (sql: string, ...binds: unknown[]) => w.db.prepare(sql).get(...binds as never[]) as Row;
const run = (sql: string, ...binds: unknown[]) => w.db.prepare(sql).run(...binds as never[]);
const quote = () => one("SELECT q.* FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id WHERE f.id = ?", older.id);
const version = () => one("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY variant_label, id LIMIT 1", older.id);
const screen = () => one(`SELECT s.* FROM leadgen_funnel_variant_sections fvs JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id
  JOIN leadgen_sections s ON s.id = fvs.section_id WHERE v.funnel_id = ? AND v.status = 'active' ORDER BY fvs.page_id, fvs.slot_id, fvs.id LIMIT 1`, older.id);
const setRow = (table: string, id: number, column: string, value: unknown) => run(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, value, id);
const firstFrame = () => one("SELECT frame_json FROM leadgen_frame_templates ORDER BY id LIMIT 1").frame_json as string;
function template(tag: string, lane: boolean): number {
  const publicId = "lgft_" + tag.padEnd(26, "0");
  const frame = lane ? JSON.stringify({ ...parse(firstFrame()), progress: { style: "dyn_sections" } }) : firstFrame();
  run("INSERT INTO leadgen_frame_templates (public_id, name, frame_json) VALUES (?, ?, ?)", publicId, "R-h " + tag, frame);
  return one("SELECT id FROM leadgen_frame_templates WHERE public_id = ?", publicId).id;
}
// The funnel's own frame without progress settings (a template's progress style then shows), drawn by no template.
function framedByTemplates() {
  const { progress: _, ...frame } = parse(one("SELECT frame_config_json FROM leadgen_funnels WHERE id = ?", older.id).frame_config_json) ?? {};
  setRow("leadgen_funnels", older.id, "frame_config_json", JSON.stringify(frame));
  setRow("leadgen_funnels", older.id, "frame_template_id", null);
  run("UPDATE leadgen_funnel_variants SET frame_template_id = NULL WHERE funnel_id = ?", older.id);
  run("DELETE FROM leadgen_quote_default_template WHERE quote_public_id = ?", quote().public_id);
}
async function librarySection(extra: Row): Promise<string> {
  const s = screen();
  const reply = await w.call("POST", "/sections", { section_name: "R-h library", activity: s.activity, vertical: s.vertical,
    headline_text: s.headline_text, content_json: s.content_json, continue_mode: s.continue_mode, ...extra });
  expect(reply.status, JSON.stringify(reply.json).slice(0, 300)).toBe(201);
  return reply.json.public_id as string;
}
function versionCopy(tag: string, label: string, status: string, themeId: string): Row {
  const v = version();
  const cols = (w.db.prepare("PRAGMA table_info(leadgen_funnel_variants)").all() as Row[]).map(c => c.name as string)
    .filter(n => !["id", "public_id", "variant_label", "status", "frame_overrides_json"].includes(n)).join(", ");
  run(`INSERT INTO leadgen_funnel_variants (public_id, variant_label, status, frame_overrides_json, ${cols})
    SELECT ?, ?, ?, ?, ${cols} FROM leadgen_funnel_variants WHERE id = ?`, "lgn_" + tag.padEnd(26, "0"), label, status,
  JSON.stringify({ ...parse(v.frame_overrides_json), theme_id: themeId }), v.id);
  const copy = one("SELECT * FROM leadgen_funnel_variants WHERE public_id = ?", "lgn_" + tag.padEnd(26, "0"));
  run(`INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) SELECT ?, section_id,
    ROW_NUMBER() OVER (ORDER BY page_id, slot_id, id) - 1 FROM leadgen_funnel_variant_sections WHERE variant_id = ?`, copy.id, v.id);
  return copy;
}
const runningTest = () => run(`INSERT INTO leadgen_funnel_ab_tests (public_id, funnel_id, name, revision, status, started_at)
  VALUES (?, ?, 'R-h test', 1, 'running', 0)`, "lgx_" + "RHTEST".padEnd(26, "0"), older.id);
function sharedPage(sectionId: number | null) {
  const q = quote();
  run("DELETE FROM leadgen_funnel_page_slots WHERE page_id IN (SELECT id FROM leadgen_funnel_pages WHERE quote_id = ?)", q.id);
  run("DELETE FROM leadgen_funnel_variant_sections WHERE quote_id = ?", q.id);
  run("DELETE FROM leadgen_funnel_pages WHERE quote_id = ?", q.id);
  if (sectionId === null) return;
  run("INSERT INTO leadgen_funnel_pages (public_id, quote_id, position, name) VALUES (?, ?, 0, NULL)", "lgpg_" + "RHSHARED".padEnd(26, "0"), q.id);
  const page = one("SELECT id FROM leadgen_funnel_pages WHERE public_id = ?", "lgpg_" + "RHSHARED".padEnd(26, "0"));
  run("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position, page_id) VALUES (?, ?, 0, ?)", q.id, sectionId, page.id);
}
const area = (name: string, json: unknown) => run("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)",
  quote().id, name, JSON.stringify(json));
const sectionId = async (extra: Row) => one("SELECT id FROM leadgen_sections WHERE public_id = ?", await librarySection(extra)).id as number;
// The version's pages as the board sends them back (each slot fixed); placements go through ON DELETE CASCADE, as on D1.
function boardPages(): Row[] {
  (w.db.exec as (sql: string) => void)("PRAGMA foreign_keys = ON");
  return (w.db.prepare("SELECT * FROM leadgen_funnel_pages WHERE variant_id = ? ORDER BY position, id").all(version().id) as Row[]).map(page => ({
    page_id: page.public_id, name: page.name, slots: (w.db.prepare("SELECT id FROM leadgen_funnel_page_slots WHERE page_id = ? ORDER BY position, id")
      .all(page.id) as Row[]).map(slot => ({ kind: "fixed", section_id: one(`SELECT s.public_id FROM leadgen_funnel_variant_sections fvs
        JOIN leadgen_sections s ON s.id = fvs.section_id WHERE fvs.slot_id = ? ORDER BY fvs.id`, slot.id).public_id })) }));
}
const CONNECTOR = { id: "00000000-0000-4000-8000-000000000016", name: "R-h Amplitude", kind: "web", preset: "amplitude",
  web: { method: "POST", url: "https://collector.example.test/x", body: "json", headers: [] } };

// One case per guarded route: [route as in WRITERS, set-up (may return the request), engine before the save].
type Case = [route: string, from: "older" | "newer" | "no page", save: () => Promise<{ status: number; json: Row }>];
const fid = () => older.publicId;
const CASES: Case[] = [
  ["PUT /dyn/l1/variables", "older", () => w.call("PUT", "/dyn/l1/variables?quote_id=" + quote().public_id, { v: 1, calcs: [], samples: {},
    timers: [{ id: "t10", label: "R-h countdown", start: screen().public_id, seconds: 10 }] })],
  ["PUT /dyn/l11/quotes/:quote/connectors", "older", () => w.call("PUT", "/dyn/l11/quotes/" + quote().public_id + "/connectors", { v: 1,
    connectors: [{ ...CONNECTOR, preset: undefined, name: "R-h partner" }], plan: [{ moment: "screen_seen", cells: [{
      key: "00000000-0000-4000-8000-000000000013", connector_id: CONNECTOR.id, event: "arrival", rules: {}, fields: [] }] }] })],
  ["PUT /dyn/l12/flow", "older", () => w.call("PUT", "/dyn/l12/flow?quote_id=" + quote().public_id, { v: 1, remember: { days: 30 } })],
  ["PUT /dyn/l6/progress", "older", () => w.call("PUT", "/dyn/l6/progress?quote=" + quote().public_id,
    { counter: { place: "header", format: "number", total: 12, start_offset: 0, hide_on: [] } })],
  ["PUT /dyn/l7/settings", "newer", () => { area("popups", { rules: [], note: "stored by an older editor" });
    return w.call("PUT", "/dyn/l7/settings?quote=" + quote().public_id, { rules: [] }); }],
  ["POST /dyn/l7/new-popup/remove", "newer", () => {
    const popup = "lgs_00000000000000000000000NEW";
    run("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode) VALUES (?, 'New', 'quote_funnel', 'life', '', '{\"components\":[]}', 'popup')", popup);
    area("popups", { rules: [{ id: "menu-x", popup, trigger: { kind: "manual" }, where: [], once: false }] });
    return w.call("POST", "/dyn/l7/new-popup/remove", { quote: quote().public_id, popup }); }],
  ["PUT /funnels/:id/frame", "older", () => w.call("PUT", "/funnels/" + fid() + "/frame", { frame_config_json:
    { ...parse(one("SELECT frame_config_json FROM leadgen_funnels WHERE id = ?", older.id).frame_config_json), progress: { style: "dyn_sections" } } })],
  ["PUT /funnels/:id/theme", "older", () => w.call("PUT", "/funnels/" + fid() + "/theme", { theme_json: { theme_id: DYN_THEME } })],
  ["PATCH /frame-template-records/:id", "older", () => { framedByTemplates(); const id = template("RHPLAIN", false);
    setRow("leadgen_funnels", older.id, "frame_template_id", id);
    return w.call("PATCH", "/frame-template-records/" + id, { frame_json: { ...parse(firstFrame()), progress: { style: "dyn_sections" } } }); }],
  ["DELETE /frame-template-records/:id", "newer", () => { framedByTemplates(); const id = template("RHLANE", true);
    run("INSERT OR REPLACE INTO leadgen_quote_default_template (quote_public_id, frame_template_id) VALUES (?, ?)", quote().public_id, id);
    return w.call("DELETE", "/frame-template-records/" + id); }],
  ["POST /funnels/:id/apply-template (version)", "older", () => { framedByTemplates();
    return w.call("POST", "/funnels/" + fid() + "/apply-template", { scope: "variant", variant_id: version().public_id, template_id: template("RHLANE", true) }); }],
  ["POST /funnels/:id/apply-template", "older", () => { framedByTemplates();
    return w.call("POST", "/funnels/" + fid() + "/apply-template", { template_id: template("RHLANE", true) }); }],
  ["POST /funnels/:id/apply-template (undo)", "older", async () => { framedByTemplates();
    const now = one("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE id = ?", older.id);
    return w.call("POST", "/funnels/" + fid() + "/apply-template", { undo: { applied_template_id: null, looks: null,
      revision: stateToken(now.frame_config_json, now.theme_json ?? null), frame_template_id: template("RHLANE", true), frame_config_json: now.frame_config_json } }); }],
  ["PATCH /quotes/:id", "older", () => { framedByTemplates();
    return w.call("PATCH", "/quotes/" + quote().public_id, { default_template_id: template("RHLANE", true) }); }],
  ["PATCH /funnels/:id", "older", () => w.call("PATCH", "/funnels/" + fid(), { show_prior_answers: true })],
  ["POST /quotes/:id/shared-page", "older", async () => { const s = await librarySection(NEWER_SECTION); sharedPage(null);
    return w.call("POST", "/quotes/" + quote().public_id + "/shared-page", { sections: [{ section_id: s, position: 0 }] }); }],
  ["PUT /quotes/:id/shared-page", "older", async () => { const s = await librarySection(NEWER_SECTION);
    return w.call("PUT", "/quotes/" + quote().public_id + "/shared-page", { sections: [{ section_id: s, position: 0 }] }); }],
  ["DELETE /quotes/:id/shared-page", "newer", async () => { sharedPage(await sectionId(NEWER_SECTION));
    return w.call("DELETE", "/quotes/" + quote().public_id + "/shared-page"); }],
  // U3: the route adds an active version only to a funnel with none; this funnel's theme draws the new one with the newer engine.
  ["POST /funnels/:id/variants", "no page", () => { run("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE funnel_id = ?", older.id);
    setRow("leadgen_funnels", older.id, "theme_json", JSON.stringify({ theme_id: DYN_THEME }));
    // G2 (S2-T3w): the last archived version keeps its own plain theme, so it still draws with the classic engine (the
    // baseline); the new blank version has no theme of its own and would take the funnel's newer-engine one.
    run("UPDATE leadgen_funnel_variants SET frame_overrides_json = ? WHERE funnel_id = ?", JSON.stringify({ theme_id: PLAIN_THEME }), older.id);
    return w.call("POST", "/funnels/" + fid() + "/variants", {}); }],
  // G2 (S2-T3w): a theme or frame edit on a funnel with no active version is decided on its last archived version.
  ["PUT /funnels/:id/theme", "no page", () => { run("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE funnel_id = ?", older.id);
    return w.call("PUT", "/funnels/" + fid() + "/theme", { theme_json: { theme_id: DYN_THEME } }); }],
  ["PUT /funnels/:id/frame", "no page", () => { run("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE funnel_id = ?", older.id);
    return w.call("PUT", "/funnels/" + fid() + "/frame", { frame_config_json:
      { ...parse(one("SELECT frame_config_json FROM leadgen_funnels WHERE id = ?", older.id).frame_config_json), progress: { style: "dyn_sections" } } }); }],
  ["PUT /variants/:id (pages)", "older", async () => { const s = await librarySection(NEWER_SECTION);
    return w.call("PUT", "/variants/" + version().public_id, { pages: [...boardPages(), { name: null, slots: [{ kind: "fixed", section_id: s }] }] }); }],
  ["PUT /variants/:id", "older", () => { framedByTemplates();
    return w.call("PUT", "/variants/" + version().public_id, { frame_template_id: template("RHLANE", true) }); }],
  ["POST /variants/:id/fork", "older", () => { const source = versionCopy("RHF0RK", "Y", "archived", DYN_THEME); runningTest();
    return w.call("POST", "/variants/" + source.public_id + "/fork", {}); }],
  ["DELETE /variants/:id", "older", () => { versionCopy("RHDE1", "ZZ", "active", DYN_THEME);
    return w.call("DELETE", "/variants/" + version().public_id); }],
  ["POST /funnels/:id/place-section", "older", async () => { const s = await librarySection(NEWER_SECTION);
    return w.call("POST", "/funnels/" + fid() + "/place-section", { section_id: s, page: "new", as: "same" }); }],
  ["PATCH /sections/:id", "older", () => w.call("PATCH", "/sections/" + screen().public_id, NEWER_SECTION)],
  // U4: the funnel already names the id the new theme gets (an imported funnel), so the new record draws it.
  ["POST /themes", "older", () => { setRow("leadgen_funnels", older.id, "theme_json", JSON.stringify({ theme_id: "thm_r-h-writers" }));
    const { id: _, ...record } = themeRecords[DYN_THEME]!; return w.call("POST", "/themes", { ...record, name: "R-h writers" }); }],
  ["PATCH /themes/:id", "older", () => { setRow("leadgen_funnels", older.id, "theme_json", JSON.stringify({ theme_id: PLAIN_THEME }));
    return w.call("PATCH", "/themes/" + PLAIN_THEME, { dyn: { motion: MOTION } }); }],
  ["PUT /dyn/r6-m02/part-looks", "older", () => w.call("PUT", "/dyn/r6-m02/part-looks?quote=" + quote().public_id,
    { entry: "part-create-account", look: { "dyn.create_account.labels": "above" } })],
  ["PATCH /dyn/r6-p14/flow", "older", () => w.call("PATCH", "/dyn/r6-p14/flow?quote_id=" + quote().id + "&section=" + screen().public_id,
    { report_name: { before: null, after: "R-h report" } })],
  // U1: version B of a running A/B test (served beside A) gets a newer-engine saved theme.
  ["PATCH /dyn/r6-p15/funnels/:id/ab", "older", async () => { versionCopy("RHARMB", "ZZ", "active", PLAIN_THEME); runningTest();
    const view = (await w.call("GET", "/dyn/r6-p15/funnels/" + fid() + "/ab")).json;
    return w.call("PATCH", "/dyn/r6-p15/funnels/" + fid() + "/ab", { test: view.test, arm: view.arm,
      changes: { theme_id: DYN_THEME }, previous: { theme_id: view.theme_id } }); }],
];

// Each active version's visitor page, as "label engine" ("no page": none active). An A/B test serves every one.
async function served(): Promise<string> {
  const arms = w.db.prepare("SELECT public_id, variant_label FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY variant_label, id")
    .all(older.id) as Row[];
  const out: string[] = [];
  for (const arm of arms) out.push(arm.variant_label + " " + (await w.dynPage(older.url, arm.public_id) ? "newer" : "older"));
  return out.join(", ") || "no page";
}
// Runs one case on a fresh fixture copy: the set-up inside `save` runs first; the stored inputs and served pages are read
// just before its write request (set-up requests: section creation, reads).
async function check(from: Case[1], save: Case[2]): Promise<string[]> {
  w = world();
  const problems: string[] = [];
  const engine = async () => (await w.call("GET", "/funnels/" + older.publicId + "/engine")).json.dyn_engine ? "newer" : "older";
  let [before, pages] = ["", ""];
  const original = w.call;
  w.call = async (...args) => {
    if (!before && args[0] !== "GET" && !(args[0] === "POST" && args[1] === "/sections")) {
      if (from !== "no page" && await engine() !== from) problems.push(`set-up: the funnel is ${await engine()}, not ${from}`);
      [before, pages] = [storedInputs(w), await served()];
    }
    return original(...args);
  };
  const reply = await save().finally(() => { w.call = original; });
  if (reply.status !== 409) problems.push(`answered ${reply.status}, not 409: ${JSON.stringify(reply.json).slice(0, 160)}`);
  else if (!String(reply.json.error).startsWith("This save would switch the funnel's engine")) problems.push(`409 is not the guard's: ${JSON.stringify(reply.json).slice(0, 160)}`);
  else if (!(reply.json.funnels as string[]).includes(older.publicId)) problems.push("409 does not name the funnel");
  if (storedInputs(w) !== before) problems.push("stored engine inputs changed");
  const after = await served();
  if (after !== pages) problems.push(`served pages: ${pages} -> ${after}`);
  return problems;
}

describe("R-h (b) every guarded route refuses an engine switch on a served funnel", () => {
  beforeAll(async () => {
    w = world();
    // A served funnel (its quote's default on an enabled site page), as test/dyn-look-i2-engine.test.ts picks them.
    const rows = w.db.prepare(`SELECT DISTINCT f.id, f.public_id, d.hostname, sq.slug FROM leadgen_funnels f JOIN leadgen_quotes q ON q.default_funnel_id = f.id
      JOIN leadgen_site_quotes sq ON sq.quote_id = f.quote_id AND sq.enabled = 1 AND sq.slug IS NOT NULL
      JOIN domains d ON d.site_id = sq.site_id AND d.status = 'active'
      WHERE NOT EXISTS (SELECT 1 FROM leadgen_funnel_ab_tests t WHERE t.funnel_id = f.id AND t.status = 'running') ORDER BY f.id`).all() as Row[];
    for (const row of rows) {
      if ((await w.call("GET", "/funnels/" + row.public_id + "/engine")).json.dyn_engine === false) {
        older = { id: row.id, publicId: row.public_id, url: `https://${row.hostname}/lg/${row.slug}` };
        break;
      }
    }
    expect(older, "a classic served funnel").toBeTruthy();
    const routes = new Set(Object.values(WRITERS).filter(([cls]) => cls === G).map(([, route]) => route));
    expect([...routes].filter(route => !CASES.some(([r]) => r === route)), "guarded routes without a case").toEqual([]);
    console.info(`R-h routes driven: ${CASES.length}`);
  }, 120_000);

  it.each(CASES)("%s (%s before): 409 with the guard's refusal, nothing stored", async (route, from, save) => {
    const problems = await check(from, save);
    expect(problems, route).toEqual([]);
  }, 120_000);

  it("PUT /dyn/header-area/settings refuses a header on a served classic funnel before the generic guard", async () => {
    w = world();
    const section = await librarySection({
      display_mode: "header", status: "active", continue_mode: "button",
      content_json: { components: [{ type: "TextBlock", question_id: "text", props: { text: "R-h header" } }] },
    });
    const before = storedInputs(w);
    const pages = await served();
    expect(pages).toContain(" older");

    const reply = await w.call("PUT", "/dyn/header-area/settings?quote=" + quote().public_id, { section, slots: ["centre"] });
    expect(reply.status).toBe(409);
    expect(reply.json).toEqual({ error: "Move this funnel to the new engine before using a header section." });
    expect(storedInputs(w)).toBe(before);
    expect(await served()).toBe(pages);
  }, 120_000);

  // Planted (G2, S2-T3w): a baseline taken from the edited theme instead of the archived version's own. Here the archived
  // version has no theme of its own, so its engine IS the edited theme's: the decision lets the new version through, and
  // the check must report it.
  it("planted: a baseline taken from the edited theme does not refuse, and the check reports it", async () => {
    const problems = await check("no page", () => { run("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE funnel_id = ?", older.id);
      setRow("leadgen_funnels", older.id, "theme_json", JSON.stringify({ theme_id: DYN_THEME }));
      return w.call("POST", "/funnels/" + fid() + "/variants", {}); });
    expect(problems[0]).toMatch(/^answered 201, not 409/);
  }, 120_000);
});
