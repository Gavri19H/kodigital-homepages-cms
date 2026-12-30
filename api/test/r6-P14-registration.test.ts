import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-offers";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynAdminRoutes, dynSectionFields, packsFor } from "../src/public/leadgen/dynamic/registry";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { validateSection } from "../src/leadgen/sections";
import { Hono } from "hono";
import type { Env } from "../src/env";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";
import { dynQuoteAreas } from "../src/public/leadgen/dynamic/registry";
import { applyQuotePartLooks } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { createComponentPresetHandler, listComponentPresetsHandler } from "../src/admin/leadgen/sections-handlers";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
const entry = "part-create-account";
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
// Section 100, Walk 40 create_account. The embedded export also runs on CI without the evidence checkout.
const fallback = {
  "id": 100,
  "public_id": "lgs_01M99FCSMBYCFZ6J00FWK91R1Z",
  "section_name": "Walk 40 create_account",
  "headline_text": "Finish registration to save your progress and access the plan",
  "subheadline_text": null,
  "activity": "Walk challenge",
  "vertical": "Walking",
  "continue_mode": "button",
  "content_json": "{\"components\":[{\"type\":\"QuestionHeadline\",\"question_id\":\"q_bound_headline\",\"bind\":\"section_headline\"},{\"type\":\"Subheadline\",\"question_id\":\"q_bound_subheadline\",\"bind\":\"section_subheadline\"},{\"type\":\"TextBlock\",\"question_id\":\"q_mxdxr8q9_2890\",\"props\":{\"role\":\"heading\",\"text\":\"Move Together\"},\"layout\":{\"align\":\"center\"}},{\"type\":\"TextBlock\",\"question_id\":\"q_mxdy1xda_kedy\",\"props\":{\"role\":\"helper\",\"text\":\"① Create account   ② Add offer   ③ Get the app\"},\"layout\":{\"align\":\"center\"}},{\"internal_field\":\"fullName\",\"required\":false,\"answer_type\":\"string\",\"type\":\"FreeTextQuestion\",\"question_id\":\"q_mxdxrhdt_4e47\",\"props\":{\"label\":\"Full name\",\"placeholder\":\"Full name\",\"maxLen\":200}},{\"internal_field\":\"email\",\"required\":false,\"answer_type\":\"string\",\"type\":\"EmailInputQuestion\",\"question_id\":\"q_mxdxriy2_cvu6\",\"props\":{\"label\":\"Email\",\"placeholder\":\"Email\",\"format\":\"email\"}},{\"internal_field\":\"password\",\"required\":false,\"answer_type\":\"string\",\"type\":\"FreeTextQuestion\",\"question_id\":\"q_mxdxrkhw_dir7\",\"props\":{\"label\":\"Password\",\"placeholder\":\"Password\",\"dyn\":{\"hidden_typing\":{\"min_length\":8,\"short_text\":\"At least 8 characters required.\",\"mismatch_text\":\"Passwords don't match\"},\"secret\":true}}},{\"internal_field\":\"confirmPassword\",\"required\":false,\"answer_type\":\"string\",\"type\":\"FreeTextQuestion\",\"question_id\":\"q_mxdxrmhm_3eiw\",\"props\":{\"label\":\"Confirm Password\",\"placeholder\":\"Confirm Password\",\"dyn\":{\"hidden_typing\":{\"min_length\":8,\"short_text\":\"At least 8 characters required.\",\"mismatch_text\":\"Passwords don't match\",\"must_match\":\"q_q_mxdxrkhw_dir7\"},\"secret\":true}}},{\"internal_field\":\"termsAccepted\",\"answer_type\":\"boolean\",\"type\":\"TwoButtonYesNo\",\"question_id\":\"q_mxdxro6j_3l0k\",\"props\":{\"label\":\"Terms agreement\",\"yesLabel\":\"I understand and agree to the Terms & conditions and Privacy Policy\",\"defaultValue\":true,\"dyn\":{\"tick_box\":{\"must_tick\":true}}}},{\"type\":\"ContinueButton\",\"question_id\":\"q_mxdxrq01_h5na\",\"props\":{\"label\":\"CREATE MY ACCOUNT\"}}]}"
};
const row: typeof fallback = existsSync(snapshot)
  ? JSON.parse(readFileSync(snapshot, "utf8")).find((section: { id: number }) => section.id === 100)
  : fallback;
const content = () => JSON.parse(row.content_json);
const html = (quoteId: number | null) => renderInspectorV2({ live: false, quoteId, sectionPublicId: row.public_id }, { entries: [entry] });
const routes = [
  { quote_id: 16, funnel_public_id: "lgf_01M99DB8M0ZESNZDQ0RWRCEPP4", funnel_name: "Walk challenge (CMS build) — Funnel A" },
  { quote_id: 17, funnel_public_id: "lgf_01M9AX1KXYK1F486JY30EEF17K", funnel_name: "Walk-fit style (CMS build) — Funnel A" },
];
const following = [
  { section_public_id: row.public_id, section_name: row.section_name },
  { section_public_id: "lgs_01M99FH6F3GTB9N63FR1SG0CF9", section_name: "Walk 41 coaching_upsell" },
  { section_public_id: "lgs_01M99FHHXHBKJFNKF59C43PVYS", section_name: "Walk 42 exclusive_offer" },
];
let script: string;
beforeAll(() => { ensureDynamicRegistered(); script = inspectorClientScript(); });

