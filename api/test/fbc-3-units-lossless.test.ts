import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { groups } from "../src/admin/leadgen/dynamic/l2/units";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import admin from "../src/admin/router";
import { groups as visitorGroups } from "../src/public/leadgen/dynamic/l2/units";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Fields = Record<string, unknown>;
type UnitKey = "units" | "choice_units";
type Question = ReturnType<typeof question>;
function question(key: UnitKey, saved: Fields) {
  const number = key === "units";
  return {
    type: number ? "NumberInputQuestion" : "ButtonAnswerGroup", question_id: key + "_q",
    question_key: key, internal_field: key, answer_type: number ? "number" : "enum",
    ...(number ? {} : { choices: [{ label: "Short", value: "short", analytics_id: "short" }] }),
    props: { label: "Length", dyn: { [key]: saved } },
  };
}

function editor(key: string, node: Question) {
  const group = groups.find(def => def.key === key)!;
  const document = miniDocument(group.html());
  type Handlers = { populate(node: Question, root: MiniNode): void; collect(node: Question, root: MiniNode): void };
  let impl: Handlers;
  const register = (_key: string, handlers: Handlers) => { impl = handlers; };
  runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group: register } } });
  const root = document.root;
  const collect = () => impl.collect(node, root);
  root.addEventListener("input", collect);
  root.addEventListener("change", collect);
  impl!.populate(node, root);
  return { root, collect };
}

function input(root: MiniNode, name: string, value?: string) {
  const selector = '[data-l2="units-' + name + '"]' + (value === undefined ? "" : '[value="' + value + '"]');
  const result = root.querySelector(selector);
  expect(result, selector).toBeTruthy();
  return result!;
}

function choose(root: MiniNode, name: "pair" | "start", value: string) {
  // mini-dom delegates native radio exclusivity to the caller.
  root.querySelectorAll('[data-l2="units-' + name + '"]').forEach(radio => { radio.checked = radio.value === value; });
  input(root, name, value).fire("change");
}

function fill(control: MiniNode, value: string) {
  control.value = value;
  control.fire("input");
}

function savedUnits(key: UnitKey) {
  return {
    switch_look: "text_links", follow: "previous_length",
    custom: { b: "ft", note: ["  as saved  "], a: "yd", ...(key === "units" && { factor: 3 }) },
    start: "country", pair: "kg_lbs",
    // contract K5a-03, L3-INT6-1. Only Choice has a switch placement.
    ...(key === "choice_units" && { switch_place: "under_headline", labels: { retired: "Old answer", short: "Short in feet" } }),
  };
}

it.each(["units", "choice_units"] as const)("edits one field of %s without rewriting dormant, implicit or unknown fields", key => {
  const saved = savedUnits(key);
  const node = question(key, saved);
  const { root, collect } = editor(key, node);
  collect();
  expect(node.props.dyn[key]).toBe(saved);
  choose(root, "pair", "cm_ftin");
  const changed = { ...saved, pair: "cm_ftin" };
  expect(JSON.stringify(node.props.dyn[key])).toBe(JSON.stringify(changed));
  expect(visitorGroups.find(def => def.key === key)!.validate(node.props.dyn[key], node)).toEqual([]);
  fill(input(root, "follow"), "");
  const { follow: _follow, ...cleared } = changed;
  expect(JSON.stringify(node.props.dyn[key])).toBe(JSON.stringify(cleared));
  const accepted = node.props.dyn[key];
  collect();
  expect(node.props.dyn[key]).toBe(accepted);
  expect(saved.follow).toBe("previous_length");
});

it("patches just one custom conversion field and keeps the last valid edit", () => {
  const saved = { ...savedUnits("units"), pair: "custom", b_countries: ["CA", "GB", "US", "CA"] };
  const node = question("units", saved);
  const { root } = editor("units", node);
  fill(input(root, "factor"), "12");
  const changed = { ...saved, custom: { ...saved.custom, factor: 12 } };
  expect(JSON.stringify(node.props.dyn.units)).toBe(JSON.stringify(changed));
  fill(input(root, "a"), "");
  expect(input(root, "error").hidden).toBe(false);
  expect(JSON.stringify(node.props.dyn.units)).toBe(JSON.stringify(changed));
  fill(input(root, "a"), "yards");
  choose(root, "pair", "kg_lbs");
  expect(JSON.stringify(node.props.dyn.units)).toBe(JSON.stringify({
    ...changed, pair: "kg_lbs", custom: { ...changed.custom, a: "yards" },
  }));
  expect(saved.custom.a).toBe("yd");
});

