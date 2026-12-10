// T12 walk-fit GAP-W4: Roboto is a theme font, self-hosted like the other theme
// fonts (scripts/build-fonts.mjs -> fonts.generated.ts -> /lg/runtime/lgfonts/).
// Every font a quote could already use keeps byte-identical CSS and preloads.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { DEFAULT_FUNNEL_SCOPE, displayFontPreloadPath, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LEADGEN_FONT_FILES } from "../src/public/leadgen/designs/fonts.generated";
import {
  isThemeRecordFontName, resolveTokens, THEME_FONT_IDS, THEME_FONT_STACKS, THEME_RECORD_FONT_NAMES, THEME_RECORD_FONT_STACKS,
  type ThemeFontId, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import leadgenRouter from "../src/public/leadgen/runtime-routes";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";

const origin = "https://font-test.example";
const roboto = [
  [400, "/lg/runtime/lgfonts/roboto-400.425c0713a8176f92.woff2"],
  [700, "/lg/runtime/lgfonts/roboto-700.b9d66d1708156f76.woff2"],
] as const;

// sha256 (first 16 hex) of funnelChromeCss + the display preload path, measured at
// c2796e26 BEFORE Roboto was added, for every font a quote could already pick.
const BEFORE: Record<string, string> = {
  "none": "2db2591426cfd635",
  "inline:literata": "4fd347fbd9bc6eff",
  "inline:sora": "ed94337a6746e728",
  "inline:system": "df0c8e1f534bcdc4",
  "inline:poppins": "08f196da3db0fa71",
  "inline:space_grotesk": "58b14efe20c29fb2",
  "inline:fraunces": "e0abc5231df3fc2d",
  "inline:playfair": "311fffd88970ed3a",
  "inline:manrope": "61c0b351a53a3053",
  "inline:dm_sans": "394981eb7b009040",
  "inline:work_sans": "7010e32a2508e1f1",
  "inline:lexend": "2229b28c895433f7",
  "record:Newsreader": "52f8625aee1b6473", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:Inter": "7a9a27f16d1594a4", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:Roboto Mono": "b1e11d9f0c3e7ff4", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:Poppins": "b9e81dac2e9a1dd8", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:Space Grotesk": "f47e6f823e33a5d2", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:Fraunces": "94fe60548bd19d2f", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:Playfair Display": "f6cf732611e34976", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:Manrope": "4b4fa1fcd958e8cf", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:DM Sans": "25b7aeb46432dde4", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:Work Sans": "deb7fffe73a2c29f", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
  "record:Lexend": "5af0514c7c41fe08", // followTheme on saved themes (contract A1, L8a-03) and Back colours (contract A22, L8a-06)
};

const sha16 = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
type Design = Parameters<typeof funnelChromeCss>[0];
const chrome = (design: Design) => funnelChromeCss(design, DEFAULT_FUNNEL_SCOPE);
const inlineDesign = (id: string) => resolveTokens(defaultFunnelDesign, { typography: { display: id, body: id } } as never, null, null).design;
const recordDesign = (name: string) => resolveTokens(defaultFunnelDesign, null, null, {
  id: "thm_t12", name: "T12",
  roles: { brand_primary: "#111111", accent: "#222222", page_bg: "#ffffff", card: "#ffffff", text: "#333333", success: "#117733", error: "#bb2222" },
  typography: { headline_font: name, body_font: name, base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" },
} as unknown as ThemeRecord).design;
const fingerprint = (design: Design) => sha16(chrome(design) + "|" + (displayFontPreloadPath(design) ?? ""));

async function renderShell(display: ThemeFontId, body: ThemeFontId): Promise<string> {
  const db = createDb();
  const id = (prefix: string) => prefix + "_" + "1".padStart(26, "0");
  try {
    addSite(db, "font-test", "Home Insurance", "health");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run("font-test", new URL(origin).hostname);
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, ?, 'Home Insurance', 'quote_funnel', '[]', 'active')`).run(id("lgq"));
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, 1, 1, 'home-insurance')").run("font-test");
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, theme_json)
      VALUES (1, ?, 1, 'Home', 'active', ?)`).run(id("lgf"), JSON.stringify({ typography: { display, body } }));
    db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
      VALUES (1, ?, 1, 'A', 10000)`).run(id("lgn"));
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, ?, 'Home', 'quote_funnel', 'health', 'Do you own your home?', ?)`).run(id("lgs"),
      JSON.stringify({ components: [{ type: "QuestionHeadline", question_id: "q_home", bind: "section_headline" }] }));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();
    const response = await leadgenRouter.request(origin + "/lg/home-insurance", {
      headers: { "x-cms-variant": "lg:" + id("lgn") },
    }, { ...env(db), EDGE_INNER: "1" });
    expect(response.status).toBe(200);
    return await response.text();
  } finally {
    db.close();
  }
}

