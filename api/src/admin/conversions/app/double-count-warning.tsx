// Double-count guard (FIXES #28). Warns when a Flow sends to the same Facebook
// dataset that an offer's on-click event already reports to, so Facebook may
// count the same sale twice. Read-only: it asks the CMS, never the engine.
// Mount with the Flow draft: <DoubleCountWarning draft={draft} />
import { useEffect, useState } from "preact/hooks";
import { requestConversionsApi } from "./api-client";
import { doubleCountRequest, doubleCountSentence } from "./double-count-request";
import { isRecord } from "./product-state";

type Item = Record<string, unknown>;

export function DoubleCountWarning(props: { draft: Item }) {
  const request = doubleCountRequest(props.draft);
  const key = request === null ? "" : JSON.stringify(request);
  const [warnings, setWarnings] = useState<ReadonlyArray<Item>>([]);
  useEffect(() => {
    if (key === "") {
      setWarnings([]);
      return undefined;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const payload = await requestConversionsApi<unknown>(
          `flows.double-count-check:${key}`,
          "/api/admin/conversions/double-count-check",
          { method: "POST", body: JSON.parse(key) as unknown, signal: controller.signal },
        );
        setWarnings(isRecord(payload) && Array.isArray(payload.warnings) ? payload.warnings.filter(isRecord) : []);
      } catch {
        // A warning helper must never block the Flow page; on any failure show nothing.
        if (!controller.signal.aborted) setWarnings([]);
      }
    })();
    return () => controller.abort();
  }, [key]);
  if (warnings.length === 0) return null;
  return <div class="ko-conversions-state ko-conversions-state--warning" role="alert" data-double-count-warning>
    <p><strong>Facebook may count some sales twice</strong></p>
    <ul>{warnings.map((warning) => <li key={`${String(warning.offer_id)}-${String(warning.destination_connection_id)}`}>{doubleCountSentence(warning)}</li>)}</ul>
  </div>;
}
