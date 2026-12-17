// Apply an approved looks-copy proposal (v1) to a LOCAL admin: read every target first, then save each look change
// through S2's save functions; on any refusal undo what this run wrote (newest first) and list what to retry.
// D8: never a production write — only 127.0.0.1 / localhost / [::1] admins (the local copy runs with the dev bypass,
// so no credentials or cookies are sent).
// usage: npx tsx scripts/looks-copy/apply-proposal.ts --proposal <file> --admin http://127.0.0.1:<port> --funnel <id> --out <jsonl> [--dry-run]

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentRoleLooks, inverseChange, locatePart, planProposal } from '../../src/admin/leadgen/looks-copy/save-plan';
import type { LookChange, RequestBuilder } from '../../src/admin/leadgen/looks-copy/save-plan';
import type { ProposalV1 } from '../../src/admin/leadgen/looks-copy/types';

const LOCAL = new Set(['127.0.0.1', 'localhost', '[::1]']);
export function isLocalAdmin(admin: string): boolean {
  try { const u = new URL(admin); return (u.protocol === 'http:' || u.protocol === 'https:') && LOCAL.has(u.hostname); } catch { return false; }
}

export const needsS2: RequestBuilder = () => {
  throw new Error('needs S2 M3 save functions (planLookSave/lookSaveRequests) — slice a6b');
};

export interface ApplyOptions {
  funnelId: string;
  admin: string;
  dryRun: boolean;
  build: RequestBuilder;
  fetch: typeof fetch;
  log(line: object): void;
}

type Target = { body: unknown; etag?: string };
const key = (ch: LookChange) => `${ch.scope}\u0000${ch.targetId}`;
const getPath = (ch: LookChange) => ch.scope === 'part'
  ? `/api/admin/leadgen/sections/${encodeURIComponent(ch.targetId)}`
  : `/api/admin/leadgen/funnels/${encodeURIComponent(ch.targetId)}/theme`;
const ok2xx = (s: number) => s >= 200 && s < 300;
const json = async (r: Response): Promise<unknown> => { try { return await r.json(); } catch { return undefined; } };

/** What S2's builder gets as `current` (draw-api §4): part → {section, node, nodePath}; funnel → {theme}. */
function builderCurrent(ch: LookChange, body: unknown): unknown {
  if (ch.scope === 'part') return { section: body, ...locatePart(body, ch.part!.partType, ch.part!.partIndex) };
  return { theme: (body as { theme?: unknown } | undefined)?.theme };
}

export async function applyProposal(p: ProposalV1, o: ApplyOptions): Promise<{ ok: boolean; sent: number; retry: LookChange[] }> {
  if (!isLocalAdmin(o.admin)) throw new Error(`D8: refusing non-local admin ${o.admin} (only 127.0.0.1, localhost, [::1])`);
  const base = o.admin.replace(/\/+$/, '');
  const plan = planProposal(p, { funnelId: o.funnelId });
  let sent = 0;

  const read = async (ch: LookChange, undo: boolean): Promise<Target | undefined> => {
    const path = getPath(ch);
    const r = await o.fetch(base + path, { method: 'GET' });
    o.log({ method: 'GET', path, body: null, status: r.status, ...(undo && { undo: true }) });
    if (!ok2xx(r.status)) return undefined;
    return { body: await json(r), etag: r.headers.get('ETag') ?? undefined };
  };
  /** Sends one change's requests in order; `wrote` = how many were accepted before a refusal. */
  const write = async (ch: LookChange, t: Target, undo: boolean): Promise<{ ok: boolean; wrote: number }> => {
    let wrote = 0;
    for (const q of o.build(ch, builderCurrent(ch, t.body))) {
      const ifMatch = ch.scope === 'part' ? t.etag : undefined;
      const r = await o.fetch(base + q.url, {
        method: q.method,
        headers: { 'Content-Type': 'application/json', ...(ifMatch !== undefined && { 'If-Match': ifMatch }) },
        body: JSON.stringify(q.body),
      });
      sent++;
      o.log({ method: q.method, path: q.url, ...(ifMatch !== undefined && { if_match: ifMatch }), body: q.body, status: r.status, ...(undo && { undo: true }) });
      if (!ok2xx(r.status)) return { ok: false, wrote };
      wrote++;
      // the reply carries the saved state (section detail / funnel theme) and, for sections, the new revision
      const next = await json(r);
      if (next !== undefined && (ch.scope === 'funnel' ? typeof next === 'object' && next !== null && 'theme' in next : true)) t.body = next;
      t.etag = r.headers.get('ETag') ?? t.etag;
    }
    return { ok: true, wrote };
  };

  // 1. every GET before any write
  const targets = new Map<string, Target>();
  for (const ch of plan) {
    if (targets.has(key(ch))) continue;
    const t = await read(ch, false);
    if (!t) return { ok: false, sent, retry: plan };
    targets.set(key(ch), t);
  }
  // the previous looks of each change, from the reads above (before this run wrote anything)
  const before = plan.map((ch) => currentRoleLooks(ch, targets.get(key(ch))!.body));

  // 2. dry run: the planned requests, nothing sent
  if (o.dryRun) {
    for (const ch of plan) {
      const t = targets.get(key(ch))!;
      for (const q of o.build(ch, builderCurrent(ch, t.body))) {
        o.log({ dry: true, method: q.method, path: q.url, ...(ch.scope === 'part' && t.etag !== undefined && { if_match: t.etag }), body: q.body, status: null });
      }
    }
    return { ok: true, sent: 0, retry: [] };
  }

  // 3. write in plan order; on a refusal undo this run's writes newest first (fresh GET + If-Match)
  for (let i = 0; i < plan.length; i++) {
    const w = await write(plan[i]!, targets.get(key(plan[i]!))!, false);
    if (w.ok) continue;
    // the failed change too when part of it was written (a builder may send several requests)
    for (let j = w.wrote > 0 ? i : i - 1; j >= 0; j--) {
      const t = await read(plan[j]!, true);
      const undone = t !== undefined && (await write(inverseChange(plan[j]!, before[j]), t, true)).ok;
      if (!undone) o.log({ undo_failed: true, scope: plan[j]!.scope, target: plan[j]!.targetId, role: plan[j]!.role });
    }
    return { ok: false, sent, retry: plan };
  }
  return { ok: true, sent, retry: [] };
}

async function main(argv: string[]) {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const proposal = arg('--proposal'), admin = arg('--admin'), funnelId = arg('--funnel'), out = arg('--out');
  if (!proposal || !admin || !funnelId || !out) {
    console.error('usage: apply-proposal.ts --proposal <file> --admin http://127.0.0.1:<port> --funnel <id> --out <jsonl> [--dry-run]');
    process.exit(2);
  }
  if (!isLocalAdmin(admin)) {
    console.error(`D8: no production write without the owner's OK — refusing admin ${admin} (only 127.0.0.1, localhost, [::1])`);
    process.exit(2);
  }
  const p = JSON.parse(readFileSync(proposal, 'utf8')) as ProposalV1;
  if (p.version !== 1) { console.error('proposal is not version 1'); process.exit(2); }
  writeFileSync(out, '');
  const res = await applyProposal(p, {
    funnelId, admin, dryRun: argv.includes('--dry-run'), build: needsS2, fetch,
    log: (line) => appendFileSync(out, JSON.stringify(line) + '\n'),
  });
  console.log(`ok ${res.ok}; write requests sent ${res.sent}; retry ${res.retry.length}`);
  if (!res.ok) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
