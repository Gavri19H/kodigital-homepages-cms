// S1-29 · Whole funnel look (D-75, REQUESTS 1803 and 1987). The caller chooses
// what to carry. saveLooks must commit the funnel edit and the old store together.
import { afterEach, beforeEach, expect, it } from "vitest";
import { lookIssues } from "../src/public/leadgen/dynamic/r6-m02/routes";
import { saveLooks, type LookChange } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";

type PartLooks = Record<string, Record<string, unknown>>;
const quoteId = 61; // Synthetic quote in seed().
const api = "/api/admin/leadgen";
const themeUrl = `${api}/funnels/${FUNNEL}/theme`;
const sectionUrl = `${api}/sections/${SEC.b}`;
const oldUrl = `${api}/dyn/r6-m02/part-looks?quote=${quoteId}`;
const size = "props.dyn.title_appearance.size_px";
const weight = "props.dyn.text_look.weight";
const carried = { [size]: 28, [weight]: "bold" };
const kept = { "layout.align": "center", "props.dyn.pull_up.step": "sm" };
const rating = { "props.show": "stars" };
const before = { "part-headline": { ...carried, ...kept }, "part-rating": rating };
const after = { "part-headline": kept, "part-rating": rating };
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
  expect(opened).toMatchObject({ ok: true, refused: [], written: [{ url: sectionUrl, status: 200 }] });
});
afterEach(() => { db.close(); });

function store(looks: PartLooks) {
  db.prepare(`INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
    VALUES (?, 'part_looks', ?, 'original')`).run(quoteId, JSON.stringify(looks));
}

function oldLooks(): PartLooks {
  const row = db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'part_looks'")
    .get(quoteId) as { json: string } | undefined;
  return JSON.parse(row?.json ?? "{}");
}

function theme() {
  const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string };
  return JSON.parse(row.theme_json);
}

function batch(before: PartLooks, after: PartLooks, dryRun = false) {
  const send = routerFetch(db);
  const writes: { method: string; url: string; body: unknown; status: number }[] = [];
  const options = {
    scope: "funnel" as const, admin: ADMIN, dryRun, clearOld: { quoteId, before, after },
    async fetch(url: string, init: RequestInit) {
      const response = await send(url, init);
      const method = init.method ?? "GET";
      if (method !== "GET") {
        writes.push({ method, url: url.slice(ADMIN.length), body: JSON.parse(String(init.body)), status: response.status });
      }
      return response;
    },
  };
  return { writes, save: (changes = [funnel]) => saveLooks(changes, options) };
}

it("carries headline size and weight into the funnel and keeps unmapped, behaviour and other part values", async () => {
  store(before);
  const result = await batch(before, after).save();
  expect(result).toMatchObject({ ok: true, refused: [] });
  expect(theme().looks.headline).toEqual(funnel.changes);
  expect(oldLooks()).toEqual(after);
  expect(result.written).toEqual([{ url: themeUrl, status: 200 }, { url: oldUrl, status: 200 }]);
});

it("sends the whole before and after in the last PUT, after the part and funnel writes", async () => {
  store(before);
  const { writes, save } = batch(before, after);
  const result = await save([resetPart, funnel]);
  expect(result.ok).toBe(true);
  expect(writes).toMatchObject([
    { method: "PATCH", url: sectionUrl, status: 200 },
    { method: "PUT", url: themeUrl, status: 200 },
    { method: "PUT", url: oldUrl, status: 200 },
  ]);
  expect(writes.at(-1)!.body).toEqual({ before, after });
  expect(result.requests.at(-1)).toMatchObject({ method: "PUT", url: oldUrl, body: { before, after } });
});

it("returns 412 on a stale before, preserving the newer quote and restoring both earlier edits", async () => {
  const newer = { ...before, "part-headline": { ...before["part-headline"], [size]: 33 } };
  store(newer);
  const initial = storedState(db, { versions: false });
  const { writes, save } = batch(before, after);
  const result = await save([resetPart, funnel]);
  expect(writes.slice(0, 3)).toMatchObject([
    { url: sectionUrl, status: 200 }, { url: themeUrl, status: 200 }, { url: oldUrl, status: 412 },
  ]);
  expect(result).toMatchObject({ ok: false, written: [], conflict: { url: oldUrl, status: 412, restored: 2 } });
  expect(oldLooks()).toEqual(newer);
  expect(storedState(db, { versions: false })).toEqual(initial);
});

it("allows a pure removal even when the remaining old path fails today's press check", async () => {
  const legacy = { "props.retired_setting": "old" };
  const prior = { "part-headline": { ...carried, ...legacy } };
  const remaining = { "part-headline": legacy };
  store(prior);
  expect(await lookIssues("part-headline", legacy)).toContainEqual(
    expect.objectContaining({ path: "part-headline.props.retired_setting" }));
  const result = await batch(prior, remaining).save();
  expect(result).toMatchObject({ ok: true, refused: [] });
  expect(oldLooks()).toEqual(remaining);
});

it("accepts an added value allowed by today's press", async () => {
  store(before);
  const added = { ...rating, "props.colour": "accent" };
  expect(await lookIssues("part-rating", added)).toEqual([]);
  const next = { ...before, "part-rating": added };
  const result = await batch(before, next).save();
  expect(result).toMatchObject({ ok: true, refused: [] });
  expect(oldLooks()).toEqual(next);
});

it("accepts a changed value allowed by today's press", async () => {
  const prior = { "part-rating": { ...rating, "props.colour": "accent" } };
  store(prior);
  const changed = { ...rating, "props.colour": "success" };
  expect(await lookIssues("part-rating", changed)).toEqual([]);
  const next = { "part-rating": changed };
  const result = await batch(prior, next).save();
  expect(result).toMatchObject({ ok: true, refused: [] });
  expect(oldLooks()).toEqual(next);
});

it("names the refused value and leaves neither the removal nor the funnel edit saved", async () => {
  const bad = { "props.show": "invalid" };
  expect(await lookIssues("part-rating", bad)).toContainEqual(expect.objectContaining({ path: "part-rating.props.show" }));
  const initial = theme();
  // Exercise rejection on both insertion and replacement of the same field.
  for (const prior of [{ "part-headline": before["part-headline"] }, before]) {
    store(prior);
    const result = await batch(prior, { ...after, "part-rating": bad }).save();
    expect(result).toMatchObject({ ok: false, written: [] });
    expect(result.refused).toContainEqual(expect.objectContaining({ key: expect.stringMatching(/(^|\.)props\.show$/) }));
    expect(oldLooks()).toEqual(prior);
    expect(theme()).toEqual(initial);
  }
});

it("plans the same last PUT in dryRun without sending any write", async () => {
  store(before);
  const initial = theme();
  const { writes, save } = batch(before, after, true);
  const result = await save();
  expect(writes).toEqual([]);
  expect(theme()).toEqual(initial);
  expect(oldLooks()).toEqual(before);
  expect(result).toMatchObject({ ok: true, refused: [], written: [], requests: [
    { method: "PUT", url: themeUrl },
    { method: "PUT", url: oldUrl, body: { before, after } },
  ] });
});
