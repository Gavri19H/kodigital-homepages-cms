import { it } from "vitest";

export const widths = [390, 1280] as const;
export type Issues = Map<number, string[]>;

export function record(log: Issues, id: number, pressed: string, seen: unknown, expected: string) {
  const line = `${pressed} → ${JSON.stringify(seen)} → expected ${expected}`;
  log.set(id, [...log.get(id) ?? [], line]);
}

// Share the observations, never the assertion. A failed screen must not cancel the next one.
export function screen(width: number, inspect: (log: Issues) => Promise<void>) {
  let result: Promise<Issues> | undefined;
  return (id: number, name: string) => {
    it(`${name} ${width}`, async () => {
      const log = new Map<number, string[]>();
      result ??= inspect(log).then(() => log);
      try {
        const errors = (await result).get(id);
        if (errors?.length) throw new Error(errors.join(" | "));
      } catch (error) {
        throw new Error(String(error).replace(/\s+/g, " "));
      }
    }, 180_000);
  };
}
