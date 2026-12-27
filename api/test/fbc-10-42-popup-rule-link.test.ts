import { popupDocument, popupGlobals, ruleRows, ruleDetail } from "./helpers/popup-tab";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import admin from "../src/admin/router";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: Entity[] };
const api = "/api/admin/leadgen";
let db: SqliteDb;
let quote: Quote;
let shared: string;
let other: string;
const settingsPath = () => api + "/dyn/l7/settings?quote=" + quote.public_id;

async function request<T>(method: string, path: string, body: unknown, status: number) {
  const reply = await call(db, method, path, body);
  expect(reply.status, JSON.stringify(reply.json)).toBe(status);
  return reply.json as T;
}

async function popup(name: string) {
  const section = await request<Entity>("POST", api + "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", display_mode: "popup",
    content_json: { components: [{ type: "TextBlock", question_id: "offer", props: { text: name } }] },
  }, 201);
  return section.public_id;
}

async function openTab(linkedPopup?: string) {
  const query = linkedPopup ? "?popup=" + encodeURIComponent(linkedPopup) : "";
  const location = new URL("/admin/leadgen/quotes/" + quote.public_id + "/edit" + query + "#tab=dyn-popups", "https://cms.test");
  const html = await page(db, location.pathname + location.search);
  const document = popupDocument(html);
  const fetch = vi.fn((path: string, init?: RequestInit) => admin.request(path, init, env(db)));
  const script = popupsQuoteTab.script!;
  expect(html).toContain(script);
  runInNewContext(script, { ...popupGlobals, document, window: { ...popupGlobals, location, addEventListener() { } }, fetch });
  const save = document.querySelector("[data-l7-save]")!;
  // Loaded once the rule fields are on (INT-F10: Save itself stays off until a change).
  await vi.waitFor(() => expect(save.closest("[data-l7-quote]")!.querySelector("[data-l7-fields]")!.disabled).toBe(false));
  return { document, rows: document.querySelector("[data-l7-rows]")!, location, fetch, save };
}

function pickPopup(row: MiniNode, section: string) {
  const picker = row.querySelector('[name="popup"]')!;
  picker.value = section;
  picker.fire("change");
}

describe.skipIf(!hasSqlite)("L10-42 Pop-ups tab Section Studio links", () => {
  beforeEach(async () => {
    db = createDb();
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    quote = await request<Quote>("POST", api + "/quotes", {
      activity: "quote_funnel", quote_name: "Membership", verticals: ["life"],
    }, 201);
    await markNewerEngine(db); // CR-S2-8 (fix round 2): pop-ups are a newer-engine feature (the pop-up rules save is guarded; its area is an engine input)
    shared = await popup("Membership offer");
    other = await popup("Renewal offer");
    await request("PUT", settingsPath(), { rules: [
      { id: "on-leave", popup: shared, trigger: { kind: "leave" } },
      { id: "on-back", popup: shared, trigger: { kind: "back_press" } },
    ] }, 200);
  });
  afterEach(() => { db.close(); vi.unstubAllGlobals(); });

  it("links each saved rule to its own address and leaves a preselected draft unlinked with zero writes on open", async () => {
    await request("POST", api + "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Second funnel" }, 201);
    const changes = () => db.prepare("SELECT total_changes() AS writes").get();
    const before = changes();
    const { rows, location, fetch } = await openTab(other);
    expect(ruleRows(rows)).toHaveLength(3);
    const links = ruleRows(rows).map((_, i) => ruleDetail(rows, i).querySelectorAll("a").length);
    expect(links).toEqual([1, 1, 0]);

    for (const id of ["on-leave", "on-back"]) {
      const row = ruleDetail(rows, ruleRows(rows).findIndex(r => r.getAttribute("data-l7-rule") === id));
      const link = row.querySelector("a")!;
      expect(link.textContent.trim()).toMatch(/^Edit pop-up(?: ›)?$/);
      const target = new URL(link.getAttribute("href")!, location);
      expect(target.origin).toBe(location.origin);
      expect(target.pathname).toBe("/admin/leadgen/sections/" + shared + "/edit");
      expect(target.searchParams.get("popup_rule")).toBe(id);
      expect(target.searchParams.get("inspector")).toBeNull();
      expect(target.searchParams.get("quote_id")).toBe(quote.public_id);
      expect(target.searchParams.get("funnel")).toBe(quote.funnels[0]!.public_id);
    }
    const draft = ruleDetail(rows, 2);
    expect(ruleRows(rows)[2]!.getAttribute("data-l7-rule")).toBeTruthy();
    expect(draft.querySelector('[name="popup"]')!.value).toBe(other);
    expect(ruleDetail(rows, 2).querySelector("a")).toBeNull();
    expect(fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([[settingsPath(), "GET"]]);
    expect(changes()).toEqual(before);
  });

  it("updates the links for a reassigned section and a new rule only after a successful Save", async () => {
    const { document, rows, save, location } = await openTab();
    const existing = () => ruleDetail(rows, 0);
    const originalHref = existing().querySelector("a")!.getAttribute("href");
    pickPopup(existing(), "");
    expect(existing().querySelector("a")).toBeNull();
    pickPopup(existing(), shared);
    expect(existing().querySelector("a")!.getAttribute("href")).toBe(originalHref);
    pickPopup(existing(), other);
    document.querySelector("[data-l7-add]")!.click();
    const draft = ruleDetail(rows, 2);
    const status = document.querySelector("[data-l7-status]")!;
    save.click();
    await vi.waitFor(() => expect(draft.textContent + " " + status.textContent).toMatch(/(?:choose|pick|select) a pop-up\./i));
    expect(existing().querySelector("a")).toBeNull();
    pickPopup(ruleDetail(rows, 2), other);
    expect(ruleDetail(rows, 2).querySelector("a")).toBeNull();

    save.click();
    await vi.waitFor(() => expect(status.textContent).toBe("Saved."));
    expect(ruleRows(rows).map((_, i) => ruleDetail(rows, i).querySelectorAll("a").length)).toEqual([1, 1, 1]);
    for (const i of [0, 2]) {
      const row = ruleDetail(rows, i);
      const target = new URL(row.querySelector("a")!.getAttribute("href")!, location);
      expect(target.pathname).toBe("/admin/leadgen/sections/" + other + "/edit");
      expect(target.searchParams.get("popup_rule")).toBe(ruleRows(rows)[i]!.getAttribute("data-l7-rule"));
    }
  });
});
