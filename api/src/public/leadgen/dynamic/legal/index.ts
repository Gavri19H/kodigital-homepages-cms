import type { Context } from "hono";
import { LEGAL_PAGE_TYPES } from "../../../../admin/pages-crud-handlers";
import type { Env } from "../../../../env";
import { resolvePickedLegalPageLinks } from "../../../../leadgen/branding";
import type { PublicSiteVariables } from "../../../middleware";
import { SAFE_HREF_RE } from "../../designs/frames";
import { isSafeLinkUrl } from "../l2/shared/linked-words";
import { registerDynOptionGroup, registerDynPublicRoute } from "../registry";
import { readLegal } from "./model";

type PublicRouteContext = Context<{ Bindings: Env; Variables: PublicSiteVariables }>;

function settings(value: unknown, node: Record<string, unknown>) {
  return readLegal(value, node, LEGAL_PAGE_TYPES, SAFE_HREF_RE);
}

export function register(): void {
  registerDynOptionGroup({
    lane: "legal", key: "legal", forTypes: ["LegalNote"], packs: ["legal"],
    validate(value, node) {
      const result = settings(value, node);
      return "code" in result ? [result] : [];
    },
    project(value, node) {
      const result = settings(value, node);
      return "code" in result ? undefined : result;
    },
    serverAttrs(value, node) {
      const result = settings(value, node);
      const attrs: Record<string, string> = {};
      if ("code" in result) return attrs;
      if (result.link_colour) attrs["data-legal-link-colour"] = result.link_colour;
      if (result.links?.some(row => "url" in row)) {
        // frames.ts also imports the Worker registry. Send its canonical expression
        // with URL-bearing notes so the pack can run the same check in the browser.
        attrs["data-legal-href-pattern"] = SAFE_HREF_RE.source;
        attrs["data-legal-href-flags"] = SAFE_HREF_RE.flags;
      }
      return attrs;
    },
  });
  registerDynPublicRoute({
    lane: "legal", method: "GET", path: "legal/page",
    async handler(context) {
      // runtime-routes.ts:125 installs public/middleware.ts:106 on this mount.
      const c = context as typeof context & PublicRouteContext;
      const page = c.req.query("type");
      if (!page || !LEGAL_PAGE_TYPES.has(page)) return c.notFound();
      const siteId = c.get("siteContext").siteId;
      // branding.ts:314–323 resolves the footer's type-only pick on this site.
      const [match] = await resolvePickedLegalPageLinks(c.env.DB, siteId, [{ page_type: page, label: page }]);
      if (!match || !match.href.startsWith("/") || !isSafeLinkUrl(match.href)) return c.notFound();
      return c.redirect(match.href, 302);
    },
  });
}
