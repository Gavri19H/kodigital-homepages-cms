// S1-29 · Look for the whole funnel. P05 chooses the paths to carry. saveLooks
// must commit that exact change to part_looks together with the funnel edit.
import { isDeepStrictEqual } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";
import { saveLooks, type LookChange } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";

type PartLooks = Record<string, Record<string, unknown>>;
const quoteId = 61; // Synthetic quote from seed().
const sectionUrl = `/api/admin/leadgen/sections/${SEC.b}`;
const themeUrl = `/api/admin/leadgen/funnels/${FUNNEL}/theme`;
const oldUrl = `/api/admin/leadgen/dyn/r6-m02/part-looks?quote=${quoteId}`;
const carried = { "props.dyn.title_appearance.size_px": 28, "props.dyn.text_look.weight": "bold" };
const before = { "part-headline": carried };
const funnel: LookChange = {
  scope: "funnel", targetId: FUNNEL, role: "headline", changes: { "text.size": 28, "text.weight": 700 },
};
const resetPart: LookChange = {
  scope: "part", targetId: SEC.b, part: { partType: "QuestionHeadline", partIndex: 0 },
  role: "headline", changes: { "text.size": null },
};

let db: SqliteDb;
beforeEach(async () => {
  db = seed();
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ looks: { headline: { "text.size": 21 } } }), FUNNEL);
  const opened = await saveLooks([{ ...resetPart, changes: { "text.size": 28 } }],
    { scope: "part", admin: ADMIN, fetch: routerFetch(db) });
  expect(opened).toMatchObject({ ok: true, written: [{ url: sectionUrl, status: 200 }] });
});
afterEach(() => { db.close(); });

function store(looks: PartLooks) {
  db.prepare(`INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
    VALUES (?, 'part_looks', ?, 'fixture')`).run(quoteId, JSON.stringify(looks));
}

function oldLooks(): PartLooks {
  const row = db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'part_looks'")
    .get(quoteId) as { json: string };
  return JSON.parse(row.json);
}

// Stand-in only for P05's whole-store PUT (dyn-look-p05-clear-old.test.ts, W20).
// Compare the complete snapshot, including entries unrelated to this press.
function p05PutStandIn(body: { before: PartLooks; after: PartLooks }) {
  if (!isDeepStrictEqual(oldLooks(), body.before)) return Response.json({}, { status: 412 });
  store(body.after);
  return Response.json({ funnels: [{ looks: body.after }] });
}

const state = () => storedState(db, { versions: false });

async function batch(changes: LookChange[], prior: PartLooks = before, after: PartLooks = {}, dryRun = false) {
  const send = routerFetch(db);
  let lastRequest: { method: string; url: string } | undefined;
  const writes: { method: string; url: string; status: number }[] = [];
  const puts: { body: unknown; atPut: ReturnType<typeof state> }[] = [];
  const result = await saveLooks(changes, {
    scope: "funnel", admin: ADMIN, dryRun, clearOld: structuredClone({ quoteId, before: prior, after }),
    async fetch(url, init) {
      const method = init.method ?? "GET";
      lastRequest = { method, url: url.slice(ADMIN.length) };
      if (method === "GET") return send(url, init);
      const write = { ...lastRequest, status: 0 };
      writes.push(write);
      let response: Response;
      if (method === "PUT" && url === ADMIN + oldUrl) {
        const body = JSON.parse(String(init.body));
        puts.push({ body, atPut: state() });
        response = p05PutStandIn(body);
      } else {
        response = await send(url, init);
      }
      write.status = response.status;
      return response;
    },
  });
  return { result, lastRequest, writes, puts };
}

it("removes both carried paths in the batch that stores the funnel headline", async () => {
  store(before);
  const { result, puts } = await batch([funnel]);
  expect(puts.map(p => p.body)).toEqual([{ before, after: {} }]);
  expect(oldLooks()).toEqual({});
  expect(JSON.parse(String(state().funnels[0]!.theme_json)).looks.headline).toEqual(funnel.changes);
  expect(result).toMatchObject({ ok: true, refused: [], written: [
    { url: themeUrl, status: 200 }, { url: oldUrl, status: 200 },
  ] });
});

it("makes the part_looks PUT the last request after the section and funnel writes", async () => {
  store(before);
  const { result, lastRequest, writes } = await batch([resetPart, funnel]);
  expect(result.ok).toBe(true);
  expect(lastRequest).toEqual({ method: "PUT", url: oldUrl });
  expect(writes).toEqual([
    { method: "PATCH", url: sectionUrl, status: 200 },
    { method: "PUT", url: themeUrl, status: 200 },
    { method: "PUT", url: oldUrl, status: 200 },
  ]);
});

it("reports a stale before as 412, restores both earlier writes and preserves the newer quote", async () => {
  const newer = { ...before, "part-rating": { "props.show": "stars" } };
  store(newer);
  const initial = state();
  const { result, writes, puts } = await batch([resetPart, funnel]);
  expect(writes.slice(0, 3)).toEqual([
    { method: "PATCH", url: sectionUrl, status: 200 },
    { method: "PUT", url: themeUrl, status: 200 },
    { method: "PUT", url: oldUrl, status: 412 },
  ]);
  expect(puts).toHaveLength(1);
  expect(puts[0]!.atPut.sections).not.toEqual(initial.sections);
  expect(puts[0]!.atPut.funnels).not.toEqual(initial.funnels);
  expect(result).toMatchObject({ ok: false, written: [], conflict: { url: oldUrl, status: 412, restored: 2 } });
  expect(state()).toEqual(initial);
  expect(oldLooks()).toEqual(newer);
});

it("keeps unmapped alignment, pull-up behaviour and the other part in after", async () => {
  const kept = { "layout.align": "center", "props.dyn.pull_up.step": "sm" };
  const rating = { "props.show": "stars" };
  const mixed = { "part-headline": { ...carried, ...kept }, "part-rating": rating };
  const after = { "part-headline": kept, "part-rating": rating };
  store(mixed);
  const { result, puts } = await batch([funnel], mixed, after);
  expect(result.ok).toBe(true);
  expect(puts.map(p => p.body)).toEqual([{ before: mixed, after }]);
  expect(oldLooks()).toEqual(after);
});

it("lists the part_looks PUT last in dryRun without sending any writes", async () => {
  store(before);
  const initial = state();
  const { result, writes } = await batch([resetPart, funnel], before, {}, true);
  expect(result).toMatchObject({ ok: true, refused: [], written: [], requests: [
    { method: "PATCH", url: sectionUrl },
    { method: "PUT", url: themeUrl },
    { method: "PUT", url: oldUrl },
  ] });
  expect(result.requests.at(-1)?.body).toEqual({ before, after: {} });
  expect(writes).toEqual([]);
  expect(state()).toEqual(initial);
  expect(oldLooks()).toEqual(before);
});
