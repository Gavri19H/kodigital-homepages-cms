export const sheetFonts = { lexend: "Lexend", roboto: "Roboto", poppins: "Poppins" };

export function isSheetFont(value: unknown): value is keyof typeof sheetFonts {
  return typeof value === "string" && Object.hasOwn(sheetFonts, value);
}

export function isSheetDuration(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 5000;
}
