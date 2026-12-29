// The same all-parts harness, part precedence and draw callback as check7Suite.
// Give the real Walk proposal priority over the generic samples.
import { chromium, type Browser } from "playwright";
import { afterAll, describe, it } from "vitest";
import { checkLoad, phaseKeys, VIEWPORTS, type LoadInput } from "../scripts/dyn-look/check7";
import { buildProposalV1, observeCopyPair } from "../scripts/looks-copy/to-v1";
import { pairCards } from "../scripts/looks-copy/pair";
import type { CaptureCard, ObsRow } from "../scripts/looks-copy/types";
import type { LookShape } from "../src/admin/leadgen/looks-copy/types";
import { read, requireResult } from "./helpers/dyn-t465-pack";
import { ROLES, LOOK_SHAPE, effectiveLook, type LookValue, type LookValues } from "../src/public/leadgen/look/index";
import { PLACES, setup, teardown, drawPlace, saveLook } from "./helpers/dyn-look-check7-pages";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { sectionDynPartId } from "../src/public/leadgen/config-dto";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { partLookRows } from "../src/public/leadgen/look/write-through";

function walkTheme() {
  const rows: ObsRow[] = [];
  for (const width of [390, 1280]) {
    const cards = (side: string): CaptureCard[] =>
      JSON.parse(read("evidence/measure/cap/walk-" + side + "-" + width, "cards.json")).cards;
    for (const [ours, orig] of pairCards(cards("ours"), cards("orig"))) {
      if (ours && orig) rows.push(...observeCopyPair(orig, ours, width));
    }
  }
  return buildProposalV1(rows, {
    funnel: "walk", shape: LOOK_SHAPE as unknown as LookShape, visible: r => r.orig !== r.ours,
  }).v1.theme;
}

let theme: ReturnType<typeof walkTheme> | undefined;
let browser: Promise<Browser> | undefined;
afterAll(async () => {
  await teardown();
  await (await browser)?.close();
});

let piece = 4;
for (const [task, ids] of [
  ["18 P10:SS-S4-04", ["answer_list", "answer_card", "button", "info_card", "input"]],
  ["19 P10:SS-S3-05", ["headline", "body_text", "legal_text"]],
] as const) for (const id of ids) for (const width of [390, 1280] as const) {
  describe("piece " + (++piece), () => {
    for (const place of PLACES) it("T465.1-" + task + " " + id + " " + place + " " + width, async () => {
      const role = ROLES.find(r => r.id === id);
      requireResult(role, "Opened check 7, missing role " + id);
      const values = (theme ??= walkTheme())[id] ?? {};
      const first = Object.fromEntries(Object.entries(values).map(([k,v]) => [k, [v]])) as NonNullable<LoadInput["first"]>;
      const page = await (await (browser ??= chromium.launch())).newPage({ viewport: VIEWPORTS[width] });
      try {
        // No network: every request the documents make is answered 404.
        await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
        const h = await setup();
        // Resolve only the part's own stored values (including mapped controls), before any theme save.
        const partLooks = new Map<string, LookValues>();
        const partNodes = new Map<string, LeadgenComponentNode>();
        // Every row, not only this role's: the element of a Text part's row follows the part's kind (rowFor), and effectiveLook picks the role.
        const rows = MAP_ROWS;
        // The resolver attaches active pop-ups and the quote header outside the variant's screen list.
        const sections = [h, ...(h.everyPart ? [h.everyPart] : [])].flatMap(({ sections, input }) =>
          [...sections, ...(input.popups ?? []).map(r => r.section), ...(input.header ?? []).map(r => r.section)]);
        for (const section of sections) {
          const { components } = JSON.parse(String(section.content_json)) as LeadgenSectionContent;
          const partId = sectionDynPartId(components);
          const nodes = [...components];
          for (const node of nodes) {
            if (node.children) nodes.push(...node.children);
            const own = effectiveLook(role.id, { node: node.look, old: { part: { node } }, rows: partLookRows(node, rows) });
            if (Object.keys(own).length) partLooks.set(`${section.public_id}/${node.question_id}`, own);
            if (node.props?.dyn || node.type === "ImageBlock") partNodes.set(`${section.public_id}/${partId(node)}`, node);
          }
        }
        const draw = async (look: Record<string, LookValue> | null, position?: Parameters<LoadInput["draw"]>[1], before?: string) => {
          const stage = h;
          if (position === "own") look = { "place.row": "own", ...look };
          if (!look) return drawPlace(stage, place, stage.record, role.id, undefined, before);
          const record = await saveLook(stage, role.id, look);
          if (typeof record === "string") throw new Error(record);
          return drawPlace(stage, place, record, role.id, undefined, before);
        };
        const frame = JSON.parse(String(h.everyPart?.funnel.frame_config_json ?? "null"));
        const result = await checkLoad({ page, role, partLooks, partNodes, frame, draw, first });
        const keys = phaseKeys(role).keys;
        const bad = keys.filter(k => !result.results.get(k)?.ok);
        requireResult(keys.length && result.elements && !bad.length,
          "Saved " + id + " in " + place + ", measured " + result.elements + " targets, " +
          (result.results.get(bad[0] ?? "")?.message ?? "missing " + bad[0]) +
          ". Expected all " + keys.length + " stored values drawn.");
      } finally { await page.close(); }
    });
  });
}
