import { personalRule } from "../../../personal-address";
import { reportingUrl } from "./core";

/** The page's address or the one before it, as a partner may have it (S0-0193). The server marks the link parameters that fill
 *  no personal answer (config-dto.ts); any other one that fills an answer is left out. */
export function partnerAddress(address: string): string {
  return partnerRule()(reportingUrl(address));
}

/** The rule itself, for Google's tag, which is given every address of the visit. */
export function partnerRule(): (address: string) => string {
  const flow = JSON.parse(document.getElementById("lg-config")?.textContent || "null")?.dyn?.quote?.flow;
  return personalRule((flow?.prefill ?? []).filter((row: { personal?: boolean }) => row.personal !== false).map((row: { param: string }) => row.param.toLowerCase())).clean;
}

/** The picks "Page address" and "Came from" read the same way. */
export function partnerValues(read: (ref: string) => unknown): (ref: string) => unknown {
  return ref => {
    const value = read(ref);
    return typeof value === "string" && (ref === "ready:page_url" || ref === "ready:referrer") ? partnerAddress(value) : value;
  };
}
