// CR-S2-41. The shape owns availability, including on roles that declare the picked state.
import { beforeAll, describe, expect, it } from "vitest";
import { rowDestinations, rowLookKey } from "../src/public/leadgen/look/binding-fields";
import { lookCss } from "../src/public/leadgen/look/css";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { lookSpecOf } from "../src/public/leadgen/look/project";
import {
  LOOK_ROLES, LOOK_SHAPE, lookKeyCount, lookKeyOffered, parseLookKey, validateLook,
} from "../src/public/leadgen/look/shape";

const offers = [
  { base: "place.row", role: "slot", choices: ["own", "with_next", "with_next_keep"] },
  { base: "place.region", role: "progress_row", choices: ["top", "under_header", "above_unit", "in_card"] },
  { base: "place.region", role: "legal_text", choices: ["top_bar", "header", "footer", "modal"] },
  { base: "place.region", role: "popup", choices: ["inline", "top", "bottom"] },
  { base: "place.region", role: "back_button", choices: ["under_header_left", "in_card", "below_card", "footer", "beside_progress", "in_header"] },
  { base: "place.region", role: "group_box", choices: ["full", "peek"] },
  { base: "place.region", role: "compare_label", choices: ["each_side", "bottom"] },
  { base: "place.region", role: "frame_image", choices: ["above_section", "below_section", "above_header", "below_footer"] },
  { base: "state.picked.marker", role: "answer_card", choices: ["fill", "outline", "tick"] },
] as const;
const widths = ["", "@desktop", "@phone"];

// Read even the declarations that bindingFields or companionTargets would filter out.
function declaredDestinations(row: MapRow) {
  const keys = [...row.look, ...Object.values(row.options).flatMap(option => Object.keys(option))];
  const companions = Object.keys(row.companions ?? {}).map(name => {
    const colon = name.indexOf(":");
    return { role: colon < 0 ? row.role : name.slice(0, colon), key: name.slice(colon + 1) };
  });
  return [
    ...keys.map(key => ({ role: row.role, key })), ...(row.binding.fields ?? []), ...companions,
  ].map(({ role, key }) => ({ role, key: rowLookKey(row, key) }));
}

// Import after collection so the I5 tests remain in their own suite.
let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);

