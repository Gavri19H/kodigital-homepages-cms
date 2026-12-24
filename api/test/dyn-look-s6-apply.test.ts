// S6-a6b — apply-proposal saves an approved proposal through S2's one save plan (planLookSave + lookSaveRequests), on
// the real admin save handlers (in-memory SQLite). "No hand typing of measured values" (CONTRACT §5).
// All fixtures are synthetic (helpers/dyn-look-s6-apply.ts): a made-up funnel, 3 sections, made-up values.
//
// Planted violation (must turn this file red):
//   1. One value dropped on the way to the save (e.g. lookSaveBuilder leaves out the last key of a change)
//      -> test 1 red (GET no longer returns the proposal's value).
//   2. The funnel read leaves out ?looks=1 / body.looks (the snapshot then has no funnel looks) -> test 5 red.
import { afterEach, describe, expect, it } from "vitest";
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import { locatePart, planProposal } from "../src/admin/leadgen/looks-copy/save-plan";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";
import { ADMIN, FUNNEL, SEC, proposal, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";

type Line = Record<string, unknown>;
const dbs: SqliteDb[] = [];
afterEach(() => { while (dbs.length) dbs.pop()!.close(); });
function fresh(): SqliteDb { const db = seed(); dbs.push(db); return db; }

async function run(db: SqliteDb, o: { dryRun?: boolean; fetch?: typeof fetch } = {}) {
  const log: Line[] = [];
  const res = await applyProposal(proposal(), {
    funnelId: FUNNEL, admin: ADMIN, dryRun: o.dryRun ?? false, build: lookSaveBuilder,
    fetch: o.fetch ?? routerFetch(db), log: (line) => log.push(JSON.parse(JSON.stringify(line)) as Line),
  });
  return { res, log };
}
const writes = (log: Line[]) => log.filter((l) => l.method !== "GET" && !l.read && !l.dry && l.method !== undefined);
const req = (l: Line) => ({ method: l.method, path: l.path, body: l.body });
const get = async (db: SqliteDb, path: string) => (await (await routerFetch(db)(ADMIN + path)).json()) as Record<string, unknown>;

describe("S6-a6b apply-proposal: one save plan, real save handlers", () => {
  it("1. a proposal -> exactly the planned requests, in order, and GET returns the values", async () => {
    const db = fresh();
    const dry = await run(db, { dryRun: true });
    const { res, log } = await run(db);
    expect(res.ok).toBe(true);
    // the part change the part does not draw is skipped with S2's message, not a crash
    expect(res.skipped.map((s) => [s.change.targetId, s.change.role, s.reason])).toEqual([
      [SEC.c, "body_text", expect.stringMatching(/does not draw the body text/)],
    ]);
    const sent = writes(log);
    expect(sent.map((l) => l.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(res.sent).toBe(6);
    // exactly what the dry run planned, in plan order (sections by id, then the funnel theme by role)
    expect(sent.map(req)).toEqual(dry.log.filter((l) => l.dry).map(req));
    const sec = (s: string) => `/api/admin/leadgen/sections/${s}`, theme = `/api/admin/leadgen/funnels/${FUNNEL}/theme`;
    expect(sent.map((l) => l.path)).toEqual([sec(SEC.a), sec(SEC.a), sec(SEC.b), sec(SEC.c), theme, theme]);
    // the reads are in the jsonl, marked read (S1's replay skips them)
    expect(log.filter((l) => l.method === "GET").every((l) => l.read === true)).toBe(true);

    // GET returns every value of the proposal at its place
    const p = proposal();
    for (const x of p.parts.filter((x) => x.role !== "body_text")) {
      const at = locatePart(await get(db, sec(x.section)), x.partType, x.partIndex);
      expect((at?.node.look as Record<string, Record<string, unknown>>)[x.role]![x.key], `${x.section} ${x.partIndex} ${x.key}`).toEqual(x.value);
    }
    // S2-R7: the admin reads hide the funnel's own looks (editor view), so the stored row is read here (CR-S6-6 part 2).
    const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string };
    expect(JSON.parse(row.theme_json).looks).toEqual(p.theme);
    // the old field mapped to the saved key is cleared by the same save
    const a0 = locatePart(await get(db, sec(SEC.a)), "QuestionHeadline", 0)!.node as { props: { dyn?: { title_appearance?: Record<string, unknown> } } };
    expect(a0.props.dyn?.title_appearance?.["size_px"]).toBeUndefined();
  });

  it("2. a 412 on one section stops the run with nothing half-written and a retry list", async () => {
    const db = fresh();
    const base = routerFetch(db);
    let changedB = false;
    let concurrent: unknown;
    const racing = (async (url: string, init?: RequestInit) => {
      if (!changedB && init?.method !== undefined && init.method !== "GET") {
        changedB = true; // someone else saves section b after our reads, before our writes
        const content = { components: [{ id: "sb1", question_id: "sb1", type: "QuestionHeadline", props: { text: "Edited elsewhere" } }] };
        const r = await base(`${ADMIN}/api/admin/leadgen/sections/${SEC.b}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content_json: content }),
        });
        expect(r.status).toBe(200);
        concurrent = storedState(db, { versions: false }).sections[1];
      }
      return base(url, init);
    }) as typeof fetch;
    const before = storedState(db, { versions: false });
    const { res, log } = await run(db, { fetch: racing });

    expect(res.ok).toBe(false);
    const refused = writes(log).filter((l) => !l.undo && l.status === 412);
    expect(refused.map((l) => l.path)).toEqual([`/api/admin/leadgen/sections/${SEC.b}`]);
    // the funnel and section c were never written; section a was written, then restored from its snapshot
    expect(writes(log).filter((l) => !l.undo).map((l) => l.status)).toEqual([200, 200, 412]);
    expect(writes(log).filter((l) => l.undo).map((l) => [l.path, l.status])).toEqual([[`/api/admin/leadgen/sections/${SEC.a}`, 200]]);
    expect(log.some((l) => l.undo_failed)).toBe(false);
    const after = storedState(db, { versions: false });
    expect(after.funnels).toEqual(before.funnels);
    // old size field back too: the save stores it in the headline's look (§6 rule 2 write-through; same value, same drawing)
    const restored = JSON.parse(String(before.sections[0]!.content_json));
    restored.components[0].props.dyn = {};
    restored.components[0].look = { headline: { "text.size": 30 } };
    expect({ ...after.sections[0], content_json: JSON.parse(String(after.sections[0]!.content_json)) }).toEqual({ ...before.sections[0], content_json: restored });
    expect(after.sections[2]).toEqual(before.sections[2]);
    expect(after.sections[1]).toEqual(concurrent); // only the other person's save
    // retry list: every change of the run, in plan order
    expect(res.retry).toEqual(planProposal(proposal(), { funnelId: FUNNEL }).filter((ch) => ch.role !== "body_text" || ch.scope !== "part"));
    expect(res.retry.length).toBe(6);
  });

  it("3. --dry-run sends 0 write requests", async () => {
    const db = fresh();
    const base = routerFetch(db);
    const methods: string[] = [];
    const counting = ((url: string, init?: RequestInit) => { methods.push(init?.method ?? "GET"); return base(url, init); }) as typeof fetch;
    const before = storedState(db);
    const { res, log } = await run(db, { dryRun: true, fetch: counting });
    expect(res.ok).toBe(true);
    expect(res.sent).toBe(0);
    expect(methods.filter((m) => m !== "GET")).toEqual([]);
    expect(log.filter((l) => l.dry).length).toBe(6);
    expect(storedState(db)).toEqual(before);
  });

  it("4. the jsonl replays to the same stored state on a fresh copy", async () => {
    const db = fresh();
    const { res, log } = await run(db);
    expect(res.ok).toBe(true);
    const jsonl = log.map((l) => JSON.stringify(l)).join("\n");

    const copy = fresh();
    const send = routerFetch(copy);
    let replayed = 0;
    for (const line of jsonl.split("\n").map((s) => JSON.parse(s) as Line)) {
      if (line.read || line.dry || typeof line.method !== "string" || line.method === "GET") continue;
      if (typeof line.status !== "number" || line.status < 200 || line.status >= 300) continue;
      const r = await send(ADMIN + String(line.path), {
        method: line.method,
        headers: { "Content-Type": "application/json", ...(typeof line.if_match === "string" && { "If-Match": line.if_match }) },
        body: JSON.stringify(line.body),
      });
      expect(r.status, String(line.path)).toBe(line.status);
      replayed++;
    }
    expect(replayed).toBe(6);
    expect(storedState(copy)).toEqual(storedState(db));
    expect(storedState(copy)).not.toEqual(storedState(fresh()));
  });
  it("5. a refused funnel save puts the funnel's own looks back (read with ?looks=1, top-level looks)", async () => {
    const db = fresh();
    const own = { headline: { "text.size": 20 }, answer_card: { "box.corners.all": 8 } };
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = 61").run(JSON.stringify({ looks: own }));
    const base = routerFetch(db);
    let themePuts = 0;
    const m3b = (async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      if (u.pathname.endsWith("/theme") && (init?.method ?? "GET") === "GET") {
        // S2 M3b: the plain read never shows looks; ?looks=1 adds them at the top level ({} when none)
        const reply = await base(ADMIN + u.pathname, init);
        const body = (await reply.json()) as { theme?: Record<string, unknown> | null };
        const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = 61").get() as { theme_json: string | null };
        const theme = body.theme ? { ...body.theme } : body.theme; if (theme) delete theme["looks"];
        const looks = u.searchParams.get("looks") === "1" ? { looks: (row.theme_json ? JSON.parse(row.theme_json).looks : undefined) ?? {} } : {};
        return new Response(JSON.stringify({ ...body, theme, ...looks }), { status: 200, headers: reply.headers });
      }
      if (u.pathname.endsWith("/theme") && init?.method === "PUT" && ++themePuts === 2) return new Response("{}", { status: 500 });
      return base(url, init);
    }) as typeof fetch;
    const { res, log } = await run(db, { fetch: m3b });
    expect(res.ok).toBe(false);
    expect(log.filter((l) => l.read && String(l.path).includes("/theme")).every((l) => String(l.path).endsWith("?looks=1"))).toBe(true);
    expect(log.some((l) => l.undo_failed)).toBe(false);
    const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = 61").get() as { theme_json: string };
    expect(JSON.parse(row.theme_json).looks).toEqual(own);
  });
});
