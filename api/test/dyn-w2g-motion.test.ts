// W2-G: motion to match the source walk funnel (owner ruling 2026-12-10: obvious additions needed to match the
// source are added). Walk 03 ring "Ring starts full, only the number counts"; walk 18 line chart "A dot travels
// along the line" + "Running value label". W2-G2: dyn runtime pages dim a waiting Continue to 0.4 (classic keeps 0.6).
// Drawings run the real built l6 packs on the live walk props (GET thecontentandcareer.com/lg/walk, 2026-12-10).
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { Hono } from "hono";
import type { Env } from "../src/env";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import type { PublicSiteVariables } from "../src/public/middleware";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, miniWindow, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Props = Record<string, unknown>;
// Live walk screen 03 ring and screen 18 line (stored shapes, verbatim).
const walk03 = (): Props => ({
  kind: "ring", fill: { mode: "time", seconds: 0.8, show: "number" }, end: { num: 7500 }, max: { num: 7500 },
  ring: { emoji: "🚶‍♀️", word: "STEPS", size: "medium" },
});
const walk18 = (): Props => ({
  kind: "line", fill: { mode: "time", seconds: 2, show: "number" },
  start: { var: "answer:q_q_mxdwpvs3_d4dk", format: "unit_visitor" },
  end: { var: "answer:q_q_mxdwpvrh_6db9", format: "unit_visitor" },
  line: {
    shape: "ease_out", points: 4, labels: "ends", area: true, gradient: false,
    from_date: { var: "ready:today" }, to_date: { var: "calc:c8" }, zone: { after: "end", label: "" },
  },
});
const ringWith = (animation?: string) => ({ ...walk03(), ring: { ...(walk03().ring as Props), ...(animation && { animation }) } });
const lineWith = (extra: Props) => ({ ...walk18(), line: { ...(walk18().line as Props), ...extra } });

describe("storage", () => {
  it("accepts and publishes the new settings beside the live shapes", () => {
    for (const props of [ringWith("starts_full"), ringWith("fills"), lineWith({ travelling_dot: true, running_value: true })]) {
      expect(validateVisualProps(props)).toEqual([]);
      expect(projectVisualProps(props)).toStrictEqual(props);
    }
  });
  it("refuses unknown values at their own field", () => {
    expect(validateVisualProps(ringWith("spins")).map(issue => issue.path)).toEqual(["props.ring.animation"]);
    expect(validateVisualProps(lineWith({ travelling_dot: "yes" })).map(issue => issue.path)).toEqual(["props.line.travelling_dot"]);
    expect(validateVisualProps(lineWith({ running_value: 1 })).map(issue => issue.path)).toEqual(["props.line.running_value"]);
  });
});

