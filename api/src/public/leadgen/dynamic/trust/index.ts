import { registerDynOptionGroup, type DynIssue } from "../registry";
import { readTrustLook } from "./model";

export function register(): void {
  registerDynOptionGroup({
    lane: "trust",
    key: "trust_look",
    forTypes: ["TrustBar", "LogoStrip"],
    packs: ["trust"],
    validate(value, node) {
      const issues: DynIssue[] = [];
      readTrustLook(value, node.type, issues);
      return issues;
    },
    project: (value, node) => readTrustLook(value, node.type),
    serverAttrs(value, node) {
      const look = readTrustLook(value, node.type);
      const attrs: Record<string, string> = {};
      if (look?.logo_colour) attrs["data-lg-trust-logo-colour"] = look.logo_colour;
      if (look?.logos_motion) attrs["data-lg-trust-logos-motion"] = look.logos_motion;
      if (look?.badges_look) attrs["data-lg-trust-badges-look"] = look.badges_look;
      return attrs;
    },
  });
}
