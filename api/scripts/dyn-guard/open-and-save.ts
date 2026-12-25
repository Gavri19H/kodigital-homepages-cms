// From api/: node --import tsx scripts/dyn-guard/open-and-save.ts --snapshot DIR --api DIR --out DIR --port PORT
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs, promisify } from "node:util";
import { VARIABLES_REVISION_HEADER } from "../../src/admin/leadgen/dynamic/l1/variables-routes";
import type { RuleBuilderField } from "../../src/admin/leadgen/rule-fields";
import type { BoardPage, BoardPageSlot, StructureBody, VariantNode } from "../../src/admin/leadgen/quotes-tabs/shared";
import type { LeadgenSectionAnswerMapApi, LeadgenSectionApi, LeadgenSectionAvailableOfferApi } from "../../src/admin/leadgen/db-types";
import { autoAdvanceEligibility, rewriteRetiredNodeToPrimitive, type LeadgenComponentNode } from "../../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../../src/public/leadgen/designs/registry";
import { editorThemeJson } from "../../src/public/leadgen/designs/theme";
import type { L12ScreenCondition, L12Settings } from "../../src/public/leadgen/dynamic/l12/area";
import type { ProgressSettings } from "../../src/public/leadgen/dynamic/l6/progress-types";
import { SPAN_TOKEN_RE } from "../../src/public/leadgen/dynamic/shared/variables";
import { assetRefs, byteDiff, dbName, health, localRequest, loopback, publishedPages, requireFreePort, seed, start, stop,
  targetedVisitors, wranglerEnv, type Build } from "./run";
import { shellTags } from "./normalise";
import { kvPutCommands, writeSnapshotSeedFiles } from "./seed-sql";

type Row = Record<string, unknown>;
export type Dump = Record<string, Row[]>;
type Keys = Record<string, readonly string[]>;
type Only = "sections" | "variants" | "quotes";
type Method = "GET" | "PATCH" | "PUT";
type MaybePromise<T> = T | Promise<T>;
export interface OpenSaveIO {
  admin(method: Method, path: string, body?: unknown): MaybePromise<{ status: number; json: unknown }>;
  dump(): MaybePromise<Dump>;
  page?(url: string): MaybePromise<Uint8Array>;
}
export interface OpenSaveOptions {
  only?: Only;
  /** Defaults to the enabled site links. The CLI supplies the snapshot manifest's full inventory. */
  pages?: readonly string[] | ((before: Dump) => MaybePromise<readonly string[]>);
  /** From pragma_table_info on the database being compared. Defaults to the repository's migrated schema. */
  primaryKeys?: Keys;
}
type Route = { route: string; id: string; status: number; error?: string };
type Difference = { table: string; key: Row; column: string; before: unknown; after: unknown };
type PageResult = {
  url: string; equal: boolean; error?: string; first_diff_offset?: number;
  byte_ranges?: [start: number, endExclusive: number][];
  files?: { before: string; after: string };
};
export interface Report { routes: Route[]; rows: Difference[]; pages: PageResult[]; equal: boolean }

const api = "/api/admin/leadgen";
const escaped = encodeURIComponent;
const message = (e: unknown) => e instanceof Error ? e.message : String(e);
const ok = (status: number) => status >= 200 && status < 300;
const rows = (dump: Dump, table: string) => dump[table] ?? [];
const absent = { absent: true }; // distinct from a stored SQL NULL, including in JSON output
const mapTable = "leadgen_section_answer_maps";
const mapKey = ["section_id", "question_id", "offer_id", "offer_payload_field_path"];
// Local D1 refuses any read of its internal _cf_ tables (SQLITE_AUTH), including pragma_table_info.
const schemaSql = `SELECT t.name AS tbl, c.name AS col, c.pk AS pk
  FROM sqlite_schema t JOIN pragma_table_info(t.name) c
  WHERE t.type = 'table' AND t.name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY t.name, c.pk, c.cid`;

function primaryKeys(schema: Row[]): Keys {
  const keys: Record<string, string[]> = Object.create(null);
  for (const { tbl, col, pk } of schema) {
    const key = keys[String(tbl)] ??= [];
    if (Number(pk) > 0) key.push(String(col));
  }
  return keys;
}

function migratedKeys(): Keys {
  const db = new DatabaseSync(":memory:");
  try {
    const migrations = new URL("../../migrations/", import.meta.url);
    for (const name of readdirSync(migrations).filter(n => /^\d{4}_.*\.sql$/.test(n)).sort()) {
      db.exec(readFileSync(new URL(name, migrations), "utf8"));
    }
    return primaryKeys(db.prepare(schemaSql).all());
  } finally {
    db.close();
  }
}

