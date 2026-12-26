import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { checkQuoteProblems } from "../src/admin/leadgen/dynamic/check";
import { checkPanelScript, renderCheckPanel } from "../src/admin/leadgen/dynamic/check/panel";
import type { CheckFinding } from "../src/admin/leadgen/dynamic/check/traps";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, createDb, env as makeEnv, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Quote = Id & { quote_name: string; funnels: (Id & { variants: Id[] })[] };
type Row = Omit<CheckFinding, "level"> & { level: "ok" | "warning" | "block"; quote: string; quote_name: string; fix_url: string };
const api = "/api/admin/leadgen";
const next = { type: "ContinueButton", question_id: "next" };
const copy = { type: "TextBlock" as const, question_id: "copy", props: { text: "Welcome" } };
/** Another Studio screen with a tab Content of its own. */
const OTHER_SCREEN = "scr-offers-list";
const slot = (s: Id) => ({ kind: "fixed", section_id: s.public_id });
let db: SqliteDb, env: ReturnType<typeof makeEnv>, quote: Quote;

async function save<T = Id>(method: string, path: string, body: unknown) {
  const response = await admin.request(api + path, { method, headers: { "content-type": "application/json" },
    body: JSON.stringify(body) }, env);
  const text = await response.text();
  expect(response.ok, method + " " + path + " " + text.slice(0, 400)).toBe(true);
  return JSON.parse(text) as T;
}
function newQuote(quote_name: string) {
  return save<Quote>("POST", "/quotes", { quote_name, activity: "quote_funnel", verticals: ["finance"] });
}
function section(name: string, ...components: unknown[]) {
  return save("POST", "/sections", { section_name: name, headline_text: name, status: "active",
    activity: "quote_funnel", vertical: "finance", content_json: { components } });
}
function shared(s: Id) {
  return save("PUT", "/quotes/" + quote.public_id + "/shared-page", { slots: [slot(s)] });
}
function place(screens: Id[], owner = quote) {
  return save("PUT", "/variants/" + owner.funnels[0]!.variants[0]!.public_id, {
    pages: screens.map(s => ({ slots: [slot(s)] })),
  });
}
function theme(palette: Record<string, string>) {
  return save("PUT", "/funnels/" + quote.funnels[0]!.public_id + "/theme", { theme_json: { version: 1, palette } });
}
async function rows(s: Id, scope = "?scope=quotes") {
  const res = await admin.request(api + "/dyn/check/section/" + s.public_id + scope, {}, env);
  expect(res.status).toBe(200);
  return ((await res.json()) as { findings: Row[] }).findings;
}
async function publishRows() {
  const res = await admin.request(api + "/quotes/" + quote.public_id + "/activation", {}, env);
  expect(res.status).toBe(200);
  return ((await res.json()) as { activation_preflight: { problems: { path: string; severity: string; message: string }[] } }).activation_preflight.problems;
}
function render(id: string | null, enabled: boolean) {
  const view: StudioSectionView = { public_id: id, section_name: "Check", headline_text: "Check", subheadline_text: null,
    status: "active", activity: "quote_funnel", vertical: "finance", continue_mode: "button", address_validation_enabled: false,
    content: { components: [copy] } };
  const summary = { status: "ok" as const, publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0 };
  const ctx = { sectionPublicId: id, quoteId: quote.id, live: false };
  const html = renderSectionStudio(view, summary, "", false, 0, false, [], enabled ? ctx : undefined);
  return { html, script: SECTION_STUDIO_SCRIPT, ctx };
}

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  db = createDb();
  env = makeEnv(db);
  quote = await newQuote("Health <today>");
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { db.close(); __resetDynamicRegistryForTests(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});

