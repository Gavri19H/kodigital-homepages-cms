// An emptied number box of the funnel's settings (REQUESTS 3071, 3083, 3090): the page said "Saved." and the old number
// stayed. Now emptying takes the stored number away, and all is as before it was typed; a number that must be there is
// refused with a sentence. EVERY number box of the settings screens is walked, so a new one that forgets this is red.
// The real quote editor in Chromium, the real routes and database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { THEME_SCREEN_ENTRIES } from "../src/admin/leadgen/inspector/screen-host";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec/index";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 900_000;
/** The page needs this one: what it says instead of "Saved.". */
const FLOW_DAYS = "fn-visits/progress/keep-progress-for";
const NEEDED: Record<string, RegExp> = { [FLOW_DAYS]: /^Choose 1 to 365 whole days\.$/ };
/** Belongs to a saved theme; a funnel without one refuses it when it is typed. */
const SAVED_ONLY = "theme-fonts/sizes/body-text-size-exact";
/** A list to pick from, with "Theme default" as its first line. */
const LISTS = new Set(["theme-fonts/sizes/heading-size-exact"]);
const BOXES = SPEC_FILES.flatMap(file => Object.entries(file.bindings)).flatMap(([id, b]) =>
  /^(theme-|part-defaults\/|fn-)/.test(id) && b.kind === "scalar" && b.number && !b.valueMap && !LISTS.has(id) ? [{ id, path: b.path, number: b.number, owner: b.owner }] : []);

