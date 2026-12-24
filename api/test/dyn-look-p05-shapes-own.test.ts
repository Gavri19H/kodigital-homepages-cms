// P05 (TA1): the quote editor's Part defaults, Shapes. An exact corner size typed there belongs to this funnel: it is stored on
// the funnel, stands there after a reload and is drawn on its page. The saved theme and a second funnel on that theme stay.
// fbc-8b-07b-shapes.test.ts opens the same rows outside the quote editor, where a change still goes to the saved theme.
import { describe, expect, it } from "vitest";
import { THEME_SHAPE_RADIUS_VAR } from "../src/public/leadgen/designs/theme";
import { todayRenderer } from "./helpers/dyn-look-base";
import { startEditor, type Obj } from "./helpers/dyn-look-p05-editor";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const EXACT = "part-defaults/shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px";

describe.skipIf(!hasSqlite)("Part defaults, Shapes, in the quote editor", () => {
  it("an exact corner size changes this funnel only, and is there after a reload", async () => {
    const editor = await startEditor(), { page, ids } = editor, A = ids.funnel;
    try {
      const sql = (text: string, ...args: (string | number)[]) => editor.db.prepare(text).all(...args) as Obj[];
      const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
        const res = await editor.call(method, path, body);
        if (res.status > 299) throw new Error(`SETUP (not a red): ${method} ${path} ${res.status} ${res.text.slice(0, 400)}`);
        return JSON.parse(res.text) as Obj;
      };
      const own = (funnel: string): Obj => JSON.parse(sql("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?", funnel)[0]!.theme_json ?? "{}");
      const theme = async (): Promise<Obj> => (await send("GET", `/themes/${ids.theme}`)).item;
      const pageOf = async (funnel: string) => {
        const today = await todayRenderer(), one = sql("SELECT * FROM leadgen_funnels WHERE public_id = ?", funnel)[0]!;
        const input = await today.resolve(env(editor.db).DB, { site_id: "p05", quote_id: one.quote_id, enabled: 1, settings_overrides_json: null }, one,
          sql("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? ORDER BY id", one.id)[0]!);
        return today.page(input as never, await theme());
      };
      /** The corner size a visitor page sets for its parts. */
      const corner = (html: string) => new RegExp(`${THEME_SHAPE_RADIUS_VAR}\\s*:\\s*([^;}"]+)`).exec(html)?.[1]?.trim();
      /** The exact corner size as a person finds it, on a freshly loaded editor. */
      const field = async (funnel: string) => {
        await page.goto(`https://studio.test/admin/leadgen/quotes/${ids.quote}/edit?funnel=${funnel}`);
        await page.locator('[data-insp-screen="part-defaults"]').first().evaluate(el => (el as unknown as { click(): void }).click());
        await page.locator('[data-insp-entry="part-defaults"] [data-insp-tab-btn="Shapes"]').first().evaluate(el => (el as unknown as { click(): void }).click());
        const input = page.locator(`[data-insp-control="${EXACT}"] input`).first();
        await expect.poll(() => input.isEnabled(), { message: "the exact corner size can be typed", timeout: 10_000 }).toBe(true);
        expect(await input.isVisible(), "the exact corner size is on the screen").toBe(true);
        return input;
      };

      // Funnel B: the same quote and the same saved theme.
      const made = await send("POST", `/quotes/${ids.quote}/funnels`, { funnel_name: "Second funnel" }), B: string = made.public_id;
      const { token } = await send("GET", `/dyn/looks-move/${B}/compare`);
      await send("POST", `/dyn/looks-move/${B}`, { token });
      await send("PUT", `/funnels/${B}/theme`, { theme_json: { theme_id: ids.theme } });
      await send("PUT", `/variants/${made.variants[0].public_id}`, { pages: [{ name: "button", slots: [{ kind: "fixed", section_id: ids.sections["part-button"] }] }] });

      const T = await theme(), a = own(A), b = JSON.stringify(own(B)), pageB = await pageOf(B);
      expect([T.dyn?.shape?.radius_px, a.theme_id, a.dyn?.shape, own(B).theme_id], "SETUP: both funnels take 12 from the saved theme").toEqual([12, ids.theme, undefined, ids.theme]);
      expect([corner(await pageOf(A)), corner(pageB)], "SETUP: and draw it").toEqual(["12px", "12px"]);
      expect(await pageOf(B) === pageB, "SETUP: two drawings of funnel B are the same").toBe(true);

      let input = await field(A);
      expect(await input.inputValue(), "the row shows what the funnel draws").toBe("12");
      const sent = editor.writes.length;
      await input.fill("12.5");
      await input.blur();
      await page.locator("[data-insp-host-save]:visible").first().click();
      await expect.poll(() => own(A).dyn?.shape?.radius_px, { message: "the save reaches funnel A", timeout: 10_000 }).toBe(12.5);
      await page.waitForTimeout(1_000); // a second write, if there is one

      expect.soft(own(A), "funnel A takes the new size and nothing else").toEqual({ ...a, dyn: { ...a.dyn, shape: { ...T.dyn.shape, radius_px: 12.5 } } });
      expect.soft(editor.writes.slice(sent).filter(w => w.path.includes("/themes/")).map(w => `${w.method} ${w.path}`), "nothing is sent to the saved theme").toEqual([]);
      expect.soft(await theme(), "the saved theme's whole record").toEqual(T);
      expect.soft(JSON.stringify(own(B)), "funnel B's own record").toBe(b);
      expect.soft(corner(await pageOf(A)), "funnel A's page draws it").toBe("12.5px");
      expect.soft(await pageOf(B) === pageB, "funnel B's page is the same").toBe(true);
      input = await field(A);
      expect.soft(await input.inputValue(), "funnel A after a reload").toBe("12.5");
      input = await field(B);
      expect.soft(await input.inputValue(), "funnel B in the editor").toBe("12");
    } finally { await editor.stop(); }
  }, 300_000);
});
