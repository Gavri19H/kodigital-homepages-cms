// Shapes of the frozen page captures (cards.json) and of one observation row.

/** [x, y, width, height] in page pixels. */
export type Box = [number, number, number, number];

/** One element row of a page inventory. */
export interface InvRow {
  tag: string;
  box: Box;
  role?: string;
  cls?: string;
  lc?: string;
  da?: string;
  anc?: string;
  t?: string;
  pseudo?: string | number | boolean;
  bg?: string;
  bgi?: string;
  b?: string;
  sh?: string;
  br?: string;
  pad?: string;
  fs?: string;
  fw?: string;
  ff?: string;
  c?: string;
  ls?: string;
  lh?: string;
  tt?: string;
  al?: string;
  fst?: string;
  td?: string;
  op?: number;
  pos?: string;
  src?: string;
  fit?: string;
  tf?: string;
  dis?: number | boolean;
  self?: number | boolean;
  w?: number | string;
  h?: number | string;
  /** computed -webkit-font-smoothing (auto | antialiased | ...) when the capture records it */
  sm?: string;
}

/** A page inventory: scroll position, viewport and scroll sizes, root backgrounds, rows. */
export interface Inv {
  sy?: number;
  iw: number;
  ih: number;
  sw: number;
  sh: number;
  htmlBg: string;
  bodyBg: string;
  rows: InvRow[];
}

export interface Pick { motion?: MotionSample[]; what: string; shots?: string[]; inv?: Inv; inv150?: Inv }
/** One motion sample: label, first/last ms, [opacity, x, y] at start and end. */
export interface MotionSample { lab: string; first: number; last: number; from?: (number | string)[]; to?: (number | string)[] }
export interface HoverSample { k: string; t: string; rest?: InvRow[]; hov?: InvRow[] }
export interface ErrSample { accepted?: boolean; submit?: { inv?: Inv }; typed?: { inv?: Inv }; ctaEnabled?: boolean }

export interface CaptureCard {
  n: string;
  key: string;
  inv?: Inv;
  inv400?: Inv;
  picks?: Pick[];
  motion?: MotionSample[];
  hover?: HoverSample[];
  err?: ErrSample;
  ctaShot?: { shot?: string; inv?: Inv };
  autoLeftMs?: number;
  emailGate?: boolean | string;
  payment?: boolean;
}

export interface ObsRow {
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
  item: string;
  state: string;
  noise?: string;
  /** Where our element is stored (absent on frame elements): section id, part type, 0-based index of the part among same-type parts of the section in DOM order. */
  section?: string;
  partType?: string;
  partIndex?: number;
}