function compareRows(before: Dump, after: Dump, keys: Keys) {
  const differences: Difference[] = [];
  let compared = 0;
  for (const table of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const columns = table === mapTable ? mapKey : keys[table]?.length ? keys[table]! :
      table === "sqlite_sequence" ? ["name"] : ["_rowid_"];
    const groups = new Map<string, { key: Row; left: Row[]; right: Row[] }>();
    function group(snapshot: Dump, side: "left" | "right") {
      for (const row of rows(snapshot, table)) {
        const key = Object.fromEntries(columns.map(c => {
          assert(Object.hasOwn(row, c), `Missing key ${table}.${c} in dump`);
          return [c, row[c]];
        }));
        const id = JSON.stringify(key);
        if (!groups.has(id)) groups.set(id, { key, left: [], right: [] });
        groups.get(id)![side].push(row);
      }
    }
    group(before, "left");
    group(after, "right");
    for (const { key, left, right } of groups.values()) {
      // A legacy binding can occur twice. Pair surviving IDs first, then
      // compare replacements in rowid order under the same logical binding.
      const remaining = new Set(right);
      const pairs: [Row | undefined, Row | undefined][] = [];
      const unmatched: Row[] = [];
      for (const row of left) {
        const match = right.length === 1 && left.length === 1 ? right[0] :
          [...remaining].find(r => Object.hasOwn(r, "id") ? r.id === row.id : isDeepStrictEqual(r, row));
        if (match) { pairs.push([row, match]); remaining.delete(match); }
        else unmatched.push(row);
      }
      const rest = [...remaining];
      for (let i = 0; i < Math.max(unmatched.length, rest.length); i++) pairs.push([unmatched[i], rest[i]]);
      compared += pairs.length;
      for (const [a, b] of pairs) {
        for (const column of [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].sort()) {
          const old = a && Object.hasOwn(a, column) ? a[column] : absent;
          const next = b && Object.hasOwn(b, column) ? b[column] : absent;
          if (!isDeepStrictEqual(old, next)) differences.push({ table, key, column, before: old, after: next });
        }
      }
    }
  }
  return { compared, differences };
}

type Section = LeadgenSectionApi & {
  answer_maps: LeadgenSectionAnswerMapApi[]; available_offers: LeadgenSectionAvailableOfferApi[];
  dyn?: unknown; display_mode?: string; continue_timing?: unknown;
};
type AnswerKeys = Record<string, { key: string; answer_type: string }[]>;

// ui-section-studio.ts collectSection runs these three save-time content rewrites.
function studioNode(original: LeadgenComponentNode): LeadgenComponentNode {
  const props = original.props;
  if (props?.helper_text !== undefined) {
    if (props.helper === undefined) props.helper = props.helper_text;
    delete props.helper_text;
  }
  if (original.type === "DisclosureLink" && props?.html !== undefined) {
    if (props.panelHtml === undefined) props.panelHtml = props.html;
    delete props.html;
  }
  const node = rewriteRetiredNodeToPrimitive(original);
  if (node.children) node.children = node.children.map(studioNode);
  return node;
}

function studioBody(section: Section, answerKeys: AnswerKeys) {
  const content = structuredClone(section.content_json ?? { components: [] }) as { components: LeadgenComponentNode[] };
  const mode = section.continue_mode === "auto_advance" && !autoAdvanceEligibility(content.components).eligible
    ? "button" : section.continue_mode;
  content.components = content.components.map(studioNode);
  // Studio repairs a stale single-key mapping when the offers panel loads
  // (ui-section-studio.ts:19477). The offers GET derives these actual answer keys.
  const maps = section.answer_maps.map(map => {
    const keys = answerKeys[map.question_id];
    const only = keys?.length === 1 ? keys[0] : undefined;
    return only && map.internal_field.trim() && map.internal_field !== only.key
      ? { ...map, internal_field: only.key, answer_type: only.answer_type } : map;
  });
  return {
    section_name: section.section_name, activity: section.activity, vertical: section.vertical,
    headline_text: section.headline_text, subheadline_text: section.subheadline_text?.trim() ? section.subheadline_text : null,
    continue_mode: mode || "button", address_validation_enabled: !!section.address_validation_enabled,
    content_json: JSON.stringify(content), answer_maps: maps,
    selected_offers: section.available_offers.filter(o => o.selected).map(o => o.offer_id),
    design_overrides: section.design_overrides_json || null,
    ...(section.dyn != null && { dyn: section.dyn }),
    ...(section.display_mode != null && { display_mode: section.display_mode }),
    ...(section.continue_timing != null && { continue_timing: section.continue_timing }),
  };
}

