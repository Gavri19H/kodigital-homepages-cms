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
      }, 200, { "Cache-Control": "no-store" });
    },
  });
}
