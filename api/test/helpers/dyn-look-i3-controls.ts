import type { Page } from "playwright";
import { measure, drawsSaved, type Place, type Level, type Width, call, editorControlBinding, editorWrite, saveControl, valuesFor,
  type EditorBinding, type Values, type Check7Harness, type Target } from "./dyn-look-editor-save";
import type { MapRow } from "../../src/public/leadgen/look/map/index";
import { LOOK_VERSION } from "../../src/admin/leadgen/record-etag";

import { runInNewContext } from "node:vm";
import { vi } from "vitest";
import * as engine from "../../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../../src/admin/leadgen/ui-section-studio";
import { miniDocument } from "./mini-dom";

type RecordData = Record<string, unknown>;

// Drive the installed count widget and partTiming with the same Studio bootstrap as dyn-look-studio-drive.
function studio(entry: string) {
  const view = { public_id: "example", section_name: "Example", status: "draft", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: { components: [] } };
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries: [entry] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { live: false, sectionPublicId: view.public_id, quoteId: null });
  } finally { spy.mockRestore(); }
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${JSON.stringify(view)}</script></body></html>`);
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  if (stop < 0) throw new Error("Studio's first paint boundary is missing");
  const api = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) + `
    return { timing: window.__LG_INSPECTOR__.partTiming, select: selectComponent, nodes: state.content.components, populate: inspectorApi.populate,
      collect: function (frame) { return inspectorApi.collect(frame || selectedNode()).record; } }; }());`, {
    document, window: { location: { search: "?inspector=2" }, addEventListener() {} },
    URL, URLSearchParams, setTimeout() {}, clearTimeout() {}, fetch: () => new Promise(() => {}),
  }) as {
    timing(node: RecordData, host: unknown, changed: () => void): void;
    select(id: string): void;
    nodes: RecordData[];
    populate(entry: string, frame: RecordData, target: { owner: "frame" }): void;
    collect(frame?: RecordData): RecordData;
  };
  return { document, api };
}

const delay = "part-choice/animation/extra-wait-before-it-starts";
export function bindingFor(row: MapRow): EditorBinding | undefined {
  // T157 Timing now installs partTiming directly instead of binding a sibling row.
  if (row.control === delay) return { kind: "widget", owner: "part", widget: "timeline", covers: [delay], owns: ["props.dyn.motion.delay_s"] };
  return editorControlBinding(row.control);
}

export function choices(row: MapRow, binding: EditorBinding, colours: string[]): Values | string {
  // 11b654877: the headline options set different subsets of the union.
  if (row.control === "part-headline/style/look") {
    return { a: { label: "In a band", control: "In a band", values: row.options.band! },
      b: { ...row.options.plain!, "size.box_sizing": "content", "box.border.style": "solid" } };
  }
  const pair = (control: string | number, value: number | boolean, other: number | boolean) => ({
    a: { label: String(control), control, values: { [row.look[0]!]: value } }, b: { [row.look[0]!]: other },
  });
  switch (row.look[0]) {
    case "motion.count.from": return pair(40, 40, 9);
    case "motion.count.duration_ms": return pair(3, 3000, 2000);
    case "motion.count.in_turn": return pair("Count one after another", true, false);
    case "motion.in.delay_ms": if (row.control === delay) return pair(0.5, 500, 200);
  }
  return valuesFor(row, binding, colours);
}

function editMotion(node: RecordData, row: MapRow, value: unknown) {
  const { document, api } = studio(row.entry);
  if (row.control === delay) {
    const host = document.createElement("div");
    api.timing(node, host, () => {});
    const seconds = host.querySelector("[data-timing-wait] input")!;
    seconds.value = String(value);
    seconds.fire("change");
    return node;
  }
  api.nodes[0] = node;
  api.select(String(node.question_id));
  const input = (id: string) => document.querySelector(`[data-insp-control="${id}"] [data-insp-input]`)!;
  const toggle = input("part-headline/animation/count-up-when-shown");
  if (!toggle.checked) { toggle.checked = true; toggle.fire("change"); }
  if (typeof value === "string") document.querySelector(`[data-insp-control="${row.control}"] [data-insp-option="${value}"]`)!.click();
  else {
    const field = input(row.control);
    field.value = String(value);
    field.fire("input");
    field.fire("change");
  }
  return structuredClone(api.collect());
}

export function defaults(row: MapRow) {
  return row.binding.owner === "theme" || row.binding.owner === "funnel-theme";
}
export function themeRecord(h: Check7Harness) {
  return JSON.parse(String((h.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id=?").get(h.funnel.id) as { theme_json: string }).theme_json));
}
export async function saveMapped(h: Check7Harness, target: Target, row: MapRow, binding: EditorBinding, value: unknown) {
  const edit = (record: RecordData) => row.look_kind === "motion" && binding.owner === "part"
    ? editMotion(record, row, value) : editorWrite(record, row.control, binding, value);
  if (!defaults(row)) return saveControl(h, target, edit);
  // D9/B3 studio-records.merge: a funnel editor PUTs the edited group beside theme_id.
  const url = "/funnels/" + encodeURIComponent(String(h.funnel.public_id)) + "/theme";
  const opened = await call(h, "GET", url, undefined, LOOK_VERSION);
  if (opened.status !== 200) return opened.text;
  const own = JSON.parse(opened.text).own ?? {};
  const next = edit(own);
  if (typeof next === "string") return next;
  const group = row.binding.path.split(".")[0]!;
  const saved = await call(h, "PUT", url, { theme_json: { theme_id: h.themeId, [group]: next[group] } },
    { ...LOOK_VERSION, ...(opened.etag ? { "If-Match": opened.etag } : {}) });
  return saved.status === 200 ? null : saved.text;
}

// T-n / CR-S2-24. Check 7 expects literal pixels. Resolve each theme step on
// that headline, and read the computed percentage before layout flattens it.
export async function checkBand(page: Page, place: Place, measured: Awaited<ReturnType<typeof measure>>,
  row: MapRow, values: Values, level: Level, width: Width) {
  const elements = measured.get("size.width")!.filter(e => e.inState);
  if (!elements.length) return [place + " " + width + ": missing band"];
  const problems: string[] = [];
  for (const el of elements) {
    const steps = await page.evaluate((n) => {
      const root = (globalThis as any).document.querySelector('[data-check7="' + n + '"]');
      const style = (globalThis as any).getComputedStyle(root);
      const px = (name: string) => parseFloat(style.getPropertyValue("--lg-" + name));
      return { sm: px("space-sm"), md: px("space-md"), radius: px("radius-md"), width: String(root.computedStyleMap().get("width")) };
    }, el.n);
    const expected = { ...values.a.values, "size.width": "100%", "box.pad.top": steps.sm, "box.pad.bottom": steps.sm,
      "box.pad.left": steps.md, "box.pad.right": steps.md, "box.corners.all": steps.radius };
    const reading = { ...el, css: { ...el.css, width: steps.width } };
    const single: typeof measured = new Map(Object.keys(expected).map(key => [key, [reading]]));
    problems.push(...drawsSaved(place, single, row, { ...values, a: { ...values.a, values: expected } }, level, width));
  }
  return problems;
}
