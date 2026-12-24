import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import app from "../src/index";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import allParts from "./fixtures/dyn-look-p05-allparts.json";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// S0, REQUESTS 4046 (1): "no visitor page ever carries a sentence for the editor, with or without a theme". Seen by P10 (4045): a visitor
// read "No logo, set it in Site settings." The list below is taken from the code, so a new sentence is covered by itself.
// Not covered: a text that a script writes into the page after it has opened.
const EDITOR_WORDS = /Site settings|\bStudio\b|\bthe editor\b|\b(Style|Content|Offers|Logic|Checks|Look|Connectors) tab\b|\bin the panel\b|Unknown component/;
function sentencesForTheEditor(): string[] {
  const found = new Set<string>();
  const root = join(__dirname, "../src/public");
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".ts") || file.includes(".generated.")) continue;
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
        // The text between two tags or two values; short pieces say nothing.
        for (const piece of node.text.split(/<[^>]*>?|^[^<]*>/)) if (EDITOR_WORDS.test(piece) && piece.trim().length > 11) found.add(piece.trim());
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, readFileSync(join(root, file), "utf8"), ts.ScriptTarget.Latest));
  }
  return [...found];
}

type Quote = { id: number; public_id: string; funnels: { id: number; public_id: string; variants: { public_id: string }[] }[] };
const api = "/api/admin/leadgen", host = "sentence.example";
let db: SqliteDb, bindings: Env;
beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(() => {
  db?.close();
  db = createDb();
  addSite(db, "bare", "Bare site", "finance"); // no logo uploaded
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('bare', ?, 'active')").run(host);
  const { kv } = makeKvStub();
  bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "sentence-test-key", CACHE: Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: await kv.get(key), metadata: null }; },
    async list() { return { keys: [], list_complete: true }; },
  }) as never };
});
async function ask<T = { id: number; public_id: string }>(method: string, path: string, body: unknown, status = 200): Promise<T> {
  const ctx = { waitUntil() {}, passThroughOnException() {}, exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } };
  const res = await admin.request(api + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, bindings, ctx as never);
  const text = await res.text();
  expect(res.status, method + " " + path + " " + text.slice(0, 600)).toBe(status);
  return JSON.parse(text) as T;
}

const filled = allParts.screens.flatMap(s => s.section.content_json.components as { type: string }[])
  .map((part, i) => ({ ...part, question_id: "p" + i, ...("internal_field" in part && { internal_field: "f" + i }) }));
const empty = [...new Set(filled.map(part => part.type))].map((type, i) => ({ type, question_id: "p" + i }));
const next = { type: "ContinueButton", question_id: "next", props: { label: "Next" } };

const cases = (["minimal", "centered", "full-background", null] as const).flatMap(template => [true, false].flatMap(theme =>
  (["newer", "older"] as const).map(engine => ({ template, theme, engine }))));
it.each(cases)("no sentence for the editor on the visitor page: template $template, theme $theme, $engine engine, site without a logo", async ({ template, theme, engine }) => {
  const sentences = sentencesForTheEditor();
  expect(sentences, "the list finds the one that was seen").toContain("No logo — set it in Site settings.");
  const quote = await ask<Quote>("POST", "/quotes", { quote_name: "Sentence", activity: "quote_funnel", verticals: ["finance"] }, 201);
  const funnel = quote.funnels[0]!;
  if (engine === "older") await markOlderEngine(db, funnel.public_id);
  const make = (name: string) => ask("POST", "/sections", { activity: "quote_funnel", vertical: "finance", section_name: name, headline_text: name,
    status: "active", content_json: { components: [next] } }, 201);
  const [first, second] = [await make("First"), await make("Second")];
  await ask("POST", `/quotes/${quote.public_id}/shared-page`, { sections: [{ section_id: first.id }] }, 201);
  await ask("PUT", "/variants/" + funnel.variants[0]!.public_id, { sections: [{ section_id: second.id }] });
  if (theme) {
    const made = await ask<{ item: { id: string } }>("POST", "/themes", { name: "Night", roles: { brand_primary: "#123456", accent: "#339966",
      page_bg: "#101820", card: "#262626", text: "#FFFFFF", success: "#0E7C3A", error: "#B23A2C" },
      typography: { headline_font: "Poppins", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } }, 201);
    await ask("PUT", `/funnels/${funnel.public_id}/theme`, { theme_json: { theme_id: made.item.id } });
  }
  if (template) db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE id = ?").run(JSON.stringify({ version: 1, template }), funnel.id);
  await ask("PUT", `/quotes/${quote.public_id}/activation/bare`, { enabled: true, slug: "sentence" });
  for (const [name, parts] of [["filled", filled], ["empty", empty]] as const) {
    // Straight into the store: a save refuses some of these empty parts, an older record may still hold them.
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id IN (?, ?)").run(JSON.stringify({ components: [...parts, next] }), first.id, second.id);
    const tenant = { ...bindings, DB: env(db).DB };
    tenant.DB.batch = (<T>(statements: D1PreparedStatement[]) => Promise.all(statements.map(q => q.all<T>()))) as never;
    const res = await app.request(`https://${host}/lg/sentence`, {}, tenant);
    expect(res.status, name).toBe(200);
    const page = await res.text();
    expect(page.match(/data-(component-type|lg-dyn)=/g)?.length, name + ": the parts are drawn").toBeGreaterThan(40);
    const text = page.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    expect(sentences.filter(sentence => text.includes(sentence)), name).toEqual([]);
  }
}, 60_000);
