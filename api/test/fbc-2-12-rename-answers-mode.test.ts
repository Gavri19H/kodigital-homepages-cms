import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { module as play } from "../src/admin/leadgen/studio/play";
import { validateSectionContent, type LeadgenComponentNode as Part, type LeadgenSectionContent as Content } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { COMPONENT_CATALOG } from "../src/public/leadgen/components/registry";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { __resetDynamicRegistryForTests, dynComponents } from "../src/public/leadgen/dynamic/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { mapsNotices } from "./helpers/studio-maps-notices";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const base = "/api/admin/leadgen";
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const sectionFields = { section_name: "Contact", headline_text: "Tell us about yourself", activity: "quote_funnel", vertical: "finance" };
const questions: Part[] = [
  { type: "ButtonAnswerGroup", question_id: "age", question_key: "age_key", internal_field: "age_group", required: true,
    props: { label: "Your age" }, valid_values: ["adult", "senior"], choices: [
      { label: "18–64", value: "adult", analytics_id: "age_adult" },
      { label: "65+", value: "senior", analytics_id: "age_senior" },
    ] },
  { type: "FreeTextQuestion", question_id: "first", internal_field: "first_name", required: true },
];
const design = getFunnelDesign("default");
let db: SqliteDb;
beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(() => { db = createDb(); });
afterEach(() => db.close());

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const reply = await call(db, method, base + path, body);
  expect(reply.status, path + " " + JSON.stringify(reply.json.fields)).toBeLessThan(300);
  return reply.json as T;
}
type Section = { public_id: string; id: number; content_json: Content; content_version: number; section_mapping_version: number };
const saveSection = (content: Content) => request<Section>("POST", "/sections", { ...sectionFields, content_json: content });

// Boot the shipped V2 island with the real outline, breadcrumb and Save controls.
async function openOutline(id: string) {
  const served = miniDocument(await page(db, "/admin/leadgen/sections/" + id + "/edit?inspector=2"));
  const document = miniDocument("<html><body></body></html>");
  for (const selector of [...mapsNotices, '[data-studio-module="outline"]', "[data-studio-breadcrumb]", "#lg-studio-meta",
    "#lg-section-data", "#lg-section-save", "#lg-section-name", "#lg-section-activity", "#lg-section-vertical",
    "#lg-section-headline", "#lg-section-subheadline", "[data-studio-dirty-indicator]"]) {
    document.body!.appendChild(served.querySelector(selector)!);
  }
  const bindings = env(db);
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, bindings));
  // With focus in no control, the browser reports the body on Save.
  Object.defineProperty(document, "activeElement", { get: () => document.body });
  const studio = runInNewContext(SECTION_STUDIO_SCRIPT + "\nwindow.__LG_INSPECTOR__.studio", {
    document, window: { document, location: { search: "?inspector=2" }, addEventListener() {} },
    fetch, URLSearchParams, setTimeout() {}, clearTimeout() {},
  }) as { state(): { content: Content }; selected(): Part | null; undo(): void; redo(): void };
  const row = (qid: string) => document.querySelector(`[data-outline-qid="${qid}"] [data-outline-row="part"]`)!;
  // Design: approved prototype #v-studio, Layers (tools/p10/checklists/D-02-layers.json): a row says the part's plain name, then its first
  // words. A name typed by the operator stands where the first words stand (PLAN-P07 WI-05).
  const words = (button: MiniNode, plain: string) => {
    const text = button.textContent.replace(/\s+/g, " ").trim();
    expect(text.startsWith(plain), text + " starts with " + plain).toBe(true);
    return text.slice(plain.length).trim();
  };
  const crumb = (qid: string) => document.querySelector(`[data-crumb="${qid}"]`)!.textContent;
  function edit(button: MiniNode, how: "Enter" | "dblclick" = "Enter") {
    const event = how === "Enter" ? button.fire("keydown", { key: how }) : button.fire(how);
    expect(event.defaultPrevented).toBe(true);
    const label = document.querySelector("[data-outline-name-editor]")!;
    expect(label.textContent).toBe("Name in the outline");
    const field = label.querySelector("input")!;
    expect(field.getAttribute("placeholder")).toBe("Type a name");
    expect(field.getAttribute("maxlength")).toBe("80");
    return (value: string, key = "Enter") => {
      field.value = value;
      expect(field.fire("keydown", { key }).defaultPrevented).toBe(true);
      expect(document.querySelector("[data-outline-name-editor]")).toBeNull();
    };
  }
  async function save() {
    const button = document.getElementById("lg-section-save")!;
    button.click();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
  }
  return { document, studio, row, words, crumb, edit, save, fetch };
}

