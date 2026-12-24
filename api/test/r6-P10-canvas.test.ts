import { afterAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

describe("P10 canvas and deferred charts", () => {
  it("boots the chart renderer on the existing editable hosts with their public config and sample answers", async () => {
    const { bindChartCanvas } = await import("../src/public/leadgen/dynamic/r6-p10/canvas");
    const part = {type:"Visual",question_id:"q_mxdxbxtn_48sk",props:{kind:"bars",fill:{mode:"time",seconds:9,show:"percent"}}};
    const content = {components: [part]};
    const config = {sections: [{section_public_id:"lgs_fixture", components: [{...part, dyn_id: part.question_id}]}]};
    const html = miniDocument('<div id="lg-studio-canvas-render"><div data-lg-dyn="Visual"><div class="lg-dyn-visual"></div></div></div>');
    const region = html.querySelector("#lg-studio-canvas-render")!;
    const host = region.querySelector('[data-lg-dyn="Visual"]');
    Object.assign(region, { contains: (el: unknown) => el === host });
    const boot = vi.fn();
    const appended: string[] = [];
    // The edit frame runs no script (srcdoc CSP script-src 'none'): packs must go to a helper frame, never here.
    const canvasHead: unknown[] = [];
    const doc = {
      getElementById: (id: string) => id === "lg-studio-canvas-render" ? region : null,
      contains: (el: unknown) => el === region,
      createElement: () => ({ setAttribute() {}, textContent: "" }),
      importNode: (el: unknown) => el,
      head: { appendChild(el: unknown) { canvasHead.push(el); } },
    };
    const helperDoc = {
      querySelectorAll: () => [],
      createElement: () => ({ textContent: "" }),
      head: { appendChild(el: { textContent: string }) { appended.push(el.textContent); } },
    };
    const helperFrame = {
      style: {} as Record<string, string>, attrs: {} as Record<string, string>, isConnected: true, srcdoc: "",
      contentDocument: helperDoc, contentWindow: { __LG_DYN__: { c: boot } }, onload: undefined as undefined | (() => void),
      setAttribute(name: string, value: string) { this.attrs[name] = value; },
      getAttribute(name: string) { return this.attrs[name] ?? null; },
      addEventListener(_: string, fn: () => void) { this.onload = fn; },
    };
    const frame = { contentDocument: doc, contentWindow: {}, addEventListener: vi.fn() };
    const request = vi.fn().mockResolvedValue({ ok: true, json: () => ({ preview: { events_html: "<runtime>" } }) });
    const studio = { state: () => ({public_id: "lgs_fixture"}), draftSection: () => ({ content }) };
    const parent = { getElementById: (id: string) => id === "lg-studio-canvas-frame" ? frame :
      id === "lg-dependency-answers" ? {value:'{"age":31}',addEventListener() {}} : null,
      addEventListener: vi.fn(),
      createElement: (tag: string) => { expect(tag).toBe("iframe"); return helperFrame; },
      body: { appendChild: (el: typeof helperFrame) => { setTimeout(() => el.onload!(), 0); } } };
    class PreviewParser {
      parseFromString() {
        const scripts = ["l6-text", "l6-bars", "l6", "l10-checkout"].map(name => ({getAttribute: () => name, textContent: name}));
        return {getElementById: () => ({textContent: JSON.stringify(config)}),
          querySelectorAll: (selector: string) => selector.startsWith("head") ? [] : scripts};
      }
    }
    const globals = { document: parent, window: {__LG_INSPECTOR__: {studio}}, fetch: request,
      MutationObserver: class { observe() {} disconnect() {} }, AbortController, setTimeout, clearTimeout, DOMParser: PreviewParser };
    new Function(...Object.keys(globals), bindChartCanvas)(...Object.values(globals));
    await vi.waitFor(() => expect(boot).toHaveBeenCalledTimes(1), {timeout: 4000});
    const [path, init] = request.mock.calls[0]!;
    expect(path).toBe("/api/admin/leadgen/sections/preview");
    expect(JSON.parse(init.body)).toMatchObject({runtime: true, look_read_back: true, content_json: content, section_public_id: "lgs_fixture"});
    const [hook, api] = boot.mock.calls[0]!;
    expect(hook).toBe("boot");
    expect(api.config).toEqual(config);
    expect(api.sectionEl(0)).toBe(region);
    expect(api.answers()).toEqual({age:31});
    expect(appended.slice(0, 3)).toEqual(["l6-text","l6-bars","l6"]);
    expect(appended).not.toContain("l10-checkout");
    expect(canvasHead.some(el => (el as { textContent?: string }).textContent === "l6")).toBe(false);
    expect(helperFrame.attrs["data-p10-chart-helper"]).toBe("");
    expect(inspectorClientScript()).toContain(bindChartCanvas);
  });
  it("requests the optional effects only on a screen carrying saved chart settings", () => {
    const part = { type: "Visual", question_id: "q_mxdxbxtn_48sk", props: { kind: "bars" } };
    const cfg = (sections: object[]) => ({ sections }) as unknown as LeadgenPublicConfig;
    const plain = { components: [part] }, styled = { components: [{ ...part, dyn: { chart: { bar_seconds: 1 } } }] };
    expect(packsFor(cfg([plain])).first).not.toContain("r6-p10");
    const selection = packsFor(cfg([plain, styled]));
    expect(selection.first).not.toContain("r6-p10");
    expect(selection.later).toContain("r6-p10");
  });
});
