// T354. The actual tab scripts, including the inspector's Variables adapter, without a browser.
import { runInNewContext } from "node:vm";
import { setImmediate as turn } from "node:timers/promises";
import { beforeAll, expect, it, vi } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import { VALUES_WIDGET_SCRIPT } from "../src/public/leadgen/dynamic/r6-p15/values-editor";
import { RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import { bindings } from "../src/admin/leadgen/inspector/spec/funnel-screens/fn-popups";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(ensureDynamicRegistered);
const get = (el: MiniNode, selector: string) => el.querySelector(selector)!;
function set(el: MiniNode, value: string) { el.value = value; el.fire("input"); el.fire("change"); }
const reply = (data: unknown, version = "v1", status = 200) =>
  Response.json(data, { status, headers: version ? { ETag: version, "X-L1-Revision": version } : {} });
const send = async () => reply({}, "v2");
async function popups(count = 3, put: (init: RequestInit) => Promise<Response> = send) {
  const document = miniDocument(`<div data-l7-quote="quote"><fieldset data-l7-fields>
    <div data-l7-empty></div><table data-l7-table><caption data-l7-caption></caption><thead><tr>
    <th data-l7-heading>Open</th><th data-l7-heading>When</th><th data-l7-heading>Where</th></tr></thead>
    <tbody data-l7-rows></tbody><tbody data-l7-parts hidden></tbody></table>
    <div id="lg-l7-cond" hidden><input id="lg-l7-cond-input"><script data-l7-cond-fields>[]</script>
    <div data-l7-cond-mount><div class="lg-rb-cards"></div></div><button data-l7-cond-done></button><button data-l7-cond-cancel></button></div>
    <button data-l7-add></button><button data-l7-save></button></fieldset><div data-l7-status></div></div>`);
  const settings = {
    rules: ["replace", "open_top"].map((if_another_open, i) => ({ id: "rule" + i, popup: "offer1", where: [],
      once: true, trigger: { kind: "time_on_screen", seconds: 10 }, if_another_open })),
    screens: Array.from({ length: count }, (_, i) => ({ section_public_id: "screen" + i, name: "Page " + i })),
    popups: [{ section_public_id: "offer1", name: "Special offer" }], questions: []
  };
  const writes: RequestInit[] = [];
  const fetch = async (_url: string, init?: RequestInit) => {
    if (init?.method !== "PUT") return reply(settings);
    writes.push(init);
    return put(init);
  };
  runInNewContext(popupsQuoteTab.script!, { document, window: {}, fetch });
  await turn();
  const root = document.root;
  return { root, writes, row: get(root, "[data-l7-rule]"), save: get(root, "[data-l7-save]"), status: get(root, "[data-l7-status]") };
}

it("T354.1.1–2 the rule owns its overlap, summary and condition slots", async () => {
  const { row, root } = await popups();
  const summary = get(row, "[data-l7-summary]");
  expect(summary?.textContent).toMatch(/Special offer.*10.*Every screen.*Once per visitor/);
  expect(summary.getAttribute("aria-expanded")).toBe("false");
  summary.click();
  expect(summary.getAttribute("aria-expanded")).toBe("true");
  expect(get(root, "[data-l7-add]").textContent).toBe("+ Add pop-up rule");
  expect(Object.values(bindings).some(b => b.kind === "widget" && b.covers.includes("fn-popups/where-and-how-often/if-another-pop-up-is-open"))).toBe(true);
  get(row, "[data-l7-remove]").click();
  expect(root.querySelectorAll("[data-l7-rule]").map(r => r.getAttribute("data-l7-rule"))).toEqual(["rule1"]);
});
it.each([3, 43])("T354.1.3 the picker and summary name two of %i screens, then every screen", async count => {
  const { row } = await popups(count);
  const title = get(row, "details summary");
  expect(title?.textContent).toBe("Every screen");
  const screens = row.querySelectorAll('[name="where"]');
  expect(screens).toHaveLength(count);
  for (const checked of [true, false]) {
    for (const field of [screens[0]!, screens[count - 1]!]) { field.checked = checked; field.fire("change"); }
    for (const text of [title.textContent, get(row, "[data-l7-summary]").textContent]) {
      expect(text).toContain(checked ? "Page 0" : "Every screen");
      if (checked) expect(text).toContain("Page " + (count - 1));
    }
  }
});
it("T354.1.4 / 4.1 a single versioned write keeps other rules and their legacy overlap", async () => {
  const { row, save, status, writes } = await popups();
  const overlap = get(row, '[name="if_another_open"]');
  expect(overlap?.textContent).toContain("Custom (kept)");
  set(overlap, "wait_then_open");
  set(get(row, '[name="shape"]'), "sheet");
  set(get(row, '[name="seconds"]'), "22");
  set(get(row, '[name="once"]'), "always");
  save.click(); save.click(); await turn();
  expect(writes).toHaveLength(1);
  expect(new Headers(writes[0]!.headers).get("If-Match")).toBe("v1");
  expect(JSON.parse(String(writes[0]!.body)).rules).toMatchObject([
    { if_another_open: "wait_then_open", shape: "sheet", trigger: { seconds: 22 }, once: false }, { if_another_open: "open_top" }
  ]);
  expect(status.textContent).toBe("Saved.");
});
it.each(["late", "lost", "missing version", "refused", "conflict"])("T354.4.2–3 rule save %s", async fault => {
  const { root, row, save, status } = await popups(3, async () => {
    if (fault === "lost") throw Error();
    return reply({}, fault === "missing version" ? "" : "v2", fault === "refused" ? 422 : fault === "conflict" ? 412 : 200);
  });
  const seconds = get(row, '[name="seconds"]');
  set(seconds, "15"); save.click();
  if (fault === "late") {
    expect(get(root, "[data-l7-fields]").disabled).toBe(false);
    set(seconds, "25");
  }
  await turn();
  expect(status.textContent).toBe(fault === "late" ? "Unsaved changes" :
    ["lost", "missing version"].includes(fault) ? "Save not confirmed. Try again." : "Not saved. Try again.");
  expect(seconds.value).toBe(fault === "late" ? "25" : "15");
  expect(save.disabled).toBe(false);
});

async function values(put: (init: RequestInit) => Promise<Response> = send) {
  const tab = dynQuoteTabs().find(t => t.key === "variables")!;
  const document = miniDocument('<button data-tab="dyn-variables" class="active"></button><div>' +
    await tab.render({ quoteId: 17 } as never) + '</div><section data-insp-entry="fn-values">' +
    ["Calculation", "Timer", "Samples", "Save"].map((t, i) => '<button data-insp-tab-btn="' + t + '" aria-selected="' + !i + '"></button>').join("") +
    '<div id="slot"></div><div id="timer"></div><div id="samples"></div><div id="save"></div></section>');
  // lgRulesBuilder dispatches its changed rows through the hidden output (dyn-l7-condition).
  Object.assign(document, { createEvent: () => ({
    type: "", initEvent(type: string) { this.type = type; }, initCustomEvent(type: string) { this.type = type; }
  }) });
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    return Object.assign(el, { dispatchEvent: (event: Event) => el.fire(event.type) });
  };
  const writes: RequestInit[] = [];
  const data = { answers: [{ id: "answer:nick", label: "Nickname", defaultSample: "Lee" }],
    ready: [{ id: "ready:back_from_payment", group: "Payments", label: "Came back from payment" }],
    screens: [{ public_id: "screen1", name: "First" }], rule_fields: [{ internal_field: "nickname", label: "Nickname" }],
    settings: { v: 1, samples: {}, calcs: [
      { id: "c1", label: "One", tree: { num: 1 } }, { id: "c2", label: "Two", tree: { num: 2 } }],
      timers: [{ id: "t1", label: "Wait", start: "screen1", seconds: 90 }] } };
  const fetch = async (_url: string, init: RequestInit) => {
    if (init.method !== "PUT") return reply(init.method === "POST" ? { example: "1" } : data);
    writes.push(init); return put(init);
  };
  let widget: any;
  const window = { __LG_INSPECTOR__: { widget: (_: string, w: any) => { widget = w; }, records() {} } };
  runInNewContext(RULES_BUILDER_SCRIPT + tab.script + ";(function(){" + VALUES_WIDGET_SCRIPT + "})();",
    { window, document, fetch, Event, clearTimeout, setTimeout });
  await turn();
  const root = get(document.root, "[data-l1-vars]");
  widget.mount(get(document.root, "#slot"), { covered: {
    "fn-values/timer/at-zero-also": get(document.root, "#timer"),
    "fn-values/samples/sample-answers": get(document.root, "#samples"),
    "fn-values/save/btns-1": get(document.root, "#save")
  } });
  const pick = (t: string) => get(document.root, '[data-insp-tab-btn="' + t + '"]').click();
  return { root, pick, writes, save: get(root, "[data-l1-save]"), status: get(root, "[data-l1-status]") };
}

