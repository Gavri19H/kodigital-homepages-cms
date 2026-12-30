import { expect, it } from "vitest";
import { frames } from "./helpers/dyn-t308-page";
import { ready } from "./helpers/page-ready";
import { EDITOR, editSection } from "./helpers/t39-stage";
import { editor, go_on, openStage, text, WIDTHS, type Stage } from "./helpers/t41-stage";

async function fixture(stage: Stage) {
  const quote = await stage.quote("Opening canvas", [{ headline: "Opening", parts: [
    { type: "CardPanel", question_id: "picked", props: { padding: "s" }, children: [text("inside", "Details")] },
    go_on(),
  ] }]);
  const id = quote.sections[0]!;
  await stage.send("PUT", `/funnels/${quote.funnel}/frame`, { frame_config_json: { version: 1, template: "centered" } });
  // A stored override on the container, with no dynamic options on its leaves.
  stage.db.prepare(`UPDATE leadgen_sections SET content_json =
    json_set(content_json, '$.components[0].look.info_card."box.pad.top"', 3) WHERE public_id = ?`).run(id);
  expect(stage.stored(id)[0]!.look.info_card["box.pad.top"]).toBe(3);
  return { ...quote, url: editSection(id, quote.id) };
}

const catalogue = /\/quotes\?page_size=100&page=1$/;

// Sample each distinct visible drawing, including any temporary frameless card.
// The canvas shows its card without the frame after 701 ms. The cases that ask what is drawn BEFORE that
// hold this one deadline, however slow the computer is; what happens AT the deadline is asked with the page's own clock below.
function holdDeadline() {
  const w = globalThis as any, set = w.setTimeout.bind(w);
  w.setTimeout = (run: any, ms?: number, ...rest: any[]) => set(run, ms === 701 ? 600_000 : ms, ...rest);
}
function watchOpening({ width, funnel, variant }: { width: number; funnel?: string; variant?: string }) {
  const w = globalThis as any;
  if (w !== w.top) return;
  w.localStorage.setItem("lg-studio-preview-pick", JSON.stringify({ funnel, variant, device: width === 1280 ? "desktop" : "mobile" }));
  w.readCanvas = () => {
    const iframe = w.document.querySelector("#lg-studio-canvas-frame");
    if (!iframe?.checkVisibility({ checkVisibilityCSS: true })) return;
    const doc = iframe.contentDocument;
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
  w.drawings = [];
  function sample() {
    const drawing = w.readCanvas();
    if (drawing && JSON.stringify(drawing) !== JSON.stringify(w.drawings.at(-1))) w.drawings.push(drawing);
    w.requestAnimationFrame(sample);
  }
  w.requestAnimationFrame(sample);
}

for (const width of WIDTHS) it(`open and reload keep the selected card and column steady ${width}`, async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const { url } = await fixture(stage);
    const page = await editor(stage, width);
    await page.addInitScript(watchOpening, { width });
    await page.addInitScript(holdDeadline);
    const canvas = page.frameLocator("#lg-studio-canvas-frame");
    const expected = { viewport: width, framed: true, padding: "3px", ...(width === 1280 && { width: 326 }) };
    let opening: unknown;
    for (const step of ["open", "reload"]) {
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      // Hold discovery on open, then the actual drawing after discovery on reload.
      const path = step === "open" ? catalogue : /\/sections\/preview$/;
      await page.route(path, async route => { await held; await route.fallback(); });
      try {
        const loading = page.waitForRequest(r => path.test(r.url()) &&
          (step === "open" || !!(r.postDataJSON()?.picture_editor && r.postDataJSON()?.frame_context)));
        if (step === "open") await page.goto(url + "&q=picked");
        else await page.reload();
        await loading;
        const serverCard = canvas.locator('.lg-preview [data-question-id="picked"]').first();
        expect(await serverCard.evaluate((el: any) => el.getBoundingClientRect().width)).toBeGreaterThan(0);
        await frames(page);
        expect(await page.evaluate("window.drawings"), step).toEqual([]);
      } finally { release(); }
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      expect(await ready(page)).toBe(true);
      expect(await page.locator('[data-outline-qid="picked"] > [data-outline-row][aria-pressed="true"]').count(), step).toBe(1);
      expect(await canvas.locator('.studio-selected-node[data-question-id="picked"]').count(), step).toBe(1);
      const final = await page.evaluate("window.readCanvas()");
      expect(final, step).toMatchObject(expected);
      expect(await page.evaluate("window.drawings"), step).toEqual([final]);
      if (step === "open") opening = final;
      else expect(final, step).toEqual(opening);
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
    expect(await ready(page)).toBe(true);
    expect(await page.evaluate("window.drawings"), "late frameless response").toEqual([opening]);
    expect(await page.evaluate("window.readCanvas()"), "late frameless response").toEqual(opening);
  } finally { await stage.close(); }
}, 30_000);

