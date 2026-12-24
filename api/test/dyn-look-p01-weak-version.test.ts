// Clause A. A refused press must return both stored texts and account for every edit.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { saveLooks, type LookChange, type SaveLooksOptions, type SaveLooksResult } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const root = "/api/admin/leadgen/funnels/" + FUNNEL;
const theme = root + "/theme";
const frame = root + "/frame";
const section = "/api/admin/leadgen/sections/" + SEC.c;
const header = {
  version: 1, template: "centered", section_slot: { padding: "s", card: "bare" },
  progress: { style: "bar", position: "under_header", width: "content" },
  header: { enabled: true, background_role: "own_315478" },
};
const colour = { scope: "funnel", targetId: FUNNEL, role: "header_row", changes: { "box.fill.colour": "#872341" } } as const;
const headline = { scope: "funnel", targetId: FUNNEL, role: "headline", changes: { "text.size": 31 } } as const;
const part = {
  scope: "part", targetId: SEC.c, role: "headline", changes: { "text.size": 33 },
  part: { partType: "QuestionHeadline", partIndex: 0 },
} as const;
type Pair = { frame_config_json: string; theme_json: string | null };
type Send = SaveLooksOptions["fetch"];
let db: SqliteDb;
let send: Send;
beforeEach(() => {
  db = seed();
  send = routerFetch(db);
});
afterEach(() => { db.close(); });

function pair(): Pair {
  return db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Pair;
}

function start(text: string | null) {
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(header, null, 2), text, FUNNEL);
  return pair();
}

function expectRefused(result: SaveLooksResult, edits: LookChange[]) {
  expect(result.ok).toBe(false);
  expect.soft(result.written).toEqual([]);
  const expected = edits.map(({ scope, targetId, role, changes, part }) =>
    expect.objectContaining({ scope, targetId, role, key: Object.keys(changes)[0], ...(part && { part }) }));
  expect.soft(result.refused).toHaveLength(expected.length);
  expect.soft(result.refused).toEqual(expect.arrayContaining(expected));
}

// Compression changes only the strength of the ETag. The versioned GET is large,
// while the restore reply can be small enough to keep its strong tag.
async function edge(reply: Response, minimum: number) {
  const tag = reply.headers.get("ETag");
  if (!tag || (await reply.clone().arrayBuffer()).byteLength < minimum) return reply;
  const headers = new Headers(reply.headers);
  headers.set("ETag", "W/" + tag);
  return new Response(reply.body, { status: reply.status, headers });
}

describe.each([{ mode: "50 bytes or more", minimum: 50 }, { mode: "every reply", minimum: 0 }])(
  "M-1 · weak versions on $mode", ({ minimum }) => {
    it.each(["part 500", "frame lost before storage"])("%s leaves no edit behind", async failure => {
      const before = start(null);
      const edits = [colour, headline, part];
      const saved: string[] = [];
      const undo: unknown[] = [];
      let during: Pair | undefined;
      const result = await saveLooks(edits, { scope: "funnel", admin: ADMIN, async fetch(url, init) {
        const path = new URL(url).pathname;
        if (init.method !== "GET" && !during) {
          if (failure === "frame lost before storage" && path === frame) {
            during = pair();
            throw new TypeError("Frame PUT lost before storage");
          }
          if (failure === "part 500" && init.method === "PATCH" && path === section) {
            during = pair();
            return new Response(null, { status: 500 });
          }
          saved.push(path);
        } else if (init.method !== "GET") {
          undo.push({ method: init.method, path, body: JSON.parse(String(init.body)) });
        }
        return edge(await send(url, init), minimum);
      } });
      expect(saved).toEqual(failure === "part 500" ? [theme, frame, theme] : [theme]);
      expect(during).toBeDefined();
      expect(JSON.parse(during!.theme_json!).looks.header_row).toEqual(colour.changes);
      expect(during!.frame_config_json === before.frame_config_json).toBe(failure === "frame lost before storage");
      expect.soft(pair()).toEqual(before);
      expectRefused(result, edits);
      expect(undo).toEqual([{ method: "PUT", path: frame, body: { restore: before } }]);
    });
  },
);

it.each([
  { name: "size before weight", text: '{"looks":{"headline":{"text.size":20,"text.weight":600}}}' },
  { name: "empty object", text: "{}" },
  { name: "empty looks", text: '{"looks":{}}' },
  { name: "indented", text: JSON.stringify({ engine: "dyn", looks: { body_text: { "text.size": 17 } } }, null, 2) },
  { name: "SQL NULL", text: null },
])("m-2 · theme alone restores $name byte for byte in one versioned frame PUT", async ({ text }) => {
  const before = start(text);
  const edits = [{ ...headline, changes: { "text.scale": 2 } }, part];
  const writes: unknown[] = [];
  let during: Pair | undefined;
  const result = await saveLooks(edits, { scope: "funnel", admin: ADMIN, async fetch(url, init) {
    const path = new URL(url).pathname;
    if (init.method !== "GET") {
      writes.push({ method: init.method, path, body: JSON.parse(String(init.body)) });
      if (path === section) {
        during = pair();
        return new Response(null, { status: 500 });
      }
    }
    return send(url, init);
  } });
  expect(during).toBeDefined();
  expect(during!.frame_config_json).toBe(before.frame_config_json);
  expect(JSON.parse(during!.theme_json!).looks.headline["text.scale"]).toBe(2);
  expect.soft(pair()).toEqual(before);
  expectRefused(result, edits);
  expect(writes).toEqual([
    expect.objectContaining({ method: "PUT", path: theme }),
    expect.objectContaining({ method: "PATCH", path: section }),
    { method: "PUT", path: frame, body: { restore: before } },
  ]);
});

