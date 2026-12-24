import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenFunnelRow, LeadgenFunnelVariantRow } from "../src/admin/leadgen/db-types";
import {
  applyFrameTemplateToFunnelHandler, createFrameTemplateHandler, getFunnelFrameHandler,
  listFrameTemplateRecordsHandler, putFunnelFrameHandler,
} from "../src/admin/leadgen/frame-handlers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/frame";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { effectiveFrame, validateFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { buildEnv } from "./helpers/admin-test-kit";
import { createLeadgenDb, d1FromSqlite, loadDatabaseSync } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const tab = renderTemplatesTabPanel(true, []);
const phoneGroup = '[data-phone-progress]';
const phoneChoice = (value: string) => phoneGroup + ' input[type="radio"][value="' + value + '"]';
const definition = inspectorWidgets().find(w => w.id === WIDGET_ID)!;
if (definition.source.kind !== "script") throw new Error("Missing frame widget");
const frameWidget = definition.source;

interface Widget {
  mount(slot: MiniNode): void;
  populate(record: StoredFrameConfig, slot: MiniNode): void;
  collect(record: StoredFrameConfig, slot: MiniNode): void;
}
function widget(record: StoredFrameConfig, markup = tab) {
  const document = miniDocument('<div id="frame-slot">' + markup + '</div>');
  const slot = document.getElementById("frame-slot")!;
  let impl!: Widget;
  const onInput = vi.fn();
  runInNewContext(frameWidget.script, { document, window: { __LG_INSPECTOR__: {
    widget(_id: string, w: Widget) { impl = w; }, onInput,
  } } });
  impl.mount(slot);
  impl.populate(record, slot);
  function collect() {
    const scratch = structuredClone(record);
    impl.collect(scratch, slot);
    const validation = validateFrameConfig(scratch);
    expect(validation.problems.filter(p => p.severity === "error")).toEqual([]);
    expect(validation.config).not.toBeNull();
    return scratch;
  }
  return { slot, collect, onInput };
}

function choose(root: MiniNode, selector: string) {
  const radio = root.querySelector(selector)!;
  expect(radio.disabled).toBe(false);
  for (const item of root.querySelectorAll('input[name="' + radio.getAttribute("name") + '"]')) item.checked = item === radio;
  radio.fire("change");
}

describe("Position on phones", () => {
  it.each(["Templates tab", "frame widget"])("collects the three Progress chips from the %s without changing desktop position", surface => {
    const record = { progress: { position: "above_unit" }, mobile: { logo_size: "s" } } as const;
    const ui = widget(record, surface === "Templates tab" ? tab : frameWidget.html());
    const group = ui.slot.querySelector(phoneGroup)!;
    expect(group.querySelector('[role="radiogroup"]')?.getAttribute("aria-label")).toBe("Position on phones");
    expect(group.querySelectorAll("label.lg-tpl2-seg-item").map(el => el.textContent))
      .toEqual(["Same", "Top of page", "Under the header"]);
    expect(ui.slot.querySelector(phoneChoice(""))?.checked).toBe(true);
    expect(ui.collect()).toEqual(record);
    expect(ui.onInput).not.toHaveBeenCalled();
    for (const value of ["top", "under_header"]) {
      choose(ui.slot, phoneChoice(value));
      const saved = ui.collect();
      expect(saved.mobile).toEqual({ ...record.mobile, progress_position: value });
      expect(saved.progress).toEqual(record.progress);
    }
    choose(ui.slot, phoneChoice(""));
    expect(ui.collect()).toEqual(record);
  });

  it.each(["above_unit", "in_card"] as const)("shows the stored %s and removes only that key on Same", value => {
    const record = { template: "minimal", version: 1, mobile: { progress_position: value, hide_footer: true } } as const;
    const ui = widget(record);
    const kept = ui.slot.querySelector("[data-phone-progress-kept]")!;
    expect(kept.hidden).toBe(false);
    expect(kept.textContent).toContain(value);
    expect(JSON.stringify(ui.collect())).toBe(JSON.stringify(record));
    expect(ui.onInput).not.toHaveBeenCalled();
    choose(ui.slot, phoneChoice(""));
    expect(ui.collect()).toEqual({ ...record, mobile: { hide_footer: true } });
    expect(kept.hidden).toBe(true);
  });
});

// Same real-Hono / migrated node:sqlite setup as leadgen-p8-m3-apply-template.
const DatabaseSync = loadDatabaseSync();
const app = new Hono<{ Bindings: Env }>()
  .get("/funnels/:id/frame", getFunnelFrameHandler)
  .put("/funnels/:id/frame", putFunnelFrameHandler)
  .post("/funnels/:id/apply-template", applyFrameTemplateToFunnelHandler)
  .get("/frame-template-records", listFrameTemplateRecordsHandler)
  .post("/frame-template-records", createFrameTemplateHandler);

async function fixture() {
  const db = createLeadgenDb(DatabaseSync!);
  const env = buildEnv(d1FromSqlite(db));
  async function request(method: string, path: string, body?: unknown) {
    const res = await app.request(path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, env);
    return { status: res.status, json: await res.json() as Record<string, unknown> };
  }
  const quote = mintPublicId("quote");
  db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, 'Quote', 'quote_funnel', '[]')").run(quote);
  const frame = { version: 1, template: "centered", header: { logo_align: "left" },
    mobile: { progress_position: "in_card", hide_footer: true } } as const;
  function addFunnel() {
    const pub = mintPublicId("funnel");
    db.prepare(`INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, frame_config_json, frame_template_id)
      SELECT ?, id, 'Funnel', 'active', ?, 1 FROM leadgen_quotes WHERE public_id = ?`).run(pub, JSON.stringify(frame), quote);
    return pub;
  }
  function addVariant(funnel: string, label: string) {
    const pub = mintPublicId("funnel_variant");
    db.prepare(`INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, frame_overrides_json)
      SELECT ?, id, ?, ? FROM leadgen_funnels WHERE public_id = ?`)
      .run(pub, label, JSON.stringify({ background: { style: "flat" } }), funnel);
    return pub;
  }
  const funnel = addFunnel();
  const sibling = addVariant(funnel, "A");
  const variant = addVariant(funnel, "B");
  const foreign = addVariant(addFunnel(), "A");
  const created = await request("POST", "/frame-template-records", { name: "Saved dots", frame_json: {
    progress: { style: "dots" }, header: { logo_align: "right" }, background: { style: "brand_gradient" },
  } });
  expect(created.status).toBe(201);
  const template = Number(created.json.id);
  const path = "/funnels/" + funnel + "/apply-template";
  const scoped = { scope: "variant", variant_id: variant, template_id: template };
  function rows() {
    return {
      funnels: db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as LeadgenFunnelRow[],
      variants: db.prepare("SELECT * FROM leadgen_funnel_variants ORDER BY id").all() as LeadgenFunnelVariantRow[],
      templates: db.prepare("SELECT * FROM leadgen_frame_templates ORDER BY id").all(),
    };
  }
  function writes() { return (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n; }
  return { db, env, request, path, scoped, template, templatePublic: String(created.json.public_id),
    quote, funnel, sibling, variant, foreign, frame, rows, writes };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

// Provide the native form accessors used by the two shipped quote-editor scripts.
const formProperties: PropertyDescriptorMap = {
  firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
  options: { get(this: MiniNode) { return this.querySelectorAll("option"); } },
  type: {
    get(this: MiniNode) { return this.getAttribute("type") ?? ""; },
    set(this: MiniNode, value: string) { this.setAttribute("type", value); },
  },
  dispatchEvent: { value(this: MiniNode, event: Event) { this.fire(event.type); } },
};

async function editor(h: Fixture, tabStorage = new Map<string, string>()) {
  const boot = { funnel_public_id: h.funnel, selected_variant: h.variant, selected_variant_is_control: false,
    frame: (await h.request("GET", "/funnels/" + h.funnel + "/frame")).json };
  const document = miniDocument('<html><head></head><body><div id="lg-quote-editor" data-variant-public-id="' + h.variant + '">'
    + tab + '<button id="lg-variant-save">Save</button></div><script id="lg-quote-data" type="application/json">'
    + JSON.stringify(boot) + '</script></body></html>');
  const requests: Record<string, unknown>[] = [];
  async function fetch(url: string, init: RequestInit) {
    const path = url.slice("/api/admin/leadgen".length);
    if (path === h.path) requests.push(JSON.parse(String(init.body)));
    if (path === h.path || path.endsWith("/frame") || path === "/frame-template-records") {
      return app.request(path, init, h.env);
    }
    return Response.json({});
  }
  const sessionStorage = { getItem: (key: string) => tabStorage.get(key) ?? null,
    setItem(key: string, value: string) { tabStorage.set(key, value); }, removeItem(key: string) { tabStorage.delete(key); } };
  const window = { Event, sessionStorage, location: { hash: "", reload: vi.fn() }, setTimeout: () => 1, clearTimeout() {}, addEventListener() {} };
  const context = { document, window, fetch, setTimeout: window.setTimeout };
  runInNewContext(QUOTE_EDITOR_SCRIPT, context);
  runInNewContext(document.querySelector('[data-panel="templates"] script')!.textContent, context);
  await settle();
  const field = (selector: string) => document.querySelector(selector)!;
  return { root: document.root, field, requests, reload: window.location.reload,
    pickTemplate() { field('[data-apply-choice="' + h.templatePublic + '"]').click(); } };
}

describe.skipIf(!DatabaseSync)("saved page template scope", () => {
  let h: Fixture;
  beforeAll(() => {
    for (const [name, descriptor] of Object.entries(formProperties)) {
      Object.defineProperty(MiniNode.prototype, name, { configurable: true, ...descriptor });
    }
  });
  afterAll(() => { for (const name of Object.keys(formProperties)) Reflect.deleteProperty(MiniNode.prototype, name); });
  beforeEach(async () => { h = await fixture(); });
  afterEach(() => { h.db.close(); });

  it("previews the selected version's actual layout, then changes exactly its pointer and content version", async () => {
    const before = h.rows();
    const writes = h.writes();
    const preview = await h.request("POST", h.path, { ...h.scoped, dry_run: true });
    expect(preview.status).toBe(200);
    expect(preview.json).toMatchObject({ scope: "variant", applied: false, variant_id: h.variant,
      changes: [{ path: "progress.style", from: "bar", to: "dots" }], replaced_customisations: [] });
    expect(h.writes()).toBe(writes);
    const result = await h.request("POST", h.path, h.scoped);
    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({ scope: "variant", applied: true, bumped_variants: 1,
      confirmations: preview.json.confirmations, changes: preview.json.changes });
    expect(h.rows()).toEqual({ ...before, variants: before.variants.map(row => row.public_id === h.variant
      ? { ...row, frame_template_id: h.template, content_version: row.content_version + 1 } : row) });
    expect(h.writes()).toBe(writes + 1);
    const repeat = await h.request("POST", h.path, h.scoped);
    expect(repeat.json).toMatchObject({ scope: "variant", applied: false, bumped_variants: 0, changes: [] });
    expect(h.writes()).toBe(writes + 1);
  });

  it("two concurrent confirmations of the same version change one row once", async () => {
    const writes = h.writes();
    const responses = await Promise.all([h.request("POST", h.path, h.scoped), h.request("POST", h.path, h.scoped)]);
    expect(responses.map(r => r.status)).toEqual([200, 200]);
    expect(responses.map(r => r.json.bumped_variants).sort()).toEqual([0, 1]);
    expect(h.writes()).toBe(writes + 1);
  });

  it("rejects a foreign, missing or numeric version on both preview and confirm", async () => {
    const before = h.rows();
    const writes = h.writes();
    for (const variant_id of [h.foreign, undefined, before.variants[0]!.id]) {
      for (const dry_run of [true, false]) {
        const res = await h.request("POST", h.path, { ...h.scoped, variant_id, dry_run });
        expect(res).toEqual({ status: 400, json: { error: "Choose a version that belongs to this funnel." } });
      }
    }
    expect(h.rows()).toEqual(before);
    expect(h.writes()).toBe(writes);
  });

  it("clears a version pointer back to the inherited layout", async () => {
    await h.request("POST", h.path, h.scoped);
    const before = h.rows();
    const clear = { ...h.scoped, template_id: null };
    const preview = await h.request("POST", h.path + "?dry_run=1", clear);
    expect(preview.json.changes).toEqual([{ path: "progress.style", from: "dots", to: "bar" }]);
    expect(h.rows()).toEqual(before);
    expect((await h.request("POST", h.path, clear)).json).toMatchObject({ scope: "variant", bumped_variants: 1 });
    expect(h.rows()).toEqual({ ...before, variants: before.variants.map(row => row.public_id === h.variant
      ? { ...row, frame_template_id: null, content_version: row.content_version + 1 } : row) });
  });

  it("omitting scope keeps the funnel-wide preview, reconciliation, response keys and active-version bumps", async () => {
    const before = h.rows();
    const body = { template_id: h.template };
    const preview = await h.request("POST", h.path, { ...body, dry_run: true });
    expect(Object.keys(preview.json)).toEqual(["funnel_id", "frame_template_id", "applied", "changes", "replaced_customisations", "confirmations"]);
    expect(h.rows()).toEqual(before);
    const applied = await h.request("POST", h.path, body);
    expect(Object.keys(applied.json)).toEqual(["funnel_id", "frame_template_id", "bumped_variants", "applied", "materialised",
      "changes", "replaced_customisations", "confirmations", "funnel"]);
    expect(applied.json).toMatchObject({ funnel_id: h.funnel, frame_template_id: h.template, bumped_variants: 2,
      applied: true, materialised: true, changes: preview.json.changes, confirmations: preview.json.confirmations });
    const after = h.rows();
    const funnel = after.funnels.find(f => f.public_id === h.funnel)!;
    expect(funnel.frame_template_id).toBe(h.template);
    expect(funnel.frame_config_json).not.toBe(JSON.stringify(h.frame));
    expect(after.variants).toEqual(before.variants.map(row => row.funnel_id === funnel.id
      ? { ...row, content_version: row.content_version + 1 } : row));
    expect(after.templates).toEqual(before.templates);
  });

  it.each(["variant", "funnel"])("both dialog requests use the chosen %s scope", async scope => {
    const ui = await editor(h);
    ui.field("#lg-tpl-apply-btn").click();
    const group = ui.field("#lg-tpl-apply-variant").closest('[role="radiogroup"]')!;
    expect(group.getAttribute("aria-label")).toBe("Apply to");
    expect(group.querySelectorAll("label").map(el => el.textContent))
      .toEqual(["This version only", "All versions of this funnel"]);
    expect(ui.field("#lg-tpl-apply-variant").checked).toBe(true);
    if (scope === "funnel") choose(ui.root, "#lg-tpl-apply-all");
    const body = scope === "variant" ? h.scoped : { template_id: h.template };
    const writes = h.writes();
    ui.pickTemplate();
    await settle();
    expect(ui.requests).toEqual([{ ...body, dry_run: true }]);
    expect(h.writes()).toBe(writes);
    expect(ui.field("#lg-tpl-apply-confirm-list").textContent).toContain(scope === "variant" ? "this version" : "this funnel");
    ui.field("#lg-tpl-apply-confirm-btn").click();
    await settle();
    expect(ui.requests).toEqual([{ ...body, dry_run: true }, body]);
    expect(ui.reload).toHaveBeenCalledOnce();
  });

  it("names the looks before the press, offers Undo once after the reload, and Undo brings them back", async () => {
    await markNewerEngine(h.db, h.funnel);
    h.db.prepare("UPDATE leadgen_frame_templates SET frame_json = json_set(frame_json, '$.progress.thickness', 's') WHERE name = 'Saved dots'").run();
    await h.request("PUT", "/funnels/" + h.funnel + "/frame", { frame_config_json: { ...h.frame, progress: { thickness: "l" } } });
    const stored = () => {
      const row = h.rows().funnels.find(f => f.public_id === h.funnel)!;
      return [row.frame_template_id, row.frame_config_json, JSON.parse(row.theme_json!)];
    };
    const before = stored(), storage = new Map<string, string>();
    expect(before[2].looks.progress_track).toBeDefined();
    let ui = await editor(h, storage);
    expect(ui.root.querySelector("#lg-tpl-apply-undo-btn")).toBeNull();
    ui.field("#lg-tpl-apply-btn").click();
    choose(ui.root, "#lg-tpl-apply-all");
    ui.pickTemplate();
    await settle();
    expect(ui.field("#lg-tpl-apply-confirm-list").textContent)
      .toContain("It replaces looks you set: Header alignment, Progress thickness. Undo brings them back.");
    expect(stored()).toEqual(before);
    ui.field("#lg-tpl-apply-confirm-btn").click();
    await vi.waitFor(() => expect(ui.reload, ui.root.querySelector("#lg-tpl-apply-error")?.textContent).toHaveBeenCalledOnce());
    expect(stored()[2].looks?.progress_track).toBeUndefined();

    ui = await editor(h, storage); // the reloaded page
    expect(ui.field("#lg-tpl-apply-undo-btn").closest('[role="status"]')!.textContent).toBe("Template applied. Undo");
    expect((await editor(h, storage)).root.querySelector("#lg-tpl-apply-undo-btn"), "only once").toBeNull();
    ui.field("#lg-tpl-apply-undo-btn").click();
    await vi.waitFor(() => expect(ui.reload, ui.root.querySelector("#lg-tpl-apply-error")?.textContent).toHaveBeenCalledOnce());
    expect(stored()).toEqual(before);
  });

  it("changing scope discards a pending preview before confirmation", async () => {
    const ui = await editor(h);
    ui.field("#lg-tpl-apply-btn").click();
    ui.pickTemplate();
    choose(ui.root, "#lg-tpl-apply-all");
    await settle();
    expect(ui.field('[data-apply-state="confirm"]').classList.contains("lg-hidden")).toBe(true);
    ui.field("#lg-tpl-apply-confirm-btn").click();
    expect(ui.requests).toEqual([{ ...h.scoped, dry_run: true }]);
  });

  it("the quote editor saves Same as an absent key and leaves an untouched legacy value alone", async () => {
    const writes = h.writes();
    const ui = await editor(h);
    expect(ui.field("[data-phone-progress-kept]").textContent).toContain("in_card");
    ui.field("#lg-variant-save").click();
    await settle();
    expect(h.writes()).toBe(writes);
    choose(ui.root, phoneChoice(""));
    ui.field("#lg-variant-save").click();
    await settle();
    const row = h.rows().funnels.find(f => f.public_id === h.funnel)!;
    const stored = JSON.parse(row.frame_config_json!);
    expect(stored).toEqual({ ...h.frame, mobile: { hide_footer: true } });
    expect(validateFrameConfig(stored).config).not.toBeNull();
    expect(effectiveFrame(stored).frame.mobile.progress_position).toBeUndefined();
  });
});
