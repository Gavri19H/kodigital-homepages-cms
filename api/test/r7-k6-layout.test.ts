import { readFileSync } from "node:fs";
import { Script, runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { DYN_ANSWER_PAGE_CSS } from "../src/public/leadgen/designs/theme-dyn";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
const sections = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
function section(id: number) {
  const row = sections.find((r: { id: number }) => r.id === id);
  return { ...row, content: JSON.parse(row.content_json), address_validation_enabled: !!row.address_validation_enabled };
}
function part(id: number, type: string, index = 0): Part {
  return section(id).content.components.filter((p: Part) => p.type === type)[index];
}
const design = getFunnelDesign("default");
const context = { picture_branding: null, headline_text: "", subheadline_text: null };
function draw(node: Part) {
  const html = renderSectionComponents([node], design, context);
  const canvas = studioCanvasDocument({ components: [node] }, design, context);
  return { html, canvas };
}

let panel: string, script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  panel = renderInspectorV2({ sectionPublicId: section(108).public_id, quoteId: 16, live: true },
    { entries: ["part-group", "part-card", "part-columns", "part-picture"] });
  script = new Script([dynInspectorGroups().find(g => g.key === "card_colour")!.script,
    inspectorClientScript(), "window.__LG_INSPECTOR__"].join("\n"));
});
function open(node: Part, entry: string) {
  const document = miniDocument("<body>" + panel + "</body>");
  const groups: Record<string, unknown> = {};
  const window = { __LG_STUDIO_DYN__: { _groups: groups, group(key: string, impl: unknown) { groups[key] = impl; } } };
  const api = script.runInNewContext({ document, window, Event, URL, selectedNode: () => node,
    MutationObserver: class { observe() {} }, fetch: async () => Response.json({ items: [], choices: {}, groups: [] }) });
  api.select(node);
  expect(api.collect(node)).toMatchObject({ changed: false, record: node });
  expect(api.canSave()).toBe(false);
  const field = (name: string) => document.querySelector('[data-insp-control="part-' + entry + '/style/' + name + '"]')!;
  const pick = (name: string, option: string) => field(name).querySelector('[data-insp-option="' + option + '"]')!.click();
  const pixels = (axis: string) => field(axis).querySelector('[data-inline-key="' + axis + '"]')!;
  function desktop() {
    field("height").querySelectorAll("button").find(b => b.textContent === "Desktop")!.click();
    return field("height").querySelector('[data-inline-key="heightDesktop"]')!;
  }
  function set(axis: string, value: number) {
    if (!pixels(axis)) field(axis).querySelector("[data-exact-custom]")!.click();
    pixels(axis).value = String(value);
    pixels(axis).fire("input");
  }
  function save(): Part {
    const { record, changed } = api.collect(node);
    expect(changed).toBe(true);
    expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
    return JSON.parse(JSON.stringify(record));
  }
  return { field, pick, pixels, set, save, desktop };
}

it("A12 keeps the Walk P2 percentage and sentence in a single phone row only when requested", () => {
  const group = part(113, "Stack");
  const ui = open(group, "group");
  ui.pick("direction", "Side by side");
  expect(draw(ui.save()).html).not.toContain("nowrap");
  ui.pick("on-phones", "Keep side by side");
  const kept = ui.save();
  expect(kept.props).toMatchObject({ direction: "horizontal", mobile: "keep" });
  for (const render of Object.values(draw(kept))) expect(render).toContain("flex-flow:row nowrap");
  const again = open(kept, "group");
  again.pick("on-phones", "Stack");
  expect(draw(again.save()).html).not.toContain("nowrap");
});

it("A12 contains Walk 18 and WF columns within the content slot and lets pictures and lists shrink", () => {
  const columns = part(107, "Columns");
  const ui = open(columns, "columns");
  ui.pick("on-phones", "Keep side by side");
  const kept = ui.save();
  expect(kept.children).toEqual(columns.children);
  expect(draw(kept).html).toContain('data-mobile="keep"');
  for (const row of [columns, kept, part(117, "Columns")]) {
    for (const render of Object.values(draw(row))) {
      expect(render).toMatch(/class="lg-columns"[^>]*margin-inline:0/);
    }
  }
  for (const css of [DYN_ANSWER_PAGE_CSS, draw(kept).canvas]) {
    expect(css).toMatch(/\.lg-columns[^{}]*>\*\{[^}]*max-width:100%/);
  }
});