interface Hooks {
  renderComponent(node: Props, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}
let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
beforeAll(async () => { packs = (await buildDynamicRuntime()).packs; }, 120000);

// The l6 packs on a mini page; time is stepped by hand (requestAnimationFrame + performance.now).
function draw(props: Props, answers: Record<string, unknown> = {}) {
  const node = { props };
  const doc = miniDocument(`<html><head></head><body><section data-lg-section-id="s">
    <div data-lg-dyn="Visual" data-lg-dyn-id="v">${visualDef.renderServer!(node)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ direction: "ltr", getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  Object.assign(host, { dispatchEvent: () => true });
  const element = (tag: string) => {
    const el = Object.assign(doc.createElement(tag), { animate: () => undefined });
    if (tag === "svg") Object.assign(el, { getBoundingClientRect: () => ({ width: 358 }) });
    if (tag === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 8 });
    return el;
  };
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let now = 0, id = 0;
  let next: ((ms: number) => void) | undefined;
  const context = createContext({
    window: { __LG_DYN__: { register, vars: (ref: string) => answers[ref], emit() {} } },
    document: { ...doc, createElement: element, createElementNS: (_ns: string, tag: string) => element(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: false }), performance: { now: () => now },
    requestAnimationFrame(callback: (ms: number) => void) { next = callback; return ++id; },
    cancelAnimationFrame() {}, setTimeout, clearTimeout, CustomEvent,
  });
  for (const name of visualDef.packs) runInContext(packs[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "v", ...visualDef.project(node) }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "s" }, screen);
  return { root, at(ms: number) { now = ms; next?.(now); } };
}

describe("walk 03 ring", () => {
  const offset = (root: MiniNode) => Number(root.querySelectorAll("circle")[1]!.getAttribute("stroke-dashoffset"));
  const count = (root: MiniNode) => root.querySelector("[data-lg-dyn-count]")!.textContent;

  it("absent and Fills: the arc grows with the count, byte for byte the same drawing", () => {
    const absent = draw(walk03());
    const fills = draw(ringWith("fills"));
    const length = 2 * Math.PI * 96;
    expect(offset(absent.root)).toBeCloseTo(length);
    for (const ms of [150, 300, 600, 800]) {
      absent.at(ms);
      fills.at(ms);
      expect(fills.root.innerHTML).toBe(absent.root.innerHTML);
      expect(offset(absent.root)).toBeCloseTo(length * (1 - Math.min(1, ms / 800)));
    }
  });

  it("Ring starts full: the whole ring from 0 ms while only the number counts to 7,500", () => {
    const page = draw(ringWith("starts_full"));
    expect(offset(page.root)).toBe(0);
    const counts = [count(page.root)];
    for (const ms of [150, 300, 600, 800]) {
      page.at(ms);
      expect(offset(page.root)).toBe(0);
      counts.push(count(page.root));
    }
    expect(counts.map(text => Number(text.replace(/\D/g, "")))).toEqual([0, 1406, 2813, 5625, 7500]);
  });
});

describe("walk 18 line", () => {
  const answers = { "answer:q_q_mxdwpvs3_d4dk": 80, "answer:q_q_mxdwpvrh_6db9": 65 };
  const dot = (root: MiniNode) => root.querySelector("[data-lg-dyn-line-dot]");
  const label = (root: MiniNode) => root.querySelector("[data-lg-dyn-line-running]");

  it("absent: no travelling dot and no running label (today's drawing)", () => {
    const absent = draw(walk18(), answers);
    const off = draw(lineWith({ travelling_dot: false, running_value: false }), answers);
    for (const ms of [0, 300, 1000, 2000]) {
      absent.at(ms);
      off.at(ms);
      expect(dot(absent.root)).toBeNull();
      expect(label(absent.root)).toBeNull();
      expect(off.root.innerHTML.replace(/line-\d+-/g, "")).toBe(absent.root.innerHTML.replace(/line-\d+-/g, ""));
    }
  });

  it("a dot rides the drawing edge and the label counts 80 kg down to 65 kg", () => {
    const page = draw(lineWith({ travelling_dot: true, running_value: true }), answers);
    const seen: Array<{ x: number; y: number; value: number }> = [];
    for (const ms of [0, 150, 300, 600, 1000, 1500, 2000]) {
      page.at(ms);
      const rider = dot(page.root)!;
      expect(rider).not.toBeNull();
      expect(Number(rider.getAttribute("r"))).toBe(5);
      seen.push({
        x: parseFloat(rider.getAttribute("cx")!), y: Number(rider.getAttribute("cy")),
        value: Number(label(page.root)!.textContent.replace(/[^\d.]/g, "")),
      });
    }
    // Starts on the first point, ends on the last one (the zone after the end shortens the line to 58 % of the plot).
    const plot = [0, 1].map(i => page.root.querySelectorAll("[data-lg-dyn-plot] circle")[i === 0 ? 0 : 3]!);
    expect(seen[0]!.x).toBeCloseTo(100 * Number(plot[0]!.getAttribute("cx")) / 340, 5);
    expect(seen[0]!.y).toBeCloseTo(Number(plot[0]!.getAttribute("cy")), 5);
    expect(seen.at(-1)!.x).toBeCloseTo(100 * Number(plot[1]!.getAttribute("cx")) / 340, 5);
    expect(seen.at(-1)!.y).toBeCloseTo(Number(plot[1]!.getAttribute("cy")), 5);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]!.x).toBeGreaterThanOrEqual(seen[i - 1]!.x);
      expect(seen[i]!.value).toBeLessThanOrEqual(seen[i - 1]!.value);
    }
    expect(seen[0]!.value).toBe(80);
    expect(seen.at(-1)!.value).toBe(65);
    expect(new Set(seen.map(s => s.value)).size).toBeGreaterThan(3);
    expect(label(page.root)!.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("editor controls", () => {
  type Inspector = { select(node: LeadgenComponentNode): void; collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode } };
  beforeAll(() => { ensureDynamicRegistered(); });
  const visual = (props: Props) => ({ type: "Visual", question_id: "q_mxdxp21s_5nda", dyn_id: "q_mxdxp21s_5nda", props }) as unknown as LeadgenComponentNode;
  function open(entry: string, node: LeadgenComponentNode, control: string) {
    const document = miniDocument(renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry] }));
    const inspector = runInNewContextSafe(document);
    inspector.select(node);
    const field = document.querySelector(`[data-insp-control="${entry}/animation/${control}"]`)!;
    expect(field).not.toBeNull();
    expect(field.hidden).toBe(false);
    return { inspector, field };
  }
  function runInNewContextSafe(document: ReturnType<typeof miniDocument>): Inspector {
    return runInContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", createContext({ document, window: miniWindow() })) as Inspector;
  }
  const pick = (field: MiniNode, option: string) =>
    field.querySelectorAll("[data-insp-option]").find(button => button.getAttribute("data-insp-option") === option)!.click();

  it("Ring: untouched and re-picked Fills write nothing; starts full writes only props.ring.animation", () => {
    const node = visual(walk03());
    const before = JSON.stringify(node);
    const { inspector, field } = open("part-ring-loader", node, "ring");
    expect(field.querySelectorAll('[aria-pressed="true"]').map(b => b.getAttribute("data-insp-option"))).toEqual(["Fills"]);
    expect(inspector.collect(node).changed).toBe(false);
    pick(field, "Fills");
    expect(inspector.collect(node).changed).toBe(false);
    expect(JSON.stringify(inspector.collect(node).record)).toBe(before);
    pick(field, "Ring starts full, only the number counts");
    const saved = inspector.collect(node);
    expect(saved.changed).toBe(true);
    expect(saved.record).toEqual(visual(ringWith("starts_full")));
    expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
    const back = open("part-ring-loader", saved.record, "ring");
    pick(back.field, "Fills");
    expect(JSON.stringify(back.inspector.collect(saved.record).record)).toBe(before);
  });

  it.each([["a-dot-travels-along-the-line", "travelling_dot"], ["running-value-label", "running_value"]])(
    "Line chart %s: untouched writes nothing; on stores true; off removes it", (control, key) => {
      const node = visual(walk18());
      const before = JSON.stringify(node);
      const { inspector, field } = open("part-line-chart", node, control);
      const input = field.querySelector("[data-insp-input]")! as MiniNode & { checked: boolean; fire(type: string): void };
      expect(input.checked).toBe(false);
      expect(inspector.collect(node).changed).toBe(false);
      expect(JSON.stringify(inspector.collect(node).record)).toBe(before);
      input.checked = true;
      input.fire("change");
      const saved = inspector.collect(node);
      expect(saved.changed).toBe(true);
      expect(saved.record).toEqual(visual(lineWith({ [key]: true })));
      expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
      input.checked = false;
      input.fire("change");
      expect(JSON.stringify(inspector.collect(node).record)).toBe(before);
    });
});

describe("W2-G2 dimmed Continue on dyn runtime pages only", () => {
  const rule = '#lg-funnel-root .lg-btn:disabled,#lg-funnel-root .lg-btn[aria-disabled="true"]{opacity:.4}';
  async function page(components: unknown[]) {
    const ulid = "0".repeat(26);
    const resolved = makeResolved([{ public_id: "lgs_" + ulid, content_version: 1 }]);
    resolved.funnel.public_id = "lgf_" + ulid;
    resolved.variant.public_id = "lgn_" + ulid;
    resolved.quote.public_id = "lgq_" + ulid;
    resolved.funnel.frame_config_json = '{"template":"centered"}';
    const section = resolved.sections[0]!.section;
    section.headline_text = "Daily goals = gift cards";
    section.content_json = JSON.stringify({ components });
    const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
    app.get("/lg", c => {
      c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "walk.example", status: "active",
        vertical_slug: "health", content_version: 1, settings_version: 1 });
      return serveFunnelShell(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: null, clickEvents: false } });
    });
    const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
    expect(response.status).toBe(200);
    return response.text();
  }
  beforeAll(() => { ensureDynamicRegistered(); });

  it("the walk 03 screen (a Visual loads the dyn runtime) carries the 0.4 rule in its dyn sheet", async () => {
    const html = await page([{ type: "Visual", question_id: "q_mxdxp21s_5nda", dyn_id: "q_mxdxp21s_5nda", props: walk03() }]);
    expect(html).toContain("/lg/runtime/dyn/");
    expect(html).toMatch(/<style id="lg-dyn-theme">[^<]*\{opacity:\.4\}<\/style>/);
    expect(html).toContain(rule.replace(/</g, "\\3c "));
  });

  it("a classic page (no dyn runtime) has no such rule and keeps the 0.6 token", async () => {
    const html = await page([{ type: "TextBlock", question_id: "t", props: { role: "heading", text: "Hello" } }]);
    expect(html).not.toContain("/lg/runtime/dyn/");
    expect(html).not.toContain("{opacity:.4}");
    expect(html).toContain("opacity:0.6");
  });
});
