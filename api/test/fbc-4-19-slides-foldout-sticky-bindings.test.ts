import { Script, runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-layout";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { renderSectionStudio, renderStudioSeedData, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { L3_CONTAINER_TYPES } from "../src/public/leadgen/dynamic/l3/options";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";

// X7 (ruling C-30: "+ Value" beside every visitor text box, "It shows as a chip, never as code"): the editor places
// "+ Value", "Format of a value…" and the chip cover right after the box with insertAdjacentElement("afterend"),
// which mini-dom lacks; give the boxes and created elements the browser's method (only "afterend" is used).
function placeAfter(document: MiniDocument): void {
  function insertAdjacentElement(this: MiniNode, position: string, sibling: MiniNode) {
    expect(position).toBe("afterend");
    const parent = this.parentNode!;
    sibling.parentNode?.removeChild(sibling);
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
    sibling.parentNode = parent;
    return sibling;
  }
  for (const box of document.querySelectorAll("input, textarea")) Object.assign(box, { insertAdjacentElement });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement });
}

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const slides = "part-slides", foldout = "part-foldout", sticky = "part-sticky";
const entries = [slides, foldout, sticky];
const ctx = { sectionPublicId: null, quoteId: null, live: true };
const section = { public_id: null, section_name: "Layout", status: "draft" as const, activity: "", vertical: "",
  headline_text: "Questions", subheadline_text: null, continue_mode: "button" as const, address_validation_enabled: false };
const stepped = {
  nav: "tabs", peek: false, mode: "slides", autoplay_s: 3.5, labels: ["One", ""], continue_through: false,
  last_label: "Finish", times: [0.6, 0], transition: "up", transition_s: 0.3, start_s: 0.4,
};
const folded = { single_open: false, open_title: "Close", mode: "collapsible", first_open: true };
const pinned = { to: "bottom_after_first" };
type Fields = Record<string, unknown>;
type Container = typeof L3_CONTAINER_TYPES[number];
function part(type: Container, dyn: Fields, props: Fields = {}) {
  return {
    type, question_id: "container", question_key: "saved_name", props: { ...props, dyn },
    children: [1, 2].map(n => ({
      type: "Stack" as const, question_id: "item_" + n, children: [
        { type: "TextBlock" as const, question_id: "q_" + n, props: { role: "heading", text: "Question " + n } },
        { type: "TextBlock" as const, question_id: "a_" + n, props: { role: "body", text: "Answer " + n } },
      ],
    })),
  };
}
function valid(record: unknown) { expect(validateSectionContent({ components: [record] }).errors).toEqual([]); }
function unexpected(id: string): never { throw new Error("Unexpected binder read of " + id); }

type Group = { populate(node: Part, root: MiniNode): void; collect(node: Part, root: MiniNode): void };
function groupDef(key: string) { return dynInspectorGroups().find(group => group.key === key)!; }
type Inspector = {
  select(node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  changes(): { path: string }[];
  studio: { select(id: string): void; selected(): Part };
};
let panels: string, seeds: string, inspectorScript: Script, studioScript: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2(ctx, { entries: [...entries, "part-older"] });
  inspectorScript = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
  renderSectionStudio({ ...section, content: { components: [] } }, {
    status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0,
  }, "", false, 0, false, [], ctx);
  seeds = renderStudioSeedData();
  const loaders = SECTION_STUDIO_SCRIPT.lastIndexOf("\n  loadComponentPresets();");
  expect(loaders).toBeGreaterThan(0);
  studioScript = new Script(SECTION_STUDIO_SCRIPT.slice(0, loaders) + "\nreturn { inspector: inspectorApi, saveBody: collectSection }; }());");
});

function open(node: Part, entry: string) {
  valid(node);
  const document = miniDocument("<body>" + panels + "</body>");
  const groups: Record<string, Group> = {};
  const scope = { document, window: { addEventListener() {}, __LG_STUDIO_DYN__: {
    _groups: groups, group(id: string, impl: Group) { groups[id] = impl; },
  } } };
  runInNewContext(groupDef("show_as").script, scope);
  const inspector: Inspector = inspectorScript.runInNewContext(scope);
  expect(entryForNode(node)).toBe(entry);
  const original = JSON.stringify(node);
  inspector.select(node);
  const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector("[data-insp-group-error]")?.textContent).toBeUndefined();
  expect(JSON.stringify(node)).toBe(original);
  expect(inspector.changes()).toEqual([]);
  const untouched = inspector.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(original);
  return { inspector, field: (suffix: string) => panel.querySelector('[data-insp-control="' + entry + "/" + suffix + '"]')! };
}

