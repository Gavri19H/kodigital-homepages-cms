import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { checkLookKeys, shapeHash, validateLook, type Looks, type LookValue } from "../src/public/leadgen/look/shape";
import shape from "../src/public/leadgen/look/shape.v2.json";

// PLAN-P01 A1, Appendix A. Refusing one setting must preserve the theme's other button settings.
it("names the unavailable Layout setting and keeps the other 29 button values", () => {
  const button = {
    "box.fill.type": "gradient",
    "box.fill.colour": "brand_primary",
    "box.fill.colour2": "accent",
    "box.fill.angle": 135,
    "box.border.width": 2,
    "box.border.colour": "border",
    "box.border.style": "solid",
    "box.corners.all": 9,
    "box.pad.top": 7,
    "box.pad.right": 13,
    "box.pad.bottom": 8,
    "box.pad.left": 14,
    "text.size": 17,
    "text.weight": 500,
    "text.colour": "button_primary_text",
    "text.letter_spacing": 0.3,
    "text.line_height": "1.3x",
    "text.case": "upper",
    "text.italic": false,
    "text.align": "center",
    "size.width": "75%",
    "size.height": "52px",
    "size.min_height": 40,
    "size.max_width": 360,
    "place.layout": "row",
    "place.above": 11,
    "place.below": 15,
    "place.left": "auto",
    "place.right": "auto",
    "place.align": "center",
  } satisfies Partial<Record<keyof typeof shape.values, LookValue>>;
  const { "place.layout": layout, ...offered } = button;
  expect(Object.keys(button)).toHaveLength(30);

  const { kept, refused } = checkLookKeys({ button }, "theme");

  expect(kept).toStrictEqual({ button: offered });
  expect(refused).toEqual([
    { role: "button", key: "place.layout", reason: "Layout is not offered on the button." },
  ]);
  expect(button).toStrictEqual({ ...offered, "place.layout": layout });
});

// Appendix A hashes the shipped JSON before runtime normalisation. Only object keys are sorted.
function sortedShape(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedShape);
  if (value === null || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record).sort().map(key => [key, sortedShape(record[key])]));
}

it("returns the repeatable SHA-256 hex digest of the recursively sorted shipped shape", () => {
  const canonical = JSON.stringify(sortedShape(shape));
  const expected = createHash("sha256").update(canonical).digest("hex");
  const hash = shapeHash();
  expect(hash).toBe(expected);
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(shapeHash()).toBe(hash);
});

it("matches a known SHA-256 digest through shapeHash even when the shipped offers change", async () => {
  // A fixed input keeps this vector independent of future additions to shape.v2.json.
  const canonical = '{"colour_roles":[],"desktop":{"suffix":"@desktop"},"g1_roles":[],'
    + '"motion":{"phases":[],"values":{}},"phone":{"suffix":"@phone"},"roles":[{"id":"button"}],'
    + '"states":{"names":[],"values":{}},"values":{"text.size":{"px":[6,200],"step":0.5}},"version":2}';
  const digest = "5b6e6a11f60af4d3466e98c8335e049e089a94854fb9f9480eba28828884214f";
  expect(createHash("sha256").update(canonical).digest("hex")).toBe(digest);

  vi.resetModules();
  vi.doMock("../src/public/leadgen/look/shape.v2.json", () => ({ default: JSON.parse(canonical) }));
  try {
    const fixed = await import("../src/public/leadgen/look/shape");
    expect(fixed.shapeHash()).toBe(digest);
  } finally {
    vi.doUnmock("../src/public/leadgen/look/shape.v2.json");
    vi.resetModules();
  }
});

// Appendix A requires one named refusal even when there are no settings to iterate.
it.each([null, 5, "ab"])("refuses malformed button settings %j once without inventing keys", settings => {
  const { kept, refused } = checkLookKeys({ button: settings } as unknown as Looks, "theme");
  expect(kept).toStrictEqual({});
  expect(refused).toMatchObject([
    { role: "button", reason: "The look of button must be a set of look settings." },
  ]);
  expect(refused[0]?.key).not.toMatch(/^[01]$/);
});

it("names an unknown page element even when its settings are empty", () => {
  const { kept, refused } = checkLookKeys({ unknown: {} }, "theme");
  expect(kept).toStrictEqual({});
  expect(refused).toMatchObject([
    { role: "unknown", reason: '"unknown" is not a known page element.' },
  ]);
});

it("keeps validateLook's range and step guidance for an invalid text size", () => {
  const looks = { button: { "text.size": 201 } };
  const [issue] = validateLook(looks, "theme");
  expect(issue?.message).toBe("Text size must be a number from 6 to 200 in steps of 0.5.");
  const { kept, refused } = checkLookKeys(looks, "theme");
  expect(kept).toStrictEqual({});
  expect(refused).toEqual([{ role: "button", key: "text.size", reason: issue?.message }]);
});
