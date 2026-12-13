import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PUBLISH_EDITOR_SCRIPT, QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import type { FunnelNode } from "../src/admin/leadgen/quotes-tabs/shared";
import admin from "../src/admin/router";
import { MiniNode, miniDocument, type MiniDocument } from "./helpers/mini-dom";
import { addSite, call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
let db: SqliteDb;
let quotePath: string;
let editorPath: string;
let variantId: string;

beforeEach(async () => {
  db = createDb();
  const created = await call(db, "POST", api + "/quotes", {
    quote_name: "Coverage", activity: "Insurance", verticals: ["Health"],
  });
  expect(created.status).toBe(201);
  quotePath = api + "/quotes/" + created.json.public_id;
  editorPath = "/admin/leadgen/quotes/" + created.json.public_id + "/edit";
  const funnels = created.json.funnels as FunnelNode[];
  variantId = funnels[0]!.variants[0]!.public_id;
});
afterEach(() => db.close());

function expectFunnelWording(document: MiniDocument) {
  const words = document.root.all()
    .filter(node => node.tagName !== "SCRIPT" && node.tagName !== "STYLE")
    .flatMap(node => [
      ...node.childNodes.filter(child => child.nodeType === 3).map(child => child.textContent),
      ...["aria-label", "title", "placeholder", "alt"].map(attr => node.getAttribute(attr) ?? ""),
    ]);
  expect(words.filter(text => /\bquotes?\b/i.test(text))).toEqual([]);
}

async function openEditor() {
  const document = miniDocument(await page(db, editorPath + "?inspector=1"));
  const script = document.getElementById("lg-publish-status") ? PUBLISH_EDITOR_SCRIPT : QUOTE_EDITOR_SCRIPT;
  expect(document.querySelectorAll("script").some(node => node.textContent.includes(script))).toBe(true);
  expectFunnelWording(document);

  // mini-dom needs reflected IDs and sibling insertion when a ready header gains its first blocker.
  const createElement = document.createElement;
  document.createElement = tag => {
    const node = createElement(tag);
    Object.defineProperty(node, "id", {
      get: () => node.getAttribute("id") ?? "",
      set: (id: string) => node.setAttribute("id", id),
    });
    return node;
  };
  const badge = document.getElementById("lg-publish-badge")!;
  const header = badge.parentNode!;
  Object.defineProperty(badge, "nextSibling", {
    get: () => header.childNodes[header.childNodes.indexOf(badge) + 1] ?? null,
  });
  Object.assign(header, {
    insertBefore(node: MiniNode, sibling: MiniNode | null) {
      if (!sibling) return header.appendChild(node);
      const index = header.childNodes.indexOf(sibling);
      if (index < 0) throw new Error("Missing header sibling");
      header.childNodes.splice(index, 0, node);
      node.parentNode = header;
      return node;
    },
  });
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env(db)));
  const window = Object.assign(new MiniNode("window"), { location: { href: editorPath } });
  runInNewContext(script, { document, window, fetch });
  // The editor reads its theme and template pickers on startup.
  await Promise.all(fetch.mock.results.map(result => result.value));
  expect(fetch.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
  fetch.mockClear();
  return { document, fetch };
}

it("uses Funnel for an empty name and a saved rename through the existing PATCH route", async () => {
  const { document, fetch } = await openEditor();
  document.getElementById("lg-quote-rename")!.click();
  const input = document.getElementById("lg-quote-rename-input")!;
  const save = document.getElementById("lg-quote-rename-save")!;
  expect(input.value).toBe("Coverage");
  expect(input.getAttribute("aria-label")).toBe("Funnel name");
  expectFunnelWording(document);

  input.value = "  ";
  save.click();
  const error = document.getElementById("lg-quote-error")!;
  expect(error.hidden).toBe(false);
  expect(error.textContent).toBe("Funnel name cannot be empty.");
  expectFunnelWording(document);
  expect(fetch).not.toHaveBeenCalled();

  input.value = "Family coverage";
  save.click();
  const success = document.getElementById("lg-quote-ok")!;
  await vi.waitFor(() => expect(success.textContent).toBe("Funnel renamed."));
  expectFunnelWording(document);
  expect(success.hidden).toBe(false);
  expect(document.getElementById("lg-quote-title")!.textContent).toBe("Family coverage");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(quotePath, expect.objectContaining({
    method: "PATCH", body: JSON.stringify({ quote_name: "Family coverage" }),
  }));
  expect((await fetch.mock.results[0]!.value).status).toBe(200);
});

async function sectionSlot(name: string) {
  const section = await call(db, "POST", api + "/sections", {
    section_name: name, headline_text: name, activity: "Insurance", vertical: "Health", status: "active",
    content_json: { components: [{ type: "ContinueButton", question_id: "continue" }] },
  });
  expect(section.status).toBe(201);
  return { kind: "fixed", section_id: section.json.id };
}

it("paints Funnel in the refusal, fix link and new publish reasons after the activation PUT returns 409", async () => {
  addSite(db, "board-site", "Board site", "health");
  const sharedPage = quotePath + "/shared-page";
  const shared = await call(db, "PUT", sharedPage, { slots: [await sectionSlot("Welcome")] });
  expect(shared.status).toBe(200);
  const variant = await call(db, "PUT", api + "/variants/" + variantId, {
    pages: [{ slots: [await sectionSlot("Eligibility")] }],
  });
  expect(variant.status).toBe(200);
  const { document, fetch } = await openEditor();
  const panel = document.getElementById("lg-preflight-panel")!;
  expect(panel.getAttribute("data-preflight-state")).toBe("pass");
  expect(document.getElementById("lg-publish-why")).toBeNull();

  // Another edit empties the shared page after this operator has opened a ready board.
  expect((await call(db, "PUT", sharedPage, { slots: [] })).status).toBe(200);
  document.getElementById("lg-publish-goto")!.click();
  expect(document.querySelector('[data-panel="activation"]')!.classList.contains("active")).toBe(true);
  const row = document.querySelector('#lg-activation-list [data-site-id="board-site"]')!;
  row.querySelector("[data-site-enabled]")!.checked = true;
  row.querySelector("[data-save-activation]")!.click();
  document.querySelector("[data-publish-anyway]")!.click(); // contract fn-publish/then, L10-47

  const error = document.getElementById("lg-quote-error")!;
  await vi.waitFor(() => expect(error.textContent).toBe(
    "Cannot activate this funnel — fix the blocking issues listed in the Activation preflight panel.",
  ));
  expect(error.hidden).toBe(false);
  expect(panel.querySelector(".lg-preflight-blocked-title")!.textContent).toBe("Cannot activate this funnel.");
  expectFunnelWording(document);
  const reasons = document.getElementById("lg-publish-why")!;
  expect(reasons.getAttribute("aria-label")).toBe("Why this funnel cannot be published");
  const problem = panel.querySelector('[data-problem-path="activation.shared_page"]')!;
  const message = problem.querySelector(".lg-problem-msg")!.textContent;
  expect(message.trim()).not.toBe("");
  expect(reasons.querySelector("[data-publish-reason]")!.textContent).toContain(message);
  expect(problem.querySelector(`a[href="${editorPath}"]`)!.textContent).toBe("Open Funnel Builder");
  expectFunnelWording(document);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(quotePath + "/activation/board-site", expect.objectContaining({
    method: "PUT", body: JSON.stringify({ enabled: true, slug: null }),
  }));
  expect((await fetch.mock.results[0]!.value).status).toBe(409);
});
