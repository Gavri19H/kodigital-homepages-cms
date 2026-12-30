// Release 2: after Reset (or Theme) the code box and the picker of a colour row no longer hold the colour that was taken away.
import { runInNewContext, Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import "../src/admin/router";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, type SqliteDb } from "./helpers/x06-a2-sqlite";

let db: SqliteDb;
beforeAll(async () => {
  db = seed();
  await markNewerEngine(db, FUNNEL);
});
afterAll(() => db?.close());

// The merged Style panel moves the original rows and reads their data attributes.
Object.defineProperties(MiniNode.prototype, {
  dataset: { get(this: MiniNode) { return new Proxy({}, { get: (_, key: string) =>
    this.getAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase())) ?? undefined }); } },
  parentElement: { get(this: MiniNode) { return this.parentNode; } },
  firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
  nextElementSibling: { get(this: MiniNode) { const list = this.parentNode?.children ?? []; return list[list.indexOf(this) + 1] ?? null; } },
  before: { value(this: MiniNode, node: MiniNode) { this.parentNode!.insertBefore(node, this); } },
  after: { value(this: MiniNode, node: MiniNode) { const list = this.parentNode!.children; this.parentNode!.insertBefore(node, list[list.indexOf(this) + 1] ?? null); } },
  prepend: { value(this: MiniNode, node: MiniNode) { this.insertBefore(node, this.firstChild); } },
  getClientRects: { value: () => [{}] },
  add: { value(this: MiniNode, option: MiniNode) { this.appendChild(option); } },
  dispatchEvent: { value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; } },
});

// Run the actual layout pass that renames Theme and role options, without geometry or observers.
const layout = new Script(inspectorLayoutScript.slice(inspectorLayoutScript.indexOf("    var roles ="),
  inspectorLayoutScript.indexOf("    var wordsFor =")) + "\ncolourBox");


