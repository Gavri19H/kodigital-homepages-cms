import { popupDocument, popupGlobals, ruleRows, ruleDetail } from "./helpers/popup-tab";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
let db: SqliteDb;
let quote: string;
const settingsPath = () => api + "/dyn/l7/settings?quote=" + quote;
const link = (popup: string) => "?popup=" + encodeURIComponent(popup) + "#tab=dyn-popups";
const changes = () => db.prepare("SELECT total_changes() AS writes").get();

async function request(method: string, path: string, body?: unknown, expected = 200) {
  const result = await call(db, method, path, body);
  expect(result.status, JSON.stringify(result.json)).toBe(expected);
  return result.json;
}

function section(name: string, mode: "popup" | null = "popup", status = "active") {
  const id = mintPublicId("section");
  db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, ?, 'quote_funnel', 'life', ?, '{"components":[]}', ?, ?)`).run(id, name, name, mode, status);
  return id;
}

async function openTab(suffix: string) {
  const location = new URL("/admin/leadgen/quotes/" + quote + "/edit" + suffix, "https://cms.test");
  const html = await page(db, location.pathname + location.search);
  const document = popupDocument(html);
  const panel = document.querySelector('[data-panel="dyn-popups"]')!;
  const fetch = vi.fn((path: string, init?: RequestInit) => admin.request(path, init, env(db)));
  const script = popupsQuoteTab.script!;
  expect(html).toContain(script);
  runInNewContext(script, { ...popupGlobals, document, window: { ...popupGlobals, location, addEventListener() { } }, fetch });
  const save = panel.querySelector("[data-l7-save]")!;
  // Loaded once the rule fields are on (INT-F10: Save itself stays off until a change).
  await vi.waitFor(() => expect(save.closest("[data-l7-quote]")!.querySelector("[data-l7-fields]")!.disabled).toBe(false));
  return {
    panel, save, rows: panel.querySelector("[data-l7-rows]")!, status: panel.querySelector("[data-l7-status]")!,
    requests: () => fetch.mock.calls.map(([path, init]) => [init?.method ?? "GET", path]),
  };
}

describe.skipIf(!hasSqlite)("L10-40 Pop-ups tab receiver", () => {
  beforeEach(async () => {
    db = createDb();
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    const created = await request("POST", api + "/quotes", {
      quote_name: "Membership", activity: "quote_funnel", verticals: ["life"],
    }, 201);
    quote = created.public_id as string;
    await markNewerEngine(db); // CR-S2-8 (fix round 2): pop-ups are a newer-engine feature (the pop-up rules save is guarded; its area is an engine input)
  });
  afterEach(() => { vi.unstubAllGlobals(); db.close(); });

  it("opens an editable draft for the linked section and persists it only on Save", async () => {
    const savedRule = { id: "welcome", popup: section("Welcome"), trigger: { kind: "leave" },
      where: [], once: "screen_visit", shape: "sheet", if_another_open: "open_top" };
    const target = section("Welcome");
    await request("PUT", settingsPath(), { rules: [savedRule] });
    const before = changes();
    const ui = await openTab(link(target));
    expect(ruleRows(ui.rows)).toHaveLength(2);
    const draft = ruleDetail(ui.rows, 1);
    expect(draft.querySelector('[name="popup"]')!.value).toBe(target);
    const when = draft.querySelector('[name="kind"]')!;
    expect(when.value).toBe("");
    expect(when.focused).toBe(true);
    when.value = "back_press";
    when.fire("change");
    expect(ui.requests()).toEqual([["GET", settingsPath()]]);
    expect(changes()).toEqual(before);

    ui.save.click();
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved."));
    expect(ui.requests()).toEqual([["GET", settingsPath()], ["PUT", settingsPath()]]);
    expect((await request("GET", settingsPath())).rules).toEqual([savedRule, {
      id: ruleRows(ui.rows)[1]!.getAttribute("data-l7-rule"), popup: target, trigger: { kind: "back_press" }, where: [], once: true,
    }]);
  });

  it("focuses the first matching saved rule in place and preserves every rule on an untouched Save", async () => {
    const target = section("Help");
    const other = { id: "other", popup: section("Help"), where: [], once: true, trigger: { kind: "manual" } };
    const rules = [
      other,
      { ...other, id: "first", popup: target, shape: "toast", show_when: { when: "member", op: "eq", value: false } },
      { ...other, id: "second", popup: target, once: false, trigger: { kind: "leave" } },
    ];
    await request("PUT", settingsPath(), { rules });
    const before = changes();
    const ui = await openTab(link(target));
    expect(ruleRows(ui.rows).map(row => row.getAttribute("data-l7-rule"))).toEqual(["other", "first", "second"]);
    const focused = ui.rows.querySelectorAll('[name="popup"]').filter(control => control.focused);
    expect(focused).toHaveLength(1);
    expect(focused[0]!.value).toBe(target);
    expect(ruleDetail(ui.rows, 1).querySelector('[name="popup"]') === focused[0]).toBe(true);
    expect(ui.requests()).toEqual([["GET", settingsPath()]]);
    expect(changes()).toEqual(before);
    // INT-F10 ruling: no-op save writes nothing — the untouched Save stays off and sends no request.
    expect(ui.save.disabled).toBe(true);
    ui.save.click();
    await Promise.resolve();
    expect(ui.requests()).toEqual([["GET", settingsPath()]]);
    expect(changes()).toEqual(before);
    expect((await request("GET", settingsPath())).rules).toEqual(rules);
  });

  it("resolves an active linked pop-up beyond the settings picker's 200 choices", async () => {
    const target = section("Original notice");
    for (let i = 0; i < 200; i++) section("Newer notice " + i);
    const before = changes();
    const ui = await openTab(link(target));
    expect(ruleRows(ui.rows)).toHaveLength(1);
    const picker = ruleDetail(ui.rows, 0).querySelector('[name="popup"]')!;
    expect(picker.value).toBe(target);
    expect(picker.querySelectorAll("option").find(option => option.value === target)?.textContent).toBe("Original notice");
    expect(ui.panel.querySelector("[data-l7-empty]")!.hidden).toBe(true);
    expect(ui.requests()).toEqual([["GET", settingsPath()], ["GET", api + "/sections/" + target]]);
    expect(changes()).toEqual(before);
  });

  it("keeps a screen, an archived pop-up and a missing section out of the rule drafts", async () => {
    const targets = [section("A screen", null), section("Retired notice", "popup", "archived"), mintPublicId("section")];
    const before = changes();
    for (const target of targets) {
      const ui = await openTab(link(target));
      expect(ruleRows(ui.rows)).toHaveLength(0);
      expect(ui.status.textContent).toBe("This pop-up is gone. Pick another.");
      expect(ui.requests()).toEqual([["GET", settingsPath()], ["GET", api + "/sections/" + target]]);
    }
    expect(changes()).toEqual(before);
  });

  it("leaves ordinary tab visits and the Add a pop-up rule button working as before", async () => {
    const target = section("Help");
    const before = changes();
    for (const suffix of ["#tab=dyn-popups", link(""), "?popup=" + target + "#tab=dyn-variables"]) {
      const ui = await openTab(suffix);
      expect(ruleRows(ui.rows)).toHaveLength(0);
      ui.panel.querySelector("[data-l7-add]")!.click();
      const popup = ui.rows.querySelector('[name="popup"]')!;
      expect(popup.value).toBe("");
      expect(popup.focused).toBe(true);
      expect(ui.rows.querySelector('[name="kind"]')!.value).toBe("after_answer");
      expect(ui.requests()).toEqual([["GET", settingsPath()]]);
    }
    expect(changes()).toEqual(before);
  });
});
