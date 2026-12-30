import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import * as presets from "../src/public/leadgen/components/presets";
import * as dto from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_ENGINE_FILE } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import * as engine from "../src/public/leadgen/look/engine";
import * as reader from "../src/public/leadgen/look/reader";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { partLookRows, partReadBack } from "../src/public/leadgen/look/write-through";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { withoutFirstMoment } from "./helpers/recorded-page";
import { SCRIPT_NAMES } from "./helpers/script-names";

afterEach(() => { vi.restoreAllMocks(); });

function fixture(components: object[]) {
  const id = "0".repeat(26);
  const resolved = makeResolved([{ public_id: "lgs_" + id, content_version: 1 }]);
  resolved.funnel.public_id = "lgf_" + id;
  resolved.variant.public_id = "lgn_" + id;
  resolved.quote.public_id = "lgq_" + id;
  const { section } = resolved.sections[0]!;
  section.headline_text = "Question";
  section.section_name = "First";
  section.content_json = JSON.stringify({ components });
  return resolved;
}

async function page(resolved: ReturnType<typeof fixture>) {
  const response = await serveFunnelShell({
    env: {}, get: () => ({ siteId: "site", hostname: "visitor.invalid" }), req: { header: () => undefined },
  } as unknown as Parameters<typeof serveFunnelShell>[0], null,
  { resolved, shell: { answerMapVersions: {}, themeRecord: null, clickEvents: false } });
  expect(response.status).toBe(200);
  const html = await response.text();
  const config: dto.LeadgenPublicConfig = JSON.parse(/id="lg-config">([^<]+)/.exec(html)![1]!);
  return { html, config, parts: config.sections[0]!.components };
}

const choice = {
  type: "ButtonAnswerGroup", question_id: "q", internal_field: "choice", answer_type: "enum",
  props: { label: "Choose" },
  choices: [{ value: "a", label: "A", style: { selected_marker: "mark" } }, { value: "b", label: "B" }],
};
const picked = { "state.picked.marker": "outline" };
const outline = { answer_style: { picked: "outline" } };
const rule = { when: "n", op: "gt", value: "2" };
const group = (...children: object[]) => ({ type: "Stack", question_id: "group", conditional: rule, children });

it("hydrates the segment count, indexed colours and chart options from a look-only part", async () => {
  const props = defaultVisualProps("bars");
  props.bars!.items.push({ label: "Second", value: { num: 80 } });
  const chart = { type: "Visual", question_id: "bars", props, look: { chart_drawing: {
    "place.variant": "segments", "place.segment_count": 7, "box.bar_colour_mode": "per_bar",
    "box.bar_colour": { items: { 0: "accent", 1: "#0abC12" } },
  } } };
  const number: LeadgenComponentNode = { type: "NumberInputQuestion", question_id: "n", internal_field: "n",
    props: { dyn: { live_line: { live_line_under: { line: "Feedback" } } } } };
  expect(dto.projectSectionComponents([number])[0]!.dyn).toHaveProperty("live_line");
  const { parts, html } = await page(fixture([number, group(chart)]));
  expect(parts.map(p => p.type)).toEqual(["NumberInputQuestion", "Stack", "Visual"]);
  expect(parts[0]!.dyn).toBeUndefined();
  const visual = parts[2]!;
  expect(visual.conditional).toEqual({ ...rule, value: 2 });
  expect(visual.props).not.toHaveProperty("dyn");
  expect(visual.props.bars).toMatchObject({
    look: "segments", segments: { count: 7 }, items: [{ colour: "accent" }, { colour: "own_0abC12" }],
  });
  expect(visual.dyn).toEqual({ chart: { bar_colour: "per_bar" } });
  expect(html).toContain(LG_DYN_PACKS["r6-p10"]!.file);
  // Studio opens a read-back draft. Its chart inputs already include the inverse fields.
  const draft = partReadBack({ components: [chart] }) as { components: LeadgenComponentNode[] };
  expect(dto.projectSectionComponents(draft.components)[0])
    .toMatchObject({ props: visual.props, dyn: visual.dyn });
});

it("reprojects only the changed popup and applies its screen rule once", () => {
  const resolved = fixture([group(choice)]);
  const popup = "lgs_" + "2".repeat(26);
  const part = { ...choice, look: { answer_card: picked } };
  const section = { ...resolved.sections[0]!.section, public_id: popup, display_mode: "popup" as const,
    content_json: JSON.stringify({ components: [part] }) };
  resolved.popups = [{ position: 1, section }];
  const show = { match: "all", conditions: [{ when: "choice", op: "eq", value: "a" }] };
  resolved.dyn = { quote: { flow: { v: 1, screens: [{ section: popup, show_when: show }] } } };
  const nodes = dto.parseSectionComponents(section.content_json);
  const view = reader.markupRecord(nodes[0]!, part.look, partLookRows(part));
  const decisions = vi.spyOn(engine, "decideEngine");
  const hydrated = dto.buildPublicConfig(resolved, getFunnelDesign(), undefined, null, undefined, false, [undefined, [view]]);
  const stored = decisions.mock.calls[0]![0].config;
  expect(hydrated.sections[0]).toBe(stored.sections[0]);
  expect(hydrated.sections[1]).not.toBe(stored.sections[1]);
  expect(stored.sections[1]!.components[0]!.dyn).toBeUndefined();
  expect(hydrated.sections[1]!.components[0]).toMatchObject({ dyn: outline, conditional: show });
});

