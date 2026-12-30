// Slice B1, hard limit: a frame's look values are written back into its settings before the page is built, so a funnel
// that stores no such value must come out byte for byte as from release 1, built from git;
// TODAY is this worktree.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderers, type Renderer } from "./helpers/dyn-look-base";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { withoutFirstMoment } from "./helpers/recorded-page";
import { SCRIPT_NAMES } from "./helpers/script-names";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
let db: SqliteDb, base: Renderer, today: Renderer;
beforeAll(async () => { db = seed(); ({ base, today } = await renderers({ sha: "adc461aaeb92f6a53c038849ededb61fa08498bf" /* release 1, whatever LOOKS_BASE the run has */ })); }, 120_000);
afterAll(() => db.close());

const LOGO = { logo_source: "manual", logo_media_id: "b1-logo" };
const FRAMES: Record<string, Obj | null> = {
  "no frame": null,
  "defaults": { version: 1, template: "header-footer" },
  "header off": { version: 1, template: "header-footer", header: { enabled: false } },
  "header on, every field set": { version: 1, template: "header-footer", header: { ...LOGO, enabled: true, logo_size: "l", logo_align: "right", brand_name_mode: "show", brand_name: "Sample",
    row_height_px: 40, background_role: "own_315478", secure_badge: { enabled: true, text: "Safe" } }, mobile: { logo_size: "s" }, progress: { style: "bar", width: "full", show_label: true } },
  "brand name and badge off": { version: 1, template: "header-footer", header: { ...LOGO, brand_name_mode: "none", secure_badge: { enabled: false } }, progress: { style: "dots", width: "content" } },
  "left, small": { version: 1, template: "header-footer", header: { ...LOGO, logo_size: "s", logo_align: "left" }, progress: { style: "numbered" } },
};
const THEMES: Record<string, Obj | null> = {
  "no theme": null,
  "looks of other elements": { looks: { headline: { "text.size": 27 }, button: { "box.fill.colour": "#325679" } } },
  "a header colour": { looks: { header_row: { "box.fill.colour": "#246810" }, progress_row: { "place.region": "top" }, progress_label: { "place.variant": "label" } } },
};
async function both(frame: Obj | null, theme: Obj | null): Promise<[string, string]> {
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?").run(frame && JSON.stringify(frame), theme && JSON.stringify(theme), FUNNEL);
  const row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?").get(row.id);
  const draw = async (r: Renderer) => r.page(await r.resolve(env(db).DB, { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id }, row, variant), null);
  // T455.2-10 and T455.2-11 added the line behind Back and the waiting of an early Continue: exactly these are taken out of today's page.
  return [await draw(base), withoutFirstMoment(await draw(today))];
}

// Three wanted differences: a brand name that is too long goes on in a second line and is never cut (T355.2, `wraps`); the file names of the page script, of the visit's script (l12) and, since T455, of the browser history's script (f-history) carry the scripts' content: exactly today's three names are put back to those of release 1, no other; and the editor's
// "No logo" hint no longer reaches a page.
const wraps = (html: string) => html.replace(".lg-frame-brand-name{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;", ".lg-frame-brand-name{min-width:0;white-space:normal;overflow-wrap:anywhere;");
const plain = (html: string) => html.replaceAll(SCRIPT_NAMES.engine, "engine.fd5d3bb2.js")
  .replaceAll(SCRIPT_NAMES.l12, "l12.4c617857.js").replaceAll(SCRIPT_NAMES["f-history"], "f-history.8c8ad29d.js");
const noHint = (html: string) => wraps(html).replace(/<span class="lg-frame-logo-fallback"[^>]*><svg[\s\S]*?<\/svg><span>No logo — set it in Site settings\.<\/span><\/span>/, "");

describe("B1: a funnel without a written-back look value keeps its bytes", () => {
  for (const [f, frame] of Object.entries(FRAMES)) for (const [t, theme] of Object.entries(THEMES)) it(`${f} · ${t}`, async () => {
    const [was, is] = await both(frame, theme);
    expect(was).toContain("lg-funnel-root");
    expect(plain(is) === noHint(was)).toBe(true);
  });

  it.each([
    ["header_row", "box.visible", false], ["header_row", "place.content_align", "right"], ["header_row", "size.row_height", 40],
    ["header_logo", "place.variant", "large"], ["header_logo", "place.variant@phone", "small"], ["header_name", "box.visible", true],
    ["header_badge", "box.visible", false], ["progress_row", "size.row_width", "full"],
  ])("planted: %s %s = %s is seen", async (role, key, value) => {
    const [was, is] = await both({ version: 1, template: "header-footer", header: LOGO, progress: { style: "bar", width: "content" } }, { looks: { [role]: { [key]: value } } });
    expect(plain(is) === noHint(was)).toBe(false);
  });
});