// GitHub runner is ~3× slower; heavy real-Studio harness
it("renames a nested question and its group, saves through PATCH and reopens from GET with identical visitor bytes", { timeout: 60_000 }, async () => {
  const saved = await saveSection({ components: [{ type: "Stack", question_id: "group", children: questions }] });
  const path = "/sections/" + saved.public_id;
  const quote = await request<{ funnels: { variants: { public_id: string }[] }[] }>("POST", "/quotes", {
    quote_name: "Outline", activity: "quote_funnel", verticals: ["finance"],
  });
  const variant = "/variants/" + quote.funnels[0]!.variants[0]!.public_id;
  await request("PUT", variant, { sections: [{ section_id: saved.id }] });
  const preview = () => request<{ preview: { html: string }; config: { sections: unknown[] } }>("POST", variant + "/preview", { mode: "section" });
  const before = await preview();
  const events = async (content_json: Content) =>
    (await request<SimReply>("POST", "/sections/preview", { content_json, runtime: true })).preview.events_html;
  const beforeEvents = await events(saved.content_json);
  expect(beforeEvents).toContain("data-lg-runtime-version");
  expect(before.config.sections).toHaveLength(1);
  expect(before.preview.html).toContain("18–64");
  const ui = await openOutline(saved.public_id);
  ui.edit(ui.row("age"))("Your age");
  ui.edit(ui.row("age"), "dblclick")("Discard this", "Escape");
  expect(ui.studio.state().content).toEqual(saved.content_json);
  const writes = db.prepare("SELECT total_changes() AS count");
  const untouched = writes.get();
  // R1-b2 ruling: an untouched Save is disabled and sends nothing.
  const saveButton = ui.document.getElementById("lg-section-save")!;
  expect(saveButton.disabled).toBe(true);
  saveButton.click();
  await new Promise(resolve => setImmediate(resolve));
  expect(ui.fetch.mock.calls.filter(([, init]) => init?.method === "PATCH")).toEqual([]);
  expect(writes.get()).toEqual(untouched);

  ui.edit(ui.row("group"))("  Contact questions  ");
  ui.edit(ui.row("age"), "dblclick")("  Age <internal>  ");
  expect([ui.crumb("group"), ui.crumb("age")]).toEqual(["Contact questions", "Age <internal>"]);
  ui.studio.undo();
  expect(ui.words(ui.row("age"), "Choice")).toBe("Your age");
  ui.studio.redo();
  expect(ui.words(ui.row("age"), "Choice")).toBe("Age <internal>");
  await ui.save();
  expect(ui.fetch.mock.calls.some(([url, init]) => url === base + path && init?.method === "PATCH")).toBe(true);
  const reloaded = await request<Section>("GET", path);
  const expected = structuredClone(saved.content_json);
  expected.components[0]!.props = { dyn: { name: "Contact questions" } };
  expected.components[0]!.children![0]!.props!.dyn = { name: "Age <internal>" };
  expect(reloaded.content_json).toEqual(expected);
  expect(reloaded.content_version).toBe(saved.content_version);
  expect(reloaded.section_mapping_version).toBe(saved.section_mapping_version);
  expect(await events(reloaded.content_json)).toBe(beforeEvents);
  expect(JSON.stringify(await preview())).toBe(JSON.stringify(before));
  const reopened = await openOutline(saved.public_id);
  reopened.row("age").click();
  expect(reopened.words(reopened.row("age"), "Choice")).toBe(reopened.crumb("age"));
  expect(reopened.words(reopened.row("group"), "Group")).toBe("Contact questions");
  expect(reopened.crumb("group")).toBe("Contact questions");
  reopened.edit(reopened.row("age"))("  ");
  reopened.edit(reopened.row("group"))("");
  await reopened.save();
  expect((await request<Section>("GET", path)).content_json).toEqual(saved.content_json);
  expect(JSON.stringify(await preview())).toBe(JSON.stringify(before));

  // A real visitor edit in the same PATCH still takes the normal publishing path.
  expected.components[0]!.children![0]!.choices![0]!.label = "18 through 64";
  const amended = await request<Section>("PATCH", path, { content_json: expected });
  expect(amended.content_version).toBeGreaterThan(saved.content_version);
  expect((await preview()).preview.html).toContain("18 through 64");
});

