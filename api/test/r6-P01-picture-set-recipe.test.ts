import { studioEvents } from "./helpers/mini-dom";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { createControlRenderer } from "../src/admin/leadgen/inspector/render";
import { part } from "../src/admin/leadgen/inspector/spec/questions/part-picture-answers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { miniDocument } from "./helpers/mini-dom";

// Shared machine under load: the real-editor harness needs more than the 5 s default.
vi.setConfig({ testTimeout: 120_000 });

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
const entry = "part-picture-answers", groupId = entry + "/content/create-with-ai-a-matching-set";
const table = JSON.parse(readFileSync(new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url), "utf8")) as { id: number; content_json: string }[];
const section = JSON.parse(table.find(row => row.id === 22)!.content_json);
const picture: LeadgenComponentNode = section.components.find((node: LeadgenComponentNode) => node.type === "ImageCardAnswerGrid");
const controls = CATALOGUE.find(item => item.id === entry)!.controls;
const group = controls.find(item => item.id === groupId)!;
const action = groupId + "/btns-8";
const cases = [
  ["describe-the-set", "description", "Saved recipe", "Four people walking", 2],
  ["one-picture-per-answer-changing-only", "variation", "shirt", "hat", true],
  ["picture-shape", "shape", "tall_3_4", "16_9", "nose"],
  ["ai-style", "preset_id", 3, 9, -3],
  ["background", "background", "keep", "remove", "cutout"],
] as const;

function open(node: LeadgenComponentNode) {
  const binding = part.bindings[action];
  const show = createControlRenderer(binding ? { [action]: binding } : {});
  const spec = inspectorWidgets().find(def => def.id === "r6-p01-2")!;
  const markup = spec.source.kind === "script" ? spec.source.html() : "";
  const rendered = group.items!.map((c: CatalogueControl) => show(c)).join("").replace(
    /(<div data-insp-widget-slot="r6-p01-2"[^>]*>)/, '$1' + markup);
  const cfg = JSON.stringify({ bindings: { [action]: binding }, typeMap: { ImageCardAnswerGrid: entry } });
  const document = miniDocument('<div data-ai-image-available="true"><div data-insp-root><section data-insp-entry="' + entry + '">' +
    rendered + '</section></div><script id="lg-inspector-bootstrap">' + cfg + '</script></div>');
  const fetch = vi.fn(async (url: string) => {
    if (url === "/api/admin/sites") return Response.json({ resource: [{ id: "walk", name: "Walk" }] });
    if (url.startsWith("/api/admin/ai/presets?")) return Response.json({ items: [
      { id: 3, name: "Studio photo" }, { id: 9, name: "Illustration" },
    ], pagination: { total_pages: 1 } });
    throw new Error("Unexpected request " + url);
  });
  const api = runInNewContext(inspectorClientScript() + '\nwindow.__LG_INSPECTOR__', {
    document, window: { addEventListener() {} }, fetch, URLSearchParams, setTimeout, clearTimeout });
  api.studio = { ...studioEvents, selected: () => node };
  api.select(node);
  return { api, fetch, field: (suffix: string) => document.querySelector('[data-insp-control="' + groupId + '/' + suffix + '"]')! };
}

it.each(cases)("stores only the edited matching-set %s before generation and excludes it from the visitor", async (suffix, key, initial, next, bad) => {
  const seed = structuredClone(picture), props = seed.props || (seed.props = {});
  const dyn = { ...props.dyn as Record<string, unknown> };
  props.dyn = dyn;
  const base = open(seed);
  expect(base.api.collect(seed)).toEqual({ record: seed, changed: false });
  const node = structuredClone(seed);
  (node.props!.dyn as Record<string, unknown>).picture_set = { [key]: initial };
  const editor = open(node), row = editor.field(suffix);
  expect(row.hasAttribute("data-insp-pending")).toBe(false);
  const input = row.querySelector("textarea, input, select");
  if (input) {
    await vi.waitFor(() => expect(input.value).toBe(String(initial)));
    if (key === "preset_id") await vi.waitFor(() => expect(input.querySelector('option[value="9"]')).toBeTruthy());
    input.value = String(next);
    input.fire(key === "preset_id" ? "change" : "input");
  } else {
    expect(row.querySelectorAll('button[aria-pressed="true"]').map(button => button.value)).toEqual([initial]);
    row.querySelectorAll('button').find(button => button.value === next)!.click();
  }
  const expected = structuredClone(seed);
  (expected.props!.dyn as Record<string, unknown>).picture_set = { [key]: next };
  expect(editor.api.collect(node)).toEqual({ record: expected, changed: true });
  expect(editor.api.changes().map((edit: { path: string }) => edit.path)).toEqual(["props.dyn.picture_set." + key]);
  expect(validateSectionContent({ ...section, components: section.components.map((n: LeadgenComponentNode) => n === picture ? expected : n) }).errors).toEqual([]);
  expect(projectSectionComponents([expected])).toEqual(projectSectionComponents([seed]));
  const broken = structuredClone(expected);
  (broken.props!.dyn as Record<string, unknown>).picture_set = { [key]: bad };
  expect(validateSectionContent({ ...section, components: [broken] }).errors.some(error => error.path.includes(key))).toBe(true);
  expect(editor.fetch.mock.calls.every(([url]) => url === "/api/admin/sites" || url.startsWith("/api/admin/ai/presets?"))).toBe(true);
});
