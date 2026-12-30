// Release 2: an own colour stored on a part is shown, but the part's Style takes theme colours only.
import { runInNewContext, Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import "../src/admin/router";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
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
    inspectorApi.funnelContext = () => ({ public_id: "${FUNNEL}" });
    mountStudioModule("different-here");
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

const role = "button", fill = "box.fill.colour", border = "box.border.colour";
const pink = "#C2185B", blue = "#1234AB";
async function button(look?: Record<string, string>, stored?: Record<string, any>) {
  const a = await open("part-button", stored ?? { type: "ContinueButton", question_id: "q_test", props: { label: "Next" }, ...(look && { look: { [role]: look } }) });
  const row = (key: string) => a.entry.querySelector(`[data-look-key="${key}"]`)!;
  const box = (key: string) => row(key).querySelector("[data-look-control=colour]")!;
  async function settle() {
    await vi.waitFor(() => {
      expect(a.studio.waiting()).toHaveLength(0);
      expect(a.entry.querySelector("[data-here-role]")?.disabled).toBe(false);
      expect(a.entry.querySelector("[data-here-role]")?.value).toBe(role);
      expect(row(fill)).toBeTruthy();
    }, { interval: 5, timeout: 3000 });
    for (const key of [fill, border]) a.colourBox(box(key), {});
  }
  function see(key: string) {
    a.colourBox(box(key), {});
    const code = box(key).querySelector("input[type=text]") as any;
    return { picked: box(key).querySelectorAll("option").find(o => o.selected)?.textContent, code: code?.value, locked: code?.readOnly,
      ways: row(key).querySelectorAll("input[type=color],[data-insp-own],[data-insp-add-colour]").length };
  }
  function pick(key: string, value: string) {
    const list = box(key).querySelector("select")!;
    list.value = value;
    list.fire("change");
  }
  await settle();
  a.entry.querySelector('[data-insp-tab-btn="Style"]')!.click();
  return { ...a, row, box, settle, see, pick, stored: () => a.draft().look?.[role] };
}
const own = (code: string) => ({ picked: "Off theme · " + code, code, locked: true, ways: 0 });

describe("an own colour on a part", () => {
  it("stored: the code is readable and locked, without a colour picker, and nothing is written", async () => {
    const a = await button({ [fill]: pink, [border]: blue });
    expect(a.see(fill)).toEqual(own(pink));
    expect(a.see(border)).toEqual(own(blue));
    expect(a.stored()).toEqual({ [fill]: pink, [border]: blue });
  });

  it("stored: a theme colour corrects it and stays after Save and reload; the row beside it is unchanged", async () => {
    const a = await button({ [fill]: pink, [border]: blue });
    a.pick(fill, "accent");
    await a.settle();
    const b = await button(undefined, await a.save());
    expect(b.stored()).toEqual({ [fill]: "accent", [border]: blue });
    expect(b.see(fill)).toMatchObject({ picked: "Accent", ways: 0 });
    expect(b.see(fill).code).toBeUndefined();
    expect(b.see(border)).toEqual(own(blue));
  });

  it("stored: Reset takes the code away, also after Save and reload; the row beside it is unchanged", async () => {
    const a = await button({ [fill]: pink, [border]: blue });
    a.row(fill).querySelector("[data-look-reset]")!.click();
    await a.settle();
    for (const b of [a, await button(undefined, await a.save())]) {
      expect(b.stored()).toEqual({ [border]: blue });
      expect(b.see(fill)).toMatchObject({ code: undefined, ways: 0 });
      expect(b.see(border)).toEqual(own(blue));
    }
  });

  it("a theme colour, or nothing stored: only the list", async () => {
    const a = await button({ [fill]: "accent" });
    expect(a.see(fill)).toMatchObject({ picked: "Accent", code: undefined, ways: 0 });
    expect(a.see(border)).toMatchObject({ code: undefined, ways: 0 });
    expect(a.stored()).toEqual({ [fill]: "accent" });
  });

  it("only a locked code loses the picker: a box that takes a code still gets it", async () => {
    const a = await button({ [fill]: pink, [border]: blue });
    (a.box(border).querySelector("input[type=text]") as any).readOnly = false;
    expect(a.see(border).ways).toBeGreaterThan(0);
    expect(a.see(fill).ways).toBe(0);
  });
});
