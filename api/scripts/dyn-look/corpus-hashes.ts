// I1 "live funnels unchanged" (CONTRACT §6 rule 5, §12 I1), corpus side. Draws every item of S1's production
// snapshot (exported at BASE) with the BASE renderers (test/helpers/dyn-look-base.ts, dyn-look-preview.ts): the visitor
// page of every resolvable funnel version, and the editor canvas, Studio preview and Play of every section. It writes
// sha256 hashes only — the repository is public, so no record content (texts, ids, names, hosts) leaves the corpus.
//   npx tsx scripts/dyn-look/corpus-hashes.ts --corpus <S1 export dir> --out test/fixtures/dyn-look-corpus.hashes.json
// test/dyn-look-i1-identity.test.ts imports these functions and draws every item again with TODAY.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { previewRequestBody } from "../../src/admin/leadgen/studio/preview";
import { editorThemeJson } from "../../src/public/leadgen/designs/theme";
import type { Env } from "../../src/env";
import type { ResolvedActivatedFunnel } from "../../src/public/leadgen/resolver";
import { baseSha, normalise, renderers, type Renderer } from "../../test/helpers/dyn-look-base";
import { adminRenderers, type AdminRenderer } from "../../test/helpers/dyn-look-preview";
import { makeKvStub } from "../../test/helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "../../test/helpers/x06-a2-sqlite";
import { snapshotToSql } from "../dyn-guard/seed-sql";

export const PLACES = ["page", "canvas", "preview", "play"] as const;
export type Place = (typeof PLACES)[number];
export type FixtureItem = { id_sha256: string; place: Place; out_sha256: string };
/** `code`: the referenced script/pack files (hashed file names, or the inline code of the admin places), hashed. */
export type Fixture = { base: string; corpus_sha256: string; items: FixtureItem[]; code: { id_sha256: string; out_sha256: string }[] };
export type Item = { id_sha256: string; place: Place; table: "leadgen_funnel_variants" | "leadgen_sections"; id: number };
export type Side = { look: Renderer; admin: AdminRenderer };
type Row = Record<string, unknown>;

export const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
export const itemId = (table: string, id: number, place: Place) => sha256(`${table}:${id}:${place}`);

// S1's export (layout of test/fixtures/prod-config-fixture, with these names): per-table {rows, sha256} in MANIFEST.json,
// the schema rows in _schema.json, and the one KV key in kv-lg-funnel-themes.json.
const KV_FILE = "kv-lg-funnel-themes.json";
type Manifest = { tables: Record<string, { rows: number; sha256: string }>; kv: Record<string, string> };
const manifestOf = (dir: string) => JSON.parse(readFileSync(join(dir, "MANIFEST.json"), "utf8")) as Manifest;

/** sha256 of the sorted table hashes and the KV file hash, each read from the files themselves (an edited record
 *  changes it even when MANIFEST.json is left as it was); throws when a file disagrees with MANIFEST.json. */
export function corpusSha(dir: string): string {
  const manifest = manifestOf(dir);
  const lines = Object.keys(manifest.tables).sort().map(table => {
    const hash = sha256(readFileSync(join(dir, `${table}.json`)));
    if (hash !== manifest.tables[table]!.sha256) throw new Error(`corpus table ${table} differs from its MANIFEST hash`);
    return `${table} ${hash}`;
  });
  const kv = sha256(readFileSync(join(dir, KV_FILE)));
  if (kv !== manifest.kv["lg-funnel-themes"]) throw new Error("corpus KV file differs from its MANIFEST hash");
  return sha256(lines.join("\n") + `\nkv ${kv}\n`);
}

/** Why `dir` is not the corpus `fixture` was made from, or null when it is. */
export function corpusRefusal(dir: string, fixture: Pick<Fixture, "corpus_sha256">): string | null {
  let sha: string;
  try { sha = corpusSha(dir); } catch (error) { return (error as Error).message; }
  return sha === fixture.corpus_sha256 ? null
    : `corpus sha ${sha.slice(0, 12)} differs from the fixture's ${fixture.corpus_sha256.slice(0, 12)}`;
}

