// X5 — M5 red line: the flag-off editor (?inspector=1) serves exactly the bytes 18a31ccb (live) serves.
// Every pin below was computed on 18a31ccb with the same code (B/R6/X5/tools/groups.mts, pins.mts, bundle.mjs).
// A full-editor change belongs behind the flag: slots.ts v2Script / v2Only / classicDefaultProps, or a
// renderSectionStudio branch on `inspector`. Never re-pin these to make a change pass.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { dynInspectorGroupsFor, studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { createDb, page } from "./helpers/x06-a2-sqlite";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";

const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16) + " " + s.length;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// groups.mts on 18a31ccb: every classic dyn group's script and panel, the palette tiles, the island's dyn script.
// CR-S8-5 (F9 format row) and CR-S8-8 (B4 side_by_side rule) re-pinned these, approved by S0 2026-12-17.
// Contract X123 (2) re-pinned the checkout group's html and the panels for ONE sentence, +25 bytes: the sample text of 'Plan did not
// load' follows the sentence a buyer reads since X105 (12), that nothing was charged. No visitor's page changes by it.
const CLASSIC = [
  "group vars script 5f72b7ca7b7d53b6 61157 html 3cbb4aeee8574a7d 25",
  "group vars_section script cec1f6a2a2f7238f 65726 html a9c8ae9e1639bc39 114",
  "group answer_media script 1818bc36b40c0534 10644 html 668eee96b5f77f5b 7006",
  "group only_this script d437c97f491de474 1483 html a06fdd6c812d388f 204",
  "group after_answer script a78ca4baf3759e2f 47508 html 5524e1e0f5f18875 3071",
  "group units script d591319cc8897d46 12423 html e771979b3acf12d5 3799",
  "group choice_units script bce6a4a1a2f6652f 12429 html 1226d0499ef41495 3773",
  "group number_look script 2e6dcb347dab9234 1404 html 313bf67305239396 183",
  "group hidden_typing script a12465acd40d67be 4026 html b57b3ee5e9d10246 1479",
  "group tick_box script bbe5712683546a59 1802 html 25d1fef4fcfee1bf 601",
  "group linked_words script 5caf2367f30e2c18 7064 html 5742cafb639f72bb 1626",
  "group choice_look script e715f9e9cfe1d5ee 3137 html d92cbb646fb542ed 729",
  "group count_up script 7bb5ea49d36ed52c 4828 html fc739b709e7520a1 966",
  "group media script c24776fb0323824d 5004 html 3d3e89707e340c16 910",
  "group compare script dc4df493839698c3 31451 html 4000326b2616ace3 6030",
  "group highlight script 0ad3a34d957abcb6 7771 html 8e63be7ab3aa5515 2046",
  "group clamp script f0800ce91c3b0011 4730 html f18d0e4a8be70a21 1282",
  "group icon_list script 3ff685240a8b0be8 2196 html 7d0fd7d745f3329d 663",
  "group show_as script 736eaf10ffba4f53 36199 html 9ac96e6da1961474 12985",
  "group limit script 10ae2e10d7fd931d 1941 html 47998b34d6e98a98 2523",
  "group stick script 0086dabfeb744294 2047 html 1dce47a323f4c024 517",
  "group card_colour script 72303892d5da2b43 1485 html 2d5f390b0b89103c 2387",
  "group button_action script d2fb759073f5ae6e 49304 html 1d00fb8f89fc28ec 9559",
  "group continue_timing script 8ef9bff6d6cb2aaa 6222 html e119aceef082a83a 2590",
  "group motion script b0e7893a635374e3 3434 html 54241f40f6baa86a 2483",
  "group motion_timeline script ff61b31448674040 8072 html 02955499884d57ca 983",
  "group l6_visual script c48e2d58c26a7169 57906 html c00e9db70921e160 15458",
  "group l6_visual_kind script 7990906065e069a9 47054 html 11df8e4d313dd98c 56151",
  "group l6_visual_style script 96129e133d8ba8c9 1817 html cb75914807e4af97 1314",
  "group l6_rating script 8da4d88c3f9c0f42 8256 html 26fc721786f8da42 2029",
  "group l7_show_as script f6db384165d69e66 939 html 19415eb39391dc28 690",
  "group checkout script 0904608c4b253e8d 70965 html 9d7b1f4bead1fc95 53273",
  "tile visual_chart_ring_sc {\"kind\":\"line\",\"fill\":{\"mode\":\"value\",\"seconds\":1,\"show\":\"none\"},\"start\":{\"num\":0},\"end\":{\"num\":100},\"line\":{\"shape\":\"ease_out\",\"points\":4,\"labels\":\"ends\",\"area\":false,\"gradient\":false}}",
  "tile rating_stars_review_ {\"stars\":5,\"colour\":\"success\",\"show\":\"stars\"}",
  "tile checkout {\"mode\":\"buy\",\"show\":{\"plans\":true,\"summary\":false,\"payment\":true,\"guarantee\":false},\"plans_look\":\"theme\",\"price_shown\":\"per_day\"}",
  "tile stat_number_big_figu {\"number\":{\"num\":150}}",
  "tile icon_list_benefits_c {\"role\":\"body\",\"text\":\"Zone 2 walking plans\\nPrivate community\\nSleep tips\\nRewards\",\"dyn\":{\"icon_list\":{\"items\":[{\"icon\":{\"kind\":\"emoji\",\"emoji\":\"\ud83d\udeb6\"},\"title\":\"Zone 2 walking plans\",\"line\":\"Daily walks at your fat-burning pace\"},{\"icon\":{\"kind\":\"emoji\",\"emoji\":\"\ud83d\udc65\"},\"title\":\"Private community\",\"line\":\"Walk with people who get it\"},{\"icon\":{\"kind\":\"emoji\",\"emoji\":\"\ud83c\udf19\"},\"title\":\"Sleep tips\",\"line\":\"Walks proven to improve rest\"},{\"icon\":{\"kind\":\"emoji\",\"emoji\":\"\ud83c\udfc6\"},\"title\":\"Rewards\",\"line\":\"Earn while you walk\"}],\"columns_phones\":2}}}",
  "tile testimonials_carouse {\"reviews\":[{\"stars\":5,\"text\":\"Review text\",\"name\":\"Reviewer name\"}]}",
  "tile slides_auto_advancin {\"slides\":[{\"text\":\"First slide\",\"time\":3},{\"text\":\"Second slide\",\"time\":3}]}",
  "tile tabs_stages_journey_ {\"stages\":[{\"tab\":\"Stage 1\",\"title\":\"First stage\",\"text\":\"Introduce the first step of your plan.\"},{\"tab\":\"Stage 2\",\"title\":\"Second stage\",\"text\":\"Describe the next step of your plan.\"}]}",
  "tile timer_countdown_digi {}",
  "tile loading_steps_loader {\"steps\":[\"Step one\",\"Step two\"]}",
  "tile in-page_progress_ste {}",
  "tile get-app {\"badge_look\":\"rating\"}",
  "client efa9bfbcf363c8ad 590213",
  "panels 35677e2a7c884a41 196217 d92d33b1afa9c4e6 3114 0fd78e06c9431bc8 5107",
];

