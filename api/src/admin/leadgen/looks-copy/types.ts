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
