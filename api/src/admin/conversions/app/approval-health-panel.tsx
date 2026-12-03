import { useEffect, useState } from "preact/hooks";
import { requestConversionsApi } from "./api-client";
import { approvalHealthRows, platformLabel, type ApprovalHealthRow } from "./approval-health";

const APPROVAL_HEALTH_PATH = "/api/admin/conversions/provider-approval-health";

/** Live sending approvals that ended or end soon; each links to its connection to renew. */
export function ApprovalHealthPanel() {
  const [rows, setRows] = useState<ApprovalHealthRow[]>([]);
  useEffect(() => {
    let active = true;
    void requestConversionsApi<unknown>("activity.approval-health", APPROVAL_HEALTH_PATH)
      .then((payload) => { if (active) setRows(approvalHealthRows(payload)); })
      .catch(() => { if (active) setRows([]); });
    return () => { active = false; };
  }, []);
  if (rows.length === 0) return null;
  return <section class="ko-config-section" aria-labelledby="activity-approvals">
    <h3 id="activity-approvals">Sending approvals to renew</h3>
    <ul>
      {rows.map((row) => <li key={row.connectionId}>
        <a href={`/admin/conversions/connections/${encodeURIComponent(row.connectionId)}`}>{platformLabel(row.adapter)}</a>
        {row.ended ? ": live sending stopped because the approval ended. Renew it on the connection." : `: the approval ends ${row.expiresAt ?? "soon"}. Renew it on the connection.`}
      </li>)}
    </ul>
  </section>;
}
