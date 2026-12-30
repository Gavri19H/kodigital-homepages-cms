import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isLiveQuote, levelFor, liveChangeRows, usesNewFeature } from "../src/admin/leadgen/dynamic/check/live";
import { deadEnds, type CheckModel, type CheckNode, type CheckScreen } from "../src/admin/leadgen/dynamic/check/traps";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderControl, renderTabStrip } from "../src/admin/leadgen/inspector/render";
import type { CatalogueControl, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Quote = Id & { quote_name: string; funnels: (Id & { variants: Id[] })[] };
type Section = Id & { section_name: string; content_json: { components: CheckNode[] }; continue_mode: string;
  display_mode?: CheckScreen["displayMode"]; continue_timing?: unknown; dyn?: CheckScreen["dyn"] };

describe("publish checks for existing live funnels", () => {
  let sql: SqliteDb;
  let db: D1Database;
  beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
  afterAll(() => vi.unstubAllGlobals());
  function openDatabase(through?: string) {
    sql = createDb(through);
    db = env(sql).DB;
    addSite(sql, "main", "Main", "finance");
  }
  beforeEach(() => openDatabase());
  afterEach(() => sql.close());

  async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const result = await call(sql, method, "/api/admin/leadgen/" + path, body);
    expect(result.status, method + " " + path + " " + JSON.stringify(result.json)).toBe(status);
    return result.json as T;
  }
  function section(name: string, nodes: CheckNode[] = [{ type: "ContinueButton", question_id: "next" }],
    settings: Record<string, unknown> = {}) {
    return request<Section>("POST", "sections", { section_name: name, headline_text: name, activity: "quote_funnel",
      vertical: "finance", status: "active", content_json: { components: nodes }, ...settings }, 201);
  }
  async function quoteWithPages(name: string, shared: Section, placed: Section) {
    const quote = await request<Quote>("POST", "quotes", {
      quote_name: name, activity: "quote_funnel", verticals: ["finance"],
    }, 201);
    await request("PUT", `quotes/${quote.id}/shared-page`, { sections: [{ section_id: shared.id }] });
    await request("PUT", `variants/${quote.funnels[0]!.variants[0]!.id}`, { sections: [{ section_id: placed.id }] });
    return quote;
  }
  async function activate(quote: Quote, enabled: boolean, site = "main") {
    const link = await request<{ enabled: boolean }>("PUT", `quotes/${quote.id}/activation/${site}`, {
      enabled, slug: "quote-" + quote.id,
    });
    expect(link.enabled).toBe(enabled);
  }
  function screen(section: Section): CheckScreen {
    return { section: section.public_id, sectionName: section.section_name, continueMode: section.continue_mode,
      displayMode: section.display_mode ?? null, timing: section.continue_timing ?? null, dyn: section.dyn ?? null,
      nodes: section.content_json.components, continuePlacement: null, page: "shared", pageId: null,
      position: 0, variant: null, funnel: null };
  }
  async function model(quote: Quote, sections: Section[], areas: CheckModel["areas"] = {}): Promise<CheckModel> {
    const funnels = sql.prepare("SELECT public_id, funnel_name AS name, status, meta_pixel_id FROM leadgen_funnels WHERE quote_id = ?")
      .all(quote.id) as CheckModel["funnels"][number][];
    return { quote: { id: quote.id, public_id: quote.public_id, name: quote.quote_name },
      live: await isLiveQuote(db, quote.id), screens: sections.map(screen), funnels, areas };
  }

  it("uses enabled site links and gives the real dead-end finding the catalogue warning on a live quote", async () => {
    const shared = await section("Welcome");
    const placed = await section("Details");
    const quote = await quoteWithPages("Coverage", shared, placed);
    const other = await quoteWithPages("Separate quote", shared, placed);
    await activate(other, true);
    await activate(quote, false);
    expect(await isLiveQuote(db, quote.id)).toBe(false);
    await activate(quote, true);
    addSite(sql, "second", "Second", "finance");
    await activate(quote, true, "second");
    await activate(quote, false);
    const legacy = await request<Section>("PATCH", "sections/" + placed.id, {
      content_json: { components: [{ type: "TextBlock", question_id: "legacy", props: { text: "Details" } }] },
    });
    const live = await model(quote, [legacy]);
    expect(live.live).toBe(true);
    const [finding] = await deadEnds(live, { db });
    expect(finding).toMatchObject({ level: "block", message: "Screen 1 has no way forward" });
    expect(levelFor(finding!, live.live, null, live.screens[0]!)).toEqual({
      level: "warning", message: "Old finding on a live funnel: Screen 1 has no way forward",
    });
    expect(levelFor({ ...finding!, level: "warning" }, true, null, null)).toEqual({
      level: "warning", message: "Old finding on a live funnel: Screen 1 has no way forward",
    });
    await activate(quote, false, "second");
    expect(await isLiveQuote(db, quote.id)).toBe(false);
    expect(levelFor(finding!, await isLiveQuote(db, quote.id), null, live.screens[0]!)).toEqual({
      level: "block", message: finding!.message,
    });
  });

  it("checks the targeted part, nested parts for screen findings, and each section setting", async () => {
    const classic = { type: "TextBlock", question_id: "old", props: { text: "Details" } };
    const registered = { type: "BigNumber", question_id: "figure", props: { number: { num: 150 } } };
    const nested = await section("Mixed", [classic, { type: "Stack", question_id: "group", children: [registered] }]);
    const mixed = screen(nested);
    const savedChild = mixed.nodes[1]!.children![0] as CheckNode;
    const finding = { rule: "test", key: "test", level: "block", message: "Check this setting" } as const;
    expect(usesNewFeature(savedChild, null)).toBe(true);
    expect(usesNewFeature(null, mixed)).toBe(true);
    for (const target of [savedChild, null]) {
      expect(levelFor(finding, true, target, mixed)).toEqual({ level: "block", message: finding.message });
      expect(levelFor({ ...finding, level: "warning" }, true, target, mixed)).toEqual({ level: "warning", message: finding.message });
    }
    expect(levelFor(finding, true, mixed.nodes[0]!, mixed)).toEqual({
      level: "warning", message: "Old finding on a live funnel: " + finding.message,
    });
    const savedKey = await section("Action", [{ type: "ContinueButton", question_id: "go", props: {
      dyn: { button_action: { do: "skip" } },
    } }]);
    expect(usesNewFeature(screen(savedKey).nodes[0]!, null)).toBe(true);
    const timed = await section("Timed", [classic], { continue_timing: { mode: "timer", seconds: 1 } });
    const popup = await section("Pop-up", [classic], { display_mode: "popup" });
    const variables = await section("Section variables", [classic], { dyn: { vars_section: { spans: {} } } });
    const plain = screen(await section("Plain", [classic]));
    for (const configured of [screen(timed), screen(popup), screen(variables)]) {
      expect(usesNewFeature(null, configured)).toBe(true);
    }
    expect(usesNewFeature(null, { ...plain, displayMode: "screen", dyn: {} })).toBe(false);
    expect(usesNewFeature({ ...classic, props: { dyn: {} } }, null)).toBe(false);
    expect(usesNewFeature(null, null)).toBe(false);
  });

  it("counts a legacy shared page with no slots on the schema before quote settings", async () => {
    sql.close();
    openDatabase("0083");
    const entry = await section("Entry");
    const placed = await section("Details");
    const legacy = await section("Legacy attachment");
    const quote = await quoteWithPages("Old schema", entry, placed);
    const extra = await request<{ variants: Id[] }>("POST", `quotes/${quote.id}/funnels`, { funnel_name: "Second" }, 201);
    await request("PUT", "variants/" + extra.variants[0]!.id, { sections: [{ section_id: placed.id }] });
    await activate(quote, true);
    // Older writers attached a variant's section directly to a quote-owned page (0047).
    const page = sql.prepare("INSERT INTO leadgen_funnel_pages (public_id, quote_id, position) VALUES (?, ?, 2)")
      .run("lgpg_legacy", quote.id);
    sql.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position, page_id) VALUES (?, ?, 2, ?)")
      .run(quote.funnels[0]!.variants[0]!.id, legacy.id, page.lastInsertRowid);
    const usage = await request<{ live_funnels: number }>("GET", `sections/${legacy.public_id}/usage`);
    expect(usage.live_funnels).toBe(2);
    expect(await liveChangeRows(await model(quote, [legacy]), { db })).toMatchObject([{
      section: legacy.public_id, message: "This section is used in 2 live funnels", level: "warning",
    }]);
  });

  it("shows one warning per shared section with the usage route's distinct live-funnel count", async () => {
    const shared = await section("Shared entry");
    const placed = await section("Shared details");
    const popup = await section("Rule-only offer", undefined, { display_mode: "popup" });
    const first = await quoteWithPages("First", shared, placed);
    const second = await quoteWithPages("Second", shared, placed);
    const privateSection = await section("Private details");
    const extra = await request<{ variants: Id[] }>("POST", `quotes/${first.id}/funnels`, { funnel_name: "Alternative" }, 201);
    await request("PUT", "variants/" + extra.variants[0]!.id, { sections: [{ section_id: privateSection.id }] });
    await markNewerEngine(sql); // CR-S2-8: both quotes' funnels get a pop-up rule, a newer-engine feature
    for (const quote of [first, second]) {
      await activate(quote, true);
      await request("PUT", "dyn/l7/settings?quote=" + quote.public_id, { rules: [{
        id: "offer", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true,
      }] });
    }
    addSite(sql, "mirror", "Mirror", "finance");
    await activate(first, true, "mirror");
    const draft = await quoteWithPages("Unpublished", shared, placed);
    await activate(draft, false);
    const screens = [shared, placed, placed, privateSection, popup];
    async function check(expected: number[]) {
      const current = await model(first, screens);
      const writes = sql.prepare("SELECT total_changes() AS n").get();
      const rows = await liveChangeRows(current, { db });
      expect(sql.prepare("SELECT total_changes() AS n").get()).toEqual(writes);
      for (const [i, s] of [shared, placed, privateSection, popup].entries()) {
        const { live_funnels } = await request<{ live_funnels: number }>("GET", `sections/${s.public_id}/usage`);
        expect(live_funnels).toBe(expected[i]);
        const notices = rows.filter(row => row.section === s.public_id && row.message.startsWith("This section"));
        expect(notices.map(row => [row.level, row.message])).toEqual(live_funnels > 1
          ? [["warning", `This section is used in ${live_funnels} live funnels`]] : []);
      }
      expect(new Set(rows.map(row => row.key)).size).toBe(rows.length);
    }
    await check([3, 2, 1, 3]);
    await request("PATCH", "funnels/" + second.funnels[0]!.id, { status: "archived" });
    await check([2, 1, 1, 2]);
    expect(await liveChangeRows(await model(draft, screens), { db })).toEqual([]);
  });

  it("warns once for an engine switch and only warns about Facebook when both tracking settings exist", async () => {
    const shared = await section("Entry");
    const placed = await section("Next");
    const quote = await quoteWithPages("Tracking", shared, placed);
    const popup = await section("Extra screen", undefined, { display_mode: "popup" });
    const connectorPath = "dyn/l11/quotes/" + quote.public_id + "/connectors";
    const facebook = { id: crypto.randomUUID(), kind: "facebook", name: "Facebook",
      facebook: { pixel_ids: ["123456"], browser: true, server: false, api_version: "v20.0" } };
    const engine = "This switches the page to the new page engine";
    const tracking = "Facebook tracking will move from the funnel pixel to the connection";
    async function messages(sections: Section[]) {
      const connectors = await request("GET", connectorPath);
      const current = await model(quote, sections, { connectors });
      const rows = await liveChangeRows(current, { db });
      for (const row of rows) expect(levelFor(row, current.live, null, null)).toEqual({ level: "warning", message: row.message });
      return rows.map(row => row.message);
    }
    await activate(quote, true);
    expect(await messages([shared, placed])).toEqual([]);
    expect(await messages([popup, popup])).toEqual([engine]);
    await request("PUT", connectorPath, { v: 1, connectors: [facebook], plan: [] });
    expect(await messages([shared])).toEqual([]);
    await request("PATCH", "funnels/" + quote.funnels[0]!.id, { meta_pixel_id: "123456789" });
    expect(await messages([shared, popup, popup])).toEqual([engine, tracking]);
    await activate(quote, false);
    expect(await messages([popup])).toEqual([]);
    await activate(quote, true);
    await request("PUT", connectorPath, { v: 1, connectors: [{ id: crypto.randomUUID(), kind: "google_ads",
      name: "Facebook", google_ads: { tag_id: "AW-12345" } }], plan: [] });
    expect(await messages([shared])).toEqual([]);
  });
});

