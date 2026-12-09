import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { collect as bind, load, touch } from "../src/admin/leadgen/inspector/binder";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/frame";
import { renderMediaPickerModal } from "../src/admin/leadgen/quotes-tabs/shared";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { effectiveFrame, FRAME_TEMPLATES, validateFrameConfig, type EffectiveFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import liveFunnels from "./fixtures/fbc-8a-live-themes.json";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const def = inspectorWidgets().find(widget => widget.id === WIDGET_ID)!;
if (def.source.kind !== "script") throw new Error("The frame widget must provide its client script.");
const source = def.source;
let tab: string;
beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  tab = renderTemplatesTabPanel(true, []);
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});
type Context = { owner: "part"; live: boolean; controlId: string; config?: { effective_frame: EffectiveFrameConfig } };
interface FrameWidget {
  mount(slot: MiniNode, ctx: Context): void;
  populate(record: StoredFrameConfig, slot: MiniNode, ctx: Context): void;
  collect(scratch: StoredFrameConfig, slot: MiniNode, ctx: Context): void;
}

function valid(record: StoredFrameConfig) {
  // The real validator also sanitizes HTML on its argument at the storage boundary.
  const result = validateFrameConfig(structuredClone(record));
  expect(result.problems.filter(p => p.severity === "error")).toEqual([]);
  expect(result.config).not.toBeNull();
}

function page(record: StoredFrameConfig, options: {
  standalone?: boolean; beforePopulate?: (slot: MiniNode) => void;
  bindingFrame?: EffectiveFrameConfig; served?: EffectiveFrameConfig;
} = {}) {
  const boot = { frame: { effective_frame: options.served ?? effectiveFrame(record).frame, frame_config: record } };
  const markup = options.standalone ? source.html() : tab + renderMediaPickerModal(false);
  const document = miniDocument(`<div data-insp-widget-slot="frame"${options.standalone ? "" : ' id="lg-quote-editor"'}>${markup}</div>
    <script id="lg-quote-data" type="application/json">${JSON.stringify(boot).replace(/</g, "\\u003c")}</script>`);
  const slot = document.querySelector('[data-insp-widget-slot="frame"]')!;
  let widget!: FrameWidget;
  const onInput = vi.fn();
  runInNewContext(source.script, { document, window: { __LG_INSPECTOR__: {
    widget(id: string, impl: FrameWidget) { expect(id).toBe("frame"); widget = impl; }, onInput,
  } } });
  const ctx: Context = { owner: "part", live: true, controlId: "frame-control" };
  if (options.bindingFrame) ctx.config = { effective_frame: options.bindingFrame };
  widget.mount(slot, ctx);
  options.beforePopulate?.(slot);
  widget.populate(record, slot, ctx);
  function field(selector: string) {
    const node = slot.querySelector(selector);
    if (!node) throw new Error("Missing control " + selector);
    return node;
  }
  function edit(selector: string, value: string | boolean) {
    const node = field(selector);
    if (typeof value === "boolean") node.checked = value;
    else node.value = value;
    node.fire("change");
  }
  function collected() {
    const scratch = structuredClone(record);
    widget.collect(scratch, slot, ctx);
    valid(scratch);
    return scratch;
  }
  return { field, edit, slot, ctx, widget, onInput, collected };
}
const key = (path: string) => `[data-frame-key="${path}"]`;
const box = (path: string) => `[data-tplbox-list="${path}"]`;
const radio = (path: string, value: string) => `input${key(path)}[value="${value}"]`;

