// T11 (walk-funnel build defect): the quote editor kept saying
// "Blocked (1 error): The shared first page needs at least one section." after
// the operator put a section on the Shared first page through the board.
//
// Root cause (driven on wrangler dev :8947 from this worktree): the editor
// paints its publish chip + "To publish, fix this" list from the STORED
// per-variant verdict (GET /quotes/:id/activation?preflight=stored&variant=..,
// ui-quotes.ts). Only a variant save writes that verdict; the board's
// shared-slot save (PUT /quotes/:id/shared-page { slots }) never did, so the
// stored copy kept the quote-level "shared first page" error while the real
// gate (GET /quotes/:id/activation) already said []. The fix recomputes the
// quote-level checks (computeReworkActivationProblems, the activation.* rows)
// whenever the stored verdict is served, and the board repaints the chip from
// the freshly rendered page after every save.
//
// Real handlers (the admin router) over a real SQLite DB built from every
// migration; KV is an in-memory map so the stored verdict persists between
// requests exactly like the CACHE binding.

import { describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { buildEnv } from "./helpers/admin-test-kit";
import { createDb, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { loadSharedPages } from "../src/public/leadgen/resolver";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";

const API = "/api/admin/leadgen";

function d1(sdb: SqliteDb): D1Database {
  const sqlRun = (s: string): void => (sdb["exec"] as (q: string) => void)(s);
  function stmtFor(sql: string) {
    let binds: unknown[] = [];
    const stmt = {
      bind(...a: unknown[]) {
        binds = a;
        return stmt;
      },
      async first<T = unknown>(): Promise<T | null> {
        return (sdb.prepare(sql).get(...binds) ?? null) as T | null;
      },
      async all<T = unknown>() {
        return { results: sdb.prepare(sql).all(...binds) as T[], success: true, meta: {} };
      },
      async run() {
        const r = sdb.prepare(sql).run(...binds) as { changes?: number; lastInsertRowid?: number };
        return { success: true, meta: { changes: Number(r?.changes ?? 0), last_row_id: Number(r?.lastInsertRowid ?? 0) } };
      },
    };
    return stmt;
  }
  return {
    prepare: stmtFor,
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      sqlRun("BEGIN");
      const out: unknown[] = [];
      try {
        for (const s of statements) out.push(await s.run());
        sqlRun("COMMIT");
      } catch (err) {
        sqlRun("ROLLBACK");
        throw err;
      }
      return out;
    },
  } as unknown as D1Database;
}

function mapKv(store: Map<string, string>): KVNamespace {
  return {
    async get(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    async put(k: string, v: string) {
      store.set(k, v);
    },
    async delete(k: string) {
      store.delete(k);
    },
    async list() {
      return { keys: [...store.keys()].map((name) => ({ name })), list_complete: true, cacheStatus: null };
    },
  } as unknown as KVNamespace;
}

interface H {
  sdb: SqliteDb;
  db: D1Database;
  env: Env;
  kv: Map<string, string>;
}

function harness(): H {
  const sdb = createDb();
  const db = d1(sdb);
  const kv = new Map<string, string>();
  return { sdb, db, env: buildEnv(db, mapKv(kv)), kv };
}

async function call(h: H, method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await admin.request(
    path,
    { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) },
    h.env,
  );
  const text = await res.text();
  return { status: res.status, json: text.startsWith("{") ? (JSON.parse(text) as Record<string, unknown>) : { text } };
}

function seedSection(h: H, publicId: string, name: string, q: string): void {
  h.sdb
    .prepare(
      "INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode, status) VALUES (?, ?, 'quote_funnel', 'life', ?, ?, 'button', 'active')",
    )
    .run(
      publicId,
      name,
      name,
      JSON.stringify({ components: [{ type: "TwoButtonYesNo", question_id: q, internal_field: "insured", props: { yesLabel: "Yes", noLabel: "No" } },
        { type: "ContinueButton", question_id: q + "_next", props: { label: "Continue" } }] }),
    );
}

type Problem = { path: string; severity: string; message: string };
type Verdict = { ok: boolean; blocks: unknown[]; problems: Problem[] };

const S1 = "lgs_01T11AAAAAAAAAAAAAAAAAAAA1";
const S2 = "lgs_01T11AAAAAAAAAAAAAAAAAAAA2";

// The walk build: quote -> its default funnel/variant with its own page (the
// variant save STORES the advisory verdict, which still has no shared page).
async function seedQuote(h: H): Promise<{ quote: string; quoteId: number; variant: string }> {
  const created = await call(h, "POST", `${API}/quotes`, { quote_name: "Walk T11", activity: "quote_funnel", verticals: ["life"] });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const quote = created.json["public_id"] as string;
  const quoteId = created.json["id"] as number;
  const variant = (created.json["funnels"] as Array<{ variants: Array<{ public_id: string }> }>)[0]!.variants[0]!.public_id;
  seedSection(h, S1, "Walk 01 motivation", "q_a");
  seedSection(h, S2, "Walk 02 motivation", "q_b");
  const put = await call(h, "PUT", `${API}/variants/${variant}`, { sections: [{ section_id: S2, position: 0 }] });
  expect(put.status, JSON.stringify(put.json)).toBe(200);
  const saved = put.json["activation_preflight"] as Verdict;
  expect(saved.problems.map((p) => p.path)).toContain("activation.shared_page");
  expect(h.kv.has(`lg-preflight:v2:${variant}`), "variant save stored the advisory verdict").toBe(true);
  return { quote, quoteId, variant };
}

const errorPaths = (v: Verdict): string[] => v.problems.filter((p) => p.severity === "error").map((p) => p.path);
const storedPath = (quote: string, variant: string): string =>
  `${API}/quotes/${quote}/activation?preflight=stored&variant=${encodeURIComponent(variant)}`;
// The board's exact shared-slot save body (quotes-tabs/funnel.ts addSectionToShared -> saveSharedSlots).
const boardSharedSave = { slots: [{ kind: "fixed", section_id: S1 }] };

describe.skipIf(!hasSqlite)("T11: a section put on the Shared first page through the board clears the editor's publish verdict", () => {
  it("the stored verdict the editor serves drops 'shared first page needs a section' once the board saved a shared slot", async () => {
    const h = harness();
    const { quote, variant } = await seedQuote(h);
    const shared = await call(h, "PUT", `${API}/quotes/${quote}/shared-page`, boardSharedSave);
    expect(shared.status, JSON.stringify(shared.json)).toBe(200);

    const real = (await call(h, "GET", `${API}/quotes/${quote}/activation`)).json["activation_preflight"] as Verdict;
    expect(errorPaths(real), "the real activation gate").not.toContain("activation.shared_page");

    const stored = (await call(h, "GET", storedPath(quote, variant))).json["activation_preflight"] as Verdict;
    expect(errorPaths(stored), "what the editor's publish chip is painted from").not.toContain("activation.shared_page");
    expect(errorPaths(stored)).toEqual(errorPaths(real));
  });

  it("the quote editor page itself no longer says Blocked after the board's shared-slot save", async () => {
    const h = harness();
    const { quote } = await seedQuote(h);
    const beforeHtml = await (await admin.request(`/admin/leadgen/quotes/${quote}/edit`, { method: "GET" }, h.env)).text();
    expect(beforeHtml).toContain('data-publish-verdict="blocked"');
    expect(beforeHtml).toContain("The shared first page needs at least one section.");

    expect((await call(h, "PUT", `${API}/quotes/${quote}/shared-page`, boardSharedSave)).status).toBe(200);
    const after = await admin.request(`/admin/leadgen/quotes/${quote}/edit`, { method: "GET" }, h.env);
    const html = await after.text();
    expect(after.status).toBe(200);
    expect(html).toContain('data-publish-verdict="ok"');
    expect(html).not.toContain("The shared first page needs at least one section.");
  });

  it("emptying the shared page brings the error back (both directions are live, not cached)", async () => {
    const h = harness();
    const { quote, variant } = await seedQuote(h);
    expect((await call(h, "PUT", `${API}/quotes/${quote}/shared-page`, boardSharedSave)).status).toBe(200);
    // A variant save now stores a CLEAN verdict...
    expect((await call(h, "PUT", `${API}/variants/${variant}`, { sections: [{ section_id: S2, position: 0 }] })).status).toBe(200);
    // ...then the board removes the only shared chip (removeSharedChip -> PUT { slots: [] }).
    expect((await call(h, "PUT", `${API}/quotes/${quote}/shared-page`, { slots: [] })).status).toBe(200);
    const stored = (await call(h, "GET", storedPath(quote, variant))).json["activation_preflight"] as Verdict;
    expect(errorPaths(stored)).toContain("activation.shared_page");
  });

  it("the shared section is served as the visitor's first page", async () => {
    const h = harness();
    const { quote, quoteId } = await seedQuote(h);
    expect((await call(h, "PUT", `${API}/quotes/${quote}/shared-page`, boardSharedSave)).status).toBe(200);
    const pages = await loadSharedPages(h.db, quoteId);
    expect(pages.length).toBe(1);
    expect(pages[0]!.slots.map((s) => s.candidates.map((c) => c.section.public_id))).toEqual([[S1]]);
  });

  it("an unchanged quote serves the stored verdict byte-for-byte", async () => {
    const h = harness();
    const { quote, variant } = await seedQuote(h);
    expect((await call(h, "PUT", `${API}/quotes/${quote}/shared-page`, boardSharedSave)).status).toBe(200);
    // A variant save AFTER the shared change stores a verdict that is already current.
    expect((await call(h, "PUT", `${API}/variants/${variant}`, { sections: [{ section_id: S2, position: 0 }] })).status).toBe(200);
    const raw = h.kv.get(`lg-preflight:v2:${variant}`)!;
    const res = await admin.request(storedPath(quote, variant), { method: "GET" }, h.env);
    const body = (await res.json()) as { activation_preflight: unknown };
    expect(JSON.stringify(body.activation_preflight)).toBe(raw);
  });

  it("the board repaints the publish chip after a save, and its refusal explains the library path", () => {
    // The editor island exposes its renderer; the board island calls it with
    // the verdict of the page it just re-fetched.
    expect(QUOTE_EDITOR_SCRIPT).toContain("window.__lgRenderPreflight = renderPreflight;");
    expect(QUOTE_EDITOR_SCRIPT).toContain("getElementById('lg-quote-data')");
    expect(QUOTE_EDITOR_SCRIPT).toContain("drag it from the Section library on the left onto the shared page, then remove it from this page.");
    expect(QUOTE_EDITOR_SCRIPT).not.toContain("Sections can\\u2019t move into the shared page \\u2014 drag from the library.");
  });
});

// T11 follow-up: the public shell/config cache key carries the VARIANT's
// content_version (serve.ts), so every shared-page write must bump the quote's
// active variants — updateSharedPageHandler already did; create and delete did not.
describe.skipIf(!hasSqlite)("T11: creating or deleting the shared page bumps the active variants' content_version", () => {
  const versionOf = (h: H, variant: string): number =>
    (h.sdb.prepare("SELECT content_version FROM leadgen_funnel_variants WHERE public_id = ?").get(variant) as { content_version: number })
      .content_version;

  it("POST /quotes/:id/shared-page bumps every active variant of the quote", async () => {
    const h = harness();
    const { quote, variant } = await seedQuote(h);
    const before = versionOf(h, variant);
    const created = await call(h, "POST", `${API}/quotes/${quote}/shared-page`, { sections: [{ section_id: S1, position: 0 }] });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    expect(versionOf(h, variant)).toBe(before + 1);
  });

  it("DELETE /quotes/:id/shared-page bumps every active variant of the quote", async () => {
    const h = harness();
    const { quote, variant } = await seedQuote(h);
    expect((await call(h, "PUT", `${API}/quotes/${quote}/shared-page`, boardSharedSave)).status).toBe(200);
    const before = versionOf(h, variant);
    const deleted = await call(h, "DELETE", `${API}/quotes/${quote}/shared-page`);
    expect(deleted.status, JSON.stringify(deleted.json)).toBe(200);
    expect(versionOf(h, variant)).toBe(before + 1);
  });

  it("PUT (the existing bump) still bumps exactly once", async () => {
    const h = harness();
    const { quote, variant } = await seedQuote(h);
    const before = versionOf(h, variant);
    expect((await call(h, "PUT", `${API}/quotes/${quote}/shared-page`, boardSharedSave)).status).toBe(200);
    expect(versionOf(h, variant)).toBe(before + 1);
  });
});
