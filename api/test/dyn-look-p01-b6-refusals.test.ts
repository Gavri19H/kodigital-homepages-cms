import { expect, it } from "vitest";
import { lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import { herePlan } from "../src/admin/leadgen/looks-copy/here";

// A valid text size must not hide the layout refusal in a requests-only preview.
function expectLayoutRefusal(preview: () => unknown) {
  expect(preview).toThrow(expect.toSatisfy((error: unknown) =>
    error instanceof Error && error.message.includes("place.layout") &&
    error.message.includes("Layout is not offered on the button.")));
}

it("B6 · herePlan names the refused button layout alongside a valid part edit", () => {
  const section = {
    public_id: "section-a", revision: "opened",
    content_json: { components: [{ type: "ContinueButton", props: { label: "Next" } }] },
  };
  const part = { partType: "ContinueButton", partIndex: 0 };
  expectLayoutRefusal(() => herePlan({ section, part, role: "button" },
    { "text.size": 17, "place.layout": "row" }));
});

it("B6 · lookSaveBuilder names the refused button layout alongside a valid theme edit", () => {
  expectLayoutRefusal(() => lookSaveBuilder({
    scope: "funnel", targetId: "funnel-a", role: "button",
    changes: { "text.size": 17, "place.layout": "row" },
  }, { theme: {}, frame: {} }));
});
