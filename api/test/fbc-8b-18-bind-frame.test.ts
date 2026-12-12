import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { spec, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { renderMediaPickerModal } from "../src/admin/leadgen/quotes-tabs/shared";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { effectiveFrame, validateFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import liveFixtures from "./fixtures/fbc-8a-live-themes.json";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const screen = "theme-frame";
const bg = "background/";
const width = bg + "content-area/width-on-desktop";
const logoLink = "footer/selected-block-logo/link";
const frameId = (suffix: string) => screen + "/" + suffix;
const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/leadgen_funnels.json", import.meta.url);
const funnels: { id: number; frame_config_json: string | null }[] =
  existsSync(copy) || process.env.REQUIRE_LIVE_COPY === "1" ? JSON.parse(readFileSync(copy, "utf8")) : liveFixtures;
// The W0 snapshot also contains stored drafts. Select the eight public-config baseline IDs.
const liveFrames = [12, 15, 18, 25, 28, 30, 37, 38].map(id => {
  const text = funnels.find(row => row.id === id)?.frame_config_json;
  if (!text) throw new Error("Missing live frame F" + id);
  return { id, text };
});

interface Client {
  populate(entry: string, record: object, target: { owner: "frame" }): void;
  collect<T>(record: T): { changed: boolean; record: T };
  collectOwners(): unknown[];
  changes(): { path: string }[];
  on(event: "changes", listener: (changes: { path: string }[]) => void): void;
}
let html: string;
let script: Script;
beforeAll(() => {
  html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [screen] });
  script = new Script(themeScreenClientScript("funnel-theme"));
  // mini-dom uses fire() for its bubbling events. The standalone inspector uses DOM dispatchEvent.
  Object.defineProperty(MiniNode.prototype, "dispatchEvent", {
    configurable: true, value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; },
  });
});
afterAll(() => Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent"));

function inspector(confirm = vi.fn(() => true), fetch?: typeof globalThis.fetch, withMediaPicker = false) {
  const picker = withMediaPicker ? renderTemplatesTabPanel(true, []) + renderMediaPickerModal(false) : "";
  const document = miniDocument('<html><head></head><body><div id="lg-quote-editor"><select id="lg-site-select"><option value="demo">Demo</option></select>' + picker + html + '</div></body></html>');
  const window = { confirm, location: { hash: "" }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {} };
  // The CMS picker commits by changing the thumbnail after closing its modal.
  class ThumbnailObserver {
    private restore?: () => void;
    constructor(private readonly notify: () => void) {}
    observe(node: MiniNode) {
      const set = node.setAttribute;
      node.setAttribute = (name, value) => {
        set.call(node, name, value);
        if (name === "src") queueMicrotask(() => { if (this.restore) this.notify(); });
      };
      this.restore = () => { node.setAttribute = set; };
    }
    disconnect() { this.restore?.(); this.restore = undefined; }
  }
  const context = { document, window, Event, fetch, FormData, setTimeout: window.setTimeout, MutationObserver: ThumbnailObserver };
  if (withMediaPicker) new Script(QUOTE_EDITOR_SCRIPT).runInNewContext(context);
  script.runInNewContext(context);
  const client = (window as typeof window & { __LG_INSPECTOR__: Client }).__LG_INSPECTOR__;
  function field(suffix: string) { return document.querySelector('[data-insp-control="' + frameId(suffix) + '"]')!; }
  function input(suffix: string) { return field(suffix).querySelector("[data-insp-input]")!; }
  function press(suffix: string, caption: string) {
    const button = field(suffix).querySelectorAll("button").find(node => node.textContent === caption)!;
    expect(button, suffix + " / " + caption).toBeDefined();
    expect(button.disabled, caption).toBe(false);
    button.click();
  }
  function edit(suffix: string, value: string) { input(suffix).value = value; input(suffix).fire("input"); }
  return {
    client, document, field, input, press, edit, confirm,
    open: (record: object) => client.populate(screen, record, { owner: "frame" }),
    paths: () => client.changes().map(row => row.path),
  };
}
function valid(record: StoredFrameConfig) {
  const { config, problems } = validateFrameConfig(structuredClone(record));
  expect(problems.filter(p => p.severity === "error")).toEqual([]);
  expect(config).not.toBeNull();
}
function unchanged(client: Client, record: object, text = JSON.stringify(record)) {
  const result = client.collect(record);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(text);
  expect(JSON.stringify(record)).toBe(text);
  expect(client.changes()).toEqual([]);
  expect(client.collectOwners()).toEqual([]);
}

it("accounts for each catalogue control, with only missing storage pending, and passes checks 1–6", () => {
  const ids = allControlsOf([screen]);
  expect(ids).toHaveLength(89);
  // P15 (integrator H2/H3/H4): the footer logo's Link has storage (logo_href) now.
  const pending: string[] = [];
  expect(spec.pending.filter(id => ids.includes(id))).toEqual(pending);
  expect(Object.keys(PENDING_CONTROLS).filter(id => ids.includes(id))).toEqual(pending);
  const bindings = Object.fromEntries(Object.entries(spec.bindings).filter(([id]) => ids.includes(id)));
  const pendingReasons = Object.fromEntries(pending.map(id => [id, spec.pendingReasons![id]!]));
  for (const reason of Object.values(pendingReasons)) expect(reason).toMatch(/^NEEDS: /);
  const claims = Object.entries(bindings).flatMap(([id, binding]) => binding.kind === "widget" ? binding.covers : [id]);
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  expect(checkConformance({
    catalogue: CATALOGUE.filter(entry => entry.id === screen), keys: ALL_KEYS, widgets: inspectorWidgets(),
    specs: [{ lane: "8b", entries: [screen], bindings, pending, pendingReasons }], liveSections: [], liveFunnels: funnels,
  })).toEqual([]);
});

describe("copied live frames in the real screen binder", () => {
  it.each(liveFrames)("populates F$id byte-for-byte and writes one validated desktop width", ({ text }) => {
    const ui = inspector();
    const record: StoredFrameConfig = JSON.parse(text);
    ui.open(record);
    const resolved = effectiveFrame(record).frame;
    expect(ui.input("disclosure/disclosure-text").value).toBe(resolved.disclosure.text);
    expect(ui.input("disclosure/show-the-disclosure").checked).toBe(resolved.disclosure.enabled);
    expect(ui.input("footer/underline-links").checked).toBe(resolved.footer.link_underline === true);
    expect(ui.field("logos/logos-drag-to-reorder").querySelectorAll("[data-bl-item-alt]").map(input => input.value))
      .toEqual(record.brand_logos!.items.map(item => item.alt));
    expect(ui.field("footer/footer-blocks-drag-to-reorder").querySelectorAll("[data-footer-block-type]").map(input => input.value))
      .toEqual(record.footer!.blocks!.map(block => block.type));
    expect(ui.field("disclosure/more-disclosure-entries").querySelectorAll("[data-disc-text]").map(input => input.value))
      .toEqual((record.disclosure?.entries ?? []).map(entry => entry.text));
    for (const [id, binding] of Object.entries(spec.bindings)) {
      if (!id.startsWith(screen + "/") || binding.kind !== "scalar") continue;
      const stored = binding.path.split(".").reduce<unknown>((parent, key) =>
        parent == null ? undefined : (parent as Record<string, unknown>)[key], record);
      if (stored == null) continue;
      const suffix = id.slice(screen.length + 1);
      const mapped = binding.valueMap?.find(item => item.stored === stored);
      if (mapped) expect(ui.field(suffix).querySelector('[aria-pressed="true"]')?.textContent, id).toBe(mapped.option);
      else if (typeof stored === "boolean") expect(ui.input(suffix).checked, id).toBe(stored);
      else expect(ui.input(suffix).value, id).toBe(String(stored));
    }
    unchanged(ui.client, record, text);
    ui.edit(width, "641");
    const result = ui.client.collect(record);
    expect(result.changed).toBe(true);
    expect(ui.paths()).toEqual(["section_slot.max_width_px"]);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify({ ...record, section_slot: { ...record.section_slot, max_width_px: 641 } }));
    expect(JSON.stringify(record)).toBe(text);
    valid(result.record);
  });
});

