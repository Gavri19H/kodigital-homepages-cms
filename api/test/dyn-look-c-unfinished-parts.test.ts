// EMPTY PARTS, first group: the texts and the lists (S0-0090, S0-0095). The save accepts a part that was never finished, the page leaves
// it out, Checks names it and what is missing. A part that is stored finished and then emptied is refused as before, a wrong value too.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { unfinishedParts } from "../src/admin/leadgen/dynamic/check";
import { publishLevel } from "../src/admin/leadgen/dynamic/check/live";
import type { CheckContext, CheckModel } from "../src/admin/leadgen/dynamic/check/traps";
import { embedFn } from "../src/admin/leadgen/embed-fn";
import { studioDynLibraryGroups } from "../src/admin/leadgen/dynamic/studio-slots";
import type { InspectorContext } from "../src/admin/leadgen/inspector/types";
import { ADD_PART_TYPES, module as addPart } from "../src/admin/leadgen/studio/add-part";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { finishedPart, isUnfinished, partGaps } from "../src/public/leadgen/dynamic/shared/unfinished";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { call, createDb } from "./helpers/x06-a2-sqlite";

beforeAll(() => { ensureDynamicRegistered(); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = LeadgenComponentNode;
const part = (type: string, props: object): Node => ({ type, question_id: "part", props }) as unknown as Node;
const words: Node = { type: "TextBlock", question_id: "words", props: { role: "body", text: "Words" } } as Node;
const icons = (items: unknown[]) => ({ role: "body", dyn: { icon_list: { items } } });
/** Per kind: as it is added, with one row still empty (lists), finished, with a wrong value, and what the save says of an emptied one. */
const KINDS: Record<string, { empty: object; half?: object; done: object; wrong?: object; gone: RegExp }> = {
  QuestionHeadline: { empty: {}, done: { text: "Hello" }, wrong: { text: 5 }, gone: /needs/ },
  Subheadline: { empty: { text: "  " }, done: { text: "Hello" }, wrong: { text: 5 }, gone: /needs/ },
  LegalNote: { empty: { html: "" }, done: { html: "Hello" }, wrong: { html: 5 }, gone: /needs/ },
  LoadingSteps: { empty: { steps: [], fill: { curve: "slows_end" } }, half: { steps: ["One", "", "Two"], step_seconds: [1, 2, 3] }, done: { steps: ["One", "Two"], step_seconds: [1, 3] },
    wrong: { steps: [5] }, gone: /Add 1 to 8 labelled steps/ },
  PlanStages: { empty: { stages: [] }, half: { stages: [{ tab: "A", title: "A", text: "" }, { tab: "", title: "", text: "" }, { tab: "B", title: "B", text: "" }] },
    done: { stages: [{ tab: "A", title: "A", text: "" }, { tab: "B", title: "B", text: "" }] }, wrong: { stages: [{ tab: "", title: "x".repeat(121), text: "" }] }, gone: /between 2 and 8 stages/ },
  Story: { empty: { slides: [] }, half: { slides: [{ text: "One" }, { text: "" }] }, done: { slides: [{ text: "One" }] }, wrong: { slides: [{ text: "", time: 999 }] }, gone: /between 1 and 50 slides/ },
  Reviews: { empty: { reviews: [] }, half: { reviews: [{ stars: 5, text: "", name: "" }, { stars: 4, text: "Good", name: "Ann" }] }, done: { reviews: [{ stars: 4, text: "Good", name: "Ann" }] },
    wrong: { reviews: [{ stars: 9, text: "", name: "" }] }, gone: /at least 1 review/ },
  TextBlock: { empty: icons([]), half: icons([{ title: "One" }, { title: "" }]), done: icons([{ title: "One" }]), wrong: icons([{ title: "", icon: { kind: "nothing" } }]), gone: /between 1 and 50 items/ },
};
const kinds = Object.keys(KINDS), lists = kinds.filter(kind => KINDS[kind]!.half);
const design = getFunnelDesign(null), ctx = { headline_text: "Title", picture_branding: null };
const visitor = (nodes: Node[]) => renderSectionComponents(nodes, design, ctx);
const canvas = (nodes: Node[]) => withPlainMediaUrls(() => renderSectionComponents(nodes, design, { ...ctx, studio_hidden_buttons: true }));

const api = "/api/admin/leadgen/sections";
const body = (nodes: Node[]) => ({ section_name: "Page", activity: "test", vertical: "test", headline_text: "Title", continue_mode: "button", status: "active", content_json: JSON.stringify({ components: nodes }) });
async function saved<T>(work: (db: ReturnType<typeof createDb>) => Promise<T>): Promise<T> {
  const db = createDb();
  try { return await work(db); } finally { db.close(); }
}
const stored = (reply: { json: Record<string, unknown> }) => (typeof reply.json.content_json === "string" ? JSON.parse(reply.json.content_json) : reply.json.content_json).components;

describe.each(kinds)("%s", kind => {
  const { empty, half, done, wrong, gone } = KINDS[kind]!;
  it("is saved unfinished, letter for letter, and can be finished later", () => saved(async db => {
    const made = await call(db, "POST", api, body([part(kind, empty), words]));
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    expect(stored(made)[0]).toEqual(part(kind, empty));
    const path = `${api}/${made.json.public_id}`;
    for (const props of [...(half ? [half] : []), done]) {
      const next = await call(db, "PATCH", path, { content_json: JSON.stringify({ components: [part(kind, props), words] }) });
      expect(next.status, JSON.stringify(next.json)).toBe(200);
      expect(stored(next)[0]).toEqual(part(kind, props));
    }
  }));
  it("stored finished and then emptied: refused by name, nothing changes", () => saved(async db => {
    const made = await call(db, "POST", api, body([{ type: "Stack", question_id: "box", children: [part(kind, done)] } as unknown as Node, words]));
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const path = `${api}/${made.json.public_id}`;
    const next = await call(db, "PATCH", path, { content_json: JSON.stringify({ components: [words, part(kind, empty)] }) });
    expect(next.status).toBe(400);
    expect(JSON.stringify(next.json)).toMatch(gone);
    expect(stored(await call(db, "GET", path))[0].children).toEqual([part(kind, done)]);
    // Another part of the same page, just added, is no reason to refuse.
    const added = await call(db, "PATCH", path, { content_json: JSON.stringify({ components: [part(kind, done), { ...part(kind, empty), question_id: "new" }] }) });
    expect(added.status, JSON.stringify(added.json)).toBe(200);
  }));
  it("a wrong value is refused as before", () => saved(async db => {
    if (wrong) expect((await call(db, "POST", api, body([part(kind, wrong), words]))).status).toBe(400);
  }));
  it("the page and its preview leave it out, the canvas keeps a line to pick it by", () => {
    const nodes = [part(kind, empty), words];
    expect(isUnfinished(nodes[0])).toBe(true);
    expect(visitor(nodes)).toBe(visitor([words]));
    expect(withPlainMediaUrls(() => visitor(nodes)), "Preview and Play").toBe(withPlainMediaUrls(() => visitor([words])));
    expect(projectSectionComponents(nodes)).toEqual(projectSectionComponents([words]));
    expect(canvas(nodes)).toMatch(new RegExp(`data-lg-studio-unfinished data-component-type="${kind}" data-question-id="part"[^>]*>This [^<]+ out until`));
    // Side by side it leaves no empty place.
    const place = (node: Node) => ({ ...node, layout: { row: "r1" } }) as unknown as Node;
    expect(visitor(nodes.map(place))).not.toMatch(/data-question-id="part"|<div class="lg-el"[^>]*><\/div>/);
  });
  it("finished, it is drawn and nothing is said", () => {
    const node = part(kind, done);
    expect(partGaps(node)!.says).toEqual([]);
    expect(finishedPart(node)).toBe(node);
    expect(visitor([node])).toContain(JSON.stringify(done).includes("Hello") ? "Hello" : /"([A-Z][a-z]+)"|"(A)"/.exec(JSON.stringify(done))![1] ?? "A");
    expect(canvas([node])).toBe(withPlainMediaUrls(() => visitor([node])));
  });
  it.runIf(half)("a row that is still empty is left out, the others are drawn as if it were not there", () => {
    const nodes = [part(kind, half!)];
    expect(visitor(nodes)).toBe(visitor([part(kind, done)]));
    expect(projectSectionComponents(nodes)).toEqual(projectSectionComponents([part(kind, done)]));
    expect(partGaps(nodes[0])!.says).toEqual([expect.stringMatching(/ (step|stage|slide|review|item) \d needs .+ out\.$/)]);
    expect(nodes[0], "the stored part is untouched").toEqual(part(kind, half!));
  });
});

it("a Text without words is left out too; a badge keeps its sign", () => {
  expect(visitor([part("TextBlock", { role: "body", text: "" }), words])).toBe(visitor([words]));
  expect(isUnfinished(part("TextBlock", { role: "secure_badge" }))).toBe(false);
  expect(isUnfinished({ type: "QuestionHeadline", question_id: "title", bind: "section_headline" }), "the title of the page itself").toBe(false);
});

it("Checks names each part and what is missing: a draft isn't published with it, a live funnel is warned", async () => {
  const nodes = [part("Story", KINDS.Story!.empty), { ...part("Reviews", KINDS.Reviews!.half!), question_id: "half" }, { ...part("Story", { slides: [], dyn: { hidden: true } }), question_id: "off" }, words];
  const model = { live: false, areas: {}, funnels: [], screens: [{ section: "lgs_1", nodes }], quote: { id: 1 } } as unknown as CheckModel;
  const found = await unfinishedParts(model, {} as CheckContext);
  expect(found.map(({ qid, level, message }) => [qid, level, message])).toEqual([
    ["part", "block", "This Story has no finished slide yet. The page leaves it out until then."],
    ["half", "warning", "This Reviews part: review 1 needs stars, a text and a name. The page leaves this review out."],
  ]);
  expect((["draft", "paused", "live"] as const).map(state => publishLevel(found[0]!.rule, found[0]!.level, state))).toEqual(["block", "warning", "warning"]);
  // The Studio's own list runs the same function from its text.
  expect((0, eval)(embedFn(partGaps))(nodes[0])).toEqual(partGaps(nodes[0]));
});

it("a new part of these kinds is added empty", () => {
  for (const id of ["part-iconlist", "part-loading-steps", "part-plan-stages", "part-story", "part-reviews"]) {
    const { type, addedProps, defaultProps } = ADD_PART_TYPES[id]!;
    expect(isUnfinished({ type, props: addedProps }), id).toBe(true);
    expect(partGaps({ type, props: addedProps })!.empty, id).toEqual([]);
    expect(isUnfinished({ type, props: defaultProps }), "the filled example stays for the drawings and proofs").toBe(false);
    // What "+ Add part" and the palette of the full editor put into the page.
    const seed = new RegExp(`data-part-id="${id}" draggable="true" data-part-seed="([^"]*)"`).exec(addPart.html({} as InspectorContext))![1]!;
    expect(JSON.parse(seed.replaceAll("&quot;", '"').replaceAll("&amp;", "&")), id).toEqual({ type, defaultProps: addedProps });
    expect(studioDynLibraryGroups().flatMap(group => group.tiles).find(tile => tile.defaultType === type && (type !== "TextBlock" || tile.lane === "iconlist"))!.defaultProps, id).toEqual(addedProps);
  }
});

it("no stored page of the fixture has such a part: every one is drawn as before (X71)", () => {
  const rows = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8")) as { id: number; content_json: string }[];
  const found: string[] = [];
  let seen = 0;
  const walk = (nodes: Node[] | undefined, id: number): void => nodes?.forEach(node => {
    const gaps = partGaps(node);
    if (gaps) seen++;
    if (gaps?.says.length) found.push(`${id}: ${gaps.says[0]}`);
    walk(node.children, id);
  });
  for (const row of rows) walk(JSON.parse(row.content_json).components, row.id);
  expect(seen).toBeGreaterThan(500);
  expect(found).toEqual([]);
});
