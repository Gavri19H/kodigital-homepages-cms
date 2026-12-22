import { expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { LG_DYN_ENGINE_FILE } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { answerStyleGroup } from "../src/public/leadgen/dynamic/r6-p01/answer-style";
import * as engine from "../src/public/leadgen/look/engine";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { partLookEdits, partLookRows, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

function choice(dyn: Record<string, unknown> = {}) {
  const node: LeadgenComponentNode = {
    type: "ButtonAnswerGroup", question_id: "q", internal_field: "choice", answer_type: "enum",
    props: { label: "Choose", dyn },
    choices: ["a", "b"].map(value => ({ value, label: value, analytics_id: value })),
  };
  return { components: [node] };
}

type Content = ReturnType<typeof choice>;
function save(draft: Content, before = choice()) {
  const edits = partLookEdits(before, draft, undefined, true);
  expect(edits.map(edit => edit.row.control)).toEqual(["part-choice/style/look"]);
  return writePartEdits(partWithoutEchoes(before, draft), edits) as Content;
}

async function page(content: Content, markerOnly = false) {
  const id = "0".repeat(26);
  const resolved = makeResolved([{ public_id: "lgs_" + id, content_version: 1 }]);
  resolved.funnel.public_id = "lgf_" + id;
  resolved.variant.public_id = "lgn_" + id;
  resolved.quote.public_id = "lgq_" + id;
  // Keep the non-part pack inputs stable across saves, except in the engine isolation case.
  if (markerOnly) resolved.funnel.theme_json = JSON.stringify({ engine: "dyn" });
  else resolved.funnel.show_prior_answers = 1;
  const section = resolved.sections[0]!.section;
  section.headline_text = "Choose";
  section.content_json = JSON.stringify(content);
  const bundle = { resolved, shell: { answerMapVersions: {}, themeRecord: null, clickEvents: false } };
  const response = await serveFunnelShell({
    env: {}, get: () => ({ siteId: "site", hostname: "visitor.invalid" }), req: { header: () => undefined },
  } as unknown as Parameters<typeof serveFunnelShell>[0], null, bundle);
  expect(response.status).toBe(200);
  const html = await response.text();
  const scripts = Array.from(html.matchAll(/<script src="\/lg\/runtime\/dyn\/([^"]+)"/g), m => m[1]!);
  expect(scripts).toContain(LG_DYN_ENGINE_FILE);
  const markup = /<section data-lg-section\b[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1];
  expect(markup).toContain('data-component-type="ButtonAnswerGroup"');
  const config: LeadgenPublicConfig = JSON.parse(/id="lg-config">([^<]+)/.exec(html)![1]!);
  return { scripts, markup, part: config.sections[0]!.components[0]! };
}

const cards = { answer_style: { look: "tall_cards" } };
it("keeps cards in deferred script order after a look save on a marked page", async () => {
  const legacy = choice(cards);
  const old = await page(legacy, true);
  const current = await page(save(legacy), true);
  expect(old.scripts[1]).toBe(LG_DYN_PACKS["r6-p01"]!.file);
  expect(current.scripts).toEqual(old.scripts);
});

it("keeps both cards in walk order when only the second choice uses a saved look", async () => {
  const first = choice(cards).components[0]!;
  const pair = (second: Content) => ({ components: [first,
    { ...second.components[0]!, question_id: "q2", internal_field: "choice2" }] });
  const legacy = choice(cards);
  const old = await page(pair(legacy));
  // The first card already requests the shared script. Check the second request
  // before Set deduplication too, within the same walk before always packs.
  const requests = vi.spyOn(answerStyleGroup, "valuePacks");
  const decisions = vi.spyOn(engine, "decideEngine");
  try {
    const current = await page(pair(save(legacy)));
    expect(current.scripts).toEqual(old.scripts);
    const start = requests.mock.invocationCallOrder[0]!;
    const end = decisions.mock.invocationCallOrder.find(order => order > start)!;
    const parts = requests.mock.calls.flatMap(([, node], i) =>
      requests.mock.invocationCallOrder[i]! < end ? [node?.question_id] : []);
    expect([...new Set(parts)]).toEqual(["q", "q2"]);
  } finally {
    decisions.mockRestore();
    requests.mockRestore();
  }
});

it.each([
  ["cards", cards, "r6-p01"],
  ["list", { choice_look: { look: "list_circles" } }, "l2-choice"],
  ["picture_right", { choice_look: { look: "picture_right" } }, "l2-choice"],
  ["pills", { choice_look: { look: "pills" } }, "l2-choice"],
] as const)("serves the same %s markup and packs after the option group is emptied", async (variant, dyn, pack) => {
  const legacy = choice(dyn);
  const saved = save(legacy);
  expect(saved.components[0]!.props!.dyn).toEqual({});
  const old = await page(legacy);
  const current = await page(saved);
  expect(current.part.look).toEqual({ answer_card: { "place.variant": variant } });
  expect(current.part.dyn).toEqual(old.part.dyn);
  expect(current.markup).toBe(old.markup);
  expect(old.scripts).toContain(LG_DYN_PACKS[pack]!.file);
  expect(current.scripts).toEqual(old.scripts);
});

it("keeps the default buttons markup and packs on reset and on an explicit buttons save", async () => {
  const buttons = choice();
  const saved = save(choice(cards));
  const reset = save(structuredClone(saved), saved);
  expect(reset).toEqual(buttons);
  // The widget clears the selection for Buttons. The look panel can store buttons explicitly.
  const plan = planLookSave({ scope: "part", targetId: "section", rows: partLookRows(buttons.components[0]!),
    current: { section: { content_json: buttons }, nodePath: [0] }, role: "answer_card", changes: { "place.variant": "buttons" } });
  const explicit = (lookSaveRequests(plan)[0]!.body as { content_json: Content }).content_json;
  expect(explicit.components[0]!.look).toEqual({ answer_card: { "place.variant": "buttons" } });
  const old = await page(buttons);
  for (const content of [reset, explicit]) {
    const current = await page(content);
    expect(current.markup).toBe(old.markup);
    expect(current.scripts).toEqual(old.scripts);
  }
});

it("keeps the page on the marked engine and passes only the stored part to every decision", async () => {
  const legacy = choice(cards);
  const saved = save(legacy);
  const old = await page(legacy, true);
  const decisions = vi.spyOn(engine, "decideEngine");
  try {
    for (const content of [legacy, saved]) {
      decisions.mockClear();
      const { part, markup } = await page(content, true);
      expect(markup).toContain('data-r6-answer-look="tall_cards"');
      expect(part.dyn).toEqual(old.part.dyn);
      expect(decisions.mock.calls.some(([input]) => input.marker)).toBe(true);
      for (const [i, [input]] of decisions.mock.calls.entries()) {
        expect(part).toEqual({ ...old.part, look: content.components[0]!.look });
        expect(decisions.mock.results[i]!.value).toBe(input.marker || content === legacy ? "dyn" : "classic");
      }
    }
  } finally {
    decisions.mockRestore();
  }
});
