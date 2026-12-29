import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { resolveDateWindow } from "../src/admin/leadgen/date-window";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { popupOverlapBinding, spec } from "../src/admin/leadgen/inspector/spec/screens-funnel";
import type { CatalogueControl, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderAnalyticsPanel } from "../src/admin/leadgen/quotes-tabs/analytics";
import { mintPublicId } from "../src/leadgen/ids";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const overlap = "fn-popups/where-and-how-often/if-another-pop-up-is-open";
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const entries = ["fn-popups", "fn-values", "fn-visits", "fn-publish", "fn-analytics"];
const gated: Record<string, string[]> = {
  "fn-popups": ["when/condition-for-a-condition-is-true", "when/only-when"],
  "fn-values": [],
  "fn-visits": ["links-to-a-screen/screen", "links-to-a-screen/link-per-active-site", "links-to-a-screen/btns-4",
    "from-the-link/answers-from-the-link", "from-the-link/extra-click-id-names"],
  "fn-analytics": [],
};

function drawn(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.t === "group" ? drawn(c.items ?? []) : c.t === "note" ? [] : [c]);
}

it.each(entries)("%s binds its catalogue rows once, in their drawn tabs, except for named dependencies", entryId => {
  const entry = CATALOGUE.find(e => e.id === entryId)!;
  const rows = drawn(entry.controls);
  const actual = Object.entries(spec.bindings).filter(([id]) => id.startsWith(entryId + "/"))
    .flatMap(([id, b]) => b.kind === "widget" ? b.covers : [id]);
  const pending = spec.pending.filter(id => id.startsWith(entryId + "/"));
  // A follow-up may finish any of these rows. An unrelated control going pending is a regression.
  const allowed = entryId === "fn-publish" ? rows.map(c => c.id) : gated[entryId]!.map(path => entryId + "/" + path);
  for (const id of pending) {
    expect(allowed, id).toContain(id);
    const reason = spec.pendingReasons?.[id];
    // contract fn-publish and fn-popups, L10-45: only named, outstanding prerequisites may be pending.
    if (entryId === "fn-publish") expect(reason).toBe("NEEDS: L10-47");
    else if (entryId === "fn-popups") expect(reason).toMatch(/^NEEDS: rules widget for the selected pop-up rule/);
    else expect(reason, id).toMatch(/^NEEDS: \S/);
  }
  expect(actual.sort()).toEqual(rows.map(c => c.id).filter(id => !pending.includes(id)).sort());
  for (const id of actual) expect(spec.pendingReasons).not.toHaveProperty([id]);

  const doc = miniDocument(renderInspectorV2({ quoteId: 17, live: true, sectionPublicId: null }, { entries: [entryId] }));
  const rendered = doc.querySelectorAll("[data-insp-control]");
  // 4cee1a05b renders these five bindings inside each Sites row.
  const local = ["sites/address", "sites/visitors-open", "per-site/analytics-id-for-this-funnel-on-this-site",
    "per-site/branding-read-from-the-site", "per-site/btns-5"].map(path => "fn-publish/" + path);
  if (entryId === "fn-publish") {
    expect(rows.filter(c => local.includes(c.id)).map(c => c.id)).toEqual(local);
    expect(doc.querySelector('[data-insp-tab="Per site"]')).toBeNull();
  }
  const standalone = rows.filter(c => !local.includes(c.id));
  expect(rendered.map(el => el.getAttribute("data-insp-control"))).toEqual(standalone.map(c => c.id));
  rendered.forEach((el, i) => {
    expect(el.closest("[data-insp-tab]")?.getAttribute("data-insp-tab")).toBe(standalone[i]!.tab);
    expect(el.hasAttribute("data-insp-pending")).toBe(pending.includes(standalone[i]!.id));
  });
});

