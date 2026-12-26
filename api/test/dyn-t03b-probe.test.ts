import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it } from "vitest";
import admin from "../src/admin/router";
import { mergeLooks } from "../src/admin/leadgen/themes-handlers";
import { validateRegionRule } from "../src/leadgen/validation";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic/index";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { mintPublicId } from "../src/leadgen/ids";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

let db: SqliteDb;
const dead = mintPublicId("section");
beforeEach(() => { ensureDynamicRegistered(); db = createDb(); });
afterEach(() => { db.close(); __resetDynamicRegistryForTests(); });

it("A: what is typed goes as typed", () => {
  const src = readFileSync(new URL("../src/admin/leadgen/ui-offers.ts", import.meta.url), "utf8");
  const code = /  function typedPriority[\s\S]*?\n  }\n/.exec(src)![0].replaceAll("\\\\", "\\");
  const f = new Function(code + "return typedPriority;")() as (box: unknown) => unknown;
  const ok = (value: string, badInput = false) => {
    const priority = f({ value, validity: { badInput } });
    const r = validateRegionRule(JSON.parse(JSON.stringify({ dimension: "state", action: "include_only", values: ["CA"], priority })));
    return r.value === null ? r.errors.priority : r.value.priority;
  };
  const no = "Priority must be a whole number, 0 or higher. The lowest number goes first.";
  expect([ok(""), ok("0"), ok("1"), ok("7 ")]).toEqual([100, 0, 1, 7]);
  expect([ok("1.5"), ok("-1"), ok("abc"), ok("5abc"), ok("", true)]).toEqual([no, no, no, no, no]);
});

it("B: a refused percentage or address says its own sentence only", async () => {
  const q = await call(db, "POST", "/api/admin/leadgen/quotes", { quote_name: "Q", activity: "quote_funnel", verticals: ["life"] });
  expect(q.status, JSON.stringify(q.json)).toBeLessThan(300);
  const id = (q.json.public_id ?? (q.json.quote as any)?.public_id) as string;
  const e = env(db); (e as any).LEADGEN_REDIRECT_URL_ALLOWLIST = "partner.example.com";
  const post = async (body: object) => {
    const r = await admin.request(`/api/admin/leadgen/quotes/${id}/routing-rules`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rule_name: "R", ...body }) }, e);
    return [r.status, ((await r.json()) as any).fields] as const;
  };
  const url = "https://partner.example.com/x", pct = "Redirect % must be a number from 0 to 100.", host = "That URL's host is not on the redirect allowlist.";
  const both = "A redirect needs both a Redirect % and a Redirect target (offer or URL).";
  expect(await post({ redirect_pct: -1, redirect_url: url })).toEqual([400, { redirect_pct: pct }]);
  expect(await post({ redirect_pct: 101, redirect_url: url })).toEqual([400, { redirect_pct: pct }]);
  expect(await post({ redirect_pct: 50, redirect_url: "https://other.example/x" })).toEqual([400, { redirect_url: host }]);
  expect(await post({ redirect_pct: 50, redirect_url: "nope" })).toEqual([400, { redirect_url: host }]);
  expect(await post({ redirect_pct: 50 })).toEqual([400, { redirect_pct: both }]);
  expect(await post({ redirect_url: url })).toEqual([400, { redirect_pct: both }]);
  expect((await post({ redirect_pct: 0, redirect_url: url }))[0]).toBeLessThan(300);
});

it.each(["theme", "funnel"] as const)("C: %s refuses place.row at any width; a stored one stays", where => {
  for (const key of ["place.row", "place.row@desktop", "place.row@tablet", "place.row@mobile"]) {
    const errors: Record<string, string> = {};
    mergeLooks({ slot: { [key]: "own" } }, undefined, where, errors);
    expect(errors[`looks.slot.${key}`], key).toContain("only be set on a single part");
  }
  const stored = { slot: { "place.row@desktop": "own" } } as any;
  let errors: Record<string, string> = {};
  expect(mergeLooks({ slot: { "size.height": "97px" } }, stored, where, errors)).toEqual({ slot: { "place.row@desktop": "own", "size.height": "97px" } });
  mergeLooks({ slot: { "place.row@desktop": "own", "size.height": "97px" } }, stored, where, errors);
  expect(errors).toEqual({});
  expect(mergeLooks({ slot: { "place.row@desktop": null } }, stored, where, errors)).toBeUndefined();
  mergeLooks({ slot: { "place.row@desktop": "with_next" } }, stored, where, errors);
  expect(Object.keys(errors)).toEqual(["looks.slot.place.row@desktop"]);
});

type A = [value: string, id?: string];
const part = (answers: A[], go: string[], more: object = {}) => ({ type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum",
  props: { label: "Goal", dyn: { after_answer: { then: "go_to", go_to: Object.fromEntries(go.map(v => [v, dead])) } } },
  choices: answers.map(([value, id]) => ({ label: value, value, ...(id && { analytics_id: id }) })), ...more });
