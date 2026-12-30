// T432: saving the start number of a counting Headline, Subheadline or Text as a look switched its counting off: the save
// took away props.dyn.count_up, the field that is also the switch. Here every look setting the map has for these parts is
// saved, one at a time, through the look panel's own server call: the count stays on, with its start number and its time.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rowDestinations } from "../src/public/leadgen/look/binding-fields";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { rowFor } from "../src/public/leadgen/look/project";
import { validateLook } from "../src/public/leadgen/look/shape";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const COUNT = { from: 5, seconds: 3 };
/** The settings that are the count's own, and the one stored value each of them may change. */
const OWN: Obj = { "motion.count.from": "from", "motion.count.duration_ms": "seconds", "motion.count.in_turn": "in_turn" };
/** Below the part, so that side by side can be chosen too. */
const NEXT = { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } };
const PARTS: [entry: string, node: Obj][] = [
  ["part-headline", { type: "QuestionHeadline", props: { text: "Save 120 dollars and 45 minutes", dyn: { count_up: { ...COUNT, in_turn: true } } } }],
  ["part-subheadline", { type: "Subheadline", props: { text: "Save 120 dollars", dyn: { count_up: COUNT } } }],
  ["part-text", { type: "TextBlock", props: { role: "body", text: "Save 120 dollars", dyn: { count_up: COUNT } } }],
];
/** The first of these that the setting takes is its legal value; none is what the count above has stored. */
const VALUES = [2000, 500, 9, 1.5, false, "#336699", "fade", "pulse", "left", "upper", "with_next", "all", "border", "fill", "1.5x", "0.08em", "Inter", "solid", "md"];

/** Every look setting the map has for the part, once: its page element and its key. */
function settings(entry: string, node: Obj): [key: string, role: string][] {
  const all = MAP_ROWS.filter(r => r.entry === entry && r.kind === "look").flatMap(r => rowDestinations(rowFor(r, node)));
  return [...new Map(all.map(({ role, key }) => [`${role} ${key}`, [key, role] as [string, string]])).values()];
}

let db: SqliteDb;
beforeAll(async () => { db = seed(); await markNewerEngine(db, FUNNEL); });
afterAll(() => db?.close());
const stored = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as Obj).content_json).components[0] as Obj;

describe.each(PARTS)("%s", (entry, part) => {
  it.each(settings(entry, part))("counts on after saving %s (%s)", async (key, role) => {
    const node = { ...part, question_id: "q_count" }, name = `${entry}, ${key}`;
    const value = VALUES.find(v => !validateLook({ [role]: { [key]: v } }, "part").length);
    expect(value, `${name}: a legal value for it`).toBeDefined();
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [node, NEXT] }), SEC.a);

    const plan = await call(db, "POST", "/api/admin/leadgen/looks/plan",
      { scope: "part", targetId: SEC.a, part: { partType: part.type, partIndex: 0 }, funnelId: FUNNEL, role, changes: { [key]: value } });
    expect(plan.status, `${name}: ${JSON.stringify(plan.json).slice(0, 300)}`).toBe(200);
    for (const { method, url, body } of plan.json.requests as Obj[]) {
      const saved = await call(db, method, url, body);
      expect(saved.status, `${name}: ${JSON.stringify(saved.json).slice(0, 300)}`).toBe(200);
    }

    const after = stored(), before = part.props.dyn.count_up as Obj, count = after.props.dyn?.count_up;
    expect(after, `${name}: the save changed the part`).not.toEqual(node);
    expect(count, `${name}: the count's switch is still on`).toBeTypeOf("object");
    const own = OWN[key];
    expect({ ...count, ...(own && { [own]: 0 }) }, `${name}: the count's stored values`).toEqual({ ...before, ...(own && { [own]: 0 }) });
  });
});
