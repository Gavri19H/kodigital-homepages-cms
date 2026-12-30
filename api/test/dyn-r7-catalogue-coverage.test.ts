import { chromium } from "playwright";
import "./helpers/catalogue-store";
import { resolveSaved } from "./helpers/catalogue-resolvers";
import { beforeAll, it, expect, vi } from "vitest";
import { existsSync, writeFileSync } from "node:fs";
import { normalizeAnswers } from "../src/leadgen/answers";
import { enrichTrackEvents, resetLeadgenEnrichCaches } from "../src/analytics/leadgen-enrich";
import { checkEffect } from "./helpers/catalogue-effects";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";
import { Script } from "node:vm";
import cases from "./fixtures/catalogue-coverage.json";
import { controls, bindings, parts, scalar, sample, get, type Data } from "./helpers/catalogue-edits";
import { widgets, panel } from "./helpers/catalogue-widgets";
import { independentPanel } from "./helpers/catalogue-panels";
import { formEdit, set } from "./helpers/catalogue-forms";
import { openCatalogue } from "./helpers/catalogue-store";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { openVisitorBrowser } from "./helpers/catalogue-browser";
import type { Scenario } from "./helpers/catalogue-scenario";

const hasBrowser = existsSync(chromium.executablePath());

type Store = Awaited<ReturnType<typeof openCatalogue>>;
function editControl(id: string, db: Store) {
  const entry = id.split("/")[0]!;
  const binding = widgets.get(id) ?? bindings[id];
  if (!binding || (binding.kind !== "widget" && binding.kind !== "scalar")) throw Error("Missing binding");
  const owner = binding.kind === "widget" && binding.widget === "offers-legacy" ?
    entry === "scr-lead-offer" ? "lead-offer" : entry === "scr-traffic-split" ? "traffic-split" :
      entry === "scr-product-offer" ? "product-offer" : binding.owner ?? "part" : binding.owner ?? "part";
  const key = owner === "part" ? parts(entry, binding)[0]! : owner;
  const path = binding.kind === "scalar" ? binding.path : binding.owns[0] ?? "";
  const node = owner === "part" ? sample(key, entry) : db.initial(owner, path);
  if (owner === "quote-area:connectors") Object.assign(node, db.initial(owner, "connectors.0." +
    (id.endsWith("existing-accounts") ? "app_account" : id.includes("/amplitude/") ? "amplitude" : "web")));
  if (id.endsWith("/send-as") || id.includes("/amplitude/")) node.connectors[0].preset = "amplitude";
  if (id.endsWith("/accept-any-promotion-code-from-the-link")) node.codes.from_link = true;
  if (owner === "product-offer" && (id.endsWith("/cache") || id.endsWith("/wait-at-most"))) {
    node.payment_settings.ltv = { enabled: true, url: "https://example.org/estimate" };
    node.settings.ltv.cache_seconds = 0;
  }
  if (id.includes("/create-with-ai-a-matching-set/")) Object.assign(node.props.dyn ??= {}, {
    picture_set: { description: "Set", variation: "colour", preset_id: 1, background: "keep", shape: "square" },
  });
  if (id.includes("/create-with-ai/")) Object.assign(node.props.dyn ??= {}, {
    picture_ai: { make: id.endsWith("/make") ? "one" : "set", count: 3, shape: "16_9" },
  });
  if (owner === "quote-area:connectors" && id.endsWith("/name")) {
    node.plan = [{ moment: "purchase", cells: [{ key: "local", connector_id: node.connectors[0].id, event: "sale", fields: [], rules: {} }] }];
  }
  const props = node.props;
  if (entry === "part-address" && path !== "props.pii") {
    props.fields = [{ field: "street", mode: "autofill" }, { field: "city", mode: "manual" }];
    props.maps = { enabled: true, jobs: { autocomplete: !id.includes("suggest"), validate: false, auction: false } };
    if (path === "props.provider") props.provider = "manual";
  }
  if (entry === "part-create-account") {
    if (id.endsWith("eye-to-show-the-password")) node.dyn = { create_account: { show_password: true } };
    if (id.endsWith("width-in-its-row")) node.dyn = { create_account: { side_by_side: true, width_in_row: "s" } };
  }
  if (entry === "part-car") props.vehicle_featured_makes = [448, 474];
  if (entry === "part-yes-no") node.answer_type = "string";
  if (id.endsWith("steps-on-top")) props.addon_look = { steps_shown: "shown" };
  if (id.endsWith("if-bought")) props.final_value_base = { num: 250 };
  if (id.endsWith("name-in-reports")) node.display_mode = "popup";
  if (id.endsWith("column-headings")) props.heading_row = true;
  if (entry === "part-in-page-progress") {
    props.current = 2;
    props.look = id.endsWith("takes") ? "bar" : "down_page";
    if (id.endsWith("takes")) props.fills_current_step = "on_open";
  }
  if (id.endsWith("lines")) props.fill.seconds = 2;
  if (entry === "part-line-chart") {
    props.fill.show = "number";
    if (path.endsWith("callout_timing")) props.line.callout = { point: 2, text: "Forecast" };
    if (path.endsWith("week_word")) props.axis_ticks = { weeks: true };
    if (path.endsWith("every_month") || id.endsWith("/to-date")) {
      props.line.from_date = { num: Date.UTC(2024, 0, 1) };
      if (path.endsWith("every_month")) props.line.to_date = { num: Date.UTC(2024, 4, 1) };
      else props.axis_ticks = { every_month: false };
    }
    if (path.endsWith("point_tag_colour")) props.line.point_labels = "bubble";
  }
  if (entry === "part-rating") {
    if (path.endsWith("fill_seconds")) props.stars_fill = "at_once";
    if (path.endsWith("vars")) props.line_under_stars = "Weight {{v:s1}}";
  }
  if (entry === "part-scale") { props.title = "Estimate"; props.scale.show_title_page = true; }
  if (entry === "part-ring-loader") { props.end = { num: 40 }; props.fill.show = "percent"; }
  if (entry === "part-highlight") {
    if (path === "props.panel_colour") props.look = "solid_panel";
    else props.number_to = { num: 250 };
  }
  if (entry === "part-story") { props.slides[0].picture = "scene.webp"; props.look = "full_screen_photo"; }
  if (entry === "part-scratch") props.dyn.scratch.text = "Weight {{v:s1}}";
  if (entry === "part-timer") {
    if (path.endsWith("bar_that_empties")) props.digits_look = "bar_empties";
    else props.dyn = { timer_face: { before: "Weight {{v:s1}}" } };
  }
  if (entry === "part-loading-steps" && path.endsWith("show")) props.fill.show = "none";
  const custom = binding.kind === "widget" && !binding.owns.length ? independentPanel(id, binding) : undefined;
  const edit = binding.kind === "scalar" ? scalar(controls.find(c => c.id === id)!, binding, node) :
    custom ? custom(node) : formEdit(id, binding, node) ?? panel(entry)(id, binding, node);
  expect(get(node, edit.destination)).not.toEqual(edit.expected);
  return { id, owner, key, node, ...edit, interactive: true } satisfies Scenario & { expected: unknown };
}

