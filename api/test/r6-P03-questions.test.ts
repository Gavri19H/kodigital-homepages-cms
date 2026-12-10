import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { groups as hiddenEditors } from "../src/admin/leadgen/dynamic/l2/hidden-typing";
import { parsePhoneMaskPattern, validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
const fallback = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(existsSync(snapshot) ? snapshot : fallback, "utf8"));
const types = { date: "DateQuestion", email: "EmailInputQuestion", "free-text": "FreeTextQuestion", number: "NumberInputQuestion", phone: "PhoneInputQuestion", slider: "NumberRangeQuestion" } as const;
type Entry = keyof typeof types;

function parts(nodes: LeadgenComponentNode[]): LeadgenComponentNode[] {
  return nodes.flatMap(node => [node, ...parts(node.children ?? [])]);
}
function saved(entry: Entry) {
  const ids = { date: 53, email: 21, "free-text": 21, phone: 43, slider: 11, number: 71 };
  const row = rows.find(item => item.id === ids[entry]);
  const copy = row && parts(JSON.parse(row.content_json).components).find(node => node.type === types[entry]);
  // The W0 fallback predates the Walk number screens. This is the snapshot-3 Walk 13 question.
  if (!copy && entry === "number") return { type: "NumberInputQuestion", question_id: "q_mxdwn3xs_iijc",
    internal_field: "heightCm", answer_type: "number", required: true,
    props: { label: "Height", min: 100, max: 250, dyn: { units: { pair: "cm_ftin", start: "b" }, number_look: { look: "big" }, choice_look: { label: "hidden" } } },
  } as LeadgenComponentNode;
  if (!copy) throw Error("Missing snapshot question: " + entry);
  return copy;
}
const hidden = "content/hide-what-the-visitor-types-passwords/";
const line = "content/live-line-under-the-answer/";
const ids: Record<Entry, string[]> = {
  date: ["content/kind-of-answer", "content/icon-in-the-box", "content/live-line-under-the-date/line"],
  email: ["content/kind-of-answer","content/icon-in-the-box","content/emails-that-are-never-accepted","style/look","style/more-style/icon-colour"],
  "free-text": ["content/kind-of-answer","content/icon-in-the-box","content/allowed","content/custom-rule","style/look",
    ...["show-a-show-hide-button","at-least","message-when-it-is-too-short","must-match","message-when-they-don-t-match"].map(id => hidden + id)],
  number: ["content/kind-of-answer","content/icon-in-the-box","content/values-from-answers","style/look","style/unit-switch",
    ...["shows","title","line","band-from-funnel-values","shows-when","icon"].map(id => line + id)],
  phone: ["content/kind-of-answer","content/icon-in-the-box","content/typing-pattern","content/custom-pattern","content/if-the-answer-is-wrong-say",
    "content/country/country-picker","content/country/starts-in","content/country/countries-offered","style/look","style/more-style/icon-colour"],
  slider: ["content/starts-at","style/handle-and-icon-colour"],
};

type Inspector = {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  seedNewPart(type: string): Record<string, unknown>;
  studio: { selected(): LeadgenComponentNode; state(): unknown; swapType(node: LeadgenComponentNode, target: { type: string; format: string }): boolean };
};
function panel(entry: Entry, node = saved(entry), quoteId: number | null = 16, sibling?: LeadgenComponentNode) {
  const prefix = "part-" + entry;
  const html = renderInspectorV2({ live: true, sectionPublicId: "lgs_snapshot", quoteId }, { entries: [prefix] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const location = new URL("http://127.0.0.1:9103/admin/leadgen/sections/lgs_snapshot/edit?inspector=2");
  const fetch = vi.fn(async (url: string) => ({ ok: true, json: async () => url.endsWith("/usage")
    ? { usage: { variants: [{ quote_id: 16 }, { quote_id: 42 }] } }
    : { settings: { timers: [], calcs: [{ id: "c1", label: "BMI", tree: { num: 1 } }, { id: "c2", label: "BMI band", tree: { op: "band" } }] },
        ready: [], answers: [], screens: [] } }));
  const registered: Record<string, unknown> = {};
  const window = { location, __LG_STUDIO_DYN__: { _groups: registered, group(key: string, value: unknown) { registered[key] = value; } } };
  const components = sibling ? [sibling, node] : [node];
  if (entry === "free-text") runInNewContext(hiddenEditors[0]!.script, {
    window, document, state: { content: { components } }, currentHeadlineText: () => "", internalFieldsOf: () => [],
    sectionFieldLabels: () => ({}), typeLabel: (type: string) => type,
    walkTree: (nodes: LeadgenComponentNode[], _depth: number, callback: (n: LeadgenComponentNode) => void) => nodes.forEach(callback),
    appendOption: (select: ReturnType<typeof document.createElement>, key: string, label: string) => {
      const o = document.createElement("option"); o.value = key; o.textContent = label; select.appendChild(o);
    },
  });
  const api: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", {
    document, window, fetch, URL, URLSearchParams, parsePhoneMask: parsePhoneMaskPattern, selectedNode: () => node,
  });
  const swap = vi.fn(() => true);
  api.studio = { selected: () => node, state: () => ({ public_id: "lgs_snapshot", content: { components: [node] } }), swapType: swap };
  api.select(node);
  const field = (suffix: string) => document.querySelector(`[data-insp-control="${prefix}/${suffix}"]`)!;
  const edit = (suffix: string, value: string, selector = "select,input,textarea") => {
    const input = field(suffix).querySelector(selector)!;
    input.value = value;
    input.fire(input.tagName === "SELECT" ? "change" : "input");
  };
  return { api, node, document, field, edit, fetch, swap, collect: () => api.collect(node) };
}

