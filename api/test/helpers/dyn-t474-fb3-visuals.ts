// Adapted from fb3-visuals.test.ts
import { readFileSync } from "node:fs";
import { createContext, runInContext, Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../../scripts/build-leadgen-runtime";
import { dynInspectorGroups } from "../../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../../src/admin/leadgen/inspector/engine";
import { validateSectionContent } from "../../src/public/leadgen/components/content-schema";
import { toPublicComponent, type LeadgenPublicConfig } from "../../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic";
import { visualDef } from "../../src/public/leadgen/dynamic/l6/visual-def";
import { visualsThemeGroup } from "../../src/public/leadgen/dynamic/l6/theme-visuals";
import { projectCheckout, renderCheckoutSkeleton, renderPricedCheckout } from "../../src/public/leadgen/dynamic/l9/model";
import { dynComponents, packsFor } from "../../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../../src/public/leadgen/dynamic/shared/actions";
import { mediaUrl } from "../../src/public/view-models/media-url";
import { miniDocument, MiniNode } from "./mini-dom";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";
import { walkFit } from "../fixtures/prod-config-fixture/r7-render.json";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
ensureDynamicRegistered();
export type Part = { type: string; question_id: string; props: Record<string, any>; children?: Part[] };
const sections: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
export function fixture(id: number, type = "Visual") {
  const flat = (list: Part[]): Part[] => list.flatMap(part => [part, ...flat(part.children ?? [])]);
  return flat(JSON.parse(sections.find(s => s.id === id)!.content_json).components).find(n => n.type === type)!;
}

const editor = new Script(inspectorClientScript());
export function inspect(node: Part, entry: string, quoteId: number | null = null) {
  const html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId }, { entries: [entry] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2");
  const window = { location, __LG_STUDIO_DYN__: { _groups: Object.create(null),
    group(key: string, impl: unknown) { this._groups[key] = impl; } },
    __LG_INSPECTOR__: undefined as unknown as {
      select(node: Part): void; collect(node: Part): { changed: boolean; record: Part };
      setColour(select: MiniNode, value: string): void;
    } };
  const context = createContext({ window, document, selectedNode: () => node, mediaSrc: mediaUrl, location,
    URLSearchParams, Event, fetch: async (url: string) => url === "/api/admin/leadgen/dyn/l1/variables?quote_id=16"
      ? Response.json({ answers: [], ready: [], settings: { calcs: [{ id: "raw", label: "Raw plan value" }], timers: [] } })
      : new Response("{}", { status: 404 }) });
  if (node.type === "Checkout") runInContext(dynInspectorGroups().find(g => g.key === "checkout")!.script, context);
  editor.runInContext(context);
  const client = window.__LG_INSPECTOR__;
  const initial = JSON.stringify(node);
  client.select(node);
  expect(client.collect(node)).toEqual({ changed: false, record: node });
  expect(JSON.stringify(node)).toBe(initial);
  function field(path: string) {
    const control = document.querySelector('[data-insp-control="' + entry + '/' + path + '"]');
    expect(control, path).toBeTruthy();
    return control!;
  }
  function change(input: MiniNode, v: string | boolean) {
    if (typeof v === "boolean") input.checked = v;
    else if (v.startsWith("own_")) client.setColour(input, v);
    else input.value = v;
    input.fire(input.tagName === "SELECT" || typeof v === "boolean" ? "change" : "input");
  }
  return { field, change, fields:()=>document.querySelectorAll("[data-insp-field]"),
    edit(path: string, value: string | boolean) {
      const f = field(path);
      const chip = f.querySelectorAll("[data-insp-option]").find(b => b.getAttribute("data-insp-option") === value);
      if (chip) chip.click();
      else change(f.querySelector("input,select,textarea")!, value);
    },
    save() {
      const { record, changed } = client.collect(node);
      expect(changed).toBe(true);
      expect(JSON.stringify(node)).toBe(initial);
      expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
      const saved: Part = JSON.parse(JSON.stringify(record));
      inspect(saved, entry);
      return saved;
    },
  };

}
