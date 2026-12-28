import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { load, pendingChanges } from "../src/admin/leadgen/inspector/binder";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { supportQuestions } from "./helpers/s0-mini-question";
import { miniDocument, MiniNode, type MiniParentNode, type MiniEvent } from "./helpers/mini-dom";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
// local-only proof: production-copy data is not committed
const liveCopyIt = it.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1");
const api = "/api/admin/leadgen";
type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: (Entity & { variants: Entity[] })[] };
type Client = { studio: { select(id: string): void }; changes(): { path: string }[] };
type Fetch = (path: string, init?: RequestInit) => Promise<Response>;
let db: SqliteDb & Pick<DatabaseSync, "exec">;
let read: Fetch;

function* allParts(parts: LeadgenComponentNode[]): Generator<LeadgenComponentNode> {
  for (const part of parts) {
    yield part;
    if (part.children) yield* allParts(part.children);
  }
}

beforeAll(() => {
  // The legacy widget adapter replaces its mirrored inputs during real first paint.
  Object.assign(MiniNode.prototype, {
    replaceChild(this: MiniNode, next: MiniNode, old: MiniNode) {
      next.parentNode?.removeChild(next);
      const index = this.childNodes.indexOf(old);
      if (index < 0) throw new Error("Missing child");
      this.childNodes[index] = next;
      next.parentNode = this;
      old.parentNode = null;
      return old;
    },
  });
});
afterAll(() => { Reflect.deleteProperty(MiniNode.prototype, "replaceChild"); });
beforeEach(() => {
  db = createDb() as typeof db;
  const bindings = env(db);
  Object.assign(bindings.MEDIA, { get: async () => null });
  read = async (path, init) => admin.request(path, init, bindings);
  // Keep every panel the loaded tree can open, including nested parts.
  const render = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => {
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(ctx.sectionPublicId) as { content_json: string };
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    const entries = [...allParts(content.components)].map(node => engine.entryForNode(node)).filter(id => id !== null);
    entries.push("section-settings"); // WI-10a: the section's own fields stand in this panel's Content tab
    return render(ctx, { entries: [...new Set(entries)] });
  });
});
afterEach(() => { vi.restoreAllMocks(); db.close(); });

async function write<T = Entity>(path: string, body: unknown, method = "POST") {
  const res = await read(api + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  expect(res.ok, path + " " + text.slice(0, 300)).toBe(true);
  return JSON.parse(text) as T;
}
const parts = [{ type: "TwoButtonYesNo", question_id: "insured", question_key: "insured", internal_field: "insured", answer_type: "boolean" },
  { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }];
function section(name: string) {
  return write("/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
    content_json: { components: parts } });
}
async function placement(name: string, shared: Entity, placed: Entity, live = true) {
  const q = await write<Quote>("/quotes", { quote_name: name, funnel_name: name, activity: "quote_funnel", verticals: ["finance"] });
  const f = q.funnels[0]!, v = f.variants[0]!;
  await write("/quotes/" + q.id + "/shared-page", { sections: [{ section_id: shared.id }] }, "PUT");
  await write("/variants/" + v.id, { sections: [{ section_id: placed.id }] }, "PUT");
  if (live) await write("/quotes/" + q.id + "/activation/main", { enabled: true, slug: "quote-" + q.id }, "PUT");
  return { q, f, v };
}
function region(text: string, start: string, end: string) {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio region " + start);
  return text.slice(from, to);
}

