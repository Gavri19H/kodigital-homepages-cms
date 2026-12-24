// Parts somebody added and has not filled in yet. The rule: the save accepts such a part, the page leaves it out, Checks names it.
// Nothing marks it in the store. It is unfinished because its field is THERE and empty (words "", rows []), as a newly added part stores
// it. A field that is absent is no unfinished part: it is drawn and refused as ever, so a page stored before keeps every letter.
// A part that is stored finished and then loses a finished row or its words is refused by the save as before (withoutGaps), so one wrong
// press takes nothing off a live page unseen. The one exception is the plain Text: the save always took it without words and still does.
// Kinds: the texts (Headline, Subheadline, Text, Fine print) and the lists (Icon list, Loading steps, Plan stages, Story, Reviews).

type Fields = Record<string, unknown>;
export interface PartGaps {
  /** The part's name in the editor. */
  name: string;
  /** Where the words or the rows lie under props. */
  at: string[];
  /** A list: the words each row needs (none = the row is the words itself), and the fewest rows it is drawn with. */
  list?: { row: string; fields: string[]; min: number };
  /** The rows that lack words. */
  gaps: number[];
  /** Those of them the page leaves out (a review with chosen fields is drawn with the words it has). */
  out: number[];
  /** The page leaves the whole part out. */
  unfinished: boolean;
  /** A plain Text: the save accepts it without words, the older page engine draws its empty line. */
  plain?: true;
  /** What a person reads: the first line is about the whole part when the page leaves all of it out. */
  says: string[];
}

/** What is missing in a part of one of these kinds; null for any other part, and where a value is absent or wrong instead of empty (the
 *  save names that). Embedded in the Studio too: plain ES5, nothing from outside. */
export function partGaps(node: any): PartGaps | null {
  var type = node && node.type, props = node && node.props;
  if (!type || !props || typeof props !== "object" || Array.isArray(props)) return null;
  function blank(value: unknown) { return typeof value === "string" && !value.trim(); }
  function text(key: string, name: string): PartGaps | null {
    if (typeof props[key] !== "string") return null;
    var none = blank(props[key]);
    return { name: name, at: [key], gaps: [], out: [], unfinished: none, says: none ? ["This " + name + " has no words yet. The page leaves it out until you type them."] : [] };
  }
  function list(at: string[], name: string, row: string, fields: string[], words: string, min: number): PartGaps | null {
    var rows: any = props;
    for (var i = 0; i < at.length; i++) rows = rows ? rows[at[i]!] : undefined;
    if (!Array.isArray(rows)) return null;
    var called = "This " + name + (/s$/.test(name) ? " part" : ""), gaps: number[] = [], out: number[] = [], says: string[] = [], chosen = type === "Reviews" && props.fields !== undefined;
    rows.forEach(function (one: any, index: number) {
      if (!fields.length ? !blank(one) : !one || typeof one !== "object" || !fields.some(function (key) { return blank(one[key]); })) return;
      gaps.push(index);
      if (!chosen || fields.every(function (key) { return blank(one[key]); })) out.push(index);
    });
    var left = rows.length - out.length;
    if (left < min) {
      says.push(called + (left ? " has only " + left + " finished " + row + " and needs " + min : " has no finished " + row + " yet") + ". The page leaves it out until then.");
    }
    gaps.forEach(function (index) {
      says.push(called + ": " + row + " " + (index + 1) + " needs " + words + "." + (out.indexOf(index) === -1 ? "" : " The page leaves this " + row + " out."));
    });
    return { name: name, at: at, list: { row: row, fields: fields, min: min }, gaps: gaps, out: out, unfinished: left < min, says: says };
  }
  if (type === "QuestionHeadline" || type === "Subheadline") return node.bind === undefined ? text("text", type === "Subheadline" ? "Subheadline" : "Headline") : null;
  if (type === "LegalNote") return text("html", "Fine print");
  if (type === "TextBlock") {
    var icons = props.dyn && props.dyn.icon_list;
    if (icons && typeof icons === "object" && icons.items !== undefined) return list(["dyn", "icon_list", "items"], "Icon list", "item", ["title"], "a title", 1);
    // A badge draws its sign also without words.
    var words = props.role === "reassurance" || props.role === "secure_badge" ? null : text("text", "Text");
    if (words) { words.plain = true; if (words.unfinished) words.says = ["This Text has no words yet. Type them, or remove it."]; }
    return words;
  }
  if (type === "LoadingSteps") return list(["steps"], "Loading steps", "step", [], "a label", 1);
  if (type === "PlanStages") return list(["stages"], "Plan stages", "stage", ["tab", "title"], "a tab and a title", 2);
  if (type === "Story") return list(["slides"], "Story", "slide", ["text"], "text", 1);
  if (type === "Reviews") return list(["reviews"], "Reviews", "review", ["text", "name"], "a text and a name", 1);
  return null;
}

