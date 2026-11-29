import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { UPLOAD_WAITING_LABEL, uploadStatusText, uploadWaitingRuns } from "../src/admin/conversions/app/uploads";

// Runs left waiting after a failed queue send (engine fixer G1) show as
// "Waiting to be sent — confirm again", with a Confirm again button.
describe("upload runs left waiting to be sent", () => {
  it("reads waiting_runs or pending_runs as a count or a list", () => {
    expect(uploadWaitingRuns({ waiting_runs: 2 })).toBe(2);
    expect(uploadWaitingRuns({ pending_runs: ["r1", "r2", "r3"] })).toBe(3);
    expect(uploadWaitingRuns({ waiting_runs: 0, pending_runs: 1 })).toBe(1);
    expect(uploadWaitingRuns({ waiting_runs: -1 })).toBe(0);
    expect(uploadWaitingRuns({ waiting_runs: "2" })).toBe(0);
    expect(uploadWaitingRuns({})).toBe(0);
    expect(uploadWaitingRuns(null)).toBe(0);
  });

  it("labels a sent upload with waiting runs, and keeps the other labels", () => {
    expect(UPLOAD_WAITING_LABEL).toBe("Waiting to be sent — confirm again");
    expect(uploadStatusText({ state: "sent", waiting_runs: 1 })).toBe(UPLOAD_WAITING_LABEL);
    expect(uploadStatusText({ state: "sent", pending_runs: [] })).toBe("Sent");
    expect(uploadStatusText({ state: "sent" })).toBe("Sent");
    expect(uploadStatusText({ state: "checked", waiting_runs: 1 })).toBe("Checked, ready to send");
    expect(uploadStatusText({ state: "rejected", reject_reason: "no_rows" })).toBe("Turned down: The file has no rows.");
  });

  it("offers Confirm again for a sent upload with waiting runs, in the panel and the history", () => {
    const source = readFileSync(new URL("../src/admin/conversions/app/uploads.tsx", import.meta.url), "utf8");
    expect(source).toContain('const waiting = state === "sent" ? uploadWaitingRuns(current) : 0;');
    expect(source).toContain('{waiting > 0 && <button');
    expect(source).toContain("<td>{uploadStatusText(item)}</td>");
  });
});
