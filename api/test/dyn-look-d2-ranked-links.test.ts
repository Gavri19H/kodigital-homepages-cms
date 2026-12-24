import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";

// R7-215 (WORK-24DEC): "Ranked list with tap order, one row linked to an answer; delete the linked row", and the first save works.
// A link of a tap-order list is kept under its row's ID (props.dyn.limit.tap_rows), so it goes, comes back and is copied with the row.
vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
type Ui = Awaited<ReturnType<typeof adminBrowser>>;
type Part = { type: string; question_id: string; props: Record<string, any>; children?: Part[] };
let db: CatalogueDb, ui: Ui, id: string;
const line = (question_id: string, text: string): Part => ({ type: "TextBlock", question_id, props: { role: "body", text } });
const list = (rows: Record<string, string>): Part => ({
  type: "CardPanel", question_id: "q_ranked", children: [line("q_one", "One"), line("q_two", "Two"), line("q_three", "Three")],
  props: { dyn: { limit: { ranked: true, tap_order: "answer:q_symptoms", tap_rows: rows } } },
});

beforeAll(async () => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); db = await openCatalogue(); });
afterAll(() => vi.unstubAllGlobals());
beforeEach(async () => { ui = await adminBrowser(db); });
afterEach(async () => {
  const { failures } = ui;
  await ui.close();
  // The canvas is a sandboxed frame, where the browser itself refuses service workers. Any other page error counts.
  expect(failures.filter(message => !message.includes("'serviceWorker'"))).toEqual([]);
});

async function open(rows: Record<string, string>) {
  id = (await db.request("POST", "/sections", { section_name: "Ranked", activity: "quote_funnel", vertical: "finance", headline_text: "Ranked",
    content_json: { components: [line("q_top", "Top"), list(rows)] } })).public_id;
  await ui.visit("/sections/" + id + "/edit");
  await ui.page.waitForFunction(() => !!(globalThis as any).__LG_INSPECTOR__?.studio);
}
const studio = (act: "select" | "undo" | "duplicate", qid?: string) =>
  ui.page.evaluate(([name, part]) => { (globalThis as any).__LG_INSPECTOR__.studio[name!](part); }, [act, qid] as const);
async function remove(qid: string) {
  await studio("select", qid);
  await ui.page.locator("body").press("Delete");
}
const drawn = () => ui.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.state().content.components as Part[]);
/** One press on Save: its answer, and the parts that are stored after it. */
async function save() {
  const reply = ui.page.waitForResponse(r => r.request().method() !== "GET" && new URL(r.url()).pathname.endsWith("/sections/" + id));
  await ui.page.locator("#lg-section-save").click();
  const answer = await reply;
  expect(answer.status(), await answer.text()).toBe(200);
  const stored = (await db.request("GET", "/sections/" + id)).content_json;
  return (typeof stored === "string" ? JSON.parse(stored) : stored).components as Part[];
}
const ranked = (parts: Part[]) => parts.filter(p => p.type === "CardPanel");
const links = (parts: Part[]) => ranked(parts)[0]!.props.dyn.limit.tap_rows;

it("the first save after deleting a linked row works, and the other links stay", async () => {
  await open({ q_one: "fatigue", q_two: "cravings" });
  await remove("q_one");
  const parts = await save();
  expect(ranked(parts)[0]!.children!.map(c => c.question_id)).toEqual(["q_two", "q_three"]);
  expect(links(parts)).toEqual({ q_two: "cravings" });
});

it("deleting the only linked row leaves a list without links", async () => {
  await open({ q_one: "fatigue" });
  await remove("q_one");
  const limit = ranked(await save())[0]!.props.dyn.limit;
  expect(limit).toEqual({ ranked: true, tap_order: "answer:q_symptoms" });
});

it("Undo brings the row back with its link", async () => {
  await open({ q_one: "fatigue", q_two: "cravings" });
  await remove("q_one");
  expect(links(await drawn())).toEqual({ q_two: "cravings" });
  await studio("undo");
  expect(links(await drawn())).toEqual({ q_one: "fatigue", q_two: "cravings" });
});

it("deleting a row without a link changes no link", async () => {
  await open({ q_one: "fatigue", q_two: "cravings" });
  await remove("q_three");
  expect(links(await save())).toEqual({ q_one: "fatigue", q_two: "cravings" });
});

it("a copied list links its own rows, and saves", async () => {
  await open({ q_one: "fatigue", q_two: "cravings" });
  await studio("duplicate", "q_ranked");
  const [first, copy] = ranked(await save());
  expect(first!.props.dyn.limit.tap_rows).toEqual({ q_one: "fatigue", q_two: "cravings" });
  const [one, two] = copy!.children!;
  expect(copy!.props.dyn.limit.tap_rows).toEqual({ [one!.question_id]: "fatigue", [two!.question_id]: "cravings" });
});