it("renames kept and identity-less parts and clears only the name from existing options", { timeout: 60_000 }, async () => {
  const story = { type: "Story", props: { slides: [{ text: "First", time: 3 }, { text: "Next", time: 2 }] } };
  const saved = await saveSection({ components: [
    { type: "TrustBar", question_id: "trust", props: { dyn: { hidden: false } } },
    { type: "Stack", question_id: "layout", children: [story as unknown as Part] },
    { ...story, question_id: "old-slides", props: { ...story.props, dyn: {} } } as unknown as Part,
  ] });
  const ui = await openOutline(saved.public_id);
  const storyRow = () => ui.document.querySelector('[data-outline-path="components[1].children[0]"] [data-outline-row="part"]')!;
  ui.edit(ui.row("trust"))("Reviewed");
  ui.edit(ui.row("layout"))("Presentation");
  ui.edit(storyRow(), "dblclick")("Slides");
  expect(storyRow().textContent).toMatch(/(^|\s)Slides$/); // an older part: its plain name is not drawn in the design
  expect(ui.document.querySelector("[data-outline-path-crumb]")!.textContent).toBe("Slides");
  expect(ui.crumb("layout")).toBe("Presentation");
  expect(ui.studio.state().content.components[1]?.children?.[0]).not.toHaveProperty("question_id");
  ui.document.querySelector('[data-crumb="layout"]')!.click();
  expect(ui.studio.selected()?.question_id).toBe("layout");
  expect(ui.document.querySelector("[data-outline-path-crumb]")).toBeNull();
  ui.edit(ui.row("old-slides"))("Other slides");
  ui.edit(ui.row("trust"))("");
  expect(ui.studio.state().content.components[0]).toEqual(saved.content_json.components[0]);
  const stored = await request<Section>("PATCH", "/sections/" + saved.public_id, { content_json: ui.studio.state().content });
  expect(stored.content_version).toBe(saved.content_version);
  const visitor = (s: Section) => JSON.stringify(projectSectionComponents(s.content_json.components));
  expect(visitor(stored)).toBe(visitor(saved));
  expect(visitor(stored)).toContain("show_as");
  expect(renderSectionComponents(stored.content_json.components, design)).toBe(renderSectionComponents(saved.content_json.components, design));
});

it("validates K2-02 independently of part type and preserves the duplicate Continue rule", () => {
  expect(ALL_KEYS.find(key => key.id === "K2-02")).toMatchObject({ record: "part", path: "props.dyn.name",
    backs: ["fn-outline/part/name-in-the-outline"] });
  for (const type of [...Object.keys(COMPONENT_CATALOG), ...dynComponents().map(part => part.type)]) {
    const part = { type, question_id: "part" };
    const validate = (node: object) => validateSectionContent({ components: [node] });
    expect(validate({ ...part, props: { dyn: { name: "x".repeat(80) } } }), type).toEqual(validate(part));
  }
  for (const name of ["", " ", " padded ", "x".repeat(81), null, false, {}]) {
    const part = { type: "TextBlock", question_id: "part", props: { dyn: { name } } };
    expect(validateSectionContent({ components: [part] }).errors).toEqual([
      expect.objectContaining({ path: "components[0].props.dyn.name", code: "invalid_outline_name" }),
    ]);
  }
  const nodes: Part[] = ["first", "second"].map(question_id => ({ type: "ContinueButton", question_id }));
  const ctx = { headline_text: "Next", subheadline_text: null, continue_mode: "button" as const };
  const html = renderSectionComponents(nodes, design, ctx);
  const checked = validateSectionContent({ components: nodes });
  expect(checked.warnings.some(w => w.code === "duplicate_continue")).toBe(true);
  nodes[1]!.props = { dyn: { name: "Second button" } };
  expect(validateSectionContent({ components: nodes })).toEqual(checked);
  expect(renderSectionComponents(nodes, design, ctx)).toBe(html);
});

