import { describe, expect, it } from "vitest";
import { next, publishChecks } from "./helpers/publish-checks";

const t = publishChecks();

// R8-058 "Publishing warns about a Spacer beside a part with its own space".
describe("a Spacer beside a part with its own space", () => {
  const rows = () => t.rows("space_twice");
  const text = (space?: string) => ({ type: "TextBlock", question_id: "words",
    props: { text: "Hello", ...(space && { dyn: { spacing: { space_above_below: space } } }) } });
  let ids = 0;
  const part = (type: string, props: object, children?: unknown[]) => ({ type, question_id: "p" + ++ids, props, ...(children && { children }) });
  const spacer = () => part("Spacer", { size: "m" });
  const line = () => part("Spacer", { size: "m", variant: "line" });
  const group = (type: string, props: object, ...children: unknown[]) => part(type, props, children);

  it.each([
    ["above it", [spacer(), text("l")]],
    ["below it", [text("xs"), spacer()]],
    ["on both sides, once", [spacer(), text("l"), spacer()]],
    ["inside a card", [group("CardPanel", {}, text("l"), spacer())]],
  ])("is named: %s", async (_where, parts) => {
    const screen = await t.section("Welcome", [...parts, next]);
    await t.place([screen]);
    expect(await rows()).toEqual([expect.objectContaining({ path: `activation.check.space_twice.${screen.public_id}.words`, severity: "warning",
      message: expect.stringMatching(/“Welcome”.*Space above and below.*Spacer/) })]);
    await t.edit(screen, text(), spacer(), next);
    expect(await rows()).toEqual([]);
  });

  it("is not named when only one of the two makes the space", async () => {
    const screen = await t.section("Welcome", [text("l"), next]);
    await t.place([screen]);
    for (const parts of [
      [text("l")], [text(), spacer()], [text("none"), spacer()], [text("l"), line()], [text("l"), { ...text(), question_id: "other" }, spacer()],
      [group("Stack", { direction: "horizontal" }, text("l"), spacer())], [group("Columns", {}, text("l"), spacer())],
    ]) {
      await t.edit(screen, ...parts, next);
      expect(await rows(), JSON.stringify(parts)).toEqual([]);
    }
  });
});
