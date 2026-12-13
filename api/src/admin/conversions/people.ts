// Conversions "People" (FIXES-NEEDED #14): the accountable owner (or, when
// CONVERSIONS_PEOPLE_MANAGERS is set, the listed owner/administrators) adds, lists
// and disables Conversions team members. This replaces the hand-run
// scripts/db/conversions-enroll-principal.sql and keeps every rule it carries:
//   - a new principal's access_subject is the 'deployment-held:<principal_id>'
//     placeholder. resolvePermanentConversionsActor swaps in the real verified
//     Access subject on the first visit; a hand-written subject would lock the
//     person out for good.
//   - capabilities_json / account_scope_json are byte-exact canonical JSON (the
//     resolver compares against JSON.stringify of its own parse) and are checked
//     with the same parsers before anything is written.
//   - administrator never holds ownership.manage; reporter holds only the
//     read/report set the parser allows for that role.
//   - one workspace per person: a principal with a membership anywhere else is
//     refused, never given a second membership.
//   - every change and its conversion_people_change_log row commit in ONE D1
//     batch. The statements are chained (each later statement requires the row
//     the earlier one wrote), so either all of them apply or none do.
import { Hono } from "hono";
import type { Context } from "hono";
import type { AccessAuthVariables } from "../../auth/access-auth";
import { isConversionsUiEnabled, type Env } from "../../env";
import { createUuidV7, isUuidV7 } from "./actor-envelope";
import {
  CMS_CONVERSIONS_CAPABILITIES,
  PermanentAuthorityError,
  parseCanonicalAccountScope,
  parseCanonicalMembershipCapabilities,
  resolvePermanentConversionsActor,
  type CmsConversionsCapability,
  type PermanentConversionsAuthority,
} from "./permanent-authority";

type PeopleEnv = { Bindings: Env; Variables: AccessAuthVariables };
type PeopleContext = Context<PeopleEnv>;

export type PeopleRole = "administrator" | "reporter";

const REPORTER_SET = new Set<CmsConversionsCapability>([
  "conversions.view",
  "reporting.view",
  "conversions.dashboard.revenue.read",
]);

/** Canonical capability JSON per offered role, in CMS_CONVERSIONS_CAPABILITIES order. */
export const ROLE_CAPABILITIES_JSON: Readonly<Record<PeopleRole, string>> = Object.freeze({
  administrator: JSON.stringify(CMS_CONVERSIONS_CAPABILITIES.filter((c) => c !== "ownership.manage")),
  reporter: JSON.stringify(CMS_CONVERSIONS_CAPABILITIES.filter((c) => REPORTER_SET.has(c))),
});

// Local part: letters/digits separated by single . _ + or -; domain exactly kodigital.io.
const KODIGITAL_EMAIL = /^[a-z0-9]+(?:[._+-][a-z0-9]+)*@kodigital\.io$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
const MAX_BODY_BYTES = 4_096;
const MAX_LISTED = 500;

const MESSAGES = {
  forbidden: "You don't have permission to add or remove people.",
  unavailable: "The service is unavailable. Try again.",
  invalid_request: "Some values are missing or not valid.",
  email_not_allowed: "Only @kodigital.io email addresses can be added.",
  invalid_display_name: "Enter a name between 1 and 128 characters.",
  invalid_role: "Choose Administrator or Reporter.",
  already_active: "This person already has access.",
  is_owner: "This person is the owner and already has full access.",
  other_workspace: "This person belongs to a different workspace and cannot be added here.",
  cannot_disable_self: "You cannot remove your own access.",
  cannot_disable_owner: "The owner's access cannot be removed.",
  already_disabled: "This person's access is already turned off.",
  not_found: "This person was not found.",
  changed: "Something changed while saving. Refresh the list and try again.",
} as const;

type ErrorCode = keyof typeof MESSAGES;

class PeopleError extends Error {
  constructor(readonly status: 400 | 403 | 404 | 409 | 415 | 503, readonly code: ErrorCode) {
    super(code);
    this.name = "PeopleError";
  }
}

