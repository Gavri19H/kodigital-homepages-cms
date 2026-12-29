// Answers saved before the Analytics ID was asked for: an ID that was missing in the stored answer already doesn't
// stop a save. An answer that had one, and a new answer, stay refused.
const ANSWER_ID = /^(components\[\d+\](?:\.children\[\d+\])*)\.choices\[(\d+)\]\.analytics_id$/;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => String(value ?? "");
const idOf = (answer: Row) => typeof answer.analytics_id === "string" ? answer.analytics_id.trim() : "";

function partsIn(nodes: unknown, base = "components"): { path: string; node: Row }[] {
  return Array.isArray(nodes) ? nodes.flatMap((node, i) => isRow(node)
    ? [{ path: `${base}[${i}]`, node }, ...partsIn(node.children, `${base}[${i}].children`)] : []) : [];
}

/** Which stored answer each sent one is: the same saved value. Answers that share a value (an empty one too) are told
 *  apart by their ID, then their label, then their order; each stored answer is taken once. An answer whose saved
 *  value changed is found by its label: one that had an ID comes first, so an emptied ID stays refused.
 *  When in doubt, an answer sent without an ID is the one whose ID is gone: those sent without one choose first, and
 *  the stored ones are offered in this order: its ID is gone, it never had one, its ID is still there. */
function storedAnswers(sent: unknown[], stored: unknown[]): Map<number, Row> {
  const rows = sent.flatMap((answer, i) => isRow(answer) ? [{ answer, i }] : []);
  const choosing = [...rows.filter(row => idOf(row.answer) === ""), ...rows.filter(row => idOf(row.answer) !== "")];
  const sentIds = new Set(rows.map(row => idOf(row.answer)));
  const rank = (old: Row) => idOf(old) === "" ? 1 : sentIds.has(idOf(old)) ? 2 : 0;
  const found = new Map<number, Row>(), left = new Set(stored.filter(isRow).sort((a, b) => rank(a) - rank(b)));
  const sameId = (a: Row, b: Row) => idOf(a) !== "" && idOf(a) === idOf(b);
  const sameLabel = (a: Row, b: Row) => text(a.label) === text(b.label);
  const sameValue = (a: Row, b: Row) => text(a.value) === text(b.value);
  const same: ((a: Row, b: Row) => boolean)[] = [
    (a, b) => sameValue(a, b) && sameId(a, b),
    (a, b) => sameValue(a, b) && sameLabel(a, b),
    sameValue,
    (a, b) => sameLabel(a, b) && sameId(a, b),
    (a, b) => sameLabel(a, b) && idOf(b) !== "",
    sameLabel,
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
    const [, at, index] = ANSWER_ID.exec(path) ?? [];
    const part = at === undefined ? undefined : parts.get(at);
    const old = part && typeof part.question_id === "string" ? before.find(node => node.question_id === part.question_id) : undefined;
    if (at === undefined || !part || !old || !Array.isArray(part.choices) || !Array.isArray(old.choices)) return false;
    let answers = pairs.get(at);
    if (!answers) {
      answers = storedAnswers(part.choices, old.choices);
      pairs.set(at, answers);
    }
    const answer = answers.get(Number(index));
    return answer !== undefined && idOf(answer) === "";
  };
}
