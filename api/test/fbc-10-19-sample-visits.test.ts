import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import admin from "./helpers/variables-tab-admin";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import * as l12 from "../src/public/leadgen/dynamic/l12";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const quoteId = 41;
const dyn = "/api/admin/leadgen/dyn/";
const flowUrl = dyn + "l12/flow?quote_id=" + quoteId;
const valuesUrl = dyn + "l1/variables?quote_id=" + quoteId;
const exampleUrl = dyn + "l1/variables/example?quote_id=" + quoteId;
const weight = { type: "NumberInputQuestion", question_id: "mass", question_key: "weight", internal_field: "mass_kg",
  props: { label: "Weight", dyn: { units: { pair: "kg_lbs", start: "a" } } } };
const ref = "answer:weight";
let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, l1, l12]);
  sqlite = createDb("0084");
  bindings = env(sqlite);
  sqlite.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Walking', 'quote_funnel', '[]')")
    .run(quoteId, mintPublicId("quote"));
});
afterEach(() => {
  sqlite.close();
  __resetDynamicRegistryForTests();
});

function addScreen(position: number, components: object[]) {
  const publicId = mintPublicId("section");
  const row = sqlite.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, 'quote_funnel', 'life', '', ?)`).run(publicId, "Screen " + position, JSON.stringify({ components }));
  sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, ?)")
    .run(quoteId, row.lastInsertRowid, position);
  return publicId;
}

function request(url: string, init?: RequestInit) {
  return admin.request(url, init, bindings);
}

async function put(url: string, settings: unknown) {
  const response = await request(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings) });
  expect(response.status, await response.text()).toBe(200);
}

function mountPicker(fetch = vi.fn(request)) {
  const document = miniDocument(`<html><head></head><body><select data-frame-pick-quote><option value="">No funnel</option>
    <option value="${quoteId}" selected>Walking</option></select><div data-insp-root><input id="copy">${renderVarPickerButton("copy")}</div></body></html>`);
  const field = document.getElementById("copy")!;
  Object.assign(field, { selectionStart: null, selectionEnd: null,
    insertAdjacentElement: (_where: string, node: MiniNode) => field.parentNode!.appendChild(node),
    dispatchEvent: (event: Event) => field.fire(event.type) });
  // Model native attribute notifications. The format editor writes the map on the text field.
  class MutationObserver {
    constructor(private notify: (changes: Array<{ target: MiniNode }>) => void) {}
    observe(root: MiniNode, options: { attributeFilter: string[]; subtree?: boolean }) {
      if (root !== field && !(options.subtree && root.all().includes(field))) return;
      const setAttribute = field.setAttribute.bind(field);
      field.setAttribute = (key, value) => {
        setAttribute(key, value);
        if (options.attributeFilter.includes(key)) queueMicrotask(() => this.notify([{ target: field }]));
      };
    }
  }
  runInNewContext(VAR_PICKER_SCRIPT, { document, window: { __LG_STUDIO_DYN__: {} }, fetch, MutationObserver, Event });
  const dialog = document.querySelector("dialog")!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
  const open = () => document.querySelector("[data-dyn-var-target]")!.click();
  return { field, document, dialog, open, fetch, output: () => document.querySelector("[data-dyn-var-preview] output"),
    setFormat: (format: string) => field.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: ref, format } })),
  };
}

async function pickWeight(fetch = vi.fn(request)) {
  const ui = mountPicker(fetch);
  ui.open();
  const choice = () => ui.dialog.querySelectorAll("[data-dyn-var-list] button").find(item => item.textContent.startsWith("Weight"));
  await vi.waitFor(() => expect(choice()).toBeDefined());
  choice()!.click();
  expect(ui.field.value).toBe("{{v:s1}}");
  return ui;
}

async function saveSample(unit = "kg") {
  addScreen(0, [weight]);
  await put(valuesUrl, { v: 1, calcs: [], timers: [], samples: { [ref]: 72, "ready:unitlabel_mass_kg": unit } });
}

it("shows the funnel's sample in each stored span format as the format editor changes it", async () => {
  await saveSample();
  const ui = await pickWeight();
  await vi.waitFor(() => expect(ui.output()?.textContent).toBe("72"));
  const preview = ui.document.querySelector("[data-dyn-var-preview]")!;
  expect(preview.textContent).toContain("Sample visitor: Sample answers from Values");
  expect(preview.querySelector("select")?.value).toBe("Sample answers from Values");
  const unit = { base: "kg", alt: "lbs", factor: 2.205, chosen: "base" } as const;
  for (const [format, shown] of [["whole", "72"], ["dec1", "72.0"], ["unit_visitor", "72 kg"]] as const) {
    ui.setFormat(format);
    const expected = formatValue(72, format, { locale: "en-US", unit });
    expect(expected).toBe(shown);
    await vi.waitFor(() => {
      expect(ui.fetch.mock.calls.at(-1)).toEqual([exampleUrl, expect.objectContaining({
        method: "POST", body: JSON.stringify({ ref, format }),
      })]);
      expect(ui.output()?.parentNode?.textContent).toBe("Shows: " + expected);
    });
  }
  await put(valuesUrl, { v: 1, calcs: [], timers: [], samples: { [ref]: 70, "ready:unitlabel_mass_kg": "kg" } });
  ui.open();
  await vi.waitFor(() => expect(ui.dialog.querySelector("[data-dyn-var-preview] output")?.textContent).toBe("70 kg"));
  await vi.waitFor(() => expect(ui.dialog.querySelector('[role="status"]')!.textContent).toBe(""));
});

it("shows the stored format when Studio populates an existing text field after the picker starts", async () => {
  await saveSample();
  const ui = mountPicker();
  ui.field.value = "{{v:s1}}";
  ui.setFormat("dec1");
  await vi.waitFor(() => expect(ui.output()?.textContent).toBe(formatValue(72, "dec1", { locale: "en-US" })));
  expect(ui.dialog.hasAttribute("open")).toBe(false);
  expect(ui.fetch.mock.calls.map(([url]) => url)).toEqual([exampleUrl]);
});

it("formats a choice label and a calculation using the saved unit of its source question", async () => {
  addScreen(0, [weight, { type: "ButtonAnswerGroup", question_key: "stage", internal_field: "stage_code",
    choices: [{ value: 1, label: "Starting out" }, { value: 2, label: "Experienced" }] }]);
  await put(valuesUrl, { v: 1, calcs: [{ id: "c1", label: "Target", tree: { num: 60 }, unit_from: ref }], timers: [],
    samples: { "answer:stage": 2, "ready:unitlabel_mass_kg": "lbs" } });
  async function example(ref: string, format: string) {
    const result = await request(exampleUrl, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref, format }) });
    expect(result.status).toBe(200);
    return result.json();
  }
  expect(await example("answer:stage", "text_caps")).toEqual({ value: 2, text: "EXPERIENCED" });
  expect(await example("calc:c1", "unit_visitor")).toEqual({ value: 60, text: formatValue(60, "unit_visitor",
    { locale: "en-US", unit: { base: "kg", alt: "lbs", factor: 2.205, chosen: "alt" } }) });
});

it("keeps an older reply from replacing the new format and clears the preview when the funnel is removed", async () => {
  await saveSample("lbs");
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const response = await request(url, init);
    if (url === exampleUrl && JSON.parse(String(init?.body)).format === "dec1") await pending;
    return response;
  });
  const ui = await pickWeight(fetch);
  ui.setFormat("dec1");
  await vi.waitFor(() => expect(fetch.mock.calls.at(-1)?.[1]?.body).toBe(JSON.stringify({ ref, format: "dec1" })));
  ui.setFormat("unit_visitor");
  await vi.waitFor(() => expect(ui.output()?.textContent).toBe(formatValue(72, "unit_visitor",
    { locale: "en-US", unit: { base: "kg", alt: "lbs", factor: 2.205, chosen: "alt" } })));
  release();
  await Promise.all(fetch.mock.results.map(call => call.value));
  await settle();
  expect(ui.output()?.textContent).toBe("159 lbs");
  const frame = ui.document.querySelector("[data-frame-pick-quote]")!;
  frame.value = "";
  frame.fire("change");
  await settle();
  expect(ui.document.querySelector("[data-sample-missing]")!.hidden).toBe(false);
  expect(ui.document.querySelector("[data-sample-missing]")!.textContent).toBe("No sample visitor for this section yet");
  expect(ui.output()?.textContent).toBe("");
  ui.open();
  expect(ui.dialog.querySelector("[data-sample-missing]")!.hidden).toBe(false);
  await Promise.all(fetch.mock.results.map(call => call.value));
  expect(fetch.mock.calls.filter(([url]) => url.includes("/example") && url !== exampleUrl)).toEqual([]);
});

async function openFlow() {
  const tab = dynQuoteTabs().find(tab => tab.key === "flow")!;
  const document = miniDocument(await tab.render({ quoteId, db: bindings.DB }));
  const writes: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    if (url === flowUrl && init?.method === "PUT") writes.push(String(init.body));
    return request(url, init);
  };
  runInNewContext(tab.script!, { document, fetch });
  await vi.waitFor(() => expect(document.querySelector("fieldset")!.hasAttribute("disabled")).toBe(false));
  const save = async () => {
    document.querySelector("[data-l12-save]")!.click();
    await vi.waitFor(() => expect(document.querySelector("[data-l12-status]")!.textContent).toBe("Saved"));
    return writes.at(-1);
  };
  return { document, save, writes };
}

it("renders the visit cards in catalogue order, with the answers table, screen links and separate test tools", async () => {
  addScreen(0, [weight]);
  const { document } = await openFlow();
  const cards = document.querySelectorAll("section.card");
  expect(cards.map(card => card.querySelector("h3")?.textContent)).toEqual([
    "Progress", "Links to a screen", "From the link", "Screens", "A/B version names in reports", "Test link",
  ]);
  expect(cards[0]!.querySelectorAll("label").map(label => label.textContent.trim())).toEqual(["Remember progress", "Keep progress for"]);
  cards[1]!.querySelector("[data-l12-add]")!.click();
  expect(cards[1]!.querySelector('[name="who"]')!.querySelectorAll("option").map(option => [option.value, option.textContent]))
    .toEqual([["returning", "Returning visitors"], ["anyone", "Anyone"]]);
  expect(cards[1]!.textContent).toContain("Link per active site");
  expect(cards[2]!.querySelector("caption")?.textContent).toBe("Answers from the link");
  expect(cards[2]!.querySelectorAll("th").slice(0, 2).map(th => th.textContent)).toEqual(["Link word", "Answer"]);
  cards[2]!.querySelector("[data-l12-prefill-add]")!.click();
  expect(cards[2]!.querySelector('tbody tr [name="prefill_question"]')).toBeTruthy();
  expect(cards[2]!.querySelectorAll("label").map(label => label.textContent.trim())).toEqual([
    "Keep ad details for 90 days", "Extra click ID names", "Apply codes from the link (promo, coupon, ref)",
  ]);
});

it("round-trips the GET bytes on Save and changes only the edited screen field on the next PUT", async () => {
  const first = addScreen(0, [weight]);
  const second = addScreen(1, []);
  const funnel = sqlite.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name) VALUES (?, ?, 'Walk')")
    .run(mintPublicId("funnel"), quoteId);
  const active = mintPublicId("funnel_variant"), archived = mintPublicId("funnel_variant");
  const variant = sqlite.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, status) VALUES (?, ?, ?, ?)");
  variant.run(active, funnel.lastInsertRowid, "A", "active");
  variant.run(archived, funnel.lastInsertRowid, "B", "archived");
  await markNewerEngine(sqlite, Number(funnel.lastInsertRowid)); // S2 verdict (guard round): this save writes an engine input (the quote area makes the page newer-engine), so the funnel runs the newer engine
  const settings = {
    screens: [
      { keep_on_top: "progress", background_role: "surface_wash", section: second, background: "role", header: "hide",
        show_when: { conditions: [{ values: ["no", "yes"], op: "in", when: "dyn:l12:opened_with_back", value: "kept" }], match: "all" } },
      { logo: "hide", background_media: "2026/12/cover.webp", background: "image", section: first },
    ],
    ab_names: [{ name: "Previous", variant: archived }, { name: "Control", variant: active }],
    prefill: [{ question: ref, param: "Weight" }], ads: { extra_click_ids: [] }, links: [], v: 1,
  };
  await put(flowUrl, settings);
  const read = await (await request(flowUrl)).json() as { settings: typeof settings; versions: Array<{ public_id: string }> };
  expect(read.versions.map(version => version.public_id)).toEqual([active]);
  const bytes = JSON.stringify(read.settings);
  expect(bytes).toBe(JSON.stringify(settings));
  // A no-op PUT leaves the original database row alone.
  sqlite.prepare("UPDATE leadgen_dyn_quote_settings SET updated_at = '2000-01-01' WHERE area = 'flow'").run();
  const stored = () => sqlite.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE area = 'flow'").get();
  const ui = await openFlow();
  // INT-M19 gate fix (9a3a7d73 INT-F10): Save stays off until the operator changes something; a click on it writes nothing.
  const button = ui.document.querySelector("[data-l12-save]")!;
  expect(button.disabled).toBe(true);
  button.click();
  await settle();
  expect(ui.writes).toEqual([]);
  expect(stored()).toEqual({ json: bytes, updated_at: "2000-01-01" });
  const name = ui.document.querySelector(`[data-l12-screen="${second}"] [name="report_name"]`)!;
  name.value = "Review";
  name.fire("input");
  const edited = JSON.stringify({ ...settings, screens: [{ ...settings.screens[0], report_name: "Review" }, settings.screens[1]] });
  expect(await ui.save()).toBe(edited);
  expect(stored()).toMatchObject({ json: edited });
  const yes = name.closest("[data-l12-screen]")!.querySelector('[data-l12-rule-choice="0"]')!;
  yes.checked = false;
  yes.fire("change");
  const withRuleEdit = JSON.parse(edited) as typeof settings;
  withRuleEdit.screens[0]!.show_when!.conditions[0]!.values = ["no"];
  expect(await ui.save()).toBe(JSON.stringify(withRuleEdit));
});

it("keeps every stored empty list after opening, editing and reverting a visit control", async () => {
  const settings = { prefill: [], ads: { extra_click_ids: [] }, screens: [], v: 1, ab_names: [], links: [] };
  await put(flowUrl, settings);
  const ui = await openFlow();
  const codes = ui.document.querySelector('[name="codes"]')!;
  // INT-M19 gate fix (9a3a7d73 INT-F10): Save turns on from the operator's change event.
  codes.checked = true;
  codes.fire("change");
  expect(await ui.save()).toBe(JSON.stringify({ ...settings, codes: true }));
  codes.checked = false;
  codes.fire("change");
  expect(await ui.save()).toBe(JSON.stringify(settings));
});
