// Order 93 (S0, REQUESTS "footer over a button pinned to the bottom"): Preview draws the funnel's footer now, so a button pinned to the
// bottom must stay in sight over it there too, as on the visitor's page. The canvas has its own case (P06).
import { afterAll, beforeAll, expect, it } from "vitest";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both } from "./helpers/dyn-look-editor-page";

let both: Both;
beforeAll(async () => {
  both = await startBoth();
  await both.show([text("q_words", "Some words"), next("q_next", { stick: { to: "bottom" } })]);
  const footer = { enabled: true, show_on: "all", blocks: Array.from({ length: 30 }, () => ({ type: "about_paragraph", text: "Sample line" })) };
  both.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify({ footer }), FUNNEL);
}, 120_000);
afterAll(async () => { await both?.stop(); });

const onTop = () => {
  const d = (globalThis as any).document, pin = d.querySelector('[data-question-id="q_next"]'), footer = d.querySelector('[data-frame-region="footer"]');
  if (!pin || !footer || !pin.getClientRects().length) return null;
  const b = pin.getBoundingClientRect(), f = footer.getBoundingClientRect(), from = Math.max(b.top, f.top), to = Math.min(b.bottom, f.bottom);
  if (to - from < 8) return `they do not meet: footer ${Math.round(f.top)} to ${Math.round(f.bottom)}, button ${Math.round(b.top)} to ${Math.round(b.bottom)}`;
  const top = d.elementFromPoint(b.x + b.width / 2, (from + to) / 2);
  return pin.contains(top) ? "button" : footer.contains(top) ? "footer" : `other: ${top?.tagName}.${top?.className}`;
};
it.each(WIDTHS.flatMap(width => (["page", "preview", "canvas"] as const).map(where => [where, width] as const)))("the pinned button lies over the footer, %s %s", async (where, width) => {
  expect(await both.measure(where, width, onTop, undefined)).toBe("button");
}, 120_000);