it.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")("keeps every W0 section's public projection and markup byte-identical after naming every part", async () => {
  const rows: LeadgenSectionRow[] = JSON.parse(readFileSync(liveCopy, "utf8"));
  const snapshot = snapshotToSql(fileURLToPath(new URL(".", liveCopy)));
  (db as SqliteDb & Pick<DatabaseSync, "exec">).exec("PRAGMA foreign_keys = ON; BEGIN;\n" + snapshot + "\nCOMMIT;");
  const html = (section: LeadgenSectionRow) => renderVariantSectionsHtml([{ position: 0, section }], design, null);
  let count = 0;
  function rename(parts: Part[]) {
    for (const part of parts) {
      part.props ??= {};
      expect(part.props.dyn).toBeUndefined();
      part.props.dyn = { name: "Editor part " + ++count };
      if (part.children) rename(part.children);
    }
  }
  for (const row of rows) {
    const content: Content = JSON.parse(row.content_json);
    const original = JSON.stringify(projectSectionComponents(content.components, true));
    const originalHtml = html(row);
    const originalChecks = validateSectionContent(content);
    rename(content.components);
    expect(validateSectionContent(content), String(row.id)).toEqual(originalChecks);
    const path = "/sections/" + row.public_id;
    await request("PATCH", path, { content_json: content });
    const loaded = await request<Section>("GET", path);
    expect(loaded.content_json, String(row.id)).toEqual(content);
    expect(loaded.content_version).toBe(row.content_version);
    expect(loaded.section_mapping_version).toBe(row.section_mapping_version);
    expect(JSON.stringify(projectSectionComponents(loaded.content_json.components, true)), String(row.id)).toBe(original);
    expect(html({ ...row, content_json: JSON.stringify(loaded.content_json) }), String(row.id)).toBe(originalHtml);
  }
  expect(count).toBeGreaterThan(0);
  console.info(`W0 live copy: ${rows.length} sections, ${count} renamed parts`);
});

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
type SimReply = { preview: { events_html: string }; dependencies?: { continue_blocked: boolean; blocking_question_ids: string[] } };
function openPlay(storage: Storage, content: Content = { components: questions }) {
  const document = miniDocument(play.html({ sectionPublicId: null, quoteId: null, live: false }) +
    '<textarea id="lg-dependency-answers"></textarea><div class="studio-cell-canvas"></div>');
  const studio = { state: () => ({ public_id: null, content }), draftSection: () => ({ content }), on() {} };
  const bindings = env(db);
  const runs: { body: { sim?: { answers: unknown }; runtime: boolean }; reply: SimReply }[] = [];
  let message!: (event: { source: unknown; data: unknown }) => void;
  runInNewContext(play.script, { document, AbortController,
    DOMParser: class {
      parseFromString(html: string) {
        const doc = miniDocument(html);
        // outerHTML serializes script and style as raw text in srcdoc.
        Object.defineProperty(doc.documentElement, "outerHTML", { get: () => doc.root.innerHTML.replace(
          /(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2>)/gi,
          (_, open, _tag, raw: string, close) => open + raw.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") + close,
        ) });
        return doc;
      }
    },
    window: { localStorage: storage, addEventListener(_type: string, fn: typeof message) { message = fn; },
      __LG_INSPECTOR__: { module: (_key: string, impl: { mount(root: MiniNode, api: typeof studio): void }) => impl.mount(document.root, studio) },
      fetch: async (url: string, init: RequestInit) => {
        const response = await admin.request(url, init, bindings);
        runs.push({ body: JSON.parse(String(init.body)), reply: await response.clone().json() as SimReply });
        return response;
      },
    },
  });
  const select = (mode: string) => document.querySelector(`[data-play-mode="${mode}"]`)!.click();
  const current = () => document.querySelector('[data-play-mode][aria-pressed="true"]')!.textContent;
  async function run(samples: string) {
    document.getElementById("lg-dependency-answers")!.value = samples;
    document.querySelector("[data-play-screen]")!.click();
    await vi.waitFor(() => expect(document.querySelector(".studio-play-surface iframe"), document.querySelector("[data-play-status]")!.textContent).not.toBeNull());
    const result = runs.at(-1)!;
    expect(result.body.runtime).toBe(true);
    const source = { postMessage: vi.fn() };
    Object.assign(document.querySelector(".studio-play-surface iframe")!, { contentWindow: source });
    message({ source, data: { type: "lg-play-ready" } });
    const payload = source.postMessage.mock.calls[0]![0];
    expect(payload.type).toBe("lg-play-document");
    const played = miniDocument(payload.html);
    expect(played.getElementById("lg-funnel-root")!.getAttribute("data-lg-preview")).toBe("1");
    expect(played.getElementById("lg-config")!.textContent).toBe(miniDocument(result.reply.preview.events_html).getElementById("lg-config")!.textContent);
    return result;
  }
  return { select, current, run, document };
}