/** True when the page leaves the whole part out. A plain Text only on the newer page engine: the older one draws its empty line, as ever. */
export function isUnfinished(node: unknown, newer = false): boolean {
  const gaps = partGaps(node);
  return !!gaps?.unfinished && (newer || !gaps.plain);
}

const isRecord = (value: unknown): value is Fields => value !== null && typeof value === "object" && !Array.isArray(value);
const rowsOf = (node: unknown, gaps: PartGaps): unknown[] => gaps.at.reduce<unknown>((at, key) => (at as Fields)[key], (node as Fields).props) as unknown[];

/** The part with other rows (and, for Loading steps, the times that go with them). The stored part itself is never changed. */
function withRows<T extends { props?: unknown }>(node: T, gaps: PartGaps, change: (list: unknown[], filler: unknown) => unknown[], filler?: unknown): T {
  const props: Fields = { ...(node.props as Fields) }, rows = rowsOf(node, gaps);
  let holder = props;
  for (const key of gaps.at.slice(0, -1)) holder = holder[key] = { ...(holder[key] as Fields) } as Fields;
  holder[gaps.at.at(-1)!] = change(rows, filler);
  if (Array.isArray(props.step_seconds) && props.step_seconds.length === rows.length) props.step_seconds = change(props.step_seconds, 1);
  return { ...node, props };
}

/** The part as the page draws it: without the rows that have no words yet. The same object where there is no such row. */
export function finishedPart<T extends { props?: unknown }>(node: T): T {
  const gaps = partGaps(node);
  return gaps?.out.length ? withRows(node, gaps, list => list.filter((_, index) => !gaps.out.includes(index))) : node;
}

/** The part with a stand-in for everything that is still empty: checked like this, the save refuses only what is wrong or absent. */
function filled(node: Fields, gaps: PartGaps): Fields {
  if (!gaps.list) return { ...node, props: { ...(node.props as Fields), [gaps.at[0]!]: "x" } };
  const { fields, min } = gaps.list;
  const row = fields.length ? { ...Object.fromEntries(fields.map(key => [key, "x"])), ...(node.type === "PlanStages" && { text: "" }), ...(node.type === "Reviews" && { stars: 5 }) } : "x";
  const typed = withRows(node, gaps, list => list.map((one, index) => !gaps.gaps.includes(index) || typeof one === "number" ? one
    : !isRecord(one) ? "x" : { ...one, ...Object.fromEntries(fields.filter(key => typeof one[key] === "string" && !(one[key] as string).trim()).map(key => [key, "x"])) }));
  return withRows(typed, gaps, (list, filler) => [...list, ...Array(Math.max(0, min - list.length)).fill(filler)], row);
}