function panel(quoteId: number | null = null, settings?: Record<string, unknown>) {
  const model = { public_id: row.public_id, content: content(), dyn: settings ? { create_account: settings } : {} };
  const document = miniDocument('<html><body><section class="studio-outline"><header></header></section>'
    + html(quoteId) + '</body></html>');
  const rendered = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  Object.assign(rendered, { insertBefore(child: MiniNode, before: MiniNode | null) {
    rendered.appendChild(child);
    if (before) {
      rendered.childNodes.pop();
      rendered.childNodes.splice(rendered.childNodes.indexOf(before), 0, child);
    }
    return child;
  } });
  const location = new URL("http://127.0.0.1:9114/admin/leadgen/sections/" + row.public_id + "/edit?inspector=2");
  const window = { addEventListener() {}, location, confirm: () => true, __LG_INSPECTOR__: undefined as any };
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith("/check-form")) return Response.json({ valid: true });
    // FULL-FD (C-18): saved looks are the M01 component-presets list; the funnel look is M02's part_looks.
    if (path.endsWith("/component-presets")) return init?.method === "POST" ? Response.json({ item: {}, items: [] }, { status: 201 })
      : Response.json({ items: [
        { name: "Wide grid", component_type: "GridContainer", overrides: { gridGap: "lg" }, props_subset: {} },
        { name: "Clean outline", component_type: entry, overrides: {}, props_subset: {},
          look: { field_look: "outline", labels: "above", loop: "pulse" } },
      ] });
    if (path.includes("/dyn/r6-m02/part-looks?")) {
      const funnel = (quote: number) => ({ quote_id: quote, name: routes.find(r => r.quote_id === quote)!.funnel_name,
        looks: quote === 17 ? { [entry]: { "dyn.create_account.labels": "inside" } } : {} });
      if (init?.method === "PUT") return Response.json({ funnels: [funnel(Number(new URL(path, location).searchParams.get("quote")))] });
      const quote = new URL(path, location).searchParams.get("quote");
      return Response.json({ funnels: quote ? [funnel(Number(quote))] : routes.map(r => funnel(r.quote_id)) });
    }
    if (init?.method === "PATCH") return Response.json({ saved: true });
    if (path.endsWith("/usage")) return Response.json({ usage: { variants: routes } });
    const url = new URL(path, location);
    if (path.includes("l12/flow?")) return Response.json({
      settings: url.searchParams.get("quote_id") === "16" ? { v: 1, screens: [{ section: row.public_id,
        back: "lgs_01M99GJM85RSJC6EFV4NJC6RTW", report_name: "create_account" }] } : { v: 1 },
      screens: following.map(s => ({ public_id: s.section_public_id, name: s.section_name })),
      rule_fields: [{ internal_field: "visitor_country", label: "Country", type: "string" }],
    });
    if (path.endsWith("/structure")) {
      const use = routes.find(r => path.includes("/" + r.quote_id + "/"))!;
      return Response.json({ funnels: [{ public_id: use.funnel_public_id, funnel_name: use.funnel_name,
        variants: [{ sections: following }] }] });
    }
    return Response.json({});
  });
  runInNewContext(script, { document, location, window, URLSearchParams, fetch, Event, console, queueMicrotask, setTimeout });
  const api = window.__LG_INSPECTOR__;
  const selected = vi.fn();
  const changed = vi.fn();
  api.studio = { state: () => model, draftSection: () => structuredClone({ content: model.content, dyn: model.dyn }), selected: () => null, select: selected,
    afterModelChange: changed, on: vi.fn() };
  const write = vi.fn();
  api.records("section", { label: "Section", read: () => ({ dyn: model.dyn }), write });
  const field = (id: string) => document.querySelector(`[data-insp-control="${entry}/${id}"]`)!;
  return { document, api, model, selected, changed, write, field, fetch, async open() {
    await Promise.resolve();
    const button = document.querySelector("[data-create-account-open]");
    expect(button, "the registration section has a normal Studio entry point").toBeTruthy();
    button!.click();
    expect(document.querySelector(`[data-insp-entry="${entry}"]`)!.hidden).toBe(false);
  } };
}

