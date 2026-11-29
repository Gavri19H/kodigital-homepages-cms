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

export const UPLOAD_RESENT_TEXT = "The waiting rows were sent again.";
export const UPLOAD_SAVED_NOT_SENT_TEXT =
  'The rows were saved, but sending is not available right now. Press "Confirm again" to send them.';

/**
 * The view to show after a successful confirm. When the upload was already
 * sent before the press, this was a "Confirm again": the engine answers with
 * the upload as it was BEFORE the re-send (still waiting_to_be_sent until a
 * worker picks the runs up), so any 2xx answer means the waiting rows went out.
 */
export function confirmSucceeded(before: Item | null, reply: Item): { view: Item; resent: boolean } {
  return before?.state === "sent"
    ? { view: { ...reply, waiting_to_be_sent: false }, resent: true }
    : { view: reply, resent: false };
}

/**
 * After a refused confirm: a 503 queue_unavailable comes only after the rows
 * were saved (the upload is sent, its runs wait), so the upload is shown as
 * waiting at once, with Confirm again. Any other refusal: null.
 */
export function confirmQueueDown(before: Item | null, status: number, reason: string): Item | null {
  return before !== null && status === 503 && reason === "queue_unavailable"
    ? { ...before, state: "sent", waiting_to_be_sent: true }
    : null;
}

/** Hides the engine's stale waiting flag for uploads re-sent from this screen. */
export function withoutResentWaiting(item: Item, resentIds: ReadonlySet<string>): Item {
  return typeof item.upload_id === "string" && resentIds.has(item.upload_id) && item.waiting_to_be_sent === true
    ? { ...item, waiting_to_be_sent: false }
    : item;
}
