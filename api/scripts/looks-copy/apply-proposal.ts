// Apply an approved looks-copy proposal (v1) to a LOCAL admin: read every target first (GET lines marked "read": true
// in the jsonl, so S1's replay skips them), then save each look change through S2's one save plan
// (lookSaveRequests(planLookSave(...))); a change S2 refuses is skipped with its message. On any refused write, every
// target this run wrote is put back to its GET snapshot (newest first, fresh GET + If-Match) and the run's changes are
// listed to retry.
// D8: never a production write — only 127.0.0.1 / localhost / [::1] admins (the local copy runs with the dev bypass,
// so no credentials or cookies are sent).
// usage: npx tsx scripts/looks-copy/apply-proposal.ts --proposal <file> --admin http://127.0.0.1:<port> --funnel <id> --out <jsonl> [--dry-run]

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeLooks } from '../../src/admin/leadgen/themes-handlers';
import { copyLookPanel, type CopyChange, type CopyProposal } from '../../src/admin/leadgen/looks-copy/copy-panel';
import { locatePart, planProposal, restoreRequests } from '../../src/admin/leadgen/looks-copy/save-plan';
import type { LookChange, RequestBuilder } from '../../src/admin/leadgen/looks-copy/save-plan';
import type { ProposalV1 } from '../../src/admin/leadgen/looks-copy/types';
import { lookSaveRequests, planLookSave } from '../../src/public/leadgen/look/index';
import type { LookChanges, RoleId } from '../../src/public/leadgen/look/index';
import { MAP_ROWS } from '../../src/public/leadgen/look/map/index';

const LOCAL = new Set(['127.0.0.1', 'localhost', '[::1]']);
export function isLocalAdmin(admin: string): boolean {
  try { const u = new URL(admin); return (u.protocol === 'http:' || u.protocol === 'https:') && LOCAL.has(u.hostname); } catch { return false; }
}

/** S2's one save plan (draw-api §4): the requests that store one look change. Throws S2's plain-English refusal. */
export const lookSaveBuilder: RequestBuilder = (ch, current) => lookSaveRequests(planLookSave({
  scope: ch.scope, targetId: ch.targetId, current, rows: MAP_ROWS, role: ch.role as RoleId, changes: ch.changes as LookChanges,
}));

export interface ApplyOptions {
  funnelId: string;
  admin: string;
  dryRun: boolean;
  build: RequestBuilder;
  fetch: typeof fetch;
  log(line: object): void;
}
export interface ApplyResult {
  ok: boolean;
  /** Write requests sent (undo writes included). */
  sent: number;
  /** Every change of the run when it stopped (nothing of it stays written); [] on success. */
  retry: LookChange[];
  /** Changes S2's save plan refused (e.g. a part that does not draw the role), with its message. Never sent. */
  skipped: { change: LookChange; reason: string }[];
}

/** part → section API record; funnel → { theme, frame } (S2's funnel `current`). */
type Target = { body: unknown; etag?: string };
type Req = ReturnType<RequestBuilder>[number];
const key = (ch: LookChange) => `${ch.scope}\u0000${ch.targetId}`;
const LG = '/api/admin/leadgen';
const ok2xx = (s: number) => s >= 200 && s < 300;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const json = async (r: Response): Promise<unknown> => { try { return await r.json(); } catch { return undefined; } };

/** What S2's builder gets as `current` (draw-api §4): part → {section, node, nodePath}; funnel → {theme, frame}. */
function builderCurrent(ch: LookChange, body: unknown): unknown {
  if (ch.scope === 'part') return { section: body, ...locatePart(body, ch.part!.partType, ch.part!.partIndex) };
  return body;
}

/** A funnel theme with its own looks put back in (the save plan reads them at theme.looks). */
function withLooks(theme: unknown, looks: unknown): unknown {
  const t: Record<string, unknown> = { ...(isObj(theme) ? theme : {}) };
  delete t['looks'];
  if (isObj(looks) && Object.keys(looks).length) t['looks'] = looks;
  return Object.keys(t).length ? t : null;
}

