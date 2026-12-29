import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { buildSectionStudioScript } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import type { LeadgenChoice, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const sections = "/api/admin/leadgen/sections";
const sectionFields = { section_name: "Vehicles", headline_text: "Your vehicle", activity: "quote_funnel", vertical: "finance" };
const altField = "content.components[1].children[0].children[1].choices[1].image_alt";
const wagon = { label: "Wagon", value: "wagon", analytics_id: "wagon", imageMediaId: "wagon.jpg" };
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);

function vehicleSection() {
  const choices: LeadgenChoice[] = [
    { label: "Sedan", value: "sedan", analytics_id: "sedan", imageMediaId: "sedan.jpg", image_alt: "A sedan" },
  ];
  const content: LeadgenSectionContent = { components: [
    { type: "TextBlock", question_id: "intro", props: { text: "Choose your vehicle" } },
    { type: "Stack", question_id: "group", children: [
      { type: "CardPanel", question_id: "card", children: [
        { type: "TextBlock", question_id: "note", props: { text: "Pick one picture" } },
        { type: "ImageCardAnswerGrid", question_id: "vehicle", internal_field: "vehicle", props: { label: "Which vehicle?" }, choices },
      ] },
    ] },
  ] };
  return { content, choices };
}

async function createSection(db: SqliteDb, content: LeadgenSectionContent) {
  const created = await call(db, "POST", sections, { ...sectionFields, content_json: content });
  expect(created.status, JSON.stringify(created.json.fields)).toBe(201);
  return String(created.json.public_id);
}

type Issue = { qid: string | null; message: string };
type RequestCheck = (url: string, init: RequestInit) => Promise<Response>;

function mountOutline(content: LeadgenSectionContent, publicId: string | null, request: RequestCheck, local: Issue[] = []) {
  const ctx = { sectionPublicId: publicId, quoteId: null, live: false };
  const document = miniDocument('<button data-studio-validation-chip>No issues</button><button id="lg-section-save">Save</button>'
    + '<div data-studio-module="outline">' + outline.html(ctx) + "</div>");
  const root = document.querySelector('[data-studio-module="outline"]')!;
  const saveButton = document.getElementById("lg-section-save")!;
  // The Studio binds its Save handler before mounting the modules.
  saveButton.addEventListener("click", () => { saveButton.disabled = true; });
  const listeners = new Map<string, (detail?: unknown) => void>();
  const studio = {
    state: () => ({ public_id: publicId, content, answer_maps: [] }),
    draftSection: () => ({ content: structuredClone(content) }),
    issues: () => local, select: vi.fn(),
    on: (event: string, fn: (detail?: unknown) => void) => listeners.set(event, fn),
  };
  // Design: approved prototype #v-studio, top bar (tools/p10/checklists/D-01-topbar.json): one Checks chip, in the bar: "Checks ✓" = nothing
  // to fix, "Checks (n)" = n things to fix. The second chip, in the outline, is gone (PLAN-P07 WI-01, WI-05). The full sentence stays
  // in the chip's tooltip, as today.
  const topChip = document.querySelector("[data-studio-validation-chip]")!;
  const checks = () => {
    expect(root.querySelector("[data-outline-issue-chip]"), "no second Checks chip in Layers").toBeNull();
    const sentence = topChip.getAttribute("title"), shown = topChip.textContent.trim();
    const count = /^(\d+) issues?$/.exec(sentence ?? "")?.[1];
    if (count) expect(shown).toBe("Checks (" + count + ")");
    else if (sentence === "No issues") expect(shown).toBe("Checks ✓");
    else expect(shown, "not checked is never shown as fine").not.toContain("✓");
    return sentence;
  };
  const fetch = vi.fn(request);
  const module = (key: string, impl: { mount(root: MiniNode, studioApi: typeof studio): void }) => {
    expect(key).toBe("outline");
    impl.mount(root, studio);
  };
  const window = { addEventListener() {}, __LG_INSPECTOR__: { module, studio },
    __studio: {} as { checks: { state(): string; all(): (Issue & { field?: string; choice?: string; level: string; said: string })[] } } };
  runInNewContext(outline.script, { document, window, fetch, setTimeout, clearTimeout });
  return {
    root, fetch, saveButton, select: studio.select,
    checks, topChip,
    // The lines of the menu behind Checks (T119): it takes them from here.
    listed: () => Array.from(window.__studio.checks.all(), row => row.level + ": " + row.said),
    state: () => window.__studio.checks.state(),
    // Layers shows a short marker. Checks keeps the specific field and reason.
    issues: () => window.__studio.checks.all(),
    sectionMessages: () => window.__studio.checks.all().filter(row => !row.qid).map(row => row.message),
    general: root.querySelector("[data-outline-general]")!,
    marks: (qid: string) => root.querySelectorAll(`[data-outline-qid="${qid}"] [data-outline-issue]`),
    emit: (name: string, detail?: unknown) => listeners.get(name)!(detail),
  };
}

