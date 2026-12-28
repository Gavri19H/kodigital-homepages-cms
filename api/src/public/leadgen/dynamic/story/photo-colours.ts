import { contrastRatioAA, FUNNEL_TOKEN_ROLES, type FunnelTokenRole, parseHexColor, relativeLuminance } from "../../designs/theme";
import { roleColour } from "./client/css";

// The canvas's copy of the choice in setPhotoColours (client/pack.ts), which reads the palette from the page.
// Sharing one function would rename the visitor's pack. Change both together: test/dyn-t335-6-photo-colours.test.ts compares them.
export function photoColours(roles: Readonly<Record<FunnelTokenRole, string>>): { shade: string; ink: string } {
  const pair = contrastRatioAA(roles.text_primary, roles.page_background)?.passes
    ? ["text_primary", "page_background"] as const : FUNNEL_TOKEN_ROLES;
  const swatches = pair.flatMap(role => {
    const rgb = parseHexColor(roles[role]);
    return rgb ? [{ role, luminance: relativeLuminance(rgb) }] : [];
  }).sort((a, b) => a.luminance - b.luminance);
  return { shade: roleColour(swatches[0]?.role ?? "text_primary"), ink: roleColour(swatches[swatches.length - 1]?.role ?? "page_background") };
}

/** The two colours for the canvas's sheet. "" without Story slides that show a full-screen photo. */
export function storyPhotoCss(parts: readonly { type: string; props?: unknown }[], roles: Readonly<Record<FunnelTokenRole, string>>): string {
  const shown = parts.some(({ type, props }) => {
    const story = props as { look?: unknown; slides?: unknown } | null | undefined;
    return type === "Story" && story?.look === "full_screen_photo" && Array.isArray(story.slides) && story.slides.some(slide => slide?.picture);
  });
  if (!shown) return "";
  const { shade, ink } = photoColours(roles);
  return `:root{--lg-story-canvas-shade:${shade};--lg-story-canvas-ink:${ink}}`;
}