describe("v2.4 markup offers", () => {
  it("restricts the three offers and retains the full v2 key inventory", () => {
    expect(LOOK_ROLES.filter(r => lookKeyOffered(r, "place.row"))).toEqual(["slot"]);
    expect(LOOK_ROLES.filter(r => lookKeyOffered(r, "place.region"))).toEqual([
      "progress_row", "popup", "back_button", "legal_text", "group_box", "compare_label", "frame_image",
    ]);
    expect(LOOK_ROLES.filter(r => lookKeyOffered(r, "state.picked.marker"))).toEqual(["answer_card"]);
    expect(LOOK_SHAPE.version).toBe(2);
    expect(LOOK_ROLES).toHaveLength(58);
    expect(lookKeyCount()).toBe(258);
    expect(LOOK_SHAPE.count.total).toBe(258);

    const { values, states, motion } = LOOK_SHAPE;
    const pairs = [
      ...states.names.flatMap(name => Object.keys(states.values).map(k => `state.${name}.${k}`)),
      ...motion.phases.flatMap(phase => Object.keys(motion.values).map(k => `motion.${phase}.${k}`)),
    ].filter(key => parseLookKey(key));
    const keys = (preceding: readonly string[]) => [...Object.keys(values).flatMap(key =>
      key.includes("<role>") ? preceding.map(role => key.replace("<role>", role)) : [key]), ...pairs];
    const compact = keys(["headline"]), expanded = keys(LOOK_ROLES);
    expect(compact).toHaveLength(258);
    expect(expanded).toHaveLength(315);
    for (const suffix of widths) {
      const count = (list: string[]) => LOOK_ROLES.reduce((sum, role) =>
        sum + list.filter(key => lookKeyOffered(role, key + suffix)).length, 0);
      // Count role offers separately from the scope restrictions on frame fields.
      expect(count(compact), suffix).toBe(13732);
      expect(count(expanded), suffix).toBe(16753);
    }
  });

  it("parses all widths, validates every choice by role and emits CSS only for popup placement", () => {
    const bp = { desktopMin: "900px", mobileMax: "600px" };
    const popupCss = (value: string, suffix: string) => {
      const rule = `.root{--lg-dyn-toast-place:${value}!important}`;
      if (!suffix) return rule;
      const query = suffix === "@desktop" ? "min-width: 900px" : "max-width: 600px";
      return `body:has(.root){container:lg-page / inline-size!important}@container lg-page (${query}){${rule}}`;
    };
    for (const { base, role: owner, choices } of offers) {
      const marker = base === "state.picked.marker";
      const byRole = Object.fromEntries(offers.filter(o => o.base === base).map(o => [o.role, o.choices]));
      expect(lookSpecOf(base)).toEqual({
        enum_per_role: byRole, reader: "markup", v2: expect.any(String),
        ...(marker && { only_on: ["picked"] }),
      });
      for (const suffix of widths) {
        const key = base + suffix;
        expect(parseLookKey(key)).toEqual({
          base, desktop: suffix === "@desktop", ...(suffix === "@phone" && { phone: true }),
          ...(marker ? { group: "state", state: "picked" } : { group: "place" }),
        });
        for (const role of LOOK_ROLES) {
          const allowed: readonly string[] = byRole[role] ?? [];
          expect(lookKeyOffered(role, key), `${role}:${key}`).toBe(Object.hasOwn(byRole, role));
          for (const value of [...choices, "invalid"]) {
            const look = { [role]: { [key]: value } };
            const label = `${role}:${key}=${value}`;
            for (const scope of ["part", "theme", "funnel"] as const) {
              const issues = validateLook(look, scope);
              const frameOnly = (role === "legal_text" || role === "back_button") && base === "place.region";
              const valid = allowed.includes(value) && (!frameOnly || (scope === "funnel" && !suffix));
              expect(issues.map(i => i.path), label).toEqual(valid ? [] : [`${role}.${key}`]);
            }
            if (allowed.includes(value)) {
              const popup = role === "popup" && base === "place.region";
              expect(lookCss(".root", look, bp), label).toBe(popup ? popupCss(value, suffix) : "");
            }
          }
        }
        expect(validateLook({ [owner]: { [key]: "invalid" } }, "part")).toHaveLength(1);
      }
    }
    for (const name of [...LOOK_SHAPE.states.names, "unknown"]) for (const suffix of widths) {
      if (name === "picked") continue;
      const key = `state.${name}.marker${suffix}`;
      expect(parseLookKey(key)).toBeNull();
      expect(lookKeyOffered("answer_card", key)).toBe(false);
      expect(validateLook({ answer_card: { [key]: "tick" } }, "part")).toHaveLength(1);
    }
  });

  it("checks real destinations and makes strict I5 identify every prohibited role", () => {
    const rows = MAP_ROWS.filter(row => row.kind === "look");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const declared = declaredDestinations(row);
      expect(declared.length, row.control).toBeGreaterThan(0);
      for (const { role, key } of [...declared, ...rowDestinations(row)]) {
        expect(lookKeyOffered(role, key), `${row.control} ${role}:${key}`).toBe(true);
      }
    }

    const disclosure = rows.find(row => row.control === "theme-frame/disclosure/where-it-goes")!;
    expect(disclosure).toMatchObject({ role: "legal_text", look: ["place.region"],
      binding: { owner: "frame", path: "disclosure.location" } });
    expect(i5.strictProblems(disclosure)).toEqual([]);

    for (const { base, role: owner } of offers) for (const suffix of widths) {
      const key = base + suffix;
      const good: MapRow = {
        control: `planted/style/${base}`, entry: "part-choice", kind: "look", owner: "S2", why: "",
        binding: { kind: "scalar", owner: "part", path: "props.value", valueMap: [] },
        look_kind: base.startsWith("state.") ? "state" : "value", role: owner, look: [key], options: {}, desktop: false,
      };
      const problems = (role: string) => {
        if (base !== "place.region" || (role !== "legal_text" && role !== "back_button")) return [];
        // A part cannot write a disclosure location or back button position.
        const value = role === "legal_text" ? "header" : "in_card";
        return [{ check: "write-through", control: good.control,
          detail: `stored "${value}" at part:props.value gives {}, want {"${key}":"${value}"}` }];
      };
      expect(i5.strictProblems(good), key).toEqual(problems(owner));
      for (const role of LOOK_ROLES) {
        const offered = offers.some(o => o.base === base && o.role === role);
        expect(i5.strictProblems({ ...good, role }), `${role}:${key}`).toEqual(offered ? problems(role) : [
          { check: "role", control: good.control, detail: `"${key}" is not offered on "${role}"` },
        ]);
      }
    }
  });
});
