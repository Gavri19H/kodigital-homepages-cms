// Only validated numbers and closed weight names reach the inline styles.
export const TEXT_LINE_HEIGHT_PCT = { min: 80, max: 300 } as const;
export const TEXT_SIZE_PX = { min: 8, max: 144 } as const;

export function isTextSizePx(value: unknown): value is number {
  return typeof value === "number" && value >= TEXT_SIZE_PX.min && value <= TEXT_SIZE_PX.max;
}

export const TEXT_WEIGHTS = { light: 300, regular: 400, semi_bold: 600, bold: 700, extra_bold: 800, black: 900 } as const;
