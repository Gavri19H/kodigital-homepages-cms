import { validateAddress, validateZip } from "../../../../leadgen/maps";
import { runtimeRequestGuard } from "../../runtime-guard";
import { registerDynPublicRoute } from "../registry";

export function registerL1VisitorRoute(): void {
  registerDynPublicRoute({
    lane: "l1",
    method: "GET",
    path: "l1/visitor",
    async handler(c) {
      const cf = c.req.raw.cf;
      return c.json({
        country: typeof cf?.country === "string" ? cf.country : null,
        region: typeof cf?.regionCode === "string" ? cf.regionCode : null,
        region_name: typeof cf?.region === "string" ? cf.region : null,
        city: typeof cf?.city === "string" ? cf.city : null,
      }, 200, { "Cache-Control": "no-store" });
    },
  });
  registerDynPublicRoute({
    lane: "l1",
    method: "GET",
    path: "l1/zip-town",
    async handler(c) {
      const headers = { "Cache-Control": "no-store" };
      const zip = c.req.query("zip") ?? "";
      if (!validateZip(zip)) return c.json({}, 400, headers);

      // runtime-routes.ts:1117 checks this public LeadGen guard before a provider call.
      const guard = await runtimeRequestGuard(c.env, c.req.raw);
      if (!guard.ok) return Response.json({}, { status: guard.status, headers });

      // The validation called by serve-auction.ts:265 owns the shared ZIP cache.
      try {
        const { status, city, state } = await validateAddress(c.env, { zip });
        if (status === "ok" && city?.trim() && state?.trim()) return c.json({ city, state }, 200, headers);
      } catch {
        // An unreadable Maps result leaves this optional hint empty.
      }
      return c.json({}, 200, headers);
    },
  });
}
