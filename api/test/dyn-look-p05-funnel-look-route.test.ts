// P05 W20 part 2 · POST /api/admin/leadgen/dyn/r6-m02/funnel-look: what "Use for whole funnel" would store, asked of the server
// (S0's answer to the question about unsaved edits, REQUESTS.csv line 2045 to line 2035; PLAN-P05 §5.1 W20; S0 rows 896 and 1397).
// Written from those and from the builder's contract in words, before reading the builder's code.
//
// The open funnel gets the part's look as its own, the part gives the same values up, the saved theme and every other funnel stay.
// The product's list of kinds is empty until a kind's last row lands, so this test lists the kinds itself, in memory only.
// Without save: true the route only plans: after every such request the whole database and the saved theme are compared with what
// they were before. The save has its own cases. The press in the real editor is in dyn-look-p05-theme-first.test.ts.
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { put } from "./helpers/dyn-look-p05-draw";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const kinds = vi.hoisted(() => [] as string[]);
vi.mock("../src/public/leadgen/look/funnel-look-roles.json", () => ({ default: kinds }));
const PRODUCT_LIST = JSON.parse(readFileSync(new URL("../src/public/leadgen/look/funnel-look-roles.json", import.meta.url), "utf8")) as string[];

const ROUTE = "/api/admin/leadgen/dyn/r6-m02/funnel-look";
const FA = "props.dyn.field_appearance", BORDER = `${FA}.border_colour`, PRESET = "design_overrides.border_color", FILL = "design_overrides.buttonBackground", KEY = "box.border.colour";
const UNSAVED = "Save the section first, then use its look.", NOT_YET = "This look can't be used for the whole funnel yet.", WRONG = "Check the funnel look.";
const TODAY = { today: true }, TIMEOUT = 120_000;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("W20: the server's plan for a press of the whole funnel look", () => {
  let editor: Editor, first: string, second: string, quote: { id: number; public_id: string }, start: { id: number; table: string; column: string; json: string }[];
  const sql = (text: string, ...args: (string | number)[]) => editor.db.prepare(text).all(...args) as Obj[];
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await editor.call(method, path, body);
    if (res.status > 299) throw new Error(`${method} ${path}: ${res.status} ${res.text.slice(0, 300)}`);
    return JSON.parse(res.text) as Obj;
  };
  /** Another funnel of the same quote with these screens. */
  const sister = async (name: string, screens: string[]) => {
    const made = await send("POST", `/quotes/${editor.ids.quote}/funnels`, { funnel_name: name });
    await send("PUT", `/variants/${made.variants[0].public_id}`, { pages: screens.map(e => ({ name: e, slots: [{ kind: "fixed", section_id: editor.ids.sections[e] }] })) });
    return made.public_id as string;
  };

  /** "Move to the new engine", as the product does it. */
  const newer = async (funnel: string) => {
    const { token } = await send("GET", `/dyn/looks-move/${funnel}/compare`);
    await send("POST", `/dyn/looks-move/${funnel}`, { token });
  };

  beforeAll(async () => {
    editor = await startEditor();
    first = editor.ids.funnel;
    quote = sql("SELECT q.id, q.public_id FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id WHERE f.public_id = ?", first)[0] as typeof quote;
    second = await sister("Second funnel", ["part-email", "part-button"]);
    await newer(second);
    await send("PUT", `/funnels/${second}/theme`, { theme_json: { theme_id: editor.ids.theme } });
    start = [...sql("SELECT id, content_json AS json FROM leadgen_sections").map(r => ({ ...r, table: "leadgen_sections", column: "content_json" })),
      ...sql("SELECT id, theme_json AS json FROM leadgen_funnels").map(r => ({ ...r, table: "leadgen_funnels", column: "theme_json" }))] as typeof start;
  }, TIMEOUT);
  afterAll(() => editor?.stop());
  beforeEach(() => {
    kinds.splice(0, kinds.length, "input", "button");
    for (const r of start) editor.db.prepare(`UPDATE ${r.table} SET ${r.column} = ? WHERE id = ?`).run(r.json, r.id);
    editor.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'part_looks'").run(quote.id);
  });

  /** Every row of every table, and the saved theme, which lives outside the database. */
  const everything = async () => JSON.stringify([(await editor.call("GET", `/themes/${editor.ids.theme}`)).text,
    ...sql("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map(t => [t.name, sql(`SELECT * FROM "${t.name}"`)])]);
  /** Sends the text as it is, and fails when anything at all is stored. */
  async function sendRaw(text: string) {
    const before = await everything();
    const res = await admin.request(ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body: text }, env(editor.db));
    const reply = await res.text();
    expect(await everything() === before, "nothing is written").toBe(true);
    let json: Obj;
    try { json = JSON.parse(reply); } catch { json = { text: reply.slice(0, 200) }; }
    return { status: res.status, json };
  }
  const ask = (body: Obj) => sendRaw(JSON.stringify(body));

  /** The stored part of a kind with only these values, and the question about it. */
  function stored(entry: string, values: Obj, more: Obj = {}): Obj {
    const node = structuredClone(editor.part(entry));
    delete node.design_overrides;
    if (node.props) delete node.props.dyn;
    for (const [path, value] of Object.entries(values)) put(node, path, value);
    editor.setPart(entry, node);
    return { funnel: first, section: editor.ids.sections[entry], entry, question_id: node.question_id, look: values, ...more };
  }
  const looksOf = (funnel: string, looks: Obj) => {
    const own = JSON.parse(sql("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?", funnel)[0]!.theme_json ?? "{}");
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...own, looks }), funnel);
  };
  const oldStore = (looks: Obj) => editor.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'part_looks', ?)").run(quote.id, JSON.stringify(looks));
  const funnelChange = (role: string, changes: Obj) => ({ scope: "funnel", targetId: first, role, changes });
  const partChange = (entry: string, role: string, partType: string, ...keys: string[]) =>
    ({ scope: "part", targetId: editor.ids.sections[entry], role, part: { partType, partIndex: 0 }, changes: Object.fromEntries(keys.map(k => [k, null])) });
  const email = (more: Obj = {}) => stored("part-email", { [BORDER]: "brand_primary" }, more);

  describe("a kind that is not listed keeps today's press", () => {
    it("nothing is listed: today's press, whatever else is asked", async () => {
      kinds.length = 0;
      const body = email();
      for (const [what, more] of Object.entries({ "as it is": {}, "with unsaved edits": { unsaved: true }, "an unknown funnel": { funnel: "lgf_none" }, "an unknown section": { section: "lgs_none" } })) {
        expect.soft(await ask({ ...body, ...more }), what).toEqual({ status: 200, json: TODAY });
      }
    });
    it("only another kind is listed", async () => {
      kinds.splice(0, kinds.length, "button");
      expect(await ask(email())).toEqual({ status: 200, json: TODAY });
    });
    it("an entry name that does not exist", async () => {
      expect(await ask(email({ entry: "part-nothing" }))).toEqual({ status: 200, json: TODAY });
    });
  });

  describe("a listed kind", () => {
    it("a sister funnel shows the same screen and has no look of its own: the funnel gets the look, the part keeps it for the sister", async () => {
      expect(await ask(email())).toEqual({ status: 200, json: { changes: [funnelChange("input", { [KEY]: "brand_primary" })] } });
    });
    it("the sister funnel has another value of its own: the part keeps its value", async () => {
      looksOf(second, { input: { [KEY]: "accent" } });
      expect(await ask(email())).toEqual({ status: 200, json: { changes: [funnelChange("input", { [KEY]: "brand_primary" })] } });
    });
    it("the sister funnel already holds the same value: the funnel gets the look and the part gives it up", async () => {
      looksOf(second, { input: { [KEY]: "brand_primary" } });
      expect(await ask(email())).toEqual({ status: 200, json: { changes: [funnelChange("input", { [KEY]: "brand_primary" }), partChange("part-email", "input", "EmailInputQuestion", KEY)] } });
    });
    it("the quote's other funnel does not show this screen, so it needs nothing: the part gives the value up", async () => {
      expect(await ask(stored("part-phone", { [PRESET]: "accent" }))).toEqual({ status: 200, json: { changes: [funnelChange("input", { [KEY]: "accent" }), partChange("part-phone", "input", "PhoneInputQuestion", KEY)] } });
    });
    it("the value comes from the stored part, not from what the page sends", async () => {
      expect((await ask(email({ look: { [BORDER]: "accent" } }))).json.changes).toEqual([funnelChange("input", { [KEY]: "brand_primary" })]);
    });
    it("Alignment says where the part sits: Email keeps it in the quote's old store as today, Button keeps it on the part", async () => {
      const mail = (await ask(stored("part-email", { [BORDER]: "brand_primary", "layout.align": "end" }))).json as Obj;
      expect(mail.changes).toEqual([funnelChange("input", { [KEY]: "brand_primary" })]);
      expect(mail.clearOld?.after?.["part-email"]).toEqual({ "layout.align": "end" });
      const button = (await ask(stored("part-button", { [FILL]: "accent", "props.dyn.button_style.align": "right" }))).json as Obj;
      expect(button.changes?.map((c: Obj) => [c.scope, c.changes])).toEqual([["funnel", { "box.fill.colour": "accent" }]]);
    });
    it("Button, colour only: one change for the funnel and one for the part", async () => {
      looksOf(second, { button: { "box.fill.colour": "accent" } });
      expect(await ask(stored("part-button", { [FILL]: "accent" }))).toEqual({ status: 200, json: { changes: [
        funnelChange("button", { "box.fill.colour": "accent" }), partChange("part-button", "button", "ContinueButton", "box.fill.colour")] } });
    });
    it("Button, Outline beside a colour: one of the two has no place yet, so neither is taken", async () => {
      expect(await ask(stored("part-button", { [FILL]: "accent", "props.dyn.button_look.look": "outline" }))).toEqual({ status: 409, json: { error: NOT_YET } });
    });
  });

  // The fixture's third pop-up rule names this screen, and no page holds it. The rule stands on the Button screen, which both
  // funnels show, so both can open the pop-up.
  describe("a screen that only a pop-up rule names", () => {
    const VALUE = { "box.fill.colour": "accent" };
    const popup = (): Obj => {
      const id = editor.ids.sections["theme-popups"]!, row = sql("SELECT id, content_json FROM leadgen_sections WHERE public_id = ?", id)[0]!, content = JSON.parse(row.content_json);
      expect(sql("SELECT 1 FROM leadgen_funnel_variant_sections WHERE section_id = ?", row.id), "no page holds the screen").toEqual([]);
      const button = content.components.find((c: Obj) => c.type === "ContinueButton");
      put(button, FILL, "accent");
      editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify(content), row.id);
      return { funnel: first, section: id, entry: "part-button", question_id: button.question_id, look: { [FILL]: "accent" } };
    };
    it("the quote's other funnel has no look of its own: only the funnel's change, the part keeps its value", async () => {
      expect(await ask(popup())).toEqual({ status: 200, json: { changes: [funnelChange("button", VALUE)] } });
    });
    it("the quote's other funnel holds the same value: the part gives it up", async () => {
      looksOf(second, { button: VALUE });
      expect(await ask(popup())).toEqual({ status: 200, json: { changes: [funnelChange("button", VALUE), partChange("theme-popups", "button", "ContinueButton", "box.fill.colour")] } });
    });
  });

  describe("the quote's old store", () => {
    const OLD = { "part-email": { [BORDER]: "accent", [`${FA}.icon_colour`]: "accent" }, "part-rating": { "props.colour": "accent" } };
    it("the other funnel has its own value: the carried value leaves the old store, every other one stays", async () => {
      oldStore(OLD);
      looksOf(second, { input: { [KEY]: "accent" } });
      const { status, json } = await ask(email());
      expect(status).toBe(200);
      expect([quote.id, quote.public_id], "whose store").toContain(json.clearOld?.quoteId);
      expect(json.clearOld).toEqual({ quoteId: json.clearOld.quoteId, before: OLD, after: { ...OLD, "part-email": { [`${FA}.icon_colour`]: "accent" } } });
    });
    it("the other funnel still draws from it: the old store is left alone", async () => {
      oldStore(OLD);
      const { status, json } = await ask(email());
      expect(status).toBe(200);
      expect(json).not.toHaveProperty("clearOld");
    });
    // The store's own rule (S0; dyn-look-p05-clear-old.test.ts): a removal must have an undo. So a value that could not be put back
    // cannot be taken away, and one that only stays there blocks nothing.
    it("a value the store would refuse today stays beside it: it blocks nothing", async () => {
      const before = { "part-email": { [BORDER]: "accent", "props.old_setting": "x" } };
      oldStore(before);
      looksOf(second, { input: { [KEY]: "accent" } });
      const { status, json } = await ask(email());
      expect(status).toBe(200);
      expect(json.clearOld).toMatchObject({ before, after: { "part-email": { "props.old_setting": "x" } } });
    });
    it("the carried setting holds a value there that could not be put back: refused, with the reasons", async () => {
      const old = { "part-email": { [BORDER]: "#ff0000" } };
      expect((await editor.call("PUT", `/dyn/r6-m02/part-looks?quote=${quote.id}`, { entry: "part-email", look: old["part-email"] })).status, "today's press refuses the old value").toBe(400);
      oldStore(old);
      looksOf(second, { input: { [KEY]: "accent" } });
      const { status, json } = await ask(email());
      expect([status, json.error]).toEqual([400, WRONG]);
      expect(json.issues?.length, "the reasons").toBeGreaterThan(0);
      expect((json.issues as Obj[]).filter(i => typeof i.message !== "string" || !i.message)).toEqual([]);
    });
  });

  describe("refused by name, and nothing is written", () => {
    it("wrong input", async () => {
      const body = email(), bad: [string, string][] = [["not JSON", "{"], ["a list", "[]"], ["nothing", "null"]];
      for (const field of ["funnel", "section", "entry", "question_id", "look"]) {
        const { [field]: _gone, ...rest } = body;
        bad.push([`without ${field}`, JSON.stringify(rest)], [`${field} is a number`, JSON.stringify({ ...body, [field]: 7 })], [`${field} is null`, JSON.stringify({ ...body, [field]: null })]);
      }
      bad.push(["an empty question_id", JSON.stringify({ ...body, question_id: "" })], ["look is a list", JSON.stringify({ ...body, look: [] })], ["look is text", JSON.stringify({ ...body, look: "accent" })]);
      for (const [what, text] of bad) expect.soft(await sendRaw(text), what).toEqual({ status: 400, json: { error: WRONG } });
    });
    it("wrong input comes before everything else, also for a kind that is not listed", async () => {
      kinds.length = 0;
      expect(await ask(email({ question_id: "", unsaved: true }))).toEqual({ status: 400, json: { error: WRONG } });
    });
    it("unsaved edits, also when the funnel is unknown", async () => {
      expect.soft(await ask(email({ unsaved: true }))).toEqual({ status: 409, json: { error: UNSAVED } });
      expect(await ask(email({ unsaved: true, funnel: "lgf_none" }))).toEqual({ status: 409, json: { error: UNSAVED } });
    });
    it("a part that is not stored in the section", async () => {
      expect(await ask(email({ question_id: "q_only_in_the_editor" }))).toEqual({ status: 409, json: { error: UNSAVED } });
    });
    it("an unknown funnel, an unknown section, and both", async () => {
      expect.soft(await ask(email({ funnel: "lgf_none" }))).toEqual({ status: 404, json: { error: "Funnel not found" } });
      expect.soft(await ask(email({ section: "lgs_none" }))).toEqual({ status: 404, json: { error: "Section not found" } });
      expect(await ask(email({ funnel: "lgf_none", section: "lgs_none" }))).toEqual({ status: 404, json: { error: "Funnel not found" } });
    });
    it("a section this funnel does not use", async () => {
      expect(await ask(stored("part-phone", { [PRESET]: "accent" }, { funnel: second }))).toEqual({ status: 400, json: { error: "This funnel does not use this section." } });
    });
  });

  describe("the save", () => {
    let third: string; // a funnel of another quote that shows another section
    beforeAll(async () => {
      const made = (await send("POST", "/quotes", { ...fixture().quote as Obj, quote_name: "P05 one more quote" })).funnels[0];
      third = made.public_id;
      await newer(third);
      await send("PUT", `/variants/${made.variants[0].public_id}`, { pages: [{ name: "one", slots: [{ kind: "fixed", section_id: editor.ids.sections["part-phone"] }] }] });
    }, TIMEOUT);
    afterAll(() => editor.db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE variant_id IN (SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ?)").run(third));
    const press = (body: Obj) => admin.request(ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env(editor.db));
    const funnelLooks = (id: string) => JSON.parse(sql("SELECT theme_json AS j FROM leadgen_funnels WHERE public_id = ?", id)[0]!.j ?? "{}").looks;
    const partLooks = () => JSON.parse(sql("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'part_looks'", quote.id)[0]?.json ?? "{}");
    it("stores what the plan says: the open funnel holds the look, the other funnel and the saved theme stay", async () => {
      const body = email({ save: true }), other = JSON.stringify(funnelLooks(second)), theme = (await editor.call("GET", `/themes/${editor.ids.theme}`)).text;
      const plan = (await ask({ ...body, save: undefined })).json as { changes: Obj[] };
      const res = await press(body);
      expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
      for (const change of plan.changes.filter(x => x.scope === "funnel")) expect(funnelLooks(first)[change.role]).toMatchObject(change.changes);
      expect(JSON.stringify(funnelLooks(second)) === other, "the other funnel").toBe(true);
      expect((await editor.call("GET", `/themes/${editor.ids.theme}`)).text === theme, "the saved theme").toBe(true);
      // Pressed again: nothing of it is left to change.
      const again = (await everything()).replace(/"updated_at":[^,}]+/g, "");
      expect((await press(body)).status).toBe(200);
      expect((await everything()).replace(/"updated_at":[^,}]+/g, "") === again, "the same press again").toBe(true);
    });
    it("the part gives its value up where every other funnel already holds it, and the quote's old store loses the same value", async () => {
      looksOf(second, { input: { [KEY]: "brand_primary" } });
      const body = email({ save: true });
      oldStore({ "part-email": { [BORDER]: "accent" } });
      const plan = (await ask({ ...body, save: undefined })).json as Obj;
      expect(plan.changes, "one change for the funnel and one for the part").toHaveLength(2);
      const res = await press(body);
      expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
      expect(funnelLooks(first).input).toMatchObject({ [KEY]: "brand_primary" });
      const content = JSON.parse(sql("SELECT content_json AS j FROM leadgen_sections WHERE public_id = ?", editor.ids.sections["part-email"]!)[0]!.j);
      const node = content.components.find((n: Obj) => n.question_id === body.question_id);
      expect(node.props?.dyn?.field_appearance?.border_colour, "the part's older field").toBeUndefined();
      expect(node.props?.dyn?.looks?.input?.[KEY], "the part's look").toBeUndefined();
      expect(partLooks()).toEqual(plan.clearOld ? plan.clearOld.after : { "part-email": { [BORDER]: "accent" } });
    });
    it("a save that fails half way puts everything back", async () => {
      looksOf(second, { input: { [KEY]: "brand_primary" } });
      const body = email({ save: true });
      // The funnel is written first; the section's own write is refused by the database.
      editor.db.prepare("CREATE TRIGGER p05_stop BEFORE UPDATE ON leadgen_sections BEGIN SELECT RAISE(ABORT, 'stopped by the test'); END").run();
      const looks = JSON.stringify(funnelLooks(first));
      try { expect((await press(body)).status).toBeGreaterThanOrEqual(400); } finally { editor.db.prepare("DROP TRIGGER p05_stop").run(); }
      expect(JSON.stringify(funnelLooks(first)), "the funnel's looks are back").toBe(looks);
    });
    // S0, REQUESTS 3964 (1): the kinds list (look/funnel-look-roles.json) may not be filled without this case and the next.
    it("a value the funnel refuses never leaves the part: nothing at all is stored", async () => {
      looksOf(second, { input: { "text.scale": 1.1, "text.size": 40 } });
      const body = email({ save: true }), id = editor.ids.sections["part-email"]!;
      const content = JSON.parse(sql("SELECT content_json AS j FROM leadgen_sections WHERE public_id = ?", id)[0]!.j);
      const node = content.components.find((n: Obj) => n.question_id === body.question_id);
      node.look = { input: { "text.scale": 1.1, "text.size": 40 } };
      editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), id);
      const before = await everything(), res = await press(body);
      expect([res.status, ((await res.json()) as Obj).error]).toEqual([400, expect.stringMatching(/not both/)]);
      expect(await everything() === before, "nothing is stored").toBe(true);
    });
    // (2) Someone else saves between the plan of the press and its first write.
    it.each(["the open funnel", "another funnel", "the section", "the quote's old store", "the section into one more funnel"])("somebody saves %s meanwhile: a conflict, and their value stays", async what => {
      looksOf(second, { input: { [KEY]: "brand_primary" } });
      const body = email({ save: true }), id = editor.ids.sections["part-email"]!;
      const elsewhere = what.includes("one more funnel") && sql(`SELECT p.id FROM leadgen_funnel_variant_sections p JOIN leadgen_funnel_variants v ON v.id = p.variant_id
        JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? LIMIT 1`, third)[0]!.id;
      const theirs = () => {
        if (what === "the open funnel") looksOf(first, { input: { [KEY]: "error" } });
        else if (what === "another funnel") looksOf(second, { input: { [KEY]: "error" } });
        else if (what === "the section") { const node = structuredClone(editor.part("part-email")); put(node, BORDER, "error"); editor.setPart("part-email", node); }
        else if (elsewhere) editor.db.prepare("UPDATE leadgen_funnel_variant_sections SET section_id = (SELECT id FROM leadgen_sections WHERE public_id = ?) WHERE id = ?").run(id, elsewhere);
        else oldStore({ "part-email": { [BORDER]: "error" } });
      };
      let planned = false, after = "";
      const own = env(editor.db), DB = new Proxy(own.DB, { get: (db, key) => key !== "prepare" ? Reflect.get(db, key) : (text: string) => {
        if (planned && !after) { theirs(); after = JSON.stringify([funnelLooks(first), funnelLooks(second), partLooks(), sql("SELECT content_json FROM leadgen_sections WHERE public_id = ?", id)]); }
        if (/AS quote_public_id/.test(text)) planned = true; // the plan's last read
        return db.prepare(text);
      } });
      const res = await admin.request(ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, { ...own, DB });
      expect(after, "they did save").not.toBe("");
      expect([res.status, await res.json()]).toEqual([412, { error: "Someone else changed this funnel or section. Reload the page and try again." }]);
      expect(JSON.stringify([funnelLooks(first), funnelLooks(second), partLooks(), sql("SELECT content_json FROM leadgen_sections WHERE public_id = ?", id)]) === after, "their save is untouched").toBe(true);
    });
    it("a part without a look of its own kind is refused with words", async () => {
      const id = editor.ids.sections["part-email"]!, content = JSON.parse(sql("SELECT content_json AS j FROM leadgen_sections WHERE public_id = ?", id)[0]!.j);
      const plain = content.components.find((n: Obj) => n.type === "ContinueButton" || n.type === "QuestionHeadline");
      plain.type = "NoSuchPart";
      editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), id);
      const res = await press(email({ question_id: plain.question_id }));
      expect([res.status, await res.json()]).toEqual([400, { error: WRONG }]);
    });
    it("a refused press stores nothing", async () => {
      const body = email({ save: true, unsaved: true }), before = await everything();
      const res = await press(body);
      expect([res.status, await res.json()]).toEqual([409, { error: UNSAVED }]);
      expect(await everything() === before).toBe(true);
    });
  });

  // S0 (REQUESTS.csv, the answer on the part's own value): it goes "only when every other funnel that places this screen, in any
  // quote, holds the SAME value for that key in its own looks". These two sets add places, so they stand after the cases above.
  describe("a section that stands only on the quote's shared page", () => {
    let id: string;
    beforeAll(async () => {
      const { section: shape } = fixture().screens.find(s => s.entry === "part-phone")!;
      const node = { ...structuredClone(editor.part("part-phone")), question_id: "q_p05_shared", design_overrides: { border_color: "accent" } } as Obj;
      delete node.props?.dyn;
      const made = await send("POST", "/sections", { ...shape, dyn: undefined, section_name: "P05 shared page", content_json: { components: [
        { type: "QuestionHeadline", question_id: "q_p05_shared_top", bind: "section_headline" }, node, { type: "ContinueButton", question_id: "q_p05_shared_go", props: { label: "Next" } }] } });
      id = made.public_id;
      await send("POST", `/quotes/${editor.ids.quote}/shared-page`, { name: "Entry", sections: [{ section_id: made.id }] });
    }, TIMEOUT);
    const shared = () => ({ funnel: first, section: id, entry: "part-phone", question_id: "q_p05_shared", look: { [PRESET]: "accent" } });
    it("the other funnel has no look of its own: only the funnel's change, the part keeps its value", async () => {
      expect(await ask(shared())).toEqual({ status: 200, json: { changes: [funnelChange("input", { [KEY]: "accent" })] } });
    });
    it("the other funnel holds the same value: the part gives it up", async () => {
      looksOf(second, { input: { [KEY]: "accent" } });
      expect(await ask(shared())).toEqual({ status: 200, json: { changes: [funnelChange("input", { [KEY]: "accent" }),
        { ...partChange("part-phone", "input", "PhoneInputQuestion", KEY), targetId: id }] } });
    });
  });

  describe("a funnel of another quote that shows the same screen", () => {
    let other: string;
    beforeAll(async () => {
      const made = (await send("POST", "/quotes", { ...fixture().quote as Obj, quote_name: "P05 another quote" })).funnels[0];
      other = made.public_id;
      await newer(other);
      await send("PUT", `/variants/${made.variants[0].public_id}`, { pages: [{ name: "one", slots: [{ kind: "fixed", section_id: editor.ids.sections["part-phone"] }] }] });
    }, TIMEOUT);
    const phone = () => stored("part-phone", { [PRESET]: "accent" });
    it("it has no look of its own: only the funnel's change, the part keeps its value", async () => {
      expect(await ask(phone())).toEqual({ status: 200, json: { changes: [funnelChange("input", { [KEY]: "accent" })] } });
    });
    it("it holds the same value: the part gives it up", async () => {
      looksOf(other, { input: { [KEY]: "accent" } });
      expect(await ask(phone())).toEqual({ status: 200, json: { changes: [funnelChange("input", { [KEY]: "accent" }), partChange("part-phone", "input", "PhoneInputQuestion", KEY)] } });
    });
  });

  // A quote of its own: one newer setting anywhere around a funnel already puts it on the newer engine.
  it("a funnel on the older page engine", async () => {
    const node = { ...structuredClone(editor.part("part-zip")), question_id: "q_p05_older", design_overrides: { border_color: "accent" } } as Obj;
    delete node.props?.dyn;
    const { section: shape } = fixture().screens.find(s => s.entry === "part-zip")!;
    const screen = await send("POST", "/sections", { ...shape, dyn: undefined, section_name: "P05 older engine", content_json: { components: [
      { type: "QuestionHeadline", question_id: "q_p05_older_top", bind: "section_headline" }, node, { type: "ContinueButton", question_id: "q_p05_older_go", props: { label: "Next" } }] } });
    const made = (await send("POST", "/quotes", { ...fixture().quote as Obj, quote_name: "P05 older engine" })).funnels[0];
    await send("PUT", `/variants/${made.variants[0].public_id}`, { pages: [{ name: "one", slots: [{ kind: "fixed", section_id: screen.public_id }] }] });
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = NULL WHERE public_id = ?").run(made.public_id); // a new funnel is born on the newer engine
    expect((await send("GET", `/funnels/${made.public_id}/engine`)).dyn_engine, "the funnel runs on the older engine").not.toBe(true);
    expect(await ask({ funnel: made.public_id, section: screen.public_id, entry: "part-zip", question_id: "q_p05_older", look: { [PRESET]: "accent" } }))
      .toEqual({ status: 409, json: { error: "This funnel runs on the older page engine, so its looks can't be changed here." } });
  });
});
