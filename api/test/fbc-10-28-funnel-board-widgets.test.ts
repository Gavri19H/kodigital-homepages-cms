import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import "../src/admin/leadgen/inspector/widgets/funnel-board";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { QUOTE_RULES_SCRIPT, RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import { registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode, type MiniDocument } from "./helpers/mini-dom";
import { evaluateQuoteEntryRouting, loadQuoteRoutingRules, loadFunnelEntryVariants, selectFunnelEntryVariant, selectEntryRedirectTarget } from "../src/public/leadgen/resolver";
import { call, createDb, page, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const API = "/api/admin/leadgen";
const blocks = {
  settings: { widget: "funnel-board", selector: "[data-funnel-settings]" },
  routing: { widget: "funnel-routing", selector: "[data-rules-rail]" },
  board: { widget: "funnel-board", selector: '[data-panel="builder"]' },
  ab: { widget: "funnel-ab", selector: '[data-panel="ab"]' },
};
type Block = keyof typeof blocks;
const order = Object.keys(blocks) as Block[]; // Both moved descendants precede their former parent.

function contains(ancestor: MiniNode, child: MiniNode | null): boolean {
  for (let node = child; node; node = node.parentNode) {
    if (node === ancestor) return true;
  }
  return false;
}

// mini-dom has no child-list observer. Deliver actual tree mutations at the
// microtask checkpoint, AFTER the editor's synchronous rebindBoardRefs().
type Mutation = { type: "childList"; target: MiniNode; addedNodes: MiniNode[]; removedNodes: MiniNode[] };
const observers = new Set<ChildObserver>();
class ChildObserver {
  targets = new Map<MiniNode, { childList?: boolean; subtree?: boolean }>();
  pending: Mutation[] = [];
  constructor(private callback: (records: Mutation[]) => void) {}
  observe(target: MiniNode, options: { childList?: boolean; subtree?: boolean }) {
    this.targets.set(target, options);
    observers.add(this);
  }
  disconnect() {
    this.targets.clear();
    this.pending.length = 0;
    observers.delete(this);
  }
  enqueue(record: Mutation) {
    for (const [node, options] of this.targets) {
      if (!options.childList || (node !== record.target && !(options.subtree && contains(node, record.target)))) continue;
      if (this.pending.push(record) === 1) queueMicrotask(() => {
        if (this.pending.length) this.callback(this.pending.splice(0));
      });
      break;
    }
  }
}

function notify(target: MiniNode, addedNodes: MiniNode[], removedNodes: MiniNode[]) {
  for (const observer of observers) observer.enqueue({ type: "childList", target, addedNodes, removedNodes });
}

function connected(node: MiniNode): boolean {
  while (node.parentNode) node = node.parentNode;
  return node.nodeType === 9;
}

// Native custom-element reactions run after the outer DOM operation has set
// all parent links, but before replaceChild returns to the editor's caller.
type CustomNode = MiniNode & { connectedCallback?(): void; disconnectedCallback?(): void };
const customNodes = new Set<CustomNode>();
const reactions: Array<() => void> = [];
let changingTree = false;
function react(subtree: MiniNode, event: "connectedCallback" | "disconnectedCallback") {
  for (const node of customNodes) {
    if (node[event] && contains(subtree, node)) reactions.push(() => node[event]!());
  }
}
function mutate<T>(change: () => T): T {
  if (changingTree) return change();
  changingTree = true;
  try {
    const result = change();
    while (reactions.length) reactions.shift()!();
    return result;
  } finally { changingTree = false; }
}

function insertBefore(this: MiniNode, node: MiniNode, reference: MiniNode | null) {
  return mutate(() => {
    if (node === reference) return node;
    if (node.parentNode) node.parentNode.removeChild(node);
    const index = reference ? this.childNodes.indexOf(reference) : this.childNodes.length;
    if (index < 0) throw new Error("Missing insertion reference");
    this.childNodes.splice(index, 0, node);
    node.parentNode = this;
    if (connected(this)) react(node, "connectedCallback");
    notify(this, [node], []);
    return node;
  });
}

const proto = MiniNode.prototype;
const additions: PropertyDescriptorMap = {
  contains: { value(this: MiniNode, node: MiniNode) { return contains(this, node); } },
  matches: { value(this: MiniNode, selector: string) { return this.closest(selector) === this; } },
  firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
  nextSibling: { get(this: MiniNode) {
    const siblings = this.parentNode?.childNodes;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  } },
  isConnected: { get(this: MiniNode) { return connected(this); } },
  selectedIndex: {
    get(this: MiniNode) { return this.querySelectorAll("option").findIndex(option => option.value === this.value); },
    set(this: MiniNode, index: number) { this.value = this.querySelectorAll("option")[index]?.value ?? ""; },
  },
  options: { get(this: MiniNode) { return this.querySelectorAll("option"); } },
  insertBefore: { value: insertBefore },
  replaceChild: { value(this: MiniNode, fresh: MiniNode, old: MiniNode) {
    return mutate(() => {
      if (fresh.parentNode) fresh.parentNode.removeChild(fresh);
      const index = this.childNodes.indexOf(old);
      if (index < 0) throw new Error("Missing replaced child");
      this.childNodes[index] = fresh;
      fresh.parentNode = this;
      old.parentNode = null;
      if (connected(this)) { react(old, "disconnectedCallback"); react(fresh, "connectedCallback"); }
      notify(this, [fresh], [old]);
      return old;
    });
  } },
};

let sql: SqliteDb;
beforeEach(() => {
  registerDynamicLanes([]);
  sql = createDb("0084");
  for (const [key, descriptor] of Object.entries(additions)) {
    Object.defineProperty(proto, key, { configurable: true, ...descriptor });
  }
  const { appendChild, removeChild, querySelectorAll } = proto;
  vi.spyOn(proto, "appendChild").mockImplementation(function (this: MiniNode, node) {
    return mutate(() => {
      const result = appendChild.call(this, node);
      if (node.nodeType !== 11) {
        if (connected(this)) react(node, "connectedCallback");
        notify(this, [node], []);
      }
      return result;
    });
  });
  vi.spyOn(proto, "removeChild").mockImplementation(function (this: MiniNode, node) {
    return mutate(() => {
      const result = removeChild.call(this, node);
      if (connected(this)) react(node, "disconnectedCallback");
      notify(this, [], [node]);
      return result;
    });
  });
  vi.spyOn(proto, "querySelectorAll").mockImplementation(function (this: MiniNode, selector) {
    const exclusion = ":not([data-provisional])";
    if (!selector.includes(exclusion)) return querySelectorAll.call(this, selector);
    return querySelectorAll.call(this, selector.replace(exclusion, "")).filter(node => !node.hasAttribute("data-provisional"));
  });
});
afterEach(() => {
  for (const observer of observers) observer.disconnect();
  customNodes.clear();
  vi.restoreAllMocks();
  for (const key of Object.keys(additions)) Reflect.deleteProperty(proto, key);
  sql.close();
});

async function api(method: string, path: string, body?: unknown) {
  const res = await call(sql, method, API + path, body);
  expect(res.status, method + " " + path + " " + JSON.stringify(res.json)).toBeLessThan(300);
  return res.json;
}

async function seed() {
  const quote = await api("POST", "/quotes", { quote_name: "Board proof", activity: "quote_funnel", verticals: ["life"] });
  const funnel = (quote.funnels as Array<{ public_id: string; variants: { public_id: string }[] }>)[0]!;
  const variant = funnel.variants[0]!.public_id;
  const quotePath = "/quotes/" + quote.public_id;
  const second = await api("POST", quotePath + "/funnels", { funnel_name: "Second funnel" });
  const section = await api("POST", "/sections", {
    section_name: "Library section", headline_text: "Coverage", activity: "quote_funnel", vertical: "life",
    content_json: { components: [{ type: "TwoButtonYesNo", question_id: "q1", question_key: "insured_q", internal_field: "insured", answer_type: "boolean" }] },
  });
  await api("PUT", "/variants/" + variant, { pages: [{ slots: [{ kind: "fixed", section_id: section.id }] }] });
  const test = await api("POST", "/funnels/" + funnel.public_id + "/experiments", {});
  await api("POST", "/experiments/" + test.public_id + "/start");
  const fork = await api("POST", "/variants/" + variant + "/fork", {});
  const rule = await api("POST", quotePath + "/routing-rules", {
    rule_name: "Campaign", feed_name: "test-campaign", conditions_json: { groups: [{ field: "utm_source", op: "eq", value: "test" }] },
  });
  return { id: Number(quote.id), path: "/admin/leadgen" + quotePath + "/edit?inspector=1", quote: quote.public_id,
    variant, fork: fork.public_id, second: second.public_id, rule: rule.public_id, experiment: test.public_id };
}

type Fixture = Awaited<ReturnType<typeof seed>>;
type RequestLog = { method: string; path: string; body?: unknown };
type Inspector = { populate(entry: string, record: unknown): void; collect(record: unknown): { changed: boolean; record: unknown } };
const settled = () => new Promise<void>(resolve => setImmediate(resolve));

async function openEditor(fixture: Fixture) {
  const html = await page(sql, fixture.path);
  const scripts = QUOTE_EDITOR_SCRIPT + RULES_BUILDER_SCRIPT + QUOTE_RULES_SCRIPT;
  expect(html.includes(scripts), "the exact script sequence served by the quote page").toBe(true);
  const doc = miniDocument(html);
  const definitions = new Map<string, new () => CustomNode>();
  class HTMLElement extends MiniNode { constructor() { super("unknown"); } }
  const customElements = {
    get: (tag: string) => definitions.get(tag),
    define: (tag: string, ctor: new () => CustomNode) => {
      if (definitions.has(tag)) throw new Error("Already defined " + tag);
      definitions.set(tag, ctor);
    },
  };
  const createElement = doc.createElement;
  doc.createElement = tag => {
    const ctor = definitions.get(tag);
    if (!ctor) return createElement(tag);
    const element = new ctor();
    element.tagName = tag.toUpperCase();
    customNodes.add(element);
    return element;
  };
  const editor = doc.getElementById("lg-quote-editor")!;
  const requests: RequestLog[] = [];
  let previousWrite = Promise.resolve();
  const fetch = async (url: string, init: RequestInit = {}) => {
    const uri = new URL(url, "http://local");
    const path = uri.pathname + uri.search;
    const method = init.method ?? "GET";
    const body = init.body == null ? undefined : JSON.parse(String(init.body));
    requests.push({ method, path, body });
    if (path === fixture.path) return new Response(await page(sql, path));
    // The two allocation PUTs start together. D1 serializes write transactions;
    // x06-a2-sqlite's single SQLite connection cannot nest their BEGINs.
    const send = () => call(sql, method, path, body);
    const request = method === "GET" ? send() : previousWrite.then(send);
    if (method !== "GET") previousWrite = request.then(() => undefined, () => undefined);
    const res = await request;
    return Response.json(res.json, { status: res.status });
  };
  const location = { href: "http://local" + fixture.path, pathname: fixture.path, hash: "", reload: vi.fn() };
  const window = {
    location, MutationObserver: ChildObserver, HTMLElement, customElements, addEventListener() {}, scrollTo() {}, innerWidth: 1280, innerHeight: 800,
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, __LG_INSPECTOR__: undefined as Inspector | undefined,
  };
  const context = createContext({
    window, document: doc, location, fetch, MutationObserver: ChildObserver, HTMLElement, customElements, URL,
    DOMParser: class { parseFromString = miniDocument; },
    setTimeout, clearTimeout, setInterval: window.setInterval, clearInterval: window.clearInterval,
  });
  runInContext(scripts, context);
  await settled(); // Finish the quote island's eager template/theme catalogue reads before mounting.
  expect(requests.filter(r => r.method !== "GET")).toEqual([]);
  requests.length = 0;

  function mount(names: Block[]) {
    const bindings: Record<string, WidgetBinding> = {};
    const root = doc.createElement("div");
    root.setAttribute("data-insp-root", "");
    root.setAttribute("data-insp-quote-id", String(fixture.id));
    const entry = root.appendChild(doc.createElement("div"));
    entry.setAttribute("data-insp-entry", "funnel-tools");
    entry.innerHTML = names.map(name => {
      const { widget, selector } = blocks[name];
      const binding: WidgetBinding = { kind: "widget", widget, owns: [], covers: [name],
        config: { selector } };
      bindings[name] = binding;
      return renderControl({ id: name, label: name, t: "list", tab: "", groupPath: [], isNew: false }, binding);
    }).join("");
    const bootstrap = root.appendChild(doc.createElement("script"));
    bootstrap.setAttribute("id", "lg-inspector-bootstrap");
    bootstrap.textContent = JSON.stringify({ entries: {}, bindings });
    // These slots remain inside the quote editor so its root-scoped event handlers still own their controls.
    insertBefore.call(editor, root, doc.querySelector(blocks.board.selector));
    runInContext(inspectorClientScript(), context);
    const record = { id: fixture.id };
    const populate = () => window.__LG_INSPECTOR__!.populate("funnel-tools", record);
    populate();
    return {
      root, populate,
      slot: (name: Block) => entry.querySelector('[data-insp-control="' + name + '"]')!.querySelector("[data-insp-widget-slot]")!,
      collect: () => window.__LG_INSPECTOR__!.collect(record),
    };
  }
  return { doc, mount, requests, reload: location.reload };
}

function totalChanges() { return sql.prepare("SELECT total_changes() AS changes").get(); }

async function renameSecondFunnel(doc: MiniDocument, fixture: Fixture) {
  const oldBoard = doc.querySelector(blocks.board.selector);
  const name = doc.querySelector('[data-funnel-public-id="' + fixture.second + '"] [data-funnel-name]')!;
  name.click();
  name.textContent = "Renamed funnel";
  name.fire("keydown", { key: "Enter" });
  await vi.waitFor(() => expect(doc.querySelector(blocks.board.selector) !== oldBoard).toBe(true));
}

describe("L10-28 funnel tools on the quote editor", () => {
  it("registers the three lane 10 script widgets with no binder-owned fields", () => {
    for (const id of new Set(order.map(name => blocks[name].widget))) {
      expect(inspectorWidgets().filter(def => def.id === id)).toMatchObject([{ id, lane: "10", owns: [], source: { kind: "script" } }]);
    }
  });

  it("moves each original subtree once and leaves every row and the request log untouched", async () => {
    const fixture = await seed();
    const { doc, mount, requests } = await openEditor(fixture);
    const originals = order.map(name => doc.querySelector(blocks[name].selector)!);
    const name = doc.querySelector("[data-funnel-name]")!;
    const headline = doc.getElementById("lg-lander-headline");
    const toggle = doc.querySelector("[data-qr-toggle]");
    const allocations = doc.getElementById("lg-save-allocations");
    const before = totalChanges();
    const mounted = mount(order);
    mounted.populate();
    await settled();
    order.forEach((key, i) => expect(originals[i]!.parentNode === mounted.slot(key), key).toBe(true));
    expect(mounted.slot("board").querySelector("[data-funnel-name]") === name).toBe(true);
    expect(mounted.slot("settings").querySelector("#lg-lander-headline") === headline).toBe(true);
    expect(mounted.slot("routing").querySelector("[data-qr-toggle]") === toggle).toBe(true);
    expect(mounted.slot("ab").querySelector("#lg-save-allocations") === allocations).toBe(true);
    expect(mounted.slot("board").querySelectorAll("[data-funnel-col]")).toHaveLength(2);
    for (const selector of ["[data-lib-card]", "[data-page-card]", "[data-sec-chip]", "[data-shared-col]", "[data-board-menus]"]) {
      expect(mounted.slot("board").querySelector(selector) !== null, selector).toBe(true);
    }
    expect(mounted.collect()).toEqual({ changed: false, record: { id: fixture.id } });
    expect(requests).toEqual([]);
    expect(totalChanges()).toEqual(before);
  });

  it("gives each missing block one editor link and recovers the original controls on remount without writing", async () => {
    const fixture = await seed();
    const { doc, mount, requests } = await openEditor(fixture);
    const before = totalChanges();
    const editor = doc.getElementById("lg-quote-editor")!;
    const originals = order.map(key => doc.querySelector(blocks[key].selector)!);
    // The same per-use selectors initially have no match; both nested blocks
    // return with the real builder when these native panels become available.
    const panels = [doc.querySelector(blocks.board.selector)!, doc.querySelector(blocks.ab.selector)!];
    for (const panel of panels) editor.removeChild(panel);
    const mounted = mount(order);
    mounted.populate();
    await settled();
    for (const key of order) {
      const slot = mounted.slot(key);
      expect(slot.textContent).toBe("This part of the editor could not be found — open the funnel editor");
      expect(slot.querySelectorAll("a")).toHaveLength(1);
      const link = slot.querySelector("a")!;
      expect(link.textContent).toBe("open the funnel editor");
      const href = link.getAttribute("href");
      expect(href).toBeTruthy();
      const target = miniDocument(await page(sql, new URL(href!, "http://local").pathname));
      expect(target.getElementById("lg-quote-editor")?.getAttribute("data-quote-public-id")).toBe(fixture.quote);
    }
    expect(requests).toEqual([]);
    expect(totalChanges()).toEqual(before);
    editor.removeChild(mounted.root);
    await settled();
    for (const key of order) expect(mounted.slot(key).textContent).toBe("");
    for (const panel of panels) editor.appendChild(panel);
    insertBefore.call(editor, mounted.root, panels[0]!);
    mounted.populate(); // Reuse the very same engine, fields, slots and bound record.
    await settled();
    order.forEach((key, i) => {
      expect(originals[i]!.parentNode === mounted.slot(key), "recovered " + key).toBe(true);
      expect(mounted.slot(key).textContent).not.toContain("This part of the editor could not be found");
    });
    expect(requests).toEqual([]);
    expect(totalChanges()).toEqual(before);
  });

  it("saves the first and second headline through two real board replacements with one live control per ID", async () => {
    const fixture = await seed();
    async function edit(moved: boolean) {
      const { doc, mount, requests, reload } = await openEditor(fixture);
      const slots = moved ? mount(order) : undefined;
      const headlines = ["First edit", "Second edit"];
      for (const headline of headlines) {
        const oldBoard = doc.querySelector(blocks.board.selector);
        const oldDialog = doc.querySelector(blocks.settings.selector);
        const oldRail = doc.querySelector(blocks.routing.selector);
        doc.querySelector("[data-funnel-kebab]")!.click();
        doc.querySelector('[data-menu-action="funnel-settings"]')!.click();
        expect(oldDialog!.classList.contains("lg-hidden"), "the operator can open the current dialog").toBe(false);
        const input = oldDialog!.querySelector("#lg-lander-headline")!;
        input.value = headline;
        input.fire("input");
        oldDialog!.querySelector("[data-funnel-settings-save]")!.click();
        await vi.waitFor(() => expect(doc.querySelector(blocks.board.selector) !== oldBoard).toBe(true));
        for (const selector of ["#lg-lander-headline", "[data-funnel-settings]", "#lg-qr-rail"]) {
          expect(doc.querySelectorAll(selector).length, selector).toBe(1);
        }
        expect(doc.getElementById("lg-lander-headline")!.value).toBe(headline);
        if (slots) {
          for (const [key, previous] of [["board", oldBoard], ["settings", oldDialog], ["routing", oldRail]] as const) {
            const fresh = slots.slot(key).querySelector(blocks[key].selector);
            expect(fresh !== null && fresh !== previous, "refreshed " + key + " slot").toBe(true);
          }
        }
      }
      expect(reload).toHaveBeenCalledTimes(0);
      const puts = requests.filter(r => r.method !== "GET");
      expect(puts.map(r => [r.method, r.path, (r.body as { lander_headline: string }).lander_headline])).toEqual(
        headlines.map(headline => ["PUT", API + "/variants/" + fixture.variant, headline]));
      return puts;
    }
    const baseline = await edit(false);
    await api("PUT", "/variants/" + fixture.variant, { lander_headline: "" });
    expect(await edit(true)).toEqual(baseline);
  });

  it("preserves the board rename, routing toggle and running A/B allocation request bodies", async () => {
    const fixture = await seed();
    async function act(moved: boolean) {
      const { doc, mount, requests } = await openEditor(fixture);
      const db = env(sql).DB;
      const campaign = async () => evaluateQuoteEntryRouting(await loadQuoteRoutingRules(db, fixture.id),
        { utm_source: "test", hour: 12, weekday: 1 });
      expect((await campaign())?.feed_name).toBe("test-campaign");
      if (moved) mount(["board", "settings", "routing", "ab"]); // Parent can also be mounted first.
      async function toggle() {
        doc.querySelector("[data-qr-toggle]")!.click();
        await vi.waitFor(() => expect(doc.querySelector("[data-qr-toggle]")!.getAttribute("aria-checked")).toBe("false"));
      }
      doc.querySelector('[data-tab="ab"]')!.click();
      expect(doc.querySelector(blocks.ab.selector)!.classList.contains("active")).toBe(true);
      const inputs = doc.querySelectorAll("[data-alloc-input]");
      expect(inputs).toHaveLength(2);
      for (const [i, input] of inputs.entries()) { input.value = i === 0 ? "60" : "40"; input.fire("input"); }
      doc.getElementById("lg-save-allocations")!.click();
      await vi.waitFor(() => expect(doc.getElementById("lg-quote-ok")!.textContent).toBe("Allocations saved."));
      doc.querySelector('[data-tab="builder"]')!.click();
      expect(doc.querySelector(blocks.board.selector)!.classList.contains("active")).toBe(true);
      // The reference rail is live at page boot. A moved rail must ALSO be live after a board refresh.
      if (!moved) await toggle();
      await renameSecondFunnel(doc, fixture);
      if (moved) await toggle();
      const writes = requests.filter(r => r.method !== "GET");
      const rename = writes.filter(r => r.path === API + "/funnels/" + fixture.second);
      const rule = writes.filter(r => r.path === API + "/routing-rules/" + fixture.rule);
      const allocation = writes.filter(r => !rename.includes(r) && !rule.includes(r));
      expect(rename).toEqual([{ method: "PATCH", path: API + "/funnels/" + fixture.second, body: { funnel_name: "Renamed funnel" } }]);
      expect(rule).toEqual([{ method: "PATCH", path: API + "/routing-rules/" + fixture.rule, body: { status: "disabled" } }]);
      expect(allocation).toEqual([
        { method: "POST", path: API + "/experiments/" + fixture.experiment + "/stop", body: undefined },
        { method: "PUT", path: API + "/variants/" + fixture.variant, body: { traffic_allocation_bp: 6000 } },
        { method: "PUT", path: API + "/variants/" + fixture.fork, body: { traffic_allocation_bp: 4000 } },
        { method: "POST", path: API + "/experiments/" + fixture.experiment + "/start", body: undefined },
      ]);
      expect(await campaign()).toBeNull();
      const funnel = await db.prepare("SELECT funnel_id FROM leadgen_funnel_variants WHERE public_id = ?")
        .bind(fixture.variant).first<{ funnel_id: number }>();
      const entry = await loadFunnelEntryVariants(db, funnel!.funnel_id);
      const choices = new Map<string, number>();
      for (let visitor = 0; visitor < 5000; visitor++) {
        const assigned = selectFunnelEntryVariant(entry, "local-" + visitor)!.variant;
        choices.set(assigned.public_id, (choices.get(assigned.public_id) ?? 0) + 1);
      }
      expect(choices.get(String(fixture.variant))).toBeGreaterThan(2800);
      expect(choices.get(String(fixture.fork))).toBeGreaterThan(1800);
      expect(choices.get(String(fixture.fork))).toBeLessThan(2200);
      return { rename, rule, allocation };
    }
    const baseline = await act(false);
    await api("PATCH", "/funnels/" + fixture.second, { funnel_name: "Second funnel" });
    await api("PATCH", "/routing-rules/" + fixture.rule, { status: "active" });
    await api("POST", "/experiments/" + fixture.experiment + "/stop");
    await api("PUT", "/variants/" + fixture.variant, { traffic_allocation_bp: 5000 });
    await api("PUT", "/variants/" + fixture.fork, { traffic_allocation_bp: 5000 });
    await api("POST", "/experiments/" + fixture.experiment + "/start");
    expect(await act(true)).toEqual(baseline);
  });

  it("edits a mounted routing rule and applies the saved priority, traffic tag, segment and multiplier on entry", async () => {
    const fixture = await seed();
    const db = env(sql).DB;
    const second = await db.prepare("SELECT id FROM leadgen_funnels WHERE public_id = ?").bind(fixture.second).first<{ id: number }>();
    await api("POST", "/quotes/" + fixture.quote + "/routing-rules", {
      rule_name: "Default campaign", feed_name: "fallback", priority: 50,
      conditions_json: { groups: [{ field: "utm_source", op: "eq", value: "test" }] },
    });
    const offer = await api("POST", "/offers", {
      offer_name: "Demo", activity: "quote_funnel", vertical: "life", offer_type: "cpc",
      conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static",
      static_bid_value: 12, cap_enabled: false, placements: ["main"],
    });
    sql.prepare("UPDATE leadgen_offers SET status='active', banner_url_template='https://catalogue.invalid/offer' WHERE id=?")
      .run(offer.id);
    const resolve = async (utm_source: string) => evaluateQuoteEntryRouting(await loadQuoteRoutingRules(db, fixture.id),
      { utm_source, hour: 12, weekday: 1 });
    expect((await resolve("test"))?.feed_name).toBe("fallback");
    const { doc, mount, requests } = await openEditor(fixture);
    mount(["routing"]);
    const control = (name: string) => doc.querySelector("[data-qr-" + name + "]")!;
    const edit = (name: string, value: string) => {
      const input = control(name);
      input.value = value;
      input.fire("input");
      input.fire("change");
    };
    const toggle = (action: string) => doc.querySelector('[data-qr-action="' + action + '"] [data-qr-action-toggle]')!.click();
    doc.querySelector('[data-rule-public-id="' + fixture.rule + '"] [data-qr-edit]')!.click();
    edit("modal-name", "Spring traffic");
    edit("modal-priority", "4");
    const builder = doc.getElementById("lg-qr-cond-mount")!;
    builder.querySelectorAll("button").find(button => button.textContent === "+ Add condition")!.click();
    const field = builder.querySelectorAll(".lg-rb-field").at(-1)!;
    field.value = "state";
    field.fire("change");
    const state = builder.querySelectorAll(".lg-rb-value").at(-1)!;
    state.value = "UT";
    state.fire("input");
    state.fire("change");
    doc.querySelector('[data-qr-match="any"]')!.click();
    expect(control("modal-checkpoint").textContent).toBe("Entry");
    edit("feed-name", "custom-tag");
    toggle("target_funnel");
    edit("target-funnel", String(fixture.second));
    toggle("value_multiplier");
    edit("multiplier", "1.75");
    toggle("redirect_pct");
    edit("redirect-pct", "25");
    toggle("redirect_target");
    edit("target-offer", String(offer.id));
    expect(requests.filter(r => r.method !== "GET")).toEqual([]);
    control("save").click();
    await vi.waitFor(async () => {
      expect(await resolve("test"), control("modal-error").textContent).toMatchObject({
        feed_name: "custom-tag", public_id: fixture.rule, target_funnel_id: second!.id, value_multiplier: 1.75,
      });
    });
    expect(await resolve("unmatched")).toBeNull();
    const rules = await loadQuoteRoutingRules(db, fixture.id);
    expect(evaluateQuoteEntryRouting(rules, { state: "UT", hour: 12, weekday: 1 })?.public_id).toBe(fixture.rule);
    expect(evaluateQuoteEntryRouting(rules, { state: "CA", hour: 12, weekday: 1 })).toBeNull();
    const match = await resolve("test");
    const recipients = Array.from({ length: 2000 }, (_, i) => selectEntryRedirectTarget(match, "visitor-" + i));
    expect(new Set(recipients)).toEqual(new Set([null, offer.id]));
    const count = recipients.filter(Boolean).length;
    expect(count).toBeGreaterThan(400);
    expect(count).toBeLessThan(600);
    expect(doc.querySelector('[data-rule-public-id="' + fixture.rule + '"] [data-qr-name]')!.textContent).toBe("Spring traffic");
    doc.querySelector('[data-rule-public-id="' + fixture.rule + '"] [data-qr-edit]')!.click();
    toggle("redirect_pct");
    toggle("redirect_target");
    toggle("force_offer");
    edit("force-offer", String(offer.id));
    control("save").click();
    await vi.waitFor(async () => expect(await resolve("test"), control("modal-error").textContent)
      .toMatchObject({ force_offer_id: offer.id, redirect_pct: null }));
    expect(selectEntryRedirectTarget(await resolve("test"), "visitor-42")).toBeNull();
  });

  it("restores source nodes on unmount and recovers a missing routing rail on the next board save", async () => {
    const fixture = await seed();
    const { doc, mount, requests } = await openEditor(fixture);
    const editor = doc.getElementById("lg-quote-editor")!;
    const originals = order.map(key => {
      const node = doc.querySelector(blocks[key].selector)!;
      return { key, node, parent: node.parentNode };
    });
    const { root, slot, populate } = mount(order);
    await settled();
    expect(observers.size).toBeGreaterThan(0);
    root.parentNode!.removeChild(root);
    await settled();
    expect(observers.size).toBe(0);
    expect(requests).toEqual([]);
    for (const { key, node, parent } of originals) {
      expect(doc.querySelector(blocks[key].selector) === node, key).toBe(true);
      expect(node.parentNode === parent, "original parent for " + key).toBe(true);
    }
    for (const selector of ["#lg-lander-headline", "#lg-qr-rail", "#lg-save-allocations"]) {
      expect(doc.querySelectorAll(selector)).toHaveLength(1);
    }

    const rail = doc.querySelector(blocks.routing.selector)!;
    rail.parentNode!.removeChild(rail);
    insertBefore.call(editor, root, doc.querySelector(blocks.board.selector));
    populate();
    expect(slot("routing").textContent).toBe("This part of the editor could not be found — open the funnel editor");
    expect(requests).toEqual([]);
    await renameSecondFunnel(doc, fixture);
    const fresh = slot("routing").querySelector(blocks.routing.selector);
    expect(fresh !== null && fresh !== rail).toBe(true);
    expect(doc.querySelectorAll("#lg-qr-rail")).toHaveLength(1);
    expect(slot("routing").textContent).not.toContain("This part of the editor could not be found");
    editor.removeChild(root);
    await settled();
    expect(doc.querySelector(blocks.board.selector)!.querySelector(blocks.routing.selector) === fresh).toBe(true);
    expect(observers.size).toBe(0);
  });

  it("lazy-mounts routing after an earlier board save and sends exactly one toggle request", async () => {
    const fixture = await seed();
    const { doc, mount, requests } = await openEditor(fixture);
    const original = doc.getElementById("lg-qr-rail");
    await renameSecondFunnel(doc, fixture);
    const fresh = doc.getElementById("lg-qr-rail");
    expect(fresh !== null && fresh !== original).toBe(true);
    requests.length = 0;
    const before = totalChanges();
    const mounted = mount(["routing"]);
    await settled();
    expect(mounted.slot("routing").querySelector("#lg-qr-rail") === fresh).toBe(true);
    expect(requests).toEqual([]);
    expect(totalChanges()).toEqual(before);
    mounted.slot("routing").querySelector("[data-qr-toggle]")!.click();
    await vi.waitFor(() => expect(mounted.slot("routing").querySelector("[data-qr-toggle]")!.getAttribute("aria-checked")).toBe("false"));
    expect(requests.filter(request => request.method !== "GET")).toEqual([
      { method: "PATCH", path: API + "/routing-rules/" + fixture.rule, body: { status: "disabled" } },
    ]);
  });
});
