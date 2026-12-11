import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { studioSectionBootstrap } from "../src/admin/leadgen/inspector/studio-records";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import {
  validateSectionContent, type DynamicComponentNode, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument } from "./helpers/mini-dom";

// P01 answer looks on real Walk parts (prod snapshot 3): 79 Buttons, 72 Icon cards, 80 Picture answers.
vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
vi.setConfig({ testTimeout: 120_000 });

type Row = Partial<StudioSectionView> & { id: number; public_id: string; content_json: string };
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
const rows: Row[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
const BUTTONS = [79, "ButtonAnswerGroup", "part-choice"] as const;
const ICONS = [72, "IconCardAnswerGrid", "part-choice"] as const;
const PICTURES = [80, "ImageCardAnswerGrid", "part-picture-answers"] as const;
type Part = typeof BUTTONS | typeof ICONS | typeof PICTURES;
type Dyn = Record<string, Record<string, unknown>>;

function studio([id, type, entry]: Part, prepare: (node: LeadgenComponentNode) => void = () => {}) {
  const row = rows.find(row => row.id === id)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const index = content.components.findIndex(node => node.type === type);
  const node = content.components[index]!;
  prepare(node);
  const original = JSON.stringify(content);
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: row.section_name ?? "Choice", status: "draft",
    activity: row.activity ?? "", vertical: row.vertical ?? "", headline_text: row.headline_text ?? "Choose",
    subheadline_text: row.subheadline_text ?? null, continue_mode: row.continue_mode ?? "button",
    address_validation_enabled: false, content,
  };
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries: [entry] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
      required_mapped_total: 0, required_missing_total: 0 }, "", false, 0, false, [],
    { sectionPublicId: row.public_id, live: false, quoteId: null });
  } finally { spy.mockRestore(); }
  const data = JSON.stringify({ ...view, ...studioSectionBootstrap({ public_id: row.public_id }) }).replaceAll("<", "\\u003c");
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${data}</script></body></html>`);
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  const ui = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) + `
    return {select: selectComponent, collect: collectSection}; }());`, {
    document, window: { location: { search: "?inspector=2", href: "https://studio.test/?inspector=2" }, addEventListener() {} },
    fetch: async () => Response.json({}), URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
  }) as { select(qid: string): void; collect(): { content_json: string } };
  ui.select(node.question_id);
  // Rule 4: opening the part and collecting writes nothing.
  expect(ui.collect().content_json).toBe(original);
  return {
    original: JSON.parse(original) as LeadgenSectionContent, index,
    get: () => JSON.parse(ui.collect().content_json) as LeadgenSectionContent,
    field: (suffix: string) => document.querySelector(`[data-insp-control="${entry}/${suffix}"]`)!,
    pressed: (suffix: string) => document.querySelector(`[data-insp-control="${entry}/${suffix}"]`)!
      .querySelectorAll('button[aria-pressed="true"]').map(button => button.getAttribute("data-insp-option")),
  };
}

function dynOf(node: LeadgenComponentNode): Dyn {
  return ((node.props ?? {}).dyn ?? {}) as Dyn;
}
// The saved section equals the original except this part, rebuilt by `edit`.
function expectOnly(ui: ReturnType<typeof studio>, edit: (node: LeadgenComponentNode) => void) {
  const expected = structuredClone(ui.original);
  edit(expected.components[ui.index]!);
  const saved = ui.get();
  expect(saved).toEqual(expected);
  expect(validateSectionContent(saved).errors).toEqual([]);
  return saved.components[ui.index]!;
}
function setDyn(node: LeadgenComponentNode, key: string, value: Record<string, unknown> | undefined) {
  const props = (node.props ??= {}) as Record<string, unknown>;
  const dyn = { ...(props.dyn as Dyn | undefined) };
  if (value === undefined) delete dyn[key]; else dyn[key] = value;
  if (Object.keys(dyn).length) props.dyn = dyn; else delete props.dyn;
}
function visitor(node: LeadgenComponentNode) {
  return renderComponent(node as DynamicComponentNode, defaultFunnelDesign);
}
function packs(node: LeadgenComponentNode) {
  return packsFor({ sections: [{ components: projectSectionComponents([node]) }] } as never).first;
}

describe.skipIf(!rows.length)("P01 answer looks on real Walk parts", () => {
  it("keeps every untouched part free of the new key and its pack", () => {
    for (const part of [BUTTONS, ICONS, PICTURES]) {
      const ui = studio(part);
      const node = ui.original.components[ui.index]!;
      expect(dynOf(node).answer_style).toBeUndefined();
      expect(visitor(node)).not.toContain("data-r6-");
      expect(packs(node)).not.toContain("r6-p01");
    }
  });

  it("Choice Look: Tall cards on Buttons writes only answer_style.look, shows on reload and draws tall cards", () => {
    const ui = studio(BUTTONS);
    expect(ui.field("style/look").querySelectorAll("[data-insp-option]").map(b => b.getAttribute("data-insp-option")))
      .toEqual(["Buttons", "List with circles", "Tall cards", "Icon cards", "Picture on the right", "Pills"]);
    expect(ui.field("style/look").querySelector("[disabled]")).toBeNull();
    expect(ui.pressed("style/look")).toEqual(["Buttons"]);
    ui.field("style/look").querySelector('[data-insp-option="Tall cards"]')!.click();
    const saved = expectOnly(ui, node => setDyn(node, "answer_style", { look: "tall_cards" }));
    expect(visitor(saved)).toContain('data-r6-answer-look="tall_cards"');
    expect(packs(saved)).toContain("r6-p01");
    const again = studio(BUTTONS, node => { node.props = saved.props; });
    expect(again.pressed("style/look")).toEqual(["Tall cards"]);
    again.field("style/look").querySelector('[data-insp-option="Buttons"]')!.click();
    expectOnly(again, node => { node.props = saved.props; delete dynOf(node).answer_style; });
  });

  it("Choice Look: Tall cards from Icon cards swaps the type through the Studio rule and keeps the answers", () => {
    const ui = studio(ICONS);
    expect(ui.pressed("style/look")).toEqual(["Icon cards"]);
    ui.field("style/look").querySelector('[data-insp-option="Tall cards"]')!.click();
    const saved = ui.get().components[ui.index]!;
    expect(saved.type).toBe("ButtonAnswerGroup");
    expect(saved.choices).toEqual(ui.original.components[ui.index]!.choices);
    expect(dynOf(saved).answer_style).toEqual({ look: "tall_cards" });
    expect(validateSectionContent(ui.get()).errors).toEqual([]);
  });

  it.each([
    ["Photo with label bar", "photo_band"], ["Round photo rising above", "round_pop"], ["Label on the photo", "label_over"],
    ["Label under the photo", "label_under"], ["Small icon", "small_icon"],
  ])("Picture Look %s writes answer_style.look and draws it", (label, value) => {
    const ui = studio(PICTURES);
    expect(ui.field("style/look").querySelector("[disabled]")).toBeNull();
    ui.field("style/look").querySelector(`[data-insp-option="${label}"]`)!.click();
    const saved = expectOnly(ui, node => setDyn(node, "answer_style", { look: value }));
    expect(visitor(saved)).toContain(`data-r6-answer-look="${value}"`);
    expect(studio(PICTURES, node => { node.props = saved.props; }).pressed("style/look")).toEqual([label]);
    const bad = structuredClone(saved);
    (dynOf(bad).answer_style as Record<string, unknown>).look = "tall_cards";
    expect(validateSectionContent({ ...ui.original, components: [bad] }).errors.map(e => e.path)).toContain("components[0].props.dyn.answer_style.look");
  });

  it("Picture Look: Picture on the right replaces a tile look with the K5a-13 look", () => {
    const ui = studio(PICTURES, node => setDyn(node, "answer_style", { look: "round_pop" }));
    expect(ui.pressed("style/look")).toEqual(["Round photo rising above"]);
    ui.field("style/look").querySelector('[data-insp-option="Picture on the right"]')!.click();
    expectOnly(ui, node => { setDyn(node, "answer_style", undefined); dynOf(node).choice_look!.look = "picture_right"; });
  });

  it.each([[BUTTONS], [ICONS], [PICTURES]] as const)("Picked answer looks: Outline, Filled and Funnel default on %s", part => {
    const entry = part[2];
    const ui = studio(part);
    expect(ui.pressed("style/picked-answer-looks")).toEqual(["Funnel default"]);
    expect(ui.field("style/picked-answer-looks").querySelector("[disabled]")).toBeNull();
    ui.field("style/picked-answer-looks").querySelector('[data-insp-option="Outline"]')!.click();
    const saved = expectOnly(ui, node => setDyn(node, "answer_style", { picked: "outline" }));
    expect(visitor(saved)).toContain('data-r6-answer-picked="outline"');
    const again = studio(part, node => { node.props = saved.props; });
    expect(again.pressed("style/picked-answer-looks")).toEqual(["Outline"]);
    again.field("style/picked-answer-looks").querySelector('[data-insp-option="Filled"]')!.click();
    expectOnly(again, node => { setDyn(node, "answer_style", undefined); (node.props as Record<string, unknown>).selected_marker = "wash"; });
    expect(entry).toMatch(/^part-/);
  });

  it.each([[BUTTONS, false], [ICONS, true], [PICTURES, true]] as const)("Show each answer's small line on %s", (part, on) => {
    const ui = studio(part);
    const toggle = ui.field("style/show-each-answer-s-small-line-under-its-label").querySelector("input")!;
    // Walk 79 already stores choice_look.subtitles: true.
    const stored = part === BUTTONS ? dynOf(ui.original.components[ui.index]!).choice_look?.subtitles === true : on;
    expect(toggle.checked).toBe(stored);
    toggle.checked = !stored;
    toggle.fire("change");
    const saved = expectOnly(ui, node => {
      if (part === BUTTONS) {
        const look = { ...dynOf(node).choice_look };
        if (stored) delete look.subtitles; else look.subtitles = true;
        setDyn(node, "choice_look", Object.keys(look).length ? look : undefined);
      } else setDyn(node, "answer_style", { subtitles: false });
    });
    if (part !== BUTTONS) expect(visitor(saved)).toContain("data-r6-hide-subtitles");
  });

  it("Choice Picture fit: Show whole picture writes answer_style.fit and draws contain", () => {
    const ui = studio(ICONS);
    const field = ui.field("style/pictures-and-icons-on-the-answers/picture-fit");
    expect(field.querySelector('[aria-pressed="true"]')!.getAttribute("data-insp-option")).toBe("Fill and crop");
    field.querySelector('[data-insp-option="Show whole picture"]')!.click();
    const saved = expectOnly(ui, node => setDyn(node, "answer_style", { fit: "contain" }));
    expect(visitor(saved)).toContain('data-r6-fit="contain"');
  });

  it("Picture search box: the switch writes answer_style.search and the preview draws the box", () => {
    const ui = studio(PICTURES);
    const toggle = ui.field("content/add-a-search-box-above-the-pictures").querySelector("input")!;
    expect(toggle.checked).toBe(false);
    toggle.checked = true;
    toggle.fire("change");
    const saved = expectOnly(ui, node => setDyn(node, "answer_style", { search: true }));
    expect(visitor(saved)).toContain("data-r6-search");
    expect(visitor(saved)).not.toContain("data-r6-picture-filter");
    const preview = withPlainMediaUrls(() => visitor(saved));
    expect(preview).toContain("data-r6-picture-filter");
    expect(preview).toContain("<style data-r6-answer-style>");
  });

  it.each([["picked-answer-colour", "picked_colour"], ["label-band-colour", "band_colour"]])("Picture %s stores a theme role", (suffix, key) => {
    const ui = studio(PICTURES);
    const select = ui.field("style/" + suffix).querySelector("select")!;
    expect(select.value).toBe("Theme: Brand");
    select.value = "accent";
    select.fire("change");
    const saved = expectOnly(ui, node => setDyn(node, "answer_style", { [key]: "accent" }));
    expect(visitor(saved)).toContain("var(--lg-dyn-role-accent");
    const bad = structuredClone(saved);
    (dynOf(bad).answer_style as Record<string, unknown>)[key] = "#ff0000";
    expect(validateSectionContent({ ...ui.original, components: [bad] }).errors.length).toBeGreaterThan(0);
  });

  it("C-12: On phones is the catalogue chips row; re-picking writes nothing and 2 per row keeps sibling settings", () => {
    for (const part of [BUTTONS, PICTURES]) {
      const ui = studio(part);
      const field = ui.field("style/on-phones");
      expect(field.querySelector('[data-l2="look-phone-cols"]')).toBeNull();
      expect(field.querySelectorAll("[data-insp-option]").map(b => b.getAttribute("data-insp-option"))).toEqual(["Same as above", "1 per row", "2 per row"]);
      expect(ui.pressed("style/on-phones")).toEqual(["Same as above"]);
      field.querySelector('[data-insp-option="Same as above"]')!.click();
      expect(ui.get()).toEqual(ui.original);
      field.querySelector('[data-insp-option="2 per row"]')!.click();
      expectOnly(ui, node => { dynOf(node).choice_look!.phone_cols = 2; });
    }
  });

  it("rejects bad stored values and treats an emptied group as nothing", () => {
    const row = rows.find(row => row.id === 80)!;
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    const node = content.components.find(node => node.type === "ImageCardAnswerGrid")!;
    for (const bad of [{ look: "nope" }, { picked: "wash" }, { fit: "contain" }, { subtitles: true }, { search: false }, { extra: 1 }]) {
      setDyn(node, "answer_style", bad);
      expect(validateSectionContent(content).errors.length, JSON.stringify(bad)).toBeGreaterThan(0);
    }
    setDyn(node, "answer_style", {});
    expect(validateSectionContent(content).errors).toEqual([]);
    expect(visitor(node)).not.toContain("data-r6-");
    expect(packs(node)).not.toContain("r6-p01");
  });
});
