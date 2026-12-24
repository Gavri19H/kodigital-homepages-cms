// A new version of an offer's request and the links of the fields renamed in it are written together or not at all, and the same
// save sent twice is stored once. Red on the base: the links move in a second step; when that breaks off, the version in use has the
// new field names, the links still carry the old ones, and the partner gets those fields empty.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { buildPayload, type LeadgenPayloadSchema } from "../src/leadgen/payload";
import { readAnswerBindings } from "../src/leadgen/answer-bindings";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const API = "/api/admin/leadgen";
const field = (path: string) => ({ path, name: path.split(".").at(-1)!, type: "string", source: "answer" });
/** D1 refuses a LIKE or GLOB pattern over 50 bytes; the test's own database doesn't. No name is looked for with one here. */
const likeD1 = (bindings: ReturnType<typeof env>, seen: string[]) => {
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = ((sql: string) => {
    seen.push(sql);
    const statement = prepare(sql), bind = statement.bind.bind(statement);
    statement.bind = (...values: unknown[]) => {
      if (/\b(LIKE|GLOB)\b/i.test(sql) && values.some(value => typeof value === "string" && /[%*]/.test(value) && new TextEncoder().encode(value).length > 50)) throw new Error("D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR");
      return bind(...values);
    };
    return statement;
  }) as never;
  return bindings;
};
const list = (...paths: string[]) => ({ version: 1, root: { type: "object", children: paths.map(field) } });
const OLD = list("lead.zip", "lead.city", "state"), NEW = list("person.zip", "person.city", "region");
const RENAMES = [{ from: "lead", to: "person" }, { from: "state", to: "region" }];

