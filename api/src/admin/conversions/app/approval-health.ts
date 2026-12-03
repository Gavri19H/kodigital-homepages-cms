// Sending approvals that need attention, from GET /api/admin/conversions/provider-approval-health
// (Part B L8). A Testing approval that ended is normal (tests are short) and is not shown;
// a Live approval that ended or ends soon is.

type Item = Record<string, unknown>;

export interface ApprovalHealthRow {
  readonly connectionId: string;
  readonly adapter: string;
  readonly ended: boolean;
  readonly expiresAt: string | null;
}

const PLATFORM_LABELS: Readonly<Record<string, string>> = Object.freeze({
  meta: "Facebook", google_data_manager: "Google", taboola: "Taboola", outbrain: "Outbrain",
  newsbreak: "NewsBreak", generic_https: "Generic HTTPS",
});

export function platformLabel(adapter: string): string {
  return PLATFORM_LABELS[adapter] ?? adapter;
}

export function approvalHealthRows(payload: unknown): ApprovalHealthRow[] {
  const items = typeof payload === "object" && payload !== null && Array.isArray((payload as Item).items)
    ? (payload as { items: unknown[] }).items : [];
  const rows: ApprovalHealthRow[] = [];
  for (const raw of items) {
    if (typeof raw !== "object" || raw === null) continue;
    const item = raw as Item;
    if (typeof item.connection_id !== "string" || typeof item.adapter_type !== "string") continue;
    if (item.status !== "live" && item.status !== "test_only") continue;
    if (item.state !== "ended" && item.state !== "ending_soon") continue;
    if (item.status === "test_only" && item.state === "ended") continue;
    rows.push({
      connectionId: item.connection_id,
      adapter: item.adapter_type,
      ended: item.state === "ended",
      expiresAt: typeof item.expires_at === "string" ? item.expires_at : null,
    });
  }
  return rows;
}

/** The renew list is for people who can renew an approval (connections.manage); the route refuses everyone else. */
export function canSeeApprovalHealth(capabilities: ReadonlyArray<string>): boolean {
  return capabilities.includes("connections.manage");
}
