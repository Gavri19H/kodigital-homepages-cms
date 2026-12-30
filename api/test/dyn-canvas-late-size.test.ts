// 30 Dec: the editing canvas is measured in the task that draws it. Slides, fonts and pictures change a part's size after that, and
// nobody measured again: Walk 36 stood at twice its height and the picked part lay below the phone. Here a part changes its size
// with no new drawing, on a page centred top to bottom (there the page fills a too tall canvas and used to hold it up).
import { expect, it } from "vitest";
import { ready } from "./helpers/page-ready";
import { editSection } from "./helpers/t39-stage";
import { editor, go_on, openStage, text, WIDTHS } from "./helpers/t41-stage";

const read = () => {
  const d = (globalThis as any).document, frame = d.querySelector("#lg-studio-canvas-frame"), doc = frame.contentDocument, pane = frame.closest(".studio-cell-canvas");
  const part = doc.querySelector('[data-question-id="low"]').getBoundingClientRect(), port = pane.getBoundingClientRect(), at = frame.getBoundingClientRect(), scale = at.width / frame.offsetWidth;
  const last = Math.max(...[...doc.querySelectorAll("#lg-studio-canvas-render [data-question-id]")].map((e: any) => e.getBoundingClientRect().bottom));
  return { canvas: frame.offsetHeight, last: Math.round(last - doc.body.getBoundingClientRect().top), seen: at.top + part.top * scale >= port.top - 1 && at.top + part.bottom * scale <= port.top + pane.clientTop + pane.clientHeight + 1 };
};
// The page's own two next pictures: long enough for the browser to lay out, measure and scroll, and nothing else happens meanwhile.
const size = (px: string) => `new Promise(done => { const w = document.querySelector("#lg-studio-canvas-frame").contentWindow; w.document.querySelector('[data-question-id="tall"]').style.height = "${px}";
  let n = 0; const next = () => ++n > 4 ? done() : w.requestAnimationFrame(next); w.requestAnimationFrame(next); })`;

for (const width of WIDTHS) it(`the canvas follows a part that changes its size after the drawing, and the picked part stays in sight ${width}`, async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const quote = await stage.quote("Late sizes", [{ headline: "Late", parts: [
      { type: "CardPanel", question_id: "tall", props: { padding: "s" }, children: [text("inside", "Details")] }, text("low", "The picked line"), go_on(),
    ] }]);
    await stage.send("PUT", `/funnels/${quote.funnel}/frame`, { frame_config_json: { version: 1, template: "centered" } });
    const page = await editor(stage, width);
    await page.goto(editSection(quote.sections[0]!, quote.id) + "&q=low");
    expect(await ready(page)).toBe(true);
    const first = await page.evaluate(read);
    expect(first.seen, "in sight at the start").toBe(true);
    await page.evaluate(size("2400px"));
    const tall = await page.evaluate(read);
    expect(tall.last, "the part grew").toBeGreaterThan(2400);
    expect(tall.canvas, "the canvas holds the whole page").toBeGreaterThanOrEqual(tall.last);
    expect(tall.seen, "in sight after the part above grew").toBe(true);
    await page.evaluate(size(""));
    const back = await page.evaluate(read);
    expect(back.canvas, "the canvas shrinks again").toBe(first.canvas);
    expect(back.seen, "in sight after the part above shrank").toBe(true);
  } finally { await stage.close(); }
}, 90_000);
