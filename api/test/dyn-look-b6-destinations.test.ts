// An answer or a button that leads to a screen or pop-up nobody can reach any more is refused at Save, with its reason.
import { afterEach, beforeEach, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic/register";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { mintPublicId } from "../src/leadgen/ids";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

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
const send = async (method: string, path: string, body: unknown) => {
  const response = await call(env(db), path, method, body);
  return { status: response.status, body: await response.json() as { error?: string; fields?: Record<string, string>; public_id?: string; id?: number } };
};

it.each([
  ["answer to a screen", (id: string) => question({ then: "go_to", go_to: { yes: id } }), "props.dyn.after_answer.go_to.yes", "An answer goes to a screen"],
  ["any answer to a screen", (id: string) => question({ then: "go_to", go_to: { "*": id } }), "props.dyn.after_answer.go_to.*", "An answer goes to a screen"],
  ["answer to a pop-up", (id: string) => question({ then: "popup", popup: id }), "props.dyn.after_answer.popup", "An answer opens a pop-up"],
  ["button to a screen", (id: string) => button({ do: "go_to", screen: id }), "props.dyn.button_action.screen", "A button goes to a screen"],
  ["button to a pop-up", (id: string) => button({ do: "popup_open", popup: id }), "props.dyn.button_action.popup", "A button opens a pop-up"],
] as const)("%s: a destination that exists is saved, a deleted one is refused", async (_name, content, path, says) => {
  const made = await send("POST", "/sections", { ...base, section_name: "Goal", content_json: content(there) });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  const refused = await send("POST", "/sections", { ...base, section_name: "Goal 2", content_json: content(gone) });
  expect(refused.status).toBe(400);
  expect(refused.body.fields).toEqual({ [`components[0].${path}`]: `${says} that no longer exists. Choose another one.` });
});

it("a destination deleted since: a new name still saves, the content doesn't until another one is chosen", async () => {
  await send("POST", "/sections", { ...base, section_name: "Goal", content_json: question({ then: "go_to", go_to: { yes: there } }) });
  const row = db.prepare("SELECT public_id, content_json FROM leadgen_sections WHERE section_name = 'Goal'").get() as { public_id: string; content_json: string };
  db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(there);
  expect((await send("PATCH", `/sections/${row.public_id}`, { section_name: "Goal renamed" })).status).toBe(200);
  const same = await send("PATCH", `/sections/${row.public_id}`, { content_json: question({ then: "go_to", go_to: { yes: there } }) });
  expect([same.status, Object.keys(same.body.fields ?? {})]).toEqual([400, ["components[0].props.dyn.after_answer.go_to.yes"]]);
  expect(db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(row.public_id)).toEqual({ content_json: row.content_json });
  expect((await send("PATCH", `/sections/${row.public_id}`, { content_json: question({ then: "move_after", delay_ms: 500 }) })).status).toBe(200);
});
