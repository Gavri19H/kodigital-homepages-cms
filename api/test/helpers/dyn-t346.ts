import { afterAll, beforeAll, describe, expect } from "vitest";
import { openWorld, type World } from "./dyn-t253";

export const browser = describe.runIf(process.env.T346_BROWSER === "1");

// The T253 kit starts Chromium only on kit.open. Use the same CMS response in the plain tests.
export function offerPage() {
  let w: World, html: string;
  beforeAll(async () => {
    w = await openWorld();
    w.kit.database.prepare("UPDATE leadgen_offer_placements SET placement_id='__needs_value__2' WHERE offer_id=(SELECT id FROM leadgen_offers WHERE public_id=?)").run(w.id);
    const res = await w.kit.ask("/admin/leadgen/offers/" + w.id + "/edit", { method: "GET" });
    expect(res.status).toBe(200);
    html = await res.text();
    expect(html.includes("data-insp-native=\"lead-offer\"")).toBe(true);
  }, 30000);
  afterAll(async () => { await w?.close(); });
  return () => html;
}
