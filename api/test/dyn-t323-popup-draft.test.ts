// The preview tells a pop-up once, from the draft: what the preview route returns for the header, the page background and the font.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";

type Obj = Record<string, any>;
let db: CatalogueDb, quoteId = 0, quoteRef = "", funnel = "", variant = "", first = "", middle = "";
const parts = (...more: Obj[]) => ({ components: [{ type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
  { type: "ContinueButton", question_id: "next", props: { label: "Next" } }, ...more] });
const theme = (popups: Obj) => ({ name: "Sample " + Math.random(), roles: { brand_primary: "#B00020", accent: "#B00020", page_bg: "#FDE8E8", card: "#EEEEEE",
  text: "#222222", success: "#4ADE80", error: "#E8604A" }, typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" }, dyn: { popups } });
async function pickTheme(popups: Obj) {
  const { item } = await db.request("POST", "/themes", theme(popups));
  await db.request("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: item.id } });
}
const showAs = (display_mode: string) => db.request("PATCH", `/sections/${middle}`, { display_mode });
const flow = (row: Obj) => db.request("PUT", `/dyn/l12/flow?quote_id=${quoteRef}`, { v: 1, screens: [{ section: middle, background: "role", background_role: "accent", ...row }] });
const popups = (rule: Obj) => db.request("PUT", `/dyn/l7/settings?quote=${quoteRef}`, {
  rules: [{ id: "one", popup: middle, trigger: { kind: "manual" }, where: [], once: false, ...rule }] });

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = await openCatalogue();
  const made = [];
  for (const section_name of ["First", "Middle"]) made.push((await db.request("POST", "/sections", { section_name, activity: "quote_funnel", vertical: "finance",
    headline_text: section_name, status: "active", continue_mode: "button", content_json: parts() })).public_id);
  [first, middle] = made as [string, string];
  const quote = await db.request("POST", "/quotes", { quote_name: "Sample quote", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  quoteId = quote.id; quoteRef = quote.public_id; funnel = quote.funnels[0].public_id; variant = quote.funnels[0].variants[0].public_id;
  await db.request("PUT", `/variants/${variant}`, { pages: [first, middle].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
  await db.request("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { version: 1, template: "centered",
    header: { background_role: "accent", brand_name: "Sample brand", brand_name_mode: "show" }, progress: { style: "bar", position: "under_header" }, back: { style: "icon_text", label: "Back" } } });
  await pickTheme({ shape: "sheet", font: "roboto" });
}, 60_000);
afterEach(() => vi.unstubAllGlobals());

async function draw(body: Obj) {
  const { preview } = await db.request("POST", "/sections/preview", { section_public_id: middle, viewport: "mobile", headline: "Middle", continue_mode: "button",
    content_json: JSON.stringify(parts()), match_live: true, frame_context: { funnel_public_id: funnel, variant_public_id: variant }, ...body });
  const css: string = preview.css, all = css + preview.html;
  // The section's own font rule: not the theme's, which stands under ".lg-dyn-popup--sheet > ". Only font files may stand between it and its media.
  const own = new RegExp(`(?<!> )\\[data-lg-section-id="${middle}"\\],\\[data-lg-section-id="${middle}"\\] :is\\([^{]*\\{font-family:([^}]*)!important`).exec(css);
  const before = own ? css.slice(0, own.index).replace(/@font-face\s*\{[^}]*\}\s*/g, "") : "";
  return { header: !all.includes("#lg-funnel-root .lg-frame-header{display:none"), row: / data-lg-logo-align="right"/.test(preview.html),
    arrow: preview.html.includes('lg-frame-back--arrow_only lg-frame-back--pos-'), background: css.includes(`:has([data-lg-mount]>[data-lg-section-id="${middle}"]`),
    font: own?.[1]?.split(",")[0]?.replace(/["']/g, "") ?? "", phoneOnly: /@media not all and \(min-width:[^{]*\{$/.test(before) };
}
/** What the two canvases send (ui-section-studio.ts, studio/preview.ts). */
const canvas = (popup: boolean, more: Obj = {}) => draw({ picture_editor: true, canvas_screen: { quote_id: quoteId, ...(popup && { popup: true }) }, ...more });
const pane = (popup: boolean, more: Obj = {}) => draw({ canvas_screen: { quote_id: quoteId }, look_read_back: true, ...(popup && { studio_preview: true, display_mode: "popup" }), ...more });

for (const saved of ["screen", "popup"]) for (const [name, at] of [["canvas", canvas], ["Preview pane", pane]] as const) {
  it(`${name}, saved as ${saved}: the draft says what is drawn`, async () => {
    await flow({ header: "hide", logo_align: "right", back_button: "arrow_only" });
    if (saved === "popup") { await showAs("popup"); await popups({}); }
    expect(await at(true)).toMatchObject({ header: true, row: false, arrow: false, background: false, font: "Roboto", phoneOnly: false });
    expect(await at(false)).toMatchObject({ header: false, background: true, font: "" });
    await flow({ logo_align: "right", back_button: "arrow_only" });
    expect(await at(true)).toMatchObject({ header: true, row: false, arrow: false });
    expect(await at(false)).toMatchObject({ header: true, row: true, arrow: true });
  }, 60_000);
}

it("a request that names nothing keeps the saved Show as", async () => {
  await flow({ logo_align: "right" });
  expect(await draw({ picture_editor: true })).toMatchObject({ row: true, background: true, font: "" });
  await showAs("popup"); await popups({});
  expect(await draw({ picture_editor: true })).toMatchObject({ row: false, background: false, font: "Roboto" });
}, 60_000);

it("the theme's font follows the shape the visitor gets; the pop-up's own font always counts", async () => {
  const own = { dyn: { popup_sheet: { font: "lexend" } } };
  for (const [shape, font, phoneOnly] of [["card", "", false], ["toast", "", false], ["full", "", false], ["sheet_card", "Roboto", true], ["sheet", "Roboto", false]] as const) {
    await pickTheme({ shape, font: "roboto" });
    expect(await canvas(true), shape).toMatchObject({ font, phoneOnly });
    expect(await canvas(true, own), shape).toMatchObject({ font: "Lexend", phoneOnly: false });
  }
  await showAs("popup"); await popups({ shape: "card" });
  expect(await canvas(true)).toMatchObject({ font: "" });
  await pickTheme({ shape: "card", font: "roboto" }); await popups({ shape: "sheet" });
  expect(await canvas(true)).toMatchObject({ font: "Roboto" });
}, 60_000);
