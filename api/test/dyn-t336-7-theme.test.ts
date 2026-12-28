// T336.4: Track, Focus colour and Crossed price colour of the theme are the ones the visitor sees.
import { describe, it } from "vitest";
import { colourWalk, open, parts, type Thing, type Walk } from "./helpers/dyn-t336-frame";
const T = { timeout: 280_000 }, D = "Settings Part and motion defaults / ";
const run = async (k: Walk, prepare: Parameters<typeof open>[0], o = {}) => { const w = await open(prepare, o); try { await colourWalk(w, k); } finally { await w.close(); } };
const copy = (c: any, id: string) => ({ ...structuredClone(c), question_id: id, ...(c.internal_field && { internal_field: "f_" + id }) });
/** One part a run, so that a part that doesn't follow is named; the ring brings a twin with a track of its own. */
const TRACKS: [string, string][] = [["In-page progress", "part-in-page-progress"], ["Line chart", "part-line-chart"], ["Bars", "part-bars-chart"], ["Ring", "part-ring-loader"]];
describe("T336 theme", () => {
  for (const [name, entry] of TRACKS) it(`Track: ${name}`, T, () => run({ screen: "Chart colours", name: "Track, " + name, place: "Settings Chart colours", control: /^Track$/, layout: true, thing: { kind: "part", part: "plain" }, ...(entry === "part-ring-loader" && { keeps: { kind: "part", part: "own" } as Thing }) },
    w => parts(w, [entry], (_, c) => { const plain = copy(c, "plain"); delete plain.props.dyn?.chart?.ring_track_colour; delete plain.props.dyn?.chart?.ring_repeat; return entry === "part-ring-loader" ? [plain, copy(c, "own")] : [plain]; })));
  it("Focus colour", T, () => run({ screen: "Fields", name: "Focus colour", place: D + "Fields", control: /^Focus colour$/, noCanvas: true, thing: { kind: "field", part: "plain" } }, w => parts(w, ["part-free-text"], (_, c) => { const p = copy(c, "plain"); delete p.props.dyn; delete p.design_overrides; return [p]; })));
  for (const own of [false, true]) it(`Crossed price colour${own ? ", a plan part with its own" : ""}`, T, () => run({ screen: "Checkout plans", name: "Crossed price colour" + (own ? ", own kept" : ""), place: D + "Checkout plans", control: /^Crossed price colour$/, layout: true, thing: { kind: "crossed", part: "plain" }, ...(own && { keeps: { kind: "crossed", part: "plain" } as Thing }) },
    w => parts(w, ["part-plan-cards"], (_, c) => { const p = copy(c, "plain"); p.props.plan_cards_look = { selected: "outline", crossed: "strike_colour", size: "regular", ...(own && { crossed_colour: "accent" }) }; return [p]; })));
});
