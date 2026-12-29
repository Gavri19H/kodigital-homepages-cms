// CR-S9-9 / CR-S9-11 (draw-api v1 §10): one look fixture drawn in the four places — page, canvas, preview, Play — by
// check 7's drawPlace on its newer-engine fixture funnel (dyn-look-check7-pages.ts: sqlite seeded from the committed
// production-config fixture), and at BASE (dyn-look-base.ts / dyn-look-preview.ts renderers built from git) with I1's
// normalisation (maskCode). The fixture is written over that funnel's stored rows for one draw and put back after it;
// draws run one at a time. Close with check 7's teardown() (afterAll).
// The drawn bytes do not depend on `width` (as I1: one draw serves 390 and 1280); it is the viewport the caller loads
// the documents at, checked here only. engine "classic" is refused: check 7's funnel draws newer-engine by its data.
import { maskCode } from "../../scripts/dyn-look/corpus-hashes";
import { writeEngineMarker } from "../../src/public/leadgen/look/engine";
import type { Looks } from "../../src/public/leadgen/look/index";
import { renderers } from "./dyn-look-base";
import { drawPlace, setup, type Check7Harness, type Place } from "./dyn-look-check7-pages";
import { adminRenderers } from "./dyn-look-preview";

type Obj = Record<string, unknown>;
type Row = Record<string, string | number | null>;
type Section = { section_public_id: string; display_mode?: "popup" | "header"; components: unknown[] };
type Fixture = ReturnType<typeof lookFixture>;

const THEMES_KEY = "lg-funnel-themes";
const parse = (text: unknown): Obj => typeof text === "string" && text !== "" ? JSON.parse(text) as Obj : {};

/** The fixture as plain data (a copy of `o`): `config` = the funnel's engine, the screen's parts (absent → the fixture
 *  section's own) and the funnel's own looks (theme_json.looks); `theme` = what replaces the saved theme record's `dyn`
 *  / `looks`; `frame` = keys put over the funnel's stored frame_config_json; `quoteAreas` = the quote's dyn settings
 *  rows (leadgen_dyn_quote_settings); `sections` = extra section rows (e.g. a pop-up its quote area names). */
export function lookFixture(o: {
  engine?: "dyn" | "classic"; parts?: unknown[]; theme?: { dyn?: Record<string, unknown>; looks?: Looks };
  funnelLooks?: Looks; frame?: unknown; quoteAreas?: { area: string; settings: unknown }[]; sections?: Section[];
} = {}) {
  const c = structuredClone(o);
  return {
    config: { engine: c.engine ?? "dyn", parts: c.parts, funnelLooks: c.funnelLooks },
    theme: c.theme ?? {}, frame: c.frame, quoteAreas: c.quoteAreas ?? [], sections: c.sections ?? [],
  };
}

/** The fixture drawn by TODAY's code in the four places (check 7's documents, not normalised). */
export function drawFourPlaces(fixture: Fixture, width: number): Promise<{ page: string; canvas: string; play: string; preview: string }> {
  return withFixture(fixture, width, false, async (h, record) => ({
    page: await drawPlace(h, "page", record), canvas: await drawPlace(h, "canvas", record),
    play: await drawPlace(h, "play", record), preview: await drawPlace(h, "preview", record),
  }));
}

/** The fixture drawn in one place by BASE's code (renderers built from git), with I1's normalisation (maskCode). The
 *  looks and the engine marker are not BASE data, so they are not written for it. Canvas and Play keep what check 7's
 *  drawPlace builds around the BASE reply (the canvas frame document, Play's frame reply). */
export async function drawAtBase(fixture: Fixture, place: Place, width: number): Promise<string> {
  const [{ base }, { base: admin }] = await Promise.all([renderers(), adminRenderers()]);
  return withFixture(fixture, width, true, (h, record) => drawPlace({ ...h, today: base, admin }, place, record))
    .then(html => maskCode(html).text);
}

