// W2-I 3: the editor preview ("Preview in" a funnel: POST /sections/preview with frame_context and
// match_live, studio/preview.ts previewRequestBody) runs no visitor script, so the frame's dyn progress
// host stayed empty and only Back showed. The preview now draws what the visitor progress pack draws on
// the edited screen. Proof sides: the real admin route over in-memory SQLite, and the real visitor pack
// (engine + l6-progress) booted in a mini DOM on the same settings.
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { dynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); ensureDynamicRegistered(); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

// Walk-fit's stored frame (wf-0839.html: dyn_counter, Back beside progress) and walk's named steps.
const ids = ["age", "goals", "smartwatch", "watch", "height"].map(() => mintPublicId("section"));
const walkSections: ProgressSettings = { sections: {
  segments: [{ label: "About you", screens: ids.slice(0, 2) }, { label: "Your plan", screens: ids.slice(2) }],
  hide_on: [ids[0]!], hide_unmapped: false,
}, counter: { hide_on: [ids[0]!] } };

function frameOf(style: "dyn_sections" | "dyn_counter") {
  return { version: 1, template: "centered", progress: { style, position: "under_header", width: "content" },
    back: { style: "round_icon", position: "beside_progress" } };
}

type Drawing = { hidden: boolean; fills: string[]; labels: string[]; counter: string };