async function privacy(db: Store, test: Scenario) {
  const { node, record, id } = test;
  const field = node.type === "NameFieldsGroup" ? "first" : node.type === "AddressAutocompleteQuestion" ? "conformance_city" : node.internal_field;
  async function report(part: Data) {
    const event: Data = { site_id: "", quote_id: "", funnel_id: "", funnel_variant_id: "", section_id: db.section.public_id,
      event_type: "answer_change", question_id: part.question_id, answer_value_normalized: "Sample", answer_value_raw: "Sample" };
    resetLeadgenEnrichCaches();
    await enrichTrackEvents(db.environment, [{ event: event as never, internal_field: field }],
      { hostname: "", cookieHeader: null, now: Date.now() });
    expect(event.question_key).toBe(field);
    return event;
  }
  if (["EmailInputQuestion", "NameFieldsGroup", "PhoneInputQuestion"].includes(node.type)) {
    const entry = id.split("/")[0]!;
    const document = miniDocument("<body>" + renderInspectorV2({ sectionPublicId: null, quoteId: 16, live: false }, { entries: [entry] }) + "</body>");
    const api = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__").runInNewContext({
      window: { addEventListener() {} }, document, URL, setTimeout, clearTimeout, MutationObserver: class { observe() {} disconnect() {} },
      fetch: async () => Response.json({ items: [], groups: [] }),
    });
    const draft = structuredClone(record);
    api.populate(entry, draft, { owner: "part" }, true);
    const row = document.querySelector('[data-insp-control="' + id + '"]')!;
    const toggle = row.querySelector("input")!;
    expect(toggle.checked && toggle.disabled).toBe(true);
    expect(row.textContent).toContain("Always hashed");
    expect(api.collect(draft).changed).toBe(false);
    expect(draft).toEqual(record);
    expect(await report(record)).toMatchObject({ answer_hashed: true, answer_value_raw: "", answer_value_normalized: expect.stringMatching(/^[a-f0-9]{64}$/) });
    return "Inspector mandatory hashing and enrichTrackEvents";
  }
  expect(await report(record)).toMatchObject({ answer_hashed: false, answer_value_normalized: "Sample" });
  await db.save("part", node, "props.pii");
  expect(await report(node)).toMatchObject({ answer_hashed: true, answer_value_raw: "", answer_value_normalized: expect.stringMatching(/^[a-f0-9]{64}$/) });
  return "enrichTrackEvents hashed and unmarked";
}

