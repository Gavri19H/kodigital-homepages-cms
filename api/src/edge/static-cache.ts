import type { Env } from "../env";
import { PUBLIC_FONT_FILES } from "../public/assets/public-fonts.generated";
import { sha256Hex } from "../public/leadgen/auction/parse";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../public/leadgen/dynamic/packs.generated";
import { LEADGEN_FONT_FILES } from "../public/leadgen/designs/fonts.generated";
import { leadgenPublicRouter, RUNTIME_FILES } from "../public/leadgen/runtime-routes";
import publicRouter from "../public/router";
import { currentPublicAssetPath, PUBLIC_CSS_PATH, PUBLIC_JS_PATH } from "../public/templates/layout";
import { isAdminHost } from "../site/site-context";

type HonoFetch = (request: Request, env: Env, ctx?: ExecutionContext) => Response | Promise<Response>;

// The page script of this release and of the one before it.
const runtimeFiles = new Map(Object.entries(RUNTIME_FILES).map(([file, js]) => ["/lg/runtime/" + file, js] as const));
const assetPaths = [
  ...runtimeFiles.keys(), PUBLIC_CSS_PATH, PUBLIC_JS_PATH, ...PUBLIC_FONT_FILES.keys(), ...LEADGEN_FONT_FILES.keys(),
];
const assetSetHash = sha256Hex(assetPaths.join("\n"));
const hostAssetFills = new Map<string, Promise<void> | true>();
const scriptHeaders = {
  "Content-Type": "text/javascript; charset=utf-8",
  "Cache-Control": "public, max-age=31536000, immutable",
  "X-Content-Type-Options": "nosniff",
};
const dynBase = "/lg/runtime/dyn/";
const dynFiles = new Map([[dynBase + LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS],
  ...Object.values(LG_DYN_PACKS).map(pack => [dynBase + pack.file, pack.js] as const)]);
const payPack = dynBase + LG_DYN_PACKS["l10"]?.file;
// Only the payment replies name these (l10/index.ts, l10/server/intent.ts): they go with every page that can pay.
const payReplyPacks = Object.entries(LG_DYN_PACKS).filter(([name]) => name.startsWith("l10-")).map(([, pack]) => dynBase + pack.file);
const pageMarkersDone = new Set<string>(); // finished pages only: another visitor's open work may never end
const legacyFontPaths = new Set([
  ...Array.from(PUBLIC_FONT_FILES.keys(), path => path.replace("/lg/runtime/fonts/", "/assets/fonts/")),
  ...Array.from(LEADGEN_FONT_FILES.keys(), path => path.replace("/lg/runtime/lgfonts/", "/lg/fonts/")),
]);

export function seedStaticAssets(origin: string, env: Env): Promise<void> | undefined {
  if (typeof caches === "undefined") return;
  const memoKey = origin + "/" + assetSetHash;
  const existing = hostAssetFills.get(memoKey);
  if (existing === true) return;
  if (existing) return existing;

  const fill = Promise.allSettled(assetPaths.map(async path => {
    const key = origin + path;
    const cache = caches.default;
    const hit = await cache.match(key);
    if (hit) {
      void hit.body?.cancel().catch(() => {});
      return;
    }
    // The font and public bundle handlers are local and run before site lookup.
    // Build the quote runtime directly to avoid its site-specific middleware.
    const router = LEADGEN_FONT_FILES.has(path) ? leadgenPublicRouter : publicRouter;
    const script = runtimeFiles.get(path);
    const response = script !== undefined ? new Response(script, { headers: scriptHeaders }) : await router.request(key, undefined, env);
    if (response.status !== 200) throw new Error("Missing static asset " + path);
    await cache.put(key, response);
  })).then(results => {
    // Finish all writes before releasing waiting pages. A later page retries
    // a partial fill and its matches preserve the successful entries.
    if (results.some(result => result.status === "rejected")) hostAssetFills.delete(memoKey);
    else hostAssetFills.set(memoKey, true);
  });
  hostAssetFills.set(memoKey, fill);
  return fill;
}

/** The engine files this page names go into the shared cache before the page goes out: during a release a server that
 *  doesn't know them yet can answer for them. Never fails: without them the page is as good as it was. */
export async function seedPageFiles(origin: string, html: string): Promise<void> {
  try {
    if (typeof caches === "undefined" || !html.includes(dynBase)) return;
    const named = new Set(html.match(/\/lg\/runtime\/dyn\/[\w.-]+\.js/g));
    if (named.has(payPack)) for (const path of payReplyPacks) named.add(path);
    const paths = [...named].filter(path => dynFiles.has(path)).sort();
    // One marker says that all of them are there, so the next server process asks once, not once per file. No route serves
    // its address. It ends after an hour, before the files do: one the cache has thrown out is then written again.
    const marker = origin + "/__edge/page-files/" + sha256Hex(paths.join("\n"));
    if (pageMarkersDone.has(marker)) return;
    const cache = caches.default;
    const there = async (key: string) => {
      const hit = await cache.match(key);
      if (hit) void hit.body?.cancel().catch(() => {});
      return hit !== undefined;
    };
    if (!await there(marker)) {
      const files = await Promise.allSettled(paths.map(async path => {
        const key = origin + path;
        if (!await there(key)) await cache.put(key, new Response(dynFiles.get(path), { headers: scriptHeaders }));
      }));
      if (files.some(file => file.status === "rejected")) return; // a later page tries again
      await cache.put(marker, new Response("ok", { headers: { "Cache-Control": "max-age=3600" } }));
    }
    pageMarkersDone.add(marker);
  } catch {
    // The page goes out without them.
  }
}

export async function serveStatic(
  request: Request, env: Env, ctx: ExecutionContext | undefined, honoFetch: HonoFetch,
): Promise<Response | null> {
  const head = request.method === "HEAD";
  if ((!head && request.method !== "GET") || typeof caches === "undefined") return null;

  const url = new URL(request.url);
  const versionedPath = currentPublicAssetPath(url);
  if (!versionedPath && !legacyFontPaths.has(url.pathname) &&
      !url.pathname.startsWith("/media/") && !url.pathname.startsWith("/lg/runtime/") &&
      !/^\/assets\/public\.[a-z0-9]+\.(?:css|js)$/.test(url.pathname)) return null;
  if (isAdminHost(url.hostname, env)) return null;

  const cache = caches.default;
  const key = url.origin + (versionedPath ?? url.pathname);
  // Cache API matches GET keys and uses the visitor's validators and Range on reads.
  const hit = await cache.match(new Request(key, { headers: request.headers }));
  let response = hit;
  if (!response) {
    // Hono suppresses the body of HEAD responses. Fill the shared GET key with the full file.
    response = await honoFetch(head ? new Request(request, { method: "GET" }) : request, env, ctx);
    const control = response.headers.get("Cache-Control") ?? "";
    if (ctx && response.status === 200 && !response.headers.has("Set-Cookie") &&
        /(?:^|,)\s*immutable\s*(?:,|$)/i.test(control) &&
        !/(?:^|,)\s*(?:private|no-store|no-cache)\b/i.test(control)) {
      ctx.waitUntil(cache.put(key, response.clone()));
    }
  }

  const outgoing = new Response(head ? null : response.body, response);
  if (head) void response.body?.cancel();
  outgoing.headers.set("x-edge-cache", hit ? "HIT" : "MISS");
  return outgoing;
}
