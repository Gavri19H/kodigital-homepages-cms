// An answer or a button that leads to a screen or pop-up nobody can reach any more is refused at Save, with its reason.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic/index";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { mintPublicId } from "../src/leadgen/ids";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

const base = { activity: "quote_funnel", vertical: "life", headline_text: "Your goal" };
const there = mintPublicId("section"), gone = mintPublicId("section");
let db: SqliteDb;
beforeEach(() => {
  ensureDynamicRegistered();
  db = createDb();
  db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, 'Next', 'quote_funnel', 'life', 'Next', '{"components":[]}')`).run(there);
});
afterEach(() => { db.close(); __resetDynamicRegistryForTests(); });

const question = (after_answer: unknown) => ({ components: [{
  type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum",
  props: { label: "Goal", dyn: { after_answer } },
  choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }],
}] });
const button = (button_action: unknown) => ({ components: [
  { type: "ContinueButton", question_id: "q_next", props: { label: "Go", dyn: { button_action } } },
] });
const scratch = (settings: object) => ({ components: [
  { type: "CardPanel", question_id: "q_card", props: { dyn: { scratch: { cover: "accent", ...settings } } }, children: [{ type: "TextBlock", question_id: "q_text", props: { role: "body", text: "Won" } }] },
] });
const linked = (linked_words: unknown) => ({ components: [
  { type: "TextBlock", question_id: "q_text", props: { role: "body", text: "Read the terms", dyn: { linked_words } } },
] });
const send = async (method: string, path: string, body: unknown) => {
  const { status, json } = await call(db, method, "/api/admin/leadgen" + path, body);
  return { status, body: json as { error?: string; fields?: Record<string, string> } };
};

it.each([
  ["answer to a screen", (id: string) => question({ then: "go_to", go_to: { yes: id } }), "props.dyn.after_answer.go_to.yes", "An answer goes to a screen"],
  ["any answer to a screen", (id: string) => question({ then: "go_to", go_to: { "*": id } }), "props.dyn.after_answer.go_to.*", "An answer goes to a screen"],
  ["answer to a pop-up", (id: string) => question({ then: "popup", popup: id }), "props.dyn.after_answer.popup", "An answer opens a pop-up"],
  ["button to a screen", (id: string) => button({ do: "go_to", screen: id }), "props.dyn.button_action.screen", "A button goes to a screen"],
  ["button to a pop-up", (id: string) => button({ do: "popup_open", popup: id }), "props.dyn.button_action.popup", "A button opens a pop-up"],
  ["button that then goes to a screen", (id: string) => button({ do: "price_list", list: "summer", then_screen: id }), "props.dyn.button_action.then_screen", "A button then goes to a screen"],
  ["scratch card to a pop-up", (id: string) => scratch({ popup: id }), "props.dyn.scratch.popup", "A scratch card opens a pop-up"],
  ["scratch card to a screen", (id: string) => scratch({ on_reveal: [{ do: "continue" }, { do: "go_to", screen: id }] }), "props.dyn.scratch.on_reveal[1].screen", "A scratch card goes to a screen"],
  ["linked words to a pop-up", (id: string) => linked({ links: [{ words: "terms", popup: id }] }), "props.dyn.linked_words.links[0].popup", "A link opens a pop-up"],
] as const)("%s: a destination that exists is saved, a deleted one is refused", async (_name, content, path, says) => {
  const made = await send("POST", "/sections", { ...base, section_name: "Goal", content_json: content(there) });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  const refused = await send("POST", "/sections", { ...base, section_name: "Goal 2", content_json: content(gone) });
  expect(refused.status).toBe(400);
  expect(refused.body.fields).toEqual({ [`content.components[0].${path}`]: `${says} that ${says.endsWith("pop-up") ? "is archived or " : ""}no longer exists. Choose another one.` });
});

// Changed by order of 24 December (the neighbour rule of tapOrderProblems): a dead destination that was stored stops no other edit.
describe("a destination deleted since", () => {
  const goal = (go_to: Record<string, string>, label = "Goal", more: object[] = []) => {
    const content = question({ then: "go_to", go_to }) as { components: any[] };
    content.components[0].props.label = label;
    content.components.push(...more);
    return content;
  };
  const row = () => db.prepare("SELECT public_id, content_json FROM leadgen_sections WHERE section_name = 'Goal'").get() as { public_id: string; content_json: string };
  const change = (content_json: unknown) => send("PATCH", `/sections/${row().public_id}`, { content_json });
  const says = "An answer goes to a screen that no longer exists. Choose another one.", at = "components[0].props.dyn.after_answer.go_to.yes";
  beforeEach(async () => {
    await send("POST", "/sections", { ...base, section_name: "Goal", content_json: goal({ yes: there }) });
    db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(there);
  });
  const warnings = (body: object) => (body as { problems?: { path: string; severity: string; message: string }[] }).problems!.filter(p => p.message === says);

  it("another edit of the same part and a new part are saved, and the save names the dead destination", async () => {
    const more = [{ type: "TextBlock", question_id: "q_text", props: { role: "body", text: "New words" } }];
    const saved = await change(goal({ yes: there }, "Another label", more));
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(warnings(saved.body)).toEqual([{ path: at, scope: "component", severity: "warning", message: says }]);
    const [part, text] = JSON.parse(row().content_json).components;
    expect([part.props.label, part.props.dyn.after_answer, text.props.text]).toEqual(["Another label", { then: "go_to", go_to: { yes: there } }, "New words"]);
  });
  it("the part moved to another place keeps it", async () => {
    const content = goal({ yes: there }, "Goal", [{ type: "TextBlock", question_id: "q_text", props: { role: "body", text: "First" } }]);
    content.components.reverse();
    const saved = await change(content);
    expect([saved.status, warnings(saved.body).map(p => p.path)]).toEqual([200, [at.replace("[0]", "[1]")]]);
  });
  it("the same dead destination on another part, and another dead one on this part, are refused; the record stays", async () => {
    const other = { ...goal({ no: there }).components[0], question_id: "q_other", question_key: "other", internal_field: "other" };
    const before = row().content_json;
    const copied = await change(goal({ yes: there }, "Goal", [other]));
    expect([copied.status, copied.body.fields]).toEqual([400, { "content.components[1].props.dyn.after_answer.go_to.no": says }]);
    const changed = await change(goal({ yes: gone }));
    expect([changed.status, changed.body.fields]).toEqual([400, { ["content." + at]: says }]);
    expect(row().content_json).toBe(before);
  });
  it("a new name says nothing; once another setting is chosen the warning is gone, and the dead one can't come back", async () => {
    expect((await send("PATCH", `/sections/${row().public_id}`, { headline_text: "Your new goal" })).status).toBe(200);
    const repaired = await change(question({ then: "move_after", delay_ms: 500 }));
    expect([repaired.status, warnings(repaired.body)]).toEqual([200, []]);
    expect((await change(goal({ yes: there }))).status).toBe(400);
  });
});

// Two windows: one removes a pop-up from the menu (that archives it), the other still offers it. A page never shows an archived pop-up;
// an archived screen that stands in a funnel is still shown there.
describe("an archived destination", () => {
  const archive = (mode: "popup" | "screen") => db.prepare("UPDATE leadgen_sections SET status = 'archived', display_mode = ? WHERE public_id = ?").run(mode === "popup" ? "popup" : null, there);
  const says = "An answer opens a pop-up that is archived or no longer exists. Choose another one.", at = "components[0].props.dyn.after_answer.popup";
  const stored = () => db.prepare("SELECT public_id, content_json, dyn_json FROM leadgen_sections WHERE section_name = 'Goal'").get() as { public_id: string; content_json: string; dyn_json: string | null };
  const change = (body: object) => send("PATCH", `/sections/${stored().public_id}`, body);
  const problems = (body: object) => (body as { problems?: { path: string; message: string }[] }).problems ?? [];

  it("a pop-up archived before this window saves its link: refused, nothing written", async () => {
    await send("POST", "/sections", { ...base, section_name: "Goal", content_json: question({ then: "move_after", delay_ms: 500 }) });
    const before = stored();
    archive("popup");
    const saved = await change({ content_json: question({ then: "popup", popup: there }) });
    expect([saved.status, saved.body.fields]).toEqual([400, { ["content." + at]: says }]);
    expect(stored()).toEqual(before);
  });
  it("a link stored before the pop-up was archived: other edits are saved and it is named", async () => {
    await send("POST", "/sections", { ...base, section_name: "Goal", content_json: question({ then: "popup", popup: there }) });
    archive("popup");
    const saved = await change({ content_json: { components: [...question({ then: "popup", popup: there }).components, { type: "TextBlock", question_id: "q_text", props: { role: "body", text: "New" } }] } });
    expect([saved.status, problems(saved.body).map(({ path, message }) => [path, message])]).toEqual([200, [[at, says]]]);
  });
  it("an archived screen is still a screen", async () => {
    archive("screen");
    const made = await send("POST", "/sections", { ...base, section_name: "Goal", content_json: question({ then: "go_to", go_to: { yes: there } }) });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  });
});

describe("what a part leads to when it finishes", () => {
  const parts = { components: [{ type: "TextBlock", question_id: "q_text", props: { role: "body", text: "Words" } }, { type: "LoadingSteps", question_id: "q_load", props: { steps: ["One", "Two"] } }] };
  const row = () => db.prepare("SELECT public_id, content_json, dyn_json FROM leadgen_sections WHERE section_name = 'Goal'").get() as { public_id: string; content_json: string; dyn_json: string | null };
  const finish = (then: "screen" | "popup", id: string) => ({ dyn: { finish_then: { part: "q_load", then, [then]: id } } });
  const make = (more: object = {}) => send("POST", "/sections", { ...base, section_name: "Goal", content_json: parts, ...more });

  it.each([["screen", "goes to a screen that"], ["popup", "opens a pop-up that is archived or"]] as const)("a %s that is gone is refused at that part, one that exists is saved", async (then, words) => {
    if (then === "popup") db.prepare("UPDATE leadgen_sections SET display_mode = 'popup' WHERE public_id = ?").run(there);
    const made = await make(finish(then, there));
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const before = row(), refused = await send("PATCH", `/sections/${before.public_id}`, finish(then, gone));
    expect([refused.status, refused.body.fields]).toEqual([400, { [`content.components[1].finish_then.${then}`]: `When this part finishes, it ${words} no longer exists. Choose another one.` }]);
    expect(row()).toEqual(before);
  });
  it("a pop-up picked and archived elsewhere, then the finishing part itself deleted: saved, nobody is led there any more", async () => {
    await make();
    db.prepare("UPDATE leadgen_sections SET display_mode = 'popup', status = 'archived' WHERE public_id = ?").run(there);
    const saved = await send("PATCH", `/sections/${row().public_id}`, { content_json: { components: [parts.components[0]] }, ...finish("popup", there) });
    expect([saved.status, saved.body.fields, (saved.body as { problems?: unknown[] }).problems]).toEqual([200, undefined, []]);
  });
  it("stored before it was deleted: another edit is saved, named, and the setting stays", async () => {
    await make(finish("screen", there));
    db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(there);
    const saved = await send("PATCH", `/sections/${row().public_id}`, { content_json: { components: [...parts.components].reverse() } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((saved.body as { problems: { path: string; message: string }[] }).problems.map(p => [p.path, p.message])).toEqual(
      [["components[0].finish_then.screen", "When this part finishes, it goes to a screen that no longer exists. Choose another one."]]);
    expect(JSON.parse(row().dyn_json!)).toEqual(finish("screen", there).dyn);
  });
});
