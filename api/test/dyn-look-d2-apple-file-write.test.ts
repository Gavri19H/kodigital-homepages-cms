// S0-0114 point 3: the Apple Pay file's check for someone else's save stands inside the write, not only before it.
import { beforeEach, expect, it } from "vitest";
import admin from "./helpers/variables-tab-admin";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const PATH = "/api/admin/leadgen/dyn/l10/site-files", STALE = "Someone else made changes, so nothing was saved. Reload and retry.";
let db: SqliteDb;
async function send(method: string, body?: unknown, tag?: string) {
  const res = await admin.request(PATH, { method, headers: { "content-type": "application/json", ...(tag && { "If-Match": tag }) }, body: body === undefined ? undefined : JSON.stringify(body) }, env(db));
  return { status: res.status, json: await res.json() as Record<string, unknown>, tag: res.headers.get("ETag") ?? "" };
}
const rows = () => (db.prepare("SELECT site_id, body FROM leadgen_dyn_site_files ORDER BY site_id").all() as { site_id: string; body: string }[]).map(r => r.site_id + ":" + r.body);
/** Someone else's save lands after the server has read the file and before it writes. */
function meanwhile(change: () => void) {
  const real = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    if (/\b(INSERT INTO|DELETE FROM) leadgen_dyn_site_files/.test(sql)) { db.prepare = real; change(); }
    return real(sql);
  };
}
const put = (site: string, body: string) => db.prepare("INSERT INTO leadgen_dyn_site_files (site_id, path, body, updated_at) SELECT ?, path, ?, '2030-01-01 00:00:00' FROM (SELECT ? AS path) WHERE 1 ON CONFLICT(site_id, path) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at")
  .run(site, body, "/.well-known/apple-developer-merchantid-domain-association");
beforeEach(async () => {
  db = createDb();
  for (const id of ["a", "b", "c"]) addSite(db, id, "Site " + id, "health");
  expect((await send("PUT", { body: "first", site_ids: ["a", "b"] })).status).toBe(200);
});

it.each([
  ["the text", () => put("a", "theirs"), ["a", "b"], ["a:theirs", "b:first"]],
  ["a site this save takes away", () => put("b", "theirs"), ["a"], ["a:first", "b:theirs"]],
  ["one more site", () => put("c", "first"), ["a", "b"], ["a:first", "b:first", "c:first"]],
  ["one site less", () => db.prepare("DELETE FROM leadgen_dyn_site_files WHERE site_id = 'b'").run(), ["a", "b"], ["a:first"]],
  ["the text, while this save takes every site away", () => put("a", "theirs"), [], ["a:theirs", "b:first"]],
] as [string, () => void, string[], string[]][])("someone else changes %s between the reading and the write: refused in words, theirs stays whole", async (_, change, site_ids, left) => {
  const { tag } = await send("GET");
  meanwhile(change);
  const res = await send("PUT", { body: "mine", site_ids }, tag);
  expect([res.status, res.json.error]).toEqual([412, STALE]);
  expect(rows()).toEqual(left);
});

it("a save nobody disturbs goes through, a second one with its tag too, also down to no site; a missing site is still named", async () => {
  let { tag } = await send("GET");
  for (const [body, site_ids, left] of [["mine", ["b", "c"], ["b:mine", "c:mine"]], ["again", ["c"], ["c:again"]], ["again", [], []]] as const) {
    const res = await send("PUT", { body, site_ids }, tag);
    expect(res.status).toBe(200);
    expect(rows()).toEqual(left);
    tag = res.tag;
  }
  const gone = await send("PUT", { body: "mine", site_ids: ["a", "gone"] }, tag);
  expect([gone.status, gone.json.error]).toEqual([400, "A selected site no longer exists. Refresh the page and try again."]);
  expect(rows()).toEqual([]);
});

it("the answer was lost: the same save again is not called someone else's", async () => {
  const { tag } = await send("GET"), mine = { body: "mine", site_ids: ["c", "a"] };
  expect((await send("PUT", mine, tag)).status).toBe(200);
  const again = await send("PUT", mine, tag);
  expect(again.status).toBe(200);
  expect(rows()).toEqual(["a:mine", "c:mine"]);
  expect((await send("PUT", { body: "next", site_ids: ["a"] }, again.tag)).status).toBe(200);
});
