// Keep tree traversal independent of content validation. Lane registration
// imports the exact-style compiler, which also walks component children.
// The 5 children-BEARING container types (§8.5). The 3 prop-driven layout
// leaves (Spacer / HeaderBar / FooterBar) are NOT here — they carry no
// children and flow through flattenComponents like any other leaf.
export const LEADGEN_CONTAINER_TYPES = [
  "Stack",
  "GridContainer",
  "Columns",
  "CardPanel",
  "BackgroundPanel",
] as const;

export type LeadgenContainerType = (typeof LEADGEN_CONTAINER_TYPES)[number];

const CONTAINER_TYPE_SET: ReadonlySet<string> = new Set(LEADGEN_CONTAINER_TYPES);

// §8.5 "max depth 4": container nesting is capped at 4 container levels. The
// cap doubles as the circularity guard — neither the validator nor the
// flatten walk ever descends past it, so a (non-JSON) cyclic object
// terminates instead of recursing forever.
export const LEADGEN_MAX_CONTAINER_DEPTH = 4;

// True when `type` names a children-bearing §8.5 layout container.
export function isLayoutContainerType(type: unknown): type is LeadgenContainerType {
  return typeof type === "string" && CONTAINER_TYPE_SET.has(type);
}

// ---------------------------------------------------------------------------
// R2 P1 §① — the QUESTION GRID container (owner A.1 #1/#2 + the cosmic §5
// correction: "the question grid is a COMPONENT. Inside the component there are
// different QUESTIONS, each question is answering another field, and can have
// dependency between of them. Some questions could be buttons, and some can be
// dropdown or else.").
// ---------------------------------------------------------------------------
//
// D7 (ruled): this is a NEW node type whose CHILDREN ARE THE EXISTING QUESTION
// NODE TYPES — NOT a bespoke grid schema. Every child is a full component node
// validated by the SAME per-node rules as a top-level question (its own
// internal_field, props.label/helper, choices, props.defaultValue, required,
// per-question design_overrides/style deviation — D4 — and its own
// `conditional`), so the schema, the renderers, the runtime, answers.ts
// fieldsOf and the rules pickers are REUSED rather than re-implemented.
//
// It is deliberately NOT a member of LEADGEN_CONTAINER_TYPES: a §8.5 layout
// container is pure layout chrome (CAP_CONTAINER, no answer semantics), while
// this container's whole reason to exist is QUESTION semantics — sibling-scoped
// dependencies and the "no Main question / no shared Helper text / no shared
// Answer format / no sub-questions" rule the owner spelled out ("you left a lot
// of dead parts- If each question is independent so why did you kept the main
// 'Helper text'? if each question is independent why you kept main 'Answer
// format'? what is it 'sub questions'???? there is no 'Main question'!!!").
// GridContainer (registry.ts) stays exactly what it is — a LAYOUT primitive.
export const LEADGEN_QUESTION_GRID_TYPE = "QuestionGrid";
export type LeadgenQuestionGridType = typeof LEADGEN_QUESTION_GRID_TYPE;

// True when `type` names the question-grid container.
export function isQuestionGridType(type: unknown): type is LeadgenQuestionGridType {
  return type === LEADGEN_QUESTION_GRID_TYPE;
}

// True when `type` names ANY children-bearing node type — the 5 §8.5 layout
// containers OR the question grid. This is the ONE predicate every tree walk
// (flattenComponents, collectKnownAnswerFields) uses to decide "descend",
// which is what makes the grid's child questions INDEPENDENT questions to
// every existing consumer (answers.ts fieldsOf/normalization, dependencies.ts
// evaluateDependencies, sections.ts, serve.ts, the offers/rules field pickers)
// with zero per-consumer changes — the D7 reuse requirement.
export function isChildrenBearingType(type: unknown): boolean {
  return isLayoutContainerType(type) || isQuestionGridType(type);
}