function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.items ? leaves(c.items) : c.t === "note" ? [] : [c]);
}
function claims(bindings: Readonly<Record<string, Binding>>) {
  return Object.entries(bindings).flatMap(([id, binding]) => binding.kind === "widget" ? binding.covers : [id]);
}
it.each(entries)("accounts for every drawing of %s once, with the real shared controls and registered keys", entry => {
  const drawn = leaves(CATALOGUE.find(item => item.id === entry)!.controls);
  const covered = claims(spec.bindings).filter(id => id.startsWith(entry + "/"));
  const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
  expect([...covered, ...pending].sort()).toEqual(drawn.map(control => control.id).sort());
  expect(Object.keys(PENDING_CONTROLS).filter(id => id.startsWith(entry + "/")).sort()).toEqual([...pending].sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
  for (const [id, binding] of Object.entries(std(entry))) expect(spec.bindings[id]).toEqual(binding);
  const document = miniDocument(panels);
  for (const control of drawn) {
    const field = document.querySelector('[data-insp-control="' + control.id + '"]')!;
    expect(field.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"), control.id).toBe(control.tab === "Action" ? /\/(show|hide)-when$/.test(control.id) ? "Show when" : "Content" : control.tab);
    expect(field.hasAttribute("data-insp-pending")).toBe(pending.includes(control.id));
    const b = spec.bindings[control.id];
    if (b?.kind !== "scalar" || b.key.startsWith("existing:")) continue;
    const key = ALL_KEYS.find(k => k.id === b.key)!;
    expect(b.path).toBe(key.path);
    if (key.record.startsWith("part-type:")) expect(b.forTypes).toEqual([key.record.slice("part-type:".length)]);
    else expect(b.owner).toBe(key.record);
  }
});

const modes = [
  { entry: slides, key: "show_as", settings: stepped, suffix: "style/move-between-slides-with", label: "Arrows", prop: "nav", value: "arrows" },
  { entry: foldout, key: "show_as", settings: folded, suffix: "content/title-while-open", label: "Hide answer", prop: "open_title", value: "Hide answer" },
  { entry: sticky, key: "stick", settings: pinned, suffix: "style/stick-to", label: "Top", prop: "to", value: "top" },
];
it.each(L3_CONTAINER_TYPES)("opens the three saved modes on %s and changes only the touched field", type => {
  for (const { entry, key, settings, suffix, label, prop, value } of modes) {
    const dyn = { limit: { max: 3 }, [key]: settings };
    const node = part(type, dyn);
    const { inspector, field } = open(node, entry);
    const state = load(node, { live: true });
    const before = collect(state, spec.bindings, unexpected, unexpected);
    expect(before.changed).toBe(false);
    expect(JSON.stringify(before.record)).toBe(JSON.stringify(node));
    const id = entry + "/" + suffix;
    touch(state, id);
    const expected = part(type, { ...dyn, [key]: { ...settings, [prop]: value } });
    const path = "props.dyn." + key + "." + prop;
    expect(collect(state, spec.bindings, control => { expect(control).toBe(id); return label; }, unexpected))
      .toEqual({ changed: true, paths: [path], record: expected });
    const control = field(suffix);
    if (entry === foldout) {
      const input = control.querySelector("input")!;
      expect(input.value).toBe(folded.open_title);
      input.value = label;
      input.fire("input");
    } else control.querySelector('[data-insp-option="' + label + '"]')!.click();
    expect(inspector.changes().map(change => change.path)).toEqual([path]);
    const result = inspector.collect(node);
    expect(result.changed).toBe(true);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
    valid(result.record);
  }
});

it("keeps the ordinary container routes, gives an explicit display mode precedence over stick, and opens an older part read-only", () => {
  for (const [type, entry] of Object.entries({ Stack: "part-group", Columns: "part-columns", GridContainer: "part-grid", CardPanel: "part-card" })) {
    expect(entryForNode({ type })).toBe(entry);
    expect(entryForNode(part(type as Container, { show_as: folded, stick: pinned }))).toBe(foldout);
    expect(entryForNode(part(type as Container, { show_as: stepped, stick: pinned }))).toBe(slides);
  }
  expect(spec.entries).not.toContain("part-older");
  open({ type: "HeaderBar", question_id: "old_header", props: { back: true, backLabel: "Back", secure: false } }, "part-older");
});

it("reads explicit Dots and removes only nav when the operator chooses the absent option", () => {
  const node = part("Columns", { show_as: { ...stepped, nav: "dots" } });
  const { inspector, field } = open(node, slides);
  const nav = field("style/move-between-slides-with");
  expect(nav.querySelector('[aria-pressed="true"]')?.textContent).toContain("Dots");
  nav.querySelector('[data-insp-option="Dots"]')!.click();
  const { nav: _removed, ...remaining } = stepped;
  const saved = inspector.collect(node);
  expect(saved).toEqual({ changed: true, record: part("Columns", { show_as: remaining }) });
  valid(saved.record);
});

it("edits tab labels as ordered text values and preserves explicit empty labels and unrelated settings", () => {
  const node = part("Stack", { show_as: stepped });
  const { inspector, field } = open(node, slides);
  const labels = field("content/tab-labels-when-moving-with-tabs").querySelectorAll('input[type="text"]');
  expect(labels.map(input => input.value)).toEqual(stepped.labels);
  labels[0]!.value = "First";
  labels[0]!.fire("input");
  expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.show_as.labels"]);
  const saved = inspector.collect(node);
  expect(saved.record).toEqual(part("Stack", { show_as: { ...stepped, labels: ["First", ""] } }));
  valid(saved.record);
});

it("keeps a valid unmatched shadow until the operator edits it, and limits sticky style keys to Stack", () => {
  const node = part("Stack", { stick: pinned }, { padding: "l", shadow: "xl" });
  const { inspector, field } = open(node, sticky);
  const shadow = field("style/shadow");
  expect(shadow.querySelector('[data-insp-custom-kept][aria-pressed="true"]')?.textContent).toBe("Custom (kept)");
  field("style/inner-space").querySelector('[data-insp-option="Small"]')!.click();
  const saved = inspector.collect(node);
  expect(saved.record).toEqual(part("Stack", { stick: pinned }, { padding: "s", shadow: "xl" }));
  valid(saved.record);
  shadow.querySelector('[data-insp-option="Soft"]')!.click();
  expect(inspector.collect(node).record.props?.shadow).toBe("sm");
  for (const type of L3_CONTAINER_TYPES.filter(type => type !== "Stack")) {
    const other = open(part(type, { stick: pinned }), sticky);
    for (const suffix of ["style/shadow", "style/inner-space"]) expect(other.field(suffix).hidden).toBe(true);
  }
});

function classic(key: string, node: Part) {
  const def = groupDef(key);
  const document = miniDocument("<section>" + def.html() + "</section>");
  const root = document.querySelector("section")!;
  const register = vi.fn<(id: string, group: Group) => void>();
  runInNewContext(def.script, { document, window: { __LG_STUDIO_DYN__: { group: register } } });
  const [id, group] = register.mock.calls[0]!;
  expect(id).toBe(key);
  const bytes = JSON.stringify(node);
  group.populate(node, root);
  expect(JSON.stringify(node)).toBe(bytes);
  const save = () => group.collect(node, root);
  save();
  expect(JSON.stringify(node)).toBe(bytes);
  return { root, save, field: (name: string) => root.querySelector("#lg-l3-" + name)! };
}

it.each([
  ["stepped slides", stepped, "last_label", "Done"],
  ["fold-out", folded, "open_title", "Show less"],
  ["continuous slides", { scroll_s: 36, mode: "slides" }, "scroll_s", 60],
] as const)("the classic %s group preserves every accepted sibling on a one-field edit", (_mode, settings, key, value) => {
  const dyn = { limit: { min: 1 }, show_as: settings };
  const node = part("CardPanel", structuredClone(dyn));
  valid(node);
  const ui = classic("show_as", node);
  ui.field(key).value = String(value);
  ui.save();
  ui.save();
  expect(JSON.stringify(node)).toBe(JSON.stringify(part("CardPanel", { ...dyn, show_as: { ...settings, [key]: value } })));
  valid(node);
});

it("drops only incompatible fields when switching modes and retains stepped settings already saved by another editor", () => {
  const node = part("GridContainer", { show_as: stepped, limit: { max: 3 } });
  const ui = classic("show_as", node);
  ui.field("slide_move").value = "scroll";
  ui.save();
  expect(node.props.dyn).toEqual({ show_as: { mode: "slides", scroll_s: 30 }, limit: { max: 3 } });
  valid(node);
  // A later collect of the outgoing group can see settings already edited by the catalogue inspector.
  const outgoing = classic("show_as", node);
  node.props.dyn.show_as = structuredClone(stepped);
  valid(node);
  const bytes = JSON.stringify(node);
  outgoing.field("slide_move").value = "step";
  outgoing.save();
  expect(JSON.stringify(node)).toBe(bytes);
  valid(node);
});

it("preserves untouched stick by identity and edits only the edge on a validator-accepted section", () => {
  const node = part("Stack", { stick: pinned, show_as: folded }, { shadow: "lg", padding: "s", background: "card" });
  valid(node);
  const ui = classic("stick", node);
  expect(node.props.dyn.stick).toBe(pinned);
  // Studio can collect the outgoing group after another editor has already changed the edge.
  node.props.dyn.stick = { to: "bottom" };
  const updated = JSON.stringify(node);
  ui.save();
  expect(JSON.stringify(node)).toBe(updated);
  for (const radio of ui.root.querySelectorAll("input")) radio.checked = radio.value === "top";
  ui.save();
  expect(JSON.stringify(node)).toBe(JSON.stringify(part("Stack", { stick: { to: "top" }, show_as: folded },
    { shadow: "lg", padding: "s", background: "card" })));
  valid(node);
});

it("retains stored extensions on a classic edge or slide edit while their visitor validators are pending", () => {
  const stick = { leave_room: false, to: "bottom", hide: "scrolls_end", arrives: "slides" };
  const show = { space_between_slides: "large", ...stepped, dot_tab_colour: "accent", pause_while_touched: false };
  const node = part("Stack", { stick, show_as: show });
  const pin = classic("stick", node);
  for (const radio of pin.root.querySelectorAll("input")) radio.checked = radio.value === "top";
  pin.save();
  const deck = classic("show_as", node);
  deck.field("nav").value = "arrows";
  deck.save();
  expect(JSON.stringify(node.props.dyn)).toBe(JSON.stringify({ stick: { ...stick, to: "top" }, show_as: { ...show, nav: "arrows" } }));
});

// Run the served V2 Studio island up to its network loaders, with the real component seeds and insertion rules.
function studio(components: Part[], saveButton = true) {
  const view = { ...section, content: { components } };
  // INT-M19 gate fix: 1874574f (L1-29 Save guard) paints the top bar Save, which the served page always renders.
  const document = miniDocument('<html><body><div data-studio-maps-banner data-maps-key-configured="false" hidden role="status"></div><div data-studio-maps-job-risk-banner hidden role="status"></div><script type="application/json" id="lg-section-data">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + '</script>' + (saveButton ? '<button type="button" id="lg-section-save">Save</button>' : "") + '<div id="lg-studio-inspector"></div>' + seeds + panels + "</body></html>");
  placeAfter(document);
  const api: { inspector: Inspector; saveBody(): { content_json: string } } = studioScript.runInNewContext({
    document, window: { document, location: {}, confirm: () => true, addEventListener() {} }, URLSearchParams,
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout() {}, clearTimeout() {}, console: { error: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  });
  return { ...api, document };
}

it("edits, pastes and removes fold-out items with the Studio table and its real insertion and save paths", () => {
  const original = part("CardPanel", { show_as: folded, limit: { max: 3 } });
  const { inspector, document, saveBody } = studio([original]);
  inspector.studio.select(original.question_id);
  const read = () => inspector.collect(inspector.studio.selected()).record;
  expect(JSON.stringify(read())).toBe(JSON.stringify(original));
  expect(saveBody().content_json).toBe(JSON.stringify({ components: [original] }));
  const slot = document.querySelector('[data-insp-covers="part-foldout/content/items"]')!;
  const title = slot.querySelectorAll("textarea").find(input => input.getAttribute("aria-label") === "Title 1")!;
  expect(title.closest("[hidden]")).toBeNull();
  expect(slot.querySelector('[role="radiogroup"]')?.hidden).toBe(true);
  title.value = "Edited question";
  title.fire("input");
  expect(read().children?.[0]?.children?.[0]?.props?.text).toBe("Edited question");
  expect(inspector.changes().map(change => change.path)).toEqual(["children"]);
  expect(saveBody().content_json).toBe(JSON.stringify({ components: [read()] }));
  const paste = slot.querySelector("#lg-l3-fold-pairs")!;
  paste.value = "Third?\tYes";
  paste.fire("input");
  slot.querySelector("[data-fold-paste]")!.click();
  let saved = read();
  expect(saved.children?.[2]?.children?.map(child => child.props?.text)).toEqual(["Third?", "Yes"]);
  expect(saved.children?.[2]?.question_id).toMatch(/^q_/);
  valid(saved);
  expect(saveBody().content_json).toBe(JSON.stringify({ components: [saved] }));
  const lastAnswer = slot.querySelectorAll("textarea").find(input => input.getAttribute("aria-label") === "Opens to 3")!;
  lastAnswer.value = "Saved answer";
  lastAnswer.fire("input");
  slot.querySelectorAll("button").find(button => button.getAttribute("aria-label") === "Remove item 2")!.click();
  saved = read();
  expect(saved.children?.map(item => item.children?.[0]?.props?.text)).toEqual(["Edited question", "Third?"]);
  expect(saved.children?.[1]?.children?.[1]?.props?.text).toBe("Saved answer");
  expect(saved.props).toEqual(original.props);
  valid(saved);
  expect(saveBody().content_json).toBe(JSON.stringify({ components: [saved] }));
});

it("offers stepped controls only on compatible saved slide modes", async () => {
  const scrolling = part("Stack", { show_as: { mode: "slides", scroll_s: 36 } });
  const waiting = { ...part("Columns", { show_as: stepped }), question_id: "waiting" };
  const plain = { ...part("CardPanel", { show_as: { mode: "slides" } }), question_id: "plain" };
  const components = [scrolling, waiting, plain];
  const { inspector, document, saveBody } = studio(components);
  await Promise.resolve();
  const nav = document.querySelector('[data-insp-control="part-slides/style/move-between-slides-with"]')!;
  const peek = document.querySelector('[data-insp-control="part-slides/style/next-slide-peeks-in"]')!;
  const autoplay = document.querySelector('[data-insp-control="part-slides/animation/auto-play-every"]')!;
  for (const [node, hideNav, hidePeek] of [[scrolling, true, true], [waiting, false, true], [plain, false, false]] as const) {
    inspector.studio.select(node.question_id);
    expect(nav.hidden).toBe(hideNav);
    expect(peek.hidden).toBe(hidePeek);
    if (node === plain) expect(autoplay.querySelector("input")?.value).toBe("0");
    const result = inspector.collect(inspector.studio.selected());
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(node));
    expect(saveBody().content_json).toBe(JSON.stringify({ components }));
  }
});

it("mounts the inspector panels without a top-bar Save and the save guard does nothing", () => {
  // INT-M19: installInspectorSaveGuard returns early when the Save button is missing instead of throwing.
  const original = part("CardPanel", { show_as: folded, limit: { max: 3 } });
  let mounted!: ReturnType<typeof studio>;
  expect(() => { mounted = studio([original], false); }).not.toThrow();
  expect(mounted.document.getElementById("lg-section-save")).toBeNull();
  mounted.inspector.studio.select(original.question_id);
  expect(JSON.stringify(mounted.inspector.collect(mounted.inspector.studio.selected()).record)).toBe(JSON.stringify(original));
  expect(mounted.saveBody().content_json).toBe(JSON.stringify({ components: [original] }));
});
