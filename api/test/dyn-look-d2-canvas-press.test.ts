// A button that can be seen on the canvas answers a press: from its first sight on, on a slow machine too, and while the
// canvas is drawn again. Pressed as a person does it: down, 90 ms, up. The question the move asks is answered with no.
import { afterAll, beforeAll, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { fixture, startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

const ORIGIN = "https://studio.test/admin/leadgen";
let editor: Editor, id: string;
beforeAll(async () => {
  editor = await startEditor();
  const { activity, verticals } = fixture().quote as { activity: string; verticals: string[] };
  const made = await editor.call("POST", "/sections", { activity, vertical: verticals[0], section_name: "Old progress", headline_text: "A headline", content_json: { components: [
    { type: "ProgressBar", question_id: "q_bar", props: { mode: "step" } }, { type: "TextBlock", question_id: "q_text", props: { text: "Stay" } }] } });
  id = JSON.parse(made.text).public_id;
  editor.db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) SELECT v.id, s.id, (SELECT COALESCE(MAX(position), 0) + 1 FROM leadgen_funnel_variant_sections) FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id, leadgen_sections s WHERE f.public_id = ? AND s.public_id = ? LIMIT 1").run(editor.ids.funnel, id);
  await editor.page.addInitScript(() => {
    const win = globalThis as any;
    if (win.top !== win) return;
    const log: string[] = win.pressLog = [], say = (text: string) => { log.push(Math.round(win.performance.now()) + " ms " + text); };
    win.say = say;
    win.asked = 0;
    win.confirm = () => { win.asked++; say("ASKED"); return false; };
    // Who takes the button away: the caller's name, from the stack.
    const by = () => (String(new Error().stack).split("\n").slice(3, 8).map((l: string) => l.trim().replace(/^at /, "").replace(/ \(.*/, "")).join(" < "));
    const seen = new Set();
    let last: any, told = "";
    const tick = () => {
      const doc = win.document.querySelector("#lg-studio-canvas-frame")?.contentDocument;
      if (doc && doc.defaultView && !seen.has(doc)) {
        seen.add(doc);
        say("canvas document, " + doc.readyState);
        for (const name of ["mousedown", "mouseup", "click"]) doc.addEventListener(name, (e: any) => {
          const hit = !!e.target.closest?.("[data-frame-move]");
          if (name === "mousedown") win.downOnButton = hit;
          say(name + " on " + (hit ? "the move button" : e.target.nodeName));
        }, true);
        const nodes = doc.defaultView.Node.prototype, remove = nodes.removeChild;
        nodes.removeChild = function (child: any) { if (child.classList?.contains("studio-frame-badge")) say("button taken away by " + by()); return remove.call(this, child); };
        const element = doc.defaultView.Element.prototype, html = Object.getOwnPropertyDescriptor(element, "innerHTML")!;
        Object.defineProperty(element, "innerHTML", { ...html, set(value) { if (this.querySelector?.(".studio-frame-badge")) say("drawing replaced by " + by()); html.set!.call(this, value); } });
      }
      const button = doc?.querySelector("[data-frame-move]");
      if (button !== last) { last = button; say(button ? "a button stands" : "no button"); }
      const note = win.document.querySelector("[data-studio-drop-refusal]"), text = note && !note.hidden ? note.textContent : "";
      if (text !== told) { told = text; say("note: " + text); }
      win.setTimeout(tick, 4);
    };
    tick();
  });
}, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

it.each([[1, "a person"], [6, "a person"], [1, "the script of the two-windows case"], [6, "the script of the two-windows case"]] as const)("processor %i times slower, pressed by %s: what each press on the button comes to", async (slow, who) => {
  const { page } = editor, cdp = await page.context().newCDPSession(page), missed: string[] = [], beside: number[] = [];
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(`${ORIGIN}/sections/${id}/edit`, { timeout: 60_000, waitUntil: "commit" });
  const button = page.frameLocator("#lg-studio-canvas-frame").locator("[data-frame-move]").first();
  const answers = () => page.evaluate(() => (globalThis as any).asked as number);
  let presses = 0;
  for (const end = Date.now() + 15_000; Date.now() < end;) {
    const at = await button.boundingBox({ timeout: 15_000 }).catch(() => null);
    if (!at) continue;
    const before = await answers(), nth = ++presses;
    await page.evaluate(n => (globalThis as any).say("-- press " + n), nth);
    let where = "";
    if (who === "a person") {
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(90);
      await page.mouse.up();
    } else where = await button.evaluate((el: any) => { el.click(); return el.isConnected ? "" : " (the button was no longer on the page)"; });
    await page.waitForTimeout(100);
    // A drawing between the look and the press can move the button: that press goes down on something else, and is reported.
    if (who === "a person" && !await page.evaluate(() => (globalThis as any).downOnButton)) { beside.push(nth); continue; }
    if (await answers() === before) { missed.push(nth + where); await page.evaluate(n => (globalThis as any).say("-- press " + n + " got no answer"), nth); }
  }
  const log = await page.evaluate(() => (globalThis as any).pressLog as string[]);
  console.log(`PRESSES ${slow}x, ${who}: ${presses}, without an answer: ${missed.join(", ") || "none"}, went down beside the moved button: ${beside.join(", ") || "none"}\n` + log.slice(0, 160).join("\n"));
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  expect(presses - beside.length).toBeGreaterThan(3);
  // The script's click is only reported. It has no pointer down, so no drawing waits for it, and between finding the button
  // and clicking it the button can be a new one. That is the script's own old button, not a press a person can lose.
  if (who === "a person") expect(missed).toEqual([]);
}, 120_000);

it.each(["Move to funnel layout", "Keep as-is"])("the offers arrive while “%s” is held down: the press counts, and the canvas is up to date after it", async name => {
  const { page } = editor;
  let release = () => {}, asked = false;
  const held = new Promise<void>(done => { release = done; }), offers = (url: URL) => url.pathname.endsWith(`/sections/${id}/offers`);
  await page.route(offers, async route => { asked = true; await held; await route.fallback(); });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(`${ORIGIN}/sections/${id}/edit`, { waitUntil: "commit" });
  const canvas = page.frameLocator("#lg-studio-canvas-frame"), button = canvas.locator(".studio-frame-badge button", { hasText: name });
  await button.waitFor();
  await expect.poll(() => asked).toBe(true);
  await page.waitForTimeout(2500); // the first drawings are over
  const at = (await button.boundingBox())!, before = await page.evaluate(() => (globalThis as any).asked as number);
  await button.evaluate((el: any) => { el.pressed = true; });
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  const came = page.waitForResponse(r => offers(new URL(r.url())));
  release();
  await came;
  await page.waitForTimeout(400);
  await page.mouse.up();
  if (name === "Keep as-is") await expect.poll(() => canvas.locator(".studio-frame-badge").count()).toBe(0);
  else {
    await expect.poll(() => page.evaluate(() => (globalThis as any).asked as number)).toBe(before + 1);
    // What waited for the release is done after it: the decoration made the button anew, once.
    await expect.poll(() => button.evaluate((el: any) => !el.pressed)).toBe(true);
    expect(await canvas.locator(".studio-frame-badge").count()).toBe(1);
  }
  await page.unroute(offers);
}, 60_000);
