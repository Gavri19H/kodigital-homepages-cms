// B1/B1b · DC-04, INT §10.1. The editor needs the identity of each unsaved setting.
import { afterEach, beforeEach, expect, it } from "vitest";
import { saveLooks, type LookChange, type SaveLooksResult } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";

let db: SqliteDb;
beforeEach(() => { db = seed(); });
afterEach(() => { db.close(); });

const options = { scope: "funnel" as const, admin: ADMIN };
const api = "/api/admin/leadgen";
const theme = `${api}/funnels/${FUNNEL}/theme`;
const frame = `${api}/funnels/${FUNNEL}/frame`;
const section = (id: string) => `${api}/sections/${id}`;
const button: LookChange = {
  scope: "funnel", targetId: FUNNEL, role: "button", changes: { "box.pad.top": 9, "box.pad.bottom": 9 },
};
function batch(): LookChange[] {
  const headline = (targetId: string, size: number): LookChange => ({
    scope: "part", targetId, role: "headline", changes: { "text.size": size },
    part: { partType: "QuestionHeadline", partIndex: 0 },
  });
  return [button, headline(SEC.b, 41), headline(SEC.c, 42)];
}

// Two keys share a record and two identical headline keys belong to different sections.
function expectUnsaved(result: SaveLooksResult, label: string, retainedB = false) {
  const headline = (targetId: string) => expect.objectContaining({
    scope: "part", targetId, role: "headline", key: "text.size", part: { partType: "QuestionHeadline", partIndex: 0 },
  });
  const expected = [
    expect.objectContaining({ scope: "funnel", targetId: FUNNEL, role: "button", key: "box.pad.top" }),
    expect.objectContaining({ scope: "funnel", targetId: FUNNEL, role: "button", key: "box.pad.bottom" }),
    ...(retainedB ? [] : [headline(SEC.b)]),
    headline(SEC.c),
  ];
  expect(result.ok, label).toBe(false);
  expect(result.written, label).toEqual(retainedB ? [{ url: section(SEC.b), status: 200 }] : []);
  expect.soft(result.refused, label).toHaveLength(expected.length);
  expect.soft(result.refused, label).toEqual(expect.arrayContaining(expected));
}

async function openVersions() {
  const send = routerFetch(db);
  async function tag(path: string) {
    const reply = await send(ADMIN + path, { headers: { "X-Look-Version": "1" } });
    expect(reply.status).toBe(200);
    const etag = reply.headers.get("ETag");
    expect(etag).toBeTruthy();
    return etag!;
  }
  return {
    [`funnel:${FUNNEL}`]: await tag(theme + "?looks=1"),
    [`frame:${FUNNEL}`]: await tag(frame),
    [`part:${SEC.b}`]: await tag(section(SEC.b)),
    [`part:${SEC.c}`]: await tag(section(SEC.c)),
  };
}

it("N1 · a failed write names rolled-back, failed and unsent settings, excluding retained writes", async () => {
  const send = routerFetch(db);
  const before = storedState(db, { versions: false });
  // Fail in the middle as well as at the end. In the final run the section undo also fails.
  for (const [fault, target, retainedB] of [
    [500, SEC.c, false], [412, SEC.c, false], [409, SEC.b, false], ["throw", SEC.b, false], [500, SEC.c, true],
  ] as const) {
    const label = `${fault} at ${target}, retained B = ${retainedB}`;
    const versions = await openVersions();
    if (fault === 412) versions[`part:${target}`] = '"stale"';
    const writes: string[] = [];
    const frameWrites: { method?: string; body: unknown }[] = [];
    const result = await saveLooks(batch(), { ...options, versions, async fetch(url, init) {
      if (init.method === "GET") return send(url, init);
      const path = new URL(url).pathname;
      writes.push(path);
      if (path === frame) frameWrites.push({ method: init.method, body: JSON.parse(String(init.body)) });
      if (path === section(target) && fault !== 412) {
        if (fault === "throw") throw new Error("connection lost");
        return new Response(null, { status: fault });
      }
      if (retainedB && path === section(SEC.b) && writes.includes(section(SEC.c))) {
        return new Response(null, { status: 409 });
      }
      return send(url, init);
    } });
    const attempted = target === SEC.b ? [theme, section(SEC.b)] : [theme, section(SEC.b), section(SEC.c)];
    expect(writes.slice(0, attempted.length), label).toEqual(attempted);
    // Clause A (m-2). The theme-only undo is one frame PUT, alongside any section undo.
    const { frame_config_json, theme_json } = before.funnels[0]!;
    const undo = target === SEC.b ? [frame] : [section(SEC.b), frame];
    expect(writes.slice(attempted.length).sort(), label).toEqual(undo.sort());
    expect(frameWrites, label).toEqual([{ method: "PUT", body: { restore: { frame_config_json, theme_json } } }]);
    if (fault === 412) expect(result.conflict).toMatchObject({ status: 412, restored: 2 });
    if (!retainedB) expect(storedState(db, { versions: false }), label).toEqual(before);
    expectUnsaved(result, label, retainedB);
  }
});