const edits = [
  ["shortest-password", "q_mxdxrkhw_dir7", "props.dyn.hidden_typing.min_length", "8", 11],
  ["password-hint", "q_mxdxrkhw_dir7", "props.helper", "", "Use a longer passphrase"],
  ["terms-line", "q_mxdxro6j_3l0k", "props.yesLabel", "I understand and agree to the Terms & conditions and Privacy Policy", "I agree to the terms"],
  ["terms-must-be-ticked", "q_mxdxro6j_3l0k", "props.dyn.tick_box.must_tick", true, false],
  ["button-text", "q_mxdxrq01_h5na", "props.label", "CREATE MY ACCOUNT", "Save my account"],
] as const;
it.each(edits)("edits only the stored %s on the matched component", async (suffix, qid, path, before, after) => {
  const ui = panel();
  const expected = content();
  const node = expected.components.find((n: { question_id: string }) => n.question_id === qid);
  const fields = path.split(".");
  const parent = fields.slice(0, -1).reduce((n, key) => n[key], node);
  parent[fields.at(-1)!] = after;
  await ui.open();
  const input = ui.field("content/" + suffix).querySelector("[data-account-input]")!;
  expect(typeof before === "boolean" ? input.checked : input.value).toBe(before);
  if (typeof after === "boolean") input.checked = after;
  else input.value = String(after);
  input.fire("change");
  expect(ui.model.content).toEqual(expected);
  expect(ui.changed).toHaveBeenCalledTimes(1);
  expect(validateSection({ ...row, content_json: JSON.stringify(expected), address_validation_enabled: false }).errors).toEqual({});
});

it.each([null, 16])("opening the real form and saving sends zero changes (quote %s)", async quote => {
  const ui = panel(quote);
  await ui.open();
  expect(ui.api.collectOwners()).toEqual([]);
  await ui.api.saveOwners();
  expect(ui.write).not.toHaveBeenCalled();
  expect(ui.model.content).toEqual(content());
  expect(ui.model.dyn).toEqual({});
  expect(ui.changed).not.toHaveBeenCalled();
});

it("edits only the chosen field label, keeps its question name locked and opens the actual question", async () => {
  const ui = panel();
  await ui.open();
  const rows = ui.field("content/fields").querySelector("[data-insp-widget-slot]")!.querySelector("tbody")!.querySelectorAll("tr");
  expect(rows.map(r => r.querySelector("input")!.value)).toEqual(["Full name", "Email", "Password", "Confirm Password"]);
  const rowEl = rows[2]!;
  expect(rowEl.querySelectorAll("input")).toHaveLength(1);
  const label = rowEl.querySelector("input")!;
  label.value = "New password";
  label.fire("change");
  const saved = content();
  saved.components.find((n: { internal_field?: string }) => n.internal_field === "password").props.label = label.value;
  expect(ui.model.content).toEqual(saved);
  expect(rowEl.querySelector("button")!.textContent).toBe("—");
  rowEl.querySelector("button")!.click();
  expect(ui.selected).toHaveBeenCalledWith("q_mxdxrkhw_dir7");
});

it("recognizes the stored password pair after reordering and ignores an unrelated signup-like field", async () => {
  const ui = panel();
  ui.model.content.components.reverse();
  ui.model.content.components.push({ type: "FreeTextQuestion", question_id: "decoy", props: { label: "Password" } });
  await ui.open();
  expect(ui.field("content/shortest-password").querySelector("[data-account-input]")!.value).toBe("8");
});

it("removes each bound control's local and shared pending reasons", () => {
  for (const suffix of ["fields", ...edits.map(([key]) => key)]) {
    const id = entry + "/content/" + suffix;
    expect(spec.bindings[id], id).toBeDefined();
    expect(spec.pendingReasons?.[id]).toBeUndefined();
    expect(PENDING_CONTROLS[id]).toBeUndefined();
  }
});

it("validates the opt-in section setting and requests the pack only on the section that sets it", () => {
  const field = dynSectionFields().find(f => f.key === "create_account");
  expect(field).toBeDefined();
  const config = (value?: unknown) => ({ sections: [{ components: [] }, { components: [],
    ...(value !== undefined && { dyn: { create_account: value } }) }] }) as unknown as LeadgenPublicConfig;
  const valid = { show_password: false };
  expect(field!.validate(valid)).toEqual([]);
  expect(field!.project(valid)).toEqual(valid);
  for (const bad of [false, [], { show_password: "yes" }, { unknown: true }]) expect(field!.validate(bad)).not.toEqual([]);
  expect(packsFor(config()).first.concat(packsFor(config()).later)).not.toContain("r6-p14");
  expect(packsFor(config(valid)).first).not.toContain("r6-p14");
  expect(packsFor(config(valid)).later).toContain("r6-p14");
});

