// WC-4 (walk-critical): the walk-fit legal lines' linked words, the walk trust lines' alignment and the Trust badge list,
// driven through the real inspector on the funnels' own saved parts (prod-snapshot-3, quotes 16 and 17).
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import {
  validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const links = "part-legal/content/links-in-the-text";
const badges = "part-trust/content/badges";
const alignment = "part-trust/style/alignment";
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
const rows: { section_name: string; content_json: string }[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
// The same saved parts, used only where the snapshot is not on disk.
const fallback: Record<string, LeadgenComponentNode> = {
  q_mxeqjjq2_6txs: { type: "TextBlock", question_id: "q_mxeqjjq2_6txs", props: {
    role: "legal", text: "By continuing, you confirm and guarantee that you have read, understood, and agreed to our Terms of Use, Privacy Policy, and Refund Policy.",
    dyn: { linked_words: { links: [{ words: "Terms of Use", url: "/terms-of-use" }, { words: "Privacy Policy", url: "/privacy-policy" },
      { words: "Refund Policy", url: "/refund-policy" }] } } } },
  q_mxeqh3ma_eryi: { type: "TextBlock", question_id: "q_mxeqh3ma_eryi", props: {
    role: "legal", text: "We respect your privacy and process your data exclusively in accordance with our Privacy Policy.",
    dyn: { linked_words: { links: [{ words: "Privacy Policy", url: "https://playtrail.net/privacy-policy" }] } } } },
  q_mxdxhlra_fmkl: { type: "TextBlock", question_id: "q_mxdxhlra_fmkl", props: { role: "secure_badge", text: "Secure 256-bit SSL encryption" },
    layout: { align: "center" } },
  q_mxdxtobb_968x: { type: "TextBlock", question_id: "q_mxdxtobb_968x", props: { role: "reassurance", text: "🎁 Reserved for you" },
    layout: { align: "center" } },
  q_mxdxu0mz_gzq6: { type: "TextBlock", question_id: "q_mxdxu0mz_gzq6", props: { role: "legal",
    text: "*Following exercise and diet plans is the key in your fitness journey and greatly impacts results. In 4 weeks users can typically expect to lose not more than 0.4-0.9 kg per week. Individual results may vary." } },
};
function saved(id: string, screen: string): LeadgenComponentNode {
  if (!rows.length) return structuredClone(fallback[id]!);
  const row = rows.find(item => item.section_name === screen);
  expect(row, screen).toBeDefined();
  const all = (nodes: readonly LeadgenComponentNode[] = []): LeadgenComponentNode[] =>
    nodes.flatMap(n => [n, ...all(n.children as LeadgenComponentNode[] | undefined)]);
  const node = all((JSON.parse(row!.content_json) as LeadgenSectionContent).components).find(n => n.question_id === id);
  expect(node, id).toBeDefined();
  return structuredClone(node!);
}

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect<T extends LeadgenComponentNode>(node: T): { changed: boolean; record: T };
  changes(): { path: string }[];
  canSave(): boolean;
}

beforeAll(() => ensureDynamicRegistered());

function valid(node: unknown) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}

function open(node: LeadgenComponentNode, entry: string) {
  valid(node);
  expect(entryForNode(node)).toBe(entry);
  const before = JSON.stringify(node);
  const html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] });
  const document = miniDocument(`<html><head></head><body><aside id="lg-studio-inspector" hidden></aside>${html}</body></html>`);
  function insertAdjacentElement(this: MiniNode, position: string, sibling: MiniNode) {
    const parent = this.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + (position === "afterend" ? 1 : 0), 0, sibling);
    sibling.parentNode = parent;
  }
  for (const input of document.querySelectorAll("input, textarea")) Object.assign(input, { insertAdjacentElement });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement });
  const groups: Record<string, unknown> = {};
  const window = { __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, impl: unknown) => { groups[key] = impl; } } };
  const scope = { document, window, selectedNode: () => node, Event, URL, MutationObserver: class { observe() {} } };
  for (const key of ["linked_words", "vars"]) {
    runInNewContext("(function () {" + dynInspectorGroups().find(group => group.key === key)!.script + "}());", scope);
  }
  const api: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", scope);
  Object.assign(api, { studio: { selected: () => node, state: () => ({}), on() {} } });
  api.select(node);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector("[data-insp-group-error]")?.textContent).toBeUndefined();
  // Open + save without an edit writes nothing.
  const untouched = api.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  expect(api.canSave()).toBe(false);
  const field = (id: string): MiniNode => panel.querySelector(`[data-insp-control="${id}"]`)!;
  return { api, field, before };
}

it("binds the walk-critical content rows and keeps no pending reason for them", () => {
  for (const id of [links, badges, alignment]) {
    expect(spec.pending, id).not.toContain(id);
    expect(spec.pendingReasons?.[id], id).toBeUndefined();
    expect(PENDING_CONTROLS[id], id).toBeUndefined();
  }
});

