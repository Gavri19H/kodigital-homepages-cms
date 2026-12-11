// FULL-U4 (sweep B4). In-page progress › Content › Steps › "+ Add step" writes the funnel's progress settings
// (owner quote-area:progress, the same record as Theme · Progress › Step names). On the committed snapshot the WF (17)
// and Walk (16) funnels store no progress settings, so the first step is the whole steps group: sent alone, the
// progress gate refuses it (sections.hide_unmapped / hide_on, neither control is in that panel); the record's PUT body
// (progressWriteBody, SB-2) adds their defaults, so it saves. An edit-free record sends nothing (the record compares
// its snapshot before any write; progressWriteBody leaves a record without steps as it is).
import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { progressWriteBody } from "../src/admin/leadgen/inspector/studio-records";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.setConfig({ testTimeout: 120_000 });
vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const snapshot = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)) as Record<string, any>;
const inPageSteps = "part-in-page-progress/content/steps";
const themeSteps = Object.keys(bindings).find(id => id.startsWith("theme-progress/") && id.endsWith("/step-names-named-steps"))!;

describe("FULL-U4 B4 — In-page progress Steps uses the progress record", () => {
  it("binds the same record, path and list shape as Theme · Progress › Step names", () => {
    expect(themeSteps).toBeTruthy();
    expect(bindings[inPageSteps]).toMatchObject({ kind: "widget", widget: "list", owner: "quote-area:progress",
      owns: ["sections.segments"], config: bindings[themeSteps].config });
    expect(bindings[themeSteps].owner).toBe("quote-area:progress");
  });
});

describe.skipIf(!existsSync(snapshot))("FULL-U4 B4 — the first In-page progress step saves on the stored shape", () => {
  let sql: string;
  beforeAll(() => { sql = snapshotToSql(fileURLToPath(snapshot)); });
  it.each([["list path (WF, funnel 17)", 17], ["funnel path (Walk, funnel 16)", 16]])("%s", async (_name, quote) => {
    const db = createDb() as SqliteDb & Pick<DatabaseSync, "exec">;
    try {
      db["exec"](sql); // node:sqlite DatabaseSync: runs the snapshot's SQL statements (as r6-P01-save.test.ts)
      const url = "/api/admin/leadgen/dyn/l6/progress?quote=" + quote;
      const stored = () => db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='progress'").get(quote);
      expect(stored()).toBeUndefined();
      const read = await call(db, "GET", url);
      expect(read.status).toBe(200);
      expect(read.json.settings).toBeNull();
      // The record reads body.settings || {}; "+ Add step" + a label appends the list widget's segment row.
      const record: Record<string, any> = (read.json.settings as Record<string, any> | null) || {};
      expect(progressWriteBody(record)).toBe(record);
      const next = { ...record, sections: { segments: [{ label: "Sweep step", screens: [] }] } };

      const before = await call(db, "PUT", url, next);
      expect(before.status).toBe(400);
      expect((before.json.issues as { path: string }[]).map(issue => issue.path).sort()).toEqual(["sections.hide_on", "sections.hide_unmapped"]);
      expect(stored()).toBeUndefined();

      const after = await call(db, "PUT", url, progressWriteBody(next));
      expect(after.status, JSON.stringify(after.json)).toBe(200);
      expect(JSON.parse((stored() as { json: string }).json)).toEqual({ sections: { segments: [{ label: "Sweep step", screens: [] }],
        hide_on: [], hide_unmapped: false, count_current: false } });
      const reread = await call(db, "GET", url);
      expect((reread.json.settings as any).sections.segments).toEqual([{ label: "Sweep step", screens: [] }]);
    } finally { db.close(); }
  });
});
