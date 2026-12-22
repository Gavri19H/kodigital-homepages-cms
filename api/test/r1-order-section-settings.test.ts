// R1-order (review MAJOR 5): the section's own "Order and timing" group is drawn in the new
// editor when the section is selected, bound to the stored section fields, on walk records from
// the read-only prod snapshot 3 (quote 16 walk funnel).
import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-editor";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { studioCanvasDocument, STUDIO_INSPECTOR_ENTRIES } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { parseSectionComponents, parseSectionDesignOverrides } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { LOOK_SCOPE, partLookSheet } from "../src/public/leadgen/look/index";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

const snapshot = PROD_CONFIG_DIR;
const api = "/api/admin/leadgen";
const WALK_TIMER = "lgs_01M99F5W4R1CE1R13VZHHHH4H6"; // Walk 06 interstitial_metabolism: timer 9 s, fill
const WALK_VISUAL = "lgs_01M99EPEG3219STT43EY89CPZA"; // Walk 33 review_loading: when a visual finishes
const WALK_TAP = "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2"; // Walk 13 height: on tap

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

function control(caption: string) {
  const field = CATALOGUE.find(item => item.id === "section-settings")!.controls
    .find(item => item.tab === "Order and timing" && item.label === caption);
  if (!field) throw new Error(`Missing section-settings control "${caption}"`);
  return field.id;
}

type Section = Record<string, unknown> & { public_id: string; dyn?: { reveal?: unknown }; continue_timing?: unknown };
type Client = {
  studio: { state(): Section };
  populate(entry: string, record: Section, target: { owner: "section" }): void;
  collect(record: Section): { record: Section; changed: boolean };
  collectOwners(): unknown[];
};

it("the Studio draws the section's own settings panel and the outline opens it for the section", () => {
  expect(STUDIO_INSPECTOR_ENTRIES).toContain("section-settings");
  for (const entry of CATALOGUE.filter(item => item.kind === "part")) expect(STUDIO_INSPECTOR_ENTRIES).toContain(entry.id);
  const html = renderInspectorV2({ quoteId: 16, sectionPublicId: WALK_TIMER, live: true }, { entries: STUDIO_INSPECTOR_ENTRIES });
  expect(html).toContain('data-insp-entry="section-settings"');
  // The current-section heading in the outline opens that panel with the section record (owner "section").
  expect(outline.script).toContain("inspector.openView('section-settings', record, { owner: 'section' })");
  expect(outline.script).toContain("closest('[data-outline-current-section]')) openSectionSettings()");
});

it("binds Parts appear and Gap between parts to section dyn.reveal (no longer pending)", () => {
  const binding = spec.bindings[control("Parts appear")];
  expect(binding).toEqual({
    kind: "widget", widget: "section-reveal", owner: "section", owns: ["dyn.reveal"],
    covers: [control("Parts appear"), control("Gap between parts")],
  });
  expect(spec.pending).not.toContain(control("Parts appear"));
  expect(spec.pending).not.toContain(control("Gap between parts"));
});