// quotes-tabs/funnel.ts boardDataBlob -> slotToPut. The loader orders
// candidates by allocation, or by first occurrence across cases, then default.
function slotBody(slot: BoardPageSlot) {
  const ids = slot.candidates.map(c => c.section_id);
  if (slot.kind === "ab") {
    const allocations = slot.allocations as { bp: number }[];
    assert(allocations.length === ids.length, "Incomplete A/B slot");
    return { kind: slot.kind, allocations: allocations.map((c, i) => ({ section_id: ids[i], bp: c.bp })) };
  }
  if (slot.kind === "ruled") {
    const rules = slot.rules as { cases: { conditions: unknown; section_id: number }[]; default_section_id?: number | null };
    const order = new Set(rules.cases.map(c => c.section_id));
    if (rules.default_section_id != null) order.add(rules.default_section_id);
    assert.equal(order.size, ids.length, "Incomplete ruled slot");
    const refs = new Map([...order].map((id, i) => [id, ids[i]]));
    return { kind: slot.kind, cases: rules.cases.map(c => ({ conditions: c.conditions, section_id: refs.get(c.section_id) })),
      ...(rules.default_section_id != null && { default_section_id: refs.get(rules.default_section_id) }) };
  }
  assert(slot.kind === "fixed" && ids.length === 1, "Incomplete fixed slot");
  return { kind: slot.kind, section_id: ids[0] };
}

function versionSettings(v: VariantNode) {
  return { lander_enabled: v.lander_enabled, lander_headline: v.lander_headline ?? "", lander_subheadline: v.lander_subheadline ?? "",
    lander_hero_media_url: v.lander_hero_media_url ?? "", funnel_design_id: getFunnelDesign(v.funnel_design_id).id, auction_id: v.auction_id };
}

function routingBody(rule: Row, funnels: Row[]) {
  const target = funnels.find(f => f.id === rule.target_funnel_id);
  assert(rule.target_funnel_id == null || target, "Routing target missing from funnel inventory");
  const tag = String(rule.feed_name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "").slice(0, 64).replace(/-+$/, "");
  return { rule_name: rule.rule_name, priority: rule.priority, match_mode: rule.match_mode, conditions_json: rule.conditions_json,
    target_funnel_id: target?.public_id ?? null, feed_name: tag || null, value_multiplier: rule.value_multiplier,
    redirect_pct: rule.redirect_pct, target_offer_id: rule.redirect_url ? null : rule.target_offer_id,
    redirect_url: rule.redirect_url || null, force_offer_id: rule.force_offer_id };
}

// Flow rebuilds its payload from the displayed pickers, including their order.
// Replaying the stored JSON would conceal edits caused by a stale picker.
type FlowField = RuleBuilderField & { screens?: string[]; known_on?: string[] };
function flowCondition(saved: L12ScreenCondition, field: FlowField | undefined, screen: string) {
  const { when, op } = saved;
  assert(!field?.screens || field.known_on?.includes(screen), "Choose a field for the condition on screen " + screen);
  const choices = field?.stored_choices?.length ? field.stored_choices.map(c => c.stored) : field?.choices?.map(c => c.value);
  const value = String(saved.value ?? "").trim();
  if (op === "in" || op === "not_in") {
    const list = (saved.values ?? []).map(String);
    return { when, op, values: choices?.length ? choices.filter(c => list.includes(String(c))) :
      list.join(", ").split(",").map(s => s.trim()).filter(Boolean) };
  }
  if (op === "range") return { when, op, from: saved.from ?? "", to: saved.to ?? "" };
  if (["gt", "lt", "gte", "lte"].includes(op)) return { when, op, value: !choices?.length && value ? Number(value) : "" };
  if (choices?.length) return { when, op, value: choices.find(c => String(c) === value) ?? choices[0] };
  return { when, op, value: field?.input && value ? Number(value) : value };
}

function flowBody(opened: Row) {
  const settings = opened.settings as L12Settings;
  const ids = (opened.screens as { public_id: string }[]).map(s => s.public_id);
  const fields = opened.rule_fields as FlowField[];
  const screens = ids.flatMap(section => {
    const s = settings.screens?.find(s => s.section === section);
    if (!s) return [];
    const entry = { section,
      ...(s.stay ? { stay: true } : s.back && s.back !== section && ids.includes(s.back) ? { back: s.back } : {}),
      ...(s.report_name?.trim() && { report_name: s.report_name.trim() }), ...(s.address?.trim() && { address: s.address.trim() }),
      ...(s.show_when?.conditions.length && { show_when: { match: s.show_when.match, conditions: s.show_when.conditions.map(c =>
        flowCondition(c, fields.find(f => f.internal_field === c.when), section)) } }), ...(s.quiz_end && { quiz_end: true }),
    };
    return Object.keys(entry).length > 1 ? [entry] : [];
  });
  const names = (opened.versions as { public_id: string }[]).flatMap(({ public_id: variant }) => {
    const name = settings.ab_names?.find(row => row.variant === variant)?.name.trim();
    return name ? [{ variant, name }] : [];
  });
  const extras = (settings.ads?.extra_click_ids ?? []).join(", ").split(",").map(s => s.trim()).filter(Boolean);
  return { v: 1, ...(settings.remember && { remember: { days: settings.remember.days } }),
    ...(settings.links?.length && { links: settings.links.map(({ id, section, who }) => ({ id, section: ids.includes(section) ? section : "", who })) }),
    ...(settings.ads && { ads: extras.length ? { extra_click_ids: extras } : {} }),
    ...(settings.codes && { codes: true }), ...(settings.test_all && { test_all: true }), ...(screens.length && { screens }),
    ...(names.length && { ab_names: names }),
    ...(settings.prefill?.length && { prefill: settings.prefill.map(({ param, question }) => ({ param: param.trim(), question })) }),
  };
}

