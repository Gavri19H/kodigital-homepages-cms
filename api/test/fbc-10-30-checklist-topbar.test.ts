import "./helpers/templates-mini-dom";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildChecklistHost } from "../src/admin/leadgen/inspector/widgets/build-checklist";
import type { QuoteActivationPreflight } from "../src/admin/leadgen/quotes-handlers";
import admin from "../src/admin/router";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Row = { id: number; public_id: string };
type Quote = Row & { funnels: (Row & { variants: Row[] })[] };
const api = "/api/admin/leadgen";
let db: SqliteDb;
let quote: Quote;

async function request<T>(method: string, path: string, body?: unknown) {
  const reply = await call(db, method, api + path, body);
  expect(reply.status, method + " " + path + " " + JSON.stringify(reply.json)).toBeLessThan(300);
  return reply.json as T;
}

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb();
  quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Build checklist", activity: "quote_funnel", verticals: ["health"],
  });
});

afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
});

// The default editor moves the settings host beside the active funnel panel.
Object.defineProperties(MiniNode.prototype, {
  toggleAttribute: { value(this: MiniNode, key: string, force = !this.hasAttribute(key)) {
    if (force) this.setAttribute(key, "");
    else this.removeAttribute(key);
    return force;
  } },
  nextElementSibling: { get(this: MiniNode) {
    const siblings = this.parentNode?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  } },
  selectedOptions: { get(this: MiniNode) { return this.querySelectorAll("option").filter((_, i) => i === this.selectedIndex); } },
  nextSibling: { get(this: MiniNode) {
    const siblings = this.parentNode?.childNodes;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  } },
});

async function runEditor(html: string, path: string) {
  const document = miniDocument(html);
  // The editor defers the tools tabs at startup using a CSS prefix selector.
  // mini-dom supports attribute presence and equality.
  const find = document.querySelectorAll;
  const prefix = '[data-panel^="dyn-"]';
  document.querySelectorAll = selector => selector.endsWith(prefix)
    ? find(selector.replace(prefix, "[data-panel]")).filter(node => node.getAttribute("data-panel")!.startsWith("dyn-"))
    : find(selector);
  document.querySelector = selector => document.querySelectorAll(selector)[0] ?? null;
  const location = new URL(path, "http://localhost");
  const storage = { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() };
  const elements = new Map<string, new () => MiniNode>();
  const customElements = { get: elements.get.bind(elements), define: elements.set.bind(elements) };
  const create = document.createElement;
  document.createElement = tag => {
    const Element = elements.get(tag);
    return Element ? Object.assign(new Element(), { tagName: tag.toUpperCase() }) : create(tag);
  };
  class HTMLElement extends MiniNode { constructor() { super("unknown"); } }
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, env(db)));
  const window = Object.assign(new MiniNode("window"), {
    location, document, fetch, localStorage: storage, sessionStorage: storage, setTimeout, clearTimeout, HTMLElement, customElements,
  });
  const MutationObserver = class { observe() {} disconnect() {} };
  class Option extends MiniNode {
    constructor(text: string, value = text) {
      super("option");
      this.textContent = text;
      this.value = value;
    }
  }
  const context = { Option, document, window, location, URL, URLSearchParams, fetch, MutationObserver, setTimeout, clearTimeout };
  for (const script of document.querySelectorAll("script")) {
    if (!script.getAttribute("type")) runInNewContext(script.textContent, context);
  }
  await new Promise<void>(resolve => setImmediate(resolve));
  await Promise.all(fetch.mock.results.map(result => result.value));
  return { document, fetch, storage };
}