it("K5 keeps an empty Back label and Arrow only when Page frame is reopened", () => {
  const frame = { version: 1, template: "centered", back: { position: "in_header", style: "icon_text" } };
  const ui = inspector();
  const look = bg + "back-button/look", label = bg + "back-button/label";
  ui.open(frame);
  expect(ui.input(label).value).toBe("Back");
  unchanged(ui.client, frame);
  ui.edit(label, "");
  ui.press(look, "Arrow only");
  const saved = ui.client.collect(frame).record;
  expect(saved.back).toEqual({ position: "in_header", style: "arrow_only", label: "" });
  const reload = inspector();
  reload.open(saved);
  expect(reload.input(label).value).toBe("");
  expect(reload.field(look).querySelector('[aria-pressed="true"]')!.textContent).toBe("Arrow only");
  unchanged(reload.client, saved);
});

it("shows stored custom choices, the fixed alignment and every supported Back position", () => {
  const ui = inspector();
  const record = { back: { style: "old-style", position: "in_card" }, section_slot: { align: "center" }, header: { logo_source: "cms_fallback" } };
  ui.open(record);
  expect(ui.field(bg + "back-button/look").querySelector("[data-insp-custom-kept]")!.textContent).toBe("Custom (kept)");
  expect(ui.field(bg + "background-image").querySelector("[data-frame-stored-details]")!.textContent).toContain("cms_fallback");
  expect(ui.field(bg + "content-area/alignment").querySelector('[aria-pressed="true"]')!.textContent).toBe("Centre");
  for (const option of ui.field(bg + "content-area/alignment").querySelectorAll("[data-insp-option]")) {
    expect(option.hasAttribute("disabled")).toBe(true);
  }
  const where = bg + "back-button/where";
  const positions = ui.field(where).querySelectorAll("[data-insp-option]");
  expect(positions.map(button => button.textContent)).toEqual([
    "In the header, left of the logo", "Under the header, left", "Inside the card", "Below the card", "In the footer", "Beside the progress",
  ]);
  // W3: In the header (back.position in_header) is stored and drawn; every position is available.
  for (const position of positions) expect(position.disabled).toBe(false);
  ui.press(where, "In the header, left of the logo");
  expect(ui.client.collect(record).record).toEqual({ ...record, back: { ...record.back, position: "in_header" } });
  ui.press(where, "Below the card");
  expect(ui.client.collect(record).record).toEqual({ ...record, back: { ...record.back, position: "below_card" } });
});

