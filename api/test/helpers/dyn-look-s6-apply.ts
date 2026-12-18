// S6-a6b test kit: a synthetic funnel with 3 synthetic sections on a real in-memory SQLite, the real admin router
// behind a `fetch` that apply-proposal can use (local admin origin), and a reader of the stored rows.
// All names and values are made up.
import admin from "../../src/admin/router";
import type { ProposalV1 } from "../../src/admin/leadgen/looks-copy/types";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic";
import { createDb, env as sqliteEnv, type SqliteDb } from "./x06-a2-sqlite";

export const ADMIN = "http://127.0.0.1:8787";
const id = (prefix: string, n: number) => prefix + "_" + String(n).padStart(26, "0");
export const FUNNEL = id("lgf", 61);
export const SEC = { a: id("lgs", 61), b: id("lgs", 62), c: id("lgs", 63) } as const;

const heading = (key: string, text: string, props: Record<string, unknown> = {}) =>
  ({ id: key, question_id: key, type: "QuestionHeadline", props: { text, ...props } });

/** A fresh database holding the synthetic funnel and sections. Section a's first heading has an old size field set. */
export function seed(): SqliteDb {
  ensureDynamicRegistered(); // the part's own style options (props.dyn.*) are accepted by the section save
  const db = createDb();
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (61, ?, 'Synthetic', 'quote_funnel', '["life"]', 'active')`).run(id("lgq", 61));
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (61, ?, 61, 'Synthetic', 'active')`).run(FUNNEL);
  db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
    VALUES (61, ?, 61, 'A', 10000)`).run(id("lgn", 61));
  const contents = [
    [heading("sa1", "Synthetic one", { dyn: { title_appearance: { size_px: 30 } } }), heading("sa2", "Synthetic two")],
    [heading("sb1", "Synthetic three")],
    [heading("sc1", "Synthetic four")],
  ];
  Object.values(SEC).forEach((publicId, i) => {
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`).run(61 + i, publicId, "Synthetic " + i, "Synthetic " + i,
      JSON.stringify({ components: contents[i] }));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (61, ?, ?)")
      .run(61 + i, i);
  });
  // A 4th placed section the proposal never touches keeps its own old style field, as real newer-engine funnels do: the
  // funnel stays on the newer engine by data even when the saves clear every old field of a, b and c (that edge — the
  // last old field of a whole funnel cleared — is CR-S6-6 to S2: the engine guard reads the emptied props.dyn as classic).
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (64, ?, 'Synthetic 3', 'quote_funnel', 'life', 'Synthetic 3', ?)`).run(id("lgs", 64),
    JSON.stringify({ components: [heading("sd1", "Synthetic five", { dyn: { title_appearance: { size_px: 26 } } })] }));
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (61, 64, 3)").run();
  return db;
}

/** A synthetic approved proposal: 4 part looks on 3 sections (one the part does not draw), 2 funnel theme roles. */
export function proposal(): ProposalV1 {
  const part = (section: string, partIndex: number, role: string, key: string, value: number | string) =>
    ({ card: "c0" + partIndex, section, partType: "QuestionHeadline", partIndex, role, key, value });
  const parts = [
    part(SEC.a, 0, "headline", "text.size", 24),
    part(SEC.a, 0, "headline", "text.colour", "#112233"),
    part(SEC.a, 1, "headline", "text.size", 20),
    part(SEC.b, 0, "headline", "text.weight", 700),
    part(SEC.c, 0, "headline", "text.align", "center"),
    part(SEC.c, 0, "body_text", "text.size", 15), // part-headline does not draw body_text -> skipped with S2's message
  ];
  const theme = { headline: { "text.size": 28 }, body_text: { "text.size": 16, "text.weight": 400 } };
  return {
    version: 1, funnel: FUNNEL, theme, parts, unmapped: [],
    counts: { rules: 3, exceptions: 6, themeKeys: 3, partKeys: 6, unmapped: 0 },
  };
}

/** `fetch` over the real admin router for this database (only the local admin origin). */
export function routerFetch(db: SqliteDb): typeof fetch {
  const env = sqliteEnv(db);
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin !== ADMIN) throw new Error("test fetch: not the local admin " + url.origin);
    return admin.request(url.pathname + url.search, init, env);
  }) as typeof fetch;
}

const DROP = new Set(["updated_at", "created_at"]);
/** The stored funnel and section rows (timestamps left out). `versions: false` also leaves out what every save
 *  rebuilds, not data: the version counters and content_html (re-rendered from content_json on each section save). */
export function storedState(db: SqliteDb, o: { versions?: boolean } = {}) {
  const keep = (row: unknown) => Object.fromEntries(Object.entries(row as Record<string, unknown>)
    .filter(([k]) => !DROP.has(k) && (o.versions !== false || !(/version$/.test(k) || k === "content_html"))));
  return {
    funnels: db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all().map(keep),
    sections: db.prepare("SELECT * FROM leadgen_sections ORDER BY id").all().map(keep),
  };
}
