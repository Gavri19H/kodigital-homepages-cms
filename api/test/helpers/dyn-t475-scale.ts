// Walk 38, Walk 26, Walk 03 and WF 12 from F/prod-snapshot-3. The fallback
// records are the exported Visual nodes, so this suite also runs in CI.
import { existsSync, readFileSync } from "node:fs";
import { createContext, runInContext, Script } from "node:vm";
import { buildDynamicRuntime } from "../../scripts/build-leadgen-runtime";
import { toPublicComponent, type LeadgenPublicConfig } from "../../src/public/leadgen/config-dto";
import { EVENT_DYN_VARS } from "../../src/public/leadgen/dynamic/shared/actions";
import { packsFor } from "../../src/public/leadgen/dynamic/registry";
import { visualDef } from "../../src/public/leadgen/dynamic/l6/visual-def";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../../src/admin/leadgen/inspector/engine";
import { spec } from "../../src/admin/leadgen/inspector/spec/parts-motion";
import { PENDING_CONTROLS } from "../../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent } from "../../src/public/leadgen/components/content-schema";
import { defaultVisualProps } from "../../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument, type MiniNode } from "./mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

type Data = Record<string, unknown>;
interface Part { type: string; question_id: string; props: Data; children?: Part[] }
const path = new URL("../fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const snapshot = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as { id: number; content_json: string }[] : undefined;
const samples: Record<string, [number, Part]> = {
  "part-line-chart": [82, {"type": "Visual", "question_id": "q_mxdwyujh_aoe9", "props": {"kind": "line", "fill": {"mode": "time", "seconds": 2, "show": "none"}, "end": {"var": "answer:q_q_mxdwpvrh_6db9"}, "line": {"shape": "ease_out", "points": 4, "labels": "ends", "area": false, "gradient": false, "from_date": {"var": "ready:today"}, "to_date": {"var": "calc:c8"}, "zone": {"after": "end", "label": "Maintain weight"}, "callout": {"point": "end", "text": "Goal"}}, "axis_ticks": {"start_label": "NOW"}, "title": "Weight projection line chart", "start": {"var": "answer:q_q_mxdwpvs3_d4dk"}}}],
  "part-scale": [116, {"type": "Visual", "question_id": "q_mxdz85tv_gi96", "props": {"kind": "scale", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "start": {"var": "calc:c1"}, "scale": {"zones": [{"upto": 18.5, "tone": "mid", "label": "UNDERWEIGHT"}, {"upto": 25, "tone": "good", "label": "NORMAL"}, {"upto": 30, "tone": "mid", "label": "OVERWEIGHT"}, {"upto": 40, "tone": "bad", "label": "HIGH"}], "you_label": "You — {{v:s1}}"}, "min": {"num": 15}, "max": {"num": 40}, "dyn": {"vars": {"spans": {"s1": {"var": "calc:c1"}}}}}}],
  "part-ring-loader": [98, {"type": "Visual", "question_id": "q_mxdxp21s_5nda", "props": {"kind": "ring", "fill": {"mode": "time", "seconds": 0.8, "show": "number"}, "end": {"num": 7500}, "max": {"num": 7500}, "ring": {"emoji": "🚶‍♀️", "word": "STEPS"}}}],
  "weeks": [126, {"type": "Visual", "question_id": "q_mxeqtyyu_l9mo", "props": {"kind": "line", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "start": {"var": "answer:q_q_mxer85rd_4bek"}, "end": {"var": "answer:q_q_mxer8fbm_7lru"}, "line": {"shape": "ease_out", "points": 4, "labels": "words", "area": true, "gradient": true, "start_word": "Now", "end_word": "After 4 weeks"}, "axis_ticks": {"weeks": true, "week_word": "Week"}}}],
};

function realPart(key: string): Part {
  const [id, sample] = samples[key]!;
  if (!snapshot) return structuredClone(sample);
  function find(nodes: Part[]): Part | undefined {
    for (const node of nodes) {
      if (node.question_id === sample.question_id) return node;
      const nested = find(node.children ?? []);
      if (nested) return nested;
    }
  }
  return find(JSON.parse(snapshot.find(row => row.id === id)!.content_json).components)!;
}

const entries = { line: "part-line-chart", scale: "part-scale", ring: "part-ring-loader" } as const;
const chart = "props.dyn.chart.";
type Case = [entry: keyof typeof entries, suffix: string, path: string, before: unknown, shown: string | boolean, pick: string | boolean, after: unknown];
const pull = "style/more-placement/pull-up-over-the-part-above";
function set(node: Part, path: string, value: unknown) {
  let parent = node as unknown as Data;
  const parts = path.split(".");
  const key = parts.pop()!;
  for (const part of parts) {
    parent[part] ??= {};
    parent = parent[part] as Data;
  }
  parent[key] = value;
}

const code = new Script(inspectorClientScript());
function open(entry: string, node: Part) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = {} as { __LG_INSPECTOR__: {
    select(part: Part): void;
    collect(part: Part): { changed: boolean; record: Part };
    changes(): unknown[];
  } };
  code.runInNewContext({ document, window, selectedNode: () => node });
  const client = window.__LG_INSPECTOR__;
  client.select(node);
  return { client, field: (suffix: string) => document.querySelector(`[data-insp-control="${entry}/${suffix}"]`)! };
}


export function checkScale() {
  const node = realPart(entries.scale);
  const scale = node.props.scale as { zones: {label:string}[] };
  const suffix = "content/message-for-the-visitor-s-zone";
  const ui = open(entries.scale, node);
  const changed = scale.zones.map(({label}, zone) => {
    const field = ui.field(suffix).querySelector('[data-p10-zone="' + zone + '"]')!;
    expect(field.getAttribute("aria-label"), "zone " + zone).toBe(label);
    field.value = "Advice for " + label;
    field.fire("input");
    return { zone, message: field.value };
  });
  expect(changed.length).toBeGreaterThanOrEqual(4);
  const saved = ui.client.collect(node);
  expect(saved.changed).toBe(true);
  const record = JSON.parse(JSON.stringify(saved.record));
  expect(record.props.scale.zone_messages).toEqual(changed);
  const again = open(entries.scale, record);
  for (const {zone, message} of changed) {
    const field = again.field(suffix).querySelector('[data-p10-zone="' + zone + '"]')!;
    expect(field.value, "reload " + zone).toBe(message);
    expect(field.getAttribute("aria-label")).toBe(scale.zones[zone]!.label);
  }
  return { record, changed };
}
