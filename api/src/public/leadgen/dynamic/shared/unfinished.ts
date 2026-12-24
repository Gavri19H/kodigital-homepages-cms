// Parts somebody added and has not filled in yet. The rule: the save accepts such a part, the page leaves it out, Checks names it.
// Nothing marks it in the store: it is unfinished because its words or rows are missing. A part that was stored finished and is
// emptied afterwards is still refused by the save (withoutGaps), so one wrong press takes nothing off a live page unseen.
// Kinds: the texts (Headline, Subheadline, Text, Fine print) and the lists (Icon list, Loading steps, Plan stages, Story, Reviews).

type Fields = Record<string, unknown>;
export interface PartGaps {
  /** Where the words or the rows lie under props. */
  at: string[];
  /** A list: the words each row needs (none = the row is the words itself), and the fewest rows it is drawn with. */
  list?: { fields: string[]; min: number };
  finished: number;
  /** The rows still without their words. */
  empty: number[];
  /** What a person reads: the first line is about the whole part when the page leaves all of it out. */
  says: string[];
}

/** What is missing in a part of one of these kinds; null for any other part, and where a value is wrong instead of missing (the save
 *  names that). Embedded in the Studio too: plain ES5, nothing from outside. */
export function partGaps(node: any): PartGaps | null {
  var type = node && node.type, props = node && node.props;
  if (!type || (props !== undefined && (!props || typeof props !== "object" || Array.isArray(props)))) return null;
  props = props || {};
  function blank(value: unknown) { return value === undefined || (typeof value === "string" && !value.trim()); }
  function text(key: string, name: string): PartGaps | null {
    if (props[key] !== undefined && typeof props[key] !== "string") return null;
    var none = blank(props[key]);
    return { at: [key], finished: none ? 0 : 1, empty: [], says: none ? [name + " has no words yet. The page leaves it out until you type them."] : [] };
  }
  function list(at: string[], name: string, row: string, fields: string[], words: string, min: number): PartGaps | null {
    var rows: any = props;
    for (var i = 0; i < at.length; i++) rows = rows ? rows[at[i]!] : undefined;
    if (rows !== undefined && !Array.isArray(rows)) return null;
    rows = rows || [];
    var empty: number[] = [], says: string[] = [];
    rows.forEach(function (one: any, index: number) {
      var gap = fields.length ? !!one && typeof one === "object" && !Array.isArray(one) && fields.some(function (key) { return blank(one[key]); }) : blank(one);
      if (gap) empty.push(index);
    });
    var finished = rows.length - empty.length;
    if (finished < min) {
      says.push(name + (finished ? " has only " + finished + " finished " + row + " and needs " + min : " has no finished " + row + " yet") + ". The page leaves it out until then.");
    }
    empty.forEach(function (index) {
      says.push(name + ": " + row + " " + (index + 1) + " needs " + words + ". The page leaves this " + row + " out.");
    });
    return { at: at, list: { fields: fields, min: min }, finished: finished, empty: empty, says: says };
  }
  if (type === "QuestionHeadline" || type === "Subheadline") return node.bind === undefined ? text("text", type === "Subheadline" ? "This Subheadline" : "This Headline") : null;
  if (type === "LegalNote") return text("html", "This Fine print");
  if (type === "TextBlock") {
    var icons = props.dyn && props.dyn.icon_list;
    if (icons && typeof icons === "object" && icons.items !== undefined) return list(["dyn", "icon_list", "items"], "This Icon list", "item", ["title"], "a title", 1);
    // A badge draws its sign also without words.
    return props.role === "reassurance" || props.role === "secure_badge" ? null : text("text", "This Text");
  }
  if (type === "LoadingSteps") return list(["steps"], "This Loading steps part", "step", [], "a label", 1);
  if (type === "PlanStages") return list(["stages"], "This Plan stages part", "stage", ["tab", "title"], "a tab and a title", 2);
  if (type === "Story") return list(["slides"], "This Story", "slide", ["text"], "text", 1);
  if (type === "Reviews") return list(["reviews"], "This Reviews part", "review", ["stars", "text", "name"], "stars, a text and a name", 1);
  return null;
}

