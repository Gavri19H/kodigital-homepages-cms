import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { miniDocument } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { hasSnapshot, loadSellSnapshot } from "./helpers/sell-snapshot";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

describe.skipIf(!hasSnapshot || !hasSqlite)("P15 protected answers with equal stored literals", () => {
  const id = "lgs_01KY264C0XPBN5V7XY0MKZZG5Z";
  let db: SqliteDb;
  const read = () => (db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as { content_json: string }).content_json;
  beforeAll(() => { db = createDb(); loadSellSnapshot(db); });
  afterAll(() => db?.close());

  async function editor(path: string) {
    // The served editor contains dozens of unused entries and a large inline client.
    // Parse only the two exercised entries, then restore every actual script verbatim.
    const scripts: string[] = [];
    const markup = (await page(db, path))
      .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (_, start: string, body: string, end: string) => {
        scripts.push(body);
        return start + "/*p15-script:" + (scripts.length - 1) + "*/" + end;
      })
      .replace(/<div data-insp-entry="([^"]+)"[\s\S]*?(?=<div data-insp-entry=|<section aria-labelledby="lg-insp-changes-title">)/g,
        (entry, id: string) => id === "part-choice" || id === "existing-funnels" ? entry : "");
    const document = miniDocument(markup);
    // Entries dropped above can contain scripts, so restore each body by its own placeholder.
    document.querySelectorAll("script").forEach(el => {
      el.textContent = scripts[Number(/^\/\*p15-script:(\d+)\*\/$/.exec(el.textContent)![1])]!;
    });
    return document;
  }

  it.each(["value", "analytics_id"])("confirms just the selected row's %s and preserves cancellation, stale selection and original types", async key => {
    const original = read();
    db.prepare("SAVEPOINT p15_duplicate").run();
    try {
      // A boolean from an older answer table compares equal to the neighbouring text literal in the lock API.
      const content = JSON.parse(original);
      function visit(nodes: any[]): any {
        for (const node of nodes) {
          if (node.question_id === "q_mruk20kn_l4q4") return node;
          const child = visit(node.children || []); if (child) return child;
        }
      }
      const q = visit(content.components);
      expect(q.choices.slice(1).map((c: any) => [c.label, c.value])).toEqual([["No", "false"], ["Opening one soon", "false"]]);
      q.choices[2].value = false;
      db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(content), id);
      const before = read();
      const path = "/admin/leadgen/sections/" + id + "/edit?inspector=2";
      const document = await editor(path);
      const url = new URL(path, "https://studio.test");
      const location = { href: url.href, search: url.search, hash: url.hash };
      const writes: string[] = [];
      const fetch = (target: string, init?: RequestInit) => {
        if (init?.method && init.method !== "GET") writes.push(target);
        return admin.request(target, init, env(db));
      };
      const window = { location, fetch, innerWidth: 1280, innerHeight: 900, addEventListener() {} };
      const script = document.querySelectorAll("script").at(-1)!.textContent;
      const firstPaint = script.indexOf("  // --- first paint"); expect(firstPaint).toBeGreaterThan(0);
      // FULL-FK (ruling C-25): the page's widget chunk file runs first, as in the browser.
      const chunk = await servedWidgetChunk(document, env(db));
      const api = runInNewContext(chunk + "\n" + script.slice(0, firstPaint) + "\nreturn inspectorApi; }());", {
        document, window, location, fetch, URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
      });
      const existing = document.querySelector('[data-insp-entry="existing-funnels"]')!;
      const part = document.querySelector('[data-insp-entry="part-choice"]')!;
      function choose() {
        api.studio.select(null); api.screens.open("existing-funnels");
        const picker = existing.querySelector('[data-insp-widget-slot="r6-p15"] select');
        expect(picker, "the protected answer picker is exposed by the real editor").not.toBeNull();
        const name = key === "value" ? "Saved answer value" : "Analytics name";
        const option = picker!.querySelectorAll("option").find(n => n.textContent.includes(name) && n.textContent.includes("Opening one soon"));
        expect(option, "the names of both choices identify the protected field").toBeDefined();
        picker!.value = option!.value; picker!.fire("change");
        existing.querySelector('[data-insp-control="existing-funnels/protected/btns-2"]')!.querySelector("button")!.click();
      }
      const row = (index: number) => part.querySelectorAll('[data-insp-widget-slot="answers-table"] [data-choice-row]')[index]!;
      const input = (index: number) => row(index).querySelector('[data-choice-field="' + key + '"]')!;
      async function confirm() {
        await vi.waitFor(() => expect(row(2)?.querySelector("[data-insp-lock-confirm]")).toBeTruthy(), { timeout: 10_000 });
        return row(2).querySelector("[data-insp-lock-confirm]")!;
      }
      choose(); await confirm();
      expect(row(1).querySelector("[data-insp-lock-confirm]")).toBeNull();
      row(2).querySelector("[data-insp-lock-cancel]")!.click();
      expect(input(1).disabled && input(2).disabled).toBe(true);
      choose();
      const stale = await confirm(); api.studio.select(null); stale.click();
      choose(); (await confirm()).click();
      await vi.waitFor(() => expect(input(2).disabled).toBe(false));
      expect(input(1).disabled).toBe(true);
      expect(api.studio.selected().choices[2].value).toBe(false);
      expect(api.changes()).toEqual([]);
      expect(writes).toEqual([]);
      expect(read()).toBe(before);
    } finally { db.prepare("ROLLBACK TO p15_duplicate").run(); db.prepare("RELEASE p15_duplicate").run(); }
  }, 180_000);
});