it("A4 draws a solid Group card on the original conditional Walk 02 stat and preserves its children", () => {
  const group = part(108, "Stack", 5);
  const ui = open(group, "group");
  ui.pick("background", "Card");
  const colour = ui.field("card-colour").querySelector("#lg-l3-card_colour")!;
  colour.value = "brand_primary";
  colour.fire("change");
  ui.pick("strength", "Solid");
  const saved = ui.save();
  expect(saved).toEqual({ ...group, props: { background: "card", dyn: { card_colour: { colour: "brand_primary", strength: "solid" } } } });
  open(saved, "group");
  for (const render of Object.values(draw({ ...saved, conditional: undefined }))) {
    expect(render).toContain("background:var(--lg-dyn-role-brand_primary)");
    expect(render).toContain("500K+");
  }
});

it("A4 offers a visible live Card confirmation, then inserts a nested part through the Studio palette", async () => {
  const view = section(79); // Walk 17, including the date and both of its conditional messages
  const page = miniDocument(renderSectionStudio(view, { status: "ok", publishable: true, required_missing_total: 0,
    required_mapped_total: 0, required_fields_total: 0 }, "", false, 0, false, [], { live: true, sectionPublicId: view.public_id, quoteId: 16 }));
  const doc = miniDocument('<html><body><script type="application/json" id="lg-section-data">' + JSON.stringify(view) + '</script></body></html>');
  for (const selector of ['[data-studio-module="add-part"]', '[data-studio-library]', '#lg-component-seeds', '#lg-studio-meta']) {
    doc.body!.appendChild(page.querySelector(selector)!);
  }
  const get = (s: string) => doc.querySelector(s)!;
  const modal = get("[data-part-card-confirm]");
  if (modal) Object.assign(modal, { showModal: () => modal.setAttribute("open", ""), close: () => modal.removeAttribute("open") });
  const fetch = async () => Response.json({ live_funnels: 1 });
  const { studio } = runInNewContext(SECTION_STUDIO_SCRIPT + "\nwindow.__LG_INSPECTOR__", {
    document: doc, window: { document: doc, location: {}, fetch, confirm: () => false, addEventListener() {} },
    fetch, setTimeout() {}, clearTimeout() {},
  });
  const before = structuredClone(studio.state().content.components);
  const selectedIndex = before.findIndex((node: Part) => node.question_id === studio.selected().question_id);
  expect(selectedIndex).toBeGreaterThanOrEqual(0);
  get('[data-part-group] [data-part-id="part-card"]').click();
  await vi.waitFor(() => expect(get("[data-part-card-confirm][open]")).toBeTruthy());
  expect(studio.state().content.components).toEqual(before);
  get("[data-part-card-accept]").click();
  const card = studio.selected();
  expect(card.type).toBe("CardPanel");
  get('[data-part-where="inside"]').click();
  get('[data-part-group] [data-part-id="part-text"]').click();
  expect(card.children.map((n: Part) => n.type)).toEqual(["TextBlock"]);
  expect(studio.state().content.components).toEqual([
    ...before.slice(0, selectedIndex + 1), card, ...before.slice(selectedIndex + 1),
  ]);
  expect(validateSectionContent(studio.state().content).errors).toEqual([]);
});

it("A16 rounds just the top of Walk 09's overlapping sheet and keeps the chosen radius", () => {
  const card = part(94, "CardPanel");
  const ui = open(card, "card");
  ui.pick("corners", "Extra large");
  ui.pick("round-corners", "Top only");
  const sheet = ui.save();
  expect(sheet.props).toMatchObject({ ...card.props, radius: "xl", round_corners: "top" });
  for (const render of Object.values(draw(sheet))) {
    expect(render).toContain("border-radius:" + design.cardPanel.radiusXl + " " + design.cardPanel.radiusXl + " 0 0");
  }
  const again = open(sheet, "card");
  again.pick("round-corners", "All");
  expect(again.save().props).toEqual({ ...card.props, radius: "xl" });
});

it("A5 gives Walk 02 media picture-sized steps and fills an explicitly Full box", () => {
  const image = part(108, "ImageBlock");
  const ui = open(image, "picture");
  for (const [size, px] of [["Small", 96], ["Medium", 180], ["Large", 236]] as const) {
    ui.pick("height", size);
    for (const render of Object.values(draw(ui.save()))) expect(render).toContain("height:" + px + "px");
  }
  ui.pick("width", "Full");
  const full = ui.save();
  expect(full.design_overrides?.size).toEqual({ height: "large", width: "full" });
  expect(draw(full).html).toMatch(/<img [^>]*width:100%[^>]*object-fit:cover/);
});

it("A5 saves 53 px and 338 px exactly, reloads both and switches to Edge to edge without dropping height", () => {
  const image = part(99, "ImageBlock");
  const ui = open(image, "picture");
  ui.set("width", 53);
  ui.set("height", 338);
  const sized = ui.save();
  const reopened = open(sized, "picture");
  expect(reopened.pixels("width").value).toBe("53");
  expect(reopened.pixels("height").value).toBe("338");
  for (const render of Object.values(draw(sized))) {
    expect(render).toContain("width:53px");
    expect(render).toMatch(/<img [^>]*height:338px/);
  }
  reopened.pick("width", "Edge to edge");
  const edge = reopened.save();
  expect(draw(edge).html).not.toContain("width:53px");
  expect(draw(edge).html).toMatch(/data-lg-picture-edge/);
  expect(draw(edge).html).toContain("height:338px");
});

