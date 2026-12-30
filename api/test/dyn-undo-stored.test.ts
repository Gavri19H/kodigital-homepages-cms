// Undo of a save asks the save to store what it is given (`undo: true`, looks-copy/save-plan.ts restoreRequests). A returning
// older field would else be read as a new choice and stored as a look, and the part would not be what it was.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { restoreRequests } from "../src/admin/leadgen/looks-copy/save-plan";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { type A, get, part, put } from "./helpers/dyn-look-p01-drawn";
import { ADMIN, FUNNEL, routerFetch, SEC, seed } from "./helpers/dyn-look-s6-apply";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";

interface Control {
  entry: string; path: string; role: string; key: string;
  /** An older value, the look value it is read as, the look value stored beside it, and another one to save. */
  older: unknown; equal: number; stored: number; other: number;
}
const SIZE: Control = { entry: "part-headline", path: "props.dyn.title_appearance.size_px", role: "headline", key: "text.size", older: 40, equal: 40, stored: 27, other: 28 };
const CORNERS: Control = { entry: "part-button", path: "design_overrides.corners", role: "button", key: "box.corners.all", older: "sharp", equal: 0, stored: 22, other: 23 };
type Start = "older field" | "look" | "both" | "nothing";

let db: SqliteDb, send: typeof fetch;
beforeAll(async () => { db = seed(); await markNewerEngine(db, FUNNEL); send = routerFetch(db); });
afterAll(() => db?.close());
const SECTION = "/api/admin/leadgen/sections/" + SEC.a;
/** The stored text itself, and its part. */
const text = (): string => (db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as A).content_json;
const inDb = (): A => JSON.parse(text()).components[0];
const http = async (method: string, url: string, body?: unknown): Promise<A> => {
  const reply = await send(ADMIN + url, { method, headers: { "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const json = await reply.json() as A;
  expect(reply.status, `${method} ${url}: ${JSON.stringify(json).slice(0, 300)}`).toBe(200);
  return json;
};
/** The look panel's own save: a value, or null for Reset. */
const panel = async (c: Control, value: unknown) => {
  const plan = await http("POST", "/api/admin/leadgen/looks/plan", { scope: "part", targetId: SEC.a, funnelId: FUNNEL,
    part: { partType: inDb().type, partIndex: 0 }, role: c.role, changes: { [c.key]: value } });
  for (const { method, url, body } of plan.requests as A[]) await http(method, url, body);
};
const keep = (c: Control, start: Start) => {
  const node = part(c.entry);
  node.question_id = "q_undo";
  if (start === "older field" || start === "both") put(node, c.path, c.older);
  if (start === "look" || start === "both") node.look = { [c.role]: { [c.key]: c.stored } };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [node] }), SEC.a);
};
const restore = async (snapshot: A) => {
  for (const { method, url, body } of restoreRequests({ scope: "part", targetId: SEC.a }, snapshot, await http("GET", SECTION))) await http(method, url, body);
};
const places = (node: A) => ({ "older field": get(node, SIZE.path), look: node.look?.[SIZE.role]?.[SIZE.key] });
/** A save of the older size on a headline whose look is 28, with these extra fields and headers. */
const sendOlder = async (extra: A, headers: A = {}, edit: (content: A) => void = () => {}) => {
  keep(SIZE, "older field");
  const { content_json: content } = await http("GET", SECTION);
  await panel(SIZE, SIZE.other);
  expect(places(inDb()), "before the save").toEqual(UNTOUCHED);
  edit(content);
  const was = text();
  const reply = await send(ADMIN + SECTION, { method: "PATCH", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ content_json: content, ...extra }) });
  return { status: reply.status, json: await reply.json() as A, unchanged: text() === was };
};
const AS_LOOK = { "older field": undefined, look: 40 }, AS_SENT = { "older field": 40, look: undefined }, UNTOUCHED = { "older field": undefined, look: 28 };

describe.each([["headline exact size", SIZE], ["button corners", CORNERS]] as const)("Undo puts back exactly what was stored: %s", (_, c) => {
  it.each<Start>(["older field", "look", "both", "nothing"])("value kept in: %s", async start => {
    for (const [what, value] of [["a save", c.other], ["a save of the older value", c.equal], ["a Reset", null]] as const) {
      keep(c, start);
      const was = text(), opened = await http("GET", SECTION);
      await panel(c, value);
      const saved = text(), after = await http("GET", SECTION);
      if (what === "a save" || (what === "a Reset" && start !== "nothing")) expect.soft(saved, what + " changed the part").not.toBe(was);
      await restore(opened);
      expect.soft(text(), "Undo after " + what).toBe(was);
      await restore(after);
      expect.soft(text(), "Redo after " + what).toBe(saved);
    }
  });
});

describe("the mark of an Undo", () => {
  it("is on the request, and only for the parts", () => {
    const of = (was: A, is: A) => restoreRequests({ scope: "part", targetId: SEC.a }, was, is).map(r => r.body);
    expect(of({ content_json: { components: [] } }, { content_json: { components: [{}] } })).toEqual([{ content_json: { components: [] }, undo: true }]);
    expect(of({ dyn: { a: 1 } }, { dyn: null })).toEqual([{ dyn: { a: 1 } }]);
  });
  it("stores what it is given", async () => {
    expect((await sendOlder({ undo: true })).status).toBe(200);
    expect(places(inDb())).toEqual(AS_SENT);
  });
  it.each([["missing", {}], ["1", { undo: 1 }], ['"true"', { undo: "true" }]])("guard: %s acts as a normal save, a new choice", async (_, extra) => {
    expect((await sendOlder(extra)).status).toBe(200);
    expect(places(inDb())).toEqual(AS_LOOK);
  });
  it("guard: does nothing for the editor's view of a part, which holds fields that are never stored", async () => {
    await sendOlder({ undo: true }, { "X-Lg-Look-Read-Back": "1" });
    expect.soft(places(inDb())).toEqual(AS_LOOK);
    for (const field of [{ unmatched_presets: ["part-headline/style/exact-size"] }, { kept_presets: {} }]) {
      await sendOlder({ undo: true }, {}, content => Object.assign(content.components[0], field));
      expect.soft(inDb(), JSON.stringify(field)).not.toHaveProperty(Object.keys(field)[0]!);
    }
  });
  it("guard: a value that is not allowed is refused with it as without it, and nothing is stored", async () => {
    const bad: [string, (node: A) => void][] = [["older field", node => put(node, SIZE.path, "very big")],
      ["look", node => { put(node, SIZE.path, undefined); node.look = { headline: { "text.size": "very big" } }; }], ["look key", node => { node.look = { headline: { made_up: 1 } }; }]];
    for (const [name, spoil] of bad) {
      const plain = await sendOlder({}, {}, content => spoil(content.components[0]));
      const marked = await sendOlder({ undo: true }, {}, content => spoil(content.components[0]));
      expect.soft(marked.status, name).toBe(400);
      expect.soft(marked, name).toEqual(plain);
      expect.soft(marked.unchanged, name).toBe(true);
    }
  });
  it("guard: an Undo of a part somebody else saved since is refused", async () => {
    const reply = await sendOlder({ undo: true }, { "If-Match": '"old"' });
    expect([reply.status, reply.unchanged]).toEqual([412, true]);
  });
});
