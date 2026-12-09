import { registerDynOptionGroup, type DynIssue } from "../registry";
import { readTrustLook } from "./model";

export function register(): void {
  registerDynOptionGroup({
    lane: "trust",
    key: "trust_look",
    forTypes: ["TrustBar", "LogoStrip"],
    packs: ["trust"],
    validate(value) {
      const issues: DynIssue[] = [];
      readTrustLook(value, issues);
      return issues;
    },
    project: value => readTrustLook(value),
    serverAttrs(value): Record<string, string> {
      const look = readTrustLook(value);
      return look ? { "data-lg-trust-logo-colour": look.logo_colour } : {};
    },
  });
}