/** Lower-case + trim, then require a strict @kodigital.io address. */
export function normalizeKodigitalEmail(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const email = value.trim().toLowerCase();
  const local = email.split("@")[0] ?? "";
  return local.length <= 64 && email.length <= 254 && KODIGITAL_EMAIL.test(email) ? email : undefined;
}

function normalizeDisplayName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.trim();
  const bytes = new TextEncoder().encode(name).byteLength;
  return bytes >= 1 && bytes <= 128 && !CONTROL_CHARACTERS.test(name) ? name : undefined;
}

function parseRole(value: unknown): PeopleRole | undefined {
  return value === "administrator" || value === "reporter" ? value : undefined;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function fail(c: PeopleContext, error: PeopleError): Response {
  return c.json({ error: { code: error.code, message: MESSAGES[error.code] } }, error.status);
}

// Writes need a JSON body (cross-site forms cannot send one without a
// preflight) and, when the browser says where the request came from, the same
// origin. Access still authenticates every request before this runs.
function requireSameOriginJson(c: PeopleContext): void {
  const origin = c.req.header("origin");
  if (origin !== undefined && origin !== new URL(c.req.url).origin) throw new PeopleError(403, "forbidden");
  const site = c.req.header("sec-fetch-site");
  if (site !== undefined && site !== "same-origin") throw new PeopleError(403, "forbidden");
  const type = c.req.header("content-type") ?? "";
  if (!/^application\/json(?:;\s*charset=utf-8)?$/iu.test(type)) throw new PeopleError(415, "invalid_request");
}

async function readJsonObject(c: PeopleContext): Promise<Record<string, unknown>> {
  requireSameOriginJson(c);
  let parsed: unknown;
  try {
    const bytes = new Uint8Array(await c.req.raw.arrayBuffer());
    if (bytes.byteLength < 2 || bytes.byteLength > MAX_BODY_BYTES) throw new Error("size");
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)) as unknown;
  } catch {
    throw new PeopleError(400, "invalid_request");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new PeopleError(400, "invalid_request");
  return parsed as Record<string, unknown>;
}

/**
 * Who may manage people. Unset: only the accountable owner (the original rule).
 * Set (production: "guy@kodigital.io,user@kodigital.io", the project owner's decision of 2026-12-13): exactly
 * the listed people, and only while each is the accountable owner or an active administrator of the workspace.
 */
