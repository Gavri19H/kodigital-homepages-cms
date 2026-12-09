import { afterAll, expect, it, onTestFinished, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-funnel";
import type { CatalogueControl, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, page } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const screens = ["fn-values-picker", "fn-board", "fn-routing", "fn-ab"];
const blocks = [
  { entry: "fn-values-picker", widget: "values", tabs: ["Insert", "Format", "Preview"],
    except: ["Round to", "If there is no answer, show"] },
  { entry: "fn-board", widget: "funnel-board", selector: '[data-panel="builder"]',
    tabs: ["Funnel", "Pages and places", "Shared first page"], except: ["Open in the editor"] },
  { entry: "fn-board", widget: "funnel-board", selector: "[data-funnel-settings]",
    tabs: ["Funnel settings"], except: ["Lander picture"] },
  { entry: "fn-routing", widget: "funnel-routing", selector: "[data-rules-rail]", tabs: ["Rule", "Then"], except: [] },
  { entry: "fn-ab", widget: "funnel-ab", selector: '[data-panel="ab"]', tabs: ["Split", "Test", "Who gets what"],
    except: ["Test", "Version B uses theme", "Version B uses page frame"] },
];

function drawn(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.t === "group" ? drawn(c.items ?? []) : c.t === "note" ? [] : [c]);
}

function screenBindings(entry: string) {
  return Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry + "/"));
}

it.each(screens)("%s accounts for every catalogue row once and renders its registered editors", entryId => {
  const entry = CATALOGUE.find(item => item.id === entryId)!;
  const controls = drawn(entry.controls);
  const bindings = screenBindings(entryId);
  const claimed = bindings.flatMap(([id, binding]) => {
    if (binding.kind !== "widget") return [id];
    expect(binding.covers).toContain(id);
    return binding.covers;
  });
  const pending = spec.pending.filter(id => id.startsWith(entryId + "/"));
  expect([...claimed, ...pending].sort()).toEqual(controls.map(c => c.id).sort());

  const doc = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entryId] }));
  const panel = doc.querySelector(`[data-insp-entry="${entryId}"]`)!;
  expect(panel.querySelectorAll("[data-insp-control]").map(row => row.getAttribute("data-insp-control")))
    .toEqual(controls.map(c => c.id));
  for (const id of pending) {
    expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
    expect(panel.querySelector(`[data-insp-control="${id}"]`)!.hasAttribute("data-insp-pending")).toBe(true);
  }
  for (const block of blocks.filter(b => b.entry === entryId)) {
    const hosts = bindings.filter((pair): pair is [string, WidgetBinding] => pair[1].kind === "widget" &&
      pair[1].widget === block.widget && pair[1].config?.selector === block.selector);
    expect(hosts).toHaveLength(1);
    const [host, binding] = hosts[0]!;
    expect(binding.owns).toEqual(block.selector ? [] : ["props.dyn.vars"]);
    expect(inspectorWidgets().find(def => def.id === block.widget)).toMatchObject({ owns: binding.owns });
    expect(panel.querySelector(`[data-insp-control="${host}"] [data-insp-widget-slot="${block.widget}"]`)).toBeTruthy();
    const supported = controls.filter(c =>
      block.tabs.includes(c.tab) && !block.except.includes(c.label || c.options?.[0]?.label || ""));
    // A whole board block must not claim rows drawn only in another editor.
    // The values group can gain its two independent per-span controls in L10-43.
    if (block.selector) expect([...binding.covers].sort()).toEqual(supported.map(c => c.id).sort());
    for (const c of supported) {
      expect(binding.covers, c.id).toContain(c.id);
      const row = panel.querySelector(`[data-insp-control="${c.id}"]`)!;
      expect(row.closest("[data-insp-tab]")!.getAttribute("data-insp-tab")).toBe(c.tab);
      if (c.id !== host) expect(row.getAttribute("data-insp-covered-by")).toBe(host);
    }
  }
});

it("gives each pending funnel control a local reason and assigns no reason to a bound control", () => {
  expect(Object.keys(spec.pendingReasons!).sort()).toEqual([...spec.pending].sort());
  for (const id of spec.pending) expect(spec.pendingReasons![id], id).toMatch(/^NEEDS: \S/);
});

