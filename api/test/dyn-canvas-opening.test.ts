import { expect, it } from "vitest";
import { frames } from "./helpers/dyn-t308-page";
import { editSection } from "./helpers/t39-stage";
import { editor, go_on, openStage, text, WIDTHS, type Stage } from "./helpers/t41-stage";

async function fixture(stage: Stage) {
  const quote = await stage.quote("Opening canvas", [{ headline: "Opening", parts: [
    { type: "CardPanel", question_id: "card", props: { padding: "s" }, children: [text("inside", "Details")] },
    go_on(),
  ] }]);
  const id = quote.sections[0]!;
  await stage.send("PUT", `/funnels/${quote.funnel}/frame`, { frame_config_json: { version: 1, template: "centered" } });
  // A stored override on the container, with no dynamic options on its leaves.
  stage.db.prepare(`UPDATE leadgen_sections SET content_json =
    json_set(content_json, '$.components[0].look.info_card."box.pad.top"', 3) WHERE public_id = ?`).run(id);
  expect(stage.stored(id)[0]!.look.info_card["box.pad.top"]).toBe(3);
  return editSection(id, quote.id);
}

// Sample the first frame with a visible card, regardless of its padding or whether it has a funnel.
function watchOpening(width: number) {
  const w = globalThis as any;
  if (w !== w.top) return;
  w.localStorage.setItem("lg-studio-preview-pick", JSON.stringify({ device: width === 1280 ? "desktop" : "mobile" }));
  w.readCanvas = () => {
    const doc = w.document.querySelector("#lg-studio-canvas-frame")?.contentDocument;
    const card = doc?.querySelector(".lg-card-panel");
    if (!card?.getBoundingClientRect().width || !card.checkVisibility({ checkVisibilityCSS: true })) return;
    const column = card.closest(".lg-question-card");
    const style = doc.defaultView.getComputedStyle(column);
    return {
      viewport: doc.defaultView.innerWidth, framed: !!card.closest(".lg-frame-slot"),
      padding: doc.defaultView.getComputedStyle(card).paddingTop,
      width: column.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
    };
  };
  w.firstDrawing = new Promise(resolve => {
    function sample() {
      const drawing = w.readCanvas();
      if (drawing) resolve(drawing);
      else w.requestAnimationFrame(sample);
    }
    w.requestAnimationFrame(sample);
  });
}

for (const width of WIDTHS) it(`first canvas ${width}`, async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const url = await fixture(stage);
    const page = await editor(stage, width);
    await page.addInitScript(watchOpening, width);
    const canvas = page.frameLocator("#lg-studio-canvas-frame");
    const expected = { viewport: width, framed: true, padding: "3px", ...(width === 1280 && { width: 326 }) };
    const catalogue = /\/quotes\?page_size=100&page=1$/;
    let opening: unknown;
    for (const step of ["open", "reload"]) {
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      await page.route(catalogue, async route => { await held; await route.fallback(); }, { times: 1 });
      try {
        const loading = page.waitForRequest(catalogue);
        if (step === "open") await page.goto(url);
        else await page.reload();
        await loading;
        await frames(page);
      } finally { release(); }
      const first = await page.evaluate("window.firstDrawing");
      expect(first, step).toMatchObject(expected);
      if (step === "open") opening = first;
      else expect(first, step).toEqual(opening);
    }

    // Deliver the frame-off drawing last. Re-enable the frame and press the device button
    // in one turn, before Preview's deferred drawing can run.
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const frameless = (body: string) => {
      const request = JSON.parse(body);
      return request.picture_editor && !request.frame_context;
    };
    stage.hook.beforeReply = async sent => {
      if (sent.path.endsWith("/sections/preview") && frameless(sent.body)) await held;
    };
    const old = page.waitForResponse(r => r.url().endsWith("/sections/preview") && frameless(r.request().postData()!));
    try {
      const pending = page.waitForRequest(r => r.url().endsWith("/sections/preview") && frameless(r.postData()!));
      const toggle = page.locator("[data-preview-frame]");
      await toggle.evaluate((el: any) => el.click());
      await pending;
      const before = await canvas.locator(".lg-card-panel").elementHandle();
      if (!before) throw new Error("Missing card before the frame change");
      await toggle.evaluate((el: any) => {
        el.click();
        el.ownerDocument.querySelector('[data-canvas-switch][aria-pressed="true"]').click();
      });
      await before.waitForElementState("hidden");
      expect(await page.evaluate("window.readCanvas()")).toEqual(opening);
    } finally { release(); }
    await (await old).finished();
    await frames(page);
    expect(await page.evaluate("window.readCanvas()"), "late frameless response").toEqual(opening);
  } finally { await stage.close(); }
}, 30_000);
