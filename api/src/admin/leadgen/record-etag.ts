import { sha256Hex } from "../../leadgen/meta-hash";
import type { AdminContext } from "./offers-handlers";

const header = "X-Look-Version";
export const LOOK_VERSION = { [header]: "1" } as const;

export function wantsLookVersion(c: AdminContext): boolean {
  return c.req.header(header) === LOOK_VERSION[header];
}

type StoredRecord = string | null | object;

// Like a section revision, a frame revision covers both columns its PUT can change.
export async function recordTag(stored: StoredRecord, theme?: string | null): Promise<string> {
  const json = typeof stored === "string" ? stored : JSON.stringify(stored ?? null);
  if (theme === undefined) return `"r-${await sha256Hex(json)}"`;
  const hashes = await Promise.all([sha256Hex(json), sha256Hex(theme ?? "null")]);
  return `"f-${hashes.join(".")}"`;
}

const frameParts = /^(?:W\/)?("f-[a-f0-9]{64}\.)([a-f0-9]{64})"$/;

export function frameThemeTag(frame: string): string | undefined {
  const parts = frameParts.exec(frame);
  return parts ? `"r-${parts[2]}"` : undefined;
}

// Advance only the theme component we just saved. Never replace a stale frame revision.
export function advanceFrameTag(frame: string, previous: string, saved: string): string {
  if (frameThemeTag(frame) !== previous.replace(/^W\//, "")) return frame;
  const hash = /^(?:W\/)?"r-([a-f0-9]{64})"$/.exec(saved);
  return hash ? frame.replace(frameParts, (_, prefix) => prefix + hash[1] + '"') : frame;
}

// Ordinary Studio requests must neither hash a record nor wait on an extra promise.
export function recordJson(c: AdminContext, stored: StoredRecord, payload: Record<string, unknown>, theme?: string | null): Response | Promise<Response> {
  if (!wantsLookVersion(c)) return c.json(payload);
  return recordTag(stored, theme).then(tag => {
    c.header("ETag", tag);
    return c.json(payload);
  });
}

export function staleRecord(c: AdminContext): Response {
  return c.json({ error: "Someone else made changes, so nothing was saved. Reload and retry." }, 412);
}

// As for sections, only a specific matching revision needs an in-write guard.
export async function guardRecord(c: AdminContext, stored: StoredRecord, theme?: string | null): Promise<boolean | Response> {
  const match = c.req.header("If-Match")?.trim();
  if (match === undefined || match === "*") return false;
  const current = await recordTag(stored, theme);
  if (!match.split(",").some(tag => tag.trim().replace(/^W\//, "") === current)) return staleRecord(c);
  return true;
}

// SAVE-ROUTES-24: a save from an older window never puts back what someone else changed since. Three small tools:
// - a list saved whole: its reads and saves answer tagStored, the page sends that tag back, guardRecord refuses;
// - a form without such a read: the page sends what it opened with, staleOpened refuses when the record is another now;
// - a form of single settings: the page sends only the settings changed here (CHANGED_ONLY).
// A caller that sends neither works as before.
export async function tagStored(c: AdminContext, stored: StoredRecord): Promise<void> {
  c.header("ETag", await recordTag(stored));
}

export function staleOpened(c: AdminContext, opened: unknown, now: unknown): Response | null {
  return opened === undefined || JSON.stringify(opened) === JSON.stringify(now ?? null) ? null : staleRecord(c);
}

// The page's list of rules after a write. The answer goes into it at once: until the list was read again, Edit showed the rule
// as it was before, and choosing that old value once more was "no change" and never sent (CHANGED_ONLY).
// While a save's answer is out or lost, nobody knows what is stored: a dialog opened then sends those settings in any case,
// and the check before the save says when something else is stored.
export const RULE_STORED = `var lgRuleUnsure = {};
  function lgRuleAsked(pub, body) { return (lgRuleUnsure[pub] = { keys: Object.keys(body), lost: false }); }
  function lgRuleAnswered(pub, asked) { if (lgRuleUnsure[pub] === asked) { delete lgRuleUnsure[pub]; } }
  function lgRuleRead() { Object.keys(lgRuleUnsure).forEach(function (pub) { if (lgRuleUnsure[pub].lost) { delete lgRuleUnsure[pub]; } }); }
  function lgRuleShown(pub, body) {
    if (body && lgRuleUnsure[pub]) { lgRuleUnsure[pub].keys.forEach(function (key) { delete body[key]; }); }
    return body;
  }
  function lgRuleStored(list, item) {
    var known = false;
    if (!item || !item.public_id) { return list; }
    list = list.map(function (one) { if (one.public_id !== item.public_id) { return one; } known = true; return item; });
    return known ? list : list.concat([item]);
  }
  function lgRuleGone(list, pub) { return list.filter(function (one) { return one.public_id !== pub; }); }`;

export const CHANGED_ONLY = `function lgChangedOnly(now, opened) {
    var out = {};
    Object.keys(now).forEach(function (key) {
      if (!opened || JSON.stringify(now[key]) !== JSON.stringify(opened[key])) { out[key] = now[key]; }
    });
    return out;
  }`;

// A window whose list already carries every stored field (rules): before the save it reads the list again. A setting
// changed here that is another now than when the window opened is said once; the next Save counts.
export const RULE_CLASH = `function lgRuleClash(listUrl, opened, body) {
    return fetch(listUrl, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (r) {
      if (!r.ok) { throw new Error('list'); }
      return r.json();
    }).then(function (list) {
      var now = ((list && list.items) || []).filter(function (item) { return item.public_id === opened.public_id; })[0];
      if (!now) { return false; } // deleted since: the save itself says so
      var clash = Object.keys(body).some(function (key) {
        var stored = JSON.stringify(now[key]);
        return stored !== JSON.stringify(opened[key]) && stored !== JSON.stringify(body[key]);
      });
      Object.keys(now).forEach(function (key) { opened[key] = now[key]; });
      return clash;
    });
  }`;
