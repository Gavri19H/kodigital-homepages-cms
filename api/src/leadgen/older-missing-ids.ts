// Answers saved before the Analytics ID was asked for: an ID that was missing in the stored answer already doesn't
// stop a save. An answer that had one, and a new answer, stay refused.
const ANSWER_ID = /^(components\[\d+\](?:\.children\[\d+\])*)(\.props\.other)?\.choices\[(\d+)\]\.analytics_id$/;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => String(value ?? "");
const idOf = (answer: Row) => typeof answer.analytics_id === "string" ? answer.analytics_id.trim() : "";

function partsIn(nodes: unknown, base = "components"): { path: string; node: Row }[] {
  return Array.isArray(nodes) ? nodes.flatMap((node, i) => isRow(node)
    ? [{ path: `${base}[${i}]`, node }, ...partsIn(node.children, `${base}[${i}].children`)] : []) : [];
}

function choices(part: Row, other: boolean) {
  const list = other ? isRow(part.props) && isRow(part.props.other) && part.props.other.choices : part.choices;
  return Array.isArray(list) ? list : [];
}

/** Reserve surviving IDs before matching edited values. Otherwise a swap gives the exception to the other
 *  row. An unchanged missing twin survives deletion of its sibling. For a partial match, a lost ID takes
 *  precedence over a shared label or value. Each stored row can excuse at most one missing ID. */
function storedAnswers(sent: unknown[], stored: unknown[]): Map<number, Row> {
  const rows = sent.flatMap((answer, i) => isRow(answer) ? [{ answer, i }] : []);
  const choosing = [...rows.filter(row => idOf(row.answer) === ""), ...rows.filter(row => idOf(row.answer) !== "")];
  const found = new Map<number, Row>(), left = new Set(stored.filter(isRow));
  const sameId = (a: Row, b: Row) => idOf(a) !== "" && idOf(a) === idOf(b);
  const sameLabel = (a: Row, b: Row) => text(a.label) === text(b.label);
  const sameValue = (a: Row, b: Row) => text(a.value) === text(b.value);
  const same: ((a: Row, b: Row) => boolean)[] = [
    (a, b) => sameId(a, b) && sameValue(a, b),
    (a, b) => sameId(a, b) && sameLabel(a, b),
    sameId,
    (a, b) => a.analytics_id === b.analytics_id && sameValue(a, b) && sameLabel(a, b),
    (a, b) => sameValue(a, b) && sameLabel(a, b),
    (a, b) => idOf(b) !== "" && (sameLabel(a, b) || sameValue(a, b)),
    // A repaired row consumes its old blank before another row can take over its label or value.
    (a, b) => idOf(a) !== "" && (sameValue(a, b) || sameLabel(a, b)),
    (a, b) => a.analytics_id === b.analytics_id && (sameLabel(a, b) || sameValue(a, b)),
  ];
  for (const fits of same) {
    choosing.forEach(({ answer, i }) => {
      if (found.has(i)) return;
      const before = [...left].find(old => fits(answer, old));
      if (!before) return;
      found.set(i, before);
      left.delete(before);
    });
  }
  return found;
}

/** Is the refused field at `path` an Analytics ID that the stored answer didn't have either? */
export function olderMissingIds(content: unknown, stored: unknown): (path: string) => boolean {
  if (!isRow(content) || !isRow(stored)) return () => false;
  const parts = new Map(partsIn(content.components).map(part => [part.path, part.node]));
  const before = partsIn(stored.components).map(part => part.node);
  const pairs = new Map<string, Map<number, Row>>();
  return path => {
    const [, at, other, index] = ANSWER_ID.exec(path) ?? [];
    const part = at === undefined ? undefined : parts.get(at);
    const old = part && typeof part.question_id === "string" ? before.find(node => node.question_id === part.question_id) : undefined;
    if (at === undefined || !part || !old) return false;
    const key = at + (other ?? "");
    let answers = pairs.get(key);
    if (!answers) {
      answers = storedAnswers(choices(part, !!other), choices(old, !!other));
      pairs.set(key, answers);
    }
    const answer = answers.get(Number(index));
    // The editor sends an explicit null when a filled cell was cleared, even if a deleted twin
    // had exactly the same label and saved value. Preserve the stored form of older blanks.
    const sent = choices(part, !!other)[Number(index)];
    return answer !== undefined && idOf(answer) === "" && sent.analytics_id === answer.analytics_id;
  };
}
