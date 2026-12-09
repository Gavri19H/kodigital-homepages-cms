import { expect, it, vi } from "vitest";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
it("publishes Pause while touched on a Story deck", ({ onTestFinished }) => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const props = { slides: [{ text: "Welcome", time: 3 }], dyn: { show_as: { mode: "slides", pause_while_touched: true } } };
  expect(toPublicComponent({ type: "Story", props }).dyn?.show_as).toMatchObject(props.dyn.show_as);
});
