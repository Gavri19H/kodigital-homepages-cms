// C1 · Movement: "Count up from", "Count up time" and "Several numbers" of the headline are looks (motion.count.*). The player reads the
// part's own field (dynamic/highlight/client/pack.ts, dynamic/l3/client/count-up.ts), so what the look says must reach that field in all
// places the part is drawn. Before this, a press moved the value out of the field and the number no longer counted as chosen.
import { describe, expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookSaveRequests, partLookRowsOf, planLookSave } from "./helpers/dyn-look-c1-count-up";
import { part } from "./helpers/dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const OLD = { from: 100, seconds: 3, in_turn: true };
const headline = (count: Obj = OLD): Obj => { const n = part("part-headline", 1) as Obj; return { ...n, props: { ...n.props, text: "Save 500 of 900", dyn: { count_up: count } } }; };
const press = (node: Obj, control: string, value: unknown): Obj => {
  const plan = planLookSave({ scope: "part", targetId: "s", rows: MAP_ROWS, control: { id: `part-headline/animation/${control}`, value }, current: { section: { content_json: { components: [node] } }, nodePath: [0] } } as never);
  return JSON.parse(JSON.stringify((lookSaveRequests(plan)[0]!.body as Obj).content_json.components[0]));
};
const drawn = (node: Obj): Obj => markupRecord(node, node.look, partLookRowsOf(node)).props.dyn?.count_up;

describe.each([["count-up-from", 9, { from: 9 }], ["count-up-time", 2, { seconds: 2 }], ["several-numbers", true, { in_turn: true }]] as const)("%s", (control, value, field) => {
  it("pressed, the player still gets it, beside its two neighbours", () => {
    const saved = press(headline(), control, value);
    expect(saved.look.headline).toBeDefined();
    expect(drawn(saved)).toEqual({ ...OLD, ...field });
  });
  it("pressed on a headline that counts with nothing else chosen", () => expect(drawn(press(headline({}), control, value))).toEqual(field));
  it("cleared again, the player gets the neighbours only", () => {
    const [key] = Object.keys(field), rest = Object.fromEntries(Object.entries(OLD).filter(([k]) => k !== key));
    expect(drawn(press(press(headline(), control, value), control, null))).toEqual(rest);
  });
});

it("a count look, from any level, starts no counting on a headline that does not count", () => {
  const plain = headline(), looks = { headline: { "motion.count.from": 9, "motion.count.duration_ms": 2000, "motion.count.in_turn": true } } as never;
  delete plain.props.dyn;
  expect(markupRecord(plain, looks, partLookRowsOf(plain)).props.dyn?.count_up).toBeUndefined();
});
it("a time the field cannot take is held at its limit: the headline goes on counting", () => {
  const n = headline({});
  expect(markupRecord(n, { headline: { "motion.count.duration_ms": 0 } } as never, partLookRowsOf(n)).props.dyn.count_up).toEqual({ seconds: 0.3 });
});

it("a headline without a count look is handed on as it is", () => { const n = headline(); expect(markupRecord(n, n.look, partLookRowsOf(n))).toBe(n); });

it("the visitor's page and Play carry the pressed values", async () => {
  const saved = press(press(headline(), "count-up-from", 9), "count-up-time", 2);
  const places = await drawFourPlaces(lookFixture({ parts: [saved] } as never), 390) as Record<string, string>;
  for (const place of ["page", "play"]) {
    const config = /<script[^>]*id="lg-config"[^>]*>([\s\S]*?)<\/script>/.exec(places[place]!)![1]!;
    expect(config, place).toMatch(/"count_up":\{"on":true,"from":9,"seconds":2,"in_turn":true\}/);
  }
});