/** True when the page leaves the whole part out. */
export function isUnfinished(node: unknown): boolean {
  const gaps = partGaps(node);
  return !!gaps && gaps.finished < (gaps.list?.min ?? 1);
}

const isRecord = (value: unknown): value is Fields => value !== null && typeof value === "object" && !Array.isArray(value);

/** The part with other rows (and, for Loading steps, the times that go with them). The stored part itself is never changed. */
function withRows<T extends { props?: unknown }>(node: T, gaps: PartGaps, change: (list: unknown[], filler: unknown) => unknown[], filler: unknown): T {
  const props: Fields = { ...(node.props as Fields | undefined) };
  let holder = props;
  for (const key of gaps.at.slice(0, -1)) holder = holder[key] = { ...(holder[key] as Fields | undefined) } as Fields;
  const key = gaps.at.at(-1)!, rows = (holder[key] ?? []) as unknown[];
  holder[key] = change(rows, filler);
  if (Array.isArray(props.step_seconds) && props.step_seconds.length === rows.length) props.step_seconds = change(props.step_seconds, 1);
  return { ...node, props };
}

/** The part as the page draws it: without the rows that have no words yet. The same object where there is no such row. */
export function finishedPart<T extends { props?: unknown }>(node: T): T {
  const gaps = partGaps(node);
  return gaps?.empty.length ? withRows(node, gaps, list => list.filter((_, index) => !gaps.empty.includes(index)), undefined) : node;
}

/** The part with a stand-in for everything that is still missing: checked like this, the save refuses only what is wrong. */
function filled(node: Fields, gaps: PartGaps): Fields {
  if (!gaps.list) return gaps.finished ? node : { ...node, props: { ...(node.props as Fields | undefined), [gaps.at[0]!]: "x" } };
  const { fields, min } = gaps.list, standIn = Object.fromEntries(fields.map(key => [key, key === "stars" ? 5 : "x"]));
  const row = fields.length ? { ...standIn, ...(node.type === "PlanStages" && { text: "" }) } : "x";
  const whole = withRows(node, gaps, (list, filler) => [...list, ...Array(Math.max(0, min - list.length)).fill(filler)], row);
  return withRows(whole, gaps, list => list.map((one, index) => {
    if (!gaps.empty.includes(index) || typeof one === "number") return one;
    if (!isRecord(one) || !isRecord(row)) return row;
    return { ...row, ...Object.fromEntries(Object.entries(one).filter(([key, value]) => !(fields.includes(key) && (value === undefined || (typeof value === "string" && !value.trim()))))) };
  }), undefined);
}

const childrenOf = (node: Fields): unknown[] => Array.isArray(node.children) ? node.children : [];

/** The content the save checks: every part that was never finished gets stand-ins for what is missing. A part that is stored with more
 *  finished rows (or with its words) keeps its gaps and is refused by name, as before. Returns `content` itself where nothing is missing. */
export function withoutGaps(content: unknown, stored?: unknown): unknown {
  if (!isRecord(content) || !Array.isArray(content.components)) return content;
  const before = new Map<unknown, number>();
  const remember = (nodes: unknown[], depth = 0): void => {
    for (const node of nodes) {
      if (!isRecord(node) || depth > 8) continue;
      if (typeof node.question_id === "string") before.set(node.question_id, partGaps(node)?.finished ?? 0);
      remember(childrenOf(node), depth + 1);
    }
  };
  if (isRecord(stored) && Array.isArray(stored.components)) remember(stored.components);
  let changed = false;
  const fill = (node: unknown, depth = 0): unknown => {
    if (!isRecord(node) || depth > 8) return node;
    const gaps = partGaps(node);
    if (gaps && gaps.says.length && gaps.finished >= (before.get(node.question_id) ?? 0)) { changed = true; return filled(node, gaps); }
    if (!childrenOf(node).length) return node;
    const children = childrenOf(node).map(child => fill(child, depth + 1));
    return children.some((child, index) => child !== childrenOf(node)[index]) ? { ...node, children } : node;
  };
  const components = content.components.map(node => fill(node));
  return changed ? { ...content, components } : content;
}
