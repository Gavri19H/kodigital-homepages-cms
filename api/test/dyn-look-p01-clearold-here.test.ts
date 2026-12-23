// S1-29 · Look for the whole funnel. P05 chooses the paths to carry. saveLooks
// must commit that exact change to part_looks together with the funnel edit.
import { isDeepStrictEqual } from "node:util";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { herePlan } from "../src/admin/leadgen/looks-copy/here";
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

function oldLooks(): PartLooks | undefined {
  const row = db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'part_looks'")
    .get(quoteId) as { json: string } | undefined;
  return row && JSON.parse(row.json);
}

// Stand-in only for P05's whole-store PUT (dyn-look-p05-clear-old.test.ts, W20).
// Compare the complete snapshot, including entries unrelated to this press.
type LostReply = "500" | "network" | "before-store";
function p05PutStandIn(body: { before: PartLooks; after: PartLooks }, lostReply?: LostReply) {
  if (lostReply === "before-store") throw new TypeError("Connection lost before storing part_looks");
  const stored = oldLooks();
  if (!stored || !isDeepStrictEqual(stored, body.before)) return Response.json({}, { status: 412 });
  store(body.after);
  if (lostReply === "500") return Response.json({}, { status: 500 });
  if (lostReply === "network") throw new TypeError("Connection lost after storing part_looks");
  return Response.json({ funnels: [{ looks: body.after }] });
}

const state = () => storedState(db, { versions: false });

