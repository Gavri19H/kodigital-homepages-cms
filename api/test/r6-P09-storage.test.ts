// P09 (full editor): storage of the pop-up section's own settings (section dyn_json.popup_part, KR6-P09-03…17) and the
// two GetApp settings (KR6-P09-01/02), on real stored shapes from prod-snapshot-3 (walk-fit pop-ups, quote 17).
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import "../src/admin/leadgen/inspector/engine";
import { spec as motionSpec } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { spec as offersSpec } from "../src/admin/leadgen/inspector/spec/parts-offers";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { KEYS_R6_P09 } from "../src/public/leadgen/dynamic/keys/r6-p09";
import { __resetDynamicRegistryForTests, dynSectionFields, packsFor } from "../src/public/leadgen/dynamic/registry";
import { popupLookCss, popupLookSelector, projectPopupPart, validatePopupPart } from "../src/public/leadgen/dynamic/r6-p09/model";

const ids: string[] = JSON.parse(readFileSync(new URL(
  "../../../kodigital-homepages-cms-dynfunnel-evidence/B/R6/full-editor-plan/briefs/slice-ids.json", import.meta.url), "utf8")).P09;
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
type Row = { id: number; public_id: string; section_name: string; activity: string; vertical: string; headline_text: string;
  subheadline_text: string | null; continue_mode: string; display_mode: string | null; dyn_json: string | null; content_json: string };
// WF P5 loader_q1 (id 133) as exported: a pop-up with NO / YES buttons side by side in Columns.
const loaderQ1: Row = {
  id: 133, public_id: "lgs_01M9B070HTZ5X67TMQZZR5MCEV", section_name: "WF P5 loader_q1", activity: "Walk challenge", vertical: "Walking",
  headline_text: "Have you found it hard to stick to an exercise routine?", subheadline_text: null, continue_mode: "button",
  display_mode: "popup", dyn_json: null,
  content_json: JSON.stringify({ components: [
    { type: "QuestionHeadline", question_id: "q_bound_headline", bind: "section_headline" },
    { type: "Subheadline", question_id: "q_bound_subheadline", bind: "section_subheadline" },
    { type: "Columns", question_id: "q_mxes8v80_h7z5", children: [
      { type: "ContinueButton", question_id: "q_mxes8vxw_ycy", props: { label: "NO", dyn: { button_action: { do: "popup_close" } } } },
      { type: "ContinueButton", question_id: "q_mxes9yfz_hqh0", props: { label: "YES", dyn: { button_action: { do: "popup_close" } } } },
    ] },
  ] }),
};
const rows: Row[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [loaderQ1];
const popups = rows.filter(row => row.display_mode === "popup");
const row = rows.find(item => item.id === 133) ?? loaderQ1;

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); ensureDynamicRegistered(); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

describe("the 32 P09 controls", () => {
  it("are all bound, with no pending reason left", () => {
    const bindings = { ...motionSpec.bindings, ...offersSpec.bindings };
    const covered = new Set(Object.values(bindings).flatMap(b => b.kind === "widget" ? b.covers : []));
    expect(ids).toHaveLength(32);
    for (const id of ids) {
      expect(bindings[id] ?? (covered.has(id) ? "covered" : undefined), id).toBeDefined();
      expect(motionSpec.pending.concat(offersSpec.pending)).not.toContain(id);
      expect(PENDING_CONTROLS[id], id).toBeUndefined();
      const binding = bindings[id];
      if (binding?.kind === "scalar") expect(binding.unavailable).toBeUndefined();
    }
  });
  it("every new key is section dyn (pop-up) or GetApp props, each backing one catalogue id of the slice", () => {
    expect(KEYS_R6_P09.map(key => key.id)).toEqual(Array.from({ length: 17 }, (_, i) => `KR6-P09-${String(i + 1).padStart(2, "0")}`));
    for (const key of KEYS_R6_P09) {
      expect(key.backs.every(id => ids.includes(id)), key.id).toBe(true);
      // FULL-FD (C-18, step 16): the funnel look (12) is M02's part_looks entry; Apply a saved look (17) writes the
      // look fields of popup_part (the named looks are M01's component-presets list).
      if (key.id === "KR6-P09-12") expect([key.record, key.path]).toEqual(["quote-area:part_looks", "part-popup"]);
      else if (key.id === "KR6-P09-17") expect([key.record, key.path]).toEqual(["section", "dyn.popup_part"]);
      else expect(key.record === "section" ? key.path.startsWith("dyn.popup_part.") : key.record === "part-type:GetApp").toBe(true);
    }
  });
});

