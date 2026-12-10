import { readTrustLook } from "./model";

// The pill rule of client/pack.ts looksCss, byte for byte. The trust pack draws
// it on visitor pages and in Play. The Studio canvas and preview run no script,
// so they add this rule when a Trust badges part on the screen stores Pills.
export const TRUST_PILLS_CSS = `
.lg-trustbar[data-lg-trust-badges-look="pills"] .lg-trustbar-item {
  max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;
  padding:var(--lg-space-xs) var(--lg-space-sm);border-radius:var(--lg-radius-full);
  border:1px solid var(--lg-dyn-role-border,var(--lg-border));
  background-color:var(--lg-dyn-role-card_background,var(--lg-card));
}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function usesPills(nodes: unknown): boolean {
  return Array.isArray(nodes) && nodes.some(node => {
    if (!isRecord(node)) return false;
    const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
    if (node.type === "TrustBar" && dyn && Object.hasOwn(dyn, "trust_look") &&
        readTrustLook(dyn.trust_look, node.type)?.badges_look === "pills") return true;
    return usesPills(node.children);
  });
}

export function trustPreviewCss(nodes: unknown): string {
  return usesPills(nodes) ? TRUST_PILLS_CSS : "";
}
