import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";
import { custom, edge, photoPixels, pixels, prepare, preset, widths, type WidthCase } from "./helpers/dyn-t339-width";

const sample = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8"));
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});

function panel(c: WidthCase) {
  const first = structuredClone(sample.screens.find((x: any) => x.entry === c.entry).section.content_json.components[1]);
  prepare(c, first);
  const html = renderInspectorV2({ quoteId: null, sectionPublicId: null, live: true }, { entries: [c.entry] });
  const document = miniDocument('<div data-builder-studio>' + html + '</div>');
  const listeners: Array<() => void> = [];
  function emitStudioEvent(event: string) {
    if (event === "change") listeners.forEach(cb => cb());
  }
  const api = script.runInNewContext({ document, window: new EventTarget(), Event, URL, emitStudioEvent });
  function connect(node: any) {
    api.studio = {
      selected: () => node,
      state: () => ({ content: { components: [node] } }),
      on(event: string, cb: () => void) { if (event === "change") listeners.push(cb); },
    };
  }
  const field = document.querySelector(`[data-insp-control="${c.id}"]`)!;
  const pick = (label: string) => field.querySelector(`[data-insp-option="${label}"]`)!.click();
  const shown = () => field.querySelectorAll('[data-insp-option][aria-pressed="true"]').map(x => x.getAttribute("data-insp-option"));
  const reset = () => field.querySelector("[data-look-reset]");
  return { first, api, field, pick, shown, reset, connect, emitStudioEvent };
}

function draw(part: any, px?: number, bleed = false) {
  const html = renderSectionComponents([part], getFunnelDesign("default"), { picture_branding: null, headline_text: "Title" });
  const el = miniDocument(html).querySelector(`[data-question-id="${part.question_id}"]`)!;
  const css = el.getAttribute("style") ?? "";
  expect(el.hasAttribute("data-lg-picture-edge")).toBe(bleed);
  if (px) expect(css, part.type).toMatch(new RegExp(`(?:^|;)(?:max-)?width:${px}px(?:;|$)`));
  else expect(css).not.toMatch(/(?:^|;)(?:max-)?width:[0-9]+px/);
  return html;
}

describe.each(widths)("$name", c => {
  it("reads, replaces and draws each saved width beside Height without a second owner", () => {
    const { first, api, pick, shown, field, reset } = panel(c);
    let node = structuredClone(first);
    const read = (label: string) => {
      api.select(node);
      expect(shown()).toEqual([label]);
      expect(api.collect(node)).toEqual({ record: node, changed: false });
    };
    read("Full");
    expect(reset()).toBeNull();
    const start = draw(node);
    const sizes = c.picture ? photoPixels : pixels;
    const steps = [...Object.keys(sizes), ...(c.picture ? [edge] : []), custom, "Full"];
    expect(field.querySelectorAll("[data-insp-option]").map(b => b.getAttribute("data-insp-option")))
      .toEqual([...Object.keys(preset), ...(c.picture ? [edge] : []), custom]);
    for (const name of steps) {
      pick(name);
      expect(shown(), name).toEqual([name]);
      node = JSON.parse(JSON.stringify(api.collect(node).record));
      const want = structuredClone(first);
      if (name === edge) want.props.dyn = { picture: { edge_to_edge: true } };
      else want.design_overrides.size.width = name === custom ? { custom_px: c.picture ? 600 : 480 } : preset[name as keyof typeof preset];
      expect(node).toEqual(want);
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      read(name);
      const html = draw(node, name === custom ? want.design_overrides.size.width.custom_px : sizes[name as keyof typeof sizes], name === edge);
      if (name === "Full") expect(html).toBe(start);
    }
  });
  it("marks only Width and Reset removes a saved drag without touching Height or Row width", () => {
    const { first, api, shown, reset, field, connect } = panel(c);
    const node = structuredClone(first);
    node.design_overrides.size.width = { custom_px: 276 };
    connect(node);
    api.select(node);
    expect(shown()).toEqual([custom]);
    // The CMS hides explanatory prose longer than six words (inspector/layout.ts).
    expect.soft(field.querySelector("[data-r6-m05-note]")!.textContent).toBe("≈ 276 px");
    draw(node, 276);
    expect(reset(), "Reset Width beside the stored choice").not.toBeNull();
    // mini-dom dispatches registered listeners only. Call the button's DOM property handler.
    const entry = field.closest("[data-insp-entry]")!;
    Object.assign(entry, { dispatchEvent() {} });
    for (const el of field.querySelectorAll("button, select, input")) Object.assign(el, { getClientRects: () => [] });
    (reset() as any).onclick({ preventDefault() {}, stopPropagation() {} });
    expect(shown()).toEqual(["Full"]);
    expect(reset()).toBeNull();
    expect(api.collect(node).record).toEqual(first);
  });
  it("follows the canvas change and keeps the dragged width on collection", () => {
    const { first, api, pick, shown, field, connect, emitStudioEvent } = panel(c);
    const node = structuredClone(first);
    connect(node);
    api.select(node);
    pick(custom);
    node.design_overrides.size.width = { custom_px: 284 };
    emitStudioEvent("change");
    expect(shown()).toEqual([custom]);
    expect(field.querySelector("[data-r6-m05-note]")!.textContent).toContain("284 px");
    expect(api.collect(node).record).toEqual(node);
    pick("Small");
    expect(api.collect(node).record.design_overrides.size).toEqual({ height: "large", width: "s" });
  });
});
