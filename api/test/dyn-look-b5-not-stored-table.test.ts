// S0 4111 (4): "a value that was sent and is not stored is named", over every kind of control. Each setting of every part is
// given through its own binding and saved by the real routes: stored = silent, dropped on the way = named. No browser.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import admin from "../src/admin/router";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import { valuesNotStored } from "../src/admin/leadgen/inspector/not-stored";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { loadFixture, type FixtureIds } from "./helpers/dyn-look-p05-fixture-load";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const ALL = process.env.LOOKS_ALL_STEPS === "1"; // every option of every setting: 2,300 saves, five minutes
const data = JSON.parse(inspectorBootstrapJson()) as Obj;
const CONTROLS = Object.values(data.entries).flatMap((e: any) => e.controls) as Obj[];
const names = (sent: Obj, opened: Obj, answer: Obj, entry = "part-text") => valuesNotStored(sent, opened, answer, (_node, path, value, n) =>
  ({ id: CONTROLS.find(c => c.id.startsWith(entry + "/") && [data.bindings[c.id]?.path, ...(data.bindings[c.id]?.valueMap ?? []).map((o: Obj) => o.path)].includes(path))?.id, label: `${n || ""}${path}=${value}` }));

describe.skipIf(!hasSqlite)("a value that was sent and is not stored", () => {
  let db: SqliteDb, ids: FixtureIds;
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }, bindings as never,
      { waitUntil() {}, passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    return { status: res.status, text: await res.text() };
  };
  let bindings: Obj;
  beforeAll(async () => {
    db = createDb();
    const { kv, store } = makeKvStub();
    kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
    bindings = { ...env(db), CACHE: kv };
    ids = await loadFixture(call, JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")), id => markOlderEngine(db, id));
  }, 180_000);
  afterAll(() => db?.close());

  const content = (text: string): Obj => { const c = JSON.parse(text).content_json; return typeof c === "string" ? JSON.parse(c) : c; };
  const read = async (entry: string) => content((await call("GET", "/sections/" + ids.sections[entry])).text);
  const save = (entry: string, sent: Obj) => call("PATCH", "/sections/" + ids.sections[entry], { content_json: JSON.stringify(sent) }, { "X-Lg-Look-Read-Back": "1" });
  /** The section as the panel collects it after these settings were given, one after the other. */
  const give = (from: Obj, ...given: [string, unknown][]) => {
    const sent = structuredClone(from), i = sent.components.length > 1 ? 1 : 0, state = load(sent.components[i], { live: false });
    for (const [id] of given) touch(state, id);
    const values = new Map(given);
    sent.components[i] = collect(state, Object.fromEntries(given.map(([id]) => [id, data.bindings[id]])) as never, id => values.get(id), () => { throw new Error("no widget here"); }).record;
    return sent;
  };
  const kindOf = (c: Obj, b: Obj) => b.presence ? "switch by presence" : b.colour ? "colour" : b.number ? "number" : c.options?.length ? "choice" : "words or switch";

  it("every setting of every part: stored = silent, dropped on the way = named", async () => {
    const wrong: string[] = [], changed: string[] = [], seen: Obj = {};
    for (const entry of Object.keys(ids.sections)) {
      const first = await read(entry);
      for (const c of data.entries[entry]?.controls ?? []) {
        const b = data.bindings[c.id];
        if (b?.kind !== "scalar" || (b.owner && b.owner !== "part") || b.path.includes("$row")) continue;
        const options: unknown[] = (c.options ?? []).map((o: any) => o.label ?? o);
        const values = b.colour ? ["own_1D4ED8", "#EA580C", ...options.slice(0, 2)] : options.length ? (ALL ? options : [options[0], options.at(-1)]) : b.number ? [7, 45, 80] : [true, false, " Some Words "];
        for (const value of values) {
          const sent = give(first, [c.id, value]);
          if (JSON.stringify(sent) === JSON.stringify(first)) continue;
          const reply = await save(entry, sent);
          if (reply.status !== 200) continue; // refused is said by the save itself
          const kind = kindOf(c, b);
          seen[kind] = (seen[kind] ?? 0) + 1;
          const said = names(sent, first, content(reply.text), entry);
          const kept = b.path.split(".").reduce((o: any, key: string) => o?.[key], content(reply.text).components[first.components.length > 1 ? 1 : 0]);
          if (typeof value === "number" && String(kept) !== String(value)) { // a number the setting can't have: answered with 200, and the old one stays
            changed.push(`${c.id} ${value} -> ${kept}`);
            if (!said.length) wrong.push(`changed, but silent: ${c.id} ${value} -> ${kept}`);
          } else if (said.length) wrong.push(`stored, but named: ${c.id} ${JSON.stringify(value)}: ${said.join(", ")}`);
          if (!names(sent, first, first, entry).length) wrong.push(`dropped, but silent: ${c.id} ${JSON.stringify(value)}`);
          expect((await save(entry, first)).status).toBe(200);
        }
      }
    }
    console.log("saves by kind of setting", JSON.stringify(seen));
    console.log("changed by the save, and named", JSON.stringify(changed));
    expect(Object.keys(seen).sort()).toEqual(["choice", "colour", "number", "switch by presence", "words or switch"]);
    expect(wrong).toEqual([]);
  }, 600_000);

  it("a value the person's own later choice took away is no value sent", async () => {
    const first = await read("part-text");
    const boxed = give(first, ["part-text/style/background", "Soft box in a theme colour"], ["part-text/style/box-colour", "own_1D4ED8"]);
    const opened = content((await save("part-text", boxed)).text);
    expect(names(boxed, first, opened)).toEqual([]);
    for (const [from, sent] of [
      [opened, give(opened, ["part-text/style/background", "None"])], // stored with a box, then None
      [opened, give(opened, ["part-text/style/box-colour", "own_EA580C"], ["part-text/style/background", "None"])], // both in one save
    ] as const) {
      const reply = await save("part-text", sent);
      expect(reply.status, reply.text.slice(0, 300)).toBe(200);
      expect(names(sent, from, content(reply.text))).toEqual([]);
      expect((await save("part-text", opened)).status).toBe(200);
    }
  }, 60_000);

  it("two parts put side by side, and which of two parts of one kind lost its value", () => {
    const two = (a: Obj, b: Obj) => ({ components: [{ type: "TextBlock", question_id: "a", ...a }, { type: "TextBlock", question_id: "b", ...b }] });
    expect(names(two({ layout: { row: "row_x" } }, { layout: { row: "row_x" } }), two({}, {}), two({ layout: { row: "row_0" } }, { layout: { row: "row_0" } }))).toEqual([]);
    expect(names(two({ layout: { row: "row_x" } }, { layout: { row: "row_x" } }), two({}, {}), two({}, {}))).toEqual(["1layout.row=row_x", "2layout.row=row_x"]);
    expect(names(two({}, { props: { text: "New" } }), two({}, { props: { text: "Old" } }), two({}, { props: { text: "Old" } }))).toEqual(["2props.text=New"]);
    expect(names(two({}, {}), two({}, { props: { text: "Old" } }), two({}, { props: { text: "Old" } }))).toEqual(["2props.text=undefined"]); // a reset that did not take
  });
});
