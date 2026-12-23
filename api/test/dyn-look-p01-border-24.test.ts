// D1b, REQUESTS 2084. A theme can draw a solid border up to 24px on an answer.
import { readFileSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { load, VIEWPORTS } from "../scripts/dyn-look/check7";
import * as shape from "../src/public/leadgen/look/shape";
import * as save from "../src/public/leadgen/look/save";
import spec from "../src/public/leadgen/look/shape.v2.json";
import { measureDrawn } from "./helpers/drawn";
import { adminCall, API } from "./helpers/dyn-look-b3";
import { drawPlace, saveLook, setup, teardown } from "./helpers/dyn-look-check7-pages";

const role = "answer_card";
const key = "box.border.width";
const scope = "theme";
const widths = [21, 24];
const refusal = { role, key, reason: expect.stringMatching(/\S/) };
afterAll(teardown);

describe("Border width contract", () => {
  it("offers 0 through 24 whole pixels", () => {
    expect(spec.values[key].px).toEqual([0, 24]);
  });

  it("matches the published interface byte for byte", () => {
    const product = readFileSync(new URL("../src/public/leadgen/look/shape.v2.json", import.meta.url));
    const mirror = readFileSync(new URL("../../../../interface/look-shape.v2.json", import.meta.url));
    expect(product.equals(mirror)).toBe(true);
  });

  it.each(widths)("keeps %ipx in the theme PATCH", width => {
    const changes = { [key]: width };
    expect(shape.validateLook({ [role]: changes }, scope)).toEqual([]);
    const plan = save.planLookSave({ scope, targetId: "sample", current: {}, rows: [], role, changes });
    expect(save.lookSaveRequests(plan)).toMatchObject([{ method: "PATCH", body: { looks: { [role]: changes } } }]);
  });

  it("names the border and its permitted range when refusing 25px", () => {
    const changes = { [key]: 25 };
    const message = /border width.*0 to 24/i;
    expect(shape.validateLook({ [role]: changes }, scope)).toMatchObject([
      { path: role + "." + key, message: expect.stringMatching(message) },
    ]);
    expect(() => save.planLookSave({ scope, targetId: "sample", current: {}, rows: [], role, changes })).toThrow(message);
  });

  // Foundation v1.1 ships on sibling lanes. Require both exports at runtime even on the pre-merge base.
  it.each([...widths, 25])("checks %ipx by key", width => {
    const checkLookKeys = Reflect.get(shape, "checkLookKeys");
    const looks = { [role]: { [key]: width } };
    const result = checkLookKeys(looks, scope);
    expect(result.refused).toMatchObject(width === 25 ? [refusal] : []);
    if (width === 25) expect(result.kept[role]?.[key]).toBeUndefined();
    else expect(result.kept).toEqual(looks);
  });

  it.each([...widths, 25])("plans %ipx without writing", async width => {
    const saveLooks = Reflect.get(save, "saveLooks");
    const { env, themeId } = await setup();
    const admin = "http://localhost" + API;
    const changes = { [key]: width };
    const calls: string[] = [];
    async function fetch(url: string, init: RequestInit) {
      const method = init.method ?? "GET";
      const path = url.slice(admin.length);
      calls.push(method + " " + path);
      if (!url.startsWith(admin + "/") || !(method === "GET" || (method === "POST" && path === "/looks/plan"))) {
        throw new Error("Unexpected dry run request");
      }
      const res = await adminCall(env, method, path, init.body ? JSON.parse(String(init.body)) : undefined);
      return new Response(res.text, { status: res.status, headers: { "content-type": "application/json" } });
    }
    const result = await saveLooks([{ scope, targetId: themeId, role, changes }], { scope, admin, fetch, dryRun: true });
    expect(result.written).toEqual([]);
    expect(result.refused, calls.join(", ")).toMatchObject(width === 25 ? [refusal] : []);
    if (width === 25) expect(result.requests).toEqual([]);
    else expect(result.requests).toMatchObject([{ method: "PATCH", body: { looks: { [role]: changes } } }]);
  }, 30_000);
});

describe("Check 7 saved answer borders", () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch(); }, 30_000);
  afterAll(async () => { await browser?.close(); });

  for (const viewport of [390, 1280] as const) {
    it.each(widths)(`draws %ipx on all four sides at ${viewport}`, async width => {
      const h = await setup();
      const saved = await saveLook(h, role, { [key]: width, "box.border.style": "solid", "box.border.colour": "#276591" });
      if (typeof saved === "string") throw new Error(saved);
      const page = await browser.newPage({ viewport: VIEWPORTS[viewport] });
      try {
        await load(page, await drawPlace(h, "page", saved, role), role);
        const cells = await measureDrawn(page, role, key, width);
        expect(cells.length).toBeGreaterThan(0);
        for (const cell of cells) {
          expect(cell, cell.cellId).toMatchObject({ pass: true, width: viewport, drawn: Array(4).fill(width + "px").join(" ") });
        }
      } finally {
        await page.close();
      }
    }, 60_000);
  }
});
