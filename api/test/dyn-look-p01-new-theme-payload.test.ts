import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";

// Recorded from the served THEME_MGR_SCRIPT at b68b101dc before B1d moves the controls. Since bb5ee91bd the script also marks an answer
// the server refused (three lines, 149 characters): length, bytes and hash below are taken again from there; the payload is unchanged.
const BASE_PAYLOAD = `{
        name: 'New theme',
        roles: {
          brand_primary: '#1B3A5C', accent: '#2E6BB0', page_bg: '#FFFFFF',
          card: '#FFFFFF', text: '#1A1F36', success: '#0E7C3A', error: '#B23A2C'
        },
        typography: { headline_font: 'Newsreader', body_font: 'Inter', base_px: 16 },
        controls: { field_height: 'medium', button_size: 'm', corners: 'rounded' }
      }`;
const BASE_LENGTH = 65_269;
const BASE_BYTES = 65_277;
const BASE_SHA256 = "f173dcd83a0f150e14634c2ab37e974f588524ec4b635e6bffe6c13211103097";

test("wireNewTheme keeps the complete new-theme payload byte-identical", () => {
  const payload = THEME_MGR_SCRIPT.match(
    /function wireNewTheme\(\) \{[\s\S]*?var payload = (\{[\s\S]*?\n      \});/,
  )?.[1];
  expect(payload).toBe(BASE_PAYLOAD);
});

test("the entire served Themes script stays byte-identical", () => {
  expect(THEME_MGR_SCRIPT.length).toBe(BASE_LENGTH);
  expect(Buffer.byteLength(THEME_MGR_SCRIPT)).toBe(BASE_BYTES);
  expect(createHash("sha256").update(THEME_MGR_SCRIPT).digest("hex")).toBe(BASE_SHA256);
});
