// S6 T4b "different here" (CONTRACT F2): selecting a part shows the theme look in grey, a changed value gets a dot,
// one click resets to theme. The part's look is saved through S2's one save plan (planLookSave → lookSaveRequests).
// Synthetic sections and themes only.
//
// Planted cases (each must turn a test red when its rule is broken):
//   P1 (test 1) the panel also writes the old field mapped to a key → the PATCH body changes more than node.look.
//   P2 (test 4) a dot drawn for a theme-only key, or no dot for an old field at part level → dots ≠ part keys.
//   P3 (test 5) a preset chip at part level writes the old field (design_overrides) instead of the look keys → red.
import { describe, expect, it } from "vitest";
import { effectiveLook, type Looks } from "../src/public/leadgen/look/index";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { hereView, herePlan, type HereTarget } from "../src/admin/leadgen/looks-copy/here";
import { hereTabs } from "../src/admin/leadgen/looks-copy/here-panel";
import { fakeDocument, having, one } from "./helpers/dyn-look-s6-dom";

type Obj = Record<string, unknown>;
const ROLE = "answer_card" as const;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A synthetic section with two answer parts; `own` goes on the first one. */
function section(own: Obj = {}): Obj {
  return {
    public_id: "sec-a", revision: "rev-1",
    content_json: { components: [
      { type: "ButtonAnswerGroup", props: { title: "Pick one" }, ...own },
      { type: "ButtonAnswerGroup", props: { title: "Pick another" } },
    ] },
  };
}
const target = (sec: Obj, savedTheme: Looks = { [ROLE]: { "box.fill.colour": "#FAFAFA" } } as Looks, partIndex = 0): HereTarget =>
  ({ role: ROLE, section: sec, part: { partType: "ButtonAnswerGroup", partIndex }, savedTheme });
const contentOf = (body: unknown) => (body as { content_json: { components: Obj[] } }).content_json;

describe("dyn-look-s6-here: different here", () => {
  it("1. setting a part value plans exactly one stored key at part level and leaves the theme untouched (P1)", () => {
    const sec = section();
    const reqs = herePlan(target(sec), { "box.fill.colour": "#FFFFFF" });
    expect(reqs).toHaveLength(1);
    expect(reqs[0]).toMatchObject({ method: "PATCH", url: "/api/admin/leadgen/sections/sec-a", headers: { "If-Match": "rev-1" } });
    expect(Object.keys(reqs[0]!.body as Obj)).toEqual(["content_json"]);
    const want = clone(sec.content_json) as { components: Obj[] };
    want.components[0]!["look"] = { [ROLE]: { "box.fill.colour": "#FFFFFF" } };
    expect(contentOf(reqs[0]!.body)).toEqual(want);
  });

  it("2. reset removes the part key and the part draws the theme value again", () => {
    const sec = section({ look: { [ROLE]: { "box.fill.colour": "#111111" } } });
    const reqs = herePlan(target(sec), { "box.fill.colour": null });
    expect(reqs).toHaveLength(1);
    const node = contentOf(reqs[0]!.body).components[0]!;
    expect(node["look"]).toBeUndefined();
    const after = { ...sec, content_json: contentOf(reqs[0]!.body) };
    const v = hereView(target(after));
    expect(v.dots).toEqual([]);
    expect(v.values).toEqual({});
    expect(effectiveLook(ROLE, { savedTheme: target(after).savedTheme, node: node["look"] as Looks | undefined,
      old: { part: { node } }, rows: MAP_ROWS })["box.fill.colour"]).toBe("#FAFAFA");
  });

  it("3. changing a theme value changes the grey of every part without its own key, and none gets a dot", () => {
    const sec = section({ look: { [ROLE]: { "box.corners.all": 4 } } });
    for (const fill of ["#FAFAFA", "#EEEEEE"]) {
      const theme = { [ROLE]: { "box.fill.colour": fill } } as Looks;
      for (const i of [0, 1]) {
        const v = hereView(target(sec, theme, i));
        expect(v.grey["box.fill.colour"]).toBe(fill);
        expect(v.dots).not.toContain("box.fill.colour");
      }
    }
    expect(hereView(target(sec, undefined, 1)).dots).toEqual([]);
  });

  it("4. a dot shows if and only if the part key exists, own key or old field at part level (P2)", () => {
    expect(hereView(target(section({ look: { [ROLE]: { "box.fill.colour": "#123456" } } }))).dots).toEqual(["box.fill.colour"]);
    const old = hereView(target(section({ design_overrides: { border_color: "neutral" } })));
    expect(old.dots).toEqual(["box.border.colour", "box.border.style"]);
    expect(old.values).toMatchObject({ "box.border.style": "solid" });
    expect(hereView(target(section())).dots).toEqual([]);

    // Drawn: one [data-here-dot] per part key; reset clears the key and its dot.
    const doc = fakeDocument();
    const host = doc.createElement("div");
    const view = hereView(target(section({ look: { [ROLE]: { "box.fill.colour": "#123456" } } })));
    const changes: [string, unknown][] = [];
    hereTabs(host, { role: ROLE, model: lookPanelRole(ROLE), view, onChange: (k, v) => { changes.push([k, v]); } }, lookTabs);
    const dotted = () => having(host, "data-here-dot").filter(n => !n.hidden).map(n => {
      let p = n.parentNode;
      while (p && !p.hasAttribute("data-look-key")) p = p.parentNode;
      return p?.getAttribute("data-look-key");
    });
    expect(dotted()).toEqual(["box.fill.colour"]);
    // Design: plan v2 section 6 F1 and F2: the picked part's look groups are one row of tabs, exactly one open (PLAN-P07 revision
    // 3.1, WI-39: these groups move from the bottom of the inspector into the Style tab).
    const inSight = (node: any): boolean => !node || (!node.hidden && inSight(node.parentNode));
    const open = () => having(host, "data-look-tab").filter(tab => having(tab, "data-look-key").some(inSight)).map(tab => tab.getAttribute("data-look-tab"));
    expect(open()).toHaveLength(1);
    for (const group of ["box", "text", "text", "box"]) {
      one(host, "data-look-tab-toggle", group).fire("click");
      expect(open()).toEqual([group]);
    }
    expect(dotted()).toEqual(["box.fill.colour"]); // changing the tab changes no value
    one(one(host, "data-look-key", "box.fill.colour"), "data-look-reset").fire("click");
    expect(changes).toEqual([["box.fill.colour", null]]);
    expect(dotted()).toEqual([]);
  });

  it("5. a preset chip at part level plans the same keys as typing them (P3)", () => {
    const doc = fakeDocument();
    const host = doc.createElement("div");
    const chip: Obj = {};
    hereTabs(host, { role: ROLE, model: lookPanelRole(ROLE), view: hereView(target(section())),
      onChange: (k, v) => { chip[k] = v; } }, lookTabs);
    one(one(host, "data-look-preset", "part-choice/style/border"), "data-look-chip", "Neutral").fire("click");
    expect(chip).toEqual({ "box.border.colour": "border", "box.border.style": "solid" });
    const typed = herePlan(target(section()), { "box.border.colour": "border", "box.border.style": "solid" });
    expect(herePlan(target(section()), chip as never)).toEqual(typed);
    const node = contentOf(typed[0]!.body).components[0]!;
    expect(node["look"]).toEqual({ [ROLE]: { "box.border.colour": "border", "box.border.style": "solid" } });
    expect(node["design_overrides"]).toBeUndefined();
  });
});
