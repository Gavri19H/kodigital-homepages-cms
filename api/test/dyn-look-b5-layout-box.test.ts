// S0's row 3211: the yellow box "Part of the funnel layout, Move to funnel layout / Keep as-is" belongs to an old layout part that is
// stored in the section itself. The layout the canvas draws around the section (progress, Back, disclosure) is no such part.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Frame } from "playwright";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const headline = { type: "QuestionHeadline", question_id: "q_head", bind: "section_headline" };
const question = { type: "ButtonAnswerGroup", question_id: "q_car", internal_field: "car", answer_type: "enum",
  choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }] };
const oldBar = { type: "ProgressBar", question_id: "q_oldbar", props: { mode: "percent", percent: 40 } };
const LAYOUT = { header: { enabled: true }, progress: { style: "bar" }, disclosure: { enabled: true, link_label: "Advertising disclosure", text: "Sample text" } };

describe.skipIf(!hasSqlite)("the box about old layout parts in the section editor", () => {
  let editor: Editor, quote: string;
  const sections: Record<string, string> = {};
  beforeAll(async () => {
    editor = await startEditor();
    const send = async (method: string, path: string, body?: unknown) => {
      const res = await editor.call(method, path, body);
      if (res.status > 299) throw new Error(`${method} ${path}: ${res.status} ${res.text.slice(0, 400)}`);
      return JSON.parse(res.text) as Obj;
    };
    for (const [name, components] of Object.entries({ plain: [headline, question], stored: [headline, oldBar, question] })) {
      sections[name] = (await send("POST", "/sections", { section_name: name, activity: "Sample", vertical: "Sample", headline_text: "Sample headline",
        status: "active", continue_mode: "button", content_json: { components } })).public_id;
    }
    // A funnel on the older engine, as the visitors' funnels are: nothing moves it to the newer one.
    const made = await send("POST", "/quotes", { quote_name: "Older", funnel_name: "Older", activity: "Sample", verticals: ["Sample"], status: "active" });
    quote = made.public_id;
    const funnel = made.funnels[0];
    await markOlderEngine(editor.db as never, funnel.public_id); // a new funnel is born on the newer engine
    await send("PUT", `/funnels/${funnel.public_id}/frame`, { frame_config_json: LAYOUT });
    await send("PUT", `/variants/${funnel.variants[0].public_id}`, { pages: ["plain", "stored"].map(name => ({ name, slots: [{ kind: "fixed", section_id: sections[name] }] })) });
    expect((await send("GET", `/funnels/${funnel.public_id}/engine`)).dyn_engine).toBe(false);
  }, 300_000);
  afterAll(async () => { await editor?.stop(); });

  async function open(name: string, width: number): Promise<Frame> {
    editor.errors.length = 0;
    await editor.page.setViewportSize({ width, height: 900 });
    await editor.page.goto(`https://studio.test/admin/leadgen/sections/${sections[name]}/edit?quote_id=${quote}`);
    const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
    // The canvas draws the funnel's layout around the section only after the editor's first request.
    await frame.waitForSelector('[data-question-id="frame_progress"]', { state: "attached", timeout: 60_000 });
    await frame.waitForSelector(`[data-question-id="q_car"]`);
    return frame;
  }
  const boxes = (frame: Frame) => frame.locator("[data-frame-badge]").evaluateAll(all => all.map(el => (el as unknown as { getAttribute(n: string): string }).getAttribute("data-frame-badge")));

  it.each([390, 1440])("a section without a layout part of its own has no box, %i", async width => {
    const frame = await open("plain", width);
    expect(await boxes(frame)).toEqual([]);
    expect(editor.errors).toEqual([]);
  }, 120_000);

  it.each([390, 1440])("an old progress bar stored in the section has one box; Keep hides it until the page is loaded again, %i", async width => {
    let frame = await open("stored", width);
    expect(await boxes(frame)).toEqual(["q_oldbar"]);
    await frame.locator('[data-frame-keep="q_oldbar"]').click();
    expect(await boxes(frame)).toEqual([]);
    frame = await open("stored", width);
    expect(await boxes(frame)).toEqual(["q_oldbar"]);
    expect(editor.errors).toEqual([]);
  }, 120_000);

  it("Move takes the stored bar out of the section, as before", async () => {
    const frame = await open("stored", 1440), asked: string[] = [];
    editor.page.on("dialog", d => { asked.push(d.message()); void d.accept(); });
    const saved = editor.page.waitForResponse(res => res.request().method() === "PATCH" && res.url().includes(sections.stored!));
    await frame.locator('[data-frame-move="q_oldbar"]').click();
    expect((await saved).ok()).toBe(true);
    expect(asked.join(" ")).toContain("Older");
    expect(JSON.parse((await editor.call("GET", `/sections/${sections.stored}`)).text).content_json.components.map((c: Obj) => c.question_id)).toEqual(["q_head", "q_car"]);
  }, 120_000);
});
