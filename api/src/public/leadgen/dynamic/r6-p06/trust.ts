import type { KeyDef } from "../keys";
import { extendDynOptionGroupTypes } from "../registry";

export const TRUST_DISPLAY_KEYS: readonly KeyDef[] = [
  { id: "KR6-P06-10", record: "part", path: "props.dyn.trust_look.show", type: "enum: badges / logos / both",
    owner: "4", status: "new", backs: ["part-trust/content/show"] },
  { id: "KR6-P06-11", record: "part", path: "props.dyn.trust_look.logo_height", type: "enum: s / m / l",
    owner: "4", status: "new", backs: ["part-trust/style/logo-height"] },
  { id: "KR6-P06-12", record: "part", path: "props.dyn.trust_look.logos", type: "list: logo picture and description",
    owner: "4", status: "new", backs: ["part-trust/content/logos"] },
  { id: "KR6-P06-13", record: "part-type:LogoStrip", path: "props.dyn.trust_look.badges", type: "list: icon and badge text",
    owner: "4", status: "new", backs: ["part-trust/content/show", "part-trust/content/badges"] },
];

export function registerTrustEditor(): void {
  extendDynOptionGroupTypes("r6-p06", "trust_look", ["TextBlock"], (_value, node) => {
    const role = (node.props as { role?: unknown } | undefined)?.role;
    return role === "reassurance" || role === "secure_badge" ? [] :
      [{ path: "", code: "invalid_trust_look", message: "Choose a reassurance or secure badge to use trust settings." }];
  });
}