export function peopleManagers(raw: string | undefined): Set<string> | null {
  const list = (raw ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.length ? new Set(list) : null;
}

export function canManagePeople(authority: Pick<PermanentConversionsAuthority, "role" | "canonicalEmail">, managers: Set<string> | null): boolean {
  if (!managers) return authority.role === "accountable_owner";
  return (authority.role === "accountable_owner" || authority.role === "administrator") && managers.has(authority.canonicalEmail.toLowerCase());
}

async function requirePeopleManager(c: PeopleContext): Promise<PermanentConversionsAuthority> {
  let authority: PermanentConversionsAuthority;
  try {
    authority = await resolvePermanentConversionsActor(c.env, c.get("access"));
  } catch (error) {
    if (error instanceof PermanentAuthorityError && error.kind === "forbidden") throw new PeopleError(403, "forbidden");
    throw new PeopleError(503, "unavailable");
  }
  // validateAuthorityRow only yields accountable_owner when the principal is
  // is_accountable_owner=1 AND the workspace's accountable owner.
  if (!canManagePeople(authority, peopleManagers(c.env.CONVERSIONS_PEOPLE_MANAGERS))) throw new PeopleError(403, "forbidden");
  return authority;
}

/** The new person's account scope: the acting manager's own canonical scope, re-checked.
 * ponytail: a manager can never grant more than they hold; all memberships share one scope today. */
function ownerScopeJson(authority: PermanentConversionsAuthority): string {
  const json = JSON.stringify(authority.accountScope.map((item) => ({ account_id: item.account_id, currency: item.currency })));
  if (parseCanonicalAccountScope(json, authority.reportingCurrency) === undefined) throw new PeopleError(503, "unavailable");
  return json;
}

function capabilitiesJson(role: PeopleRole): string {
  const json = ROLE_CAPABILITIES_JSON[role];
  if (parseCanonicalMembershipCapabilities(json, role) === undefined) throw new PeopleError(503, "unavailable");
  return json;
}

// The actor still holds, at commit time, the role that let them manage people
// (?ws = workspace, ?actor = principal): the active accountable owner, or, for a
// listed manager, an active administrator of the same active workspace.
function ownerGuard(ws: string, actor: string, role: PermanentConversionsAuthority["role"] = "accountable_owner"): string {
  if (role === "administrator") {
    return `EXISTS (
    SELECT 1 FROM conversion_workspaces w
    JOIN conversion_admin_principals ap ON ap.principal_id=${actor}
    JOIN conversion_workspace_memberships am ON am.principal_id=ap.principal_id AND am.workspace_id=w.workspace_id
    WHERE w.workspace_id=${ws} AND w.status='active'
      AND ap.status='active' AND am.status='active' AND am.role='administrator'
  )`;
  }
  return `EXISTS (
    SELECT 1 FROM conversion_workspaces w
    JOIN conversion_admin_principals op ON op.principal_id=w.accountable_owner_principal_id
    JOIN conversion_workspace_memberships om ON om.principal_id=op.principal_id AND om.workspace_id=w.workspace_id
    WHERE w.workspace_id=${ws} AND w.status='active' AND op.principal_id=${actor}
      AND op.status='active' AND op.is_accountable_owner=1
      AND om.status='active' AND om.role='accountable_owner'
  )`;
}

interface PersonRow {
  principal_id: string;
  canonical_email: string;
  display_name: string;
  principal_status: string;
  is_accountable_owner: number;
  subject_bound: number;
  role: string;
  membership_status: string;
  added_at: number;
}

export interface PersonView {
  principal_id: string;
  email: string;
  display_name: string;
  role: string;
  status: "active" | "disabled";
  is_accountable_owner: boolean;
  subject_bound: boolean;
  is_you: boolean;
  added_at: number;
}

const PEOPLE_SELECT = `SELECT p.principal_id,p.canonical_email,p.display_name,p.status AS principal_status,
  p.is_accountable_owner,
  CASE WHEN p.access_subject=('deployment-held:' || p.principal_id) THEN 0 ELSE 1 END AS subject_bound,
  m.role,m.status AS membership_status,m.created_at AS added_at
FROM conversion_workspace_memberships m
JOIN conversion_admin_principals p ON p.principal_id=m.principal_id`;

function view(row: PersonRow, actorId: string): PersonView {
  return {
    principal_id: row.principal_id,
    email: row.canonical_email,
    display_name: row.display_name,
    role: row.role,
    status: row.principal_status === "active" && row.membership_status === "active" ? "active" : "disabled",
    is_accountable_owner: row.is_accountable_owner === 1,
    subject_bound: row.subject_bound === 1,
    is_you: row.principal_id === actorId,
    added_at: row.added_at,
  };
}

async function listPeople(env: Env, authority: PermanentConversionsAuthority): Promise<PersonView[]> {
  const result = await env.DB.prepare(`${PEOPLE_SELECT}
WHERE m.workspace_id=?1
ORDER BY p.canonical_email
LIMIT ${MAX_LISTED}`).bind(authority.workspaceId).all<PersonRow>();
  if (!result.success || !Array.isArray(result.results)) throw new Error("people query failed");
  return result.results.map((row) => view(row, authority.principalId));
}

async function readPerson(env: Env, authority: PermanentConversionsAuthority, principalId: string): Promise<PersonView> {
  const row = await env.DB.prepare(`${PEOPLE_SELECT}
WHERE m.workspace_id=?1 AND m.principal_id=?2`).bind(authority.workspaceId, principalId).first<PersonRow>();
  if (row === null) throw new Error("person missing after change");
  return view(row, authority.principalId);
}

function changesOf(results: ReadonlyArray<D1Result>): number[] {
  return results.map((result) => (result.success === true ? Number(result.meta?.changes ?? -1) : -1));
}

async function addPerson(env: Env, authority: PermanentConversionsAuthority, body: Record<string, unknown>) {
  const email = normalizeKodigitalEmail(body.email);
  if (email === undefined) throw new PeopleError(400, "email_not_allowed");
  const displayName = normalizeDisplayName(body.display_name);
  if (displayName === undefined) throw new PeopleError(400, "invalid_display_name");
  const role = parseRole(body.role);
  if (role === undefined) throw new PeopleError(400, "invalid_role");
  const capabilities = capabilitiesJson(role);
  const scope = ownerScopeJson(authority);
  const ws = authority.workspaceId;
  const now = nowSeconds();
  const changeId = createUuidV7();

  const existing = await env.DB.prepare(`SELECT principal_id,status,is_accountable_owner
FROM conversion_admin_principals WHERE canonical_email=?1`).bind(email)
    .first<{ principal_id: string; status: string; is_accountable_owner: number }>();

  if (existing === null) {
    const principalId = createUuidV7();
    const results = await env.DB.batch([
      env.DB.prepare(`INSERT INTO conversion_admin_principals(
  principal_id,canonical_email,access_subject,display_name,status,is_accountable_owner,created_at,updated_at)
SELECT ?1,?2,('deployment-held:' || ?1),?3,'active',0,?4,?4
WHERE ${ownerGuard("?5", "?6", authority.role)}
  AND NOT EXISTS (SELECT 1 FROM conversion_admin_principals WHERE canonical_email=?2)`)
        .bind(principalId, email, displayName, now, ws, authority.principalId),
      env.DB.prepare(`INSERT INTO conversion_people_change_log(
  change_id,workspace_id,actor_principal_id,actor_email,target_principal_id,target_email,action,role,capabilities_json,created_at)
SELECT ?1,?2,?3,?4,?5,?6,'add',?7,?8,?9
WHERE EXISTS (SELECT 1 FROM conversion_admin_principals
  WHERE principal_id=?5 AND canonical_email=?6 AND access_subject=('deployment-held:' || ?5) AND status='active')
  AND NOT EXISTS (SELECT 1 FROM conversion_workspace_memberships WHERE principal_id=?5)`)
        .bind(changeId, ws, authority.principalId, authority.canonicalEmail, principalId, email, role, capabilities, now),
      env.DB.prepare(`INSERT INTO conversion_workspace_memberships(
  principal_id,workspace_id,role,status,capabilities_json,account_scope_json,created_at,updated_at)
SELECT ?1,?2,?3,'active',?4,?5,?6,?6
WHERE EXISTS (SELECT 1 FROM conversion_people_change_log WHERE change_id=?7 AND target_principal_id=?1)`)
        .bind(principalId, ws, role, capabilities, scope, now, changeId),
    ]);
    const changes = changesOf(results);
    if (changes[0] === 0 && changes[1] === 0 && changes[2] === 0) throw new PeopleError(409, "changed");
    if (changes.some((count) => count !== 1)) throw new Error("add did not commit exactly once");
    return { status: 201 as const, result: "added" as const, person: await readPerson(env, authority, principalId) };
  }

  if (existing.is_accountable_owner === 1 || existing.principal_id === authority.principalId) {
    throw new PeopleError(409, "is_owner");
  }
  const memberships = await env.DB.prepare(`SELECT workspace_id,status FROM conversion_workspace_memberships
WHERE principal_id=?1`).bind(existing.principal_id).all<{ workspace_id: string; status: string }>();
  if (!memberships.success || !Array.isArray(memberships.results)) throw new Error("membership query failed");
  const rows = memberships.results;
  if (rows.some((row) => row.workspace_id !== ws)) throw new PeopleError(409, "other_workspace");
  const here = rows.find((row) => row.workspace_id === ws);
  if (here?.status === "active") {
    throw new PeopleError(409, existing.status === "active" ? "already_active" : "changed");
  }

  // Reactivate: the same principal (and its already bound sign-in, if any)
  // gets its one membership back with the role chosen now.
  const target = existing.principal_id;
  const membershipState = here === undefined
    ? "NOT EXISTS (SELECT 1 FROM conversion_workspace_memberships WHERE principal_id=?5)"
    : `EXISTS (SELECT 1 FROM conversion_workspace_memberships WHERE principal_id=?5 AND workspace_id=?2 AND status!='active')
  AND NOT EXISTS (SELECT 1 FROM conversion_workspace_memberships WHERE principal_id=?5 AND (status='active' OR workspace_id!=?2))`;
  const results = await env.DB.batch([
    env.DB.prepare(`INSERT INTO conversion_people_change_log(
  change_id,workspace_id,actor_principal_id,actor_email,target_principal_id,target_email,action,role,capabilities_json,created_at)
SELECT ?1,?2,?3,?4,?5,?6,'reactivate',?7,?8,?9
WHERE ${ownerGuard("?2", "?3", authority.role)}
  AND EXISTS (SELECT 1 FROM conversion_admin_principals WHERE principal_id=?5 AND canonical_email=?6 AND is_accountable_owner=0)
  AND ${membershipState}`)
      .bind(changeId, ws, authority.principalId, authority.canonicalEmail, target, email, role, capabilities, now),
    env.DB.prepare(`UPDATE conversion_admin_principals
SET status='active',display_name=?2,updated_at=MAX(created_at,?3)
WHERE principal_id=?1 AND EXISTS (SELECT 1 FROM conversion_people_change_log WHERE change_id=?4 AND target_principal_id=?1)`)
      .bind(target, displayName, now, changeId),
    here === undefined
      ? env.DB.prepare(`INSERT INTO conversion_workspace_memberships(
  principal_id,workspace_id,role,status,capabilities_json,account_scope_json,created_at,updated_at)
SELECT ?1,?2,?3,'active',?4,?5,?6,?6
WHERE EXISTS (SELECT 1 FROM conversion_people_change_log WHERE change_id=?7 AND target_principal_id=?1)`)
        .bind(target, ws, role, capabilities, scope, now, changeId)
      : env.DB.prepare(`UPDATE conversion_workspace_memberships
SET role=?3,status='active',capabilities_json=?4,account_scope_json=?5,updated_at=MAX(created_at,?6)
WHERE principal_id=?1 AND workspace_id=?2 AND status!='active'
  AND EXISTS (SELECT 1 FROM conversion_people_change_log WHERE change_id=?7 AND target_principal_id=?1)`)
        .bind(target, ws, role, capabilities, scope, now, changeId),
  ]);
  const changes = changesOf(results);
  if (changes[0] === 0 && changes[1] === 0 && changes[2] === 0) throw new PeopleError(409, "changed");
  if (changes.some((count) => count !== 1)) throw new Error("reactivate did not commit exactly once");
  return { status: 200 as const, result: "reactivated" as const, person: await readPerson(env, authority, target) };
}

async function disablePerson(env: Env, authority: PermanentConversionsAuthority, principalId: string) {
  if (!isUuidV7(principalId)) throw new PeopleError(404, "not_found");
  if (principalId === authority.principalId) throw new PeopleError(409, "cannot_disable_self");
  const ws = authority.workspaceId;
  const current = await env.DB.prepare(`SELECT p.status AS principal_status,p.is_accountable_owner,m.role,m.status AS membership_status
FROM conversion_workspace_memberships m
JOIN conversion_admin_principals p ON p.principal_id=m.principal_id
WHERE m.workspace_id=?1 AND m.principal_id=?2`).bind(ws, principalId)
    .first<{ principal_status: string; is_accountable_owner: number; role: string; membership_status: string }>();
  if (current === null) throw new PeopleError(404, "not_found");
  if (current.is_accountable_owner === 1 || current.role === "accountable_owner") {
    throw new PeopleError(409, "cannot_disable_owner");
  }
  if (current.principal_status !== "active" || current.membership_status !== "active") {
    throw new PeopleError(409, "already_disabled");
  }
  const now = nowSeconds();
  const changeId = createUuidV7();
  // Membership first: trg_conversion_principal_active_membership_protect
  // refuses to disable a principal that still has an active membership.
  const results = await env.DB.batch([
    env.DB.prepare(`INSERT INTO conversion_people_change_log(
  change_id,workspace_id,actor_principal_id,actor_email,target_principal_id,target_email,action,role,capabilities_json,created_at)
SELECT ?1,?2,?3,?4,p.principal_id,p.canonical_email,'disable',m.role,m.capabilities_json,?6
FROM conversion_admin_principals p
JOIN conversion_workspace_memberships m ON m.principal_id=p.principal_id AND m.workspace_id=?2
WHERE p.principal_id=?5 AND p.principal_id!=?3 AND p.status='active' AND p.is_accountable_owner=0
  AND m.status='active' AND m.role IN ('administrator','reporter')
  AND ${ownerGuard("?2", "?3", authority.role)}`)
      .bind(changeId, ws, authority.principalId, authority.canonicalEmail, principalId, now),
    env.DB.prepare(`UPDATE conversion_workspace_memberships
SET status='suspended',updated_at=MAX(created_at,?3)
WHERE principal_id=?1 AND workspace_id=?2 AND status='active'
  AND EXISTS (SELECT 1 FROM conversion_people_change_log WHERE change_id=?4 AND target_principal_id=?1)`)
      .bind(principalId, ws, now, changeId),
    env.DB.prepare(`UPDATE conversion_admin_principals
SET status='disabled',updated_at=MAX(created_at,?2)
WHERE principal_id=?1 AND status='active'
  AND EXISTS (SELECT 1 FROM conversion_people_change_log WHERE change_id=?3 AND target_principal_id=?1)`)
      .bind(principalId, now, changeId),
  ]);
  const changes = changesOf(results);
  if (changes[0] === 0 && changes[1] === 0 && changes[2] === 0) throw new PeopleError(409, "changed");
  if (changes.some((count) => count !== 1)) throw new Error("disable did not commit exactly once");
  return { result: "disabled" as const, person: await readPerson(env, authority, principalId) };
}

export const conversionPeople = new Hono<PeopleEnv>();

conversionPeople.use("/api/admin/conversions/people", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  await next();
});
conversionPeople.use("/api/admin/conversions/people/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  await next();
});