it("links Analytics to the funnel panel, the 30-day report window and the panel’s Conversion reports destination", () => {
  const panel = miniDocument(renderAnalyticsPanel());
  const inspector = miniDocument(renderInspectorV2({ quoteId: 17, live: true, sectionPublicId: null }, { entries: ["fn-analytics"] }));
  const href = (row: string) => inspector.querySelector(`[data-insp-control="fn-analytics/views/${row}"] a`)!.getAttribute("href")!;
  expect(href("open")).toBe("#tab=" + panel.querySelector("[data-panel]")!.getAttribute("data-panel"));
  expect(href("also")).toBe(panel.querySelector("a")!.getAttribute("href"));
  const period = new URL(href("period"), "https://example.test");
  expect(period.pathname).toBe("/admin/leadgen/quotes");
  const range = period.searchParams.get("range") ?? undefined;
  expect(range).toBe("30d");
  expect(resolveDateWindow({ range }, new Date("2026-04-30T12:00:00Z"))).toMatchObject({
    from: "2026-04-01", to: "2026-04-30",
  });
});

const paths = {
  variables: "/api/admin/leadgen/dyn/l1/variables?quote_id=17",
  popups: "/api/admin/leadgen/dyn/l7/settings?quote=17",
  flow: "/api/admin/leadgen/dyn/l12/flow?quote_id=17",
};
type Area = keyof typeof paths;
const areas = Object.keys(paths) as Area[];
const firstScreen = mintPublicId("section");
const lastScreen = mintPublicId("section");
const popup = mintPublicId("section");
const variables = {
  v: 1, calcs: [
    { id: "c1", label: "Measured", tree: { num: 1.24 } },
    { id: "c2", label: "Doubled", tree: { op: "mul", args: [{ var: "calc:c1" }, { num: 2 }] } },
  ],
  timers: [{ id: "t1", label: "Offer timer", start: lastScreen, seconds: 75 }], samples: { "ready:screen_number": 3 },
};
const legacyPopup = { rules: [{ id: "offer", popup, trigger: { kind: "leave" }, if_another_open: "replace" }] };
const flow = {
  v: 1, remember: { days: 17 },
  links: [{ id: "intro", section: firstScreen, who: "returning" }, { id: "details", section: lastScreen, who: "anyone" }],
  ads: { extra_click_ids: ["partner_id"] }, codes: true, test_all: true,
};
const initial = { flow, variables, popups: legacyPopup };

function unexpected(): never { throw new Error("Untouched control was collected"); }

