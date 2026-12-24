// "Show the header: Off" and "Alignment" pressed in the real editor on a funnel that follows a saved theme with values of its own for
// computers (S0, 24 December): saved, loaded again, and seen on the visitor's page at 390 and 1280.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBoth, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";

const EDITOR = "https://editor.invalid/admin/leadgen", QUOTE = "lgq_" + "61".padStart(26, "0"), HEADER = "theme-header/header/";
const THEME = { roles: { brand_primary: "#1D4ED8", accent: "#0EA5E9", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#111827", success: "#15803D", error: "#B91C1C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
let both: Both;
/** Saved themes. A theme that shows the header on computers also moves its box to the left edge there, as release 1 draws it
 *  (dyn-look-b1-header-as-live), so where the content stands is asked under a theme that says nothing about showing. */
const LOOKS = { nothing: undefined, shown: { "box.visible": true, "box.visible@desktop": true }, right: { "place.content_align@desktop": "right" },
  hidden: { "box.visible@desktop": false }, words: { "place.content_align@desktop": "right", "text.align@desktop": "left" },
  both: { "box.visible": true, "box.visible@desktop": true, "place.content_align@desktop": "right" } };
const themes = {} as Record<keyof typeof LOOKS, string>;
beforeAll(async () => {
  both = await startBoth();
  for (const [name, header_row] of Object.entries(LOOKS)) themes[name as keyof typeof LOOKS] = await both.theme({ name: "Header " + name, ...THEME, ...(header_row && { looks: { header_row } }) });
}, 120_000);
afterAll(async () => { await both?.stop(); });

const store = (theme: keyof typeof LOOKS, header: Obj = {}, looks?: Obj) => both.db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ? WHERE public_id = ?")
  .run(JSON.stringify({ engine: "dyn", theme_id: themes[theme], ...(looks && { looks }) }), JSON.stringify({ version: 1, header: { brand_name_mode: "show", ...header } }), FUNNEL);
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
/** Where the same setting puts the content under a theme that says nothing about the place. */
const alone = async (header: Obj, theme: "nothing" | "shown" = "nothing") => { store(theme, header); return seen(); };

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
  it.each([["computers", "@desktop", 1280, "Shown on computers, hidden on phones. Off, then On shows it everywhere."], ["phones", "@phone", 390, "Shown on phones, hidden on computers. Off, then On shows it everywhere."]] as const)(
    "off with a value of the funnel's own for %s: the switch says where it is shown; pressed off twice, saved and loaded, it is off everywhere", async (_name, at, there, line) => {
      const mixed = { header_row: { "box.visible": false, ["box.visible" + at]: true } };
      const says = async () => { const note = box("show-the-header").locator("[data-insp-in-force]"); return await note.count() && await note.isVisible() ? await note.textContent() : ""; };
      const turn = (on: boolean) => box("show-the-header").locator("input").first().evaluate((e: any, v) => { if (e.checked !== v) e.click(); }, on);
      store("nothing", {}, mixed);
      const before = await seen();
      expect([before[there] !== null, before[there === 390 ? 1280 : 390]]).toEqual([true, null]);
      await open(width);
      expect([await shows(), await says()]).toEqual([true, line]);
      expect(looks(), "opening stores nothing").toEqual(mixed);
      // Off, then On, as the line says: shown everywhere, and the line is over with the first press.
      await turn(false);
      expect(await says()).toBe("");
      await turn(true);
      expect(await says()).toBe("");
      await save();
      expect(looks()).toEqual({ header_row: { "box.visible": true } });
      const everywhere = await seen();
      expect([everywhere[390] !== null, everywhere[1280] !== null]).toEqual([true, true]);
      // Another setting alone.
      store("nothing", {}, mixed);
      await open(width);
      await box("alignment").locator('[data-insp-option="Right"]').first().evaluate((e: any) => e.click());
      await save();
      expect(looks()).toEqual({ header_row: { ...mixed.header_row, "place.content_align": "right" } });
      await open(width);
      expect([await shows(), await says()]).toEqual([true, line]);
      for (let time = 0; time < 2; time++) {
        await turn(false);
        await save();
        expect(looks()).toEqual({ header_row: { "box.visible": false, "place.content_align": "right" } });
        expect(await seen()).toEqual({ 390: null, 1280: null });
        await open(width);
        expect([await shows(), await says()]).toEqual([false, ""]);
        if (time) break;
        await turn(true);
        await save();
        const on = await seen();
        expect([on[390] !== null, on[1280] !== null]).toEqual([true, true]);
        await open(width);
      }
    }, 240_000);

  it("Off is off on phones and computers, also after loading again; On again brings the header back", async () => {
    store("shown");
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

  it.each([["right", "nothing"], ["both", "shown"]] as const)("Left is left on phones and computers, over the theme's Right for computers (theme: %s)", async (theme, without) => {
    const left = await alone({ logo_align: "left" }, without), none = await alone({}, without);
    store(theme);
    // Under a theme that also shows the header on computers its Right is not drawn (see LOOKS), so there is nothing to see before.
    if (theme === "right") expect((await seen())[1280], "the theme's Right is seen on computers").not.toBe(none[1280]);
    await open(width);
    await box("alignment").locator('[data-insp-option="Left"]').first().evaluate((e: any) => e.click());
    await save();
    expect(await seen()).toEqual(left);
    await open(width);
    expect(await aligned()).toBe("Left");
  }, 180_000);
});

it("the page frame's own older field, without any save: Off and Centre win at both widths", async () => {
  store("shown", { enabled: false });
  expect(await seen()).toEqual({ 390: null, 1280: null });
  const centre = await alone({ logo_align: "center" });
  store("right", { logo_align: "center" });
  expect(await seen()).toEqual(centre);
}, 120_000);
it("On over a theme that hides the header on computers, and On over a theme that shows it there: at both widths where the setting puts it", async () => {
  const set = await alone({});
  store("hidden");
  expect((await seen())[1280], "the theme hides it").toBe(null);
  for (const theme of ["hidden", "shown"] as const) {
    store(theme, {}, { header_row: { "box.visible": true } });
    expect(await seen(), theme).toEqual(set);
  }
}, 180_000);

/** Where every text and picture of the header stands. */
const texts = (width: (typeof WIDTHS)[number]) => both.measure("page", width, () => {
  const d = (globalThis as any).document, band = d.querySelector(".lg-frame-header");
  if (!band) return null;
  return [...band.querySelectorAll("*")].filter((e: any) => e.matches("img,svg") || [...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim())).map((e: any) => {
    const range = d.createRange(); range.selectNodeContents(e);
    const r = (e.matches("img,svg") ? e : range).getBoundingClientRect();
    return `${e.className?.baseVal ?? e.className} ${Math.round(r.left)} ${Math.round(r.right)}`;
  });
}, undefined);
it("the theme's text side for computers, which its own Right held back, moves nothing when the funnel says Centre", async () => {
  const header = { tagline: "Sample words under it", secure_badge: { enabled: true, text: "Safe" } }, centre = { header_row: { "place.content_align": "center" } };
  const at = async (theme: keyof typeof LOOKS) => { store(theme, header, centre); return { 390: await texts(390), 1280: await texts(1280) }; };
  const plain = await at("nothing");
  expect(plain[1280].length, "the name, the line under it and the badge").toBeGreaterThan(2);
  expect(await at("words")).toEqual(plain);
}, 180_000);

it("a version's own page frame choice stays as it was: Off has no header, and its Centre does not reach the theme's Right for computers", async () => {
  const version = (header?: Obj) => both.db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = ? WHERE id = 61").run(header ? JSON.stringify({ header }) : null);
  try {
    store("shown");
    version({ enabled: false });
    expect(await seen()).toEqual({ 390: null, 1280: null });
    store("right");
    version();
    const theirs = await seen();
    version({ logo_align: "center" });
    expect(await seen()).toEqual(theirs);
  } finally { version(); }
}, 180_000);
it("a value the funnel itself has for computers stays: shown there, off on phones", async () => {
  store("nothing", {}, { header_row: { "box.visible": false, "box.visible@desktop": true } });
  const now = await seen();
  expect([now[390], now[1280] !== null]).toEqual([null, true]);
}, 120_000);
