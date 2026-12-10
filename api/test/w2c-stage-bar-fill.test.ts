// W2-C (3): walk screen 27 stage bars (Visual bars, one value 25/50/75/100) looked empty: the walk theme keeps
// Visuals fill "primary-wash" (#EDF4FB) on a track of #dde9f5 (1.1:1), so the filled part could not be seen.
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import type { VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

// Stored Visual q_mxdxj7gw_dbq6 on /lg/walk screen 27 (2026-12-10), unchanged.
const stage1: VisualProps = {
  kind: "bars", fill: { mode: "value", seconds: 1, show: "none" },
  bars: { direction: "across", shares: false, items: [{ label: "", value: { num: 25 } }] },
} as VisualProps;
// The walk page's published theme values (custom properties on :root).
const walkTheme: Record<string, string> = {
  "--lg-dyn-visuals-fill": "primary-wash", "--lg-dyn-visuals-track": "#dde9f5", "--lg-dyn-visuals-line": "accent",
  "--lg-dyn-ink-wash": "#EDF4FB", "--lg-primary": "#0F1F3D",
};
const resolved: Record<string, string> = {
  "var(--lg-primary-wash)": "rgb(237, 244, 251)", "#dde9f5": "rgb(221, 233, 245)", "var(--lg-accent)": "rgb(54, 159, 255)",
  "#EDF4FB": "rgb(237, 244, 251)", "#0F1F3D": "rgb(15, 31, 61)", "#2E7D32": "rgb(46, 125, 50)",
};

function drawStage(theme: Record<string, string>, props: VisualProps = stage1) {
  const document = miniDocument('<html><body><section data-lg-section-id="stages"><div data-lg-dyn="Visual" data-lg-dyn-id="bar"></div></section></body></html>');
  const screen = document.querySelector("section")!;
  const host = screen.children[0]!;
  host.innerHTML = visualDef.renderServer!({ props });
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, { getPropertyValue: () => "" });
  Object.assign(host, { dispatchEvent: () => true });
  const register = vi.fn<(name: string, hooks: {
    renderComponent(comp: object, el: MiniNode): boolean; screenEnter(index: number, section: object, el: MiniNode): void;
  }) => void>();
  const sandbox = createContext({
    document, window: { __LG_DYN__: { register, vars: () => undefined, emit: vi.fn() } }, CustomEvent,
    // A browser resolves the drawn background to sRGB; custom properties come from :root.
    getComputedStyle: (el?: MiniNode) => ({
      backgroundColor: el?.style?.backgroundColor ? resolved[el.style.backgroundColor] ?? el.style.backgroundColor : "",
      getPropertyValue: (key: string) => theme[key] ?? "",
    }),
    matchMedia: () => ({ matches: true }), performance: { now: () => 0 }, setTimeout,
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined,
  });
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  hooks.renderComponent({ type: "Visual", dyn_id: "bar", props }, host);
  hooks.screenEnter(0, { section_public_id: "stages" }, screen);
  const row = host.querySelector("[data-lg-dyn-bars]")!.children[0]!;
  const track = row.children.find(child => child.style.backgroundColor)!;
  return { track, bar: track.children[0]! };
}

it("fills the stage bar in a colour that reads on the walk track", () => {
  const { bar, track } = drawStage(walkTheme);
  expect(track.style.backgroundColor).toBe("#dde9f5");
  // Theme line (accent, 2.3:1) is still too pale on this track, so the theme's primary ink is used.
  expect(bar.style.backgroundColor).toBe("#0F1F3D");
});

it("keeps a chosen theme fill that already reads on its track", () => {
  const { bar } = drawStage({ ...walkTheme, "--lg-dyn-visuals-fill": "#2E7D32" });
  expect(bar.style.backgroundColor).toBe("#2E7D32");
});

it("leaves an empty bar (value 0) in the fill colour", () => {
  const empty = { ...stage1, bars: { ...stage1.bars!, items: [{ label: "", value: { num: 0 } }] } } as VisualProps;
  expect(drawStage(walkTheme, empty).bar.style.backgroundColor).toBe("var(--lg-primary-wash)");
});
