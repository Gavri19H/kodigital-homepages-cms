// Shared by the Worker and the browser packs. A custom pick is a value, never a new
// semantic role or a key in the 14-role palette. The tag distinguishes a deliberate
// pick from legacy raw hex (kept untouched) and is safe in persisted identifiers.
export const FUNNEL_TOKEN_ROLES = [
  "brand_primary",
  "brand_secondary",
  "accent",
  "success",
  "error",
  "page_background",
  "card_background",
  "surface_wash",
  "border",
  "text_primary",
  "text_muted",
  "button_primary_bg",
  "button_primary_text",
  "button_secondary_bg",
] as const;

export type FunnelTokenRole = (typeof FUNNEL_TOKEN_ROLES)[number];

const ROLE_SET: ReadonlySet<string> = new Set(FUNNEL_TOKEN_ROLES);

export function isFunnelTokenRole(value: unknown): value is FunnelTokenRole {
  return typeof value === "string" && ROLE_SET.has(value);
}

export type OwnColour = `own_${string}`;
export type FunnelColour = FunnelTokenRole | OwnColour;

export function ownColourHex(value: unknown): string | undefined {
  return typeof value === "string" && /^own_[0-9a-fA-F]{6}$/.test(value) ? "#" + value.slice(4) : undefined;
}

export function isFunnelColour(value: unknown): value is FunnelColour {
  return isFunnelTokenRole(value) || ownColourHex(value) !== undefined;
}

/** The page's colour picked since it is drawn on phones too. One saved before has no "phone_" and stays off phones. */
export type PhoneColour = `phone_${FunnelColour}`;

export function isPhoneColour(value: unknown): value is PhoneColour {
  return typeof value === "string" && value.startsWith("phone_") && isFunnelColour(value.slice(6));
}

export function pageColour(value: FunnelColour | PhoneColour): FunnelColour {
  return isPhoneColour(value) ? value.slice(6) as FunnelColour : value;
}

/** A free text's theme colour picked since it is drawn. One saved before has no "drawn_" and keeps the page's text colour. */
export type DrawnRole = `drawn_${FunnelTokenRole}`;

export function drawnRole(value: unknown): FunnelTokenRole | undefined {
  const role = typeof value === "string" && value.startsWith("drawn_") ? value.slice(6) : undefined;
  return isFunnelTokenRole(role) ? role : undefined;
}

export function resolveFunnelColour(roles: Record<FunnelTokenRole, string>, value: FunnelColour): string {
  return isFunnelTokenRole(value) ? roles[value] : ownColourHex(value) ?? "";
}

export function funnelColourCss(value: FunnelColour, fallback?: string): string {
  return ownColourHex(value) ?? (isFunnelTokenRole(value)
    ? `var(--lg-dyn-role-${value}${fallback ? "," + fallback : ""})` : fallback ?? "currentColor");
}

export function ownColourInk(value: unknown): string | undefined {
  const hex = ownColourHex(value);
  if (!hex) return undefined;
  const linear = (start: number) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  // Choose whichever of black and white has the higher contrast ratio.
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5) > 0.179 ? "#000" : "#fff";
}