// pins.mts on 18a31ccb: [section, html sha, html length, island script sha, island script length].
// Batch 3 (S0 row 3796) re-pinned these for exactly three places, both editors: the title and the subtitle are boxes that keep a line
// break (an <input> drops a stored one when the section is opened and saved), and "+ Add choice" keeps the new row at once.
// The script again for one place, both editors: Archive keeps the section and asks about unsaved changes (S0 row 3887).
const PAGES: [string, string, number, string, number][] = [
  ["lgs_01KZ18T46WAPWY3HXPT665X76A", "62d62680fa2158ec914b3b38693ecb6236e901ab0a2979eaa077e052bbfba31b", 538792, "88aff20716a7f3f08cf3ff119ff53a4719ec055535650d23f0d0a975e5c76987", 1479136],
  ["lgs_01M0A3MFTHYKZ3PE9Z77A4EY1J", "a3b376ce98d4e3415433daa4acf54f0a933f49085f111bb15bb0cf4b07866a5c", 518454, "88aff20716a7f3f08cf3ff119ff53a4719ec055535650d23f0d0a975e5c76987", 1479136],
  ["lgs_01M99DK0D4WYCZG2FNCPZHWEQ2", "5136b2c1be229a2e913d2d8a95b8c27549d188de4ff4b003dedfa0a5768dafc8", 525108, "88aff20716a7f3f08cf3ff119ff53a4719ec055535650d23f0d0a975e5c76987", 1479136],
  ["lgs_x5synthetic", "71d2007169ad69eb3d44dbc5d99f20e2f6b231d6d6ba6a89704ad2d5e4137307", 524263, "88aff20716a7f3f08cf3ff119ff53a4719ec055535650d23f0d0a975e5c76987", 1479136],
];

