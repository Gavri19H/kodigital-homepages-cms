import { isDeepStrictEqual } from "node:util";
import { afterAll, beforeAll, describe, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import { partOrder } from "../scripts/looks-copy/copy";
import { pairCards } from "../scripts/looks-copy/pair";
import { buildProposalV1, observeCopyPair } from "../scripts/looks-copy/to-v1";
import type { CaptureCard, ObsRow } from "../scripts/looks-copy/types";
import { locatePart } from "../src/admin/leadgen/looks-copy/save-plan";
import type { LookShape } from "../src/admin/leadgen/looks-copy/types";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { read, requireResult } from "./helpers/dyn-t465-pack";

type Funnel = "walk" | "wf";
type Cap = { cards: CaptureCard[], w: number };
const widths = [390, 1280];
function capture(name: string, width: number): Cap {
  const cap: Cap = JSON.parse(read("evidence/measure/cap", name + "-" + width, "cards.json"));
  requireResult(cap.w === width && cap.cards.length, "Opened " + name + ", expected cards at " + width + ", got " + cap.w);
  return cap;
}

async function* rehearse(funnel: Funnel) {
  const db = seed();
  try {
    (db as unknown as { exec(sql: string): void }).exec(snapshotToSql(PROD_CONFIG_DIR));
    const id = funnel === "walk" ? 41 : 42;
    await markNewerEngine(db, id);
    const snapshot = () => storedState(db, { versions: false });
    const placements = () => db.prepare("SELECT * FROM leadgen_funnel_variant_sections ORDER BY id").all();
    const links = placements();
    const before = snapshot();
    const funnelId = String(before.funnels.find(f => f.id === id)!.public_id);
    const content = Object.fromEntries(before.sections.map(s => [String(s.public_id), JSON.parse(String(s.content_json))]));
    const rows: ObsRow[] = [];
    const ours = widths.map(width => {
      const ref = capture(funnel + "-orig", width), cap = capture(funnel + "-ours", width);
      const pairs = pairCards(cap.cards, ref.cards);
      for (const [u, o] of pairs) if (u && o) {
        rows.push(...observeCopyPair(o, u, width).map(r => ({ ...r, funnel })));
      }
      return { width, cap, unmatched: pairs.filter(([u,o]) => !u || !o).length };
    });
    const { v1, issues } = buildProposalV1(rows, {
      funnel, shape: LOOK_SHAPE as unknown as LookShape, content, visible: r => r.orig !== r.ours,
    });
    const order = partOrder(v1, content, ours);
    const errors: string[] = [];
    if (issues.length || order.mismatches.length) errors.push(issues[0] ?? (order.mismatches.length +
      " part-order mismatches, first " + JSON.stringify(order.mismatches[0]).slice(0, 155)));
    // The CLI refuses to emit proposal.json if any index could target the
    // wrong part. Don't write a misaddressed proposal, even to the test DB.
    if (errors.length) return {
      before, after: before, funnelId, v1, errors, ours, rows, sameLinks: true,
      result: { ok: false, sent: 0, skipped: [] },
    };
    yield; // Proposal and part-order diagnostics ready.
    const fetch = routerFetch(db);
    const statuses: number[] = [];
    const result = await applyProposal(v1, {
      funnelId, admin: ADMIN, dryRun: false, build: lookSaveBuilder, fetch,
      log(line) {
        const l = line as {method?: string, status: number};
        if (l.method && l.method !== "GET") statuses.push(l.status);
      },
    });
    if (!result.ok || !result.sent || statuses.length !== result.sent || statuses.some(s => s !== 200) || result.skipped.length) {
      errors.push("writes " + result.sent + ", HTTP " + [...new Set(statuses)] + ", skipped " + result.skipped.length);
    }
    yield; // Admin replay finished. Export independently.
    const after = snapshot();
    const sameLinks = isDeepStrictEqual(links, placements());
    const stored = after.funnels.find(f => f.id === id)!;
    const theme = JSON.parse(String(stored.theme_json));
    const get = async (path: string) => {
      const res = await fetch(ADMIN + "/api/admin/leadgen/" + path);
      if (!res.ok) errors.push(path + " GET " + res.status);
      return await res.json() as Record<string, unknown>;
    };
    const saved = await get("funnels/" + funnelId + "/theme?looks=1") as { looks?: Record<string, Record<string, unknown>> };
    for (const [role, keys] of Object.entries(v1.theme)) for (const [key, value] of Object.entries(keys)) {
      for (const [where, looks] of [["GET", saved.looks], ["SQL", theme?.looks]] as const) {
        if (!isDeepStrictEqual(looks?.[role]?.[key], value)) errors.push(where + " " + role + "." + key + " differs");
      }
    }
    for (const section of new Set(v1.parts.map(p => p.section))) {
      const api = await get("sections/" + section);
      const sql = after.sections.find(s => s.public_id === section);
      if (!sql?.content_json) {
        errors.push("no stored section " + section);
        continue;
      }
      for (const x of v1.parts.filter(p => p.section === section)) {
        for (const [where, record] of [["GET", api], ["SQL", sql]] as const) {
          const node = locatePart(where === "SQL" ? { content_json: JSON.parse(String(sql.content_json)) } : record, x.partType, x.partIndex)?.node;
          const look = node?.look as Record<string, Record<string, unknown>> | undefined;
          if (!isDeepStrictEqual(look?.[x.role]?.[x.key], x.value)) errors.push(where + " " + section + " " + x.role + "." + x.key + " differs");
        }
      }
    }
    return { before, after, funnelId, v1, errors, ours, rows, sameLinks, result };
  } finally { db.close(); }
}

// Compare exported section trees, including nested and repeated parts, in order.
// Only the saved looks and the legacy fields they replace can move.
type Rehearsal = ReturnType<typeof rehearse> extends AsyncGenerator<unknown, infer R> ? R : never;
function checkExport(run: Rehearsal) {
  const { before, after, funnelId, v1, sameLinks, result } = run;
  requireResult(!run.errors.length, "Rehearsed Walk, saw " + run.errors[0] + ". Expected a complete stored proposal before export.");
  requireResult(result.ok && result.sent && !result.skipped.length, "Replayed looks, got " +
    result.sent + " writes, " + result.skipped.length + " skipped, ok=" + result.ok + ". Expected the whole pass.");
  requireResult(sameLinks, "Replayed looks, placement rows changed. Expected identical sections in identical positions.");
  requireResult(!isDeepStrictEqual(before, after), "Replayed looks, export unchanged. Expected saved look values.");
  function outsideLook(data: typeof before) {
    const out = structuredClone(data);
    const f = out.funnels.find(x => x.public_id === funnelId)!;
    const theme = JSON.parse(String(f.theme_json)) ?? {};
    delete theme.looks;
    f.theme_json = theme;
    for (const section of out.sections) {
      const edits = v1.parts.filter(x => x.section === section.public_id);
      if (!edits.length) continue;
      const content = JSON.parse(String(section.content_json));
      for (const x of edits) {
        const node = locatePart({ content_json: content }, x.partType, x.partIndex)?.node;
        requireResult(node, "Replayed " + x.section + ", missing " + x.partType + " #" + x.partIndex + ". Expected original part.");
        const look = node.look as Record<string, Record<string, unknown>> | undefined;
        if (look?.[x.role]) {
          delete look[x.role]![x.key];
          if (!Object.keys(look[x.role]!).length) delete look[x.role];
          if (!Object.keys(look).length) delete node.look;
        }
      }
      section.content_json = content;
    }
    return out;
  }
  const a = outsideLook(before), b = outsideLook(after);
  for (const key of ["funnels", "sections"] as const) {
    requireResult(a[key].length === b[key].length, "Exported " + b[key].length + " " + key + ", expected " + a[key].length);
    for (const [i, row] of a[key].entries()) {
      const changed = Object.keys(row).filter(k => !isDeepStrictEqual(row[k], b[key][i]![k]));
      requireResult(!changed.length, "Looks pass changed " + row.public_id + " " + changed + ". Expected only proposed values.");
    }
  }
}

for (const funnel of ["walk", "wf"] as const) describe(funnel === "walk" ? "piece 3" : "piece 4", () => {
  let run: Rehearsal | undefined, failure: unknown;
  const steps = rehearse(funnel);
  for (const stage of ["propose", "apply", "export"]) beforeAll(async () => {
    if (run || failure) return;
    try {
      const result = await steps.next();
      if (result.done) run = result.value;
      else if (stage === "export") failure = "missing export";
    }
    catch (err) { failure = err; }
  });
  afterAll(async () => { await steps.return(run!); });
  function loaded() {
    requireResult(run, "Rehearsed " + funnel + ", got " + String(failure) + ". Expected a local copy pass.");
    return run;
  }
  if (funnel === "walk") it("T465.1-23 P10:CP-V20 local Walk export changes only proposed values", () => checkExport(loaded()));
  for (const width of widths) {
    const key = funnel === "wf" ? "24 P10:SS-S6-11" : "10 P10:CP-E79";
    it("T465.1-" + key + " copy " + funnel + " " + width, () => {
      const { v1, rows, errors } = loaded();
      requireResult(rows.some(r => r.width === width && r.orig !== r.ours) &&
        v1.counts.themeKeys + v1.counts.partKeys > 0 && !errors.length,
        "Rehearsed " + funnel + " proposal, got " + (errors.slice(0, 2).join(", ") || JSON.stringify(v1.counts)) +
        ". Expected a usable proposal and its values in GET and SQL.");
    });
    it("T465.1-22 P10:CP-P44 " + funnel + " rebuilt card coverage before visual comparison " + width, () => {
      const { ours, result, errors } = loaded();
      const slice = ours.find(x => x.width === width)!;
      requireResult(result.ok && slice.unmatched === 0, "Rehearsed " + funnel + ", " + (errors[0] ?? "ok=" + result.ok) +
        ", saw " + slice.unmatched + " unpaired cards. Expected every original paired after rebuild.");
    });
    if (funnel === "wf") it("T465.1-21 P10:CP-E86 Walk-fit rules and exceptions stored " + width, () => {
      const { v1, errors, rows } = loaded();
      requireResult(rows.some(x => x.width === width) && v1.counts.rules && v1.counts.exceptions &&
        v1.parts.length && Object.keys(v1.theme).length && !errors.length,
        "Rehearsed Walk-fit, saw " + JSON.stringify(v1.counts) + " " + (errors[0] ?? "") +
        ". Expected applied rules and exceptions in GET and SQL.");
    });
  }
});
