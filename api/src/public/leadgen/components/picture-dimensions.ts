import { isPendingMediaRef, mediaUrl } from "../../view-models/media-url";
import { flattenComponents, type LeadgenComponentNode } from "./content-schema";
import type { LogoDimensions } from "./presets";

// Uploads already record the original pixel size. Resolve all the pictures in
// this drawing together, without loading any files or changing the saved tree.
export async function loadPictureDimensions(
  db: D1Database, nodes: readonly LeadgenComponentNode[], siteId?: string,
): Promise<LogoDimensions | undefined> {
  const keys = new Set<string>();
  for (const node of flattenComponents(nodes)) {
    if (node?.type !== "ImageBlock" || node.props?.source === "auto_logo") continue;
    const ref = node.props?.logoMediaId;
    if (typeof ref !== "string" || isPendingMediaRef(ref)) continue;
    const url = mediaUrl(ref);
    if (url?.startsWith("/media/")) keys.add(url.slice("/media/".length));
  }
  if (!keys.size) return;
  try {
    const { results } = await db.prepare(
      `SELECT storage_key, width, height FROM media
       WHERE storage_key IN (SELECT value FROM json_each(?1))
         AND (?2 IS NULL OR site_id IS NULL OR site_id = ?2)
         AND width > 0 AND height > 0`,
    ).bind(JSON.stringify([...keys]), siteId ?? null).all<{ storage_key: string; width: number; height: number }>();
    if (results.length) return Object.fromEntries(results.map(({ storage_key, width, height }) => ["/media/" + storage_key, { width, height }]));
  } catch {
    // Older libraries and unavailable metadata still render the original image.
    return undefined;
  }
}