// The visitor: frame markup + engine + the progress pack, booted on `current`.
function visitor(style: "dyn_sections" | "dyn_counter", settings: ProgressSettings, current: string): Drawing {
  const frame = renderQuoteFrame({
    frame: effectiveFrame("centered", frameOf(style) as never).frame, effectiveTokens: resolveTokens(getFunnelDesign()),
    sectionCount: ids.length, sectionsHtml: "", bannersMountHtml: "",
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const doc = miniDocument(`<html><head></head><body>${frame}</body></html>`);
  doc.readyState = "loading";
  const context = createContext({
    window: new EventTarget(), document: doc, HTMLElement: MiniNode, CustomEvent,
    getComputedStyle: () => ({ getPropertyValue: () => "" }), matchMedia: () => ({ matches: false }),
    console: { warn(_lane: string, _hook: string, error: unknown) { throw error; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context) as { c(hook: string, ...args: unknown[]): void };
  for (const pack of progressArea.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  runtime.c("boot", {
    config: { sections: ids.map(id => ({ section_public_id: id, components: [] })), dyn: { quote: { progress: settings } } },
    answers: () => ({}), current: () => ids.indexOf(current), sectionEl: () => null,
  });
  const region = doc.querySelector('[data-frame-region="progress"]')!;
  const host = doc.querySelector("[data-lg-dyn-progress]")!;
  const all = (node: MiniNode): MiniNode[] => node.children.flatMap(child => [child, ...all(child)]);
  return {
    hidden: region.hidden,
    fills: all(host).filter(node => node.style.borderRadius === "inherit").map(node => node.style.width!),
    labels: host.querySelectorAll("[data-lg-dyn-seg]").map(seg =>
      `${seg.children[0]!.textContent}|${seg.children[0]!.style.fontWeight}|${seg.children[0]!.style.opacity}`),
    counter: host.querySelector("[data-lg-dyn-counter]")?.textContent ?? "",
  };
}

function styleOf(node: MiniNode, prop: string): string | undefined {
  return (node.getAttribute("style") ?? "").split(";").map(decl => decl.split(":"))
    .find(([key]) => key === prop)?.slice(1).join(":");
}

// The preview: the server drawing of the same host.
function previewDrawing(style: "dyn_sections" | "dyn_counter", settings: ProgressSettings, current: string): Drawing {
  const drawn = dynProgressPreview(style, settings, ids, current);
  const host = parseHtml(`<div>${drawn.inner}</div>`);
  const all = (node: MiniNode): MiniNode[] => node.children.flatMap(child => [child, ...all(child)]);
  return {
    hidden: drawn.hidden,
    fills: all(host).filter(node => styleOf(node, "border-radius") === "inherit").map(node => styleOf(node, "width")!),
    labels: host.querySelectorAll("[data-lg-dyn-seg]").map(seg =>
      `${seg.children[0]!.textContent}|${styleOf(seg.children[0]!, "font-weight")}|${styleOf(seg.children[0]!, "opacity")}`),
    counter: host.querySelector("[data-lg-dyn-counter]")?.textContent ?? "",
  };
}

describe("W2-I 3: the preview draws the same progress as the visitor pack", () => {
  const cases: [string, ProgressSettings][] = [
    ["named steps", walkSections],
    ["named steps counting the current screen", { ...walkSections, sections: { ...walkSections.sections!, count_current: true } }],
    ["steps passed", { ...walkSections, fill: { fills: "steps_passed" } }],
    ["no saved settings", {}],
  ];
  for (const style of ["dyn_sections", "dyn_counter"] as const) {
    it.each(cases)(`${style}: %s on every screen`, (_name, settings) => {
      for (const id of ids) {
        const live = visitor(style, settings, id);
        const drawn = previewDrawing(style, settings, id);
        expect(drawn.hidden, id).toBe(live.hidden);
        if (live.hidden) continue;
        expect(live.fills.length, id).toBeGreaterThan(0);
        expect(drawn.fills, id).toEqual(live.fills);
        expect(drawn.labels, id).toEqual(live.labels);
        expect(drawn.counter, id).toBe(live.counter);
      }
    });
  }
});

describe("W2-I 3: POST /sections/preview (Preview in a funnel)", () => {
  const quoteId = 17;
  const funnel = mintPublicId("funnel");
  const variant = mintPublicId("funnel_variant");
  const content = { components: [{ type: "QuestionHeadline", question_id: "heading", bind: "section_headline" }] };

  function fixture(style: "dyn_sections" | "dyn_counter") {
    const db = createDb();
    onTestFinished(() => db.close());
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (?, ?, 'Walk-fit', 'quote_funnel', '["life"]')`).run(quoteId, mintPublicId("quote"));
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, frame_config_json)
      VALUES (23, ?, ?, 'Walk-fit', ?)`).run(funnel, quoteId, JSON.stringify(frameOf(style)));
    db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (31, ?, 23)").run(variant);
    for (const [i, id] of ids.entries()) {
      db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
        VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`).run(i + 1, id, `WF ${i}`, `WF ${i}`, JSON.stringify(content));
      db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (31, ?, ?)").run(i + 1, i);
    }
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'progress', ?)")
      .run(quoteId, JSON.stringify(walkSections));
    return sqliteEnv(db);
  }

  async function host(style: "dyn_sections" | "dyn_counter", current: string, matchLive = true) {
    const response = await admin.request("/api/admin/leadgen/sections/preview", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        content_json: content, headline: "Smartwatch", section_public_id: current, viewport: "mobile",
        frame_context: { funnel_public_id: funnel, variant_public_id: variant }, ...(matchLive && { match_live: true }),
      }),
    }, fixture(style));
    expect(response.status).toBe(200);
    const { preview } = await response.json() as { preview: { html: string; mobile: string } };
    expect(preview.mobile).toBe(preview.html);
    return parseHtml(preview.html).querySelector("[data-lg-dyn-progress]")!;
  }

  it("draws the counter and its bar on the edited screen", async () => {
    const el = await host("dyn_counter", ids[2]!);
    expect(el.querySelector("[data-lg-dyn-counter]")?.textContent).toBe("3 / 5");
    expect(el.getAttribute("aria-valuenow")).toBe("3");
    expect(el.getAttribute("style") ?? "").toBe("");
    expect(el.innerHTML).toContain("width:60%");
  });

  it("draws the named steps with the earlier step full", async () => {
    const el = await host("dyn_sections", ids[3]!);
    expect(el.querySelectorAll("[data-lg-dyn-seg]").map(seg => seg.children[0]!.textContent)).toEqual(["About you", "Your plan"]);
    expect(el.innerHTML).toContain("width:100%");
    expect(el.innerHTML).toContain("width:33.33333333333333%");
  });

  it("hides progress and omits Back on the first screen, then draws Back beside progress", async () => {
    const el = await host("dyn_counter", ids[0]!);
    expect(el.children).toHaveLength(0);
    const region = el.closest('[data-frame-region="progress"]')!;
    expect(region.hasAttribute("hidden")).toBe(true);
    expect(region.getAttribute("style")).toContain("display:none");
    expect(region.querySelector('[data-frame-region="back"]')).toBeNull();
    const later = await host("dyn_counter", ids[2]!);
    expect(later.closest('[data-frame-region="progress"]')!.querySelector('[data-frame-region="back"]')).not.toBeNull();
  });

  it("keeps the earlier preview for a screen that is not in this version", async () => {
    const el = await host("dyn_counter", mintPublicId("section"));
    expect(el.children).toHaveLength(0);
    expect(el.closest('[data-frame-region="progress"]')!.hasAttribute("hidden")).toBe(false);
  });

  it("keeps the earlier preview without match_live", async () => {
    const el = await host("dyn_sections", ids[2]!, false);
    expect(el.children).toHaveLength(0);
    expect(el.closest('[data-frame-region="progress"]')!.hasAttribute("hidden")).toBe(false);
  });
});

describe("W2-I 3: preview colours follow the funnel's dyn theme sheet", () => {
  it("reads the palette names an unthemed dyn page declares", async () => {
    const { visualsColours } = await import("../src/admin/leadgen/dynamic/l6/preview-progress");
    const { dynThemeCss } = await import("../src/public/leadgen/designs/theme-dyn");
    expect(visualsColours(dynThemeCss(null, resolveTokens(getFunnelDesign()).roles)))
      .toEqual({ line: "primary", labels: "text", track: "border" });
  });

  it("resolves a themed chart default through the sheet's role variables, as getComputedStyle does", async () => {
    const { visualsColours } = await import("../src/admin/leadgen/dynamic/l6/preview-progress");
    const sheet = ":root{--lg-dyn-visuals-labels:#263345;--lg-dyn-visuals-line:primary;" +
      "--lg-dyn-visuals-track:var(--lg-dyn-role-text_muted,border)}:root{--lg-dyn-role-text_muted:#6b7280}";
    const colours = visualsColours(sheet);
    expect(colours).toEqual({ line: "primary", labels: "#263345", track: "#6b7280" });
    const drawn = dynProgressPreview("dyn_counter", {}, ids, ids[1]!, colours);
    expect(drawn.inner).toContain("background-color:#6b7280");
    expect(drawn.inner).toContain("background-color:var(--lg-primary)");
    expect(drawn.inner).toContain("color:#263345");
  });
});