let queue: Promise<unknown> = Promise.resolve();
function withFixture<T>(f: Fixture, width: number, atBase: boolean, draw: (h: Check7Harness, record: Obj) => Promise<T>): Promise<T> {
  if (!(Number.isFinite(width) && width > 0)) return Promise.reject(new Error(`width must be a positive number, not ${width}`));
  if (f.config.engine !== "dyn") return Promise.reject(new Error("engine \"classic\": check 7's funnel draws newer-engine by its data"));
  const next = queue.then(async () => {
    const h = await setup();
    const { db } = h;
    // The fixture screen: the funnel's largest section without a checkout (a checkout's offer in the committed snapshot
    // predates price lists, so Preview with the quote answers 500 on it; nothing here is about checkouts).
    const screen = h.sections.filter(s => !/"(offer|auction)":/.test(String(s.content_json)))
      .sort((a, b) => String(b.content_json).length - String(a.content_json).length || Number(a.id) - Number(b.id))[0] ?? h.section;
    const funnelId = h.funnel.id!, sectionId = screen.id!, quoteId = h.funnel.quote_id!;
    const funnelBefore = db.prepare("SELECT theme_json, frame_config_json, updated_at FROM leadgen_funnels WHERE id=?").get(funnelId) as Row;
    const sectionBefore = db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(sectionId) as Row;
    const areasBefore = f.quoteAreas.map(({ area }) => ({ area, row: db.prepare(
      "SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?").get(quoteId, area) as Row | undefined }));
    const added: number[] = [];
    try {
      if (f.config.parts !== undefined) {
        db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?")
          .run(JSON.stringify({ ...parse(sectionBefore.content_json), components: f.config.parts }), sectionId);
      }
      if (f.frame !== undefined) {
        db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?")
          .run(JSON.stringify({ ...parse(funnelBefore.frame_config_json), ...(f.frame as Obj) }), funnelId);
      }
      if (!atBase) {
        if (f.config.funnelLooks !== undefined) {
          db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?")
            .run(JSON.stringify({ ...parse(funnelBefore.theme_json), looks: f.config.funnelLooks }), funnelId);
        }
        await writeEngineMarker(h.env.DB, String(funnelId));
      }
      for (const { area, settings } of f.quoteAreas) {
        db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
          .run(quoteId, area, JSON.stringify(settings));
      }
      for (const s of f.sections) {
        const copy: Row = { ...sectionBefore, public_id: s.section_public_id, status: "active",
          display_mode: s.display_mode ?? null, content_json: JSON.stringify({ components: s.components }) };
        delete copy.id;
        const keys = Object.keys(copy);
        const info = db.prepare(`INSERT INTO leadgen_sections (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`)
          .run(...Object.values(copy)) as { lastInsertRowid: number | bigint };
        added.push(Number(info.lastInsertRowid));
      }
      const record = { ...h.record, ...(f.theme.dyn !== undefined && { dyn: f.theme.dyn }),
        ...(!atBase && f.theme.looks !== undefined && { looks: f.theme.looks }) };
      h.store.set(THEMES_KEY, JSON.stringify({ ...parse(h.themesJson), [h.themeId]: record }));
      const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(funnelId) as Row;
      const section = db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(sectionId) as Row;
      const side = atBase ? (await renderers()).base : h.today;
      const input = await side.resolve(h.env.DB, h.input.site_quote, funnel, h.variant);
      return await draw({ ...h, funnel, section, input }, record);
    } finally {
      db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=?, updated_at=? WHERE id=?")
        .run(funnelBefore.theme_json, funnelBefore.frame_config_json, funnelBefore.updated_at, funnelId);
      db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(sectionBefore.content_json, sectionId);
      for (const id of added) db.prepare("DELETE FROM leadgen_sections WHERE id=?").run(id);
      for (const { area, row } of areasBefore.reverse()) {
        if (!row) db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?").run(quoteId, area);
        else db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (?, ?, ?, ?)")
          .run(quoteId, area, row.json, row.updated_at);
      }
      h.store.set(THEMES_KEY, h.themesJson);
    }
  });
  queue = next.catch(() => undefined);
  return next;
}

// ponytail: strips the progress-row markers S2 added after BASE under ruling X34 (data only, no visual change);
// Also ruling X46 (S2 c08eaf2a, CONTRACT §22): a page that STORES a Poppins 300/800/900 weight (the fixture funnel's
// theme headline stores 800) loads that on-demand face and its preload, right before the robots tag.
const X46 = (s: string) => s.replace(new RegExp(`<style>(?:@font-face\\{font-family:'Poppins';font-style:normal;` +
  `font-weight:(?:300|800|900);[^}]*\\})+</style>(?:<link rel="preload" as="font" type="font/woff2" crossorigin ` +
  `href="/lg/runtime/lgfonts/poppins-(?:300|800|900)\\.[^"]*\\.woff2">)+(?=<meta name="robots")`, "g"), "");
// And S2's fix round 2 R-h′ (S2-D7 39c98556; S0 spec gate PASS, tracker 2026-12-18T23:08:46Z; draw-api §7; no §22 X id):
// on a newer-engine page the canvas and the Preview pane no longer add a second copy of the page's role-colour block
// right after the dimmed-button rule (BASE drew the same block twice). Only a block already drawn earlier is stripped.
const RH = (s: string) => s.replace(/(?<=#lg-funnel-root \.lg-btn\[aria-disabled="true"\]\{opacity:\.4\}):root\{--lg-dyn-role-[^}]*\}/g,
  (block: string, at: number) => s.lastIndexOf(block, at - 1) >= 0 ? "" : block);
export const approvedSinceBase = (s: string) => RH(X46(s.replace(/ data-lg-(?:progress-(?:label|track|fill)|step-on)(?:="")?(?=[\s>])/g, "")));