function progressBody(opened: Row) {
  // No stored row opens as null: the absent default is neither style on.
  const settings = structuredClone(opened.settings ?? {}) as ProgressSettings;
  const ids = (opened.screens as { section_public_id: string }[]).map(s => s.section_public_id);
  const picked = (saved: string[]) => ids.filter(id => saved.includes(id));
  // One PUT per area. The sections editor reads its controls and filters
  // unavailable screens from the other style (progress-style.ts apply).
  if (settings.sections) {
    const s = settings.sections;
    s.segments = s.segments.map(({ label, screens, spans }) => {
      const used = Object.fromEntries([...label.matchAll(SPAN_TOKEN_RE)].flatMap(([, key]) =>
        key && spans && Object.hasOwn(spans, key) ? [[key, spans[key]!]] : []));
      return { label, screens: picked(screens), ...(Object.keys(used).length && { spans: used }) };
    });
    s.hide_on = picked(s.hide_on);
    s.count_current = s.count_current === true;
    if (settings.counter) settings.counter.hide_on = settings.counter.hide_on.filter(id => ids.includes(id));
  } else if (settings.counter) {
    settings.counter.hide_on = picked(settings.counter.hide_on);
  }
  return settings;
}

const areaEditors: Record<string, { path: (publicId: string, numericId: string) => string; body: (opened: Row) => unknown }> = {
  variables: { path: (_, id) => "/dyn/l1/variables?quote_id=" + id, body: r => r.settings },
  popups: { path: q => "/dyn/l7/settings?quote=" + q, body: r => ({ rules: r.rules }) },
  flow: { path: (_, id) => "/dyn/l12/flow?quote_id=" + id, body: flowBody },
  progress: { path: q => "/dyn/l6/progress?quote=" + q, body: progressBody },
  connectors: { path: q => "/dyn/l11/quotes/" + q + "/connectors", body: r => r },
};

