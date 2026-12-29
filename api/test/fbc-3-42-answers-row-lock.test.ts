import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { addSite, call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const qid = "q_plan";
const question = {
  type: "ButtonAnswerGroup", question_id: qid, question_key: "plan_report", internal_field: "plan", answer_type: "enum",
  choices: [
    { label: "Family", value: "family", analytics_id: "family" },
    { label: "Extended family", value: "family", analytics_id: "family" },
  ],
  props: { other: { enabled: true, label: "More plans", choices: [
    { label: "Solo", value: false, analytics_id: "family", style: { emphasis: "strong" } },
  ] } },
};

type Entity = { id: number; public_id: string };
type Section = Entity & { content_json: LeadgenSectionContent };
type List = "choice" | "other";
let db: SqliteDb;
let live: Section;
let draft: Section;

async function save<T>(method: string, path: string, body: unknown): Promise<T> {
  const result = await call(db, method, "/api/admin/leadgen/" + path, body);
  expect(result.status, method + " " + path + " " + JSON.stringify(result.json)).toBe(method === "POST" ? 201 : 200);
  return result.json as T;
}

async function open(section = live) {
  const path = "/admin/leadgen/sections/" + section.public_id + "/edit?inspector=2";
  const document = miniDocument(await page(db, path));
  // Mini DOM scans the whole document for each Studio selector. Only Choice is opened in this proof.
  for (const panel of document.querySelectorAll("[data-insp-entry]")) {
    if (panel.getAttribute("data-insp-entry") !== "part-choice") panel.parentNode!.removeChild(panel);
  }
  const url = new URL(path, "https://studio.test/");
  const location = { href: url.href, search: url.search, hash: url.hash };
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, env(db)));
  const window = { location, fetch, innerWidth: 1280, innerHeight: 900, addEventListener() {} };
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const firstPaint = script.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  // FULL-FK (ruling C-25): the page's widget chunk file runs first, as in the browser.
  const chunk = await servedWidgetChunk(document, env(db));
  // Run the served event wiring and select the part. First paint also starts the preview iframe.
  const studio = runInNewContext(chunk + "\n" + script.slice(0, firstPaint) + `
    return { select: selectComponent, collect: collectSection, changes: inspectorApi.changes,
      state: inspectorApi.studio.state, lock: inspectorApi.lock }; }());`, {
    document, window, location, fetch, URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
  }) as {
    select(id: string): void; collect(): { content_json: string }; changes(): unknown[];
    state(): { answer_maps: unknown[] };
    lock: { unlock(qid: string, field: string, value: string): Promise<boolean> };
  };
  studio.select(qid);
  const panel = document.querySelector('[data-insp-entry="part-choice"]')!;
  expect(panel.hidden).toBe(false);
  expect(document.querySelector("[data-insp-root]")!.getAttribute("data-insp-live")).toBe(String(section === live));
  function rows(list: List) {
    return panel.querySelectorAll('[data-insp-widget-slot="answers-table"] [data-' + list + '-row]');
  }
  function input(list: List, index: number, field: string) {
    return rows(list)[index]!.querySelector('[data-' + list + '-field="' + field + '"]')!;
  }
  function edit(list: List, index: number, field: string, value: string) {
    const node = input(list, index, field);
    expect(node.disabled).toBe(false);
    node.value = value;
    node.fire("input");
    node.fire("change");
  }
  function unlock(list: List, index: number, field: string) {
    button(input(list, index, field).closest("[data-choice-cell]")!, "Unlock…").click();
  }
  async function dialog() {
    await vi.waitFor(() => expect(document.querySelector("dialog[open]")).not.toBeNull());
    return document.querySelector("dialog[open]")!;
  }
  return { document, studio, fetch, rows, input, edit, unlock, dialog };
}

function button(host: MiniNode, label: string) {
  const found = host.querySelectorAll("button").find(node => node.textContent === label);
  expect(found, label).toBeDefined();
  return found!;
}