describe("T12 W4 Roboto theme font", () => {
  it("keeps the CSS and preload of every font a quote could already pick byte-identical, Roboto Mono included", () => {
    const after: Record<string, string> = { none: fingerprint(resolveTokens(defaultFunnelDesign, null, null, null).design) };
    for (const id of THEME_FONT_IDS) if (id !== "roboto") after["inline:" + id] = fingerprint(inlineDesign(id));
    for (const name of THEME_RECORD_FONT_NAMES) if (name !== "Roboto") after["record:" + name] = fingerprint(recordDesign(name));
    expect(after).toEqual(BEFORE);
    expect(chrome(recordDesign("Roboto Mono"))).not.toContain("font-family:'Roboto';");
  });

  it("offers Roboto on both theme screens with the same self-hosted stack", () => {
    expect(THEME_FONT_IDS.at(-1)).toBe("roboto");
    expect(THEME_RECORD_FONT_NAMES.at(-1)).toBe("Roboto");
    expect(isThemeRecordFontName("Roboto")).toBe(true);
    expect(THEME_RECORD_FONT_STACKS.Roboto).toBe("'Roboto',system-ui,Arial,sans-serif");
    expect(THEME_FONT_STACKS.roboto).toBe(THEME_RECORD_FONT_STACKS.Roboto);
  });

  it("loads Roboto 400 and 700 on a theme record page, preloading the 700 headline face", () => {
    const design = recordDesign("Roboto");
    const faces = chrome(design).match(/@font-face\{[^}]+\}/g) ?? [];
    expect(faces).toEqual(roboto.map(([weight, path]) =>
      `@font-face{font-family:'Roboto';font-style:normal;font-weight:${weight};font-display:swap;src:url("${path}") format("woff2")}`));
    expect(displayFontPreloadPath(design)).toBe(roboto[1][1]);
  });

  it("emits the Roboto faces and preloads in the real quote page for a Roboto theme", async () => {
    const html = await renderShell("roboto", "roboto");
    expect(html).toContain("Do you own your home?");
    expect(html).not.toMatch(/fonts\.(?:googleapis|gstatic)\.com/i);
    for (const [, path] of roboto) expect(html).toContain(`src:url("${path}") format("woff2")`);
    const head = html.slice(0, html.indexOf("</head>"));
    const preloads = (head.match(/<link\b[^>]*>/g) ?? []).filter(tag => tag.includes('as="font"'));
    expect(preloads.map(tag => tag.match(/href="([^"]+)"/)![1]).sort()).toEqual(roboto.map(([, path]) => path).sort());
  });

  it.each(roboto)("serves the Roboto %i WOFF2 same-origin with an immutable lifetime and its content hash", async (_weight, path) => {
    const { db } = makeFakeDb();
    const res = await worker.fetch(new Request(origin + path), buildEnv(db));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("font/woff2");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Buffer.from(bytes).toString("ascii", 0, 4)).toBe("wOF2");
    expect(createHash("sha256").update(bytes).digest("hex").slice(0, 16)).toBe(path.split(".").at(-2));
    expect(LEADGEN_FONT_FILES.has(path)).toBe(true);
  });
});
