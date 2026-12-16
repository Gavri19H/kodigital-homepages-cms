import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { popupQuestionOf, spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-motion";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { L3_CONTAINER_TYPES, scratchOption } from "../src/public/leadgen/dynamic/l3/options";
import { dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const scratch = "part-scratch";
const popup = "part-popup";
const text = scratch + "/content/text-on-the-cover";
const colour = scratch + "/style/cover-colour";
const hint = scratch + "/animation/show-a-hand-hint-until-the-first-touch";

function drawnIds(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(c => c.items ? drawnIds(c.items) : c.t === "note" || c.t === "group" ? [] : [c.id]);
}

function claims(bindings: Readonly<Record<string, Binding>>) {
  return new Set(Object.entries(bindings).flatMap(([id, b]) => b.kind === "widget" ? [id, ...b.covers] : [id]));
}

function scratchCard(type: typeof L3_CONTAINER_TYPES[number]) {
  return {
    type, question_id: "gift", question_key: "gift_reveal", layout: { width: { custom_px: 320 } },
    props: { dyn: { scratch: { cover: "accent", text: "Unwrap", hint: true, confetti: true, popup: "gift-details" } } },
    children: [
      { type: "ImageBlock", question_id: "cover", props: { logoMediaId: "pictures/gift.jpg" } },
      { type: "TextBlock", question_id: "message", props: { role: "body", text: "Your gift" } },
    ],
  } satisfies LeadgenComponentNode;
}

interface Inspector {
  select(node: LeadgenComponentNode): void;
  populate(entry: string, record: object, target: { owner: "section" }): void;
  onInput(id: string): void;
  collect<T>(record: T): { changed: boolean; record: T };
  collectOwners(): unknown[];
  changes(): { path: string }[];
}

function editor(entry: string) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: "gift-section" }, { entries: [entry] }));
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: {} });
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  const field = (id: string) => panel.querySelector(`[data-insp-control="${id}"]`)!;
  return { client, panel, field, input: (id: string) => field(id).querySelector("[data-insp-input]")! };
}

it.each([scratch, popup])("accounts for every drawn %s control, its widget coverage and its pending reasons", entry => {
  const ids = drawnIds(CATALOGUE.find(item => item.id === entry)!.controls);
  const bound = [...claims(spec.bindings)].filter(id => id.startsWith(entry + "/"));
  const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
  expect([...bound, ...pending].sort()).toEqual(ids.sort());
  expect(Object.keys(spec.pendingReasons!).filter(id => id.startsWith(entry + "/")).sort()).toEqual([...pending].sort());
  for (const id of pending) expect(spec.pendingReasons![id], id).toMatch(/^NEEDS: /);
  const shared = claims(std(entry));
  if (entry === scratch) {
    for (const id of [...shared, text, colour, hint, scratch + "/content/values-from-answers"]) expect(bound).toContain(id);
  } else {
    // R1: the theme's pop-up time and page behind (K7b-23, K7b-24 back these rows); slice P09 binds every other
    // pop-up row (32/32) on the pop-up section's own store, so nothing stays pending.
    for (const id of [popup + "/animation/page-behind", popup + "/animation/takes", ...shared]) expect(bound).toContain(id);
    expect(pending).toEqual([]);
  }
});

