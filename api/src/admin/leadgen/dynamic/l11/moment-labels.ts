import { DYN_MOMENT_LABELS } from "../../../../public/leadgen/dynamic/shared/moments";

// The words of the event plan's rows, also used by the message of a refused save.
export const PLAN_MOMENT_LABELS = {
  ...DYN_MOMENT_LABELS,
  quote_started: "Funnel started",
  quote_completed: "Funnel completed",
};

// The newer Event plan alone uses the short name.
export const V2_PLAN_MOMENT_LABELS = { ...PLAN_MOMENT_LABELS, payment_form_failed: "Payment form failed" };
