// A change in a look panel is drawn before the save as after it, for every setting that a part stores as a look.
// Expected value: the drawing of the same section once this change is saved. No browser: the canvas asks for this drawing.
import { beforeAll, expect, it } from "vitest";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import admin from "../src/admin/router";
import { call, env } from "./helpers/x06-a2-sqlite";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { PART_LOOK_TYPES } from "../src/public/leadgen/dynamic/r6-m02/looks";

type Obj = Record<string, any>;
const URL_A = "/api/admin/leadgen/sections/" + SEC.a;
let db: ReturnType<typeof seed>, count = 0;
beforeAll(async () => { db = seed(); await markNewerEngine(db, FUNNEL); });

const opened = async (): Promise<Obj> => {
  const content = ((await call(db, "GET", URL_A + "?look_view=1")).json as Obj).content_json;
  return typeof content === "string" ? JSON.parse(content) : content;
};
const drawn = async (content: Obj): Promise<string> => {
  const res = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
    content_json: JSON.stringify(content), viewport: "mobile", picture_editor: true, picture_quote: 61, section_public_id: SEC.a, look_read_back: true });
  if (res.status !== 200) throw new Error("not drawn: " + JSON.stringify(res.json).slice(0, 200));
  const { html, css } = (res.json as Obj).preview;
  return html + css;
};
const save = async (content: Obj): Promise<string> => {
  const res = await admin.request(URL_A, { method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" },
    body: JSON.stringify({ content_json: content }) }, env(db));
  return res.status === 200 ? "" : (await res.text()).slice(0, 300);
};
const put = (record: Obj, path: string, value: unknown) => {
  const keys = path.split("."), last = keys.pop()!;
  let at = record;
  for (const key of keys) at = at[key] ??= {};
  if (value === undefined) delete at[last]; else at[last] = value;
};
const parts: Record<string, Obj> = {
  QuestionHeadline: { props: { text: "Your quote" } }, TextBlock: { props: { role: "body", text: "Some words" } },
  GetApp: { props: { dyn: { button_action: { type: "app_links", ios: "https://example.com/i", android: "https://example.com/a" } } } },
};

it.each([["as its look", { look: { headline: { "text.size": 23 } } }], ["in the older field", { dyn: { title_appearance: { size_px: 23 } } }]] as [string, Obj][])(
  "a title stored at 23 %s: Extra large is 40 before the save as after it", async (_where, { look, dyn }) => {
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ ...JSON.parse(row.content_json),
      components: [{ type: "QuestionHeadline", question_id: "q_h" + ++count, props: { text: "Your quote", ...(dyn && { dyn }) }, ...(look && { look }) }] }), SEC.a);
    const draft = await opened();
    put(draft.components[0], "props.dyn.title_appearance.size", "extra_large");
    const before = await drawn(draft);
    expect(await save(draft)).toBe("");
    expect(before).toBe(await drawn(await opened()));
    expect((await opened()).components[0].look.headline["text.size"]).toBe(40);
  });

it("every choice of a part's look, over nothing stored and over another choice", async () => {
  const types: Obj = {};
  for (const [type, entry] of Object.entries(PART_LOOK_TYPES)) if (typeof entry === "string") (types[entry] ??= []).push(type);
  const differs: string[] = [], compared = new Set<string>();
  for (const start of ["nothing", "a preset"]) for (const row of MAP_ROWS) {
    if (row.kind !== "look" || row.binding?.owner !== "part") continue;
    const options = (row.binding.valueMap ?? []).map((o: Obj) => o.stored);
    const type = types[row.entry]?.find((t: string) => !t.includes("?"));
    if (!type || options.length < 2) continue;
    const node: Obj = { type, question_id: "q_w" + ++count, internal_field: "v" + count, props: { label: "Yours", text: "Words", ...structuredClone(parts[type]?.props ?? {}) } };
    if (start !== "nothing") put(node, row.binding.path, options[0]);
    // A part that needs more than words to be saved (answers, a table) is not compared here.
    if (await save({ components: [node] })) continue;
    const draft = await opened();
    put(draft.components[0], row.binding.path, options[options.length - 1]);
    const before = await drawn(draft);
    if (await save(draft)) continue;
    compared.add(row.control);
    if (before !== await drawn(await opened())) differs.push(`${row.control} over ${start}`);
  }
  expect(differs).toEqual([]);
  expect(compared.size).toBeGreaterThan(60);
}, 300_000);
