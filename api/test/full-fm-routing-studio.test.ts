// FULL-FM: fn-routing ("Who sees which funnel") in the Studio. Its rows are drawn by the quote editor's routing-rules
// rail, which before this change existed only on the quote editor page: the binding was a part's block (no owner →
// "part"), so the Studio (a screen with no part) showed "Not available on this page." on every row. Now:
//   - the binding belongs to the open section (owner "section", always provided by the Studio) and asks for the rail
//     (config.rail), owning no path (an untouched Save writes nothing);
//   - GET /admin/leadgen/quotes/:id/routing-rail serves the SAME renderQuoteRulesRail markup the quote editor draws,
//     with the stored rules; GET /admin/leadgen/rules-builder.js serves the condition builder the rule window mounts;
//   - the funnel-routing widget draws that rail for the funnel in view / the section's funnels (C-9).
import { Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import { mintPublicId } from "../src/leadgen/ids";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)) as Record<string, {
  kind: string; widget?: string; owner?: string; owns?: readonly string[]; covers?: readonly string[]; config?: Record<string, unknown>;
}>;

describe("fn-routing binding", () => {
  const rail = bindings["fn-routing/rule/routing-rules"]!;
  it("belongs to the open section, asks for the rail and owns no path", () => {
    expect(rail.kind).toBe("widget");
    expect(rail.widget).toBe("funnel-routing");
    expect(rail.owner).toBe("section");
    expect(rail.config).toEqual({ selector: "[data-rules-rail]", rail: true });
    expect(rail.owns).toEqual([]);
    expect(rail.covers!.filter(id => id.startsWith("fn-routing/")).length).toBe(19); // the 19 routing-rule rows
  });

  it("the widget script draws the rail in the Studio (fragment + builder + the rail's own island)", () => {
    const board = inspectorWidgets().find(widget => widget.id === "funnel-board")!;
    const script = (board.source as { script: string }).script;
    // Parse only (never run): a syntax error here would stop every inspector widget on the page.
    expect(() => new Script("(function () {" + script + "\n})")).not.toThrow();
    expect(script).toContain("ctx.config && ctx.config.rail && !document.getElementById('lg-quote-editor')");
    expect(script).toContain("'/admin/leadgen/quotes/' + encodeURIComponent(quote) + '/routing-rail'");
    expect(script).toContain("script.src = '/admin/leadgen/rules-builder.js'");
    expect(script).toMatch(/host\.appendChild\(holder\.firstChild\);[\s\S]*bindFreshRail\(\);/);
  });
});

describe("rail routes", () => {
  let db: SqliteDb;
  let quote: string;
  beforeEach(() => {
    db = createDb();
    quote = mintPublicId("quote");
    db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status) VALUES (?, 'SMB Loans', 'quote_funnel', '[\"life\"]', 'active')").run(quote);
    const quoteId = (db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote) as { id: number }).id;
    db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, display_order) VALUES (?, ?, 'Main', 'active', 0)")
      .run(mintPublicId("funnel"), quoteId);
    db.prepare(`INSERT INTO leadgen_quote_routing_rules (public_id, quote_id, rule_name, priority, status, conditions_json, conditions_hash, feed_name)
      VALUES (?, ?, 'Fundera Only', 2, 'active', ?, 'h', 'fundera')`)
      .run(mintPublicId("quote_routing_rule"), quoteId, JSON.stringify({ groups: [{ field: "utm_source", op: "eq", value: "fundera" }] }));
  });
  afterEach(() => db.close());

  it("GET /admin/leadgen/quotes/:id/routing-rail serves the quote editor's rail with the stored rules", async () => {
    const res = await admin.request(`/admin/leadgen/quotes/${quote}/routing-rail`, { method: "GET" }, env(db));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html.startsWith(`<div class="lg-qr-rail" id="lg-qr-rail" data-pin="8.2-rules-rail" data-quote-public-id="${quote}">`)).toBe(true);
    expect(html).toContain("Fundera Only");
    expect(html).toContain('id="lg-qr-modal"');
    expect(html).toContain('<script id="lg-qr-data" type="application/json">');
    expect(html).not.toContain("<html");
  });

  it("an unknown funnel is a 404", async () => {
    const res = await admin.request("/admin/leadgen/quotes/lgq_unknown/routing-rail", { method: "GET" }, env(db));
    expect(res.status).toBe(404);
  });

  it("GET /admin/leadgen/rules-builder.js serves the condition builder", async () => {
    const res = await admin.request("/admin/leadgen/rules-builder.js", { method: "GET" }, env(db));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/javascript/);
    expect(await res.text()).toBe(RULES_BUILDER_SCRIPT);
  });
});
