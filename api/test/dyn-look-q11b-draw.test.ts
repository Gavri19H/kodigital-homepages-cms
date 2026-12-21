import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const gapToken = "--lg-dyn-visuals-segment-gap";
const cornersToken = "--lg-dyn-visuals-segment-corners";
const bp = { desktopMin: "900px" };
const look = { "place.gap": 7, "box.corners.all": 6 };
const stored = { count: 5, gap_px: 1.5, corner_px: 3 };
// SHA-256 of the final markup and inline styles, drawn without a look at 2817a8442.
const charts = [
  {
    kind: "bars", mode: "look", key: "segments", selector: "[data-lg-dyn-bar-seg]",
    segmented: "8667c51ec5306d700ec9edec1fa25cc8e1ea8e4da7f78af56241c836c8922034",
    legacy: "6f289dae4a02fec5f4f9232663e9b796710aacb7ac7088edff4975231d4d65f7",
  },
  {
    kind: "scale", mode: "track", key: "blocks", selector: "[data-lg-dyn-scale-block]",
    segmented: "5c901b7ab308ca33ce512e6a2ea752c05b173abba11049a06ed784f644bb0546",
    legacy: "1f160cd5c90828c9e32681e38b694857e556e3cae1845a734ad0e9100103661e",
  },
] as const;

it("keeps segment tokens on chart_drawing and preserves theme corner steps", () => {
  expect(lookCss(LOOK_SCOPE, { headline: look }, bp)).not.toContain("--lg-dyn-visuals-segment-");
  expect(lookCss(LOOK_SCOPE, { chart_drawing: { "box.corners.all": "sm" } }, bp))
    .toContain(`${cornersToken}:var(--lg-radius-sm)!important`);
});

const doc = miniDocument("<html><body></body></html>");
const runtime = { vars: vi.fn(), emit: vi.fn() };
let visualHooks: (runtime: object) => {
  renderComponent(component: object, host: MiniNode): boolean;
  screenEnter(index: number, section: object, screen: MiniNode): void;
};
beforeAll(async () => {
  vi.stubGlobal("window", { __LG_DYN__: runtime });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("getComputedStyle", (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style[key] ?? "" }));
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("performance", { now: () => 0 });
  // Exercise the source drawers without importing browser types into the Worker project.
  const client = "../src/public/leadgen/dynamic/l6/client/";
  for (const source of ["pack-text", "bars", "scale"]) await vi.importActual(client + source);
  ({ visualHooks } = await vi.importActual<{ visualHooks: typeof visualHooks }>(client + "core"));
});
afterAll(() => vi.unstubAllGlobals());

describe.each(charts)("$kind", ({ kind, mode, key, selector, segmented, legacy }) => {
  it("writes the two lengths alongside the host radius and gap in the part rule", () => {
    const partScope = '[data-lg-look="sample"]';
    const host = `div.lg-dyn-visual--${kind}`;
    const rule = `${LOOK_SCOPE} ${host}${partScope},${LOOK_SCOPE} ${partScope} ${host}`;
    expect(lookCss(LOOK_SCOPE, { chart_drawing: { "place.gap": 7 } }, bp, { partScope }))
      .toContain(`${rule}{gap:7px!important;${gapToken}:7px!important}`);
    expect(lookCss(LOOK_SCOPE, { chart_drawing: look }, bp, { partScope }))
      .toContain(`${rule}{border-radius:6px!important;${cornersToken}:6px!important;gap:7px!important;${gapToken}:7px!important}`);
  });

  it.each([
    { name: "uses both host tokens over stored pixels", settings: stored, tokens: { [gapToken]: "7px", [cornersToken]: "6px" }, gap: 7, corners: 6 },
    { name: "honours a zero gap and stored corners", settings: stored, tokens: { [gapToken]: "0px" }, gap: 0, corners: 3 },
    { name: "honours zero corners and the stored gap", settings: stored, tokens: { [cornersToken]: "0px" }, gap: 1.5, corners: 0 },
    { name: "draws the requested count with the editor defaults", settings: { count: 7 }, tokens: {}, gap: 2, corners: 2 },
    { name: "defaults only a missing corner size", settings: { count: 4, gap_px: 0 }, tokens: {}, gap: 0, corners: 2 },
    { name: "defaults only a missing gap", settings: { count: 4, corner_px: 0 }, tokens: {}, gap: 2, corners: 0 },
    { name: "preserves the stored drawing without a look", settings: stored, tokens: {}, gap: 1.5, corners: 3, base: segmented },
    { name: "preserves the legacy drawing without geometry", settings: undefined, tokens: {}, gap: undefined, corners: undefined, base: legacy },
  ])("$name", ({ settings, tokens, gap, corners, base }) => {
    const defaults = defaultVisualProps(kind);
    const modeOnly = kind === "scale" ? { track: "blocks" } : {};
    const options = settings ? { [mode]: key, [key]: settings } : modeOnly;
    const raw = { ...defaults, [kind]: { ...defaults[kind], ...options } };
    expect(validateVisualProps(raw)).toEqual([]);
    const props = projectVisualProps(raw);
    if (settings) expect(props[kind]).toMatchObject({ [key]: { gap_px: 2, corner_px: 2, ...settings } });

    const screen = doc.createElement("section");
    screen.innerHTML = `<div data-lg-dyn="Visual" data-lg-dyn-id="v">${visualDef.renderServer!({ props })}</div>`;
    const host = screen.children[0]!;
    const root = host.querySelector(`.lg-dyn-visual--${kind}`)!;
    Object.assign(root.style, tokens, { getPropertyValue: (name: string) => root.style[name] ?? "" });
    Object.assign(host, { dispatchEvent: () => true });
    let frame!: (ms: number) => void;
    vi.stubGlobal("requestAnimationFrame", (callback: typeof frame) => { frame = callback; return 1; });
    const hooks = visualHooks(runtime);
    expect(hooks.renderComponent({ type: "Visual", dyn_id: "v", props }, host)).toBe(true);
    hooks.screenEnter(0, { section_public_id: "s" }, screen);
    frame(1000);

    if (base) {
      const bytes = JSON.stringify([host.innerHTML, host.all().map(node => node.style)]);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(base);
    }
    if (!settings) return;
    const cells = host.querySelectorAll(selector);
    expect(cells).toHaveLength(settings.count);
    expect(cells[0]!.parentNode!.style.gap).toBe(`${gap}px`);
    for (const cell of cells) expect(cell.style.borderRadius).toBe(`${corners}px`);
    expect(cells[1]!.style.marginInlineStart).toBe(gap
      ? `clamp(-${gap}px, (100% - ${settings.count}px) / ${settings.count - 1} - ${gap}px, 0px)` : undefined);
  });
});
