import { escapeHtml } from "../../../../editor/sanitize";
import { exactTextRole } from "../r6-p06/text-preview";
import { registerDynOptionGroup, type DynIssue } from "../registry";
import { ownColourHex } from "../../designs/colour";
import { trustDisplayMarkup } from "../r6-p06/trust-display";
import { projectTrustLook, readTrustLook, type TrustLook } from "./model";

function badgeColour(node: Record<string, unknown>): string | undefined {
  if (node.type !== "LogoStrip") return;
  const colour = (node.design_overrides as { iconColor?: unknown } | undefined)?.iconColor;
  return typeof colour === "string" && ownColourHex(colour) ? colour : undefined;
}

function packNames(value: unknown): string[] {
  const look = value as TrustLook | undefined;
  return look && (look.show || look.logo_height || look.logos?.length || look.badges?.length) ? ["r6-p06-trust"] : [];
}

export function register(): void {
  registerDynOptionGroup({
    lane: "trust",
    key: "trust_look",
    forTypes: ["TrustBar", "LogoStrip"],
    packs: ["trust"],
    valuePacks: packNames,
    validate(value, node) {
      const issues: DynIssue[] = [];
      readTrustLook(value, node.type, issues);
      return issues;
    },
    project: projectTrustLook,
    previewMarkup(value, node, html, preview) {
      const look = projectTrustLook(value, node);
      if (preview?.studio && !preview.runtime && look?.logos_title && exactTextRole(node, "part-trust")) {
        const title = `<p class="lg-trust-logo-title">${escapeHtml(look.logos_title)}</p>`;
        html = html.replace(/^<div[^>]*>/, opening => opening + title);
      }
      const extra = look && trustDisplayMarkup(look, String(node.type), badgeColour(node));
      return extra ? html.replace(/(<\/[^>]+>)$/, (_end, close: string) => extra + close) : html;
    },
    serverAttrs(value, node) {
      const look = readTrustLook(value, node.type);
      const attrs: Record<string, string> = {};
      const colour = badgeColour(node);
      if (colour) attrs["data-lg-trust-icon"] = colour;
      if (look?.logo_colour) attrs["data-lg-trust-logo-colour"] = look.logo_colour;
      if (look?.logos_motion) attrs["data-lg-trust-logos-motion"] = look.logos_motion;
      if (look?.badges_look) attrs["data-lg-trust-badges-look"] = look.badges_look;
      if (look?.show || look?.logos?.length || look?.badges?.length) attrs["data-lg-trust-show"] = look.show ?? "both";
      if (look?.logo_height) attrs["data-lg-trust-height"] = look.logo_height;
      return attrs;
    },
  });
}
