import { afterEach, assert, expect, it, onTestFinished, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { call, createDb } from "./helpers/x06-a2-sqlite";

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it("stores payment enabled when a new Checkout is added from the library tile", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  const tile = dynLibraryTiles().find(entry => entry.defaultType === "Checkout");
  assert.isDefined(tile, "Checkout library tile");
  const checkout = {
    type: tile.defaultType,
    question_id: "checkout",
    props: { ...tile.defaultProps, source: { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" } },
  };

  const db = createDb();
  onTestFinished(() => db.close());
  const saved = await call(db, "POST", "/api/admin/leadgen/sections", {
    section_name: "Checkout", activity: "quote_funnel", vertical: "life", headline_text: "Choose a plan",
    continue_mode: "button", content_json: JSON.stringify({ components: [checkout] }),
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(201);
  expect(saved.json.content_json).toMatchObject({
    components: [{ type: "Checkout", props: { show: { payment: true } } }],
  });
});
