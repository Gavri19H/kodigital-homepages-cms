import { fixtureRevision } from "./variables-fixture";
// R-h (S2-D1) kit: the writer search of state/S2/fix1d-greps.md item 2, rebuilt at test time. Each write line is keyed by
// its file and the nearest named function around it (a function, method or const holding a function), never its line.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

export const ENGINE_TABLES = ["leadgen_sections", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_funnel_pages",
  "leadgen_funnel_page_slots", "leadgen_funnel_variant_sections", "leadgen_frame_templates", "leadgen_quote_default_template",
  "leadgen_dyn_quote_settings"] as const;
const SQL_WRITE = new RegExp(`(UPDATE|INSERT( OR [A-Z]+)? INTO|REPLACE INTO|DELETE FROM)\\s+(${ENGINE_TABLES.join("|")})\\b`);
const THEME_WRITE = /(?<!function )writeThemeRecords\(/;

export type Write = { key: string; line: number; kind: "sql" | "theme store" };

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

function nameOf(node: ts.Node): string | undefined {
  if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name) return node.name.getText();
  if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && ts.isVariableDeclaration(node.parent)) {
    return node.parent.name.getText();
  }
  return undefined;
}

function enclosing(file: ts.SourceFile, at: number): string {
  let found = "(top level)";
  const visit = (node: ts.Node): void => {
    if (at < node.getStart(file) || at >= node.getEnd()) return;
    found = nameOf(node) ?? found;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(file, visit);
  return found;
}

/** Every write line under `src` (api/src): "path/from/src.ts::function". */
export function findWrites(src: string): Write[] {
  const out: Write[] = [];
  for (const path of walk(src)) {
    const text = readFileSync(path, "utf8");
    if (!SQL_WRITE.test(text) && !THEME_WRITE.test(text)) continue;
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    let offset = 0;
    text.split("\n").forEach((line, i) => {
      const kind = SQL_WRITE.test(line) ? "sql" : THEME_WRITE.test(line) ? "theme store" : null;
      if (kind) out.push({ key: relative(src, path) + "::" + enclosing(file, offset + line.search(/\S/)), line: i + 1, kind });
      offset += line.length + 1;
    });
  }
  return out;
}

// ---- (b) the routes, on the production-configuration fixture (as test/dyn-look-i2-engine.test.ts seeds it) ----
import admin from "../../src/admin/router";
import { snapshotToSql } from "../../scripts/dyn-guard/seed-sql";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./x06-a2-sqlite";
import { ctxCapture, makeKvStub } from "./leadgen-analytics-harness";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { LG_DYN_ENGINE_FILE } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import themes from "../fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

export type Row = Record<string, any>;
export const THEMES_KEY = "lg-funnel-themes";
// The snapshot's themes in order: plain, newer-engine, newer-engine (ids stay out of this public file).
export const [PLAIN_THEME, DYN_THEME] = Object.keys(themes) as [string, string];
export const themeRecords = themes as Record<string, Row>;

export type World = { db: SqliteDb; store: Map<string, string>; call: (method: string, path: string, data?: unknown,
  headers?: Record<string, string>) => Promise<{ status: number; json: Row }>; dynPage: (url: string, version: string) => Promise<boolean> };

/** A fresh fixture copy, its theme store, and the real admin router over both. */
export function world(): World {
  const db = createDb();
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  const environment = makeEnv(db);
  const { kv, store } = makeKvStub();
  environment.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
    async list(o?: { prefix?: string }) {
      return { keys: [...store.keys()].filter(n => n.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
    },
  });
  store.set(THEMES_KEY, JSON.stringify(themes));
  const call: World["call"] = async (method, path, data, headers = {}) => {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request("/api/admin/leadgen" + path, { method, headers: { "Content-Type": "application/json", ...await fixtureRevision(method, path, () => admin.request("/api/admin/leadgen" + path, {}, environment)), ...headers },
      body: data === undefined ? undefined : JSON.stringify(data) }, environment, ctx);
    await Promise.all(promises);
    const text = await response.text();
    return { status: response.status, json: text === "" ? {} : JSON.parse(text) as Row };
  };
  // The visitor page pinned to one version (the edge's x-cms-variant header); caches dropped first. True: newer engine.
  const dynPage = async (url: string, version: string) => {
    for (const key of [...store.keys()]) if (key !== THEMES_KEY) store.delete(key);
    const html = await (await leadgenPublicRouter.request(url, { headers: { "x-cms-variant": "lg:" + version } }, environment)).text();
    return html.includes(`src="/lg/runtime/dyn/${LG_DYN_ENGINE_FILE}"`);
  };
  return { db, store, call, dynPage };
}

/** Every stored engine input (each table above, whole rows with updated_at) and the saved-theme store. */
export const storedInputs = (w: World) => JSON.stringify([ENGINE_TABLES.map(t => w.db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()),
  w.store.get(THEMES_KEY)]);
