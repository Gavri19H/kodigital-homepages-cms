// S0, 24 Dec (REQUESTS 3379): a theme picked in Preview leaves the funnel's own looks and engine alone, as the save does.
// So the preview of a picked theme is exactly what that save then draws; a draft with looks of its own shows those.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";

let db: CatalogueDb, funnel = "", variant = "", section = "";
const themes: Record<string, string> = {};
const frame = { version: 1, template: "centered", header: { background_role: "accent", brand_name: "Sample brand", brand_name_mode: "show" },
  progress: { style: "bar", position: "under_header" } };
const looks = { headline: { "text.size": 33 }, button: { "box.fill.colour": "#123456" }, column: { "box.pad.top": 21, "box.pad.top@phone": 7 } };

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = await openCatalogue();
  for (const [name, accent] of [["First", "#B00020"], ["Second", "#0B7A2A"], ["Third", "#6A1BD1"]] as const) themes[name] = (await db.request("POST", "/themes", { name,
    roles: { brand_primary: accent, accent, page_bg: "#FDE8E8", card: "#EEEEEE", text: "#222222", success: "#4ADE80", error: "#E8604A" },
    typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 }, controls: { field_height: "large", button_size: "l", corners: "rounded" } })).item.id;
  section = (await db.request("POST", "/sections", { section_name: "Sample screen", activity: "quote_funnel", vertical: "finance", headline_text: "Sample headline",
    status: "active", continue_mode: "button", content_json: { components: [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
      { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } })).public_id;
  const quote = await db.request("POST", "/quotes", { quote_name: "Sample quote", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  funnel = quote.funnels[0].public_id; variant = quote.funnels[0].variants[0].public_id;
  await db.request("PUT", `/variants/${variant}`, { pages: [{ slots: [{ kind: "fixed", section_id: section }] }] });
}, 60_000);
afterEach(() => vi.unstubAllGlobals());

const save = (theme_json: object) => db.request("PUT", `/funnels/${funnel}/theme`, { theme_json });
/** Both previews that take an unsaved theme, at both widths: the page of the version, and one screen in its frame. */
async function drawn(draft_theme?: object) {
  const out: string[] = [];
  for (const viewport of ["mobile", "desktop"]) {
    const page = await db.request("POST", `/variants/${variant}/preview`, { mode: "frame", play_header: true, viewport, ...(draft_theme && { draft_theme }) });
    const screen = await db.request("POST", "/sections/preview", { section_public_id: section, viewport, headline: "Sample headline", continue_mode: "button",
      content_json: JSON.stringify({ components: [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }] }),
      frame_context: { funnel_public_id: funnel, variant_public_id: variant, ...(draft_theme && { draft_theme }) } });
    out.push(page.preview.css + page.preview.html, screen.preview.css + screen.preview.html);
  }
  // A save raises the version's number; nothing else of the page may differ.
  return out.map(text => text.replace(/data-content-version="\d+"/, ""));
}

describe("Preview of a picked theme", () => {
  it("shows what the save then draws: one theme, another one, and back", async () => {
    await save({ theme_id: themes.First });
    await db.request("PUT", `/funnels/${funnel}/frame`, { frame_config_json: frame });
    await db.request("PUT", `/funnels/${funnel}/theme`, { looks });
    const before = await drawn();
    for (const text of before) expect(text).toContain("font-size:33px");
    for (const name of ["Second", "Third", "First"]) {
      const picked = await drawn({ theme_id: themes[name]! });
      await save({ theme_id: themes[name]! });
      expect(await drawn(), name).toEqual(picked);
      if (name === "First") expect(picked).toEqual(before); else expect(picked).not.toEqual(before);
    }
  }, 60_000);

  it.each(["newer", "older"])("a funnel without looks on the %s engine: the same page as after the save, and no look in it", async engine => {
    if (engine === "older") await markOlderEngine(db.db, funnel);
    await save({ theme_id: themes.First });
    const picked = await drawn({ theme_id: themes.Second! });
    for (const text of picked) expect(text).not.toMatch(/font-size:33px|#123456|padding-top:21px!important/);
    await save({ theme_id: themes.Second! });
    expect(await drawn()).toEqual(picked);
  }, 60_000);

  it("a draft with looks of its own shows those, not the stored ones", async () => {
    await save({ theme_id: themes.First });
    await db.request("PUT", `/funnels/${funnel}/theme`, { looks });
    for (const text of await drawn({ theme_id: themes.Second!, looks: { headline: { "text.size": 44 } } })) {
      expect(text).toContain("font-size:44px");
      expect(text).not.toContain("font-size:33px");
    }
  }, 60_000);
});
