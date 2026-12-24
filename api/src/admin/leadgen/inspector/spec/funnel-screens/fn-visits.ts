import type { ScalarBinding } from "../../types";
import { collector, screen } from "./shared";

export const entry = "fn-visits";
const visits = screen(entry);
const { bindings, pendingReasons, bind } = collector();

function flowScalar(tab: string, label: string, path: string,
  options: Pick<ScalarBinding, "presence" | "number" | "valueMap" | "absentOption">) {
  bindings[visits(tab, label)[0]!] = { kind: "scalar", owner: "quote-area:flow", path, key: "existing:" + path, ...options };
}

// flow-tab.ts:150–167 and :517. Switching on an absent setting uses the form's own initial value.
// Presence preserves a saved day count or click-ID list when the switch is already on.
flowScalar("Progress", "Remember progress", "remember", { presence: { on: { days: 30 } } });
flowScalar("Progress", "Keep progress for", "remember.days", { absentOption: "", number: { min: 1, max: 365, step: 1 } });
flowScalar("From the link", "Keep ad details for 90 days", "ads", { presence: { on: {} } });
flowScalar("From the link", "Apply codes from the link (promo, coupon, ref)", "codes", { presence: { on: true } });

// Link rows (screen, who can open it, link per active site, + Add a link, Remove), link answers and extra
// click IDs are the Flow tab's own form; the whole block moves with its "Save flow settings" (flow-tab.ts:92,
// :396, :483). Inside the inspector the form hides its copies of the settings bound above (flow-tab.ts <style>).
// Who can open it is per link row, so it stays in the row (no inspector row picker exists for Flow links).
bind({
  kind: "widget", widget: "funnel-board", owner: "quote-area:flow", owns: [],
  config: { selector: "[data-l12-flow]" },
  covers: [
    ...visits("Links to a screen", "Screen", "Who can open it", "Link per active site", "+ Add a link"),
    ...visits("From the link", "Answers from the link", "Extra click ID names"),
  ],
});

export { bindings, pendingReasons };