describe("the frame inspector widget", () => {
  it.each(liveFunnels)("opens F$id from the live copy with identical stored JSON and effective frame", live => {
    const raw = live.frame_config_json!;
    const record: StoredFrameConfig = JSON.parse(raw);
    const ui = page(record);
    const effective = effectiveFrame(record);
    const style = ui.field(radio("progress.style", effective.frame.progress.style));
    expect(style.checked).toBe(true);
    expect(style.closest("label")!.classList.contains("active")).toBe(true);
    if (live.id === 18) {
      expect(style.closest("label")!.textContent).toContain("Numbered");
      expect(ui.field("#lg-tpl-progress-numbered-note").classList.contains("lg-hidden")).toBe(false);
    }
    expect(ui.field(key("header.logo_size")).value).toBe(effective.frame.header.logo_size);
    expect(ui.field(key("disclosure.enabled")).checked).toBe(effective.frame.disclosure.enabled);
    expect(ui.field(key("disclosure.text")).value).toBe(effective.frame.disclosure.text);
    expect(ui.field('[data-role-strip="progress.color_role"] [aria-pressed="true"]').getAttribute("data-role-pick"))
      .toBe(effective.frame.progress.color_role);
    expect(ui.slot.querySelectorAll(box("footer.blocks") + " [data-footer-block-type]").map(el => el.value))
      .toEqual(record.footer!.blocks!.map(block => block.type));
    expect(ui.slot.querySelectorAll(box("brand_logos.items") + " [data-bl-item-alt]").map(el => el.value))
      .toEqual(record.brand_logos!.items.map(item => item.alt));
    expect(ui.field("[data-bl-layout]").value).toBe(record.brand_logos!.layout);
    expect(ui.slot.querySelectorAll(box("disclosure.entries") + " [data-disc-text]").map(el => el.value))
      .toEqual(record.disclosure!.entries?.map(entry => entry.text) ?? []);
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(JSON.stringify(record)).toBe(raw);
    const saved = ui.collected();
    expect(JSON.stringify(saved)).toBe(raw);
    expect(effectiveFrame(saved)).toEqual(effective);
  });

  it("keeps an unlisted progress chip and logo option visible until a real choice replaces each", () => {
    const record = { header: { logo_source: "cms_fallback" }, progress: { style: "numbered" } } as const;
    const ui = page(record, { beforePopulate(slot) {
      const numbered = slot.querySelector(radio("progress.style", "numbered"))!.closest("label")!;
      numbered.parentNode!.removeChild(numbered);
      const fallback = slot.querySelector(key("header.logo_source") + ' option[value="cms_fallback"]')!;
      fallback.parentNode!.removeChild(fallback);
    } });
    expect(ui.field('[data-frame-kept="progress.style"]').textContent).toBe("Numbered");
    const logo = ui.field(key("header.logo_source"));
    expect(logo.value).toBe("cms_fallback");
    expect(logo.querySelector("[data-frame-kept]")!.textContent).toContain("Custom (kept)");
    expect(ui.collected()).toEqual(record);
    ui.edit(radio("progress.style", "dots"), true);
    expect(ui.collected()).toEqual({ ...record, progress: { style: "dots" }, template: "centered", version: 1 });
    expect(ui.slot.querySelector('[data-frame-kept="progress.style"]')).toBeNull();
    expect(logo.value).toBe("cms_fallback");
    ui.edit(key("header.logo_source"), "site");
    expect(logo.querySelector("[data-frame-kept]")).toBeNull();
    expect(ui.collected().header).toEqual({ logo_source: "site" });
  });

  it("uses the binding projection for an applied template and ignores untouched or reverted display defaults", () => {
    const stored = { back: { label: "Previous" } };
    const applied = structuredClone(FRAME_TEMPLATES.minimal.defaults);
    applied.header.logo_size = "l";
    const effective = effectiveFrame(stored, null, null, applied).frame;
    const ui = page(stored, { bindingFrame: effective });
    expect(ui.field(key("header.logo_size")).value).toBe("l");
    expect(ui.field(key("footer.enabled")).checked).toBe(false);
    ui.edit(key("header.logo_size"), "m");
    ui.edit(key("header.logo_size"), "l");
    ui.edit(key("footer.enabled"), false);
    ui.field(key("disclosure.text")).value = "programmatic";
    expect(ui.collected()).toEqual(stored);
    ui.edit(key("back.label"), "");
    expect(ui.collected()).toEqual({ back: { label: "" }, version: 1, template: "minimal" });
    ui.edit(key("back.label"), "Previous");
    expect(ui.collected()).toEqual(stored);
  });

  it("tracks checkbox, role, media and text edits independently through the real binder", () => {
    const stored = { footer: { link_separator: " | ", link_underline: true }, redirect: null };
    const ui = page(stored);
    const binder = load(stored, { live: true });
    const bindings = { anchor: { kind: "widget", covers: ["anchor"], widget: def.id, owns: def.owns } } as const;
    const read = () => bind(binder, bindings, () => undefined, (_id, scratch) => {
      ui.widget.collect(scratch as StoredFrameConfig, ui.slot, ui.ctx);
    });
    expect(read()).toMatchObject({ record: stored, changed: false, paths: [] });
    expect(ui.field(key("redirect.badge_on")).checked).toBe(true);
    ui.edit(key("redirect.badge_on"), false);
    ui.edit(key("footer.link_separator"), "");
    ui.field('[data-role-pick-for="progress.color_role"][data-role-pick="accent"]').click();
    const media = ui.field(key("background.image_media_id"));
    media.closest("[data-media-field]")!.querySelector("[data-media-choose]")!.click();
    media.value = "uploads/background.webp"; // The quote picker writes directly, without a native change event.
    touch(binder, "anchor");
    const result = read();
    expect(result.record).toEqual({
      footer: { link_separator: null, link_underline: true }, redirect: { badge_on: false },
      progress: { color_role: "accent" }, background: { image_media_id: media.value }, template: "centered", version: 1,
    });
    expect(ui.onInput).toHaveBeenCalledWith(ui.ctx.controlId);
    valid(result.record as StoredFrameConfig);
  });

  it("keeps the original style across the progress visibility switch and drops the reverted edit", () => {
    const record = { progress: { style: "numbered" } };
    const ui = page(record);
    ui.edit("#lg-tpl-progress-show-checkbox", false);
    expect(ui.field(radio("progress.style", "hidden")).checked).toBe(true);
    expect(ui.collected().progress).toEqual({ style: "hidden" });
    ui.edit("#lg-tpl-progress-show-checkbox", true);
    expect(ui.field(radio("progress.style", "numbered")).checked).toBe(true);
    expect(ui.collected()).toEqual(record);
  });

  it("opens a registered progress style and switches between its real Templates slots with a single frame edit", () => {
    const record = { progress: { style: "dyn_sections", sticky: true } };
    const ui = page(record);
    expect(ui.field(radio("progress.style", "dyn_sections")).checked).toBe(true);
    expect(ui.field('[data-dyn-progress-controls="dyn_sections"]').hidden).toBe(false);
    expect(ui.collected()).toEqual(record);
    ui.edit(radio("progress.style", "dyn_counter"), true);
    expect(ui.field('[data-dyn-progress-controls="dyn_sections"]').hidden).toBe(true);
    expect(ui.field('[data-dyn-progress-controls="dyn_counter"]').hidden).toBe(false);
    expect(ui.collected()).toEqual({ progress: { style: "dyn_counter", sticky: true }, template: "centered", version: 1 });
  });

  it("replaces only the edited list, retaining sparse siblings and the IDs and conditions of its rows", () => {
    const cta = { id: "call", slot: "header_right", label: "Call now", tel: "+15550123",
      condition: { when: "__hour", op: "in", values: [9, 12] } } as const;
    const record: StoredFrameConfig = {
      header: { logo_align: "right" }, cta_slots: [{ ...cta, condition: { ...cta.condition, values: [9, 12] } }],
      free_text: [{ id: "note", slot: "below_section", blocks: [{ type: "heading", level: 5, text: "Terms" }] }],
    };
    const ui = page(record);
    const selector = box("cta_slots") + " [data-cta-label]";
    expect(ui.field(box("free_text") + " [data-ft-block-text]").value).toBe("Terms");
    ui.edit(selector, "Speak to us");
    expect(ui.collected()).toEqual({ ...record, cta_slots: [{ ...cta, label: "Speak to us" }], template: "centered", version: 1 });
    ui.edit(selector, "Call now");
    expect(ui.collected()).toEqual(record);
    ui.field('[data-tplbox-add="cta_slots"]').click();
    expect(ui.collected()).toEqual(record); // A blank CTA has neither a phone number nor a link.
    const rows = ui.slot.querySelectorAll("[data-cta-row]");
    rows[1]!.querySelector("[data-cta-label]")!.value = "Details";
    rows[1]!.querySelector("[data-cta-label]")!.fire("input");
    rows[1]!.querySelector("[data-cta-href]")!.value = "/details";
    rows[1]!.querySelector("[data-cta-href]")!.fire("change");
    expect(ui.collected().cta_slots).toEqual([cta, { slot: "header_right", label: "Details", href: "/details", align: "left" }]);
    rows[1]!.querySelector("[data-cta-up]")!.click();
    expect(ui.collected().cta_slots?.[1]).toEqual(cta);
    rows[1]!.querySelector("[data-cta-remove]")!.click();
    expect(ui.collected()).toEqual(record);
  });

  it("edits one inherited footer row while keeping rich text, block types, links and the template itself", () => {
    const stored = { footer: { link_underline: true } };
    const applied = structuredClone(FRAME_TEMPLATES["header-footer"].defaults);
    applied.footer.blocks = [
      { type: "about_paragraph", html: "<strong>Terms</strong>", text: "Terms" },
      { type: "divider" }, { type: "heading", level: 4, html: "Links" },
      { type: "link_row", links_source: "picked", picks: [{ page_type: "legal", slug: "privacy", label: "Privacy" }] },
      { type: "socials", socials: [{ platform: "Example", url: "https://example.test" }] },
    ];
    const ui = page(stored, { served: effectiveFrame(stored, null, null, applied).frame });
    const rows = ui.slot.querySelectorAll(box("footer.blocks") + " [data-footer-block-row]");
    expect(rows).toHaveLength(5);
    expect(rows[3]!.querySelector("[data-footer-pick-slug]")!.value).toBe("privacy");
    expect(ui.collected()).toEqual(stored);
    ui.edit(box("footer.blocks") + " [data-footer-block-text]", "<strong>Updated terms</strong>");
    expect(ui.collected()).toEqual({ template: "header-footer", version: 1, footer: { link_underline: true, blocks: [
      { type: "about_paragraph", html: "<strong>Updated terms</strong>", text: "Updated terms" }, ...applied.footer.blocks.slice(1),
    ] } });
    expect(applied.footer.blocks[0]!.text).toBe("Terms");
  });

  it("changes brand-logo items, strip targeting, and disclosure entries without materializing optional settings", () => {
    const record: StoredFrameConfig = {
      brand_logos: { enabled: true, items: [{ media_id: "logo/1", alt: "One" }], layout: "row",
        pages: { mode: "range", from: 1, to: 3 } },
      disclosure: { text: "Footer note", entries: [{ location: "top", mode: "full", text: "Message" }] },
    };
    const ui = page(record);
    ui.edit("[data-bl-item-alt]", "Updated logo");
    expect(ui.collected()).toEqual({ ...record, brand_logos: { ...record.brand_logos, items: [{ media_id: "logo/1", alt: "Updated logo" }] },
      template: "centered", version: 1 });
    ui.edit('[data-tplbox-panel="brand_logos"] [data-pt-mode]', "all");
    ui.edit(box("disclosure.entries") + " [data-disc-text]", "New message");
    expect(ui.collected()).toEqual({ brand_logos: { enabled: true, items: [{ media_id: "logo/1", alt: "Updated logo" }], layout: "row" },
      disclosure: { text: "Footer note", entries: [{ location: "top", mode: "full", text: "New message" }] },
      template: "centered", version: 1 });
  });

  it("creates a valid brand-logos group from its first edit and keeps the other frame groups absent", () => {
    const ui = page({});
    ui.edit("[data-bl-layout]", "grid");
    expect(ui.collected()).toEqual({ brand_logos: { enabled: false, layout: "grid", items: [] }, template: "centered", version: 1 });
    ui.edit("[data-bl-layout]", "row");
    expect(ui.collected()).toEqual({});
  });

  it("shows inherited strip targeting and applies an explicit change to every page", () => {
    const applied = structuredClone(FRAME_TEMPLATES.centered.defaults);
    applied.brand_logos = { enabled: true, layout: "row", items: [], pages: { mode: "range", from: 2, to: 4 } };
    const ui = page({}, { bindingFrame: effectiveFrame({}, null, null, applied).frame });
    const mode = '[data-tplbox-panel="brand_logos"] [data-pt-mode]';
    expect(ui.field(mode).value).toBe("range");
    expect(ui.collected()).toEqual({});
    ui.edit(mode, "all");
    const saved = ui.collected();
    expect(saved.brand_logos).toEqual({ enabled: true, layout: "row", items: [], pages: { mode: "all" } });
    expect(effectiveFrame(saved, null, null, applied).frame.brand_logos?.pages?.mode).toBe("all");
  });

  it("edits image targeting and nested free-text blocks without rebuilding either row from defaults", () => {
    const record: StoredFrameConfig = {
      images: [{ id: "photo", media_id: "photos/hero.webp", alt: "Hero", slot: "above_header", pages: { mode: "list", pages: [1, 3] } }],
      free_text: [{ id: "note", slot: "below_section", blocks: [{ type: "list", style: "check", items: ["One", "Two"] }] }],
    };
    const ui = page(record);
    expect(ui.field(box("images") + ' [data-list-field="media_id"]').value).toBe("photos/hero.webp");
    expect(ui.field(box("images") + " [data-pt-list]").value).toBe("1, 3");
    ui.edit(box("images") + " [data-pt-list]", "2, 5");
    ui.edit("[data-ft-block-items]", "Two\nThree");
    expect(ui.collected()).toEqual({ template: "centered", version: 1,
      images: [{ ...record.images![0], pages: { mode: "list", pages: [2, 5] } }],
      free_text: [{ ...record.free_text![0], blocks: [{ type: "list", style: "check", items: ["Two", "Three"] }] }],
    });
  });

  it("keeps a stored typography sibling when the last drawn override is cleared, and updates a legacy text block", () => {
    const record: StoredFrameConfig = { free_text: [{
      id: "terms", slot: "below_section", typography: { size: "m", align: "right" },
      blocks: [{ type: "heading", text: "Terms", level: 4 }, { type: "paragraph", text: "Original" }],
    }] };
    const ui = page(record);
    ui.edit("[data-ft-typo-size]", "");
    ui.edit("[data-ft-block-text]", "New heading");
    expect(ui.collected()).toEqual({
      template: "centered", version: 1, free_text: [{
        id: "terms", slot: "below_section", typography: { align: "right" },
        blocks: [{ type: "heading", level: 4, html: "New heading" }, { type: "paragraph", text: "Original" }],
      }],
    });
  });

  it("collects a media pick only for the armed row and keeps its sibling and the live frame sparse", () => {
    const record: StoredFrameConfig = { images: [
      { id: "a", alt: "One", slot: "below_section", media_id: "old" },
      { id: "b", alt: "Two", slot: "above_section", media_id: "keep" },
    ] };
    const ui = page(record);
    const fields = ui.slot.querySelectorAll(box("images") + ' [data-list-field="media_id"]');
    const choose = fields[0]!.closest("[data-media-field]")!.querySelector("[data-media-choose]")!;
    expect(choose.hidden).toBe(false);
    choose.click();
    expect(ui.collected()).toEqual(record);
    fields[1]!.value = "unrelated DOM update";
    fields[0]!.value = "selected.webp";
    expect(ui.collected()).toEqual({ template: "centered", version: 1, images: [
      { ...record.images![0], media_id: "selected.webp" }, record.images![1],
    ] });
  });

  it("draws the slot's own controls and clears previous edits and kept values when another funnel opens", () => {
    const first: StoredFrameConfig = {
      mobile: { logo_size: "l" }, section_slot: { padding: "s" },
      benefit_bar: { items: [{ icon: "older-icon", text: "First benefit" }] },
      trust_strip: { logos: [{ media_id: "trust/1", alt: "Trusted" }] },
    };
    const ui = page(first, { standalone: true });
    expect(ui.field(key("section_slot.padding")).value).toBe("s");
    expect(ui.field(key("mobile.logo_size")).value).toBe("l");
    expect(ui.field(box("benefit_bar.items") + ' [data-list-field="icon"]').value).toBe("older-icon");
    ui.edit(box("trust_strip.logos") + ' [data-list-field="alt"]', "New description");
    expect(ui.collected()).toEqual({ ...first, trust_strip: { logos: [{ media_id: "trust/1", alt: "New description" }] },
      template: "centered", version: 1 });
    const second = { template: "minimal", progress: { style: "numbered" } } as const;
    ui.widget.populate(second, ui.slot, { ...ui.ctx, config: { effective_frame: effectiveFrame(second).frame } });
    expect(ui.field(key("progress.style")).value).toBe("numbered");
    expect(ui.field(key("footer.enabled")).checked).toBe(false);
    expect(ui.field(box("trust_strip.logos")).children).toHaveLength(0);
    const scratch = structuredClone(second);
    ui.widget.collect(scratch, ui.slot, ui.ctx);
    expect(scratch).toEqual(second);
    valid(scratch);
  });
});