// Force the same real, two-column undo in all three guards. Keep the original
// conflict separate from the outcome of the restore.
async function blockedRestore(restore: Send) {
  const before = pair();
  let during: Pair | undefined;
  let opened: string | null = null;
  const replies: number[] = [];
  const result = await saveLooks([colour, part], { scope: "funnel", admin: ADMIN, async fetch(url, init) {
    const path = new URL(url).pathname;
    if (init.method === "GET" && path === frame) {
      const response = await send(url, init);
      opened ??= response.headers.get("ETag");
      return response;
    }
    if (init.method === "PATCH" && path === section) {
      during = pair();
      return new Response(null, { status: 412 });
    }
    if (during && init.method === "PUT") {
      expect.soft(path).toBe(frame);
      expect.soft(JSON.parse(String(init.body))).toEqual({ restore: before });
      const response = await restore(url, init);
      replies.push(response.status);
      if (response.ok) {
        expect.soft(response.headers.get("ETag")).toBeTruthy();
        expect.soft(response.headers.get("ETag")).not.toBe(opened);
      }
      return response;
    }
    return send(url, init);
  } });
  expect(opened).toBeTruthy();
  expect(during).toBeDefined();
  expect(during!.frame_config_json).not.toBe(before.frame_config_json);
  expect(during!.theme_json).not.toBe(before.theme_json);
  expect.soft(result.conflict).toEqual({ url: section, status: 412, restored: 0 });
  expect.soft(result.written.map(w => w.url).sort()).toEqual([frame, theme]);
  expect.soft(result.refused.map(r => r.targetId)).toEqual([SEC.c]);
  return { during, replies };
}

it.each(["theme_json", "frame_config_json"] as const)(
  "A1 · a second session changes only %s between the version check and the restore write", async column => {
    start(null);
    const bindings = env(db);
    const prepare = bindings.DB.prepare.bind(bindings.DB);
    let peer: Pair | undefined;
    let peerStatus: number | undefined;
    // Only the restore goes through these bindings. Pause its UPDATE at run(),
    // after the handler accepted If-Match, and commit a real independent PUT.
    bindings.DB.prepare = sql => {
      const statement = prepare(sql);
      if (/^\s*UPDATE\s+leadgen_funnels\b/i.test(sql)) {
        const run = statement.run.bind(statement);
        statement.run = async <T>() => {
          const changeTheme = column === "theme_json";
          const body = changeTheme ? { looks: { headline: headline.changes } }
            : { frame_config_json: { ...JSON.parse(pair().frame_config_json), section_slot: { padding: "m", card: "bare" } } };
          const response = await send(ADMIN + (changeTheme ? theme : frame), {
            method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
          });
          peerStatus = response.status;
          peer = pair();
          return run<T>();
        };
      }
      return statement;
    };
    const { during, replies } = await blockedRestore(async (url, init) => admin.request(url, init, bindings));
    expect(peerStatus).toBe(200);
    expect(peer![column]).not.toBe(during![column]);
    expect(peer).toEqual({ ...during, [column]: peer![column] });
    expect.soft(pair()).toEqual(peer);
    expect(replies).toEqual([412]);
  },
);

it("A3 · a successful reply with a different revision does not count as restored", async () => {
  const before = start(null);
  // The server accepts a different pair and returns its genuine ETag.
  const { replies, during } = await blockedRestore((url, init) =>
    send(url, { ...init, body: JSON.stringify({ restore: pair() }) }));
  expect(replies).toEqual([200]);
  expect(pair()).toEqual(during);
  expect(pair()).not.toEqual(before);
});

it("A5 · restoring a pair that would switch the engine is refused", async () => {
  // Leave the marker as the only reason to run the newer engine.
  db.prepare("UPDATE leadgen_sections SET content_json = json_remove(content_json, '$.components[0].props.dyn')").run();
  start('{"engine":"dyn"}');
  let error: unknown;
  const { replies, during } = await blockedRestore(async (url, init) => {
    const body = JSON.parse(String(init.body));
    body.restore.theme_json = null;
    const response = await send(url, { ...init, body: JSON.stringify(body) });
    error = await response.clone().json();
    return response;
  });
  expect(replies).toEqual([409]);
  expect(error).toMatchObject({ error: "This save would switch the funnel's engine", funnels: [FUNNEL] });
  expect(pair()).toEqual(during);
});
