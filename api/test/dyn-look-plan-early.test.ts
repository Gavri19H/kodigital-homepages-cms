import { expect, vi } from "vitest";
import admin from "../src/admin/router";
import * as sections from "../src/admin/leadgen/sections-handlers";
import { run, db, e, api, button, edit, phone, request, sendJson, pages, sectionPath, save,
  largeQuote, theme, wrongMembership } from "./helpers/plan-reads-stage";

const press = request(button, phone);
const reset = request(button, { "box.fill.colour": null });
const plain = request();
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

// Hold actual D1 and KV reads until all their peers can start. Drain even after a refusal.
async function measure(body: object | string, cap = Infinity, copies = 1) {
  const pending: { key: string; release: () => void }[] = [];
  const rounds: string[][] = [];
  const write = vi.fn(() => { throw Error("plan tried to write"); });
  const hold = (key: string) => new Promise<void>(release => pending.push({ key, release }));
  const DB = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const read = (method: "first" | "all") => async () => {
        await hold(JSON.stringify([method, sql, args]));
        const stmt = e.DB.prepare(sql).bind(...args);
        return method === "first" ? stmt.first() : stmt.all();
      };
      return { bind(...values: unknown[]) { args = values; return this; }, first: read("first"), all: read("all"), run: write };
    },
    batch: write, exec: write,
  } as unknown as D1Database;
  const CACHE = {
    async get(key: string) { await hold("KV " + key); return e.CACHE.get(key); },
    put: write, delete: write,
  } as unknown as KVNamespace;
  const bindings = { ...e, DB, CACHE };
  const init = typeof body === "string" ? { ...sendJson("POST", {}), body } : sendJson("POST", body);
  let done = false;
  const replies = Promise.all(Array.from({ length: copies }, async () => {
    const response = await admin.request(api + "/looks/plan", init, bindings);
    return { status: response.status, body: await response.text() };
  })).finally(() => { done = true; });
  for (;;) {
    await tick();
    if (done && !pending.length) break;
    if (!pending.length) continue;
    const batch = pending.splice(0, cap);
    rounds.push(batch.map(item => item.key));
    for (const item of batch) item.release();
  }
  expect(write).not.toHaveBeenCalled();
  const [reply, ...others] = await replies;
  for (const other of others) expect(other).toEqual(reply);
  return { reply: reply!, rounds, reads: rounds.flat() };
}

for (const slotted of [true, false]) for (const cap of [Infinity, 6]) {
  run(`43 sections, shared page slot=${slotted}, cap=${cap}: press, Reset and plain read write nothing`, async () => {
    largeQuote(slotted);
    const engine = vi.spyOn(sections, "sectionOnNewerEngine");
    const extra = slotted ? 0 : 1;
    for (const body of [press, reset, plain]) {
      engine.mockClear();
      const { reply, rounds, reads } = await measure(body, cap);
      expect(reply.status).toBe(200);
      const open = body === plain;
      expect(rounds.length).toBeLessThanOrEqual((open ? 13 : 11) + extra);
      const kv = reads.filter(key => key.startsWith("KV ")).length;
      expect(reads.length - kv).toBeLessThanOrEqual((open ? 17 : 22) + extra);
      expect(kv).toBeLessThanOrEqual(open ? 4 : 6);
      // The named funnel and placement must already be in flight together after finding the section.
      expect(rounds[1]).toHaveLength(2);
      expect(engine).toHaveBeenCalledTimes(open ? 0 : 2);
      const plan: { requests?: unknown[] } = JSON.parse(reply.body);
      if (!open) expect(plan.requests).toHaveLength(1);
    }
  });
}

for (const sync of [false, true]) run(`a failed early lookup is harmless (synchronous throw=${sync})`, async () => {
  const expected = await measure(press);
  expect(expected.reply.status).toBe(200);
  const failure = Error("planted early failure");
  const lookup = vi.spyOn(sections, "sectionOnNewerEngine").mockImplementationOnce(() => {
    if (sync) throw failure;
    return Promise.reject(failure);
  });
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  try {
    const actual = await measure(press);
    await tick();
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(actual.reply).toEqual(expected.reply);
    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off("unhandledRejection", unhandled);
  }
});

run("input refusals do no reads and missing sections or parts stop after the section", async () => {
  for (const body of ["{", { ...press, scope: "bad" }, { ...press, targetId: " " }, { ...press, part: null },
    { ...press, part: { ...press.part, partIndex: -1 } }, { ...press, funnelId: " " }, { ...press, draft: {} },
    { ...press, role: "bad" }, { ...press, customStyling: "" }, { ...press, scope: "funnel", draft: undefined, customStyling: "" },
    { scope: "theme", targetId: "sample", customStyling: 0 }, { ...press, role: undefined },
    { ...press, changes: {} }, { ...press, changes: [] }]) {
    const { reply, reads } = await measure(body);
    expect(reply.status).toBe(400);
    expect(reads).toHaveLength(0);
  }
  for (const [body, status] of [
    [{ ...press, targetId: "999" }, 404],
    [{ ...press, part: { partType: "missing", partIndex: 0 } }, 404],
    [{ ...press, part: { ...press.part, questionId: "moved" } }, 409],
  ] as const) {
    const { reply, reads } = await measure(body);
    expect(reply.status).toBe(status);
    expect(reads).toHaveLength(1);
  }
});

run("later refusals keep their status and bound all reads, including discarded work", async () => {
  async function check(body: object, status: number, limit: number) {
    const result = await measure(body);
    expect(result.reply.status).toBe(status);
    expect(result.reads.length).toBeLessThanOrEqual(limit);
  }
  await check({ ...press, funnelId: "999" }, 404, 4);
  await check(wrongMembership(), 400, 19);
  theme({});
  db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=64").run(JSON.stringify({ components: [button] }));
  await check(press, 409, 17);
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id=61").run();
  const unnamed = { ...press, funnelId: undefined };
  await check(unnamed, 409, 3);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections(quote_id,section_id,position) VALUES(61,61,8)").run();
  await check(unnamed, 400, 3);
});

run("two simultaneous plans each issue their own reads", async () => {
  const one = await measure(press);
  const two = await measure(press, Infinity, 2);
  expect(one.reply.status).toBe(200);
  expect(two.reply).toEqual(one.reply);
  expect(two.reads.sort()).toEqual([...one.reads, ...one.reads].sort());
});

run("a plan immediately after Save on the same bindings sees the new revision and value", async () => {
  pages();
  const plan = () => admin.request(api + "/looks/plan", sendJson("POST", { ...request(button, edit), draft: undefined }), e);
  const first = await plan();
  expect(first.status).toBe(200);
  const saved = await admin.request(sectionPath, save, e);
  expect(saved.status).toBe(200);
  const next = await plan();
  expect(next.status).toBe(200);
  const body = await next.text();
  expect(body).not.toBe(await first.text());
  expect(body).toContain("113344");
  expect(body).toContain(saved.headers.get("ETag")!.replaceAll('"', ""));
});
