type ValueOf = (field: string) => unknown;
type Condition = Record<string, unknown>;
type RuleEntry = Condition & { field: string };

function isRecord(value: unknown): value is Condition {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function equalityValue(value: unknown): unknown {
  return typeof value === "boolean" ? String(value) : value;
}

// Both grammars use the payload evaluator's scalar coercions. Only auction
// rules add item-by-item matching for multi-select answers.
function scalarMatches(condition: Condition, actual: unknown, op = condition.op): boolean {
  if (actual === undefined) return false;
  switch (op) {
    case "eq":
      return equalityValue(actual) === equalityValue(condition.value);
    case "neq":
      return equalityValue(actual) !== equalityValue(condition.value);
    case "in":
    case "not_in": {
      if (!Array.isArray(condition.values)) return false;
      const included = condition.values.map(equalityValue).includes(equalityValue(actual));
      return op === "in" ? included : !included;
    }
    case "gt":
    case "lt":
    case "gte":
    case "lte": {
      const n = Number(actual);
      const bound = condition.value;
      if (!Number.isFinite(n) || typeof bound !== "number" || !Number.isFinite(bound)) return false;
      if (op === "gt") return n > bound;
      if (op === "lt") return n < bound;
      if (op === "gte") return n >= bound;
      return n <= bound;
    }
    case "range": {
      const n = Number(actual);
      const { from, to } = condition;
      return Number.isFinite(n) && typeof from === "number" && typeof to === "number" && n >= from && n <= to;
    }
    default:
      return false;
  }
}

function ruleEntryMatches(entry: RuleEntry, valueOf: ValueOf): boolean {
  const actual = valueOf(entry.field);
  const { op, from, to } = entry;
  if (entry.field === "time_et" && op === "range" && typeof from === "number" && typeof to === "number" && from > to) {
    return typeof actual === "number" && (actual >= from || actual <= to);
  }
  if (!Array.isArray(actual)) return scalarMatches(entry, actual);
  if (entry.value === "" && (op === "eq" || op === "neq")) {
    return op === "eq" ? actual.length === 0 : actual.length > 0;
  }
  if (op === "neq") return !actual.some(item => scalarMatches(entry, item, "eq"));
  if (op === "not_in") return !actual.some(item => scalarMatches(entry, item, "in"));
  return actual.some(item => scalarMatches(entry, item));
}

export function matchRuleGroups(cond: unknown, valueOf: ValueOf): boolean {
  const entries = isRecord(cond) ? cond.groups : undefined;
  if (!Array.isArray(entries) || entries.length === 0) return true;
  if (!entries.every((entry): entry is RuleEntry => isRecord(entry) && typeof entry.field === "string")) return false;

  // A lone or_group belongs to its legacy field unit. Only a shared name
  // creates an OR unit that can span several fields.
  const counts = new Map<string, number>();
  for (const { or_group } of entries) {
    if (typeof or_group === "string" && or_group !== "") {
      counts.set(or_group, (counts.get(or_group) ?? 0) + 1);
    }
  }
  const units = new Map<string, RuleEntry[]>();
  for (const entry of entries) {
    const name = entry.or_group;
    const key = typeof name === "string" && (counts.get(name) ?? 0) > 1 ? `g:${name}` : `f:${entry.field}`;
    const unit = units.get(key);
    if (unit) unit.push(entry);
    else units.set(key, [entry]);
  }
  for (const unit of units.values()) {
    if (!unit.some(entry => ruleEntryMatches(entry, valueOf))) return false;
  }
  return true;
}

export function matchShowWhen(cond: unknown, valueOf: ValueOf): boolean {
  if (!isRecord(cond)) return false;
  if (Array.isArray(cond.conditions)) {
    const matches = (child: unknown) => matchShowWhen(child, valueOf);
    return cond.match === "any" ? cond.conditions.some(matches) : cond.conditions.every(matches);
  }
  return typeof cond.when === "string" && scalarMatches(cond, valueOf(cond.when));
}
