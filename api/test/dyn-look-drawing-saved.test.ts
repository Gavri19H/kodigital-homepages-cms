import { expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { partReadBack } from "../src/public/leadgen/look/write-through";
import { A, drawing, fixture, held, times } from "./helpers/dyn-look-drawing-saved";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const run = it.skipIf(!hasSqlite);
type Fixture = ReturnType<typeof fixture>;
type Trace = Awaited<ReturnType<typeof held>>;

function setup(shared: "slot" | "direct" = "slot", progress = false): Fixture {
  const f = fixture(shared, progress);
  onTestFinished(() => f.db.close());
  return f;
}

// A first pick already has a look in the draft. On a looked part the changed field must beat the old look.
function press(f: Fixture, row: "width" | "colour" = "width", saved = true, canvas = true) {
  const width = row === "width";
  const part = width
    ? { type: "EmailInputQuestion", question_id: "email", internal_field: "mail", props: { label: "Yours" } }
    : { type: "QuestionHeadline", question_id: "title", props: { text: "Edited!" } };
  const look = width ? { input: { "size.width": "480px" } } : { headline: { "text.colour": "#123456" } };
  const stored = { components: [{ ...part, ...(saved && { look }) },
    { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }] };
  f.sql("UPDATE leadgen_sections SET content_json=? WHERE id=61", JSON.stringify(stored));
  const draft = partReadBack(stored) as { components: Record<string, unknown>[] };
  const node = draft.components[0]!;
  node.design_overrides = width ? { size: { width: "s" } } : { featureColor: "own_765432" };
  if (!saved) node.look = width ? { input: { "size.width": "300px" } } : { headline: { "text.colour": "#765432" } };
  return { ...drawing(canvas), content_json: JSON.stringify(draft) };
}

function same(actual: Trace, expected: Trace, name?: string) {
  expect(expected.reply.status).toBe(200);
  expect(actual.reply.status, name).toBe(200);
  expect(actual.reply.headers, name).toEqual(expected.reply.headers);
  expect(actual.reply.bytes.equals(expected.reply.bytes), name).toBe(true);
}

for (const shared of ["slot", "direct"] as const) {
  for (const row of ["width", "colour"] as const) run(`43 screens, shared page ${shared}, ${row}`, async () => {
    const f = setup(shared, true);
    const extra = shared === "direct" ? 1 : 0;
    for (const saved of [true, false]) for (const canvas of [true, false]) for (const cap of [Infinity, 6]) {
      const trace = await held(admin, f, press(f, row, saved, canvas), cap);
      const name = JSON.stringify({ saved, canvas, cap: String(cap) });
      expect(trace.reply.status, name).toBe(200);
      const { preview }: { preview: { html: string; css: string } } = JSON.parse(trace.reply.bytes.toString());
      expect(preview.html.includes("About you"), name).toBe(true);
      expect(preview.css.includes(row === "width" ? "width:300px!important" : "color:#765432!important"), name).toBe(true);
      expect(trace.rounds.length, name).toBeLessThanOrEqual(11 + extra);
      expect(trace.reads, name).toBeLessThanOrEqual(32 + extra);
    }
  });

  run(`43 screens, shared page ${shared}, no look or nothing to convert`, async () => {
    const f = setup(shared, true);
    for (const look of [false, true]) for (const cap of [Infinity, 6]) for (const reverse of [false, true]) {
      const trace = await held(admin, f, drawing(true, A, look), cap, { reverse });
      expect(trace.reply.status).toBe(200);
      expect(trace.rounds.length).toBeLessThanOrEqual(8);
      expect(trace.reads).toBeLessThanOrEqual(look ? 17 : 16);
    }
    // When the funnel wins by a whole round, its engine reads can start before the section rules them out.
    const late = await held(admin, f, drawing(true), 6, { funnelFirst: true });
    same(late, await held(admin, f, drawing(true), 6));
    expect(late.rounds.length).toBeLessThanOrEqual(9);
    expect(late.reads).toBeLessThanOrEqual(shared === "direct" ? 30 : 29);
  });
}

run("a funnel without a saved template or theme is drawn by the prepared attempt too", async () => {
  for (const change of ["frame_template_id=NULL", "theme_json=json_remove(theme_json,'$.theme_id')"]) {
    const f = setup("slot", true), body = press(f);
    f.sql("UPDATE leadgen_funnels SET " + change);
    const trace = await held(admin, f, body, 6);
    expect(trace.reply.status).toBe(200);
    expect(trace.rounds.length, change).toBeLessThanOrEqual(11);
  }
});

run("a classic placement keeps the draft as sent even in the newer funnel", async () => {
  const f = setup(), body = press(f);
  const converted = await held(admin, f, body);
  const sent = await held(admin, f, body, 6, { missing: "section" });
  expect(sent.reply.bytes.toString().includes("width:480px!important")).toBe(true);
  expect(converted.reply.bytes.equals(sent.reply.bytes)).toBe(false);
  f.sql(`INSERT INTO leadgen_quotes(id,public_id,quote_name,activity,verticals_json,status)
    SELECT 62,replace(public_id,'61','62'),quote_name,activity,verticals_json,status FROM leadgen_quotes WHERE id=61`);
  f.sql(`INSERT INTO leadgen_funnels(id,public_id,quote_id,funnel_name,status,theme_json)
    SELECT 62,replace(public_id,'61','62'),62,'Classic','active',NULL FROM leadgen_funnels WHERE id=61`);
  f.sql("INSERT INTO leadgen_funnel_variants(id,public_id,funnel_id) VALUES(63,?,62)", A.replace(/61$/, "63"));
  f.sql("INSERT INTO leadgen_funnel_variant_sections(variant_id,section_id,position) VALUES(63,61,0)");
  same(await held(admin, f, body), sent);
});

run("the discarded start can reject without losing the drawing or rejecting unhandled", async () => {
  const f = setup(), body = press(f);
  const clean = await held(admin, f, body);
  const trace = await held(admin, f, body, 6, { fail: ["engine funnel"], once: true });
  expect(trace.failed).toEqual(["engine funnel"]);
  expect(times(trace, "section")).toBe(1);
  same(trace, clean);
});

run("a failed full lookup leaves the decision to the serial attempt", async () => {
  const f = setup(), body = press(f);
  const clean = await held(admin, f, body);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => { errors.mockRestore(); });
  for (const once of [true, false]) {
    const trace = await held(admin, f, body, 6, { fail: ["placements"], once });
    expect(times(trace, "section")).toBe(2);
    expect(times(trace, "placements")).toBe(2);
    if (once) same(trace, clean);
    else expect(trace.reply.status).toBe(500);
  }
});

run("a transient empty frame read gets a fresh drawing", async () => {
  const f = setup(), body = press(f);
  const clean = await held(admin, f, body);
  for (const missing of ["funnel", "version", "identity", "bundle", "shared pages", "shared rows",
    "own pages", "own rows", "count"]) {
    const trace = await held(admin, f, body, 6, { missing, once: true });
    same(trace, clean, missing);
  }
});

run("no empty prepared read can leak into a retry, including the optional reads", async () => {
  const f = setup("direct"), body = press(f);
  const clean = await held(admin, f, body);
  // A missing quote identity forces a retry even for reads where an empty result is normally valid.
  const retry = { missing: "identity", once: true };
  const trace = await held(admin, f, body, 6, retry);
  same(trace, clean);
  expect(times(trace, "section")).toBe(2);
  const end = trace.calls.lastIndexOf("section");
  for (let emptyAt = 0; emptyAt < end; emptyAt++) {
    // A missing funnel already forces a retry before the identity is read (covered above).
    if (trace.calls[emptyAt] === "funnel") continue;
    const actual = await held(admin, f, body, 6, { ...retry, emptyAt });
    same(actual, clean, `${emptyAt} ${trace.calls[emptyAt]}`);
  }
});
