import type { Env } from "../env";
import { LEADGEN_THEMES_KV_KEY } from "../public/leadgen/designs/theme-store";
import { COMPONENT_PRESETS_KV_KEY } from "./leadgen/sections-handlers";

interface PicturePlace {
  what: string;
  table: string;
  /** SQL for the name a person knows the record by. */
  name: string;
  /** Columns holding a storage key, an address or JSON. */
  text?: readonly string[];
  /** Columns holding the media row's number. */
  number?: readonly string[];
  /** One more condition, for a place with its own format. */
  also?: string;
}

// Every saved record that can show a picture. Old versions come last, so a current use is named first.
const PICTURE_PLACES: readonly PicturePlace[] = [
  { what: "section", table: "leadgen_sections", name: "section_name", text: ["content_json", "image_json", "content_html", "design_overrides_json", "dyn_json"] },
  { what: "frame", table: "leadgen_frame_templates", name: "name", text: ["frame_json"] },
  { what: "funnel", table: "leadgen_funnels", name: "funnel_name", text: ["frame_config_json", "theme_json"] },
  {
    what: "funnel version", table: "leadgen_funnel_variants",
    name: "(SELECT f.funnel_name FROM leadgen_funnels f WHERE f.id = leadgen_funnel_variants.funnel_id) || ' ' || variant_label",
    text: ["frame_overrides_json", "lander_body_json", "lander_cta_json", "lander_hero_media_url"], number: ["lander_hero_media_id"],
  },
  {
    what: "funnel settings", table: "leadgen_dyn_quote_settings",
    name: "(SELECT q.quote_name FROM leadgen_quotes q WHERE q.id = leadgen_dyn_quote_settings.quote_id)", text: ["json"],
  },
  {
    what: "funnel settings", table: "leadgen_site_quotes",
    name: "(SELECT q.quote_name FROM leadgen_quotes q WHERE q.id = leadgen_site_quotes.quote_id)", text: ["settings_overrides_json"],
  },
  { what: "offer", table: "leadgen_offers", name: "offer_name", text: ["static_logo_url", "static_fallback_banner_url", "banner_url_template"] },
  { what: "auction", table: "leadgen_auctions", name: "auction_name", text: ["banner_config_json", "dyn_settings_json"] },
  { what: "payment plan", table: "leadgen_dyn_product_offers", name: "name", text: ["settings_json"] },
  {
    what: "site settings", table: "site_settings",
    name: "COALESCE((SELECT s.name FROM sites s WHERE s.id = site_settings.site_id), 'All sites')", text: ["value"],
    // Older settings hold the bare number, or a list of numbers.
    also: "(site_settings.key LIKE '%media_id%' AND ',' || replace(replace(replace(replace(value, '[', ''), ']', ''), '\"', ''), ' ', '') || ',' LIKE '%,' || picture.number || ',%')",
  },
  { what: "article", table: "articles", name: "title", text: ["content_json", "content_html"], number: ["featured_image_id"] },
  { what: "page", table: "pages", name: "title", text: ["content_json", "content_html"] },
  { what: "category", table: "categories", name: "name", number: ["featured_image_id"] },
  {
    what: "listicle", table: "listicle_article_versions",
    name: "(SELECT a.article_name FROM listicle_articles a WHERE a.id = listicle_article_versions.article_id)",
    text: ["hero_media_url", "byline_json"], number: ["hero_media_id"],
  },
  { what: "listicle section", table: "listicle_sections", name: "section_name", text: ["image_json", "content_json", "content_html"] },
  { what: "legal template", table: "legal_templates", name: "title", text: ["content_json", "content_html", "content_md"] },
  {
    what: "old version of article", table: "article_versions",
    name: "(SELECT a.title FROM articles a WHERE a.id = article_versions.article_id)", text: ["content_json"],
  },
];

function placeQuery({ what, table, name, text = [], number = [], also }: PicturePlace): string {
  const uses = [
    ...text.flatMap((column) => [
      "instr(" + column + ", picture.file) > 0",
      column + " || ' ' GLOB '*/media/' || picture.number || '[^0-9A-Za-z_./-]*'",
      column + " GLOB '*media_id\":' || picture.number || '[^0-9]*'",
      column + " GLOB '*media_id\":\"' || picture.number || '\"*'",
    ]),
    ...number.map((column) => column + " = picture.number"),
    ...(also ? [also] : []),
  ];
  return "WITH picture(file, number) AS (SELECT ?1, CAST(?2 AS INTEGER)) " +
    "SELECT '" + what + " “' || COALESCE(" + name + ", '') || '”' AS place " +
    "FROM " + table + " CROSS JOIN picture WHERE " + uses.join(" OR ") + " LIMIT 1";
}

const PLACE_QUERIES = PICTURE_PLACES.map(placeQuery);

/** The first saved place that shows this picture, or null. Throws when a place can't be read. */
export async function pictureInUse(
  env: Pick<Env, "DB" | "CACHE">,
  media: { id: number; storage_key: string },
): Promise<string | null> {
  const rows = await Promise.all(PLACE_QUERIES.map((sql) =>
    env.DB.prepare(sql).bind(media.storage_key, media.id).first<{ place: string }>()));
  const row = rows.find((hit) => hit);
  if (row) return row.place;

  const address = new RegExp("/media/" + media.id + "(?![0-9A-Za-z_./-])|media_id\":\"?" + media.id + "(?![0-9])");
  const stores = [["theme", LEADGEN_THEMES_KV_KEY], ["saved part", COMPONENT_PRESETS_KV_KEY]] as const;
  for (const [what, key] of stores) {
    const saved = JSON.parse((await env.CACHE.get(key)) ?? "{}") as Record<string, { name?: string }>;
    for (const record of Object.values(saved)) {
      const json = JSON.stringify(record);
      if (json.includes(media.storage_key) || address.test(json)) return what + " “" + (record.name ?? "") + "”";
    }
  }
  return null;
}
