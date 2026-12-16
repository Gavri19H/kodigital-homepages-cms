// Ticket #11 replay harness: start the worker of one code folder on a port with a local database, like
// `wrangler dev --port <p> --persist-to <db>`, but every call the worker makes to the analytics stream
// (AWS Firehose) is answered locally and written to a capture file instead of going out. Other outgoing
// calls (the fake partner on 127.0.0.1) pass through. Local dummy keys switch the event sending on.
//
// node scripts/replay-11/worker.mjs <api folder> <persist dir> <port> <capture file>
import { createRequire } from "node:module";
import fs from "node:fs";

const [code, db, portArg, captureFile] = process.argv.slice(2);
const require = createRequire(`${code}/package.json`);
const { unstable_startWorker } = require("wrangler");
fs.writeFileSync(captureFile, "");

const worker = await unstable_startWorker({
  config: `${code}/wrangler.toml`,
  bindings: {
    AWS_ACCESS_KEY_ID: { type: "plain_text", value: "replay-local" },
    AWS_SECRET_ACCESS_KEY: { type: "plain_text", value: "replay-local" },
    // The real binding points at another worker that does not exist locally; nothing in the replay paths uses it.
    CONVERSIONS_CORE: { type: "plain_text", value: "unused-locally" },
  },
  dev: {
    server: { port: Number(portArg), hostname: "127.0.0.1" },
    persist: db,
    outboundService: async (req) => {
      const url = new URL(req.url);
      if (url.hostname.endsWith(".amazonaws.com")) {
        const body = JSON.parse(await req.text());
        for (const r of body.Records ?? []) {
          fs.appendFileSync(captureFile, Buffer.from(r.Data, "base64").toString("utf8").trim() + "\n");
        }
        return new Response('{"FailedPutCount":0,"RequestResponses":[]}', { status: 200, headers: { "content-type": "application/x-amz-json-1.1" } });
      }
      // Pass everything else (the fake partner) through unchanged.
      try {
        const hasBody = !["GET", "HEAD"].includes(req.method);
        const headers = new Headers(req.headers);
        headers.delete("content-length");
        headers.delete("host");
        return await fetch(req.url, { method: req.method, headers, body: hasBody ? await req.arrayBuffer() : undefined, redirect: "manual" });
      } catch (e) {
        console.error("outbound pass-through failed:", req.url, e);
        return new Response("pass-through failed", { status: 502 });
      }
    },
  },
});
await worker.ready;
console.log("worker ready on", portArg);
process.on("SIGTERM", async () => { await worker.dispose(); process.exit(0); });
