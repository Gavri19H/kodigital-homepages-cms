import { studioEvents } from "./helpers/mini-dom";
import { existsSync, readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderActivationPanel } from "../src/admin/leadgen/quotes-tabs/activation";
import type { ActivationBody } from "../src/admin/leadgen/quotes-tabs/shared";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { renderScreenHost, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env as makeEnv } from "./helpers/x06-a2-sqlite";

const directory = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const existing = "existing-funnels/";
const check = "fn-check/";
const locked = existing + "protected/locked-on-live-sections";
const preference = existing + "when-it-opens/show-where-each-setting-comes-from-theme-template-or-the-par";
const waiting = existing + "when-you-save/changes-waiting-to-save";
const controls = [
  locked, existing + "protected/btns-2", existing + "protected/asks-first", preference, waiting,
  check + "blocks/publishing-is-blocked-by", check + "blocks/payment-checks",
  check + "warnings/shown-but-publishing-is-allowed", check + "warnings/also-warned",
  check + "live-funnels/also-shown-before-publishing-a-live-funnel", check + "live-funnels/fix-one-click",
];
const quote = "lgq_01M99DB8M0K7Y53H7NS2S9TE17";
const section = "lgs_01M99DKY7H6JMJFNN00N5V23YD";
const root = { live: true, sectionPublicId: section, quoteId: 16 };
const html = renderInspectorV2(root, { entries: ["existing-funnels", "fn-check"] });

it.each(controls)("binds the catalogue row %s in the rendered inspector", id => {
  const row = html.match(new RegExp('<div [^>]*data-insp-control="' + id + '"[^>]*>'))?.[0];
  expect(row).toBeDefined();
  expect(row).not.toContain("data-insp-pending");
});

it("returns the board and A/B panels to their native tabs and remounts them when Templates reopens", () => {
  const prototype = MiniNode.prototype as MiniNode & { insertBefore?: (node: MiniNode, reference: MiniNode) => MiniNode };
  const original = prototype.insertBefore;
  prototype.insertBefore = function (node, reference) {
    node.parentNode?.removeChild(node);
    const index = this.childNodes.indexOf(reference);
    expect(index).toBeGreaterThanOrEqual(0);
    this.childNodes.splice(index, 0, node);
    node.parentNode = this;
    return node;
  };
  onTestFinished(() => { if (original) prototype.insertBefore = original; else delete prototype.insertBefore; });
  const document = miniDocument('<div id="lg-quote-editor"><div class="lg-qpanel" data-panel="builder"><div data-funnel-settings></div></div>'
    + '<div class="lg-qpanel" data-panel="ab"></div><div class="lg-qpanel active" data-insp-templates-host data-panel="templates">'
    + renderScreenHost(root, ["theme-colours"]) + '</div></div>');
  const host = document.querySelector("[data-insp-templates-host]")!;
  const board = document.querySelector('[data-panel="builder"]')!, ab = document.querySelector('[data-panel="ab"]')!;
  const editor = document.getElementById("lg-quote-editor");
  let tabChanged = () => {};
  class Observer {
    constructor(readonly callback: () => void) {}
    observe(target: unknown, options: { attributes?: boolean }) { if (target === host && options.attributes) tabChanged = this.callback; }
    disconnect() {}
  }
  const window = { customElements: { get: () => true }, location: { search: "?inspector=2&screen=fn-board" },
    addEventListener() {} } as any;
  runInNewContext(themeScreenClientScript("theme") + "\n;" + screenHostScript(false), {
    document, window, URLSearchParams, MutationObserver: Observer, setTimeout, clearTimeout,
    fetch: () => Promise.resolve(Response.json({})),
  });
  expect(board.closest('[data-insp-entry="fn-board"]')).not.toBeNull();
  window.__LG_INSPECTOR__.screens.open("fn-ab");
  expect(board.parentNode).toBe(editor);
  expect(ab.closest('[data-insp-entry="fn-ab"]')).not.toBeNull();
  host.className = "lg-qpanel";
  tabChanged();
  expect(ab.parentNode).toBe(editor);
  host.className = "lg-qpanel active";
  tabChanged();
  expect(ab.closest('[data-insp-entry="fn-ab"]')).not.toBeNull();
});

