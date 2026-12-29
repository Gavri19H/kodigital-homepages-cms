import { it } from "vitest";

// A shared visit can report a different observation for each row. Defer failures
// until the corresponding it, including failures to find the pressed control.
export function readings() {
  const errors = new Map<string, string[]>();
  function fail(key: string, message: string) {
    errors.set(key, [...(errors.get(key) ?? []), message.replace(/\s+/g, " ")]);
  }
  function check(key: string, action: string, seen: unknown, expected: unknown, pass = JSON.stringify(seen) === JSON.stringify(expected)) {
    if (!pass) fail(key, action + " saw " + JSON.stringify(seen) + " expected " + JSON.stringify(expected));
  }
  async function measure(keys: string[], action: string, read: () => Promise<void>) {
    try { await read(); } catch (e) {
      for (const key of keys) fail(key, action + " saw " + String(e).split("\n")[0] + " expected interaction to finish");
    }
  }
  function row(key: string, width: number) {
    it(key + " " + width, () => {
      const found = errors.get(key);
      if (found) throw Error(found.join(" | "));
    });
  }
  return { row, measure, check };
}