it("asks before removing the question card and preserves both forms of footer hiding until touched", () => {
  const confirm = vi.fn(() => false);
  const ui = inspector(confirm);
  const record = { section_slot: { card: "card" }, footer: { hide_on_mobile: false }, mobile: { hide_footer: true, logo_size: "s" } } as const;
  ui.open(record);
  const card = bg + "content-area/card-around-the-questions";
  ui.press(card, "None");
  expect(confirm).toHaveBeenCalledOnce();
  unchanged(ui.client, record);
  confirm.mockReturnValue(true);
  ui.press(card, "None");
  const hide = ui.field("footer/hide-the-footer-on-phones").querySelector("[data-footer-hide-mobile]")!;
  expect(hide.checked).toBe(true);
  hide.checked = false; hide.fire("change");
  const result = ui.client.collect(record).record;
  expect(result).toEqual({ section_slot: { card: "bare" }, footer: { hide_on_mobile: false }, mobile: { hide_footer: false, logo_size: "s" } });
  valid(result);
});

it("edits the selected disclosure and creates a valid brand strip from an empty frame", () => {
  const ui = inspector();
  const record: StoredFrameConfig = { disclosure: { entries: [
    { location: "top", mode: "full", text: "First" }, { location: "bottom", mode: "hover", text: "Second", link_label: "Details" },
  ] } };
  ui.open(record);
  const detail = "disclosure/entry-text-selected-row";
  const rows = ui.field("disclosure/more-disclosure-entries").querySelectorAll("[data-frame-select-row]");
  rows[1]!.click();
  expect(ui.input(detail).value).toBe("Second");
  unchanged(ui.client, record);
  ui.edit(detail, "Edited");
  ui.press("logos/layout", "Grid");
  const result = ui.client.collect(record).record;
  expect(result).toEqual({
    disclosure: { entries: [record.disclosure!.entries![0], { ...record.disclosure!.entries![1], text: "Edited" }] },
    brand_logos: { layout: "grid", items: [], enabled: false },
  });
  valid(result);
});