it("mounts immediately before the old issues list only in V2 and preserves the full flag-off Studio golden", async () => {
  const id = (await section("Welcome", next)).public_id;
  const off = render(id, false), on = render(id, true);
  expect(on.html).toContain(renderCheckPanel(on.ctx) + '<ul class="studio-issue-list" data-studio-validation-list>');
  expect(on.script.includes(checkPanelScript)).toBe(true);
  expect((off.html + off.script).includes("data-studio-check-panel")).toBe(false);
  const again = render(id, false);
  expect(Buffer.from(again.html + again.script).equals(Buffer.from(off.html + off.script))).toBe(true);
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  __resetDynamicRegistryForTests();
  const golden = readFileSync(new URL("./fixtures/dyn-f-studio-golden.html", import.meta.url));
  expect(Buffer.from(await page(db, "/admin/leadgen/sections/new?inspector=1")).equals(golden)).toBe(true);
});

function slice(script: string, start: string, end: string) {
  const i = script.indexOf(start), j = script.indexOf(end, i + start.length);
  if (i < 0 || j < 0) throw new Error("Missing Studio code at " + start);
  return script.slice(i, j);
}
function mount(id: string | null, read = vi.fn((path: string, init: RequestInit) => admin.request(path, init, env)), entries = ["part-text"]) {
  const { ctx, script } = render(id, true);
  const document = miniDocument(renderCheckPanel(ctx) + renderInspectorV2(ctx, { entries }));
  const listeners: Record<string, ((detail?: unknown) => void)[]> = {};
  const local = vi.fn((): { qid: string; message: string }[] => []);
  const select = vi.fn((qid: string) => window.__LG_INSPECTOR__.select(qid === copy.question_id ? copy : null));
  const openSection = vi.fn((_tab: string) => true);
  const window = { __LG_INSPECTOR__: { select: (_part: typeof copy | null) => {} }, __studio: { openSection } };
  // Run the shipped studio.select/openTab adapters and engine tab handler.
  // The canvas selection supplies its picked node; all findings arrive through the admin router.
  runInNewContext([
    inspectorClientScript(), "var inspectorApi = window.__LG_INSPECTOR__;",
    slice(script, "  function visibleInspectorEntry()", "  // Set at boot"),
    slice(script, "  inspectorApi.studio = {", "  var ownerSave;"), checkPanelScript,
  ].join("\n"), { document, window, fetch: read, computeIssues: local, studioListeners: listeners,
    state: {}, studioSectionState: () => ({ public_id: id, content: { components: [copy] } }),
    selectComponent: select, selectedNode: () => null, deleteSelectedWithUndo: vi.fn(), afterModelChange: vi.fn() });
  document.root.fire("DOMContentLoaded");
  return { document, local, read, select, openSection, event: (name: string, detail?: unknown) => listeners[name]!.forEach(fn => fn(detail)),
    // One line per finding, in a fold or not (T119: the folds and heads around them are li too).
    lines: () => document.querySelectorAll("[data-check-rows] li[data-level]"),
    fold: (rule: string) => document.querySelector('[data-check-rule="' + rule + '"]')!.closest("[data-check-fold]")?.querySelector("summary")!.textContent,
    row: (rule: string) => document.querySelector('[data-check-rule="' + rule + '"]')! };
}

