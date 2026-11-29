import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { UPLOAD_WAITING_LABEL, uploadWaitingLabel, uploadWaitingRuns } from "../src/admin/conversions/app/upload-waiting";

// Runs left waiting after a failed queue send (engine fixer G1) show as
// "Waiting to be sent — confirm again", with a Confirm again button.
describe("upload runs left waiting to be sent", () => {
  it("reads waiting_runs or pending_runs as a count or a list", () => {
    expect(uploadWaitingRuns({ waiting_runs: 2 })).toBe(2);
    expect(uploadWaitingRuns({ pending_runs: ["r1", "r2", "r3"] })).toBe(3);
    expect(uploadWaitingRuns({ waiting_runs: 0, pending_runs: 1 })).toBe(1);
    expect(uploadWaitingRuns({ waiting_runs: [], pending_runs: 2 })).toBe(2);
    expect(uploadWaitingRuns({ waiting_runs: -1 })).toBe(0);
    expect(uploadWaitingRuns({ waiting_runs: "2" })).toBe(0);
    expect(uploadWaitingRuns({})).toBe(0);
    expect(uploadWaitingRuns(null)).toBe(0);
  });

  it("labels only a sent upload with waiting runs; every other upload keeps its usual label", () => {
    expect(UPLOAD_WAITING_LABEL).toBe("Waiting to be sent — confirm again");
    expect(uploadWaitingLabel({ state: "sent", waiting_runs: 1 })).toBe(UPLOAD_WAITING_LABEL);
    expect(uploadWaitingLabel({ state: "sent", pending_runs: [] })).toBeNull();
    expect(uploadWaitingLabel({ state: "sent" })).toBeNull();
    expect(uploadWaitingLabel({ state: "checked", waiting_runs: 1 })).toBeNull();
    const source = readFileSync(new URL("../src/admin/conversions/app/uploads.tsx", import.meta.url), "utf8");
    expect(source).toContain("const waitingLabel = uploadWaitingLabel(item);");
  });

  it("offers Confirm again for a sent upload with waiting runs, in the panel and the history", () => {
    const source = readFileSync(new URL("../src/admin/conversions/app/uploads.tsx", import.meta.url), "utf8");
    expect(source).toContain('const waiting = state === "sent" ? uploadWaitingRuns(current) : 0;');
    expect(source).toContain('{waiting > 0 && <button');
    expect(source).toContain("<td>{uploadStatusText(item)}</td>");
  });
});