const section = "/api/admin/leadgen/sections/" + SEC.a;
// The real Studio with one entry; plans and Save go through the admin router on an in-memory record.
async function open(name: string, node: Record<string, any>) {
  const view = { public_id: SEC.a, section_name: "Example", status: "draft", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: { components: [node] } };
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries: [name] }));
  let html: string;
  try {
    html = renderSectionStudio(view as never, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { live: false, sectionPublicId: SEC.a, quoteId: null });
  } finally { spy.mockRestore(); }
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${JSON.stringify(view)}</script></body></html>`);
  Object.assign(document, { createComment: () => new MiniNode("#comment", 8, document) });
  const entry = document.querySelector(`[data-insp-entry="${name}"]`)!;
  const route = routerFetch(db), patches: Response[] = [];
  const fetch = async (path: string, init: any) => {
    if (path === section + "/usage") return route(ADMIN + path, init);
    if (path === section && init.method === "PATCH") {
      const response = await route(ADMIN + path, init);
      patches.push(response.clone());
      return response;
    }
    if (!path.endsWith("/looks/plan")) return new Promise(() => {});
    const { status, json } = await call(db, "POST", path, JSON.parse(init.body));
    return Response.json(json, { status });
  };
  const window = { location: { search: "?inspector=2" }, addEventListener() {}, fetch, Event,
    setTimeout(fn: () => void, ms: number) { if (!ms) setImmediate(fn); }, clearTimeout() {} };
  const inspector = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint")) + `
    selectComponent("q_test");
    historyReset();
    return inspectorApi; }());`, {
    document, window, URL, URLSearchParams, Event, setTimeout() {}, clearTimeout() {}, fetch,
  });
  const colourBox = layout.runInNewContext({ document, window, root: document.querySelector("[data-insp-root]") });
  async function save() {
    document.getElementById("lg-section-save")!.click();
    await vi.waitFor(() => expect(patches.length, document.getElementById("lg-section-error")?.textContent).toBe(1), { interval: 10 });
    expect(patches[0]!.status, await patches[0]!.text()).toBe(200);
    const content = (await call(db, "GET", section + "?look_view=1")).json.content_json;
    return (typeof content === "string" ? JSON.parse(content) : content).components[0];
  }
  return { entry, studio: inspector.studio, colourBox, save, draft: () => inspector.studio.draftSection().content.components[0] };
}

const start = "part-line-chart/style/start-colour", end = "part-line-chart/style/end-colour";
const keys = { [start]: "line_start_colour", [end]: "line_end_colour" };
const red = "own_DC4B4B", green = "own_53BC84";
async function chart(colours: Record<string, string>, stored?: Record<string, any>) {
  const props = structuredClone(defaultVisualProps("line")) as Record<string, any>;
  const a = await open("part-line-chart", stored ?? { type: "Visual", question_id: "q_test", props: { ...props, dyn: { chart: { redraw: true, ...colours } } } });
  a.entry.querySelector('[data-insp-tab-btn="Style"]')!.click();
  const field = (id: string) => a.entry.querySelector(`[data-insp-control="${id}"]`)!;
  const list = (id: string) => field(id).querySelector("select[data-insp-input]")! as any;
  const code = (id: string) => field(id).querySelector("[data-insp-hex]")! as any;
  const picker = (id: string) => field(id).querySelector("input[type=color]")! as any;
  return { ...a, field, list, code, picker, chart: () => a.draft().props.dyn?.chart ?? {},
    // The engine sets this button's own onclick, which the small DOM doesn't call by itself.
    reset: (id: string) => {
      const button = field(id).querySelector("[data-look-reset]") as any;
      expect(button?.hidden).toBeFalsy();
      button.onclick({ preventDefault() {}, stopPropagation() {} });
    },
    box: (id: string) => a.colourBox(field(id).querySelector("[data-studio-colour]"), {}) };
}
const both = { [keys[start]!]: red, [keys[end]!]: green };

describe("a colour row after Reset", () => {
  it("own code stored: Reset empties the box and the picker; the row beside it is unchanged; so after Save and reload", async () => {
    const a = await chart(both);
    expect(a.code(start).value).toBe("#DC4B4B");
    expect(a.picker(start).value).toBe("#dc4b4b");
    a.reset(start);
    const saved = a.chart();
    expect(saved).toEqual({ redraw: true, [keys[end]!]: green });
    expect.soft(a.code(start).value).toBe("");
    expect.soft(a.picker(start).value).not.toBe("#dc4b4b");
    a.box(start);
    expect.soft(a.code(start).value).toBe("");
    expect(a.code(end).value).toBe("#53BC84");
    expect(a.picker(end).value).toBe("#53bc84");
    const b = await chart({}, await a.save());
    expect(b.chart()).toEqual(saved);
    expect(b.code(start).value).toBe("");
    expect(b.code(end).value).toBe("#53BC84");
  });

  it("own code stored: it can be corrected, and set again after Reset", async () => {
    const a = await chart(both);
    const type = (value: string) => { a.code(start).value = value; a.code(start).fire("change"); };
    type("#005CAB");
    expect(a.chart()[keys[start]!].toLowerCase()).toBe("own_005cab");
    a.reset(start);
    expect(a.code(start).value).toBe("");
    type("#005CAB");
    expect(a.chart()[keys[start]!].toLowerCase()).toBe("own_005cab");
    expect(a.code(start).value).toBe("#005CAB");
    expect(a.chart()[keys[end]!]).toBe(green);
  });

  it("theme colour stored: Reset leaves an empty box and no name of the old colour", async () => {
    const a = await chart({ ...both, [keys[start]!]: "accent" });
    expect(a.code(start).value).toBe("");
    const before = a.code(start).placeholder;
    a.reset(start);
    expect(a.chart()).toEqual({ redraw: true, [keys[end]!]: green });
    expect(a.code(start).value).toBe("");
    expect(a.code(start).placeholder).not.toBe(before);
  });

  it("nothing stored: the box is empty, there is no Reset and nothing is written", async () => {
    const a = await chart({ [keys[end]!]: green });
    expect(a.code(start).value).toBe("");
    const reset = a.field(start).querySelector("[data-look-reset]");
    expect(!reset || reset.hidden).toBe(true);
    expect(a.chart()).toEqual({ redraw: true, [keys[end]!]: green });
  });

  it("a locked row stays locked and keeps showing its code", async () => {
    const a = await chart(both);
    a.list(end).disabled = true;
    a.list(end).inspectorColours.sync();
    a.reset(start);
    expect(a.chart()).toEqual({ redraw: true, [keys[end]!]: green });
    expect(a.code(end).value).toBe("#53BC84");
    expect([a.code(end).disabled, a.picker(end).disabled, a.list(end).disabled]).toEqual([true, true, true]);
    expect(a.code(start).disabled).toBe(false);
  });
});
