// Shared shapes for the looks-copy proposer. Pure types: no runtime code.

/** One measured difference row: `orig` is the reference page's value (the target), `ours` is today's value. */
export type Observation = {
  funnel: string;
  width: number;
  origCard: string;
  oursCard: string;
  part: string;
  el: string;
  role: string;
  prop: string;
  orig: string;
  ours: string;
  item?: string;
  state?: string;
  noise?: string;
  /** Where the element sits in our funnel (filled by the observer when it can locate it). */
  section?: string;
  partType?: string;
  partIndex?: number;
};

/** A theme rule: one look per role and property. "desktop" only when the widest width differs from the phone. */
export type Rule = {
  role: string;
  prop: string;
  value: string;
  width: "all" | "desktop";
  cards: number;
  covered: number;
  of: number;
};

/** A card that breaks a rule: "different here". `item` names the element when the card's elements of the role disagree. */
export type Exception = {
  card: string;
  role: string;
  prop: string;
  value: string;
  width: number;
  item?: string;
};

export type Proposal = { rules: Rule[]; exceptions: Exception[] };

// ---- look-shape v1 (interface/look-shape.v1.json): only the parts the adapter reads ----

/** A value rule from the shape: a unit name ("colour", "font", "bool", "curve") or an object ({px:[a,b]}, {enum:[…]}, {oneOf:[…]}, …). */
export type ValueSpec = string | Record<string, unknown>;

export type LookShape = {
  values: Record<string, ValueSpec>;
  states: { names: readonly string[]; values: Record<string, ValueSpec> };
  motion: { phases: readonly string[]; values: Record<string, ValueSpec> };
  roles: readonly { id: string }[];
  desktop: { suffix: string };
  colour_roles?: readonly string[];
  curve?: ValueSpec;
};

export type LookValue = string | number | boolean | number[] | Record<string, unknown>;

/** One "different here" look on one part (stored as node.look.<role>.<key>). */
export type PartLook = {
  card: string;
  section: string;
  partType: string;
  partIndex: number;
  role: string;
  key: string;
  value: LookValue;
  item?: string;
};

/** A measured rule or exception the adapter could not turn into a v1 key, with the reason. `n` = how many folded into this line. */
export type Unmapped = { role: string; prop: string; value: string; where: "rule" | "exception"; reason: string; n: number };

export type ProposalV1 = {
  version: 1;
  funnel: string;
  theme: Record<string, Record<string, LookValue>>;
  parts: PartLook[];
  buttonSettings?: ReturnType<typeof import("./propose").buttonSettings>;
  answerSettings?: (Pick<PartLook, "card" | "section" | "partType" | "partIndex"> & {
    after_answer: { then: "move_after"; delay_ms: number };
  })[];
  unmapped: Unmapped[];
  counts: { rules: number; exceptions: number; themeKeys: number; partKeys: number; unmapped: number };
};
