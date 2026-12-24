// The action table as tests, in a few files that run beside each other. A red names the action, its state, what the words
// promise, what is stored and what the page shows. Pictures are stand-ins; everything outside the admin is refused.
import { describe, expect, it } from "vitest";
import { report, run, statesOf } from "./dyn-look-flow-engine";
import { MONEY, TABLE } from "./dyn-look-flow-table";
import { hasSqlite } from "./x06-a2-sqlite";

export const PARTS = 2;
export function suite(part: number | "money"): void {
  it("a database is there", () => { expect(hasSqlite).toBe(true); });
  describe.each((part === "money" ? TABLE.filter(l => MONEY.includes(l.id)) : TABLE.filter(l => !MONEY.includes(l.id)).filter((_, i) => i % PARTS === part - 1)))("$id", line => {
    it.each(statesOf(line))("%s", async state => {
      const faults = await run(line, state);
      if (faults.length) throw new Error(`${line.bench?.length ? `[${line.bench.join(", ")}] ` : ""}\n${faults.map(report).join("\n\n")}`);
    }, 120_000);
  });
}
