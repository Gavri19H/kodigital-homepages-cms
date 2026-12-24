// Demand: a setting of the header without a box for phone or computer means every width. "Show the header: Off" is off
// everywhere, also over a value stored for the computer or the phone. Planted fault: take the twins' removal out of
// writeFrameEdits, and the first four cases turn red.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { mergeThemeLooks } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { funnelLooksWithOldFields } from "../src/public/leadgen/look/precedence";
import { effectiveLook } from "../src/public/leadgen/look/project";
import type { Looks } from "../src/public/leadgen/look/shape";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { savedThemeSample } from "../src/admin/leadgen/inspector/conformance";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const V = "box.visible", A = "place.content_align", URL = `${ADMIN}/api/admin/leadgen/funnels/${FUNNEL}/frame`;
let db: ReturnType<typeof seed>;
beforeAll(() => { db = seed(); });
afterAll(() => db.close());

/** The funnel's stored looks after one change in the page frame's settings. */
async function stored(look: Obj, change: (header: Obj) => void, others: Obj = { headline: { "text.size": 27 } }): Promise<Obj | undefined> {
  db.prepare("UPDATE leadgen_funnels SET frame_config_json=?, theme_json=? WHERE public_id=?").run(
    JSON.stringify({ version: 1, template: "header-footer", header: { logo_source: "manual", logo_media_id: "b1-logo" }, progress: { style: "bar" } }),
    JSON.stringify({ looks: { ...others, header_row: look } }), FUNNEL);
  const frame = (await (await routerFetch(db)(URL, {})).json() as Obj).frame_config;
  change(frame.header);
  const res = await routerFetch(db)(URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frame_config_json: frame }) });
  expect(res.status, await res.clone().text()).toBe(200);
  const row = db.prepare("SELECT theme_json t FROM leadgen_funnels WHERE public_id=?").get(FUNNEL) as Obj;
  return JSON.parse(row.t).looks;
}
const after = async (look: Obj, change: (header: Obj) => void) => (await stored(look, change))!.header_row;

it.each([["yes for the computer", { [V + "@desktop"]: true }], ["yes for all and for the computer", { [V]: true, [V + "@desktop"]: true }], ["yes for phones", { [V + "@phone"]: true }]])(
  "Off over %s is off at every width", async (_name, look) => {
    expect(await after(look, h => { h.enabled = false; })).toEqual({ [V]: false });
  });
it("Centre over a computer's Right is centred at every width, and what is stored about showing the header stays", async () => {
  expect(await after({ [A + "@desktop"]: "right", [V + "@phone"]: false }, h => { h.logo_align = "center"; })).toEqual({ [A]: "center", [V + "@phone"]: false });
});
it("a header hidden on phones only stays so when something else is saved", async () => {
  const look = { [V + "@phone"]: false, [A + "@desktop"]: "right" };
  expect(await after(look, h => { h.row_height_px = 91; })).toEqual({ ...look, "size.row_height": 91 });
});
it("a save that changes nothing leaves the header's look alone", async () => {
  const look = { [V + "@desktop"]: true, [A + "@desktop"]: "right" };
  expect(await after(look, () => {})).toEqual(look);
});
// S0, 24 Dec: the funnel's word beats the saved theme's at every width; what the funnel does not say stays the theme's.
it.each([["Off", { [V]: false }], ["Centre", { [A]: "center" }]])("the funnel's %s takes away the theme's value for the computer and the phone, of that setting only", (_name, own) => {
  const key = Object.keys(own)[0]!, other = key === V ? A : V, theme = { [key + "@desktop"]: key === V ? true : "right", [key + "@phone"]: key === V ? true : "left", [other + "@desktop"]: key === V ? "right" : true, "size.row_height@desktop": 90 };
  expect(mergeThemeLooks({ header_row: theme }, { header_row: own }).header_row).toEqual({ ...own, [other + "@desktop"]: theme[other + "@desktop"], "size.row_height@desktop": 90 });
  expect(mergeThemeLooks({ header_row: theme }, { header_row: { "size.row_height": 70 } }).header_row).toEqual({ ...theme, "size.row_height": 70 });
});
it("another element keeps the theme's value for the computer", () => {
  expect(mergeThemeLooks({ popup: { "box.fill.colour@desktop": "#112233" } }, { popup: { "box.fill.colour": "#445566" } }).popup).toEqual({ "box.fill.colour@desktop": "#112233", "box.fill.colour": "#445566" });
});

