// Item 76 (REQUESTS.csv file line 2293, OM2-05): a tick is offered on exactly the roles whose elements name the label it is
// drawn after (look/roles.ts RoleElement.tick), and on no other: elsewhere the setting would draw nothing.
import { describe, expect, it } from "vitest";
import { LOOK_ROLES, LOOK_SHAPE, lookKeyOffered, validateLook } from "../src/public/leadgen/look/shape";
import { ROLES } from "../src/public/leadgen/look/roles";

const draws = LOOK_ROLES.filter(role => ROLES.some(def => def.id === role && def.elements.some(el => el.tick)));

describe("the tick of a picked, hovered or pressed answer", () => {
  it("some role draws one, or the comparison below proves nothing", () => expect(draws).toContain("answer_card"));

  it.each(LOOK_SHAPE.states.names)("state %s: offered exactly where it is drawn", state => {
    expect(LOOK_ROLES.filter(role => lookKeyOffered(role, `state.${state}.tick`))).toEqual(draws);
  });

  it("a role without a tick label refuses the value, the answer card takes it", () => {
    expect(validateLook({ button: { "state.picked.tick": "show" } }, "part").length).toBeGreaterThan(0);
    expect(validateLook({ answer_card: { "state.picked.tick": "show" } }, "part")).toEqual([]);
  });
});