describe.skipIf(!existsSync(snapshot + "/manifest.json"))("Order and timing on walk sections (prod snapshot 3)", () => {
  let db: SqliteDb & Pick<DatabaseSync, "exec">;
  let runtime: Script;
  let environment: ReturnType<typeof env>;
  let seed: string;

  beforeAll(() => {
    ensureDynamicRegistered();
    seed = snapshotToSql(snapshot);
    const timing = dynInspectorGroups().find(group => group.key === "continue_timing")!;
    runtime = new Script([timing.script, inspectorClientScript(), studioRecordsScript(), "window.__LG_INSPECTOR__"].join("\n"));
  });
  beforeEach(() => {
    db = createDb() as typeof db;
    // node:sqlite DatabaseSync batch SQL (not a process call).
    const runSql = (sql: string) => db["exec"](sql);
    runSql("BEGIN");
    runSql(seed);
    runSql("COMMIT");
    environment = env(db);
  });
  afterEach(() => { db?.close(); });

  async function dispatch(url: string, init: RequestInit) {
    const background: Promise<unknown>[] = [];
    const response = await admin.request(url, init, environment, {
      waitUntil(task) { background.push(task); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
    });
    await Promise.all(background);
    return response;
  }
  async function request<T>(path: string, body?: unknown): Promise<T> {
    const response = await dispatch(api + path, body === undefined ? {} : {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const json = await response.json();
    expect(response.status, JSON.stringify(json)).toBe(200);
    return json as T;
  }
  async function open(publicId: string) {
    const section = await request<Section>("/sections/" + publicId);
    // ui-sections maps the parsed API field to the Studio model.
    if (section.design_overrides_json) section.design_overrides = section.design_overrides_json;
    const document = miniDocument(renderInspectorV2({ quoteId: 16, sectionPublicId: publicId, live: true }, { entries: STUDIO_INSPECTOR_ENTRIES }));
    const groups: Record<string, unknown> = {};
    const window = { location: { search: "" }, __LG_STUDIO_DYN__: {
      _groups: groups, group(key: string, impl: unknown) { groups[key] = impl; },
    } };
    const client: Client = runtime.runInNewContext({ document, window, URLSearchParams,
      fetch: (url: string, init: RequestInit = {}) => dispatch(url, init) });
    client.studio = { state: () => section };
    client.populate("section-settings", section, { owner: "section" });
    await setImmediate();
    const field = (caption: string) => document.querySelector(`[data-insp-control="${control(caption)}"]`)!;
    const parts = () => field("Parts appear").querySelectorAll("[data-insp-option]");
    const gap = () => field("Gap between parts").querySelector("select")!;
    const pick = (option: string) => parts().find(button => button.getAttribute("data-insp-option") === option)!.click();
    const pressed = () => parts().filter(button => button.getAttribute("aria-pressed") === "true")
      .map(button => button.getAttribute("data-insp-option"));
    const timing = (selector: string) => field("When to move on").querySelector(selector)!;
    return { section, client, field, parts, gap, pick, pressed, timing };
  }
  async function save(publicId: string, body: Record<string, unknown>) {
    await request("/sections/" + publicId, body);
    return request<Section>("/sections/" + publicId);
  }

  it("opens each walk section's panel with today's values and writes nothing without an edit", async () => {
    const writes = db.prepare("SELECT total_changes() AS n");
    const before = writes.get();
    for (const id of [WALK_TIMER, WALK_VISUAL, WALK_TAP]) {
      const ui = await open(id);
      const json = JSON.stringify(ui.section);
      expect(ui.field("Parts appear").hasAttribute("data-insp-pending"), id).toBe(false);
      expect(ui.field("Gap between parts").hasAttribute("data-insp-pending"), id).toBe(false);
      expect(ui.parts().map(button => button.getAttribute("data-insp-option"))).toEqual(["All at once", "One after another"]);
      expect(ui.pressed(), id).toEqual(["All at once"]);
      expect(ui.gap().querySelectorAll("option").map(option => option.textContent)).toEqual(
        ["0.1 s", "0.2 s", "0.3 s", "0.4 s", "0.5 s", "0.6 s", "0.8 s", "1 s", "1.5 s", "2 s", "3 s", "5 s"]);
      expect(ui.gap().value).toBe("0.4");
      expect(ui.gap().disabled).toBe(true);
      expect(ui.client.collect(ui.section)).toEqual({ changed: false, record: ui.section });
      expect(ui.client.collectOwners()).toEqual([]);
      expect(JSON.stringify(ui.section)).toBe(json);
    }
    expect(writes.get()).toEqual(before);
  });

  it("R7 K2 · Walk 06 saves the centred position, reopens it and restores Top without touching timing", async () => {
    const ui = await open(WALK_TIMER);
    const row = "Vertical position";
    const button = (panel: typeof ui, label: string) => panel.field(row).querySelector(`[data-insp-option="${label}"]`)!;
    expect(button(ui, "Top").getAttribute("aria-pressed")).toBe("true");
    expect(ui.client.collect(ui.section).changed).toBe(false);
    button(ui, "Centre").click();
    const changed = ui.client.collect(ui.section).record;
    expect(changed.design_overrides).toEqual({ verticalAlign: "center" });
    const saved = await save(WALK_TIMER, { design_overrides: changed.design_overrides });
    expect(saved.design_overrides_json).toEqual(changed.design_overrides);
    expect(saved.continue_timing).toEqual(ui.section.continue_timing);
    const again = await open(WALK_TIMER);
    expect(button(again, "Centre").getAttribute("aria-pressed")).toBe("true");
    expect(again.client.collect(again.section).changed).toBe(false);
    button(again, "Top").click();
    expect(again.client.collect(again.section).record.design_overrides).not.toHaveProperty("verticalAlign");
  });

  it.each([
    [WALK_TIMER, ['data-lg-vertical="center"', "font-size:60px", "font-weight:700"]],
    ["lgs_01M99DNSEEDA13P9X3YTBNG9EN", ["font-size:26px", "font-weight:900", "font-size:14.5px", "font-weight:600"]],
    ["lgs_01M9B0AAP38RV7EQFKS6RXQFDM", [{ fontSize: "72px" }, "--lg-dyn-number-weight:800", "36</span> million"]],
  ] as const)("R7 K2 · saved %s reaches the visitor, initial canvas, mobile and desktop preview and Play", async (id, expected) => {
    const original = await request<Section>("/sections/" + id);
    const content = original.content_json as LeadgenSectionContent;
    const parts = content.components;
    // CR-S2-20: a mapped control's edit is stored in its part's look (write-through, §6 rule 2): the same values at
    // their mapped keys, the emptied old groups kept empty. Count-up and number weight stay in their old fields.
    let stored: LeadgenSectionContent = content;
    if (id === WALK_TIMER) {
      parts[1]!.props!.dyn = {
        count_up: { seconds: 2, in_turn: true, speed: "steady" }, text_look: { size_px: 60, weight: "bold" },
      };
    } else if (parts[0]!.type === "QuestionHeadline") {
      parts[0]!.props = { ...parts[0]!.props, dyn: { title_appearance: { size_px: 26 }, text_look: { weight: "black" } } };
      parts[2]!.props!.choice_text = { size_px: 14.5, emphasis: "semi_bold" };
      stored = structuredClone(content);
      Object.assign(stored.components[0]!, { props: { ...stored.components[0]!.props, dyn: {} },
        look: { headline: { "text.size": 26, "text.weight": 900 } } });
      Object.assign(stored.components[2]!, { props: { ...stored.components[2]!.props, choice_text: {} },
        look: { answer_text: { "text.size": 14.5, "text.weight": 600 } } });
    } else {
      parts[3] = parseSectionComponents(JSON.stringify({ components: [{ type: "BigNumber", question_id: "stat", props: {
        number: { num: 36 }, after: " million", look: "plain", label: "users have chosen us",
        dyn: { highlight_style: { number_size_px: 72, number_weight: "extra_bold" } },
      } }] }))[0]!;
      stored = structuredClone(content);
      const stat = stored.components[3]!;
      stat.props!.dyn = { highlight_style: { number_weight: "extra_bold" } };
      stat.look = { big_number: { "text.size": 72 } };
    }
    const saved = await save(id, { content, ...(id === WALK_TIMER && { design_overrides: { verticalAlign: "center" } }) });
    expect(saved.content_json).toEqual(stored);
    const section = db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(id) as LeadgenSectionRow;
    const design = getFunnelDesign();
    const ctx = { headline_text: section.headline_text, subheadline_text: section.subheadline_text,
      design_overrides: parseSectionDesignOverrides(section.design_overrides_json) ?? undefined };
    const documents = [
      // CR-S2-20: the visitor page adds its parts' look sheet after the section drawing (serve.ts partLookSheet);
      // empty for parts that store no look.
      '<div id="lg-funnel-root">' + renderVariantSectionsHtml([{ section, position: 0 }], design, null) + '</div>' +
        `<style>${partLookSheet(LOOK_SCOPE, (saved.content_json as LeadgenSectionContent).components, design.breakpoints)}</style>`,
      studioCanvasDocument(saved.content_json as LeadgenSectionContent, design, ctx),
    ];
    const pages = documents.map(html => ({ html, width: 1280 }));
    for (const viewport of ["mobile", "desktop"]) {
      const response = await dispatch(api + "/sections/preview", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...ctx, content_json: saved.content_json, viewport, runtime: true, section_public_id: id }),
      });
      expect(response.status).toBe(200);
      const { preview } = await response.json() as { preview: { html: string; events_html: string } };
      // CR-S2-20: a preview draws its html with its events (the look sheet rides in events_html), checked as one document.
      documents.push(preview.html + preview.events_html);
      pages.push({ html: preview.events_html, width: viewport === "mobile" ? 390 : 1280 });
      if (id === WALK_TIMER) expect(preview.events_html.includes('"speed":"steady"')).toBe(true);
    }
    for (const fragment of expected) {
      if (typeof fragment === "string") {
        for (const html of documents) expect(html.includes(fragment), fragment).toBe(true);
      } else {
        const browser = await (await import("playwright")).chromium.launch();
        onTestFinished(() => browser.close());
        const page = await browser.newPage({ javaScriptEnabled: false });
        await page.route("**/*", route => route.abort());
        for (const { html, width } of pages) {
          await page.setViewportSize({ width, height: 900 });
          await page.setContent(html);
          expect(await page.evaluate('getComputedStyle(document.querySelector("figure.lg-dyn-highlight > strong")).fontSize'))
            .toBe(fragment.fontSize);
        }
      }
    }
  });

  it("Parts appear: One after another writes only dyn.reveal, the gap is kept, and All at once removes it", async () => {
    const ui = await open(WALK_TIMER);
    const original = JSON.stringify(ui.section);
    expect(ui.section).not.toHaveProperty("dyn");
    ui.pick("One after another");
    expect(ui.gap().disabled).toBe(false);
    const stepped = ui.client.collect(ui.section);
    expect(stepped).toEqual({ changed: true, record: { ...ui.section, dyn: { reveal: { reveal: "one_by_one" } } } });
    expect(JSON.stringify(ui.section)).toBe(original);
    const field = dynSectionFields().find(def => def.key === "reveal")!;
    expect(field.validate(stepped.record.dyn!.reveal)).toEqual([]);

    ui.gap().value = "0.8";
    ui.gap().fire("change");
    const gapped = ui.client.collect(ui.section);
    expect(gapped.record.dyn).toEqual({ reveal: { reveal: "one_by_one", gap_s: 0.8 } });
    expect({ ...gapped.record, dyn: undefined }).toEqual({ ...ui.section, dyn: undefined });
    const stored = await save(WALK_TIMER, { dyn: gapped.record.dyn });
    expect(stored.dyn).toEqual({ reveal: { reveal: "one_by_one", gap_s: 0.8 } });
    expect(stored.continue_timing).toEqual({ mode: "timer", seconds: 9, fill: true });

    // Reopen from the stored row: the panel shows what was saved, then All at once clears it.
    const again = await open(WALK_TIMER);
    expect(again.pressed()).toEqual(["One after another"]);
    expect(again.gap().value).toBe("0.8");
    expect(again.client.collect(again.section).changed).toBe(false);
    again.pick("All at once");
    expect(again.gap().disabled).toBe(true);
    const cleared = again.client.collect(again.section);
    expect(cleared.changed).toBe(true);
    expect(cleared.record.dyn).toEqual({});
    const after = await save(WALK_TIMER, { dyn: cleared.record.dyn });
    expect(after).not.toHaveProperty("dyn");
    // Two saves advance only the server's version stamps; every stored setting is back to the original.
    const unstamped = (row: Record<string, unknown>) => ({ ...row, content_version: 0, updated_at: 0 });
    expect(JSON.stringify(unstamped(after))).toBe(JSON.stringify(unstamped(JSON.parse(original))));
  });

  it("keeps a stored gap with no matching choice as Custom (kept) until another gap is picked", async () => {
    db.prepare("UPDATE leadgen_sections SET dyn_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ reveal: { reveal: "one_by_one", gap_s: 0.7 } }), WALK_TAP);
    const ui = await open(WALK_TAP);
    expect(ui.pressed()).toEqual(["One after another"]);
    const kept = ui.gap().querySelector("[data-insp-custom-kept]")!;
    expect(kept.textContent).toBe("Custom (kept)");
    expect(kept.getAttribute("title")).toBe("0.7");
    expect(ui.client.collect(ui.section).changed).toBe(false);
    ui.gap().value = "2";
    ui.gap().fire("change");
    expect(ui.client.collect(ui.section).record.dyn).toEqual({ reveal: { reveal: "one_by_one", gap_s: 2 } });
  });

  it("When to move on / Move on after / button fills: edits the walk timer and persists only continue_timing", async () => {
    const ui = await open(WALK_TIMER);
    // INT-M18b ruling: L2's widened "When to move on" control draws the seconds and the fill in their own catalogue rows.
    const seconds = ui.field("Move on after").querySelector('[data-l4="move-seconds"]')!;
    const fill = ui.field("Button fills while it waits; a tap skips the wait").querySelector('[data-l4="move-fill"]')!;
    expect(ui.field("Move on after").hidden).toBe(false);
    expect(seconds.value).toBe("9");
    expect(fill.checked).toBe(true);
    seconds.value = "6.5";
    seconds.fire("change");
    fill.checked = false;
    fill.fire("change");
    const edit = ui.client.collect(ui.section);
    expect(edit).toEqual({ changed: true, record: { ...ui.section, continue_timing: { mode: "timer", seconds: 6.5, fill: false } } });
    const stored = await save(WALK_TIMER, { continue_timing: edit.record.continue_timing });
    expect(stored.continue_timing).toEqual({ mode: "timer", seconds: 6.5, fill: false });
    expect(stored).not.toHaveProperty("dyn");
  });

  it("When the visual finishes: turns on Continue on the walk loading screen", async () => {
    const ui = await open(WALK_VISUAL);
    // INT-M18b ruling: L2's widened "When to move on" control draws the visual's choice in its own catalogue row.
    const after = ui.field("When the visual finishes");
    expect(after.hidden).toBe(false);
    const choices = after.querySelectorAll("[data-insp-option]");
    expect(choices.map(button => button.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    choices[1]!.click();
    expect(choices.map(button => button.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    const edit = ui.client.collect(ui.section);
    expect(edit).toEqual({ changed: true, record: { ...ui.section, continue_timing: { mode: "visual", after: "unlock" } } });
    const stored = await save(WALK_VISUAL, { continue_timing: edit.record.continue_timing });
    expect(stored.continue_timing).toEqual({ mode: "visual", after: "unlock" });
  });
});