it("applies a conversion edit to the current group when another control saved a sibling after populate", () => {
  const saved = { ...savedUnits("units"), pair: "custom" };
  const node = question("units", saved);
  const { root } = editor("units", node);
  const current = { ...saved, switch_look: "hidden", custom: { ...saved.custom, note: ["new metadata"] } };
  node.props.dyn.units = current;
  fill(input(root, "factor"), "8");
  expect(JSON.stringify(node.props.dyn.units)).toBe(JSON.stringify({ ...current, custom: { ...current.custom, factor: 8 } }));
  expect(current.custom.factor).toBe(3);
});

it("changes and clears individual second-unit labels while retaining retired answers and answer identities", () => {
  const saved = { ...savedUnits("choice_units"), labels: { retired: "  Keep this  ", short: "Short in feet", unused: "Long" } };
  const node = question("choice_units", saved);
  const choices = JSON.stringify(node.choices);
  const { root } = editor("choice_units", node);
  fill(input(root, "answer"), "Under 3 ft");
  expect(JSON.stringify(node.props.dyn.choice_units)).toBe(JSON.stringify({
    ...saved, labels: { ...saved.labels, short: "Under 3 ft" },
  }));
  fill(input(root, "answer"), "");
  expect(JSON.stringify(node.props.dyn.choice_units)).toBe(JSON.stringify({
    ...saved, labels: { retired: "  Keep this  ", unused: "Long" },
  }));
  expect(JSON.stringify(node.choices)).toBe(choices);
});

it("changes only the checked countries and restores the original implicit list on undo", () => {
  const saved = { ...savedUnits("units"), b_countries: ["CA", "US", "CA", "DE"] };
  const node = question("units", saved);
  const { root } = editor("units", node);
  const gb = input(root, "country", "GB");
  gb.checked = true;
  gb.fire("change");
  expect(node.props.dyn.units!.b_countries).toEqual([...saved.b_countries, "GB"]);
  const us = input(root, "country", "US");
  us.checked = false;
  us.fire("change");
  expect(node.props.dyn.units!.b_countries).toEqual(["CA", "CA", "DE", "GB"]);

  const implicit = savedUnits("units");
  const second = question("units", implicit);
  const country = input(editor("units", second).root, "country", "GB");
  country.checked = true;
  country.fire("change");
  expect(second.props.dyn.units!.b_countries).toEqual(["US", "LR", "MM", "GB"]);
  country.checked = false;
  country.fire("change");
  expect(JSON.stringify(second.props.dyn.units)).toBe(JSON.stringify(implicit));
});

it("retains unrecognised pair, start and Look choices until explicitly replaced", () => {
  const saved = { ...savedUnits("units"), pair: "legacy_pair", start: "legacy_start" };
  const node = question("units", saved);
  const look = { metadata: ["keep"], look: "stepper" };
  node.props.dyn.number_look = look;
  const units = editor("units", node);
  const style = editor("number_look", node);
  const select = style.root.querySelector("select")!;
  expect(input(units.root, "kept-pair").hidden).toBe(false);
  expect(input(units.root, "kept-start").hidden).toBe(false);
  expect(select.querySelector("option[data-kept]")!.textContent).toBe("Custom (kept)");
  units.collect();
  style.collect();
  expect(node.props.dyn.units).toBe(saved);
  expect(node.props.dyn.number_look).toBe(look);
  choose(units.root, "pair", "kg_lbs");
  expect(JSON.stringify(node.props.dyn.units)).toBe(JSON.stringify({ ...saved, pair: "kg_lbs" }));
  fill(select, "big");
  expect(node.props.dyn.number_look).toEqual({ metadata: ["keep"], look: "big" });
});

