import { Script } from "node:vm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { readValueRef } from "../src/public/leadgen/dynamic/highlight/model";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb } from "./helpers/x06-a2-sqlite";

const highlight = "part-highlight";
const amount = highlight + "/content/the-number";
const line = "part-line-chart";
const start = line + "/content/starts-at";
const end = line + "/content/ends-at";
const variablesUrl = "/api/admin/leadgen/dyn/l1/variables?quote_id=17";
const funding = "answer:q_q_mrugobc6_4oyj";

type Part = { type: string; question_id: string; props: Record<string, unknown> };
interface Client {
  populate(entry: string, record: Part): void;
  collect(record: Part): { record: Part; changed: boolean };
  changes(): { path: string }[];
}

// There is no BigNumber or Visual in the W0 live copy. Use the registered
// Highlight library tile, exactly as conformance.ts sampleForType("BigNumber") does.
function bigNumber(): Part {
  const tile = dynLibraryTiles().find(tile => tile.defaultType === "BigNumber")!;
  return { type: "BigNumber", question_id: "conformance", props: structuredClone(tile.defaultProps!) };
}

async function recordVariablesReply() {
  const db = createDb();
  try {
    // W0/live-copy/sections.json, section 11 (lgs_01KY214MVF634HYGG32H9YG7EZ),
    // content_json.components[3]. Keep the question's actual stored fields and ID.
    const question = {
      answer_type: "number", type: "NumberRangeQuestion", question_id: "q_mrugobc6_4oyj",
      internal_field: "field_mrugobc6_4oyj", props: { min: 5000, max: 1000000, currency: "$",
        minLabel: "$5,000", maxLabel: "$1,000,000", defaultValue: 500000, default: 500000 },
    };
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (17, ?, 'Funding', 'leadgen', '[]')")
      .run(mintPublicId("quote"));
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (11, 'lgs_01KY214MVF634HYGG32H9YG7EZ', 'Funding needed - Slider', 'leadgen', 'Business Loans',
              'Compare Business Loan Offers in Minutes', ?)`).run(JSON.stringify({ components: [question] }));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (17, 11, 0)").run();
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (17, 'variables', ?)").run(JSON.stringify({
      v: 1, calcs: [{ id: "c1", label: "Loan estimate", tree: { var: funding } }],
      timers: [{ id: "t1", label: "Time remaining", seconds: 60, start: "start" }], samples: {},
    }));
    const reply = await call(db, "GET", variablesUrl);
    expect(reply.status).toBe(200);
    expect(reply.json.answers).toContainEqual(expect.objectContaining({ id: funding }));
    return JSON.stringify(reply.json);
  } finally {
    db.close();
  }
}

let reply: string;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  reply = await recordVariablesReply();
});
afterAll(() => vi.unstubAllGlobals());
afterEach(() => vi.restoreAllMocks());

function binding(id: string, path: string): WidgetBinding {
  return { kind: "widget", widget: "value-ref", owns: [path], covers: [id], config: { path } };
}

function page(quoteId: number | null = 17, fetch = vi.fn(async (url: string) =>
  url === variablesUrl ? new Response(reply) : new Response(null, { status: 404 }))) {
  const entries = [highlight, line];
  const bindings = { [amount]: binding(amount, "props.number"), [start]: binding(start, "props.start"), [end]: binding(end, "props.end") };
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries, bindings, pending: [] }]);
  const document = miniDocument(renderInspectorV2({ live: true, quoteId, sectionPublicId: null }, { entries }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client };
  new Script(inspectorClientScript()).runInNewContext({ document, window, fetch });
  const client = window.__LG_INSPECTOR__;
  function slot(id = amount) {
    return document.querySelector(`[data-insp-control="${id}"] [data-insp-widget-slot="value-ref"]`)!;
  }
  function open(node: Part, entry = highlight) {
    const before = JSON.stringify(node);
    client.populate(entry, node);
    expectUntouched(client, node, before);
  }
  return { client, slot, open, fetch };
}

function expectUntouched(client: Client, node: Part, before: string) {
  const result = client.collect(node);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(before);
  expect(JSON.stringify(node)).toBe(before);
  expect(client.changes()).toEqual([]);
}

function edit(input: MiniNode, value: string, event: "change" | "input") {
  input.value = value;
  input.fire(event);
}

describe("number or funnel value in the shipped inspector", () => {
  it("populates the conformance BigNumber's stored number in a number-only input", () => {
    const ui = page(null);
    const node = bigNumber();
    ui.open(node);
    expect(ui.slot().querySelector('input[type="number"]')?.value).toBe("150");
    expect(ui.slot().querySelectorAll("input, textarea").map(el => el.getAttribute("type"))).toEqual(["number"]);
    expect(ui.slot().querySelector("select")!.hidden).toBe(true);
    ui.open({ ...node, question_id: "absent", props: {} });
    expect(ui.slot().querySelector("input")!.value).toBe("");
    expect(ui.fetch).not.toHaveBeenCalled();
  });

  it("stores 12, picks from the recorded quote reply, and clears only the owned path", async () => {
    const ui = page();
    const node = bigNumber();
    const before = JSON.stringify(node);
    ui.open(node);
    const number = ui.slot().querySelector('input[type="number"]')!;
    const picker = ui.slot().querySelector("select")!;
    expect(picker.getAttribute("aria-label")).toBe("Use a value");
    await vi.waitFor(() => expect(picker.querySelector(`option[value="${funding}"]`)).toBeTruthy());
    expect(ui.fetch.mock.calls.map(([url]) => url)).toEqual([variablesUrl]);
    expectUntouched(ui.client, node, before);
    expect(ui.slot().querySelectorAll("input, textarea").map(el => el.getAttribute("type"))).toEqual(["number"]);
    edit(number, "12", "input");
    expect(ui.client.collect(node)).toEqual({ record: { ...node, props: { number: { num: 12 } } }, changed: true });
    for (const ref of [funding, "ready:screen_number", "calc:c1", "timer:t1"]) {
      expect(picker.querySelector(`option[value="${ref}"]`)).toBeTruthy();
      edit(picker, ref, "change");
      expect(number.value).toBe("");
      const result = ui.client.collect(node);
      expect(result.record.props.number).toEqual({ var: ref });
      expect(readValueRef(result.record.props.number)).toEqual({ var: ref });
      expect(ui.client.changes().map(change => change.path)).toEqual(["props.number"]);
    }
    expect(picker.querySelector('option[value="calc:c1"]')!.textContent).toBe("Loan estimate");
    edit(picker, "", "change");
    expect(ui.client.collect(node)).toEqual({ record: { ...node, props: {} }, changed: true });
    edit(number, "150", "input");
    expectUntouched(ui.client, node, before);
    edit(number, "", "input");
    expect(ui.client.collect(node).record.props).toEqual({});
    expect(JSON.stringify(node)).toBe(before);
  });

  it("shows a formatted reference by name and preserves its format when the source changes", async () => {
    const ui = page();
    const node = bigNumber();
    node.props.number = { format: "whole", var: funding };
    const before = JSON.stringify(node);
    ui.open(node);
    const picker = ui.slot().querySelector("select")!;
    await vi.waitFor(() => expect(picker.value).toBe(funding));
    expectUntouched(ui.client, node, before);
    edit(picker, "calc:c1", "input");
    expect(readValueRef(ui.client.collect(node).record.props.number)).toEqual({ var: "calc:c1", format: "whole" });
    edit(picker, funding, "change");
    expectUntouched(ui.client, node, before);
  });

  it.each([42, { num: 12, extra: true }, { var: "calc:missing" }, { var: funding, format: "retired" }])(
    "keeps an unrepresentable stored value %j until it is replaced", async stored => {
      const ui = page();
      const node = bigNumber();
      node.props.number = stored;
      const before = JSON.stringify(node);
      ui.open(node);
      const slot = ui.slot();
      const picker = slot.querySelector("select")!;
      await vi.waitFor(() => expect(picker.querySelector(`option[value="${funding}"]`)).toBeTruthy());
      const kept = slot.querySelector("[data-insp-custom-kept]")!;
      expect(kept.textContent).toBe("Custom (kept)");
      expect(kept.disabled).toBe(true);
      expectUntouched(ui.client, node, before);
      edit(slot.querySelector("input")!, "0", "change");
      expect(slot.querySelector("[data-insp-custom-kept]")).toBeNull();
      expect(ui.client.collect(node)).toEqual({ record: { ...node, props: { number: { num: 0 } } }, changed: true });
    },
  );

  it("keeps a saved reference visible without a quote and accepts only a numeric replacement", () => {
    const ui = page(null);
    const node = bigNumber();
    node.props.number = { var: funding };
    const before = JSON.stringify(node);
    ui.open(node);
    const slot = ui.slot();
    const kept = slot.querySelector("[data-insp-custom-kept]")!;
    expect(kept.textContent).toBe("Custom (kept)");
    expect(kept.closest("[hidden]")).toBeNull();
    const number = slot.querySelector("input")!;
    edit(number, "calc:unlisted", "input");
    expectUntouched(ui.client, node, before);
    edit(number, "-0.5", "input");
    expect(readValueRef(ui.client.collect(node).record.props.number)).toEqual({ num: -0.5 });
    expect(ui.fetch).not.toHaveBeenCalled();
  });

  it("keeps the reference when the list fails and retries on the next populate", async () => {
    const fetch = vi.fn(async (_url: string) => new Response(reply))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const ui = page(17, fetch);
    const node = bigNumber();
    node.props.number = { var: funding };
    const before = JSON.stringify(node);
    ui.open(node);
    const picker = ui.slot().querySelector("select")!;
    await vi.waitFor(() => expect(ui.slot().querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)"));
    expect(picker.disabled).toBe(true);
    expectUntouched(ui.client, node, before);
    ui.open(node);
    await vi.waitFor(() => expect(picker.value).toBe(funding));
    expect(fetch).toHaveBeenCalledTimes(2);
    expectUntouched(ui.client, node, before);
  });

  it("keeps chart endpoints independent when a late list arrives after selection and input", async () => {
    let resolve!: (response: Response) => void;
    const fetch = vi.fn((_url: string) => new Promise<Response>(done => { resolve = done; }));
    const ui = page(17, fetch);
    const first = { type: "Visual", question_id: "first", props: { ...defaultVisualProps("line"), end: { var: funding } } };
    const second = { ...first, question_id: "second", props: { ...first.props, end: { var: "calc:c1" } } };
    ui.open(first, line);
    ui.open(second, line);
    const number = ui.slot(start).querySelector("input")!;
    edit(number, "12", "input");
    resolve(new Response(reply));
    await vi.waitFor(() => expect(ui.slot(end).querySelector("select")!.value).toBe("calc:c1"));
    expect(number.value).toBe("12");
    expect(ui.client.collect(second)).toEqual({ record: { ...second, props: { ...second.props, start: { num: 12 } } }, changed: true });
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.start"]);
    expect(first.props.end).toEqual({ var: funding });
  });
});
