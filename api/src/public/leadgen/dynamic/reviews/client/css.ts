export function applyReviewStyles(host: HTMLElement, props: Record<string, unknown>): void {
  const columns = props.columns_desktop;
  if (props.layout === "grid" && (columns === 1 || columns === 2 || columns === 3)) {
    // GridContainer's existing phone media query switches to --lg-gc-cols-m.
    host.querySelector<HTMLElement>(".lg-grid-container")?.style.setProperty("--lg-gc-cols-d", String(columns));
  }

  const look = props.card;
  if (look !== "plain" && look !== "outline" && look !== "filled") return;
  host.querySelectorAll<HTMLElement>("[data-lg-review-card]").forEach(card => {
    card.style.background = look === "filled" ? "var(--lg-dyn-role-card_background,var(--lg-card))" : "none";
    card.style.border = look === "outline" ? "1px solid var(--lg-dyn-role-border,var(--lg-border))" : "none";
    card.style.color = "var(--lg-dyn-role-text_primary,var(--lg-role-text_primary,inherit))";
  });
}
