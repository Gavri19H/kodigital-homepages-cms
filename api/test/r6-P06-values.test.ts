// Real Walk / Walk-fit shapes, with new Table and LegalNote variants made from their authored copy.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { sectionVarsField } from "../src/public/leadgen/dynamic/l1/section-vars";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeAll(() => ensureDynamicRegistered());
afterAll(() => vi.unstubAllGlobals());

const source = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const stored: { id: number; public_id: string; headline_text: string; subheadline_text: string; content_json: string }[] =
  existsSync(source) ? JSON.parse(readFileSync(source, "utf8")) : [];
const ref = { var: "answer:q_q_mxdwpvs3_d4dk" };
const comparison = {
  type: "ImageBlock", question_id: "q_mxdyj2el_14g0",
  props: { logoMediaId: "2026/12/08/4b8c24fd-c1d4-4f44-9e72-01009eea2b54.webp", alt: "Before transformation",
    dyn: { compare: { right: "2026/12/08/c8c41369-248f-4bfc-83ca-aceb695b0e53.webp", left_caption: "{{v:s1}}",
      left_label: "Now", right_caption: "{{v:1}}", right_label: "Goal", spans: { "1": { var: "answer:q_q_mxdwpvrh_6db9" }, s1: ref } } } },
  conditional: { when: "dyn:l1:calc_c35", op: "eq", value: true },
} as const;
function findPart(section: number, qid: string, fallback: LeadgenComponentNode) {
  const row = stored.find(item => item.id === section);
  if (!row) return structuredClone(fallback);
  function search(parts: LeadgenComponentNode[]): LeadgenComponentNode | undefined {
    for (const part of parts) {
      if (part.question_id === qid) return part;
      const inside = part.children && search([...part.children]);
      if (inside) return inside;
    }
  }
  const node = search(JSON.parse(row.content_json).components);
  if (!node) throw new Error("Snapshot section " + section + " has no " + qid);
  return node;
}
const compare = () => findPart(112, comparison.question_id, comparison);
const title = stored.find(item => item.id === 71);
const realTitle = (sub: boolean) => findPart(71, sub ? "q_bound_subheadline" : "q_bound_headline", sub
  ? { type: "Subheadline", question_id: "q_bound_subheadline", bind: "section_subheadline" }
  : { type: "QuestionHeadline", question_id: "q_bound_headline", bind: "section_headline" });
const table = (): any => ({ type: "Table", question_id: "q_table", props: {
  columns: ["", "Now", "Goal"], rows: [[{ text: "Weight" },
    { text: comparison.props.dyn.compare.left_caption, spans: { s1: ref } },
    { text: comparison.props.dyn.compare.right_caption, spans: { "1": comparison.props.dyn.compare.spans["1"] } }]],
  last_column: "brand_secondary", look: "lines",
} });
const roleLegal = () => findPart(62, "q_legal", {
  type: "TextBlock", question_id: "q_legal", props: { role: "legal", text: "I consent to Marketing Partners contacting me." },
});
const legal = () => ({ type: "LegalNote", question_id: "q_legal", props: { html: roleLegal().props!.text,
  dyn: { legal: { links: [{ label: "Marketing Partners", to: "text_popup", text: "Saved disclosure." }] } } },
} as LeadgenComponentNode);
const savedText = () => findPart(75, "q_mxdxdzih_87df", { type: "TextBlock", question_id: "q_mxdxdzih_87df",
  props: { role: "heading", text: "🎯 That's {{v:s3}} to lose ({{v:s2}}%)", dyn: { vars: { spans: {
    s2: { var: "calc:c4", format: "whole" }, s3: { var: "calc:c3", format: "unit_visitor" },
  } } } } });
function valid(node: unknown) { expect(validateSectionContent({ components: [node] }).errors).toEqual([]); }