describe("pop-up section storage (dyn_json.popup_part)", () => {
  it("is absent on every stored pop-up section today", () => {
    expect(popups.length).toBeGreaterThan(0);
    for (const popup of popups) expect(JSON.parse(popup.dyn_json ?? "{}").popup_part).toBeUndefined();
  });
  it("is a registered section field that accepts every catalogue choice", () => {
    const field = dynSectionFields().find(def => def.key === "popup_part")!;
    expect(field.packs).toEqual(["r6-p09"]);
    const good = {
      buttons: "stacked", button_look: "text_link", close: "top_right", width: "full", height: 480, side_by_side: true,
      nudge: { x: -48, y: 12 }, pull_up: "lg", space: "xl", appear: "pop", leave: "drop",
      go_to: "lgs_01M9B02DRBMZ4VQ2PCVJHZFXV9", name: "Loader question 1",
    };
    expect(field.validate(good)).toEqual([]);
    expect(field.project(good)).toEqual(good);
    for (const height of ["s", "m", "l"]) expect(validatePopupPart({ height })).toEqual([]);
  });
  it("rejects bad values and unknown keys", () => {
    const bad = [
      { buttons: "grid" }, { button_look: "filled" }, { close: "left" }, { width: "xl" }, { height: 50 }, { height: 905 },
      { side_by_side: false }, { nudge: { x: 3 } }, { nudge: { x: 52 } }, { nudge: { z: 4 } }, { pull_up: "xl" },
      { space: "huge" }, { appear: "slide" }, { leave: "fade" }, { go_to: "x" }, { name: "" },
      { name: "<b>x</b>" }, { colour: "red" }, "popup", null,
      // FULL-FD (C-18, step 16): saved looks and the funnel look are no longer stored on the pop-up section.
      { funnel_look: true }, { look_name: "Walk loader" },
    ];
    for (const value of bad) expect(validatePopupPart(value), JSON.stringify(value)).not.toEqual([]);
    expect(projectPopupPart({ width: "xl" })).toBeUndefined();
  });
  it("the section save path (sections-handlers.ts parseDynamicSectionFields: dyn.<key> -> registered field) checks each key", () => {
    // parseDynamicSectionFields looks each dyn key up in dynSectionFields(); an unregistered key is refused there.
    const check = (dyn: Record<string, unknown>) => Object.entries(dyn).flatMap(([key, value]) => {
      const field = dynSectionFields().find(def => def.key === key);
      return field ? field.validate(value).map(issue => `dyn.${key}.${issue.path}`) : [`dyn.${key}`];
    });
    expect(check({ popup_part: { button_look: "outline", name: "Loader question 1" } })).toEqual([]);
    expect(check({ popup_part: { button_look: "neon" } })).toEqual(["dyn.popup_part.button_look"]);
  });
  it("loads the r6-p09 pack only when a delivered section stores popup_part", () => {
    const section = (dyn?: object) => ({ section_public_id: row.public_id, display_mode: "popup", components: [], ...(dyn && { dyn }) });
    const plain = packsFor({ sections: [section()] } as never);
    expect([...plain.first, ...plain.later]).not.toContain("r6-p09");
    const set = packsFor({ sections: [section({ popup_part: { appear: "pop" } })] } as never);
    expect([...set.first, ...set.later]).toContain("r6-p09");
  });
  it("draws each look on the open dialog's section only", () => {
    const { scope, closing } = popupLookSelector(row.public_id);
    expect(scope).toBe(`.lg-dyn-popup-host > [data-lg-section][data-lg-section-id="${row.public_id}"]`);
    const css = popupLookCss(scope, { width: "s", height: 480, nudge: { x: 8 }, pull_up: "sm", appear: "pop", leave: "drop",
      button_look: "outline", buttons: "stacked", close: "none", space: "m" }, closing);
    expect(css).toContain("max-width:min(320px,calc(100% - 24px))");
    expect(css).toContain("height:480px");
    expect(css).toContain("translate:8px -8px");
    expect(css).toContain("@keyframes lg-r6p09-pop");
    expect(css).toContain(`${closing}{animation:lg-r6p09-drop`);
    expect(css).toContain("[data-lg-dyn-popup-x]{display:none!important}");
    expect(css).toContain("flex-direction:column!important");
    expect(css).toContain("border:2px solid");
    expect(css).toContain("padding-block:var(--lg-space-md, 1rem)");
    expect(popupLookCss(scope, {})).toBe("");
  });
});

describe("GetApp: open-the-app link text and Arrange", () => {
  const getApp = (props: Record<string, unknown>) => ({ type: "GetApp", question_id: "q_getapp", props });
  const action = { do: "link", links: { ios: "https://apps.apple.com/x", android: "https://play.google.com/x", other: "https://download.move-club.co/" } };
  it("validates both new props and refuses bad values", () => {
    const ok = validateSectionContent({ components: [getApp({ open_link_text: "Open the app", arrange: "stacked" })] } as never);
    expect(ok.errors).toEqual([]);
    for (const props of [{ open_link_text: "" }, { open_link_text: "x".repeat(61) }, { arrange: "side_by_side" }, { arrange: 1 }]) {
      expect(validateSectionContent({ components: [getApp(props)] } as never).errors.length, JSON.stringify(props)).toBeGreaterThan(0);
    }
  });
  it("renders an untouched part byte-for-byte as before and draws the new settings only when stored", () => {
    const plain = renderComponent(getApp({ badge_look: "rating", dyn: { button_action: action } }) as never, defaultFunnelDesign);
    expect(plain).not.toContain("data-lg-get-app-arrange");
    expect(plain).not.toContain("lg-get-app-open");
    const set = renderComponent(getApp({ badge_look: "rating", open_link_text: "Open the app", arrange: "stacked",
      dyn: { button_action: action } }) as never, defaultFunnelDesign);
    expect(set).toContain('data-lg-get-app-arrange="stacked"');
    expect(set).toContain('<a class="lg-get-app-open" data-lg-get-app-open href="https://download.move-club.co/">Open the app</a>');
    expect(set.replace(/<a class="lg-get-app-open"[^]*?<\/a>/, "").replace(' data-lg-get-app-arrange="stacked"', "")
      .replace(/\n\.lg-get-app\[data-lg-get-app-arrange[^\n]*\n|\n\.lg-get-app-open\{[^\n]*\n/g, "")).toBe(plain);
  });
});
