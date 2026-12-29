import { fixtureRevision } from "./helpers/variables-fixture";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UNREADABLE_AREA } from "../src/admin/leadgen/dynamic/l11/routes";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { vaultGet, vaultList, vaultPut } from "../src/leadgen/dyn-vault";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { Cell, Connector, ConnectorsArea, PlanRow } from "../src/public/leadgen/dynamic/l11/shared/model";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { __resetDynamicRegistryForTests, type DynIssue } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: { variants: Entity[] }[] };
type Choice = { id: string; label: string };
type Need = { kind: string; ref: string; label: string; preselected?: string };
type Connection = Pick<Connector, "id" | "name" | "kind">;
type SourceCell = Pick<Cell, "key" | "event" | "op"> & { moment: string; connector: Connection };
type Proposal = {
  cells: (SourceCell & { needs: Need[] })[];
  target: { connections: Connection[]; screens: Choice[]; questions: { key: string; label: string }[]; parts: Choice[]; variables: Choice[] };
};
type Preview = { plan: PlanRow[]; unmatched: { cell: SourceCell; needs: Need[]; issues?: DynIssue[] }[] };
type Sources = { items: { quote_id: string; name: string; cells: number; updated_at: string }[] };

const sourcesPath = "/dyn/l11/connectors/sources";
const connectors = (quote: Entity) => "/dyn/l11/quotes/" + quote.public_id + "/connectors";
const web = (host: string): Connector => ({
  id: crypto.randomUUID(), name: "Member events", kind: "web",
  web: { method: "POST", url: "https://" + host + ".invalid/events", headers: [{ name: "X-Partner", vault: "partner_key" }], body: "json" },
});
const area = (connectors: Connector[], plan: PlanRow[] = []): ConnectorsArea => ({ v: 1, connectors, plan });
const event = (connector: Connector, key: string): Cell => ({ key, connector_id: connector.id, event: "Visited", fields: [], rules: {} });
const pick = (ref: string) => ({ template: "{{v:q}}", spans: { q: { var: ref } } });
let sql: SqliteDb, env: Env, ctx: ExecutionContext;
let source: Quote, target: Quote, copyPath: string;

