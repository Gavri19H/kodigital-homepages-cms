import { expect, it } from "vitest";
import { panelKeyOffered } from "../src/admin/leadgen/look-panel/model";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { MAP_ROWS, rowsFor } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import type { Looks } from "../src/public/leadgen/look/shape";
import { partLookRows } from "../src/public/leadgen/look/write-through";

const part = { type: "InPageProgress", question_id: "steps", props: { step_names: ["Start", "Finish"], current: 2 } };
const frame = { progress: { style: "dyn_sections" } };

it.each(["numbered", "filled_circles", "dots", "bar", "segments", "down_page"])(
  "draws the saved %s track through the in-page part without changing frame progress", variant => {
    expect(panelKeyOffered("progress_track", "place.variant", "funnel")).toBe(true);
    const changes = { "place.variant": variant };
    const plan = planLookSave({ scope: "funnel", targetId: "example", current: { theme: {}, frame },
      rows: MAP_ROWS, role: "progress_track", changes });
    const requests = lookSaveRequests(plan);
    expect(requests).toHaveLength(1);
    const { looks } = requests[0]!.body as { looks: Looks };
    expect(looks).toEqual({ progress_track: changes });
    expect(markupRecord(frame, looks, rowsFor("theme-progress"))).toBe(frame);

    const old = { ...part, props: { ...part.props, look: variant } };
    const rows = partLookRows(part);
    expect(effectiveLook("progress_track", { rows, old: { part: { node: old } } })).toEqual(changes);
    const view = markupRecord(part, looks, rows);
    expect(view).toEqual(old);
    expect(renderComponent(view, defaultFunnelDesign)).toContain(`data-lg-inpage-progress="${variant}"`);
    expect(toPublicComponent(view).props).toEqual(old.props);
    expect(part.props).not.toHaveProperty("look");
  },
);

it("keeps the original in-page markup and config bytes without a stored variant", () => {
  for (const node of [part, { ...part, props: { ...part.props, look: "dots" } }]) {
    const html = renderComponent(node, defaultFunnelDesign);
    const config = JSON.stringify(toPublicComponent(node));
    for (const looks of [undefined, { progress_track: { "size.height": "4px" } }]) {
      const view = markupRecord(node, looks, partLookRows(node));
      expect(view).toBe(node);
      expect(renderComponent(view, defaultFunnelDesign)).toBe(html);
      expect(JSON.stringify(toPublicComponent(view))).toBe(config);
    }
  }
});
