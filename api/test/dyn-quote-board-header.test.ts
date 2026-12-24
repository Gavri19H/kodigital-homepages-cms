// R8-017: the funnel's name, Activity and Verticals are changed inside the settings panel of the Board, stored by the top Save,
// and there after a load. In the real editor in Chromium at 390 and 1280.
import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { launch, quoteEditor, type Obj, type QuoteEditor } from "./helpers/quote-editor-page";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const at = (row: string) => `[data-insp-control="fn-board/name-and-activity/${row}"]`;
let browser: Browser, editor: QuoteEditor;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("name, Activity and Verticals in the panel, at %i", width => {
  beforeAll(async () => { browser = await launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => {
    editor = await quoteEditor(browser, width);
    // The CMS lists the verticals that something uses: without a second one there is nothing to change to.
    await editor.send("POST", "/sections", { section_name: "Harbour tour", activity: "quote_funnel", vertical: "travel", headline_text: "Harbour tour", status: "active",
      content_json: { components: [{ type: "ContinueButton", question_id: "q_go", props: { label: "Go" } }] } });
    await panel();
  });
  afterEach(async () => { await editor?.stop(); });

  const panel = async () => {
    await editor.open();
    await editor.page.locator('[data-insp-entry="fn-board"] [data-insp-tab-btn="Name and activity"]').click();
    await expect.poll(() => name().inputValue(), { message: "the panel has read the funnel" }).not.toBe("");
  };
  const name = () => editor.page.locator(at("name") + " input").first();
  const activity = () => editor.page.locator(at("activity") + " select").first();
  const newActivity = () => editor.page.locator(at("activity") + " input").first();
  const vertical = (word: string) => editor.page.locator(at("verticals")).getByRole("button", { name: word, exact: true });
  const picked = () => editor.page.locator(at("verticals") + " button[aria-pressed=true]").allInnerTexts();
  const stored = () => {
    const row = editor.db.prepare("SELECT quote_name, activity, verticals_json, status FROM leadgen_quotes").get() as Obj;
    return { ...row, verticals_json: JSON.parse(row.verticals_json) as string[] } as Obj;
  };
  /** Another vertical of the CMS's own list. */
  const other = async () => (await editor.page.locator(at("verticals") + " button[aria-pressed=false]").first().innerText()).trim();

  it("all three changed, saved and loaded again; then changed a second time", async () => {
    const word = await other();
    await name().fill("Lagoon quote");
    await activity().selectOption({ label: "+ New activity" });
    await newActivity().fill("harbour_walk");
    await vertical(word).click();
    expect(stored(), "nothing before Save").toMatchObject({ quote_name: "Harbour quote", activity: "quote_funnel" });
    expect(await editor.save()).toEqual({ ok: "Saved.", error: "" });
    expect(stored()).toEqual({ quote_name: "Lagoon quote", activity: "harbour_walk", verticals_json: ["finance", word], status: "draft" });
    expect(await editor.page.locator("#lg-quote-title").innerText(), "the top bar follows").toBe("Lagoon quote");
    expect(await editor.asksToStay()).toBe(false);

    await name().fill("Lagoon quote, spring");
    await vertical("finance").click();
    expect(await editor.save()).toEqual({ ok: "Saved.", error: "" });
    await panel();
    expect([await name().inputValue(), await activity().inputValue(), await picked()]).toEqual(["Lagoon quote, spring", "harbour_walk", [word]]);
    expect(stored()).toEqual({ quote_name: "Lagoon quote, spring", activity: "harbour_walk", verticals_json: [word], status: "draft" });
    const before = editor.writes.length;
    await editor.save();
    expect(editor.writes.length, "nothing changed, nothing sent").toBe(before);
    expect(editor.errors).toEqual([]);
  }, 90_000);

  it.each([
    ["the name", () => name().fill("   "), "Funnel name cannot be empty"],
    ["the last vertical", () => vertical("finance").click(), "At least one vertical is required"],
  ] as const)("%s emptied: refused with its reason, nothing stored; filled in again it is saved", async (_what, empty, why) => {
    const before = stored();
    await empty();
    const answer = await editor.save();
    expect([answer.ok, answer.error]).toEqual(["", expect.stringContaining(why)]);
    expect(stored()).toEqual(before);
    await name().fill("Lagoon quote");
    if (!(await picked()).length) await vertical("finance").click();
    expect(await editor.save()).toEqual({ ok: "Saved.", error: "" });
    expect(stored()).toEqual({ ...before, quote_name: "Lagoon quote" });
  }, 90_000);

  it("the same field changed in another window: refused aloud, the other value stands and the typed one stays in the field", async () => {
    await editor.send("PATCH", `/quotes/${editor.quote.public_id}`, { quote_name: "Theirs" });
    await name().fill("Mine");
    const answer = await editor.save();
    expect([answer.ok, answer.error]).toEqual(["", expect.stringContaining("The funnel setting changed. Reload before saving.")]);
    expect([stored().quote_name, await name().inputValue()]).toEqual(["Theirs", "Mine"]);
  }, 90_000);

  it("a neighbour changed in another window keeps its value", async () => {
    await editor.send("PATCH", `/quotes/${editor.quote.public_id}`, { activity: "harbour_walk" });
    await name().fill("Mine");
    expect(await editor.save()).toEqual({ ok: "Saved.", error: "" });
    expect(stored()).toEqual({ quote_name: "Mine", activity: "harbour_walk", verticals_json: ["finance"], status: "draft" });
  }, 90_000);

  it("no answer from the server: never Saved, the typed name stays and the next press stores it", async () => {
    await name().fill("Lagoon quote");
    editor.hold = route => route.abort();
    const answer = await editor.save();
    expect(answer.ok).toBe("");
    expect(answer.error).not.toBe("");
    expect([stored().quote_name, await name().inputValue()]).toEqual(["Harbour quote", "Lagoon quote"]);
    editor.hold = null;
    expect(await editor.save()).toEqual({ ok: "Saved.", error: "" });
    expect(stored().quote_name).toBe("Lagoon quote");
  }, 90_000);
});