async function drive(io: OpenSaveIO, snapshot: Dump, only?: Only): Promise<Route[]> {
  const routes: Route[] = [];
  async function request<T>(method: Method, path: string, id: string, body?: () => unknown) {
    const route: Route = { route: method + " " + api + path, id, status: 0 };
    routes.push(route);
    try {
      const payload = body?.();
      assert(method === "GET" || payload != null, "Editor has no save body");
      const reply = await io.admin(method, api + path, payload);
      route.status = reply.status;
      if (!ok(reply.status)) {
        route.error = JSON.stringify(reply.json);
        return;
      }
      assert(reply.json && typeof reply.json === "object", "Expected an admin JSON object");
      return reply.json as T;
    } catch (error) {
      route.error = message(error);
    }
  }
  const get = <T = Row>(path: string, id: string) => request<T>("GET", path, id);
  const save = (method: "PUT" | "PATCH", path: string, id: string, body: () => unknown) => request(method, path, id, body);

  if (!only || only === "sections") {
    for (const row of rows(snapshot, "leadgen_sections")) {
      const id = String(row.public_id), path = "/sections/" + escaped(id);
      const opened = await get<Section>(path, id);
      if (!opened) continue;
      const offers = await get<{ answer_keys: AnswerKeys }>(path + "/offers", id);
      if (offers) await save("PATCH", path, id, () => studioBody(opened, offers.answer_keys));
    }
  }
  if (only === "sections") return routes;
  const funnels = rows(snapshot, "leadgen_funnels");
  for (const quote of rows(snapshot, "leadgen_quotes")) {
    const id = String(quote.public_id), q = escaped(id), path = "/quotes/" + q;
    const owned = funnels.filter(f => f.quote_id === quote.id);
    if (!only || only === "variants") {
      const structure = await get<StructureBody>(path + "/structure", id);
      if (structure) for (const funnel of owned) {
        const board = structure.funnels.find(f => f.public_id === funnel.public_id);
        for (const row of rows(snapshot, "leadgen_funnel_variants").filter(v => v.funnel_id === funnel.id)) {
          const vid = String(row.public_id);
          await save("PUT", "/variants/" + escaped(vid), vid, () => {
            const v = board?.variants.find(v => v.public_id === vid);
            assert(board && v, "Stored version missing from quote structure");
            // Only the board's primary arm owns active_variant_pages. Never
            // submit those pages to another arm. Its settings form has its own PUT.
            if (board.active_variant_public_id !== vid) return versionSettings(v);
            assert(Array.isArray(board.active_variant_pages), "Missing board pages");
            return { pages: board.active_variant_pages.map(p => ({ name: p.name, slots: p.slots.map(slotBody) })) };
          });
        }
      }
    }
    if (only === "variants") continue;
    const shared = await get<{ shared_page: BoardPage | null }>(path + "/shared-page", id);
    if (shared && (shared.shared_page !== null || rows(snapshot, "leadgen_funnel_pages").some(p => p.quote_id === quote.id))) {
      await save("PUT", path + "/shared-page", id, () => ({ slots: shared.shared_page!.slots.map(slotBody) }));
    }
    for (const f of owned) {
      const fid = String(f.public_id), fpath = "/funnels/" + escaped(fid);
      const detail = await get(fpath, fid);
      if (detail) await save("PATCH", fpath, fid, () => ({ meta_pixel_id: detail.meta_pixel_id || null }));
      for (const [suffix, field, input] of [["/theme", "theme", "theme_json"], ["/frame", "frame_config", "frame_config_json"]] as const) {
        const opened = await get(fpath + suffix, fid);
        // No stored theme/frame means inheritance. The editor only PUTs on
        // an explicit edit. Never materialize its displayed template defaults.
        // A theme column with only the engine marker or looks holds no theme (the editor's view).
        const stored = input === "theme_json" ? editorThemeJson(f[input]) : f[input];
        if (opened && (opened[field] !== null || stored != null)) {
          await save("PUT", fpath + suffix, fid, () => {
            assert(opened[field] && typeof opened[field] === "object", "Missing stored " + field);
            return { [input]: opened[field] };
          });
        }
      }
    }
    const rules = await get<{ items: Row[] }>(path + "/routing-rules", id);
    if (rules) for (const row of rows(snapshot, "leadgen_quote_routing_rules").filter(r => r.quote_id === quote.id)) {
      const rid = String(row.public_id);
      await save("PATCH", "/routing-rules/" + escaped(rid), rid, () => {
        const rule = rules.items.find(r => r.public_id === rid);
        assert(rule, "Stored routing rule missing from editor");
        const body = routingBody(rule, owned);
        return { ...body, opened: Object.fromEntries(Object.keys(body).map(key => [key, rule[key] ?? null])) }; // contract X86
      });
    }
    const activation = await get<{ sites: Row[] }>(path + "/activation", id);
    if (activation) for (const link of rows(snapshot, "leadgen_site_quotes").filter(s => s.quote_id === quote.id)) {
      const sid = String(link.site_id);
      await save("PUT", path + "/activation/" + escaped(sid), sid, () => {
        const site = activation.sites.find(s => s.site_id === sid);
        assert(site?.activated, "Stored site link missing from activation editor");
        return { enabled: site.enabled, slug: site.slug || null };
      });
    }
    for (const row of rows(snapshot, "leadgen_dyn_quote_settings").filter(r => r.quote_id === quote.id)) {
      const area = String(row.area), editor = areaEditors[area];
      if (!Object.hasOwn(areaEditors, area)) {
        routes.push({ route: "UNVERIFIED quote area " + area, id, status: 0, error: "No editor for this stored area" });
        continue;
      }
      const areaPath = editor!.path(q, escaped(String(quote.id)));
      const opened = await get(areaPath, id);
      if (opened) await save("PUT", areaPath, id, () => editor!.body(opened));
    }
    // INT-F10: also open and save, unchanged, every area this quote has NO row for.
    // A no-op save must never create a row (a stored area turns a live funnel dynamic).
    const stored = new Set(rows(snapshot, "leadgen_dyn_quote_settings").filter(r => r.quote_id === quote.id).map(r => String(r.area)));
    for (const [area, editor] of Object.entries(areaEditors)) {
      if (stored.has(area)) continue;
      const areaPath = editor.path(q, escaped(String(quote.id)));
      const opened = await get(areaPath, id);
      if (opened) await save("PUT", areaPath, id, () => editor.body(opened));
    }
  }
  return routes;
}

type Capture = { bytes: Buffer } | { error: string };
function activatedPages(dump: Dump) {
  return rows(dump, "leadgen_site_quotes").filter(link => link.enabled === 1 || link.enabled === true).flatMap(link => {
    const domains = rows(dump, "domains").filter(d => d.site_id === link.site_id && d.status === "active").map(d => d.hostname);
    const site = rows(dump, "sites").find(s => s.id === link.site_id);
    const hosts = domains.length ? domains : [site?.domain];
    return hosts.map(host => {
      assert(typeof host === "string" && host.length, "Missing host for enabled site link " + link.site_id);
      return "https://" + host + (link.slug ? "/lg/" + escaped(String(link.slug)) : "/lg");
    });
  });
}

async function readPages(io: OpenSaveIO, urls: readonly string[]) {
  const captures = new Map<string, Capture>();
  for (const url of urls) {
    try {
      assert(io.page, "No page transport supplied");
      captures.set(url, { bytes: Buffer.from(await io.page(url)) });
    } catch (error) {
      captures.set(url, { error: message(error) });
    }
  }
  return captures;
}

