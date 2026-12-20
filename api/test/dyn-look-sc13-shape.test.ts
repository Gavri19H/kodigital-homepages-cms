import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROLES, declareElements, roleById, type RoleDef } from "../src/public/leadgen/look/roles";
import { ROLE_FILES } from "../src/public/leadgen/look/roles/index";
import {
  G1_ROLES, LOOK_ROLES, LOOK_SHAPE, STATE_NAMES, lookKeyCount, parseLookKey, validateLook,
} from "../src/public/leadgen/look/shape";
import v1 from "../src/public/leadgen/look/shape.v1.json";

const control = "[data-lg-slide-nav] > button";
const additions: RoleDef[] = [
  { id: "header_counter", label: "Header counter", owner: "S5", elements: [] },
  { id: "rating_mark", label: "Rating mark", owner: "S3", elements: [
    { part: "part-rating", selector: "[data-lg-rating-star]" },
    { part: "part-reviews", selector: "[data-lg-rating-star]" },
  ] },
  { id: "rating_avatar", label: "Rating avatar", owner: "S3", elements: [
    { part: "part-rating", selector: "[data-lg-rating-avatar]" },
    { part: "part-reviews", selector: "[data-lg-rating-avatar]" },
  ] },
  { id: "review_byline", label: "Review byline", owner: "S4", elements: [
    { part: "part-reviews", selector: "[data-lg-review-name]" },
  ] },
  { id: "slide_control", label: "Slide control", owner: "S5", elements: [
    { part: "part-slides", selector: control },
    { part: "part-slides", selector: "[data-studio-layout-slide-nav] > button" },
    { part: "part-reviews", selector: control },
    { part: "part-reviews", selector: "[data-studio-layout-slide-nav] > button" },
    { part: "part-story", selector: control },
    { part: "part-story", selector: "[data-studio-layout-slide-nav] > button" },
  ], states: { picked: '&[aria-selected="true"], &[aria-current="true"]' } },
  { id: "compare_handle", label: "Compare handle", owner: "S5", elements: [
    { part: "part-beforeafter", selector: "[data-lg-compare-handle]" },
    { part: "part-beforeafter", selector: "[data-p06-compare-handle]" },
  ] },
  { id: "compare_label", label: "Compare label", owner: "S5", elements: [
    { part: "part-beforeafter", selector: "[data-lg-compare-label] > small" },
    { part: "part-beforeafter", selector: "[data-lg-compare-label] > strong" },
  ] },
];

describe("v2 role additions (CR-S2-33)", () => {
  it("appends the seven roles and owners after slot in the approved order", () => {
    expect(LOOK_ROLES).toHaveLength(53);
    expect(LOOK_ROLES.slice(0, 44)).toEqual([
      "page", "column", "header_row", "progress_row", "progress_track", "progress_fill", "progress_label",
      "pinned_bar", "popup", "footer_row", "frame_background", "back_button", "headline", "sub_line",
      "body_text", "helper_text", "legal_text", "highlight", "big_number", "field_label", "error_text",
      "chart_label", "chart_drawing", "answer_list", "answer_card", "answer_text", "answer_picture",
      "answer_tick", "chip", "button", "button_text", "input", "unit_switch", "slider", "slider_fill",
      "slider_handle", "info_card", "info_card_text", "group_box", "review_card", "review_text", "picture", "divider", "slot",
    ]);
    expect(LOOK_SHAPE.roles.slice(44)).toMatchObject([...additions.map(({ id, owner }) => ({ id, owner })), { id: "frame_image", owner: "S5" }, { id: "brand_strip", owner: "S5" }]);
  });

  it("uses each named file exactly once in shape and registry order", async () => {
    const dir = new URL("../src/public/leadgen/look/roles/", import.meta.url);
    const files = readdirSync(dir).filter(f => f.endsWith(".ts") && f !== "index.ts" && f !== "_template.ts");
    expect(files.sort()).toEqual(LOOK_ROLES.map(id => `${id}.ts`).sort());
    expect(ROLE_FILES).toHaveLength(LOOK_ROLES.length);
    expect(ROLES).toHaveLength(LOOK_ROLES.length);
    for (const [i, { id, owner }] of LOOK_SHAPE.roles.entries()) {
      const { role } = await import(/* @vite-ignore */ new URL(`${id}.ts`, dir).href) as { role: RoleDef };
      expect(role, id).toMatchObject({ id, owner });
      expect(LOOK_ROLES[i]).toBe(id);
      expect(ROLE_FILES[i], id).toBe(role);
      expect(ROLES[i], id).toBe(role);
      expect(roleById(id), id).toBe(role);
    }
  });

  it("declares each host in its own scope and resolves picked on the slide control itself", () => {
    const picked = (sel: string) => `${sel}[aria-selected="true"], ${sel}[aria-current="true"]`;
    for (const expected of additions) {
      const { id, elements } = expected;
      expect(roleById(id), id).toStrictEqual(expected);
      for (const part of new Set(elements.map(el => el.part))) {
        const declared = declareElements(part).filter(el => el.role === id);
        expect(declared, `${part} ${id}`).toStrictEqual(elements.filter(el => el.part === part).map(({ selector }) => ({
          role: id, selector, ...(id === "slide_control" && { states: { picked: picked(selector) } }),
        })));
      }
    }
  });

  it("keeps G1, states, phases and 168 values while expanding the preceding role in all widths", () => {
    expect(G1_ROLES).toEqual(v1.g1_roles);
    expect(STATE_NAMES).toEqual(["picked", "hover", "pressed", "off", "wrong", "stuck", "upcoming", "no_step"]);
    expect(LOOK_SHAPE.motion.phases).toEqual(["in", "out", "loop", "count"]);
    expect(LOOK_SHAPE.count).toEqual({ box: 27, text: 13, size: 6, place: 20, states: 85, motion: 17, total: 168 });
    expect(lookKeyCount()).toBe(168);
    for (const { id } of additions) {
      const base = `place.above_after.${id}`;
      const info = { group: "place", base, afterRole: id, desktop: false };
      expect(parseLookKey(base)).toEqual(info);
      expect(parseLookKey(`${base}@desktop`)).toEqual({ ...info, desktop: true });
      expect(parseLookKey(`${base}@phone`)).toEqual({ ...info, phone: true });
      expect(validateLook({ headline: { [base]: -400, [`${base}@desktop`]: 400, [`${base}@phone`]: 0 } }, "theme")).toEqual([]);
      expect(validateLook({ headline: { [base]: 401 } }, "theme")).toHaveLength(1);
      expect(validateLook({ page: { [base]: 0 } }, "theme")).toHaveLength(1);
    }
  });
});