function holdResponses(check: RequestCheck) {
  let release!: () => void;
  const delay = new Promise<void>(resolve => { release = resolve; });
  const request: RequestCheck = async (url, init) => {
    const response = await check(url, init);
    await delay;
    return response;
  };
  return { request, release };
}

describe.skipIf(!hasSqlite)("contract C2, L2-01 — save issues in the Outline", () => {
  let db: SqliteDb;
  let check: RequestCheck;
  beforeEach(() => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    db = createDb();
    const bindings = env(db);
    check = async (url, init) => admin.request(url, init, bindings);
  });
  afterEach(() => {
    db.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const fillTime = "Fill time must be between 0.2 and 60 seconds.";
  it.each([
    [fillTime, fillTime],
    ["content.components[0].props.fill_seconds is invalid.", "Check this part."],
  ])("filters the Save reason for Checks and the Layers title — %s", (message, expected) => {
    const script = buildSectionStudioScript(false, undefined, false, false, false, { sectionPublicId: null, quoteId: null, live: false });
    const filter = script.slice(script.indexOf("  function refusedFields("), script.indexOf("  function openCreatedSection("));
    const fields = runInNewContext(filter + "\nrefusedFields(body)", { body: { fields: { "content.components[0].props.fill_seconds": message } } });
    const view = mountOutline(vehicleSection().content, null, check);
    view.emit("save-refused", { status: 422, fields });
    expect(view.listed()).toEqual(["block: " + expected]);
    const mark = view.marks("intro")[0]!;
    expect(mark.textContent).toBe("Check this part.");
    expect(mark.getAttribute("title")).toBe(expected);
    expect(view.general.hidden).toBe(true);
    if (message !== expected) expect(view.root.textContent).not.toContain(message);
  });

  it("shows the real PATCH reason on the picture question before Save, then clears it when corrected", async () => {
    const { content, choices } = vehicleSection();
    const id = await createSection(db, content);
    const path = sections + "/" + id;
    const writes = db.prepare("SELECT total_changes() AS writes");
    const before = writes.get();
    const local: Issue[] = [];
    const view = mountOutline(content, id, check, local);
    expect(view.checks()).toBe("Checking…");
    await vi.advanceTimersByTimeAsync(400);
    expect(view.checks()).toBe("No issues");

    choices.push({ ...wagon });
    view.emit("change");
    await vi.advanceTimersByTimeAsync(200);
    view.emit("change");
    // markDirty emits, then renderIssues repaints the existing top-bar button.
    view.topChip.textContent = "No issues";
    await vi.advanceTimersByTimeAsync(399);
    expect(view.fetch).toHaveBeenCalledTimes(1);
    expect(view.checks()).toBe("Checking…");

    const snapshot = structuredClone(content);
    const body = { content_json: JSON.stringify(snapshot) };
    const save = await call(db, "PATCH", path, body);
    expect(save).toEqual({ status: 400, json: { error: "Validation failed", fields: { [altField]: expect.any(String) } } });
    const reason = (save.json.fields as Record<string, string>)[altField]!;
    await vi.advanceTimersByTimeAsync(1);
    expect(view.fetch).toHaveBeenCalledTimes(2);
    const [url, init] = view.fetch.mock.calls[1]!;
    expect(url).toBe(path + "/check-save");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual(body);
    expect(view.checks()).toBe("1 issue");
    expect(view.topChip.textContent.trim()).toBe("Checks (1)");
    expect(view.general.hidden).toBe(true);
    const [mark] = view.marks("vehicle");
    expect(view.root.querySelectorAll("[data-outline-issue]")).toEqual([mark]);
    expect(mark!.textContent).toBe("Check this part.");
    expect(view.issues()).toMatchObject([{ qid: "vehicle", choice: wagon.label, message: reason }]);
    mark!.click();
    expect(view.select).toHaveBeenCalledWith("vehicle");
    expect(content).toEqual(snapshot);

    choices[1]!.image_alt = "A station wagon";
    local.push({ qid: "note", message: "Review the note" });
    view.emit("change");
    await vi.advanceTimersByTimeAsync(400);
    expect(view.marks("vehicle")).toHaveLength(0);
    expect(view.marks("note")[0]!.textContent).toBe(local[0]!.message);
    // T119: a hint stands in the menu, isn't counted and takes the ✓ away.
    expect(view.checks()).toBe("Open Checks");
    expect(view.topChip.textContent.trim()).toBe("Checks");
    expect(view.listed()).toEqual(["warning: Review the note"]);
    local.pop();
    view.emit("change");
    await vi.advanceTimersByTimeAsync(400);
    expect(view.checks()).toBe("No issues");
    expect(view.root.querySelectorAll("[data-outline-issue]")).toHaveLength(0);
    expect(writes.get()).toEqual(before);
  });

  it("keeps unsaved section and part refusals visible alongside local issues, without a create dry-run", async () => {
    const { content, choices } = vehicleSection();
    const local: Issue[] = [];
    const view = mountOutline(content, null, check, local);
    expect(view.checks()).toBe("Save to check");
    choices.push(wagon, { label: "Van", value: "van", analytics_id: "van", imageMediaId: "van.jpg" });
    local.push({ qid: "intro", message: "Review the introduction" });
    view.emit("change");
    expect(view.checks()).toBe("Save to check");
    expect(view.listed()).toEqual(["warning: Review the introduction"]);
    const save = await call(db, "POST", sections, { ...sectionFields, section_name: "", headline_text: "", content_json: content });
    expect(save.status).toBe(400);
    const fields = save.json.fields as Record<string, string>;
    expect(Object.keys(fields)).toHaveLength(4);
    view.emit("save-refused", { status: save.status, ...save.json });
    // The four refusals count, the hint beside them stands in the menu only (T119).
    expect(view.checks()).toBe("4 issues");
    const listed = view.listed();
    expect(listed.filter(line => line.startsWith("block: "))).toHaveLength(4);
    expect(listed).toEqual(expect.arrayContaining(["block: Section name missing. Enter a name.", "block: " + fields.headline_text,
      "block: Wagon — " + fields[altField], "warning: Review the introduction"]));
    expect(listed).toHaveLength(5);
    expect(view.general.hidden).toBe(true);
    expect(view.sectionMessages()).toContain(fields.section_name);
    expect(view.sectionMessages()).toContain(fields.headline_text);
    expect(view.general.textContent).not.toContain(fields[altField]);
    expect(view.marks("intro").map(mark => mark.textContent)).toEqual([local[0]!.message]);
    const marks = view.marks("vehicle");
    expect(marks).toHaveLength(2);
    for (const mark of marks) expect(mark.textContent).toBe("Check this part.");
    expect(view.issues().filter(row => row.qid === "vehicle")).toMatchObject([
      { choice: "Wagon", message: fields[altField] }, { choice: "Van", message: fields[altField] },
    ]);
    marks[1]!.click();
    expect(view.select).toHaveBeenCalledWith("vehicle");

    content.components.reverse();
    view.emit("change");
    await vi.advanceTimersByTimeAsync(800);
    expect(view.marks("vehicle")).toHaveLength(2);
    expect(view.checks()).toBe("4 issues");
    choices.splice(1);
    view.emit("change");
    expect(view.marks("vehicle")).toHaveLength(0);
    expect(view.checks()).toBe("2 issues");
    expect(view.fetch).not.toHaveBeenCalled();
  });

  it("gives a real save refusal priority over an older clean check and retains errors on unsent fields", async () => {
    const { content, choices } = vehicleSection();
    const id = await createSection(db, content);
    const held = holdResponses(check);
    const view = mountOutline(content, id, held.request);
    await vi.advanceTimersByTimeAsync(400);
    expect(view.fetch).toHaveBeenCalledTimes(1);
    choices.push({ ...wagon });
    const save = await call(db, "PATCH", sections + "/" + id, { section_name: "", content_json: JSON.stringify(content) });
    expect(save.status).toBe(400);
    view.emit("save-refused", { status: save.status, ...save.json });
    held.release();
    await vi.advanceTimersByTimeAsync(0);
    const fields = save.json.fields as Record<string, string>;
    expect(view.marks("vehicle")[0]!.textContent).toBe("Check this part.");
    expect(view.issues()).toContainEqual(expect.objectContaining({ qid: "vehicle", message: fields[altField] }));
    expect(view.sectionMessages()).toEqual([fields.section_name]);
    expect(view.checks()).toBe("2 issues");
    choices[1]!.image_alt = "A station wagon";
    view.emit("change");
    await vi.advanceTimersByTimeAsync(400);
    expect(view.marks("vehicle")).toHaveLength(0);
    expect(view.sectionMessages()).toEqual([fields.section_name]);
    expect(view.checks()).toBe("1 issue");

    const saved = await call(db, "PATCH", sections + "/" + id, { ...sectionFields, content_json: content });
    expect(saved.status).toBe(200);
    view.emit("saved", { body: saved.json });
    await vi.advanceTimersByTimeAsync(400);
    expect(view.general.hidden).toBe(true);
    expect(view.checks()).toBe("No issues");
  });

  it("ignores a delayed refusal for an earlier part order, including during the next debounce", async () => {
    const { content, choices } = vehicleSection();
    const id = await createSection(db, content);
    choices.push(wagon);
    const held = holdResponses(check);
    const view = mountOutline(content, id, held.request);
    await vi.advanceTimersByTimeAsync(400);
    content.components.reverse();
    choices.pop();
    view.emit("change");
    held.release();
    await vi.advanceTimersByTimeAsync(399);
    expect(view.checks()).toBe("Checking…");
    expect(view.root.querySelectorAll("[data-outline-issue]")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(view.checks()).toBe("No issues");
  });

  it("keeps a refused Save on the submitted part when that part moved while Save was in flight", async () => {
    const { content, choices } = vehicleSection();
    const id = await createSection(db, content);
    const view = mountOutline(content, id, check);
    choices.push(wagon);
    view.emit("change");
    view.saveButton.click();
    const saving = call(db, "PATCH", sections + "/" + id, { content_json: JSON.stringify(content) });
    content.components.reverse();
    view.emit("change");
    const refused = await saving;
    expect(refused.status).toBe(400);
    const message = (refused.json.fields as Record<string, string>)[altField]!;
    view.emit("save-refused", { status: refused.status, ...refused.json });
    expect(view.marks("intro")).toHaveLength(0);
    expect(view.marks("vehicle")[0]!.textContent).toBe("Check this part.");
    expect(view.issues()).toContainEqual(expect.objectContaining({ qid: "vehicle", message: message }));
    await vi.advanceTimersByTimeAsync(400);
    expect(view.fetch).toHaveBeenCalledTimes(1);
    expect(view.marks("vehicle")[0]!.textContent).toBe("Check this part.");
    expect(view.issues()).toContainEqual(expect.objectContaining({ qid: "vehicle", message: message }));
    expect(view.checks()).toBe("1 issue");
  });

  it("marks the exact part row when the submitted field is a missing or duplicate question ID", async () => {
    const { content } = vehicleSection();
    const id = await createSection(db, content);
    const group = content.components[1]!;
    group.question_id = "";
    for (const child of group.children![0]!.children!) child.question_id = "intro";
    const save = await call(db, "PATCH", sections + "/" + id, { content_json: content });
    expect(save.status).toBe(400);
    const fields = save.json.fields as Record<string, string>;
    const view = mountOutline(content, id, check);
    await vi.advanceTimersByTimeAsync(400);
    const rows = view.root.querySelectorAll('[data-outline-qid="intro"]');
    expect(rows[0]!.querySelector("[data-outline-issue]")).toBeNull();
    for (const [i, row] of rows.slice(1).entries()) {
      expect(row.querySelector("[data-outline-issue]")?.textContent).toBe("Check this part.");
      const field = `content.components[1].children[0].children[${i}].question_id`;
      expect(view.issues()).toContainEqual(expect.objectContaining({ field, message: fields[field] }));
    }
    expect(view.root.querySelector("span[data-outline-issue]")?.textContent).toBe("Check this part.");
    expect(view.sectionMessages()).toContain(fields["content.components[1].question_id"]);
    expect(view.general.hidden).toBe(true);
    expect(view.checks()).toBe("3 issues");
  });

  it("shows a fieldless 4xx reason once and restores it when a later check fails", async () => {
    const { content } = vehicleSection();
    const view = mountOutline(content, "missing", check);
    await vi.advanceTimersByTimeAsync(400);
    expect(view.checks()).toBe("1 issue");
    expect(view.listed()).toEqual(["block: Not Found"]);
    expect(view.general.hidden).toBe(true);
    expect(view.root.querySelectorAll("[data-outline-issue]")).toHaveLength(0);
    view.fetch.mockRejectedValueOnce(new Error("offline"));
    view.emit("change");
    view.emit("change");
    expect(view.checks()).toBe("Checking…");
    await vi.advanceTimersByTimeAsync(400);
    expect(view.state()).toBe("Checks not loaded. Press Check again.");
    expect(view.listed()).toEqual(["block: Not Found"]);
    expect(view.checks()).toBe("1 issue");
  });

  it.each([
    [200, {}],
    [400, {}],
    [404, { error: "servererror".repeat(18) }],
    [500, { error: "Update failed" }],
    [503, { fields: { [altField]: "Unavailable" } }],
  ] as const)("says checks are not loaded on HTTP %i without a usable answer", async (status, body) => {
    const { content } = vehicleSection();
    const view = mountOutline(content, "missing", async () => Response.json(body, { status }));
    await vi.advanceTimersByTimeAsync(400);
    const notLoaded = () => {
      expect(view.checks()).toBe("Checks not loaded. Press Check again.");
      expect(view.topChip.textContent.trim(), "no number and no ✓").toBe("Checks");
      expect(view.listed()).toEqual([]);
      expect(view.general.hidden, "no word of the server").toBe(true);
    };
    notLoaded();
    expect(view.root.querySelectorAll("[data-outline-issue]")).toHaveLength(0);
    view.fetch.mockRejectedValueOnce(new Error("offline"));
    view.emit("change");
    expect(view.checks(), "asked again").toBe("Checking…");
    await vi.advanceTimersByTimeAsync(400);
    expect(view.fetch).toHaveBeenCalledTimes(2);
    notLoaded();
  });

  it.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")(
    "checks the stored content of every untouched W0 section against its saved mappings", async () => {
      const sqlite = db as SqliteDb & Pick<DatabaseSync, "exec">;
      sqlite.exec("PRAGMA foreign_keys = ON; BEGIN");
      sqlite.exec(snapshotToSql(fileURLToPath(liveCopy)));
      sqlite.exec("COMMIT");
      type Stored = { id: number; public_id: string; content_json: string };
      const rows: Stored[] = JSON.parse(readFileSync(new URL("sections.json", liveCopy), "utf8"));
      expect(rows.length).toBeGreaterThan(0);
      expect(db.prepare("SELECT id, public_id, content_json FROM leadgen_sections ORDER BY id").all())
        .toEqual(rows.map(({ id, public_id, content_json }) => ({ id, public_id, content_json })).sort((a, b) => a.id - b.id));
      const writes = db.prepare("SELECT total_changes() AS writes");
      const before = writes.get();
      const refused = [];
      for (const { id, public_id, content_json } of rows) {
        const reply = await call(db, "POST", sections + "/" + public_id + "/check-save", { content_json });
        if (reply.status !== 200 || reply.json.ok !== true) refused.push({ id, public_id, ...reply });
      }
      console.info(`W0 live copy: ${rows.length} checked, ${refused.filter(row => row.status === 400).length} HTTP 400`);
      expect(refused).toEqual([]);
      expect(writes.get()).toEqual(before);
    },
  );
});