function ownMarkers({ html, parts }: Awaited<ReturnType<typeof page>>) {
  const pack = LG_DYN_PACKS["r6-p01"]!;
  expect(html).toContain("/lg/runtime/dyn/" + pack.file);
  const doc = miniDocument(html);
  const root = doc.querySelector("[data-r6-answer-picked]")!;
  const buttons = root.querySelectorAll("button[data-lg-choice]");
  const markers = () => buttons.map(button => button.hasAttribute("data-r6-own-marker"));
  expect(markers()).toEqual([false, false]);
  Object.assign(root, { matches: (selector: string) => root.closest(selector) === root });
  const register = vi.fn();
  runInNewContext(pack.js, { window: { __LG_DYN__: { register } },
    document: { createElement: () => ({}), head: { append() {} }, addEventListener() {} } });
  const hooks = register.mock.calls[0]![1] as { decorateComponent(part: object, el: MiniNode): void };
  hooks.decorateComponent(parts[0]!, root);
  return markers();
}

it("5b: the shipped answer pack decorates only the answer with its own marker after a look save", async () => {
  const old = { ...choice, props: { ...choice.props, dyn: outline } };
  const plan = planLookSave({ scope: "part", targetId: "section", rows: partLookRows(old),
    current: { section: { content_json: { components: [old] } }, nodePath: [0] }, role: "answer_card", changes: picked });
  const { content_json } = lookSaveRequests(plan)[0]!.body as { content_json: { components: (typeof old)[] } };
  const saved = content_json.components[0]!;
  expect(saved.props.dyn).toEqual({});
  expect(saved).toHaveProperty("look.answer_card", picked);
  const marked = (node: object) => {
    const resolved = fixture([node]);
    resolved.funnel.theme_json = JSON.stringify({ engine: "dyn" });
    return page(resolved);
  };
  const before = await marked(old), after = await marked(saved);
  expect(ownMarkers(before)).toEqual([true, false]);
  expect(after.parts[0]!.dyn).toEqual(outline);
  expect(ownMarkers(after)).toEqual([true, false]);
});

it("keeps both DTO decisions and every registry decision on stored data when only frame packs select dyn", async () => {
  const decisions = vi.spyOn(engine, "decideEngine");
  async function capture(node: object) {
    decisions.mockClear();
    const resolved = fixture([group(node)]);
    resolved.funnel.frame_config_json = JSON.stringify({ version: 1, template: "centered",
      header: { enabled: true }, progress: { style: "dyn_sections" } });
    const header = "lgs_" + "1".repeat(26);
    resolved.header = [{ position: 0, section: { ...resolved.sections[0]!.section, public_id: header,
      content_json: JSON.stringify({ components: [{ type: "TextBlock", question_id: "title", props: { text: "Title" } }] }) } }];
    resolved.dyn = { quote: { header: { section: header, slots: ["centre"] } } };
    const { config, parts } = await page(resolved);
    expect(config.header?.section).toBe(header);
    expect(config.dyn).toBeUndefined(); // No screen report names on the frame-only branch.
    expect(parts.map(p => p.type)).toEqual(["ButtonAnswerGroup"]);
    expect(parts[0]!.conditional).toBeUndefined();
    const calls = decisions.mock.calls.map(([input], i) => {
      expect(input.marker).toBe(false);
      return { ...input, config: engine.stripLooks(input.config), answer: decisions.mock.results[i]!.value };
    });
    return { calls, part: parts[0]! };
  }
  const plain = await capture(choice);
  expect(plain.calls[0]!.answer).toBe("classic");
  expect(plain.calls.filter(c => c.framePacks && c.answer === "dyn")).toHaveLength(2);
  expect(plain.part.dyn).toBeUndefined();
  const drawn = await capture({ ...choice, look: { answer_card: picked } });
  expect(drawn.calls).toEqual(plain.calls);
  expect(drawn.part.dyn).toEqual(outline);
});

it("I1: keeps the parsed array and the served bytes for a dynamic page without looks", async () => {
  const parse = vi.spyOn(dto, "parseSectionComponents");
  const draw = vi.spyOn(presets, "renderSectionComponents");
  const resolved = fixture([group(choice)]);
  resolved.funnel.theme_json = JSON.stringify({ engine: "dyn" });
  const { html } = await page(resolved);
  expect(draw).toHaveBeenCalledOnce();
  expect(parse.mock.results.map(r => r.value)).toContain(draw.mock.calls[0]![2]!.storedComponents);
  // The full response at 2817a8442, before the hydration change, but for the page script's own file name: that moves with every build
  // (dyn-r7-live-render pins the names); the visit's script (l12) and the browser history's (f-history, changed by T455) stand under the names they had then. Today's three names are written out in helpers/script-names.ts, so a changed script is seen. Measured in this file: the same number on 3d404339, where the whole was still 57e7ee060fb1.
  // T455.2-10 and T455.2-11 added the line behind Back and the waiting of an early Continue: exactly these are taken out first.
  expect(html.split(LG_DYN_ENGINE_FILE)).toHaveLength(3);
  expect(createHash("sha256").update(withoutFirstMoment(html).replaceAll(SCRIPT_NAMES.engine, "engine.js").replaceAll(SCRIPT_NAMES.l12, "l12.4c617857.js").replaceAll(SCRIPT_NAMES["f-history"], "f-history.8c8ad29d.js")).digest("hex")).toBe("181dc22f399c2d71542454048bba10722645d705ad201bbe4bbc1123b18da552");
});

it("builds no markup on a classic page, even for a look that would create a dynamic group", async () => {
  const read = vi.spyOn(reader, "markupRecord");
  const { html, parts } = await page(fixture([{ ...choice, look: { answer_card: picked } }]));
  expect(read).not.toHaveBeenCalled();
  expect(html).not.toContain("/lg/runtime/dyn/");
  expect(parts[0]!.dyn).toBeUndefined();
});
