// TEMPLATE for a look role file (draw-api v1 §5, element model v1). Example only: roles/index.ts does not import it.
// To fill a role: open look/roles/<role>.ts (its stub already has id, label and owner) and add its elements and states
// as below. A new role after G1 = its entry in shape.v1.json `roles` + a copy of this file named <role>.ts + one import
// line and one list entry in roles/index.ts; no other core file changes. The registry (look/roles.ts) refuses a file
// whose id is not a shape role, a role defined twice, a shape role without a file, an unknown state name, a selector
// holding a pseudo-element (use `pseudo`), a `within` that is not another shape role, and an ancestor-state part that
// does not end with one of the role's element selectors.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  // The file name without ".ts"; must be one of shape.v1.json `roles`.
  id: "answer_card",
  // Plain-English name the editor shows.
  label: "Answer card",
  // The session that owns this file (shape.v1.json `roles[].owner`).
  owner: "S2",
  // One entry per selector that draws this element. `part` = where it is drawn: the catalogue entry id of a part type
  // ("part-choice"; a part type that draws the element in two layouts gets two entries), or "frame" (a frame region),
  // or "page" (a page-level surface of no part and no frame region: pop-up host, answer toast). One role may mix them.
  // "frame" / "page" elements are theme scope only (never "different here" on a part). `selector` = ONE CSS selector
  // (no comma list, no pseudo-element), written without any scope: theme scope prefixes it with the place's scope
  // root, part scope with [data-lg-look="<id>"]. Elements are found by these selectors, never tagged by the server.
  elements: [
    { part: "part-choice", selector: ".lg-card-grid > .lg-card[data-lg-choice]" },
    { part: "part-choice", selector: ".lg-answer-group > .lg-btn.lg-btn-answer[data-lg-choice]" },
  ],
  // How each state is reached: a comma list. A part with "&" = the element selector, repeated for every element
  // above. A part without "&" is a COMPLETE ancestor-state selector that ends with one element's own selector, e.g.
  // ".lg-card.lg-selected .lg-check-badge" for a badge drawn inside a picked card. Names: picked, hover, pressed, off,
  // wrong. Leave a state out when the element has none.
  states: {
    picked: '&.lg-selected, &[aria-checked="true"]',
    hover: "&:hover",
  },
};

// A frame element (page, column, progress row, header row, footer row) says so itself, e.g.
//
// export const role: RoleDef = {
//   id: "progress_row", label: "Progress row", owner: "S2",
//   elements: [{ part: "frame", selector: '.lg-frame-region.lg-frame-progress[data-frame-region="progress"]' }],
// };
//
// Drawn on a pseudo-element (written last: <selector><state suffix>::after), and an element that is this role's only
// inside a container role (written `:where(<each container element>) <selector>`, so the container adds no
// specificity; at the same level the inner role wins because it comes later in shape order), e.g.
//
// export const role: RoleDef = {
//   id: "info_card_text", label: "Info card text", owner: "S4",
//   elements: [
//     { part: "part-highlight", selector: ".lg-highlight-body", within: "info_card" },
//     { part: "part-highlight", selector: ".lg-highlight", pseudo: "::before" },
//   ],
// };