describe("quote-area bindings through the admin routes", () => {
  let db: SqliteDb;
  let environment: ReturnType<typeof env>;

  beforeEach(() => {
    db = createDb("0084");
    environment = env(db);
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (17, ?, 'Walk', 'quote_funnel', '[]')")
      .run(mintPublicId("quote"));
    const section = db.prepare(`INSERT INTO leadgen_sections
      (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
      VALUES (?, ?, ?, 'quote_funnel', 'life', 'Walk', '{"components":[]}', ?, 'active')`);
    section.run(1, firstScreen, "Welcome", null);
    section.run(2, lastScreen, "Details", null);
    section.run(3, popup, "Offer", "popup");
    const placement = db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (17, ?, ?)");
    placement.run(1, 0);
    placement.run(2, 1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
  });

  function raw(area: Area): string {
    const row = db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 17 AND area = ?").get(area);
    return (row as { json: string }).json;
  }

  async function put(area: Area, record: unknown, revision?: string | null) {
    if (area === "variables" && !revision) revision = (await open(area)).revision;
    const response = await admin.request(paths[area], {
      method: "PUT", headers: { "Content-Type": "application/json", ...(revision && { "X-L1-Revision": revision }) },
      body: JSON.stringify(record),
    }, environment);
    expect(response.status, await response.text()).toBe(200);
  }

  async function open(area: Area) {
    const response = await admin.request(paths[area], {}, environment);
    expect(response.status).toBe(200);
    const body = await response.json() as { settings: object; rules: unknown[] };
    return { record: area === "popups" ? { rules: body.rules } : body.settings, revision: response.headers.get("X-L1-Revision") };
  }

  it.each(areas)("%s opens and saves without a control read, a database write, or a change to the stored bytes", async area => {
    await put(area, initial[area]);
    const before = raw(area);
    const sql = vi.spyOn(db, "prepare");
    const { record, revision } = await open(area);
    const result = collect(load(record, { live: true }), spec.bindings, unexpected, unexpected);
    expect(result).toMatchObject({ changed: false, paths: [] });
    expect(JSON.stringify(result.record)).toBe(before);
    await put(area, result.record, revision);
    expect(sql.mock.calls.filter(([query]) => /\b(?:INSERT|UPDATE|DELETE)\b/i.test(query))).toEqual([]);
    expect(raw(area)).toBe(before);
  });

  it("keeps the original Variables bytes when GET withholds a hidden question’s saved sample", async () => {
    const question = { type: "FreeTextQuestion", question_key: "name", internal_field: "first_name", props: { label: "Name" } };
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 1").run(JSON.stringify({ components: [question] }));
    await put("variables", { ...variables, samples: { "answer:name": "  kept  ", ...variables.samples } });
    db.prepare("UPDATE leadgen_sections SET content_json = json_set(content_json, '$.components[0].props.dyn', json(?)) WHERE id = 1")
      .run('{"hidden_typing":{}}');
    const before = raw("variables");
    const sql = vi.spyOn(db, "prepare");
    const { record, revision } = await open("variables");
    expect(record).toMatchObject({ samples: variables.samples });
    expect(record).not.toHaveProperty(["samples", "answer:name"]);
    const result = collect(load(record, { live: true }), spec.bindings, unexpected, unexpected);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(record));
    await put("variables", result.record, revision);
    expect(sql.mock.calls.filter(([query]) => /\b(?:INSERT|UPDATE|DELETE)\b/i.test(query))).toEqual([]);
    expect(raw("variables")).toBe(before);
  });

  const changes = [
    { control: "progress/remember-progress", input: false, path: "remember", expected: { ...flow, remember: undefined } },
    { control: "progress/keep-progress-for", input: 31, path: "remember.days", expected: { ...flow, remember: { days: 31 } } },
    // contract WC-10c: Who can open it is per link row and is edited in the moved Flow form's link rows
    // (wc-10b-flow-panel.test.ts), not by an inspector scalar without a row picker.
    { control: "from-the-link/keep-ad-details-for-90-days", input: false, path: "ads", expected: { ...flow, ads: undefined } },
    { control: "from-the-link/apply-codes-from-the-link-promo-coupon-ref", input: false, path: "codes",
      expected: { ...flow, codes: undefined } },
  ];

  it.each(changes)("persists only $path on a single $control edit", async ({ control, input, path, expected }) => {
    await put("flow", flow);
    const { record } = await open("flow");
    const state = load(record, { live: true });
    const id = "fn-visits/" + control;
    const binding = spec.bindings[id];
    if (binding?.kind !== "scalar" || binding.owner !== "quote-area:flow") throw new Error("Missing Flow scalar for " + id);
    touch(state, id);
    const result = collect(state, { [id]: { ...binding, row: 1 } }, readId => {
      expect(readId).toBe(id);
      return input;
    }, unexpected);
    expect(result.changed).toBe(true);
    expect(result.paths).toEqual([path]);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
    expect(JSON.stringify(record)).toBe(JSON.stringify(flow));
    await put("flow", result.record);
    expect(raw("flow")).toBe(JSON.stringify(expected));
  });

  it("opens Visits with progress off and uses the Flow form’s 30 days only when switched on", async () => {
    const baseline = { v: 1, links: flow.links, test_all: true };
    await put("flow", baseline);
    const { record } = await open("flow");
    const document = miniDocument(renderInspectorV2({ quoteId: 17, live: true, sectionPublicId: null }, { entries: ["fn-visits"] }));
    // contract WC-10b: fn-visits now mounts the Flow form block (funnel-board), which needs customElements and
    // insertBefore. This page has no Flow form, so the block shows its "could not be found" line.
    const window = { customElements: { get() {}, define() {} }, HTMLElement: class {} };
    document.root.all().forEach(node => Object.assign(node, { insertBefore(child: MiniNode, before: MiniNode | null) {
      if (!before) return node.appendChild(child);
      child.parentNode?.removeChild(child);
      node.childNodes.splice(node.childNodes.indexOf(before), 0, child);
      child.parentNode = node;
      return child;
    } }));
    const inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window });
    inspector.populate("fn-visits", record, { owner: "quote-area:flow", row: 1 });
    const remember = document.querySelector('[data-insp-control="fn-visits/progress/remember-progress"] input')!;
    expect(remember.checked).toBe(false);
    expect(inspector.collect(record)).toMatchObject({ changed: false, record: baseline });
    remember.checked = true;
    remember.fire("change");
    const edited = inspector.collect(record);
    expect(edited).toMatchObject({ changed: true, record: { ...baseline, remember: { days: 30 } } });
    await put("flow", edited.record);
    expect(raw("flow")).toBe(JSON.stringify({ ...baseline, remember: { days: 30 } }));
  });

  it("exercises every shipped quote-area scalar in the five entries", () => {
    const scalars = Object.entries(spec.bindings).filter(([id, b]) =>
      entries.includes(id.split("/")[0]!) && b.kind === "scalar" && b.owner.startsWith("quote-area:"));
    const tested = changes.map(change => "fn-visits/" + change.control);
    if (spec.bindings[overlap]?.kind === "scalar") tested.push(overlap);
    expect(scalars.map(([id]) => id).sort()).toEqual(tested.sort());
  });

  it.skipIf(!existsSync(liveCopy))("validates the shipped specs against route-saved quote areas and the copied live sections", async () => {
    for (const area of areas) await put(area, initial[area]);
    const problems = checkConformance({
      catalogue: CATALOGUE, specs: specs.SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(),
      liveSections: JSON.parse(readFileSync(liveCopy, "utf8")),
      liveQuoteAreas: areas.map(area => ({ area, json: raw(area) })),
    });
    expect(problems, formatProblems(problems)).toEqual([]);
  });

  it("changes only the chosen rule’s frequency in the bound Pop-ups editor", async () => {
    await put("popups", legacyPopup);
    const id = "fn-popups/where-and-how-often/how-often";
    const host = Object.values(spec.bindings).find((b): b is WidgetBinding => b.kind === "widget" && b.covers.includes(id))!;
    const tab = dynQuoteTabs().find(t => t.key === "popups")!;
    const document = miniDocument(await tab.render({ db: environment.DB, quoteId: 17 }));
    const panel = document.querySelector(String(host.config?.selector))!;
    const fetch = (url: string, init?: RequestInit) => admin.request(url, init, environment);
    runInNewContext(tab.script!, { document, window: { crypto }, crypto, fetch });
    await vi.waitFor(() => expect(panel.querySelector('[data-l7-rule="offer"]')).toBeTruthy());
    const once = panel.querySelector('[data-l7-rule="offer"] [name="once"]')!;
    expect(once.querySelectorAll("option").map(option => option.textContent)).toEqual([
      "Once per visitor", "Once per screen visit", "Every time",
    ]);
    once.value = "screen_visit";
    once.fire("change");
    panel.querySelector("[data-l7-save]")!.click();
    const expected = { rules: [{ ...legacyPopup.rules[0], once: "screen_visit" }] };
    await vi.waitFor(() => expect(raw("popups")).toBe(JSON.stringify(expected)));
  });

  it("keeps replace on the real Pop-ups route and shows Custom (kept) with the staged overlap binding", async () => {
    await put("popups", legacyPopup);
    const { record } = await open("popups");
    // Mount the staged row by itself until L10-45 installs it in the shipped spec.
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
      lane: "10", entries: ["fn-popups"], bindings: { [overlap]: spec.bindings[overlap] ?? popupOverlapBinding }, pending: [],
    }]);
    const document = miniDocument(renderInspectorV2({ quoteId: 17, live: true, sectionPublicId: null }, { entries: ["fn-popups"] }));
    const inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: {} });
    inspector.populate("fn-popups", record, { owner: "quote-area:popups", row: 0 });
    const kept = document.querySelector(`[data-insp-control="${overlap}"] [data-insp-custom-kept]`)!;
    expect(kept.textContent).toBe("Custom (kept)");
    expect(kept.getAttribute("title")).toBe("replace");
    expect(kept.hasAttribute("disabled")).toBe(true);
    const untouched = inspector.collect(record);
    expect(untouched.changed).toBe(false);
    expect(JSON.stringify(untouched.record)).toBe(raw("popups"));
    await put("popups", untouched.record);
    expect(raw("popups")).toBe(JSON.stringify(legacyPopup));
    const options = document.querySelectorAll(`[data-insp-control="${overlap}"] [data-insp-option]`);
    expect(options.map(option => option.getAttribute("data-insp-option"))).toEqual(["Wait, then open", "Skip this time"]);
    options[1]!.click();
    const edited = inspector.collect(record);
    expect(edited.changed).toBe(true);
    const expected = { rules: [{ ...legacyPopup.rules[0], if_another_open: "skip_time" }] };
    expect(JSON.stringify(edited.record)).toBe(JSON.stringify(expected));
    await put("popups", edited.record);
    expect(raw("popups")).toBe(JSON.stringify(expected));
  });

  it("rounds through the bound Variables editor and retains the expression used by other calculations", async () => {
    await put("variables", variables);
    const id = "fn-values/calculation/round-to";
    const host = Object.values(spec.bindings).find((b): b is WidgetBinding => b.kind === "widget" && b.covers.includes(id))!;
    const tab = dynQuoteTabs().find(t => t.key === "variables")!;
    const document = miniDocument(await tab.render({ db: environment.DB, quoteId: 17 }));
    const panel = document.querySelector(String(host.config?.selector))!;
    expect(panel).toBeTruthy();
    const requests: Promise<Response>[] = [];
    function fetch(url: string, init: RequestInit) {
      const response = admin.request(url, init, environment);
      requests.push(Promise.resolve(response));
      return response;
    }
    const widget = inspectorWidgets().find(def => def.id === host.widget)?.source;
    expect(widget?.kind).toBe("script");
    function augment(node: MiniNode) {
      return Object.assign(node, {
        insertBefore(child: MiniNode, before: MiniNode) {
          child.parentNode?.removeChild(child);
          node.childNodes.splice(node.childNodes.indexOf(before), 0, child);
          child.parentNode = node;
          return child;
        },
        dispatchEvent: (event: Event) => node.fire(event.type),
      });
    }
    document.root.all().forEach(augment);
    const create = document.createElement;
    document.createElement = tag => augment(create(tag));
    const context = { document, window: { __LG_INSPECTOR__: { widget() {}, records() {} } }, fetch, setTimeout, clearTimeout, Event,
      MutationObserver: class { observe() {} disconnect() {} } };
    runInNewContext(tab.script! + "\n;(function () {" + (widget?.kind === "script" ? widget.script : "") + "}());", context);
    await vi.waitFor(() => expect(panel.querySelector('[data-l1-row="calc:c1"]')).toBeTruthy());
    panel.querySelector('[data-l1-row="calc:c1"]')!.querySelectorAll("button").find(b => b.textContent === "Edit")!.click();
    const round = panel.querySelectorAll("select").find(el => el.getAttribute("aria-label") === "Round to")!;
    round.value = "1";
    round.fire("change");
    panel.querySelector("[data-l1-save-calc]")!.click();
    panel.querySelector("[data-l1-save]")!.click();
    await vi.waitFor(() => expect(panel.querySelector("[data-l1-status]")!.textContent).toBe("Saved"));
    const expected = { ...variables, calcs: [
      { ...variables.calcs[0], tree: { op: "round", digits: 1, args: [{ num: 1.24 }] } }, variables.calcs[1],
    ] };
    expect(raw("variables")).toBe(JSON.stringify(expected));
    const response = await admin.request(paths.variables, {}, environment);
    expect((await response.json() as { calculationExamples: Record<string, string> }).calculationExamples.c2).toBe("2.4");
    expect((await Promise.all(requests)).every(reply => reply.ok)).toBe(true);
  });
});
