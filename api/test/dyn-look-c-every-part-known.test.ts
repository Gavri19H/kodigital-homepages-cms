// The Studio knows every part it can add by a name: a part it doesn't know is listed as "Unknown component type" in Checks, also after saving
// (seen on Table, which has no tile of its own in the older parts list).
import { afterAll, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { plainTypeLabels } from "../src/admin/leadgen/studio/outline";
import { studioDynTileMeta } from "../src/admin/leadgen/dynamic/studio-slots";
import { renderStudioSeedData } from "../src/admin/leadgen/ui-section-studio";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynComponents } from "../src/public/leadgen/dynamic/registry";

afterAll(() => { vi.unstubAllGlobals(); });

it("every part of the Add list and every registered part has a name in the Studio", () => {
  ensureDynamicRegistered();
  const html = renderStudioSeedData(studioDynTileMeta(true), [], [], plainTypeLabels());
  const { types } = JSON.parse(/<script type="application\/json" id="lg-studio-meta">([\s\S]*?)<\/script>/.exec(html)![1]!) as { types: Record<string, { label?: string }> };
  const parts = new Set([...Object.values(ADD_PART_TYPES).map(part => part.type), ...dynComponents().map(part => part.type)]);
  expect(parts.size).toBeGreaterThan(30);
  expect([...parts].filter(type => !types[type]?.label), "parts the Studio calls unknown").toEqual([]);
  expect(types.Table!.label).toBe("Table");
});