/** T127: the page's elements and Progress have their settings in Templates > Layout, saved by the top Save. */
const IN_LAYOUT: Record<string, [string, string]> = {
  "theme-frame/background/content-area/side-margin-on-phones": ["background", "mobile.side_margin_px"],
  "theme-frame/background/content-area/width-on-desktop": ["background", "section_slot.max_width_px"],
  "theme-header/header/header-row-height": ["logo", "header.row_height_px"],
};
const element = (id: string) => IN_LAYOUT[id]?.[0] ?? (/^theme-(progress|header)\//.test(id) ? "progress" : undefined);

/** Every stored value by its place: "funnels.0.theme_json.dyn.popups.backdrop". */
const leaves = (v: unknown, at = ""): [string, unknown][] => v === null || typeof v !== "object" ? [[at, v]] :
  Object.entries(v).flatMap(([k, x]) => leaves(x, at ? `${at}.${k}` : k));
const changed = (a: Obj, b: Obj) => {
  const was = new Map(leaves(a)), is = new Map(leaves(b));
  return Object.fromEntries([...new Set([...was.keys(), ...is.keys()])].filter(k => was.get(k) !== is.get(k)).map(k => [k, [was.get(k), is.get(k)]]));
};

describe.skipIf(!hasSqlite)("an emptied number box of the funnel's settings", () => {
  let editor: Editor, start: string;
  const asked: string[] = [];
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.setDefaultNavigationTimeout(30_000);
    editor.page.on("dialog", d => { asked.push(d.message()); d.accept().catch(() => {}); });
    start = (editor.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(editor.ids.funnel) as Obj).theme_json;
  }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });

  /** Everything the settings screens can write. */
  async function stored(): Promise<Obj> {
    const rows = (sql: string) => (editor.db.prepare(sql).all() as Obj[]).map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, /json/.test(k) && v ? JSON.parse(v) : v])));
    const { updated_at: _at, ...theme } = JSON.parse((await editor.call("GET", `/themes/${editor.ids.theme}`)).text).item as Obj;
    return {
      theme, funnels: rows("SELECT id, theme_json, frame_config_json FROM leadgen_funnels ORDER BY id"),
      frames: rows("SELECT id, frame_json FROM leadgen_frame_templates ORDER BY id"),
      areas: rows("SELECT quote_id, area, json FROM leadgen_dyn_quote_settings ORDER BY quote_id, area"),
    };
  }
  const box = (id: string) => editor.page.locator(IN_LAYOUT[id] ? `[data-tplbox-panel="${IN_LAYOUT[id]![0]}"] input[data-frame-key="${IN_LAYOUT[id]![1]}"]` : `[data-insp-control="${id}"] input[data-insp-input]`);
  /** Opens the settings afresh at the box's screen; what the box holds. */
  const quotePage = () => `/quotes/${editor.ids.quote}/edit?funnel=${editor.ids.funnel}`;
  async function shows(id: string, at = quotePage()): Promise<string> {
    const { page } = editor;
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto("about:blank");
    await page.goto("https://studio.test/admin/leadgen" + at);
    if (element(id)) {
      await page.locator('[data-tab="templates"]').first().evaluate(el => (el as any).click());
      await page.locator(`[data-tplbox-pick="${element(id)}"]`).evaluate(el => (el as any).click());
    } else await page.locator(`[data-insp-screen="${id.split("/")[0]}"]`).first().evaluate(el => (el as any).click());
    await box(id).waitFor({ state: "attached" });
    await expect.poll(async () => await box(id).isEnabled() && (IN_LAYOUT[id] ? true : !/Loading/.test(await page.locator(`[data-insp-control="${id}"]`).innerText())), { timeout: 10_000, message: id + " can be typed into" }).toBe(true);
    return box(id).inputValue();
  }
  /** Types into the box and saves; what the page says. */
  async function put(id: string, value: string, at = quotePage()): Promise<string> {
    const { page } = editor, field = box(id);
    await shows(id, at);
    // Its tab and its fold are opened, whichever they are.
    for (const tab of await page.locator(`[data-insp-entry="${element(id) === "progress" ? "theme-progress" : id.split("/")[0]}"] [data-insp-tab-btn]`).all()) {
      if (await box(id).isVisible()) break;
      await tab.evaluate(el => (el as any).click());
      await field.evaluate(el => { for (let d = (el as any).closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
    }
    await box(id).fill(value);
    await box(id).blur();
    const flow = id === FLOW_DAYS;
    const save = page.locator(flow ? "[data-l12-save]:visible" : element(id) ? "#lg-variant-save" : "[data-insp-host-save]:visible").first();
    await expect.poll(async () => await save.isVisible() && await save.isEnabled(), { message: `${id} set to "${value}" can be saved` }).toBe(true);
    await save.click();
    const said = page.locator(flow ? "[data-l12-status]:visible" : element(id) ? "#lg-quote-ok:visible, #lg-quote-error:visible" : "[data-insp-host-status]:visible").first();
    await said.waitFor({ timeout: 20_000 });
    if (value === "") expect(await box(id).inputValue(), id).toBe("");
    return (await said.innerText()).trim();
  }

  it("knows every number box", () => {
    expect(BOXES.length).toBeGreaterThanOrEqual(26);
    expect(Object.keys(NEEDED).filter(id => !BOXES.some(b => b.id === id))).toEqual([]);
  });

  describe.each([["with a saved theme", () => start], ["with its own theme", () => JSON.stringify({ version: 1 })]] as [string, () => string][])("a funnel %s", (_name, theme) => {
    it.each(BOXES.map(box => [box.id, box] as const))("%s", { timeout: TIMEOUT }, async (id, { number }) => {
      editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(theme(), editor.ids.funnel);
      expect((await editor.call("PUT", `/dyn/l12/flow?quote_id=${editor.ids.quote}`, { v: 1, remember: { days: 30 } })).status).toBe(200);
      const typed = Math.min(number.max ?? Infinity, (number.min ?? 0) + 9), start = await stored();
      const first = await put(id, String(typed));
      if (id === SAVED_ONLY && !JSON.parse(theme()).theme_id) return expect(first).toMatch(/^Could not save/);
      // The top Save also counts what still has to be checked before a launch.
      element(id) ? expect(first, "typed").toMatch(/^Saved\./) : expect(first, "typed").toBe(id === FLOW_DAYS ? "Saved" : "Saved.");
      const full = await stored();
      // A width is a size with its unit ("329px"), every other one the bare number.
      const isTyped = (v: unknown) => v === typed || v === `${typed}px`;
      const holds = Object.entries(changed(start, full)).filter(([, [, v]]) => isTyped(v)).map(([at]) => at);
      expect(holds, `the number is stored once; changed: ${JSON.stringify(changed(start, full)).slice(0, 600)}`).toHaveLength(1);
      const said = await put(id, ""), now = changed(full, await stored());
      if (NEEDED[id]) {
        expect(said).toMatch(NEEDED[id]!);
        expect(said).not.toMatch(/^Saved|[{}]|Validation failed/);
        expect(now, "the number stays").toEqual({});
        return expect(await shows(id), "the number after reload").toBe(String(typed));
      }
      element(id) ? expect(said).toMatch(/^Saved\./) : expect(said).toBe("Saved.");
      // The number is gone. Beside it a funnel can only drop its own copies of what its saved theme says anyway.
      const shared = new Map(leaves(full.theme)), of = (at: string) => shared.get(at.replace(/^funnels\.\d+\.theme_json\./, ""));
      const { [holds[0]!]: gone, ...rest } = now;
      expect(isTyped(gone?.[0]), `${gone?.[0]} is the number typed`).toBe(true);
      expect([undefined, of(holds[0]!)]).toContain(gone?.[1]);
      expect(Object.entries(rest).filter(([at, [was, is]]) => is !== undefined || was !== of(at)), "nothing else changes").toEqual([]);
      expect(await shows(id), "the box afterwards").not.toBe(String(typed));
    });
  });

  // The Themes page saves the same boxes through its own code (screen-host.ts savedThemeProviderScript).
  describe("on the Themes page, as the only setting of the theme", () => {
    const screens = new Set<string>(THEME_SCREEN_ENTRIES);
    it.each(BOXES.filter(b => b.owner === "theme" && screens.has(b.id.split("/")[0]!)).map(box => [box.id, box] as const))("%s", { timeout: TIMEOUT }, async (id, { number }) => {
      const at = `/themes?theme=${editor.ids.theme}`, was = (await stored()).theme;
      const bare = { dyn: Object.fromEntries(Object.keys(was.dyn ?? {}).map(group => [group, null])) };
      expect((await editor.call("PATCH", `/themes/${editor.ids.theme}`, bare)).status).toBe(200);
      const start = await stored(), typed = Math.min(number.max ?? Infinity, (number.min ?? 0) + 9);
      expect(start.theme.dyn ?? {}).toEqual({});
      expect(await put(id, String(typed), at), "typed").toBe("Saved.");
      const full = await stored();
      expect(Object.values(changed(start, full)).map(([, v]: any) => v)).toEqual([typed]);
      const said = await put(id, "", at);
      if (id === SAVED_ONLY) {
        // A saved theme always has its body size: the server's own sentence, and the number stays.
        expect(said).toMatch(/^Could not save: /);
        expect(said).not.toMatch(/Validation failed|[{}]/);
        return expect(await stored()).toEqual(full);
      }
      expect(said).toBe("Saved.");
      expect(leaves((await stored()).theme).filter(([, v]) => v === typed), "the number is gone").toEqual([]);
      expect(await shows(id, at), "the box afterwards").not.toBe(String(typed));
    });
  });
});
