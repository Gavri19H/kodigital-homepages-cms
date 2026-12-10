import { TRUST_DISPLAY_CSS } from "../r6-p06/trust-display";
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

// Canvas and script-free previews render the divider's existing server attributes but do not boot its visitor pack.
const dividerCss = `
.lg-spacer-line.lg-divider-colour > span {border-top-color:var(--lg-divider-line-colour)!important}
.lg-spacer-line[data-lg-divider-line="thin"] > span {border-top-width:1px!important;border-top-style:solid!important}
.lg-spacer-line[data-lg-divider-line="thick"] > span {border-top-width:3px!important;border-top-style:solid!important}
.lg-spacer-line[data-lg-divider-line="dashed"] > span {border-top-width:1px!important;border-top-style:dashed!important}
.lg-spacer-line[data-lg-divider-width="short_centred"] > span {width:50%!important;margin-inline:auto}
.lg-spacer-line[data-lg-divider-word] {position:relative;justify-content:center;min-height:min-content}
.lg-spacer-line[data-lg-divider-word] > span {position:absolute;inset-inline:0;top:50%}
.lg-spacer-line[data-lg-divider-word]::before {content:attr(data-lg-divider-word);position:relative;z-index:1;padding-inline:.5em;
  max-width:70%;overflow-wrap:anywhere;text-align:center;background:var(--lg-dyn-role-page_background,var(--lg-bg,#fff));color:var(--lg-dyn-role-text_muted)}`;

export function trustPreviewCss(nodes: unknown): string {
  const styles = new Set<string>();
  function visit(list: unknown): void {
    if (!Array.isArray(list)) return;
    for (const node of list) {
      if (!isRecord(node)) continue;
      const props = isRecord(node.props) ? node.props : {};
      const dyn = isRecord(props.dyn) ? props.dyn : {};
      if (node.type === "Spacer" && props.variant === "line" && isRecord(dyn.divider_look) && Object.keys(dyn.divider_look).length) {
        styles.add(dividerCss);
      }
      if (dyn.trust_look && (node.type === "TrustBar" || node.type === "LogoStrip" || node.type === "TextBlock")) {
        const look = readTrustLook(dyn.trust_look, node.type);
        if (look?.badges_look === "pills") styles.add(TRUST_PILLS_CSS);
        if (look?.show || look?.logo_height || look?.logos || look?.badges) styles.add(TRUST_DISPLAY_CSS);
      }
      visit(node.children);
    }
  }
  visit(nodes);
  return [...styles].join("");
}
