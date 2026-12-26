// T108, a walk beside the table: it writes down and takes pictures, it asks nothing. Not part of the final test.
import { appendFileSync, mkdirSync } from "node:fs";
import { it } from "vitest";
import { canvas, eyes, go_on, openStage, picture, play, text, visitor, type Frame, type Obj, type Tab } from "./helpers/t41-stage";
import { editSection, go } from "./helpers/t39-stage";
import { settled, wrong, type Expected } from "./helpers/dyn-t108-scale";

const scale = (edge: number): Obj => ({ type: "Visual", question_id: "q_scale", props: { kind: "scale", fill: { mode: "value", seconds: 1, show: "none" }, start: { num: 50 }, min: { num: 0 }, max: { num: 100 },
  scale: { zones: [{ upto: edge, label: "Low" }, { upto: 100, label: "High" }], you_label: "You", numbers_under_zone: true } } });
const columns = (ratio: string, mobile: string): Obj => ({ type: "Columns", question_id: "q_columns", props: { ratio, mobile }, children: [scale(50), text("t_beside", "Beside it.")] });
const cases: [string, Obj, Expected][] = [
  ["edge-97", scale(97), [["0", "left", 0], ["97", "centre", 97], ["100", "right", 100]]],
  ["columns-keep", columns("50/50", "keep"), [["0", "left", 0], ["50", "centre", 50], ["100", "right", 100]]],
];
for (const [name, part, expected] of cases) it(name, async () => {
  const dir = process.env.HAND_PICTURES ?? "/tmp/t108"; mkdirSync(dir, { recursive: true });
  const s = await openStage({ usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  const say = async (view: string, where: () => Promise<Frame>, wide: number, p: Tab) => {
    const d = await settled(where).catch(e => String(e).slice(0, 300));
    await picture(p, `${name}-${view}-${wide}`);
    appendFileSync(`${dir}/seen.txt`, `${name} | ${view} | ${wide} | ${typeof d === "string" ? d : `bar ${Math.round(d.bar.right - d.bar.x)} px | ${wrong(d, expected, wide).join(" | ") || "right"}`}\n`);
  };
  try {
    const start = await s.section("Start", [text("t_start", "Welcome."), go_on("b_start")]), end = await s.section("End", [text("t_end", "Goodbye."), go_on("b_end")]);
    const result = await s.section("Result", [text("t_result", "Your result."), part, go_on("b_result")]);
    const f = await s.funnel("Scales", start, [result, end]);
    await s.send("PUT", `/funnels/${f.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" } } });
    s.link("one", f.id, "scales");
    const inside = (p: Tab, css: string) => async () => (await (await p.locator(css).first().elementHandle({ timeout: 5000 }))!.contentFrame())!;
    for (const wide of [390, 1280]) {
      const v = await visitor(s, "scales", wide);
      await v.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true }).first().click();
      await say("visitor", async () => v.mainFrame(), wide, v); await v.context().close();
      const p = await s.open(1280, 1000) as Tab;
      await go(p, editSection(result, f.id)); await canvas(p, wide);
      await say("canvas", inside(p, "#lg-studio-canvas-frame"), wide, p);
      await eyes(p, "[data-preview-show]").click();
      await say("preview", inside(p, `[data-overlay-page="${wide < 1000 ? "phone" : "desktop"}"] iframe`), wide, p);
      const { frame } = await play(p, result, f.id, f.funnel, wide);
      await say("play", async () => frame, wide, p); await p.context().close();
    }
  } finally { await s.close(); }
}, 240_000);
