import { themeLibraryActions } from "../src/admin/leadgen/quotes-tabs/themes";
import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";

// Recorded from the served THEME_MGR_SCRIPT at b68b101dc before B1d moves the controls. Since bb5ee91bd the script also marks an answer
// the server refused (three lines, 149 characters), and "Save as new theme" takes the funnel's looks along (six lines, 230 characters, compared
// line by line). Since 0d0bd0076 its preview has the page's own margin of 0 (14 characters): length, bytes and hash below are taken again
// from there; the payload is unchanged. Since 2e9243edf its preview asks for the page's font files (one request header, 23 characters;
// without it the script is the one recorded before).
const BASE_PAYLOAD = `{
        name: 'New theme',
        roles: {
          brand_primary: '#1B3A5C', accent: '#2E6BB0', page_bg: '#FFFFFF',
          card: '#FFFFFF', text: '#1A1F36', success: '#0E7C3A', error: '#B23A2C'
        },
        typography: { headline_font: 'Newsreader', body_font: 'Inter', base_px: 16 },
        controls: { field_height: 'medium', button_size: 'm', corners: 'rounded' }
      }`;
const BASE_LENGTH = 65_536;
const BASE_BYTES = 65_544;
const BASE_SHA256 = "11fa11beaa3759bba9e85f0305d97dedaf43ce16a35159ca9efab9ba4c6a0f43";

test("wireNewTheme keeps the complete new-theme payload byte-identical", () => {
  const payload = THEME_MGR_SCRIPT.match(
    /function wireNewTheme\(\) \{[\s\S]*?var payload = (\{[\s\S]*?\n      \});/,
  )?.[1];
  expect(payload).toBe(BASE_PAYLOAD);
});

test("the entire served Themes script stays byte-identical", () => {
  // B059, S0-0341: a failing server is told in one plain sentence. Without exactly these lines it is the script of before.
  const before = THEME_MGR_SCRIPT.replace(themeLibraryActions(true), () => themeLibraryActions(false));
  expect(before).not.toBe(THEME_MGR_SCRIPT);
  expect(before.length).toBe(BASE_LENGTH);
  expect(Buffer.byteLength(before)).toBe(BASE_BYTES);
  expect(createHash("sha256").update(before).digest("hex")).toBe(BASE_SHA256);
});