it("mounts nine steps between the spacer and Preview and shows the publish check's blocker without writing", async () => {
  const path = "/admin/leadgen/quotes/" + quote.id + "/edit";
  const activation = "/quotes/" + quote.public_id + "/activation";
  const { activation_preflight } = await request<{ activation_preflight: QuoteActivationPreflight }>("GET", activation);
  const blocker = activation_preflight.problems.find(p => p.path === "activation.shared_page" && p.severity === "error");
  expect(blocker).toBeDefined();
  const changes = () => db.prepare("SELECT total_changes() AS n").get();
  const before = changes();
  const html = await page(db, path);
  const host = buildChecklistHost(quote.public_id);
  expect(html.split(host.html).length - 1, "server-rendered checklist").toBe(1);
  expect(html.split(host.script).length - 1, "checklist script in the page").toBe(1);

  const baseline = await runEditor(html.replace(host.html, "").replace(host.script, ""), path);
  const { document, fetch, storage } = await runEditor(html, path);
  const editor = document.getElementById("lg-quote-editor")!;
  const head = editor.querySelector(".lg-editor-head")!;
  const slot = head.querySelector("[data-checklist-host]")!;
  expect(editor.getAttribute("data-quote-id")).toBe(String(quote.id));
  expect(slot.getAttribute("data-checklist-host")).toBe(editor.getAttribute("data-quote-public-id"));
  const index = head.children.indexOf(slot);
  expect(head.querySelector(".builder-context #lg-publish-badge")).toBeTruthy();
  expect(head.children[index - 1]?.className).toBe("lg-editor-spacer");
  expect(slot.querySelector("[data-checklist-show]")!.textContent).toBe("Checks");
  expect(head.children[index + 1]?.id).toBe("lg-preview-show");
  expect(head.querySelector("#lg-publish-badge")?.getAttribute("data-publish-verdict")).toBe("blocked");
  const rows = slot.querySelectorAll("[data-checklist-step]");
  expect(rows.map(row => row.getAttribute("data-checklist-step"))).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8"]);
  // One short line under the step; the full reason stands in the menu beside the funnel's name.
  await vi.waitFor(() => expect(rows[1]!.querySelector("[data-checklist-state]")!.textContent).toMatch(/^\d+ things? missing$/));
  expect(head.querySelector(".builder-context")!.textContent).toContain(blocker!.message);
  expect(rows[1]!.getAttribute("data-status")).toBe("open");
  expect(slot.querySelectorAll('[aria-current="step"]')).toEqual([rows[1]]);
  expect(slot.querySelector("ol")!.hasAttribute("data-first-step")).toBe(true);
  expect(rows[8]!.querySelector("[data-checklist-state]")!.textContent).toBe("blocked by step 1");
  expect(slot.querySelector("[data-checklist-next]")!.getAttribute("href"))
    .toBe(rows[1]!.querySelector("[data-checklist-open]")!.getAttribute("href"));

  const reads = fetch.mock.calls.length;
  slot.querySelector("[data-checklist-hide]")!.click();
  expect(slot.querySelector("[data-checklist-body]")!.hidden).toBe(true);
  expect(slot.querySelector("[data-checklist-show]")!.hidden).toBe(false);
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(fetch.mock.calls).toHaveLength(reads);
  const requests = (calls: [string, RequestInit?][]) => calls.map(([url, init]) => (init?.method ?? "GET") + " " + url);
  // The existing Templates canvas also renders a preview by POST (quotes-handlers.ts:5330).
  expect(requests(fetch.mock.calls).sort()).toEqual([
    ...requests(baseline.fetch.mock.calls),
    "GET " + api + activation,
    // contract scr-build-path#7, L10-39
    "GET " + api + "/dyn/l8/quotes/" + quote.public_id + "/test-visits?summary=1",
    "GET " + api + "/dyn/l11/quotes/" + quote.public_id + "/connectors",
  ].sort());
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(storage.removeItem.mock.calls).toEqual(baseline.storage.removeItem.mock.calls);
  expect(changes()).toEqual(before);
});

it("opens the selected A/B variant's split from its checklist", async () => {
  const funnel = quote.funnels[0]!;
  const experiment = await request<Row>("POST", "/funnels/" + funnel.public_id + "/experiments", {});
  await request("POST", "/experiments/" + experiment.public_id + "/start", {});
  const variant = await request<Row>("POST", "/variants/" + funnel.variants[0]!.public_id + "/fork", {});
  const auction = await request<Row>("POST", "/auctions", { auction_name: "Second split", quote_id: quote.id, auction_type: "dynamic" });
  await request("PUT", "/variants/" + variant.public_id, { auction_id: auction.id });

  const path = "/admin/leadgen/quotes/" + quote.public_id + "/edit?variant=" + variant.public_id;
  const html = await page(db, path);
  expect(html.includes(buildChecklistHost(quote.public_id, auction.id).html), "host for the selected variant").toBe(true);
  const { document } = await runEditor(html, path);
  expect(document.querySelector('.lg-editor-head [data-checklist-open="5"]')!.getAttribute("href"))
    .toBe("/admin/leadgen/auction/" + auction.id + "/edit");
});
