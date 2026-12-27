import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { showAsGroup } from "../src/admin/leadgen/dynamic/l7/show-as";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import admin from "../src/admin/router";
import { miniDocument, type MiniEvent } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

// R1 b2: "The editor never writes a value you did not change" (open + save without edits = no write;
// one edit = one path), and a save made over another operator's newer save is refused, never
// overwrites it. Driven on the default Studio island against the real admin API
// on walk / walk-fit section rows from the read-only production snapshot.
const snapshot = PROD_CONFIG_DIR + "/leadgen_sections.json";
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

const TAG = /^"s-[0-9a-f]{8}(\.[0-9a-f]{8}){14}"$/;
// The service and classic Studio still use the original sentence.
const CONFLICT = "Changed in another window. Copy your change, reload, then save again.";
const REFUSED = "This section was saved after you opened it. Reload to see what is stored, then make your edit again.";
let db: SqliteDb;
// Another operator's save through the real API.
async function otherSave(publicId: string, body: object) {
  const reply = await admin.request("/api/admin/leadgen/sections/" + publicId, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, env(db));
  expect(reply.status, await reply.clone().text()).toBe(200);
}
beforeEach(() => { db = createDb(); });
afterEach(() => { vi.restoreAllMocks(); db.close(); });

function seed(row: Row) {
  db.prepare(`INSERT INTO leadgen_sections (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
    .run(...columns.map(key => row[key] ?? null));
}
function stored(publicId: string) {
  return db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(publicId) as Record<string, unknown>;
}

async function openStudio(publicId: string, groups: string, inspector = true, withOffers = false) {
  if (groups !== "every lane group") vi.spyOn(slots, "dynInspectorGroups").mockReturnValue([showAsGroup]);
  const search = inspector ? "" : "?inspector=1";
  const document = miniDocument(await page(db, "/admin/leadgen/sections/" + publicId + "/edit" + search));
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, env(db)));
  const save = document.getElementById("lg-section-save")!;
  const clicks = new EventTarget();
  save.addEventListener = (type, listener, capture = false) => {
    clicks.addEventListener(type, event => listener.call(save, event as unknown as MiniEvent), capture);
  };
  // INT-M18b ruling: the harness clicks the real Save button. A disabled button dispatches nothing,
  // as in the browser; the L1-29 guard's own re-click after its usage check goes the same way.
  save.click = () => {
    const event = new Event("click", { cancelable: true });
    if (!save.disabled) clicks.dispatchEvent(event);
    return event as unknown as MiniEvent;
  };
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const start = script.indexOf("(function () {\n  var dataEl =");
  const end = script.indexOf("  renderDirtyIndicator();\n  updatePendingUi();", start);
  if (start < 0 || end < 0) throw new Error("Missing Studio bootstrap");
  // Keep the initial href distinct so done() waits for the redirect after Save.
  const location = { search, href: "https://admin.test/admin/leadgen/sections/s/edit" + search };
  // FULL-X11: the new editor's widget chunk file runs first, as in the browser (it also fills #lg-inspector-bootstrap).
  const chunk = inspector ? await servedWidgetChunk(document, env(db)) + "\n;" : "";
  const loaders = withOffers ? "loadActivities(); loadVerticals(); loadOffers(); loadUsage();" : "";
  runInNewContext(chunk + script.slice(start, end) + loaders + "}());", {
    document, fetch, URL, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    window: { location, addEventListener() {} },
  });
  const writes = () => fetch.mock.calls.filter(([, init]) => (init?.method ?? "GET") !== "GET");
  return {
    document, fetch, save, writes, location,
    // Click Save; where the section is live the guard asks first, answered with "Change it everywhere".
    async clickSave() {
      save.click();
      const status = document.querySelector("[data-insp-save-status]");
      await vi.waitFor(() => expect(status?.textContent ?? "").not.toBe("Checking where this section is used…"), { interval: 1 });
      await new Promise(resolve => setImmediate(resolve));
      const saveAll = document.querySelector("[data-insp-save-all]");
      if (saveAll && !saveAll.hidden) saveAll.click();
    },
    rename(value: string) {
      const input = document.getElementById("lg-section-name")!;
      input.value = value;
      input.fire("input");
    },
  };
}

// INT-M19 gate fix: each test parses the real Studio page in mini-dom (~1.3-4.8 s alone), past the 5 s default under a parallel run.
// The slowest case needs 28.7 s on a quiet PC.
vi.setConfig({ testTimeout: 90_000 });
describe.skipIf(rows.length === 0).each(cases)("Studio save on %s (%s)", { timeout: 90_000 }, (name, groups) => {
  const row = () => rows.find(item => item.section_name === name)!;

  it("keeps Save off and writes nothing when the section is opened and saved without an edit", async () => {
    seed(row());
    const before = stored(row().public_id);
    const studio = await openStudio(row().public_id, groups);
    expect(studio.save.disabled).toBe(true);
    // INT-M18b ruling: clicking the disabled Save sends nothing and it stays off.
    await studio.clickSave();
    expect(studio.save.disabled).toBe(true);
    expect(studio.writes()).toEqual([]);
    expect(stored(row().public_id)).toEqual(before);
  });

  it("sends one edit as one column, with the opened revision, and touches nothing else", async () => {
    seed(row());
    const before = stored(row().public_id);
    const studio = await openStudio(row().public_id, groups);
    studio.rename(name + " renamed");
    expect(studio.save.disabled).toBe(false);
    await studio.clickSave();
    await vi.waitFor(() => expect(studio.writes()).toHaveLength(1));
    const [url, init] = studio.writes()[0]!;
    expect([url, init!.method]).toEqual(["/api/admin/leadgen/sections/" + row().public_id, "PATCH"]);
    expect(Object.keys(JSON.parse(init!.body as string))).toEqual(["section_name"]);
    expect((init!.headers as Record<string, string>)["If-Match"]).toMatch(TAG);
    await vi.waitFor(() => expect(stored(row().public_id).section_name).toBe(name + " renamed"));
    const after = stored(row().public_id);
    for (const key of columns.filter(key => !["section_name", "updated_at"].includes(key))) {
      expect([key, after[key]]).toEqual([key, before[key]]);
    }
    await vi.waitFor(() => expect(studio.save.disabled).toBe(false)); // the save settles before the db closes
  });

  it("keeps another operator's newer save: Save without an edit writes nothing and an edit to another column merges", async () => {
    seed(row());
    const studio = await openStudio(row().public_id, groups);
    await otherSave(row().public_id, { headline_text: "Another operator's headline" });
    const theirs = stored(row().public_id);
    // INT-M18b ruling: the untouched Save stays disabled and sends nothing.
    await studio.clickSave();
    expect(studio.save.disabled).toBe(true);
    expect(studio.writes()).toEqual([]);
    expect(stored(row().public_id)).toEqual(theirs);
    studio.rename(name + " renamed");
    await studio.clickSave();
    await vi.waitFor(() => expect(stored(row().public_id).section_name).toBe(name + " renamed"));
    expect(stored(row().public_id).headline_text).toBe("Another operator's headline");
    await vi.waitFor(() => expect(studio.save.disabled).toBe(false)); // the save settles before the db closes
  });

  it("refuses an edit to a column another operator saved since it was opened, with a plain message", async () => {
    seed(row());
    const studio = await openStudio(row().public_id, groups);
    await otherSave(row().public_id, { section_name: "Their name" });
    const theirs = stored(row().public_id);
    studio.rename(name + " stale rename");
    await studio.clickSave();
    await vi.waitFor(() => expect(studio.document.getElementById("lg-section-error")!.hidden).toBe(false));
    expect(studio.document.getElementById("lg-section-error")!.textContent).toBe(CONFLICT);
    expect(studio.writes().map(([url, init]) => [url, init!.method]))
      .toEqual([["/api/admin/leadgen/sections/" + row().public_id, "PATCH"]]);
    expect(stored(row().public_id)).toEqual(theirs);
    await vi.waitFor(() => expect(studio.save.disabled).toBe(false)); // the save settles before the db closes
  });
});

it("serves the section revision on GET and refuses a stale If-Match on PATCH", async () => {
  const row = rows.find(item => item.section_name === picks[0]) ?? rows[0];
  if (!row) return;
  seed(row);
  const url = "/api/admin/leadgen/sections/" + row.public_id;
  const tag = (await admin.request(url, {}, env(db))).headers.get("ETag")!;
  expect(tag).toMatch(TAG);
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
  // A column the client did not change merges even though the section moved on.
  expect((await patch({ section_name: "Renamed on an old copy" }, tag)).status).toBe(200);
  expect(stored(row.public_id)).toMatchObject({ section_name: "Renamed on an old copy", headline_text: "Second" });
  // No If-Match keeps today's behavior for every other caller.
  expect((await patch({ headline_text: "Third" })).status).toBe(200);
});

describe.skipIf(rows.length === 0)("a save racing another write between its check and its write", () => {
  // The other operator's write lands after this PATCH has checked its tag and before its batch runs.
  async function racedPatch(publicId: string, body: object, theirs: string) {
    const url = "/api/admin/leadgen/sections/" + publicId;
    const tag = (await admin.request(url, {}, env(db))).headers.get("ETag")!;
    const bindings = env(db);
    const batch = bindings.DB.batch.bind(bindings.DB);
    let raced = false;
    bindings.DB.batch = (async (statements: D1PreparedStatement[]) => {
      if (!raced) {
        raced = true;
        db.prepare("UPDATE leadgen_sections SET " + theirs + " = 'Theirs', updated_at = updated_at + 1 WHERE public_id = ?").run(publicId);
      }
      return batch(statements);
    }) as typeof bindings.DB.batch;
    const reply = await admin.request(url, {
      method: "PATCH", headers: { "Content-Type": "application/json", "If-Match": tag }, body: JSON.stringify(body),
    }, bindings);
    expect(raced).toBe(true);
    return reply;
  }

  it.each(picks)("refuses the write when the raced column is one it changes (%s)", async name => {
    const row = rows.find(item => item.section_name === name)!;
    seed(row);
    const variants = db.prepare("SELECT id, content_version FROM leadgen_funnel_variants ORDER BY id").all();
    const reply = await racedPatch(row.public_id, { section_name: "Mine" }, "section_name");
    expect([reply.status, (await reply.json() as { error: string }).error]).toEqual([412, REFUSED]);
    expect(stored(row.public_id).section_name).toBe("Theirs");
    expect(db.prepare("SELECT id, content_version FROM leadgen_funnel_variants ORDER BY id").all()).toEqual(variants);
  });

  // The write rewrites the row it read, so inside that window any raced column is refused, never lost.
  it.each(picks)("refuses rather than overwrite when the raced column is a different one (%s)", async name => {
    const row = rows.find(item => item.section_name === name)!;
    seed(row);
    const reply = await racedPatch(row.public_id, { section_name: "Mine" }, "headline_text");
    expect([reply.status, (await reply.json() as { error: string }).error]).toEqual([412, REFUSED]);
    expect(stored(row.public_id)).toMatchObject({ section_name: row.section_name, headline_text: "Theirs" });
  });
});

// The classic (flag-off) Studio sent the whole section on every Save, too.
// INT-M19 gate fix: each test parses the real Studio page in mini-dom (~1.3-4.8 s alone), past the 5 s default under a parallel run.
describe.skipIf(rows.length === 0).each(cases)("classic Studio save on %s (%s)", { timeout: 90_000 }, (name, groups) => {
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
    expect((init!.headers as Record<string, string>)["If-Match"]).toMatch(TAG);
    const after = stored(row().public_id);
    expect(after.section_name).toBe(name + " renamed");
    for (const key of columns.filter(key => !["section_name", "updated_at"].includes(key))) {
      expect([key, after[key]]).toEqual([key, before[key]]);
    }
  });

  it("refuses an edit to a column another operator saved since it was opened, and merges another column", async () => {
    seed(row());
    const studio = await openStudio(row().public_id, groups, false);
    await otherSave(row().public_id, { section_name: "Their name" });
    const theirs = stored(row().public_id);
    studio.rename(name + " stale rename");
    studio.clickSave();
    await vi.waitFor(() => expect(studio.document.getElementById("lg-section-error")!.hidden).toBe(false));
    expect(studio.document.getElementById("lg-section-error")!.textContent).toBe(REFUSED);
    expect(stored(row().public_id)).toEqual(theirs);

    const fresh = await openStudio(row().public_id, groups, false);
    await otherSave(row().public_id, { headline_text: "Another operator's headline" });
    fresh.rename(name + " renamed");
    fresh.clickSave();
    await done(fresh);
    expect(stored(row().public_id)).toMatchObject({ section_name: name + " renamed", headline_text: "Another operator's headline" });
  });
});

// Design: approved prototype #v-studio, inspector of the picked "Section" (tools/p10/checklists/D-06-section-timing.json): the tabs are
// Content · Timing · Show when, and Content holds the section's own fields. The always open "Section details" form above the inspector
// is gone (PLAN-P07 WI-10a). "Colours" may stay beside them until P08's merge gives it a home; its place is not judged here.
// Picking "Section" itself is driven in a real browser (tools/p07/checks/WI-10.cjs): this page draws no outline.
it("drives the saved offer set and payload preview from the Activity and Vertical pickers in Section › Content", async () => {
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  const row = rows.find(item => item.section_name === picks[0])!;
  const offer = db.prepare(`SELECT id, public_id, activity, vertical FROM leadgen_offers
    WHERE status = 'active' AND activity <> ? AND vertical <> ? ORDER BY id LIMIT 1`)
    .get(row.activity, row.vertical) as { id: number; public_id: string; activity: string; vertical: string };
  const studio = await openStudio(row.public_id, "every lane group", true, true);
  const { document, fetch } = studio;
  const layout = document.querySelector("[data-section-layout]")!;
  const classic = await openStudio(row.public_id, "every lane group", false);
  const callout = classic.document.querySelector("[data-studio-frame-callout]")!;
  expect(callout.querySelector("a")!.getAttribute("href")).toBe("/admin/leadgen/quotes");
  callout.querySelector("[data-studio-callout-dismiss]")!.click();
  expect(callout.hidden).toBe(true);
  const links = document.querySelectorAll("#lg-add-parts-panel a").filter(a => a.getAttribute("href") === "/admin/leadgen/quotes");
  expect.soft(links.map(a => a.textContent.trim())).toEqual(["Page frame ›"]);
  expect.soft(document.querySelector("[data-studio-callout-dismiss]") === null).toBe(true);
  await vi.waitFor(() => expect(layout.textContent).toMatch(/· \d+ funnels?/));
  layout.click();
  if (document.querySelector("[data-frame-pill-pick]")) document.querySelector("[data-frame-pill-pick]")!.click();
  expect(studio.location.href).toContain("/admin/leadgen/quotes/");
  document.querySelector("[data-section-auction]")!.click();
  await vi.waitFor(() => expect(studio.location.href).toContain("/admin/leadgen/auction"));
  const picker = (key: string) => {
    expect(document.querySelectorAll("#lg-section-" + key)).toHaveLength(1);
    const select = document.querySelector("select[data-studio-" + key + "]")!;
    const content = select.closest("[data-insp-tab]");
    expect(content?.getAttribute("data-insp-tab"), key + " stands in a tab of the inspector").toBe("Content");
    expect(content!.querySelector("[data-studio-new-" + key + "]")).toBeTruthy();
    expect(content!.hidden, "Content is the tab that opens").toBe(false);
    const tabs = select.closest("[data-insp-entry]")!.querySelectorAll("[data-insp-tab-btn]");
    expect(tabs.map(tab => tab.textContent).filter(label => label !== "Colours")).toEqual(["Content", "Timing", "Show when"]);
    expect(tabs.filter(tab => tab.getAttribute("aria-selected") === "true").map(tab => tab.textContent)).toEqual(["Content"]);
    return select;
  };
  expect(document.querySelectorAll("summary").map(summary => summary.textContent)).not.toContain("Section details");
  const activity = picker("activity"), vertical = picker("vertical");
  const options = (select: typeof activity) => select.querySelectorAll("option").map(option => option.value);
  await vi.waitFor(() => expect(options(activity)).toContain(offer.activity));
  expect([activity.value, vertical.value]).toEqual([row.activity, row.vertical]);
  await studio.clickSave();
  expect(studio.writes()).toEqual([]);
  activity.value = offer.activity;
  activity.fire("change");
  expect(vertical.value).toBe("");
  expect(options(vertical)).toEqual([""]);
  await vi.waitFor(() => expect(options(vertical)).toContain(offer.vertical));
  expect(fetch.mock.calls.some(([url]) => url.endsWith("/verticals?activity=" + encodeURIComponent(offer.activity)))).toBe(true);
  vertical.value = offer.vertical;
  vertical.fire("change");
  expect(document.querySelector("[data-studio-offers-note]")?.textContent).toContain("Save to refresh offers");
  await studio.clickSave();
  const pair = { activity: offer.activity, vertical: offer.vertical };
  await vi.waitFor(() => expect(stored(row.public_id)).toMatchObject(pair));
  expect(studio.writes()).toHaveLength(1);
  expect(JSON.parse(studio.writes()[0]![1]!.body as string)).toEqual(pair);
  const previews = () => document.querySelectorAll("[data-studio-offer-payload]");
  const expected = db.prepare("SELECT id FROM leadgen_offers WHERE status = 'active' AND activity = ? AND vertical = ?")
    .all(offer.activity, offer.vertical) as { id: number }[];
  await vi.waitFor(() => expect(previews().map(button => Number(button.getAttribute("data-studio-offer-payload"))).sort())
    .toEqual(expected.map(item => item.id).sort()));
  const preview = previews().find(button => button.getAttribute("data-studio-offer-payload") === String(offer.id))!;
  preview.click();
  const request = fetch.mock.calls.find(([url]) => url.endsWith("/validate-payload"));
  expect(JSON.parse(request![1]!.body as string).offers).toEqual([offer.public_id]);
  await vi.waitFor(() => expect(document.querySelector("[data-studio-payload-preview]")?.textContent).toContain('"payload"'));
  activity.value = String(row.activity);
  activity.fire("change");
  preview.click();
  expect(document.querySelector("[data-studio-payload-preview-wrap]")?.hidden).toBe(true);
  expect(fetch.mock.calls.filter(([url]) => url.endsWith("/validate-payload"))).toHaveLength(1);
}, 60_000); // measured: 8 to 11 s on a Mac, 23 s alone on GitHub, over 30 s there once in the full run