async function handle(c: PeopleContext, work: () => Promise<Response>): Promise<Response> {
  if (!isConversionsUiEnabled(c.env.CONVERSIONS_UI_ENABLED)) return c.json({ error: "Not Found" }, 404);
  try {
    return await work();
  } catch (error) {
    if (error instanceof PeopleError) return fail(c, error);
    return fail(c, new PeopleError(503, "unavailable"));
  }
}

conversionPeople.get("/api/admin/conversions/people", (c) => handle(c, async () => {
  const authority = await requirePeopleManager(c);
  return c.json({
    schema_version: "cms_conversion_people.v1",
    workspace_id: authority.workspaceId,
    can_manage: true,
    roles: ["administrator", "reporter"],
    people: await listPeople(c.env, authority),
  });
}));

conversionPeople.post("/api/admin/conversions/people", (c) => handle(c, async () => {
  requireSameOriginJson(c);
  const authority = await requirePeopleManager(c);
  const outcome = await addPerson(c.env, authority, await readJsonObject(c));
  return c.json({ result: outcome.result, person: outcome.person }, outcome.status);
}));

conversionPeople.post("/api/admin/conversions/people/:principal_id/disable", (c) => handle(c, async () => {
  requireSameOriginJson(c);
  const authority = await requirePeopleManager(c);
  await readJsonObject(c);
  return c.json(await disablePerson(c.env, authority, c.req.param("principal_id")));
}));