type Inspector = {
  select(node: LeadgenComponentNode): void;
  records(owner: string, provider: { read(): object; write(): void }): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  collectOwners(): { owner: string; record: Record<string, unknown>; paths: string[] }[];
  canSave(): boolean;
};
function open(node: LeadgenComponentNode, entry: string, section?: Record<string, unknown>, quoteId: number | null = null) {
  const sectionId = title?.public_id ?? "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2";
  const html = renderInspectorV2({ sectionPublicId: sectionId, quoteId, live: true }, { entries: [entry] });
  const document = miniDocument('<html><head></head><body><aside id="lg-studio-inspector"></aside>' + html + '</body></html>');
  function equip(el: MiniNode) {
    Object.assign(el, {
      insertAdjacentElement(position: string, sibling: MiniNode) {
        const p = el.parentNode!;
        sibling.parentNode = p;
        p.childNodes.splice(p.childNodes.indexOf(el) + (position === "afterend" ? 1 : 0), 0, sibling);
      },
      getClientRects: () => [el.getBoundingClientRect()],
      selectionStart: null, selectionEnd: null, dispatchEvent: (ev: Event) => el.fire(ev.type),
    });
    if (el.tagName === "DIALOG") Object.assign(el, { showModal: () => el.setAttribute("open", ""), close: () => el.removeAttribute("open") });
    return el;
  }
  document.querySelectorAll("input, textarea").forEach(equip);
  const create = document.createElement;
  document.createElement = tag => equip(create(tag));
  const groups: Record<string, unknown> = {};
  const search = quoteId ? "?quote_id=" + quoteId : "";
  const window = { addEventListener() {}, location: { search, href: "http://127.0.0.1:9106/admin/leadgen/sections/71/edit" + search }, __LG_STUDIO_DYN__: {
    _groups: groups, group(key: string, impl: unknown) { groups[key] = impl; },
  } };
  const state = { content: { components: [node] }, public_id: sectionId };
  const items = [{ id: "ready:questions_answered", label: "Questions answered", valueType: "number" },
    { ...ref, id: ref.var, label: "Weight", valueType: "number" }];
  const fetch = vi.fn(async (url: string) => Response.json(url.includes("/example") ? { text: "5" } : { groups: [{ group: "Answers", items }], answers: items }));
  const scope = { document, window, selectedNode: () => node, state, Event, URL, URLSearchParams, fetch,
    walkTree() {}, MutationObserver: class { observe() {} } };
  for (const key of ["compare", "vars"]) {
    runInNewContext("(function () {" + dynInspectorGroups().find(group => group.key === key)!.script + "}());", scope);
  }
  const api: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", scope);
  Object.assign(api, { studio: { selected: () => node, state: () => state, on() {} } });
  if (section) api.records("section", { read: () => section, write: vi.fn() });
  api.select(node);
  const field = (selector: string) => document.querySelector('[data-insp-control="' + entry + "/" + selector + '"]')!;
  expect(api.collect(node)).toEqual({ record: node, changed: false });
  expect(api.collectOwners()).toEqual([]);
  expect(api.canSave()).toBe(false);
  const saved = () => { const edited = api.collect(node).record; valid(edited); return edited; };
  async function pick(row: MiniNode) {
    const button = row.querySelectorAll("button").find(button => button.textContent === "+ Value");
    expect(button, "+ Value").toBeDefined();
    button!.click();
    const dialog = document.getElementById("lg-dyn-var-picker")!;
    await vi.waitFor(() => expect(dialog.querySelector('[data-dyn-var-list] button')?.textContent).toBe("Questions answered"));
    dialog.querySelector('[data-dyn-var-list] button')!.click();
    const request = fetch.mock.calls.find(([url]) => url.startsWith("/api/admin/leadgen/dyn/variables?") && url.includes("before="));
    expect(request?.[0]).toContain("section_id=" + sectionId);
    if (quoteId) expect(request![0]).toContain("quote_id=" + quoteId);
  }
  return { api, field, saved, pick };
}

it.each([false, true])("edits the bound title's stored formats and inserts a new value in just that section field (subheadline=%s)", async sub => {
  const key = sub ? "subheadline_text" : "headline_text";
  const other = sub ? "headline_text" : "subheadline_text";
  const section = { [key]: (title?.[key] ?? "Walk") + " {{v:s1}}", [other]: "Other {{v:s2}}",
    dyn: { vars_section: { spans: { s1: { ...ref, format: "dec1" }, s2: { ...ref, format: "whole" } } } } };
  const node = realTitle(sub);
  const ui = open(node, sub ? "part-subheadline" : "part-headline", section, sub ? 16 : null);
  const formats = ui.field("content/values-from-answers/values-used");
  const select = formats.querySelector('[data-p06-format="s1"]')!;
  expect(select?.value).toBe("dec1");
  expect(formats.querySelector('[data-p06-format="s2"]')).toBeNull();
  select.value = "dec2"; select.fire("change");
  const formatted = structuredClone(section);
  formatted.dyn.vars_section.spans.s1.format = "dec2";
  expect(ui.api.collectOwners()[0]?.record).toEqual(formatted);
  await ui.pick(ui.field("content/values-from-answers/btns-1"));
  const result = ui.api.collectOwners()[0]!.record;
  expect(result).toEqual({ ...formatted, [key]: section[key] + "{{v:s3}}",
    dyn: { vars_section: { spans: { ...formatted.dyn.vars_section.spans, s3: { var: "ready:questions_answered" } } } } });
  expect(sectionVarsField.validate({ spans: { s1: { var: "bad reference" } } })).not.toEqual([]);
  expect(ui.api.collect(node)).toEqual({ record: node, changed: false });
});

