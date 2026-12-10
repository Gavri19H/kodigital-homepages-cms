import { setImmediate as nextTurn } from "node:timers/promises";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { spec, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { validateTheme } from "../src/public/leadgen/designs/theme";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// contract L8b-42 (WC-8b walk-critical theme fixes), conductor ruling round 44.
vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
type Owner = "theme" | "funnel-theme" | "frame" | "quote-area:progress";
interface Client {
  populate(entry: string, record: object | null, target: { owner: Owner }): void;
  collect<T>(record: T): { record: T; changed: boolean };
  changes(): { path: string }[];
  collectOwners(): { owner: Owner; paths: string[]; record: unknown }[];
  records(owner: Owner, provider: { read(): object; write(record: object, paths: string[]): void }): void;
}
const corners = "part-defaults/buttons/corners";
const stepNames = "theme-progress/style/step-names-named-steps";
const themeSelect = "theme-library/this-funnel/theme";
const cornersReason = "NEEDS: a saved-theme button-radius field persisted by the theme save and read by the visitor renderer (independent of Shapes)";

// Funnels 41 (walk) and 42 (walk-fit) in production snapshot 3 (leadgen_funnels.theme_json).
const WALK = [
  { id: 41, public_id: "lgf_01M99DB8M0ZESNZDQ0RWRCEPP4", name: "Walk challenge (CMS build) — Funnel A", theme: "thm_new-theme-2", other: "thm_new-theme-3" },
  { id: 42, public_id: "lgf_01M9AX1KXYK1F486JY30EEF17K", name: "Walk-fit style (CMS build) — Funnel A", theme: "thm_new-theme-3", other: "thm_new-theme-2" },
];
const savedThemes = [
  { id: "thm_new-theme-2", name: "Walk" },
  { id: "thm_new-theme-3", name: "Walk-fit dark" },
];

const scripts = new Map<string, Script>();
beforeAll(() => {
  for (const owner of ["theme", "funnel-theme"] as const) scripts.set(owner, new Script(themeScreenClientScript(owner)));
  Object.defineProperty(MiniNode.prototype, "dispatchEvent", {
    configurable: true, value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; },
  });
});
afterAll(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent"); });

function ui(entries: string[], owner: "theme" | "funnel-theme", target: object, fetch?: typeof globalThis.fetch) {
  const boot = '<script type="application/json" id="lg-quote-data">' + JSON.stringify(target) + "</script>";
  const document = miniDocument("<html><body>" + boot +
    renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries }) + "</body></html>");
  const window = { location: { hash: "", search: "" }, confirm: vi.fn(() => true), prompt: vi.fn(() => null),
    addEventListener() {}, setTimeout, clearTimeout };
  scripts.get(owner)!.runInNewContext({ document, window, Event, FormData, fetch, setTimeout });
  const client = (window as typeof window & { __LG_INSPECTOR__: Client }).__LG_INSPECTOR__;
  const field = (id: string) => document.querySelector('[data-insp-control="' + id + '"]')!;
  return { client, document, field, confirm: window.confirm };
}

// L8b-42 round 44 kept Buttons › Corners pending until "a saved-theme button-radius field persisted by the theme
// save and read by the visitor renderer (independent of Shapes)" existed. P15 adds exactly that field (KR6-P15-05).
it("binds Buttons › Corners to the saved-theme radius field, apart from Shapes › Corners, and the spec stays conformant", () => {
  expect(cornersReason).toMatch(/saved-theme button-radius field/);
  expect(spec.bindings[corners]).toMatchObject({ owner: "theme", key: "KR6-P15-05", path: "dyn.button_defaults.radius" });
  expect(spec.pending).not.toContain(corners);
  expect(spec.pendingReasons?.[corners]).toBeUndefined();
  expect(spec.bindings["part-defaults/shapes/corners"]).toMatchObject({ owner: "theme", path: "dyn.shape.radius_px" });
  expect(spec.bindings[stepNames]).toBeDefined();
  expect(spec.pending).not.toContain(stepNames);
  expect(Object.hasOwn(PENDING_CONTROLS, stepNames)).toBe(false);
  expect(checkConformance({ catalogue: CATALOGUE.filter(e => spec.entries.includes(e.id)), specs: [spec],
    keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [] })).toEqual([]);
});

it.each(WALK)("funnel $id: the old Corners save is the rejected mix, opening part defaults on its saved-theme reference writes nothing, and Corners edits the saved theme", ({ theme }) => {
  // The defect WC-8b found: Medium on the inline binding saved theme_id beside button_defaults.
  const mixed = { theme_id: theme, button_defaults: { radius: "md" } };
  expect(validateTheme(mixed).problems.some(p => p.severity === "error" && /theme_id/.test(p.message))).toBe(true);
  for (const owner of ["theme", "funnel-theme"] as const) {
    const panel = ui(["part-defaults"], owner, { quote_public_id: "q", funnel_public_id: "f" });
    const reference = { theme_id: theme };
    panel.client.populate("part-defaults", reference, { owner });
    const row = panel.field(corners);
    expect(row.hasAttribute("data-insp-pending"), owner).toBe(false);
    const saved = panel.client.collect(reference);
    expect(saved).toEqual({ changed: false, record: reference });
    expect(JSON.stringify(saved.record)).toBe(JSON.stringify({ theme_id: theme }));
    expect(panel.client.collectOwners()).toEqual([]);
    expect(validateTheme(saved.record).problems.filter(p => p.severity === "error")).toEqual([]);
  }
  // Walk funnels store only the reference, so the quote editor opens the saved theme (owner "theme",
  // ui-quotes.ts savedThemeOnly): Corners writes the saved record's own field, never the funnel's theme_json.
  const panel = ui(["part-defaults"], "theme", { quote_public_id: "q", funnel_public_id: "f" });
  const savedRecord = { id: theme, name: "Saved", dyn: {} };
  panel.client.populate("part-defaults", savedRecord, { owner: "theme" });
  panel.field(corners).querySelectorAll("button").find(b => b.textContent === "Pill")!.click();
  expect(panel.client.changes().map(c => c.path)).toEqual(["dyn.button_defaults.radius"]);
  expect(panel.client.collect(savedRecord).record).toEqual({ ...savedRecord, dyn: { button_defaults: { radius: "full" } } });
});

