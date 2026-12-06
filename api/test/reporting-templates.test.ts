import { describe, expect, it } from "vitest";

import { REPORT_TEMPLATES } from "../src/admin/reporting/app/catalog";
import { displayReason } from "../src/admin/reporting/app/display-rules";

// Found at the 3 Dec go-live: four templates opened in a chart their own measures could
// not satisfy, so Run preview and Save stayed disabled until the user picked Table.
describe("report templates open ready to run", () => {
  for (const template of REPORT_TEMPLATES) {
    it(`${template.name} passes the screen's display rule as shipped`, () => {
      expect(displayReason(template.display, template.dataset, template.dimensions, template.measures, []))
        .toBeNull();
    });
  }
});
