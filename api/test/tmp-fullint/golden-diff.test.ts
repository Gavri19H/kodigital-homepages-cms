import { readFileSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import { createDb, page } from "../helpers/x06-a2-sqlite";
it("dump flag-off studio", async () => {
  const db = createDb();
  try {
    writeFileSync(process.env.OUT!, await page(db, "/admin/leadgen/sections/new"));
  } finally { db.close(); }
}, 600_000);
