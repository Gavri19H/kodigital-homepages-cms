// FULL-V2 (final review A4). The Chromium drives are in the evidence folder (B/R6/FIX-V2/scripts).
//  V2-3: the new editor's value picker is titled "Insert a value" (ruling C-30); the classic picker keeps its words.
//  V2-4: Scratch card › Saved as › Unlock… lists the routing rules that read the Saved as name, which the card records
//        as a visitor answer (l3/client/scratch.ts reveal(): recordAnswer(saved_as, true)).
// V2-1 (a deleted saved theme) is in inspector-engine-ext-studio-records / r5-b3-studio-preview-theme; V2-2 (the Themes
// page header at 375 px) is a layout fix proven in Chromium (B/R6/FIX-V2/themes-header-*.txt).
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CLASSIC_VAR_PICKER_SCRIPT, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });

type Node = { type: string; question_id: string; props?: Record<string, any>; children?: Node[]; [key: string]: unknown };
type Row = { id: number | string; public_id: string; section_name: string; content_json: string };

let db: SqliteDb;
beforeAll(() => {
  ensureDynamicRegistered();
  db = createDb();
});
afterAll(() => { db?.close(); vi.unstubAllGlobals(); });

// Deliver child insertions to observers in the same microtask order as the
// browser. The miniature document otherwise has no mutation notifications.
class MiniObserver {
  private targets = new Set<object>();
  constructor(private callback: (records: unknown[]) => void) {}
  observe(target: { appendChild?: (node: any) => any }, options: { childList?: boolean }) {
    if (!options.childList || !target.appendChild || this.targets.has(target)) return;
    this.targets.add(target);
    const append = target.appendChild.bind(target);
    target.appendChild = node => {
      const added = append(node);
      queueMicrotask(() => {
        if (this.targets.has(target)) this.callback([{ target, type:"childList", addedNodes:[added], removedNodes:[] }]);
      });
      return added;
    };
  }
  disconnect() { this.targets.clear(); }
  takeRecords() { return []; }
}

describe("V2-3: the new editor's value picker is titled Insert a value", () => {
  it("retitles the shared picker before it opens; the classic picker script keeps its words", async () => {
    // The classic editor's bytes: the shared picker script still says "Insert a variable" (dyn-x5-flag-off-bytes pins it).
    expect(CLASSIC_VAR_PICKER_SCRIPT).toContain("'Insert a variable'");
    expect(VAR_PICKER_SCRIPT).toContain("Insert a value");
    const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: ["part-text"] }));
    const fetch = vi.fn(async () => new Response(null, { status: 404 }));
    runInNewContext(inspectorClientScript(), { document, window: {matchMedia,MutationObserver:MiniObserver}, MutationObserver:MiniObserver, matchMedia, fetch });
    // The picker as dynamic/var-picker.ts init() builds it, and a "+ Value" button that opens it.
    const picker = document.createElement("dialog");
    picker.setAttribute("id", "lg-dyn-var-picker");
    picker.setAttribute("aria-label", "Insert a variable");
    const title = document.createElement("h2");
    title.textContent = "Insert a variable";
    picker.appendChild(title);
    const host = document.querySelector("[data-insp-root]")!;
    host.appendChild(picker);
    const button = document.createElement("button");
    button.setAttribute("data-dyn-var-target", "lg-text");
    host.appendChild(button);
    button.click();
    await Promise.resolve();
    expect(picker.getAttribute("aria-label")).toBe("Insert a value");
    expect(picker.querySelector("h2")!.textContent).toBe("Insert a value");
  });
});