it.each(["background", "brand_logos", "images", "footer"] as const)("uses only a confirmed CMS library pick in %s", async target => {
  const media = vi.fn<typeof fetch>(async url => {
    if (url === "/api/admin/leadgen/frame-template-records") return Response.json({ items: [] });
    expect(url).toBe("/api/admin/media");
    return Response.json({ media: [{ filename: "New image", storage_key: "media/chosen.webp" }] });
  });
  const ui = inspector(undefined, media, true);
  const record = {
    background: { image_media_id: "old-bg.webp" },
    brand_logos: { enabled: true, layout: "row", items: [{ media_id: "old-brand.webp", alt: "Brand" }] },
    footer: { blocks: [{ type: "logo", logo_source: "manual", logo_media_id: "old-logo.webp", logo_alt: "Club" }] },
    images: [{ id: "first", slot: "above_section", media_id: "first.webp", alt: "First" },
      { id: "second", slot: "below_section", media_id: "second.webp", alt: "Second" }],
  } satisfies StoredFrameConfig;
  const expected = structuredClone(record);
  const changes = vi.fn<(paths: { path: string }[]) => void>();
  ui.client.on("changes", changes);
  ui.open(record);
  let open: MiniNode;
  if (target === "background") {
    open = ui.field(bg + "background-image").querySelector("[data-media-choose]")!;
    expect(open.textContent).toBe("Choose from the library");
    expected.background.image_media_id = "media/chosen.webp";
  } else if (target === "footer") {
    open = ui.field("footer/selected-block-logo/logo-image").querySelector('[data-insp-action="Library"]')!;
    expected.footer.blocks[0]!.logo_media_id = "media/chosen.webp";
  } else if (target === "brand_logos") {
    open = ui.field("logos/logos-drag-to-reorder").querySelector("[data-media-choose]")!;
    expected.brand_logos.items[0]!.media_id = "media/chosen.webp";
  } else {
    open = ui.field("logos/images/images-around-the-page").querySelectorAll("[data-media-choose]")[1]!;
    expected.images[1]!.media_id = "media/chosen.webp";
  }
  const picked = () => ui.document.querySelector('[data-media-pick="media/chosen.webp"]');
  open.click();
  await vi.waitFor(() => expect(picked()).not.toBeNull());
  ui.document.getElementById("lg-media-picker-close")!.click();
  unchanged(ui.client, record);
  open.click();
  await vi.waitFor(() => expect(picked()).not.toBeNull());
  picked()!.click();
  const path = { background: "background.image_media_id", footer: "footer.blocks", images: "images", brand_logos: "brand_logos" }[target];
  await vi.waitFor(() => expect(changes.mock.lastCall?.[0].map(item => item.path)).toEqual([path]));
  expect(ui.client.collect(record)).toEqual({ changed: true, record: expected });
  valid(expected);
});

it("clears only the footer font override and keeps a second footer block intact", () => {
  const ui = inspector();
  const record: StoredFrameConfig = { footer: { typography_scope: { size: "s", font_family: "Inter" }, blocks: [
    { type: "heading", html: "About", level: 2 }, { type: "socials", socials: [{ platform: "Example", url: "https://example.test" }] },
  ] } };
  ui.open(record);
  const font = ui.field("footer/font").querySelector("select")!;
  expect(font.value).toBe("Inter");
  font.value = ""; font.fire("change");
  ui.press("footer/selected-block-text-company-details-disclosure-address-headi/heading-level", "4");
  const result = ui.client.collect(record).record;
  expect(result.footer).toEqual({ typography_scope: { size: "s" }, blocks: [
    { type: "heading", html: "About", level: 4 }, record.footer!.blocks![1],
  ] });
  valid(result);
});

it("keeps both selected-block list editors on the same items through an add and a reorder", () => {
  const ui = inspector();
  const record: StoredFrameConfig = { footer: { blocks: [{ type: "list", list_style: "check", items: ["One", "Two"] }, { type: "divider" }] } };
  ui.open(record);
  const long = "footer/selected-block-list/list-items-when-block-type-is-list";
  const short = "footer/selected-block-list/list-items";
  const items = (id: string) => ui.field(id).querySelectorAll("li input");
  expect(items(short).map(input => input.value)).toEqual(["One", "Two"]);
  ui.press(long, "+ Add item");
  unchanged(ui.client, record);
  const added = items(long)[2]!;
  added.value = "Three"; added.fire("input");
  expect(items(short).map(input => input.value)).toEqual(["One", "Two", "Three"]);
  ui.press(short, "Move down");
  expect(items(long).map(input => input.value)).toEqual(["Two", "One", "Three"]);
  const saved = ui.client.collect(record).record;
  expect(saved).toEqual({ footer: { blocks: [{ type: "list", list_style: "check", items: ["Two", "One", "Three"] }, { type: "divider" }] } });
  valid(saved);
});

it("previews without an edit, resets to null on click, then saves a new colour and headline", () => {
  const ui = inspector();
  const record: StoredFrameConfig = { redirect: { headline: "Custom headline", animation: "dots", background_role: "accent" }, back: { label: "Prev" } };
  const actions = "redirect/btns-19";
  ui.open(record);
  for (const [label, mode] of [["Preview banner", "banner"], ["Preview animation only", "animation"]]) {
    ui.press(actions, label!);
    const preview = ui.field(actions).querySelector("iframe") as MiniNode & { srcdoc: string };
    expect(preview.srcdoc).toContain('data-lg-rd-display="' + mode + '"');
    expect(preview.srcdoc).toContain(mode === "banner" ? "Custom headline" : "Sample Partner");
    unchanged(ui.client, record);
  }
  ui.edit("redirect/headline", "Before reset");
  ui.press(actions, "Reset to defaults");
  expect(ui.client.collect(record).record).toEqual({ ...record, redirect: null });
  ui.edit("redirect/headline", "After reset");
  const fill = ui.field("redirect/colours").querySelector('[data-frame-key="redirect.background_role"]')!;
  fill.value = "brand_primary"; fill.fire("change");
  const result = ui.client.collect(record).record;
  expect(result).toEqual({ ...record, redirect: { headline: "After reset", background_role: "brand_primary" } });
  valid(result);
});

