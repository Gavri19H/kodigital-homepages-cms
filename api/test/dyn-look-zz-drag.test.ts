// Lane only: prints what the editor makes of a drag and a double click, no expectations.
import type { Frame } from "playwright";
import { it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { part } from "./helpers/dyn-look-p05-draw";
import { startEditor } from "./helpers/dyn-look-p05-editor";
type Obj = Record<string, any>;
const text = (serial: number, words: string): Obj => { const node = part("part-text", serial) as Obj; return { ...node, props: { ...node.props, text: words } }; };
const watch = () => {
  const w = globalThis as any, d = w.document, log: string[] = w.__log = [];
  const name = (e: any) => e?.closest ? `${e.tagName}.${String(e.getAttribute("class") ?? "").slice(0, 50)}[${[...e.attributes].map((a: any) => a.name).filter((n: string) => n.startsWith("data-")).slice(0, 5)}] in ${e.closest("[data-question-id]")?.getAttribute("data-question-id")}` : String(e);
  for (const type of ["mousedown", "mousemove", "mouseup", "click", "dblclick", "dragstart"]) d.addEventListener(type, (ev: any) => log.push(`${type} ${Math.round(ev.clientX)},${Math.round(ev.clientY)} d${ev.detail} ${name(ev.target)} | drop ${[...d.querySelectorAll('[class*="studio-drop"]')].map((e: any) => e.getAttribute("data-question-id") + ":" + e.className.match(/studio-drop\S*/)?.[0])}`), true);
};
it("drag and double click", async () => {
  const editor = await startEditor();
  try {
    editor.page.setDefaultTimeout(30_000);
    const pid = editor.ids.sections["part-email"]!, content = JSON.parse((editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(pid) as Obj).content_json);
    const one = text(1, "First words"), two = text(2, "Second words");
    const screen = JSON.stringify({ ...content, components: [content.components[0], content.components[1], one, two, text(3, "Last words of this screen")] });
    for (const device of ["mobile", "desktop"]) {
      const open = async (): Promise<Frame> => {
        editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(screen, pid);
        await editor.open("part-email", 1440);
        await editor.page.locator(`[data-canvas-viewport="${device}"]`).first().evaluate((el: any) => el.click());
        const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
        await frame.waitForFunction(() => (globalThis as any).document.body?.textContent.includes("Last words of this screen"));
        await editor.page.waitForTimeout(1500);
        await frame.evaluate(watch);
        return frame;
      };
      const at = async (frame: Frame, id: string) => {
        await frame.locator(`[data-question-id="${id}"]`).first().evaluate((el: any) => el.scrollIntoView({ block: "center" }));
        const b = await frame.locator(`[data-question-id="${id}"]`).first().evaluate((el: any) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
        const c = await editor.page.locator("#lg-studio-canvas-frame").evaluate((el: any) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, scale: r.width / el.offsetWidth }; });
        return { b, c, x: (dx: number) => c.left + (b.x + dx) * c.scale, y: (dy: number) => c.top + (b.y + dy) * c.scale };
      };
      const order = () => editor.page.locator("[data-outline-qid]").evaluateAll((rows: any[]) => rows.map(r => r.getAttribute("data-outline-qid")));
      const say = async (what: string, frame: Frame) => console.log(`DRAGLOG ${device} ${what}\n` + (await frame.evaluate(() => (globalThis as any).__log?.splice(0) ?? ["the frame was loaded again"])).join("\n") + "\nnotes: "
        + JSON.stringify(await editor.page.locator('[role="alert"],[role="status"]').evaluateAll((els: any[]) => els.filter(e => e.getClientRects().length).map(e => e.innerText.trim()).filter(Boolean).slice(0, 6))));
      let frame = await open();
      let f = await at(frame, one.question_id), s = await at(frame, two.question_id);
      f = await at(frame, one.question_id); s = { ...s, ...(await at(frame, two.question_id)) };
      const goal = [s.c.left + (f.b.x + f.b.w / 2) * s.c.scale, s.c.top + (f.b.y + 2) * s.c.scale] as const, from = [s.x(s.b.w / 2), s.y(s.b.h / 2)] as const;
      console.log("DRAGLOG", device, "boxes", JSON.stringify({ first: f.b, second: s.b, canvas: s.c, from, goal, under: await editor.page.evaluate(([a, b]) => [a, b].map((p: any) => (globalThis as any).document.elementFromPoint(p[0], p[1])?.outerHTML.slice(0, 120)), [from, goal]) }), "before", await order());
      await editor.page.mouse.move(...from); await editor.page.mouse.down();
      await editor.page.mouse.move((from[0] + goal[0]) / 2, (from[1] + goal[1]) / 2, { steps: 4 }); await editor.page.mouse.move(...goal, { steps: 4 });
      await editor.page.mouse.up(); await editor.page.waitForTimeout(800);
      await say("drag", frame); console.log("DRAGLOG", device, "after", await order());
      for (const dx of [12, 0]) {
        frame = await open(); f = await at(frame, one.question_id);
        await editor.page.mouse.dblclick(f.x(dx || f.b.w / 2), f.y(f.b.h / 2)); await editor.page.waitForTimeout(600);
        await say(`double click ${dx || "middle"}, editable ${await frame.locator('[contenteditable="true"]').count()}`, frame);
      }
    }
  } finally { await editor.stop(); }
}, 400_000);
