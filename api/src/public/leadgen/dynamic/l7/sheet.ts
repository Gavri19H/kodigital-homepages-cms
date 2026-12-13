import type { PublicSectionConfig } from "../../config-dto";
import { selfHostedFontFaceCss } from "../../designs/fonts.generated";
import { THEME_FONT_STACKS } from "../../designs/theme";
import type { DynIssue, DynSectionFieldDef } from "../registry";
import type { PopupSheet } from "./popups-model";
import { isSheetDuration, isSheetFont, sheetFonts } from "./sheet-settings";

// Stored on the pop-up section itself. Every trigger opening the same sheet
// shares its drawing, including buttons with no associated quote rule.
function readSheet(raw: unknown, issues: DynIssue[]): PopupSheet | undefined {
  const invalid = (path: string) => issues.push({
    code: "invalid_popup_sheet", path, message: "Choose a sheet font or enter a whole duration from 0 to 5000 ms.",
  });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    invalid("");
    return;
  }
  const sheet: PopupSheet = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "font" && isSheetFont(value)) {
      sheet.font = value;
    } else if ((key === "backdrop_ms" || key === "enter_ms" || key === "exit_ms") && isSheetDuration(value)) {
      sheet[key] = value;
    } else invalid(key);
  }
  return !issues.length && Object.keys(sheet).length ? sheet : undefined;
}

export const sheetField: DynSectionFieldDef = {
  lane: "l7", key: "popup_sheet", packs: ["l7"],
  validate(value) {
    const issues: DynIssue[] = [];
    readSheet(value, issues);
    return issues;
  },
  project: value => readSheet(value, []),
};

export function sheetFontCss(sections: readonly PublicSectionConfig[], themeFont?: unknown): string {
  const families = new Set<string>();
  let css = "";
  for (const section of sections) {
    if (section.display_mode !== "popup") continue;
    const own = section.dyn?.popup_sheet ? readSheet(section.dyn.popup_sheet, [])?.font : undefined;
    const font = own ?? themeFont;
    if (!isSheetFont(font) || !/^[a-zA-Z0-9_-]+$/.test(section.section_public_id)) continue;
    families.add(sheetFonts[font]);
    // A theme default follows the resolved shape, including sheet-on-phone rules.
    const scope = (own ? "" : ".lg-dyn-popup--sheet > ") + `[data-lg-section-id="${section.section_public_id}"]`;
    css += `${scope},${scope} :is([data-component-type],.lg-headline,.lg-subheadline,.lg-label,.lg-text,.lg-btn,.lg-input,button){font-family:${THEME_FONT_STACKS[font]}!important}`;
  }
  return selfHostedFontFaceCss(families) + css;
}
