/** The caller supplies the Worker/preview transform switch. */
export function cfTransform(sourcePath: string, options: string, enabled = true): string {
  const path = "/" + sourcePath.replace(/^\/+/, "");
  return enabled ? `/cdn-cgi/image/${options}${path}` : path;
}

export type CropTo = "face" | "centre" | "top";
export type PictureFocus = { x: number; y: number };
export type PictureGravity = CropTo | PictureFocus;

export function isCropTo(value: unknown): value is CropTo {
  return value === "face" || value === "centre" || value === "top";
}

export function picturePosition(gravity: PictureGravity): string {
  if (typeof gravity === "object") return `${gravity.x * 100}% ${gravity.y * 100}%`;
  return gravity === "top" ? "50% 0" : "50% 50%";
}

// The admin canvas serves the original file. Give a focus-only ImageBlock
// the same box there that the visitor's transformed source occupies.
export const handFocusCss = '.lg-image-block[data-source="media"][data-lg-picture-focus]:not([data-lg-picture-crop]) > img' +
  '{display:block;width:100%;max-width:100%;height:auto;aspect-ratio:var(--lg-picture-ratio,1);object-fit:cover}';

// Gravity notation and option order follow cropRequest in admin/media-crud-handlers.ts:445–463.
// fit=crop keeps small originals from being enlarged.
export function pictureCropOptions(width: number, height: number | undefined, gravity: PictureGravity): string {
  const point = gravity === "centre" ? { x: 0.5, y: 0.5 } : gravity;
  const position = typeof point === "object" ? `(x=${point.x},y=${point.y})` : point;
  return `width=${width}${height === undefined ? "" : ",height=" + height},fit=crop,gravity=${position},format=auto,quality=75`;
}
