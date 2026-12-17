import { describe, expect, it } from "vitest";
import { FORMAT_DEFS, formatValue } from "../src/public/leadgen/dynamic/l1/formats";

// F9 (CONTRACT §8): "Format of a value" gains "country name" (IL → Israel).
describe("country name format", () => {
  const en = { locale: "en-US" };
  it("country_name: IL→Israel, us→United States, unknown code unchanged, empty → empty", () => {
    expect(formatValue("IL", "country_name", en)).toBe("Israel");
    expect(formatValue("us", "country_name", en)).toBe("United States");
    expect(formatValue("QQ", "country_name", en)).toBe("QQ");
    expect(formatValue("Israel", "country_name", en)).toBe("Israel");
    expect(formatValue("", "country_name", en)).toBe("");
    expect(formatValue(undefined, "country_name", en)).toBe("");
    expect(formatValue("DE", "country_name", { locale: "de" })).toBe("Deutschland");
    expect(formatValue("IL", "country_name", { locale: "not a tag!" })).toBe("IL");
  });

  it("offered for text values", () => {
    const def = FORMAT_DEFS.find(format => format.id === "country_name");
    expect(def?.label).toBe("Country name (IL → Israel)");
    expect(def?.for).toEqual(["text", "choice"]);
  });
});
