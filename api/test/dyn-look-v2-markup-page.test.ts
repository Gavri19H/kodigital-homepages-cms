import { describe, expect, it, vi } from "vitest";
import type { PreparedFunnelBundle } from "../src/public/leadgen/bundle";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import * as registry from "../src/public/leadgen/dynamic/registry";
import * as engine from "../src/public/leadgen/look/engine";
import type { MapBinding, MapRow } from "../src/public/leadgen/look/map/index";
import * as reader from "../src/public/leadgen/look/reader";
import type { Looks } from "../src/public/leadgen/look/shape";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

// Exercise the real drawers before these catalogue rows are filled. Only the mapping data is replaced.
// The real card-shadow row stays: the panel reads its steps while it loads. No sample here uses its role or keys.
vi.mock(import("../src/public/leadgen/look/map/index"), async original => {
  const real = await original();
  function row(role: string, key: string, binding: MapBinding, options: MapRow["options"] = {}): MapRow {
    return { control: `${role}/${key}`, entry: binding.owner === "frame" ? "theme-progress" : "part-choice",
      binding, role, kind: "look", look_kind: Object.keys(options).length ? "preset" : "value", look: [key],
      options, desktop: false, why: "", owner: "S2" };
  }
  return { ...real, MAP_ROWS: [
    row("slot", "place.row", { owner: "part", path: "", owns: ["layout.row"], valueMap: [] },
      { pair: { "place.row": "with_next" }, single: { "place.row": "own" } }),
    row("progress_row", "place.region", { owner: "frame", path: "progress.position", valueMap: [] }),
    row("progress_label", "place.variant", { owner: "frame", path: "progress.show_label", valueMap: [
      { option: "Show", stored: true }, { option: "Hide", stored: false },
    ] }, { true: { "place.variant": "label" }, false: { "place.variant": "no_label" } }),
    row("answer_card", "place.variant", { owner: "part", path: "props.dyn.choice_look.look", valueMap: [
      { option: "Cards", stored: "tall_cards", path: "props.dyn.answer_style.look" },
      { option: "Pills", stored: "pills" },
    ] }, { tall_cards: { "place.variant": "cards" }, pills: { "place.variant": "pills" } }),
    row("answer_card", "state.picked.marker", { owner: "part", path: "props.selected_marker", valueMap: [] },
      { mark: { "state.picked.marker": "tick" }, wash: { "state.picked.marker": "fill" } }),
    ...real.MAP_ROWS.filter(r => r.control === "part-card/style/shadow"),
  ] };
});

type Fields = Record<string, unknown>;
type Input = { part?: Fields; progress?: Fields; funnel?: Looks; saved?: Looks; mode?: "dynamic" | "marked" | "classic" };
const samples = [
  { role: "slot", key: "place.row", value: "with_next", part: { layout: { row: "pair" } } },
  { role: "progress_row", key: "place.region", value: "in_card", progress: { position: "in_card" } },
  { role: "progress_row", key: "place.region", value: "top", progress: { position: "top" } },
  { role: "progress_label", key: "place.variant", value: "label", progress: { show_label: true } },
  { role: "answer_card", key: "place.variant", value: "cards", part: { props: { dyn: { answer_style: { look: "tall_cards" } } } } },
  { role: "answer_card", key: "place.variant", value: "pills", part: { props: { dyn: { choice_look: { look: "pills" } } } } },
  { role: "answer_card", key: "state.picked.marker", value: "tick", part: { props: { selected_marker: "mark" } } },
  { role: "answer_card", key: "state.picked.marker", value: "fill", part: { props: { selected_marker: "wash" } } },
];
const lookOf = ({ role, key, value }: typeof samples[number]): Looks => ({ [role]: { [key]: value } });
const answer = (id: string, fields?: Fields) => ({ type: "ButtonAnswerGroup", question_id: id,
  choices: [{ value: "a", label: "A" }, { value: "b", label: "B" }], ...fields });
const pair = (fields?: Fields) => [answer("q", fields), { type: "TextBlock", question_id: "t",
  props: { text: "Text" }, layout: { row: "pair" } }];

