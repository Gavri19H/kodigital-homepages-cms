// Contract X86: a rule save without `opened` is refused, so every sender must name what it had read. This file finds a sender
// that doesn't: whoever names a rule address in the code stands in one of the lists below, and every PATCH there says `opened`.
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

const files = ["src", "scripts"].flatMap(root => (readdirSync(root, { recursive: true }) as string[]).map(file => `${root}/${file.replaceAll("\\", "/")}`))
  .filter(file => /\.(ts|tsx|js|mjs|cjs|sh|py)$/.test(file) && !/\.d\.ts$|^src\/listicles|^scripts\/acceptance/.test(file));
const code = (file: string) => readFileSync(file, "utf8").split("\n").filter(line => !/^\s*(\/\/|\*|\/\*|#|import )|^\} from |\.claude\/|^\s*"[\w-]+(\/[\w-]+)+": /.test(line)).join("\n");
/** A rule address: routing-rules anywhere in a path, or …/rules as the end or a middle of one. */
const ADDRESS = /\/routing-rules\b|["'`}]\/rules["'`/?]|\/rules["'`?/]/;
const SENDERS: Record<string, string> = { // file with the address → file with the PATCH
  "src/admin/leadgen/ui-rules-builder.ts": "src/admin/leadgen/ui-rules-builder.ts",
  "src/public/leadgen/dynamic/r6-p16/rules.ts": "src/admin/leadgen/inspector/widgets/r6/p16-bindings.ts",
  "scripts/dyn-guard/open-and-save.ts": "scripts/dyn-guard/open-and-save.ts",
  "scripts/perf/perfstage-probe.sh": "scripts/perf/perfstage-probe.sh",
};
const READERS = ["src/admin/leadgen/quotes-tabs/funnel.ts", "src/admin/leadgen/inspector/widgets/lock.ts", "src/admin/leadgen/inspector/widgets/r6/p04.ts", "src/admin/leadgen/ui-quotes.ts"];
const AUCTION_RULES = ["src/admin/leadgen/ui-auctions.ts", "src/admin/leadgen/inspector/widgets/r6/p17.ts", "src/admin/leadgen/dynamic/l8/ui-auction.ts", "src/public/leadgen/dynamic/l8/index.ts"];
const SERVER = ["src/admin/leadgen/router.ts"];

it("everybody who names a rule address is known", () => {
  const found = files.filter(file => ADDRESS.test(code(file)) && !/generated/.test(file)).sort();
  expect(found, "A new file names a rule address. If it saves a rule, it must send `opened` (lgWithOpened) and stand in SENDERS.")
    .toEqual([...Object.keys(SENDERS), ...READERS, ...AUCTION_RULES, ...SERVER].sort());
});

it("whoever only reads sends nothing there", () => {
  for (const file of READERS) for (const line of code(file).split("\n").filter(line => ADDRESS.test(line))) expect(line, file).not.toMatch(/PATCH|PUT|POST/);
});

describe("every PATCH of a sender names what was read", () => {
  it.each([
    ["src/admin/leadgen/ui-rules-builder.ts", 4], ["src/admin/leadgen/record-etag.ts", 1], ["src/admin/leadgen/inspector/widgets/r6/p16-bindings.ts", 2], // the press, and the retry after a refusal
  ])("%s", (file, count) => {
    // The connection form beside the rule form saves another record, with its version in If-Match.
    const lines = code(file).split("\n"), at = lines.flatMap((line, i) => /'PATCH'/.test(line) && !/If-Match/.test(line) ? [i] : []);
    expect(at).toHaveLength(count);
    for (const i of at) expect(lines.slice(i, i + 8).join("\n"), `${file}: ${lines[i]!.trim().slice(0, 120)}`).toMatch(/lgWithOpened\(|\bopened\b/);
  });
});

describe("the speed probe switches a rule on and back", () => {
  let db: SqliteDb, path: string;
  beforeEach(async () => {
    db = createDb();
    const quote = (await call(db, "POST", "/api/admin/leadgen/quotes", { quote_name: "Local quote", activity: "quote_funnel", verticals: ["auto"] })).json.public_id;
    const rule = await call(db, "POST", `/api/admin/leadgen/quotes/${quote}/routing-rules`, { rule_name: "Rule", priority: 5, status: "disabled", value_multiplier: 2, conditions_json: { groups: [] } });
    path = "/api/admin/leadgen/routing-rules/" + rule.json.public_id;
  });
  it("with the two bodies it really sends, the second one also repeated", async () => {
    const script = readFileSync("scripts/perf/perfstage-probe.sh", "utf8");
    const on = JSON.parse(/printf '%s\\n' '(\{.*\})' > "\$tmp\/enable\.json"/.exec(script)![1]!);
    const back = /\| \{status(?:, opened: (\{.*?\}))?\}\n' "\$tmp\/rules\.body" > "\$tmp\/rule-original\.json"/.exec(script)!;
    const off = { status: "disabled", ...(back[1] && { opened: JSON.parse(back[1].replace(/(\w+):/g, '"$1":')) }) };
    for (const body of [on, off, off]) {
      const res = await call(db, "PATCH", path, body);
      expect([body.status, res.status, res.json.status]).toEqual([body.status, 200, body.status]);
    }
    // The probe compares the answer with what it sent; `opened` isn't part of a rule.
    expect(script).toContain("all($want[0] | del(.opened) | to_entries[]; $row[.key] == .value)");
  });
});
