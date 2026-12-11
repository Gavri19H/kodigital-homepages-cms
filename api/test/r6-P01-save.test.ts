import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import * as engine from "../src/admin/leadgen/inspector/engine";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page as editorPage, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";

// Shared machine under load: the real-editor harness needs more than the 5 s default.
vi.setConfig({ testTimeout: 120_000 });

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/", import.meta.url);
const render = engine.renderInspectorV2;
const walk = [
  [79, "q_mxdwrxrf_38u2", "part-choice"],
  [85, "q_mxdwzz9f_khjl", "part-picture-answers"],
] as const;

// Use the served editor, real routes, all migrations and the exact saved public IDs.
describe.skipIf(!existsSync(snapshot))("Walk section Save on both editor paths", () => {
  let sql: string;
  beforeAll(() => { sql = snapshotToSql(fileURLToPath(snapshot)); });
  afterAll(() => vi.restoreAllMocks());
  for (const [id, qid, entry] of walk) {
    it.each(["sections", "funnel"])("keeps section " + id + " byte-identical on untouched %s Save, then persists one default", async path => {
      const db = createDb() as SqliteDb & Pick<DatabaseSync, "exec">;
      const requests = new Set<Promise<Response>>();
      try {
        db.exec(sql);
        const readSection = () => db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(id) as {
          public_id: string; content_json: string; updated_at: string;
        };
        const original = readSection();
        const section = "/api/admin/leadgen/sections/" + original.public_id;
        const search = "?inspector=2" + (path === "funnel" ? "&quote_id=16" : "");
        const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: [entry] }));
        let html: string;
        try { html = await editorPage(db, "/admin/leadgen/sections/" + original.public_id + "/edit" + search); }
        finally { spy.mockRestore(); }
        const document = miniDocument(html);
        const patches: { path: string; body: Record<string, unknown>; status: number }[] = [];
        const handleRequest = async (url: string, init?: RequestInit) => {
          const method = init?.method ?? "GET";
          const body = init?.body && JSON.parse(String(init.body));
          const response = await call(db, method, url, body);
          if (method === "PATCH") patches.push({ path: url, body, status: response.status });
          return Response.json(response.json, { status: response.status });
        };
        const request = (url: string, init?: RequestInit) => {
          const pending = handleRequest(url, init);
          requests.add(pending);
          return pending.finally(() => requests.delete(pending));
        };
        const script = document.querySelectorAll("script").at(-1)!.textContent;
        const start = script.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')");
        const end = script.indexOf("  // --- first paint", start);
        expect(start).toBeGreaterThanOrEqual(0);
        expect(end).toBeGreaterThan(start);
        // FULL-FK (ruling C-25): the page's widget chunk file runs first, as in the browser.
        const chunk = await servedWidgetChunk(document, env(db));
        const select = runInNewContext(chunk + "\n" + script.slice(start, end) + `
          walkTree(state.content.components, 1, snapshotProviderValues);
          historyReset(); return selectComponent;
        }());`, {
          document, fetch: request, URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
          window: { location: { search, href: "https://studio.test/" + search }, addEventListener() {} },
        }) as (qid: string) => void;
        select(qid);
        const save = document.getElementById("lg-section-save")!;
        const writes = db.prepare("SELECT total_changes() AS writes");
        const before = writes.get();
        expect(save.disabled).toBe(true);
        save.click();
        await new Promise(resolve => setImmediate(resolve));
        expect(patches).toEqual([]);
        expect(writes.get()).toEqual(before);
        expect(readSection()).toEqual(original);

        const expected: LeadgenSectionContent = JSON.parse(original.content_json);
        const part = expected.components.find(node => node.question_id === qid)!;
        const answer = part.choices![1]!;
        const field = document.querySelector(`[data-insp-control="${entry}/content/pre-picked-answer"]`)!;
        expect(field.hasAttribute("data-insp-pending")).toBe(false);
        const picker = field.querySelector("select")!;
        const option = picker.querySelectorAll("option").find(item => item.textContent === answer.label)!;
        expect(option).toBeTruthy();
        picker.value = option.value;
        picker.fire("change");
        save.click();
        const confirm = document.querySelector("[data-insp-save-all]")!;
        await vi.waitFor(() => expect(patches.length || !confirm.hidden).toBeTruthy());
        if (!patches.length) confirm.click();
        await vi.waitFor(() => expect(patches).toHaveLength(1));
        part.props = { ...part.props, defaultValue: answer.value };
        expect(patches[0]).toMatchObject({ path: section, status: 200 });
        expect(Object.keys(patches[0]!.body)).toEqual(["content_json"]);
        expect(JSON.parse(readSection().content_json)).toEqual(expected);
      } finally {
        // Loading the using funnels can start a variable request after the first response.
        do {
          await Promise.allSettled(requests);
          await new Promise(resolve => setImmediate(resolve));
        } while (requests.size);
        db.close();
      }
    });
  }
});
