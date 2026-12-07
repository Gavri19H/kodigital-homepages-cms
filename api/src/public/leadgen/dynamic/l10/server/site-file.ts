import type { DynSiteRootFile } from "../../registry";

export const APPLE_PAY_FILE_PATH = "/.well-known/apple-developer-merchantid-domain-association";
export const FILE_CONTENT_TYPE = "text/plain; charset=utf-8";

export async function serveSiteFile(c: Parameters<DynSiteRootFile["handler"]>[0], siteId: string, path: string): Promise<Response> {
  const { getSiteFile } = await import("./store");
  const file = await getSiteFile(c.env.DB, siteId, path);
  if (!file) return c.body(null, 404, { "Cache-Control": "no-store" });
  return c.body(file.body, 200, { "Content-Type": FILE_CONTENT_TYPE, "Cache-Control": "public, max-age=300" });
}