it.each(["part-text", "part-legal"])("uses the real existing %s value picker and format editor", async entry => {
  const node = savedText();
  if (entry === "part-legal") node.props!.role = "legal";
  const ui = open(node, entry);
  const buttons = ui.field("content/values-from-answers/btns-1");
  const formatButton = buttons.querySelectorAll("button").find(item => item.textContent === "Format of a value…");
  expect(formatButton).toBeDefined();
  formatButton!.click();
  await ui.pick(buttons);
  const changed = ui.saved();
  const expected = structuredClone(node);
  expected.props!.text += "{{v:s1}}";
  const group = expected.props!.dyn as { vars: { spans: Record<string, unknown> } };
  group.vars.spans.s1 = { var: "ready:questions_answered" };
  expect(changed).toEqual(expected);
  const { savedParts } = await import("./helpers/catalogue-saved-parts");
  const client = "../src/public/leadgen/dynamic/l1/client/fill";
  const { fillText } = await vi.importActual<{ fillText(raw:string, spans:unknown, resolve:(ref:string)=>unknown):string }>(client);
  const { nodes } = await savedParts([changed]);
  const props = nodes[0]!.props;
  const render = (count: number) => fillText(props.text, nodes[0]!.dyn.vars.spans,
    ref => ref === "ready:questions_answered" ? count : undefined);
  expect(render(2)).toMatch(/2$/);
  expect(render(8)).toBe(render(2).slice(0,-1) + "8");
  expect(validateSectionContent({ components: [{ ...node, props: { ...node.props, dyn: { vars: { spans: { s1: { var: false } } } } } }] }).errors.length).toBeGreaterThan(0);
});

it("inserts into a native LegalNote's html and reopens its saved reference format without changing the disclosure", async () => {
  const node = legal();
  const ui = open(node, "part-legal");
  await ui.pick(ui.field("content/values-from-answers/btns-1"));
  const raw = String(node.props!.html);
  const edited = ui.saved();
  expect(edited.props).toEqual({ ...node.props, html: raw + "{{v:s1}}",
    dyn: { ...(node.props!.dyn as object), vars: { spans: { s1: { var: "ready:questions_answered" } } } } });
  const reopened = open(edited, "part-legal");
  const formats = reopened.field("content/values-from-answers/values-used");
  const select = formats.querySelector('[data-l1-span="s1"] select')!;
  expect(select).toBeDefined();
  select.value = "dec2";
  select.fire("change");
  const expected = JSON.parse(JSON.stringify(edited));
  expected.props.dyn.vars.spans.s1.format = "dec2";
  expect(reopened.saved()).toEqual(expected);
});

it("formats comparison spans without changing the captions, lower rows or other references", () => {
  const node = compare();
  const ui = open(node, "part-beforeafter");
  const select = ui.field("content/values-from-answers/values-used").querySelector('[data-p06-format="s1"]')!;
  expect(select?.value).toBe("");
  select.value = "whole"; select.fire("change");
  const base = JSON.parse(JSON.stringify(node)); base.props.dyn.compare.spans.s1.format = "whole";
  expect(ui.saved()).toEqual(base);
  base.props.dyn.compare.spans.s1.var = "bad reference";
  expect(validateSectionContent({ components: [base] }).errors.length).toBeGreaterThan(0);
});

it("inserts in the last focused comparison field via the catalogue button", async () => {
  const node = compare();
  const ui = open(node, "part-beforeafter");
  ui.field("content/right-label").querySelector("input")!.fire("focusin");
  await ui.pick(ui.field("content/values-from-answers/btns-1"));
  const result = ui.saved();
  expect(result.props!.dyn).toMatchObject({ compare: { right_label: "Goal{{v:s2}}", left_caption: "{{v:s1}}",
    spans: { "1": comparison.props.dyn.compare.spans["1"], s1: ref, s2: { var: "ready:questions_answered" } } } });
});

it("inserts in a selected comparison chip and keeps its independent span map entry", async () => {
  const node = compare();
  const settings = (node.props!.dyn as { compare: Record<string, unknown> }).compare;
  settings.left_chips = ["Today"];
  const ui = open(node, "part-beforeafter");
  const chip = ui.field("content/left-chips-up-to-3").querySelector("li input")!;
  chip.fire("focusin");
  await ui.pick(ui.field("content/values-from-answers/btns-1"));
  const edited = JSON.parse(JSON.stringify(node));
  edited.props.dyn.compare.left_chips[0] += "{{v:s2}}";
  edited.props.dyn.compare.spans.s2 = { var: "ready:questions_answered" };
  expect(ui.saved()).toEqual(edited);
});