for (const entry of Object.keys(ids) as Entry[]) {
  it.each(ids[entry])("part-" + entry + "/%s is editable and opening its stored question changes no bytes", suffix => {
    const id = "part-" + entry + "/" + suffix;
    expect(spec.pending).not.toContain(id);
    expect(PENDING_CONTROLS[id]).toBeUndefined();
    const { api, node, field, collect } = panel(entry);
    const json = JSON.stringify(node);
    expect(field(suffix).hasAttribute("data-insp-pending")).toBe(false);
    expect(field(suffix).querySelector("[data-insp-option-unavailable]")).toBeNull();
    expect(collect().changed).toBe(false);
    expect(JSON.stringify(collect().record)).toBe(json);
    expect(JSON.stringify(api.seedNewPart(node.type))).not.toContain("field_appearance");
  });
}

it.each(["date","email","free-text","number","phone"] as const)("reads and changes only %s's registered leading icon", entry => {
  const node = saved(entry);
  node.props = { ...node.props, icon: "shield" };
  const ui = panel(entry, node);
  const id = "content/icon-in-the-box";
  expect(ui.field(id).querySelector("select")!.value).toBe("shield");
  ui.edit(id, "lock");
  const record = ui.collect().record;
  expect(record).toEqual({ ...node, props: { ...node.props, icon: "lock" } });
  expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
  expect(validateSectionContent({ components: [{ ...node, props: { ...node.props, icon: "unregistered_icon" } }] }).errors.length).toBeGreaterThan(0);
});

it("mirrors a slider start only on edit, including clearing a legacy-only default", () => {
  const node = saved("slider");
  delete node.props!.defaultValue;
  const ui = panel("slider", node);
  const id = "content/starts-at";
  expect(ui.field(id).querySelector("input")!.value).toBe(String(node.props!.default));
  expect(ui.collect().changed).toBe(false);
  ui.edit(id, "125000");
  expect(ui.collect().record).toEqual({ ...node, props: { ...node.props, default: 125000, defaultValue: 125000 } });
  ui.edit(id, "");
  const props = { ...node.props };
  delete props.default;
  expect(ui.collect().record).toEqual({ ...node, props });
});

it.each(["nanp", "il", "e164_intl", { mask: { pattern: "3-4", message: "Saved mask message" } },
  { custom: { regex: "^[0-9]{7}$", message: "Saved regex message" } }])("preserves the phone contract through a message edit on %j", format => {
  const node = saved("phone");
  node.props = { ...node.props, phone_format: structuredClone(format) };
  const ui = panel("phone", node);
  const id = "content/if-the-answer-is-wrong-say";
  ui.edit(id, "Please check this number.");
  const props = { ...node.props };
  if (typeof format === "string") props.error_text = "Please check this number.";
  else if (format.mask) props.phone_format = { mask: { ...format.mask, message: "Please check this number." } };
  else props.phone_format = { custom: { ...format.custom, message: "Please check this number." } };
  expect(ui.collect().record).toEqual({ ...node, props });
});

it.each(["date", "email", "free-text", "number", "phone"] as const)("offers all eight concrete answer kinds for %s", entry => {
  const ui = panel(entry);
  const select = ui.field("content/kind-of-answer").querySelector("select")!;
  expect(select.querySelectorAll("option").map(o => o.value)).toEqual(["text","number","currency","email","phone","us_zip","date","street_address"]);
  expect(select.value).toBe(entry === "free-text" ? "text" : entry);
  select.value = "currency";
  select.fire("change");
  expect(ui.swap).toHaveBeenCalledWith(ui.node, expect.objectContaining({ type: "CurrencyInputQuestion", format: "currency" }));
});

