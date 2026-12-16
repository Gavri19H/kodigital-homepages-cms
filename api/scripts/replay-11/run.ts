// Ticket #11 replay harness: run ONE side end to end (load or copy the database, start the worker and the fake
// partner, drive every path, save the output, stop what we started). See README.md for the exact commands.
//
// npx tsx scripts/replay-11/run.ts --name <side> --code <api folder> --port <p> --db <persist dir> --out <out root>
//     [--load [--base-code <api folder>]]   build the database from migrations + the live rows (a pristine copy is kept in <db>-pristine)
//     [--copy-from <persist dir>]           start from a copy of another database instead (the rollback run)
//     [--sql "<statement>"]                run one statement on the local database before the worker starts (the planted failure)
//     [--partner-port 8792] [--only id,id] [--pages-only]
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { arg, execSql, loadAll } from "./load";
import { runPath, savePages, type PathSpec } from "./drive";

const has = (n: string) => process.argv.includes(`--${n}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(url: string, tries = 90): Promise<void> {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: { host: "localhost" } }); if (r.status > 0) return; } catch { /* not up yet */ }
    await sleep(1000);
  }
  throw new Error(`${url} did not start`);
}

// Started detached so the whole process group (npx, wrangler, workerd) can be stopped by the id we hold.
function start(cmd: string, args: string[], cwd: string, logFile: string, env: Record<string, string> = {}): ChildProcess {
  const log = fs.openSync(logFile, "w");
  const child = spawn(cmd, args, { cwd, detached: true, stdio: ["ignore", log, log], env: { ...process.env, ...env } });
  return child;
}
function stop(child: ChildProcess | null): void {
  if (child?.pid) { try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ } }
}

async function main() {
  const name = arg("name");
  const code = path.resolve(arg("code"));
  const port = Number(arg("port"));
  const db = path.resolve(arg("db"));
  const out = path.resolve(arg("out"), name);
  const partnerPort = Number(arg("partner-port", "8792"));
  const partnerUrl = `http://127.0.0.1:${partnerPort}`;
  const here = path.dirname(new URL(import.meta.url).pathname);
  const only = has("only") ? arg("only").split(",") : null;

  fs.mkdirSync(out, { recursive: true });
  if (has("load")) {
    fs.rmSync(db, { recursive: true, force: true });
    loadAll(code, db, partnerUrl, arg("rows", "/Users/tal/work/kodigital/cms-fixes/replay-11/rows"), has("base-code") ? path.resolve(arg("base-code")) : undefined);
    fs.rmSync(`${db}-pristine`, { recursive: true, force: true });
    fs.cpSync(db, `${db}-pristine`, { recursive: true });
  } else if (has("copy-from")) {
    fs.rmSync(db, { recursive: true, force: true });
    fs.cpSync(path.resolve(arg("copy-from")), db, { recursive: true });
  }

  if (has("sql")) execSql(db, `${arg("sql")};\n`); // e.g. the planted failure (local database only)
  const started: (ChildProcess | null)[] = [];
  let partner: ChildProcess | null = null;
  let worker: ChildProcess | null = null;
  try {
    // Reuse a fake partner that is already up on the port; otherwise start (and later stop) our own.
    let up = false;
    try { await fetch(`${partnerUrl}/__requests`); up = true; } catch { /* start one */ }
    if (!up) { partner = start("npx", ["tsx", path.join(here, "fake-partner.ts"), "--port", String(partnerPort)], path.resolve(here, "../.."), path.join(out, "partner.log")); started.push(partner); await sleep(2500); }
    // The local runtime's default request info says "bot"; switch off its online lookup so the placeholder (a human, Texas) is used.
    const startWorker = async (extra: string[], log: string) => {
      const w = start("node", [path.join(here, "worker.mjs"), code, db, String(port), path.join(out, "events-capture.jsonl")], code, path.join(out, log), { CLOUDFLARE_CF_FETCH_ENABLED: "false" });
      started.push(w);
      await waitFor(`http://127.0.0.1:${port}/lg/runtime/x.js`);
      await sleep(1500);
      return w;
    };
    const specs: PathSpec[] = JSON.parse(fs.readFileSync(path.join(here, "paths.json"), "utf8")).paths;
    worker = await startWorker([], "worker.log");
    if (!has("pages-only")) {
      for (const spec of specs) {
        if (only && !only.includes(spec.id)) continue;
        process.stdout.write(`[${name}] ${spec.id}\n`);
        await runPath(port, db, partnerUrl, spec, out);
      }
    }
    if (!only) {
      process.stdout.write(`[${name}] pages\n`);
      await savePages(port, db, out, JSON.parse(fs.readFileSync(path.join(here, "paths.json"), "utf8")).pages);
    }
    fs.writeFileSync(path.join(out, "run.json"), JSON.stringify({ name, code, port, db, finished: "ok", paths: specs.length }, null, 1));
  } finally {
    stop(worker);
    stop(partner);
    await sleep(1000);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