const presentations = [
  ["style/field-look", "field_look", "outline", "Filled", "filled"],
  ["style/labels", "labels", "above", "Inside the field", "inside"],
  ["style/eye-to-show-the-password", "show_password", false, true, true],
  ["animation/how-it-appears", "enter", "slide", "Pop", "pop"],
  ["animation/starts", "start", "after_prev", "When scrolled into view", "scroll"],
  ["animation/extra-wait-before-it-starts", "delay_s", 1, "2.5", 2.5],
  ["animation/keeps-drawing-attention", "loop", "float", "Shine", "shine"],
  ["style/more-placement/space-above-and-below-overrides-the-section-gap", "space_above_below", "xs", "Large", "l"],
  ["style/more-placement/fine-tune-position-up-to-48-px-each-way", "nudge", { x: 4, y: 0 }, "↓ 4 px", { x: 4, y: 4 }],
] as const;
it.each(presentations)("collects only %s, including when sibling settings already exist", async (suffix, key, before, pick, after) => {
  const saved = { field_look: "outline", labels: "above", [key]: before };
  const ui = panel(null, saved);
  await ui.open();
  expect(ui.api.collectOwners()).toEqual([]);
  const slot = ui.field(suffix);
  const choices = slot.querySelectorAll("[data-account-choice]");
  if (choices.length) {
    if (typeof before === "string") expect(choices.find(el => el.getAttribute("data-stored") === before)?.getAttribute("aria-pressed")).toBe("true");
    const option = choices.find(el => el.textContent === pick);
    expect(option).toBeDefined();
    option!.click();
  } else {
    const input = slot.querySelector("[data-account-value]")!;
    if (typeof pick === "boolean") {
      expect(input.checked).toBe(before);
      input.checked = pick;
    } else {
      expect(input.value).toBe(String(before));
      input.value = String(pick);
    }
    input.fire("input");
  }
  const changes = ui.api.collectOwners();
  expect(changes).toHaveLength(1);
  expect(changes[0].record.dyn).toEqual({ create_account: { ...saved, [key]: after } });
  await ui.api.saveOwners();
  expect(ui.write).toHaveBeenCalledTimes(1);
  expect(ui.model.content).toEqual(content());
});

it.each(["action/name-in-reports", "action/show-when", "action/after-success"])("assigns %s to its registration editor and removes its pending reason", suffix => {
  const id = entry + "/" + suffix;
  expect(spec.bindings[id]).toMatchObject({ kind: "widget", covers: [id] });
  expect(spec.pendingReasons?.[id]).toBeUndefined();
  expect(PENDING_CONTROLS[id]).toBeUndefined();
});

it("rejects arbitrary success URLs and accepts a per-funnel screen destination", () => {
  const field = dynSectionFields().find(f => f.key === "create_account")!;
  const funnel = "lgf_01M99CSRY8WRJ9CJKX5VGH3E32";
  expect(field.validate({ after_success: { [funnel]: row.public_id } })).toEqual([]);
  expect(field.validate({ after_success: { [funnel]: "/auth/register" } })).not.toEqual([]);
  expect(field.validate({ after_success: { unknown: row.public_id } })).not.toEqual([]);
});

it.each([null, 16])("lists only screens in the funnels using the section and edits one destination (quote %s)", async quote => {
  const saved = { after_success: { [routes[0]!.funnel_public_id]: following[1]!.section_public_id }, labels: "above" };
  const ui = panel(quote, saved);
  await ui.open();
  const field = ui.field("action/after-success");
  await vi.waitFor(() => expect(field.querySelectorAll("[data-account-destination]")).toHaveLength(quote ? 1 : 2));
  const selects = field.querySelectorAll("[data-account-destination]");
  expect(selects[0]!.value).toBe(following[1]!.section_public_id);
  const select = selects.at(-1)!;
  expect(select.querySelectorAll("option").map(o => o.textContent)).toContain("Go to: Walk 42 exclusive_offer");
  select.value = following[2]!.section_public_id;
  select.fire("change");
  expect(ui.api.collectOwners().map((c: any) => c.record.dyn)).toEqual([{ create_account: { ...saved,
    after_success: { ...saved.after_success, [routes[quote ? 0 : 1]!.funnel_public_id]: following[2]!.section_public_id } } }]);
});

it.each([null, 16])("edits the canonical report name of one quote (quote %s)", async quote => {
  const ui = panel(quote);
  await ui.open();
  const field = ui.field("action/name-in-reports");
  await vi.waitFor(() => expect(field.querySelectorAll("fieldset input")).toHaveLength(quote ? 1 : 2));
  const inputs = field.querySelectorAll("fieldset input");
  expect(inputs[0]!.value).toBe("create_account");
  if (!quote) expect(inputs[1]!.value).toBe("");
  inputs[0]!.value = "registration_completed";
  inputs[0]!.fire("input");
  await ui.api.saveOwners();
  const patches = ui.fetch.mock.calls.filter(([, init]) => init?.method === "PATCH");
  expect(patches).toHaveLength(1);
  expect(patches[0]![0]).toContain("quote_id=16&section=" + row.public_id);
  expect(JSON.parse(String(patches[0]![1]!.body))).toEqual({ report_name: { before: "create_account", after: "registration_completed" } });
});