it("restores a Number's original switch look when the pair returns to None", () => {
  const saved = { switch_look: "text_links" }; // contract K5a-03, L3-INT6-1
  const node = question("units", saved);
  const { root } = editor("units", node);
  choose(root, "pair", "kg_lbs");
  expect(node.props.dyn.units).toEqual({ ...saved, pair: "kg_lbs", start: "a" });
  expect(visitorGroups.find(group => group.key === "units")!.validate(node.props.dyn.units, node)).toEqual([]);
  choose(root, "pair", "");
  expect(JSON.stringify(node.props.dyn.units)).toBe(JSON.stringify(saved));
});

it("restores the byte order of country and answer-label keys after clearing and reselecting them", () => {
  const saved = { b_countries: ["CA", "US"], ...savedUnits("choice_units"), labels: { short: "Short in feet", retired: "Old answer" } };
  const node = question("choice_units", saved);
  const { root } = editor("choice_units", node);
  choose(root, "start", "a");
  expect(node.props.dyn.choice_units).not.toHaveProperty("b_countries");
  choose(root, "start", "country");
  fill(input(root, "answer"), "");
  fill(input(root, "answer"), "Short in feet");
  expect(JSON.stringify(node.props.dyn.choice_units)).toBe(JSON.stringify(saved));
});

it("saves edits from all five real Number catalogue rows through the shared Units widget", () => {
  const prefix = "part-number/content/units/";
  const ids = ["units", "custom-pair-first-unit-saved-second-unit-1-first-second", "follow-the-unit-picked-on",
    "start-in", "countries-that-start-in-the-second-unit"].map(id => prefix + id);
  expect(spec.bindings[ids[0]!]).toMatchObject({ widget: "units", covers: ids, owns: ["props.dyn.units"] });
  expect(spec.pending.filter(id => ids.includes(id))).toEqual([]);
  const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: ["part-number"] }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: { select(node: Question): void; collect(node: Question): {record: Question; changed: boolean} } };
  runInNewContext(studioDynClient()!.script + inspectorClientScript(), { document, window });
  const saved = savedUnits("units");
  const node = question("units", saved);
  const client = window.__LG_INSPECTOR__;
  client.select(node);
  expect(client.collect(node)).toEqual({ record: node, changed: false });
  const [pair, custom, follow, start, countries] = ids.map(id => document.querySelector('[data-insp-control="' + id + '"]')!);
  choose(pair!, "pair", "custom");
  fill(input(custom!, "factor"), "10");
  fill(input(follow!, "follow"), "");
  choose(start!, "start", "b");
  expect(client.collect(node).record.props.dyn.units!.start).toBe("b");
  choose(start!, "start", "country");
  const ca = input(countries!, "country", "CA");
  ca.checked = true;
  ca.fire("change");
  const { follow: _follow, ...rest } = saved;
  const expected = { ...rest, pair: "custom", custom: { ...saved.custom, factor: 10 }, b_countries: ["US", "LR", "MM", "CA"] };
  const result = client.collect(node);
  expect(result.changed).toBe(true);
  expect(JSON.stringify(result.record.props.dyn.units)).toBe(JSON.stringify(expected));
  expect(visitorGroups.find(group => group.key === "units")!.validate(result.record.props.dyn.units, node)).toEqual([]);
});

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);

type StoredPart = { question_id: string; props?: { dyn?: Record<string, unknown> }; children?: StoredPart[] };
function withUnits(parts: StoredPart[]): string[] {
  return parts.flatMap(part => {
    const dyn = part.props?.dyn;
    return [...(dyn && ("units" in dyn || "choice_units" in dyn) ? [part.question_id] : []), ...withUnits(part.children ?? [])];
  });
}

