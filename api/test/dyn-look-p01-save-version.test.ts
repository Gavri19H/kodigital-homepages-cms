// B1b (REQUESTS 1771) / INT §10.1. A stale save must leave the other
// editor's design intact, including when the conflict ends a batch.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { saveLooks } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const themePath = `${api}/funnels/${FUNNEL}/theme`;
const saved = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

let db: SqliteDb;
let kv: KVNamespace;
beforeEach(() => {
  db = seed();
  const cache = makeKvStub();
  cache.store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [saved.id]: saved }));
  kv = cache.kv;
});
afterEach(() => { db.close(); });

function funnelRecord(column: "theme_json" | "frame_config_json") {
  const row = db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE public_id = ?")
    .get(FUNNEL) as Record<typeof column, string | null>;
  return JSON.parse(row[column] ?? "null");
}

function write(method: string, body: unknown, tag?: string): RequestInit {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (tag !== undefined) headers.set("If-Match", tag);
  return { method, headers, body: JSON.stringify(body) };
}

describe.each([
  {
    name: "funnel theme", method: "PUT", path: themePath,
    edits: ["#315478", "#428159", "#753819"].map(brand_primary => {
      const record = { version: 1, palette: { brand_primary } };
      return { body: { theme_json: record }, record };
    }),
    stored: () => funnelRecord("theme_json"),
  },
  {
    name: "funnel frame", method: "PUT", path: `${api}/funnels/${FUNNEL}/frame`,
    edits: ["centered", "minimal", "header-footer"].map(template => {
      const record = { version: 1, template };
      return { body: { frame_config_json: record }, record };
    }),
    stored: () => funnelRecord("frame_config_json"),
  },
  {
    name: "saved theme", method: "PATCH", path: `${api}/themes/${saved.id}`,
    edits: [12, 17, 23].map(padding => {
      const body = { looks: { button: { "box.pad.top": padding } } };
      return { body, record: { ...saved, ...body } };
    }),
    stored: () => getThemeRecord(kv, saved.id),
  },
])("B1b · $method $name", ({ method, path, edits, stored }) => {
  const send = (init?: RequestInit) => admin.request(path, init, { ...env(db), CACHE: kv });
  async function readTag() {
    const read = await send();
    expect(read.status).toBe(200);
    const tag = read.headers.get("ETag");
    expect.soft(tag, "GET ETag").toEqual(expect.stringMatching(/\S/));
    // Keep exercising If-Match on the red base even when GET omitted the tag.
    return tag ?? '"missing-etag"';
  }

  it("stores a matching edit and refuses a stale one with 412, preserving the concurrent record", async () => {
    const first = edits[0]!, concurrent = edits[1]!, stale = edits[2]!;
    const initial = await readTag();
    expect((await send(write(method, first.body, initial))).status).toBe(200);
    expect(await stored()).toEqual(first.record);

    const opened = await readTag();
    expect((await send(write(method, concurrent.body, opened))).status).toBe(200);
    expect(await stored()).toEqual(concurrent.record);
    const refused = await send(write(method, stale.body, opened));
    expect.soft(refused.status, "stale If-Match").toBe(412);
    expect(await stored()).toEqual(concurrent.record);
  });

  it("still stores an edit without If-Match", async () => {
    const edit = edits[2]!;
    expect((await send(write(method, edit.body))).status).toBe(200);
    expect(await stored()).toEqual(edit.record);
  });
});

it("B1b · saveLooks restores both sections when another editor saves the funnel theme before PUT", async () => {
  const send = routerFetch(db);
  const before = storedState(db, { versions: false });
  const concurrent = { looks: { button: { "box.pad.top": 19 } } };
  const writes: number[] = [];
  let readTag: string | null | undefined;
  let sentTag: string | null | undefined;
  let during: number[] | undefined;
  let otherStatus: number | undefined;
  let otherRecord: unknown;
  const race = async (url: string, init: RequestInit) => {
    const theme = new URL(url).pathname === themePath;
    if (init.method === "GET") {
      const response = await send(url, init);
      if (theme) readTag = response.headers.get("ETag");
      return response;
    }
    // Interleave after the last read, even on clients that recheck just before sending.
    if (theme && init.method === "PUT" && otherStatus === undefined) {
      sentTag = new Headers(init.headers).get("If-Match");
      const { sections } = storedState(db);
      during = [SEC.b, SEC.c].map(id => {
        const row = sections.find(section => section.public_id === id);
        return JSON.parse(String(row?.content_json)).components[0].look?.headline?.["text.size"];
      });
      otherStatus = (await send(url, write("PUT", concurrent))).status;
      otherRecord = funnelRecord("theme_json");
    }
    const response = await send(url, init);
    writes.push(response.status);
    return response;
  };

  const part = { partType: "QuestionHeadline", partIndex: 0 };
  const result = await saveLooks([
    { scope: "part", targetId: SEC.b, role: "headline", changes: { "text.size": 31 }, part },
    { scope: "part", targetId: SEC.c, role: "headline", changes: { "text.size": 32 }, part },
    { scope: "funnel", targetId: FUNNEL, role: "button", changes: { "box.pad.top": 11 } },
  ], { scope: "funnel", admin: ADMIN, fetch: race });

  const after = storedState(db, { versions: false });
  expect(during).toEqual([31, 32]);
  expect(otherStatus).toBe(200);
  expect(otherRecord).toEqual(concurrent);
  expect.soft(readTag, "funnel theme GET with looks").toEqual(expect.stringMatching(/\S/));
  expect.soft(sentTag).toBe(readTag);
  expect.soft(writes).toEqual([200, 200, 412, 200, 200]);
  expect.soft(result).toMatchObject({ ok: false, conflict: { url: themePath, status: 412, restored: 2 } });
  expect.soft(funnelRecord("theme_json")).toEqual(concurrent);
  expect(after.sections).toEqual(before.sections);
});
