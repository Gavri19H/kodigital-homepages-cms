// TEMPLATE for a look role file (draw-api v1 §5). Example only: roles/index.ts does not import it.
// To fill a role: open look/roles/<role>.ts (its stub already has id, label and owner) and add its elements and states
// as below. A new role after G1 = its entry in shape.v1.json `roles` + a copy of this file named <role>.ts + one import
// line and one list entry in roles/index.ts; no other core file changes. The registry (look/roles.ts) refuses a file
// whose id is not a shape role, a role defined twice, a shape role without a file, and an unknown state name.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  // The file name without ".ts"; must be one of shape.v1.json `roles`.
  id: "answer_card",
  // Plain-English name the editor shows.
  label: "Answer card",
  // The session that owns this file (shape.v1.json `roles[].owner`).
  owner: "S2",
  // One entry per selector that draws this element. `part` = the catalogue entry id of the part type that draws it
  // ("part-choice"); a part type that draws the element in two layouts gets two entries. `selector` = ONE CSS
  // selector (no comma list), written without any scope: theme scope prefixes it with the place's scope root, part
  // scope with [data-lg-look="<id>"]. Elements are found by these selectors, never tagged by the server.
  elements: [
    { part: "part-choice", selector: ".lg-card-grid > .lg-card[data-lg-choice]" },
    { part: "part-choice", selector: ".lg-answer-group > .lg-btn.lg-btn-answer[data-lg-choice]" },
  ],
  // How each state is reached; "&" = the element selector, repeated for every element above. A state may be a list.
  // Names: picked, hover, pressed, off, wrong. Leave a state out when the element has none.
  states: {
    picked: '&.lg-selected, &[aria-checked="true"]',
    hover: "&:hover",
  },
};

// A frame role (page, column, progress_row, header_row, footer_row) is an element of the page frame, not of a part:
// set `frame: true` and use part "frame" for its elements, e.g.
//
// export const role: RoleDef = {
//   id: "progress_row", label: "Progress row", owner: "S2", frame: true,
//   elements: [{ part: "frame", selector: '.lg-frame-region.lg-frame-progress[data-frame-region="progress"]' }],
// };
