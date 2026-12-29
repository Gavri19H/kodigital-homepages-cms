import { vi } from "vitest";
import { check7Suite } from "./helpers/dyn-look-check7-suite";

// The generic funnel-record branch renders the first section alone. Apply
// the saved frame to the same two Play screens as the Back baseline.
vi.mock("./helpers/dyn-look-check7-pages", async importOriginal => {
  const pages = await importOriginal<typeof import("./helpers/dyn-look-check7-pages")>();
  const drawPlace: typeof pages.drawPlace = async (h, place, record, role, progress, before) => {
    if (role !== "back_button" || place !== "play" || (!record?.funnel || typeof record.funnel !== "object")) {
      return pages.drawPlace(h, place, record, role, progress, before);
    }
    const original = h.everyPart!.funnel;
    const saved = { ...original, ...record.funnel };
    const put = h.db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=? WHERE id=?");
    put.run(saved.theme_json, saved.frame_config_json, original.id);
    try { return await pages.drawPlace(h, place, h.record, role, progress, before); }
    finally { put.run(original.theme_json, original.frame_config_json, original.id); }
  };
  return { ...pages, drawPlace };
});

check7Suite("rows");