async function measure(io: OpenSaveIO, opts: OpenSaveOptions,
  keepDiff?: (index: number, before: Buffer, after: Buffer) => { before: string; after: string }) {
  const before = await io.dump();
  const inventory = typeof opts.pages === "function" ? await opts.pages(before) : opts.pages;
  const urls = [...new Set(inventory ?? (io.page ? activatedPages(before) : []))];
  const first = await readPages(io, urls);
  const routes = await drive(io, before, opts.only);
  const after = await io.dump();
  const last = await readPages(io, urls);
  const { differences, compared } = compareRows(before, after, opts.primaryKeys ?? migratedKeys());
  const pages: PageResult[] = urls.map((url, i) => {
    const a = first.get(url)!, b = last.get(url)!;
    if ("error" in a || "error" in b) return { url, equal: false, error:
      ["error" in a && "Before: " + a.error, "error" in b && "After: " + b.error].filter(Boolean).join(". ") };
    const offset = byteDiff(a.bytes, b.bytes).first_diff_offset;
    if (offset === null) return { url, equal: true };
    // Half-open ranges cover every changed byte, including unequal-length tails.
    const ranges: [number, number][] = [];
    const length = Math.max(a.bytes.length, b.bytes.length);
    for (let pos = offset; pos < length;) {
      if (a.bytes[pos] === b.bytes[pos]) { pos++; continue; }
      const start = pos++;
      while (pos < length && a.bytes[pos] !== b.bytes[pos]) pos++;
      ranges.push([start, pos]);
    }
    const files = keepDiff?.(i + 1, a.bytes, b.bytes);
    return { url, equal: false, first_diff_offset: offset, byte_ranges: ranges, ...(files && { files }) };
  });
  const failures = routes.filter(r => !ok(r.status) || r.error !== undefined).length;
  const count = differences.length + failures + pages.filter(p => !p.equal).length;
  const report: Report = { routes, rows: differences, pages, equal: count === 0 };
  return { report, compared, count };
}

export async function openAndSave(io: OpenSaveIO, opts: OpenSaveOptions = {}): Promise<Report> {
  return (await measure(io, opts)).report;
}

const ident = (s: string) => '"' + s.replaceAll('"', '""') + '"';

// Wrangler serializes query results through JavaScript. Carry integers and blobs
// losslessly through that boundary, including embedded NUL and 64-bit INTEGER.
function dumpSelect(table: string, columns: string[], keys: Keys) {
  const fields = [...columns];
  if (!keys[table]?.length && table !== "sqlite_sequence") fields.push("_rowid_");
  const select = fields.map(name => {
    const c = ident(name);
    return `CASE typeof(${c}) WHEN 'integer' THEN 'i' || ${c} WHEN 'text' THEN 't' || hex(CAST(${c} AS BLOB))
      WHEN 'blob' THEN 'b' || hex(${c}) WHEN 'real' THEN 'r' || printf('%!.17g', ${c}) END AS ${c}`;
  });
  return `SELECT ${select.join(", ")} FROM ${ident(table)} ORDER BY rowid`;
}

function decodeCell(cell: unknown): unknown {
  if (cell === null) return null;
  assert(typeof cell === "string", "Missing SQLite cell encoding");
  const value = cell.slice(1);
  switch (cell[0]) {
    case "t": {
      const bytes = Buffer.from(value, "hex");
      const str = bytes.toString("utf8");
      return Buffer.from(str).equals(bytes) ? str : { text_hex: value };
    }
    case "b": return [...Buffer.from(value, "hex")];
    case "i": return Number.isSafeInteger(Number(value)) ? Number(value) : { integer: value };
    case "r": return Number.isFinite(Number(value)) && !Number.isInteger(Number(value)) ? Number(value) : { real: value };
    default: throw new Error("Unrecognized SQLite cell encoding");
  }
}

// A CLI query returns one result set per SELECT. The offline twin uses the
// identical SQL against SQLite without launching Wrangler.
export function sqliteDumps(query: (sql: string) => MaybePromise<Row[][]>) {
  const keys: Keys = Object.create(null);
  async function dump(): Promise<Dump> {
    const schema = (await query(schemaSql))[0]!;
    assert(schema.some(r => r.tbl === "leadgen_sections"), "Missing migrated leadgen database");
    Object.assign(keys, primaryKeys(schema));
    const tables = new Map<string, string[]>();
    for (const { tbl, col } of schema) {
      const table = String(tbl);
      if (!tables.has(table)) tables.set(table, []);
      tables.get(table)!.push(String(col));
    }
    const all: Dump = Object.create(null);
    const names = [...tables.keys()];
    // Amortize Wrangler startup; retain one independent result set per table.
    for (let i = 0; i < names.length; i += 8) {
      const batch = names.slice(i, i + 8);
      const results = await query(batch.map(t => dumpSelect(t, tables.get(t)!, keys)).join(";\n"));
      assert.equal(results.length, batch.length, "Incomplete D1 dump");
      batch.forEach((t, j) => {
        all[t] = results[j]!.map(row => Object.fromEntries(Object.entries(row).map(([c, v]) => [c, decodeCell(v)])));
      });
    }
    return all;
  }
  return { dump, primaryKeys: keys };
}