// The editor counts the elements a funnel has looks for, so an empty one hides the header's other settings.
it("the header's setting taken back: nothing of it stays stored, not even an empty header", async () => {
  expect(await stored({ [V]: false }, h => { h.enabled = null; })).toEqual({ headline: { "text.size": 27 } });
  expect(await stored({ [V + "@desktop"]: true, [V]: false }, h => { h.enabled = null; })).toEqual({ headline: { "text.size": 27 } });
  expect(await stored({ [A]: "right" }, h => { h.logo_align = null; }, {})).toBeUndefined();
});

/** What the page draws and what the panel says, for a funnel (looks, page frame) that follows a saved theme. */
const both = (role: string, theme: Obj, own: Obj | undefined, header: Obj = {}) => {
  const saved = { [role]: theme } as never, looks = (own && { [role]: own }) as Looks | undefined, frame = { version: 1, header }, themeJson = { theme_id: "t", ...(looks && { looks }) };
  return { page: mergeThemeLooks(saved, funnelLooksWithOldFields(looks, saved, themeJson, frame))[role as "header_row"] ?? {},
    panel: effectiveLook(role, { savedTheme: saved, funnelTheme: looks, old: { funnel: { theme: themeJson, frame } }, rows: MAP_ROWS }) };
};
const BOXES: [string, string, unknown, unknown, Obj][] = [
  ["header_row", V, false, true, { enabled: false }], ["header_row", V, true, false, { enabled: true }],
  ["header_row", A, "center", "right", { logo_align: "center" }], ["header_row", A, "left", "center", { logo_align: "left" }],
  ["header_name", V, false, true, { brand_name_mode: "none" }], ["header_badge", V, false, true, { secure_badge: { enabled: false } }],
];
describe.each(BOXES)("%s %s set to %s by the funnel, over the theme's %s", (role, key, mine, theirs, field) => {
  it.each([["computers", { [key + "@desktop"]: theirs }], ["phones", { [key + "@phone"]: theirs }], ["every width, computers and phones", { [key]: theirs, [key + "@desktop"]: theirs, [key + "@phone"]: theirs }]])(
    "for %s: the funnel's counts everywhere, as a look and as the page frame's own field, on the page and in the panel", (_name, theme) => {
      for (const seen of [both(role, theme, { [key]: mine }), both(role, theme, undefined, field)]) {
        expect(seen.page, "page").toEqual({ [key]: mine });
        expect(seen.panel, "panel").toEqual({ [key]: mine });
      }
    });
  it("a value the funnel itself has for one width stays", () => {
    const own = { [key]: mine, [key + "@desktop"]: theirs };
    expect(both(role, { [key + "@desktop"]: mine, [key + "@phone"]: theirs }, own)).toEqual({ page: own, panel: own });
  });
  it("a funnel that says nothing, or only something else, keeps the theme's", () => {
    const theme = { [key]: mine, [key + "@desktop"]: theirs };
    expect(both(role, theme, undefined)).toEqual({ page: theme, panel: theme });
    if (role === "header_row") expect(both(role, theme, { "size.row_height": 70 })).toEqual({ page: { ...theme, "size.row_height": 70 }, panel: { ...theme, "size.row_height": 70 } });
  });
});
it("a value the page refuses takes nothing away", () => {
  expect(mergeThemeLooks({ header_row: { [A + "@desktop"]: "right" } }, { header_row: { [A]: "sideways" } } as never).header_row).toMatchObject({ [A + "@desktop"]: "right" });
});
it("a setting without this rule keeps its two widths, on the page and in the panel", () => {
  const theme = { "size.row_height@desktop": 90 }, own = { "size.row_height": 70 }, all = { ...theme, ...own };
  expect(both("header_row", theme, own)).toEqual({ page: all, panel: all });
});

