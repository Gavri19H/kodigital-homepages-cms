import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import type { L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const paths = {
  variables: "/api/admin/leadgen/dyn/l1/variables?quote_id=17",
  popups: "/api/admin/leadgen/dyn/l7/settings?quote=17",
};
type Area = keyof typeof paths;
const screen = mintPublicId("section");
const popup = mintPublicId("section");
const privateSample = '  Saved "example"\n';
const legacyRule = { trigger: { kind: "leave" }, if_another_open: "replace", popup, id: "offer" };
let sqlite: SqliteDb;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  sqlite = createDb("0084");
  sqlite.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (17, ?, 'Profile', 'quote_funnel', '[]')`).run(mintPublicId("quote"));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sqlite.close();
});

function put(area: Area, body: unknown, revision?: string) {
  return admin.request(paths[area], {
    method: "PUT", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(revision && { "X-L1-Revision": revision }) },
  }, env(sqlite));
}

function storedJson(area: Area) {
  const row = sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 17 AND area = ?")
    .get(area) as { json: string } | undefined;
  return row?.json;
}

function watchWrites() {
  const statements = vi.spyOn(sqlite, "prepare");
  return () => statements.mock.calls.filter(([sql]) => /\b(INSERT|UPDATE|DELETE)\b/i.test(sql));
}

async function saveThenHideName(samples: L1Settings["samples"] = { "answer:name": privateSample }) {
  const components = [
    { type: "FreeTextQuestion", question_key: "name", internal_field: "first_name", props: { label: "Name" } },
    { type: "FreeTextQuestion", question_key: "city", internal_field: "city", props: { label: "City" } },
  ];
  sqlite.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, ?, 'Profile', 'quote_funnel', 'life', 'Profile', ?)`).run(screen, JSON.stringify({ components }));
  sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (17, 1, 0)").run();
  const initial: L1Settings = { v: 1, calcs: [{ id: "c1", label: "Score", tree: { num: 5 } }], timers: [], samples };
  expect((await put("variables", initial, (await openVariables()).revision)).status).toBe(200);
  expect(storedJson("variables")).toBe(JSON.stringify(initial));
  sqlite.prepare(`UPDATE leadgen_sections SET content_json =
    json_set(content_json, '$.components[0].props.dyn', json('{"hidden_typing":{}}')) WHERE id = 1`).run();
  return initial;
}

async function openVariables() {
  const response = await admin.request(paths.variables, { method: "GET" }, env(sqlite));
  expect(response.status).toBe(200);
  const revision = response.headers.get("X-L1-Revision");
  expect(revision).toMatch(/^[a-f0-9]{16}$/);
  const { settings } = await response.json() as { settings: L1Settings };
  expect(settings.samples).not.toHaveProperty("answer:name");
  return { settings, revision: revision! };
}

function seedLegacyRule() {
  sqlite.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, 'Offer', 'quote_funnel', 'life', 'Offer', '{"components":[]}', 'popup', 'active')`).run(popup);
  sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (17, 'popups', ?)")
    .run(JSON.stringify({ rules: [legacyRule] }));
}

async function openPopups() {
  const response = await admin.request(paths.popups, { method: "GET" }, env(sqlite));
  expect(response.status).toBe(200);
  const { rules } = await response.json() as { rules: (typeof legacyRule)[] };
  return { rules };
}

it("keeps the withheld sample when only a calculation label changes", async () => {
  const initial = await saveThenHideName();
  const { settings, revision } = await openVariables();
  settings.calcs[0]!.label = "New score";
  const response = await put("variables", settings, revision);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ settings });
  initial.calcs[0]!.label = "New score";
  expect(storedJson("variables")).toBe(JSON.stringify(initial));
  expect(response.headers.get("X-L1-Revision")).toBe((await openVariables()).revision);
});

it("removes a visible sample while retaining the hidden sample beside it", async () => {
  const initial = await saveThenHideName({ "answer:name": privateSample, "answer:city": "Haifa" });
  const { settings, revision } = await openVariables();
  expect(settings.samples).toEqual({ "answer:city": "Haifa" });
  delete settings.samples["answer:city"];
  expect((await put("variables", settings, revision)).status).toBe(200);
  delete initial.samples["answer:city"];
  expect(storedJson("variables")).toBe(JSON.stringify(initial));
});

it("writes nothing when Variables is opened and saved with hidden samples between visible ones", async () => {
  const initial = await saveThenHideName({
    "ready:screen_number": 0, "answer:name": privateSample, "answer:city": "Haifa", "answer:first_name": false,
  });
  const writes = watchWrites();
  const { settings, revision } = await openVariables();
  expect(settings.samples).toEqual({ "ready:screen_number": 0, "answer:city": "Haifa" });
  const response = await put("variables", settings, revision);
  expect(response.status).toBe(200);
  expect(writes()).toEqual([]);
  expect(storedJson("variables")).toBe(JSON.stringify(initial));
  expect(response.headers.get("X-L1-Revision")).toBe(revision);
});

it("counts the withheld sample toward the stored sample limit", async () => {
  const initial = await saveThenHideName();
  const { settings, revision } = await openVariables();
  for (let i = 0; i < 300; i++) settings.samples["ready:example_" + i] = i;
  const response = await put("variables", settings, revision);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ issues: [{ path: "samples", code: "too_many_samples" }] });
  expect(storedJson("variables")).toBe(JSON.stringify(initial));
});

it("keeps the original Variables row when retaining its sample would exceed 256 KiB", async () => {
  const initial = await saveThenHideName();
  const { settings, revision } = await openVariables();
  const tree = { text: "" };
  settings.calcs[0]!.tree = tree;
  tree.text = "a".repeat(256 * 1024 - new TextEncoder().encode(JSON.stringify(settings)).length);
  expect((await put("variables", settings, revision)).status).toBe(413);
  expect(storedJson("variables")).toBe(JSON.stringify(initial));
});

it("changes only if_another_open in a legacy pop-up rule, preserving key order", async () => {
  seedLegacyRule();
  const settings = await openPopups();
  settings.rules[0]!.if_another_open = "open_top";
  expect((await put("popups", settings)).status).toBe(200);
  expect(storedJson("popups")).toBe(JSON.stringify({ rules: [{ ...legacyRule, if_another_open: "open_top" }] }));
});

it("writes nothing when a legacy pop-up rule is opened and saved untouched", async () => {
  seedLegacyRule();
  const writes = watchWrites();
  expect((await put("popups", await openPopups())).status).toBe(200);
  expect(writes()).toEqual([]);
  expect(storedJson("popups")).toBe(JSON.stringify({ rules: [legacyRule] }));
});
