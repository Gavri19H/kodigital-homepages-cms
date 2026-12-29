import { afterEach, vi } from "vitest";
import { progressArea, type ProgressSettings } from "../../src/public/leadgen/dynamic/l6/progress-area";
import { EVENT_DYN_VARS } from "../../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./mini-dom";

type Sections = NonNullable<ProgressSettings["sections"]>;
const base: Sections = {
  segments: [
    { label: "First", screens: ["a", "b", "popup", "removed"] },
    { label: "Second", screens: ["c"] },
    { label: "Third", screens: ["d"] },
  ],
  hide_on: ["d"], hide_unmapped: false, count_current: false,
};
export const segmented: Sections = { ...base, look: "segments", gap_px: 6, corner_px: 3 };
const screens = ["a", "popup", "b", "c", "pause", "d"].map(section_public_id => ({
  section_public_id, components: [], ...(section_public_id === "popup" && { display_mode: "popup" }),
}));
const runtime = { vars: vi.fn<(ref: string) => string | undefined>() };
afterEach(() => vi.unstubAllGlobals());

export async function draw(sections: Sections, bySteps = false) {
  const doc = miniDocument('<html><body><div data-frame-region="progress" ' +
    'class="lg-frame-progress--active-own_123456 lg-frame-progress--upcoming-own_789abc">' +
    '<div data-lg-dyn-progress="dyn_sections"></div></div></body></html>');
  const host = doc.querySelector("[data-lg-dyn-progress]")!;
  const region = host.parentNode!;
  const win = Object.assign(new EventTarget(), { __LG_DYN__: runtime });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  doc.documentElement.style["--lg-dyn-visuals-track"] = "primary-wash";
  vi.stubGlobal("getComputedStyle", (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style[key] ?? "" }));

  // Exercise the current browser sources without importing DOM types into the Worker project.
  const client = "../../src/public/leadgen/dynamic/l6/client/";
  await vi.importActual(client + "pack-text");
  const { progressHooks } = await vi.importActual<{
    progressHooks(): { boot(engine: object): void; screenEnter(index: number, section: object, node: MiniNode): void };
  }>(client + "progress");
  const hooks = progressHooks();
  const progress = progressArea.project({ sections, ...(bySteps && { fill: { fills: "steps_passed" } }) });
  const config = { sections: screens, dyn: { quote: { progress } } };
  let current = 0;
  hooks.boot({ config, current: () => current });
  return {
    host, region, win,
    labels: () => host.querySelectorAll("[data-lg-progress-label]"),
    fills: () => host.querySelectorAll("[data-lg-progress-fill]"),
    enter(id: string, shown = id) {
      current = screens.findIndex(screen => screen.section_public_id === id);
      const index = screens.findIndex(screen => screen.section_public_id === shown);
      hooks.screenEnter(index, screens[index]!, doc.root);
    },
  };
}