export type Corpus = { db: SqliteDb; bindings: Env; themes: Record<string, unknown> };

/** One sqlite (every migration) seeded by snapshotToSql through a view of the export in the fixture's file names. */
export function openCorpus(dir: string): Corpus {
  const manifest = manifestOf(dir);
  const view = mkdtempSync(join(tmpdir(), "dyn-look-corpus-"));
  try {
    for (const table of Object.keys(manifest.tables)) symlinkSync(resolve(dir, `${table}.json`), join(view, `${table}.json`));
    symlinkSync(resolve(dir, "_schema.json"), join(view, "_tables.json"));
    writeFileSync(join(view, "manifest.json"), JSON.stringify({
      tables: Object.fromEntries(Object.entries(manifest.tables).map(([table, { rows }]) => [table, rows])),
    }));
    const db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(view));
    const kv = readFileSync(join(dir, KV_FILE), "utf8");
    const { kv: cache, store } = makeKvStub();
    store.set("lg-funnel-themes", kv);
    // No vehicle list is published here (vehicles/store.ts reads none, as when its R2 read fails, minus the warning).
    const media = { get: async () => null } as unknown as R2Bucket;
    return { db, bindings: { ...env(db), CACHE: cache, MEDIA: media }, themes: JSON.parse(kv) as Record<string, unknown> };
  } finally { rmSync(view, { recursive: true, force: true }); }
}

/** Every funnel version → its visitor page; every section → editor canvas, Studio preview, Play. */
export function corpusItems(corpus: Corpus): Item[] {
  const ids = (table: string) => (corpus.db.prepare(`SELECT id FROM ${table} ORDER BY id`).all() as { id: number }[]).map(r => r.id);
  const items: Item[] = [];
  for (const id of ids("leadgen_funnel_variants")) {
    items.push({ id_sha256: itemId("leadgen_funnel_variants", id, "page"), place: "page", table: "leadgen_funnel_variants", id });
  }
  for (const place of ["canvas", "preview", "play"] as const) {
    for (const id of ids("leadgen_sections")) items.push({ id_sha256: itemId("leadgen_sections", id, place), place, table: "leadgen_sections", id });
  }
  return items;
}

const json = (text: unknown): unknown => typeof text === "string" ? JSON.parse(text) : null;
const record = (value: unknown): Row | null => value && typeof value === "object" && !Array.isArray(value) ? value as Row : null;

// The saved theme the live page draws with (serve.ts resolveThemeRecordFor → theme.ts winningThemeId at BASE):
// the version's frame override theme_id, else the funnel's {theme_id} reference; an inline theme has no record.
function savedTheme(corpus: Corpus, funnel: Row, variant: Row): unknown {
  const override = record(json(variant.frame_overrides_json))?.theme_id;
  const own = record(editorThemeJson(json(funnel.theme_json))); // S2-R7: looks / engine beside theme_id keep the reference
  const id = typeof override === "string" && override.trim() !== "" ? override.trim()
    : own && Object.keys(own).length === 1 && typeof own.theme_id === "string" && own.theme_id.trim() !== "" ? own.theme_id : null;
  return id === null ? null : corpus.themes[id] ?? null;
}

// The funnel version a section is first placed in (its design and theme in the canvas, preview and Play), if any.
function firstUse(corpus: Corpus, sectionId: number): { funnel: Row; variant: Row } | null {
  const variant = corpus.db.prepare(`SELECT v.* FROM leadgen_funnel_variant_sections l
    JOIN leadgen_funnel_variants v ON v.id = l.variant_id WHERE l.section_id = ?
    ORDER BY v.status = 'active' DESC, v.id, l.position, l.id LIMIT 1`).get(sectionId) as Row | undefined;
  if (!variant) return null;
  return { variant, funnel: corpus.db.prepare("SELECT * FROM leadgen_funnels WHERE id = ?").get(variant.funnel_id) as Row };
}

