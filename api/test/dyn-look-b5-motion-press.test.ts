// The four movement settings linked to looks (p05-motion.json): one press moves its own value and leaves a record the save accepts, and what the
// part's other three settings play stays as it was. The older fields depend on each other: a wait needs a start, a pulse time needs Pulse.
import { expect, it } from "vitest";
import { validatePartMotion } from "../src/public/leadgen/dynamic/l5/motion-option";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { mergedLooks, planLookSave, removeLeaf } from "../src/public/leadgen/look/save";
import { writePartEdits } from "../src/public/leadgen/look/write-through";
import { part } from "./helpers/dyn-look-p05-draw";

type Obj = Record<string, any>;
const NAMES = ["how-it-appears", "starts", "extra-wait-before-it-starts", "keeps-drawing-attention"] as const;
const rowOf = (entry: string, name: string) => MAP_ROWS.find(r => r.control === `${entry}/animation/${name}` && r.kind === "look");
const ENTRIES = [...new Set(MAP_ROWS.filter(r => r.kind === "look" && r.control.endsWith("/animation/starts")).map(r => r.entry))];
const OLD = { enter: "pop", start: "scroll", delay_s: 2, loop: "pulse", pulse_s: 3 };
const PRESSES: [(typeof NAMES)[number], unknown][] = [["how-it-appears", "fade"], ["how-it-appears", "none"], ["starts", "after_prev"], ["starts", "delay"],
  ["extra-wait-before-it-starts", 4], ["keeps-drawing-attention", "float"], ["keeps-drawing-attention", "pulse"]];
const plays = (node: Obj, role: string) => {
  const look = effectiveLook(role as never, { node: node.look, old: { part: node }, rows: MAP_ROWS } as never) as Obj, m = node.props?.dyn?.motion ?? {};
  return { enter: look["motion.in.type"] ?? m.enter, start: look["motion.in.start"] ?? m.start, wait: look["motion.in.delay_ms"] ?? (m.delay_s ?? 0) * 1000,
    loop: look["motion.loop.effect"] ?? m.loop, period: look["motion.loop.duration_ms"] ?? (m.pulse_s ? m.pulse_s * 1000 : undefined) };
};

it("26 parts are linked", () => expect(ENTRIES).toHaveLength(26));
// The older Slide comes from the side, the look's from below: Slide stays in its older field, and no look plays in its place.
it.each(ENTRIES)("%s: the older Slide is never drawn as a look, and a press on it takes a stored look away", entry => {
  const row = rowOf(entry, "how-it-appears");
  if (!row) return;
  const node = part(entry, 1) as Obj;
  node.props = { ...node.props, dyn: { ...node.props?.dyn, motion: { enter: "slide" } } };
  expect((effectiveLook(row.role as never, { old: { part: node }, rows: MAP_ROWS } as never) as Obj)["motion.in.type"]).toBeUndefined();
  node.look = { [row.role]: { "motion.in.type": "pop" } };
  const saved = (writePartEdits({ components: [node] }, [{ row, nodePath: [0], value: "slide" }]) as Obj).components[0];
  expect(saved.look?.[row.role]?.["motion.in.type"]).toBeUndefined();
  expect(saved.props.dyn.motion.enter).toBe("slide");
});
it.each(ENTRIES)("%s: each press leaves a record the save takes, and nothing else changes", entry => {
  const wrong: string[] = [];
  for (const [name, value] of PRESSES) {
    const row = rowOf(entry, name);
    if (!row) continue;
    const node = part(entry, 1) as Obj, props = node.props as Obj;
    node.props = { ...props, dyn: { ...props?.dyn, motion: { ...OLD } } };
    const before = plays(node, row.role), plan = planLookSave({ scope: "part", targetId: "s_1", current: { section: { content_json: { components: [node] } }, nodePath: [0] }, rows: MAP_ROWS, control: { id: row.control, value } } as never);
    const next = structuredClone(node) as Obj;
    next.look = mergedLooks(node.look, plan.looks);
    for (const c of plan.clear) removeLeaf(next, c.path);
    const motion = next.props?.dyn?.motion, issues = motion === undefined ? [] : validatePartMotion(motion);
    if (issues.length) wrong.push(`${name} ${value}: the save refuses what is left ${JSON.stringify(motion)}`);
    const key = { "how-it-appears": "enter", starts: "start", "extra-wait-before-it-starts": "wait", "keeps-drawing-attention": "loop" }[name];
    const want: Obj = { ...before, [key]: name.startsWith("extra") ? Number(value) * 1000 : value };
    if (name === "keeps-drawing-attention" && value !== "pulse") want.period = undefined; // the pulse time belongs to Pulse
    const got = plays(next, row.role);
    if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${name} ${value}: plays ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
  expect(wrong).toEqual([]);
});