const corners = "part-yes-no/style/corners";
const picked = "part-yes-no/style/picked-answer-looks";
const preselected = "part-yes-no/content/pre-picked-answer";
const required = "part-yes-no/action/must-be-answered";
const colour = "part-text/style/text-colour";
const progress = "theme-progress/style/style";

function scalar(path: string, choices?: Record<string, unknown>, extra: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", key: "existing:" + path, owner: "part", path,
    ...(choices && { valueMap: Object.entries(choices).map(([option, stored]) => ({ option, stored })) }), ...extra };
}
const choiceBindings: Record<string, ScalarBinding> = {
  [corners]: scalar("design_overrides.corners", { Square: "sharp", Rounded: "rounded", Pill: "pill" }, { absentOption: "Funnel default" }),
  [picked]: scalar("props.selected_marker", { Filled: "wash", Outline: "outline", "Tick mark": "mark" }),
  [preselected]: scalar("props.defaultValue", { Yes: true, No: false }, { absentOption: "None", forTypes: ["TwoButtonYesNo"] }),
  [required]: scalar("required", { On: true, Off: false }),
  [colour]: scalar("design_overrides.featureColor", undefined, { colour: "theme-role" }),
};

type ChoiceRecord = Record<string, unknown>;
type WidgetClient = {
  populate(entry: string, record: ChoiceRecord): void;
  collect<T>(record: T): { record: T; changed: boolean };
};

