// P05, the theme save fault (S0's answer (2) in REQUESTS, points 1 to 4 of reviews/P05-37dcd597): a colleague gives the
// funnel another saved theme while the section Studio is open. A save there must never change the theme the funnel no
// longer uses, never put the funnel back on it, and must say "Reload".
// The real editor in Chromium, the real routes and database; the second theme exists. The colleague's change is made
// at a known moment: before a chosen request of the page is answered.
import { revealSetting } from "./helpers/dyn-look-style-fields";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TICK = "part-picture-answers/style/tick-on-the-picked-tile";
const TAKES = "part-popup/animation/takes";
const COULD_NOT_LOAD = "These settings could not be loaded. Reload the page to try again.";
// The version check's sentence (record-etag.ts). It becomes "in another tab or by someone else" (REQUESTS line 2723 (3)).
const STALE = /Changed in another window\. Copy your change, reload, then save again\.|in another tab or by someone else|Someone else made changes, so nothing was saved\. Reload and retry|The assigned theme changed\. Reload the page to review it\./;
const TIMEOUT = 400_000;

describe.skipIf(!hasSqlite)("a colleague changes the funnel's theme while its settings are open", () => {
  let editor: Editor, first: string, second: string, A: string, B: string, start: Obj[];
  const asked: string[] = [];
  /** Runs once, right before the page's next request that matches is answered. */
  let at: { method: string; path: RegExp; run: () => unknown } | undefined;
  let refuse: { path: RegExp; how: "lost" | number } | undefined;

  const send = async (method: string, path: string, body?: unknown) => {
    const res = await editor.call(method, path, body);
    if (res.status > 299) throw new Error(`${method} ${path}: ${res.status} ${res.text.slice(0, 300)}`);
    return JSON.parse(res.text) as Obj;
  };
  const stored = (funnel = first): Obj => JSON.parse((editor.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(funnel) as Obj).theme_json);
  const theme = async (id: string): Promise<Obj> => (await send("GET", `/themes/${id}`)).item;
  const assign = (value: Obj, funnel = first) => { editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify(value), funnel); };
  const themeWrites = () => editor.writes.filter(w => /\/themes\/|\/funnels\/[^/]+\/theme$/.test(w.path));
  const row = (id: string) => editor.page.locator(`[data-insp-control="${id}"]`);

  beforeAll(async () => {
    editor = await startEditor();
    editor.page.setDefaultNavigationTimeout(30_000);
    editor.page.on("dialog", d => { asked.push(d.message()); d.accept().catch(() => {}); });
    await editor.page.route("**/api/admin/leadgen/**", async route => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (at && req.method() === at.method && at.path.test(path)) { const { run } = at; at = undefined; await run(); }
      if (refuse?.path.test(path) && req.method() === "GET") {
        return refuse.how === "lost" ? route.abort() : route.fulfill({ status: refuse.how, contentType: "application/json", body: '{"error":"D1_ERROR: no such column"}' });
      }
      return route.fallback();
    });
    first = editor.ids.funnel;
    A = editor.ids.theme;
    const { id: _id, ...rest } = await theme(A);
    B = (await send("POST", "/themes", { ...rest, name: "Theme B" })).item.id;
    second = (await send("POST", `/quotes/${editor.ids.quote}/funnels`, { funnel_name: "Second funnel" })).public_id;
    await send("PUT", `/funnels/${second}/theme`, { theme_json: { theme_id: A } });
    start = editor.db.prepare("SELECT id, theme_json FROM leadgen_funnels").all() as Obj[];
  }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });
  let before: Obj[];
  beforeEach(async () => {
    at = refuse = undefined;
    asked.length = editor.errors.length = 0;
    for (const f of start) editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(f.theme_json, f.id);
    assign({ theme_id: A });
    before = [await theme(A), await theme(B)];
  });
  const themesUnchanged = async () => { expect([await theme(A), await theme(B)], "neither saved theme changed").toEqual(before); };

  /** The section Studio of the first funnel, at a part's own tab. */
  async function studio(entry: string, tab: string) {
    await editor.open(entry, 1280, `${editor.ids.quote}&funnel=${first}`);
    await editor.tab(tab);
    // T115 builds the folds when the look loads. Open the one that owns this setting.
    if (entry === "part-picture-answers") {
      // On Answer card T115 substitutes the part's exact look for the theme
      // shortcut. Select Answer text to expose the original theme toggle.
      const element = editor.page.locator('[data-insp-entry="part-picture-answers"] [data-here-role]');
      await element.selectOption("answer_text");
      await editor.page.locator('[data-insp-entry="part-picture-answers"] [data-here-role]:enabled').waitFor();
      await revealSetting(row(TICK));
    }
    if (entry === "part-popup") await revealSetting(row(TAKES));
  }
  /** Save in the top bar; what the editor says when it could not save everything, "" when it could. */
  async function save(): Promise<string> {
    const error = editor.page.locator("#lg-section-error:visible");
    const all = editor.page.locator("[data-insp-save-all]");
    // The joined editor summarizes owner failures in the bar. Check the
    // precise conflict from the same Save too, before the bar shortens it.
    await editor.page.evaluate(() => {
      const api = (globalThis as any).__LG_INSPECTOR__;
      const saveOwners = api.saveOwners;
      api.saveOwners = async function (...args: any[]) {
        const result = await saveOwners.apply(this, args);
        if (result.failed.length) api.testFailure = result.failed[0];
        return result;
      };
    });
    await editor.page.locator("#lg-section-save").click();
    const saved = editor.page.locator("[data-insp-save-status]:visible").filter({ hasText: /^Saved\.$/ });
    await all.or(error).or(saved).first().waitFor({ timeout: 20_000 });
    if (await all.isVisible()) await all.click();
    await error.or(saved).first().waitFor({ timeout: 20_000 });
    if (await saved.isVisible()) return "";
    const failure = await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.testFailure);
    expect(await error.innerText()).toBe(failure.status === 412
      ? "Changed in another window. Copy your change, reload, then save again."
      : "Section saved. Other changes not saved. Try again.");
    return failure.message;
  }
  /** The row knows its value or its reason; "Loading…" is neither. */
  const loaded = (id: string) => expect.poll(async () => {
    await revealSetting(row(id));
    return await row(id).isVisible() && !/Loading/.test(await row(id).innerText());
  }, { message: id + " has loaded", timeout: 10_000 }).toBe(true);
  const tick = () => row(TICK).locator("input[type=checkbox], [role=switch], button").first();
  const open = async () => { editor.writes.length = 0; await studio("part-picture-answers", "Style"); await loaded(TICK); };

  it("without a change by anyone, a save still reaches the shared theme once, after its question", { timeout: TIMEOUT }, async () => {
    await open();
    await tick().click();
    expect(await save()).toBe("");
    expect(themeWrites().map(w => w.method + " " + w.path.replace(/.*leadgen/, ""))).toEqual([`PATCH /themes/${A}`]);
    expect((await theme(A)).dyn.card_look.selected_tick ?? false, "the tick is off in the theme now").toBe(false);
    expect(asked.join()).toContain("This theme is used by 2 funnels");
    expect(stored()).toEqual({ theme_id: A });
    await send("PATCH", `/themes/${A}`, { dyn: { card_look: before[0]!.dyn.card_look } });
  });

  it("A to B after the rows opened: the save is refused, A and B stay as they are", { timeout: TIMEOUT }, async () => {
    await open();
    assign({ theme_id: B });
    await tick().click();
    expect(await save()).toContain("The assigned theme changed. Reload the page to review it");
    expect(themeWrites()).toEqual([]);
    await themesUnchanged();
    expect(stored()).toEqual({ theme_id: B });
  });

  it("the same for a setting this funnel keeps for itself", { timeout: TIMEOUT }, async () => {
    assign({ theme_id: A, dyn: { card_look: { selected_tick: true, label: "band" } } });
    await open();
    assign({ theme_id: B });
    await tick().click();
    expect(await save()).toContain("The assigned theme changed. Reload the page to review it");
    expect(themeWrites()).toEqual([]);
    await themesUnchanged();
    expect(stored()).toEqual({ theme_id: B });
  });

  it("a colleague gives the funnel its own value after the rows opened: refused, the shared theme stays", { timeout: TIMEOUT }, async () => {
    await open();
    assign({ theme_id: A, dyn: { card_look: { label: "band" } } });
    await tick().click();
    expect(await save()).toContain("This funnel has its own value for this setting now. Reload the page to review it");
    expect(themeWrites()).toEqual([]);
    await themesUnchanged();
  });

  it("A to B between the two reads: B's own values are not laid on theme A", { timeout: TIMEOUT }, async () => {
    at = { method: "GET", path: /\/funnels\/[^/]+\/theme$/, run: () => assign({ theme_id: B, dyn: { popups: { takes: 1.5 } } }) };
    await studio("part-popup", "Animation");
    await loaded(TAKES);
    expect(at, "the page read the funnel's own theme settings").toBeUndefined();
    expect(before[0]!.dyn.popups.takes, "theme A's own value").toBe(0.3);
    await expect.poll(() => row(TAKES).locator("input").first().inputValue(), { timeout: 5_000 }).toBe("0.3");
  });

  it("A to B exactly between the check and the save: refused by the version, the funnel is not put back on A", { timeout: TIMEOUT }, async () => {
    assign({ theme_id: A, dyn: { card_look: { selected_tick: true, label: "band" } } });
    await open();
    at = { method: "PUT", path: /\/funnels\/[^/]+\/theme$/, run: () => assign({ theme_id: B }) };
    await tick().click();
    expect(await save()).toMatch(STALE);
    expect(at, "the page did send its save").toBeUndefined();
    expect(stored()).toEqual({ theme_id: B });
    await themesUnchanged();
  });

  it("two saves one after the other of a value this funnel keeps both land", { timeout: TIMEOUT }, async () => {
    assign({ theme_id: A, dyn: { popups: { takes: 0.8 } } });
    const takes = row(TAKES).locator("input").first();
    for (const value of ["0.9", "1.1"]) {
      await studio("part-popup", "Animation");
      await loaded(TAKES);
      await takes.fill(value);
      await takes.blur();
      expect(await save()).toBe("");
      expect(stored().dyn.popups.takes).toBe(Number(value));
    }
    await themesUnchanged();
  });

  async function useForFunnel(entry: string) {
    const box = row(entry + "/style/look-for-the-whole-funnel");
    await revealSetting(box);
    // The toast widget dispatches by caption. Both buttons keep this accessible name in Studio.
    await box.getByRole("button", { name: "Use for whole funnel", exact: true }).click();
    const dialog = editor.page.locator("dialog.studio-confirm:visible");
    expect(await dialog.locator("b").innerText()).toMatch(/^Use this look for every /);
    await dialog.getByRole("button", { name: "Use", exact: true }).click();
  }
  it.each(["part-button", "part-answer-toast"])("%s, Use for whole funnel: A to B exactly before it is stored puts nothing back", { timeout: TIMEOUT }, async entry => {
    await studio(entry, "Style");
    // This toast has no look of its own yet, and the press gives the whole funnel only a saved look (T334).
    if (entry === "part-answer-toast") {
      await editor.page.locator('[data-r6-toast-look="solid"]:visible').first().click();
      await editor.save();
      await studio(entry, "Style");
    }
    at = { method: "PUT", path: /\/funnels\/[^/]+\/theme$/, run: () => assign({ theme_id: B }) };
    await useForFunnel(entry);
    await expect.poll(() => at, { message: "the page sent its save", timeout: 8_000 }).toBeUndefined();
    await expect.poll(() => editor.page.locator("body").innerText(), { timeout: 5_000 }).toMatch(STALE);
    expect(stored()).toEqual({ theme_id: B });
    await themesUnchanged();
  });

  it("a funnel without a saved theme gets one: a save does not take it away again", { timeout: TIMEOUT }, async () => {
    assign({ typography: { size: "m" }, dyn: { card_look: before[0]!.dyn.card_look } });
    await open();
    assign({ theme_id: B });
    await tick().click();
    expect(await save()).toContain("The assigned theme changed. Reload the page to review it");
    expect(themeWrites()).toEqual([]);
    expect(stored()).toEqual({ theme_id: B });
    await themesUnchanged();
  });

  it("the same, with Use for whole funnel: the look stands beside the new theme", { timeout: TIMEOUT }, async () => {
    assign({ typography: { size: "m" } });
    await studio("part-button", "Style");
    assign({ theme_id: B });
    await useForFunnel("part-button");
    await expect.poll(() => editor.page.locator("body").innerText(), { timeout: 5_000 }).toContain("Saved as the funnel default");
    // The button's own look, at the places a saved theme keeps it.
    expect(stored()).toEqual({ theme_id: B, button_style: { fill: "outline" }, button_defaults: { background_role: "surface_wash" } });
    await themesUnchanged();
  });

  it.each([["the server does not know it", 404 as const], ["the server answers with an error", 500 as const], ["no answer comes at all", "lost" as const]])(
    "the funnel's own settings can't be read, %s: the theme rows are locked and say why", { timeout: TIMEOUT }, async (_name, how) => {
      refuse = { path: /\/funnels\/[^/]+\/theme$/, how };
      await open();
      await expect.poll(() => row(TICK).innerText(), { timeout: 5_000 }).toContain(COULD_NOT_LOAD);
      expect(await row(TICK).innerText()).not.toMatch(/D1_ERROR|Failed to fetch/);
      expect(await tick().isDisabled()).toBe(true);
      expect(await row(TICK).getAttribute("aria-disabled")).toBe("true");
      // Only the theme's rows wait for that read.
      expect(await editor.page.locator('[data-insp-entry="part-picture-answers"] [data-insp-control]:not([aria-disabled]) :is(input, select, button):visible:enabled').count()).toBeGreaterThan(0);
    });
});