async function open(id: string, transport = read) {
  const reply = await read("/admin/leadgen/sections/" + id + "/edit?inspector=2");
  expect(reply.status).toBe(200);
  const html = await reply.text();
  const script = SECTION_STUDIO_SCRIPT;
  // Use the actual form, V2 inspector, data, and boot-time Save listeners.
  // Preview iframes, the library and the check panel have independent requests.
  const document = miniDocument("<body>" +
    // T230 initializes both Maps notices when the inspector boots.
    '<div data-studio-maps-banner hidden role="status"></div><div data-studio-maps-job-risk-banner hidden role="status"></div>' +
    region(html, '<div class="studio-topbar"', '<div class="builder-grid">') +
    region(html, "<div data-insp-legacy hidden>", '<div class="lg-insp" data-insp-root') +
    region(html, '<div class="lg-insp" data-insp-root', '<script type="application/json" id="lg-inspector-bootstrap">') +
    ["lg-inspector-bootstrap", "lg-section-data", "lg-studio-meta"].map(key => {
      const tag = '<script type="application/json" id="' + key + '">';
      return region(html, tag, "</script>") + "</script>";
    }).join("") + '<p id="lg-section-error" hidden></p></body>');
  // Design: approved prototype #v-studio, inspector of the picked "Section" (tools/p10/checklists/D-06-section-timing.json): the section's
  // own fields stand in Section › Content, inside the inspector; the always open "Section details" form is gone (PLAN-P07 WI-10a).
  for (const key of ["activity", "vertical", "headline", "subheadline"]) {
    expect(document.getElementById("lg-section-" + key)?.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"), key + " stands in Section › Content").toBe("Content");
  }
  supportQuestions(document);
  Object.assign(document, { activeElement: document.body });
  for (const panel of document.querySelectorAll("[data-insp-entry]")) {
    Object.assign(panel, { contains: (node: typeof panel) => node === panel || panel.all().includes(node) });
  }
  // T343.1 temporarily replaces the live notice with a strip while the question is open.
  function replaceWith(this: MiniNode, next: MiniNode) {
    Object.assign(next, { replaceWith });
    (this.parentNode as MiniParentNode).replaceChild(next, this);
  }
  Object.assign(document.querySelector("[data-insp-live-notice]")!, { replaceWith });
  const save = document.getElementById("lg-section-save")!;
  // mini-dom bubbles only. A native target implements the Save capture listener's cancellation.
  const clicks = new EventTarget();
  save.addEventListener = (type, fn, capture = false) => clicks.addEventListener(type, fn as unknown as EventListener, capture);
  save.click = () => {
    const event = new Event("click", { cancelable: true });
    if (!save.disabled) clicks.dispatchEvent(event);
    return event as unknown as MiniEvent;
  };
  const fetch = vi.fn(transport);
  const location = { search: "?inspector=2", hash: "", href: "", reload: vi.fn() };
  const window = { location, addEventListener() {} };
  const { ready, client } = runInNewContext(region(script, "(function () {\n  var dataEl =", "  studioBooted = true;") +
    "return { ready: loadUsage(), client: inspectorApi }; }());", {
    document, window, URL, URLSearchParams, fetch, setTimeout: vi.fn(), clearTimeout: vi.fn(),
  }) as { ready: Promise<void>; client: Client };
  const el = (selector: string) => document.querySelector(selector)!;
  const field = (selector: string, value: string) => {
    const input = el(selector);
    input.value = value;
    input.fire("input");
  };
  const writes = () => fetch.mock.calls.filter(([, init]) => init?.method && init.method !== "GET")
    .map(([path, init]) => ({ path, method: init!.method, body: JSON.parse(String(init!.body)) as Record<string, unknown> }));
  return { ready: ready.then(() => new Promise<void>(resolve => setImmediate(resolve))), client, document, save, fetch, location, el, field, writes };
}

liveCopyIt("sends zero requests for Save on every section in the W0 copy", async () => {
  db.exec(snapshotToSql(fileURLToPath(copy)));
  const rows: (Entity & { content_json: string })[] = JSON.parse(readFileSync(new URL("sections.json", copy), "utf8"));
  const writesBefore = db.prepare("SELECT total_changes() AS n").get();
  const bindings = Object.assign({}, ...SPEC_FILES.map(spec => spec.bindings));
  let live = 0;
  for (const row of rows) {
    const ui = await open(row.public_id);
    await ui.ready;
    // INT-M18b ruling: an untouched Save is disabled and the status line stays quiet.
    expect(ui.save.disabled, row.public_id).toBe(true);
    expect(ui.el("[data-insp-save-status]").textContent, row.public_id).toBe("");
    expect(ui.el("[data-insp-save-status]").hidden, row.public_id).toBe(true);
    const used = !ui.el("[data-insp-live-notice]").hidden;
    if (used) live++;
    // An untouched binder must never read an input or run a widget on the saved content.
    const unexpected = () => { throw new Error("Read an untouched control"); };
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    for (const part of allParts(content.components)) {
      expect(pendingChanges(load(part, { live: used }), bindings, unexpected, unexpected)).toEqual([]);
    }
    ui.fetch.mockClear();
    expect(ui.client.changes(), row.public_id).toEqual([]);
    expect(ui.save.getAttribute("aria-disabled")).toBe("true");
    ui.save.click();
    expect(ui.el("[data-insp-save-status]").textContent).toBe("");
    expect(ui.fetch.mock.calls, row.public_id).toEqual([]);
  }
  expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(writesBefore);
  console.info("W0 rows opened:", rows.length, "used by live funnels:", live, "Save requests:", 0);
}, 120_000);

it("drops a reverted header edit and sends only the changed headline in one PATCH", async () => {
  const s = await section("Coverage");
  const version = db.prepare("SELECT section_mapping_version FROM leadgen_sections WHERE id=?").get(s.id);
  const ui = await open(s.public_id);
  await ui.ready;
  ui.fetch.mockClear();
  ui.field("#lg-section-headline", "Different");
  expect(ui.save.getAttribute("aria-disabled")).toBe("false");
  ui.field("#lg-section-headline", "Coverage");
  ui.save.click();
  expect(ui.el("[data-studio-dirty-indicator]").getAttribute("data-dirty")).toBe("false");
  expect(ui.fetch).not.toHaveBeenCalled();
  ui.field("#lg-section-headline", "New headline");
  ui.save.click();
  await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
  expect(ui.writes()).toEqual([{ method: "PATCH", path: api + "/sections/" + s.public_id, body: { headline_text: "New headline" } }]);
  expect(db.prepare("SELECT headline_text, section_mapping_version FROM leadgen_sections WHERE id=?").get(s.id))
    .toEqual({ ...version as object, headline_text: "New headline" });
  ui.fetch.mockClear();
  ui.save.click();
  expect(ui.fetch).not.toHaveBeenCalled();
});

it("saves a part edited on a previously opened panel and acknowledges the submitted content", async () => {
  const s = await section("Questions");
  const ui = await open(s.public_id);
  await ui.ready;
  ui.fetch.mockClear();
  ui.client.studio.select("next");
  ui.field('[data-insp-control="part-button/content/label"] [data-insp-input]', "See prices");
  ui.client.studio.select("insured");
  expect(ui.client.changes().map(change => change.path)).toEqual(["props.label"]);
  ui.save.click();
  await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
  const saved = ui.writes();
  expect(saved).toHaveLength(1);
  expect(Object.keys(saved[0]!.body)).toEqual(["content_json"]);
  const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(s.id) as { content_json: string };
  expect(JSON.parse(row.content_json).components[1].props.label).toBe("See prices");
  expect(ui.client.changes()).toEqual([]);
  ui.fetch.mockClear();
  ui.save.click();
  expect(ui.fetch).not.toHaveBeenCalled();
});

it("keeps a newer part edit pending when the previous PATCH completes", async () => {
  const s = await section("Coverage");
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const ui = await open(s.public_id, async (path, init) => {
    const response = await read(path, init);
    if (init?.method === "PATCH") await hold;
    return response;
  });
  await ui.ready;
  ui.fetch.mockClear();
  ui.client.studio.select("next");
  const input = '[data-insp-control="part-button/content/label"] [data-insp-input]';
  ui.field(input, "See prices");
  ui.save.click();
  ui.field(input, "Continue");
  release();
  await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
  expect(ui.location.href).toBe("");
  expect(ui.client.changes().map(change => change.path)).toEqual(["props.label"]);
  ui.save.click();
  await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
  expect(ui.writes().map(request => JSON.parse(String(request.body.content_json)).components[1].props.label))
    .toEqual(["See prices", "Continue"]);
  expect(ui.client.changes()).toEqual([]);
});

liveCopyIt("sends the mapping widget's removed edge and released offer without rewriting section content", async () => {
  db.exec(snapshotToSql(fileURLToPath(copy)));
  const id = "lgs_01M86V8689SK78Z35AD9K2573W"; // W0 section 54 has three saved ZIP destinations.
  const ui = await open(id);
  await ui.ready;
  ui.client.studio.select("q_zip");
  const slot = ui.el('[data-insp-entry="part-zip"] [data-insp-widget-slot="offer-map"]');
  Object.assign(slot, { contains: (node: MiniNode) => node === slot || slot.all().includes(node) });
  const selector = '[data-inspector-quickmap="16"][data-quickmap-path="zipcode"]';
  await vi.waitFor(() => expect(slot.querySelector(selector)).not.toBeNull());
  const picker = slot.querySelector(selector)!;
  picker.value = "";
  picker.fire("input");
  picker.fire("change");
  ui.fetch.mockClear();
  ui.save.click();
  ui.el("dialog[open] [data-insp-save-all]")?.click();
  await vi.waitFor(() => expect(ui.writes()).toHaveLength(1));
  await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
  expect(ui.writes()).toHaveLength(1);
  const patch = ui.writes()[0]!;
  expect([patch.method, patch.path]).toEqual(["PATCH", api + "/sections/" + id]);
  expect(Object.keys(patch.body).sort()).toEqual(["answer_maps", "selected_offers"]);
  expect(patch.body.answer_maps).toHaveLength(2);
  expect(patch.body.selected_offers).not.toContain(16);
  expect(db.prepare("SELECT count(*) AS n FROM leadgen_section_answer_maps WHERE section_id=54 AND offer_id=16").get()).toEqual({ n: 0 });
});

it("holds an early Save until usage resolves and the operator confirms", async () => {
  addSite(db, "main", "Main", "finance");
  const intro = await section("Intro"), s = await section("Coverage");
  await placement("Home", intro, s);
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const ui = await open(s.public_id, async (path, init) => {
    const response = await read(path, init);
    if (path.endsWith("/usage")) await hold;
    return response;
  });
  ui.field("#lg-section-headline", "Changed before usage loaded");
  ui.fetch.mockClear();
  ui.save.click();
  expect(ui.fetch).not.toHaveBeenCalled();
  release();
  await ui.ready;
  expect(ui.el("[data-insp-save-all]").hidden).toBe(false);
  expect(ui.fetch).not.toHaveBeenCalled();
  ui.el("[data-insp-save-all]").click();
  await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
  expect(ui.writes()).toHaveLength(1);
});

it("uses the distinct live count, excludes a disabled site, and waits for Save for all", async () => {
  addSite(db, "main", "Main", "finance");
  const intro = await section("Intro"), s = await section("Coverage");
  const first = await placement("Car A", intro, s);
  const experiment = await write("/funnels/" + first.f.id + "/experiments", {});
  await write("/experiments/" + experiment.id + "/start", {});
  await write("/variants/" + first.v.id + "/fork", {});
  for (const name of ["Car B", "Home A", "Unpublished"]) await placement(name, intro, s, name !== "Unpublished");
  const ui = await open(s.public_id);
  await ui.ready;
  expect(ui.el("[data-insp-no-changes]").textContent).toBe("No changes");
  expect(ui.el("[data-insp-live-text]").textContent).toBe("Used in 3 live funnels");
  expect(ui.el("[data-insp-live-text]").getAttribute("title")).toBe("Car A, Car B, Home A");
  expect(ui.el("[data-insp-copy-variants]").children.map(button => button.textContent))
    .toEqual(["Car A · A", "Car A · B", "Car B · A", "Home A · A"]);
  ui.fetch.mockClear();
  ui.field("#lg-section-headline", "Shared headline");
  ui.save.click();
  expect(ui.el("[data-insp-save-all]").hidden).toBe(false);
  expect(ui.fetch).not.toHaveBeenCalled();
  ui.el("[data-insp-save-all]").click();
  await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
  expect(ui.writes()).toEqual([{ method: "PATCH", path: api + "/sections/" + s.public_id, body: { headline_text: "Shared headline" } }]);
});

it("duplicates once for the chosen variant and opens the copy in that funnel", async () => {
  addSite(db, "main", "Main", "finance");
  const intro = await section("Shared intro"), s = await section("Original");
  await placement("Car", intro, s);
  const { q, f, v } = await placement("Home", intro, s);
  const ui = await open(s.public_id);
  await ui.ready;
  ui.fetch.mockClear();
  ui.field("#lg-section-headline", "Unsaved");
  ui.save.click();
  ui.el("dialog[open] [data-insp-edit-copy]").click();
  await vi.waitFor(() => expect(ui.el("[data-insp-copy-picker]").hidden).toBe(false));
  expect(ui.fetch).not.toHaveBeenCalled();
  const pick = ui.el("[data-insp-copy-variants]").children.find(button => button.textContent.includes("Home"))!;
  pick.click();
  pick.click();
  await vi.waitFor(() => expect(ui.location.href).toContain("/edit?"));
  const sent = ui.writes();
  expect(sent[0]).toEqual({ method: "POST", path: api + "/sections/" + s.public_id + "/duplicate", body: { for_variant: v.public_id } });
  expect(ui.fetch).toHaveBeenCalledTimes(2);
  const copy = db.prepare("SELECT s.public_id FROM leadgen_sections s JOIN leadgen_funnel_variant_sections p ON p.section_id=s.id WHERE p.variant_id=?")
    .get(v.id) as Entity;
  // The edit unsaved at "Edit a copy" is saved into the copy only.
  expect(sent.slice(1)).toEqual([{ method: "PATCH", path: api + "/sections/" + copy.public_id, body: { headline_text: "Unsaved" } }]);
  // INT-M18b ruling: the copy's save never carries the shared original's revision.
  expect((ui.fetch.mock.calls[1]![1]!.headers as Record<string, string>)["If-Match"]).toBeUndefined();
  expect(copy.public_id).not.toBe(s.public_id);
  const target = new URL(ui.location.href, "https://studio.test");
  expect(target.pathname).toBe("/admin/leadgen/sections/" + copy.public_id + "/edit");
  expect(target.searchParams.has("inspector")).toBe(false);
  expect(Object.fromEntries(target.searchParams)).toMatchObject({ funnel: f.public_id, quote_id: q.public_id });
  expect(db.prepare("SELECT headline_text FROM leadgen_sections WHERE id=?").get(s.id)).toEqual({ headline_text: "Original" });
});

it("shows the real 409 for a shared-page-only copy and leaves the original open", async () => {
  addSite(db, "main", "Main", "finance");
  const s = await section("Shared"), other = await section("Placed");
  const { v } = await placement("Home", s, other);
  const ui = await open(s.public_id);
  await ui.ready;
  ui.fetch.mockClear();
  ui.el("[data-insp-edit-copy]").click();
  ui.el("[data-insp-copy-variants]").children[0]!.click();
  // T343.1 closes the picker on 409 and returns to the Save button.
  await vi.waitFor(() => expect(ui.el("[data-insp-save-status]").textContent).toBe("No copy possible here."));
  expect(ui.el("[data-insp-save-status]").hidden).toBe(false);
  expect(ui.el("[data-insp-save-cancel]").hidden).toBe(true);
  expect(ui.el("[data-insp-edit-copy]").hidden).toBe(true);
  expect((await ui.fetch.mock.results[0]!.value).status).toBe(409);
  expect(ui.el("[data-insp-save-all]")).toBeNull();
  expect(ui.el("[data-insp-save-status]").textContent).toBe("No copy possible here.");
  expect(ui.location.href).toBe("");
  expect(ui.writes()).toEqual([{ method: "POST", path: api + "/sections/" + s.public_id + "/duplicate", body: { for_variant: v.public_id } }]);
});
