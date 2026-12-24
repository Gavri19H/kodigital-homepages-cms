// "Show the header: Off" and "Alignment" pressed in the real editor on a funnel that follows a saved theme with values of its own for
// computers (S0, 24 December): saved, loaded again, and seen on the visitor's page at 390 and 1280.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBoth, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";

const EDITOR = "https://editor.invalid/admin/leadgen", QUOTE = "lgq_" + "61".padStart(26, "0"), HEADER = "theme-header/header/";
const THEME = { roles: { brand_primary: "#1D4ED8", accent: "#0EA5E9", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#111827", success: "#15803D", error: "#B91C1C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
let both: Both, id: string, plain: string;
beforeAll(async () => {
  both = await startBoth();
  id = await both.theme({ name: "Header", ...THEME, looks: { header_row: { "box.visible": true, "box.visible@desktop": true, "place.content_align@desktop": "right" } } });
  plain = await both.theme({ name: "No header look", ...THEME });
}, 120_000);
afterAll(async () => { await both?.stop(); });

const store = (header: Obj, looks?: Obj, theme = id) => both.db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ? WHERE public_id = ?")
  .run(JSON.stringify({ engine: "dyn", theme_id: theme, ...(looks && { looks }) }), JSON.stringify({ version: 1, header: { brand_name_mode: "show", ...header } }), FUNNEL);
const looks = () => JSON.parse((both.db.prepare("SELECT theme_json AS t FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj).t).looks;
/** null = no header to be seen; else where its content stands in it: 0 at the left end, 1 at the right end. */
const header = async (width: (typeof WIDTHS)[number]) => (await both.measure("page", width, () => {
  const w = globalThis as any, band = w.document.querySelector(".lg-frame-header"), inner = band?.querySelector(".lg-header-inner");
  if (!inner || !band.getClientRects().length || !inner.getClientRects().length) return { place: null };
  const range = w.document.createRange(); range.selectNodeContents(inner);
  const words = range.getBoundingClientRect(), all = band.getBoundingClientRect();
  const left = words.left - all.left, right = all.right - words.right;
  return { place: Math.round(100 * left / Math.max(1, left + right)) / 100 };
}, undefined)).place;
const seen = async () => ({ 390: await header(390), 1280: await header(1280) });
/** Where the same setting puts the content under a theme that says nothing about the header. */
const alone = async (logo_align: string) => { store({ logo_align }, undefined, plain); return seen(); };

const box = (name: string) => both.editor.locator(`[data-insp-control="${HEADER}${name}"]`).first();
async function open(width: number) {
  const { editor } = both;
  await editor.setViewportSize({ width, height: 1000 });
  await editor.goto("about:blank");
  await editor.goto(`${EDITOR}/quotes/${QUOTE}/edit#tab=templates`);
  await editor.waitForLoadState("networkidle");
  await expect.poll(async () => {
    await editor.locator('[data-insp-screen="theme-header"]').first().evaluate((e: any) => e.click());
    return box("show-the-header").evaluate((e: any) => !!e.closest("[data-insp-entry]:not([hidden])"));
  }, { timeout: 15_000 }).toBe(true);
}
const shows = () => box("show-the-header").locator("input").first().isChecked();
const aligned = () => box("alignment").locator('[aria-pressed="true"]').first().getAttribute("data-insp-option");
async function save() {
  const { editor } = both, sent = editor.waitForResponse(r => ["PATCH", "PUT"].includes(r.request().method()) && /\/frame$/.test(new URL(r.url()).pathname));
  await editor.locator("[data-insp-host-save]").first().evaluate((e: any) => e.click());
  const res = await sent;
  expect(res.status(), (await res.text().catch(() => "")).slice(0, 300)).toBe(200);
  await editor.waitForLoadState("networkidle");
}

describe.each(WIDTHS)("in the editor at %i", width => {
  it("Off is off on phones and computers, also after loading again; On again brings the header back", async () => {
    store({});
    const before = await seen();
    expect([before[390] !== null, before[1280] !== null]).toEqual([true, true]);
    await open(width);
    await box("show-the-header").locator("input").first().evaluate((e: any) => { if (e.checked) e.click(); });
    await save();
    expect(looks()).toEqual({ header_row: { "box.visible": false } });
    expect(await seen()).toEqual({ 390: null, 1280: null });
    await open(width);
    expect(await shows()).toBe(false);
    await box("show-the-header").locator("input").first().evaluate((e: any) => { if (!e.checked) e.click(); });
    await save();
    const again = await seen();
    expect([again[390] !== null, again[1280] !== null]).toEqual([true, true]);
  }, 180_000);

  it("Left is left on phones and computers, over the theme's Right for computers", async () => {
    const left = await alone("left");
    store({});
    expect((await seen())[1280], "the theme's Right is seen on computers").not.toBe(left[1280]);
    await open(width);
    await box("alignment").locator('[data-insp-option="Left"]').first().evaluate((e: any) => e.click());
    await save();
    expect(await seen()).toEqual(left);
    await open(width);
    expect(await aligned()).toBe("Left");
  }, 180_000);
});

it("the page frame's own older field, without any save: Off and Centre win at both widths", async () => {
  store({ enabled: false });
  expect(await seen()).toEqual({ 390: null, 1280: null });
  const centre = await alone("center");
  store({ logo_align: "center" });
  expect(await seen()).toEqual(centre);
}, 120_000);
it("a value the funnel itself has for computers stays: shown there, off on phones", async () => {
  store({}, { header_row: { "box.visible": false, "box.visible@desktop": true } });
  const now = await seen();
  expect([now[390], now[1280] !== null]).toEqual([null, true]);
}, 120_000);