function localDumps(build: Build, signal: AbortSignal) {
  const execute = promisify(execFile);
  return sqliteDumps(async sql => {
    const { stdout } = await execute(build.wrangler, ["d1", "execute", dbName, "--local", "--persist-to", build.state,
      "--json", "--command", sql], { cwd: build.cwd, env: wranglerEnv, encoding: "utf8", signal, maxBuffer: 256 * 1024 * 1024 });
    const result = JSON.parse(stdout);
    assert(Array.isArray(result) && result.length, "Missing D1 query result");
    return result.map(r => {
      assert(r.success === true && Array.isArray(r.results), "Local D1 dump failed");
      return r.results as Row[];
    });
  });
}

async function localPagePlan(snapshot: string, build: Build, signal: AbortSignal) {
  const load = (path: string) => import(pathToFileURL(join(build.cwd, path)).href);
  const [resolver, analytics, allocator] = await Promise.all([
    load("src/public/leadgen/resolver.ts"), load("src/analytics/listicle-quality.ts"), load("src/public/leadgen/ab-hash.ts"),
  ]);
  const published = publishedPages(snapshot, { ...resolver, parseClientUa: analytics.parseClientUa, pickVariantByBucket: allocator.pickVariantByBucket });
  const readers = new Map<string, () => Promise<Buffer>>();
  const baseline = new Map<string, Capture>();
  type Visitor = Parameters<typeof localRequest>[2];
  async function discover() {
    for (const page of published) {
      const origin = "https://" + page.host;
      const needed = new Set(page.publicRequired);
      const cookie = "ko_sid=00000000-0000-4000-8000-000000000000";
      async function shell(visitor: Visitor, sample: string) {
        const url = origin + visitor.path + sample;
        const read = async () => {
          const reply = await localRequest(build.port, page.host, visitor, signal);
          assert.equal(reply.type, "text/html");
          return reply.bytes;
        };
        readers.set(url, read);
        try {
          const bytes = await read();
          const html = bytes.toString("utf8");
          const config = [...shellTags(html)].find(t => t.name === "script" && t.attributes.get("id") === "lg-config");
          assert(config, "Missing #lg-config");
          const { quote_id, funnel_variant_id } = JSON.parse(config.text);
          assert(quote_id === page.quote.public_id && page.variants.has(funnel_variant_id), "Unexpected public page identity");
          const refs = assetRefs(html, new URL(visitor.path, origin));
          assert(refs.some(p => p.startsWith("/lg/runtime/") && /\.m?js(?:\?|$)/.test(p)), "Missing lead-gen runtime");
          needed.delete(funnel_variant_id);
          baseline.set(url, { bytes });
          for (const ref of refs) {
            readers.set(origin + ref, async () => (await localRequest(build.port, page.host, { ...visitor, path: ref }, signal)).bytes);
          }
        } catch (e) { baseline.set(url, { error: message(e) }); }
      }
      await shell({ path: page.path, cookie }, "");
      // Replay identical UA, Host, query and session for each reachable routing
      // or A/B arm. The bytes are raw, including the assignment in the shell.
      let sample = 0;
      for (const visitor of targetedVisitors(page, needed)) await shell(visitor, "#visit-" + ++sample);
      for (const id of needed) {
        readers.set(origin + page.path + "#variant-" + id, async () => { throw new Error("No public shell witnessed for " + id); });
      }
      for (const variant of page.variants) {
        const path = "/lg/config/" + escaped(variant);
        readers.set(origin + path, async () => {
          const reply = await localRequest(build.port, page.host, { path, cookie }, signal);
          assert.equal(reply.type, "application/json");
          const config = JSON.parse(reply.bytes.toString("utf8"));
          assert(config.quote_id === page.quote.public_id && config.funnel_variant_id === variant, "Wrong version config");
          return reply.bytes;
        });
        const preview = api + "/variants/" + escaped(variant) + "/preview";
        for (const composed of [false, true]) {
          const probe = composed ? { mode: "all", site_id: page.siteId } : {};
          readers.set(origin + preview + (composed ? "#site-" + escaped(page.siteId) : "#builder"), async () => {
            const reply = await localRequest(build.port, loopback, { path: preview }, signal, probe);
            assert.equal(reply.type, "application/json");
            const { preview: doc, config } = JSON.parse(reply.bytes.toString("utf8"));
            assert(config?.funnel_variant_id === variant && typeof doc?.css === "string", "Wrong version preview");
            const pages = composed ? doc.pages : [doc.desktop, doc.mobile];
            assert(Array.isArray(pages) && (!composed || pages.length === doc.section_count) &&
              pages.every(p => typeof p === "string" && p.length), "Missing preview pages");
            return reply.bytes;
          });
        }
      }
    }
    return [...readers.keys()];
  }
  const read = async (url: string) => {
    const capture = baseline.get(url);
    if (!capture) return readers.get(url)!();
    baseline.delete(url);
    if ("error" in capture) throw new Error(capture.error);
    return capture.bytes;
  };
  return { discover, read };
}