function widgetIn(document: MiniDocument) {
  type KeptWidget = {
    populate(record: ChoiceRecord, field: MiniNode, context: { controlId: string; value: unknown }): void;
    collect(scratch: ChoiceRecord, field: MiniNode): void;
  };
  const source = inspectorWidgets().find(def => def.id === "custom-kept")!.source;
  if (source.kind !== "script") throw new Error("Expected the custom-kept widget script");
  let widget!: KeptWidget;
  new Script(source.script).runInNewContext({ document, window: { __LG_INSPECTOR__: {
    widget(id: string, implementation: KeptWidget) {
      expect(id).toBe("custom-kept");
      widget = implementation;
    },
  } } });
  return widget;
}

// Supply the choice bindings at the widget boundary, as in inspector-engine-core-widgets.
// The controls, scalar matching, widget script, display script and collect are all production code.
function inspector(bindings = choiceBindings) {
  function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
    return controls.flatMap(c => c.items ? flatten(c.items) : [c]);
  }
  const controls = CATALOGUE.flatMap(entry => flatten(entry.controls)).filter(c => bindings[c.id]);
  expect(controls.length).toBe(Object.keys(bindings).length);
  const fields = controls.map(c => renderControl(c, bindings[c.id])).join("");
  const document = miniDocument(`<div data-insp-root data-insp-live="true"><div data-insp-entry="choices">${fields}</div></div>
    <script id="lg-inspector-bootstrap">${JSON.stringify({ bindings })}</script>` + renderTabStrip(CATALOGUE[0]!));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: WidgetClient };
  const context = { document, window };
  new Script(inspectorClientScript()).runInNewContext(context);
  const client = window.__LG_INSPECTOR__;
  let selected: ChoiceRecord;
  let refresh: () => void;
  Object.assign(client, { studio: { selected: () => selected,
    on(event: string, fn: () => void) { if (event === "select") refresh = fn; } } });
  new Script(document.querySelector("script[data-insp-display]")!.textContent).runInNewContext(context);
  return {
    client, document, field: (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!,
    open(record: ChoiceRecord) {
      selected = record;
      client.populate("choices", record);
      refresh();
    },
  };
}