async function call(method: string, path: string, body?: unknown) {
  return admin.request("/api/admin/leadgen" + path, {
    method, headers: { "Content-Type": "application/json", ...await fixtureRevision(method, path, () => admin.request("/api/admin/leadgen" + path, {}, env)) }, body: JSON.stringify(body),
  }, env, ctx);
}
async function request<T = unknown>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const response = await call(method, path, body);
  const json = await response.json<T>();
  expect(response.status, method + " " + path + " " + JSON.stringify(json)).toBe(status);
  return json;
}
function quote(name: string) {
  return request<Quote>("POST", "/quotes", { quote_name: name, activity: "quote_funnel", verticals: ["life"] }, 201);
}
function screen(name: string, key: string, label: string, hidden = false) {
  return request<Entity>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life",
    content_json: { components: [{ type: "FreeTextQuestion", question_key: key, question_id: "part_" + key,
      internal_field: key, answer_type: "string", props: { label, ...(hidden && { dyn: { hidden_typing: { min_length: 8 }, secret: true } }) } }] },
  }, 201);
}
function place(q: Quote, ...screens: Entity[]) {
  return request("PUT", "/variants/" + q.funnels[0]!.variants[0]!.public_id, {
    pages: screens.map(s => ({ slots: [{ kind: "fixed", section_id: s.id }] })),
  });
}
const save = (q: Quote, settings: ConnectorsArea) => request<ConnectorsArea>("PUT", connectors(q), settings);
const preview = (matches: unknown) => request<Preview>("POST", copyPath + "/preview", { matches });

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  sql = createDb();
  env = { ...sqliteEnv(sql), LEADGEN_CONFIG_SIGNING_KEY: "copy-plan-fixture-key" };
  ctx = ctxCapture().ctx;
  source = await quote("Saved membership");
  target = await quote("New membership");
  await markNewerEngine(sql); // CR-S2-8: Funnel connections (event plans) and saved values are newer-engine features
  copyPath = connectors(target) + "/copy-from/" + source.public_id;
});
afterEach(() => {
  sql.close();
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it("lists every cell, offers only exact IDs and saves the operator's partial copy through the existing PUT", async () => {
  const old = await screen("Member details", "old_name", "Preferred name");
  const ours = await screen("Member details", "our_name", "Preferred name");
  const shared = await screen("Welcome", "shared_key", "Nickname");
  await place(source, old, shared);
  await place(target, ours, shared);
  const from = web("source"), to = web("target"), common = web("shared");
  const first: Cell = { ...event(from, "same-key"), fields: [
    { name: "phrase", group: "custom", source: { template: "{{v:q}} {{v:s}} {{v:q}}", spans: {
      q: { var: "answer:old_name", format: "words" }, s: { var: "answer:shared_key" },
    } }, transforms: ["trim"] },
    { name: "literal", source: { const: "answer:old_name" } }, { name: "credential", source: { vault: "partner_key" } },
  ], rules: { screens: [old.public_id, shared.public_id, old.public_id], parts: ["part_old_name"], require: ["phrase"], how_often: "page" } };
  const retired = { ...event(from, "retired"), rules: { screens: ["removed_screen"], parts: ["removed_part"] } };
  const last = { ...event(common, "shared"), rules: { parts: ["part_shared_key"] } };
  const original = area([from, common], [{ moment: "part_seen", cells: [first, retired] }, { moment: "part_seen", cells: [last] }]);
  const existing = area([to, common], [{ moment: "answer", cells: [event(to, first.key)] }]);
  await save(source, original);
  await save(target, existing);
  await save(await quote("Empty rows"), area([web("empty")], [{ moment: "answer", cells: [] }]));
  const sourceOwner = { kind: "connector" as const, id: from.id }, targetOwner = { ...sourceOwner, id: to.id };
  await vaultPut(env.DB, env, sourceOwner, "partner_key", "source-fixture-value");
  sql.prepare("PRAGMA query_only = ON").run();
  const { items } = await request<Sources>("GET", sourcesPath);
  expect(items).toHaveLength(2);
  expect(items).toEqual(expect.arrayContaining([
    { quote_id: source.public_id, name: "Saved membership", cells: 3, updated_at: expect.any(String) },
    { quote_id: target.public_id, name: "New membership", cells: 1, updated_at: expect.any(String) },
  ]));
  const proposal = await request<Proposal>("GET", copyPath);
  expect(proposal.cells.map(c => [c.moment, c.event, c.key])).toEqual([first, retired, last].map(c => ["part_seen", c.event, c.key]));
  expect(proposal.cells[0]!.connector).toEqual({ id: from.id, kind: "web", name: from.name });
  expect(proposal.cells[0]!.needs).toEqual([
    { kind: "connection", ref: from.id, label: from.name },
    { kind: "screen", ref: old.public_id, label: "Member details" },
    { kind: "screen", ref: shared.public_id, label: "Welcome", preselected: shared.public_id },
    { kind: "part", ref: "part_old_name", label: "Preferred name" },
    { kind: "question", ref: "answer:old_name", label: "Preferred name" },
    { kind: "question", ref: "answer:shared_key", label: "Nickname", preselected: "shared_key" },
  ]);
  expect(proposal.cells[2]!.needs).toEqual([
    { kind: "connection", ref: common.id, label: common.name, preselected: common.id },
    { kind: "part", ref: "part_shared_key", label: "Nickname", preselected: "part_shared_key" },
  ]);
  expect(proposal.target.connections).toEqual([to, common].map(({ id, name, kind }) => ({ id, name, kind })));
  expect(proposal.target.screens).toEqual([ours, shared].map((s, i) => ({ id: s.public_id, label: i ? "Welcome" : "Member details" })));
  expect(proposal.target.questions).toEqual([{ key: "our_name", label: "Preferred name" }, { key: "shared_key", label: "Nickname" }]);
  expect(proposal.target.parts).toEqual([{ id: "part_our_name", label: "Preferred name" }, { id: "part_shared_key", label: "Nickname" }]);
  expect(JSON.stringify(proposal)).not.toMatch(/partner_key|source\.invalid|source-fixture-value/);
  const empty = await preview({});
  expect(empty.plan).toEqual([]);
  expect(empty.unmatched.map(u => u.cell.key)).toEqual([first.key, retired.key, last.key]);

  const result = await preview({
    connection: { [from.id]: to.id, [common.id]: common.id }, screen: { [old.public_id]: ours.public_id, [shared.public_id]: shared.public_id },
    question: { "answer:old_name": "our_name", "answer:shared_key": "shared_key" },
    part: { part_old_name: "part_our_name", part_shared_key: "part_shared_key", removed_part: "part_old_name" },
  });
  expect(result.unmatched).toEqual([{ cell: { key: retired.key, moment: "part_seen", event: retired.event, connector: proposal.cells[0]!.connector },
    needs: [{ kind: "screen", ref: "removed_screen", label: "removed_screen" }, { kind: "part", ref: "removed_part", label: "removed_part" }] }]);
  const picked = result.plan[0]!.cells[0]!, kept = result.plan[1]!.cells[0]!;
  expect(result.plan).toEqual([{ moment: "part_seen", cells: [{ ...first, key: picked.key, connector_id: to.id,
    rules: { ...first.rules, screens: [ours.public_id, shared.public_id, ours.public_id], parts: ["part_our_name"] },
    fields: [{ ...first.fields[0], source: { template: "{{v:q}} {{v:s}} {{v:q}}", spans: {
      q: { var: "answer:our_name", format: "words" }, s: { var: "answer:shared_key" },
    } } }, ...first.fields.slice(1)] }] }, { moment: "part_seen", cells: [{ ...last, key: kept.key }] }]);
  expect(new Set([first.key, last.key, picked.key, kept.key]).size).toBe(4);
  const merged = { ...existing, plan: existing.plan.concat(result.plan) };
  expect(validateConnectorsForSave(merged)).toEqual([]);
  expect(await (await call("GET", connectors(target))).text()).toBe(JSON.stringify(existing));
  sql.prepare("PRAGMA query_only = OFF").run();
  const put = await call("PUT", connectors(target), merged);
  expect(put.status).toBe(200);
  expect(await put.text()).toBe(JSON.stringify(merged));
  expect(await (await call("GET", connectors(target))).text()).toBe(JSON.stringify(merged));
  expect(await (await call("GET", connectors(source))).text()).toBe(JSON.stringify(original));
  expect(await vaultGet(env.DB, env, sourceOwner, "partner_key")).toBe("source-fixture-value");
  expect(await vaultList(env.DB, targetOwner)).toEqual([]);
});

it("offers the exact ID-based answer key in an older plan even after the question was named", async () => {
  const shared = await screen("Profile", "member_name", "Member name");
  await place(source, shared);
  await place(target, shared);
  const common = web("shared");
  const ref = "answer:q_part_member_name";
  const cell: Cell = { ...event(common, "older-pick"), fields: [{ name: ref, source: pick(ref) }], rules: { require: [ref] } };
  await save(source, area([common], [{ moment: "answer", cells: [cell] }]));
  await save(target, area([common]));
  const { cells, target: choices } = await request<Proposal>("GET", copyPath);
  const need = { kind: "question", ref, label: "Member name", preselected: "q_part_member_name" };
  expect(cells[0]!.needs).toContainEqual(need);
  expect(choices.questions).toContainEqual({ key: need.preselected, label: need.label });
  const connection = { [common.id]: common.id };
  expect((await preview({ connection, question: { [ref]: "" } })).unmatched[0]!.needs).toEqual([need]);
  const { plan, unmatched } = await preview({ connection, question: { [ref]: "member_name" } });
  expect(unmatched).toEqual([]);
  expect(plan[0]!.cells[0]).toMatchObject({ fields: [{ name: ref, source: pick("answer:member_name") }], rules: { require: [ref] } });
  await save(target, area([common], plan));
});

it("uses the saved variable catalogues and rechecks the target when the operator previews", async () => {
  const from = web("source"), to = web("target");
  for (const [q, n] of [[source, 1], [target, 2]] as const) {
    const s = await screen("Entry", "q" + n, "Answer");
    await place(q, s);
    await request("PUT", "/dyn/l1/variables?quote_id=" + q.public_id, {
      v: 1, calcs: [{ id: "c" + n, label: "Score", tree: { num: n } }],
      timers: [{ id: "t" + n, label: "Time remaining", start: s.public_id, seconds: 30 }], samples: {},
    });
  }
  const fields = ["calc:c1", "timer:t1", "ready:page_url"].map((ref, i) => ({ name: "field" + i, source: pick(ref) }));
  await save(source, area([from], [{ moment: "answer", cells: [{ ...event(from, "variables"), fields }] }]));
  await save(target, area([to]));
  const proposal = await request<Proposal>("GET", copyPath);
  expect(proposal.cells[0]!.needs.slice(1)).toEqual([
    { kind: "variable", ref: "calc:c1", label: "Score" }, { kind: "variable", ref: "timer:t1", label: "Time remaining" },
    { kind: "variable", ref: "ready:page_url", label: expect.any(String), preselected: "ready:page_url" },
  ]);
  expect(proposal.target.variables).toEqual(expect.arrayContaining([{ id: "calc:c2", label: "Score" }, { id: "timer:t2", label: "Time remaining" }]));
  const connection = { [from.id]: to.id };
  const wrong = await preview({ connection, variable: { "calc:c1": "timer:t2", "timer:t1": "timer:absent" } });
  expect(wrong.plan).toEqual([]);
  expect(wrong.unmatched[0]!.needs.map(n => n.ref)).toEqual(["calc:c1", "timer:t1"]);
  const matches = { connection, variable: { "calc:c1": "calc:c2", "timer:t1": "timer:t2" } };
  const { plan, unmatched } = await preview(matches);
  expect(unmatched).toEqual([]);
  expect(plan[0]!.cells[0]!.fields.map(f => f.source)).toEqual(["calc:c2", "timer:t2", "ready:page_url"].map(pick));
  await save(target, area([]));
  const stale = await preview(matches);
  expect(stale.plan).toEqual([]);
  expect(stale.unmatched[0]!.needs.map(n => n.ref)).toEqual([from.id]);
});

it("validates hidden answers against the target and keeps the chosen password action", async () => {
  const from = web("source"), to = web("target");
  const app: Connector = { id: crypto.randomUUID(), name: "Accounts", kind: "app_account", app_account: { base_url: "https://source.invalid" } };
  const ours: Connector = { ...app, id: crypto.randomUUID(), app_account: { base_url: "https://target.invalid" } };
  await place(source, await screen("Details", "phrase", "Phrase"));
  const hidden = await screen("Sign in", "private_phrase", "Password", true);
  await request("POST", "/quotes/" + target.public_id + "/shared-page", { sections: [{ section_id: hidden.id }] }, 201);
  const fields = [{ name: "password", source: pick("answer:phrase") }];
  const ordinary = { ...event(from, "analytics"), fields };
  const password: Cell = { ...event(app, "password"), event: "", op: "set_password", fields, rules: { require: ["password"] } };
  await save(source, area([from, app], [{ moment: "answer", cells: [ordinary, password] }]));
  await save(target, area([to, ours]));
  const proposal = await request<Proposal>("GET", copyPath);
  expect(proposal.cells[1]).toMatchObject({ event: "", op: "set_password", connector: { id: app.id, kind: "app_account" } });
  const question = { "answer:phrase": "answer:private_phrase" };
  const wrong = await preview({ connection: { [from.id]: ours.id, [app.id]: to.id }, question });
  expect(wrong.plan).toEqual([]);
  expect(wrong.unmatched.map(u => u.needs.map(n => n.ref))).toEqual([[from.id], [app.id]]);
  const result = await preview({ connection: { [from.id]: to.id, [app.id]: ours.id }, question });
  expect(result.unmatched).toHaveLength(1);
  expect(result.unmatched[0]).toMatchObject({ cell: { key: "analytics" }, issues: [{ code: "secret_answer" }] });
  expect(result.plan).toEqual([{ moment: "answer", cells: [{ ...password, key: expect.any(String), connector_id: ours.id,
    fields: [{ name: "password", source: pick("answer:private_phrase") }] }] }]);
  expect((await save(target, area([to, ours], result.plan))).plan).toEqual(result.plan);
});

it("keeps a browser destination conflict visible and returns additions that save beside the existing target plan", async () => {
  const pixel = (id: string): Connector => ({ id: crypto.randomUUID(), name: "Member pixel", kind: "facebook",
    facebook: { pixel_ids: [id], browser: true, server: false, api_version: "v20.0" } });
  const from = pixel("11111"), active = pixel("22222"), inactive = pixel("33333"), common = web("shared");
  const current = area([active, inactive, common], [{ moment: "answer", cells: [event(active, "already active")] }]);
  await save(source, area([from, common], [{ moment: "answer", cells: [event(from, "pixel"), event(common, "web")] }]));
  await save(target, current);
  const result = await preview({ connection: { [from.id]: inactive.id, [common.id]: common.id } });
  expect(result.unmatched).toHaveLength(1);
  expect(result.unmatched[0]).toMatchObject({ cell: { key: "pixel" }, issues: [{ code: "browser_destination_conflict" }] });
  expect(result.plan).toEqual([{ moment: "answer", cells: [{ ...event(common, "web"), key: expect.any(String) }] }]);
  await save(target, { ...current, plan: current.plan.concat(result.plan) });
});

it("distinguishes missing quotes, empty areas, unreadable settings and malformed matches without writing", async () => {
  const absent = { id: -1, public_id: "no_such_quote" };
  const emptyQuote = await quote("No area");
  const unreadable = await quote("Damaged area");
  sql.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)").run(unreadable.id, "{damaged");
  sql.prepare("PRAGMA query_only = ON").run();
  expect(await request("GET", sourcesPath)).toEqual({ items: [] });
  for (const [method, suffix] of [["GET", ""], ["POST", "/preview"]] as const) {
    const body = method === "POST" ? { matches: {} } : undefined;
    for (const [to, from] of [[target, absent], [absent, source]] as const) {
      expect(await request(method, connectors(to) + "/copy-from/" + from.public_id + suffix, body, 404)).toEqual({ error: "Funnel not found." });
    }
    for (const [to, from] of [[target, unreadable], [unreadable, source]] as const) {
      expect(await request(method, connectors(to) + "/copy-from/" + from.public_id + suffix, body, 409)).toEqual({ error: UNREADABLE_AREA });
    }
  }
  expect((await request<Proposal>("GET", connectors(target) + "/copy-from/" + emptyQuote.public_id)).cells).toEqual([]);
  expect(await preview({})).toEqual({ plan: [], unmatched: [] });
  for (const matches of [null, [], { screen: [] }, { question: { old: 12 } }]) {
    expect(await request("POST", copyPath + "/preview", { matches }, 400)).toHaveProperty("error");
  }
});
