import { afterEach, expect, it, vi } from "vitest";
import { withDynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import type { ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-types";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

type Sections = NonNullable<ProgressSettings["sections"]>;
const screens = ["a", "b", "pause", "c", "d", "e"];
const base: Sections = {
  segments: [
    { label: "First", screens: ["a", "b", "removed"] },
    { label: "Pick & <review>", screens: ["c"] },
    { label: "Last", screens: ["d", "e"] },
  ],
  hide_on: ["e"], hide_unmapped: false,
};
const page = '<html><body><div class="lg-frame-progress--active-own_123456 lg-frame-progress--upcoming-own_789abc" ' +
  'data-frame-region="progress"><div class="lg-progress" data-lg-dyn-progress="dyn_sections"></div></div></body></html>';

afterEach(() => vi.unstubAllGlobals());

// MiniNode stores client style assignments separately from parsed inline CSS.
function style(node: MiniNode, key: string) {
  const prefix = key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()) + ":";
  return node.style[key] ?? node.getAttribute("style")?.split(";").find(s => s.startsWith(prefix))?.slice(prefix.length);
}

function drawing(root: MiniNode) {
  const host = root.querySelector("[data-lg-dyn-progress]")!;
  if (host.parentNode!.hidden) return null;
  const cells = host.querySelectorAll("[data-lg-dyn-seg]");
  return {
    current: host.getAttribute("aria-label"), now: host.getAttribute("aria-valuenow"), max: host.getAttribute("aria-valuemax"),
    gap: style(cells[0]!.parentNode!, "gap"),
    labels: host.querySelectorAll("[data-lg-progress-label]").map(label => ({
      text: label.textContent, hidden: label.hidden, on: label.hasAttribute("data-lg-step-on"),
      above: host.children[0] === label, align: style(label, "textAlign"), margin: style(label, "marginBottom"),
      ...(!label.hidden && { weight: style(label, "fontWeight"), colour: style(label, "color"), opacity: style(label, "opacity") }),
    })),
    bars: cells.map(cell => {
      const track = cell.querySelector("[data-lg-progress-track]")!;
      const fill = track.querySelector("[data-lg-progress-fill]")!;
      return {
        radius: style(track, "borderRadius"), track: style(track, "backgroundColor"), height: style(track, "height"),
        fillRadius: style(fill, "borderRadius"), width: style(fill, "width"),
      };
    }),
  };
}

async function compare(sections: Sections, bySteps = false) {
  const doc = miniDocument(page);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { __LG_DYN__: {} }));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("getComputedStyle", () => ({
    getPropertyValue: (key: string) => key === "--lg-dyn-visuals-track" ? "primary-wash" : "",
  }));
  // Exercise the client source without bringing browser types into the Worker project.
  const { progressHooks } = await vi.importActual<{
    progressHooks(): { boot(engine: object): void; screenEnter(index: number, section: object, node: MiniNode): void };
  }>("../src/public/leadgen/dynamic/l6/client/progress");
  const hooks = progressHooks();
  const progress: ProgressSettings = { sections, ...(bySteps && { fill: { fills: "steps_passed" } }) };
  const config = { sections: screens.map(section_public_id => ({ section_public_id })), dyn: { quote: { progress } } };
  let current = 0;
  hooks.boot({ config, current: () => current });
  return Object.fromEntries(screens.map((id, index) => {
    current = index;
    hooks.screenEnter(index, config.sections[index]!, doc.root);
    const html = withDynProgressPreview(page, progress, screens, id, { track: "primary-wash" });
    const preview = drawing(parseHtml(html));
    expect(preview, id).toEqual(drawing(doc.root));
    return [id, preview] as const;
  }));
}

it("keeps each label and the original geometry without a segmented look", async () => {
  const dormant = { ...base, gap_px: 0, corner_px: 0, label: "centred" as const };
  const original = await compare(base);
  expect(await compare(dormant)).toEqual(original);
  expect(await compare({ ...dormant, look: "continuous" })).toEqual(original);
  expect(await compare({ ...base, look: "segments" })).toEqual(original);
  expect(original.c!.gap).toBe("8px");
  expect(original.c!.bars.map(bar => bar.radius)).toEqual(["999px", "999px", "999px"]);
  expect(original.c!.labels).toMatchObject([
    { text: "First", weight: "600", colour: "#123456", on: true },
    { text: "Pick & <review>", weight: "700", colour: "#123456", on: true },
    { text: "Last", weight: "500", colour: "#789abc", on: false },
  ]);
});

it("matches segmented gaps, corners and step counts with each label", async () => {
  for (const [gap_px, corner_px, label] of [[0, 24, "each"], [24, 0, undefined]] as const) {
    const rows = await compare({ ...base, look: "segments", gap_px, corner_px, label, count_current: true, hide_unmapped: true }, true);
    expect(rows.c).toMatchObject({ gap: `${gap_px}px`, now: "2", max: "3" });
    expect(rows.c!.labels.map(l => l.text)).toEqual(base.segments.map(s => s.label));
    expect(rows.c!.bars.map(bar => bar.width)).toEqual(["100%", "100%", "0%"]);
    for (const bar of rows.c!.bars) {
      expect(bar).toMatchObject({ radius: `${corner_px}px`, fillRadius: "inherit", track: "var(--lg-primary-wash)" });
    }
    expect(rows.pause).toBeNull();
    expect(rows.e).toBeNull();
  }
});

it("centres only the current label above the bars and hides it on a visible unmapped screen", async () => {
  const rows = await compare({ ...base, look: "segments", gap_px: 2.5, corner_px: 4, label: "centred" });
  for (const [id, text] of [["a", "First"], ["b", "First"], ["c", "Pick & <review>"], ["d", "Last"]] as const) {
    expect(rows[id]).toMatchObject({ current: text, gap: "2.5px", max: "5", labels: [
      { text, hidden: false, on: true, above: true, align: "center", margin: "4px", weight: "700", colour: "#123456" },
    ] });
  }
  expect(rows.b!.bars.map(bar => bar.width)).toEqual(["50%", "0%", "0%"]);
  expect(rows.pause).toMatchObject({ current: "Progress", labels: [{ hidden: true, text: "", on: false }] });
  expect(rows.e).toBeNull();

  const missing = await compare({
    ...base, look: "segments", label: "centred", hide_unmapped: true,
    segments: [{ label: "First", screens: ["removed"] }],
  });
  expect(missing.a).toMatchObject({ current: "Progress", now: "0", labels: [{ hidden: true }], bars: [{ width: "0%" }] });
});