it("uses the selected mode on the real runtime preview request and remembers it across Studio loads", async () => {
  const prefs = new Map<string, string>();
  const storage: Storage = { getItem: key => prefs.get(key) ?? null, setItem: (key, value) => { prefs.set(key, value); } };
  const ui = openPlay(storage);
  expect(ui.current()).toBe("Use sample answers");
  expect(prefs.size).toBe(0);
  const samples = { age_group: "adult", first_name: "Alex" };
  const complete = await ui.run(JSON.stringify(samples));
  expect(complete.body.sim).toEqual({ answers: samples });
  expect(complete.reply.dependencies?.continue_blocked).toBe(false);
  const partial = await ui.run(JSON.stringify({ age_group: "adult" }));
  expect(partial.reply.dependencies?.blocking_question_ids).toEqual(["first"]);
  ui.select("ask");
  expect(ui.current()).toBe("Ask me");
  const ask = await ui.run(JSON.stringify(samples));
  expect(ask.body).not.toHaveProperty("sim");
  expect(ask.reply).not.toHaveProperty("dependencies");
  const runtimeConfig = (reply: SimReply) => miniDocument(reply.preview.events_html).getElementById("lg-config")!.textContent;
  expect(runtimeConfig(complete.reply)).toBe(runtimeConfig(ask.reply));
  const reopened = openPlay(storage);
  expect(reopened.current()).toBe("Ask me");
  reopened.select("sample");
  expect(openPlay(storage).current()).toBe("Use sample answers");
});

it("keeps the chips usable with blocked storage and omits malformed or empty samples", async () => {
  const blocked = () => { throw new Error("Storage unavailable"); };
  const ui = openPlay({ getItem: blocked, setItem: blocked });
  expect(ui.current()).toBe("Use sample answers");
  ui.select("ask");
  expect(ui.current()).toBe("Ask me");
  ui.select("sample");
  for (const text of ["", "{}", "[]", "{"]) expect((await ui.run(text)).body).not.toHaveProperty("sim");
});

it("R7 Z Play warns inline about invalid sample answers and clears the warning on correction", async () => {
  const sections: LeadgenSectionRow[] = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
  const walk22 = JSON.parse(sections.find(row => row.id === 81)!.content_json);
  const ui = openPlay({ getItem: () => null, setItem() {} }, walk22);
  const warning = () => ui.document.querySelector("[data-sample-error]")?.textContent;
  for (const invalid of ['{"primaryGoal":', "[]"]) {
    expect((await ui.run(invalid)).body).not.toHaveProperty("sim");
    expect(warning()).toMatch(/sample answers/i);
  }
  const answers = { primaryGoal: "confidence" };
  expect((await ui.run(JSON.stringify(answers))).body.sim).toEqual({ answers });
  expect(warning()).toBe("");
  await ui.run("   ");
  expect(warning()).toBe("");
});

// The list hears every letter typed on the page, for a title typed in a panel. A letter in its own name box is no title.
it("the name box stays while a name is typed, from the first try after opening", { timeout: 60_000 }, async () => {
  const saved = await saveSection({ components: [{ type: "Stack", question_id: "group", children: questions }] });
  const ui = await openOutline(saved.public_id);
  const field = () => ui.document.querySelector("[data-outline-name-editor] input");
  for (const tried of ["first", "second"]) {
    ui.row("age").fire("dblclick");
    let word = "";
    for (const letter of "Age") {
      expect(field(), `${tried} try, after "${word}"`).not.toBeNull();
      word += letter;
      field()!.value = word;
      field()!.fire("input");
      await new Promise(done => setImmediate(done));
    }
    expect(field()!.value).toBe("Age");
    field()!.fire("keydown", { key: "Escape" });
  }
});