async function main() {
  const { values } = parseArgs({ options: { snapshot: { type: "string" }, api: { type: "string" }, out: { type: "string" },
    port: { type: "string" }, only: { type: "string" } } });
  assert(values.snapshot && values.api && values.out && values.port, "Expected --snapshot DIR --api DIR --out DIR --port PORT");
  const only = values.only;
  assert(only === undefined || only === "sections" || only === "variants" || only === "quotes", "Invalid --only");
  const port = Number(values.port);
  assert(Number.isInteger(port) && port >= 1 && port <= 65535, "Invalid --port");
  const snapshot = realpathSync(values.snapshot), cwd = realpathSync(values.api), out = resolve(values.out);
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const reportPath = join(out, "report.json");
  writeFileSync(reportPath, JSON.stringify({ equal: false, error: "Run in progress" }), { flag: "wx", mode: 0o600 });
  const build: Build = { side: "new", port, cwd, state: join(out, "local-state"), wrangler: join(cwd, "node_modules/.bin/wrangler"),
    log: join(out, "wrangler.log") };
  const abort = new AbortController();
  const interrupt = () => abort.abort(new Error("Open-and-save interrupted"));
  const signals = ["SIGTERM", "SIGINT", "SIGHUP"] as const;
  for (const s of signals) process.on(s, interrupt);
  let temp: string | undefined, server: ReturnType<typeof start> | undefined;
  let report: Report & { errors?: string[] } = { equal: false, routes: [], rows: [], pages: [] };
  let compared = 0, differences = 0;
  function failed(error: unknown) {
    (report.errors ??= []).push(message(error));
    report.equal = false;
    differences++;
  }
  try {
    temp = mkdtempSync(join(tmpdir(), "open-and-save-"));
    const files = writeSnapshotSeedFiles(temp, snapshot);
    mkdirSync(build.state, { mode: 0o700 });
    seed(build, files, kvPutCommands(snapshot));
    await requireFreePort(port);
    abort.signal.throwIfAborted();
    server = start(build);
    await health(server, abort.signal);
    const d1 = localDumps(build, abort.signal);
    const pages = await localPagePlan(snapshot, build, abort.signal);
    // These optional request headers come from the editor's GET of the same area.
    const revisions = new Map<string, Headers>();
    const result = await measure({
      dump: d1.dump,
      page: pages.read,
      async admin(method, path, body) {
        assert(path.startsWith(api + "/"), "Expected a local admin route");
        const headers = new Headers(method === "PUT" ? revisions.get(path) : undefined);
        headers.set("Accept", "application/json");
        if (body !== undefined) headers.set("Content-Type", "application/json");
        const response = await fetch("http://" + loopback + ":" + port + path,
          { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual", signal: abort.signal });
        if (method === "GET" && response.ok) {
          const values = new Headers();
          const etag = response.headers.get("etag"), revision = response.headers.get(VARIABLES_REVISION_HEADER);
          if (etag && path.startsWith(api + "/dyn/l6/progress?")) values.set("If-Match", etag);
          if (revision) values.set(VARIABLES_REVISION_HEADER, revision);
          revisions.set(path, values);
        }
        const raw = await response.text();
        let json: unknown;
        try { json = JSON.parse(raw); } catch { json = raw; }
        return { status: response.status, json };
      },
    }, { only, primaryKeys: d1.primaryKeys, pages: pages.discover }, (index, a, b) => {
      // Index is 1-based in report.pages. Keep every differing byte for inspection.
      const files = { before: "page-" + index + "-before.bin", after: "page-" + index + "-after.bin" };
      writeFileSync(join(out, files.before), a, { mode: 0o600 });
      writeFileSync(join(out, files.after), b, { mode: 0o600 });
      return files;
    });
    report = result.report;
    compared = result.compared;
    differences = result.count;
  } catch (error) {
    failed(error);
  } finally {
    abort.abort();
    try { if (server) await stop(server); } catch (error) { failed(error); }
    if (temp) rmSync(temp, { recursive: true, force: true });
    for (const s of signals) process.off(s, interrupt);
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  }
  console.log(`${compared} rows compared, ${differences} differences; ${report.pages.filter(p => p.equal).length} pages equal of ${report.pages.length}`);
  if (!report.equal) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(e => { console.error(message(e)); process.exitCode = 1; });
}
