// R3-03, second half. The lead offer's fields, its test and the reading of the reply speak the approved design's words (catalogue
// scr-lead-offer): a person reads no JSON, schema, transform or check code. What is stored and what is sent stay byte for byte.
import { runInNewContext } from "node:vm";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { PAYLOAD_SCHEMA_ERROR_HINTS } from "../src/admin/leadgen/ui-payload-builder";
import { buildPayload, validatePayloadSchema } from "../src/leadgen/payload";
import { mintPublicId } from "../src/leadgen/ids";
import { call, createDb, env, hasSqlite, page as adminPage, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const ORIGIN = "https://editor.invalid", OFFERS = "/api/admin/leadgen/offers", WIDE = 120_000;
/** Words of the code that no sentence of this screen needs. */
const CODE = /\b(JSON|schema|payload|transform|macro|runtime|persisted|immutable|enum|boolean|carrier_parse_json|REDACTED|dry[ -]run|internal_field|value_map|canonical|Offers tab)\b/i;
const FIELDS = { version: 1, root: { type: "object", children: [
  { path: "contact", name: "contact", type: "object", source: "static", value: {} },
  { path: "contact.phone", name: "phone", label: "Phone", type: "string", source: "answer", transform: [{ kind: "formatPhoneE164" }], fallback: "none" },
  { path: "contact.homeowner", name: "homeowner", type: "string", source: "answer", value_map: { yes: "Y", no: "N" }, fallback: "N" },
  { path: "count", name: "count", type: "number", source: "static", value: 2 },
  // Text with signs that code writes differently, empty and zero values, visit values, and an older field with a setting this screen doesn't know.
  { path: "note", name: "note", type: "string", source: "static", value: 'He said "hi" \\ é <b>\n2' },
  { path: "last", name: "last", type: "string", source: "answer", free_text_pattern: "letters_hyphen_apostrophe", fallback: "unknown" },
  { path: "empty", name: "empty", type: "string", source: "static", value: "" },
  { path: "zero", name: "zero", type: "number", source: "static", value: 0 },
  { path: "never", name: "never", type: "boolean", source: "static", value: false },
  { path: "from", name: "from", type: "string", source: "macro", macro: "utm_source" },
  { path: "medium", name: "medium", type: "string", source: "macro", macro: "utm_medium", default: "none" },
  { path: "old_kind", name: "old_kind", type: "enum", source: "answer", valid_values: ["A", "B"], transform: [{ kind: "mapEnum", map: { a: "A" } }], fallback: "B", x_older: { keep: [1, null, ""] } },
] } };
/** Written by hand from the fields above and the answers below; never from what the code gives. */
const SENT = String.raw`{"contact":{"phone":"+17078493710","homeowner":"Y"},"count":2,"note":"He said \"hi\" \\ é <b>\n2","last":"O'Neil-Ray","zero":0,"never":false,"from":"a&b","medium":"none","old_kind":"A"}`;

describe.skipIf(!hasSqlite)("the words of a lead offer", () => {
  let db: SqliteDb, offer: string, browser: Browser, page: Page;
  const stored = () => (db.prepare("SELECT schema_json FROM leadgen_offer_payload_schemas ORDER BY id DESC LIMIT 1").get() as Obj).schema_json as string;
  const send = (schema: unknown) => JSON.stringify(buildPayload(schema as never, { answers: { phone: "7078493710", home: "yes", kind: "a", last: "O'Neil-Ray" }, macros: { utm_source: "a&b" },
    answer_bindings: { "old_kind": [{ internal_field: "kind" }], "last": [{ internal_field: "last" }], "contact.phone": [{ internal_field: "phone" }], "contact.homeowner": [{ internal_field: "home" }] } } as never));
  beforeAll(async () => {
    db = createDb();
    const made = await call(db, "POST", OFFERS, { offer_name: "Made-up partner", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback",
      offer_type: "cpl", cap_enabled: false, calls_provider_api: true, bid_source: "static", placements: ["main"] });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    offer = String(made.json.public_id);
    expect((await call(db, "POST", `${OFFERS}/${offer}/payload-schemas`, { schema_json: FIELDS })).status).toBe(201);
    browser = await chromium.launch();
    page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    page.on("dialog", d => { d.accept().catch(() => {}); });
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await admin.request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined }, env(db),
        { waitUntil() {}, passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } } as never);
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    });
  }, WIDE);
  afterAll(async () => { await browser?.close(); db?.close(); });

  const open = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${ORIGIN}/admin/leadgen/offers/${offer}/edit`);
    await expect.poll(() => page.locator('#lg-pb-tree [role="treeitem"]').count(), { timeout: 15_000 }).toBeGreaterThan(2);
  };
  /** Every sentence of the three panels and of the field editor, shown or folded away; typed code and drawn data stand in pre and textarea. */
  const sentences = () => page.evaluate(() => {
    const d = (globalThis as any).document, out: string[] = [];
    const read = (root: any) => {
      const walk = d.createTreeWalker(root, 4);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement?.closest("script,style,pre,textarea,code") && n.data.trim()) out.push(n.data.trim());
      for (const el of root.querySelectorAll("[placeholder],[title]")) if (!el.matches("textarea,.lg-pb-issue")) out.push(el.getAttribute("placeholder") ?? "", el.getAttribute("title") ?? "");
    };
    for (const id of ["payload", "test"]) for (const panel of d.querySelectorAll(`[data-lg-tab-panel="${id}"]`)) read(panel);
    for (const id of ["lg-pb-editor-template"]) read(d.getElementById(id).content);
    for (const id of ["lg-pb-tree", "lg-pb-editor", "lg-pb-validation", "lg-parse-rows"]) { const el = d.getElementById(id); if (el) read(el); }
    return [...new Set(out)];
  });
  const field = (name: string) => page.locator(`#lg-pb-tree [data-pb-select="${name}"]`);

  it("what stands beside a problem is a plain sentence", () => {
    expect(Object.entries(PAYLOAD_SCHEMA_ERROR_HINTS).filter(([, says]) => CODE.test(says))).toEqual([]);
  });

  /** The editor's own function for the sentence of a problem, as the page carries it. */
  const says = async (entry: Obj): Promise<string> => {
    const html = await adminPage(db, `/admin/leadgen/offers/${offer}/edit`), from = html.indexOf("  function issueSays("), to = html.indexOf("\n  function ", from + 5);
    expect(from).toBeGreaterThan(0);
    return runInNewContext(`${html.slice(from, to)}; issueSays(entry)`, { entry, errorHints: PAYLOAD_SCHEMA_ERROR_HINTS }) as string;
  };
  const node = (more: Obj) => ({ version: 1, root: { type: "object", children: [{ path: "one", name: "one", type: "string", source: "answer", ...more }] } });
  it.each([
    ["a value outside the list", node({ type: "enum", valid_values: ["A"], fallback: "C" }), "The value sent when the answer is not valid (\"C\") is not one of the allowed values."],
    ["a value with an underscore outside the list", node({ type: "enum", valid_values: ["A"], fallback: "my_value" }), "(\"my_value\") is not one of the allowed values."],
    ["a longest text of 0", node({ free_text_max_length: 0 }), "Longest text accepted must be a whole number, 1 or more."],
    ["a pattern that is not typed", node({ free_text_pattern: "custom" }), "no pattern is typed"],
    ["a pattern with a mistake", node({ free_text_pattern: "custom", free_text_pattern_custom: "(" }), "This pattern has a mistake"],
    ["between without a number", node({ conditional: { when: "x", op: "range", from: 1 } }), "needs both numbers"],
    ["a name that is kept for the code", node({ path: "constructor", name: "constructor" }), "A field can’t be named"],
    ["a name with a dot too many", node({ path: "a..b", name: "b" }), "Field names may use letters, digits and underscores only"],
    ["a change nobody knows", node({ transform: [{ kind: "nope" }] }), "Pick another one under Change before sending"],
  ])("%s: the sentence holds the fact, in plain words", async (_name, list, fact) => {
    const { errors } = validatePayloadSchema(list);
    const read = await Promise.all(errors.map(says));
    expect(read.join(" ")).toContain(fact);
    expect(read.filter(text => CODE.test(text) || /[a-z]_[a-z]|\[A-Za-z/.test(text.replace(/\([^)]*\)|__proto__/g, "")))).toEqual([]);
  });

  it("a stored list of fields sends the same bytes as before", () => {
    expect(JSON.parse(stored())).toEqual(FIELDS);
    expect(send(JSON.parse(stored()))).toBe(SENT);
  });

  it.each([390, 1280])("no code language on the screen, a group is called a group, and a new version stores the same, at %i", async width => {
    await open(width);
    const before = stored();
    await field("contact").evaluate((el: any) => el.click());
    const type = page.locator('#lg-pb-editor [data-pb-field="type"]');
    await expect.poll(() => type.count()).toBe(1);
    expect(await type.locator("option:not([data-legacy-only])").allInnerTexts()).toEqual(["Text", "Number", "Yes or no", "Date", "Group of fields", "List"]);
    expect(await type.inputValue()).toBe("object");
    await field("last").evaluate((el: any) => el.click());
    const pattern = page.locator('#lg-pb-editor [data-pb-field="free_text_pattern"]');
    await expect.poll(async () => await pattern.count() ? pattern.inputValue() : "").toBe("letters_hyphen_apostrophe");
    expect(await pattern.locator("option:checked").innerText()).toBe("Letters, hyphens and apostrophes");
    const read = await sentences();
    expect(read.length).toBeGreaterThan(60);
    expect(read.filter(text => CODE.test(text))).toEqual([]);
    const saved = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/payload-schemas"));
    await page.locator("#lg-schema-save").evaluate((el: any) => el.click());
    expect((await saved).status()).toBe(201);
    // Byte for byte the same list; only the number of the version counts on with each save (offers-handlers.ts, createSchemaVersion).
    expect(stored()).toBe(before.replace(/^\{"version":(\d+)/, (_all, n) => `{"version":${Number(n) + 1}`));
    expect(send(JSON.parse(stored()))).toBe(SENT);
  }, WIDE);

  const issues = () => page.locator("#lg-pb-validation-list").innerText();
  it.each([390, 1280])("a save without an answer: Save again stores it once, and one that had landed is known, at %i", async width => {
    const versions = () => (db.prepare("SELECT COUNT(*) AS n FROM leadgen_offer_payload_schemas").get() as Obj).n as number;
    const post = (url: URL) => url.pathname.endsWith("/payload-schemas"), save = () => page.locator("#lg-schema-save").evaluate((el: any) => el.click()), meta = () => page.locator("#lg-payload-meta").innerText();
    const NO_ANSWER = "No answer yet. The save may still arrive. Your changes are still here. Press Save again: it can’t be saved twice.";
    await open(width);
    const before = versions();
    await page.route(post, route => route.request().method() === "POST" ? route.abort() : route.fallback());
    await save();
    await expect.poll(issues, { timeout: 15_000 }).toContain(NO_ANSWER);
    expect(versions()).toBe(before);
    await page.unroute(post);
    await save();
    await expect.poll(meta, { timeout: 15_000 }).toBe(`Version in use: ${before + 1}`);
    expect(await issues()).not.toContain("No answer yet");
    // The answer gets lost, the version doesn't.
    await page.route(post, async route => {
      const req = route.request();
      if (req.method() !== "POST") return route.fallback();
      const res = await admin.request(new URL(req.url()).pathname, { method: "POST", headers: req.headers(), body: req.postData() ?? undefined }, env(db),
        { waitUntil() {}, passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } } as never);
      expect(res.status).toBe(201);
      await route.abort();
    });
    await save();
    await expect.poll(issues, { timeout: 15_000 }).toContain(NO_ANSWER);
    expect(versions()).toBe(before + 2);
    await page.unroute(post);
    await save();
    await expect.poll(meta, { timeout: 15_000 }).toBe(`Version in use: ${before + 2}`);
    expect([versions(), (await issues()).includes("No answer yet")]).toEqual([before + 2, false]);
  }, WIDE);

  it.each([390, 1280])("a save without an answer, then the list applied as raw data, then Save: no link is lost and nobody is asked, at %i", async width => {
    const post = (url: URL) => url.pathname.endsWith("/payload-schemas"), asked: string[] = [], hear = (d: { message(): string }) => { asked.push(d.message()); };
    const { id, public_id } = db.prepare("SELECT id, public_id FROM leadgen_offer_payload_schemas ORDER BY id DESC").get() as Obj, offerId = (db.prepare("SELECT id FROM leadgen_offers WHERE public_id = ?").get(offer) as Obj).id;
    db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (901, ?, 'Your home', 'quote_funnel', 'life', 'Home', '{\"components\":[]}')").run(mintPublicId("section"));
    ["last", "old_kind"].forEach(name => db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id, section_id, question_id, question_key, internal_field, answer_type, offer_id, payload_schema_id, payload_schema_public_id,
      offer_payload_field_path, provider_expected_type, mapping_status, validation_status) VALUES (?, 901, ?, ?, ?, 'string', ?, ?, ?, ?, 'string', 'complete', 'ok')`).run("lgm_raw_" + name, name, name, name, offerId, id, public_id, name));
    const links = () => db.prepare("SELECT * FROM leadgen_section_answer_maps WHERE section_id = 901 ORDER BY id").all();
    page.on("dialog", hear);
    try {
      await open(width);
      const before = links(), version = Number(/\d+/.exec(await page.locator("#lg-payload-meta").innerText())![0]);
      await page.route(post, async route => {
        const req = route.request();
        if (req.method() !== "POST") return route.fallback();
        await admin.request(new URL(req.url()).pathname, { method: "POST", headers: req.headers(), body: req.postData() ?? undefined }, env(db), { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
        await route.abort();
      });
      await page.locator("#lg-schema-save").evaluate((el: any) => el.click());
      await expect.poll(issues, { timeout: 15_000 }).toContain("No answer yet.");
      await page.unroute(post);
      await page.locator("#lg-schema-advanced").evaluate((el: any) => { el.open = true; });
      await expect.poll(() => page.locator("#lg-schema-raw").inputValue(), { timeout: 15_000 }).toContain('"last"');
      await page.locator("#lg-schema-raw-apply").evaluate((el: any) => el.click());
      await page.locator("#lg-schema-save").evaluate((el: any) => el.click());
      await expect.poll(() => page.locator("#lg-payload-meta").innerText(), { timeout: 15_000 }).toBe(`Version in use: ${version + 1}`);
      expect([links(), asked]).toEqual([before, []]);
    } finally {
      page.off("dialog", hear);
      db.prepare("DELETE FROM leadgen_section_answer_maps WHERE section_id = 901").run();
      db.prepare("DELETE FROM leadgen_sections WHERE id = 901").run();
    }
  }, WIDE);

  it.each([390, 1280])("rename one field, delete another and give its name away: the links go with their fields, the lost one is named before and after, at %i", async width => {
    const good = stored(), list = { version: 1, root: { type: "object", children: ["alpha", "beta", "gamma"].map(name => ({ path: name, name, type: "string", source: "answer" })) } };
    db.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json = ? WHERE id = (SELECT MAX(id) FROM leadgen_offer_payload_schemas)").run(JSON.stringify(list));
    db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (900, ?, 'Your home', 'quote_funnel', 'life', 'Home', '{\"components\":[]}')").run(mintPublicId("section"));
    const { id, public_id } = db.prepare("SELECT id, public_id FROM leadgen_offer_payload_schemas ORDER BY id DESC").get() as Obj, offerId = (db.prepare("SELECT id FROM leadgen_offers WHERE public_id = ?").get(offer) as Obj).id;
    ["alpha", "beta", "gamma"].forEach(name => db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id, section_id, question_id, question_key, internal_field, answer_type, offer_id, payload_schema_id, payload_schema_public_id,
      offer_payload_field_path, provider_expected_type, mapping_status, validation_status) VALUES (?, 900, ?, ?, ?, 'string', ?, ?, ?, ?, 'string', 'complete', 'ok')`).run("lgm_" + name, name, "ask_" + name, name, offerId, id, public_id, name));
    const links = () => Object.fromEntries((db.prepare("SELECT question_key AS q, offer_payload_field_path AS f FROM leadgen_section_answer_maps WHERE section_id = 900 ORDER BY id").all() as Obj[]).map(({ q, f }) => [q, f]));
    try {
      await open(width);
      const rename = async (from: string, to: string) => {
        await field(from).evaluate((el: any) => el.click());
        const input = page.locator('#lg-pb-editor [data-pb-field="name"]');
        await input.evaluate((el: any, name) => { el.value = name; for (const type of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(type, { bubbles: true })); }, to);
        await field(to).waitFor({ state: "attached" });
      };
      await page.locator('[data-pb-act="del"][data-pb-act-path="alpha"]').evaluate((el: any) => el.click());
      await expect.poll(issues, { timeout: 15_000 }).toContain("The question “ask_alpha” (Your home) fills “alpha”, which is not in this list. Saving takes that link away.");
      await rename("beta", "alpha");
      await rename("gamma", "delta");
      expect(await issues()).toContain("“ask_alpha”");
      await page.locator("#lg-schema-save").evaluate((el: any) => el.click());
      await expect.poll(issues, { timeout: 15_000 }).toContain("Saved. The question “ask_alpha” (Your home) no longer fills “alpha”: that field was deleted.");
      expect(links()).toEqual({ ask_beta: "alpha", ask_gamma: "delta" });
    } finally {
      db.prepare("DELETE FROM leadgen_sections WHERE id = 900").run();
      db.prepare("DELETE FROM leadgen_section_answer_maps WHERE section_id = 900").run();
      db.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json = ? WHERE id = (SELECT MAX(id) FROM leadgen_offer_payload_schemas)").run(good);
    }
  }, WIDE);

  it.each([390, 1280])("a change and a Type that disagree: the sentence names what doesn't fit, following it keeps the change, at %i", async width => {
    const good = stored(), list = JSON.parse(good) as Obj, count = { path: "price", name: "price", type: "string", source: "answer", transform: [{ kind: "toNumber" }] };
    list.root.children.push(count);
    db.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json = ? WHERE id = (SELECT MAX(id) FROM leadgen_offer_payload_schemas)").run(JSON.stringify(list));
    try {
      await open(width);
      const wrong = "Change before sending makes a number, but the Type is Text";
      await expect.poll(issues, { timeout: 15_000 }).toContain(wrong);
      expect(await issues()).toContain("That sets the Type to Number.");
      // The same problem, read where a test is sent and where the reading of the reply is saved.
      for (const [button, box] of [["#lg-test-run", "#lg-test-schema-errors"], ["#lg-parse-save", "#lg-parse-errors"]] as const) {
        await page.locator(button).evaluate((el: any) => el.click());
        await expect.poll(() => page.locator(box).textContent(), { timeout: 15_000 }).toContain(wrong);
        expect((await page.locator(box).textContent())!).not.toMatch(CODE);
      }
      await page.locator('[data-pb-jump="price"]').first().evaluate((el: any) => el.click());
      const change = page.locator('#lg-pb-editor [data-pb-field="output_format"]');
      await expect.poll(() => change.inputValue()).toBe("toNumber");
      for (const value of ["", "toNumber"]) await change.evaluate((el: any, v) => { el.value = v; el.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true })); }, value);
      await expect.poll(issues, { timeout: 15_000 }).not.toContain(wrong);
      expect(await page.locator('#lg-pb-editor [data-pb-field="type"]').inputValue()).toBe("number");
    } finally { db.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json = ? WHERE id = (SELECT MAX(id) FROM leadgen_offer_payload_schemas)").run(good); }
  }, WIDE);

  it("an answer linked to a question that is gone: the refusal names the offer and says what to do", async () => {
    const section = mintPublicId("section");
    db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, 'Goal', 'quote_funnel', 'life', 'Goal', ?)`)
      .run(section, JSON.stringify({ components: [{ type: "TextBlock", question_id: "q_text", props: { role: "body", text: "Words" } }] }));
    const res = await call(db, "PATCH", "/api/admin/leadgen/sections/" + section, { answer_maps: [{ question_id: "q_gone", offer_id: offer, offer_payload_field_path: "contact.phone" }] });
    expect(res.status).toBe(400);
    expect((res.json.fields as Obj)["answer_maps[0].question_id"]).toBe("The offer “Made-up partner” is still linked to a question that is no longer in this section. " +
      "Bring the question back with Undo, take the link away under Where the answer goes, then delete the question.");
  });
});
