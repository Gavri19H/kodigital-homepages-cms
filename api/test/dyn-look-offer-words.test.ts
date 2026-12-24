// R3-03, second half. The lead offer's fields, its test and the reading of the reply speak the approved design's words (catalogue
// scr-lead-offer): a person reads no JSON, schema, transform or check code. What is stored and what is sent stay byte for byte.
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { PAYLOAD_SCHEMA_ERROR_HINTS } from "../src/admin/leadgen/ui-payload-builder";
import { buildPayload } from "../src/leadgen/payload";
import { mintPublicId } from "../src/leadgen/ids";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const ORIGIN = "https://editor.invalid", OFFERS = "/api/admin/leadgen/offers", WIDE = 120_000;
/** Words of the code that no sentence of this screen needs. */
const CODE = /\b(JSON|schema|payload|transform|macro|runtime|persisted|immutable|enum|boolean|carrier_parse_json|REDACTED|dry[ -]run|internal_field|value_map|canonical|Offers tab)\b/i;
const FIELDS = { version: 1, root: { type: "object", children: [
  { path: "contact", name: "contact", type: "object", source: "static", value: {} },
  { path: "contact.phone", name: "phone", label: "Phone", type: "string", source: "answer", transform: [{ kind: "formatPhoneE164" }], fallback: "none" },
  { path: "contact.homeowner", name: "homeowner", type: "string", source: "answer", value_map: { yes: "Y", no: "N" }, fallback: "N" },
  { path: "count", name: "count", type: "number", source: "static", value: 2 },
] } };
/** Written by hand from the fields above and the answers below; never from what the code gives. */
const SENT = '{"contact":{"phone":"+17078493710","homeowner":"Y"},"count":2}';

describe.skipIf(!hasSqlite)("the words of a lead offer", () => {
  let db: SqliteDb, offer: string, browser: Browser, page: Page;
  const stored = () => (db.prepare("SELECT schema_json FROM leadgen_offer_payload_schemas ORDER BY id DESC LIMIT 1").get() as Obj).schema_json as string;
  const send = (schema: unknown) => JSON.stringify(buildPayload(schema as never, { answers: { phone: "7078493710", home: "yes" },
    answer_bindings: { "contact.phone": [{ internal_field: "phone" }], "contact.homeowner": [{ internal_field: "home" }] } } as never));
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
  const field = (name: string) => page.locator('#lg-pb-tree [role="treeitem"]').filter({ hasText: name }).last();

  it("what stands beside a problem is a plain sentence", () => {
    expect(Object.entries(PAYLOAD_SCHEMA_ERROR_HINTS).filter(([, says]) => CODE.test(says))).toEqual([]);
  });

  it("a stored list of fields sends the same bytes as before", () => {
    expect(JSON.parse(stored())).toEqual(FIELDS);
    expect(send(JSON.parse(stored()))).toBe(SENT);
  });

  it.each([390, 1280])("no code language on the screen, a group is called a group, and a new version stores the same, at %i", async width => {
    await open(width);
    const before = stored();
    await field("contact").first().evaluate((el: any) => el.click());
    const type = page.locator('#lg-pb-editor [data-pb-field="type"]');
    await expect.poll(() => type.count()).toBe(1);
    expect(await type.locator("option:not([data-legacy-only])").allInnerTexts()).toEqual(["Text", "Number", "Yes or no", "Date", "Group of fields", "List"]);
    expect(await type.inputValue()).toBe("object");
    const read = await sentences();
    expect(read.length).toBeGreaterThan(60);
    expect(read.filter(text => CODE.test(text))).toEqual([]);
    const saved = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/payload-schemas"));
    await page.locator("#lg-schema-save").evaluate((el: any) => el.click());
    expect((await saved).status()).toBe(201);
    expect(stored()).toBe(before);
    expect(send(JSON.parse(stored()))).toBe(SENT);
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