describe.skipIf(!hasSqlite)("saving an offer's request", () => {
  let db: SqliteDb, offer: string;
  const post = async (body: Obj, path = "payload-schemas", bindings = env(db)) => {
    const res = await admin.request(`${API}/offers/${offer}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, bindings,
      { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
    const text = await res.text();
    return { status: res.status, body: (text.startsWith("{") ? JSON.parse(text) : { text }) as Obj };
  };
  const rows = (sql: string) => db.prepare(sql).all() as Obj[];
  /** Everything a save here may write. */
  const all = () => ({ versions: rows("SELECT * FROM leadgen_offer_payload_schemas ORDER BY id"), links: rows("SELECT * FROM leadgen_section_answer_maps ORDER BY id"), offers: rows("SELECT * FROM leadgen_offers ORDER BY id") });
  /** A row without a field is a link that was taken away. */
  const paths = () => all().links.map(link => link.offer_payload_field_path).filter(path => path !== "");
  const used = () => (rows("SELECT s.version, s.schema_json FROM leadgen_offers o JOIN leadgen_offer_payload_schemas s ON s.id = o.active_payload_schema_id")[0] ?? { version: 0 }) as Obj;
  /** A question of its own for each field: its link carries the first name of the field as the question's name. */
  const linkTo = (...fields: string[]) => {
    const { id, public_id } = rows("SELECT id, public_id FROM leadgen_offer_payload_schemas ORDER BY id DESC")[0]!, offerId = rows("SELECT id FROM leadgen_offers")[0]!.id;
    db.prepare("DELETE FROM leadgen_section_answer_maps").run();
    fields.forEach((path, i) => db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id, section_id, question_id, question_key, internal_field, answer_type, offer_id, payload_schema_id, payload_schema_public_id,
      offer_payload_field_path, provider_expected_type, mapping_status, validation_status) VALUES (?, 1, ?, ?, ?, 'string', ?, ?, ?, ?, 'string', 'complete', 'ok')`).run(`lgm_x${i}`, path, path, path, offerId, id, public_id, path));
  };
  /** { question: the field it fills now } */
  const linked = () => Object.fromEntries(all().links.filter(link => link.offer_payload_field_path !== "").map(link => [link.question_key, link.offer_payload_field_path]));
  /** The renames as the page sends them: each field's first and last name (ui-payload-builder.ts, logRename). */
  const renames = (...pairs: [string, string][]) => pairs.map(([from, to]) => ({ from, to }));
  /** What the partner gets for one visitor, from the version in use and its links. */
  const sent = async () => {
    const id = Number(rows("SELECT id FROM leadgen_offers")[0]!.id);
    return buildPayload(JSON.parse(used().schema_json) as LeadgenPayloadSchema, {
      answers: { zip: "10001", city: "Saint-Paul", state: "NY" }, answer_bindings: (await readAnswerBindings(env(db).DB, [id], [1])).get(id),
    } as never);
  };

  beforeEach(async () => {
    db = createDb();
    const made = await admin.request(`${API}/offers`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ offer_name: "Made-up offer", activity: "quote_funnel",
      vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpl", cap_enabled: false, calls_provider_api: true, bid_source: "static", placements: ["main"] }) }, env(db));
    expect(made.status, await made.clone().text()).toBe(201);
    offer = (await made.json() as Obj).public_id;
    expect((await post({ schema_json: OLD })).status).toBe(201);
    db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (1, ?, 'Entry', 'quote_funnel', 'life', 'Entry', '{}')").run("lgs_" + "1".padStart(26, "0"));
    const { id, public_id } = rows("SELECT id, public_id FROM leadgen_offer_payload_schemas")[0]!, offerId = rows("SELECT id FROM leadgen_offers")[0]!.id;
    // Each link with a value list, a change or a default of its own: they go with it.
    [["zip", "lead.zip"], ["city", "lead.city"], ["state", "state"]].forEach(([name, path], i) => db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id, section_id, question_id, question_key, internal_field,
      answer_type, offer_id, payload_schema_id, payload_schema_public_id, offer_payload_field_path, provider_expected_type, output_value_map_json, transform_json, default_value, mapping_status, validation_status)
      VALUES (?, 1, ?, ?, ?, 'string', ?, ?, ?, ?, 'string', ?, ?, ?, 'complete', 'ok')`)
      .run(`lgm_${i}`, name, name, name, offerId, id, public_id, path, name === "state" ? '{"NY":"New York"}' : null, name === "city" ? '[{"kind":"removeSpecial"}]' : null, name === "zip" ? "00000" : null));
  });
  afterEach(() => { db.close(); });

  it("a renamed group takes every field in it along, each link with its value list, change and default", async () => {
    const before = all().links, partner = await sent() as Obj;
    expect(partner).toEqual({ lead: { zip: "10001", city: "SaintPaul" }, state: "New York" });
    const saved = await post({ schema_json: NEW, renamed_paths: RENAMES, expected_version: 1 });
    expect([saved.status, saved.body.version, saved.body.remapped_answer_maps]).toEqual([201, 2, 3]);
    expect(all().links).toEqual(before.map((link, i) => ({ ...link, offer_payload_field_path: ["person.zip", "person.city", "region"][i] })));
    expect(await sent()).toEqual({ person: partner.lead, region: partner.state });
  });

  it.each([
    ["the links", "BEFORE UPDATE ON leadgen_section_answer_maps"], ["the last link", "BEFORE UPDATE ON leadgen_section_answer_maps WHEN OLD.offer_payload_field_path = 'state'"],
    ["the offer's version in use", "BEFORE UPDATE OF active_payload_schema_id ON leadgen_offers"], ["the version itself", "BEFORE INSERT ON leadgen_offer_payload_schemas"],
  ].flatMap(([name, when]) => [[name, "an older page", when, {}], [name, "a page that says its version", when, { expected_version: 1 }]] as const))(
    "broken off at %s, sent by %s: version and links are both old, the partner still gets every field, the same save works afterwards", async (_name, _page, when, more) => {
      const before = all(), partner = await sent(), body = { schema_json: NEW, renamed_paths: RENAMES, ...more };
      db.prepare(`CREATE TRIGGER cut ${when} BEGIN SELECT RAISE(ABORT, 'connection lost'); END`).run();
      const cut = await post(body);
      expect(cut.status).toBeGreaterThanOrEqual(500);
      expect(all()).toEqual(before);
      expect(await sent()).toEqual(partner);
      db.prepare("DROP TRIGGER cut").run();
      expect((await post(body)).status).toBe(201);
      expect([used().version, paths()]).toEqual([2, ["person.zip", "person.city", "region"]]);
    });

  it("the same save sent twice is stored once: the second answer is 412 with the version in use and what it holds", async () => {
    const body = { schema_json: NEW, renamed_paths: RENAMES, expected_version: 1 };
    expect((await post(body)).status).toBe(201);
    const before = all(), again = await post(body);
    expect([again.status, again.body.error, again.body.current.version, again.body.current.schema_json.root]).toEqual([412, "Version 2 is in use now. Nothing was saved.", 2, NEW.root]);
    expect(all()).toEqual(before);
  });

  it("two at the same moment: one is stored, the other writes nothing, its renames included", async () => {
    // Both have read the offer before either writes: the first one's batch is held back until the second has been through.
    const bindings = env(db), batch = bindings.DB.batch.bind(bindings.DB);
    let nested: Awaited<ReturnType<typeof post>> | undefined;
    bindings.DB.batch = (async (statements: D1PreparedStatement[]) => {
      if (!nested) nested = await post({ schema_json: list("lead.zip", "lead.city", "state", "colleague"), expected_version: 1 });
      return batch(statements);
    }) as never;
    const late = await post({ schema_json: NEW, renamed_paths: RENAMES, expected_version: 1 }, undefined, bindings);
    expect([nested!.status, used().version, paths()]).toEqual([201, 2, ["lead.zip", "lead.city", "state"]]);
    expect([late.status, late.body.current?.version]).toEqual([412, 2]);
    expect(all().versions).toHaveLength(2);
  });

  it("a colleague's version in between: refused, nothing is written over it", async () => {
    expect((await post({ schema_json: list("lead.zip"), expected_version: 1 })).status).toBe(201);
    const before = all(), mine = await post({ schema_json: NEW, renamed_paths: RENAMES, expected_version: 1 });
    expect([mine.status, mine.body.current.schema_json.root]).toEqual([412, list("lead.zip").root]);
    expect(all()).toEqual(before);
  });

  // As the page sends it: a renamed field stays at its place in the list.
  it.each([
    ["two fields that change places", ["a", "b"], ["b", "a"], [["a", "b"], ["b", "a"]], { a: "b", b: "a" }],
    ["three names in a circle", ["a", "b", "c"], ["b", "c", "a"], [["a", "b"], ["b", "c"], ["c", "a"]], { a: "b", b: "c", c: "a" }],
    ["three in a circle, sent in another order", ["a", "b", "c"], ["b", "c", "a"], [["a", "b"], ["c", "a"], ["b", "c"]], { a: "b", b: "c", c: "a" }],
    ["two groups that change places", ["g.x", "g.y", "h.x"], ["h.x", "h.y", "g.x"], [["g", "h"], ["h", "g"]], { "g.x": "h.x", "g.y": "h.y", "h.x": "g.x" }],
    ["a group and a field that change places", ["g.x", "f"], ["f.x", "g"], [["g", "f"], ["f", "g"]], { "g.x": "f.x", f: "g" }],
    ["a renamed group, then a field in it", ["lead.zip", "lead.city"], ["person.code", "person.city"], [["lead", "person"], ["person.zip", "person.code"]], { "lead.zip": "person.code", "lead.city": "person.city" }],
    ["a field in a group, then the group", ["lead.zip", "lead.city"], ["person.code", "person.city"], [["lead.zip", "lead.code"], ["lead", "person"]], { "lead.zip": "person.code", "lead.city": "person.city" }],
    ["a name that only begins the same", ["state", "state_code"], ["region", "state_code"], [["state", "region"]], { state: "region", state_code: "state_code" }],
    ["signs that mean something in a search", ["a_b", "axb", "a%b.c"], ["z", "axb", "y.c"], [["a_b", "z"], ["a%b", "y"]], { a_b: "z", axb: "axb", "a%b.c": "y.c" }],
  ] as [string, string[], string[], [string, string][], Obj][])("%s: every question fills the field it filled before", async (_name, before, after, pairs, now) => {
    db.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json = ?").run(JSON.stringify(list(...before)));
    linkTo(...before);
    const saved = await post({ schema_json: list(...after), renamed_paths: renames(...pairs) });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect([linked(), saved.body.removed_answer_maps ?? []]).toEqual([now, []]);
  });

  it.each([["a", "z"], ["group", "other"]])("a name over 50 bytes (%s): renamed like any other, and no name is searched for", async (first, last) => {
    const from = `${first}_${"long_name_".repeat(6)}`, to = `${last}_${"long_name_".repeat(6)}`, more = first === "group" ? ".zip" : "";
    expect((await post({ schema_json: list(from + more) })).status).toBe(201);
    linkTo(from + more);
    const seen: string[] = [], saved = await post({ schema_json: list(to + more), renamed_paths: renames([from, to]) }, undefined, likeD1(env(db), seen));
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(linked()).toEqual({ [from + more]: to + more });
    expect(seen.filter(sql => /answer_maps/.test(sql) && /\b(LIKE|GLOB)\b/i.test(sql))).toEqual([]);
  });

  // An older page (a tab opened before the release) can only send a list of renames.
  it.each([
    ["delete a, rename b to a", ["a", "b"], ["a"], [["b", "a"]], ["a", "b"], "a"],
    ["rename a to x, delete x, rename b to x", ["a", "b"], ["x"], [["a", "x"], ["b", "x"]], ["a", "b"], "x"],
    ["a deleted group, another takes its name", ["person.zip", "lead.zip"], ["person.zip"], [["lead", "person"]], ["person.zip", "lead.zip"], "person.zip"],
  ] as [string, string[], string[], [string, string][], string[], string][])("an older page, %s: two questions would fill one field, so nothing is saved and the sentence says what to do", async (_name, before, after, pairs, both, name) => {
    expect((await post({ schema_json: list(...before) })).status).toBe(201);
    linkTo(...before);
    const kept = all(), refused = await post({ schema_json: list(...after), renamed_paths: renames(...pairs) });
    expect([refused.status, refused.body.error]).toEqual([409, `Nothing was saved: the questions of “${both[0]}” and “${both[1]}” would both fill “${name}”. Copy your changes and reload this page. ` +
      "Then delete the field, save, and only then rename the other one."]);
    expect(all()).toEqual(kept);
  });

  it.each([
    ["a took c's name, b took a's", ["a", "b"], ["c", "a"], [["a", "c"], ["b", "a"]], { a: "c", b: "a" }],
    ["a and b changed places", ["a", "b"], ["b", "a"], [["a", "b"], ["b", "a"]], { a: "b", b: "a" }],
  ] as [string, string[], string[], [string, string][], Obj][])("an older page sends the same save twice, %s: the links move once and none is lost", async (_name, before, after, pairs, now) => {
    expect((await post({ schema_json: list(...before) })).status).toBe(201);
    linkTo(...before);
    const body = { schema_json: list(...after), renamed_paths: renames(...pairs) };
    for (const _press of [1, 2, 3]) {
      expect((await post(body)).status).toBe(201);
      expect(linked()).toEqual(now);
    }
  });

  it("two saves without a version at the same moment: one is stored whole, the other says it was not, with nothing of it left", async () => {
    const bindings = env(db), batch = bindings.DB.batch.bind(bindings.DB);
    let first: Awaited<ReturnType<typeof post>> | undefined;
    bindings.DB.batch = (async (statements: D1PreparedStatement[]) => {
      if (!first) first = await post({ schema_json: list("lead.zip", "lead.city", "state", "colleague") });
      return batch(statements);
    }) as never;
    const second = await post({ schema_json: NEW, renamed_paths: RENAMES }, undefined, bindings);
    expect([first!.status, second.status >= 500]).toEqual([201, true]);
    expect([used().version, all().versions.length, paths()]).toEqual([2, 2, ["lead.zip", "lead.city", "state"]]);
  });

  it("a question linked while the save runs is moved too", async () => {
    const bindings = env(db), batch = bindings.DB.batch.bind(bindings.DB);
    let once = false;
    bindings.DB.batch = (async (statements: D1PreparedStatement[]) => {
      if (!once) {
        once = true;
        db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id, section_id, question_id, question_key, internal_field, answer_type, offer_id, payload_schema_id, payload_schema_public_id, offer_payload_field_path, provider_expected_type)
          SELECT 'lgm_late', section_id, 'late', 'late', 'late', answer_type, offer_id, payload_schema_id, payload_schema_public_id, 'lead.zip', 'string' FROM leadgen_section_answer_maps LIMIT 1`).run();
      }
      return batch(statements);
    }) as never;
    expect((await post({ schema_json: NEW, renamed_paths: RENAMES }, undefined, bindings)).status).toBe(201);
    expect([linked().late, used().version, all().versions.length]).toEqual(["person.zip", 2, 2]);
  });

  it("an older page says no version and is answered as before", async () => {
    const first = await post({ schema_json: NEW, renamed_paths: RENAMES });
    expect([first.status, first.body.version, first.body.warnings, first.body.remapped_answer_maps]).toEqual([201, 2, [], 3]);
    const second = await post({ schema_json: NEW, renamed_paths: [] });
    expect([second.status, second.body.version, second.body.remapped_answer_maps]).toEqual([201, 3, 0]);
    expect(Object.keys(second.body).sort()).toEqual([...Object.keys(rows("SELECT * FROM leadgen_offer_payload_schemas")[0]!), "warnings", "remapped_answer_maps", "removed_answer_maps"].sort());
    expect([used().version, paths()]).toEqual([3, ["person.zip", "person.city", "region"]]);
  });

  it("the first version of an offer is expected as 0; anything that is no version is refused", async () => {
    db.prepare("UPDATE leadgen_offers SET active_payload_schema_id = NULL").run();
    expect((await post({ schema_json: NEW, expected_version: 0 })).status).toBe(201);
    const before = all();
    for (const expected_version of [-1, 1.5, "2", null]) {
      const refused = await post({ schema_json: OLD, expected_version });
      expect([refused.status, Object.keys(refused.body.fields ?? {})]).toEqual([400, ["expected_version"]]);
    }
    expect(all()).toEqual(before);
  });

  it("building from an example goes the same way", async () => {
    const example = { zip: "10001" };
    expect((await post({ example, expected_version: 1 }, "payload-schemas/from-example")).status).toBe(201);
    const before = all(), again = await post({ example, expected_version: 1 }, "payload-schemas/from-example");
    expect([again.status, again.body.current.version]).toEqual([412, 2]);
    expect(all()).toEqual(before);
    expect((await post({ example }, "payload-schemas/from-example")).status).toBe(201);
  });

  // The page's own functions, cut out of the page it serves, against the real server. What a person does to the list is done to its items.
  describe("the page", () => {
    type Reply = { ok: boolean; status: number; body: any };
    let html = "";
    const part = (from: string, to: string) => { const i = html.indexOf(from), j = html.indexOf(to, i + 1); expect(i > 0 && j > i, from).toBe(true); return html.slice(i, j); };
    const open = async () => {
      const res = await admin.request(`/admin/leadgen/offers/${offer}/edit`, {}, env(db));
      expect(res.status).toBe(200);
      html = await res.text();
      const said: string[] = [], timers: (() => void)[] = [], outcomes: string[] = [];
      let carry = async (body: Obj): Promise<Reply> => { const r = await post(body); return { ok: r.status < 300, status: r.status, body: r.body }; };
      const links = rows("SELECT m.public_id, m.offer_payload_field_path AS path, m.question_key, s.section_name FROM leadgen_section_answer_maps m JOIN leadgen_sections s ON s.id = m.section_id WHERE m.offer_payload_field_path <> '' ORDER BY m.id");
      const asked: string[] = [], answers: boolean[] = []; // what the person is asked, and what they say (yes, unless told otherwise)
      const box: Obj = { answerMappings: links.map(link => ({ ...link })), uidSeq: 0, items: [], advReasons: {}, expandedOff: {}, activeVersion: 0, serverErrors: [], serverWarnings: [], savedSchemaJson: null, metaEl: { textContent: "" }, saveBtn: null,
        sampleFieldsCache: null, apiBase: "/x", deepClone: (value: unknown) => JSON.parse(JSON.stringify(value)), isRecordVal: () => true, computeAdvReasons: () => [], lastSegment: (path: string) => path.split(".").at(-1),
        itemByPath: (path: string) => box.items.find((item: Obj) => item.node.path === path), refreshValidation: () => ({ blocking: [], warnings: [] }), refreshPreview() {},
        renderServerOutcome: (body: Obj) => { box.serverErrors = body.schema_errors ?? []; for (const link of body.removed_answer_maps ?? []) said.push(`${link.question_key} no longer fills ${link.field}`); },
        window: { confirm: (text: string) => { asked.push(text); return answers.shift() ?? true; }, showToast: (text: string) => { said.push(text); }, setTimeout: (run: () => void) => timers.push(run) - 1, clearTimeout: (n: number) => { timers[n] = () => {}; } },
        getJson: (_method: string, _url: string, body: Obj) => carry(JSON.parse(JSON.stringify(body))) };
      runInNewContext([part("  function mappingsForPath(path) {", "  function answerFieldByName("), part("  function loadItemsFromChildren(", "  // --- client validation"), part("  function renamePrefix(", "  function renameSelected("),
        part("  var SAVE_TIMEOUT_MS = 20000;", "  if (saveBtn && builderActive) {")].join("\n"), box);
      const now = used();
      box.loadItemsFromChildren(now.version ? JSON.parse(now.schema_json).root.children : [], now.version, true);
      const press = (more?: Obj) => new Promise<string>(done => {
        const tell = (outcome: string) => { outcomes.push(outcome); done(outcome); };
        if (more) box.sendVersion(more, tell); else box.sendVersion({}, (outcome: string, body: Obj) => { if (outcome === "saved") box.renderServerOutcome(body); box.last = body; tell(outcome); });
      });
      return { box, said, press, timers, rename: (from: string, to: string) => { box.renamePrefix(from, to); }, remove: (path: string) => { box.items = box.items.filter((item: Obj) => item.node.path !== path && !item.node.path.startsWith(path + ".")); },
        add: (path: string) => { box.items.push({ uid: ++box.uidSeq, node: field(path), was: null }); },
        /** "Apply to the list" with the text of the list as it is now, or another one. */
        raw: (...paths: string[]) => { box.loadItemsFromChildren(paths.length ? list(...paths).root.children : box.items.map((item: Obj) => item.node), box.activeVersion, false); }, asked, answers, carry: (next: (body: Obj, normal: typeof carry) => Promise<Reply>) => { const normal = carry; carry = body => next(body, normal); },
        toRemove: () => box.linksToRemove().map((link: Obj) => link.question_key) as string[] };
    };
    const start = async (...paths: string[]) => {
      expect((await post({ schema_json: list(...paths) })).status).toBe(201);
      linkTo(...paths);
      return open();
    };
    type Page = Awaited<ReturnType<typeof open>>;

    it.each([
      ["two fields change places", ["a", "b"], p => { p.rename("a", "t"); p.rename("b", "a"); p.rename("t", "b"); }, { a: "b", b: "a" }, []],
      ["three in a circle", ["a", "b", "c"], p => { p.rename("a", "t"); p.rename("c", "a"); p.rename("b", "c"); p.rename("t", "b"); }, { a: "b", b: "c", c: "a" }, []],
      ["two groups change places", ["g.x", "h.x"], p => { p.rename("g", "t"); p.rename("h", "g"); p.rename("t", "h"); }, { "g.x": "h.x", "h.x": "g.x" }, []],
      ["a group, then a field in it", ["lead.zip", "lead.city"], p => { p.rename("lead", "person"); p.rename("person.zip", "person.code"); }, { "lead.zip": "person.code", "lead.city": "person.city" }, []],
      ["delete a, rename b to a", ["a", "b"], p => { p.remove("a"); p.rename("b", "a"); }, { b: "a" }, ["a"]],
      ["rename a to x, delete x, rename b to x", ["a", "b"], p => { p.rename("a", "x"); p.remove("x"); p.rename("b", "x"); }, { b: "x" }, ["a"]],
      ["delete a group, another takes its name", ["person.zip", "person.age", "lead.zip"], p => { p.remove("person"); p.rename("lead", "person"); }, { "lead.zip": "person.zip" }, ["person.zip", "person.age"]],
      ["delete a, rename b to a, delete it, add a new a", ["a", "b", "c"], p => { p.remove("a"); p.rename("b", "a"); p.remove("a"); p.add("a"); }, { c: "c" }, ["a", "b"]],
      ["delete a, add a new a", ["a", "b"], p => { p.remove("a"); p.add("a"); }, { b: "b" }, ["a"]],
      ["nothing renamed", ["a", "b"], p => { p.add("c"); }, { a: "a", b: "b" }, []],
    ] as [string, string[], (p: Page) => void, Obj, string[]][])("%s: each question goes with its field, a deleted field's link is named before and after", async (_name, before, edit, now, gone) => {
      const page = await start(...before);
      edit(page);
      expect(page.toRemove()).toEqual(gone);
      expect(await page.press()).toBe("saved");
      expect(linked()).toEqual(now);
      // Asked once, by name, before anything was sent.
      expect(page.asked.map(text => [...text.matchAll(/“([^”]+)” \(Entry\)/g)].map(match => match[1]))).toEqual(gone.length ? [gone] : []);
      expect(page.said.filter(text => /no longer fills/.test(text))).toEqual(gone.map(name => `${name} no longer fills ${name}`));
      // The page goes on from there: another round of the same kind is right too.
      expect(page.toRemove()).toEqual([]);
      const [first] = Object.keys(now);
      page.rename(now[first!], "later");
      expect([await page.press(), linked()[first!]]).toEqual(["saved", "later"]);
    });

    const swap = (page: Page) => { page.rename("a", "t"); page.rename("b", "a"); page.rename("t", "b"); };

    it("the answer gets lost, Save again: known as saved, nothing moves twice", async () => {
      const page = await start("a", "b");
      swap(page);
      page.carry(async (body, normal) => { await normal(body); throw new Error("cut"); });
      expect(await page.press()).toBe("unknown");
      page.carry(async body => { const r = await post(body); return { ok: r.status < 300, status: r.status, body: r.body }; });
      const before = all();
      expect(await page.press()).toBe("saved");
      expect(all()).toEqual(before);
      expect([linked(), page.box.activeVersion]).toEqual([{ a: "b", b: "a" }, used().version]);
    });

    it.each([["before the second press", true], ["after the second press", false]])("the first save lands late, %s: stored once", async (_name, early) => {
      const page = await start("a", "b"), at = used().version;
      swap(page);
      let first: Obj = {};
      page.carry(async body => { first = body; throw new Error("cut"); });
      expect(await page.press()).toBe("unknown");
      page.carry(async body => { const r = await post(body); return { ok: r.status < 300, status: r.status, body: r.body }; });
      if (early) expect((await post(first)).status).toBe(201);
      expect(await page.press()).toBe("saved");
      if (!early) expect((await post(first)).status).toBe(412);
      expect([linked(), used().version]).toEqual([{ a: "b", b: "a" }, at + 1]);
    });

    it("the first save landed, more was changed since: that goes on top, with the right links", async () => {
      const page = await start("a", "b"), at = used().version;
      swap(page);
      page.carry(async (body, normal) => { await normal(body); return { ok: false, status: 500, body: null }; });
      expect(await page.press()).toBe("unknown");
      page.carry(async body => { const r = await post(body); return { ok: r.status < 300, status: r.status, body: r.body }; });
      page.rename("b", "c");
      expect(await page.press()).toBe("saved");
      expect([linked(), used().version]).toEqual([{ a: "c", b: "a" }, at + 2]);
    });

    it("pressed twice quickly: one after the other, each from what the first one left", async () => {
      const page = await start("a", "b"), at = used().version;
      swap(page);
      expect(await Promise.all([page.press(), page.press()])).toEqual(["saved", "saved"]);
      expect([linked(), page.box.activeVersion]).toEqual([{ a: "b", b: "a" }, at + 2]);
    });

    it("two tabs, the older one renames: nothing is written, and the sentence says what to do", async () => {
      const older = await start("a", "b"), newer = await open();
      newer.add("c");
      expect(await newer.press()).toBe("saved");
      const before = all();
      older.rename("a", "z");
      expect(await older.press()).toBe("newer");
      expect(all()).toEqual(before);
      expect(older.box.newerSays(older.box.last)).toBe(`Version ${used().version} is in use now, and it is not the one you sent. Nothing was saved. Somebody else may have saved it. ` +
        "Copy your changes with Copy as code, then reload this page. Enter only your own changes again: putting the whole list back would undo the other person’s.");
      // Pressed again it is still refused: nothing of it slips in later.
      expect([await older.press(), JSON.stringify(all()) === JSON.stringify(before)]).toEqual(["newer", true]);
    });

    it("Reading the reply saves the list as well: a renamed field keeps its question there too", async () => {
      const page = await start("a", "b"), reading = { carrier_parse_json: { fields: { price: "bid.price" } } };
      page.rename("a", "z");
      expect(await page.press(reading)).toBe("saved");
      expect([linked(), JSON.parse(rows("SELECT carrier_parse_json AS j FROM leadgen_offer_payload_schemas ORDER BY id DESC")[0]!.j)]).toEqual([{ a: "z", b: "b" }, reading.carrier_parse_json]);
    });

    it("the list is applied as raw data after a save that got no answer: no link is lost, and the one that goes is asked about", async () => {
      const page = await start("a", "b", "c");
      page.carry(async (body, normal) => { await normal(body); throw new Error("cut"); });
      expect(await page.press()).toBe("unknown");
      page.raw();
      page.carry(async body => { const r = await post(body); return { ok: r.status < 300, status: r.status, body: r.body }; });
      expect(await page.press()).toBe("saved");
      expect([linked(), page.asked]).toEqual([{ a: "a", b: "b", c: "c" }, []]);
    });

    it("a deleted field that is pasted back is the same field: nothing goes, nothing is asked", async () => {
      const page = await start("a", "b");
      page.remove("a");
      expect(page.toRemove()).toEqual(["a"]);
      page.raw("a", "b");
      expect(page.toRemove()).toEqual([]);
      expect([await page.press(), linked(), page.asked]).toEqual(["saved", { a: "a", b: "b" }, []]);
    });

    // Every order of three things a person or the network can do around a save, then Save until it is through.
    it("whatever the order of saving, losing the answer, applying raw data, deleting, pasting back and renaming: the links are what the page said", async () => {
      const steps: Record<string, (p: Page) => Promise<unknown>> = {
        "save lost after it landed": async p => { p.carry(async (body, normal) => { await normal(body); throw new Error("cut"); }); await p.press(); p.carry(send); },
        "save lost before it landed": async p => { p.carry(async () => { throw new Error("cut"); }); await p.press(); p.carry(send); },
        "raw data while a save runs": async p => { p.carry(async body => { p.raw(); return send(body); }); await p.press(); p.carry(send); },
        "raw data while a save runs whose answer is lost": async p => { p.carry(async body => { p.raw(); await send(body); throw new Error("cut"); }); await p.press(); p.carry(send); },
        "raw data": async p => { p.raw(); },
        "delete a": async p => { p.remove("a"); },
        "paste a back": async p => { if (!p.box.itemByPath("a")) p.raw("a", ...p.box.items.map((item: Obj) => item.node.path)); },
        "rename b": async p => { if (p.box.itemByPath("b")) p.rename("b", "z"); },
        "save": async p => { await p.press(); },
      };
      const send = async (body: Obj): Promise<Reply> => { const r = await post(body); return { ok: r.status < 300, status: r.status, body: r.body }; };
      const names = Object.keys(steps), wrong: string[] = [];
      let orders = 0;
      for (const one of names) for (const two of names) for (const three of names) {
        if (one === two || two === three || one === three) continue;
        orders++;
        const page = await start("a", "b", "c"), order = [one, two, three];
        for (const step of order) await steps[step]!(page);
        const outcome = await page.press(), kept = linked(), shown = Object.fromEntries(page.box.answerMappings.map((link: Obj) => [link.question_key, link.path]));
        const asked = [...page.asked.join().matchAll(/“([^”]+)” \(Entry\)/g)].map(match => match[1]), lost = ["a", "b", "c"].filter(name => !(name in kept));
        const fields = page.box.items.map((item: Obj) => item.node.path);
        if (outcome !== "saved") wrong.push(`${order.join(" > ")}: ${outcome}`);
        else if (JSON.stringify(Object.entries(kept).sort()) !== JSON.stringify(Object.entries(shown).sort())) wrong.push(`${order.join(" > ")}: stored ${JSON.stringify(kept)}, shown ${JSON.stringify(shown)}`);
        else if (lost.some(name => !asked.includes(name))) wrong.push(`${order.join(" > ")}: ${lost} lost, asked about ${asked}`);
        else if (kept.c !== "c" || kept.b !== (fields.includes("z") ? "z" : "b")) wrong.push(`${order.join(" > ")}: ${JSON.stringify(kept)}`);
        else if (!order.includes("delete a") && kept.a !== "a") wrong.push(`${order.join(" > ")}: a lost, nobody deleted it`);
      }
      expect(orders).toBe(504);
      expect(wrong).toEqual([]);
    }, 300_000);

    it("the person says no: nothing is sent, the reading of the reply asks as well", async () => {
      const page = await start("a", "b"), before = all();
      let sent = 0;
      page.carry(async (body, normal) => { sent++; return normal(body); });
      page.remove("a");
      page.answers.push(false, false);
      expect([await page.press(), await page.press({ carrier_parse_json: { fields: { price: "p" } } }), sent]).toEqual(["kept", "kept", 0]);
      expect(all()).toEqual(before);
      expect([await page.press(), linked()]).toEqual(["saved", { b: "b" }]);
    });

    it("all links would go: a sentence of its own, asked again each time", async () => {
      const page = await start("a", "b");
      page.remove("a"); page.remove("b"); page.add("n");
      page.carry(async () => { throw new Error("cut"); });
      expect([await page.press(), await page.press()]).toEqual(["unknown", "unknown"]);
      expect(page.asked).toHaveLength(2);
      for (const text of page.asked) expect(text).toMatch(/^After this save NO question fills any field of this offer any more\. These links go:\n\n“a” \(Entry\) → “a”\n“b” \(Entry\) → “b”/);
    });

    it("a question is linked to the deleted field while the page is open: the save is refused, the new list is shown and asked about", async () => {
      const page = await start("a", "b");
      page.remove("a");
      db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id, section_id, question_id, question_key, internal_field, answer_type, offer_id, payload_schema_id, payload_schema_public_id, offer_payload_field_path, provider_expected_type)
        SELECT 'lgm_late', section_id, 'late', 'late', 'late', answer_type, offer_id, payload_schema_id, payload_schema_public_id, 'a', 'string' FROM leadgen_section_answer_maps LIMIT 1`).run();
      expect(await page.press()).toBe("saved");
      expect(page.asked).toHaveLength(2);
      expect(page.asked[1]).toContain("“late” (Entry) → “a”");
      expect(linked()).toEqual({ b: "b" });
    });

    it("a save without an answer leaves the list unsaved", async () => {
      const page = await start("a", "b");
      page.rename("a", "z");
      page.carry(async () => { throw new Error("cut"); });
      await page.press();
      expect(JSON.stringify(page.box.buildSchemaJson())).not.toBe(page.box.savedSchemaJson);
    });

    it("a pasted list that names an old version: the page keeps to the version in use, known fields keep their questions", async () => {
      const page = await start("a", "b"), at = used().version;
      page.raw("a", "n");
      expect(page.toRemove()).toEqual(["b"]);
      expect(await page.press()).toBe("saved");
      expect([linked(), used().version]).toEqual([{ a: "a" }, at + 1]);
      expect(html).toContain("loadItemsFromChildren(parsed.root.children, activeVersion, false)");
    });
  });

  it("the server takes away only the links it was given, neither more nor fewer, and answers with what there is", async () => {
    const body = { schema_json: list("person.zip", "region"), previous_paths: [["person.zip", "lead.zip"], ["region", "state"]], expected_version: 1 }, before = all();
    for (const remove_links of [undefined, [], ["lgm_0"], ["lgm_1", "lgm_2"], "lgm_1"]) {
      const refused = await post({ ...body, remove_links });
      expect([refused.status, refused.body.error]).toEqual([409, "Nothing was saved: this save would take away other links between questions and fields than the ones you were shown. Reload the page and make the change again."]);
      expect(refused.body.answer_mappings.map((link: Obj) => [link.public_id, link.path])).toEqual([["lgm_0", "lead.zip"], ["lgm_1", "lead.city"], ["lgm_2", "state"]]);
    }
    expect(all()).toEqual(before);
    expect((await post({ ...body, remove_links: ["lgm_1"] })).status).toBe(201);
  });

  it("a link that was taken away fills nothing, is listed nowhere, never comes back, and keeps the section's highest link id", async () => {
    const highest = () => rows("SELECT MAX(id) AS id, COUNT(*) AS n FROM leadgen_section_answer_maps")[0]!, before = highest();
    expect((await post({ schema_json: list("lead.zip"), previous_paths: [["lead.zip", "lead.zip"]], remove_links: ["lgm_1", "lgm_2"], expected_version: 1 })).status).toBe(201);
    expect(highest()).toEqual(before);
    expect(await sent()).toEqual({ lead: { zip: "10001" } });
    const read = async (path: string) => (await (await admin.request(API + path, {}, env(db))).json()) as Obj, section = rows("SELECT public_id FROM leadgen_sections")[0]!.public_id;
    expect((await read(`/offers/${offer}`)).builder_context.answer_mappings.map((link: Obj) => link.path)).toEqual(["lead.zip"]);
    expect((await read(`/sections/${section}`)).answer_maps.map((link: Obj) => link.offer_payload_field_path)).toEqual(["lead.zip"]);
    // Fields with the old names come back, new ones: the old questions don't fill them.
    expect((await post({ schema_json: OLD, previous_paths: [["lead.zip", "lead.zip"], ["lead.city", null], ["state", null]], remove_links: [], expected_version: 2 })).status).toBe(201);
    expect([await sent(), highest()]).toEqual([{ lead: { zip: "10001" } }, before]);
  });

  it("a map that doesn't fit the list, or comes without a version, is refused and nothing is written", async () => {
    const before = all(), names = [["person.zip", "lead.zip"], ["person.city", "lead.city"], ["region", "state"]];
    for (const more of [{ previous_paths: names }, ...[[], names.slice(1), [["x", null], ...names.slice(1)], [names[0], ["person.city", "lead.zip"], names[2]], "x", [1, 2, 3]].map(previous_paths => ({ previous_paths, expected_version: 1 }))]) {
      const refused = await post({ schema_json: NEW, ...more });
      expect([refused.status, /Reload/.test(refused.body.error)], JSON.stringify(more)).toEqual([400, true]);
    }
    expect(all()).toEqual(before);
    expect((await post({ schema_json: NEW, previous_paths: names, expected_version: 1 })).status).toBe(201);
    expect(paths()).toEqual(["person.zip", "person.city", "region"]);
  });

  it.each([["the links", "BEFORE UPDATE ON leadgen_section_answer_maps"], ["a link that goes away", "BEFORE UPDATE ON leadgen_section_answer_maps WHEN NEW.offer_payload_field_path = ''"], ["the version in use", "BEFORE UPDATE OF active_payload_schema_id ON leadgen_offers"], ["the version", "BEFORE INSERT ON leadgen_offer_payload_schemas"]])(
    "with the map, broken off at %s: nothing is written", async (_name, when) => {
      const before = all(), body = { schema_json: list("person.zip", "region"), previous_paths: [["person.zip", "lead.zip"], ["region", "state"]], remove_links: ["lgm_1"], expected_version: 1 };
      db.prepare(`CREATE TRIGGER cut ${when} BEGIN SELECT RAISE(ABORT, 'connection lost'); END`).run();
      expect((await post(body)).status).toBeGreaterThanOrEqual(500);
      expect(all()).toEqual(before);
      db.prepare("DROP TRIGGER cut").run();
      const saved = await post(body);
      expect([saved.status, paths(), saved.body.removed_answer_maps]).toEqual([201, ["person.zip", "region"], [{ section_name: "Entry", question_key: "city", internal_field: "city", field: "lead.city" }]]);
    });
});