function bundle({ part, progress, funnel, saved, mode = "dynamic" }: Input = {}): PreparedFunnelBundle {
  const id = "0".repeat(26);
  const resolved = makeResolved([{ public_id: "lgs_" + id, content_version: 1 }]);
  resolved.funnel.public_id = "lgf_" + id;
  resolved.variant.public_id = "lgn_" + id;
  resolved.quote.public_id = "lgq_" + id;
  // Give both equivalence pages the same dynamic base styles. The isolation test also uses a marker alone.
  if (mode === "dynamic") resolved.funnel.show_prior_answers = 1;
  resolved.funnel.theme_json = JSON.stringify({ engine: mode === "marked" ? "dyn" : undefined, looks: funnel });
  // The smallest positive phone margin keeps the bare slot's automatic inset out of both pages.
  resolved.funnel.frame_config_json = JSON.stringify({ template: "centered", section_slot: { card: "bare" }, mobile: { side_margin_px: 1 }, progress });
  const section = resolved.sections[0]!.section;
  section.headline_text = "Question";
  section.content_json = JSON.stringify({ components: pair(part) });
  const themeRecord: ThemeRecord | null = saved ? {
    id: "theme", name: "Theme", looks: saved,
    roles: { brand_primary: "#111111", accent: "#333333", page_bg: "#ffffff", card: "#ffffff",
      text: "#222222", success: "#117733", error: "#bb2222" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } : null;
  return { resolved, shell: { answerMapVersions: {}, themeRecord, clickEvents: false } };
}

async function page(input: PreparedFunnelBundle) {
  const response = await serveFunnelShell({
    env: {}, get: () => ({ siteId: "site", hostname: "visitor.invalid" }), req: { header: () => undefined },
  } as unknown as Parameters<typeof serveFunnelShell>[0], null, input);
  expect(response.status).toBe(200);
  const html = await response.text();
  const body = html.split("<body")[1]!.split('<script type="application/json" id="lg-config">')[0]!;
  const sheet = /<style id="lg-dyn-theme">([\s\S]*?)<\/style>/.exec(html)?.[1];
  const scripts = html.match(/<script src="\/lg\/runtime\/[^"]+"/g);
  const config = JSON.parse(/id="lg-config">([^<]+)/.exec(html)![1]!);
  return { body, sheet, scripts, config };
}

describe("visitor markup after the page engine decision", () => {
  it("draws each mapped look like its old field, including answer styles and the frame", async () => {
    const bare = await page(bundle());
    for (const sample of samples) {
      const look = lookOf(sample);
      const old = await page(bundle(sample));
      const view = await page(bundle(sample.part ? { part: { look } } : { funnel: look }));
      expect([old.body, old.sheet], sample.key).not.toEqual([bare.body, bare.sheet]);
      expect(view.body, sample.key).toBe(old.body);
      expect(view.sheet, sample.key).toBe(old.sheet);
      expect(engine.stripLooks(view.config).sections, sample.key).toEqual(old.config.sections);
    }
  });

  it("applies saved and funnel looks through nested sections and popups with old and new overrides", async () => {
    for (const sample of samples) {
      const saved = lookOf(sample);
      const input = bundle({ saved });
      const old = bundle({ ...sample, saved: {} });
      for (const [fixture, fields] of [[input, undefined], [old, sample.part]] as const) {
        const row = fixture.resolved.sections[0]!;
        const content_json = JSON.stringify({ components: [{ type: "Stack", question_id: "group", children: pair(fields) }] });
        row.section.content_json = content_json;
        fixture.resolved.popups = [{ ...row, section: { ...row.section, public_id: "lgs_" + "1".repeat(26), display_mode: "popup" } }];
      }
      const view = await page(input);
      expect(view.body.match(/<section data-lg-section /g)).toHaveLength(2);
      const expected = await page(old);
      expect(view.body, sample.key).toBe(expected.body);
      expect(view.sheet, sample.key).toBe(expected.sheet);
    }
    const saved = { answer_card: { "state.picked.marker": "tick", "place.variant": "cards" },
      progress_row: { "place.region": "in_card" } };
    const part = { props: { selected_marker: "wash" } };
    const progress = { position: "top" };
    const inherited = await page(bundle({ saved, part, progress }));
    expect(inherited.body).toContain('data-r6-answer-look="tall_cards"');
    expect(inherited.body).not.toContain("lg-check-hollow");
    expect(inherited.body.indexOf('data-frame-region="progress"')).toBeLessThan(inherited.body.indexOf('data-frame-region="logo"'));
    const own = await page(bundle({ saved, progress, funnel: { progress_row: { "place.region": "in_card" } },
      part: { ...part, look: { answer_card: { "state.picked.marker": "tick" } } } }));
    expect(own.body).toContain("lg-check-hollow");
    expect(own.body).toBe((await page(bundle({ saved }))).body);
    const variant = bundle({ saved, part, funnel: { progress_row: { "place.region": "above_unit" } } });
    variant.resolved.variant.frame_overrides_json = JSON.stringify({ progress });
    expect((await page(variant)).body).toBe(inherited.body);
  });

  it("leaves every engine and pack input, stored bundle and classic drawing alone", async () => {
    const decisions = vi.spyOn(engine, "decideEngine");
    const packs = vi.spyOn(registry, "packsFor");
    const reads = vi.spyOn(reader, "markupRecord");
    async function capture(input: PreparedFunnelBundle) {
      decisions.mockClear();
      packs.mockClear();
      reads.mockClear();
      const before = JSON.stringify(input);
      const result = await page(input);
      expect(JSON.stringify(input)).toBe(before);
      expect(decisions.mock.calls.some(([i]) => "framePacks" in i)).toBe(true);
      const { sections, ...metadata } = engine.stripLooks(result.config);
      return { inputs: decisions.mock.calls.map(([i]) => ({ ...i, config: engine.stripLooks(i.config) })),
        packInputs: packs.mock.calls.map(([config, dyn]) => [engine.stripLooks(config), dyn]),
        scripts: result.scripts, config: result.sheet ? metadata : { ...metadata, sections }, classic: result.sheet ? undefined : result.body };
    }
    try {
      for (const mode of ["marked", "classic"] as const) {
        const classic = mode === "classic";
        const baseline = await capture(bundle({ mode }));
        expect(baseline.packInputs.length > 0).toBe(!classic);
        for (const sample of samples) {
          const look = lookOf(sample);
          const input = bundle({ mode, ...(sample.part ? { part: { look } } : { funnel: look }) });
          const expected = mode === "marked" && sample.role === "answer_card" && sample.key === "place.variant"
            ? { ...baseline, scripts: (await page(bundle({ mode, part: sample.part }))).scripts }
            : baseline;
          expect(await capture(input), sample.key).toEqual(expected);
          if (classic) expect(reads).not.toHaveBeenCalled();
          else {
            const decision = decisions.mock.calls.findIndex(([i]) => "framePacks" in i);
            expect(reads.mock.invocationCallOrder[0]).toBeGreaterThan(decisions.mock.invocationCallOrder[decision]!);
          }
        }
      }
    } finally {
      decisions.mockRestore();
      packs.mockRestore();
      reads.mockRestore();
    }
  });
});
