// EMPTY PARTS, first group: the texts and the lists (S0-0090, S0-0095). The save accepts a part that was never finished, the page leaves
// it out, Checks names it and what is missing. A part that is stored finished and then emptied is refused as before, a wrong value too.
import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { unfinishedParts } from "../src/admin/leadgen/dynamic/check";
import { deadEnds } from "../src/admin/leadgen/dynamic/check/traps";
import { publishLevel } from "../src/admin/leadgen/dynamic/check/live";
import type { CheckContext, CheckModel } from "../src/admin/leadgen/dynamic/check/traps";
import { embedFn } from "../src/admin/leadgen/embed-fn";
import { studioDynLibraryGroups } from "../src/admin/leadgen/dynamic/studio-slots";
import type { InspectorContext } from "../src/admin/leadgen/inspector/types";
import { ADD_PART_TYPES, module as addPart } from "../src/admin/leadgen/studio/add-part";
import type { Env } from "../src/env";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import { finishedPart, isUnfinished, partGaps } from "../src/public/leadgen/dynamic/shared/unfinished";
import type { PublicSiteVariables } from "../src/public/middleware";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { call, createDb } from "./helpers/x06-a2-sqlite";

beforeAll(() => { ensureDynamicRegistered(); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = LeadgenComponentNode;
const part = (type: string, props: object): Node => ({ type, question_id: "part", props }) as unknown as Node;
const words: Node = { type: "TextBlock", question_id: "words", props: { role: "body", text: "Words" } } as Node;
const icons = (items: unknown[]) => ({ role: "body", dyn: { icon_list: { items } } });
/** Per kind: as it is added, with one row still empty (lists), finished, with a wrong value, and what the save says of an emptied one. */
const KINDS: Record<string, { empty: object; half?: object; done: object; wrong?: object; gone: RegExp }> = {
  QuestionHeadline: { empty: { text: "" }, done: { text: "Hello" }, wrong: { text: 5 }, gone: /needs/ },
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
const design = getFunnelDesign(null), ctx = { headline_text: "Title", subheadline_text: null, picture_branding: null };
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

describe("a finished row is never lost in one save", () => {
  const KINDS_OF_ROWS: Record<string, [string, (word: string) => unknown]> = {
    LoadingSteps: ["steps", word => word], Story: ["slides", text => ({ text })], Reviews: ["reviews", text => ({ stars: 5, text, name: text })],
    PlanStages: ["stages", tab => ({ tab, title: tab, text: "" })],
  };
  const save = (kind: string, before: string[], after: string[]) => saved(async db => {
    const [key, row] = KINDS_OF_ROWS[kind]!, props = (words: string[]) => ({ [key]: words.map(row) });
    const made = await call(db, "POST", api, body([part(kind, props(before)), words]));
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    return (await call(db, "PATCH", `${api}/${made.json.public_id}`, { content_json: JSON.stringify({ components: [part(kind, props(after)), words] }) })).status;
  });
  const LOST: [string, string[]][] = [["one added in front", ["X", "A", "", "C"]], ["one added in the middle, before it", ["A", "X", "", "C"]], ["one added in the middle, after it", ["A", "", "X", "C"]],
    ["one added at the end", ["A", "", "C", "X"]], ["the first one, one added at the end", ["", "B", "C", "X"]], ["the last one, one added in front", ["X", "A", "B", ""]],
    ["together with a changed row", ["X", "A2", "", "C", "Y"]], ["emptied and moved to the end", ["A", "C", ""]]];
  const KEPT: [string, string[]][] = [["empty rows in front, in the middle and at the end", ["", "A", "", "B", "C", ""]], ["another row changed, an empty one at the end", ["A2", "B", "C", ""]],
    ["the rows turned round, an empty one at the end", ["C", "B", "A", ""]], ["a row removed", ["A", "C"]]];
  it.each(Object.keys(KINDS_OF_ROWS))("%s", async kind => {
    for (const [name, after] of LOST) expect(await save(kind, ["A", "B", "C"], after), name).toBe(400);
    for (const [name, after] of KEPT) expect(await save(kind, ["A", "B", "C"], after), name).toBe(200);
  });
});

it("a Text without words: nothing on the newer page engine, its empty line as ever on the older one; a badge keeps its sign", () => {
  const empty = part("TextBlock", { role: "body", text: "" });
  expect(visitor([empty, words])).toBe(visitor([words]));
  expect(renderSectionComponents([empty], design, { headline_text: "", subheadline_text: null })).toContain('<p class="lg-text-body" data-component-type="TextBlock" data-question-id="part"');
  expect(isUnfinished(part("TextBlock", { role: "secure_badge", text: "" }), true)).toBe(false);
  expect(isUnfinished({ type: "QuestionHeadline", question_id: "title", bind: "section_headline" }, true), "the title of the page itself").toBe(false);
});
it("a field that is absent is no unfinished part: drawn as ever, refused as ever", () => {
  for (const node of [part("QuestionHeadline", {}), part("LegalNote", {}), part("TextBlock", { role: "body" }), part("Story", {})]) {
    expect(partGaps(node), node.type).toBeNull();
    expect(visitor([node]), node.type).toContain("data-");
  }
  // A review with chosen fields is drawn with the words it has.
  const review = part("Reviews", { fields: ["text", "date"], reviews: [{ stars: 4, text: " ", name: "Jo" }, { stars: 5, text: "", name: "" }] });
  expect(visitor([review])).toContain("Jo");
  expect((finishedPart(review).props as { reviews: unknown[] }).reviews).toHaveLength(1);
});
it("emptying a finished Text is accepted as before", () => saved(async db => {
  const made = await call(db, "POST", api, body([words, part("LegalNote", { html: "Hello" })]));
  const next = await call(db, "PATCH", `${api}/${made.json.public_id}`, { content_json: JSON.stringify({ components: [{ ...words, props: { role: "body", text: "" } }, part("LegalNote", { html: "Hello" })] }) });
  expect(next.status, JSON.stringify(next.json)).toBe(200);
}));

/** The page a visitor gets: markup, settings for the page script and the list of scripts. */
async function wholePage(screens: { nodes: unknown[]; timing?: object }[], engine: string): Promise<string> {
  const resolved = makeResolved(screens.map((_, i) => ({ public_id: "lgs_" + String(i).repeat(26), content_version: 1 }))), ulid = "0".repeat(26);
  Object.assign(resolved.funnel, { public_id: "lgf_" + ulid, frame_config_json: '{"template":"centered","version":1}', theme_json: engine === "newer" ? '{"engine":"dyn"}' : null });
  resolved.variant.public_id = "lgn_" + ulid;
  resolved.quote.public_id = "lgq_" + ulid;
  screens.forEach(({ nodes, timing }, i) => Object.assign(resolved.sections[i]!.section, {
    headline_text: "Title", continue_mode: "button", content_json: JSON.stringify({ components: nodes }), continue_timing_json: timing ? JSON.stringify(timing) : null }));
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "shape.example", status: "active", vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serveFunnelShell(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: null, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
  expect(response.status).toBe(200);
  return response.text();
}
it("a live funnel whose screens get unfinished parts goes on as before: the whole page is letter for letter the same, from start to end", async () => {
  const next = { type: "ContinueButton", question_id: "next", props: { label: "Next" } };
  const waits = [{ type: "LoadingSteps", question_id: "load", props: { steps: ["One", "Two"] } }], timing = { mode: "visual" };
  const added = (at: string) => kinds.filter(kind => kind !== "TextBlock").map(kind => ({ ...part(kind, KINDS[kind]!.empty), question_id: `${at}_${kind}` }));
  const icon = (at: string) => ({ ...part("TextBlock", icons([])), question_id: at + "_icons" });
  const before = await wholePage([{ nodes: [words, next] }, { nodes: waits, timing }, { nodes: [{ ...words, question_id: "last" }, { ...next, question_id: "end" }] }], "newer");
  const now = await wholePage([{ nodes: [...added("a"), words, icon("a"), next] }, { nodes: [icon("b"), ...waits, ...added("b")], timing },
    { nodes: [{ ...words, question_id: "last" }, ...added("c"), { ...next, question_id: "end" }] }], "newer");
  expect(now).toBe(before);
  // The older engine draws catalogue parts only.
  const texts = [part("QuestionHeadline", { text: "" }), { ...part("LegalNote", { html: "" }), question_id: "small" }];
  expect(await wholePage([{ nodes: [words, ...texts, next] }], "older")).toBe(await wholePage([{ nodes: [words, next] }], "older"));
});

describe("a screen without Continue that goes on when a part finishes", () => {
  const steps = (id: string, list: string[]) => ({ type: "LoadingSteps", question_id: id, props: { steps: list } });
  const story = (id: string, list: string[]) => ({ type: "Story", question_id: id, props: { slides: list.map(text => ({ text })) } });
  const found = async (nodes: unknown[], timing: object = { mode: "visual" }) => (await deadEnds({ live: false, areas: {}, funnels: [], quote: { id: 1 }, screens: [
    { section: "lgs_1", sectionName: "Loading", page: "funnel", funnel: "f", variant: "v", position: 0, pageId: 1, continueMode: "button", continuePlacement: "inside_unit", displayMode: null, dyn: null, timing, nodes },
  ] } as unknown as CheckModel, {} as CheckContext)).map(({ level, message }) => [level, message]);
  const stuck = (says: string) => [["block", `Screen 1 has no way forward: it goes on when a part finishes, and that part isn't filled in. ${says} Fill it in or add a Continue button.`]];
  const noStep = "This Loading steps part has no finished step yet. The page leaves it out until then.", noSlide = "This Story has no finished slide yet. The page leaves it out until then.";
  it("the only part is unfinished: publishing is refused, the sentence names the screen", async () => {
    expect(await found([steps("a", [])])).toEqual(stuck(noStep));
    expect(await found([{ type: "Stack", children: [steps("a", [""])] }])).toEqual([["block", expect.stringContaining("Screen 1 has no way forward")]]);
    expect(await found([story("a", [])], { mode: "slides" })).toEqual(stuck(noSlide));
  });
  it("two parts, one unfinished: the finished one leads on, unless the screen waits for the other by name", async () => {
    expect(await found([steps("a", ["One"]), steps("b", [])])).toEqual([]);
    expect(await found([steps("a", ["One"]), steps("b", [])], { mode: "visual", part: "a" })).toEqual([]);
    expect(await found([steps("a", ["One"]), steps("b", [])], { mode: "visual", part: "b" })).toEqual(stuck(noStep));
    expect(await found([steps("a", [""]), story("b", ["One"])]), "slides are not what it waits for").toEqual([["block", expect.any(String)]]);
  });
  it("any other way on is enough; a screen without such a part is judged as before", async () => {
    expect(await found([steps("a", []), { type: "ContinueButton", question_id: "next" }])).toEqual([]);
    expect(await found([steps("a", [])], { mode: "timer", seconds: 7 })).toEqual([]);
    expect(await found([words])).toEqual([]);
  });
});

it("Checks names each part and what is missing: a draft isn't published with it, a live funnel is warned", async () => {
  const nodes = [part("Story", KINDS.Story!.empty), { ...part("Reviews", KINDS.Reviews!.half!), question_id: "half" }, { ...part("Story", { slides: [], dyn: { hidden: true } }), question_id: "off" }, words];
  const model = { live: false, areas: {}, funnels: [], screens: [{ section: "lgs_1", nodes }], quote: { id: 1 } } as unknown as CheckModel;
  const found = await unfinishedParts(model, {} as CheckContext);
  expect(found.map(({ qid, level, message }) => [qid, level, message])).toEqual([
    ["part", "block", "This Story has no finished slide yet. The page leaves it out until then."],
    ["half", "warning", "This Reviews part: review 1 needs a text and a name. The page leaves this review out."],
  ]);
  expect((["draft", "paused", "live"] as const).map(state => publishLevel(found[0]!.rule, found[0]!.level, state))).toEqual(["block", "warning", "warning"]);
  // The Studio's own list runs the same function from its text.
  expect((0, eval)(embedFn(partGaps))(nodes[0])).toEqual(partGaps(nodes[0]));
});

it("a new part of these kinds is added empty", () => {
  for (const id of ["part-iconlist", "part-loading-steps", "part-plan-stages", "part-story", "part-reviews"]) {
    const { type, addedProps, defaultProps } = ADD_PART_TYPES[id]!;
    expect(isUnfinished({ type, props: addedProps }), id).toBe(true);
    expect(partGaps({ type, props: addedProps })!.gaps, id).toEqual([]);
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