it("exposes the section id and the six real members when viewing or editing raw part data", async () => {
  const ui = panel();
  await ui.open();
  expect(ui.field("content/advanced/part-id").querySelector("output")!.textContent).toBe(row.public_id);
  await ui.api.saveOwners();
  expect(ui.fetch.mock.calls.filter(([,init]) => init?.method === "PATCH")).toEqual([]);
  const raw = ui.field("content/advanced/raw-part-data");
  const buttons = raw.querySelectorAll("button");
  buttons.find(b => b.textContent === "View")!.click();
  const original = JSON.parse(raw.querySelector("pre")!.textContent);
  expect(original.section).toBe(row.public_id);
  expect(original.components).toHaveLength(6);
  expect(original.settings).toEqual({});
  expect(ui.api.collectOwners()).toEqual([]);
  buttons.find(b => b.textContent === "Edit raw data…")!.click();
  original.components[0].props.label = "First and last name";
  raw.querySelector("textarea")!.value = JSON.stringify(original);
  buttons.find(b => b.textContent === "Apply")!.click();
  await vi.waitFor(() => expect(ui.changed).toHaveBeenCalledTimes(1));
  const expected = content();
  expected.components.find((p: { internal_field?: string }) => p.internal_field === "fullName").props.label = "First and last name";
  expect(ui.model.content).toEqual(expected);
  expect(ui.model.dyn).toEqual({});
});

it("compares canonical flow leaves against their opened values, retains siblings and rejects invalid rules", async () => {
  const sqlite = createDb("0084"), env = sqliteEnv(sqlite);
  const section = row.public_id;
  try {
    sqlite.prepare("INSERT INTO leadgen_quotes(id,public_id,quote_name,activity,verticals_json) VALUES(16,?,'Walk','quote_funnel','[]')")
      .run("lgq_01M99D00M0ZESNZDQ0RWRCEPP4");
    sqlite.prepare("INSERT INTO leadgen_funnels(id,public_id,quote_id,funnel_name) VALUES(41,?,16,'Walk')").run(routes[0]!.funnel_public_id);
    sqlite.prepare("INSERT INTO leadgen_funnel_variants(id,public_id,funnel_id,variant_label) VALUES(43,?,41,'A')")
      .run("lgn_01M99DB8M0ZESNZDQ0RWRCEPP4");
    sqlite.prepare("INSERT INTO leadgen_sections(id,public_id,section_name,activity,vertical,headline_text,content_json) VALUES(100,?,?,?,?,?,?)")
      .run(section, row.section_name, row.activity, row.vertical, row.headline_text, row.content_json);
    sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections(section_id,variant_id,position) VALUES(100,43,38)").run();
    const original = { v: 1, screens: [{ section, report_name: "create_account", back: "lgs_01M99GJM85RSJC6EFV4NJC6RTW" }] };
    sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings(quote_id,area,json) VALUES(16,'flow',?)").run(JSON.stringify(original));
    const read = () => sqlite.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id=16 AND area='flow'").get() as { json: string };
    const app = new Hono<{ Bindings: Env }>();
    const handler = dynAdminRoutes().find(r => r.method === "PATCH" && r.path === "r6-p14/flow");
    expect(handler).toBeDefined();
    app.patch("/flow", handler!.handler);
    const patch = (delta: unknown) => app.request("/flow?quote_id=16&section=" + section, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(delta),
    }, env);
    const before = read();
    expect((await patch({ report_name: { before: "create_account", after: "create_account" } })).status).toBe(200);
    expect(read()).toEqual(before);
    const bad = { match: "all", conditions: [{ when: "unlisted-answer", op: "eq", value: 3 }] };
    expect((await patch({ show_when: { before: null, after: bad } })).status).toBe(400);
    expect(read()).toEqual(before);
    expect((await patch({ report_name: { before: "create_account", after: "registration_done" } })).status).toBe(200);
    expect(JSON.parse(read().json)).toEqual({ ...original, screens: [{ ...original.screens[0], report_name: "registration_done" }] });
    expect((await patch({ report_name: { before: "create_account", after: "stale_edit" } })).status).toBe(409);
  } finally { sqlite.close(); }
});

it("rejects out-of-catalogue form settings and invalid existing password lengths on the server", () => {
  const field = dynSectionFields().find(f => f.key === "create_account")!;
  for (const invalid of [{ labels: "below" }, { field_look: "dotted" }, { enter: "spin" }, { start: "never" },
    { delay_s: -1 }, { loop: "blink" }, { nudge: { x: 49, y: 0 } }, { space_above_below: "huge" }])
    expect(field.validate(invalid)).not.toEqual([]);
  const invalid = content();
  invalid.components.find((p: { internal_field?: string }) => p.internal_field === "password").props.dyn.hidden_typing.min_length = 0;
  expect(validateSection({ ...row, content_json: invalid, address_validation_enabled: false }).errors).not.toEqual({});
});

