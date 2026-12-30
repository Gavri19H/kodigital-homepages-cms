import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-editor";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import admin from "../src/admin/router";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { flowArea, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const sectionFile = new URL("sections.json", copy);
const api = "/api/admin/leadgen";
const entries = ["screen-settings", "section-settings", "fn-outline", "fn-add-part", "fn-library", "fn-preview"];

function control(entry: string, caption: string) {
  const field = CATALOGUE.find(item => item.id === entry)!.controls.find(item => item.label === caption);
  if (!field) throw new Error(`Missing ${entry} control "${caption}"`);
  return field.id;
}

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

it("gives every drawn control one binding or a named dependency", () => {
  expect(spec.entries).toEqual(entries);
  const claimed = Object.entries(spec.bindings).flatMap(([id, binding]) =>
    binding.kind === "widget" ? binding.covers : [id]);
  expect([...claimed, ...spec.pending].sort()).toEqual(allControlsOf(entries).sort());
  expect(Object.keys(spec.pendingReasons ?? {}).sort()).toEqual([...spec.pending].sort());
  for (const id of spec.pending) expect(spec.pendingReasons![id]).toMatch(/^NEEDS: /);
  for (const entry of ["fn-add-part", "fn-library", "fn-preview"]) {
    for (const id of allControlsOf([entry])) {
      expect(["action", "readonly", "link"], id).toContain(spec.bindings[id]?.kind);
    }
  }
});

it("uses each registered per-screen widget field and shares the flow rule across the two panels", () => {
  const registered = inspectorWidgets();
  for (const [widget, owner, fields] of [
    ["flow-screen", "quote-area:flow", [
      ["Header", "header"], ["Logo", "logo"], ["Background", "background"],
      ['Keep on top while scrolling (this screen overrides the funnel’s "Stays on top")', "keep_on_top"],
      ["Back", "back"], ["Name in reports", "report_name"], ["Address name", "address"],
      ["The quiz ends after this screen", "quiz_end"], ["Show this screen only when", "show_when"],
      ["Show this section when", "show_when"],
    ]],
    ["progress-steps", "quote-area:progress", [
      ["Counter", "counter_hidden"], ["Progress", "progress_hidden"],
      ["Count this screen in the progress (same as this screen being in a progress step)", "in_steps"],
    ]],
  ] as const) {
    const owns = registered.find(item => item.id === widget)!.owns;
    for (const [caption, field] of fields) {
      const id = control(caption === "Show this section when" ? "section-settings" : "screen-settings", caption);
      const covers = caption === "Back" ? [id, control("screen-settings", "Chosen screen")] : [id];
      expect(spec.bindings[id], caption).toEqual({ kind: "widget", widget, owner, owns, covers, config: { field } });
    }
  }
});

type Section = Pick<LeadgenSectionRow, "public_id" | "continue_mode" | "display_mode"> & {
  continue_timing?: { mode: "timer"; seconds: number; fill?: boolean };
};
type Sample = { section: LeadgenSectionRow; quoteId: number; funnelId: string };
type Client = {
  studio: { state(): Section };
  populate(entry: string, record: Section | LeadgenComponentNode, target: { owner: "section" | "part" }): void;
  collect<T extends Section | LeadgenComponentNode>(record: T): { record: T; changed: boolean };
  collectOwners(): { owner: string; record: unknown; paths: string[]; changed: boolean }[];
  saveOwners(): Promise<{ saved: string[]; failed: unknown[] }>;
};