/** The target's state after the admin accepts `q` (for the dry run and the skip check; the real run reads replies). */
function simulate(ch: LookChange, t: Target, q: Req): void {
  const body = isObj(q.body) ? q.body : {};
  if (ch.scope === 'part') { t.body = { ...(t.body as object), ...body }; return; }
  const f = t.body as { theme: unknown; frame: unknown };
  if (q.url.endsWith('/frame')) { f.frame = body['frame_config_json']; return; }
  if (body['theme_json'] !== undefined) { f.theme = body['theme_json']; return; }
  const theme: Record<string, unknown> = { ...(isObj(f.theme) ? f.theme : {}) };
  if (body['looks'] !== undefined) {
    const looks = mergeLooks(body['looks'], theme['looks'], 'funnel', {});
    if (looks === undefined) delete theme['looks']; else theme['looks'] = looks;
  }
  if (isObj(body['dyn'])) {
    const dyn: Record<string, unknown> = { ...(isObj(theme['dyn']) ? theme['dyn'] : {}) };
    for (const [g, v] of Object.entries(body['dyn'])) { if (v === null) delete dyn[g]; else dyn[g] = v; }
    theme['dyn'] = dyn;
  }
  f.theme = Object.keys(theme).length ? theme : null;
}

export async function applyProposal(p: CopyProposal, o: ApplyOptions): Promise<ApplyResult> {
  if (!isLocalAdmin(o.admin)) throw new Error(`D8: refusing non-local admin ${o.admin} (only 127.0.0.1, localhost, [::1])`);
  const base = o.admin.replace(/\/+$/, '');
  const { targetProposal, buttonRequest } = copyLookPanel()!;
  const requests = (ch: CopyChange, t: Target) => ch.button_look
    ? [buttonRequest(ch, t.body, t.etag)]
    : o.build(ch, builderCurrent(ch, t.body));
  const skipped: ApplyResult['skipped'] = [];
  let sent = 0;

  const getJson = async (path: string, undo: boolean) => {
    const r = await o.fetch(base + path, { method: 'GET' });
    o.log({ method: 'GET', path, body: null, status: r.status, read: true, ...(undo && { undo: true }) });
    return ok2xx(r.status) ? { body: await json(r), etag: r.headers.get('ETag') ?? undefined } : undefined;
  };
  const { parts, buttons } = await targetProposal(p, o.funnelId, async path => (await getJson(path, false))?.body);
  const plan: CopyChange[] = [...planProposal({ ...p, parts }, { funnelId: o.funnelId }), ...buttons];
  const read = async (ch: LookChange, undo: boolean): Promise<Target | undefined> => {
    const id = encodeURIComponent(ch.targetId);
    if (ch.scope === 'part') return getJson(`${LG}/sections/${id}`, undo);
    // The funnel's own looks come only with ?looks=1, as top-level `looks` (S2-R7: `theme` never carries them, M3b).
    const theme = await getJson(`${LG}/funnels/${id}/theme?looks=1`, undo);
    const frame = theme && await getJson(`${LG}/funnels/${id}/frame`, undo);
    if (!theme || !frame) return undefined;
    const tb = theme.body as { theme?: unknown; looks?: unknown } | undefined;
    return { body: { theme: withLooks(tb?.theme, tb?.looks), frame: (frame.body as { frame_config?: unknown })?.frame_config ?? null } };
  };
  /** Sends requests in order (If-Match on sections); `wrote` = how many were accepted before a refusal. */
  const send = async (ch: LookChange, t: Target, reqs: Req[], undo: boolean): Promise<{ ok: boolean; wrote: number }> => {
    let wrote = 0;
    for (const q of reqs) {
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
      // the reply carries the saved state: section detail (+ new revision), funnel {theme} or {frame_config}
      const next = await json(r);
      if (ch.scope === 'part') { if (next !== undefined) t.body = next; t.etag = r.headers.get('ETag') ?? t.etag; }
      else if (isObj(next)) {
        const f = t.body as { theme: unknown; frame: unknown };
        if (q.url.endsWith('/frame')) f.frame = next['frame_config'] ?? null;
        else {
          // the reply's theme has no looks either: keep ours, with this request's looks merged in
          const was = isObj(f.theme) ? f.theme['looks'] : undefined, sentLooks = isObj(q.body) ? q.body['looks'] : undefined;
          f.theme = withLooks(next['theme'], next['looks'] ?? (sentLooks !== undefined ? mergeLooks(sentLooks, was, 'funnel', {}) : was));
        }
      }
    }
    return { ok: true, wrote };
  };

  // 1. every GET before any write; the snapshot is what an undo restores
  const targets = new Map<string, Target>();
  for (const ch of plan) {
    if (targets.has(key(ch))) continue;
    const t = await read(ch, false);
    if (!t) return { ok: false, sent, retry: plan, skipped };
    targets.set(key(ch), t);
  }
  const snapshot = new Map([...targets].map(([k, t]) => [k, structuredClone(t.body)]));

  // 2. S2's plan for every change, in order, over the state the earlier changes leave; a refusal is skipped (S2's message)
  const sim = new Map([...targets].map(([k, t]) => [k, { body: structuredClone(t.body), etag: t.etag } as Target]));
  const run: CopyChange[] = [];
  const planned: { ch: LookChange; q: Req; etag?: string }[] = [];
  for (const ch of plan) {
    const t = sim.get(key(ch))!;
    let reqs: Req[];
    try { reqs = requests(ch, t); } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      skipped.push({ change: ch, reason });
      o.log({ skipped: true, scope: ch.scope, target: ch.targetId, role: ch.role, ...(ch.part && { part: ch.part }), reason });
      continue;
    }
    run.push(ch);
    for (const q of reqs) { planned.push({ ch, q, etag: t.etag }); simulate(ch, t, q); }
  }

  // 3. dry run: the planned requests, nothing sent
  if (o.dryRun) {
    for (const { ch, q, etag } of planned) {
      o.log({ dry: true, method: q.method, path: q.url, ...(ch.scope === 'part' && etag !== undefined && { if_match: etag }), body: q.body, status: null });
    }
    return { ok: true, sent: 0, retry: [], skipped };
  }

  // 4. write in plan order; on a refusal put every target this run wrote back to its snapshot, newest first
  const written: LookChange[] = [];
  for (const ch of run) {
    const t = targets.get(key(ch))!;
    let w: { ok: boolean; wrote: number };
    try { w = await send(ch, t, requests(ch, t), false); } catch (e) {
      o.log({ refused: true, scope: ch.scope, target: ch.targetId, role: ch.role, reason: e instanceof Error ? e.message : String(e) });
      w = { ok: false, wrote: 0 };
    }
    if (w.wrote > 0 && !written.some((x) => key(x) === key(ch))) written.push(ch);
    if (w.ok) continue;
    for (const done of [...written].reverse()) {
      const now = await read(done, true);
      const undone = now !== undefined
        && (await send(done, now, restoreRequests(done, snapshot.get(key(done)), now.body), true)).ok;
      if (!undone) o.log({ undo_failed: true, scope: done.scope, target: done.targetId });
    }
    return { ok: false, sent, retry: run, skipped };
  }
  return { ok: true, sent, retry: [], skipped };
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
    funnelId, admin, dryRun: argv.includes('--dry-run'), build: lookSaveBuilder, fetch,
    log: (line) => appendFileSync(out, JSON.stringify(line) + '\n'),
  });
  for (const s of res.skipped) console.log(`skipped ${s.change.scope} ${s.change.targetId} ${s.change.role}: ${s.reason}`);
  console.log(`ok ${res.ok}; write requests sent ${res.sent}; retry ${res.retry.length}; skipped ${res.skipped.length}`);
  if (!res.ok) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
