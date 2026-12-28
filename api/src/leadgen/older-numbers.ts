// Numbers saved before today's limits: one that the stored part already had, sent back unchanged and refused there for
// the same reason, doesn't stop a save. A new number, and one changed to another bad number, stay refused.
import { isRow, partsIn } from "./older-missing-ids";

type Refusal = { code: string; path: string; message: string };
const IN_PART = /^(components\[\d+\](?:\.children\[\d+\])*)\.(.+)$/;

/** The value at a path. A key can hold dots itself ("text.size" in a look). */
function valueAt(value: unknown, keys: string[]): unknown {
  if (!keys.length) return value;
  if (typeof value !== "object" || value === null) return undefined;
  const end = keys.findIndex((_, i) => Object.hasOwn(value, keys.slice(0, i + 1).join("."))) + 1;
  return end ? valueAt((value as Record<string, unknown>)[keys.slice(0, end).join(".")], keys.slice(end)) : undefined;
}

/** Is the refused field a number that the stored part had too? `refusedBefore`: what the stored content is refused for. */
export function olderNumbers(content: unknown, stored: unknown, refusedBefore: () => readonly Refusal[]): (err: Refusal) => boolean {
  if (!isRow(content) || !isRow(stored)) return () => false;
  const parts = new Map(partsIn(content.components).map(part => [part.path, part.node]));
  const before = partsIn(stored.components);
  let refused: readonly Refusal[] | undefined;
  return err => {
    const [, at, field] = IN_PART.exec(err.path) ?? [];
    const part = at === undefined ? undefined : parts.get(at);
    if (!part || field === undefined || typeof part.question_id !== "string") return false;
    const keys = field.replace(/\[(\d+)\]/g, ".$1").split(".");
    const number = valueAt(part, keys);
    const old = before.find(({ node }) => node.question_id === part.question_id && node.type === part.type);
    if (typeof number !== "number" || !old || valueAt(old.node, keys) !== number) return false;
    refused ??= refusedBefore();
    return refused.some(was => was.path === `${old.path}.${field}` && was.code === err.code && was.message === err.message);
  };
}