it("checks scalar owners and paths against the real key index and names dependencies for the deferred keys", () => {
  for (const [id, binding] of Object.entries(spec.bindings)) {
    if (!(id.startsWith(scratch + "/") || id.startsWith(popup + "/"))) continue;
    if (binding.kind !== "scalar") continue;
    if (binding.key.startsWith("existing:")) {
      expect(binding.key, id).toBe("existing:" + binding.path);
    } else {
      expect(ALL_KEYS.find(k => k.id === binding.key), id).toMatchObject({ path: binding.path, record: binding.owner });
    }
  }
  const card = scratchCard("Stack");
  for (const [id, value] of [
    ["K6a-34", "text"], ["K6a-35", "tap_flip"], ["K6a-36", "sparkles"], ["K6a-37", "medium"],
    ["K6a-38", 65], ["K6a-39", "fades"], ["K6a-40", "gift_revealed"], ["K6a-42", { do: "price_list", list: "gift" }],
  ] as const) {
    const key = ALL_KEYS.find(k => k.id === id)!;
    expect(key.record).toBe("part");
    expect(key.path).toMatch(/^props\.dyn\.scratch\.\w+$/);
    const setting = { ...card.props.dyn.scratch, [key.path.split(".").at(-1)!]: value };
    const candidate = { ...card, props: { dyn: { scratch: setting } } };
    const control = id === "K6a-42" ? scratch + "/action/when-revealed" : key.backs[0]!;
    if (scratchOption.validate(setting, candidate).length) expect(spec.pending, id).toContain(control);
    if (spec.pending.includes(control)) expect(spec.pendingReasons![control]).toContain(id);
    else {
      const bound = spec.bindings[control]!;
      // Slice P08 edits the reveal actions (K6a-42 and its price list / pop-up) through one widget that owns the path.
      if (bound.kind === "widget") expect(bound.owns, control).toContain(key.path);
      else expect(bound).toMatchObject({ key: id, owner: key.record, path: key.path });
    }
  }
  for (const [id, owner, control] of [
    ["K7b-11", "part", popup + "/style/button-look"],
    ["K7b-23", "theme", popup + "/animation/takes"],
    ["K7b-24", "theme", popup + "/animation/page-behind"],
    ["K7b-25", "quote-area:popups", popup + "/action/if-another-pop-up-is-open"],
    ["K7b-27", "theme", popup + "/style/close-button"],
  ] as const) {
    expect(ALL_KEYS.find(k => k.id === id)?.record).toBe(owner);
    if (id === "K7b-23" || id === "K7b-24") {
      expect(spec.bindings[control]).toMatchObject({ kind: "scalar", key: id, owner, path: ALL_KEYS.find(k => k.id === id)!.path });
    } else if (spec.pending.includes(control)) expect(spec.pendingReasons![control]).toContain(id);
    // Slice P09 binds the remaining rows on the pop-up section's own store (dyn.popup_part) or the pop-up rule row.
    else expect(claims(spec.bindings).has(control), control).toBe(true);
  }
});

it.each(L3_CONTAINER_TYPES)("opens a validated %s Scratch card, keeps its custom width and edits only the cover text", type => {
  const node = scratchCard(type);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  // P07 H1 (integration brief step 22): a saved Columns / Grid "Scratch to reveal" reopens as Columns / Grid, where the
  // catalogue puts its Scratch · settings; r6-P07-layout drives that view. Stack and Card keep the Scratch card part.
  const own = ({ Columns: "part-columns", GridContainer: "part-grid" } as Record<string, string>)[type];
  if (own) { expect(entryForNode(node)).toBe(own); return; }
  expect(entryForNode(node)).toBe(scratch);
  expect(entryForNode({ type })).not.toBe(scratch);
  expect(entryForNode({ type, props: { dyn: { show_as: { mode: "slides" } } } })).not.toBe(scratch);
  const before = JSON.stringify(node);
  const ui = editor(scratch);
  ui.client.select(node);
  expect(ui.panel.hidden).toBe(false);
  expect(ui.input(text).value).toBe("Unwrap");
  expect(ui.input(hint).checked).toBe(true);
  const rowWidth = ui.field(scratch + "/style/more-placement/width-in-its-row");
  expect(rowWidth.querySelector("[data-insp-custom-kept]")).toBeNull();
  expect(rowWidth.querySelectorAll("[data-exact-custom]")).toHaveLength(1);
  expect(rowWidth.querySelector("[data-exact-custom]")?.getAttribute("aria-pressed")).toBe("true");
  expect(rowWidth.querySelector('[data-inline-key="width"]')?.value).toBe("320");
  expect(ui.client.changes()).toEqual([]);
  const untouched = ui.client.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  expect(JSON.stringify(node)).toBe(before);

  ui.input(text).value = "Open your gift";
  ui.input(text).fire("input");
  expect(ui.client.changes().map(c => c.path)).toEqual(["props.dyn.scratch.text"]);
  const saved = ui.client.collect(node);
  const expected = structuredClone(node);
  expected.props.dyn.scratch.text = "Open your gift";
  expect(saved.changed).toBe(true);
  expect(JSON.stringify(saved.record)).toBe(JSON.stringify(expected));
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);

  const reopened = load(saved.record, { live: true });
  touch(reopened, text);
  const cleared = collect(reopened, spec.bindings, id => {
    expect(id).toBe(text);
    return "";
  }, () => { throw new Error("Clearing the cover text collected a widget"); });
  const { text: _removed, ...otherFields } = expected.props.dyn.scratch;
  expect(cleared).toEqual({
    record: { ...expected, props: { dyn: { scratch: otherFields } } },
    changed: true, paths: ["props.dyn.scratch.text"],
  });
  expect(validateSectionContent({ components: [cleared.record] }).errors).toEqual([]);
});

