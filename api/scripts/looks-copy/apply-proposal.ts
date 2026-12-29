// Apply an approved looks-copy proposal (v1) to a LOCAL admin: read every target first (GET lines marked "read": true
// in the jsonl, so S1's replay skips them), then save all accepted keys in one saveLooks batch.
// Each refused key is logged with its message. On any refused write, every
// target this run wrote is put back to its GET snapshot (newest first, fresh GET + If-Match) and the run's changes are
// listed to retry.
// D8: never a production write — only 127.0.0.1 / localhost / [::1] admins (the local copy runs with the dev bypass,
// so no credentials or cookies are sent).
// usage: npx tsx scripts/looks-copy/apply-proposal.ts --proposal <file> --admin http://127.0.0.1:<port> --funnel <id> --out <jsonl> [--dry-run]

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeLooks } from '../../src/admin/leadgen/themes-handlers';
import { locatePart, planProposal, restoreRequests } from '../../src/admin/leadgen/looks-copy/save-plan';
import type { LookChange, RequestBuilder } from '../../src/admin/leadgen/looks-copy/save-plan';
import type { ProposalV1 } from '../../src/admin/leadgen/looks-copy/types';

const LOCAL = new Set(['127.0.0.1', 'localhost', '[::1]']);
export function isLocalAdmin(admin: string): boolean {
  try { const u = new URL(admin); return (u.protocol === 'http:' || u.protocol === 'https:') && LOCAL.has(u.hostname); } catch { return false; }
}

/** Preview a single change against an already opened record. */
export const lookSaveBuilder: RequestBuilder = (ch, current) => {
  const { requests, refused } = saveLooks([ch], { scope: ch.scope, current, dryRun: true });
  if (refused.length) throw new Error(refused.map(({ key, reason }) => `${key}: ${reason}`).join('\n'));
  return requests;
};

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

export async function applyProposal(p: ProposalV1, o: ApplyOptions): Promise<ApplyResult> {
  if (!isLocalAdmin(o.admin)) throw new Error(`D8: refusing non-local admin ${o.admin} (only 127.0.0.1, localhost, [::1])`);
  const base = o.admin.replace(/\/+$/, '');
  const plan = planProposal(p, { funnelId: o.funnelId });
  if (p.buttonSettings?.length || p.answerSettings?.length || p.funnel !== o.funnelId) {
    const body = JSON.stringify({ proposal: p, funnelId: o.funnelId });
    const headers = { "Content-Type": "application/json" };
    const url = base + LG + "/looks/";
    const preview = await o.fetch(url + "plan", { method: "POST", headers, body });
    if (!preview.ok || o.dryRun) return { ok: preview.ok, sent: 0, skipped: [], retry: preview.ok ? [] : plan };
    const { version } = await preview.json() as { version: string };
    const result = await o.fetch(url + "proposal", { method: "PUT", body, headers: { ...headers, "If-Match": version } });
    return { ok: result.ok, sent: 1, skipped: [], retry: result.ok ? [] : plan };
  }
  const skipped: ApplyResult['skipped'] = [];
  let sent = 0;

  const getJson = async (path: string, undo: boolean) => {
    const r = await o.fetch(base + path, { method: 'GET' });
    o.log({ method: 'GET', path, body: null, status: r.status, read: true, ...(undo && { undo: true }) });
    return ok2xx(r.status) ? { body: await json(r), etag: r.headers.get('ETag') ?? undefined } : undefined;
  };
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

  // A proposal can include several parts and the funnel. Keep one retry list and one transaction for all of them.
  const retry = plan.map(ch => ({ ...ch, changes: { ...ch.changes } }));
  const result = await saveLooks(plan, {
    scope: 'funnel', admin: base, fetch: o.fetch, dryRun: o.dryRun,
    onRefused(index, { role, key, reason }, phase) {
      const ch = plan[index]!;
      const precheck = phase === 'check';
      if (precheck) {
        skipped.push({ change: { ...ch, changes: { [key]: ch.changes[key]! } }, reason });
        delete retry[index]!.changes[key];
      }
      o.log({ refused: true, ...(precheck && { skipped: true }), scope: ch.scope, target: ch.targetId,
        ...(ch.part && { part: ch.part }), role, key, reason });
    },
    onResponse(q, status, undo) {
      if (q.method === 'GET') {
        o.log({ method: q.method, path: q.url, body: null, status, read: true, ...(undo && { undo: true }) });
      } else {
        sent++;
        o.log({ method: q.method, path: q.url, if_match: q.headers['If-Match'], body: q.body, status, ...(undo && { undo: true }) });
      }
    },
  });
  if ((p as ProposalV1 & { shape?: string }).shape !== shapeHash()) {
    const count = plan.reduce((n, ch) => n + Object.keys(ch.changes).length, 0);
    const names = result.refused.map(({ targetId, part, role, key }) => {
      const where = part ? `${targetId} ${part.partType} #${part.partIndex}` : targetId;
      return `${where} ${role}.${key}`;
    });
    o.log({ message: `measured before the looks changed: ${count} settings re-checked, ${names.length} not copied: ${names.join(', ') || 'none'}` });
  }
  if (o.dryRun && result.ok) {
    for (const q of result.requests) {
      o.log({ dry: true, method: q.method, path: q.url, if_match: q.headers['If-Match'], body: q.body, status: null });
    }
  }
  if (!result.ok) {
    for (const path of new Set(result.written.map(w => w.url))) o.log({ undo_failed: true, path });
  }
  return { ok: result.ok, sent, retry: result.ok ? [] : retry.filter(ch => Object.keys(ch.changes).length), skipped };
}
import { saveLooks } from '../../src/public/leadgen/look/save';
import { shapeHash } from '../../src/public/leadgen/look/shape';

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
    log: (line) => {
      appendFileSync(out, JSON.stringify(line) + '\n');
      if ('message' in line) console.log(line.message);
    },
  });
  for (const s of res.skipped) console.log(`skipped ${s.change.scope} ${s.change.targetId} ${s.change.role}: ${s.reason}`);
  console.log(`ok ${res.ok}; write requests sent ${res.sent}; retry ${res.retry.length}; skipped ${res.skipped.length}`);
  if (!res.ok) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