for (const width of WIDTHS) {
  it(`frame off keeps card padding ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    try {
      const { url } = await fixture(stage);
      const page = await editor(stage, width);
      await page.addInitScript(watchOpening, { width });
      await page.addInitScript(holdDeadline);
      await page.goto(url);
      const canvas = page.frameLocator("#lg-studio-canvas-frame");
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      expect(await page.evaluate("window.readCanvas()")).toMatchObject({ framed: true, padding: "3px" });
      await page.locator("[data-preview-frame]").evaluate((el: any) => el.click());
      await canvas.locator(".lg-preview .lg-card-panel").waitFor();
      expect(await page.evaluate("window.readCanvas()")).toMatchObject({ viewport: width, framed: false, padding: "3px" });
    } finally { await stage.close(); }
  }, 30_000);

  for (const fault of ["held catalogue", "refused catalogue", "refused funnel", "refused site", "refused screens", "held version"]) {
    it(`${fault} draws edits and recovers ${width}`, async () => {
      const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      try {
        const { url, funnel, variant, id } = await fixture(stage);
        const other = fault === "held version" ? (await stage.send("POST", `/variants/${variant}/fork`, { arm: { start: true, share_bp: 5000 } })).public_id : undefined;
        const page = await editor(stage, width);
        // Freeze the deadline. A refusal must reveal the canvas without the clock advancing.
        await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
        await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
        await page.addInitScript(watchOpening, { width, funnel, variant: other });
        // Release 2 (3b6115254, T421 8dffe90b5) resolves even an explicit section funnel from its quote's list.
        const path = other ? `**/variants/${other}/preview` : fault === "refused funnel" ? `**/quotes/${stage.rowId("leadgen_quotes", id)}/funnels`
          : fault === "refused site" ? "**/activation" : fault === "refused screens" ? "**/structure" : catalogue;
        let offline = true;
        await page.route(path, async route => {
          if (offline) {
            if (fault.startsWith("refused")) return route.fulfill({ status: 503, json: { error: "Unavailable" } });
            await held;
          }
          await route.fallback();
        });
        const reading = page.waitForRequest(path);
        await page.goto(url + "&funnel=" + funnel);
        await reading;
        const retry = page.locator("[data-preview-retry]");
        if (fault.startsWith("held")) {
          await page.clock.fastForward(700);
          expect(await page.evaluate("window.readCanvas()")).toBeUndefined();
          expect(await retry.isHidden()).toBe(true);
          await page.clock.fastForward(1);
          // Slow is no failure: the canvas stands without its frame, the line says quietly that it still loads.
          expect(await page.evaluate("window.readCanvas()")).toMatchObject({ framed: false, viewport: width, padding: "3px" });
          expect(await page.locator('[data-preview-status][role="status"]').innerText()).toMatch(/still loading the page frame/i);
          expect(await retry.isHidden()).toBe(true);
          await page.clock.fastForward(20_000 - 701);
        }
        await retry.waitFor();
        const reason = fault.startsWith("held") ? /page frame in time/i : fault === "refused site" ? /site branding/i
          : fault === "refused screens" ? /screens/i : /saved funnels/i;
        expect(await page.locator('[data-preview-status][role="alert"]').innerText()).toMatch(reason);
        expect(await page.evaluate("window.readCanvas()")).toMatchObject({ framed: false, viewport: width, padding: "3px" });
        await page.clock.resume();
        const canvas = page.frameLocator("#lg-studio-canvas-frame");
        await canvas.locator(".lg-card-panel").waitFor();
        await page.waitForFunction("window.drawings.length > 0");
        expect(await page.evaluate("window.drawings[0]")).toMatchObject({ framed: false, viewport: width });
        const toggle = page.locator("[data-preview-frame]");
        if (fault === "refused funnel") await toggle.evaluate((el: any) => el.click());
        await page.locator('[data-outline-qid="inside"] [data-outline-row]').first().evaluate((el: any) => el.click());
        await page.locator('[data-insp-entry="part-text"] [data-insp-tab-btn="Content"]:visible').first().click();
        const field = page.locator('[data-insp-control="part-text/content/text"] :is(textarea,input):visible').first();
        await field.fill("Edited while offline");
        await field.blur();
        await canvas.locator(".lg-card-panel").filter({ hasText: "Edited while offline" }).waitFor();
        expect(await page.evaluate("window.readCanvas()")).toMatchObject({ framed: false });
        if (fault === "refused funnel") await toggle.evaluate((el: any) => el.click());
        offline = false;
        if (fault.startsWith("refused")) await retry.click();
        else release();
        await canvas.locator(".lg-frame-slot .lg-card-panel").filter({ hasText: "Edited while offline" }).waitFor();
        await retry.waitFor({ state: "hidden" });
      } finally { release(); await stage.close(); }
    }, 30_000);
  }

  it(`frame off, unused and new sections draw before the catalogue ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    try {
      const unused = await stage.section("Unused", [text("unused", "No funnel"), go_on()]);
      const placed = await fixture(stage);
      for (const url of [placed.url, editSection(unused), `${EDITOR}/admin/leadgen/sections/new`]) {
        const page = await editor(stage, width);
        await page.addInitScript(holdDeadline);
        if (url === placed.url) await page.addInitScript(() => {
          const w = globalThis as any;
          if (w === w.top) w.localStorage.setItem("lg-studio-preview-pick", JSON.stringify({ frame: false }));
        });
        let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        await page.route(catalogue, async route => { await held; await route.fallback(); });
        try {
          const reading = page.waitForRequest(catalogue);
          await page.goto(url);
          await reading;
          await page.locator("#lg-studio-canvas-frame").waitFor({ state: "visible" });
          const canvas = page.frameLocator("#lg-studio-canvas-frame");
          await canvas.locator("#lg-studio-canvas-render .lg-preview").first().waitFor({ state: "attached" });
          if (url === editSection(unused)) await canvas.getByText("No funnel").first().waitFor();
          expect(await page.locator("[data-preview-retry]").isHidden()).toBe(true);
        } finally { release(); }
      }
    } finally { await stage.close(); }
  }, 30_000);
}

