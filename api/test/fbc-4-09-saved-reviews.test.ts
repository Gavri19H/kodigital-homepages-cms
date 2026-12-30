// L4-09: a Reviews part saves its reviews to the existing section library and picks saved reviews back as a copy.
// Real sides: the served list widget script and engine (inspectorClientScript), the real spec binding, the real
// admin router (GET/POST /api/admin/leadgen/sections) over the migrated sqlite database, the real content validator.
import { Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorWidgets, widgetServerHtml } from "../src/admin/leadgen/inspector/adapter";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import { spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-motion";
import type { CatalogueControl, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const saved = "part-reviews/content/saved-reviews";
const binding = spec.bindings[saved] as WidgetBinding;
const widget = inspectorWidgets().find(def => def.id === "list")!;
const engine = new Script(inspectorClientScript());
const strip = { activity: "quote_funnel", vertical: "life" };

type Review = Record<string, unknown>;
type Part = { type: string; question_id: string; props: { reviews?: Review[]; [key: string]: unknown } };
interface Inspector {
  populate(entry: string, record: unknown): void;
  collect<T>(record: T): { record: T; changed: boolean };
}
const sourceRows: Review[] = [
  { stars: 5, text: "Lost 6 kg in two months", name: "Dana", verified: true, conditional: { answer: "goal", equals: "lose" } },
  { stars: 4, text: "Easy to follow", name: "Avi", country: "IL", date: "2026-11-02" },
];
const reviewsNode = (rows: Review[] = sourceRows): Part =>
  ({ type: "Reviews", question_id: "reviews_a", props: { reviews: JSON.parse(JSON.stringify(rows)) } });

ensureDynamicRegistered();
// The Reviews type (L7a-22) may not be registered in this lane yet. The real validator decides the branch.
const reviewsRegistered = validateSectionContent({ components: [reviewsNode()] }).errors.length === 0;

let db: SqliteDb;
let requests: { method: string; path: string; body?: unknown }[];
beforeEach(() => { db = createDb(); requests = []; });
afterEach(() => { db.close(); });

function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [control, ...flatten(control.items ?? [])]);
}
function panel() {
  const control = flatten(CATALOGUE.find(entry => entry.id === "part-reviews")!.controls).find(c => c.id === saved)!;
  const document = miniDocument(`<input id="lg-section-activity" value="${strip.activity}">
    <input id="lg-section-vertical" value="${strip.vertical}">
    <div data-insp-root data-insp-live="true"><div data-insp-entry="part-reviews">${renderControl(control, binding)}</div></div>
    <script id="lg-inspector-bootstrap">${JSON.stringify({ bindings: { [saved]: binding } })}</script>`);
  // The widget's real server markup, moved into its slot.
  const served = miniDocument(`<div>${widgetServerHtml(widget)}</div>`).querySelector("[data-insp-list]")!;
  document.querySelector('[data-insp-widget-slot="list"]')!.appendChild(served);
  // A stand-in for the browser's fetch that forwards to the real admin router over sqlite.
  const fetch = async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const method = init.method ?? "GET";
    requests.push({ method, path: url, ...(init.body !== undefined && { body: JSON.parse(init.body) }) });
    return admin.request(url, { method, headers: init.headers, body: init.body }, env(db));
  };
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Inspector };
  engine.runInNewContext({ window, document, fetch, Promise });
  const api = window.__LG_INSPECTOR__;
  const slot = document.querySelector(`[data-insp-control="${saved}"] [data-insp-widget-slot="list"]`)!;
  return {
    api, slot,
    message: () => slot.querySelector("[data-insp-library-message]")!.textContent,
    button(name: string): MiniNode {
      const el = slot.querySelectorAll("button").find(item => item.textContent === name || item.getAttribute("aria-label") === name);
      if (!el) throw new Error("Missing button " + name);
      return el;
    },
    buttons: () => slot.querySelectorAll("button").map(item => item.textContent),
  };
}
type Row = { public_id: string; section_name: string; content_json: string; updated_at: string };
function sectionRows(): Row[] {
  return db.prepare("SELECT public_id, section_name, content_json, updated_at FROM leadgen_sections ORDER BY id").all() as Row[];
}
async function librarySection(name: string, components: unknown[], activity = strip.activity) {
  if (reviewsRegistered || !components.some(c => (c as Part).type === "Reviews")) {
    const created = await call(db, "POST", "/api/admin/leadgen/sections",
      { section_name: name, headline_text: name, activity, vertical: strip.vertical, content_json: { components } });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    return;
  }
  // NEEDS: L7a-22. Until the Reviews type is registered the create route refuses it, so this library row is
  // written directly; the list route that reads it is the real one.
  db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, status)
    VALUES (?, ?, ?, ?, ?, ?, 'active')`).run("lgs_saved_" + sectionRows().length, name, activity, strip.vertical, name,
    JSON.stringify({ components }));
}
function valid(node: unknown) { expect(validateSectionContent({ components: [node] }).errors).toEqual([]); }

describe.skipIf(!hasSqlite)("Saved reviews (part-reviews/content/saved-reviews)", () => {
  it("binds the catalogue buttons to the list widget's library mode on K7a-58 props.reviews", () => {
    const control = flatten(CATALOGUE.find(entry => entry.id === "part-reviews")!.controls).find(c => c.id === saved)!;
    expect(control.t).toBe("btns");
    expect(control.options!.map(option => option.label)).toEqual(["Pick from saved reviews", "Save these for other funnels"]);
    expect(binding).toEqual({ kind: "widget", owner: "part", widget: "list", covers: [saved], owns: ["props.reviews"],
      config: { mode: "library", path: "props.reviews", partType: "Reviews" } });
    expect(ALL_KEYS.find(key => key.id === "K7a-58")).toMatchObject({ record: "part-type:Reviews", path: "props.reviews" });
    expect(spec.pending).not.toContain(saved);
    expect(typeMap.Reviews).toBe("part-reviews");
    expect(entryForNode(reviewsNode())).toBe("part-reviews");
  });

  it("shows both buttons and an untouched populate + collect is byte-identical with no request", () => {
    const ui = panel();
    const node = reviewsNode();
    const bytes = JSON.stringify(node);
    ui.api.populate("part-reviews", node);
    expect(ui.buttons()).toEqual(["Pick from saved reviews", "Save these for other funnels"]);
    const result = ui.api.collect(node);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(bytes);
    expect(JSON.stringify(node)).toBe(bytes);
    expect(requests).toEqual([]);
  });

  it("Cancel and an empty name send nothing and change nothing", () => {
    const ui = panel();
    const node = reviewsNode();
    const bytes = JSON.stringify(node);
    ui.api.populate("part-reviews", node);
    ui.button("Save these for other funnels").click();
    ui.button("Cancel saving the reviews").click();
    ui.button("Save these for other funnels").click();
    ui.button("Save the reviews to the section library").click();
    expect(ui.message()).toBe("Give the saved reviews a name.");
    expect(requests).toEqual([]);
    expect(sectionRows()).toEqual([]);
    expect(JSON.stringify(ui.api.collect(node).record)).toBe(bytes);
  });

  it("Save posts one ordinary section holding one Reviews part with a copy of this part's reviews", async () => {
    await librarySection("Funnel A screen", [{ type: "TextBlock", question_id: "intro", props: { role: "body", text: "Hi" } }]);
    const before = sectionRows();
    const ui = panel();
    const node = reviewsNode();
    const bytes = JSON.stringify(node);
    ui.api.populate("part-reviews", node);
    ui.button("Save these for other funnels").click();
    ui.slot.querySelectorAll("input").find(input => input.getAttribute("aria-label") === "Name for the saved reviews")!.value = "Walkers";
    ui.button("Save the reviews to the section library").click();
    await vi.waitFor(() => expect(ui.message()).not.toBe("Saving…"));
    const title = "Saved reviews · Walkers";
    const part = { type: "Reviews", question_id: "reviews_a", props: { reviews: sourceRows } };
    expect(requests).toEqual([{ method: "POST", path: "/api/admin/leadgen/sections", body: {
      section_name: title, headline_text: title, activity: strip.activity, vertical: strip.vertical, status: "active",
      content_json: { components: [part] },
    } }]);
    const after = sectionRows();
    expect(after.slice(0, before.length)).toEqual(before);
    if (reviewsRegistered) {
      expect(ui.message()).toBe("Saved as “" + title + "”.");
      expect(after).toHaveLength(before.length + 1);
      const content = JSON.parse(after.at(-1)!.content_json);
      expect(after.at(-1)!.section_name).toBe(title);
      expect(content.components).toHaveLength(1);
      expect(content.components[0]).toMatchObject({ type: "Reviews", props: { reviews: sourceRows } });
      expect(validateSectionContent(content).errors).toEqual([]);
    } else {
      // NEEDS: L7a-22. The real create route refuses the unregistered type; its message shows beside the buttons.
      const refused = await call(db, "POST", "/api/admin/leadgen/sections", requests[0]!.body);
      expect(refused.status).toBe(400);
      expect(ui.message().startsWith(String(refused.json.error) + ": ")).toBe(true);
      expect(sectionRows()).toEqual(before);
    }
    // Saving never changes the part being edited.
    expect(JSON.stringify(node)).toBe(bytes);
    expect(ui.api.collect(node).changed).toBe(false);
  });

  it("Pick lists only saved Reviews sections of this activity and copies the rows into this part only", async () => {
    const savedRows: Review[] = [{ stars: 5, text: "Best walk plan", name: "Noa", photo: "media/noa.jpg", letter: "N" }];
    await librarySection("Saved reviews · Walkers", [{ type: "Reviews", question_id: "rv", props: { reviews: savedRows } }]);
    await librarySection("Saved reviews · Not reviews", [{ type: "TextBlock", question_id: "t", props: { text: "x" } }]);
    await librarySection("Saved reviews · Other activity", [{ type: "Reviews", question_id: "rv", props: { reviews: savedRows } }], "other");
    const library = sectionRows();
    const ui = panel();
    const node = reviewsNode([{ stars: 3, text: "Old", name: "B" }]);
    const bytes = JSON.stringify(node);
    ui.api.populate("part-reviews", node);
    ui.button("Pick from saved reviews").click();
    await vi.waitFor(() => expect(ui.slot.querySelectorAll("li")).toHaveLength(1));
    expect(requests).toEqual([{ method: "GET",
      path: "/api/admin/leadgen/sections?search=Saved%20reviews&status=active&page_size=100&activity=quote_funnel" }]);
    // Nothing is written until a saved set is picked.
    expect(ui.api.collect(node).changed).toBe(false);
    ui.button("Use Saved reviews · Walkers").click();
    expect(ui.message()).toBe("Copied 1 reviews from “Saved reviews · Walkers”.");
    const picked = ui.api.collect(node);
    expect(picked).toEqual({ changed: true, record: { ...node, props: { ...node.props, reviews: savedRows } } });
    expect(JSON.stringify(node)).toBe(bytes);
    // A copy: editing the picked rows never reaches the saved section or the next collect.
    (picked.record.props.reviews as Review[])[0]!.text = "Edited in funnel B";
    expect(ui.api.collect(node).record.props.reviews).toEqual(savedRows);
    expect(sectionRows()).toEqual(library);
    if (reviewsRegistered) valid(picked.record);
  });

  it("Pick with nothing saved says so and writes nothing", async () => {
    const ui = panel();
    const node = reviewsNode();
    ui.api.populate("part-reviews", node);
    ui.button("Pick from saved reviews").click();
    await vi.waitFor(() => expect(ui.message()).toBe("No saved reviews yet for this activity."));
    expect(ui.api.collect(node).changed).toBe(false);
  });
});