const Y: A = ["yes", "a"], N: A = ["no", "b"];
const cases: [string, object[], object[], string[]][] = [
  ["same", [part([Y, N], ["yes"])], [part([Y, N], ["yes"])], []],
  ["moved", [part([Y, N], ["yes"])], [part([N, Y], ["yes"])], []],
  ["neighbour newly set", [part([Y, N], ["yes"])], [part([Y, N], ["yes", "no"])], ["no"]],
  ["target handed to neighbour", [part([Y, N], ["yes"])], [part([Y, N], ["no"])], ["no"]],
  ["value renamed, ID kept", [part([Y, N], ["yes"])], [part([["ja", "a"], N], ["ja"])], []],
  ["values swapped, the other answer gets it", [part([Y, N], ["yes"])], [part([["no", "a"], ["yes", "b"]], ["yes"])], ["yes"]],
  ["new answer", [part([Y, N], ["yes"])], [part([Y, N, ["new", "c"]], ["yes", "new"])], ["new"]],
  ["copied answer with the same ID", [part([Y, N], ["yes"])], [part([Y, N, ["yes2", "a"]], ["yes", "yes2"])], ["yes2"]],
  ["same value twice, moved", [part([Y, ["yes", "c"], N], ["yes"])], [part([["yes", "c"], N, Y], ["yes"])], []],
  ["same value twice, one gone", [part([Y, ["yes", "c"], N], ["yes"])], [part([["yes", "c"], N], ["yes"])], []],
  ["any answer kept, one newly set", [part([Y, N], ["*"])], [part([Y, N], ["*", "no"])], ["no"]],
  ["stored without IDs, moved", [part([["yes"], ["no"]], ["yes"])], [part([N, Y], ["yes"])], []],
  ["stored without IDs, neighbour set", [part([["yes"], ["no"]], ["yes"])], [part([Y, N], ["yes", "no"])], ["no"]],
  ["ID alone changed", [part([Y, N], ["yes"])], [part([["yes", "z"], N], ["yes"])], []],
  ["ID alone changed, neighbour newly set", [part([Y, N], ["yes"])], [part([["yes", "z"], N], ["yes", "no"])], ["no"]],
  ["ID alone changed, neighbour's too and set", [part([Y, N], ["yes"])], [part([["yes", "z"], ["no", "y"]], ["yes", "no"])], ["no"]],
  ["IDs swapped", [part([Y, N], ["yes"])], [part([["yes", "b"], ["no", "a"]], ["yes"])], ["yes"]],
  ["ID handed to another answer", [part([Y, N], ["yes"])], [part([["yes", "z"], ["no", "a"]], ["yes"])], ["yes"]],
  ["ID of a removed neighbour", [part([Y, N], ["yes"])], [part([["yes", "b"]], ["yes"])], ["yes"]],
  ["ID emptied", [part([Y, N], ["yes"])], [part([["yes"], N], ["yes"])], []],
  ["ID given to one without", [part([["yes"], N], ["yes"])], [part([["yes", "z"], N], ["yes"])], []],
  ["two answers with one ID, neighbour set", [part([Y, ["no", "a"]], ["yes"])], [part([Y, ["no", "a"]], ["yes", "no"])], ["no"]],
  ["two answers with one ID, one gets its own", [part([Y, ["no", "a"]], ["yes"])], [part([["yes", "z"], ["no", "a"]], ["yes"])], []],
  ["value and ID changed", [part([Y, N], ["yes"])], [part([["ja", "z"], N], ["ja"])], ["ja"]],
  ["part moved", [part([Y, N], ["yes"])], [{ type: "TextBlock", question_id: "q_text", props: { role: "body", text: "First" } }, part([N, Y], ["yes"])], []],
];
it.each(cases)("D: %s", async (_name, before, after, refused) => {
  const id = mintPublicId("section");
  db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, 'Goal', 'quote_funnel', 'life', 'Goal', ?)`).run(id, JSON.stringify({ components: before }));
  const r = await call(db, "PATCH", `/api/admin/leadgen/sections/${id}`, { content_json: { components: after } });
  expect(Object.keys((r.json as any).fields ?? {}).map(k => k.split("go_to.")[1] ?? k), JSON.stringify(r.json).slice(0, 400)).toEqual(refused);
  expect(r.status).toBe(refused.length ? 400 : 200);
});
it("D: a copied part with its own ID is a new setting", async () => {
  const id = mintPublicId("section");
  db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, 'Goal', 'quote_funnel', 'life', 'Goal', ?)`).run(id, JSON.stringify({ components: [part([Y, N], ["yes"])] }));
  const r = await call(db, "PATCH", `/api/admin/leadgen/sections/${id}`, { content_json: { components: [part([Y, N], ["yes"]), part([Y, N], ["yes"], { question_id: "q_2", question_key: "g2", internal_field: "g2" })] } });
  expect([r.status, Object.keys((r.json as any).fields)]).toEqual([400, ["content.components[1].props.dyn.after_answer.go_to.yes"]]);
});
