// FULL-FP: the answer toast's own "Look" buttons (Soft / Solid / Outline, widget r6-p11-2) are an edit of the part:
// picking one marks the draft changed (the Studio's Save turns on) and Save writes props.dyn.answer_toast.look — before
// the fix the button only pressed itself, so Save stayed off and nothing was written. Driven on the real toast question
// of prod-snapshot-3 (section 72, q_mxdwnq4j_fge6; its exported shape when the snapshot is not on disk) through the
// all-inline inspector script, as the Studio panel runs it. Opening and saving without an edit still writes nothing.
import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = Record<string, unknown> & { type: string; question_id: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const fallbackQuestion: Node = {
  type: "IconCardAnswerGrid", question_id: "q_mxdwnq4j_fge6", question_key: "motivation", internal_field: "motivation",
  answer_type: "single",
  choices: [{ label: "Walking with a community", value: "community", analytics_id: "community", icon: "🤝" },
    { label: "Earning gift cards", value: "gifts", analytics_id: "gifts", icon: "🎁" }],
  props: { dyn: { after_answer: { then: "message_move", delay_ms: 1200, messages: {
    community: { text: "🤝 You're never walking alone here." }, gifts: { text: "🎁 Every step counts toward rewards." } } } } },
};
function* walk(nodes: Node[] | undefined): Generator<Node> {
  for (const node of nodes ?? []) { yield node; yield* walk(node.children); }
}
const rows: { id: number; content_json: string }[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
const section = rows.find(row => row.id === 72);
const realQuestion = (section ? [...walk(JSON.parse(section.content_json).components)] : [])
  .find(node => node.question_id === "q_mxdwnq4j_fge6") ?? fallbackQuestion;

const toast = "part-answer-toast";
const clientScript = new Script(inspectorClientScript());

function open(node: Node) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: 16, sectionPublicId: "lgs_walk" }, { entries: [toast] }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
    populate(entry: string, record: object): void;
    collect<T>(record: T): { record: T; changed: boolean };
    changes(): { path: string; control: string }[];
    on(event: string, fn: () => void): void;
  } };
  clientScript.runInNewContext({ document, window });
  const client = window.__LG_INSPECTOR__;
  const published = vi.fn();
  client.on("changes", published);
  client.populate(toast, node);
  const look = (name: string) => document.querySelector(`[data-insp-entry="${toast}"] [data-r6-toast-look="${name}"]`)!;
  return { client, look, published };
}

it("the real toast question opens untouched: nothing changed, nothing written", () => {
  const node = structuredClone(realQuestion);
  const before = JSON.stringify(node);
  const { client, look } = open(node);
  expect(look("soft").getAttribute("aria-pressed")).toBe("false");
  expect(client.changes()).toEqual([]);
  const result = client.collect(node);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(before);
});

it.each(["soft", "solid", "outline"])("picking the %s look marks the part changed and Save writes only that look", name => {
  const node = structuredClone(realQuestion);
  const before = JSON.stringify(node);
  const { client, look, published } = open(node);
  look(name).click();
  expect(look(name).getAttribute("aria-pressed")).toBe("true");
  // The Studio turns Save on from the published change list.
  expect(published).toHaveBeenCalled();
  expect(client.changes().map(change => change.path)).toContain("props.dyn.answer_toast");
  const result = client.collect(node);
  expect(result.changed).toBe(true);
  const dyn = (result.record.props as { dyn: Record<string, unknown> }).dyn;
  expect(dyn.answer_toast).toEqual({ look: name });
  // Every other byte of the question is kept.
  const kept = structuredClone(result.record);
  delete ((kept.props as { dyn: Record<string, unknown> }).dyn).answer_toast;
  expect(JSON.stringify(kept)).toBe(before);
  expect(validateSectionContent({ components: [result.record] } as never).errors).toEqual([]);
});

// Order 95 (S0, REQUESTS row 2427): after Reset the toast's sentence names the whole funnel look when this funnel has
// its own Short messages look, else the theme.
it.each([
  ["Follows the whole funnel look now. Save to keep it.", { theme: { theme_id: "t1", dyn: { toast: { style: "solid" } } }, own: { dyn: { toast: { style: "solid" } } } }],
  ["Follows the whole funnel look now. Save to keep it.", { theme: { dyn: { toast: { style: "solid" } } } }],
  ["Follows the theme now. Save to keep it.", { theme: { theme_id: "t1", dyn: { toast: { style: "solid" } } } }],
  ["Follows the theme now. Save to keep it.", { theme: null }],
  ["Reset. Save to keep it.", null],
])("after Reset the toast says: %s", async (sentence, reply) => {
  const node = structuredClone(realQuestion);
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: 16, sectionPublicId: "lgs_walk" }, { entries: [toast] }));
  const window: any = { addEventListener() {}, funnelContext: null };
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => reply
    ? Response.json(reply, { headers: { ETag: '"r-one"' } }) : new Response("no", { status: 500 }));
  clientScript.runInNewContext({ document, window, fetch });
  const client = window.__LG_INSPECTOR__;
  client.funnelContext = async () => ({ public_id: "lgf_one", funnel_name: "One" });
  const url = "/api/admin/leadgen/funnels/lgf_one/theme";
  client.populate(toast, node);
  // T334 reads the opening revision before any edit. Reset still makes its own fresh request.
  await Promise.resolve();
  expect(fetch.mock.calls).toEqual([[url, { headers: { "X-Look-Version": "1" } }]]);
  document.querySelector(`[data-insp-entry="${toast}"] [data-r6-toast-look="soft"]`)!.click();
  const row = document.querySelector(`[data-insp-control="${toast}/style/look-for-the-whole-funnel"]`)!;
  row.querySelectorAll("button").find(button => button.textContent === "Reset to theme")!.click();
  const said = document.querySelector("[data-r6-toast-status]")!;
  expect(client.collect(node).record.props?.dyn?.answer_toast).toBeUndefined();
  await vi.waitFor(() => expect(said.textContent).toBe(sentence));
  expect(fetch.mock.calls).toEqual([
    [url, { headers: { "X-Look-Version": "1" } }],
    [url, { credentials: "same-origin" }],
  ]);
});
