import { describe, expect, it } from "vitest";

import { approvalHealthRows } from "../src/admin/conversions/app/approval-health";

describe("sending approvals to renew (Activity)", () => {
  it("shows live approvals that ended or end soon and hides ended Testing approvals", () => {
    const rows = approvalHealthRows({ items: [
      { connection_id: "c1", adapter_type: "taboola", status: "live", state: "ending_soon", expires_at: "2026-12-10T00:00:00.000Z" },
      { connection_id: "c2", adapter_type: "google_data_manager", status: "test_only", state: "ended", expires_at: "2026-11-01T00:00:00.000Z" },
      { connection_id: "c3", adapter_type: "meta", status: "live", state: "ended", expires_at: null },
      { connection_id: 7, adapter_type: "meta", status: "live", state: "ended" },
    ] });
    expect(rows.map((row) => [row.connectionId, row.ended])).toEqual([["c1", false], ["c3", true]]);
    expect(approvalHealthRows(null)).toEqual([]);
  });
});
