import { personalAddressCleaner } from "../../../personal-address";
import { reportingUrl } from "./core";

/** The page's address or the one before it, as a partner may have it (S0-0193). The page cannot tell which of its questions are
 *  personal, so it leaves out every link parameter that fills an answer. */
export function partnerAddress(address: string): string {
  const flow = JSON.parse(document.getElementById("lg-config")?.textContent || "null")?.dyn?.quote?.flow;
  return personalAddressCleaner((flow?.prefill ?? []).map((row: { param: string }) => row.param.toLowerCase()))(reportingUrl(address));
}

/** The picks "Page address" and "Came from" read the same way. */
export function partnerValues(read: (ref: string) => unknown): (ref: string) => unknown {
  return ref => {
    const value = read(ref);
    return typeof value === "string" && (ref === "ready:page_url" || ref === "ready:referrer") ? partnerAddress(value) : value;
  };
}
