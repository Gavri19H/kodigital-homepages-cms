// T336.4: Track, Focus colour and Crossed price colour of the theme are the ones the visitor sees.
import { describe, it } from "vitest";
import type { World } from "./helpers/dyn-t127-page";
import { colourWalk, open, ownStays, parts, type Thing, type Walk } from "./helpers/dyn-t336-frame";
const T = { timeout: 280_000 }, D = "Settings Part and motion defaults / ";
const run = async (k: Walk, prepare: Parameters<typeof open>[0], o = {}) => { const w = await open(prepare, o); try { await colourWalk(w, k); } finally { await w.close(); } };
const copy = (c: any, id: string) => ({ ...structuredClone(c), question_id: id, ...(c.internal_field && { internal_field: "f_" + id }) });
/** One part a run, so that a part that doesn't follow is named; the ring brings a twin with a track of its own. */
const TRACKS: [string, string][] = [["In-page progress", "part-in-page-progress"], ["Line chart", "part-line-chart"], ["Bars", "part-bars-chart"], ["Ring", "part-ring-loader"]];
describe("T336 theme", () => {
  for (const [name, entry] of TRACKS) it(`Track: ${name}`, T, () => run({ screen: "Chart colours", name: "Track, " + name, place: "Settings Chart colours", control: /^Track$/, layout: true, thing: { kind: "part", part: "plain" }, ...(entry === "part-ring-loader" && { keeps: { kind: "part", part: "own" } as Thing }) },
    w => parts(w, [entry], (_, c) => { const plain = copy(c, "plain"); delete plain.props.dyn?.chart?.ring_track_colour; delete plain.props.dyn?.chart?.ring_repeat; return entry === "part-ring-loader" ? [plain, copy(c, "own")] : [plain]; })));
  it("Focus colour", T, () => run({ screen: "Fields", name: "Focus colour", place: D + "Fields", control: /^Focus colour$/, noCanvas: true, thing: { kind: "field", part: "plain" } }, w => parts(w, ["part-free-text"], (_, c) => { const p = copy(c, "plain"); delete p.props.dyn; delete p.design_overrides; return [p]; })));
  const plans = (own: boolean) => (w: World) => parts(w, ["part-plan-cards"], (_, c) => { const p = copy(c, "plain"); p.props.plan_cards_look = { selected: "outline", crossed: "strike_colour", size: "regular", ...(own && { crossed_colour: "accent" }) }; return [p]; });
  it("Crossed price colour", T, () => run({ screen: "Checkout plans", name: "Crossed price colour", place: D + "Checkout plans", control: /^Crossed price colour$/, layout: true, thing: { kind: "crossed", part: "plain" } }, plans(false)));
  it("Crossed price colour: a plan part with its own keeps it", T, async () => { const w = await open(plans(true)); try { await ownStays(w, D + "Checkout plans", /^Crossed price colour$/, "Success", { kind: "crossed", part: "plain" }); } finally { await w.close(); } });
});
