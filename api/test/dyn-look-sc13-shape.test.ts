import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROLES, roleById, type RoleDef } from "../src/public/leadgen/look/roles";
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
    expect(LOOK_ROLES).toHaveLength(58);
    expect(LOOK_ROLES.slice(0, 44)).toEqual([
      "page", "column", "header_row", "progress_row", "progress_track", "progress_fill", "progress_label",
      "pinned_bar", "popup", "footer_row", "frame_background", "back_button", "headline", "sub_line",
      "body_text", "helper_text", "legal_text", "highlight", "big_number", "field_label", "error_text",
      "chart_label", "chart_drawing", "answer_list", "answer_card", "answer_text", "answer_picture",
      "answer_tick", "chip", "button", "button_text", "input", "unit_switch", "slider", "slider_fill",
      "slider_handle", "info_card", "info_card_text", "group_box", "review_card", "review_text", "picture", "divider", "slot",
    ]);
    expect(LOOK_SHAPE.roles.slice(44)).toMatchObject([...additions.map(({ id, owner }) => ({ id, owner })), { id: "frame_image", owner: "S5" }, { id: "brand_strip", owner: "S5" },
      ...["header_logo", "header_name", "header_badge"].map(id => ({ id, owner: "S5" })), { id: "link", owner: "S3" }, { id: "list_icon", owner: "S3" }]);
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


  it("keeps G1, states, phases and 258 values while expanding the preceding role in all widths", () => {
    expect(G1_ROLES).toEqual(v1.g1_roles);
    expect(STATE_NAMES).toEqual(["picked", "hover", "pressed", "off", "wrong", "stuck", "upcoming", "no_step", "open", "focus", "valid", "done", "busy"]);
    expect(LOOK_SHAPE.motion.phases).toEqual(["in", "out", "loop", "count"]);
    expect(LOOK_SHAPE.count).toEqual({ box: 32, text: 14, size: 10, place: 22, states: 152, motion: 28, total: 258 });
    expect(lookKeyCount()).toBe(258);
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
