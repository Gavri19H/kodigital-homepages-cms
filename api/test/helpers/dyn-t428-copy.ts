import { isDeepStrictEqual } from "node:util";
import { runInNewContext } from "node:vm";
import { copyLookModule } from "../../src/admin/leadgen/looks-copy/studio";
import { applyProposal, lookSaveBuilder } from "../../scripts/looks-copy/apply-proposal";
import { fakeDocument, one, type FakeNode } from "./dyn-look-s6-dom";
import { ADMIN, FUNNEL, SEC, proposal, routerFetch, seed, storedState } from "./dyn-look-s6-apply";

export type DB = ReturnType<typeof seed>;
export const section = (db: DB, id: string) => JSON.parse((db.prepare(
  "SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as { content_json: string }).content_json);
export const approved = () => {
  const p = proposal();
  p.parts.pop(); // S6's intentional non-drawing role isn't part of the approved file
  p.counts.exceptions = p.counts.partKeys = p.parts.length;
  for (const item of p.parts) item.card = "c0" + (Object.values(SEC).findIndex(x => x === item.section) + 1);
  return p;
};
export async function operator(db: DB, p = approved(), funnelId = FUNNEL) {
  return applyProposal(p, { funnelId, admin: ADMIN, dryRun: false, build: lookSaveBuilder,
    fetch: routerFetch(db), log: () => {} });
}

export type Failure = "refused" | "offline" | "lost" | "late" | "server";
export async function studio(db: DB, p = approved(), id: string = SEC.a, funnelId = FUNNEL) {
  const send = routerFetch(db);
  const events: string[] = [], previews: any[] = [], requests: any[] = [];
  let failure: Failure | undefined, down = false;
  const fetch = async (path: string, init: RequestInit = {}) => {
    const url = new URL(path, ADMIN);
    const method = init.method ?? "GET";
    const preview = url.pathname.endsWith("/sections/preview");
    const write = method !== "GET" && !preview && !url.pathname.endsWith("/looks/plan");
    if (preview) requests.push(JSON.parse(String(init.body)));
    if (preview) previews.push(JSON.parse(String(init.body)).content_json);
    events.push((write ? "write " : "read ") + method + " " + url.pathname);
    if (down) throw new Error("private transport detail");
    if (write && failure === "refused") return Response.json({ error: "private database detail" }, { status: 422 });
    if (write && (failure === "offline" || failure === "server")) {
      down = true;
      if (failure === "offline") throw new Error("private transport detail");
      return Response.json({ error: "private server detail" }, { status: 503 });
    }
    const res = await send(url.href, init);
    if (write && failure === "lost" && res.ok) { down = true; throw new Error("lost reply"); }
    return res;
  };
  const doc = fakeDocument(), root = doc.createElement("div");
  const registered: Record<string, { mount(node: FakeNode, studio: unknown): void }> = {};
  const window = { fetch, __LG_INSPECTOR__: {
    module: (key: string, impl: never) => { registered[key] = impl; },
    funnelContext: async () => ({ public_id: funnelId }),
  } };

  const content = section(db, id);
  const canvas = { public_id: id, content };
  let redraws = 0;
  runInNewContext(copyLookModule.script, { window, document: doc, console, state: canvas, redrawCanvasDraft: () => redraws++ });
  registered["copy-look"]!.mount(root, { state: () => ({ public_id: id, content }), draftSection: () => ({ content }) });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
  const file = one(root, "data-copy-file");
  Object.assign(file, { files: [{ name: "proposal.json", text: async () => JSON.stringify(p) }] });
  file.fire("change");
  await settle();
  const button = one(root, "data-copy-save");
  return {
    root, events, previews, requests, canvas, redraws: () => redraws, writes: () => events.filter(s => s.startsWith("write")),
    status: () => one(root, "data-copy-status").textContent,
    message: () => one(root, "data-copy-message").textContent,
    async preview(mode: string) { one(root, "data-copy-preview", mode).fire("click"); await settle(); return previews.at(-1); },
    async save(fault?: Failure, twice = false) {
      failure = fault;
      down = false;
      if (!button.disabled) button.fire("click");
      if (twice && !button.disabled) button.fire("click");
      await settle();
    },
  };
}
export function diff(db: DB, expected: ReturnType<typeof storedState>, versions = true) {
  const got = storedState(db, { versions });
  const issues: string[] = [];
  for (const kind of ["funnels", "sections"] as const) for (const [i, row] of expected[kind].entries()) {
    const actual = got[kind][i];
    for (const k of Object.keys(row)) {
      const canonical = (value: unknown) => k.endsWith("_json") && typeof value === "string" ? JSON.parse(value) : value;
      if (!isDeepStrictEqual(canonical(row[k]), canonical(actual?.[k]))) issues.push(kind + "[" + i + "]." + k);
    }
  }
  return issues;
}