for (const width of WIDTHS) {
  it(`slow widgets reveal the server card at 701 ms and keep the selection ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    try {
      const { url } = await fixture(stage);
      const page = await editor(stage, width);
      await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
      await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
      await page.addInitScript(watchOpening, { width });
      const widget = /\/inspector-widgets\.[a-f0-9]+\.js$/;
      await page.route(widget, async route => { await held; await route.fallback(); });
      const reading = page.waitForRequest(widget);
      await page.goto(url + "&q=picked", { waitUntil: "commit" });
      await reading;
      const canvas = page.frameLocator("#lg-studio-canvas-frame");
      await canvas.locator(".lg-preview .lg-card-panel").waitFor({ state: "attached" });
      await page.clock.fastForward(700);
      expect(await page.evaluate("window.readCanvas()")).toBeUndefined();
      await page.clock.fastForward(1);
      expect(await page.evaluate("window.readCanvas()")).toMatchObject({ framed: false });
      expect(await page.locator("[data-preview-status]").innerText()).toMatch(/page frame/i);
      await page.clock.resume();
      release();
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      await canvas.locator('.studio-selected-node[data-question-id="picked"]').waitFor();
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
      expect(await page.evaluate("window.readCanvas()")).toMatchObject({ framed: true, viewport: width, padding: "3px" });
    } finally { release(); await stage.close(); }
  }, 30_000);

  for (const read of ["catalogue", "usage"]) it(`unrelated ${read} refusal keeps the opening and chosen frames ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    try {
      const { url, funnel } = await fixture(stage);
      const other = await stage.quote("Other frame", [{ headline: "Other", parts: [go_on()] }]);
      await stage.send("PUT", `/funnels/${other.funnel}/frame`, { frame_config_json: { version: 1, template: "centered" } });
      const refused = read === "usage" ? "**/sections/*/usage"
        : `**/quotes/${(await stage.quote("Unavailable", [{ headline: "Missing", parts: [go_on()] }])).id}/funnels`;
      const page = await editor(stage, width);
      await page.addInitScript(watchOpening, { width, funnel });
      await page.addInitScript(holdDeadline);
      await page.route(refused, route => route.fulfill({ status: 503, json: {} }));
      const canvas = page.frameLocator("#lg-studio-canvas-frame");
      await page.goto(url + "&funnel=" + funnel);
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      const warning = page.locator('[data-preview-status][role="alert"]');
      expect(await warning.innerText()).toMatch(/saved funnels/i);
      const old = await canvas.locator(".lg-card-panel").elementHandle();
      const drawing = page.waitForRequest(r => r.url().endsWith("/sections/preview") &&
        r.postDataJSON()?.picture_editor && r.postDataJSON()?.frame_context?.funnel_public_id === other.funnel);
      await page.locator("[data-preview-in]").selectOption(other.funnel, { force: true });
      await drawing;
      await old!.waitForElementState("hidden");
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      expect(await warning.innerText()).toMatch(/saved funnels/i);
      expect(await page.evaluate("window.drawings.every(d => d.framed)")).toBe(true);
    } finally { await stage.close(); }
  }, 30_000);

  it(`Retry draws again with the frame off after an unanswered drawing ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    try {
      const { url } = await fixture(stage);
      const page = await editor(stage, width);
      await page.addInitScript(watchOpening, { width });
      await page.clock.install();
      await page.goto(url);
      const canvas = page.frameLocator("#lg-studio-canvas-frame"), status = page.locator("[data-preview-status]");
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
      let bare = 0;
      await page.route(/\/sections\/preview$/, async route => {
        const body = route.request().postDataJSON();
        if (body.picture_editor && !body.frame_context && ++bare === 1) await held;
        await route.fallback().catch(() => {});
      });
      const first = page.waitForRequest(r => /\/sections\/preview$/.test(r.url()) && r.postDataJSON()?.picture_editor && !r.postDataJSON()?.frame_context);
      await page.locator("[data-preview-frame]").evaluate((el: any) => el.click());
      await first;
      await page.clock.fastForward(20_000);
      expect(await status.innerText()).toMatch(/page frame in time/i);
      await page.locator("[data-preview-retry]").click();
      await canvas.locator(".lg-preview .lg-card-panel").waitFor();
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
      expect(bare).toBeGreaterThanOrEqual(2);
      expect(await page.evaluate("window.readCanvas()")).toMatchObject({ viewport: width, framed: false });
    } finally { release(); await stage.close(); }
  }, 30_000);
  for (const change of ["funnel", "version"]) it(`late ${change} drawing keeps its warning until paint ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    try {
      const { url, funnel, variant } = await fixture(stage);
      const next = change === "funnel"
        ? (await stage.quote("Second", [{ headline: "Other", parts: [go_on()] }])).funnel
        : (await stage.send("POST", `/variants/${variant}/fork`, { arm: { start: true, share_bp: 5000 } })).public_id;
      if (change === "funnel") await stage.send("PUT", `/funnels/${next}/frame`, { frame_config_json: { version: 1, template: "centered" } });
      const page = await editor(stage, width);
      await page.addInitScript(watchOpening, { width, funnel, variant });
      await page.clock.install();
      await page.goto(url + "&funnel=" + funnel);
      const canvas = page.frameLocator("#lg-studio-canvas-frame");
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      // This case drives the page's clock itself, so rest shows in the status line: empty once the frame is drawn.
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
      const previous = await canvas.locator(".lg-card-panel").elementHandle();
      const field = change === "funnel" ? "funnel_public_id" : "variant_public_id";
      const path = /\/sections\/preview$/;
      await page.route(path, async route => {
        const body = route.request().postDataJSON();
        if (body.picture_editor && body.frame_context?.[field] === next) await held;
        await route.fallback();
      });
      const painting = page.waitForRequest(r => path.test(r.url()) && r.postDataJSON()?.picture_editor &&
        r.postDataJSON()?.frame_context?.[field] === next);
      await page.locator(change === "funnel" ? "[data-preview-in]" : "[data-preview-version]").selectOption(next, { force: true });
      await painting;
      const status = page.locator("[data-preview-status]");
      expect(await status.innerText()).toMatch(/updating page frame/i);
      await page.clock.fastForward(3000);
      expect(await previous!.isVisible()).toBe(true);
      expect(await status.innerText()).toMatch(/updating page frame/i);
      expect(await page.locator("[data-preview-retry]").isHidden()).toBe(true);
      await page.clock.fastForward(17_000);
      expect(await previous!.isVisible()).toBe(true);
      expect(await status.innerText()).toMatch(/page frame in time/i);
      expect(await page.locator("[data-preview-retry]").isVisible()).toBe(true);
      release();
      await previous!.waitForElementState("hidden");
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
      expect(await page.evaluate("window.readCanvas()")).toMatchObject({ framed: true, viewport: width });
    } finally { release(); await stage.close(); }
  }, 30_000);
}
