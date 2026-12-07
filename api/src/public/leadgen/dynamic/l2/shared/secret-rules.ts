export const ACTION_SECRET = "l2.secret";
export const PENDING_SECRET_ATTR = "data-l2-secret-pending";
export const UNAVAILABLE_SECRET = "unavailable";
export const DEFAULT_MISMATCH_TEXT = "The passwords don't match.";
export const SHORT_TEXT_TEMPLATE = "Use at least {min} characters.";

export function defaultShortText(minLength: number): string {
  return minLength === 1 ? "Use at least 1 character." : SHORT_TEXT_TEMPLATE.replace("{min}", String(minLength));
}

export function checkSecret({ value, minLength, matchValue }: {
  value: string;
  minLength: number;
  matchValue?: string;
}): "short" | "mismatch" | null {
  if ([...value].length < minLength) return "short";
  if (matchValue !== undefined && value !== matchValue) return "mismatch";
  return null;
}

export function hiddenAnswerOptions(options: unknown): boolean {
  return !!options && typeof options === "object" && !Array.isArray(options) &&
    ("hidden_typing" in options || ("secret" in options && options.secret === true) ||
      Object.values(options).some(value => value && typeof value === "object" && value.secret === true));
}

export function resolveSecretRef<T>(
  ref: unknown, byKey: ReadonlyMap<string, T>, byField: ReadonlyMap<string, T>, byId?: ReadonlyMap<string, T>,
): T | undefined {
  if (typeof ref !== "string" || !ref.startsWith("answer:")) return undefined;
  const name = ref.slice("answer:".length);
  if (!name) return undefined;
  if (byKey.has(name)) return byKey.get(name);
  return byId?.has(name) ? byId.get(name) : byField.get(name);
}