it("adds, edits and clears comparison rows without normalizing the rest of a Walk-fit comparison", () => {
  const node = compare();
  const ui = open(node, "part-beforeafter");
  const row = ui.field("content/rows-under-the-pictures");
  expect(row.querySelector("[data-p06-add-row]")).toBeTruthy();
  row.querySelector("[data-p06-add-row]")!.click();
  const set = (selector: string, value: string) => { const el = row.querySelector(selector)!; el.value = value; el.fire("change"); };
  set('[aria-label="Label 1"]', "Energy");
  set('[aria-label="Shown as 1"]', "level_bars");
  set('[aria-label="Left 1"]', "3");
  set('[aria-label="Right 1"]', "5");
  const edited = JSON.parse(JSON.stringify(node)); edited.props.dyn.compare.rows_under_pictures = [{ label: "Energy", left: 3, right: 5, shown_as: "level_bars" }];
  expect(ui.saved()).toEqual(edited);
  edited.props.dyn.compare.rows_under_pictures[0].right = 6;
  expect(validateSectionContent({ components: [edited] }).errors.length).toBeGreaterThan(0);
  row.querySelector('[aria-label="Remove row 1"]')!.click();
  expect(ui.saved()).toEqual(node);
});

it("selects a table cell, changes its format and preserves the other cells' span maps", async () => {
  const node = table();
  const ui = open(node, "part-table");
  const cell = ui.field("content/rows").querySelector('[aria-label="Goal 1"]')!;
  cell.fire("focusin");
  const row = ui.field("content/values-from-answers");
  const choose = row.querySelectorAll("button").find(button => button.textContent === "Format of a value…");
  expect(choose).toBeDefined(); choose!.click();
  const select = row.querySelector('[data-p06-format="1"]')!;
  expect(select?.value).toBe("");
  select.value = "dec2"; select.fire("change");
  await ui.pick(row);
  const edited = JSON.parse(JSON.stringify(node));
  edited.props.rows[0][2] = { text: "{{v:1}}{{v:s1}}", spans: {
    "1": { ...comparison.props.dyn.compare.spans["1"], format: "dec2" }, s1: { var: "ready:questions_answered" },
  } };
  expect(ui.saved()).toEqual(edited);
  edited.props.rows[0][2].spans.s1.var = "";
  expect(validateSectionContent({ components: [edited] }).errors.length).toBeGreaterThan(0);
});

it("shows a table's saved last-column colour and writes each requested treatment", () => {
  const node = table();
  const ui = open(node, "part-table");
  const row = ui.field("style/last-column");
  const colour = row.querySelector('[aria-label="Last column colour"]')!;
  expect(colour?.value).toBe("brand_secondary");
  colour.value = "text_muted"; colour.fire("change");
  const pick = (label: string) => row.querySelectorAll("button").find(item => item.textContent === label)!.click();
  expect(ui.saved()).toEqual({ ...node, props: { ...node.props, last_column: "text_muted" } });
  pick("Same as the others");
  const { last_column, ...rest } = node.props;
  expect(ui.saved()).toEqual({ ...node, props: rest });
  pick("Bold");
  expect(ui.saved()).toEqual({ ...node, props: { ...node.props, last_column: "bold" } });
  expect(validateSectionContent({ components: [{ ...node, props: { ...node.props, last_column: "green" } }] }).errors.length).toBeGreaterThan(0);
});

it.each([false, true])("draws and edits the selected legal pop-up only (Walk legal TextBlock=%s)", useText => {
  const node = useText ? roleLegal() : legal();
  const ui = open(node, "part-legal");
  const popup = ui.field("content/pop-up-text-for-partners").querySelector("textarea")!;
  expect(popup?.value).toBe(useText ? "" : "Saved disclosure.");
  popup.value = "New disclosure."; popup.fire("input");
  const edited = JSON.parse(JSON.stringify(node));
  const text = (edited.props.html ?? edited.props.text) as string;
  const label = useText ? text.match(/partners/i)![0] : "Marketing Partners";
  edited.props.dyn ??= {}; edited.props.dyn.legal ??= {};
  edited.props.dyn.legal.links = [{ label, to: "text_popup", text: "New disclosure." }];
  expect(ui.saved()).toEqual(edited);
  edited.props.dyn.legal.links[0].text = "a".repeat(2001);
  expect(validateSectionContent({ components: [edited] }).errors.length).toBeGreaterThan(0);
});