it("N3 · supplied versions must cover every loaded record, including the frame for a button edit", async () => {
  const send = routerFetch(db);
  const reads: string[] = [];
  const preview = await saveLooks(batch(), { ...options, dryRun: true, async fetch(url, init) {
    if (init.method === "GET") reads.push(new URL(url).pathname);
    return send(url, init);
  } });
  expect(preview).toMatchObject({ ok: true, refused: [], written: [] });
  expect(reads).toEqual(expect.arrayContaining([theme, frame, section(SEC.b), section(SEC.c)]));

  for (const missing of [`frame:${FUNNEL}`, `funnel:${FUNNEL}`, `part:${SEC.b}`, `part:${SEC.c}`]) {
    // Reopen for each omission so a write on the red base cannot make the next case stale.
    const versions = await openVersions();
    delete versions[missing];
    const sent: string[] = [];
    const result = await saveLooks(batch(), { ...options, versions, async fetch(url, init) {
      sent.push(url);
      return send(url, init);
    } });
    expect.soft(sent, missing).toEqual([]);
    expect.soft(result, missing).toMatchObject({
      ok: false, requests: [], written: [], refused: [{ role: "versions", key: missing }],
    });
  }
});

it("N4 · an untagged record saves without version headers or a false 412", async () => {
  const send = routerFetch(db);
  const writes: { optIn: string | null; match: string | null }[] = [];
  const result = await saveLooks([button], { ...options, async fetch(url, init) {
    if (init.method !== "GET") {
      const headers = new Headers(init.headers);
      writes.push({ optIn: headers.get("X-Look-Version"), match: headers.get("If-Match") });
      return send(url, init);
    }
    const reply = await send(url, init);
    if (new URL(url).pathname !== theme) return reply;
    const headers = new Headers(reply.headers);
    headers.delete("ETag");
    return new Response(await reply.text(), { status: reply.status, headers });
  } });
  expect.soft(writes).toEqual([{ optIn: null, match: null }]);
  expect.soft(result.conflict).toBeUndefined();
  expect(result).toMatchObject({ ok: true, refused: [], written: [{ url: theme, status: 200 }] });
});

it("N5 · a 503 reading one section names all four pending settings and sends no writes", async () => {
  const send = routerFetch(db);
  const before = storedState(db);
  const reads: string[] = [], writes: string[] = [];
  const result = await saveLooks(batch(), { ...options, async fetch(url, init) {
    if (init.method === "GET") {
      reads.push(url);
      if (url === ADMIN + section(SEC.b)) return new Response(null, { status: 503 });
    } else writes.push(url);
    return send(url, init);
  } });
  expect(reads).toContain(ADMIN + section(SEC.b));
  expect(writes).toEqual([]);
  expect(storedState(db)).toEqual(before);
  expectUnsaved(result, "503 on section GET");
});

it("N6 · an unknown version key identifies its own scope and target in refused and onRefused", async () => {
  const send = routerFetch(db);
  const key = `part:${SEC.a}`;
  const versions = { ...await openVersions(), [key]: '"outside-batch"' };
  const reported: SaveLooksResult["refused"] = [];
  const sent: string[] = [];
  const result = await saveLooks(batch(), {
    ...options, versions,
    onRefused(_index, refusal) { reported.push(refusal); },
    async fetch(url, init) {
      sent.push(url);
      return send(url, init);
    },
  });
  expect(sent).toEqual([]);
  expect(result).toMatchObject({ ok: false, written: [] });
  const unknown = { role: "versions", key, scope: "part", targetId: SEC.a };
  expect.soft(result.refused).toMatchObject([unknown]);
  expect(reported).toMatchObject([unknown]);
});