// Drive finding 2026-12-10: Date -> Amount kept the stored answer_type "string" and the server refused the save.
it.each([["date", "currency", "CurrencyInputQuestion", "currency"], ["number", "date", "DateQuestion", "string"]] as const)(
  "a %s swapped to %s carries a matching stored answer type and passes the section validator", (entry, format, type, produces) => {
  const ui = panel(entry);
  expect(ui.node.answer_type).toBeDefined();
  type Swap = (node: LeadgenComponentNode, target: { type: string; format: string }) => boolean;
  (ui.swap as unknown as { mockImplementation(fn: Swap): void }).mockImplementation((node, target) => {
    node.type = target.type as LeadgenComponentNode["type"]; node.props = { ...node.props, format: target.format }; return true;
  });
  const select = ui.field("content/kind-of-answer").querySelector("select")!;
  select.value = format;
  select.fire("change");
  expect(ui.node.type).toBe(type);
  expect(ui.node.answer_type).toBe(produces);
  const issues = validateSectionContent({ components: [ui.node] }).errors.filter(e => /answer_type/.test(JSON.stringify(e)));
  expect(issues).toEqual([]);
});

it.each(["email","phone","free-text","number"] as const)("changes %s's field look without changing its content or unit pair", entry => {
  const ui = panel(entry);
  const target = entry === "number" ? "Box" : "Underline";
  const field = ui.field("style/look");
  const button = field.querySelector(`[data-insp-option="${target}"]`)!;
  expect(button.disabled).toBe(false);
  button.click();
  const record = ui.collect().record;
  const dyn = { ...(ui.node.props?.dyn as Record<string, unknown>), field_appearance: { look: entry === "number" ? "box" : "underline" } };
  if (entry === "number") delete (dyn as Record<string, unknown>).number_look;
  expect(record).toEqual({ ...ui.node, props: { ...ui.node.props, dyn } });
  expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
  const reload = panel(entry, record);
  expect(reload.field("style/look").querySelector(`[data-insp-option="${target}"]`)!.getAttribute("aria-pressed")).toBe("true");
});

it.each(["phone", "email", "slider"] as const)("persists and reads the %s theme role independently", entry => {
  const id = entry === "slider" ? "style/handle-and-icon-colour" : "style/more-style/icon-colour";
  const node = saved(entry);
  node.props = { ...node.props, dyn: { field_appearance: { icon_colour: "accent" } } };
  const ui = panel(entry, node);
  expect(ui.field(id).querySelector("select")!.value).toBe("accent");
  ui.edit(id, "success");
  expect(ui.collect().record.props).toEqual({ ...node.props, dyn: { field_appearance: { icon_colour: "success" } } });
});

it("deletes the last blocked domain while retaining the independent suggestion switch", () => {
  const node = saved("email");
  node.props = { ...node.props, dyn: { email_check: { suggest_fix_common: true, blocked_domains: ["@Example.org"] } } };
  const ui = panel("email", node);
  const field = ui.field("content/emails-that-are-never-accepted");
  expect(field.querySelector("input")!.value).toBe("@Example.org");
  field.querySelector('[aria-label="Remove ending 1"]')!.click();
  expect(ui.collect().record.props).toEqual({ ...node.props, dyn: { email_check: { suggest_fix_common: true } } });
});

it("restores a saved custom text pattern and clears only the obsolete expression when choosing digits", () => {
  const node = saved("free-text");
  node.props = { ...node.props, pattern_preset: "custom", pattern: "^[A-Z]{2}$" };
  const ui = panel("free-text", node);
  expect(ui.field("content/custom-rule").querySelector("input")!.value).toBe("^[A-Z]{2}$");
  ui.field("content/allowed").querySelector('[data-insp-option="Custom rule"]')!.click();
  expect(ui.collect().changed).toBe(false);
  ui.field("content/allowed").querySelector('[data-insp-option="Numbers only"]')!.click();
  const props = { ...node.props, pattern_preset: "digits" };
  delete (props as Record<string, unknown>).pattern;
  expect(ui.collect().record.props).toEqual(props);
});

it("changing one unit switch preserves the stored pair, precision and other looks", () => {
  const node = saved("number");
  node.props = { ...node.props, dyn: { units: { pair: "cm_ftin", start: "b", switch_look: "hidden" }, number_look: { look: "big" } } };
  const ui = panel("number", node);
  ui.field("style/unit-switch").querySelector('[data-insp-option="Text links"]')!.click();
  expect(ui.collect().record.props).toEqual({ ...node.props, dyn: {
    units: { pair: "cm_ftin", start: "b", switch_look: "text_links" }, number_look: { look: "big" },
  } });
});