it("opens Section › Timing for a dead end, and links other screens with the correct quote and V2 context", async () => {
  const dead = await section("Details", { type: "Stack", question_id: "stack", children: [copy] });
  const other = await section("Elsewhere", { ...copy, question_id: "other", props: { text: "{{unknown}}" } }, next);
  await shared(await section("Welcome", next));
  await place([dead, other]);
  const second = await newQuote("Second quote");
  await place([dead], second);
  const writes = db.prepare("SELECT total_changes() AS n").get();
  db.prepare("PRAGMA query_only=ON").run();
  const ui = mount(dead.public_id);
  await vi.waitFor(() => expect(ui.row("raw_code")).toBeTruthy());
  // T119: this screen's own finding is one line, however many quotes hold the screen, and names none of them.
  // What another screen has stands in the closed fold that carries its funnel's name.
  expect((await rows(dead)).filter(found => found.rule === "dead_end")).toHaveLength(2);
  expect(ui.document.querySelectorAll('[data-check-rule="dead_end"]')).toHaveLength(1);
  const row = ui.row("dead_end");
  expect(row.textContent).not.toContain(quote.quote_name);
  expect(row.closest("[data-check-fold]")).toBeNull();
  expect(ui.fold("raw_code")).toMatch(/^Health <today> · \d+$/);
  expect(ui.row("raw_code").closest("details")!.hasAttribute("open")).toBe(false);
  expect(row.getAttribute("data-level")).toBe("block");
  expect(ui.select).not.toHaveBeenCalled();
  expect(row.querySelector("[data-check-fix]")!.fire("click").defaultPrevented).toBe(true);
  expect(ui.openSection).toHaveBeenCalledExactlyOnceWith("Timing");
  const link = ui.row("raw_code").querySelector("a")!;
  const target = new URL(link.getAttribute("href")!, "https://studio.test");
  expect(target.pathname).toBe("/admin/leadgen/sections/" + other.public_id + "/edit");
  expect(Object.fromEntries(target.searchParams)).toEqual({ q: "other", tab: "content", quote_id: quote.public_id });
  expect(link.fire("click").defaultPrevented).toBe(false);
  expect((await rows(dead, "")).every(row => row.section === dead.public_id)).toBe(true);
  expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(writes);
});

it("sends a finding about the whole screen to the Section's own tab, on this screen and in the link to another one", async () => {
  // The Section has Content (title, subtitle, how a pop-up opens), Timing (how a screen moves on) and Show when (the screen's
  // own rule). A part has a Content and a Show when of its own, so no part may open for a finding about the screen.
  await markNewerEngine(db, quote.funnels[0]!.public_id); // a screen's own rule is a newer-engine feature
  const popup = (name: string) => save("POST", "/sections", { section_name: name, headline_text: name, status: "active",
    activity: "quote_funnel", vertical: "finance", display_mode: "popup", content_json: { components: [copy] } });
  const ask = await section("Coverage", { type: "TwoButtonYesNo", question_id: "coverage", internal_field: "covered", answer_type: "boolean" }, next);
  const hidden = await section("Hidden", copy, next), ruled = await section("Unknown rule", copy, next);
  const titled = await section("Unknown title", copy, next), dead = await section("Dead end", copy);
  const idle = await popup("No trigger"), stuck = await popup("Missing timer");
  await place([ask, hidden, ruled, titled, dead]);
  const covered = { when: "covered", op: "eq" };
  await save("PUT", "/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1, screens: [
    { section: hidden.public_id, show_when: { match: "all", conditions: [{ ...covered, value: true }, { ...covered, value: false }] } },
    { section: ruled.public_id, show_when: { match: "all", conditions: [{ ...covered, value: true }] } }] });
  // The part that offered this field was removed after the rule was saved.
  db.prepare(`UPDATE leadgen_dyn_quote_settings SET json = json_set(json, '$.screens[1].show_when.conditions[0].when', 'dyn:l9:has_purchased')
    WHERE quote_id = ? AND area = 'flow'`).run(quote.id);
  await save("PATCH", "/sections/" + titled.public_id, { subheadline_text: "Ends in {{v:clock}}",
    dyn: { vars_section: { spans: { clock: { var: "timer:t1" } } } } });
  await save("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [
    { id: "idle", popup: idle.public_id, trigger: { kind: "manual" }, where: [], once: true },
    { id: "stuck", popup: stuck.public_id, trigger: { kind: "timer_end", timer: "timer:t1" }, where: [], once: true }] });

  const cases = [[hidden, "hidden_screen", "Show when"], [dead, "dead_end", "Timing"], [idle, "popup_never_opens", "Content"],
    [stuck, "popup_never_opens", "Content"], [titled, "unknown_value", "Content"], [ruled, "unknown_value", "Show when"]] as const;
  const names = new Map([[hidden, "hidden"], [dead, "dead end"], [idle, "pop-up without a trigger"], [stuck, "pop-up with a missing timer"],
    [titled, "unknown value in the subtitle"], [ruled, "unknown value in the screen's rule"]]);
  const all = await rows(ask);
  for (const [s, rule, tab] of cases) {
    const name = names.get(s)!, row = all.find(found => found.rule === rule && found.section === s.public_id);
    expect(row, name + " is found").toBeTruthy();
    const url = new URL(row!.fix_url, "https://studio.test");
    expect.soft([url.pathname, url.searchParams.get("q"), url.searchParams.get("tab")], "link: " + name)
      .toEqual(["/admin/leadgen/sections/" + s.public_id + "/edit", null, tab.toLowerCase()]);
    for (const before of ["", OTHER_SCREEN]) {
      const ui = mount(s.public_id, undefined, ["part-text", OTHER_SCREEN]);
      const panel = (id: string) => ui.document.querySelector(`[data-insp-entry="${id}"]`)!;
      // Another screen can have the same kind of finding: this screen's own row is the one that links to it.
      const fix = () => ui.document.querySelectorAll(`[data-check-rule="${rule}"] [data-check-fix]`)
        .find(link => link.getAttribute("href")!.includes(s.public_id));
      await vi.waitFor(() => expect(fix(), name).toBeTruthy());
      if (before) { panel("part-text").hidden = true; panel(before).hidden = false; }
      fix()!.fire("click");
      expect.soft(ui.openSection.mock.calls, "Fix here: " + name + (before && ", with an offer open before")).toEqual([[tab]]);
    }
  }
});

