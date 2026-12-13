export const QR_UNREACHABLE_TEXT = "This rule can never apply before a visitor enters a funnel that asks these questions.";
export const QR_NEEDS_FUNNEL_TEXT =
  "Rules on answers only take effect when they also pick a Target funnel. As saved, this rule never applies.";
export const QR_UNREACHABLE_LABEL = "Required · Funnel with matching questions";
export const QR_TARGET_LABEL = "Target funnel required for answer rules";

// Both builder hosts repaint cards with the same labels as the server-rendered rail.
export function builderQuoteRulesScript(script: string): string {
  return script
    .replace(QR_UNREACHABLE_TEXT, QR_UNREACHABLE_LABEL)
    .replace(QR_NEEDS_FUNNEL_TEXT, QR_TARGET_LABEL);
}
