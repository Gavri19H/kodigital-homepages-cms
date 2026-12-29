import { describe, expect, it } from "vitest";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/colour";
import {
  FRAME_BRAND_LOGO_LAYOUTS, FRAME_ELEMENT_ALIGNS, FRAME_FREE_TEXT_LIST_STYLES, FRAME_FREE_TEXT_SLOTS, FRAME_SIZES,
} from "../src/public/leadgen/designs/frames";
import { ROLES, roleById } from "../src/public/leadgen/look/roles";
import { ROLE_FILES } from "../src/public/leadgen/look/roles/index";
import {
  G1_ROLES, LOOK_ROLES, LOOK_SHAPE, indexedLookOffered, lookKeyCount, lookKeyOffered, parseLookKey, validateLook,
} from "../src/public/leadgen/look/shape";
import v1 from "../src/public/leadgen/look/shape.v1.json";

const enums = {
  "size.picture_step": { brand_strip: FRAME_SIZES, frame_image: FRAME_SIZES },
  "box.corner_preset": { info_card: ["theme", "square", "rounded"] },
  "place.frame_slot": { frame_image: ["above_section", "below_section", "above_header", "below_footer"] },
  "place.frame_align": {
    footer_row: ["left", "center", "right"], frame_image: ["left", "center", "right"],
    body_text: FRAME_ELEMENT_ALIGNS, brand_strip: FRAME_ELEMENT_ALIGNS,
  },
  "text.list_style": { footer_row: FRAME_FREE_TEXT_LIST_STYLES },
  "box.bar_colour_mode": { chart_drawing: ["one", "position", "per_bar"] },
  "place.brand_slot": { brand_strip: FRAME_FREE_TEXT_SLOTS },
  "place.region": {
    legal_text: ["top_bar", "header", "footer", "modal"],
    progress_row: ["top", "under_header", "above_unit", "in_card"],
    popup: ["inline", "top", "bottom"],
    back_button: ["under_header_left", "in_card", "below_card", "footer", "beside_progress", "in_header"],
    compare_label: ["each_side", "bottom"],
    group_box: ["full", "peek"],
    frame_image: FRAME_FREE_TEXT_SLOTS,
  },
  "place.variant": {
    frame_background: ["flat", "brand", "brand_gradient"],
    back_button: ["hidden", "text", "icon_text", "arrow_only", "button", "round_icon"],
    answer_card: ["buttons", "list", "cards", "icon_cards", "picture_right", "pills"],
    progress_label: ["label", "no_label"],
    brand_strip: FRAME_BRAND_LOGO_LAYOUTS,
    chart_drawing: ["continuous", "segments", "smooth", "blocks", "one_colour"],
    header_logo: ["small", "medium", "large"],
  },
};
const row = ["own", "with_next", "with_next_keep"];
const offers: Record<string, Record<string, readonly string[]>> = {
  ...enums,
  "box.bar_colour": { chart_drawing: [...FUNNEL_TOKEN_ROLES, "#Ab12Cd", "#ab12cd80"] },
  "place.row": { slot: row },
};
const frame: Record<string, readonly string[]> = {
  frame_background: ["place.variant"],
  back_button: ["place.variant", "place.region"], legal_text: ["place.region"], info_card: ["box.corner_preset"],
};
const indexed = [
  { path: "footer.blocks.$row.list_style", scope: "funnel", role: "footer_row", key: "text.list_style" },
  { path: "footer.blocks.$row.align", scope: "funnel", role: "footer_row", key: "place.frame_align" },
  { path: "props.bars.items.$row.colour", scope: "part", role: "chart_drawing", key: "box.bar_colour" },
  { path: "brand_logos.items.$row.size", scope: "funnel", role: "brand_strip", key: "size.picture_step" },
  { path: "images.$row.size", scope: "funnel", role: "frame_image", key: "size.picture_step" },
  { path: "images.$row.slot", scope: "funnel", role: "frame_image", key: "place.frame_slot" },
  { path: "images.$row.align", scope: "funnel", role: "frame_image", key: "place.frame_align" },
  { path: "free_text.$row.align", scope: "funnel", role: "body_text", key: "place.frame_align" },
] as const;

