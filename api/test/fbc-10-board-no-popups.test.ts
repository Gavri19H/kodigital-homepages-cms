import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const api = "/api/admin/leadgen";
let db: SqliteDb;
let quoteId: string;
let variantId: string;

beforeEach(async () => {
  db = createDb();
  const quote = await call(db, "POST", api + "/quotes", {
    quote_name: "Board section picker", activity: "quote_funnel", verticals: ["life", "home"],
  });
  expect(quote.status).toBe(201);
  quoteId = quote.json.public_id as string;
  variantId = (quote.json.funnels as { variants: { public_id: string }[] }[])[0]!.variants[0]!.public_id;
});
afterEach(() => db.close());

function seedSection(name: string, displayMode: string | null, vertical = "life") {
  const id = mintPublicId("section");
  db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
    VALUES (?, ?, 'quote_funnel', ?, ?, '{"components":[{"type":"ContinueButton","question_id":"next"}]}', ?)`)
    .run(id, name, vertical, name, displayMode);
  return id;
}

async function openBoard() {
  const html = await page(db, "/admin/leadgen/quotes/" + quoteId + "/edit?inspector=1");
  const doc = miniDocument(html);
  // Supply the DOM features used by the board's load guard and slot dialog.
  for (const col of doc.querySelectorAll("[data-funnel-col]")) {
    const query = col.querySelectorAll.bind(col);
    col.querySelectorAll = selector => selector === "[data-page-card]:not([data-provisional])"
      ? query("[data-page-card]").filter(card => !card.hasAttribute("data-provisional")) : query(selector);
  }
  for (const menu of doc.querySelectorAll("[data-board-menu]")) {
    Object.assign(menu, { contains: (node: MiniNode) => menu === node || menu.all().includes(node) });
  }
  const create = doc.createElement;
  doc.createElement = tag => {
    const el = create(tag);
    if (tag === "select") {
      const options = () => el.querySelectorAll("option");
      Object.defineProperties(el, {
        options: { get: options },
        selectedIndex: { get: () => options().findIndex(o => o.value === el.value) },
      });
    }
    return el;
  };
  const start = QUOTE_EDITOR_SCRIPT.indexOf("(function () {\n  'use strict';\n  var board = document.querySelector('[data-board]');");
  expect(start).toBeGreaterThanOrEqual(0);
  const island = QUOTE_EDITOR_SCRIPT.slice(start);
  expect(html.includes(island)).toBe(true);
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env(db)));
  const window = { location: { reload() {} }, addEventListener() {}, innerWidth: 1280, innerHeight: 800 };
  runInNewContext(island, { document: doc, window, fetch });

  function pickerLabels(opener: string) {
    doc.querySelector(opener)!.click();
    return doc.querySelectorAll('[data-template-menu] [role="menuitem"]').map(item => item.textContent);
  }
  return { doc, fetch, pickerLabels };
}

it("offers page sections in the library and both + Section menus, including sections with no mode", async () => {
  const legacy = seedSection("Pop-up instructions", null);
  seedSection("Exit offer", "popup", "home");
  const screen = seedSection("Coverage", "screen");
  const placed = await call(db, "PUT", api + "/variants/" + variantId, {
    pages: [{ slots: [{ kind: "fixed", section_id: legacy }] }],
  });
  expect(placed.status).toBe(200);
  const { doc, fetch, pickerLabels } = await openBoard();
  expect(doc.querySelectorAll("[data-lib-card]").map(c => c.getAttribute("data-section-public-id"))).toEqual([screen, legacy]);
  expect(doc.querySelectorAll("[data-lib-filter]").map(pill => pill.textContent)).toEqual(["All", "life"]);
  const choices = ["+ New section", "Coverage", "Pop-up instructions"];
  expect(pickerLabels("[data-add-section]")).toEqual(choices);
  expect(pickerLabels("[data-add-shared-section]")).toEqual(choices);
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps + New section available when the activity has only pop-ups", async () => {
  seedSection("Exit offer", "popup");
  const { doc, fetch, pickerLabels } = await openBoard();
  expect(doc.querySelector("[data-lib-card]")).toBeNull();
  expect(doc.querySelector("[data-lib-list]")!.textContent).toContain("No sections for this activity yet.");
  expect(doc.querySelectorAll("[data-lib-filter]").map(pill => pill.textContent)).toEqual(["All"]);
  expect(pickerLabels("[data-add-shared-section]")).toEqual(["+ New section"]);
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["funnel", "shared"])("keeps an existing pop-up placement and writes zero rows on an untouched %s page save", async scope => {
  const offer = seedSection("Saved offer", null);
  const coverage = seedSection("Coverage", null);
  const slots = [{ kind: "ab", allocations: [{ section_id: offer, bp: 3750 }, { section_id: coverage, bp: 6250 }] }];
  const shared = scope === "shared";
  const url = shared ? api + "/quotes/" + quoteId + "/shared-page" : api + "/variants/" + variantId;
  const placed = await call(db, "PUT", url, shared ? { slots } : { pages: [{ name: "First page", slots }] });
  expect(placed.status).toBe(200);
  await markNewerEngine(db); // CR-S2-6: a pop-up section is a newer-engine feature
  const changed = await call(db, "PATCH", api + "/sections/" + offer, { display_mode: "popup" });
  expect(changed.json.display_mode).toBe("popup");

  const changes = db.prepare("SELECT total_changes() AS writes");
  const before = changes.get();
  const { doc, fetch } = await openBoard();
  const owner = shared ? "[data-shared-col]" : "[data-funnel-col]";
  expect(doc.querySelector(owner + " [data-sec-chip]")!.textContent).toContain("Saved offer");
  doc.querySelector(owner + " [data-chip-kebab]")!.click();
  doc.querySelector('[data-board-menu="' + scope + '-chip"] [data-menu-action="ab-slot"]')!.click();
  const [kept, other] = doc.querySelectorAll("[data-ab-arm-section]");
  expect(kept!.children.find(option => option.value === kept!.value)?.textContent).toBe("Custom (kept)");
  expect(other!.children.map(option => option.value)).toEqual(["", coverage]);
  doc.querySelector("[data-shared-ab-save]")!.click();
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ method: "PUT" }));
  expect((await fetch.mock.results[0]!.value).status).toBe(200);
  expect(changes.get()).toEqual(before);
});