describe.skipIf(!existsSync(directory))("walk snapshot through the V2 editor", () => {
  const db = createDb();
  const env = makeEnv(db);
  const writes: string[] = [];
  function request(url: string, options: RequestInit = {}) {
    if (options.method && options.method !== "GET") writes.push(url);
    return admin.request(url, options, env);
  }
  beforeAll(() => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    (db.exec as (sql: string) => void)(snapshotToSql(fileURLToPath(directory)));
  });
  afterAll(() => { db.close(); vi.unstubAllGlobals(); });

  it("shows saved live answer identifiers and asks the existing lock before granting access", async () => {
    const stored = JSON.parse(readFileSync(new URL("leadgen_sections.json", directory), "utf8"))
      .find((row: { public_id: string }) => row.public_id === section);
    const content = JSON.parse(stored.content_json);
    const before = JSON.stringify(content);
    const document = miniDocument(html);
    // Design: PLAN-P07 WI-03. The switch for the setting sources is a developer tool: only the developer page keeps its row.
    document.documentElement.setAttribute("data-developer", "");
    const values = new Map<string, string>();
    const localStorage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
    const window = { location: { search: "?inspector=2" }, localStorage } as any;
    runInNewContext(inspectorClientScript(), { document, window, URLSearchParams, fetch: request });
    const inspector = window.__LG_INSPECTOR__;
    inspector.studio = { ...studioEvents, state: () => ({ public_id: section, content }), selected: () => null };
    inspector.records("section", { read: () => ({ public_id: section, content }) });
    inspector.populate("existing-funnels", {}, { owner: "screen" });
    const field = (id: string) => document.querySelector('[data-insp-control="' + id + '"]')!;
    expect(field(locked).textContent).toContain("absolutely");
    expect(field(existing + "protected/asks-first").textContent).toContain("Edit a copy");
    expect(field(waiting).textContent).toContain("Everything else");
    const unlock = vi.spyOn(inspector.lock, "unlock").mockResolvedValue(false);
    field(existing + "protected/btns-2").querySelector("button")!.click();
    expect(unlock).toHaveBeenCalledWith(expect.any(String), expect.any(String), expect.anything());
    const toggle = field(preference).querySelector("input")!;
    toggle.checked = true;
    toggle.fire("change");
    expect([...values]).toEqual([["lg-inspector-show-sources", "1"]]);
    expect(inspector.collectOwners()).toEqual([]);
    expect(JSON.stringify(content)).toBe(before);
  });

  it("opens all four catalogue screens on the real quote host and groups the activation verdict", async () => {
    const reply = await request("/api/admin/leadgen/quotes/" + quote + "/activation");
    expect(reply.status).toBe(200);
    const activation = await reply.json() as ActivationBody;
    const document = miniDocument('<div id="lg-quote-editor" data-quote-public-id="' + quote + '">'
      + renderActivationPanel(activation) + '<div data-insp-templates-host>'
      + renderScreenHost(root, ["theme-colours"]) + '</div></div>');
    const window = { location: { search: "?inspector=2&screen=fn-check" }, addEventListener() {} } as any;
    const context = { document, window, URLSearchParams, fetch: request, setTimeout, clearTimeout, Promise,
      MutationObserver: class { observe() {} disconnect() {} } };
    const script = themeScreenClientScript("theme");
    runInNewContext(script + "\n;" + screenHostScript(false), context);
    await nextTurn();
    for (const id of ["fn-board", "fn-ab", "fn-values", "fn-check"]) {
      expect(document.querySelector('[data-insp-screen="' + id + '"]'), id).not.toBeNull();
    }
    const panel = document.querySelector('[data-insp-entry="fn-check"]')!;
    expect(panel.hidden).toBe(false);
    const warnings = activation.activation_preflight?.problems?.filter(row => row.severity === "warning") ?? [];
    expect(warnings.length).toBeGreaterThan(0);
    const shown = panel.querySelector('[data-insp-control="' + check + 'warnings/shown-but-publishing-is-allowed"]')!;
    for (const warning of warnings) expect(shown.textContent).toContain(warning.message);
    // Pass a payment block and a timer warning through the same live preflight listener.
    const source = document.querySelector("#lg-preflight-panel")!;
    for (const [path, severity, message] of [
      ["payment_keys", "error", "Missing provider settings"],
      ["timer_waiting", "warning", "Waiting for a sale timer"],
    ] as const) {
      const issue = document.createElement("li");
      issue.setAttribute("data-problem-path", "activation.check." + path);
      issue.setAttribute("data-problem-severity", severity);
      issue.textContent = message;
      source.appendChild(issue);
    }
    window.__LG_INSPECTOR__.populate("fn-check", {}, { owner: "screen" }, true);
    await nextTurn();
    const group = (id: string) => panel.querySelector('[data-insp-control="' + check + id + '"]')!.textContent;
    for (const id of ["blocks/publishing-is-blocked-by", "blocks/payment-checks"]) {
      expect(group(id), id).toContain("Missing provider settings");
      expect(group(id), id).not.toContain("Waiting for a sale timer");
    }
    expect(group("warnings/also-warned")).toContain("Waiting for a sale timer");
    expect(group("warnings/also-warned")).not.toContain("Missing provider settings");
    const live = panel.querySelector('[data-insp-control="' + check + 'live-funnels/also-shown-before-publishing-a-live-funnel"]')!;
    expect(live.textContent).toContain("live funnel");
    expect(await window.__LG_INSPECTOR__.hostSave()).toMatchObject({ saved: [], failed: [] });
    expect(writes).toEqual([]);
  });

  it.each(["", "&quote_id=16"])("opens the actual themes for placements and rule-only funnel use (%s)", async query => {
    // Move an existing snapshot rule's section target locally. Its owning funnel has no placement of this section.
    const rule = db.prepare(`SELECT r.id, q.public_id AS quote, f.public_id AS funnel, v.public_id AS variant
      FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id=r.variant_id
      JOIN leadgen_funnels f ON f.id=v.funnel_id JOIN leadgen_quotes q ON q.id=f.quote_id
      WHERE r.id=5`).get() as { id: number; quote: string; funnel: string; variant: string };
    db.prepare("UPDATE leadgen_funnel_rules SET target_section_id=(SELECT id FROM leadgen_sections WHERE public_id=?) WHERE id=?").run(section, rule.id);
    try {
      const document = miniDocument('<nav data-insp-screens><button data-insp-screen="existing-funnels"></button></nav>' + html);
      const window = { location: { search: "?inspector=2" + query } } as any;
      runInNewContext(inspectorClientScript(), { document, window, URLSearchParams, fetch: request });
      window.__LG_INSPECTOR__.studio = { ...studioEvents, state: () => ({ public_id: section }) };
      const details = document.querySelector("nav details");
      expect(details).not.toBeNull();
      Object.assign(details!, { open: true }).fire("toggle");
      await vi.waitFor(() => expect(document.querySelector('select[aria-label="Funnel using this section"]')).not.toBeNull());
      const picker = document.querySelector('select[aria-label="Funnel using this section"]')!;
      const contexts = picker.querySelectorAll("option").map(option => {
        picker.value = option.value;
        picker.fire("change");
        const links = details!.querySelectorAll("a").map(a => new URL(a.getAttribute("href")!, "http://localhost"));
        expect(links.map(url => url.searchParams.get("screen"))).toEqual(["theme-colours", "theme-header", "theme-frame", "part-defaults"]);
        return [links[0]!.pathname.split("/")[4], links[0]!.searchParams.get("funnel"), links[0]!.searchParams.get("variant")];
      });
      expect(contexts).toContainEqual([quote, "lgf_01M99DB8M0ZESNZDQ0RWRCEPP4", "lgn_01M99DB8M0R6TJ3R8Q7C8YP40A"]);
      if (query) expect(contexts.every(([owner]) => owner === quote)).toBe(true);
      else expect(contexts).toContainEqual([rule.quote, rule.funnel, rule.variant]);
    } finally {
      db.prepare("UPDATE leadgen_funnel_rules SET target_section_id=NULL WHERE id=?").run(rule.id);
    }
  });

  it("creates the manual fix preference only on edit, rejects invalid values and leaves other quote settings byte-identical", async () => {
    const url = "/api/admin/leadgen/dyn/r6-p15/quotes/" + quote + "/check-preference";
    const rows = () => db.prepare("SELECT * FROM leadgen_dyn_quote_settings WHERE quote_id=16 ORDER BY area").all();
    const before = rows();
    const read = await request(url);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({});
    expect(rows()).toEqual(before);
    const patch = (body: unknown) => request(url, { method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify(body) });
    expect((await patch({ fix_mode: "automatic" })).status).toBe(400);
    expect((await patch({ fix_mode: "manual", extra: true })).status).toBe(400);
    expect(rows()).toEqual(before);
    expect((await patch({ fix_mode: "manual" })).status).toBe(200);
    expect(await (await request(url)).json()).toEqual({ fix_mode: "manual" });
    const after = rows() as { area: string }[];
    expect(after.filter(row => row.area !== "check_preferences")).toEqual(before);
    expect(after).toHaveLength(before.length + 1);
    db.prepare("UPDATE leadgen_dyn_quote_settings SET json=json_set(json,'$.other',42) WHERE quote_id=16 AND area='check_preferences'").run();
    expect((await patch({ fix_mode: null })).status).toBe(200);
    expect(await (await request(url)).json()).toEqual({});
    expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=16 AND area='check_preferences'").get()).toEqual({ json: '{"other":42}' });
  });
});