async function upload(width: number, padding = 0) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="240"><desc>${"x".repeat(padding)}</desc><rect width="100" height="100"/></svg>`;
  const form = new FormData();
  form.set("file", new File([svg], "picture.svg", { type: "image/svg+xml" }));
  const response = await admin.request("/api/admin/media/upload", { method: "POST", body: form }, {
    ...env, MEDIA: { put: vi.fn().mockResolvedValue({}) } as unknown as R2Bucket,
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { item: { storage_key: string; width: number; size_bytes: number } }).item;
}

it("shows a block for an oversized answer tile, the actual picture width warning and the first-screen weight warning", async () => {
  await markNewerEngine(db, quote.funnels[0]!.public_id); // CR-S2-8: answer picture tile sizes (dyn answer_media) are a newer-engine feature
  const small = await upload(380), large = await upload(640, 401 * 1024);
  expect(large.size_bytes).toBeGreaterThan(400 * 1024);
  const gallery = await section("Pictures", { type: "Stack", question_id: "stack", children: [
    { type: "ImageBlock", question_id: "photo", props: { logoMediaId: "/media/" + small.storage_key },
      layout: { width: { custom_px: 560 } } },
    { type: "ImageCardAnswerGrid", question_id: "tiles", internal_field: "place", answer_type: "enum",
      props: { label: "Location", dyn: { answer_media: { tile_size: "large" } } },
      choices: [{ label: "Lake", value: "lake", analytics_id: "lake", imageMediaId: large.storage_key, image_alt: "Lake" }] },
  ] }, next);
  await shared(gallery);
  const later = await section("Later", next);
  await place([later]);
  const feedback = mount(gallery.public_id);
  await vi.waitFor(() => expect(feedback.lines()).toHaveLength(3));
  expect(feedback.lines().map(li => li.getAttribute("data-level"))).toEqual(["block", "warning", "warning"]);
  expect(feedback.row("too_heavy").textContent).toContain("300 KB");
  expect(feedback.row("smaller_than_box").textContent).toContain("Picture is 380 px wide; it shows at 560");
  expect(feedback.row("first_screen_heavy").textContent).toContain("400 KB");
  // T119: the two pills are gone; each line says by its mark which one it is, and all three are this screen's own.
  expect(feedback.lines().map(li => li.querySelector("[data-check-icon]")!.getAttribute("aria-label"))).toEqual(["Block", "Warning", "Warning"]);
  expect(feedback.lines().map(li => li.closest("[data-check-fold]"))).toEqual([null, null, null]);
  expect(feedback.row("too_heavy").querySelector("a")!.getAttribute("href")).toContain("q=tiles&tab=content");
  expect((await checkQuoteProblems(env.DB, quote)).filter(p => p.path.includes("too_heavy")).map(p => p.severity)).toEqual(["error"]);
  await place([later, gallery]);
  await shared(await section("New welcome", next));
  expect((await rows(gallery)).some(r => r.rule === "first_screen_heavy")).toBe(false);
});

it("uses both publish contrast pairs and shows a checkmark only after both pass", async () => {
  const s = await section("Quote text", copy, next);
  await place([s]);
  expect((await rows(s)).filter(r => r.rule === "text_readable")).toEqual([]);
  await theme({ text_primary: "#777777", page_background: "#ffffff", button_primary_text: "#ffffff", button_primary_bg: "#eeeeee" });
  const warnings = (await rows(s)).filter(r => r.rule === "text_readable");
  expect(warnings.map(r => r.level)).toEqual(["warning", "warning"]);
  expect(warnings[0]!.message).toContain("Button text");
  expect(warnings[1]!.message).toContain("4.48:1");
  expect(warnings.every(r => r.fix_url.endsWith("#tab=themes&funnel=" + quote.funnels[0]!.public_id))).toBe(true);
  const published = await publishRows();
  expect(published.filter(p => p.message.includes("WCAG AA")).map(p => p.path))
    .toEqual(["theme.palette.button_primary_bg", "theme.palette.page_background"]);
  expect(published.some(p => p.path.includes("text_readable"))).toBe(false);
  await theme({ text_primary: "#767676", page_background: "#ffffff", button_primary_text: "#ffffff", button_primary_bg: "#111111" });
  const ui = mount(s.public_id);
  await vi.waitFor(() => expect(ui.row("text_readable")?.textContent).toContain("✓ Text is readable on this theme"));
  expect((await rows(s, "")).some(r => r.rule === "text_readable")).toBe(false);
  expect(ui.row("text_readable").getAttribute("data-level")).toBe("ok");
  ui.local.mockReturnValue([{ qid: "copy", message: "A local issue" }]);
  ui.event("change");
  await vi.waitFor(() => expect(ui.lines().map(line => line.getAttribute("data-level"))).toEqual(["warning", "ok"]));
  // T119: the theme is the funnel's, so the passed line stands in its fold and counts nowhere.
  expect(ui.fold("text_readable")).toBe("Health <today> · 0");
  expect(ui.read).toHaveBeenCalledTimes(1);
});

it("keeps an old oversized picture on a live funnel at warning level", async () => {
  const intro = await section("Welcome", next), picture = await section("Photo", next);
  await shared(intro);
  await place([picture]);
  addSite(db, "panel", "Publish panel", "finance");
  await save("PUT", "/quotes/" + quote.public_id + "/activation/panel", { enabled: true, slug: "panel" });
  const large = await upload(240, 301 * 1024);
  await save("PATCH", "/sections/" + picture.public_id, { content_json: { components: [
    { type: "ImageCardAnswerGrid", question_id: "place", internal_field: "area", answer_type: "enum",
      choices: [{ label: "Lake", value: "lake", analytics_id: "lake", imageMediaId: large.storage_key, image_alt: "Lake" }] }, next,
  ] } });
  expect((await rows(picture)).filter(r => r.rule === "too_heavy")).toEqual([expect.objectContaining({
    level: "warning", qid: "place", message: expect.stringContaining("Old finding on a live funnel"),
  })]);
});

it("projects only a fixed shared-page/page-one overlap and leaves exactly one existing publish row", async () => {
  const start = await section("Welcome", next), later = await section("Details", next);
  await shared(start);
  await place([later, start]);
  expect((await rows(start)).some(r => r.rule === "section_overlap")).toBe(false);
  const placement = db.prepare("SELECT id, slot_id FROM leadgen_funnel_variant_sections WHERE variant_id=? AND section_id=?")
    .get(quote.funnels[0]!.variants[0]!.id, later.id) as { id: number; slot_id: number };
  // Today's save guard refuses a new overlap. Recreate the pre-guard placement on an API-built board.
  db.prepare("UPDATE leadgen_funnel_variant_sections SET section_id=? WHERE id=?").run(start.id, placement.id);
  const overlap = (await rows(start)).filter(r => r.rule === "section_overlap");
  expect(overlap).toHaveLength(1);
  // INT-M19 gate fix (INT-F11e ruling 9ba28caa, applied to the section check): a stored repeat is a warning, never a block.
  expect(overlap[0]).toMatchObject({ level: "warning", section: start.public_id, fix_url: expect.stringContaining("#tab=builder") });
  expect((await checkQuoteProblems(env.DB, quote)).some(p => p.path.includes("section_overlap"))).toBe(false);
  // INT-M19 gate fix (9ba28caa INT-F11e ruling): a stored shared-page repeat on page 1 is a publish warning on every quote.
  expect((await publishRows()).filter(p => p.path.includes("section_overlap")).map(p => p.severity)).toEqual(["warning"]);
  db.prepare("UPDATE leadgen_funnel_page_slots SET ab_allocations_json=? WHERE id=?")
    .run(JSON.stringify([{ section_id: start.id, bp: 10000 }]), placement.slot_id);
  expect((await rows(start)).some(r => r.rule === "section_overlap")).toBe(false);
});

it("checks a new section on its first save, retries a failed read, and ignores an older response after saving", async () => {
  const s = await section("Draft", copy);
  await place([s]);
  const read = vi.fn((path: string, init: RequestInit) => admin.request(path, init, env));
  const ui = mount(null, read);
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(new Response(null, { status: 503 }));
  ui.event("saved", { body: s });
  await vi.waitFor(() => expect(ui.document.querySelector("[data-check-status]")!.textContent).toContain("Check again"));
  let finish!: (response: Response) => void;
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  ui.document.querySelector("[data-check-again]")!.click();
  ui.event("saved", { body: s });
  await vi.waitFor(() => expect(ui.row("dead_end")).toBeTruthy());
  finish(Response.json({ findings: [] }));
  await new Promise(resolve => setImmediate(resolve));
  expect(ui.row("dead_end")).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(3);
  expect(read.mock.calls.every(([path, init]) => path === api + "/dyn/check/section/" + s.public_id + "?scope=quotes"
    && (init.method ?? "GET") === "GET")).toBe(true);
});

it("names the question, the answer and the deleted screen it leads to, with a link to fix it, and never blocks", async () => {
  const kept = await section("Kept", copy, next), gone = await section("Gone", copy, next);
  const goal = await section("Goal", { type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum",
    props: { label: "Your goal", dyn: { after_answer: { then: "go_to", go_to: { yes: gone.public_id, no: kept.public_id } } } },
    choices: [{ label: "Yes, please", value: "yes", analytics_id: "a" }, { label: "No", value: "no", analytics_id: "b" }] });
  await place([goal, kept]);
  const rows = async () => (await checkQuoteProblems(env.DB, { id: quote.id, public_id: quote.public_id, quote_name: quote.quote_name })) as unknown as Row[];
  const named = async () => (await rows()).filter(row => /no longer exists/.test(row.message));
  expect(await named()).toEqual([]);
  db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(gone.public_id);
  const response = await admin.request(api + "/dyn/check/section/" + goal.public_id, {}, env);
  const found = (JSON.stringify(await response.json()).match(/“Your goal”: The answer “Yes, please” goes to a screen that no longer exists/g) ?? []);
  expect(found).toHaveLength(1);
  const [row, ...more] = await named();
  expect(more).toEqual([]);
  expect(JSON.stringify(row)).toMatch(/warning/);
  expect(JSON.stringify(row)).not.toMatch(/block/);
});
