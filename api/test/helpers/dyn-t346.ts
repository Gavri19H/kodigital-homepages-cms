import { afterAll, beforeAll, describe, expect } from "vitest";
import type { Locator, Page } from "playwright";
import { PRICES } from "./dyn-t288";
import { gap, hear, type Button } from "./dyn-t312";
import { openWorld, type World } from "./dyn-t253";

export const browser = describe.runIf(process.env.T346_BROWSER === "1");

// T346.2 shows the short Price names and keeps the long ones for screen readers.
export async function checkPriceChoices(modal: Locator) {
  const labels = modal.locator("label:has([name=auction_mode])").filter({visible:true});
  const shown = await labels.evaluateAll(rows => rows.map(label => {
    const caption = label.querySelector<HTMLElement>("span[aria-hidden=true]");
    if (!caption?.checkVisibility({checkOpacity:true, checkVisibilityCSS:true})) return null;
    const range = document.createRange();
    range.selectNodeContents(caption);
    const text = range.getBoundingClientRect(), box = label.getBoundingClientRect();
    if (!text.width || !text.height || text.left < box.left || text.right > box.right ||
        text.top < box.top || text.bottom > box.bottom || getComputedStyle(caption).clipPath !== "none") return null;
    return caption.innerText;
  }));
  expect(shown).toEqual(PRICES.map(([short]) => short));
  for (const [i, [, description]] of PRICES.entries()) {
    expect(await labels.nth(i).getByRole("radio",{name:description,exact:true}).count()).toBe(1);
  }
}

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

export async function feedbackAt(p: Page, message: string, button: Button) {
  const seen = await hear({ p }, message, button);
  expect(seen.hits).toHaveLength(1);
  expect(seen.hits[0]!.whole).toBe(true);
  expect(seen.at).not.toBeNull();
  expect(gap(seen.hits[0]!, seen.at!)).toBeLessThanOrEqual(60);
}
