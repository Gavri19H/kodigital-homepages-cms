import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import {
  createFrameTemplateHandler, deleteFrameTemplateHandler, listFrameTemplateRecordsHandler,
} from "../src/admin/leadgen/frame-handlers";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

// The real Hono handlers over migrated node:sqlite, as in leadgen-p8-m3-apply-template.
const recordsPath = "/api/admin/leadgen/frame-template-records";
const app = new Hono<{ Bindings: Env }>()
  .get(recordsPath, listFrameTemplateRecordsHandler)
  .post(recordsPath, createFrameTemplateHandler)
  .delete(recordsPath + "/:id", deleteFrameTemplateHandler);

interface Template { id: number; public_id: string; name: string }
interface ListedTemplate extends Template { used_by: { funnels: number; versions: number } }

describe.skipIf(!hasSqlite)("saved page template usage", () => {
  let db: SqliteDb;
  let bindings: Env;
  let shared: Template;

  beforeEach(async () => {
    db = createDb("0055");
    bindings = sqliteEnv(db);
    const created = await app.request(recordsPath, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Shared layout", frame_json: { progress: { style: "dots" } } }),
    }, bindings);
    expect(created.status).toBe(201);
    shared = await created.json() as Template;

    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (1, 'lgq_usage', 'Quiz', 'quote_funnel', '[]')`).run();
    // Templates 2–5 are seeded by migration 0049. The quote's default is 4.
    db.prepare("INSERT INTO leadgen_quote_default_template (quote_public_id, frame_template_id) VALUES ('lgq_usage', 4)").run();
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_template_id) VALUES
      (1, 'lgf_shared', 1, 'Shared', 'active', ?),
      (2, 'lgf_archived', 1, 'Archived', 'archived', 2),
      (3, 'lgf_fallback', 1, 'Inherited', 'active', NULL)`).run(shared.id);
    db.prepare(`INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, status, frame_template_id) VALUES
      ('lgn_first', 1, 'A', 'active', ?), ('lgn_second', 1, 'B', 'archived', ?),
      ('lgn_third', 2, 'C', 'active', ?), ('lgn_override', 2, 'D', 'archived', 3),
      ('lgn_inherit', 1, 'E', 'active', NULL), ('lgn_fallback', 3, 'F', 'active', NULL)`)
      .run(shared.id, shared.id, shared.id);
  });
  afterEach(() => db.close());

  async function list(): Promise<ListedTemplate[]> {
    const res = await app.request(recordsPath, {}, bindings);
    expect(res.status).toBe(200);
    return ((await res.json()) as { items: ListedTemplate[] }).items;
  }

  function writes(): number {
    return (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
  }

  it("adds only used_by to the saved record and recomputes it in one read per list request", async () => {
    const before = writes();
    const prepare = vi.spyOn(bindings.DB, "prepare");
    const items = await list();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(items.find(row => row.id === shared.id)).toEqual({ ...shared, used_by: { funnels: 2, versions: 3 } });
    expect(writes()).toBe(before);

    db.prepare("UPDATE leadgen_funnel_variants SET frame_template_id = NULL WHERE public_id = 'lgn_third'").run();
    const updated = await list();
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(updated.find(row => row.id === shared.id)?.used_by).toEqual({ funnels: 1, versions: 2 });
    expect(writes()).toBe(before + 1);
  });

  it("agrees with the delete guard for shared, funnel-only, version-only and unused templates", async () => {
    // The six starting templates are never deleted, so this row's three stand under numbers of their own.
    db.prepare("PRAGMA foreign_keys = OFF").run();
    db.prepare("UPDATE leadgen_frame_templates SET id = id + 100 WHERE id IN (2, 3, 5)").run();
    db.prepare("UPDATE leadgen_funnels SET frame_template_id = 102 WHERE frame_template_id = 2").run();
    db.prepare("UPDATE leadgen_funnel_variants SET frame_template_id = 103 WHERE frame_template_id = 3").run();
    const items = await list();
    const usage = (id: number) => items.find(row => row.id === id)?.used_by;
    for (const [id, funnels, directRefs, versionRefs] of [
      [shared.id, 2, ["Shared"], ["A", "B", "C"]],
      [102, 1, ["Archived"], []],
      [103, 1, [], ["D"]],
    ] as const) {
      expect(usage(id)).toEqual({ funnels, versions: versionRefs.length });
      const del = await app.request(recordsPath + "/" + id, { method: "DELETE" }, bindings);
      expect(del.status).toBe(409);
      const { in_use } = await del.json() as { in_use: { funnels: { name: string }[]; variants: { label: string }[] } };
      expect(in_use.funnels.map(row => row.name)).toEqual(directRefs);
      expect(in_use.variants.map(row => row.label)).toEqual(versionRefs);
    }
    expect(usage(4)).toEqual({ funnels: 0, versions: 0 }); // Only the per-quote fallback.
    expect(usage(105)).toEqual({ funnels: 0, versions: 0 });
    const del = await app.request(recordsPath + "/105", { method: "DELETE" }, bindings);
    expect(del.status).toBe(200);
    expect(await del.json()).toMatchObject({ id: 105, deleted: true });
    const starting = await app.request(recordsPath + "/4", { method: "DELETE" }, bindings);
    expect(starting.status).toBe(409);
    expect(await list()).toEqual(expect.arrayContaining([expect.objectContaining({ id: 4 })]));
  });

  it("shows the handler's usage on every saved template card without writing", async () => {
    const before = writes();
    const rows = db.prepare("SELECT id, public_id, name FROM leadgen_frame_templates").all() as Template[];
    const quoteDefault = rows.find(row => row.id === 4)!;
    const boot = { quote_public_id: "lgq_usage", funnel_public_id: "lgf_shared", selected_variant: "lgn_first" };
    const document = miniDocument(renderTemplatesTabPanel(true, [])
      + '<script type="application/json" id="lg-quote-data">' + JSON.stringify(boot) + "</script>");
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === recordsPath) return app.request(url, init, bindings);
      if (url === "/api/admin/leadgen/quotes/lgq_usage") return Response.json({ default_template_id: quoteDefault.public_id });
      return Response.json({});
    });
    runInNewContext(document.querySelector('[data-panel="templates"] script')!.textContent, {
      document, fetch, window: { setTimeout, clearTimeout },
    });
    await settle();

    expect(fetch.mock.calls.filter(([url]) => url === recordsPath)).toHaveLength(1);
    for (const [url, init] of fetch.mock.calls) {
      if (url !== "/api/admin/leadgen/variants/lgn_first/preview") expect(init?.method ?? "GET", url).toBe("GET");
    }
    const labels = new Map([
      [shared.id, "Used by 2 funnels · 3 versions"],
      [2, "Used by 1 funnel"],
      [3, "Used by 1 funnel · 1 version"],
    ]);
    for (const row of rows) {
      const card = document.querySelector('#lg-tpl-list [data-tpl-chip="' + row.public_id + '"]')!;
      expect(card.querySelector("[data-template-thumb]")).not.toBeNull();
      expect(card.classList.contains("is-default")).toBe(row.id === quoteDefault.id);
      expect(card.querySelector(".lg-tpl2-tpl-usage")?.textContent, row.name).toBe(labels.get(row.id) ?? "Not used");
    }
    expect(writes()).toBe(before);
  });
});