it.each(["Calculation", "Timer", "Samples", "Save"])("T354.2.1 only %s is onstage, including first entry", async name => {
  const { root, pick } = await values();
  if (name !== "Calculation") pick(name);
  const lists = ["calcs", "timers", "answers", "ready"].filter(k => !get(root, "[data-l1-" + k + "]").closest("[data-p15-offstage]"));
  expect(lists).toEqual(({ Calculation: ["calcs"], Timer: ["timers"], Samples: ["answers", "ready"], Save: [] })[name]);
});
it("T354.2.3–4 folded short names and the sample payload", async () => {
  const { root, save, pick, writes } = await values();
  pick("Samples");
  const payment = get(root, '[data-l1-row="ready:back_from_payment"]');
  expect(payment.textContent).toContain("Left payment");
  expect(payment.closest("details")?.hasAttribute("open")).toBe(false);
  set(get(root, "[data-l1-answers] input"), "Sam");
  save.click(); await turn();
  expect(JSON.parse(String(writes[0]!.body)).samples).toEqual({ "answer:nick": "Sam" });
});
it.each(["calc", "timer"])("T354.2.2 / 3.1–3 %s edits at the row, Cancel drops, Done stages", async kind => {
  const { root, save, pick, writes } = await values();
  if (kind === "timer") pick("Timer");
  const row = () => get(root, '[data-l1-row="' + kind + ':' + kind[0] + '1"]');
  const form = get(root, "[data-l1-" + kind + "-editor]");
  expect(get(root, "[data-l1-new-" + kind + "]").textContent).toBe("+ Add " + (kind === "calc" ? "calculation" : "timer"));
  expect(row().querySelectorAll("button").map(b => b.textContent)).toEqual(["Edit", "Duplicate", "Delete"]);
  for (const action of ["Cancel", "Done"]) {
    get(row(), "button").click();
    expect(form.closest("[data-l1-row]")).toBe(row());
    if (kind === "calc") {
      expect(get(form, '[data-l1-kind="answer_words"]').textContent).toBe("Words per answer");
      expect(get(form, "[data-l1-operand]").textContent).toContain("Value");
    }
    set(get(form, "input"), "Changed");
    form.querySelectorAll("button").find(b => b.textContent === action)!.click();
    expect(form.hidden).toBe(true);
    expect(row().textContent.includes("Changed")).toBe(action === "Done");
  }
  expect(writes).toHaveLength(0);
  save.click(); await turn();
  expect(JSON.parse(String(writes[0]!.body))[kind + "s"][0].label).toBe("Changed");
});
it.each(["lost", "missing version", "conflict"])("T354.4.2–3 values %s keeps the sample", async fault => {
  const { root, pick, save, status } = await values(async () => {
    if (fault === "lost") throw Error();
    return reply({}, "", fault === "conflict" ? 409 : 200);
  });
  pick("Samples");
  const sample = get(root, "[data-l1-answers] input");
  set(sample, "Sam"); save.click(); await turn();
  expect(status.textContent).toBe(fault === "conflict" ? "Not saved. Try again." : "Save not confirmed. Try again.");
  expect(sample.value).toBe("Sam");
});

