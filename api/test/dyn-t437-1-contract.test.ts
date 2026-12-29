import { describe, it, expect } from "vitest";
import { rowsFor, rowsForKey } from "../src/public/leadgen/look/map";
import { ROLES } from "../src/public/leadgen/look/roles";
import { checkOf } from "../scripts/dyn-look/check7";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Connector, ConnectorsArea, PresetKey } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";

// Use the Walk presets, connector and envelope of dyn-l11-presets. No provider calls.
const keys = Object.keys(PRESETS) as PresetKey[];
const pixels = ["123456789", "987654321"];
function connector(key: PresetKey): Connector {
  const preset = PRESETS[key];
  const base = { id: "aaaaaaaa-aaaa-4aaa-8aaa-00000000000" + keys.indexOf(key), name: preset.label, kind: preset.kind, preset: key };
  if (key === "app_account") return { ...base, app_account: { base_url: "https://account.example" } };
  if (key === "facebook_server") return { ...base, facebook: { ...preset.facebook!, pixel_ids: pixels }, web: preset.defaults };
  return { ...base, web: { ...preset.defaults, url: preset.defaults.url || "https://analytics.example/g/collect" } };
}
const context: EventContext = {
  envelope: { event_id: "a7ecc888-abcd-4444-abcd-000000000001", moment: "purchase", quote_id: "quote", variant_id: "v",
    visitor_id: "Device-L11", ts: 1782387654321, test: false, props: {} },
  values: {}, page: { url: "https://walk.example/offer", clientIp: "192.0.2.1", userAgent: "Local fixture" },
};
const slides = rowsFor("part-slides");
const controls = ROLES.find(r => r.id === "slide_control")!.elements;
describe("piece 1", () => {
  for (const [id, name, key] of [
    ["T437.1-4 P06:ST-224", "dot-and-tab-colour", "dot_tab_colour"],
    ["T437.1-5 P05:ST-088", "move-between-slides-with", "nav"],
  ] as const) it(id + " maps " + name + " to the rendered slide controls", () => {
    const row = slides.find(x => x.control.endsWith("/" + name));
    const actual = [row?.kind, row?.role, row?.look.join(","), row?.binding.path];
    expect.soft(actual.join(" "), "Open " + name + " saw " + actual.join("/") + ", expected a slide_control Look value")
      .toMatch(new RegExp("^look slide_control \\S+ props[.]dyn[.]show_as[.]" + key + "$"));
    expect.soft(controls.some(e => e.part === "part-slides" && /data-lg-slide/.test(e.selector)),
      "Apply " + name + " saw " + JSON.stringify(controls) + ", expected a Slides selector").toBe(true);
    if (key === "nav") expect(row?.binding.valueMap.map(x => x.stored)).toEqual(["dots","dashes","tabs","arrows","swipe"]);
  });

  it("T437.1-6 P03:ST-134 Height reaches both hydration roots through slot only", () => {
    const rows = rowsForKey("slot", "size.height");
    const roots = ROLES.find(r => r.id === "slot")!.elements;
    for (const [entry, selector] of [["part-slider",".lg-range"],["part-story",'[data-lg-dyn="Story"]']] as const) {
      const row = rowsFor(entry).find(r => r.control.endsWith("/height"))!;
      expect.soft(rows.includes(row) && row.kind === "look" && row.role === "slot" && row.look.includes("size.height"),
        entry + " Height saw " + JSON.stringify([row.kind,row.role,row.look]) + ", expected slot.size.height").toBe(true);
      expect(roots).toContainEqual({part:entry,selector,only:["size.height"]});
    }
    expect(checkOf("size.height")!.samples.length).toBeGreaterThan(0);
  });

  it("T437.2-8 P09:R7-071 finishing before email builds quiz_completed and one I2 for each visitor", async () => {
    const c = connector("amplitude");
    for (const visitor of ["Device-One","Device-Two"]) {
      const events = [];
      for (const [i, cell] of PRESETS.amplitude.defaultCells.quote_completed!.entries()) {
        const ctx = {...context, envelope:{...context.envelope, moment:"quote_completed" as const, visitor_id:visitor},
          values:{"answer:stress_symptoms":["stress"],"answer:physical_barriers":["knees"]}};
        const requests = await buildCellRequests(c, {...cell, connector_id:c.id, key:"completed-"+i}, ctx, PRESETS.amplitude);
        for (const req of requests) events.push(...JSON.parse(req.body!).events);
      }
      expect(events.map(e => e.event_type).sort()).toEqual(["$identify","quiz_completed"]);
      const set = events.find(e => e.event_type === "$identify").user_properties.$set;
      expect(set.pain_points).toEqual(["stress","knees"]);
      expect.soft(set.quiz_completed, visitor + " finished, I2 saw " + JSON.stringify(set) + ", expected quiz_completed=true before email").toBe(true);
    }
  });

  for (const moment of ["answer","button_tapped"] as const) it("T437.2-9 P09:R7-245 refuse hidden password on " + moment, () => {
    const c = connector("app_account");
    const password = PRESETS.app_account.defaultCells.button_tapped!.find(x => x.op === "set_password")!;
    const cell = {...password, connector_id:c.id, key:"password", rules:{...password.rules,parts:["go"]}};
    const area: ConnectorsArea = {v:1, connectors:[c], plan:[{moment,cells:[cell]}]};
    const check = () => validateConnectorsForSave(area,{secretAnswerKeys:["password"]});
    expect(check(), "Save Set the password on " + moment + " for plain Continue saw acceptance, expected a password/tap warning")
      .toEqual(expect.arrayContaining([expect.objectContaining({message:expect.stringMatching(/password|hidden.typing|create.account/i)})]));
  });
});
