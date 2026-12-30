import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Load the route first, as in the app. The publish script embeds its labels at module load.
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderScreenNav, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-offers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { buildChecklistHost } from "../src/admin/leadgen/inspector/widgets/build-checklist";
import type { QuoteActivationPreflight } from "../src/admin/leadgen/quotes-handlers";
import { PUBLISH_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { eligibilityReasonLabel, LEADGEN_ELIGIBILITY_REASON_LABELS } from "../src/admin/leadgen/ui-offers";
import { mintPublicId } from "../src/leadgen/ids";
import type { ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { addSite, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const api = "/api/admin/leadgen";
const unreadable = "Couldn't check — open the step";
const steps = [
  "0 Start a funnel", "1 Sections and parts", "2 Theme", "3 Motion", "4 Funnel connections",
  "5 Offers and auction", "6 Events", "7 Test link", "8 Publish",
];
type Row = { id: number; public_id: string };
type Quote = Row & { funnels: { variants: Row[] }[] };
let db: SqliteDb;
let quote: Quote;

function quotePath() {
  return api + "/quotes/" + quote.public_id;
}

function connectorsPath() {
  return api + "/dyn/l11/quotes/" + quote.public_id + "/connectors";
}

async function request(path: string, init?: RequestInit) {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const response = await admin.request(path, init, env(db), ctx);
  await Promise.all(promises);
  return response;
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await request(path, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const value = await response.json<T>();
  expect(response.ok, method + " " + path + " " + JSON.stringify(value)).toBe(true);
  return value;
}

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb();
  quote = await json<Quote>("POST", api + "/quotes", {
    quote_name: "Checklist funnel", activity: "quote_funnel", verticals: ["health"],
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  db.close();
});

const variantPath = () => api + "/variants/" + quote.funnels[0]!.variants[0]!.public_id;
const preflight = async () => (await json<{ activation_preflight: QuoteActivationPreflight }>(
  "GET", quotePath() + "/activation",
)).activation_preflight;
const changes = () => db.prepare("SELECT total_changes() AS n").get();

// The mini-DOM does not deliver native mutations. Deliver each real repaint
// only to observers that registered for that element or its enclosing subtree.
function mutationDelivery() {
  const watches = new Map<MiniNode, { subtree: boolean; notify(records: unknown[]): void }>();
  class MutationObserver {
    constructor(private notify: (records: unknown[]) => void) {}
    observe(target: MiniNode, options: { subtree?: boolean }) {
      watches.set(target, { notify: this.notify, subtree: !!options.subtree });
    }
    disconnect() {
      for (const [target, watch] of watches) if (watch.notify === this.notify) watches.delete(target);
    }
  }
  function repainted(node: MiniNode) {
    for (const [target, watch] of [...watches]) {
      if (target === node || (watch.subtree && target.all().includes(node))) {
        watch.notify([{ type: "childList", target: node, addedNodes: node.childNodes, removedNodes: [] }]);
      }
    }
  }
  return { MutationObserver, repainted };
}

const continuePart = { type: "ContinueButton", question_id: "continue" };

async function buildPages(detailPart: Record<string, unknown> = continuePart) {
  async function slot(name: string, component: Record<string, unknown>) {
    const section = await json<Row>("POST", api + "/sections", {
      section_name: name, headline_text: name, activity: "quote_funnel", vertical: "health", status: "active",
      // A screen without a way forward can't be published, so a question gets its Continue button.
      content_json: { components: component === continuePart ? [component] : [component, continuePart] },
    });
    return { kind: "fixed", section_id: section.id };
  }
  await json("PUT", quotePath() + "/shared-page", { slots: [await slot("Start", continuePart)] });
  await json("PUT", variantPath(), { pages: [{ slots: [await slot("Details", detailPart)] }] });
}

async function addUntestedOffer() {
  const offer = await json<Row & { placements: Row[] }>("POST", api + "/offers", {
    offer_name: "Partner <A>", activity: "quote_funnel", vertical: "health", placements: ["main"],
    conversion_tracking_method: "s2s_postback", offer_type: "cpc",
    calls_provider_api: true, bid_source: "response", cap_enabled: false,
  });
  const auction = await json<Row>("POST", api + "/auctions", {
    auction_name: "Partner split", quote_id: quote.id, auction_type: "dynamic",
  });
  await json("PUT", api + "/auctions/" + auction.public_id + "/offers", {
    offers: [{ offer_placement_id: offer.placements[0]!.id }],
  });
  await json("PUT", variantPath(), { auction_id: auction.id });
  return { offer, auction };
}

function openChecklist(host: "inspector" | "topbar", publicId = quote.public_id, editorHtml?: string,
  browserApis: Record<string, unknown> = {}) {
  const editor = "/admin/leadgen/quotes/" + publicId + "/edit";
  const source = host === "topbar"
    ? buildChecklistHost(publicId)
    : {
      html: renderInspectorV2({ quoteId: quote.id, sectionPublicId: null, live: false }, { entries: ["scr-build-path"] }),
      script: inspectorClientScript(),
    };
  // The inspector only knows the numeric quote ID. The funnel editor supplies its public ID.
  const document = miniDocument(host === "inspector" ? source.html
    : editorHtml ?? '<div id="lg-quote-editor" data-quote-id="' + quote.id + '" data-quote-public-id="' + publicId
      + '"><div class="lg-editor-head"></div></div>');
  // contract scr-build-path#N1/#A1, L10-30: real editor pages already carry the host.
  if (host === "topbar" && !editorHtml) {
    const slot = document.createElement("div");
    slot.innerHTML = source.html;
    document.querySelector(".lg-editor-head")!.appendChild(slot);
  }
  const fetch = vi.fn(request);
  const storage = { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() };
  const window = Object.assign(new MiniNode("window"), browserApis,
    { location: new URL(editor, "http://localhost"), document, fetch, localStorage: storage });
  const context = { ...browserApis, window, URL, document, fetch, setTimeout, clearTimeout };
  // The V2 quote page registers screens before the checklist GETs finish.
  if (!editorHtml) {
    const nav = document.createElement("div");
    nav.innerHTML = renderScreenNav(["scr-build-path"]);
    document.root.appendChild(nav);
  }
  if (host === "topbar") Object.assign(window, { __LG_INSPECTOR__: { populate: vi.fn() } });
  runInNewContext(source.script + screenHostScript(false), context);
  const record = { untouched: { text: "keep" } };
  let inspector: {
    populate(entry: string, loaded: typeof record, target?: { owner: string }): void;
    collect(loaded: typeof record): { record: unknown; changed: boolean };
  } | undefined;
  if (host === "inspector") {
    inspector = runInNewContext("window.__LG_INSPECTOR__", context) as NonNullable<typeof inspector>;
    // FULL-FN (ruling C-27): the checklist binds to the screen host's own record, as every host opens a screen
    // (screen-host.ts open: owner "screen"); bound to "part" it showed "Not available on this page" on the hosts.
    inspector.populate("scr-build-path", record, { owner: "screen" });
    document.querySelector('[data-insp-tab-btn="Checklist"]')!.click();
  }
  const get = (selector: string) => document.querySelector(selector)!;
  const row = (number: number) => get('[data-checklist-step="' + number + '"]');
  const state = (number: number) => row(number).querySelector("[data-checklist-state]")!.textContent;
  const open = (number: number) => row(number).querySelectorAll("a").find(a => a.textContent === "Open step")!;
  async function assertNineLines(testLinkState = "No test reached an offer (7 days)") {
    // The default quote editor has both the top bar and the inspector checklist.
    const lists = document.querySelectorAll(".lg-build-checklist");
    expect(lists).toHaveLength(editorHtml ? 2 : 1);
    for (const list of lists) expect(list.querySelectorAll("[data-checklist-step]")).toHaveLength(steps.length);
    steps.forEach((label, i) => {
      expect(row(i).textContent).toContain(label);
      expect(open(i).getAttribute("href")).toBeTruthy();
    });
    // contract scr-build-path#7, L10-39
    await vi.waitFor(() => expect(state(7)).toBe(testLinkState)); // its own request, it may answer last
  }
  function assertReadOnly(before: unknown) {
    expect(fetch.mock.calls.length).toBeGreaterThan(0);
    for (const [path, init] of fetch.mock.calls) {
      expect(init?.method ?? "GET", path).toBe("GET");
      // contract scr-build-path#7, L10-39
      expect(path).toMatch(/^\/api\/admin\/leadgen\/(?:quotes\/[^/?]+\/activation(?:\?|$)|dyn\/l11\/quotes\/[^/?]+\/connectors$|dyn\/l8\/quotes\/[^/?]+\/test-visits\?summary=1$|offers\/[^/?]+$)/);
    }
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
    if (inspector) expect(inspector.collect(record)).toMatchObject({ changed: false, record });
    expect(record).toEqual({ untouched: { text: "keep" } });
    expect(changes()).toEqual(before);
  }
  return { document, window, fetch, get, row, state, open, assertNineLines, assertReadOnly };
}

describe("Build checklist", () => {
  it("mounts the registered widget for a new funnel and sends the operator to its first blocking step", async () => {
    const verdict = await preflight();
    const shared = verdict.problems.find(p => p.path === "activation.shared_page")!;
    expect(shared.severity).toBe("error");
    const before = changes();
    const ui = openChecklist("inspector");
    await vi.waitFor(() => expect(ui.state(1)).toContain(shared.message));
    await vi.waitFor(() => expect(ui.fetch.mock.calls.map(([path]) => path)).toContain(connectorsPath()));
    await ui.assertNineLines();
    expect(ui.get("[data-insp-covered-by]").hidden).toBe(true);
    expect(ui.state(8)).toBe("blocked by step 1");
    const next = ui.get("[data-checklist-next]");
    expect(next.textContent).toBe("Next step ›");
    expect(next.getAttribute("href")).toBe(ui.open(1).getAttribute("href"));
    const initialReads = ui.fetch.mock.calls.length;
    ui.get("[data-checklist-hide]").click();
    expect(ui.get("[data-checklist-body]").hidden).toBe(true);
    ui.get("[data-checklist-show]").click();
    expect(ui.get("[data-checklist-body]").hidden).toBe(false);
    await vi.waitFor(() => expect(ui.fetch.mock.calls.slice(initialReads).map(([path]) => path)).toContain(connectorsPath()));
    ui.assertReadOnly(before);
  });

  it("shows the participating offer's production eligibility reason and its preflight fix", async () => {
    await buildPages();
    const { offer, auction } = await addUntestedOffer();
    const verdict = await preflight();
    const block = verdict.blocks.find(b => b.code === "offer_ineligible" && b.offer_id === offer.public_id)!;
    const detail = await json<{ eligibility: { eligible: boolean; reasons: string[] } }>("GET", api + "/offers/" + offer.public_id);
    expect(detail.eligibility).toMatchObject({ eligible: false, reasons: block.fields });
    expect(block.fields).toContain("test_untested");
    expect(block.fields).toContain("no_active_schema");
    expect(verdict.problems.filter(p => p.severity === "error")).toEqual([]);
    const labels = buildChecklistHost(quote.public_id).script.match(/^\s*var eligibilityLabels = (\{.*\});$/m);
    const checklistLabels = JSON.parse(labels?.[1] ?? "null");
    expect(checklistLabels).toEqual(LEADGEN_ELIGIBILITY_REASON_LABELS);
    const html = await page(db, "/admin/leadgen/quotes/" + quote.public_id + "/edit");
    const before = changes();
    const ui = openChecklist("topbar", quote.public_id, html);
    // One short line under the step; the offer and its reason stand in the menu beside the funnel's name.
    await vi.waitFor(() => expect(ui.state(5)).toBe("1 thing missing"));
    const shown = miniDocument(html).querySelector(".lg-editor-head .builder-context")!.textContent!;
    expect(shown).toContain(block.offer_name);
    expect(block.fields.some(code => shown.includes(eligibilityReasonLabel(code)))).toBe(true);
    expect(shown, JSON.stringify(shown)).toMatch(/: No active fields, /);
    expect(checklistLabels.no_active_schema).toBe("No active fields");
    expect(ui.state(8)).toBe("blocked by step 5");
    const fix = ui.row(5).querySelector("[data-checklist-fix]")!;
    expect(fix.hidden).toBe(false);
    expect(fix.textContent).toBe("Fix ›");
    expect(fix.getAttribute("href")).toBe(block.fix_links.offer_schema);
    const split = ui.open(5).getAttribute("href")!;
    expect(split).toBe("/admin/leadgen/auction/" + auction.id + "/edit");
    const splitEditor = miniDocument(await page(db, split)).getElementById("lg-auction-editor")!;
    expect(splitEditor.getAttribute("data-auction-public-id")).toBe(auction.public_id);
    await ui.assertNineLines();
    ui.assertReadOnly(before);
  });

  it("refreshes the same mounted checklist after site activation and keeps the test visit independent of publishing", async () => {
    await buildPages();
    addSite(db, "checklist-site", "Checklist site", "health");
    const verdict = await preflight();
    expect(verdict.blocks).toEqual([]);
    expect(verdict.problems.filter(p => p.severity === "error")).toEqual([]);
    const before = changes();
    const ui = openChecklist("topbar");
    await vi.waitFor(() => {
      expect(ui.state(8)).toBe("Ready to publish");
      expect(ui.state(4)).toBe("Not needed");
      expect(ui.state(6)).toBe("Not needed");
    });
    await ui.assertNineLines();
    ui.assertReadOnly(before);
    ui.get("[data-checklist-hide]").click();
    await json("PUT", quotePath() + "/activation/checklist-site", { enabled: true, slug: "checklist" });
    const liveBefore = changes();
    ui.get("[data-checklist-show]").click();
    await vi.waitFor(() => expect(ui.state(8)).toBe("done"));
    await ui.assertNineLines();
    ui.assertReadOnly(liveBefore);
  });

  it("refreshes an open checklist on a successful Event plan save and counts distinct saved moments", async () => {
    const id = crypto.randomUUID();
    const cell = (key: string) => ({ key, connector_id: id, event: key, fields: [], rules: {} });
    const area: ConnectorsArea = {
      v: 1, connectors: [{ id, name: "Funnel events", kind: "web",
        web: { method: "POST", url: "https://stand-in.invalid/events", body: "json", headers: [] } }],
      plan: [
        { moment: "answer", cells: [cell("first-answer")] }, { moment: "answer", cells: [] },
        { moment: "answer", cells: [cell("second-answer")] }, { moment: "purchase", cells: [cell("purchased")] },
        { moment: "screen_seen", cells: [] },
      ],
    };
    await markNewerEngine(db); // CR-S2-8: the Event plan (Funnel connections) is a newer-engine feature
    const html = await page(db, "/admin/leadgen/quotes/" + quote.public_id + "/edit");
    const { MutationObserver, repainted } = mutationDelivery();
    const ui = openChecklist("topbar", quote.public_id, html, { MutationObserver });
    expect(ui.get("[data-checklist-body]").hidden).toBe(true);
    ui.get("[data-checklist-show]").click();
    expect(ui.get("[data-checklist-body]").hidden).toBe(false);
    const status = ui.get("[data-l11-status]");
    await vi.waitFor(() => expect(ui.state(6)).toBe("Not needed"));
    runInNewContext(CONNECTORS_SCRIPT, { document: ui.document, window: ui.window, fetch: request, crypto });
    const editor = ui.window as unknown as { [L11_AREA_GLOBAL]: { set(value: ConnectorsArea): void } };
    editor[L11_AREA_GLOBAL].set(area);
    expect(status.textContent).toBe("Unsaved changes");
    repainted(status);
    expect(ui.state(6)).toBe("Not needed");
    ui.get("[data-l11-save]").click();
    await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
    expect(await json("GET", connectorsPath())).toEqual(area);
    const before = changes();
    const reads = ui.fetch.mock.calls.length;
    repainted(status);
    await vi.waitFor(() => expect(ui.state(4)).toBe("1 connection set"));
    expect(ui.fetch.mock.calls.slice(reads).map(([path]) => path)).toContain(connectorsPath());
    expect(ui.state(6)).toContain("2 moments sending");
    expect(ui.state(6)).toContain("1 moment off");
    await ui.assertNineLines();
    ui.assertReadOnly(before);
  });

  it("updates an open checklist when the Publish panel repaints after a blocked activation", async () => {
    await buildPages();
    addSite(db, "republished", "Publish check", "health");
    const html = await page(db, "/admin/leadgen/quotes/" + quote.public_id + "/edit");
    const { MutationObserver, repainted } = mutationDelivery();
    const ui = openChecklist("topbar", quote.public_id, html, { MutationObserver });
    expect(ui.get("[data-checklist-body]").hidden).toBe(true);
    ui.get("[data-checklist-show]").click();
    expect(ui.get("[data-checklist-body]").hidden).toBe(false);
    const panel = ui.get("#lg-preflight-panel");
    expect(panel.getAttribute("data-preflight-state")).toBe("pass");
    expect(panel.querySelector("[data-preflight-code]")).toBeNull();
    const published = html.match(/var ELIGIBILITY_REASON_LABELS = ([^;]+);/)?.[1];
    expect(published).toBe(JSON.stringify(LEADGEN_ELIGIBILITY_REASON_LABELS));
    await vi.waitFor(() => expect(ui.state(8)).toBe("Ready to publish"));
    const { offer } = await addUntestedOffer();
    const statuses: number[] = [];
    const activation = quotePath() + "/activation/republished";
    const fetch = async (path: string, init?: RequestInit) => {
      const res = await request(path, init);
      if (path === activation && init?.method === "PUT") statuses.push(res.status);
      return res;
    };
    // As in fbc-10-13-board-words, the first blocking reason is inserted beside the ready badge.
    const badge = ui.get("#lg-publish-badge");
    const header = badge.parentNode!;
    Object.defineProperty(badge, "nextSibling", {
      get: () => header.childNodes[header.childNodes.indexOf(badge) + 1] ?? null,
    });
    Object.assign(header, {
      insertBefore(node: MiniNode, sibling: MiniNode | null) {
        if (!sibling) return header.appendChild(node);
        const index = header.childNodes.indexOf(sibling);
        if (index < 0) throw new Error("Missing publish badge sibling");
        header.childNodes.splice(index, 0, node);
        node.parentNode = header;
        return node;
      },
    });
    runInNewContext(PUBLISH_EDITOR_SCRIPT, { document: ui.document, window: ui.window, URL, fetch });
    const before = changes();
    const site = ui.get('[data-site-id="republished"]');
    site.querySelector("[data-site-enabled]")!.checked = true;
    site.querySelector("[data-save-activation]")!.click();
    ui.get("[data-publish-anyway]").click(); // contract fn-publish/then, L10-47
    await vi.waitFor(() => {
      const card = panel.querySelector('[data-preflight-code="offer_ineligible"]');
      expect(card?.textContent).toContain("Partner <A>");
      const reason = ui.get("[data-publish-reason]").textContent;
      for (const label of ["No active fields", "Not tested"]) {
        expect(card?.textContent, JSON.stringify(card?.textContent)).toContain(label);
        expect(reason, JSON.stringify(reason)).toContain(label);
      }
      expect(card?.textContent).toContain(": No active fields, ");
      expect(reason).toContain(": No active fields, ");
      expect(ui.get("#lg-quote-error").textContent).toContain("Cannot activate this funnel");
    });
    expect(panel.getAttribute("data-preflight-state")).toBe("blocked");
    expect(statuses).toEqual([409]);
    const reads = ui.fetch.mock.calls.length;
    repainted(panel);
    await vi.waitFor(() => expect(ui.state(8)).toBe("blocked by step 5"));
    expect(ui.fetch.mock.calls.slice(reads).map(([path]) => path)).toContain(quotePath() + "/activation");
    expect(ui.get('[data-checklist-fix="5"]').getAttribute("href")).toContain("/offers/" + offer.public_id + "/edit");
    await ui.assertNineLines();
    ui.assertReadOnly(before);
  });

  it("shows a failed connectors GET on both dependent steps and recovers on reopening after repair", async () => {
    // A damaged saved plan makes today's connector read return HTTP 500.
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (?, 'connectors', '{}')").run(quote.id);
    expect((await request(connectorsPath())).status).toBe(500);
    const before = changes();
    const ui = openChecklist("topbar");
    await vi.waitFor(() => {
      expect(ui.state(4)).toBe(unreadable);
      expect(ui.state(6)).toBe(unreadable);
      expect(ui.state(8)).toBe("blocked by step 1");
    });
    await ui.assertNineLines();
    ui.assertReadOnly(before);
    ui.get("[data-checklist-hide]").click();
    await json("PUT", connectorsPath(), { v: 1, connectors: [], plan: [] });
    const repaired = changes();
    ui.get("[data-checklist-show]").click();
    await vi.waitFor(() => {
      expect(ui.state(4)).toBe("Not needed");
      expect(ui.state(6)).toBe("Not needed");
    });
    await ui.assertNineLines();
    ui.assertReadOnly(repaired);
  });

  it("keeps all steps available when the funnel no longer resolves", async () => {
    const missing = mintPublicId("quote");
    const before = changes();
    const ui = openChecklist("topbar", missing);
    await vi.waitFor(() => {
      for (const number of steps.keys()) expect(ui.state(number)).toBe(unreadable);
    });
    await ui.assertNineLines(unreadable);
    const results = await Promise.all(ui.fetch.mock.results.map(result => result.value));
    expect(results.map(response => response.status)).toContain(404);
    ui.assertReadOnly(before);
  });

  it.each(["placed", "empty"] as const)("opens Motion in the real Studio from a %s funnel without saving a section", async mode => {
    if (mode === "placed") {
      await buildPages({ type: "TwoButtonYesNo", id: "visitor-id", question_id: "studio-id",
        question_key: "coverage", internal_field: "coverage", answer_type: "boolean" });
    }
    const before = changes();
    const editor = "/admin/leadgen/quotes/" + quote.public_id + "/edit";
    const ui = openChecklist("topbar", quote.public_id, await page(db, editor));
    await vi.waitFor(() => expect(ui.state(8)).toBe(mode === "placed" ? "Ready to publish" : "blocked by step 1"));
    const index = JSON.parse(ui.get("[data-l11-sections]").textContent) as {
      sections: { name: string; public_id: string; parts: { id: string }[] }[];
    };
    const details = index.sections.find(s => s.name === "Details");
    if (mode === "placed") expect(details?.parts[0]?.id).toBe("visitor-id");
    else expect(index.sections).toEqual([]);
    // One operator click follows the anchor directly into this funnel's draft or placed section.
    expect(ui.open(3).click().defaultPrevented).toBe(false);
    const address = new URL(ui.open(3).getAttribute("href")!, "http://localhost");
    expect(address.pathname).toBe(mode === "placed" ? "/admin/leadgen/sections/" + details!.public_id + "/edit" : "/admin/leadgen/sections/new");
    expect(address.searchParams.has("inspector")).toBe(false);
    expect(address.searchParams.get("quote_id")).toBe(quote.public_id);
    expect(address.searchParams.get("q")).not.toBe("visitor-id");
    const document = miniDocument(await page(db, address.pathname + address.search));
    const state = JSON.parse(document.getElementById("lg-section-data")!.textContent);
    if (mode === "placed") expect(state.content.components[0]).toMatchObject({ id: "visitor-id", question_id: "studio-id" });
    else expect(state.public_id).toBeNull();
    expect(document.querySelector("[data-insp-root]")!.getAttribute("data-insp-quote-id")).toBe(String(quote.id));
    const script = document.querySelectorAll("script").find(s => s.textContent.includes("  inspectorApi.studio = {"))!.textContent;
    function between(start: string, end: string) {
      const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
      if (from < 0 || to < 0) throw new Error("Missing Studio code at " + start);
      return script.slice(from, to);
    }
    // As in inspector-engine-ext-studio-api, leave canvas painters idle and run
    // the shipped Studio selection, bridge, tab handler, inspector and widget.
    const painters = ["applyCanvasDecoration", "renderBreadcrumb", "populateInspector", "renderInspectorMapping",
      "renderScopeHeader", "updateCanvasToolbar", "emitStudioEvent", "deleteSelectedWithUndo", "afterModelChange", "computeIssues"];
    // FULL-X11: the page's widget chunk file runs first, as in the browser (it also fills #lg-inspector-bootstrap).
    const chunk = await servedWidgetChunk(document, env(db));
    const studio = runInNewContext([
      chunk + "\n;", inspectorClientScript(), "var inspectorApi = window.__LG_INSPECTOR__, selectedQuestionId = null, scopeState, selectedChoiceValue;",
      // The Studio's event registry (studioInspectorClient) that inspectorApi.studio.on writes to; emits stay idle.
      "var studioListeners = Object.create(null);",
      // Include the shipped input bindings, withSectionInputs and STUDIO_SECTION_RECORD used by studio.state().
      between("  var sectionInputs = {", "  var hasSectionLoader ="),
      between("  function findRefIn(", "  function breadcrumbText("),
      between("  function visibleInspectorEntry() {", "  // Set at boot when"),
      between("  function selectComponent(qid)", "  // §6.2/§6.4 per-choice selection:"),
      between("  inspectorApi.studio = {", "  var ownerSave;"), "inspectorApi.studio",
    ].join("\n"), {
      window: { addEventListener() {}, location: address }, document, state, URL, fetch: request,
      isContainerType: () => false, typeMeta: () => ({}), ...Object.fromEntries(painters.map(name => [name, () => {}])),
    });
    await vi.waitFor(() => expect(studio.selected()?.question_id).toBe(mode === "placed" ? "studio-id" : "q_bound_headline"));
    const entry = document.querySelectorAll("[data-insp-entry]").find(el => !el.hidden)!;
    if (mode === "placed") expect(entry.getAttribute("data-insp-entry")).toBe("part-yes-no");
    expect(entry.querySelector('[data-insp-tab-btn="Animation"]')!.getAttribute("aria-selected")).toBe("true");
    expect(entry.querySelector('[data-insp-tab="Animation"]')!.hidden).toBe(false);
    await ui.assertNineLines();
    ui.assertReadOnly(before);
  });

  it("opens the separate Connections, Event plan and Test links controls on the funnel editor", async () => {
    await buildPages();
    const editor = "/admin/leadgen/quotes/" + quote.public_id + "/edit";
    const html = await page(db, editor);
    const before = changes();
    const ui = openChecklist("topbar", quote.public_id, html);
    await vi.waitFor(() => expect(ui.state(8)).toBe("Ready to publish"));
    expect(ui.open(0).getAttribute("href")).toBe("/admin/leadgen/quotes/new");
    expect(ui.open(1).getAttribute("href")).toContain("#tab=builder");
    expect(ui.open(2).getAttribute("href")).toContain("#tab=themes");
    const placed = JSON.parse(ui.get("#lg-quote-data").textContent).sections[0].public_id as string;
    expect(ui.open(3).getAttribute("href")).toContain("/admin/leadgen/sections/" + placed + "/edit");
    expect(ui.open(8).getAttribute("href")).toContain("#tab=activation");
    // With no split picked, the same link opens this column's existing Funnel settings dialog.
    for (const menu of ui.document.querySelectorAll("[data-board-menu]")) {
      Object.assign(menu, { contains: (node: MiniNode) => node === menu || menu.all().includes(node) });
    }
    runInNewContext(PUBLISH_EDITOR_SCRIPT, { document: ui.document, window: ui.window, URL, fetch: request });
    const settings = ui.get("[data-funnel-settings]");
    expect(settings.classList.contains("lg-hidden")).toBe(true);
    ui.open(5).click();
    expect(settings.classList.contains("lg-hidden")).toBe(false);
    const mint = vi.fn();
    ui.get("[data-l12-test]").addEventListener("click", mint);
    for (const [n, tab, selector] of [
      [4, "dyn-connectors", "[data-l11-list]"], [6, "dyn-connectors", "[data-l11-grid]"], [7, "dyn-flow", '[data-insp-screen="scr-test-links"]'],
    ] as const) {
      const visited = vi.fn();
      ui.get('[data-tab="' + tab + '"]').addEventListener("click", visited);
      ui.open(n).click();
      expect(visited).toHaveBeenCalledOnce();
      expect(ui.get(selector).scrolled || ui.get(selector).focused).toBe(true);
    }
    expect(ui.get('[data-insp-screen="scr-test-links"]').getAttribute("aria-pressed")).toBe("true");
    expect(mint).not.toHaveBeenCalled();
    await ui.assertNineLines();
    ui.assertReadOnly(before);
  });

  it("claims both Checklist controls once and keeps Conversion label pending while Measurement ID links to Publish", () => {
    const controls = (entry: string, tab: string) =>
      CATALOGUE.find(item => item.id === entry)!.controls.filter(c => c.tab === tab && c.t !== "note");
    const checklist = controls("scr-build-path", "Checklist");
    const google = controls("scr-connections", "Google");
    const measurement = google.find(c => c.label === "Measurement ID (from Publish › Per site, read-only)")!;
    const conversion = google.find(c => c.label === "Conversion label")!;
    const registered = inspectorWidgets().find(def => def.id === "build-checklist");
    expect(registered).toMatchObject({ lane: "9b", owns: [], source: { kind: "script" } });
    const bindings = Object.values(spec.bindings).filter(b => b.kind === "widget" && b.widget === "build-checklist");
    expect(bindings).toMatchObject([{ owns: [], covers: checklist.map(c => c.id) }]);
    expect(spec.bindings[measurement.id]).toMatchObject({ kind: "readonly", source: "site", href: "#tab=activation" });
    const claimed = new Set([...checklist, measurement].map(c => c.id));
    // Scope this check to the checklist task's own claims (contract C14, L9b-29).
    expect(spec.pending.filter(id => claimed.has(id))).toEqual([]);
    // L9b-INT6-2 (607edae4) binds Conversion label through offers-legacy; it is no longer pending.
    expect(spec.pending).not.toContain(conversion.id);
    expect(spec.bindings[conversion.id]).toMatchObject({
      kind: "widget", widget: "offers-legacy", covers: [conversion.id], owns: ["plan"],
      config: { connector: "google_ads", selector: '[name="conversion_label"]', field: "plan" },
    });
  });
});