/** The request Play sends for one screen (studio/play.ts sectionBody + screenDocument), themed by its funnel when the
 *  section is placed in one — the body test/dyn-look-preview-smoke.test.ts builds. */
export function playBody(section: Row, use: { funnel: Row; variant: Row } | null): Record<string, unknown> {
  const content = section.content_json as string;
  const body = previewRequestBody({ content, designOverrides: json(section.design_overrides_json), viewport: "mobile",
    funnelPublicId: null });
  Object.assign(body, {
    ...(use && use.variant.funnel_design_id !== null && { design_id: use.variant.funnel_design_id }),
    section_public_id: section.public_id, headline: section.headline_text, subheadline: section.subheadline_text,
    continue_mode: section.continue_mode, address_validation_enabled: section.address_validation_enabled === 1,
    design_overrides: json(section.design_overrides_json), continue_timing: json(section.continue_timing_json),
    dyn: json(section.dyn_json), display_mode: section.display_mode,
    runtime: true, ...(use && { theme_from: { funnel_public_id: use.funnel.public_id, variant_public_id: use.variant.public_id } }),
  });
  if (/"(conditional|continue_visible_when|requiredWhen)"/.test(content)) body.play_screen = true;
  return body;
}

/** One item drawn by one side (each side resolves with its own resolver). */
export async function draw(corpus: Corpus, side: Side, item: Item): Promise<string> {
  const { db, bindings } = corpus;
  if (item.place === "page") {
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = ?").get(item.id) as Row;
    const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE id = ?").get(variant.funnel_id) as Row;
    const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id = ? ORDER BY enabled DESC").get(funnel.quote_id)
      ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    const input: ResolvedActivatedFunnel = await side.look.resolve(bindings.DB, site, funnel, variant);
    return side.look.page(input, savedTheme(corpus, funnel, variant));
  }
  const section = db.prepare("SELECT * FROM leadgen_sections WHERE id = ?").get(item.id) as Row;
  const use = firstUse(corpus, item.id);
  if (item.place === "canvas") {
    // The Studio canvas context (ui-section-studio.ts renderSectionStudio): the screen's texts and centred layout.
    const centred = record(json(section.design_overrides_json))?.verticalAlign === "center";
    return side.look.canvas(JSON.parse(section.content_json as string), side.look.design(use?.variant.funnel_design_id as string | null),
      { headline_text: section.headline_text as string, subheadline_text: section.subheadline_text as string | null,
        ...(centred && { design_overrides: { verticalAlign: "center" } }) });
  }
  return side.admin[item.place](bindings.DB, bindings, playBody(section, use));
}

// Content-hashed script/pack file names (serve.ts dynamicRuntimeTags `/lg/runtime/dyn/<name>.<hash>.js`) and the inline
// client code the admin places carry instead (sections-handlers.ts: engine, packs, classic runtime), whose replies are
// JSON (quotes escaped). Font file names stay in the bytes: the contract normalises script and pack names only.
const HASHED_FILE = /(\/lg\/runtime\/(?:[\w-]+\/)*)([\w-]+)\.([0-9a-f]{8,64})(\.js)\b/g;
const INLINE_CODE = /(<script data-lg-(dyn-engine|dyn-pack=\\?"[\w-]*\\?"|runtime-version=\\?"\w*\\?")>)([\s\S]*?)(<\/script>)/g;

/** normalise() plus the code references masked; `code` maps each reference to the file name or code hash it had. */
export function maskCode(html: string): { text: string; code: Map<string, string> } {
  const code = new Map<string, string>();
  const text = normalise(html)
    // The page script's number moved from 23 to 24 with release 2 and to 25 with T24; BASE's recorded drawings hold 23. Its bytes are pinned elsewhere
    // (leadgen-runtime-version-pin.test.ts).
    .replaceAll("/lg/runtime/25.js", "/lg/runtime/23.js").replace(/(data-lg-runtime-version=\\?")25(\\?")/g, (_all, open: string, close: string) => open + "23" + close)
    .replace(HASHED_FILE, (_all, dir: string, name: string, hash: string, ext: string) => {
      code.set(dir + name + ext, `${name}.${hash}${ext}`);
      return `${dir}${name}.__HASH__${ext}`;
    })
    .replace(INLINE_CODE, (_all, open: string, which: string, body: string, close: string) => {
      code.set(`inline ${which.replaceAll("\\", "")}`, `sha256 ${sha256(body).slice(0, 16)}`);
      return open + "__CODE__" + close;
    });
  return { text, code };
}