function walkNetwork(walk: (typeof WALK)[number], writes: { method: string; url: string; body: unknown }[]): typeof fetch {
  return async (input, init) => {
    const url = String(input).replace("/api/admin/leadgen", "");
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      writes.push({ method, url, body: JSON.parse(String(init?.body)) });
      return Response.json({ ok: true });
    }
    if (url === "/themes") return Response.json({ items: savedThemes });
    if (url.startsWith("/quotes?")) return Response.json({ items: [{ public_id: "q" }], paging: { has_next: false } });
    if (url === "/quotes/q") return Response.json({ public_id: "q", quote_name: "Walk", funnels: [
      { public_id: walk.public_id, funnel_name: walk.name, status: "active", theme_json: { theme_id: walk.theme },
        variants: [{ public_id: "v", status: "active", frame_overrides_json: null }] },
    ] });
    if (url.startsWith("/themes/")) return Response.json({ item: savedThemes.find(t => url.endsWith(t.id)) });
    if (url.includes("/preview")) return Response.json({ preview: { html: "", css: "", section_count: 0 } });
    return Response.json({});
  };
}

it.each(WALK)("funnel $id: assign-saved-theme writes only theme_json.theme_id through PUT /funnels/:id/theme", async walk => {
  const writes: { method: string; url: string; body: unknown }[] = [];
  const panel = ui(["theme-library"], "theme", { quote_public_id: "q", funnel_public_id: walk.public_id, selected_variant: "v" },
    walkNetwork(walk, writes));
  expect(spec.bindings[themeSelect]).toEqual({ kind: "action", action: "assign-saved-theme" });
  // The bound action name has a registered handler; the select's change runs that same handler.
  expect(themeScreenClientScript("theme")).toContain("inspector.action('assign-saved-theme'");
  panel.client.populate("theme-library", { id: walk.theme, name: "Walk" }, { owner: "theme" });
  const select = panel.field(themeSelect).querySelector("select")!;
  await vi.waitFor(() => expect(select.value).toBe(walk.theme));
  expect(writes).toEqual([]);
  // Re-picking the current theme writes nothing.
  select.value = walk.theme; select.fire("change"); await nextTurn(); await nextTurn();
  expect(writes).toEqual([]);
  select.value = walk.other; select.fire("change");
  await vi.waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toEqual({ method: "PUT", url: "/funnels/" + walk.public_id + "/theme", body: { theme_json: { theme_id: walk.other } } });
  const stored = (writes[0]!.body as { theme_json: object }).theme_json;
  expect(Object.keys(stored)).toEqual(["theme_id"]);
  expect(validateTheme(stored).problems.filter(p => p.severity === "error")).toEqual([]);
  expect(panel.confirm).not.toHaveBeenCalled();
});

it("binds Step names to the sections.segments list: a label edit keeps screen IDs and spans, an untouched open writes nothing", () => {
  const first = { label: "About you {{v:name}}", screens: ["one", "two"], spans: { name: { var: "answer:name" } } };
  const last = { label: "Your plan", screens: ["three"] };
  const settings = { sections: { segments: [first, last], hide_on: ["four"], hide_unmapped: true } };
  expect(progressArea.validate(settings)).toEqual([]);
  const before = JSON.stringify(settings);
  expect(spec.bindings[stepNames]).toEqual({
    kind: "widget", widget: "list", owner: "quote-area:progress", covers: [stepNames], owns: ["sections.segments"],
    config: { mode: "values", path: "sections.segments", max: 8, row: "text" },
  });
  const panel = ui(["theme-progress"], "theme", { quote_public_id: "q", funnel_public_id: "f" });
  const write = vi.fn();
  panel.client.records("quote-area:progress", { read: () => settings, write });
  panel.client.populate("theme-progress", { progress: { style: "dyn_sections" } }, { owner: "frame" });
  const inputs = panel.field(stepNames).querySelectorAll("input");
  expect(inputs.map(input => input.value)).toEqual([first.label, last.label]);
  expect(panel.client.collectOwners()).toEqual([]);
  inputs[1]!.value = "Your walking plan";
  inputs[1]!.fire("input");
  const owners = panel.client.collectOwners();
  expect(owners).toHaveLength(1);
  expect(owners[0]).toMatchObject({ owner: "quote-area:progress", paths: ["sections.segments"] });
  expect(owners[0]!.record).toEqual({ sections: { ...settings.sections, segments: [first, { ...last, label: "Your walking plan" }] } });
  expect(progressArea.validate(owners[0]!.record)).toEqual([]);
  expect(JSON.stringify(settings)).toBe(before);
  expect(write).not.toHaveBeenCalled();
});