it.each([null, 16])("loads the actual funnel calculations and preserves the other span when editing Shows on path %s", async quoteId => {
  const node = saved("number");
  const under = { shows: "calc:c1", spans: { value: { var: "calc:c1", format: "as_is" }, kept: { var: "ready:visitor_country" } }, title: "{{v:value}}" };
  node.props = { ...node.props, dyn: { live_line: { live_line_under: under } } };
  const ui = panel("number", node, quoteId);
  const select = ui.field(line + "shows").querySelector("select")!;
  await vi.waitFor(() => expect(select.querySelectorAll("option").map(o => o.value)).toContain("calc:c2"));
  expect(select.value).toBe("calc:c1");
  if (quoteId === null) {
    expect(ui.fetch).toHaveBeenCalledWith(expect.stringContaining("/usage"));
    expect(ui.fetch).toHaveBeenCalledWith(expect.stringContaining("quote_id=42"));
  }
  ui.edit(line + "shows", "calc:c2");
  expect(ui.collect().record.props).toEqual({ ...node.props, dyn: { live_line: { live_line_under: {
    ...under, shows: "calc:c2", spans: { ...under.spans, value: { var: "calc:c2", format: "as_is" } },
  } } } });
});

it.each([
  ["show-a-show-hide-button", "show_hide", true, false],
  ["at-least", "min_length", 4, 7],
  ["message-when-it-is-too-short", "short_text", "Too short", "Type seven characters"],
  ["must-match", "must_match", "", "other_password"],
  ["message-when-they-don-t-match", "mismatch_text", "Mismatch", "Use the same password"],
] as const)("forwards just the password setting %s through the real hidden-typing collector", (id, key, before, after) => {
  const node = saved("free-text");
  node.required = false;
  const config = { show_hide: true, min_length: 4, short_text: "Too short", mismatch_text: "Mismatch" };
  node.props = { ...node.props, dyn: { hidden_typing: config, secret: true } };
  const other = { ...node, question_key: "other_password", question_id: "q_other", internal_field: "previous_password" };
  const ui = panel("free-text", node, 16, other);
  const input = ui.field(hidden + id).querySelector("input,select")!;
  expect(typeof before === "boolean" ? input.checked : input.value).toEqual(typeof before === "number" ? String(before) : before);
  expect(ui.collect().changed).toBe(false);
  if (typeof after === "boolean") input.checked = after;
  else input.value = String(after);
  input.fire(input.tagName === "SELECT" ? "change" : "input");
  const next: Record<string, unknown> = { ...config, [key]: after };
  if (after === false) delete next[key];
  const output = ui.collect().record;
  expect(output).toEqual({ ...node, props: { ...node.props, dyn: { hidden_typing: next, secret: true } } });
  expect(validateSectionContent({ components: [other, output] }).errors).toEqual([]);
});

it.each(["number","date"] as const)("inserts a calculation in %s live text without replacing any saved span", async entry => {
  const node = saved(entry);
  const spans = { keep: { var: "ready:today", format: "as_is", fallback: "today" } };
  node.props = { ...node.props, dyn: { live_line: { live_line_under: { line: "Saved ", spans } } } };
  const ui = panel(entry, node);
  const field = ui.field(entry === "number" ? line + "line" : "content/live-line-under-the-date/line");
  expect(field.querySelector("textarea")!.value).toBe("Saved ");
  const select = field.querySelector("select")!;
  await vi.waitFor(() => expect(select.querySelectorAll("option").map(x => x.value)).toContain("calc:c2"));
  select.value = "calc:c2"; select.fire("change");
  const output = ui.collect().record;
  expect(output.props).toEqual({ ...node.props, dyn: { live_line: { live_line_under: {
    line: "Saved {{v:calc_c2}}", spans: { ...spans, calc_c2: { var: "calc:c2" } },
  } } } });
  expect(validateSectionContent({ components: [output] }).errors).toEqual([]);
});

it("reads a saved custom phone mask and independently edits the mask without rewriting its message", () => {
  const node = saved("phone");
  node.props = { ...node.props, phone_format: { mask: { message: "Seven digits", pattern: "4-3" } } };
  const ui = panel("phone", node);
  expect(ui.field("content/custom-pattern").querySelector("small")!.textContent).toBe("____-___");
  ui.edit("content/custom-pattern", "2-3-4");
  const output = ui.collect().record;
  expect(output.props).toEqual({ ...node.props, phone_format: { mask: { message: "Seven digits", pattern: "2-3-4" } } });
  expect(validateSectionContent({ components: [output] }).errors).toEqual([]);
});