async function main(): Promise<void> {
  const arg = (name: string) => {
    const at = process.argv.indexOf(name);
    if (at < 0 || !process.argv[at + 1]) throw new Error(`usage: corpus-hashes.ts --corpus <dir> --out <file> (missing ${name})`);
    return process.argv[at + 1]!;
  };
  const [dir, out] = [resolve(arg("--corpus")), resolve(arg("--out"))];
  // The helpers pin the clock with vitest's `vi`, which reads its fake-timer settings from the worker state a vitest
  // run provides; outside vitest, supply the defaults.
  (globalThis as Record<string, unknown>).__vitest_worker__ ??= { config: { fakeTimers: {} } };
  const started = performance.now();
  const corpus_sha256 = corpusSha(dir);
  const corpus = openCorpus(dir);
  const base = { look: (await renderers()).base, admin: (await adminRenderers()).base };
  const items: FixtureItem[] = [];
  const code = new Map<string, string>();
  const counts = Object.fromEntries(PLACES.map(place => [place, { drawn: 0, skipped: 0, ms: 0 }]));
  const engine = new Map<unknown, boolean>();
  const unresolved: string[] = [];
  for (const item of corpusItems(corpus)) {
    const t0 = performance.now();
    let html: string;
    try { html = await draw(corpus, base, item); } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      unresolved.push(`${item.place} ${item.id_sha256}: ${reason}`);
      counts[item.place]!.skipped++;
      continue;
    }
    const masked = maskCode(html);
    for (const [key, value] of masked.code) code.set(sha256(`code:${key}`), sha256(value));
    items.push({ id_sha256: item.id_sha256, place: item.place, out_sha256: sha256(masked.text) });
    counts[item.place]!.drawn++;
    counts[item.place]!.ms += performance.now() - t0;
    if (item.place === "page") {
      const funnel = (corpus.db.prepare("SELECT funnel_id FROM leadgen_funnel_variants WHERE id = ?").get(item.id) as Row).funnel_id;
      engine.set(funnel, engine.get(funnel) === true || masked.code.has("/lg/runtime/dyn/engine.js"));
    }
  }
  corpus.db.close();
  if (unresolved.length) throw new Error("BASE omissions must be resolved before capture:\n" + unresolved.join("\n"));
  const fixture: Fixture = { base: baseSha(), corpus_sha256, items,
    code: [...code].map(([id_sha256, out_sha256]) => ({ id_sha256, out_sha256 })).sort((a, b) => a.id_sha256 < b.id_sha256 ? -1 : 1) };
  // One item per line: a re-run's diff names the items that changed.
  const lines = (rows: object[]) => "[\n" + rows.map(row => "  " + JSON.stringify(row)).join(",\n") + "\n ]";
  writeFileSync(out, `{\n "base": "${fixture.base}",\n "corpus_sha256": "${corpus_sha256}",\n` +
    ` "items": ${lines(fixture.items)},\n "code": ${lines(fixture.code)}\n}\n`);
  for (const place of PLACES) {
    const { drawn, skipped, ms } = counts[place]!;
    console.info(`${place}: ${drawn} items (${skipped} not drawable at BASE), ${Math.round(ms)} ms`);
  }
  const newer = [...engine.values()].filter(Boolean).length;
  console.info(`funnels with a page: ${engine.size} — newer engine ${newer}, older ${engine.size - newer} (BASE page)`);
  console.info(`items ${items.length}, code references ${code.size}, n = ${items.length * 2} (items × 2 widths)`);
  console.info(`wrote ${out} in ${Math.round(performance.now() - started)} ms`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
