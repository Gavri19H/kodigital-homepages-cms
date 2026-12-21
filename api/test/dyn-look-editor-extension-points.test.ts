// S2-3.9b (draw-api §10): the editor-side extension points. CR-S6-1 studio module keys "different-here" and "copy-look",
// CR-S9-7 the part inspector's mount for header sections ("header-part"), CR-S8-4 absentOption { byDesign }, and the
// grid question type swap that keeps the question's look.
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { bindingsForDesign, collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { STUDIO_SCREEN_ACTIONS_SCRIPT } from "../src/admin/leadgen/inspector/studio-screen-actions";
import type { AbsentByDesign, Binding, EffectiveDesign } from "../src/admin/leadgen/inspector/types";
import { module as addPart } from "../src/admin/leadgen/studio/add-part";
import { module as libraryBox } from "../src/admin/leadgen/studio/library-box";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { module as play } from "../src/admin/leadgen/studio/play";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, studioModules, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { call, createDb, env, page } from "./helpers/x06-a2-sqlite";

const LOOKS_KEYS = ["different-here", "copy-look", "header-part"] as const;
const ctx = { sectionPublicId: "lgs_ext_points", quoteId: null, live: false };
const classic: StudioSectionView = {
  public_id: "lgs_ext_points", section_name: "Classic", status: "active", activity: "auto", vertical: "auto",
  headline_text: "Pick one", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
  content: { components: [
    { type: "QuestionHeadline", question_id: "h1", props: { text: "Pick one" } },
    { type: "ButtonAnswerGroup", question_id: "q1", props: { choices: [{ value: "a", label: "A" }, { value: "b", label: "B" }] } },
    { type: "ContinueButton", question_id: "c1", props: { label: "Next" } },
  ] } as unknown as StudioSectionView["content"],
};
const summary = { publishable: true, status: "ok" as const, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
const draw = () => {
  const html = renderSectionStudio(classic, summary, "<span>Active</span>", false, 0, false, [], ctx);
  return { html, script: SECTION_STUDIO_SCRIPT };
};
const looksModule = (key: typeof LOOKS_KEYS[number]) => studioModules.find(mod => mod.key === key)!;
// Fills a registered module for one test (as S6 / S9 will), then empties it again.
function filled<T>(fills: Partial<Record<typeof LOOKS_KEYS[number], { html: string; script: string }>>, run: () => T): T {
  const saved = Object.keys(fills).map(key => [looksModule(key as typeof LOOKS_KEYS[number]), { ...looksModule(key as typeof LOOKS_KEYS[number]) }] as const);
  for (const [key, fill] of Object.entries(fills)) Object.assign(looksModule(key as typeof LOOKS_KEYS[number]), { html: () => fill.html, script: fill.script });
  const restore = () => { for (const [mod, copy] of saved) Object.assign(mod, copy); };
  try {
    const out = run();
    if (out instanceof Promise) return out.finally(restore) as T;
    restore();
    return out;
  } catch (error) { restore(); throw error; }
}
const mountScript = (key: string) =>
  `window.__LG_INSPECTOR__.module('${key}', { mount: function (root) { root.setAttribute('data-mounted', 'yes'); } })`;

describe("CR-S6-1 / CR-S9-7 studio mounts", () => {
  it("registers different-here, copy-look and header-part with both look panels built on mount", () => {
    expect(studioModules.map(mod => mod.key)).toEqual(["outline", "add-part", "library-box", "preview", "play", ...LOOKS_KEYS]);
    for (const key of LOOKS_KEYS) {
      const mod = looksModule(key);
      if (key !== "header-part") expect([mod.html(ctx), mod.css, mod.script], key).toEqual(["", expect.stringContaining(`[data-studio-module="${key}"]`), expect.stringContaining(`.module('${key}',`)]);
    }
    expect(LOOKS_KEYS.map(key => looksModule(key).region)).toEqual(["inspector", "left", "inspector"]);
  });

  it("includes both look panels and omits header-part on a classic section's inspector page", () => {
    const { html, script } = draw();
    const five = [outline, addPart, libraryBox, preview, play];
    expect(miniDocument(html).querySelectorAll("[data-studio-module]").map(el => el.getAttribute("data-studio-module"))).toEqual(["preview", "outline", "copy-look", "add-part", "library-box", "play", "different-here"]);
    // Today's formula for the module styles and scripts, byte for byte.
    expect(html).toContain(`<style data-studio-modules>${[...five, looksModule("different-here"), looksModule("copy-look")].map(mod => mod.css).join("\n")}</style>`);
    expect(script).toContain([...five, looksModule("different-here"), looksModule("copy-look")].map(mod => mod.script).join("\n;\n") + "\n  " + STUDIO_SCREEN_ACTIONS_SCRIPT);
    expect(script).not.toContain("showHeaderPart");
  });

  it("writes a filled module's mount in its column; header-part starts hidden in the part inspector", () => {
    const { html, script } = filled({
      "copy-look": { html: "<p data-copy-look></p>", script: mountScript("copy-look") },
      "different-here": { html: "<p data-different-here></p>", script: mountScript("different-here") },
      "header-part": { html: "<p data-slot-picker></p>", script: mountScript("header-part") },
    }, draw);
    const left = html.slice(html.indexOf('<aside class="studio-cell-library">'), html.indexOf("</aside>"));
    const inspector = html.slice(html.indexOf('<aside class="studio-cell-inspector"'));
    expect(left).toContain('<div data-studio-module-region="left" data-studio-module="copy-look"><p data-copy-look></p></div>');
    expect(inspector.slice(0, inspector.indexOf("</aside>"))).toContain(
      '<div data-studio-module-region="inspector" data-studio-module="different-here"><p data-different-here></p></div>'
      + '<div data-studio-module-region="inspector" data-studio-module="header-part" hidden><p data-slot-picker></p></div>');
    for (const key of LOOKS_KEYS) expect(script).toContain(mountScript(key));
    expect(script).toContain("function showHeaderPart()");
  });
});

describe("CR-S8-4 absentOption byDesign (binder)", () => {
  const plain = getFunnelDesign("default") as EffectiveDesign;
  const cards = { ...plain } as EffectiveDesign;
  const layout = (absentOption: string | AbsentByDesign) => ({
    kind: "scalar" as const, owner: "part" as const, path: "props.dyn.layout", key: "layout", absentOption,
    valueMap: [{ option: "Side by side", stored: "row" }, { option: "Stacked", stored: "column" }],
  });
  const record = { props: { dyn: { layout: "column", other: 1 } } };
  const pick = (bindings: Readonly<Record<string, Binding>>, label: string) => {
    const state = load(record, { live: false });
    touch(state, "layout");
    return collect(state, bindings, () => label, () => {});
  };

  it("calls byDesign with the effective design of the place being edited and uses its label", () => {
    const byDesign = vi.fn((design: EffectiveDesign) => design === cards ? "Stacked" : "Side by side");
    const spec = { layout: layout({ byDesign }) };
    const underCards = bindingsForDesign(spec, cards);
    expect(byDesign).toHaveBeenCalledTimes(1);
    expect(byDesign.mock.calls[0]![0]).toBe(cards);
    expect(underCards.layout).toEqual({ ...layout("Stacked") });
    expect(bindingsForDesign(spec, plain).layout).toEqual({ ...layout("Side by side") });
    expect(spec.layout.absentOption).toEqual({ byDesign });
    // The resolved label acts as a string absentOption: picking it removes the stored value, the other one stores its value.
    expect(pick(underCards, "Stacked")).toEqual(pick({ layout: layout("Stacked") as Binding }, "Stacked"));
    expect(pick(underCards, "Stacked").record).toEqual({ props: { dyn: { other: 1 } } });
    expect(pick(bindingsForDesign(spec, plain), "Stacked").record).toEqual(record);
  });

  it("leaves a string absentOption exactly as today", () => {
    const byDesign = vi.fn(() => "Stacked");
    const spec: Record<string, Binding> = { layout: layout("Side by side") as Binding, other: { kind: "link", to: "view:x" } };
    expect(bindingsForDesign(spec, cards)).toBe(spec);
    const mixed = { ...spec, byDesign: layout({ byDesign }) };
    const resolved = bindingsForDesign(mixed, cards);
    expect(resolved.layout).toBe(spec.layout);
    expect(resolved.other).toBe(spec.other);
    expect(byDesign).toHaveBeenCalledTimes(1);
  });
});

describe("the full editor's grid question type swap", () => {
  it("keeps the question's look (and only that), and shows header-part only for a part of a header section", async () => {
    const db = createDb();
    try {
      const inserted = await call(db, "POST", "/api/admin/leadgen/sections", {
        section_name: "Grid", headline_text: "Details", activity: "quote_funnel", vertical: "finance",
        content_json: { components: [
          { type: "TextBlock", question_id: "intro", props: { role: "body", text: "Hello" } },
          { type: "ContinueButton", question_id: "next", props: { label: "Next" } },
        ] },
      });
      expect(inserted.status).toBe(201);
      const route = "/admin/leadgen/sections/" + inserted.json.public_id + "/edit?inspector=2";
      const html = await filled({ "header-part": { html: "<p data-slot-picker></p>", script: mountScript("header-part") } }, () => page(db, route));
      const document = miniDocument(html);
      const script = document.querySelectorAll("script").at(-1)!.textContent;
      const start = script.indexOf("(function () {\n  var dataEl ="), end = script.indexOf("  // --- first paint", start);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      const bindings = env(db);
      const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, bindings));
      const chunk = await servedWidgetChunk(document, bindings);
      const ui = runInNewContext(chunk + "\n;" + script.slice(start, end) +
        "mountStudioModule('header-part'); return { state: state, setGridQuestionType: setGridQuestionType, findRef: findRef, select: selectComponent }; }());", {
        document, fetch, URL, URLSearchParams, crypto, TextEncoder, setTimeout() {}, clearTimeout() {},
        window: { document, location: new URL("https://studio.test" + route), addEventListener() {} },
      }) as {
        state: { content: { components: unknown[] }; display_mode?: string };
        setGridQuestionType(qid: string, type: string): boolean; findRef(qid: string): { node: Record<string, unknown> }; select(qid: string | null): void;
      };

      const look = { answer_card: { "box.fill.colour": "#fde68a" } };
      const question = (id: string) => ({ type: "TwoButtonYesNo", question_id: id, internal_field: id, answer_type: "boolean",
        required: true, props: { label: "Own a car?" } });
      ui.state.content.components.unshift({ type: "QuestionGrid", question_id: "grid", children: [{ ...question("withlook"), look }, question("plain")] });
      expect(ui.setGridQuestionType("withlook", "DropdownQuestion")).toBe(true);
      expect(ui.setGridQuestionType("plain", "DropdownQuestion")).toBe(true);
      const { look: kept, ...swapped } = ui.findRef("withlook").node;
      expect(kept).toEqual(look);
      const plain = ui.findRef("plain").node;
      expect(plain.type).toBe("DropdownQuestion");
      expect(plain.look).toBeUndefined();
      expect(JSON.parse(JSON.stringify(swapped))).toEqual(JSON.parse(JSON.stringify({ ...plain, question_id: "withlook", internal_field: "withlook" })));

      const mount = document.querySelector('[data-studio-module="header-part"]') as MiniNode;
      expect(mount.getAttribute("data-mounted")).toBe("yes");
      expect(mount.hidden).toBe(true);
      ui.select("intro");
      expect(mount.hidden).toBe(true);
      ui.state.display_mode = "header";
      ui.select("next");
      expect(mount.hidden).toBe(false);
      ui.select(null);
      expect(mount.hidden).toBe(true);
      // Let the Studio's own background requests finish before the database closes.
      for (let seen = -1; seen !== fetch.mock.calls.length;) {
        seen = fetch.mock.calls.length;
        await Promise.allSettled(fetch.mock.results.map(result => result.value));
        await new Promise(resolve => setImmediate(resolve));
      }
    } finally { db.close(); }
  }, 30_000);
});
