// Picture steps are independent of the theme's input widths and heights.
export const pictureWidths = { s: 64, m: 160, l: 300 };
export const pictureHeights = { small: 96, medium: 180, large: 236 };
export const PICTURE_PX_MAX = 2048;

export function picturePixels(axis: unknown, steps: Readonly<Record<string, number>>): number | undefined {
  if (typeof axis === "string" && Object.hasOwn(steps, axis)) return steps[axis];
  if (!axis || typeof axis !== "object" || !("custom_px" in axis)) return undefined;
  const px = axis.custom_px;
  return typeof px === "number" && Number.isInteger(px) && px >= 1 && px <= PICTURE_PX_MAX ? px : undefined;
}