it("uses the funnel's rule editor on the Sections path and preserves the rule's typed value", async () => {
  const ui = panel();
  await ui.open();
  const field = ui.field("action/show-when");
  await vi.waitFor(() => expect(field.querySelectorAll("[data-l12-show-add]")).toHaveLength(2));
  field.querySelector("[data-l12-show-add]")!.click();
  const condition = field.querySelector('[name="rule_field"]')!;
  expect(condition.querySelectorAll("option").some(o => o.value === "visitor_country")).toBe(true);
  condition.value = "visitor_country"; condition.fire("change");
  const text = field.querySelector('[name="rule_text"]')!;
  text.value = "CA"; text.fire("input");
  await ui.api.saveOwners();
  const writes = ui.fetch.mock.calls.filter(([, init]) => init?.method === "PATCH");
  expect(writes).toHaveLength(1);
  expect(JSON.parse(String(writes[0]![1]!.body))).toEqual({ show_when: { before: null,
    after: { match: "all", conditions: [{ when: "visitor_country", op: "eq", value: "CA" }] } } });
});


it("lowers the real password minimum and clears only a stronger confirmation minimum, restoring it on revert", async () => {
  const ui = panel();
  await ui.open();
  const box = ui.field("content/shortest-password").querySelector("[data-account-input]")!;
  box.value = "6"; box.fire("change");
  const expected = content();
  const password = expected.components.find((p: { internal_field?: string }) => p.internal_field === "password");
  const confirm = expected.components.find((p: { internal_field?: string }) => p.internal_field === "confirmPassword");
  password.props.dyn.hidden_typing.min_length = 6;
  delete confirm.props.dyn.hidden_typing.min_length;
  expect(ui.model.content).toEqual(expected);
  box.value = "8"; box.fire("change");
  expect(ui.model.content).toEqual(content());
});

// ---- The six placement / look controls of the form (Width in its row, Side by side, Pull up, Height, Saved looks,
// Look for the whole funnel) on section 100's real stored shape.
const sixth = ["content/advanced/saved-looks", "style/look-for-the-whole-funnel", "style/more-placement/height",
  "style/more-placement/width-in-its-row", "style/more-placement/side-by-side-with-the-next-part",
  "style/more-placement/pull-up-over-the-part-above"];
it.each(sixth)("binds %s to a registration form editor and removes its pending reasons", suffix => {
  const id = entry + "/" + suffix;
  expect(spec.bindings[id]).toMatchObject({ kind: "widget", covers: [id] });
  expect(spec.pendingReasons?.[id]).toBeUndefined();
  expect(PENDING_CONTROLS[id]).toBeUndefined();
});

it.each([
  ["style/more-placement/width-in-its-row", "width_in_row", "s", "Large", "large"],
  ["style/more-placement/width-in-its-row", "width_in_row", "l", "Medium", "medium"],
  ["style/more-placement/width-in-its-row", "width_in_row", "full", "Small", "small"],
  ["style/more-placement/pull-up-over-the-part-above", "pull_up", "sm", "Large", "lg"],
  ["style/more-placement/side-by-side-with-the-next-part", "side_by_side", true, "No", undefined],
  ["style/more-placement/width-in-its-row", "width_in_row", "m", "Auto", undefined],
] as const)("%s shows the stored %s and an edit writes only that key", async (suffix, key, before, pick, after) => {
  const saved = { labels: "above", [key]: before };
  const ui = panel(null, saved);
  await ui.open();
  const choices = ui.field(suffix).querySelectorAll("[data-account-choice]");
  expect(choices.filter(el => el.getAttribute("aria-pressed") === "true").map(el => el.textContent))
    .toEqual([{ s: "Small", m: "Medium", l: "Large", full: "Full", sm: "Small", true: "Yes (up to 3 in a row)" }[String(before)]]);
  expect(ui.api.collectOwners()).toEqual([]);
  choices.find(el => el.textContent === pick)!.click();
  const expected: Record<string, unknown> = { ...saved };
  if (after === undefined) delete expected[key]; else expected[key] = after;
  expect(ui.api.collectOwners().map((c: any) => c.record.dyn)).toEqual([{ create_account: expected }]);
  expect(ui.model.content).toEqual(content());
});

it("Side by side: on Walk the form ends the screen, so Yes is off with a note; with a part after it Yes writes only side_by_side", async () => {
  const last = panel();
  await last.open();
  const field = last.field("style/more-placement/side-by-side-with-the-next-part");
  expect(field.querySelectorAll("[data-account-choice]").map(el => [el.textContent, el.getAttribute("aria-pressed"), !!el.disabled]))
    .toEqual([["No", "true", false], ["Yes (up to 3 in a row)", "false", true]]);
  expect(field.querySelector("[data-account-last-part]")!.textContent).toBe("Needs a part below");
  const ui = panel();
  ui.model.content.components.push({ type: "TextBlock", question_id: "q_after_form", props: { role: "helper", text: "Already a member?" } });
  await ui.open();
  const choices = ui.field("style/more-placement/side-by-side-with-the-next-part").querySelectorAll("[data-account-choice]");
  expect(choices.map(el => [el.textContent, el.getAttribute("aria-pressed"), !!el.disabled])).toEqual([["No", "true", false], ["Yes (up to 3 in a row)", "false", false]]);
  expect(ui.field("style/more-placement/side-by-side-with-the-next-part").querySelector("[data-account-last-part]")).toBeNull();
  choices[1]!.click();
  expect(ui.api.collectOwners().map((c: any) => c.record.dyn)).toEqual([{ create_account: { side_by_side: true } }]);
});

