// CR-S2-6 (S0 X19): CONTRACT §6 rule 4 / F5 removed the automatic engine switch, so a test whose subject is a
// newer-engine feature starts its funnel there with the explicit marker (draw-api v1 §7: theme_json.engine = "dyn").
// The API can't set it (only "Move to the new engine" will), so this writes the test database directly.
type Statement = { run(...args: unknown[]): unknown; bind?: (...args: unknown[]) => { run(): unknown } };
type Db = { prepare(sql: string): Statement };

/** Marks one funnel (public id or row id) as newer-engine, or every funnel when none is given. */
export async function markNewerEngine(db: Db, funnel?: string | number): Promise<void> {
  const where = funnel === undefined ? "" : typeof funnel === "number" ? " WHERE id = ?" : " WHERE public_id = ?";
  const stmt = db.prepare("UPDATE leadgen_funnels SET theme_json = json_set(CASE WHEN json_valid(theme_json) "
    + "THEN theme_json ELSE '{}' END, '$.engine', 'dyn')" + where);
  const args = funnel === undefined ? [] : [funnel];
  // D1 binds first (bind().run()); node:sqlite and better-sqlite3 take the values in run().
  await (stmt.bind && args.length ? stmt.bind(...args).run() : stmt.run(...args));
}

/** Puts one funnel (public id) back as it was stored before new funnels were born on the newer engine: no marker. For a
 *  test whose subject is the older engine; every other theme_json key stays, and nothing else stored reads as NULL. */
export async function markOlderEngine(db: Db, funnel: string): Promise<void> {
  const stmt = db.prepare("UPDATE leadgen_funnels SET theme_json = NULLIF(json_remove(theme_json, '$.engine'), '{}') WHERE public_id = ?");
  await (stmt.bind ? stmt.bind(funnel).run() : stmt.run(funnel));
}
