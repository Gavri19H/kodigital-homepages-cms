import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { compareDrawerScript } from "../src/public/leadgen/dynamic/r6-p06/preview-values";
import { module as funnelPreview } from "../src/admin/leadgen/studio/preview";
import { flattenComponents } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeAll(() => ensureDynamicRegistered());
afterAll(() => vi.unstubAllGlobals());
const source = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const snapshot = existsSync(source) ? JSON.parse(readFileSync(source, "utf8")) as { id: number; content_json: string }[] : [];
const projected = (nodes: object[]) => parseSectionComponents(JSON.stringify({ components: nodes }));
const render = (nodes: object[]) => renderSectionComponents(projected(nodes), getFunnelDesign());
const value = { var: "answer:q_q_mxdwpvs3_d4dk", format: "whole", fallback: "Weight" };
const table = { type: "Table", question_id: "table", props: { columns: ["", "Goal"], last_column: "brand_secondary",
  rows: [[{ text: "Energy" }, { text: "{{v:s1}} kg", spans: { s1: value } }]] } };
const note = { type: "LegalNote", question_id: "note", props: { html: "Our partners & team", dyn: {
  legal: { links: [{ label: "partners", to: "text_popup", text: "<em>Terms & sponsors</em>" }] },
} } };

it("draws the native legal disclosure in the Studio preview while the visitor pack receives the same escaped text", () => {
  for (const part of [note, { ...note, type: "TextBlock", props: { role: "legal", text: note.props.html, dyn: note.props.dyn } }]) {
    const preview = miniDocument(withPlainMediaUrls(() => render([part])));
    expect(preview.querySelector("details summary")?.textContent).toBe("partners");
    expect(preview.querySelector("details .lg-disclosure-panel")?.textContent).toBe("<em>Terms & sponsors</em>");
    expect(preview.querySelector("em")).toBeNull();
    expect(toPublicComponent(projected([part])[0]!).dyn?.legal).toEqual(note.props.dyn.legal);
  }
});

it("gives the script-free table its authored empty-answer fallback and preserves each cell's live template for Play", () => {
  const preview = miniDocument(withPlainMediaUrls(() => render([table])));
  expect(preview.querySelector("tbody td")?.textContent).toBe("Weight kg");
  expect(preview.querySelector("table")?.getAttribute("style")).toContain("brand_secondary");
  const config = toPublicComponent(projected([table])[0]!);
  expect(config.props.rows).toEqual(table.props.rows);
});

it.each([false, true])("draws sampled comparison chips, levels and cells on first paint and repaint (from funnel=%s)", async fromFunnel => {
  const stored = snapshot.find(s => s.id === 112);
  const image = (stored && flattenComponents(projected(JSON.parse(stored.content_json).components))
    .find(part => part.question_id === "q_mxdyj2el_14g0")) || projected([{
      type: "ImageBlock", question_id: "q_mxdyj2el_14g0", props: { logoMediaId: "walk/left.webp",
        dyn: { compare: { right: "walk/right.webp", left_caption: "{{v:s1}}", spans: { s1: value } } } },
    }])[0]!;
  const group = image.props!.dyn as { compare: Record<string, unknown> };
  group.compare.rows_under_pictures = [{ label: "Level", left: 1, right: 4, shown_as: "level_bars" }];
  group.compare.right_chips = ["Target {{v:s1}}"];
  const text = { type: "TextBlock", question_id: "different", props: { text: "Another part" } };
  const parts = [image, table, text];
  const sectionId = "lgs_01M99GNP4X41XEF17DWAV4YQ0R"; // Section 112 is used by Walk variants 43 and 44 on quote 16.
  const panels = renderInspectorV2({ sectionPublicId: sectionId, quoteId: fromFunnel ? 16 : null, live: true }, { entries: ["part-text"] });
  const dom = miniDocument('<html><head></head><body><div id="lg-section-editor" data-lg-quote-id="' + (fromFunnel ? "16" : "") + '"><select data-frame-pick-quote></select><iframe id="lg-studio-canvas-frame"></iframe>' + panels + "</div></body></html>");
  const html = withPlainMediaUrls(() => render(parts));
  const frame = miniDocument('<html><head></head><body><main id="lg-studio-canvas-render">' + html + "</main></body></html>");
  const region = frame.getElementById("lg-studio-canvas-render")!;
  Object.assign(dom.getElementById("lg-studio-canvas-frame")!, { contentDocument: frame });
  let painted: (() => void) | undefined;
  class Observer {
    constructor(readonly callback: () => void) {}
    observe(el: MiniNode) { if (el === region) painted = this.callback; }
    disconnect() {}
  }
  const usageUrl = "/api/admin/leadgen/sections/" + sectionId + "/usage";
  const fetch = vi.fn(async (url: string) => Response.json(url === usageUrl ? { usage: { variants: [{ quote_id: 16 }, { quote_id: 16 }] } } :
    url.includes("/example?quote_id=16") ? { text: "7", value: 7 } : { groups: [] }));
  const search = fromFunnel ? "?quote_id=16" : "";
  const api = runInNewContext(compareDrawerScript + "\n" + inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", {
    document: dom, window: { location: { search, href: "http://127.0.0.1:9106/admin/leadgen/sections/112/edit" + search } }, selectedNode: () => text, URL, URLSearchParams, MutationObserver: Observer, fetch,
  });
  api.studio = { state: () => ({ public_id: sectionId, content: { components: parts } }), selected: () => text, on() {} };
  const draw = async (doc: MiniDocument) => {
    await vi.waitFor(() => expect(doc.querySelector('[data-lg-compare-rows] strong')?.textContent).toBe("Level"));
    expect(doc.querySelectorAll('[data-lg-compare-value="right"] [data-filled="true"]')).toHaveLength(4);
    await vi.waitFor(() => expect(doc.querySelector('tbody td')?.textContent).toBe("7 kg"));
    await vi.waitFor(() => expect(doc.querySelector('[data-lg-compare-chips="right"] span')?.textContent).toBe("Target 7"));
  };
  await draw(frame);
  region.innerHTML = html;
  painted!();
  await draw(frame);
  expect(fetch.mock.calls.some(([url]) => url.endsWith("/example?quote_id=16"))).toBe(true);
  expect(fetch.mock.calls.filter(([url]) => url === usageUrl)).toHaveLength(fromFunnel ? 0 : 1);
});

