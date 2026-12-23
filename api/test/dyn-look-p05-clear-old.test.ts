// P05 W20 part 2 · taking carried values out of the old store (REQUESTS.csv lines 1803 and 1982, PLAN-P05 §5.1 W20).
// PUT /api/admin/leadgen/dyn/r6-m02/part-looks?quote=<id> with { before, after }: the quote's whole part_looks as read,
// and as it must stand. It is the last request of a press, so it writes all of `after` or nothing, and the same call with
// the two swapped is its undo. The other form, { entry, look }, is r6-M02-routes.test.ts.
// The press in the real editor is in dyn-look-p05-theme-first.test.ts.
import { existsSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { call, createDb, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Looks = Record<string, Record<string, unknown>>;
const QUOTES = new URL("./fixtures/prod-config-fixture/leadgen_quotes.json", import.meta.url);
const URL_ = "/api/admin/leadgen/dyn/r6-m02/part-looks";
const TEXT = { "design_overrides.featureColor": "success" }, RATING = { "props.show": "stars", "props.colour": "accent" };
/** A stored value that the check of today's press refuses; earlier versions of the editor may have left one. */
const REFUSED = { "props.old_setting": "x" };

describe.skipIf(!hasSqlite || !existsSync(QUOTES))("W20: part_looks from { before, after }", () => {
  let db: SqliteDb;
  beforeEach(() => {
    ensureDynamicRegistered();
    db = createDb();
    db.prepare("PRAGMA foreign_keys = OFF").run();
    const columns = new Set((db.prepare("PRAGMA table_info(leadgen_quotes)").all() as { name: string }[]).map(c => c.name));
    for (const row of (JSON.parse(readFileSync(QUOTES, "utf8")) as Record<string, unknown>[]).filter(q => q.id === 16 || q.id === 17)) {
      const keys = Object.keys(row).filter(k => columns.has(k));
      db.prepare(`INSERT INTO leadgen_quotes (${keys.join()}) VALUES (${keys.map(() => "?").join()})`).run(...keys.map(k => row[k] as never));
    }
    store({ "part-text": TEXT }, 17); // another quote's looks: every "nothing written" below covers them too
  });

  const store = (looks: Looks, quote = 16) => db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (?, 'part_looks', ?, 'kept')").run(quote, JSON.stringify(looks));
  const stored = () => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 16 AND area = 'part_looks'").get() as { json: string } | undefined)?.json;
  const everything = () => JSON.stringify(db.prepare("SELECT * FROM leadgen_dyn_quote_settings ORDER BY quote_id, area").all());
  const put = (body: unknown, quote = "16") => call(db, "PUT", `${URL_}?quote=${quote}`, body);
  const shown = async () => ((await call(db, "GET", `${URL_}?quote=16`)).json.funnels as { looks: Looks }[])[0]!.looks;
  /** The call is answered with `status`, and no quote's settings change, not even their time. */
  async function refused(body: unknown, status: number, what: string) {
    const was = everything(), reply = await put(body);
    expect.soft(reply.status, what).toBe(status);
    expect.soft(everything(), `${what}: nothing written`).toBe(was);
    return reply;
  }

  it("the stored value is not `before`: 412, nothing written", async () => {
    store({ "part-text": TEXT, "part-rating": RATING });
    await refused({ before: { "part-text": TEXT }, after: {} }, 412, "an entry was added since");
    await refused({ before: { "part-text": TEXT, "part-rating": { ...RATING, "props.colour": "success" } }, after: { "part-text": TEXT } }, 412, "a value changed since");
    db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = 16").run();
    await refused({ before: { "part-text": TEXT }, after: {} }, 412, "nothing is stored any more");
    // The GET shows an unreadable store as empty. Taking that for `before` would write over it.
    store({ "part-gone": { "props.show": "stars" } });
    expect(await shown()).toEqual({});
    await refused({ before: {}, after: { "part-text": TEXT } }, 412, "a store the editor cannot read");
  });

  it("`after` only takes values away: exactly those are gone, every other entry stays as stored", async () => {
    const before = { "part-text": TEXT, "part-rating": RATING }, after = { "part-text": TEXT, "part-rating": { "props.show": "stars" } };
    store(before);
    const reply = await put({ before, after });
    expect(reply.status).toBe(200);
    expect(stored()).toBe(JSON.stringify(after));
    expect(await shown()).toEqual(after);
    expect((await put({ before: after, after: { "part-text": TEXT } })).status, "a whole entry").toBe(200);
    expect(stored()).toBe(JSON.stringify({ "part-text": TEXT }));
    expect(JSON.parse(everything()).find((r: { quote_id: number }) => r.quote_id === 17).json, "the other quote").toBe(JSON.stringify({ "part-text": TEXT }));
  });

  it.each([["one value", { "part-text": TEXT, "part-rating": { "props.show": "stars" } }], ["one entry", { "part-rating": RATING }], ["everything", {}]] as [string, Looks][])(
    "the undo after taking away %s: the same call with the two swapped stores the first JSON again", async (_what, after) => {
      const before = { "part-text": TEXT, "part-rating": RATING };
      store(before);
      expect((await put({ before, after })).status, "the press").toBe(200);
      expect(await shown(), "between the two").toEqual(after);
      expect((await put({ before: after, after: before })).status, "the undo").toBe(200);
      expect(stored()).toBe(JSON.stringify(before));
    });

  it("`after` adds or changes a value that today's press refuses: 400 with the reason, nothing written", async () => {
    const before = { "part-text": TEXT, "part-rating": RATING };
    store(before);
    const cases: [string, Looks][] = [
      ["a setting that is no look", { ...before, "part-text": { ...TEXT, ...REFUSED } }],
      ["a value the setting does not take", { ...before, "part-rating": { ...RATING, "props.show": "fireworks" } }],
      ["a kind without a funnel look", { ...before, "part-button": { "props.dyn.button_look.look": "filled" } }],
      ["one value away, one wrong value in", { "part-text": { "design_overrides.featureColor": "not a colour" } }],
    ];
    for (const [what, after] of cases) {
      const [entry, look] = Object.entries(after).find(([k, v]) => JSON.stringify(v) !== JSON.stringify((before as Looks)[k]))!;
      expect((await put({ entry, look })).status, `${what}: today's press`).toBe(400);
      const reply = await refused({ before, after }, 400, what);
      expect.soft((reply.json.issues as unknown[] | undefined)?.length ?? 0, `${what}: the reason`).toBeGreaterThan(0);
    }
  });

  it("a stored value that could not be put back: taking it away is refused, and it blocks no other value", async () => {
    const before = { "part-text": { ...TEXT, ...REFUSED }, "part-rating": RATING, "part-number": REFUSED };
    store(before);
    expect(await shown(), "the editor reads it").toEqual(before);
    await refused({ before, after: { ...before, "part-text": TEXT } }, 400, "the value itself");
    await refused({ before, after: { "part-rating": RATING, "part-number": REFUSED } }, 400, "its whole entry");
    const rest = { "part-text": { ...TEXT, ...REFUSED }, "part-number": REFUSED };
    expect((await put({ before, after: rest })).status, "another entry").toBe(200);
    expect(stored()).toBe(JSON.stringify(rest));
    const alone = { "part-text": REFUSED, "part-number": REFUSED };
    expect((await put({ before: rest, after: alone })).status, "another value of the same entry").toBe(200);
    expect(stored()).toBe(JSON.stringify(alone));
    expect((await put({ before: alone, after: rest })).status, "and its undo").toBe(200);
    expect(stored()).toBe(JSON.stringify(rest));
  });

  // Some values need each other: the circle's side belongs to one look of Choice. So an entry is checked as it will stand, not
  // only the values that move. Red on a537b21c: the first and the second case.
  describe("values of one entry that need each other", () => {
    const LOOK = "props.dyn.choice_look.look", SIDE = "props.dyn.choice_look.circle_side", CIRCLES = { [LOOK]: "list_circles" }, BOTH = { ...CIRCLES, [SIDE]: "right" };

    it("a value that needs a stored one may be added, and the undo takes it away", async () => {
      expect((await put({ entry: "part-choice", look: BOTH })).status, "today's press takes the two together").toBe(200);
      store({ "part-choice": CIRCLES });
      expect((await put({ before: { "part-choice": CIRCLES }, after: { "part-choice": BOTH } })).status, "the press").toBe(200);
      expect(stored()).toBe(JSON.stringify({ "part-choice": BOTH }));
      expect((await put({ before: { "part-choice": BOTH }, after: { "part-choice": CIRCLES } })).status, "the undo").toBe(200);
      expect(stored()).toBe(JSON.stringify({ "part-choice": CIRCLES }));
    });

    it("a value may not change under one that needs it: 400, nothing written", async () => {
      const after = { ...BOTH, [LOOK]: "pills" };
      expect((await put({ entry: "part-choice", look: after })).status, "today's press refuses the two together").toBe(400);
      store({ "part-choice": BOTH });
      await refused({ before: { "part-choice": BOTH }, after: { "part-choice": after } }, 400, "another look, the side stays");
    });

    it("taking away the value another one needs is free, and so is its undo", async () => {
      store({ "part-choice": BOTH });
      const after = { "part-choice": { [SIDE]: "right" } };
      expect((await put({ before: { "part-choice": BOTH }, after })).status, "the press").toBe(200);
      expect(stored()).toBe(JSON.stringify(after));
      expect((await put({ before: after, after: { "part-choice": BOTH } })).status, "the undo").toBe(200);
      expect(stored()).toBe(JSON.stringify({ "part-choice": BOTH }));
    });

    it("an old refused value that stays does not let a wrong new value in beside it", async () => {
      const before = { "part-rating": { ...RATING, ...REFUSED } };
      store(before);
      await refused({ before, after: { "part-rating": { ...before["part-rating"], "props.show": "fireworks" } } }, 400, "a wrong value beside it");
    });
  });

  // Read, compare and write are not one step: another save can land in between. It goes in just before the first statement that writes the store.
  const other = { "part-rating": { "props.show": "stars" } };
  it.each([
    ["changes the stored looks", { "part-text": TEXT, "part-rating": RATING }, { "part-text": TEXT }, other],
    ["stores the first looks", {}, { "part-text": TEXT }, other],
    ["removes the stored looks", { "part-text": TEXT, "part-rating": RATING }, { "part-text": TEXT }, null],
  ] as [string, Looks, Looks, Looks | null][])("another save %s between the read and the write: 412, and it stays", async (_what, before, after, theirs) => {
    if (Object.keys(before).length) store(before);
    const prepare = db.prepare.bind(db);
    let landed = "";
    db.prepare = sql => {
      if (!landed && /^\s*(INSERT|UPDATE|REPLACE|DELETE|WITH)\b/i.test(sql) && sql.includes("leadgen_dyn_quote_settings")) {
        landed = sql;
        if (theirs) prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (16, 'part_looks', ?, 'theirs')").run(JSON.stringify(theirs));
        else prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = 16 AND area = 'part_looks'").run();
      }
      return prepare(sql);
    };
    const reply = await put({ before, after });
    db.prepare = prepare;
    expect(landed, "the route got as far as its write").not.toBe("");
    expect.soft(reply.status).toBe(412);
    expect.soft(stored(), "the other save").toBe(theirs ? JSON.stringify(theirs) : undefined);
    expect((await put({ before: theirs ?? {}, after: { "part-text": TEXT } })).status, "the next press, from what is stored now").toBe(200);
  });

  it("half a call, or something that is no record of looks: 400, nothing written; an unknown funnel: 404", async () => {
    const before = { "part-text": TEXT };
    store(before);
    for (const body of [{ before }, { after: {} }, { before, after: null }, { before, after: [] }, { before, after: "" }, { before, after: { "part-text": null } }, { before, after: { "part-text": {} } }]) {
      await refused(body, 400, JSON.stringify(body));
    }
    expect((await put({ before: {}, after: {} }, "999")).status).toBe(404);
  });
});