it("finds the saved funnel, settings, routing rule and experiment through the bound selectors", async () => {
  const db = createDb("0084");
  onTestFinished(() => db.close());
  const api = "/api/admin/leadgen";
  const quote = await call(db, "POST", api + "/quotes", {
    quote_name: "Catalogue board", activity: "quote_funnel", verticals: ["life"],
  });
  expect(quote.status, JSON.stringify(quote.json)).toBe(201);
  const funnel = (quote.json.funnels as { public_id: string; variants: { public_id: string }[] }[])[0]!;
  const second = await call(db, "POST", api + "/quotes/" + quote.json.public_id + "/funnels", { funnel_name: "Second route" });
  expect(second.status).toBe(201);
  const variant = await call(db, "PUT", api + "/variants/" + funnel.variants[0]!.public_id, { lander_headline: "Welcome back" });
  expect(variant.status, JSON.stringify(variant.json)).toBe(200);
  const rule = await call(db, "POST", api + "/quotes/" + quote.json.public_id + "/routing-rules", {
    rule_name: "Search traffic", feed_name: "search", conditions_json: { groups: [{ field: "utm_source", op: "eq", value: "search" }] },
  });
  expect(rule.status, JSON.stringify(rule.json)).toBe(201);
  const experiment = await call(db, "POST", api + "/funnels/" + funnel.public_id + "/experiments", {});
  expect(experiment.status).toBe(201);
  const editor = miniDocument(await page(db, "/admin/leadgen/quotes/" + quote.json.public_id + "/edit"));
  function blockFor(entry: string, tab: string, label: string) {
    const id = CATALOGUE.find(e => e.id === entry)!.controls.find(c => c.tab === tab && c.label === label)!.id;
    const binding = Object.values(spec.bindings).find((b): b is WidgetBinding => b.kind === "widget" && b.covers.includes(id));
    expect(binding?.config?.selector, id).toBeTypeOf("string");
    const matches = editor.querySelectorAll(String(binding!.config!.selector));
    expect(matches).toHaveLength(1);
    return matches[0]!;
  }
  const board = blockFor("fn-board", "Funnel", "Funnel name");
  expect(board.querySelectorAll("[data-funnel-name]").map(node => node.textContent)).toContain("Second route");
  expect(blockFor("fn-board", "Funnel settings", "Auction").querySelector("#lg-lander-headline")!.value).toBe("Welcome back");
  expect(blockFor("fn-routing", "Rule", "Routing rules").querySelector("[data-qr-name]")!.textContent).toBe("Search traffic");
  expect(blockFor("fn-ab", "Split", "Share per version").querySelector("[data-ab-status]")!.textContent).toContain("draft");
});

it("round-trips saved parts and copies only the values widget's owned path on a format edit", async () => {
  const db = createDb("0084");
  onTestFinished(() => db.close());
  const spans = { place: { var: "ready:visitor_country", format: "text_lower", fallback: "home" } };
  const part = { type: "Subheadline", question_id: "place", props: { text: "In {{v:place}}", dyn: { vars: { spans } } } };
  const plain = { type: "TextBlock", question_id: "plain", props: { role: "body", text: "Welcome" } };
  const saved = await call(db, "POST", "/api/admin/leadgen/sections", {
    section_name: "Location", headline_text: "Location", activity: "quote_funnel", vertical: "life",
    content_json: { components: [part, plain] },
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(201);
  const { components } = saved.json.content_json as { components: [typeof part, typeof plain] };
  expect(components[0].props.dyn.vars.spans).toEqual(spans);
  const unexpected = vi.fn(() => { throw new Error("Untouched control was collected"); });
  for (const node of components) {
    const result = collect(load(node, { live: true }), spec.bindings, unexpected, unexpected);
    expect(result.changed).toBe(false);
    expect(result.paths).toEqual([]);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(node));
  }
  const original = JSON.stringify(components[0]);
  const letters = CATALOGUE.find(e => e.id === "fn-values-picker")!.controls.find(c => c.label === "Letters")!;
  const state = load(components[0], { live: true });
  touch(state, letters.id);
  const result = collect(state, spec.bindings, unexpected, (widget, scratch) => {
    expect(widget).toBe("values");
    const node = scratch as typeof part;
    node.props.dyn.vars.spans.place.format = "text_caps";
    node.props.text = "outside the widget";
  });
  expect(result.changed).toBe(true);
  expect(result.paths).toEqual(["props.dyn.vars"]);
  const expected = structuredClone(components[0]);
  expected.props.dyn.vars.spans.place.format = "text_caps";
  expect(result.record).toEqual(expected);
  expect(JSON.stringify(components[0])).toBe(original);
});