describe("v2.3 markup additions (CR-S2-39 and CR-S2-35)", () => {
  it("resolves the 58 roles in order and parses the full inventory at all three widths", () => {
    expect(LOOK_SHAPE.version).toBe(2);
    expect(LOOK_ROLES).toHaveLength(58);
    expect(LOOK_ROLES.slice(-8)).toEqual(["compare_label", "frame_image", "brand_strip", "header_logo", "header_name", "header_badge", "link", "list_icon"]);
    expect([...ROLES.slice(-7, -5), ...ROLES.slice(-2)]).toMatchObject([
      { id: "frame_image", label: "Frame image", owner: "S5" },
      { id: "brand_strip", label: "Brand strip", owner: "S5" },
      { id: "link", label: "Link", owner: "S3" },
      { id: "list_icon" },
    ]);
    for (const [i, { id, owner }] of LOOK_SHAPE.roles.entries()) {
      expect(roleById(id), id).toMatchObject({ id, owner, elements: expect.any(Array) });
      expect(ROLE_FILES[i], id).toBe(roleById(id));
      expect(ROLES[i], id).toBe(roleById(id));
    }
    expect(G1_ROLES).toEqual(v1.g1_roles);
    expect(LOOK_SHAPE.count).toEqual({ box: 32, text: 14, size: 10, place: 22, states: 152, motion: 28, total: 258 });
    expect(lookKeyCount()).toBe(258);
    const { values, states, motion } = LOOK_SHAPE;
    const keys = Object.keys(values).flatMap(k => k.includes("<role>") ? LOOK_ROLES.map(r => k.replace("<role>", r)) : [k]);
    for (const name of states.names) for (const [key, spec] of Object.entries(states.values)) {
      if (typeof spec === "string" || spec.only_on?.includes(name) !== false) keys.push(`state.${name}.${key}`);
    }
    for (const phase of motion.phases) for (const [key, spec] of Object.entries(motion.values)) {
      if (typeof spec === "string" || spec.only_on_phase?.includes(phase) !== false) keys.push(`motion.${phase}.${key}`);
    }
    expect(new Set(keys).size).toBe(315);
    for (const base of keys) {
      const info = parseLookKey(base);
      expect(info, base).toMatchObject({ base, desktop: false });
      expect(parseLookKey(base + "@desktop")).toEqual({ ...info, desktop: true });
      expect(parseLookKey(base + "@phone")).toEqual({ ...info, phone: true });
    }
  });

  it("offers the approved markup choices on each role and preserves the existing variants and row choices", () => {
    expect(LOOK_SHAPE.values["box.frame_colour"]).toEqual({
      reader: "markup", only_roles: ["frame_background"], enum: FUNNEL_TOKEN_ROLES,
    });
    expect(LOOK_SHAPE.values["size.frame_width"]).toEqual({
      reader: "markup", only_roles: ["frame_background"], int: [1, Number.MAX_SAFE_INTEGER],
    });
    const frameColours = [
      "brand_primary", "brand_secondary", "accent", "success", "error", "page_background",
      "card_background", "surface_wash", "border", "text_primary", "text_muted",
      "button_primary_bg", "button_primary_text", "button_secondary_bg",
    ];
    for (const [key, valid, invalid] of [
      ["box.frame_colour", frameColours, ["#Ab12Cd", "#ab12cd80", "#abc", "blend"]],
      ["size.frame_width", [1, 500, Number.MAX_SAFE_INTEGER], [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "500"]],
    ] as const) {
      const allowed = new Set<string | number>(valid);
      for (const role of LOOK_ROLES) {
        const offered = role === "frame_background";
        expect(lookKeyOffered(role, key), `${role} ${key}`).toBe(offered);
        for (const value of [...valid, ...invalid]) {
          const issues = validateLook({ [role]: { [key]: value } }, "funnel");
          expect(issues, `${role} ${key} ${value}`).toHaveLength(offered && allowed.has(value) ? 0 : 1);
        }
      }
    }
    expect(LOOK_ROLES.filter(r => lookKeyOffered(r, "box.bar_colour"))).toEqual(["chart_drawing"]);
    expect(LOOK_SHAPE.values["box.bar_colour"]).toMatchObject({ oneOf: ["colour"] });
    expect(LOOK_SHAPE.values["place.row"]).toMatchObject({ enum_per_role: { slot: row } });
    for (const [key, enum_per_role] of Object.entries(enums)) {
      expect(LOOK_SHAPE.values[key], key).toMatchObject({ enum_per_role });
    }
    for (const [key, byRole] of Object.entries(offers)) {
      expect(LOOK_SHAPE.values[key], key).toMatchObject({ reader: "markup" });
      const samples = new Set([...Object.values(byRole).flat(), "blend", "#abc"]);
      for (const role of LOOK_ROLES) {
        const allowed = byRole[role] ?? [];
        expect(lookKeyOffered(role, key), `${role} ${key}`).toBe(allowed.length > 0);
        const field = indexed.find(f => f.role === role && f.key === key);
        for (const value of samples) {
          const input = field ? { items: { 0: value } } : value;
          const issues = validateLook({ [role]: { [key]: input } }, field?.scope ?? (frame[role]?.includes(key) ? "funnel" : "part"));
          expect(issues, `${role} ${key} ${value}`).toHaveLength(allowed.includes(value) ? 0 : 1);
          if (field) for (const scope of ["part", "funnel", "theme"] as const) {
            expect(validateLook({ [role]: { [key]: value } }, scope), `${role} ${key} scalar on ${scope}`).toHaveLength(1);
          }
        }
      }
    }
  });

  it("accepts sparse items only for the eight approved destinations and keeps bar mode scalar", () => {
    expect(LOOK_SHAPE.field_forms?.indexed_markup).toEqual(indexed);
    for (const { path, scope, role, key } of indexed) {
      const choices = offers[key]![role]!;
      const items = { 0: choices[0], 7: choices.at(-1) };
      const look = { [role]: { [key]: { items } } };
      expect(indexedLookOffered(role, key, scope, path), path).toBe(true);
      expect(indexedLookOffered(role, key, scope, path + ".extra")).toBe(false);
      expect(indexedLookOffered(role, "text.align", scope, path)).toBe(false);
      expect(validateLook({ [role]: { "text.align": { items: { 0: "left" } } } }, scope)).toHaveLength(1);
      for (const other of LOOK_ROLES) expect(indexedLookOffered(other, key, scope, path)).toBe(other === role);
      for (const where of ["part", "funnel", "theme"] as const) {
        expect(indexedLookOffered(role, key, where, path)).toBe(where === scope);
        expect(validateLook(look, where), path).toHaveLength(where === scope ? 0 : 1);
      }
      for (const index of ["01", "-1", "1.5", "9007199254740992"]) {
        expect(validateLook({ [role]: { [key]: { items: { ...items, [index]: choices[0] } } } }, scope)).toHaveLength(1);
      }
      const invalid = { [role]: { [key]: { items: { ...items, 3: "invalid" } } } };
      expect(validateLook(invalid, scope)).toMatchObject([{ path: `${role}.${key}.items.3`, code: "invalid_look" }]);
    }
    expect(validateLook({ brand_strip: { "place.frame_align": { items: { 0: "left" } } } }, "funnel")).toHaveLength(1);
    const mode = "box.bar_colour_mode";
    expect(indexedLookOffered("chart_drawing", mode, "part", "props.dyn.chart.bar_colour")).toBe(false);
    expect(validateLook({ chart_drawing: { [mode]: { items: { 0: "per_bar" } } } }, "part")).toHaveLength(1);
  });
});