describe.skipIf(!hasSqlite)("live Answers and Other row locks in Studio", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    db = createDb();
    const body = { headline_text: "Pick a plan", activity: "quote_funnel", vertical: "finance",
      content_json: { components: [question] } };
    live = await save<Section>("POST", "sections", { ...body, section_name: "Plan selection" });
    draft = await save<Section>("POST", "sections", { ...body, section_name: "Draft plans" });
    const offer = await save<Entity>("POST", "offers", { offer_name: "Policy", activity: "quote_funnel",
      vertical: "finance", placements: ["default"], offer_type: "cpl", conversion_tracking_method: "s2s_postback",
      calls_provider_api: false, bid_source: "static", cap_enabled: false });
    await save("POST", "offers/" + offer.id + "/payload-schemas", { schema_json: { version: 1,
      root: { type: "object", children: [{ name: "plan", path: "data.plan", type: "string", source: "answer", internal_field: "plan" }] },
    } });
    await save("PATCH", "sections/" + live.id, { selected_offers: [offer.id], answer_maps: [{
      question_id: qid, offer_id: offer.id, offer_payload_field_path: "data.plan",
      provider_expected_type: "string", output_value_map: { family: "F" },
    }] });
    const quote = await save<Entity & { funnels: { variants: Entity[] }[] }>("POST", "quotes", {
      quote_name: "Plans", activity: "quote_funnel", verticals: ["finance"],
    });
    await save("PUT", "variants/" + quote.funnels[0]!.variants[0]!.id, { sections: [{ section_id: live.id }] });
    await save("POST", "quotes/" + quote.id + "/routing-rules", { rule_name: "Family routing", feed_name: "plans",
      conditions_json: { groups: [{ field: "plan", op: "eq", value: "family" }] } });
    addSite(db, "plans", "Plans", "finance");
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('plans', ?, 1)").run(quote.id);
  });
  afterAll(() => db.close());

  it("locks exactly the two protected cells of every saved row and allows new rows in both lists", async () => {
    const ui = await open();
    for (const list of ["choice", "other"] as const) {
      const count = list === "choice" ? 2 : 1;
      expect(ui.rows(list)).toHaveLength(count);
      ui.rows(list).forEach((row, index) => {
        for (const field of ["value", "analytics_id"]) {
          const input = ui.input(list, index, field);
          expect(input.disabled).toBe(true);
          const cell = input.closest("[data-choice-cell]")!;
          const sign = cell.querySelector('[data-insp-lock-sign][role="img"][aria-label="Locked"]');
          expect(sign?.querySelector("svg")).toBeTruthy();
          expect(button(cell, "Unlock…").disabled).toBe(false);
        }
        expect(row.querySelectorAll("input").filter(input => input.disabled)).toHaveLength(2);
      });
      ui.document.querySelector(list === "choice" ? "#lg-choice-add" : "[data-other-add]")!.click();
      ui.edit(list, count, "label", "New " + list);
      expect(ui.input(list, count, "value").value).toBe("new_" + list);
      expect(ui.input(list, count, "analytics_id").disabled).toBe(false);
    }
    ui.studio.select(qid);
    expect(ui.input("choice", 2, "value").disabled).toBe(false);
    expect(ui.input("other", 1, "value").disabled).toBe(false);
  });

  it("lists the saved offer map and rule, and Keep locked preserves the row without a write", async () => {
    const ui = await open();
    const unlock = vi.spyOn(ui.studio.lock, "unlock");
    ui.unlock("choice", 1, "value");
    expect(unlock).toHaveBeenCalledWith(qid, "value", "family");
    const panel = await ui.dialog();
    expect(panel.querySelectorAll("li").map(item => item.textContent)).toEqual([
      "Offer map · Policy · data.plan", "Routing rule · Family routing",
    ]);
    expect(ui.input("choice", 1, "value").disabled).toBe(true);
    button(panel, "Keep locked").click();
    await expect(unlock.mock.results[0]!.value).resolves.toBe(false);
    expect(ui.input("choice", 1, "value").disabled).toBe(true);
    expect(ui.studio.changes()).toEqual([]);
    expect(ui.fetch.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
  });

  it("confirms just the clicked row and column even when Answers and Other share literals", async () => {
    const ui = await open();
    const unlock = vi.spyOn(ui.studio.lock, "unlock");
    for (const [list, index, field] of [["choice", 1, "value"], ["other", 0, "analytics_id"]] as const) {
      ui.unlock(list, index, field);
      expect(unlock).toHaveBeenLastCalledWith(qid, field, "family");
      button(await ui.dialog(), "Unlock").click();
      await expect(unlock.mock.results.at(-1)!.value).resolves.toBe(true);
      expect(ui.input(list, index, field).disabled).toBe(false);
    }
    expect(ui.studio.changes()).toEqual([]);
    expect(ui.fetch.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
    ui.studio.select(qid);
    expect(ui.input("choice", 0, "value").disabled).toBe(true);
    expect(ui.input("choice", 1, "analytics_id").disabled).toBe(true);
    expect(ui.input("other", 0, "value").disabled).toBe(true);
    ui.edit("other", 0, "analytics_id", "solo_click");
    expect(ui.studio.changes()).toEqual([expect.objectContaining({ path: "props.other" })]);
    ui.edit("choice", 1, "value", "extended");
    const expected = structuredClone(question);
    expected.choices[1]!.value = "extended";
    expected.props.other.choices[0]!.analytics_id = "solo_click";
    expect(JSON.parse(ui.studio.collect().content_json).components[0]).toEqual(expected);
    const next = await open();
    expect(next.input("choice", 1, "value").disabled).toBe(true);
    expect(next.input("other", 0, "analytics_id").disabled).toBe(true);
  });

  it("keeps exact locked literals on label edits, including duplicates and a boolean Other value", async () => {
    const ui = await open();
    ui.edit("choice", 0, "label", "Extended family");
    ui.edit("other", 0, "label", "Different label");
    const expected = structuredClone(question);
    expected.choices[0]!.label = "Extended family";
    expected.props.other.choices[0]!.label = "Different label";
    expect(JSON.parse(ui.studio.collect().content_json).components[0]).toEqual(expected);
    for (const list of ["choice", "other"] as const) {
      expect(ui.input(list, 0, "analytics_id").disabled).toBe(true);
      expect(ui.input(list, 0, "analytics_id").getAttribute("data-auto")).toBe("false");
    }
  });

  it("preserves an empty saved value and an absent analytics ID when a legacy row's label changes", async () => {
    // Older stored content can lack an ID that today's admin validator requires on a new row.
    const content = structuredClone(live.content_json);
    const part = content.components[0]!;
    part.choices![0]!.value = "";
    part.choices![1]!.value = " family ";
    const other = part.props!.other as { choices: { label: string; analytics_id?: string }[] };
    delete other.choices[0]!.analytics_id;
    db.prepare("SAVEPOINT legacy_answer").run();
    try {
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify(content), live.id);
      const ui = await open();
      const maps = structuredClone(ui.studio.state().answer_maps);
      ui.edit("choice", 0, "label", "Renamed family");
      ui.edit("choice", 1, "label", "Group plan");
      ui.edit("other", 0, "label", "Renamed solo");
      part.choices![0]!.label = "Renamed family";
      part.choices![1]!.label = "Group plan";
      other.choices[0]!.label = "Renamed solo";
      expect(ui.input("choice", 0, "value").value).toBe("");
      expect(ui.input("other", 0, "analytics_id").value).toBe("");
      expect(ui.studio.state().answer_maps).toEqual(maps);
      expect(ui.studio.collect().content_json).toBe(JSON.stringify(content));
    } finally {
      db.prepare("ROLLBACK TO legacy_answer").run();
      db.prepare("RELEASE legacy_answer").run();
    }
  });

  it("keeps the draft editor editable and collects exactly the two manually changed cells", async () => {
    const ui = await open(draft);
    for (const list of ["choice", "other"] as const) {
      for (const row of ui.rows(list)) expect(row.textContent).not.toContain("Unlock…");
    }
    ui.edit("choice", 0, "analytics_id", "draft_click");
    ui.edit("other", 0, "value", "draft_solo");
    const expected = JSON.parse(JSON.stringify(draft.content_json));
    expected.components[0].choices[0].analytics_id = "draft_click";
    expected.components[0].props.other.choices[0].value = "draft_solo";
    expect(ui.studio.collect().content_json).toBe(JSON.stringify(expected));
  });

  it("preserves the saved JSON through the Studio Save button on an untouched live section", async () => {
    const ui = await open();
    const stored = () => (db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(live.id) as { content_json: string }).content_json;
    const original = stored();
    const rowChanges = db.prepare("SELECT total_changes() AS count");
    const beforeSave = rowChanges.get();
    expect(ui.studio.changes()).toEqual([]);
    expect(ui.studio.collect().content_json).toBe(original);
    const saveButton = ui.document.getElementById("lg-section-save")!;
    const alreadyDisabled = saveButton.disabled;
    saveButton.click();
    if (!alreadyDisabled) await vi.waitFor(() => expect(saveButton.disabled).toBe(false));
    for (const [index, [path, init]] of ui.fetch.mock.calls.entries()) {
      if (init?.method !== "PATCH") continue;
      expect(path).toBe("/api/admin/leadgen/sections/" + live.public_id);
      expect(JSON.parse(String(init.body)).content_json).toBe(original);
      expect((await ui.fetch.mock.results[index]!.value).status).toBe(200);
    }
    await Promise.all(ui.fetch.mock.results.map(result => result.value));
    expect(stored()).toBe(original);
    expect(rowChanges.get()).toEqual(beforeSave);
  });
});
