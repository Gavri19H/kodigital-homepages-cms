// T85's migrated SQLite database. Explain the statements actually prepared by the minute job.
import { describe, expect, it } from "vitest";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { unfinishedPlans, dueReports, forgetOldPages } from "../src/public/leadgen/dynamic/l10/server/store";

describe("piece 1", () => {
  it("T438.1-7 S0:ATTEMPTS-READ", async () => {
    const db = createDb();
    const now = new Date(), since = new Date(+now - 86400000);
    const { DB } = env(db);
    const plans: string[][] = [];
    const prepare = DB.prepare.bind(DB);
    DB.prepare = sql => {
      const args = Array.from(sql.matchAll(/\?/g), () => null);
      plans.push(db.prepare("EXPLAIN QUERY PLAN " + sql).all(...args).map(row => String((row as { detail: string }).detail)));
      return prepare(sql);
    };
    try {
      await unfinishedPlans(DB, since, 10);
      await dueReports(DB, now, since, 10);
      await forgetOldPages(DB, since, 10);
      const scans = plans.flatMap((plan, i) => plan.filter(line =>
        /\bSCAN leadgen_dyn_pay_attempts\b/i.test(line) && !/USING (?:COVERING )?INDEX/i.test(line)
      ).map(line => ["finish", "report", "expire"][i] + " " + line));
      if (scans.length) throw new Error("Ran minute job, saw " + scans.join(", ") + ", expected indexed reads only");
      expect(plans.length).toBeGreaterThanOrEqual(3);
    } finally {
      db.close();
    }
  });
});