it.each([
  ["q_mxeqjjq2_6txs", "WF 01 age", 1, "/privacy-notice"],
  ["q_mxeqh3ma_eryi", "WF 10 email", 0, "https://playtrail.net/privacy-notice"],
])("edits one linked phrase of the %s legal line (%s) and writes only linked_words", (id, screen, row, url) => {
  const node = saved(id, screen);
  const { api, field, before } = open(node, "part-legal");
  const editor = field(links);
  expect(editor.hidden).toBe(false);
  const stored = (JSON.parse(before) as { props: { dyn: { linked_words: { links: { words: string; url: string }[] } } } })
    .props.dyn.linked_words.links;
  const urls = editor.querySelectorAll('[data-l2="link-url"]');
  expect(urls.map(input => input.value)).toEqual(stored.map(link => link.url));
  urls[row]!.value = url;
  urls[row]!.fire("input");
  const edited = api.collect(node);
  expect(edited.changed).toBe(true);
  const expected = JSON.parse(before) as LeadgenComponentNode & { props: { dyn: { linked_words: { links: { url: string }[] } } } };
  expected.props.dyn.linked_words.links[row]!.url = url;
  expect(JSON.stringify(edited.record)).toBe(JSON.stringify(expected));
  expect(api.changes().map(change => change.path)).toEqual(["props.dyn.linked_words"]);
  valid(edited.record);
  expect(JSON.stringify(node)).toBe(before);
});

it("hides the TextBlock linked-words editor on a LegalNote, so it can never write linked_words there", () => {
  const note = { type: "LegalNote", question_id: "notice", props: { html: "<p>Read our Terms.</p>" } } satisfies LeadgenComponentNode;
  const { api, field, before } = open(note, "part-legal");
  expect(field(links).hidden).toBe(true);
  expect(JSON.stringify(api.collect(note).record)).toBe(before);
});

it.each([
  ["q_mxdxhlra_fmkl", "Walk 39 payment"],
  ["q_mxdxtobb_968x", "Walk 41 coaching_upsell"],
])("reads the centred %s trust line (%s) and moves it left, writing only layout.align", (id, screen) => {
  const node = saved(id, screen);
  const { api, field, before } = open(node, "part-trust");
  const chips = field(alignment);
  expect(chips.hidden).toBe(false);
  expect(chips.querySelectorAll('[data-insp-option][aria-pressed="true"]').map(el => el.getAttribute("data-insp-option"))).toEqual(["Centre"]);
  expect(field(badges).hidden).toBe(true);
  chips.querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === "Left")!.click();
  const edited = api.collect(node);
  const expected = JSON.parse(before) as LeadgenComponentNode;
  expected.layout = { align: "start" };
  expect(JSON.stringify(edited.record)).toBe(JSON.stringify(expected));
  expect(api.changes().map(change => change.path)).toEqual(["layout.align"]);
  valid(edited.record);
});

it("edits a hand-built Trust badge list (the Add part TrustBar) with the walk's badge text, one cell at a time", () => {
  const bar = { type: "TrustBar", question_id: "trust_new", props: { items: [
    { icon: "🔒", text: "Secure checkout" }, { icon: "🎁", text: "Reserved for you" },
  ] } } satisfies LeadgenComponentNode;
  const { api, field, before } = open(bar, "part-trust");
  expect(field(alignment).hidden).toBe(true);
  const row = field(badges);
  expect(row.hidden).toBe(false);
  const text = row.querySelectorAll('[data-insp-widget-slot="list"] input').find(el => el.getAttribute("aria-label") === "Text 1")!;
  expect(text.value).toBe("Secure checkout");
  text.value = "Secure 256-bit SSL encryption";
  text.fire("input");
  const edited = api.collect(bar);
  const expected = JSON.parse(before) as typeof bar;
  expected.props.items[0]!.text = "Secure 256-bit SSL encryption";
  expect(JSON.stringify(edited.record)).toBe(JSON.stringify(expected));
  expect(api.changes().map(change => change.path)).toEqual(["props.items"]);
  valid(edited.record);
});

it("edits the Walk 41 legal line's own text (a legal TextBlock), writing only props.text; a LegalNote keeps props.html", () => {
  const node = saved("q_mxdxu0mz_gzq6", "Walk 41 coaching_upsell");
  const { api, field, before } = open(node, "part-legal");
  const area = field("part-legal/content/text").querySelector("[data-insp-input]")!;
  expect(field("part-legal/content/text").hidden).toBe(false);
  expect(area.value).toBe((JSON.parse(before) as { props: { text: string } }).props.text);
  area.value = "*Results vary. Follow the plan for 4 weeks.";
  area.fire("input");
  const edited = api.collect(node);
  const expected = JSON.parse(before) as { props: { text: string } };
  expected.props.text = area.value;
  expect(JSON.stringify(edited.record)).toBe(JSON.stringify(expected));
  expect(api.changes().map(change => change.path)).toEqual(["props.text"]);
  valid(edited.record);

  const note = { type: "LegalNote", question_id: "notice", props: { html: "<p>Read our Terms.</p>" } } satisfies LeadgenComponentNode;
  const legalNote = open(note, "part-legal");
  const html = legalNote.field("part-legal/content/text").querySelector("[data-insp-input]")!;
  expect(html.value).toBe("<p>Read our Terms.</p>");
  html.value = "<p>Read our Terms of Use.</p>";
  html.fire("input");
  expect(legalNote.api.collect(note).record.props).toEqual({ html: "<p>Read our Terms of Use.</p>" });
  expect(legalNote.api.changes().map(change => change.path)).toEqual(["props.html"]);
});