// Byte-pin finding 2026-12-10 (conformance check 4): "Flag and code" alone on a Phone with no stored list is refused
// by the phone_country validator. The picker saves with the country list the row shows (catalogue: US and Israel).
it("turns on the country picker of a stored phone with no country list and saves a list the validator accepts", () => {
  const ui = panel("phone");
  expect((ui.node.props?.dyn as Record<string, unknown> | undefined)?.phone_country).toBeUndefined();
  const list = ui.field("content/country/countries-offered");
  expect(list.querySelectorAll("input").map(input => input.value)).toEqual(["US", "IL"]);
  expect(ui.collect().changed).toBe(false);
  ui.field("content/country/country-picker").querySelector('[data-insp-option="Flag and code"]')!.click();
  const output = ui.collect().record;
  expect(output.props!.dyn).toEqual({ phone_country: { country: { picker: "flag_and_code",
    countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "IL", pattern: "il" }] } } });
  expect(validateSectionContent({ components: [output] }).errors).toEqual([]);
});

it.each(["picker","starts_in","countries_offered"] as const)("changes only the phone country setting %s", key => {
  const node = saved("phone");
  const country = { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "IL", pattern: "il" }] };
  node.props = { ...node.props, dyn: { phone_country: { country } } };
  const ui = panel("phone", node);
  const group = "content/country/";
  const expected: Record<string, unknown> = { ...country };
  if (key === "countries_offered") expected[key] = [{ iso: "CA", pattern: "nanp" }, country.countries_offered[1]];
  else delete expected[key]; // Both chip edits choose the effective default and clear just that leaf.
  if (key === "countries_offered") ui.edit(group + "countries-offered", "ca", "input");
  else {
    const suffix = key === "picker" ? "country-picker" : "starts-in";
    const label = key === "picker" ? "Hidden" : "The visitor’s country";
    ui.field(group + suffix).querySelector('[data-insp-option="' + label + '"]')!.click();
  }
  const output = ui.collect().record;
  expect(output).toEqual({ ...node, props: { ...node.props, dyn: { phone_country: { country: expected } } } });
  expect(validateSectionContent({ components: [output] }).errors).toEqual([]);
});

it("editing a live-line icon keeps its own registry key and its authored text", () => {
  const node = saved("number");
  const dyn = { live_line: { live_line_under: { line: "Height" } }, field_appearance: { live_line_icon: "shield" } };
  node.props = { ...node.props, dyn };
  const ui = panel("number", node);
  const id = line + "icon";
  expect(ui.field(id).querySelector("select")!.value).toBe("shield");
  ui.edit(id,"lock");
  expect(ui.collect().record.props).toEqual({ ...node.props, dyn: { ...dyn, field_appearance: { live_line_icon: "lock" } } });
  const bad = { ...node, props: { ...node.props, dyn: { ...dyn, field_appearance: { live_line_icon: "unregistered" } } } };
  expect(validateSectionContent({ components: [bad] }).errors).not.toHaveLength(0);
});

it.each(["title","line","band-from-funnel-values","shows-when"] as const)("changes number live feedback %s without changing the other saved settings", async leaf => {
  const node = saved("number");
  const under = { title: "Your result", line: "Measured", band: "calc:c1", spans: { band: { var: "calc:c1", format: "as_is" } } };
  node.props = { ...node.props, dyn: { live_line: { live_line_under: under } } };
  const ui = panel("number", node);
  const id = line + leaf;
  let next: Record<string, unknown> = { ...under };
  if (leaf === "shows-when") {
    ui.field(id).querySelector('[data-insp-option="After Continue"]')!.click();
    next.shows_when = "after_continue";
  } else if (leaf === "band-from-funnel-values") {
    const select = ui.field(id).querySelector("select")!;
    expect(select.value).toBe("calc:c1");
    await vi.waitFor(() => expect(select.querySelectorAll("option").map(option => option.value)).toContain("calc:c2"));
    ui.edit(id, "calc:c2");
    next = { ...next, band: "calc:c2", spans: { band: { var: "calc:c2", format: "as_is" } } };
  } else {
    expect(ui.field(id).querySelector("textarea")!.value).toBe(under[leaf]);
    ui.edit(id, "Updated copy", "textarea");
    next[leaf] = "Updated copy";
  }
  const result = ui.collect().record;
  expect(result.props).toEqual({ ...node.props, dyn: { live_line: { live_line_under: next } } });
  expect(validateSectionContent({ components: [result] }).errors).toEqual([]);
});