// Contract X123 (2), the same ONE sentence (see CLASSIC): [html sha, html length] of the PAGES above as they are served now, +25 bytes
// each. The scripts didn't change. With the old sentence put back, the html is byte for byte the one pinned in PAGES.
const PAGES_NOW: [string, number][] = [
  ["74313a6e82c99c9c92059e30abb21b8518001c406b66390d89a145e98700a0e8", 538817],
  ["617a1ca34cc7ecf6a8df2897cd818e8ce57d980410d33069be4a61953a27bb0c", 518479],
  ["d23c00085b005c7abd84b7c82c70ebaa81932d30194b7e58a653f2f42d717fab", 525133],
  ["a9dc5115e838da842770f02031742a4f93e7cb217165bbffc447e852060b0535", 524288],
];
const SENTENCE_NOW = "We couldn&#39;t load this plan&#39;s price, so nothing was charged. Please try again.";
const SENTENCE_BEFORE = "We couldn&#39;t load this membership plan. Please try again.";

// bundle.mjs on 18a31ccb: the functions classic pages embed with embedFn (quote editor: pixelFieldIssue; dyn
// auction: priceListWarning, shareSegments), as the Worker bundle prints them. A new top-level name elsewhere
// in the Worker renames their locals (fields3 -> fields8) and changes the classic pages' bytes.
const EMBEDDED: Record<string, string> = {
  pixelFieldIssue: "7e5edfb3b791f508 1492",
  priceListWarning: "d2422d34b586b0c3 428",
  shareSegments: "a576233038239911 458",
};

