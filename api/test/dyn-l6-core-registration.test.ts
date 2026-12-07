import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { packsFor } from "../src/public/leadgen/dynamic/registry";

const forecast = {
  type: "Visual", question_id: "forecast",
  props: { ...defaultVisualProps("line"), start: { var: "answer:weight" }, end: { var: "answer:goal" } },
};

it("loads the shared formatter before a chart that only has picked endpoints", () => {
  const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
  const { config }: { config: LeadgenPublicConfig } = JSON.parse(readFileSync(fixture, "utf8"));
  const part = toPublicComponent(forecast);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  const first = config.sections[0]!;
  first.components.push({ ...part, question_id: forecast.question_id, props: part.props! });
  const packs = packsFor(config).first;
  expect(packs).toContain("l1");
  expect(packs.indexOf("l1")).toBeLessThan(packs.indexOf("l6"));
});

it("carries chosen start and goal ticks from a saved Visual into visitor props", () => {
  const axis_ticks = { start_label: "NOW", goal_label: "MAR", every_month: false };
  const node = { ...forecast, props: { ...forecast.props, axis_ticks } };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(toPublicComponent(node).props).toMatchObject({ axis_ticks });
});

it("reports invalid tick settings at their fields and projects only supported values", () => {
  const axis_ticks = { start_label: 7, goal_label: "MAR", every_month: "false", other: "unused" };
  const node = { ...forecast, props: { ...forecast.props, axis_ticks } };
  const { errors } = validateSectionContent({ components: [node] });
  expect(errors.map(error => error.path).sort()).toEqual([
    "components[0].props.axis_ticks.every_month", "components[0].props.axis_ticks.other", "components[0].props.axis_ticks.start_label",
  ]);
  expect(toPublicComponent(node).props?.axis_ticks).toEqual({ goal_label: "MAR" });
});