/** The rows that stand unchanged in both lists, in order, as [old place, new place] (the longest such run). */
function unchanged(old: readonly string[], now: readonly string[]): [number, number][] {
  const best = Array.from({ length: old.length + 1 }, () => Array<number>(now.length + 1).fill(0));
  for (let i = old.length - 1; i >= 0; i--) for (let j = now.length - 1; j >= 0; j--) {
    best[i]![j] = old[i] === now[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < old.length && j < now.length;) {
    if (old[i] === now[j]) pairs.push([i++, j++]);
    else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}

/** Whether this save would take something finished away: the words of a stored part, the last rows it is drawn with, or a finished row
 *  that is empty now. Rows have no name, so they are told by their neighbours: between two rows that stayed as they were, a finished
 *  stored row that is gone and an empty one standing there count as the same row, whatever else was added beside it. */
function losesFinished(node: Fields, gaps: PartGaps, before: unknown): boolean {
  const was = partGaps(before);
  if (!was) return isRecord(before) && before.type === node.type;
  if (gaps.unfinished && !was.unfinished) return true;
  if (!gaps.list || !was.list || !gaps.gaps.length) return false;
  const old = rowsOf(before, was).map(row => JSON.stringify(row)), now = rowsOf(node, gaps).map(row => JSON.stringify(row));
  if (now.length - gaps.gaps.length < old.length - was.gaps.length) return true;
  // The same rows in another order: nothing is gone.
  const left = [...now];
  const allThere = old.every((row, at) => { if (was.gaps.includes(at)) return true; const i = left.indexOf(row); if (i !== -1) left[i] = ""; return i !== -1; });
  if (allThere) return false;
  let i = 0, j = 0;
  for (const [toOld, toNow] of [...unchanged(old, now), [old.length, now.length] as const]) {
    const gone = old.some((_, at) => at >= i && at < toOld && !was.gaps.includes(at));
    if (gone && gaps.gaps.some(at => at >= j && at < toNow)) return true;
    i = toOld + 1; j = toNow + 1;
  }
  return false;
}

const childrenOf = (node: Fields): unknown[] => Array.isArray(node.children) ? node.children : [];

/** The one line a person reads when a save is refused for an empty row. */
function emptyRows(node: Fields, gaps: PartGaps): string {
  const { row, fields } = gaps.list!, name = row[0]!.toUpperCase() + row.slice(1), numbers = gaps.gaps.map(index => index + 1), many = numbers.length > 1;
  const bare = gaps.gaps.every(index => { const one = rowsOf(node, gaps)[index]; return !isRecord(one) || fields.every(key => typeof one[key] !== "string" || !(one[key] as string).trim()); });
  const which = many ? `${name}s ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}` : `${name} ${numbers[0]}`;
  return `${which} ${bare ? (many ? "are empty" : "is empty") : (many ? "aren't finished" : "isn't finished")}. Fill ${many ? "them" : "it"} in or remove ${many ? "them" : "it"}, then save.`;
}

/** The content the save checks: every part that was never finished gets stand-ins for what is still empty. A part that loses something
 *  finished (compared with the stored section) is refused: an empty row by one line in `refused`, anything else by the check's own words,
 *  as before. Returns `content` itself where nothing is empty. */
export function withoutGaps(content: unknown, stored?: unknown, refused?: { path: string; message: string }[]): unknown {
  if (!isRecord(content) || !Array.isArray(content.components)) return content;
  const before = new Map<string, unknown>();
  const remember = (nodes: unknown[], depth = 0): void => {
    for (const node of nodes) {
      if (!isRecord(node) || depth > 8) continue;
      if (typeof node.question_id === "string") before.set(node.question_id, node);
      remember(childrenOf(node), depth + 1);
    }
  };
  if (isRecord(stored) && Array.isArray(stored.components)) remember(stored.components);
  let changed = false;
  const fill = (node: unknown, path: string, depth = 0): unknown => {
    if (!isRecord(node) || depth > 8) return node;
    const gaps = partGaps(node);
    if (gaps?.says.length) {
      const loses = losesFinished(node, gaps, before.get(String(node.question_id)));
      if (loses && refused && gaps.gaps.length) refused.push({ path: `${path}.props.${gaps.at.join(".")}[${gaps.gaps[0]}]`, message: emptyRows(node, gaps) });
      else if (loses) return node;
      changed = true;
      return filled(node, gaps);
    }
    if (!childrenOf(node).length) return node;
    const children = childrenOf(node).map((child, index) => fill(child, `${path}.children[${index}]`, depth + 1));
    return children.some((child, index) => child !== childrenOf(node)[index]) ? { ...node, children } : node;
  };
  const components = content.components.map((node, index) => fill(node, `components[${index}]`));
  return changed ? { ...content, components } : content;
}