it("X4 A37 Walk 34 stores an explicit Centre even when the image has no width", () => {
  const picture = part(99, "ImageBlock");
  const ui = open(picture, "picture");
  ui.pick("alignment", "Centre");
  const centered = ui.save();
  expect(centered.layout).toEqual({ align: "center" });
  const again = open(centered, "picture");
  expect(again.field("alignment").querySelector('[aria-pressed="true"]')?.textContent).toContain("Centre");
  for (const html of Object.values(draw(centered))) {
    expect(html).toMatch(/<img [^>]*display:block;margin-inline:auto/);
  }
  expect(draw(picture).html).not.toContain("margin-inline:auto");
});

it("X4 A5 Walk 09 bleeds across the frame and starts under the progress row after the empty subtitle", () => {
  const view = section(94);
  const ui = open(view.content.components[1], "picture");
  ui.pick("width", "Edge to edge");
  ui.set("height", 338);
  view.content.components[1] = ui.save();
  const reopened = open(view.content.components[1], "picture");
  expect(reopened.pixels("height").value).toBe("338");
  for (const html of [renderSectionComponents(view.content.components, design, context),
    studioCanvasDocument(view.content, design, context)]) {
    expect(html).toMatch(/<img [^>]*height:338px/);
    expect(html).toMatch(/data-lg-picture-edge[^{}]*\{[^}]*width:100cqi/);
    expect(html).toMatch(/lg-frame-progress[^{}]*\{[^}]*position:absolute/);
    expect(html).toMatch(/lg-question-card[^{}]*\{[^}]*padding-top:0/);
    expect(html).toContain("sleep better");
  }
  expect(draw(part(94, "ImageBlock")).html).not.toContain("100cqi");
});

it("X4 A12 P2 keeps short text at its natural width next to wrapping copy with no size override", () => {
  const ui = open(part(113, "Stack"), "group");
  ui.pick("direction", "Side by side");
  ui.pick("on-phones", "Keep side by side");
  const kept = ui.save();
  expect(kept.children![0]!.layout).toBeUndefined();
  expect(draw(kept).html).toContain("72%");
  for (const css of [DYN_ANSWER_PAGE_CSS, draw(kept).canvas]) {
    expect(css).toMatch(/\.lg-stack\[data-mobile="keep"\]>[^{}]*lg-text-heading[^{}]*\{[^}]*min-width:min-content/);
  }
});

it("X4 A17 Walk 06 centres above the pinned Continue, excluding progress and scheduled reveals", () => {
  const view = section(95);
  view.content.components.at(-1).props.dyn.stick = { to: "bottom" };
  view.content.components.at(-1).props.dyn.button_look = { inset_px: 20, bottom_px: 16 };
  const ctx = { ...context, design_overrides: { verticalAlign: "center" as const } };
  for (const html of [renderSectionComponents(view.content.components, design, ctx),
    studioCanvasDocument(view.content, design, ctx)]) {
    expect(html).toContain("150–300");
    expect(html).toContain("grid-template-rows:1fr auto 1fr");
    expect(html).toContain(`--lg-preview-pin-room:calc(${design.primaryButton.minHeight} + 16px`);
    expect(html).toContain(':is(.lg-headline,.lg-subheadline):empty{display:none}');
    expect(html).toMatch(/lg-frame-progress[^{}]*\{[^}]*grid-row:1/);
    expect(html).toMatch(/data-lg-motion="pending"[^{}]*\{[^}]*display:none/);
    expect(html).toMatch(/data-lg-reveal="wait"[^{}]*\{[^}]*display:none/);
  }
});