it("edits a selected CTA condition and free-text heading level through their catalogue controls", () => {
  const ui = inspector();
  const record: StoredFrameConfig = {
    cta_slots: [{ id: "call", slot: "footer", label: "Call us", tel: "+1234", condition: { when: "__state", op: "eq", value: "CA" } }],
    free_text: [{ id: "terms", slot: "above_section", blocks: [
      { type: "paragraph", html: "First paragraph" }, { type: "heading", html: "Title", level: 3 },
    ] }],
  };
  ui.open(record);
  const condition = ui.field("buttons/show-this-button-when").querySelector("[data-cta-cond-value]")!;
  expect(condition.value).toBe("CA");
  condition.value = "NY"; condition.fire("input");
  ui.field("buttons/free-text/free-text-blocks").querySelectorAll("[data-frame-select-block]")[1]!.click();
  expect(ui.input("buttons/free-text/text-bold-italic-link").value).toBe("Title");
  ui.press("buttons/free-text/heading-level", "4");
  const result = ui.client.collect(record).record;
  expect(result).toEqual({
    cta_slots: [{ ...record.cta_slots![0], condition: { when: "__state", op: "eq", value: "NY" } }],
    free_text: [{ ...record.free_text![0], blocks: [record.free_text![0]!.blocks[0], { type: "heading", html: "Title", level: 4 }] }],
  });
  valid(result);
});

it("loads page choices without an edit and appends the chosen slug to the selected footer block", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ pages: [{ page_type: "legal", slug: "terms", title: "Terms" }] }));
  const ui = inspector(undefined, request);
  const picks = [{ page_type: "legal", slug: "privacy", label: "Privacy" }];
  const record: StoredFrameConfig = { footer: { blocks: [{ type: "link_row", links_source: "picked", picks }] } };
  ui.open(record);
  const picker = "footer/selected-block-link-row/picked-pages";
  ui.press(picker, "Load pages from the preview site");
  expect(request).toHaveBeenCalledWith("/api/admin/leadgen/sites/demo/legal-pages", expect.objectContaining({ credentials: "same-origin" }));
  await vi.waitFor(() => expect(ui.field(picker).querySelector("[data-frame-page-options]")!.textContent).toContain("Terms (/terms)"));
  unchanged(ui.client, record);
  ui.press(picker, "Terms (/terms)");
  const result = ui.client.collect(record).record;
  expect(result.footer?.blocks?.[0]?.picks).toEqual([...picks, { page_type: "legal", slug: "terms", label: "Terms" }]);
  valid(result);
});

it("keeps portrait choices out of the frame and attaches only the CMS result to the selected image", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ storage_key: "portraits/new.webp", media_id: 77 }));
  const ui = inspector(undefined, request);
  const record: StoredFrameConfig = { images: [
    { id: "first", slot: "above_section", media_id: "first.webp", alt: "Keep" },
    { id: "second", slot: "below_section", media_id: "second.webp", alt: "Advisor", tooltip: "Author" },
  ] };
  ui.open(record);
  ui.field("logos/images/images-around-the-page").querySelectorAll("[data-frame-select-row]")[1]!.click();
  ui.press("logos/images/btns-6", "Generate");
  expect(request).not.toHaveBeenCalled();
  expect(ui.input("logos/images/hover-caption").value).toBe("Author");
  ui.press("logos/images/create-a-portrait-with-ai", "Friendly advisor");
  unchanged(ui.client, record);
  ui.press("logos/images/btns-6", "Generate");
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("/api/admin/leadgen/assets/persona-image", expect.objectContaining({
    method: "POST", body: JSON.stringify({ site_id: "demo", persona_key: "friendly_advisor", alt_text: "Advisor" }),
  }));
  const expected = { images: [record.images![0], { ...record.images![1], media_id: "portraits/new.webp" }] };
  await vi.waitFor(() => expect(ui.client.collect(record).record).toEqual(expected));
  valid(ui.client.collect(record).record);
});
