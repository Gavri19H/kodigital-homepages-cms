import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";

function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [control, ...flatten(control.items ?? [])]);
}

const styles = ["part-choice", "part-button"].flatMap(id => {
  const entry = CATALOGUE.find(entry => entry.id === id)!;
  return flatten(entry.controls.filter(control => control.tab === "Style"));
});

describe("shipped catalogue control drawings", () => {
  it("keeps the drawing for every picture option in Choice and Button Style", () => {
    expect(styles.filter(control => control.t === "pics")).toMatchObject([
      {
        id: "part-choice/style/look",
        options: [
          { label: "Buttons", m: "m-col" },
          { label: "List with circles", html: expect.stringContaining("border-radius:50%;border:1px solid #8A93A3") },
          { label: "Tall cards", html: expect.stringContaining("width:14px;height:26px") },
          { label: "Icon cards", m: "m-icon" },
          { label: "Picture on the right", html: expect.stringContaining("justify-content:flex-end") },
          { label: "Pills", html: expect.stringContaining("width:24px;height:8px;border-radius:6px") },
        ],
      },
      {
        id: "part-choice/style/picked-answer-looks",
        options: [
          // R7 K4 (A8): outside Car pickers the picked answer is a solid fill with white words.
          { label: "Filled", html: expect.stringContaining("background:#A00101;color:#fff") },
          { label: "Outline", html: expect.stringContaining("border:2px solid #A00101") },
          { label: "Tick mark", html: expect.stringContaining(">✓</span>") },
          { label: "Funnel default", html: expect.stringContaining("border:1px dashed #8A93A3") },
        ],
      },
      {
        id: "part-button/style/look",
        options: [
          { label: "Filled", m: "m-bf" },
          { label: "Outline", m: "m-bo" },
          { label: "Soft", m: "m-bs" },
          { label: "Text link", m: "m-bl" },
        ],
      },
    ]);
  });

  it("carries the swatch alongside each colour's drawn role, including nested colours", () => {
    const colours = styles.filter(control => control.t === "color");
    expect(colours.map(({ id, drawn, swatch }) => [id, drawn, swatch])).toEqual([
      ["part-choice/style/card-colour", "Theme card", "#FFFFFF"],
      ["part-choice/style/picked-answer-colour", "Theme: Brand", "#A00101"],
      ["part-choice/style/more-style/icon-colour", "Theme: Brand", "#A00101"],
      ["part-choice/style/more-style/answer-text-colour", "Theme: Text", "#FFFFFF"],
      ["part-button/style/disabled-fill", "Theme", "#F9B3B0"],
      ["part-button/style/colour", "Theme: Button", "#A00101"],
    ]);
    for (const [id, drawn, swatch] of [
      ["part-picture-answers/style/card-colour", "Theme card", "#FFFFFF"],
      ["part-multi-select/style/card-colour", "Theme card", "#FFFFFF"],
      ["part-yes-no/style/card-colour", "Theme card", "#FFFFFF"],
      ["part-car/style/card-colour", "Theme card", "#FFFFFF"],
      ["part-number/style/number-colour", "Theme", "#0F1F3D"],
      ["part-slider/style/number-colour", "Theme", "#0F1F3D"],
      ["part-amount/style/number-colour", "Theme", "#0F1F3D"],
    ] as const) {
      const entry = CATALOGUE.find(item => item.id === id.split("/")[0])!;
      expect(flatten(entry.controls).filter(control => control.id === id), id)
        .toMatchObject([{ t: "color", tab: "Style", drawn, swatch }]);
    }
  });

  it("preserves explicit group open flags and leaves unspecified flags absent", () => {
    const groups = styles.filter(control => control.t === "group");
    expect(groups.map(({ id, open }) => [id, open])).toEqual([
      ["part-choice/style/pictures-and-icons-on-the-answers", true],
      ["part-choice/style/more-style", undefined],
      ["part-button/style/more-style", undefined],
    ]);
    const headline = CATALOGUE.find(entry => entry.id === "part-headline")!;
    expect(headline.controls.find(control => control.id === "part-headline/content/values-from-answers"))
      .toMatchObject({ t: "group", open: false });
  });

  it("omits entry canvas, overlay and board artwork", () => {
    const withArtwork = CATALOGUE.filter(entry => "canvas" in entry || "overlay" in entry || "board" in entry);
    expect(withArtwork.map(entry => entry.id)).toEqual([]);
  });
});
