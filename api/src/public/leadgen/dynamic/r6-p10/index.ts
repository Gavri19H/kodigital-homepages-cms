import { LG_DYN_PACKS } from "../packs.generated";
import { extendDynOptionGroupTypes, registerDynAdminRoute, registerDynOptionGroup } from "../registry";
import { chartGroup } from "./options";

export function register(): void {
  extendDynOptionGroupTypes("r6-p10", "pull_up", ["Visual"]);
  registerDynOptionGroup(chartGroup);
  // Studio runs the same first-party pack in a same-origin helper frame.
  registerDynAdminRoute({
    lane: "r6-p10", method: "GET", path: "r6-p10/exact.js",
    async handler(c) {
      return c.body(LG_DYN_PACKS["l6-exact"]!.js, 200, {
        "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store",
      });
    },
  });
}
