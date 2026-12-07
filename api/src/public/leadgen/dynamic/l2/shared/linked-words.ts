import type { LinkedWords } from "./types";

export function isSafeLinkUrl(url: unknown): url is string {
  // Browsers strip some control characters and treat backslashes as slashes in URLs.
  if (typeof url !== "string" || url.trim() !== url || /[\u0000-\u001f\u007f\\]/.test(url)) return false;
  if (url.startsWith("/")) return !url.startsWith("//");
  if (!/^https:\/\/[^/?#]/i.test(url)) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

type LinkedSegment = { text: string; link?: { url?: string; popup?: string } };

export function splitLinked(text: string, links: LinkedWords["links"]): LinkedSegment[] {
  // Sort only first occurrences. A tie keeps the order of the authored links.
  const matches = links.map(link => ({ link, start: text.indexOf(link.words) }))
    .sort((a, b) => a.start - b.start);
  const parts: LinkedSegment[] = [];
  let cursor = 0;
  for (const { link: { words, url, popup }, start } of matches) {
    if (start < cursor || !words) continue;
    if (start > cursor) parts.push({ text: text.slice(cursor, start) });
    parts.push({ text: words, link: url === undefined ? { popup } : { url } });
    cursor = start + words.length;
  }
  if (cursor < text.length || !parts.length) parts.push({ text: text.slice(cursor) });
  return parts;
}
