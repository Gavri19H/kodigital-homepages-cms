// Run: cd api && npx vitest run test/dyn-look-flow-list.test.ts   (no browser)
// The list of actions comes from the code: every place where a page of the funnel admin sends a change, and every button whose
// words promise one, stands in a line of the action table or by name in dyn-look-flow-rest.ts. A new one turns this red.
import { describe, expect, it } from "vitest";
import { NOT_AN_ACTION, TIMES, WAITING } from "./helpers/dyn-look-flow-rest";
import { buttons, counted, requests, sources } from "./helpers/dyn-look-flow-scan";
import { statesOf } from "./helpers/dyn-look-flow-engine";
import { MONEY, TABLE } from "./helpers/dyn-look-flow-table";

type File = ReturnType<typeof sources>[number];
function open(all: File[]): string[] {
  const code = new Map([...counted(requests(all)), ...counted(buttons(all))]);
  const known = new Set([...TABLE.flatMap(l => l.code), ...Object.keys(NOT_AN_ACTION), ...WAITING]);
  return [
    ...[...code].filter(([k]) => !known.has(k)).map(([k, where]) => `no line for ${k} (${where.join(", ")})`),
    ...[...code].filter(([k, where]) => known.has(k) && where.length !== (TIMES[k] ?? 1)).map(([k, where]) => `${k} stands ${where.length} times in the code, ${TIMES[k] ?? 1} known (${where.join(", ")})`),
    ...[...known].filter(k => !code.has(k)).map(k => `${k} is not in the code any more`),
  ];
}

it("prints the lines", () => {
  // id | words on the button | states | bench lines | file that runs it. One of them: npx vitest run test/dyn-look-flow-*.test.ts -t "'<id>'"
  for (const l of TABLE) console.log(`flow_line ${l.id} | ${l.words} | ${statesOf(l).join(", ")} | ${l.bench?.join(" ") ?? "-"} | ${MONEY.includes(l.id) ? "money" : "actions"}`);
  expect(new Set(TABLE.map(l => l.id)).size, "each id once").toBe(TABLE.length);
});
describe("every action of the admin has a line", () => {
  const all = sources();
  it("nothing in the code is unknown, nothing known is gone", () => { expect(open(all)).toEqual([]); });
  it("no line is also waiting", () => {
    const lines = new Set(TABLE.flatMap(l => l.code));
    expect([...WAITING, ...Object.keys(NOT_AN_ACTION)].filter(k => lines.has(k))).toEqual([]);
    console.log(`flow_list lines=${TABLE.length} places_with_a_line=${lines.size} waiting=${WAITING.length} no_action=${Object.keys(NOT_AN_ACTION).length}`);
  });
  // Planted: a new action without a line.
  it.each([
    ["a new request", "planted.ts", "fetch('/api/admin/leadgen/funnels/' + encodeURIComponent(id) + '/empty', { method: 'POST' })", "no line for planted.ts POST /funnels/:/empty"],
    ["a new request through a helper", "planted.ts", "req('DELETE', API + '/quotes/' + encodeURIComponent(id) + '/pages')", "no line for planted.ts DELETE /quotes/:/pages"],
    ["a new button", "planted.ts", '`<button type="button" class="btn" data-x>Delete everything</button>`', "no line for planted.ts «Delete everything»"],
  ])("planted: %s", (_, file, text, message) => { expect(open([...all, { file, text }]).join("\n")).toContain(message); });
  it("planted: a second button on a known address", () => {
    const twice = all.map(f => f.file === "quotes-tabs/funnel.ts" ? { ...f, text: `${f.text}\nreq('DELETE', API + '/funnels/' + encodeURIComponent(x))` } : f);
    expect(open(twice).join("\n")).toContain("quotes-tabs/funnel.ts DELETE /funnels/: stands 2 times in the code, 1 known");
  });
});
