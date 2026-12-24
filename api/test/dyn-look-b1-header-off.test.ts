// Demand: a setting of the header without a box for phone or computer means every width. "Show the header: Off" is off
// everywhere, also over a value stored for the computer or the phone. Planted fault: take the twins' removal out of
// writeFrameEdits, and the first four cases turn red.
import { afterAll, beforeAll, expect, it } from "vitest";
import { mergeThemeLooks } from "../src/public/leadgen/look/css";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";

type Obj = Record<string, any>;
const V = "box.visible", A = "place.content_align", URL = `${ADMIN}/api/admin/leadgen/funnels/${FUNNEL}/frame`;
let db: ReturnType<typeof seed>;
beforeAll(() => { db = seed(); });
afterAll(() => db.close());

/** The header's stored look after one change in the page frame's settings. */
async function after(look: Obj, change: (header: Obj) => void): Promise<Obj> {
  db.prepare("UPDATE leadgen_funnels SET frame_config_json=?, theme_json=? WHERE public_id=?").run(
    JSON.stringify({ version: 1, template: "header-footer", header: { logo_source: "manual", logo_media_id: "b1-logo" }, progress: { style: "bar" } }),
    JSON.stringify({ looks: { headline: { "text.size": 27 }, header_row: look } }), FUNNEL);
  const frame = (await (await routerFetch(db)(URL, {})).json() as Obj).frame_config;
  change(frame.header);
  const res = await routerFetch(db)(URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frame_config_json: frame }) });
  expect(res.status, await res.clone().text()).toBe(200);
  const row = db.prepare("SELECT theme_json t FROM leadgen_funnels WHERE public_id=?").get(FUNNEL) as Obj;
  return JSON.parse(row.t).looks.header_row ?? {};
}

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
