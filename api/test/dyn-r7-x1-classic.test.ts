import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { loadSellSnapshot } from "./helpers/sell-snapshot";
import { call, createDb } from "./helpers/x06-a2-sqlite";

// F1. Pins from 55152286, including CSS and both viewport bodies. The old
// editor's initial document is covered separately by dyn-x5-flag-off-bytes.
const db = createDb();
beforeAll(() => { ensureDynamicRegistered(); loadSellSnapshot(db); });
afterAll(() => db.close());

it.each([
  ["Studio redraw", "30c9d71eb6cecaefa6190523aee5655ec7eb4ba0b5c535359e3cbbba2eea0feb"],
  ["Studio without a frame", "ec5d41a9995cf4d8426deb7d9ed1b2cc83980988d228587b6b4cdebf65cb4cc0"],
  ["board", "75fb33bb05df67736c5adb9aa6c8ff6e5d8a726f82ff79874612ea4037decc7a"],
  ["composed board", "ff2978e26905d94fb0344b8eed44e56286bfe9990485a5a7b3a51be0b9d7daa2"],
] as const)("F1 classic %s matches the 55152286 preview bytes", async (surface, hash) => {
  // The stored medium-height, wash-selected card also occurs on the board.
  const row = db.prepare("SELECT * FROM leadgen_sections WHERE id=51").get() as
    { public_id: string; content_json: string; headline_text: string; continue_mode: string };
  const frame = db.prepare(`SELECT f.public_id funnel_public_id, v.public_id variant_public_id
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id=f.id WHERE v.id=20`).get() as
    { funnel_public_id: string; variant_public_id: string };
  const studio = surface.startsWith("Studio");
  const result = await call(db, "POST", "/api/admin/leadgen/" +
    (studio ? "sections/preview" : "variants/" + frame.variant_public_id + "/preview"), studio ? {
      viewport: "mobile", ...(surface === "Studio redraw" && { frame_context: frame }), section_public_id: row.public_id,
      content_json: row.content_json, headline: row.headline_text, continue_mode: row.continue_mode, studio_hidden_buttons: true,
    } : surface === "board" ? {} : { mode: "section", section_public_id: row.public_id });
  expect(result.status, JSON.stringify(result.json).slice(0, 140)).toBe(200);
  const preview = JSON.stringify(result.json.preview);
  expect(preview.includes("q_mupksp32_goe4")).toBe(true);
  expect(createHash("sha256").update(preview).digest("hex")).toBe(hash);
});