describe("X5 flag-off editor bytes (M5 red line)", () => {
  it("serves the classic dyn groups, palette and island script of 18a31ccb", () => {
    ensureDynamicRegistered();
    const lines = [
      ...dynInspectorGroupsFor(false).map(g => `group ${g.key} script ${short(g.script)} html ${short(g.html())}`),
      ...dynLibraryTiles().map(t => `tile ${t.dataName.slice(0, 20).replace(/ /g, "_")} ${JSON.stringify(t.classicDefaultProps ?? t.defaultProps)}`),
      `client ${short(studioDynClient(false)!.script)}`,
    ];
    const panels = studioDynInspectorPanels(false);
    lines.push(`panels ${short(panels.content)} ${short(panels.style)} ${short(panels.motion)}`);
    expect(lines).toEqual(CLASSIC);
  });

  it("renders the flag-off Studio of real sections and a choice-look section byte-identical to 18a31ccb", () => {
    ensureDynamicRegistered();
    const views = JSON.parse(readFileSync(new URL("./fixtures/x5-classic-sections.json", import.meta.url), "utf8")) as StudioSectionView[];
    const synthetic: StudioSectionView = {
      public_id: "lgs_x5synthetic", section_name: "X5 synthetic", status: "active", activity: "auto", vertical: "auto",
      headline_text: "Pick one", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
      content: { components: [
        { type: "QuestionHeadline", question_id: "h1", props: { text: "Pick one" } },
        { type: "ButtonAnswerGroup", question_id: "q1", props: { choices: [{ value: "a", label: "A" }, { value: "b", label: "B" }], dyn: { choice_look: { look: "list_circles" } } } },
        { type: "TextBlock", question_id: "t1", props: { role: "body", text: "Note" } },
        { type: "ContinueButton", question_id: "c1", props: { label: "Next" } },
      ] } as unknown as StudioSectionView["content"],
    };
    const summary = { publishable: true, status: "ok" as const, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
    const pages = [...views, synthetic].map(view => ({ id: view.public_id, html: renderSectionStudio(view, summary, "<span>Active</span>", false, 0, false, []) }));
    const pins = (read: (html: string) => string) => pages.map(({ id, html }) =>
      [id, sha(read(html)), read(html).length, sha(SECTION_STUDIO_SCRIPT), SECTION_STUDIO_SCRIPT.length]);
    expect(pins(html => html)).toEqual(PAGES.map(([id, , , script, size], i) => [id, ...PAGES_NOW[i]!, script, size]));
    expect(pages.map(({ html }) => html.split(SENTENCE_NOW).length - 1)).toEqual([1, 1, 1, 1]);
    expect(pins(html => html.replace(SENTENCE_NOW, SENTENCE_BEFORE))).toEqual(PAGES);
  });

  it("serves the pinned Studio script at the explicit ?inspector=1 fallback", async () => {
    const db = createDb();
    try {
      const html = await page(db, "/admin/leadgen/sections/new?inspector=1");
      expect(html.includes(SECTION_STUDIO_SCRIPT)).toBe(true);
      // The route also provides rule fields. Its dynamic client is the exact one pinned above.
      const client = studioDynClient(false)!.script;
      expect(CLASSIC).toContain(`client ${short(client)}`);
      expect(html.includes(client)).toBe(true);
      expect(html.includes('<div class="lg-insp" data-insp-root')).toBe(false);
    } finally {
      db.close();
    }
  });

  it("keeps the functions classic pages embed as the Worker bundle printed them on 18a31ccb", async () => {
    const api = join(import.meta.dirname, "..");
    const out = await build({
      entryPoints: [join(api, "src/index.ts")], bundle: true, write: false, format: "esm", target: "es2024", keepNames: true,
      conditions: ["workerd", "worker", "browser"], platform: "neutral", mainFields: ["browser", "module", "main"],
      external: ["cloudflare:*", "node:*", "__STATIC_CONTENT_MANIFEST"], loader: { ".js": "jsx", ".mjs": "jsx", ".cjs": "jsx" },
      logLevel: "silent", absWorkingDir: api,
    });
    const text = out.outputFiles[0]!.text;
    // A function's own source: from its declaration to the brace that closes it (skipping strings, comments, regexes).
    function body(start: number): string {
      let depth = 0;
      for (let i = text.indexOf("{", start); i < text.length; i++) {
        const c = text[i]!;
        if (c === "'" || c === '"' || c === "`") { for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++; continue; }
        if (c === "/" && text[i + 1] === "/") { i = text.indexOf("\n", i); continue; }
        if (c === "/" && text[i + 1] === "*") { i = text.indexOf("*/", i) + 1; continue; }
        if (c === "/") {
          const before = text.slice(Math.max(0, i - 40), i).trimEnd();
          if ("(,=:[!&|?{};+-*%<>~^".includes(before.slice(-1)) || before.endsWith("return")) {
            for (i++; i < text.length && text[i] !== "/"; i++) {
              if (text[i] === "\\") i++;
              else if (text[i] === "[") { for (i++; text[i] !== "]"; i++) if (text[i] === "\\") i++; }
            }
            continue;
          }
        }
        if (c === "{") depth++;
        if (c === "}" && --depth === 0) return text.slice(start, i + 1);
      }
      throw new Error("unbalanced function body");
    }
    // Every embedFn use names its function; the pinned ones must still be embedded.
    const embedded = new Set<string>();
    (function walk(dir: string) {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith(".ts")) for (const m of readFileSync(path, "utf8").matchAll(/embedFn\(([A-Za-z_$][\w$]*)\)/g)) embedded.add(m[1]!);
      }
    })(join(api, "src"));
    const printed = Object.fromEntries(Object.keys(EMBEDDED).map(name => {
      expect(embedded.has(name), name).toBe(true);
      const hits = [...text.matchAll(new RegExp("\\n(?:async )?function " + name + "\\d*\\(", "g"))];
      expect(hits.length, name).toBe(1);
      return [name, short(body(hits[0]!.index! + 1))];
    }));
    expect(printed).toEqual(EMBEDDED);
  }, 60_000);
});
