// The two stored nodes below come from prod-snapshot-3 sections 120 and 100.
// Drive the public inspector island with the real question spec, binder and section validator.
import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import * as inspectorEngine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { dynOptionGroups, packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const fallback = {
  yes: { internal_field: "marketing_optin", answer_type: "boolean", type: "TwoButtonYesNo", question_id: "q_mxeqokw9_38u8",
    props: { label: "Marketing emails", yesLabel: "SURE, I'M IN!", noLabel: "I DON'T WANT TO RECEIVE TIPS OR UPDATES",
      yesStyle: { color_role: "button_primary_bg", text_color_role: "button_primary_text", emphasis: "strong" },
      noStyle: { color_role: "page_background", text_color_role: "text_muted", emphasis: "strong" },
      dyn: { choice_look: { label: "hidden" } } } },
  tick: { internal_field: "termsAccepted", answer_type: "boolean", type: "TwoButtonYesNo", question_id: "q_mxdxro6j_3l0k",
    props: { label: "Terms agreement", yesLabel: "I understand and agree to the Terms & conditions and Privacy Policy",
      defaultValue: true, dyn: { tick_box: { must_tick: true } } } },
} as const;
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
const rows: { id: number; content_json: string }[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
type Node = { type: string; internal_field: string; question_id: string; props: Record<string, unknown> & { dyn: Record<string, unknown> } };
function stored(which: keyof typeof fallback): Node {
  const row = rows.find(r => r.id === (which === "tick" ? 100 : 120));
  const walk = (nodes: Array<Node & { children?: Node[] }>): Node[] => nodes.flatMap(n => [n, ...walk(n.children ?? [])]);
  const node = row ? walk(JSON.parse(row.content_json).components).find(n => n.question_id === fallback[which].question_id) : fallback[which];
  if (!node) throw new Error("Missing P02 snapshot component");
  return structuredClone(node) as Node;
}
const entry = { yes: "part-yes-no", tick: "part-tick-box" } as const;
interface Inspector {
  select(node: Node): void;
  collect(node: Node): { record: Node; changed: boolean; paths: string[] };
  changes(): { path: string }[];
  seedNewPart(type: string): Record<string, unknown>;
}
let script: Script;
function open(which: keyof typeof entry, node: Node, island: Record<string, unknown> = {}) {
  const name = entry[which];
  const document = miniDocument(renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries: [name] }));
  script ??= new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
  const inspector: Inspector = script.runInNewContext({ document, window: {}, selectedNode: () => node, ...island });
  inspector.select(node);
  const field = (path: string) => document.querySelector(`[data-insp-control="${name}/${path}"]`)!;
  const pick = (path: string, choice: string) => field(path).querySelector(`[data-insp-option="${choice}"]`)!.click();
  const chosen = (path: string) => field(path).querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option");
  expect(inspector.changes()).toEqual([]);
  const untouched = inspector.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(JSON.stringify(node));
  return { field, pick, chosen, inspector, save: () => inspector.collect(node).record };
}
async function previewBinary(node: Node) {
  const markup = withPlainMediaUrls(() => renderComponent(node as unknown as LeadgenComponentNode, getFunnelDesign()));
  const canvas = miniDocument('<html><head></head><body><div id="lg-studio-canvas-render">' + markup + "</div></body></html>");
  const host = canvas.querySelector('[data-component-type="TwoButtonYesNo"]')!;
  // The repository's mini DOM needs the native insertion method used in the iframe.
  Object.assign(host, { insertBefore(child: MiniNode, ref: MiniNode) {
    child.parentNode = host;
    host.childNodes.splice(host.childNodes.indexOf(ref), 0, child);
  } });
  const document = miniDocument('<iframe id="lg-studio-canvas-frame"></iframe>');
  Object.assign(document.querySelector("iframe")!, { contentDocument: canvas });
  const source = inspectorWidgets().find(widget => widget.id === "r6-p02-3")!.source;
  if (source.kind !== "script") throw new Error("The consent preview needs its inspector widget.");
  const studio = { draftSection: () => ({ content: { components: [node] } }) };
  new Script(source.script).runInNewContext({ document, window: { __LG_INSPECTOR__: { studio, widget() {} } } });
  await Promise.resolve();
  return canvas;
}
function errors(node: Node) {
  return validateSectionContent({ components: [node as unknown as LeadgenComponentNode] }).errors;
}
function withStyle(node: Node, update: Record<string, unknown>) {
  node.props.dyn.binary_look = { ...node.props.dyn.binary_look as object, ...update };
  return node;
}
const values = [
  ["yes", "style/yes-button/look", "yes_fill", "soft", "Soft", "Text link", "link"],
  ["yes", "style/no-button/look", "no_fill", "filled", "Filled", "Soft", "soft"],
  ["tick", "style/box-size", "tick_size", "s", "Small", "Large", "l"],
  ["tick", "style/text-size", "text_size", "s", "Small", "Medium", "m"],
] as const;
it.each(values)("shows and edits only %s %s on a snapshot part", (which, path, key, initial, shown, pick, next) => {
  const node = withStyle(stored(which), { [key]: initial });
  const ui = open(which, node);
  expect(ui.chosen(path)).toBe(shown);
  ui.pick(path, pick);
  const result = ui.save();
  expect(result).toEqual(withStyle(structuredClone(node), { [key]: next }));
  expect(errors(result)).toEqual([]);
  const visitor = renderComponent(result as unknown as LeadgenComponentNode, getFunnelDesign());
  expect(visitor).toContain(`data-binary-${key}="${next}"`);
  expect(visitor).not.toContain("<style>");
  const preview = withPlainMediaUrls(() => renderComponent(result as unknown as LeadgenComponentNode, getFunnelDesign()));
  expect(preview).toContain(`data-binary-${key}="${next}"`);
  expect(preview).toContain("<style>");
  expect(errors(withStyle(structuredClone(node), { [key]: "other" }))).not.toEqual([]);
});
it.each([["ticked-colour", "tick_role"], ["linked-words-colour", "link_role"]])("persists just the %s theme role", (id, key) => {
  const node = withStyle(stored("tick"), { [key]: "brand_secondary" });
  const ui = open("tick", node);
  const select = ui.field("style/" + id).querySelector("select")!;
  expect(select.value).toBe("brand_secondary");
  select.value = "accent";
  select.fire("change");
  expect(ui.save()).toEqual(withStyle(structuredClone(node), { [key]: "accent" }));
  expect(errors(ui.save())).toEqual([]);
  expect(errors(withStyle(structuredClone(node), { [key]: "#123456" }))).not.toEqual([]);
});
it("re-selecting or returning to a displayed default preserves absent settings and sibling edits", () => {
  const original = stored("yes");
  const ui = open("yes", original);
  const yes = "style/yes-button/look", no = "style/no-button/look";
  expect(ui.chosen(yes)).toBe("Filled");
  ui.pick(yes, "Filled");
  expect(ui.inspector.changes()).toEqual([]);
  expect(ui.save()).toEqual(original);
  ui.pick(yes, "Soft");
  ui.pick(no, "Text link");
  ui.pick(yes, "Filled");
  expect(ui.save()).toEqual(withStyle(structuredClone(original), { no_fill: "link" }));
  ui.pick(no, "Outline");
  expect(ui.save()).toEqual(original);
});
it.each([false, true])("converts a valid consent question and preserves independent routing (%s)", keepRoute => {
  const node = stored("tick");
  const route = { then: "go_to", go_to: { "*": "lgs_01KZX86X7XNC6FQQQN1N9376SD" } };
  node.props.dyn.after_answer = { ...(keepRoute ? route : {}), message_valid: { text: "Thank you" } };
  node.props.dyn.answer_motion = { ticked: "pop", wrong: "shake" };
  expect(errors(node)).toEqual([]);
  const ui = open("tick", node);
  ui.pick("style/look", "Yes / No buttons");
  const converted = ui.save();
  expect(errors(converted)).toEqual([]);
  expect(converted.props.dyn?.answer_motion).toBeUndefined();
  expect(converted.props.dyn?.after_answer).toEqual(keepRoute ? route : undefined);
});
it("reads the native picked marker and switches to Outline without changing either button's saved style", () => {
  const node = stored("yes");
  node.props.selected_marker = "mark";
  const ui = open("yes", node);
  expect(ui.chosen("style/picked-answer-looks")).toBe("Tick mark");
  ui.pick("style/picked-answer-looks", "Outline");
  const expected = withStyle(structuredClone(node), { picked: "outline" });
  delete expected.props.selected_marker;
  expect(ui.save()).toEqual(expected);
  expect(errors(ui.save())).toEqual([]);
  expect(open("yes", expected).chosen("style/picked-answer-looks")).toBe("Outline");
  const props = expected.props;
  props.yesStyle = { ...props.yesStyle as object, selected_marker: "mark" };
  const html = renderComponent(expected as unknown as LeadgenComponentNode, getFunnelDesign());
  expect(html).toContain('data-binary-yes-marker="mark"');
  expect(html).not.toContain("data-binary-no-marker");
});
it("reads both native media items, stores a type change independently and preserves native image metadata", () => {
  const node = stored("yes");
  node.props.dyn.answer_media = { place: "right", items: { true: { kind: "emoji", emoji: "👍" }, false: { kind: "emoji", emoji: "👎" } } };
  const ui = open("yes", node);
  expect(ui.chosen("content/icon-on-each-answer")).toBe("Emoji");
  ui.pick("content/icon-on-each-answer", "Icon");
  const next = withStyle(structuredClone(node), { media_kind: "icon" });
  expect(ui.save()).toEqual(next);
  expect(open("yes", next).chosen("content/icon-on-each-answer")).toBe("Icon");
  expect(errors(withStyle(structuredClone(node), { media_kind: "video" }))).not.toEqual([]);
  const mixed = stored("yes");
  mixed.props.dyn.answer_media = { place: "left", items: { true: { kind: "icon", icon: "heart" }, false: { kind: "emoji", emoji: "👎" } } };
  const mixedUi = open("yes", mixed);
  expect(mixedUi.field("content/icon-on-each-answer").querySelector("[data-binary-mixed]")?.hidden).toBe(false);
  expect(mixedUi.save()).toEqual(mixed);
});
it("changing only No's media leaves Yes and the stored placement untouched", () => {
  const node = stored("yes");
  const original = { place: "right", size: "m", items: { true: { kind: "emoji", emoji: "✅" }, false: { kind: "emoji", emoji: "❌" } } };
  node.props.dyn.answer_media = original;
  const ui = open("yes", node);
  const noRow = ui.field("content/icon-for-yes-icon-for-no").querySelector('[data-binary-answer="false"]')!;
  const no = noRow.querySelector("[data-binary-emoji]")!;
  expect(no.value).toBe("❌");
  no.value = "🙅";
  no.fire("input");
  const expected = structuredClone(node);
  expected.props.dyn.answer_media = { ...original, items: { ...original.items, false: { kind: "emoji", emoji: "🙅" } } };
  expect(ui.save()).toEqual(expected);
  expect(errors(ui.save())).toEqual([]);
  const preview = withPlainMediaUrls(() => renderComponent(ui.save() as unknown as LeadgenComponentNode, getFunnelDesign()));
  expect(preview).toContain('data-l2-place="right"');
  expect(preview).toContain("🙅");
  expect(preview).toContain("✅");
  const bad = structuredClone(node);
  bad.props.dyn.answer_media = { ...original, items: { false: { kind: "emoji", emoji: "" } } };
  expect(errors(bad)).not.toEqual([]);
});
it("changing icon place keeps both boolean answer values", () => {
  const node = stored("yes");
  const original = { place: "left", items: { false: { kind: "icon", icon: "heart" } } };
  node.props.dyn.answer_media = original;
  const ui = open("yes", node);
  expect(ui.chosen("content/icon-place")).toBe("Left");
  ui.pick("content/icon-place", "Right");
  const expected = structuredClone(node);
  expected.props.dyn.answer_media = { ...original, place: "right" };
  expect(ui.save()).toEqual(expected);
  expect(errors(ui.save())).toEqual([]);
  expected.props.dyn.answer_media = { ...original, place: "top" };
  expect(errors(expected)).not.toEqual([]);
});
it("the consent look draws the stored default on the canvas and removes incompatible links only for buttons", async () => {
  const node = stored("tick");
  node.props.dyn.linked_words = { links: [{ words: "Terms", url: "/terms" }] };
  const ui = open("tick", node);
  expect(ui.chosen("style/look")).toBe("Tick box");
  ui.pick("style/look", "Switch");
  const next = structuredClone(node);
  next.props.dyn.tick_box = { must_tick: true, look: "switch" };
  expect(ui.save()).toEqual(next);
  expect(errors(ui.save())).toEqual([]);
  const canvas = await previewBinary(next);
  expect(canvas.querySelector('[role="switch"]')?.checked).toBe(true);
  expect(canvas.querySelector("[data-l2-link]")?.textContent).toBe("Terms");
  expect(canvas.querySelector('button[data-lg-choice="false"]')!.style.display).toBe("none");
  const reopened = open("tick", next);
  expect(reopened.chosen("style/look")).toBe("Switch");
  reopened.pick("style/look", "Yes / No buttons");
  const converted = reopened.save();
  expect(converted.props.dyn?.tick_box).toBeUndefined();
  expect(converted.props.dyn?.linked_words).toBeUndefined();
  expect(converted.props.yesLabel).toBe(node.props.yesLabel);
  expect(errors(converted)).toEqual([]);
});
it("wraps and unwraps the real Studio consent question and preserves its stored neighbours", () => {
  const node = stored("tick");
  const record = rows.find(row => row.id === 100);
  const content = record ? JSON.parse(record.content_json) : { components: [node] };
  const view: StudioSectionView = {
    public_id: "lgs_01M99FCSMBYCFZ6J00FWK91R1Z", section_name: "Terms", status: "active",
    activity: "Walk", vertical: "Walk", headline_text: "", subheadline_text: null, continue_mode: "button",
    address_validation_enabled: false, content,
  };
  const render = inspectorEngine.renderInspectorV2;
  const scoped = vi.spyOn(inspectorEngine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: ["part-tick-box"] }));
  let html: string;
  try {
    html = renderSectionStudio(view, {
      status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
    }, "", false, 0, false, [], { live: true, sectionPublicId: view.public_id, quoteId: null });
  } finally { scoped.mockRestore(); }
  const document = miniDocument('<html><body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  const island = new Script(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, selected: selectedNode, collect: collectSection };
  }());`).runInNewContext({
    document, window: { location: { search: "?inspector=2" }, addEventListener() {} },
    URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(), fetch: vi.fn(() => new Promise(() => {})),
  }) as { select(id: string): void; selected(): LeadgenComponentNode; collect(): { content_json: string } };
  island.select(node.question_id);
  const field = document.querySelector('[data-insp-control="part-tick-box/style/card-around-it"]')!;
  const before = island.collect().content_json;
  expect(JSON.parse(before)).toEqual(content);
  field.querySelector('[data-binary-card="wrap"]')!.click();
  const wrapped = JSON.parse(island.collect().content_json);
  const index = content.components.findIndex((n: Node) => n.question_id === node.question_id);
  const card = wrapped.components[index];
  expect(card.type).toBe("CardPanel");
  expect(card.children).toEqual([node]);
  expect(validateSectionContent({ components: [card] }).errors).toEqual([]);
  expect(island.selected().question_id).toBe(node.question_id);
  field.querySelector('[data-binary-card="remove"]')!.click();
  expect(island.collect().content_json).toBe(before);
  expect(island.selected().question_id).toBe(node.question_id);
}, 180_000);
it("requests the binary pack only for a configured component and creates no settings from the drawing", () => {
  const ui = open("yes", stored("yes"));
  expect((ui.inspector.seedNewPart("TwoButtonYesNo")?.dyn as Record<string, unknown>)?.binary_look).toBeUndefined();
  const group = dynOptionGroups().find(g => g.key === "binary_look");
  expect(group).toBeDefined();
  const loaded = (dyn?: object) => packsFor({ sections: [{ components: [{ type: "TwoButtonYesNo", ...(dyn && { dyn }) }] }] } as unknown as LeadgenPublicConfig).first;
  expect(loaded()).not.toContain("r6-p02-binary");
  for (const invalid of [{}, null, ["soft"], { yes_fill: "bad" }]) {
    expect(loaded({ binary_look: invalid })).not.toContain("r6-p02-binary");
  }
  expect(loaded({ binary_look: { yes_fill: "soft" } })).toContain("r6-p02-binary");
  expect(group!.validate({ injected: "url(a)" }, stored("yes"))).not.toEqual([]);
});

it("pre-picked Yes / No reads a legacy false, stores only the boolean edit, and clears the stored value on None", () => {
  const node = stored("yes"); node.props.default = false;
  const ui = open("yes", node), control = "content/pre-picked-answer";
  expect(ui.field(control).querySelector("[data-insp-pending-note]")).toBeNull();
  const select = ui.field(control).querySelector("select")!;
  expect(select.querySelectorAll("option").map(o => o.textContent)).toEqual(["None", "Yes", "No"]);
  expect(select.value).toBe("false");
  expect(ui.inspector.seedNewPart("TwoButtonYesNo")).not.toHaveProperty("defaultValue");
  select.value = "true"; select.fire("change");
  const expected = structuredClone(node); delete expected.props.default; expected.props.defaultValue = true;
  expect(ui.save()).toEqual(expected); expect(errors(expected)).toEqual([]);
  const again = open("yes", expected), picker = again.field(control).querySelector("select")!;
  expect(picker.value).toBe("true");
  picker.value = ""; picker.fire("change");
  const cleared = structuredClone(expected); delete cleared.props.defaultValue;
  expect(again.save()).toEqual(cleared);
});

it("pre-picked Yes / No rejects malformed canonical or legacy values at the matching server path", () => {
  const node = stored("yes");
  for (const field of ["defaultValue", "default"]) {
    for (const value of [true, false]) { node.props[field] = value; expect(errors(node)).toEqual([]); }
    for (const value of ["maybe", null, 1, {}, []]) {
      node.props[field] = value;
      expect(errors(node).some(issue => issue.path.endsWith("." + field)), field + " " + JSON.stringify(value)).toBe(true);
    }
    delete node.props[field];
  }
});
