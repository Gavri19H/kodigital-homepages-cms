import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import * as slice from "../src/admin/leadgen/inspector/widgets/r6/p05";

// Section 4 and both of its quotes in F/prod-snapshot-3. The usage response
// has one row per placement, while a rule-only reference carries an edit link.
const section = "lgs_01KXXCGACYP8HEA01SYXHYGHXS";
const quote3 = "lgq_01KY27SJNPM09XGTGX77DJJSEV";
const quote8 = "lgq_01KZ6B056ZA9X5TM8AXSFKJ6C6";

function scope(fetch: ReturnType<typeof vi.fn>, id: string | null = section) {
  const document = { querySelector: () => id && { getAttribute: () => id } };
  return runInNewContext(slice.quoteScopeScript + "\np05QuoteIds", { fetch, document }) as
    (ctx: { quoteId: number | null }) => Promise<(number | string)[]>;
}

it("opens a funnel-scoped picker directly on its own quote", async () => {
  const fetch = vi.fn();
  expect(await scope(fetch)({ quoteId: 16 })).toEqual([16]);
  expect(fetch).not.toHaveBeenCalled();
});

it("loads every placement and rule owner once for a Sections-list picker", async () => {
  const read = vi.fn(async () => Response.json({ usage: {
    variants: [{ quote_public_id: quote3 }, { quote_public_id: quote3 }],
    rules: [{ link: "/admin/leadgen/quotes/" + quote8 + "/edit" }],
  } }));
  const pick = scope(read);
  const both = await Promise.all([pick({ quoteId: null }), pick({ quoteId: null })]);
  expect(both).toEqual([[quote3, quote8], [quote3, quote8]]);
  expect(read).toHaveBeenCalledOnce();
  expect(read.mock.calls[0]).toEqual(["/api/admin/leadgen/sections/" + section + "/usage"]);
});

it("retries a failed usage read without losing a shared-page quote", async () => {
  const read = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ usage: { variants: [{ quote_public_id: quote8 }], rules: [] } }));
  const pick = scope(read);
  await expect(pick({ quoteId: null })).rejects.toThrow();
  expect(await pick({ quoteId: null })).toEqual([quote8]);
});

it("lets a new section use local choices without fetching unrelated funnels", async () => {
  const read = vi.fn();
  expect(await scope(read, null)({ quoteId: null })).toEqual([]);
  expect(read).not.toHaveBeenCalled();
});

const walk = "lgq_01M99DB8M0K7Y53H7NS2S9TE17";
const exitOffer = "lgs_01M99FK1ZPBHVYB5G1D8M3V4PQ";

function variableQuery(variants: object[], rules: object[]) {
  const read = vi.fn(async () => Response.json({ usage: { variants, rules } }));
  const query = runInNewContext(slice.quoteScopeScript + "\np05VariableQuery", { fetch: read }) as
    (quoteId: number | string | null, sectionId: string | null, partId: string) => Promise<string>;
  return (quote: number | string | null, id: string | null) =>
    query(quote, id, "selected_part").then(value => Object.fromEntries(new URLSearchParams(value)));
}

it("uses the Walk quote answers on its detached exit offer through either editor path", async () => {
  const query = variableQuery([{ quote_id: 16, quote_public_id: walk, position: null }], []);
  for (const quote of [16, walk]) {
    expect(await query(quote, exitOffer)).toEqual({ quote_id: String(quote) });
  }
});

it("keeps the earlier-question boundary for a placed owner and opens the rule-only owner's answers", async () => {
  const query = variableQuery(
    [{ quote_id: 3, quote_public_id: quote3, position: 0 }],
    [{ link: "/admin/leadgen/quotes/" + quote8 + "/edit" }],
  );
  for (const quote of [3, quote3]) {
    expect(await query(quote, section)).toEqual({ quote_id: String(quote), section_id: section, before: "selected_part" });
  }
  for (const quote of [8, quote8]) {
    expect(await query(quote, section)).toEqual({ quote_id: String(quote) });
  }
});

it("keeps unplaced drafts scoped to the selected part when they have no owning funnel", async () => {
  const query = variableQuery([], []);
  expect(await query(null, section)).toEqual({ section_id: section, before: "selected_part" });
  expect(await query(16, null)).toEqual({ quote_id: "16" });
});
