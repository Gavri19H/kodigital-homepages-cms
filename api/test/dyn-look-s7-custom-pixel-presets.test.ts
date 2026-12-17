import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { DYN_MOMENTS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { PIXEL_PRESET_KEYS, type Connector, type ConnectorsArea, type PlanRow } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PIXEL_PRESETS } from "../src/public/leadgen/dynamic/l11/shared/pixel-presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/validate";

const PIXEL_ID = "Ab12_3.4:5-6";

// A connection built from the preset, as the editor saves it, plus the preset's default cells.
function fromPreset(key: (typeof PIXEL_PRESET_KEYS)[number], n: number): { connector: Connector; area: ConnectorsArea } {
  const preset = PIXEL_PRESETS[key];
  const connector: Connector = {
    id: "00000000-0000-4000-8000-" + String(30 + n).padStart(12, "0"), name: preset.label, kind: "pixel",
    pixel: { preset: key, script_url: preset.script_url, pixel_id: PIXEL_ID, call: { ...preset.call } },
  };
  const plan: PlanRow[] = Object.entries(preset.cells).map(([moment, cells]) => ({
    moment: moment as DynMoment,
    cells: cells!.map((cell, i) => ({
      key: `${key}-${moment}-${i}`, connector_id: connector.id, event: cell.event, fields: cell.fields ?? [], rules: {},
    })),
  }));
  // A preset without default cells (X: account-specific event ids) gets one made-up cell so the pixel is used.
  if (plan.length === 0) {
    plan.push({ moment: "screen_seen", cells: [{ key: key + "-seen", connector_id: connector.id, event: `tw-${PIXEL_ID}-abc12`, fields: [], rules: {} }] });
  }
  return { connector, area: { v: 1, connectors: [connector], plan } };
}

describe("pixel presets", () => {
  it("each of the 7 presets projects to a public plan with no vault reference", () => {
    expect(Object.keys(PIXEL_PRESETS).sort()).toEqual([...PIXEL_PRESET_KEYS].sort());
    expect(PIXEL_PRESET_KEYS.map(key => PIXEL_PRESETS[key].label)).toEqual(["TikTok", "Snapchat", "Pinterest", "X", "Bing", "Reddit", "Quora"]);
    PIXEL_PRESET_KEYS.forEach((key, n) => {
      const preset = PIXEL_PRESETS[key];
      for (const moment of Object.keys(preset.cells)) expect(DYN_MOMENTS, `${key} ${moment}`).toContain(moment);
      const { connector, area } = fromPreset(key, n);
      expect(validateConnectorsArea(area), key).toEqual([]);
      const plan = projectConnectorsArea(area);
      expect(plan, key).toBeDefined();
      const json = JSON.stringify(plan);
      expect(json, key).not.toContain("{{vault:");
      const expected = preset.script_url.split("{id}").join(encodeURIComponent(PIXEL_ID));
      expect(expected.startsWith("https://"), key).toBe(true);
      expect(plan!.px, key).toEqual([{ c: connector.id, u: expected, id: PIXEL_ID, call: preset.call }]);
      const cells = Object.values(plan!.m).flat();
      expect(cells.length, key).toBe(area.plan.reduce((sum, row) => sum + row.cells.length, 0));
      for (const cell of cells) expect(cell, key).toMatchObject({ c: "px", x: connector.id });
    });
    // Addresses that carry the id get it filled in.
    expect(projectConnectorsArea(fromPreset("tiktok", 0).area)!.px![0]!.u)
      .toBe(`https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(PIXEL_ID)}&lib=ttq`);
    expect(projectConnectorsArea(fromPreset("reddit", 5).area)!.px![0]!.u)
      .toBe(`https://www.redditstatic.com/ads/pixel.js?pixel_id=${encodeURIComponent(PIXEL_ID)}`);
    // X has account-specific event ids: no default cells, and its help says so.
    expect(PIXEL_PRESETS.x.cells).toEqual({});
    expect(PIXEL_PRESETS.x.help).toMatch(/Events Manager/);
  });

  it("presets are data, not code paths", () => {
    const root = join(__dirname, "../src/public/leadgen/dynamic/l11");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.ts$/.test(name)) files.push(path);
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThan(10);
    const quoted = new RegExp(`["'\`](${PIXEL_PRESET_KEYS.join("|")})["'\`]`);
    const vendor = /tiktok|snapchat|snaptr|pinterest|pintrk|twitter|\btwq\b|\bbing\b|\buetq\b|reddit|\brdt\b|quora|\bqp\b|\bttq\b/i;
    const found: string[] = [];
    for (const path of files) {
      const file = relative(root, path);
      if (file === "shared/pixel-presets.ts") continue;
      readFileSync(path, "utf8").split("\n").forEach((line, i) => {
        // The key list itself (the PixelPresetKey type and PIXEL_PRESET_KEYS) is declared once in model.ts.
        if (file === "shared/model.ts" && /^export (type PixelPresetKey|const PIXEL_PRESET_KEYS)\b/.test(line)) return;
        const code = line.replace(/^\s*(\/\/|\*|\/\*).*$/, "").replace(/\s\/\/\s.*$/, "");
        if (quoted.test(code) || vendor.test(code)) found.push(`${file}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(found).toEqual([]);
  });
});
