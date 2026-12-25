// A batch that replaces a value today's rules refuse, and then fails on a later record, puts back exactly what the server
// had stored (P01-REG-RESTORE-CHECKS, OL-47). The batch says so itself: only what it read before may come back unjudged.
import { describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { snapshotVersion } from "../src/admin/leadgen/record-etag";
import { saveLooks } from "../src/public/leadgen/look/save";
import { bytes, call, environment, frame, pair, putSaved, putTheme, sentences } from "./helpers/dyn-look-d2-saves";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";

const send = (async (url, init) => {
  if (init?.method === "PATCH" && String(url).includes("/sections/")) return new Response("{}", { status: 409 });
  return admin.request(String(url), init, environment);
}) as typeof fetch;
const old = { slot: { "place.row": "own" }, headline: { "text.size": 30 } };
const later = { scope: "part", targetId: SEC.a, role: "headline", changes: { "text.size": 31 }, part: { partType: "QuestionHeadline", partIndex: 0 } } as const;

describe("the automatic undo of a batch whose later save fails", () => {
  it.each([
    ["funnel", FUNNEL],
    ["theme", "sample"],
  ] as const)("brings an old row placement back that the batch cleared on a %s", async (scope, targetId) => {
    if (scope === "theme") putSaved({ looks: old });
    putTheme({ theme_id: "sample", engine: "dyn", ...(scope === "funnel" && { looks: old }) });
    const before = bytes();
    const result = await saveLooks([{ scope, targetId, role: "slot", changes: { "place.row": null } }, later], { scope, admin: "", fetch: send });
    expect(result.ok).toBe(false);
    expect(result.requests.map(q => q.method)).toEqual([scope === "theme" ? "PATCH" : "PUT", "PATCH"]);
    expect(result.written).toEqual([]);
    const now = bytes();
    expect({ ...now, themes: JSON.parse(now.themes!) }).toEqual({ ...before, themes: JSON.parse(before.themes!) });
  });

  // The same route as that undo, for the values a batch replaces through a settings group.
  it.each([
    ["another saved theme picked over a deleted one", { theme_id: "thm_gone", engine: "dyn" }, { theme_id: "sample", engine: "dyn" }],
    ["an own value outside its range", { theme_id: "sample", engine: "dyn", typography: { base_px: 99 } }, { theme_id: "sample", engine: "dyn", typography: { base_px: 18 } }],
  ])("%s: back byte for byte with the mark of what was read, refused with another mark or none", async (_name, was, now) => {
    putTheme(JSON.stringify(was, null, 2));
    const read = pair();
    putTheme(now);
    const stored = bytes();
    const { tag } = await call("GET", frame, undefined, { "X-Look-Version": "1" });
    const undo = (mark?: string) => call("PUT", frame, { restore: read }, { "X-Look-Version": "1", "If-Match": tag!, ...(mark && { "X-Look-Undo": mark }) });
    for (const mark of [undefined, "1", await snapshotVersion(pair())]) {
      const reply = await undo(mark);
      expect(reply.status).toBe(400);
      expect(sentences(reply)).not.toBe("");
      expect(bytes()).toEqual(stored);
    }
    expect((await undo(await snapshotVersion(read))).status).toBe(200);
    expect(pair()).toEqual(read);
  });
});
