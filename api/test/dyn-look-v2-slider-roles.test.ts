import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROLES, roleById, type RoleDef } from "../src/public/leadgen/look/roles";
import { ROLE_FILES } from "../src/public/leadgen/look/roles/index";
import { G1_ROLES, LOOK_ROLES, lookKeyCount } from "../src/public/leadgen/look/shape";
import v1 from "../src/public/leadgen/look/shape.v1.json";
import v2 from "../src/public/leadgen/look/shape.v2.json";

const ids = v2.roles.map(role => role.id);

describe("v2 slider roles (CR-S4-10)", () => {
  it("lists the track, fill and handle together in the 58-role shape and registry", () => {
    expect(ids).toHaveLength(58);
    const start = ids.indexOf("slider");
    expect(ids.slice(start, start + 3)).toEqual(["slider", "slider_fill", "slider_handle"]);
    expect(LOOK_ROLES).toEqual(ids);
    expect(ROLE_FILES.map(role => role.id)).toEqual(ids);
    expect(ROLES.map(role => role.id)).toEqual(ids);
    expect(v2.count.total).toBe(253);
    expect(lookKeyCount()).toBe(253);
  });

  it("keeps the S4 slider starters empty and registers separate fill and handle elements at runtime", () => {
    for (const [id, label] of [["slider_fill", "Slider fill"], ["slider_handle", "Slider handle"]] as const) {
      expect(v2.roles.find(role => role.id === id)).toMatchObject({ owner: "S4", elements: [] });
      expect(roleById(id)).toEqual({ id, label, owner: "S4", elements: [{ part: "part-slider", selector: id === "slider_fill" ? ".lg-range-fill" : ".lg-range-handle" }] });
    }
  });

  it("loads exactly one file per role under its own name", async () => {
    const dir = new URL("../src/public/leadgen/look/roles/", import.meta.url);
    const files = readdirSync(dir).filter(f => f.endsWith(".ts") && f !== "index.ts" && f !== "_template.ts");
    expect(files.sort()).toEqual(ids.map(id => `${id}.ts`).sort());
    for (const id of ids) {
      const { role } = await import(/* @vite-ignore */ new URL(`${id}.ts`, dir).href) as { role: RoleDef };
      expect(role.id).toBe(id);
      expect(roleById(id)).toBe(role);
    }
  });

  it("preserves the previous v2 order and the frozen G1 membership", () => {
    expect(ids.filter(id => id !== "slider_fill" && id !== "slider_handle")).toEqual([
      "page", "column", "header_row", "progress_row", "progress_track", "progress_fill", "progress_label",
      "pinned_bar", "popup", "footer_row", "frame_background", "back_button", "headline", "sub_line",
      "body_text", "helper_text", "legal_text", "highlight", "big_number", "field_label", "error_text",
      "chart_label", "chart_drawing", "answer_list", "answer_card", "answer_text", "answer_picture",
      "answer_tick", "chip", "button", "button_text", "input", "unit_switch", "slider", "info_card",
      "info_card_text", "group_box", "review_card", "review_text", "picture", "divider", "slot", "header_counter", "rating_mark", "rating_avatar", "review_byline", "slide_control", "compare_handle", "compare_label", "frame_image", "brand_strip",
      "header_logo", "header_name", "header_badge", "link", "list_icon",
    ]);
    expect(v2.g1_roles).toEqual(v1.g1_roles);
    expect(G1_ROLES).toEqual(v1.g1_roles);
  });
});