// #11: the split's Type (List › New split and Settings) is gone; its rules and fill settings moved under Who goes where.
it("keeps a distinct, bound control for each of the 347 catalogue cases", () => {
  const ids = [...cases.runtime, ...cases.storage, ...cases.widgets];
  expect([cases.runtime.length, cases.storage.length, cases.widgets.length]).toEqual([72, 63, 212]);
  expect(new Set(ids).size).toBe(347);
  const defined = new Set(controls.map(c => c.id));
  expect(ids.filter(id => !defined.has(id))).toEqual([]);
  for (const id of cases.widgets) expect(widgets.get(id)?.covers, id).toContain(id);
});

it("persists every conditional control and checks privacy and answer normalization", async () => {
  await checkRuntime(false);
}, 120_000);

it.skipIf(!hasBrowser)("exercises the conditional catalogue controls through the saved record", async () => {
  await checkRuntime(true);
}, 120_000);

async function checkRuntime(withBrowser: boolean) {
  const db = await openCatalogue();
  await markNewerEngine(db.db); // CR-S2-8: Calculations and the Event plan (Funnel connections) are newer-engine features
  const browser = withBrowser ? await openVisitorBrowser() : undefined;
  const errors: string[] = [], blocked: string[] = [];
  const network = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    blocked.push("unexpected request");
    throw Error("Network disabled");
  });
  const results: Data = {};
  try {
    for (const id of cases.runtime) {
      try {
        const test = editControl(id, db);
        const saved = await db.save(test.owner, structuredClone(test.record), test.destination);
        expect(get(saved, test.destination)).toEqual(test.expected);
        if (id === "part-timer/content/values-from-answers") {
          expect(saved.props.dyn.vars).toEqual({ spans: { s1: { var: "ready:today" } } });
        }
        set(test.record, test.destination, get(saved, test.destination));
        if (test.destination === "props.pii") results[id] = await privacy(db, test);
        else if (test.destination === "answer_type") {
          const answer = (node: Data) => normalizeAnswers({ components: [node] } as never, { field_conformance: "true" }).answers;
          expect(answer(test.node)).toEqual({ field_conformance: "true" });
          expect(answer(saved)).toEqual({ field_conformance: true });
          results[id] = "normalizeAnswers boolean";
        } else if (browser) results[id] = checkEffect(test, await browser.compare(test));
        else results[id] = "saved";
      } catch (e) { errors.push(id + " " + (e as Error).message); }
    }
  } finally { network.mockRestore(); await browser?.close(); db.close(); }
  if (browser && process.env.R7_EFFECTS) writeFileSync(process.env.R7_EFFECTS, JSON.stringify(results, null, 2));
  expect(blocked).toEqual([]);
  expect(errors).toEqual([]);
  expect(Object.keys(results)).toEqual(cases.runtime);
}

// Resolve each saved setting once, including the cold-cache checks.
// Card resolvers defer only the interactions with the rendered slots.
const storage: Record<string, Awaited<ReturnType<typeof resolveSaved>>> = {};
beforeAll(async () => {
  const db = await openCatalogue();
  await markNewerEngine(db.db); // CR-S2-8: Calculations, samples, timers and Funnel connections are newer-engine features
  const errors: string[] = [], blocked: string[] = [];
  const network = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    blocked.push("unexpected request");
    throw Error("Network disabled");
  });
  try {
    for (const target of db.targets) await db.request("PATCH", "/offers/" + target.id, { status: "active" });
    for (const id of cases.storage) {
      try {
        const test = editControl(id, db);
        if (test.destination === "tag") await db.request("PATCH",db.routes["lead-offer"]!, { activity: "local" });
        const saved = await db.save(test.owner, structuredClone(test.record), test.destination);
        expect(get(saved, test.destination)).toEqual(test.expected);
        storage[id] = await resolveSaved(test, saved, db);
      } catch (e) { errors.push(id + " " + (e as Error).message); }
    }
  } finally { network.mockRestore(); db.close(); }
  expect(blocked).toEqual([]);
  expect(errors).toEqual([]);
}, 120_000);

it("follows persisted catalogue settings into the consuming service", () => {
  expect(Object.keys(storage)).toEqual(cases.storage);
});

it.skipIf(!hasBrowser)("reveals saved progressive and backfill cards in Chromium", async () => {
  const results: Data = {};
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("Network disabled"));
  try {
    for (const [id, check] of Object.entries(storage)) {
      results[id] = typeof check === "string" ? check : await check();
    }
    expect(network).not.toHaveBeenCalled();
  } finally { network.mockRestore(); }
  if (process.env.R7_STORAGE) writeFileSync(process.env.R7_STORAGE, JSON.stringify(results, null, 2));
  expect(Object.keys(results)).toEqual(cases.storage);
}, 120_000);