it("keeps the first-picture cover and an explicit false hint until a theme role is picked", () => {
  const node = scratchCard("Stack");
  node.props.dyn.scratch.cover = "picture";
  const stored = { ...node.props.dyn.scratch, hint: false };
  const card = { ...node, props: { dyn: { scratch: stored } } };
  expect(validateSectionContent({ components: [card] }).errors).toEqual([]);
  const ui = editor(scratch);
  ui.client.select(card);
  expect(ui.input(hint).checked).toBe(false);
  expect(ui.client.collect(card)).toEqual({ changed: false, record: card });
  const roles = ui.input(colour);
  expect(roles.querySelectorAll("option[data-insp-colour]").map(o => o.value)).toEqual([...FUNNEL_TOKEN_ROLES]);
  roles.value = "success";
  roles.fire("change");
  expect(ui.client.changes().map(c => c.path)).toEqual(["props.dyn.scratch.cover"]);
  const edited = ui.client.collect(card);
  expect(edited).toEqual({ changed: true, record: { ...card, props: { dyn: { scratch: { ...stored, cover: "success" } } } } });
  expect(validateSectionContent({ components: [edited.record] }).errors).toEqual([]);
});

it("writes only the hint when switched on and restores its absence when the operator switches it back", () => {
  const node = scratchCard("CardPanel");
  const { hint: _hint, ...settings } = node.props.dyn.scratch;
  const card = { ...node, props: { dyn: { scratch: settings } } };
  expect(validateSectionContent({ components: [card] }).errors).toEqual([]);
  const ui = editor(scratch);
  ui.client.select(card);
  const toggle = ui.input(hint);
  expect(toggle.checked).toBe(false);
  toggle.checked = true;
  toggle.fire("change");
  expect(ui.client.changes().map(c => c.path)).toEqual(["props.dyn.scratch.hint"]);
  const saved = ui.client.collect(card);
  expect(saved).toEqual({ changed: true, record: { ...card, props: { dyn: { scratch: { ...settings, hint: true } } } } });
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
  toggle.checked = false;
  toggle.fire("change");
  const restored = ui.client.collect(card);
  expect(restored.changed).toBe(false);
  expect(JSON.stringify(restored.record)).toBe(JSON.stringify(card));
});

it("opens a validated pop-up as a section and keeps its nested question and other owner records untouched", () => {
  ensureDynamicRegistered();
  const question = {
    type: "ButtonAnswerGroup", question_id: "exercise", internal_field: "hard_to_stick", question_key: "routine",
    choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }],
  } satisfies LeadgenComponentNode;
  const section = {
    public_id: "popup", display_mode: "popup",
    content: { components: [{ type: "Stack", question_id: "group", children: [question] } satisfies LeadgenComponentNode] },
  };
  expect(dynSectionFields().find(f => f.key === "display_mode")!.validate(section.display_mode)).toEqual([]);
  expect(validateSectionContent(section.content).errors).toEqual([]);
  expect(popupQuestionOf(section.content)).toEqual({ qid: question.question_id, type: question.type });
  expect(entryForNode(question)).toBe("part-choice");
  expect(Object.values(typeMap)).not.toContain(popup);
  const before = JSON.stringify(section);
  const ui = editor(popup);
  ui.client.populate(popup, section, { owner: "section" });
  expect(ui.panel.hidden).toBe(false);
  for (const id of spec.pending.filter(id => id.startsWith(popup + "/"))) {
    expect(ui.field(id).hasAttribute("data-insp-pending"), id).toBe(true);
    ui.client.onInput(id);
  }
  const saved = ui.client.collect(section);
  expect(saved.changed).toBe(false);
  expect(JSON.stringify(saved.record)).toBe(before);
  expect(JSON.stringify(section)).toBe(before);
  expect(ui.client.changes()).toEqual([]);
  expect(ui.client.collectOwners()).toEqual([]);
});
