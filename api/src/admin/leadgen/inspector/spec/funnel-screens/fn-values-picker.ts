import { collector, screen } from "./shared";

export const entry = "fn-values-picker";
const picker = screen(entry);
const { bindings, pendingReasons, bind } = collector();

bind({
  kind: "widget", widget: "values", owns: ["props.dyn.vars"],
  covers: [
    ...picker("Insert", "Values from answers", "Search values", "Answers (only from screens before this one)",
      "Calculations", "Timers", "Ready-made", "Clear value"),
    ...picker("Format", "Show it as", "Round to", "Unit", "Letters", "If there is no answer, show"),
    ...picker("Preview", "Sample visitor", "Shows"),
  ],
});

export { bindings, pendingReasons };
