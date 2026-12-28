import { expect, it, vi } from "vitest";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { SCREENS_RULES_SCRIPT } from "../src/admin/leadgen/rules-rail";

it("at 390px only the Event plan refusal aligns right under Save settings", () => {
  const phone = builderStyles.split("@media(max-width:640px){").slice(1)
    .map(block => block.split("\n}")[0]).join("\n");
  const rows = phone.split("\n").filter(line => line.includes(".lg-insp-host-save>") && line.includes("text-align:"));
  expect(rows).toContainEqual(expect.stringContaining(">p:has([data-l11-refused]){order:1;flex:1 0 100%;text-align:right}"));
  // The more specific Data rule must leave that row alone, while Look stays at the labels' left edge.
  expect(rows.find(line => line.includes('[data-panel="dyn-connectors"]'))).toContain(
    ">[role=alert]:not([hidden],:has([data-l11-refused])){order:1;flex:1 0 100%;text-align:left}",
  );
});

it("accepts stored null for Match all on a lost create retry but refuses another window's Match any", async () => {
  const script = SCREENS_RULES_SCRIPT;
  const start = script.indexOf("function changes(");
  const retry = script.slice(start, script.indexOf("function save()", start));
  const ask = vi.fn();
  const write = new Function("ask", "listUrl", retry + "\nreturn write;")(ask, () => "/routing-rules");
  const now = { match_mode: "all" };
  for (const stored of ["any", null]) {
    const mine = { isNew: true, id: "rule", base: {} };
    ask.mockResolvedValueOnce({ saved: false }).mockResolvedValueOnce({
      saved: true, body: { status: "active", match_mode: stored, etag: "new" },
    });
    await write(mine, now);
    const result = await write(mine, now);
    if (stored === null) expect(result.saved).toBe(true);
    else expect(result).toMatchObject({ refused: true, status: 412 });
  }
});