describe.skipIf(!existsSync(sectionFile) && process.env.REQUIRE_LIVE_COPY !== "1")("round trips on W0 sections and their quotes", () => {
  let db: SqliteDb & Pick<DatabaseSync, "exec">;
  let samples: Sample[];
  let runtime: Script;
  let environment: ReturnType<typeof env>;
  let seed: string;

  beforeAll(() => {
    ensureDynamicRegistered();
    seed = snapshotToSql(fileURLToPath(copy));
    const timing = dynInspectorGroups().find(group => group.key === "continue_timing")!;
    runtime = new Script([timing.script, inspectorClientScript(), studioRecordsScript(), "window.__LG_INSPECTOR__"].join("\n"));
  });
  beforeEach(() => {
    db = createDb() as typeof db;
    db.exec("BEGIN");
    db.exec(seed);
    db.exec("COMMIT");
    environment = env(db);

    const rows: LeadgenSectionRow[] = JSON.parse(readFileSync(sectionFile, "utf8"));
    const { published_pages: pages } = JSON.parse(readFileSync(new URL("manifest.json", copy), "utf8")) as {
      published_pages: { variant_ids: number[] }[];
    };
    const placed = db.prepare(`SELECT id, quoteId, funnelId FROM (
      SELECT s.id, f.quote_id AS quoteId, f.public_id AS funnelId, p.position,
        ROW_NUMBER() OVER (PARTITION BY s.id ORDER BY p.position, f.id, p.id) AS placement
      FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id
      JOIN leadgen_funnel_variants v ON v.id = p.variant_id JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE v.id IN (SELECT value FROM json_each(?)) AND s.status = 'active')
      WHERE placement = 1 ORDER BY position, id LIMIT 5`).all(JSON.stringify(pages.flatMap(page => page.variant_ids))) as
      { id: number; quoteId: number; funnelId: string }[];
    samples = placed.map(({ id, quoteId, funnelId }) => ({ section: rows.find(section => section.id === id)!, quoteId, funnelId }));
    expect(samples).toHaveLength(5);
  });
  afterEach(() => { db?.close(); });

  // These settings belong to the newer engine, and a save may not switch a funnel's engine (CONTRACT §6 rule 4):
  // the case's quote starts on the newer engine; the other cases keep the older one.
  async function onNewerEngine(quoteId: number) {
    for (const { id } of db.prepare("SELECT id FROM leadgen_funnels WHERE quote_id = ?").all(quoteId) as { id: number }[]) await markNewerEngine(db, id);
  }

  function areaRows(quoteId: number) {
    return db.prepare(`SELECT area, json FROM leadgen_dyn_quote_settings
      WHERE quote_id = ? AND area IN ('flow', 'progress') ORDER BY area`).all(quoteId);
  }

  async function dispatch(url: string, init: RequestInit) {
    const background: Promise<unknown>[] = [];
    const response = await admin.request(url, init, environment, {
      waitUntil(task) { background.push(task); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
    });
    await Promise.all(background);
    return response;
  }

  async function request<T>(path: string, body?: unknown, method: "PUT" | "PATCH" = "PUT"): Promise<T> {
    const response = await dispatch(api + path, body === undefined ? {} : {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const json = await response.json();
    expect(response.status, JSON.stringify(json)).toBe(200);
    return json as T;
  }

  function open({ section, quoteId, funnelId }: Omit<Sample, "section"> & { section: Section }) {
    const document = miniDocument(renderInspectorV2({ quoteId, sectionPublicId: section.public_id, live: true }, { entries }));
    const calls: { method: string; url: string; status: number }[] = [];
    let inFlight = 0;
    const groups: Record<string, unknown> = {};
    const window = { addEventListener() {}, location: { search: "?funnel=" + funnelId }, __LG_STUDIO_DYN__: {
      _groups: groups, group(key: string, impl: unknown) { groups[key] = impl; },
    } };
    const client: Client = runtime.runInNewContext({ document, window, URLSearchParams,
      async fetch(url: string, init: RequestInit = {}) {
        inFlight++;
        try {
          const response = await dispatch(url, init);
          calls.push({ method: init.method ?? "GET", url, status: response.status });
          return response;
        } finally { inFlight--; }
      },
    });
    client.studio = { state: () => section };
    function field(entry: string, label: string) {
      return document.querySelector(`[data-insp-control="${control(entry, label)}"]`)!;
    }
    return {
      client, calls, field,
      async populate(entry: string) {
        client.populate(entry, section, { owner: "section" });
        do { await setImmediate(); } while (inFlight);
      },
      pick(entry: string, label: string, option: string) {
        const button = field(entry, label).querySelectorAll("[data-insp-option]")
          .find(item => item.getAttribute("data-insp-option") === option);
        expect(button, label + " / " + option).toBeDefined();
        button!.click();
      },
    };
  }

  it("opens all six entries on five copied sections without changing JSON, sending a write or creating an area", async () => {
    const writes = db.prepare("SELECT total_changes() AS n");
    const before = writes.get();
    for (const sample of samples) {
      const json = JSON.stringify(sample.section);
      const areas = areaRows(sample.quoteId);
      const ui = open(sample);
      for (const entry of entries) {
        await ui.populate(entry);
        const result = ui.client.collect(sample.section);
        expect(result.changed, entry).toBe(false);
        expect(JSON.stringify(result.record), entry).toBe(json);
        expect(ui.client.collectOwners(), entry).toEqual([]);
      }
      expect(JSON.stringify(sample.section)).toBe(json);
      expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
      expect(ui.calls).toContainEqual({ method: "GET", url: api + "/dyn/l12/flow?quote_id=" + sample.quoteId, status: 200 });
      expect(ui.calls).toContainEqual({ method: "GET", url: api + "/dyn/l6/progress?quote=" + sample.quoteId, status: 200 });
      expect(ui.calls.every(call => call.method === "GET" && call.status === 200)).toBe(true);
      expect(areaRows(sample.quoteId)).toEqual(areas);
    }
    expect(writes.get()).toEqual(before);
  });

  it("edits only Header on the open screen and keeps the other screen and quote settings on save", async () => {
    const sample = samples[0]!;
    await onNewerEngine(sample.quoteId);
    const path = "/dyn/l12/flow?quote_id=" + sample.quoteId;
    const { screens } = await request<{ screens: { public_id: string }[] }>(path);
    const other = screens.find(screen => screen.public_id !== sample.section.public_id)!;
    const settings: L12Settings = { v: 1, remember: { days: 5 }, screens: [
      { section: other.public_id, report_name: "Other screen" }, { section: sample.section.public_id, logo: "hide" },
    ] };
    await request(path, settings);
    const ui = open(sample);
    await ui.populate("screen-settings");
    ui.pick("screen-settings", "Header", "Hide on this screen");
    const expected = structuredClone(settings);
    expected.screens![1]!.header = "hide";
    expect(flowArea.validate(expected)).toEqual([]);
    expect(ui.client.collectOwners()).toEqual([{ owner: "quote-area:flow", changed: true, paths: ["screens"], record: expected }]);
    expect(ui.client.collect(sample.section).changed).toBe(false);
    expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:flow"], failed: [] });
    expect(ui.calls.filter(c => c.method !== "GET")).toEqual([{ method: "PUT", url: api + path, status: 200 }]);
    expect((await request<{ settings: unknown }>(path)).settings).toEqual(expected);
  });

  it("hides only the open screen's counter in its quote's progress area", async () => {
    const sample = samples[0]!;
    await onNewerEngine(sample.quoteId);
    const path = "/dyn/l6/progress?quote=" + sample.quoteId;
    const { screens } = await request<{ screens: { section_public_id: string }[] }>(path);
    const other = screens.find(screen => screen.section_public_id !== sample.section.public_id)!.section_public_id;
    const settings = { counter: { hide_on: [other], place: "header", format: "step_words" },
      sections: { segments: [{ label: "Steps", screens: [other, sample.section.public_id] }], hide_on: [], hide_unmapped: false } };
    await request(path, settings);
    const { settings: expected } = await request<{ settings: typeof settings }>(path);
    const ui = open(sample);
    await ui.populate("screen-settings");
    ui.pick("screen-settings", "Counter", "Hide on this screen");
    expected.counter.hide_on.push(sample.section.public_id);
    expect(ui.client.collectOwners()).toEqual([{ owner: "quote-area:progress", changed: true, paths: ["counter.hide_on"], record: expected }]);
    expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
    expect((await request<{ settings: unknown }>(path)).settings).toEqual(expected);
  });

  it("Show as changes only display_mode and picking A screen clears the override", async () => {
    const sample = samples[0]!;
    await onNewerEngine(sample.quoteId);
    const path = "/sections/" + sample.section.public_id;
    const original = JSON.stringify(sample.section);
    const ui = open(sample);
    await ui.populate("screen-settings");
    ui.pick("screen-settings", "Show as", "A pop-up");
    const result = ui.client.collect(sample.section);
    expect(result).toEqual({ changed: true, record: { ...sample.section, display_mode: "popup" } });
    expect(ui.client.collectOwners()).toEqual([]);
    expect(JSON.stringify(sample.section)).toBe(original);
    await request(path, { display_mode: result.record.display_mode }, "PATCH");
    expect((await request<Section>(path)).display_mode).toBe("popup");
    const reset = open({ ...sample, section: result.record });
    await reset.populate("screen-settings");
    reset.pick("screen-settings", "Show as", "A screen");
    const cleared = reset.client.collect(result.record);
    expect(cleared.changed).toBe(true);
    expect(JSON.stringify(cleared.record)).toBe(original);
    // Studio sends the explicit "screen" clear when collect removes display_mode.
    await request(path, { display_mode: cleared.record.display_mode ?? "screen" }, "PATCH");
    expect(await request<Section>(path)).not.toHaveProperty("display_mode");
  });

  it("edits Move on after in the timing editor and persists only the new duration", async () => {
    const sample = samples.find(({ section }) => section.continue_mode === "button")!;
    // W0 predates saved timers. Open a timer through the real section detail route on its copied row.
    const path = "/sections/" + sample.section.public_id;
    const timer = { mode: "timer", seconds: 7, fill: false };
    db.prepare("UPDATE leadgen_sections SET continue_timing_json = ? WHERE id = ?").run(JSON.stringify(timer), sample.section.id);
    const section = await request<Section>(path);
    expect(section.continue_timing).toEqual(timer);
    const original = JSON.stringify(section);
    const ui = open({ ...sample, section });
    await ui.populate("section-settings");
    const drawn = ui.field("section-settings", "Move on after");
    let seconds = drawn.querySelector("input")!;
    if (drawn.hasAttribute("data-insp-pending")) {
      expect(seconds.hasAttribute("disabled")).toBe(true);
      // The mounted L4 editor already provides this setting. As soon as the separate
      // catalogue row is claimed this test drives that row, even if claimed via covers.
      seconds = ui.field("section-settings", "When to move on").querySelector('[data-l4="move-seconds"]')!;
    }
    expect(seconds.value).toBe("7");
    seconds.value = "2.5";
    seconds.fire("change");
    const edit = ui.client.collect(section);
    expect(edit).toEqual({
      changed: true, record: { ...section, continue_timing: { mode: "timer", seconds: 2.5, fill: false } },
    });
    expect(ui.client.collectOwners()).toEqual([]);
    expect(JSON.stringify(section)).toBe(original);
    await request(path, { continue_timing: edit.record.continue_timing }, "PATCH");
    expect((await request<Section>(path)).continue_timing).toEqual({ ...timer, seconds: 2.5 });
  });

  it("hides a copied part without rewriting its label or the section", () => {
    for (const sample of samples) {
      const { components } = JSON.parse(sample.section.content_json) as { components: LeadgenComponentNode[] };
      const button = components.find(node => node.type === "ContinueButton" && typeof node.props?.label === "string");
      if (!button) continue;
      const original = JSON.stringify(button);
      const ui = open(sample);
      // contract Hidden on this screen, L2-40: the copied screen keeps a second way to continue.
      ui.client.studio.state = () => ({ ...sample.section, content: { components: [
        ...components, { type: "ContinueButton", question_id: "second_continue" },
      ] } });
      ui.client.populate("fn-outline", button, { owner: "part" });
      const toggle = ui.field("fn-outline", "Hidden on this screen (its text is kept)").querySelector("[data-insp-input]")!;
      expect(toggle.checked).toBe(false);
      expect(ui.client.collect(button).changed).toBe(false);
      toggle.checked = true;
      toggle.fire("change");
      expect(ui.client.collect(button)).toEqual({
        changed: true, record: { ...button, props: { ...button.props, dyn: { hidden: true } } },
      });
      expect(JSON.stringify(button)).toBe(original);
      expect(ui.client.collectOwners()).toEqual([]);
      return;
    }
    throw new Error("Expected a labelled Continue button on a sampled W0 section.");
  });
});
