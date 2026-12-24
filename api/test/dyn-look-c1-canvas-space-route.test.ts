// ST-218, by the canvas's own request, no browser: a "Space above and below" that is picked but not saved yet is drawn as after its save.
// On the 23 parts of MARGIN_SPACING the save stores plain margins of the part itself; its old field also closed the neighbour's gap.
import { afterAll, beforeAll, expect, it } from "vitest";
import admin from "../src/admin/router";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { MARGIN_SPACING } from "../src/public/leadgen/look/reader";
import { makePart, parts as prepare } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const URL_A = "/api/admin/leadgen/sections/" + SEC.a;
let db: SqliteDb;
beforeAll(async () => { db = seed(); await markNewerEngine(db, FUNNEL); });
afterAll(() => { db?.close(); });
const next = { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }, under = { type: "TextBlock", question_id: "q_under", props: { role: "body", text: "The words under it" } };
const save = async (components: Obj[]) => {
  const res = await admin.request(URL_A, { method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" }, body: JSON.stringify({ content_json: { components } }) }, env(db));
  return `${res.status} ${res.ok ? "" : (await res.text()).slice(0, 300)}`.trim();
};
/** The section as the editor is given it. */
const opened = async (): Promise<Obj[]> => { const { content_json: c } = (await call(db, "GET", URL_A + "?look_view=1")).json as Obj; return (typeof c === "string" ? JSON.parse(c) : c).components; };
const canvas = async (components: Obj[]): Promise<string> => {
  const res = await call(db, "POST", "/api/admin/leadgen/sections/preview", { content_json: JSON.stringify({ components }), headline: "Hi", viewport: "mobile", picture_editor: true, section_public_id: SEC.a, look_read_back: true });
  expect(res.status, JSON.stringify(res.json).slice(0, 300)).toBe(200);
  // The look sheet's marks carry a hash of the stored look, which the draft has not got yet: named alike.
  const { html, css } = (res.json as Obj).preview;
  return `${css ?? ""}\n${html}`;
};
const spaced = (node: Obj, step?: string): Obj => { const out = structuredClone(node), dyn = { ...out.props?.dyn }; delete dyn.spacing; if (step) dyn.spacing = { space_above_below: step }; out.props = { ...out.props, dyn }; if (!Object.keys(dyn).length) delete out.props.dyn; return out; };
/** Without two of the 23: the Continue button is placed by the funnel, and a Checkout needs an offer, which this small database has not got. */
const ENTRIES = [...MARGIN_SPACING].filter(e => Object.hasOwn(ADD_PART_TYPES, e) && e !== "part-button" && e !== "part-checkout" && MAP_ROWS.some(r => r.control === `${e}/style/more-placement/space-above-and-below-overrides-the-section-gap` || r.control === `${e}/style/more-style/space-above-and-below-overrides-the-section-gap`));

it.each(ENTRIES)("%s: every step, then none again, looks in the canvas as it will after the save", async entry => {
  const part = makePart(entry, 1) as Obj;
  prepare[entry]?.(part as never);
  part.question_id = "q_part";
  expect(await save([part, under, next])).toBe("200");
  const differ: string[] = [];
  let looks = 0;
  for (const step of ["none", "m", "xl", undefined]) {
    const now = await opened(), draft = now.map(n => n.question_id === "q_part" ? spaced(n, step) : n), before = await canvas(draft);
    expect(await save(draft), step).toBe("200");
    const after = await opened();
    if (after.find(n => n.question_id === "q_part")!.look) looks++;
    if (before !== await canvas(after)) differ.push(step ?? "Section gap");
  }
  expect(looks, "the save stores a look").toBeGreaterThan(0);
  expect(differ).toEqual([]);
});
it("a space stored in the old field and not touched is drawn on as it is, beside a press on the part under it", async () => {
  const head = spaced({ ...makePart("part-text", 1) as Obj, question_id: "q_part", props: { role: "body", text: "Words" } }, "none");
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [head, under, next] }), SEC.a);
  const now = await opened();
  expect(await canvas(now)).toContain("data-lg-part-space");
  expect(await canvas(now.map(n => n.question_id === "q_under" ? spaced(n, "none") : n))).toContain("data-lg-part-space");
});