it("Height writes design_overrides.size.height on the four input fields only, and Auto removes it again", async () => {
  const ui = panel();
  await ui.open();
  const buttons = ui.field("style/more-placement/height").querySelectorAll("[data-account-choice]");
  expect(buttons.map(b => b.textContent)).toEqual(["Auto", "Small", "Medium", "Large", "Custom (drag the edge)"]);
  expect(buttons[0]!.getAttribute("aria-pressed")).toBe("true");
  buttons.find(b => b.textContent === "Large")!.click();
  const expected = content();
  for (const field of ["fullName", "email", "password", "confirmPassword"]) {
    expected.components.find((p: { internal_field?: string }) => p.internal_field === field).design_overrides = { size: { height: "large" } };
  }
  expect(ui.model.content).toEqual(expected);
  expect(ui.changed).toHaveBeenCalledTimes(1);
  expect(validateSection({ ...row, content_json: JSON.stringify(ui.model.content), address_validation_enabled: false }).errors).toEqual({});
  buttons.find(b => b.textContent === "Auto")!.click();
  expect(ui.model.content).toEqual(content());
  expect(ui.api.collectOwners()).toEqual([]);
});

it("Saved looks: Apply sets only the look's keys; Save this look stores the form's look and writes nothing", async () => {
  const ui = panel(null, { field_look: "filled", side_by_side: true });
  await ui.open();
  const slot = ui.field("content/advanced/saved-looks");
  const actions = slot.querySelectorAll("[data-account-look-action]");
  expect(actions.slice(0, 2).map(b => b.textContent)).toEqual(["Apply a saved look", "Save this look"]);
  actions[1]!.click();
  slot.querySelector("input")!.value = "Filled form";
  actions.find(b => b.textContent === "Save look")!.click();
  await vi.waitFor(() => expect(ui.fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
  const post = ui.fetch.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(post[0]).toBe("/api/admin/leadgen/component-presets");
  expect(JSON.parse(String(post[1]!.body))).toEqual({ name: "Filled form", component_type: entry, look: { field_look: "filled" } });
  expect(ui.api.collectOwners()).toEqual([]);
  actions[0]!.click();
  const picker = slot.querySelector("select")!;
  await vi.waitFor(() => expect(picker.querySelectorAll("option").map(o => o.textContent)).toContain("Clean outline"));
  // Only this kind's looks are listed (the shared list also holds other parts' looks).
  expect(picker.querySelectorAll("option").map(o => o.textContent)).not.toContain("Wide grid");
  picker.value = "Clean outline"; picker.fire("change");
  expect(ui.api.collectOwners().map((c: any) => c.record.dyn)).toEqual([{ create_account:
    { field_look: "outline", side_by_side: true, labels: "above", loop: "pulse" } }]);
  expect(ui.model.content).toEqual(content());
});

it("Look for the whole funnel: several funnels → the person picks one, nothing written before; then GET + PUT of that funnel only", async () => {
  const ui = panel(null, { labels: "above", enter: "pop", pull_up: "md" });
  await ui.open();
  const slot = ui.field("style/look-for-the-whole-funnel");
  expect(slot.hidden, "the row is shown although the theme has no Create account target").toBe(false);
  const actions = slot.querySelectorAll("[data-account-look-action]");
  expect(actions.map(b => b.textContent)).toEqual(["Use for whole funnel", "Reset to theme"]);
  actions[0]!.click();
  const picker = slot.querySelector("select")!;
  await vi.waitFor(() => expect(picker.hidden).toBe(false));
  expect(ui.fetch.mock.calls.filter(([, init]) => init?.method === "PUT")).toEqual([]);
  picker.value = "17"; picker.fire("change");
  await vi.waitFor(() => expect(ui.fetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
  const puts = ui.fetch.mock.calls.filter(([, init]) => init?.method === "PUT");
  expect(puts).toHaveLength(1);
  expect(puts[0]![0]).toBe("/api/admin/leadgen/dyn/r6-m02/part-looks?quote=17");
  expect(JSON.parse(String(puts[0]![1]!.body))).toEqual({ entry,
    look: { "dyn.create_account.labels": "above", "dyn.create_account.enter": "pop" } });
  expect(ui.fetch.mock.calls.some(([path]) => String(path).includes("part-looks?section=" + row.public_id))).toBe(true);
  expect(ui.api.collectOwners()).toEqual([]);
  actions[1]!.click();
  expect(ui.api.collectOwners().map((c: any) => c.record.dyn)).toEqual([{ create_account: { pull_up: "md" } }]);
});

it("Look for the whole funnel inside one funnel (quote 16) writes that funnel without asking which", async () => {
  const ui = panel(16, { field_look: "outline" });
  await ui.open();
  ui.field("style/look-for-the-whole-funnel").querySelectorAll("[data-account-look-action]")[0]!.click();
  await vi.waitFor(() => expect(ui.fetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
  const put = ui.fetch.mock.calls.find(([, init]) => init?.method === "PUT")!;
  expect(put[0]).toBe("/api/admin/leadgen/dyn/r6-m02/part-looks?quote=16");
  expect(JSON.parse(String(put[1]!.body))).toEqual({ entry, look: { "dyn.create_account.field_look": "outline" } });
});

it("validates the new placement keys and the funnel look on the server and loads the pack for a funnel default", () => {
  const field = dynSectionFields().find(f => f.key === "create_account")!;
  expect(field.validate({ width_in_row: "l", side_by_side: true, pull_up: "lg" })).toEqual([]);
  for (const bad of [{ width_in_row: "xl" }, { side_by_side: false }, { pull_up: "huge" }]) expect(field.validate(bad)).not.toEqual([]);
  // FULL-FD (C-18): no create_account quote area any more — the funnel look is M02's part_looks entry.
  expect(dynQuoteAreas().find(a => a.area === "create_account")).toBeUndefined();
  const looks = dynQuoteAreas().find(a => a.area === "part_looks")!;
  expect(looks.validate({ [entry]: { "dyn.create_account.field_look": "outline" } })).toEqual([]);
  for (const bad of [{}, { "dyn.create_account.side_by_side": true }, { "dyn.create_account.field_look": "dotted" },
    { "props.field_look": "outline" }, []]) expect(looks.validate({ [entry]: bad }), JSON.stringify(bad)).not.toEqual([]);
  // The resolver hook draws the funnel look into the form section (its own keys win), so the section field loads the pack.
  const section = { display_mode: null, content_json: row.content_json, dyn_json: JSON.stringify({ create_account: { labels: "inside" } }) };
  const plain = { display_mode: null, content_json: '{"components":[]}', dyn_json: null };
  applyQuotePartLooks([{ section }, { section: plain }], { quote: { part_looks: { [entry]: {
    "dyn.create_account.labels": "above", "dyn.create_account.field_look": "outline" } } } });
  expect(JSON.parse(section.dyn_json)).toEqual({ create_account: { labels: "inside", field_look: "outline" } });
  expect(plain.dyn_json).toBeNull();
  const config = { sections: [{ components: [], dyn: JSON.parse(section.dyn_json) }] } as unknown as LeadgenPublicConfig;
  expect(packsFor(config).first).toContain("r6-p14");
});

it("stores the funnel look in part_looks and the saved looks in the component-presets list (one mechanism)", async () => {
  const sqlite = createDb("0084"), env = sqliteEnv(sqlite);
  const kv = new Map<string, string>();
  Object.assign(env, { CACHE: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => { kv.set(k, v); } } });
  try {
    sqlite.prepare("INSERT INTO leadgen_quotes(id,public_id,quote_name,activity,verticals_json) VALUES(16,?,'Walk','quote_funnel','[]')")
      .run("lgq_01M99D00M0ZESNZDQ0RWRCEPP4");
    expect(dynAdminRoutes().some(r => r.path.startsWith("r6-p14/funnel-default") || r.path === "r6-p14/saved")).toBe(false);
    const app = new Hono<{ Bindings: Env }>();
    for (const r of dynAdminRoutes().filter(r => r.path === "r6-m02/part-looks")) app.on(r.method, "/" + r.path, r.handler);
    app.get("/component-presets", c => listComponentPresetsHandler(c as never));
    app.post("/component-presets", c => createComponentPresetHandler(c as never));
    const call = (method: string, path: string, body?: unknown) => app.request("/" + path, {
      method, headers: { "Content-Type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) }, env);
    const area = () => sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=16 AND area='part_looks'").get();
    expect((await call("PUT", "r6-m02/part-looks?quote=16", { entry, look: { "dyn.create_account.side_by_side": true } })).status).toBe(400);
    expect(area()).toBeUndefined();
    expect((await call("PUT", "r6-m02/part-looks?quote=16", { entry, look: { "dyn.create_account.labels": "above" } })).status).toBe(200);
    expect(area()).toEqual({ json: JSON.stringify({ [entry]: { "dyn.create_account.labels": "above" } }) });
    expect(sqlite.prepare("SELECT count(*) AS n FROM leadgen_dyn_quote_settings WHERE area='create_account'").get()).toEqual({ n: 0 });
    expect((await call("POST", "component-presets", { name: "", component_type: entry, look: { labels: "above" } })).status).toBe(400);
    expect((await call("POST", "component-presets", { name: "A", component_type: entry, look: { nudge: { x: 4, y: 0 } } })).status).toBe(400);
    expect((await call("POST", "component-presets", { name: "A", component_type: entry, look: { labels: "above" } })).status).toBe(201);
    const items = (await (await call("GET", "component-presets")).json() as { items: Record<string, unknown>[] }).items;
    expect(items.map(({ name, component_type, look }) => ({ name, component_type, look })))
      .toEqual([{ name: "A", component_type: entry, look: { labels: "above" } }]);
    expect([...kv.keys()]).toEqual(["lg-component-presets"]);
  } finally { sqlite.close(); }
});
