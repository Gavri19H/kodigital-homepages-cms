import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { UPLOAD_WAITING_LABEL, uploadIsWaiting, uploadWaitingLabel } from "../src/admin/conversions/app/upload-waiting";

// Uploads left waiting after a failed queue send (engine fixer G1, field
// waiting_to_be_sent) show as "Waiting to be sent — confirm again", with a
// Confirm again button.
describe("uploads left waiting to be sent", () => {
  it("is waiting only for a sent upload the engine marks waiting_to_be_sent: true", () => {
    expect(uploadIsWaiting({ state: "sent", waiting_to_be_sent: true })).toBe(true);
    expect(uploadIsWaiting({ state: "sent", waiting_to_be_sent: false })).toBe(false);
    expect(uploadIsWaiting({ state: "sent", waiting_to_be_sent: "true" })).toBe(false);
    expect(uploadIsWaiting({ state: "sent" })).toBe(false);
    expect(uploadIsWaiting({ state: "checked", waiting_to_be_sent: true })).toBe(false);
    expect(uploadIsWaiting(null)).toBe(false);
  });

  it("labels only a waiting upload; every other upload keeps its usual label", () => {
    expect(UPLOAD_WAITING_LABEL).toBe("Waiting to be sent — confirm again");
    expect(uploadWaitingLabel({ state: "sent", waiting_to_be_sent: true })).toBe(UPLOAD_WAITING_LABEL);
    expect(uploadWaitingLabel({ state: "sent", waiting_to_be_sent: false })).toBeNull();
    const source = readFileSync(new URL("../src/admin/conversions/app/uploads.tsx", import.meta.url), "utf8");
    expect(source).toContain("const waitingLabel = uploadWaitingLabel(item);");
  });

  it("offers Confirm again for a waiting upload, and the history uses the same status text", () => {
    const source = readFileSync(new URL("../src/admin/conversions/app/uploads.tsx", import.meta.url), "utf8");
    expect(source).toContain("const waiting = uploadIsWaiting(current);");
    expect(source).toContain("{waiting && <button");
    expect(source).toContain("<td>{uploadStatusText(item)}</td>");
  });
});
