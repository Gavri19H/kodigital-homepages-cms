export const DYN_MOMENTS = [
  "quote_started",
  "screen_seen",
  "answer",
  "quote_completed",
  "button_tapped",
  "collapsible_opened",
  "slide_changed",
  "scroll_depth",
  "time_on_screen",
  "popup_shown",
  "popup_answered",
  "popup_closed",
  "popup_converted",
  "email_given",
  "paywall_seen",
  "plan_picked",
  "code_applied",
  "checkout_opened",
  "payment_info_added",
  "payment_failed",
  "payment_form_failed",
  "payment_retried",
  "purchase",
  "addon_viewed",
  "addon_accepted",
  "addon_declined",
  "account_made",
  "app_link_opened",
  "visual_started",
  "part_seen",
  "scratch_revealed",
] as const;

export type DynMoment = (typeof DYN_MOMENTS)[number];

export const DYN_MOMENT_LABELS = {
  quote_started: "Quote started",
  screen_seen: "Screen seen",
  answer: "Answer",
  quote_completed: "Quote completed",
  button_tapped: "Button tapped",
  collapsible_opened: "Collapsible opened",
  slide_changed: "Slide changed",
  scroll_depth: "Scroll depth",
  time_on_screen: "Time on screen",
  popup_shown: "Pop-up shown",
  popup_answered: "Pop-up answered",
  popup_closed: "Pop-up closed",
  popup_converted: "Pop-up converted",
  email_given: "Email given",
  paywall_seen: "Paywall seen",
  plan_picked: "Plan picked",
  code_applied: "Code applied",
  checkout_opened: "Checkout opened",
  payment_info_added: "Payment information added",
  payment_failed: "Payment failed",
  payment_form_failed: "Payment form failed to load",
  payment_retried: "Payment retried",
  purchase: "Purchase",
  addon_viewed: "Add-on viewed",
  addon_accepted: "Add-on accepted",
  addon_declined: "Add-on declined",
  account_made: "Account made",
  app_link_opened: "App link opened",
  visual_started: "Visual started",
  part_seen: "Part seen",
  scratch_revealed: "Scratch card revealed",
} satisfies Record<DynMoment, string>;

export interface DynEventEnvelope {
  event_id: string;
  moment: DynMoment;
  quote_id: string;
  /** Absent when the server finished the purchase: no browser named them. */
  variant_id?: string;
  visitor_id?: string;
  ts: number;
  test: boolean;
  props: Record<string, unknown>;
}

export function newEventId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return Array.from(bytes, (byte, index) => {
    const separator = [4, 6, 8, 10].includes(index) ? "-" : "";
    return separator + byte.toString(16).padStart(2, "0");
  }).join("");
}
