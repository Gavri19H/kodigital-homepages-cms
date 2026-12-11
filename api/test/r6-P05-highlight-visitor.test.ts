import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicPacks } from "../scripts/build-leadgen-runtime";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, type MiniEvent, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

let bundles: Awaited<ReturnType<typeof buildDynamicPacks>>;
beforeAll(async () => {
  // Build only the release entries exercised by this suite.
  const root = mkdtempSync(join(tmpdir(), "highlight-packs-"));
  try {
    symlinkSync(fileURLToPath(new URL("../src/public/leadgen/dynamic/highlight", import.meta.url)), join(root, "highlight"), "dir");
    mkdirSync(join(root, "l1", "client"), { recursive: true });
    symlinkSync(fileURLToPath(new URL("../src/public/leadgen/dynamic/l1/client/pack-calc.ts", import.meta.url)),
      join(root, "l1", "client", "pack-calc.ts"));
    bundles = await buildDynamicPacks(root);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
function page(props: Record<string, unknown>) {
  // Public projection and renderer on the Walk 13 stored number question followed by its summary.
  const nodes = parseSectionComponents(JSON.stringify({ components: [
    { internal_field: "heightCm", answer_type: "number", type: "NumberInputQuestion", question_id: "q_mxdwn3xs_iijc",
      props: { label: "Height", min: 100, max: 250, dyn: { units: { pair: "cm_ftin", start: "b" }, number_look: { look: "big" }, choice_look: { label: "hidden" } } }, required: true },
    { type: "BigNumber", question_id: "summary", props: { number: { num: 150 }, ...props } },
  ] }));
  const components = projectSectionComponents(nodes);
  const config = { sections: [{ components }] } as LeadgenPublicConfig;
  const html = renderSectionComponents(nodes, getFunnelDesign());
  return { config, nodes, html, component: components[1]! };
}

it("projects only valid stored appearance, selects its pack only on demand, and draws the same selectors in both preview modes", () => {
  const style = { number_size: "extra_large", number_weight: "regular", label_position: "beside", tile_labels: "caps_spaced", number_colour: "accent" };
  const shown = page({ label: "Height", dyn: { highlight_style: style } });
  expect(shown.component.dyn?.highlight_style).toEqual(style);
  expect(packsFor(page({}).config).first).not.toContain("r6-p05-highlight");
  expect(packsFor(shown.config).first).toContain("r6-p05-highlight");
  const preview = withPlainMediaUrls(() => renderSectionComponents(shown.nodes, getFunnelDesign()));
  for (const output of [shown.html, preview]) {
    expect(output).toContain('data-hl-label-position="beside"');
    expect(output).toContain('data-hl-tile-labels="caps_spaced"');
    expect(output).toContain("--lg-dyn-role-accent");
  }
  expect(preview).toContain("[data-hl-label-position");
});

it("writes the actual gap to each eligible tile and keeps a failing tile rule hidden", () => {
  const tiles = [
    { label: "Current", value: "150" },
    { label: "Goal", value: "170", rule: { when: "heightCm", op: "gt", value: 140 } },
  ];
  const style = { tiles_appear: "one_by_one", tile_gap_s: 0.55 };
  const shown = page({ tiles_under_number: tiles, dyn: { highlight_style: style } });
  expect(shown.component.dyn?.highlight_style).toEqual(style);
  // The reveal is drawn by the server; the appearance sheet is not requested for it.
  expect(packsFor(shown.config).first).not.toContain("r6-p05-highlight");
  for (const html of [shown.html, withPlainMediaUrls(() => renderSectionComponents(shown.nodes, getFunnelDesign()))]) {
    expect(html).toContain("--hl-tile-gap:0.55s");
    expect(html).toContain("data-hl-tile hidden");
  }
  expect(page({ tiles_under_number: tiles }).html).not.toContain("--hl-tile-gap:");
  expect(page({ tiles_under_number: tiles, dyn: { highlight_style: { tiles_appear: "one_by_one" } } }).html).toContain("--hl-tile-gap:0.15s");
});

function mount(props: Record<string, unknown>, answer: number, variables?: object) {
  const { html, config, component } = page(props);
  const document = miniDocument("<html><head></head><body><section>" + html + "</section></body></html>");
  const screen = document.querySelector("section")!, host = screen.querySelector('[data-lg-dyn="BigNumber"]')!;
  Object.assign(host, { dataset: {} });
  Object.assign(screen, { contains: (el: MiniNode) => screen.all().includes(el) });
  const packs: Record<string, any> = {}, timers = new Set<() => void>();
  let now = Date.UTC(2026, 0, 1);
  const frames: Array<(now: number) => void> = [];
  const window = { addEventListener: document.addEventListener,
    dispatchEvent: (event: { type: string; detail?: unknown }) => document.root.fire(event.type, { detail: event.detail } as Partial<MiniEvent> & { detail?: unknown }),
    // The real runtime (dynamic/client/registry.ts) always carries an actions table (l1-calc adds restart_timer).
    __LG_DYN__: { actions: Object.create(null) as Record<string, unknown>, register: (name: string, incoming: object) => { packs[name] = incoming; },
    c: (hook: string, field: string) => packs["l1-calc"]?.[hook]?.(field),
    vars: (ref: string) => ref === "answer:heightCm" ? answer : undefined } };
  const scope = { window, document, location: { href: "https://example.test/lg/walk?utm_source=wire" },
    navigator: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS like Mac OS X) Mobile/15E148" }, URL, URLSearchParams, matchMedia: () => ({ matches: false }),
    Date: class extends Date { static override now() { return now; } }, CustomEvent,
    setInterval(job: () => void) { timers.add(job); return job; }, clearInterval(job: () => void) { timers.delete(job); },
    requestAnimationFrame: (cb: (now: number) => void) => frames.push(cb), cancelAnimationFrame: () => {} };
  const engine = { config, answers: () => ({ heightCm: answer }), current: () => 0, sectionEl: () => screen };
  if (variables) {
    Object.assign(config, { dyn: { quote: { variables } } });
    Object.assign(config.sections[0]!, { section_public_id: "screen" });
    runInNewContext(bundles["l1-calc"]!.js, scope);
    packs["l1-calc"].boot(engine);
  }
  runInNewContext(bundles.highlight!.js, scope);
  const hooks = packs.highlight;
  hooks.boot(engine);
  hooks.renderComponent(component, host);
  if (variables) packs["l1-calc"].screenEnter(0, config.sections[0], screen);
  hooks.screenEnter(0, config.sections[0], screen);
  return { host, frame: (t: number) => frames.splice(0).forEach(cb => cb(t)), answer: (v: number) => { answer = v; hooks.answer(); },
    advance: (ms: number) => { now += ms; [...timers].forEach(job => job()); } };
}

it("fills a picked single number without requiring a mode, tile or count-up setting", () => {
  const visitor = mount({ number: { var: "answer:heightCm", format: "dec1" } }, 163);
  expect(visitor.host.querySelector("[data-hl-value]")!.textContent).toBe("163.0");
  visitor.answer(180);
  expect(visitor.host.querySelector("[data-hl-value]")!.textContent).toBe("180.0");
});

it("draws picked spans wherever they occur in a tile and responds to new answers", () => {
  const visitor = mount({ tiles_under_number: [{ label: "Height {{v:h}}", value: "{{v:h}} cm", icon: "{{v:h}}",
    spans: { h: { var: "answer:heightCm", format: "whole" } } }] }, 163);
  const row = visitor.host.querySelector("[data-hl-tile]")!;
  expect(row.querySelector("[data-hl-tile-label]")!.textContent).toBe("Height 163");
  expect(row.querySelector('[aria-hidden="true"]')!.textContent).toBe("163");
  visitor.answer(175);
  expect(row.querySelector("[data-hl-tile-value]")!.textContent).toBe("175 cm");
});

it("evaluates the shared builder's visitor facts and resolves a ready value without a separate variables setting", () => {
  const visitor = mount({ number: { var: "ready:device" }, tiles_under_number: [
    { label: "Mobile offer", value: "20", rule: { match: "all", conditions: [
      { when: "device", op: "eq", value: "mobile" }, { when: "utm_source", op: "eq", value: "wire" },
    ] } },
  ] }, 163);
  expect(visitor.host.querySelector("[data-hl-value]")!.textContent).toBe("mobile");
  expect(visitor.host.querySelector("[data-hl-tile]")!.hidden).toBe(false);
});

it("rechecks a tile on calculated answers and timer expiry through the real variables pack", () => {
  const visitor = mount({ tiles_under_number: [{ label: "Goal", value: "180", rule: { match: "all", conditions: [
    { when: "dyn:l1:calc_height", op: "gte", value: "165" },
    { when: "dyn:l1:timer_finish_ended", op: "eq", value: true },
  ] } }] }, 150, {
    calcs: [{ id: "height", tree: { var: "answer:heightCm" } }],
    timers: [{ id: "finish", start: "screen", seconds: 1 }],
  });
  const row = visitor.host.querySelector("[data-hl-tile]")!;
  expect(row.hidden).toBe(true);
  visitor.answer(170);
  expect(row.hidden).toBe(true);
  visitor.advance(1000);
  expect(row.hidden).toBe(false);
  visitor.answer(140);
  expect(row.hidden).toBe(true);
});

it("runs Steady through the shared easing on both endpoints and keeps the caption still", () => {
  const visitor = mount({ label: "After age 35", number_mode: "range", number_to: { num: 300 },
    dyn: { count_up: { seconds: 1, from: 0, speed: "steady" } } }, 170);
  visitor.frame(0); visitor.frame(500);
  expect(visitor.host.querySelector("strong")!.textContent).toBe("75–150");
  expect(visitor.host.querySelector("figcaption")!.textContent).toBe("After age 35");
});
