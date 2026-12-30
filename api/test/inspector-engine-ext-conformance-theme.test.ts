import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, afterEach, assert, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems, type ConformanceInput } from "../src/admin/leadgen/inspector/conformance";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import * as themes from "../src/admin/leadgen/themes-handlers";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { vi.unstubAllGlobals(); });

const colours = CATALOGUE.find(entry => entry.id === "theme-colours")!;
const page = "theme-colours/main/page";
const muted = "theme-colours/main/muted-text";
const buttons = "theme-colours/main/brand-and-buttons-2";

function scalar(path: string): ScalarBinding {
  return { kind: "scalar", owner: "theme", path, key: "existing:" + path };
}

function probe(id: string, binding: ScalarBinding): ConformanceInput {
  return {
    catalogue: [{ ...colours, controls: [colours.controls.find(control => control.id === id)!] }],
    specs: [{ lane: "8b", entries: [colours.id], bindings: { [id]: binding }, pending: [] }],
    liveSections: [], keys: ALL_KEYS, widgets: inspectorWidgets(),
  };
}

function expectUntouched(record: unknown, bindings: Readonly<Record<string, Binding>>) {
  const before = JSON.stringify(record);
  const read = vi.fn();
  const result = collect(load(record, { live: true }), bindings, read, read);
  expect(read).not.toHaveBeenCalled();
  expect(result).toEqual({ record, changed: false, paths: [] });
  expect(JSON.stringify(result.record)).toBe(before);
}

describe.skipIf(!hasSqlite)("saved theme conformance", () => {
  it("accepts the stored Page role on a theme the create handler saves to KV", async () => {
    const validate = vi.spyOn(themes, "validateThemeBody");
    const input = probe(page, scalar("roles.page_bg"));
    expect(checkConformance(input)).toEqual([]);
    expect(validate).toHaveBeenCalledTimes(1);
    const [sample] = validate.mock.calls[0]!;

    const db = createDb();
    try {
      const { kv } = makeKvStub();
      const environment = { ...env(db), CACHE: kv };
      const route = "/api/admin/leadgen/themes";
      const request = (method: string, path: string, body: unknown) => admin.request(path, {
        method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      }, environment);
      const created = await request("POST", route, sample);
      expect(created.status).toBe(201);
      const { item } = await created.json() as { item: ThemeRecord };
      const stored = await themes.getThemeRecord(kv, item.id);
      assert.isNotNull(stored);
      expectUntouched(stored, input.specs[0]!.bindings);

      vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue(input.specs);
      const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [colours.id] }));
      const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
        populate(entry: string, record: ThemeRecord, target: { owner: "theme" }): void;
        collect(record: ThemeRecord): { record: ThemeRecord; changed: boolean };
        collectOwners(): unknown[];
      } };
      new Script(inspectorClientScript()).runInNewContext({ window, document });
      const client = window.__LG_INSPECTOR__;
      client.populate(colours.id, stored, { owner: "theme" });
      const result = client.collect(stored);
      expect(result.changed).toBe(false);
      expect(JSON.stringify(result.record)).toBe(JSON.stringify(stored));
      expect(client.collectOwners()).toEqual([]);
      const { id, ...body } = result.record;
      expect(JSON.stringify(body)).toBe(JSON.stringify(sample));
      const put = vi.spyOn(kv, "put");
      expect((await request("PATCH", route + "/" + id, body)).status).toBe(200);
      expect(put).not.toHaveBeenCalled();

      // A saved button palette can have several invalid fields. Check 4 reports the first one.
      const invalid = { button_primary_bg: "invalid colour", button_primary_text: "invalid text colour" };
      const rejected = await request("PATCH", route + "/" + id, { extra_roles: invalid });
      expect(rejected.status).toBe(400);
      const { fields } = await rejected.json() as { fields: Record<string, string> };
      const first = "extra_roles.button_primary_bg";
      expect(Object.keys(fields)).toEqual([first, "extra_roles.button_primary_text"]);
      const invalidOption = probe(buttons, {
        ...scalar("extra_roles"), absentOption: "One colour (button follows brand)",
        valueMap: [{ option: "Separate button colour", stored: invalid }],
      });
      expect(checkConformance(invalidOption)).toEqual([{
        check: 4, lane: "8b", entry: colours.id, control: buttons,
        message: `Validator refused extra_roles (${first}: ${fields[first]}).`,
      }]);
      expect(put).not.toHaveBeenCalled();
      expect(await themes.getThemeRecord(kv, id)).toStrictEqual(stored);
      expect(checkConformance(input)).toEqual([]);
    } finally {
      db.close();
    }
  });
});

it("probes an optional colour with its catalogue swatch and preserves the loaded extra_roles parent", () => {
  const validate = vi.spyOn(themes, "validateThemeBody");
  const binding = { ...scalar("extra_roles.text_muted"), absentOption: "" };
  const input = probe(muted, binding);
  const swatch = input.catalogue[0]!.controls[0]!.swatch!;
  expect(checkConformance(input)).toEqual([]);
  expect(validate).toHaveBeenCalledWith(expect.objectContaining({ extra_roles: { text_muted: swatch } }));
  const [sample] = validate.mock.calls[0]!;
  assert(sample !== null && typeof sample === "object");
  const bindings = input.specs[0]!.bindings;
  expectUntouched(sample, bindings);
  const state = load(sample, { live: true });
  touch(state, muted);
  const cleared = collect(state, bindings, () => "", vi.fn());
  expect(cleared).toEqual({
    record: { ...sample, extra_roles: {} }, changed: true, paths: [binding.path],
  });
});

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const sectionCopy = new URL("sections.json", copy);
const funnelCopy = new URL("funnels.json", copy);
const skipCopy = (!existsSync(sectionCopy) || !existsSync(funnelCopy)) && process.env.REQUIRE_LIVE_COPY !== "1";

it.skipIf(skipCopy)("keeps the shipped specs green on the copied sections and funnels", () => {
  const sections: { id: number; content_json: string }[] = JSON.parse(readFileSync(sectionCopy, "utf8"));
  const funnels: unknown[] = JSON.parse(readFileSync(funnelCopy, "utf8"));
  const problems = checkConformance({
    catalogue: CATALOGUE, specs: specs.SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(),
    liveSections: sections, liveFunnels: funnels,
    // contract ENGINE §8 rule 4, L10-25 (ab594a71). The Flow validator needs v: 1 and the audience picker needs a saved link.
    liveQuoteAreas: [{ area: "flow", json: { v: 1, links: [{ id: "intro", section: "welcome", who: "returning" }] } }],
  });
  expect(problems, formatProblems(problems)).toEqual([]);
  const row = sections.find(section => section.id === 11)!;
  const node = JSON.parse(row.content_json).components[2];
  expect(node.type).toBe("TextBlock");
  expectUntouched(node, specs.SPEC_FILES.find(spec => spec.entries.includes("part-text"))!.bindings);
});
