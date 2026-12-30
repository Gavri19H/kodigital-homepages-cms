import { expect, vi } from "vitest";
import { hooks as slider } from "../../src/public/leadgen/dynamic/l1/client/inputs-slider";
import { L1_INPUT_GROUPS } from "../../src/public/leadgen/dynamic/l1/inputs";
import { scratchHooks } from "../../src/public/leadgen/dynamic/l3/client/scratch";
import { scratchOption } from "../../src/public/leadgen/dynamic/l3/options";
import { surfaces } from "./dyn-t320-surfaces";
import { cascade, state, today, widths } from "./dyn-look-p01-drawn";
import { hereView } from "../../src/admin/leadgen/looks-copy/here";
import { MAP_ROWS } from "../../src/public/leadgen/look/map";
import { reopen, selected, type Obj } from "./dyn-t320-storage";
import { miniDocument } from "./mini-dom";

// Resolve the actual variable requested by the Scratch painter against the current theme sheet.
function cover(node: Obj, width: number, css: string) {
  const doc = miniDocument("<body><div></div></body>");
  const host = doc.querySelector("div")!;
  const fills: unknown[] = [];
  const ctx = { fillStyle: "", setTransform() {}, fillRect() { fills.push(this.fillStyle); } };
  Object.assign(host, { getBoundingClientRect: () => ({ width, height: 120 }) });
  const create = doc.createElement.bind(doc);
  doc.createElement = tag => Object.assign(create(tag), { getContext: () => ctx });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("getComputedStyle", (el: Obj) => {
    const variable = el.style.color?.match(/^var\((--[\w-]+)/)?.[1];
    return { color: variable && css.match(new RegExp(variable + ":([^;}]+)"))?.[1]?.trim() };
  });
  try {
    const scratch = scratchOption.project(node.props.dyn.scratch, node);
    scratchHooks.decorateComponent!({ ...node, dyn: { scratch } } as never, host as never);
    return fills;
  } finally { vi.unstubAllGlobals(); }
}

export function checkDrawing(entry: string, saved: Obj, choice: "Medium" | "Accent" | "One handle" | "Side by side") {
  const { canvas: [canvas], visitor: [visitor] } = surfaces([saved]);
  const { theme } = state(entry);
  for (const [surface, node] of Object.entries({ canvas, visitor })) {
    const render = today.render({ theme, parts: [node] });
    const changed = { ...theme, roles: { ...theme.roles, accent: "#146CAA" } };
    const recoloured = choice === "Accent" && today.render({ theme: changed, parts: [node] });
    for (const width of widths) {
      const where = surface + " " + width;
      const page = cascade(render, width);
      const elements = (name: string) => page.visible.filter(e => e.classes.includes(name));
      if (choice === "Medium") {
        const lines = elements("lg-text-li");
        expect(lines, where).toHaveLength(node.props.dyn.icon_list.items.length);
        for (const line of lines) expect(line.style.get("font-size")?.value, where).toBe("16px");
      } else if (choice === "Accent") {
        expect(cover(node, width, render.css), where).toEqual([theme.roles.accent]);
        if (recoloured) expect(cover(node, width, recoloured.css), where).toEqual([changed.roles.accent]);
      } else if (choice === "One handle") {
        expect(elements("lg-range-input"), where).toHaveLength(1);
        expect(elements("lg-range-handle"), where).toHaveLength(1);
        const doc = miniDocument("<head></head><body>" + render.frame + "</body>");
        const host = doc.querySelector(".lg-range")!;
        const raw = node.props.dyn?.slider_look;
        const group = L1_INPUT_GROUPS.find(g => g.key === "slider_look")!;
        vi.stubGlobal("document", doc);
        try {
          slider.decorateComponent!({ ...node, dyn: { slider_look: raw && group.project(raw, node) } } as never, host as never);
          expect(host.querySelector(".l1-slider-ruler"), where).toBeNull();
        } finally { vi.unstubAllGlobals(); }
      } else {
        const bars = elements("lg-trustbar");
        expect(bars, where).toHaveLength(1);
        expect(elements("lg-trustbar-item"), where).toHaveLength(2);
        expect(bars[0]!.style.get("display")?.value, where).toBe("flex");
        expect(bars[0]!.style.get("flex-direction")?.value ?? "row", where).toBe("row");
        expect(bars[0]!.el.attrs.has("data-lg-trust-badges-look"), where).toBe(false);
      }
    }
  }
}

// The binder fixtures have only the fields under test. Supply the same sample
// content on both sides so the visitor actually draws the part at both widths.
export function checkInherited(base: Obj, draft: Obj, stored: Obj, ...ids: string[]) {
  const entry = ids[0]!.split("/")[0]!;
  const sample = state(entry);
  const draw = (node: Obj) => {
    const part = { ...sample.parts[0], ...node, props: { ...sample.parts[0].props, ...node.props } };
    const render = today.render({ ...sample, parts: [part] });
    expect(render.frame).toContain(node.question_id);
    return widths.map(width => cascade(render, width).visible.map(el =>
      [el.classes, Object.fromEntries([...el.style].map(([k, v]) => [k, v.value]))]));
  };
  // The binder reads its scalar fields immediately. The look panel and
  // canvas consume the write-through projection, as in draftAsStored.
  const reloaded = reopen(stored);
  for (const id of ids) {
    const inherited = selected(base, id);
    expect(selected(draft, id), id + " on Reset").toEqual(inherited);
    expect(selected(reloaded, id), id + " after reload").toEqual(inherited);
    const row = MAP_ROWS.find(r => r.control === id)!;
    const view = hereView({ role: row.role, section: { public_id: "s", content_json: { components: [stored] } },
      part: { partType: stored.type, partIndex: 0 } });
    expect(view.dots.filter(key => row.look.includes(key)), id).toEqual([]);
  }
  const theme = draw(base);
  expect(draw(stored)).toEqual(theme);
  expect(draw(reloaded)).toEqual(theme);
}
