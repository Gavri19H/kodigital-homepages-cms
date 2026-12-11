// FULL-FM: the traffic split screen's (scr-traffic-split) ten action buttons get handlers on the page. The handlers
// (widgets/r6/fm-traffic-split.ts) ride the P17 field widget's script, which every host of that screen loads (its card
// copy rows use that widget), so they are registered wherever the buttons are drawn.
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { P17_FIELD_WIDGET } from "../src/admin/leadgen/inspector/widgets/r6/p17-ids";
import { TRAFFIC_SPLIT_ACTIONS } from "../src/admin/leadgen/inspector/widgets/r6/fm-traffic-split";

const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)) as Record<string, { kind: string; action?: string; widget?: string }>;
const split = Object.entries(bindings).filter(([id]) => id.startsWith("scr-traffic-split/"));

describe("scr-traffic-split action buttons", () => {
  const script = (inspectorWidgets().find(widget => widget.id === P17_FIELD_WIDGET)!.source as { script: string }).script;

  it("the screen's action bindings are exactly the ten handled ids", () => {
    const actions = split.filter(([, b]) => b.kind === "action").map(([, b]) => b.action).sort();
    expect(actions).toEqual(Object.values(TRAFFIC_SPLIT_ACTIONS).sort());
  });

  it("the screen loads the P17 field widget, whose script registers every one of them", () => {
    expect(split.some(([, b]) => b.kind === "widget" && b.widget === P17_FIELD_WIDGET)).toBe(true);
    expect(() => new Script("(function () {" + script + "\n})")).not.toThrow();
    for (const id of Object.values(TRAFFIC_SPLIT_ACTIONS)) expect(script).toContain(`inspector.action('${id}', function (ctx)`);
  });

  it("presses the split editor's own buttons where its form is on the page, else opens that form's tab", () => {
    for (const [selector, tab] of [["#lg-a-save", "settings"], ["#lg-a-banner-save", "banner"], ["#lg-a-simulate", "simulator"],
      ["#lg-a-offer-search-btn", "participating"], ["#lg-a-participating-save", "participating"], ["#lg-a-rule-add", "rules"]]) {
      expect(script).toContain(`tsForm(ctx, '${selector}', '${tab}')`);
    }
    // Archive / Reactivate: the list page's own question and PATCH /auctions/:id { status }.
    expect(script).toContain("window.confirm(archive ? 'Archive this Auction?' : 'Reactivate this Auction?')");
    expect(script).toContain("p17Get(api + '/auctions/' + encodeURIComponent(id), 'PATCH', { status: status })");
  });
});
