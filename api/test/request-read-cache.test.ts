// The rules of the request's read cache that activation-waits.test.ts ("one read for all who ask the same within a
// request") leaves open. That file holds the rest: a read after or during run(), a write that returns its row through
// first(), one failed trip of three, a reader changing the rows of all(), a check that keeps nothing for the next one.
import { beforeEach, describe, expect, it } from "vitest";
import { withRequestReadCache } from "../src/admin/leadgen/request-read-cache";

const READ = "SELECT name FROM parts";
const RENAME = "UPDATE parts SET name = name || '!' RETURNING name";
type Named = { name: string };

let name: string;
let trips: string[];
/** Called with each trip after its answer is made and before it arrives. */
let onTheWay: ((sql: string) => Promise<void> | void) | undefined;

/** A database of one row. Every answer is a new object, as from D1. */
function database(): D1Database {
  const trip = async <T,>(sql: string, answer: () => T): Promise<T> => {
    trips.push(sql);
    const made = answer();
    await onTheWay?.(sql);
    return made;
  };
  const row = (sql: string): Named => {
    if (sql !== READ) name += "!";
    return { name };
  };
  const statement = (sql: string) => ({
    bind: () => statement(sql),
    first: () => trip(sql, () => row(sql)),
    all: () => trip(sql, () => ({ results: [row(sql)], success: true, meta: {} })),
    raw: () => trip(sql, () => [[row(sql).name]]),
    run: () => trip(sql, () => ({ results: [row(sql)], success: true, meta: {} })),
  });
  return {
    prepare: statement,
    batch: (list: unknown[]) => trip("batch", () => list.map(() => ({ results: [row(RENAME)] }))),
    exec: (sql: string) => trip(sql, () => { row(sql); return { count: 1, duration: 0 }; }),
  } as unknown as D1Database;
}
const read = async (db: D1Database) => (await db.prepare(READ).first<Named>())?.name;
const tripsOf = (sql: string) => trips.filter(one => one === sql).length;

beforeEach(() => { name = "a"; trips = []; onTheWay = undefined; });

describe("the request's read cache", () => {
  const returning: [string, (db: D1Database) => Promise<string | undefined>][] = [
    ["all()", async db => (await db.prepare(RENAME).all<Named>()).results[0]?.name],
    ["raw()", async db => (await db.prepare(RENAME).raw<[string]>())[0]?.[0]],
    ["first() of a WITH", async db => (await db.prepare(`WITH one AS (SELECT 1) ${RENAME}`).first<Named>())?.name],
  ];
  it.each(returning)("a write that returns rows through %s is made every time and never kept", async (_, write) => {
    const db = withRequestReadCache(database());
    expect([await read(db), await write(db), await read(db), await write(db), await read(db)]).toEqual(["a", "a!", "a!", "a!!", "a!!"]);
    expect(trips.length).toBe(5);
    expect(await Promise.all([write(db), write(db)]), "two at once are two writes").toEqual(["a!!!", "a!!!!"]);
  });

  const writes: [string, (db: D1Database) => Promise<unknown>][] = [
    ["batch()", db => db.batch([db.prepare(RENAME)])],
    ["exec()", db => db.exec(RENAME)],
    ["first()", db => db.prepare(RENAME).first()],
    ["all()", db => db.prepare(RENAME).all()],
  ];
  it.each(writes)("a read sent while a write by %s is on its way isn't served after it", async (_, write) => {
    // The write reaches the database late: what is read before that is the old row.
    const real = database();
    let arrive = () => {};
    const late = new Promise<void>(resolve => { arrive = resolve; });
    const slow = <T extends object>(of: T): T => new Proxy(of, { get: (from, key) => {
      const own = Reflect.get(from, key) as (...args: unknown[]) => unknown;
      if (key === "prepare") return (sql: string) => sql === READ ? real.prepare(sql) : slow(real.prepare(sql));
      return async (...args: unknown[]) => { await late; return own(...args); };
    } });
    const db = withRequestReadCache(slow(real));
    const written = write(db);
    expect(await read(db)).toBe("a");
    arrive();
    await written;
    expect(await read(db)).toBe("a!");
  });

  it("when every trip fails, each who asked makes one trip and fails: nobody repeats", async () => {
    const db = withRequestReadCache(database());
    onTheWay = () => { throw new Error("D1 is away"); };
    const asked = await Promise.allSettled(Array.from({ length: 6 }, () => read(db)));
    expect(asked.map(one => one.status)).toEqual(Array(6).fill("rejected"));
    expect(tripsOf(READ)).toBe(6);
  });

  it("one failed trip of all() or raw() fails its sender only", async () => {
    for (const ask of [(db: D1Database) => db.prepare(READ).all(), (db: D1Database) => db.prepare(READ).raw()]) {
      const db = withRequestReadCache(database());
      let left = 1;
      trips = [];
      onTheWay = () => { if (left-- > 0) throw new Error("D1 is away"); };
      const asked = await Promise.allSettled(Array.from({ length: 5 }, () => ask(db)));
      expect(asked.map(one => one.status)).toEqual(["rejected", ...Array(4).fill("fulfilled")]);
      expect(tripsOf(READ), "the four others share the second trip").toBe(2);
    }
  });
});
