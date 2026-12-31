type Obj = Record<string, unknown>;
const props = (node: Obj): Obj => (node.props ??= {}) as Obj;

function keepDefaults(): void {}

export const parts: Readonly<Record<string, (node: Obj) => void>> = {
  "part-headline": keepDefaults,
  "part-subheadline": keepDefaults,
  // The Highlight tile draws a number. Only a matching phrase draws the highlight inside body copy.
  "part-text": node => {
    Object.assign(props(node), {
      text: "Review the next step.",
      dyn: { highlight: { words: ["next step"] } },
    });
  },
  "part-highlight": node => { props(node).number = { num: 42 }; },
  "part-table": node => {
    Object.assign(props(node), {
      columns: ["Item", "Count"],
      rows: [[{ text: "Options" }, { text: "3" }]],
    });
  },
  "part-iconlist": keepDefaults,
  "part-trust": node => { props(node).items = [{ icon: "✓", text: "Details checked" }]; },
  "part-legal": keepDefaults,
  "part-loading-steps": keepDefaults,
  "part-rating": node => { Object.assign(props(node), { show: "stars_avatar", avatar: { letter: "A" } }); },
  "part-timer": node => { props(node).timer_id = "t1"; },
  "part-in-page-progress": node => {
    // Show completed, current and upcoming steps independently of the funnel's progress map.
    Object.assign(props(node), {
      step_names: ["Start", "Review", "Finish"], current_step_from: "fixed", current: 2,
    });
  },
  "part-plan-stages": keepDefaults,
  "part-story": keepDefaults,
};
