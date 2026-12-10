import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showAsGroup } from "../src/admin/leadgen/dynamic/l7/show-as";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import admin from "../src/admin/router";
import { miniDocument, type MiniEvent } from "./helpers/mini-dom";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

// R1 b2: "The editor never writes a value you did not change" (open + save without edits = no write;
// one edit = one path), and a save made over another operator's newer save is refused, never
// overwrites it. Driven on the real served Studio island (?inspector=2) against the real admin API
// on walk / walk-fit section rows from the read-only production snapshot.
const snapshot = "/Users/guyhaikov/a2z-workspaces/kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json";
type Row = Record<string, string | number | null> & { public_id: string; section_name: string };
const rows: Row[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
// WF 09 plan_ring stores continue_timing {"mode":"visual"} (minor 13); Walk 06 stores a timer.
// Car · ZIP is a live Car Insurance section.
const picks = ["WF 09 plan_ring", "Walk 06 interstitial_metabolism", "Car · ZIP"];
// The flag-on Studio with every lane's section groups, and with the classic "Show as" group only.
const cases = picks.flatMap(name => [[name, "every lane group"], [name, "Show as group only"]] as const);
const columns = ["public_id", "section_name", "activity", "vertical", "headline_text", "subheadline_text", "image_json",
  "content_json", "content_html", "continue_mode", "design_overrides_json", "address_validation_enabled",
  "section_mapping_version", "content_version", "status", "created_by", "created_at", "updated_at",
  "display_mode", "continue_timing_json", "dyn_json"];

let db: SqliteDb;
beforeEach(() => { db = createDb(); });
afterEach(() => { vi.restoreAllMocks(); db.close(); });

function seed(row: Row) {
  db.prepare(`INSERT INTO leadgen_sections (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
    .run(...columns.map(key => row[key] ?? null));
}
function stored(publicId: string) {
  return db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(publicId) as Record<string, unknown>;
}

async function openStudio(publicId: string, groups: string, inspector = true) {
  if (groups !== "every lane group") vi.spyOn(slots, "dynInspectorGroups").mockReturnValue([showAsGroup]);
  const document = miniDocument(await page(db, "/admin/leadgen/sections/" + publicId + "/edit" + (inspector ? "?inspector=2" : "")));
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, env(db)));
  const save = document.getElementById("lg-section-save")!;
  const clicks = new EventTarget();
  save.addEventListener = (type, listener, capture = false) => {
    clicks.addEventListener(type, event => listener.call(save, event as unknown as MiniEvent), capture);
  };
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const start = script.indexOf("(function () {\n  var dataEl =");
  const end = script.indexOf("  renderDirtyIndicator();\n  updatePendingUi();", start);
  if (start < 0 || end < 0) throw new Error("Missing Studio bootstrap");
  const location = { search: "?inspector=2", href: "https://admin.test/admin/leadgen/sections/s/edit?inspector=2" };
  runInNewContext(script.slice(start, end) + "}());", {
    document, fetch, URL, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    window: { location, addEventListener() {} },
  });
  const writes = () => fetch.mock.calls.filter(([, init]) => (init?.method ?? "GET") !== "GET");
  return {
    document, fetch, save, writes, location,
    clickSave: () => clicks.dispatchEvent(new Event("click")),
    rename(value: string) {
      const input = document.getElementById("lg-section-name")!;
      input.value = value;
      input.fire("input");
    },
  };
}

describe.skipIf(rows.length === 0).each(cases)("Studio save on %s (%s)", (name, groups) => {
  const row = () => rows.find(item => item.section_name === name)!;

  it("keeps Save off and writes nothing when the section is opened and saved without an edit", async () => {
    seed(row());
    const before = stored(row().public_id);
    const studio = await openStudio(row().public_id, groups);
    expect(studio.save.disabled).toBe(true);
    // A forced click on the disabled button still writes nothing.
    studio.clickSave();
    await vi.waitFor(() => expect(studio.save.disabled).toBe(false));
    expect(studio.writes()).toEqual([]);
    expect(stored(row().public_id)).toEqual(before);
  });

  it("sends one edit as one column, with the opened revision, and touches nothing else", async () => {
    seed(row());
    const before = stored(row().public_id);
    const studio = await openStudio(row().public_id, groups);
    studio.rename(name + " renamed");
    expect(studio.save.disabled).toBe(false);
    studio.clickSave();
    await vi.waitFor(() => expect(studio.writes()).toHaveLength(1));
    const [url, init] = studio.writes()[0]!;
    expect([url, init!.method]).toEqual(["/api/admin/leadgen/sections/" + row().public_id, "PATCH"]);
    expect(Object.keys(JSON.parse(init!.body as string))).toEqual(["section_name"]);
    expect((init!.headers as Record<string, string>)["If-Match"]).toMatch(/^"s-[0-9a-f]{32}"$/);
    await vi.waitFor(() => expect(stored(row().public_id).section_name).toBe(name + " renamed"));
    const after = stored(row().public_id);
    for (const key of columns.filter(key => !["section_name", "updated_at"].includes(key))) {
      expect([key, after[key]]).toEqual([key, before[key]]);
    }
  });

  it("refuses a save over another operator's newer save and keeps their edit", async () => {
    seed(row());
    const studio = await openStudio(row().public_id, groups);
    // Another operator saves a new headline after this Studio opened the section.
    const other = await admin.request("/api/admin/leadgen/sections/" + row().public_id, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ headline_text: "Another operator's headline" }),
    }, env(db));
    expect(other.status, await other.clone().text()).toBe(200);
    const theirs = stored(row().public_id);

    // A no-change Save cannot revert it…
    studio.clickSave();
    await vi.waitFor(() => expect(studio.save.disabled).toBe(false));
    expect(studio.writes()).toEqual([]);
    expect(stored(row().public_id)).toEqual(theirs);

    // …and an edit made on the stale copy is refused with a plain message.
    studio.rename(name + " stale rename");
    studio.clickSave();
    await vi.waitFor(() => expect(studio.document.getElementById("lg-section-error")!.hidden).toBe(false));
    expect(studio.document.getElementById("lg-section-error")!.textContent)
      .toBe("Someone else saved this section after you opened it, so nothing was saved. Reload to see their change, then make your edit again.");
    const refused = await studio.writes()[0]![0];
    expect(refused).toBe("/api/admin/leadgen/sections/" + row().public_id);
    expect(stored(row().public_id)).toEqual(theirs);
    expect(stored(row().public_id).headline_text).toBe("Another operator's headline");
  });
});

it("serves the section revision on GET and refuses a stale If-Match on PATCH", async () => {
  const row = rows.find(item => item.section_name === picks[0]) ?? rows[0];
  if (!row) return;
  seed(row);
  const url = "/api/admin/leadgen/sections/" + row.public_id;
  const tag = (await admin.request(url, {}, env(db))).headers.get("ETag")!;
  expect(tag).toMatch(/^"s-[0-9a-f]{32}"$/);
  const patch = (body: object, ifMatch?: string) => admin.request(url, {
    method: "PATCH", headers: { "Content-Type": "application/json", ...(ifMatch && { "If-Match": ifMatch }) },
    body: JSON.stringify(body),
  }, env(db));
  const first = await patch({ headline_text: "First" }, tag);
  expect(first.status, await first.clone().text()).toBe(200);
  const next = first.headers.get("ETag")!;
  expect(next).not.toBe(tag);
  expect((await patch({ headline_text: "Stale" }, tag)).status).toBe(412);
  expect(stored(row.public_id).headline_text).toBe("First");
  expect((await patch({ headline_text: "Second" }, "W/" + next)).status).toBe(200);
  // No If-Match keeps today's behavior for every other caller.
  expect((await patch({ headline_text: "Third" })).status).toBe(200);
});

// The classic (flag-off) Studio sent the whole section on every Save, too.
describe.skipIf(rows.length === 0).each(cases)("classic Studio save on %s (%s)", (name, groups) => {
  const row = () => rows.find(item => item.section_name === name)!;
  const done = (studio: Awaited<ReturnType<typeof openStudio>>) =>
    vi.waitFor(() => expect(studio.location.href).toContain("/sections/" + row().public_id + "/edit"));

  it("writes nothing on a Save without an edit, even after the section columns load", async () => {
    seed(row());
    const before = stored(row().public_id);
    const studio = await openStudio(row().public_id, groups, false);
    // The classic Studio reads the section's own columns (timing, pop-up) after first paint.
    expect(studio.fetch.mock.calls.map(([url]) => url)).toContain("/api/admin/leadgen/sections/" + row().public_id);
    await Promise.all(studio.fetch.mock.results.map(result => result.value));
    await new Promise(resolve => setImmediate(resolve));
    studio.clickSave();
    await done(studio);
    expect(studio.writes()).toEqual([]);
    expect(stored(row().public_id)).toEqual(before);
  });

  it("sends one edit as one column with the opened revision", async () => {
    seed(row());
    const before = stored(row().public_id);
    const studio = await openStudio(row().public_id, groups, false);
    await new Promise(resolve => setImmediate(resolve));
    studio.rename(name + " renamed");
    studio.clickSave();
    await done(studio);
    expect(studio.writes()).toHaveLength(1);
    const [, init] = studio.writes()[0]!;
    expect(Object.keys(JSON.parse(init!.body as string))).toEqual(["section_name"]);
    expect((init!.headers as Record<string, string>)["If-Match"]).toMatch(/^"s-[0-9a-f]{32}"$/);
    const after = stored(row().public_id);
    expect(after.section_name).toBe(name + " renamed");
    for (const key of columns.filter(key => !["section_name", "updated_at"].includes(key))) {
      expect([key, after[key]]).toEqual([key, before[key]]);
    }
  });

  it("refuses an edit saved over another operator's newer save", async () => {
    seed(row());
    const studio = await openStudio(row().public_id, groups, false);
    const other = await admin.request("/api/admin/leadgen/sections/" + row().public_id, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ headline_text: "Another operator's headline" }),
    }, env(db));
    expect(other.status, await other.clone().text()).toBe(200);
    const theirs = stored(row().public_id);
    studio.rename(name + " stale rename");
    studio.clickSave();
    await vi.waitFor(() => expect(studio.document.getElementById("lg-section-error")!.hidden).toBe(false));
    expect(studio.document.getElementById("lg-section-error")!.textContent)
      .toBe("Someone else saved this section after you opened it, so nothing was saved. Reload to see their change, then make your edit again.");
    expect(stored(row().public_id)).toEqual(theirs);
  });
});