async function batch(changes: LookChange[], prior: PartLooks = before, after: PartLooks = {}, dryRun = false,
  lostReply?: LostReply, undoLoss?: LostReply) {
  const send = routerFetch(db);
  const onRefused = vi.fn();
  let lastRequest: { method: string; url: string } | undefined;
  const sent: { method: string; url: string }[] = [];
  const writes: { method: string; url: string; status: number }[] = [];
  const puts: { body: unknown; atPut: ReturnType<typeof state> }[] = [];
  const result = await saveLooks(changes, {
    scope: "funnel", admin: ADMIN, dryRun, onRefused, clearOld: structuredClone({ quoteId, before: prior, after }),
    async fetch(url, init) {
      const method = init.method ?? "GET";
      lastRequest = { method, url: url.slice(ADMIN.length) };
      sent.push(lastRequest);
      if (method === "GET") return send(url, init);
      const write = { ...lastRequest, status: 0 };
      writes.push(write);
      let response: Response;
      if (method === "PUT" && url === ADMIN + oldUrl) {
        const body = JSON.parse(String(init.body));
        puts.push({ body, atPut: state() });
        response = p05PutStandIn(body, puts.length === 1 ? lostReply : undoLoss);
      } else {
        response = await send(url, init);
      }
      write.status = response.status;
      return response;
    },
  });
  return { result, lastRequest, sent, writes, puts, onRefused };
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

it("6 · names every refused key and sends no request when all keys fail validation", async () => {
  store(before);
  const initial = state();
  const { result, sent } = await batch([{ ...funnel, changes: {
    "text.size": "invalid", "text.weight": "invalid",
  } }]);
  expect(result.refused).toHaveLength(2);
  expect(result.refused).toEqual(expect.arrayContaining(["text.size", "text.weight"].map(key =>
    expect.objectContaining({ key, role: "headline", reason: expect.stringMatching(/\S/) }))));
  expect.soft(sent).toEqual([]);
  expect.soft(result).toMatchObject({ ok: false, written: [] });
  expect.soft(state()).toEqual(initial);
  expect(oldLooks()).toEqual(before);
});

it("7 · refusing weight also cancels the allowed size and keeps both part values", async () => {
  store(before);
  const initial = state();
  const { result, writes } = await batch([{ ...funnel, changes: {
    "text.size": 28, "text.weight": "not-a-weight",
  } }]);
  expect(result.refused).toMatchObject([{ key: "text.weight", reason: expect.stringMatching(/\S/) }]);
  expect.soft(writes).toEqual([]);
  expect.soft(result).toMatchObject({ ok: false, written: [] });
  expect.soft(state()).toEqual(initial);
  expect(oldLooks()).toEqual(before);
});

it("8 · a key named by herePlan cancels even the section and funnel writes planned before it", async () => {
  store(before);
  const initial = state();
  // A valid size fails only when the planner sees that this headline cannot draw body text.
  const section = await (await routerFetch(db)(ADMIN + sectionUrl)).json();
  const edit = { ...resetPart, role: "body_text", changes: { "text.size": 16 } };
  expect(() => herePlan({ section, part: edit.part!, role: edit.role }, edit.changes))
    .toThrow(/text\.size: .*does not draw the body text/);
  const { result, writes } = await batch([resetPart, funnel, edit]);
  expect(result.refused).toMatchObject([{
    key: "text.size", role: edit.role, targetId: SEC.b, reason: expect.stringMatching(/does not draw the body text/),
  }]);
  expect.soft(writes).toEqual([]);
  expect.soft(result).toMatchObject({ ok: false, written: [] });
  expect.soft(state()).toEqual(initial);
  expect(oldLooks()).toEqual(before);
});

it("9 · with no funnel edits, sends only the lone removal and nothing once it is gone", async () => {
  // The funnel already has size 21. Keep the unrelated weight on the part.
  const prior = { "part-headline": { ...carried, "props.dyn.title_appearance.size_px": 21 } };
  const after = { "part-headline": { "props.dyn.text_look.weight": "bold" } };
  store(prior);
  const initial = state();
  const { result, sent, puts } = await batch([], prior, after);
  expect(sent).toEqual([{ method: "PUT", url: oldUrl }]);
  expect(puts.map(p => p.body)).toEqual([{ before: prior, after }]);
  expect(result).toMatchObject({ ok: true, refused: [], written: [{ url: oldUrl, status: 200 }] });
  expect(oldLooks()).toEqual(after);
  expect(state()).toEqual(initial);

  // R3 also applies when the removal was the only work in the press.
  const repeat = await batch([], oldLooks()!, after);
  expect(repeat.sent).toEqual([]);
  expect(oldLooks()).toEqual(after);
});

it.each([["10", "500"], ["11", "network"]] as const)(
  "%s · after storing then losing the reply (%s), swaps the PUT snapshots and restores both earlier writes",
  async (_, lostReply) => {
    const after = { "part-rating": { "props.show": "stars" } };
    const prior = { ...before, ...after };
    store(prior);
    const initial = state();
    const { result, puts, writes } = await batch([resetPart, funnel], prior, after, false, lostReply);
    expect(writes.slice(0, 3)).toEqual([
      { method: "PATCH", url: sectionUrl, status: 200 },
      { method: "PUT", url: themeUrl, status: 200 },
      { method: "PUT", url: oldUrl, status: lostReply === "500" ? 500 : 0 },
    ]);
    expect(puts[0]!.atPut.sections).not.toEqual(initial.sections);
    expect(puts[0]!.atPut.funnels).not.toEqual(initial.funnels);
    expect(result).toMatchObject({ ok: false, written: [] });
    expect(state()).toEqual(initial);
    expect.soft(puts.map(p => p.body)).toEqual([{ before: prior, after }, { before: after, after: prior }]);
    expect(oldLooks()).toEqual(prior);
  },
);

it("12 · equal snapshots in different key orders skip the PUT and let the funnel save proceed", async () => {
  const newer = { ...before, "part-rating": { "props.show": "stars" } };
  store(newer);
  const reordered = { "part-headline": { "props.dyn.text_look.weight": "bold", "props.dyn.title_appearance.size_px": 28 } };
  const { result, writes } = await batch([funnel], before, reordered);
  expect.soft(writes).toEqual([{ method: "PUT", url: themeUrl, status: 200 }]);
  expect.soft(result).toMatchObject({ ok: true, refused: [], written: [{ url: themeUrl, status: 200 }] });
  expect(oldLooks()).toEqual(newer);
  expect(JSON.parse(String(state().funnels[0]!.theme_json)).looks.headline).toEqual(funnel.changes);
});

it("13 · a missing part_looks row returns 412 and reports the funnel target through onRefused", async () => {
  const { result, puts, onRefused } = await batch([funnel]);
  expect(puts).toHaveLength(1);
  expect(result).toMatchObject({ ok: false, conflict: { url: oldUrl, status: 412 } });
  expect(oldLooks()).toBeUndefined();
  const target = { scope: "funnel", targetId: FUNNEL, reason: expect.stringMatching(/\S/) };
  expect.soft(result.refused).toHaveLength(3);
  expect.soft(result.refused).toEqual(expect.arrayContaining([
    expect.objectContaining({ ...target, key: "part_looks" }),
    expect.objectContaining({ ...target, key: "text.size", role: "headline" }),
    expect.objectContaining({ ...target, key: "text.weight", role: "headline" }),
  ]));
  expect(onRefused).toHaveBeenCalledTimes(3);
  for (const entry of result.refused) {
    expect(onRefused).toHaveBeenCalledWith(expect.any(Number), entry, "write");
  }
});

it.each([
  { scenario: "14 · lost reply and lost undo leave the removal both written and refused",
    loss: "network", undoLoss: "before-store", undoStatus: 0, retained: true },
  { scenario: "15 · loss before storage and a 412 on undo leave nothing written",
    loss: "before-store", undoLoss: undefined, undoStatus: 412, retained: false },
] as const)("$scenario", async ({ loss, undoLoss, undoStatus, retained }) => {
  const after = { "part-rating": { "props.show": "stars" } };
  const prior = { ...before, ...after };
  store(prior);
  const initial = state();
  const { result, puts, writes } = await batch([resetPart, funnel], prior, after, false, loss, undoLoss);
  expect(puts.map(p => p.body)).toEqual([{ before: prior, after }, { before: after, after: prior }]);
  expect(writes.filter(w => w.url === oldUrl).map(w => w.status)).toEqual([0, undoStatus]);
  expect(puts[0]!.atPut.sections).not.toEqual(initial.sections);
  expect(puts[0]!.atPut.funnels).not.toEqual(initial.funnels);
  expect(state()).toEqual(initial);
  expect(oldLooks()).toEqual(retained ? after : prior);
  expect(result.ok).toBe(false);
  expect(result.written.map(w => w.url)).toEqual(retained ? [oldUrl] : []);
  const target = { scope: "funnel", targetId: FUNNEL };
  expect(result.refused).toHaveLength(4);
  expect(result.refused).toEqual(expect.arrayContaining([
    expect.objectContaining({ ...target, key: "part_looks" }),
    expect.objectContaining({ ...target, role: "headline", key: "text.size" }),
    expect.objectContaining({ ...target, role: "headline", key: "text.weight" }),
    expect.objectContaining({ scope: "part", targetId: SEC.b, role: "headline", key: "text.size" }),
  ]));
});
