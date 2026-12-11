import { expect, it } from "vitest";
import { projectTrustLook, readLogoRows } from "../src/public/leadgen/dynamic/trust/model";

const nativeStrip = {
  type: "LogoStrip",
  props: { logos: [{ mediaId: "2026/08/18/fc0a5e52-3d12-4557-9113-19d69849f295.png", size: "m" }],
    items: [{ icon: "✓", text: "Secure" }] },
};

it("keeps legacy logo settings and an explicitly cleared badge list from displaying old badge copy", () => {
  expect(projectTrustLook({ logo_colour: "greyed_out" }, nativeStrip)).toEqual({ logo_colour: "greyed_out" });
  expect(projectTrustLook({ show: "both", badges: [] }, nativeStrip)?.badges).toEqual([]);
  expect(projectTrustLook({ show: "both" }, nativeStrip)?.badges).toEqual(nativeStrip.props.items);
});

it("accepts uploaded logo keys and rejects incomplete or non-library selections", () => {
  expect(readLogoRows(nativeStrip.props.logos).problems).toEqual([]);
  for (const mediaId of [" __pending__ ", "/unselected", "old/../unknown", "https://example.org/logo.png"]) {
    expect(readLogoRows([{ mediaId }]).problems.map(issue => issue.path)).toEqual(["[0].mediaId"]);
  }
});
