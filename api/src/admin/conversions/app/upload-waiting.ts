// Runs of a sent upload still waiting to go out: a queue send failed after the
// runs were saved (engine fixer G1). Confirming again re-sends only those runs.

type Item = Record<string, unknown>;

export const UPLOAD_WAITING_LABEL = "Waiting to be sent — confirm again";

/** How many runs are waiting, from waiting_runs or pending_runs (a count or a list); 0 when neither is given. */
export function uploadWaitingRuns(item: Item | null | undefined): number {
  for (const key of ["waiting_runs", "pending_runs"]) {
    const value = item?.[key];
    if (Array.isArray(value)) {
      if (value.length > 0) return value.length;
      continue;
    }
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
  }
  return 0;
}

/** The waiting label for a sent upload with waiting runs, otherwise null. */
export function uploadWaitingLabel(item: Item | null | undefined): string | null {
  return item?.state === "sent" && uploadWaitingRuns(item) > 0 ? UPLOAD_WAITING_LABEL : null;
}
