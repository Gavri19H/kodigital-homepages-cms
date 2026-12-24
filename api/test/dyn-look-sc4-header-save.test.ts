import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as engine from "../src/public/leadgen/look/engine";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const sections = api + "/sections";
const section = {
  section_name: "Example", headline_text: "Example", activity: "quote_funnel", vertical: "home",
  content_json: { components: [{ type: "TextBlock", question_id: "text", props: { text: "Example" } }] },
};
const header = { section: "lgs_example", slots: ["centre"] };
const invalid = { section: "bad/id", slots: ["middle"] };
const errors = { "header.section": "Choose a header section.", "header.slots[0]": "Choose Left, Centre or Right." };
let db: SqliteDb;
let funnel: string;

async function createFunnel() {
  const quote = await call(db, "POST", api + "/quotes", {
    quote_name: "Test", activity: section.activity, verticals: [section.vertical],
  });
  expect(quote.status).toBe(201);
  const id = (quote.json.funnels as { public_id: string }[])[0]!.public_id;
  await markOlderEngine(db, id); // these cases start on an older funnel; a new one is born on the newer engine
  return id;
}

beforeEach(async () => {
  db = createDb();
  funnel = await createFunnel();
});

afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

async function newerEngine(target = funnel) {
  const result = await call(db, "GET", `${api}/funnels/${target}/engine`);
  expect(result.status).toBe(200);
  return result.json.dyn_engine;
}

const writes = () => db.prepare("SELECT total_changes() AS writes").get();
const stored = (id: unknown) => db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(id);

async function place(target: string, id: string) {
  const placed = await call(db, "POST", `${api}/funnels/${target}/place-section`, {
    section_id: id, page: "new", as: "same",
  });
  expect(placed.status).toBe(200);
}

async function placedScreen() {
  const created = await call(db, "POST", sections, { ...section, display_mode: "screen" });
  expect(created.status).toBe(201);
  const id = created.json.public_id as string;
  expect(stored(id)).toMatchObject({ display_mode: null });
  await place(funnel, id);
  return id;
}

it("creates a library header without choosing an engine or attaching it to a quote", async () => {
  expect(await newerEngine()).toBe(false);
  const decide = vi.spyOn(engine, "decideEngine");
  const created = await call(db, "POST", sections, { ...section, display_mode: "header", header });
  expect(created.status).toBe(201);
  expect(decide).not.toHaveBeenCalled();
  expect(created.json.display_mode).toBe("header");
  expect(stored(created.json.public_id)).toMatchObject({ display_mode: "header", dyn_json: null });
  expect(db.prepare("SELECT * FROM leadgen_dyn_quote_settings").all()).toEqual([]);
  expect(await newerEngine()).toBe(false);
});

it("rejects malformed header section and slot values before inserting anything", async () => {
  const before = writes();
  const created = await call(db, "POST", sections, { ...section, display_mode: "header", header: invalid });
  expect(created.status).toBe(400);
  expect(created.json.fields).toEqual(errors);
  const nested = await call(db, "POST", sections, { ...section, dyn: { display_mode: "header" } });
  expect(nested.status).toBe(400);
  expect(nested.json.fields).toHaveProperty(["dyn.display_mode"]);
  expect(writes()).toEqual(before);
  expect(await newerEngine()).toBe(false);
});

it("refuses header mode on a classic funnel's placed section before any proposed changes take effect", async () => {
  const id = await placedScreen();
  expect(await newerEngine()).toBe(false);
  const before = stored(id);
  const count = writes();
  const body = { display_mode: "header", header: { ...header, section: id }, headline_text: "Changed" };
  const check = await call(db, "POST", `${sections}/${id}/check-save`, body);
  const saved = await call(db, "PATCH", `${sections}/${id}`, body);
  const withDyn = await call(db, "PATCH", `${sections}/${id}`, { ...body, dyn: { reveal: { reveal: "one_by_one" } } });
  for (const result of [check, saved, withDyn]) {
    expect(result.status).toBe(409);
    expect(result.json.error).toBe("Move this funnel to the new engine before using a header section.");
  }
  expect(writes()).toEqual(count);
  expect(stored(id)).toEqual(before);
  expect(await newerEngine()).toBe(false);
});

it("validates the same shape on a newer funnel and saves header, popup and screen modes without switching", async () => {
  await markNewerEngine(db, funnel);
  const id = await placedScreen();
  expect(await newerEngine()).toBe(true);
  const path = `${sections}/${id}`;
  const count = writes();
  const bad = await call(db, "PATCH", path, { display_mode: "header", header: invalid });
  expect(bad.status).toBe(400);
  expect(bad.json.fields).toEqual(errors);
  expect(writes()).toEqual(count);
  const saved = await call(db, "PATCH", path, { display_mode: "header", header: { ...header, section: id } });
  expect(saved.status).toBe(200);
  expect(stored(id)).toMatchObject({ display_mode: "header", dyn_json: null });
  expect(await newerEngine()).toBe(true);
  for (const display_mode of ["popup", "screen"]) {
    expect((await call(db, "PATCH", path, { display_mode })).status).toBe(200);
    expect(stored(id)).toMatchObject({ display_mode: display_mode === "screen" ? null : "popup" });
  }
  const other = await createFunnel();
  await place(other, id);
  expect(await newerEngine(other)).toBe(false);
  const shared = writes();
  expect((await call(db, "PATCH", path, { display_mode: "header" })).status).toBe(409);
  expect(writes()).toEqual(shared);
  expect(await newerEngine(other)).toBe(false);
  expect(await newerEngine()).toBe(true);
});
