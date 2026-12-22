import { beforeAll, describe, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import {
  headerDisplayModeIssues, projectHeaderArea, validateHeaderArea,
} from "../src/public/leadgen/dynamic/header-area/model";
import { dynQuoteAreas, dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { resolveQuoteDyn } from "../src/public/leadgen/resolver";
import { makeFakeDb } from "./helpers/admin-test-kit";

const header = { section: "lgs_head", slots: ["left", "centre", "right", "left"] };

describe("F6 header section and slot assignments", () => {
  beforeAll(() => ensureDynamicRegistered());

  it("allows shared slots and adds header to the existing display modes", () => {
    expect(validateHeaderArea(header)).toEqual([]);
    const field = dynSectionFields().find(def => def.key === "display_mode")!;
    for (const mode of ["screen", "popup", "header"]) {
      expect(field.validate(mode)).toEqual([]);
      expect(field.project(mode)).toBe(mode);
    }
    expect(field.validate("inline")).toMatchObject([{ code: "invalid_display_mode" }]);
  });

  it("reports the malformed setting or slot and publishes no partial assignment", () => {
    const invalid: [unknown, string][] = [
      [null, ""], [[], ""], [{ slots: ["left"] }, "section"],
      [{ ...header, section: 123456 }, "section"], [{ ...header, section: " " }, "section"],
      [{ ...header, section: "bad/id" }, "section"], [{ ...header, extra: true }, "extra"],
      [{ section: header.section }, "slots"], [{ ...header, slots: "left" }, "slots"],
      [{ ...header, slots: ["middle"] }, "slots[0]"], [{ ...header, slots: ["Left"] }, "slots[0]"],
      [{ ...header, slots: ["left", 2] }, "slots[1]"],
    ];
    for (const [value, path] of invalid) {
      expect(validateHeaderArea(value), JSON.stringify(value)).toEqual([
        { path, code: expect.stringMatching(/\S/), message: expect.stringMatching(/\S/) },
      ]);
      expect(projectHeaderArea(value)).toBeUndefined();
    }
  });

  it("preserves part order in projection and leaves an unset quote empty", async () => {
    const settings = { section: "lgs_head", slots: ["right", "left"] };
    expect(projectHeaderArea(settings)).toStrictEqual(settings);
    const { db } = makeFakeDb();
    const ids = { quoteId: 1, funnelId: 2, variantId: 3 };
    expect((await resolveQuoteDyn(db, undefined, ids)).dyn).toBeUndefined();
    const stored = JSON.stringify({ header: JSON.stringify(header) });
    expect((await resolveQuoteDyn(db, stored, ids)).dyn).toStrictEqual({ quote: { header } });
  });

  it("registers a single header area that references only the projected section", () => {
    ensureDynamicRegistered();
    const areas = dynQuoteAreas().filter(def => def.area === "header");
    expect(areas).toHaveLength(1);
    const area = areas[0]!;
    expect(area.lane).toBe("header-area");
    expect(area.validate(header)).toEqual([]);
    expect(area.validate(null)).toHaveLength(1);
    for (const section of ["lgs_head", "lgs_other"]) {
      expect(area.sections?.(area.project({ ...header, section }))).toEqual([section]);
    }
    expect(area.sections?.(area.project(undefined))).toEqual([]);
  });

  it("accepts only the newer engine and catches a guard that allows both", () => {
    const leaks = (guard: typeof headerDisplayModeIssues) => [
      ...(guard("classic").length === 0 ? ["classic accepted"] : []),
      ...(guard("dyn").length > 0 ? ["dyn refused"] : []),
    ];
    expect(leaks(headerDisplayModeIssues)).toEqual([]);
    expect(headerDisplayModeIssues("classic")).toMatchObject([
      { path: "display_mode", message: expect.stringMatching(/\S/) },
    ]);
    const permissiveGuard = () => [];
    expect(leaks(permissiveGuard)).toEqual(["classic accepted"]);
  });
});