it.each([true, false])("draws the default preview with its own draft, jumped screen and selected funnel's samples (framed=%s)", async framed => {
  const parts = (label: string) => [
    { type: "ImageBlock", question_id: "comparison", props: { logoMediaId: "walk/left.webp", dyn: { compare: {
      right: "walk/right.webp", right_chips: [label + " {{v:s1}}"], spans: { s1: value },
      rows_under_pictures: [{ label, shown_as: "level_bars", left: 2, right: 4 }],
    } } } }, table,
  ];
  const edited = parts("Edit canvas"), draft = parts("Unsaved draft"), visited = parts("Jumped screen");
  const ctx = { sectionPublicId: "edited", quoteId: 16, live: true };
  const panels = renderInspectorV2(ctx, { entries: ["part-text"] });
  const document = miniDocument('<html><head></head><body><div id="lg-section-editor" data-lg-quote-id="16">' +
    '<div data-studio-module="preview">' + funnelPreview.html(ctx) + '</div>' +
    '<div><div data-studio-canvas><iframe id="lg-studio-canvas-frame"></iframe></div></div>' + panels + '</div></body></html>');
  const regionId = "lg-studio-canvas-render";
  const editHtml = withPlainMediaUrls(() => render(edited));
  const editDoc = miniDocument('<html><head></head><body><main id="' + regionId + '">' + editHtml + '</main></body></html>');
  Object.assign(document.getElementById("lg-studio-canvas-frame")!, { contentDocument: editDoc });
  let repaintEdit!: () => void;
  let captureSrcdoc: (() => void) | undefined;
  class Observer {
    constructor(readonly callback: () => void) {}
    observe(el: MiniNode, options: { attributeFilter?: string[] }) {
      if (el.id === regionId) repaintEdit = this.callback;
      if (options.attributeFilter?.includes("srcdoc")) captureSrcdoc = this.callback;
    }
    disconnect() {}
  }
  let finishSample!: (response: Response) => void;
  const slowSample = new Promise<Response>(resolve => { finishSample = resolve; });
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("/api/admin/leadgen", "");
    if (path.endsWith("/example?quote_id=16")) return Response.json({ text: "16" });
    if (path.endsWith("/example?quote_id=preview-quote") || path.endsWith("/example?quote_id=23")) return slowSample;
    if (path.startsWith("/quotes?")) return Response.json({ items: [{ public_id: "preview-quote" }] });
    if (path.endsWith("/funnels")) return Response.json({ items: [{ public_id: "walk", variants: [{ public_id: "active", status: "active" }] }] });
    if (path === "/funnels/walk") return Response.json({ quote_id: 23 });
    if (path.endsWith("/usage")) return Response.json({ usage: { variants: [{ funnel_public_id: "walk" }] } });
    if (path.endsWith("/activation")) return Response.json({ sites: [] });
    if (path.endsWith("/structure")) return Response.json({ funnels: [{ public_id: "walk", active_variant_public_id: "active",
      active_variant_pages: [{ slots: [{ candidates: [{ section_id: "visited" }] }] }] }] });
    if (path === "/sections/visited") return Response.json({ content_json: { components: visited } });
    if (path === "/sections/preview") {
      const body = JSON.parse(String(init?.body));
      const html = withPlainMediaUrls(() => render(JSON.parse(body.content_json).components));
      return Response.json({ preview: { css: "", html: body.frame_context
        ? '<div id="lg-funnel-root" data-funnel-id="walk" data-quote-id="preview-quote"><section data-lg-section-id="' + body.section_public_id + '">' + html + '</section></div>'
        : '<div class="lg-preview"><div class="lg-content">' + html + '</div></div>' } });
    }
    throw new Error("Unexpected preview request " + path);
  });
  const window = { location: { search: "?quote_id=16", href: "http://127.0.0.1:9106/admin/leadgen/sections/edited/edit?quote_id=16" }, fetch,
    localStorage: { getItem: (key: string) => key === "lg-studio-preview-pick" ? JSON.stringify({ frame: framed }) : null } };
  const runtime = { document, window, fetch, MutationObserver: Observer, URL, URLSearchParams, setTimeout, clearTimeout };
  const inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", runtime);
  const studio = { state: () => ({ public_id: "edited", content: { components: edited } }),
    draftSection: () => ({ content: { components: draft } }), selected() {}, on() {} };
  inspector.studio = studio;
  const root = document.querySelector('[data-studio-module="preview"]')!;
  inspector.module = (_name: string, entry: { mount(node: MiniNode, api: typeof studio): void }) => entry.mount(root, studio);
  const canvas = document.querySelector("iframe.studio-preview-canvas")!;
  let writes = 0;
  const setAttribute = canvas.setAttribute.bind(canvas);
  canvas.setAttribute = (name, next) => {
    setAttribute(name, next);
    if (name === "srcdoc") { ++writes; queueMicrotask(() => captureSrcdoc?.()); }
  };
  runInNewContext(funnelPreview.script, runtime);
  const load = async (previous: number) => {
    await vi.waitFor(() => expect(writes).toBeGreaterThan(previous));
    const doc = miniDocument(canvas.getAttribute("srcdoc")!);
    Object.assign(canvas, { contentDocument: doc });
    canvas.fire("load");
    return doc;
  };
  const first = await load(0);
  expect(!!first.getElementById("lg-funnel-root")).toBe(framed);
  expect(first.querySelector("[data-lg-compare-rows] strong")?.textContent).toBe("Unsaved draft");
  expect(first.querySelectorAll('[data-lg-compare-value="right"] [data-filled="true"]')).toHaveLength(4);
  expect(first.querySelector("tbody td")?.textContent).toBe("Weight kg");
  // A separate edit-canvas repaint must leave the default preview's in-flight sample valid.
  editDoc.getElementById(regionId)!.innerHTML = editHtml;
  repaintEdit();
  finishSample(Response.json({ text: "23" }));
  await vi.waitFor(() => expect(first.querySelector("tbody td")?.textContent).toBe("23 kg"));
  expect(first.querySelector("[data-lg-compare-chips] span")?.textContent).toBe("Unsaved draft 23");
  expect(editDoc.querySelector("tbody td")?.textContent).toBe("16 kg");
  const beforeJump = writes;
  const frameToggle = root.querySelector("[data-preview-frame]")!;
  frameToggle.checked = false;
  frameToggle.fire("change");
  const screen = root.querySelector("[data-preview-screen]")!;
  screen.value = "visited";
  screen.fire("change");
  const next = await load(beforeJump);
  expect(next.getElementById("lg-funnel-root")).toBeNull();
  await vi.waitFor(() => expect(next.querySelector("[data-lg-compare-rows] strong")?.textContent).toBe("Jumped screen"));
  await vi.waitFor(() => expect(next.querySelector("[data-lg-compare-chips] span")?.textContent).toBe("Jumped screen 23"));
  expect(next.querySelector("tbody td")?.textContent).toBe("23 kg");
  const example = "/example?quote_id=" + (framed ? "preview-quote" : "23");
  expect(fetch.mock.calls.filter(([url]) => url.endsWith(example)).map(([, init]) => JSON.parse(String(init?.body))))
    .toEqual([{ ref: value.var, format: "whole" }]);
});
