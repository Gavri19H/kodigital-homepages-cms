// D1b, REQUESTS 2084. A theme can draw a solid border up to 24px on an answer.
import { describe, expect, it } from "vitest";
import * as shape from "../src/public/leadgen/look/shape";
import * as save from "../src/public/leadgen/look/save";
import spec from "../src/public/leadgen/look/shape.v2.json";

const role = "answer_card";
const key = "box.border.width";
const scope = "theme";
const widths = [21, 24];
const refusal = { role, key, reason: expect.stringMatching(/\S/) };

describe("Border width contract", () => {
  it("offers 0 through 24 whole pixels", () => {
    expect(spec.values[key].px).toEqual([0, 24]);
  });

  it.each(widths)("keeps %ipx in the theme PATCH", width => {
    const changes = { [key]: width };
    expect(shape.validateLook({ [role]: changes }, scope)).toEqual([]);
    const plan = save.planLookSave({ scope, targetId: "sample", current: {}, rows: [], role, changes });
    expect(save.lookSaveRequests(plan)).toMatchObject([{ method: "PATCH", body: { looks: { [role]: changes } } }]);
  });

  it("names the border and its permitted range when refusing 25px", () => {
    const changes = { [key]: 25 };
    const message = /border width.*0 to 24/i;
    expect(shape.validateLook({ [role]: changes }, scope)).toMatchObject([
      { path: role + "." + key, message: expect.stringMatching(message) },
    ]);
    expect(() => save.planLookSave({ scope, targetId: "sample", current: {}, rows: [], role, changes })).toThrow(message);
  });

  // Foundation v1.1 ships on sibling lanes. Require both exports at runtime even on the pre-merge base.
  it.each([...widths, 25])("checks %ipx by key", width => {
    const checkLookKeys = Reflect.get(shape, "checkLookKeys");
    const looks = { [role]: { [key]: width } };
    const result = checkLookKeys(looks, scope);
    expect(result.refused).toMatchObject(width === 25 ? [refusal] : []);
    if (width === 25) expect(result.kept[role]?.[key]).toBeUndefined();
    else expect(result.kept).toEqual(looks);
  });
});