describe("V2-4: Scratch card › Saved as › Unlock… lists the rules that read the Saved as name", () => {
  const sectionId = "lgs_00000000000000000000000125";
  const entry = "part-scratch";
  const savedAs = entry + "/action/saved-as";
  const name = "gift_revealed";
  let bindings: ReturnType<typeof env>;
  function scratchCard(): Node {
    const sections = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8")) as Row[];
    const row = sections.find(r => Number(r.id) === 125)!;
    let found: Node | undefined;
    (function walk(nodes: Node[]) {
      for (const node of nodes) { if (node.props?.dyn?.scratch) found = node; if (node.children) walk(node.children); }
    })((JSON.parse(row.content_json) as { components: Node[] }).components);
    // The stored card has no Saved as; this one records its reveal as gift_revealed.
    found!.props!.dyn.scratch.saved_as = name;
    return found!;
  }
  beforeAll(() => {
    addSite(db, "test", "Test", "finance");
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (125, ?, 'WF P2 scratch_gift', 'quote_funnel', 'finance', 'Scratch to get your gift!', ?)`)
      .run(sectionId, JSON.stringify({ components: [scratchCard()] }));
    for (const sql of [
      `INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
        VALUES (1, 'lgq_00000000000000000000000001', 'Walk-fit', 'quote_funnel', '["finance"]', 'active')`,
      "INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, 'lgf_00000000000000000000000001', 1, 'Main', 'active')",
      "INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, 'lgn_00000000000000000000000001', 1)",
      "INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (1, 'p', 1, 0)",
      "INSERT INTO leadgen_funnel_variant_sections (quote_id, page_id, section_id, position) VALUES (1, 1, 125, 0)",
      "INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('test', 1, 1)",
    ]) db.prepare(sql).run();
    const rule = db.prepare(`INSERT INTO leadgen_quote_routing_rules (public_id, quote_id, rule_name, conditions_json, conditions_hash, feed_name)
      VALUES (?, 1, ?, ?, ?, 'gifts')`);
    rule.run("lgqr_00000000000000000000000001", "Gift winners", JSON.stringify({ groups: [{ field: name, op: "eq", value: true }] }), "h1");
    rule.run("lgqr_00000000000000000000000002", "Other answer", JSON.stringify({ groups: [{ field: "plan", op: "eq", value: "family" }] }), "h2");
    bindings = env(db);
  });

  it("names the rule that reads gift_revealed and only that one", async () => {
    const response = await admin.request("/admin/leadgen/sections/" + sectionId + "/edit?inspector=2", {}, bindings);
    expect(response.status).toBe(200);
    const document = miniDocument(await response.text());
    const script = document.querySelectorAll("script").at(-1)!.textContent;
    const start = script.indexOf("  var dataEl =");
    const end = script.indexOf("  var componentSeeds =", start);
    expect(start).toBeGreaterThanOrEqual(0);
    // The Section view reads the shown titles on every selection (P07 M2): the page's own lookup, not a stand-in.
    const own = [["  function typeMeta(", "  // --- §6.1.3 undo/redo"], ["  function findBoundNode(", "  // The FIRST (top-most) unbound node"],
      ["  function walkTree(", "  function findRefIn("]].map(([from, to]) => {
      const at = script.indexOf(from!), stop = script.indexOf(to!, at);
      expect(at, from).toBeGreaterThanOrEqual(0);
      expect(stop, to).toBeGreaterThan(at);
      return script.slice(at, stop);
    }).join("\n");
    const viewport = Object.assign(new EventTarget(), { innerWidth: 1280, innerHeight: 900, matchMedia, MutationObserver: MiniObserver });
    const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, bindings));
    const chunk = await servedWidgetChunk(document, bindings);
    runInNewContext(`${chunk}
    (function () {
      ${script.slice(start, end)}
      ${own}
      function selectedNode() { return state.content.components[0]; }
      inspectorApi.select(selectedNode());
    }());`, { document, window: viewport, matchMedia, fetch, setTimeout, clearTimeout, MutationObserver: MiniObserver,
      selectComponent() {}, deleteSelectedWithUndo() {}, afterModelChange() {}, computeIssues() {}, studioMeta: { types: {} },
    });
    const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
    panel.querySelector('[data-insp-tab-btn="Content"]')!.click();
    const field = panel.querySelector(`[data-insp-control="${savedAs}"]`)!;
    expect(field.querySelector("input")!.value).toBe(name);
    expect(field.querySelector("input")!.disabled).toBe(true);
    field.querySelector("[data-insp-lock] button")!.click();
    await vi.waitFor(() => expect(field.querySelector("dialog[open]")).not.toBeNull());
    const dialog = field.querySelector("dialog[open]")!;
    expect(dialog.getAttribute("aria-label")).toBe("Unlock this field?");
    const items = dialog.querySelectorAll("li").map(li => li.textContent);
    expect(items).toEqual(["Routing rule · Gift winners"]);
    expect(dialog.querySelector("p")!.textContent).not.toContain("No offer maps");
  }, 30000);
});

function matchMedia(media:string) {
  const matches=[...media.matchAll(/(min|max)-width:\s*([\d.]+)px/g)].every(([,edge,n])=>
    edge==="min" ? 1280>=Number(n) : 1280<=Number(n))
  return Object.assign(new EventTarget(),{media,matches,onchange:null,addListener(){},removeListener(){}})
}