async function flagOffSave(db: SqliteDb, publicId: string, selectedIds: string[]) {
  const path = "/admin/leadgen/sections/" + publicId + "/edit?inspector=1";
  const document = miniDocument(await page(db, path));
  expect(document.querySelector("[data-insp-root]")).toBeNull();
  // The Studio's variable pickers insert buttons after their fields.
  function insertAdjacentElement(this: MiniNode, position: string, sibling: MiniNode) {
    expect(position).toBe("afterend");
    const parent = this.parentNode!;
    sibling.parentNode?.removeChild(sibling);
    sibling.parentNode = parent;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
    return sibling;
  }
  for (const field of document.querySelectorAll("input,textarea")) {
    Object.assign(field, { insertAdjacentElement, getClientRects: () => field.closest("[hidden]") ? [] : [field.getBoundingClientRect()] });
  }
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement });
  const island = document.querySelectorAll("script").at(-1)!.textContent;
  const start = island.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')");
  const marker = "  var ROLE_VALUES =";
  expect(start).toBeGreaterThanOrEqual(0);
  expect(island.slice(start)).toContain(marker);
  const palette = island.match(/^  var CHOICE_EMOJI_PALETTE = .*;$/m);
  expect(palette).toBeTruthy();
  const errors = vi.fn();
  // Same served Studio save seam as fbc-10-05b. Select each Units question,
  // including descendants that Studio would not select on its first paint.
  const studio = runInNewContext(island.slice(start).replace(marker, `
    ${palette![0]}
    selectedQuestionId = findDefaultSelectionId();
    return { ready: function () { return !hasSectionGroups || dynSectionReady; }, save: function (qid) {
      selectedQuestionId = qid;
      populateDynGroups(selectedNode(), 'content');
      return collectSection();
    } };
  ` + marker), {
    document, window: { document, location: new URL(path, "https://studio.test") }, URL, URLSearchParams, Event,
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    fetch: (url: string, init?: RequestInit) => admin.request(url, init, env(db)), console: { error: errors },
  }) as { ready(): boolean; save(id: string): { content_json: string } };
  await vi.waitFor(() => expect(studio.ready()).toBe(true));
  const stored = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(publicId) as { content_json: string };
  const writes = db.prepare("SELECT total_changes() AS writes");
  for (const id of selectedIds) {
    const before = writes.get();
    const body = studio.save(id);
    expect(errors.mock.calls).toEqual([]);
    expect(body.content_json).toBe(JSON.stringify(JSON.parse(stored.content_json)));
    const result = await call(db, "PATCH", "/api/admin/leadgen/sections/" + publicId, body);
    expect(result.status, JSON.stringify(result.json.fields)).toBe(200);
    expect(writes.get()).toEqual(before);
  }
}

it("makes zero flag-off database writes for every saved Units question in the live copy and for both stored Units groups", async () => {
  const db = createDb() as SqliteDb & { exec(sql: string): void };
  try {
    if (existsSync(liveCopy)) {
      db.exec("PRAGMA foreign_keys = ON; BEGIN");
      db.exec(snapshotToSql(fileURLToPath(liveCopy)));
      db.exec("COMMIT");
      const rows = db.prepare("SELECT public_id, content_json FROM leadgen_sections").all() as { public_id: string; content_json: string }[];
      expect(rows.length).toBeGreaterThan(0);
      let matching = 0;
      for (const row of rows) {
        const ids = withUnits(JSON.parse(row.content_json).components);
        if (!ids.length) continue;
        matching++;
        await flagOffSave(db, row.public_id, ids);
      }
      console.info(`W0 live copy: ${matching} of ${rows.length} sections store Units.`);
    } else if (process.env.REQUIRE_LIVE_COPY === "1") {
      throw new Error("REQUIRE_LIVE_COPY=1 requires " + fileURLToPath(liveCopy));
    }
    // W0 can predate Units. Exercise the same save path with nonempty data
    // in memory regardless of which records appear in the captured copy.
    const parts = (["units", "choice_units"] as const).map(key => question(key, savedUnits(key)));
    const created = await call(db, "POST", "/api/admin/leadgen/sections", {
      section_name: "Stored Units", headline_text: "Length", activity: "quote_funnel", vertical: "finance",
      content_json: { components: parts },
    });
    expect(created.status, JSON.stringify(created.json.fields)).toBe(201);
    await flagOffSave(db, String(created.json.public_id), parts.map(part => part.question_id));
  } finally {
    db.close();
  }
});