function valueAt(record: ChoiceRecord, path: string): unknown {
  return path.split(".").reduce<unknown>((parent, key) =>
    parent && typeof parent === "object" ? (parent as ChoiceRecord)[key] : undefined, record);
}

const w0Sections = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);

describe("Custom (kept) in the inspector", () => {
  it.each([
    [corners, { design_overrides: { corners: { px: 7 } } }, "Square", "sharp"],
    [picked, { props: { selected_marker: "retired-marker" } }, "Tick mark", "mark"],
    [preselected, { props: { defaultValue: "Yes" } }, "No", false],
    [required, { required: "yes" }, "On", true],
    [colour, { design_overrides: { featureColor: "#123456" } }, "text_primary", "text_primary"],
  ] as const)("preserves an unmatched value in %s until a real choice is made", (id, old, option, expected) => {
    const ui = inspector();
    const node = { type: "TwoButtonYesNo", question_id: "coverage", ...old };
    const before = JSON.stringify(node);
    ui.open(node);
    ui.open(node);
    const field = ui.field(id);
    const markers = field.querySelectorAll("[data-insp-custom-kept]");
    expect(markers).toHaveLength(1);
    const kept = markers[0]!;
    const stored = valueAt(node, choiceBindings[id]!.path);
    expect(kept.textContent).toBe("Custom (kept)");
    expect(kept.getAttribute("title")).toBe(typeof stored === "string" ? stored : JSON.stringify(stored));
    expect(kept.children).toHaveLength(0);
    expect(kept.disabled).toBe(true);
    const select = field.querySelector("select");
    if (select) {
      expect(select.value).toBe(kept.value);
      select.click();
    } else {
      expect(field.querySelectorAll('[aria-pressed="true"]')).toEqual([kept]);
    }
    kept.click();
    expect(ui.client.collect(node).changed).toBe(false);
    expect(JSON.stringify(ui.client.collect(node).record)).toBe(before);
    expect(field.querySelector("[data-insp-custom-kept]")).toBe(kept);
    if (select) {
      select.value = option;
      select.fire("change");
    } else if (id === required) {
      const input = field.querySelector("input")!;
      expect(input).toHaveProperty("indeterminate", true);
      expect(kept.parentNode?.classList.contains("lg-insp-chips")).toBe(true);
      input.checked = true;
      input.fire("change");
      expect(input).toHaveProperty("indeterminate", false);
      expect(input.getAttribute("role")).toBe("switch");
    } else {
      field.querySelectorAll("[data-insp-option]").find(button => button.getAttribute("data-insp-option") === option)!.click();
    }
    const result = ui.client.collect(node);
    expect(field.querySelector("[data-insp-custom-kept]")).toBeNull();
    expect(result.changed).toBe(true);
    expect(valueAt(result.record, choiceBindings[id]!.path)).toBe(expected);
    expect(JSON.stringify(node)).toBe(before);
  });

  it("shows a stored progress style by its own name until a picture is picked", () => {
    const frame = { progress: { style: 'Retired <steps> & "details"' } };
    const control = CATALOGUE.find(entry => entry.id === "theme-progress")!.controls.find(c => c.id === progress)!;
    const document = miniDocument(renderControl(control, scalar("progress.style", undefined, { owner: "frame" })));
    const field = document.querySelector("[data-insp-control]")!;
    const widget = widgetIn(document);
    widget.populate(frame, field, { controlId: progress, value: frame.progress.style });
    const kept = field.querySelector('[aria-pressed="true"]')!;
    expect(kept.textContent).toBe(frame.progress.style);
    expect(kept.children).toHaveLength(0);
    expect(kept.disabled).toBe(true);
    const scratch = structuredClone(frame);
    widget.collect(scratch, field);
    expect(JSON.stringify(scratch)).toBe(JSON.stringify(frame));
    field.querySelector('[data-insp-option="Dots"]')!.click();
    expect(field.querySelector("[data-insp-custom-kept]")).toBeNull();
  });

  it("can replace the kept value with a real choice also named Custom (kept)", () => {
    const ui = inspector({ [preselected]: scalar("props.defaultValue", { "Custom (kept)": "new-choice" }) });
    const node = { type: "TwoButtonYesNo", props: { defaultValue: "old-choice" } };
    ui.open(node);
    const select = ui.field(preselected).querySelector("select")!;
    const marker = select.querySelector("[data-insp-custom-kept]")!;
    expect(select.value).toBe(marker.value);
    expect(marker.value).not.toBe("Custom (kept)");
    select.value = "Custom (kept)";
    select.fire("change");
    expect(select.querySelector("[data-insp-custom-kept]")).toBeNull();
    expect(ui.client.collect(node)).toEqual({ changed: true, record: { ...node, props: { defaultValue: "new-choice" } } });
  });

  it("recognises every theme colour and clears the old selection on the next record", () => {
    const ui = inspector();
    for (const role of ["retired-role", ...FUNNEL_TOKEN_ROLES, undefined]) {
      const record = role === undefined ? {} : { design_overrides: { featureColor: role } };
      ui.open(record);
      const field = ui.field(colour);
      expect(Boolean(field.querySelector("[data-insp-custom-kept]"))).toBe(role === "retired-role");
      expect(field.querySelector("select")!.value).toBe(role ?? "");
      expect(ui.client.collect(record)).toEqual({ changed: false, record });
    }
  });

  // local-only proof: production-copy data is not committed
  it.skipIf(!existsSync(w0Sections) && process.env.REQUIRE_LIVE_COPY !== "1")
    .each(["current", "retired"] as const)("round-trips every W0 section with the %s corner choices", choices => {
    const file = w0Sections;
    const sections = JSON.parse(readFileSync(file, "utf8")) as { id: number; content_json: string }[];
    // The second pass also exercises a retired stored code on the same unmodified W0 parts.
    const bindings = choices === "current" ? choiceBindings : { ...choiceBindings, [corners]: scalar("design_overrides.corners", {
      Square: "sharp", Rounded: "round", Pill: "pill",
    }, { absentOption: "Funnel default" }) };
    const ui = inspector(bindings);
    const widget = widgetIn(ui.document);
    let unmatched = 0;
    let matchedValues = 0;
    function roundTrip(node: ChoiceRecord): ChoiceRecord {
      const before = JSON.stringify(node);
      const scratch = structuredClone(node);
      ui.open(node);
      for (const [id, binding] of Object.entries(bindings)) {
        if (binding.forTypes && !binding.forTypes.includes(String(node.type))) continue;
        const stored = valueAt(node, binding.path);
        const matched = binding.valueMap
          ? binding.valueMap.some(choice => JSON.stringify(choice.stored) === JSON.stringify(stored))
          : FUNNEL_TOKEN_ROLES.some(role => role === stored);
        const marker = ui.field(id).querySelector("[data-insp-custom-kept]");
        if (stored !== undefined && !matched) {
          expect(marker?.textContent, id).toBe("Custom (kept)");
          expect(marker?.disabled).toBe(true);
          widget.collect(scratch, ui.field(id));
          unmatched++;
        } else {
          expect(marker, id).toBeNull();
          if (matched) matchedValues++;
        }
      }
      const { record, changed } = ui.client.collect(node);
      expect(changed).toBe(false);
      expect(JSON.stringify(scratch)).toBe(before);
      expect(JSON.stringify(record)).toBe(before);
      return Array.isArray(record.children) ? { ...record, children: record.children.map(roundTrip) } : record;
    }
    for (const row of sections) {
      const before = JSON.stringify(row);
      const content = JSON.parse(row.content_json) as { components: ChoiceRecord[] };
      content.components = content.components.map(roundTrip);
      expect(JSON.stringify(content), "section " + row.id).toBe(row.content_json);
      ui.open(row);
      const result = ui.client.collect(row);
      expect(result.changed).toBe(false);
      expect(JSON.stringify({ ...result.record, content_json: JSON.stringify(content) })).toBe(before);
    }
    expect(matchedValues).toBeGreaterThan(0);
    if (choices === "retired") expect(unmatched).toBeGreaterThan(0);
  });
});
