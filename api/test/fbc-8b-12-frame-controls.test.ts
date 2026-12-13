import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/frame";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { renderMediaPickerModal, renderOverrideSwitch } from "../src/admin/leadgen/quotes-tabs/shared";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig, type EffectiveFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { computeCtaVerdict } from "../src/public/leadgen/resolver";
import liveFrames from "./fixtures/fbc-8a-live-themes.json";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const frameWidget = inspectorWidgets().find(widget => widget.id === WIDGET_ID)!;
if (frameWidget.source.kind !== "script") throw new Error("Missing frame widget script");
const widgetSource = frameWidget.source;
const key = (path: string) => '[data-frame-key="' + path + '"]';
const phone = "[data-footer-hide-mobile]";
const level = "[data-ft-block-level]";
const logo = key("header.logo_source");
const logoId = key("header.logo_media_id");
const card = key("section_slot.card");
const items = '[data-frame-list="benefit_bar.items"]';
let tab: string;

// The quote island uses these native element properties when it hydrates and
// clones the server's row templates. Keep the adapters local to this suite.
const elementProperties: PropertyDescriptorMap = {
  firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
  options: { get(this: MiniNode) { return this.querySelectorAll("option"); } },
  type: {
    get(this: MiniNode) { return this.getAttribute("type") ?? ""; },
    set(this: MiniNode, value: string) { this.setAttribute("type", value); },
  },
  dispatchEvent: { value(this: MiniNode, event: Event) { return this.fire(event.type); } },
};
beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  tab = renderTemplatesTabPanel(true, [], false);
  for (const [name, descriptor] of Object.entries(elementProperties)) {
    Object.defineProperty(MiniNode.prototype, name, { configurable: true, ...descriptor });
  }
});
afterAll(() => {
  for (const name of Object.keys(elementProperties)) Reflect.deleteProperty(MiniNode.prototype, name);
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

function valid(record: StoredFrameConfig) {
  const result = validateFrameConfig(structuredClone(record));
  expect(result.problems.filter(problem => problem.severity === "error")).toEqual([]);
  expect(result.config).not.toBeNull();
  return result.config!;
}
function visitor(record: StoredFrameConfig, template?: EffectiveFrameConfig) {
  return miniDocument(renderQuoteFrame({
    frame: effectiveFrame(valid(record), null, null, template).frame,
    effectiveTokens: resolveTokens(getFunnelDesign()), sectionsHtml: "", sectionCount: 2,
    root: { funnelId: "lgf_test", funnelVariantId: "lgn_test", quoteId: "lgq_test", contentVersion: 1 },
    bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  }));
}
function controls(root: MiniNode) {
  function field(selector: string) {
    const node = root.querySelector(selector);
    if (!node) throw new Error("Missing control " + selector);
    return node;
  }
  function edit(selector: string, value: string | boolean) {
    const node = field(selector);
    if (typeof value === "boolean") node.checked = value;
    else node.value = value;
    node.fire("input");
    node.fire("change");
  }
  return { field, edit };
}
interface FrameWidget {
  mount(slot: MiniNode): void;
  populate(record: StoredFrameConfig, slot: MiniNode, ctx: { live: boolean; config: { effective_frame: EffectiveFrameConfig } }): void;
  collect(record: StoredFrameConfig, slot: MiniNode): void;
}
function widget(record: StoredFrameConfig = {}, template?: EffectiveFrameConfig, markup = tab) {
  const document = miniDocument('<div id="lg-quote-editor"><div id="slot">' + markup + "</div>" + renderMediaPickerModal(false) + "</div>");
  const slot = document.getElementById("slot")!;
  const confirm = vi.fn(() => false);
  let impl!: FrameWidget;
  runInNewContext(widgetSource.script, { document, window: { confirm, __LG_INSPECTOR__: {
    widget(_id: string, implementation: FrameWidget) { impl = implementation; },
  } } });
  impl.mount(slot);
  impl.populate(record, slot, { live: true, config: { effective_frame: effectiveFrame(record, null, null, template).frame } });
  return { ...controls(slot), slot, confirm, collect() {
    const result = structuredClone(record);
    impl.collect(result, slot);
    valid(result);
    return result;
  } };
}

// Run both shipped islands. The in-memory transport records the actual Save
// and template draft payloads and supplies the CMS chooser's media response.
function quote(record: StoredFrameConfig = {}, template?: EffectiveFrameConfig, overrides?: StoredFrameConfig) {
  const boot = { funnel_public_id: "funnel", selected_variant: "arm", selected_variant_is_control: !overrides,
    frame: { frame_config: record, effective_frame: effectiveFrame(record, null, null, template).frame }, overrides };
  const markup = '<div id="lg-quote-editor" data-variant-public-id="arm">' + tab + renderMediaPickerModal(false)
    + (overrides ? renderOverrideSwitch("mobile", false) + renderOverrideSwitch("footer", false) : "") + '<button id="lg-variant-save">Save</button></div>'
    + '<script id="lg-quote-data" type="application/json">' + JSON.stringify(boot).replace(/</g, "\\u003c") + "</script>";
  const document = miniDocument("<html><head></head><body>" + markup + "</body></html>");
  const { field, edit } = controls(document.root);
  const frames: StoredFrameConfig[] = [];
  const variants: StoredFrameConfig[] = [];
  const drafts: StoredFrameConfig[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    if (init?.method === "PUT" && url.endsWith("/frame")) frames.push(body.frame_config_json);
    if (init?.method === "PUT" && url.endsWith("/variants/arm")) variants.push(body.frame_overrides_json);
    if (init?.method === "POST" && url.endsWith("/frame-template-records")) drafts.push(body.frame_json);
    return Response.json(url === "/api/admin/media" ? { media: [{ storage_key: "logos/funnel.webp" }] } : {});
  };
  // Deliver thumbnail attribute mutations just as the CMS picker writes them,
  // including on an upload, which need not fire a grid click or a change event.
  class Observer {
    private restore?: () => void;
    constructor(private readonly callback: () => void) {}
    observe(node: MiniNode) {
      const original = node.setAttribute;
      node.setAttribute = (name, value) => {
        original.call(node, name, value);
        if (name === "src") queueMicrotask(() => { if (this.restore) this.callback(); });
      };
      this.restore = () => { node.setAttribute = original; };
    }
    disconnect() { this.restore?.(); this.restore = undefined; }
  }
  const confirm = vi.fn(() => false);
  const window = { Event, confirm, addEventListener() {}, setTimeout: () => 1, clearTimeout() {}, location: { hash: "" } };
  const context = { document, window, fetch, MutationObserver: Observer, setTimeout: window.setTimeout };
  runInNewContext(QUOTE_EDITOR_SCRIPT, context);
  runInNewContext(field('[data-panel="templates"] script').textContent, context);
  return { field, edit, confirm, variants, async save() {
    const count = frames.length;
    field("#lg-variant-save").click();
    await settle();
    const saved = frames[count];
    if (saved) valid(saved);
    return saved;
  }, draft() {
    field("#lg-tpl-new-name").value = "Draft";
    field("#lg-tpl-new-save").click();
    const draft = drafts.at(-1)!;
    valid(draft);
    return draft;
  } };
}

describe("page-frame controls", () => {
  it.each(liveFrames)("opens and saves the stored F$id frame without a write", async live => {
    const raw = live.frame_config_json!;
    const record: StoredFrameConfig = JSON.parse(raw);
    expect(JSON.stringify(widget(record).collect())).toBe(raw);
    expect(await quote(record).save()).toBeUndefined();
  });

  it("asks before removing an effective question card and leaves a cancelled change out of both saves", async () => {
    const applied = effectiveFrame({ section_slot: { card: "card" } }).frame;
    const ui = widget({}, applied);
    const editor = quote({}, applied);
    for (const view of [ui, editor]) {
      expect(view.field(card).value).toBe("card");
      view.edit(card, "bare");
      expect(view.confirm).toHaveBeenCalledTimes(1);
      expect(view.field(card).value).toBe("card");
    }
    expect(ui.collect()).toEqual({});
    expect(await editor.save()).toBeUndefined();
    for (const view of [ui, editor]) {
      view.confirm.mockReturnValue(true);
      view.edit(card, "bare");
    }
    const saved = ui.collect();
    expect(saved.section_slot).toEqual({ card: "bare" });
    expect(await editor.save()).toEqual(saved);
    expect(visitor(saved, applied).querySelector(".lg-frame-slot--bare")).not.toBeNull();
    expect(visitor({}, applied).querySelector(".lg-frame-slot--card")).not.toBeNull();
  });

  it("uses the generic benefit rows and renders their selected icon and text", async () => {
    const ui = widget();
    const editor = quote();
    for (const view of [ui, editor]) {
      view.edit(key("benefit_bar.enabled"), true);
      view.field('[data-add-list-row="benefit_bar.items"]').click();
      view.edit(items + ' [data-list-field="icon"]', "★");
      view.edit(items + ' [data-list-field="text"]', "Free advice");
    }
    const saved = ui.collect();
    expect(saved.benefit_bar).toEqual({ enabled: true, items: [{ icon: "★", text: "Free advice" }] });
    expect(await editor.save()).toEqual(saved);
    expect(editor.draft().benefit_bar).toEqual(saved.benefit_bar);
    const band = visitor(saved).querySelector('[data-frame-region="benefit_bar"]')!;
    expect(band.textContent).toContain("★");
    expect(band.textContent).toContain("Free advice");
  });

  it.each(["funnel", "saved template"])("shows the footer after switching off a %s's legacy phone setting", async owner => {
    const legacy = { mobile: { hide_footer: true } };
    const stored = owner === "funnel" ? legacy : {};
    const applied = owner === "funnel" ? undefined : effectiveFrame(legacy).frame;
    const ui = widget(stored, applied);
    const editor = quote(stored, applied);
    expect(visitor(stored, applied).querySelector(".lg-frame-footer--m-hide")).not.toBeNull();
    for (const view of [ui, editor]) {
      expect(view.field(phone).checked).toBe(true);
      view.edit(phone, false);
    }
    const saved = ui.collect();
    expect(saved.footer).toEqual({ hide_on_mobile: false });
    expect(saved.mobile).toEqual({ hide_footer: false });
    expect(await editor.save()).toEqual(saved);
    const footer = visitor(saved, applied).querySelector('[data-frame-region="footer"]')!;
    expect(footer.classList.contains("lg-frame-footer--m-hide")).toBe(false);
    expect(editor.draft().footer).toEqual(saved.footer);
    expect(editor.draft().mobile).toEqual(saved.mobile);
  });

  it("authors only the footer key for a new phone preference on either surface", async () => {
    const editor = quote();
    for (const markup of [tab, widgetSource.html()]) {
      const ui = widget({}, undefined, markup);
      expect(ui.slot.querySelectorAll(phone)).toHaveLength(1);
      expect(ui.slot.querySelector(key("mobile.hide_footer"))).toBeNull();
      ui.edit(phone, true);
      const saved = ui.collect();
      expect(saved).toEqual({ footer: { hide_on_mobile: true }, version: 1, template: "centered" });
      expect(visitor(saved).querySelector(".lg-frame-footer--m-hide")).not.toBeNull();
      ui.edit(phone, false);
      expect(ui.collect()).toEqual({});
    }
    editor.edit(phone, true);
    expect(await editor.save()).toEqual({ footer: { hide_on_mobile: true }, version: 1, template: "centered" });
  });

  it("routes the phone flags to the funnel and its overriding variant independently", async () => {
    const editor = quote({}, undefined, { mobile: { hide_footer: true } });
    expect(editor.field(phone).checked).toBe(true);
    editor.edit(phone, false);
    expect(await editor.save()).toEqual({ footer: { hide_on_mobile: false }, template: "centered", version: 1 });
    expect(editor.variants).toEqual([{ mobile: { hide_footer: false } }]);
    expect(editor.draft().mobile).toEqual({ hide_footer: false });
  });

  it.each([undefined, false])("leaves an untouched mobile flag of %s alone when showing the footer", async legacy => {
    const record: StoredFrameConfig = { footer: { hide_on_mobile: true } };
    if (legacy !== undefined) record.mobile = { hide_footer: legacy, logo_size: "l" };
    const ui = widget(record);
    const editor = quote(record);
    ui.edit(phone, false);
    editor.edit(phone, false);
    expect(ui.collect()).toEqual({ ...record, footer: { hide_on_mobile: false }, template: "centered", version: 1 });
    expect(await editor.save()).toEqual(ui.collect());
  });

  it("keeps inherited footer blocks out of sibling edits, then saves a real block edit", async () => {
    const applied = effectiveFrame({ footer: { blocks: [{ type: "heading", html: "Terms", level: 3 }] } }).frame;
    const editor = quote({}, applied);
    editor.edit(key("footer.typography_scope.size"), "s");
    expect((await editor.save())?.footer).toEqual({ typography_scope: { size: "s" } });
    expect(editor.draft().footer?.blocks).toBeUndefined();
    editor.edit("[data-footer-block-text]", "Updated terms");
    const saved = (await editor.save())!;
    expect(saved.footer?.blocks).toMatchObject([{ type: "heading", html: "Updated terms", level: 3 }]);
    expect(visitor(saved, applied).querySelector("h3")?.textContent).toBe("Updated terms");
  });

  it("keeps the block list sparse after changing the footer write target", async () => {
    const record: StoredFrameConfig = { footer: { blocks: [{ type: "heading", html: "Terms" }] } };
    const editor = quote(record, undefined, {});
    editor.edit("[data-footer-block-text]", "New terms");
    expect((await editor.save())?.footer?.blocks?.[0]?.html).toBe("New terms");
    editor.edit('[data-override-group="footer"][value="override"]', true);
    editor.edit(phone, true);
    expect(await editor.save()).toBeUndefined();
    expect(editor.variants).toEqual([{ footer: { hide_on_mobile: true } }]);
  });

  it("keeps CMS fallback until a library image is picked and renders the funnel's logo", async () => {
    const record = { header: { logo_source: "cms_fallback" } } as const;
    const ui = widget(record);
    const editor = quote(record);
    for (const view of [ui, editor]) {
      expect(view.field(logo).value).toBe("cms_fallback");
      expect(view.field(logo + ' option[value="manual"]').textContent).toBe("Another image from the Media library");
      view.edit(logo, "manual");
    }
    expect(ui.collect()).toEqual(record);
    editor.field("#lg-media-picker-close").click();
    expect(editor.field(logo).value).toBe("cms_fallback");
    expect(await editor.save()).toBeUndefined();
    ui.field(logoId).closest("[data-media-field]")!.querySelector("[data-media-choose]")!.click();
    ui.field(logoId).value = "logos/funnel.webp";
    editor.edit(logo, "manual");
    await settle();
    editor.field('[data-media-pick="logos/funnel.webp"]').click();
    await settle();
    const saved = ui.collect();
    expect(saved.header).toEqual({ logo_source: "manual", logo_media_id: "logos/funnel.webp" });
    expect(await editor.save()).toEqual(saved);
    expect(editor.draft().header).toEqual(saved.header);
    expect(visitor(saved).querySelector("img.lg-logo-img")?.getAttribute("src")).toMatch(/\/media\/logos\/funnel\.webp$/);
    editor.field(logoId).closest("[data-media-field]")!.querySelector("[data-media-clear]")!.click();
    expect((await editor.save())?.header).toEqual({ logo_source: "site", logo_media_id: null });
  });

  it("can pick the same image a template supplied when switching to a funnel logo", async () => {
    const applied = effectiveFrame({ header: { logo_source: "cms_fallback", logo_media_id: "logos/funnel.webp" } }).frame;
    const editor = quote({}, applied);
    expect(editor.field(logoId).value).toBe("logos/funnel.webp");
    expect(editor.draft().header).toBeUndefined();
    editor.edit(logo, "manual");
    await settle();
    editor.field('[data-media-pick="logos/funnel.webp"]').click();
    await settle();
    expect((await editor.save())?.header).toEqual({ logo_source: "manual", logo_media_id: "logos/funnel.webp" });
  });

  it.each([3, 5, 6])("reopens a level %i heading through the real quote island and edits it without losing the level", async storedLevel => {
    const record: StoredFrameConfig = { free_text: [{ id: "note", slot: "below_section", blocks: [
      { type: "heading", html: "Before", level: storedLevel },
    ] }] };
    const editor = quote(record);
    const ui = widget(record, undefined, widgetSource.html());
    expect(ui.field(level).value).toBe(String(storedLevel));
    expect(ui.field(level).querySelector("option")!.textContent).toBe("As today (heading 2)");
    ui.edit("[data-ft-block-text]", "After");
    expect(ui.collect().free_text![0]!.blocks).toEqual([{ type: "heading", html: "After", level: storedLevel }]);
    expect(editor.field(level).value).toBe(String(storedLevel));
    const options = editor.field(level).querySelectorAll("option");
    expect(options[0]!.textContent).toBe("As today (heading 2)");
    expect(options.map(option => option.value)).toEqual(["", "1", "2", "3", "4", ...(storedLevel > 4 ? [String(storedLevel)] : [])]);
    editor.edit("[data-ft-block-text]", "After");
    const saved = (await editor.save())!;
    expect(saved.free_text?.[0]?.blocks).toEqual([{ type: "heading", html: "After", level: storedLevel }]);
    expect(editor.draft().free_text?.[0]?.blocks).toEqual(saved.free_text?.[0]?.blocks);
    expect(visitor(saved).querySelector("h" + storedLevel)?.textContent).toBe("After");
  });

  it("saves a chosen level, omits a cleared level and ignores it on paragraphs and lists", async () => {
    const record: StoredFrameConfig = { free_text: [{ id: "note", slot: "below_section", blocks: [{ type: "heading", html: "Advice" }] }] };
    const ui = widget(record);
    const editor = quote(record);
    async function assertBlock(expected: object) {
      const saved = ui.collect();
      expect(saved.free_text![0]!.blocks).toEqual([expected]);
      expect((await editor.save())?.free_text?.[0]?.blocks).toEqual([expected]);
      expect(editor.draft().free_text?.[0]?.blocks).toEqual([expected]);
      return visitor(saved);
    }
    for (const view of [ui, editor]) view.edit(level, "3");
    expect((await assertBlock({ type: "heading", html: "Advice", level: 3 })).querySelector("h3")?.textContent).toBe("Advice");
    for (const view of [ui, editor]) view.edit(level, "");
    expect((await assertBlock({ type: "heading", html: "Advice" })).querySelector("h2")?.textContent).toBe("Advice");
    for (const view of [ui, editor]) {
      view.edit(level, "4");
      view.edit("[data-ft-block-type]", "paragraph");
    }
    await assertBlock({ type: "paragraph", html: "Advice" });
    for (const view of [ui, editor]) {
      view.edit("[data-ft-block-type]", "list");
      view.edit("[data-ft-block-items]", "Call\nApply");
    }
    await assertBlock({ type: "list", items: ["Call", "Apply"], style: "unordered" });
  });

  it("describes the live CTA condition and keeps it on the public button", () => {
    const record: StoredFrameConfig = { cta_slots: [{ id: "call", slot: "under_header", label: "Call",
      tel: "+15555550100", condition: { when: "__state", op: "eq", value: "CA" } }] };
    const ui = widget(record);
    const help = ui.field('template[data-tplbox-tpl="cta_slots"]').content!.querySelector("[data-cta-cond-box] .form-help");
    expect(help?.textContent).toMatch(/Show this button when.*live page/);
    ui.edit("[data-cta-cond-value]", "AZ");
    const saved = ui.collect();
    const button = visitor(saved).querySelector('[data-lg-node="call"]')!;
    expect(button.hidden).toBe(true);
    expect(JSON.parse(button.getAttribute("data-lg-cta-condition")!)).toEqual({ when: "__state", op: "eq", value: "AZ" });
    expect(computeCtaVerdict(saved.cta_slots, { __state: "AZ" })).toEqual([button.getAttribute("data-lg-node")]);
    expect(computeCtaVerdict(saved.cta_slots, { __state: "CA" })).toEqual([]);
  });
});
