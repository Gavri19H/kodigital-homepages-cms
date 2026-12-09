import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { flowArea } from "../src/public/leadgen/dynamic/l12/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { MEDIA_PENDING_REF } from "../src/public/view-models/media-url";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

const progressPack = "/lg/runtime/dyn/" + LG_DYN_PACKS["l6-progress"]!.file;
const stickPack = "/lg/runtime/dyn/" + LG_DYN_PACKS["l3-stick"]!.file;
const navPack = "/lg/runtime/dyn/" + LG_DYN_PACKS["l12-nav"]!.file;
const mediaKey = "2026/12/cover.webp";

describe("Flow screen settings in the public config", () => {
  it.each(["header", "logo"])("publishes a screen with only its %s hidden", field => {
    const flow = { v: 1, screens: [{ section: "lgs_intro", [field]: "hide" }] };
    expect(flowArea.validate(flow)).toEqual([]);
    expect(flowArea.project(flow)).toStrictEqual({ ...flow, progress_pack: progressPack });
  });

  it.each(["none", "progress", "timer_bar"])("publishes the keep-on-top choice %s", keep_on_top => {
    const flow = { v: 1, screens: [{ section: "lgs_intro", keep_on_top }] };
    expect(flowArea.validate(flow)).toEqual([]);
    expect(flowArea.project(flow)).toStrictEqual({ ...flow, stick_pack: stickPack });
  });

  it("publishes each of the theme's 14 background colours", () => {
    const flow = { v: 1, screens: FUNNEL_TOKEN_ROLES.map(role => ({
      section: "lgs_" + role, background: "role", background_role: role,
    })) };
    expect(flowArea.validate(flow)).toEqual([]);
    expect(flowArea.project(flow)).toStrictEqual({ ...flow, stick_pack: stickPack });
  });

  it("publishes a picked image as a public media URL", () => {
    const flow = { v: 1, screens: [{ section: "lgs_intro", background: "image", background_media: mediaKey }] };
    expect(flowArea.validate(flow)).toEqual([]);
    expect(flowArea.project(flow)).toStrictEqual({
      v: 1, screens: [{ section: "lgs_intro", background: "image", background_url: "/media/2026/12/cover.webp" }],
      stick_pack: stickPack,
    });
  });

  it("adds each pack when a later screen needs it", () => {
    const flow = { v: 1, screens: [
      { section: "lgs_intro", address: "welcome" },
      { section: "lgs_details", header: "hide" },
      { section: "lgs_offer", keep_on_top: "timer_bar" },
    ] };
    expect(flowArea.project(flow)).toStrictEqual({
      ...flow, nav_pack: navPack, progress_pack: progressPack, stick_pack: stickPack,
    });
  });

  it("preserves the previous JSON bytes for all existing screen fields", () => {
    const flow = { v: 1, screens: [
      { section: "lgs_intro", back: "lgs_start", report_name: "intro",
        show_when: { match: "all", conditions: [{ when: "answer:goal", op: "eq", value: "walk" }] } },
      { section: "lgs_offer", stay: true, address: "offer", quiz_end: true },
    ] };
    expect(flowArea.validate(flow)).toEqual([]);
    expect(JSON.stringify(flowArea.project(flow))).toBe(JSON.stringify({ ...flow, nav_pack: navPack }));
    expect(JSON.stringify(flowArea.project({ v: 1, screens: [] }))).toBe('{"v":1}');
    expect(flowArea.packs).toEqual(["l12"]);
  });
});

describe("Flow screen setting errors", () => {
  const invalid: Array<[string, Record<string, unknown>, string]> = [
    ["an unknown header choice", { header: "show" }, "header"],
    ["an unknown logo choice", { logo: false }, "logo"],
    ["an unknown background choice", { background: "theme" }, "background"],
    ["an unknown keep-on-top choice", { keep_on_top: "header" }, "keep_on_top"],
    ["a free colour", { background: "role", background_role: "#ffffff" }, "background_role"],
    ["a missing colour", { background: "role" }, "background_role"],
    ["a missing image", { background: "image" }, "background_media"],
    ["a colour without a background choice", { background_role: "accent" }, "background_role"],
    ["an image without a background choice", { background_media: mediaKey }, "background_media"],
    ["a colour on an image background", { background: "image", background_media: mediaKey, background_role: "accent" }, "background_role"],
    ["an image on a colour background", { background: "role", background_role: "accent", background_media: mediaKey }, "background_media"],
  ];
  for (const key of ["https://example.org/x", "data:image/png,abc", "/media/x", "../x", "a/./x", "a//x",
    "a\\x", "x?q", "x#fragment", "", " x", MEDIA_PENDING_REF]) {
    invalid.push([`image key ${JSON.stringify(key)}`, { background: "image", background_media: key }, "background_media"]);
  }

  it.each(invalid)("refuses %s and identifies its screen and field", (_name, fields, field) => {
    const flow = { v: 1, screens: [{ section: "lgs_intro", report_name: "Intro" }, { section: "lgs_offer", ...fields }] };
    expect(flowArea.validate(flow)).toEqual([expect.objectContaining({
      path: `screens[1].${field}`, message: expect.stringMatching(/lgs_offer|screen (?:row )?2/i),
    })]);
    expect(flowArea.project(flow)).toBeUndefined();
  });

  it("still refuses unknown stored fields, including the public image URL field", () => {
    const flow = { v: 1, screens: [{ section: "lgs_offer", report_name: "Offer", background_url: "/media/cover.webp" }] };
    expect(flowArea.validate(flow)).toMatchObject([{ path: "screens[0].background_url", code: "unknown_screen_setting" }]);
    expect(flowArea.project(flow)).toBeUndefined();
  });
});

describe("Flow screen settings through the admin API and D1", () => {
  let db: SqliteDb;
  const section = mintPublicId("section");
  const path = "/api/admin/leadgen/dyn/l12/flow?quote_id=1";

  beforeEach(() => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    __resetDynamicRegistryForTests();
    db = createDb();
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (1, ?, 'Walk', 'quote_funnel', '[]')`).run(mintPublicId("quote"));
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, ?, 'Welcome', 'quote_funnel', 'life', 'Welcome', '{"components":[]}')`).run(section);
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (1, 1, 0)").run();
  });
  afterEach(() => {
    db.close();
    vi.unstubAllGlobals();
    __resetDynamicRegistryForTests();
  });

  it.each([
    { name: "an image", fields: { header: "hide", logo: "hide", background: "image", background_media: mediaKey, keep_on_top: "timer_bar" } },
    { name: "a theme colour", fields: { background: "role", background_role: "surface_wash" } },
    { name: "only legacy fields", fields: { report_name: "Intro", address: "welcome" } },
  ])("round-trips a screen with $name through PUT, storage and GET", async ({ fields }) => {
    const settings = { v: 1, screens: [{ section, ...fields }] };
    expect(await call(db, "PUT", path, settings)).toEqual({ status: 200, json: { settings } });
    expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'flow'").get())
      .toEqual({ json: JSON.stringify(settings) });
    const read = await call(db, "GET", path);
    expect(read.status).toBe(200);
    expect(read.json.settings).toStrictEqual(settings);
  });
});
