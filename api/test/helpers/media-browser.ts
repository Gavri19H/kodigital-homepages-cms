// The real editors and the Media page in Chromium over a small web server on this machine. A web server, because the text of a
// request a test catches in the browser leaves out the bytes of a chosen file. One database and one picture store, both in memory.
import { createServer } from "node:http";
import { crc32, deflateSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import { chromium, type Page } from "playwright";
import admin from "../../src/admin/router";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { FUNNEL, seed } from "./dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./leadgen-analytics-harness";
import { addSite, env } from "./x06-a2-sqlite";

export type Obj = Record<string, any>;
export interface MediaRow { id: number; filename: string; storage_key: string; size_bytes: number; width: number; height: number }

/** A real PNG of one colour. `bytes` makes the file at least that heavy (after the picture's own end, as some tools leave it). */
export function png(width: number, height: number, colour = 120, bytes = 0): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8);
    out.writeUInt32BE(data.length);
    out.writeUInt32BE(crc32(body) >>> 0, 4);
    return Buffer.concat([out.subarray(0, 4), body, out.subarray(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head.set([8, 0, 0, 0, 0], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.alloc(width, colour)]);
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: height }, () => line)))), chunk("IEND", Buffer.alloc(0))]);
  return bytes > file.length ? Buffer.concat([file, Buffer.alloc(bytes - file.length)]) : file;
}

export async function startMedia(more: Obj = {}) {
  const db = seed(), files = new Map<string, { bytes: Buffer; type: string }>();
  await markNewerEngine(db, FUNNEL);
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();
  const MEDIA = {
    async put(key: string, body: ArrayBuffer | Blob, options?: Obj) {
      files.set(key, { bytes: Buffer.from(body instanceof Blob ? await body.arrayBuffer() : body), type: options?.httpMetadata?.contentType ?? "" });
      return { key };
    },
    async get() { return null; },
    async delete(key: string) { files.delete(key); },
  };
  const CACHE = Object.assign(makeKvStub().kv, { list: async () => ({ keys: [], list_complete: true, cacheStatus: null }) });
  const bindings = { ...env(db), CACHE, MEDIA, ...more } as Obj;
  const run = async (app: { request: Function }, url: string, init: RequestInit, extra: Obj = {}) => {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await app.request(url, init, { ...bindings, ...extra }, ctx) as Response;
    await Promise.all(promises);
    return res;
  };
  const server = createServer((req, out) => {
    const parts: Buffer[] = [];
    req.on("data", part => parts.push(part));
    req.on("end", async () => {
      const path = req.url!, picture = path.startsWith("/media/") && files.get(decodeURIComponent(path.slice(7).split("?")[0]!));
      try {
        if (picture) { out.writeHead(200, { "content-type": picture.type }); out.end(picture.bytes); return; }
        if (path.startsWith("/media/")) { out.writeHead(404); out.end(); return; }
        const body = parts.length ? new Uint8Array(Buffer.concat(parts)) : undefined, headers = req.headers as Record<string, string>;
        const res = path.startsWith("/lg/") ? await run(leadgenPublicRouter, path, { headers }) : await run(admin, path, { method: req.method, headers, body });
        out.writeHead(res.status, Object.fromEntries(res.headers));
        out.end(Buffer.from(await res.arrayBuffer()));
      } catch (error) { out.writeHead(500); out.end(String(error)); }
    });
  });
  await new Promise<void>(ready => { server.listen(0, "127.0.0.1", ready); });
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const browser = await chromium.launch(), page: Page = await browser.newPage(), errors: string[] = [];
  page.setDefaultTimeout(20_000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => { dialog.accept().catch(() => {}); });
  await page.route(url => url.origin !== origin && url.protocol !== "data:" && url.protocol !== "blob:", route => route.abort());
  return {
    db, files, page, origin, errors,
    rows: (filename: string) => db.prepare("SELECT * FROM media WHERE filename = ? ORDER BY id").all(filename) as MediaRow[],
    /** What a visitor's first screen holds: the page as it leaves the server. */
    visitor: async () => (await run(leadgenPublicRouter, "https://visitor.example/lg", { headers: { Cookie: "ko_sid=test" } }, { EDGE_INNER: "1", CACHE: makeKvStub().kv })).text(),
    request: (path: string, init: RequestInit) => run(admin, path, init),
    async stop() { await browser.close(); await new Promise(done => server.close(done)); db.close(); },
  };
}
export type Media = Awaited<ReturnType<typeof startMedia>>;
