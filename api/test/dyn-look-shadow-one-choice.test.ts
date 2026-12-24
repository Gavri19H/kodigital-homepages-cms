// S0-0004, S0-0006 · an exact size and its step, an exact height and a minimum height, a shadow step and the five shadow
// numbers: one choice in two forms (exclusive_pairs). One save through the real admin save handlers never stores both.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { saveLooks, type LookChanges } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";

let db: SqliteDb;
beforeEach(() => { db = seed(); });
afterEach(() => { db.close(); });
const store = (looks: unknown) => db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ looks }), FUNNEL);
function funnelTheme() {
  const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string | null };
  return JSON.parse(row.theme_json ?? "{}");
}

describe("S0-0004 · one save never stores both forms of one choice", () => {
  const send = (...edits: LookChanges[]) => saveLooks(edits.map(changes =>
    ({ scope: "funnel" as const, targetId: FUNNEL, role: "button", changes })), { scope: "funnel", admin: ADMIN, fetch: routerFetch(db) });
  const refusal = (key: string) => expect.objectContaining({ role: "button", key, reason: expect.stringMatching(/^Choose either .+ or .+, not both\./) });

  it.each<[LookChanges, string[]]>([
    [{ "box.shadow.step": "lg", "box.shadow.blur": 40 }, ["box.shadow.step", "box.shadow.blur"]],
    [{ "text.size": 27, "text.scale": 1.1 }, ["text.size", "text.scale"]],
    [{ "size.height": "59px", "size.min_height": 47 }, ["size.height", "size.min_height"]],
    [{ "text.size@phone": 27, "text.scale@phone": 1.1 }, ["text.size@phone", "text.scale@phone"]],
  ])("one edit %j: neither is stored, the rest is", async (both, keys) => {
    const result = await send({ ...both, "text.weight": 600 });
    expect(result.refused).toHaveLength(2);
    expect(result.refused).toEqual(expect.arrayContaining(keys.map(refusal)));
    expect(funnelTheme().looks).toEqual({ button: { "text.weight": 600 } });
  });

  it.each<[LookChanges, LookChanges, string]>([
    [{ "box.shadow.step": "lg" }, { "box.shadow.blur": 40 }, "box.shadow.blur"],
    [{ "text.size": 27 }, { "text.scale": 1.1 }, "text.scale"],
  ])("two edits %j, %j: the second is refused", async (first, second, key) => {
    const result = await send(first, second);
    expect(result.refused).toEqual([refusal(key)]);
    expect(funnelTheme().looks).toEqual({ button: first });
  });

  it("a value taken back earlier in the save does not count", async () => {
    const result = await send({ "box.shadow.step": "lg" }, { "box.shadow.step": null }, { "box.shadow.blur": 40 });
    expect(result.refused).toEqual([]);
    expect(funnelTheme().looks).toEqual({ button: { "box.shadow.blur": 40 } });
  });

  it.each([59, 0])("an exact height keeps the minimum %i beside it, in one edit or two", async minimum => {
    const both = { "size.height": "59px", "size.min_height": minimum };
    expect((await send(both)).refused).toEqual([]);
    expect(funnelTheme().looks).toEqual({ button: both });
    expect((await send({ "size.height": "59px" }, { "size.min_height": minimum })).refused).toEqual([]);
    expect(funnelTheme().looks).toEqual({ button: both });
  });

  it("phone and desktop values are their own choices", async () => {
    const apart = { "text.size": 27, "text.scale@phone": 1.1 };
    expect((await send(apart)).refused).toEqual([]);
    expect(funnelTheme().looks).toEqual({ button: apart });
  });

  const OLD = { "size.height": "59px", "size.min_height": 47, "box.shadow.step": "lg", "box.shadow.blur": 40, "text.size": 27, "text.scale": 1.1 };
  it("a pair an older version stored stays as it is when another setting is saved", async () => {
    store({ button: OLD });
    expect((await send({ "text.weight": 600 })).refused).toEqual([]);
    expect(funnelTheme().looks).toEqual({ button: { ...OLD, "text.weight": 600 } });
  });
  it.each<[LookChanges, string[]]>([
    [{ "box.shadow.blur": 12 }, ["box.shadow.step"]], [{ "text.scale": 1.2 }, ["text.size"]], [{ "size.min_height": 50 }, ["size.height"]],
  ])("an edit of that pair itself, %j, cleans it", async (change, gone) => {
    store({ button: OLD });
    expect((await send(change)).refused).toEqual([]);
    const left = Object.fromEntries(Object.entries({ ...OLD, ...change }).filter(([key]) => !gone.includes(key)));
    expect(funnelTheme().looks).toEqual({ button: left });
  });
});
