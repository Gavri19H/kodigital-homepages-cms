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


const say = (k: string, ...v: unknown[]) => console.log("RVX", k, v.map(x => JSON.stringify(x)).join(" | "));
it.each(["short", "held 3.6 s", "released beside it", "released outside the window", "dragged 4 s, then released on it"])("%s", async how => {
  const name = "Move to funnel layout";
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
  const t0 = Date.now(); release(); await page.waitForTimeout(400);
  const made = async () => button.evaluate((el: any) => !el.pressed).catch(() => "no button"), during = await made();
  if (how === "held 3.6 s") await page.waitForTimeout(3300);
  if (how === "released beside it") await page.mouse.move(at.x + at.width / 2, at.y + at.height + 120);
  if (how === "released outside the window") await page.mouse.move(-40, -40);
  if (how.startsWith("dragged")) { for (let i = 0; i < 20; i++) { await page.mouse.move(at.x + (i % 2 ? 5 : 90), at.y + 60); await page.waitForTimeout(190); } await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2); }
  await page.mouse.up(); await page.waitForTimeout(150);
  const soon = await made(), asked1 = await page.evaluate(() => (globalThis as any).asked as number) - before; let t = 0; while (await made() === false && t++ < 40) await page.waitForTimeout(100);
  const fresh = Date.now() - t0, box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up(); await page.waitForTimeout(200);
  say(how, "new button while held", during, "after release", soon, "press answered", asked1, "up to date after ms", fresh, "next press answered", await page.evaluate(() => (globalThis as any).asked as number) - before - asked1);
  await page.unroute(offers);
}, 60_000);