it("T354.3.2 the If builder keeps a single sentence and a named Remove after Add", async () => {
  const { root } = await values();
  get(root, "[data-l1-new-calc]").click();
  get(root, '[data-l1-kind="ifelse"]').click();
  const cond = get(root, "[data-l1-if-cond]");
  cond.querySelectorAll("button").find(b => b.textContent === "+ Add condition")!.click();
  expect(cond.querySelectorAll(".lg-rb-sentence")).toHaveLength(1);
  expect(get(cond, ".lg-rb-row .btn-danger").textContent).toBe("Remove");
  get(cond, ".lg-rb-row .btn-danger").click();
  expect(cond.querySelectorAll(".lg-rb-row")).toHaveLength(0);
});

it("T354.3.4 Save values includes an open timer and its destination from the narrow list", async () => {
  const { root, pick, save, writes } = await values();
  pick("Timer");
  get(root, "[data-l1-timers] button").click();
  set(get(root, '[aria-label="At zero, also"]'), "go_screen");
  set(get(root, '[aria-label="Destination screen"]'), "screen1");
  save.click(); save.click(); await turn();
  expect(writes).toHaveLength(1);
  expect(JSON.parse(String(writes[0]!.body)).timers).toEqual([
    { id: "t1", label: "Wait", start: "screen1", seconds: 90, at_zero: "go_screen", at_zero_screen: "screen1" }
  ]);
});

it("T354.4.2 Save values keeps typing after the press in the next draft", async () => {
  const { root, pick, save, status, writes } = await values();
  pick("Samples");
  const sample = get(root, "[data-l1-answers] input");
  set(sample, "Sam"); save.click(); set(sample, "Lou"); await turn();
  expect(JSON.parse(String(writes[0]!.body)).samples).toEqual({ "answer:nick": "Sam" });
  expect(sample.value).toBe("Lou");
  expect(status.textContent).toBe("Unsaved changes");
  expect((save as MiniNode & { unsaved(): boolean }).unsaved()).toBe(true);
});