// S0, 24 December: nobody reads "Off" while the page shows the header on computers.
describe("the switch beside a value the funnel itself has for computers or phones", () => {
  const D = V + "@desktop", P = V + "@phone", SWITCH = "theme-header/header/show-the-header";
  const put = (look: Obj, header: Obj = {}) => db.prepare("UPDATE leadgen_funnels SET frame_config_json=?, theme_json=? WHERE public_id=?").run(
    JSON.stringify({ version: 1, template: "header-footer", header, progress: { style: "bar" } }), JSON.stringify({ engine: "dyn", looks: { headline: { "text.size": 27 }, header_row: look } }), FUNNEL);
  const read = async () => await (await routerFetch(db)(URL, {})).json() as Obj;
  const send = async (frame: Obj) => { const res = await routerFetch(db)(URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frame_config_json: frame }) }); expect(res.status, await res.clone().text()).toBe(200); };
  const record = () => { const row = db.prepare("SELECT theme_json t, frame_config_json f FROM leadgen_funnels WHERE public_id=?").get(FUNNEL) as Obj; return { looks: JSON.parse(row.t).looks, header: JSON.parse(row.f).header }; };
  /** As the editor does: the funnel's own word, else what is in force. */
  const stands = (shown: Obj) => shown.frame_config.header?.enabled ?? shown.effective_frame.header.enabled;
  const COMPUTERS = "Shown on computers, hidden on phones. Off, then On shows it everywhere.", PHONES = "Shown on phones, hidden on computers. Off, then On shows it everywhere.";
  const MIXED: [string, Obj, string][] = [["off, on for computers", { [V]: false, [D]: true }, COMPUTERS], ["off, on for phones", { [V]: false, [P]: true }, PHONES],
    ["on, off for phones", { [V]: true, [P]: false }, COMPUTERS], ["on, off for computers", { [V]: true, [D]: false }, PHONES], ["only off for phones", { [P]: false }, COMPUTERS], ["only off for computers", { [D]: false }, PHONES]];
  it.each(MIXED)("%s: the switch is on with a line that says where; Off stores Off and nothing else", async (_name, look, line) => {
    put(look, { row_height_px: 60 });
    const shown = await read(), before = record();
    expect([stands(shown), shown.unmatched_notes?.[SWITCH]]).toEqual([true, line]);
    expect(shown.frame_config.header).not.toHaveProperty("enabled");
    await send(shown.frame_config);
    expect(record(), "a save that changes nothing").toEqual(before);
    await send({ ...shown.frame_config, header: { ...shown.frame_config.header, logo_align: "right" } });
    expect(record().looks.header_row, "another setting saved").toEqual({ ...look, "size.row_height": record().looks.header_row["size.row_height"], [A]: "right" });
    const again = await read();
    expect(again.unmatched_notes?.[SWITCH]).toBe(line);
    await send({ ...again.frame_config, header: { ...again.frame_config.header, enabled: false } });
    const { [V]: all, [D]: computers, [P]: phones } = record().looks.header_row;
    expect([all, computers, phones]).toEqual([false, undefined, undefined]);
    const off = await read();
    expect([stands(off), off.unmatched_notes?.[SWITCH]]).toEqual([false, undefined]);
  });
  it.each([["shown at both after all", { [V]: false, [D]: true, [P]: true }, {}, true], ["hidden at both after all", { [V]: true, [D]: false, [P]: false }, {}, false],
    ["the same word three times", { [V]: false, [D]: false, [P]: false }, {}, false], ["on alone", { [V]: true }, {}, true], ["off alone", { [V]: false }, {}, false],
    ["off in the page frame itself, which draws no header at all", { [D]: true }, { enabled: false }, false]] as [string, Obj, Obj, boolean][])(
    "%s: the switch says it, without a line", async (_name, look, header, on) => {
      put(look, header);
      const shown = await read();
      expect([stands(shown), shown.unmatched_notes?.[SWITCH]]).toEqual([on, undefined]);
      const before = record();
      await send(shown.frame_config);
      expect(record()).toEqual(before);
    });

  // The page draws the theme's looks under the funnel's own, in the page template's frame: the switch speaks for all three.
  const under = async (theme: Obj, look: Obj | undefined, frame: Obj = {}) => {
    const { kv } = makeKvStub(), url = URL.slice(ADMIN.length);
    await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ t: { ...structuredClone(savedThemeSample), id: "t", looks: { header_row: theme } } }));
    db.prepare("UPDATE leadgen_funnels SET frame_config_json=?, theme_json=? WHERE public_id=?").run(JSON.stringify({ version: 1, template: "header-footer", ...frame }),
      JSON.stringify({ engine: "dyn", theme_id: "t", ...(look && { looks: { header_row: look } }) }), FUNNEL);
    const world = { ...env(db), CACHE: kv }, shown = await (await admin.request(url, {}, world)).json() as Obj, before = record();
    const res = await admin.request(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frame_config_json: shown.frame_config }) }, world);
    expect([res.status, record()], "a save that changes nothing").toEqual([200, before]);
    return [stands(shown), shown.unmatched_notes?.[SWITCH]];
  };
  it.each([
    ["the funnel off for phones, the theme off for computers", { [D]: false }, { [P]: false }, false, undefined],
    ["the funnel only on for computers, the theme off", { [V]: false }, { [D]: true }, true, COMPUTERS],
    ["the theme off, the funnel silent", { [V]: false }, undefined, false, undefined],
    ["the theme off for computers, the funnel silent", { [D]: false }, undefined, true, PHONES],
    ["the funnel's on over a theme that is off for computers", { [D]: false }, { [V]: true }, true, undefined],
    ["the theme off for phones, the funnel mixed the other way", { [P]: false }, { [V]: true, [D]: false }, true, PHONES],
  ] as [string, Obj, Obj | undefined, boolean, string | undefined][])("%s", async (_name, theme, look, on, line) => {
    expect(await under(theme, look)).toEqual([on, line]);
  });
  it("a header that the frame itself has off is off, whatever a width says", async () => {
    expect(await under({ [D]: true }, { [P]: false }, { header: { enabled: false } })).toEqual([false, undefined]);
    put({ [P]: false }, { enabled: false });
    const shown = await read();
    expect([stands(shown), shown.unmatched_notes?.[SWITCH]]).toEqual([false, undefined]);
  });
  // The page lets an "on" for every width overrule the frame only when no value for one width stands beside it.
  it.each([
    ["off, on for computers", { [V]: false, [D]: true }, false],
    ["on, off for phones", { [V]: true, [P]: false }, false],
    ["on for every width", { [V]: true }, true],
  ] as [string, Obj, boolean][])("a page template that has the header off, the looks %s", async (_name, look, on) => {
    db.prepare("INSERT OR REPLACE INTO leadgen_frame_templates (id, public_id, name, frame_json) VALUES (902, 'lgft_off', 'Header off', ?)").run(
      JSON.stringify({ version: 1, template: "header-footer", header: { enabled: false }, progress: { style: "bar" } }));
    const funnel = db.prepare("UPDATE leadgen_funnels SET frame_template_id=? WHERE public_id=?");
    funnel.run(902, FUNNEL);
    try {
      expect(await under({}, look), "the funnel's").toEqual([on, undefined]);
      expect(await under(look, undefined), "the theme's").toEqual([on, undefined]);
    } finally { funnel.run(null, FUNNEL); }
  });
});
