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

// Written with ES5 tokens: the Studio inspector script embeds this function's source (widgets/r6/p02.ts embedFn), and
// the inspector's inline script allows no const / let / arrows (inspector-engine-client gate).
export function splitLinked(text: string, links: LinkedWords["links"]): LinkedSegment[] {
  // Sort only first occurrences. A tie keeps the order of the authored links.
  var matches = links.map(function (link) { return { link: link, start: text.indexOf(link.words) }; })
    .sort(function (a, b) { return a.start - b.start; });
  var parts: LinkedSegment[] = [];
  var cursor = 0;
  for (var i = 0; i < matches.length; i++) {
    var words = matches[i]!.link.words, url = matches[i]!.link.url, popup = matches[i]!.link.popup, start = matches[i]!.start;
    if (start < cursor || !words) continue;
    if (start > cursor) parts.push({ text: text.slice(cursor, start) });
    parts.push({ text: words, link: url === undefined ? { popup: popup } : { url: url } });
    cursor = start + words.length;
  }
  if (cursor < text.length || !parts.length) parts.push({ text: text.slice(cursor) });
  return parts;
}