it("Y2 A5 Walk 09 preserves the 338px phone photo and applies 320px to both desktop boxes", () => {
  const image = part(94, "ImageBlock");
  const ui = open(image, "picture");
  ui.pick("width", "Edge to edge");
  ui.set("height", 338);
  const height = ui.desktop();
  expect(height).toBeTruthy();
  height!.value = "320";
  height!.fire("input");
  const saved = ui.save();
  expect(saved.props?.dyn).toMatchObject({ picture: { edge_to_edge: true, desktop_height_px: 320 } });
  const again = open(saved, "picture");
  expect(again.pixels("height").value).toBe("338");
  const desktop = again.desktop();
  expect(desktop.value).toBe("320");
  for (const html of Object.values(draw(saved))) {
    expect(html).toMatch(/<img [^>]*height:338px/);
    expect(html).toContain("--lg-picture-desktop-height:320px");
    expect(html).toMatch(/@media\(min-width:640px\)\{[^{}]*data-lg-picture-desktop[^{}]*:is\(img,video\)[^{]*\{[^}]*height:var\(--lg-picture-desktop-height\)!important;max-height:var\(--lg-picture-desktop-height\)!important/);
  }
  desktop.value = "";
  desktop.fire("input");
  const restored = again.save();
  expect(restored.props?.dyn).toEqual({ picture: { edge_to_edge: true } });
  expect(draw(restored).html).not.toContain("--lg-picture-desktop-height");
  for (const bad of [0, 1.5, 2049, "320px"]) {
    const invalid = { ...image, props: { ...image.props, dyn: { picture: { desktop_height_px: bad } } } };
    expect(validateSectionContent({ components: [invalid] }).errors.some(e => e.path.endsWith("desktop_height_px"))).toBe(true);
    expect(draw(invalid).html).not.toContain("--lg-picture-desktop-height");
  }
});

it("Y2 A12 Walk P2 saves a 59px gap after the 47px figure and clears back to its preset", () => {
  const ui = open(part(113, "Stack"), "group");
  ui.pick("direction", "Side by side");
  ui.pick("on-phones", "Keep side by side");
  const kept = ui.save();
  ui.field("space-between-parts").querySelector("[data-exact-custom]")!.click();
  const gap = ui.field("space-between-parts").querySelector('[data-inline-key="gap"]');
  expect(gap).toBeTruthy();
  gap!.value = "59";
  gap!.fire("input");
  const saved = ui.save();
  expect(saved.props).toEqual({ ...kept.props, gap_px: 59 });
  for (const html of Object.values(draw(saved))) {
    expect(html).toMatch(/class="lg-stack"[^>]*gap:59px[^>]*row nowrap/);
    expect(html).toContain("72%");
  }
  const again = open(saved, "group");
  const px = again.field("space-between-parts").querySelector('[data-inline-key="gap"]')!;
  expect(px.value).toBe("59");
  const preset = open(saved, "group");
  preset.pick("space-between-parts", "Large");
  expect(preset.save().props).toEqual({ ...kept.props, gap: "l" });
  px.value = "0";
  px.fire("input");
  expect(draw(again.save()).html).toContain("gap:0px");
  px.value = "";
  px.fire("input");
  expect(again.save()).toEqual(kept);
  for (const bad of [-1, 1.5, 161, "59px"]) {
    expect(validateSectionContent({ components: [{ ...kept, props: { ...kept.props, gap_px: bad } }] }).ok).toBe(false);
  }
});

it("Y2 A17 Walk 06 balances desktop space above the pinned button without moving phone content or progress", () => {
  const view = section(95);
  const ctx = { ...context, design_overrides: { verticalAlign: "center" as const } };
  const parts = view.content.components;
  const pin = parts.at(-1).props.dyn;
  pin.stick = { to: "bottom" };
  pin.button_look = { bottom_px: 16, inset_px: 20, fade: true };
  for (const html of [renderSectionComponents(parts, design, ctx), studioCanvasDocument(view.content, design, ctx)]) {
    const rule = html.match(/@media\(min-width:640px\)\{([^{}]*--lg-preview-pin-room[^{}]*)\{margin-block-start:(\d+)px\}/);
    expect(rule?.[1]).toContain(">:is(.lg-frame-slot,.lg-content)");
    // The equal tracks split any space added above the slot between the two sides.
    expect(356 + Number(rule?.[2]) / 2).toBeCloseTo(367, 0);
    expect(html).toMatch(/lg-frame-progress[^{}]*\{[^}]*grid-row:1/);
  }
  delete pin.stick;
  expect(renderSectionComponents(parts, design, ctx)).not.toContain('style="--lg-preview-pin-room:');
});

it("Y2 Walk 17 hides the empty second Card from the hand build and keeps the conditional warning", () => {
  const view = section(79);
  const [title, subtitle, choice, date, button, sentence, warning] = view.content.components;
  // The second drop moved both children into a new card, leaving the first empty.
  const parts = [title, subtitle, choice, { type: "CardPanel", question_id: "date_card", children: [date, sentence] },
    { type: "CardPanel", question_id: "empty_card", children: [] }, button, warning];
  for (const html of [renderSectionComponents(parts, design, context), studioCanvasDocument({ components: parts }, design, context)]) {
    expect(html).toContain('data-question-id="date_card"');
    expect(html).toMatch(/class="lg-card-panel"[^>]+data-question-id="empty_card"[^>]*><\/div>/);
    expect(html).toContain(".lg-card-panel:empty{display:none");
  }
  const visitor = renderSectionComponents(parts, design, context);
  expect(visitor).toContain('data-lg-node="' + warning.question_id + '"');
  expect(visitor).toContain("less than 6 weeks");
  expect(visitor).toContain('type="date"');
});
