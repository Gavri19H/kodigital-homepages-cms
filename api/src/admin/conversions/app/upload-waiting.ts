// A sent upload whose runs are still waiting to go out (a queue send failed
// after the runs were saved). The engine marks it with waiting_to_be_sent
// (engine fixer G1, f1c52a5); confirming again re-sends only the waiting runs.

type Item = Record<string, unknown>;

export const UPLOAD_WAITING_LABEL = "Waiting to be sent — confirm again";

/** True only for a sent upload the engine marks waiting_to_be_sent: true. */
export function uploadIsWaiting(item: Item | null | undefined): boolean {
  return item?.state === "sent" && item.waiting_to_be_sent === true;
}

/** The waiting label for such an upload, otherwise null. */
export function uploadWaitingLabel(item: Item | null | undefined): string | null {
  return uploadIsWaiting(item) ? UPLOAD_WAITING_LABEL : null;
}
