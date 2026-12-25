import { sha256Hex } from "../../leadgen/meta-hash";
import { embedFn } from "./embed-fn";
import type { AdminContext } from "./offers-handlers";

const header = "X-Look-Version";
export const LOOK_VERSION = { [header]: "1" } as const;

export function wantsLookVersion(c: AdminContext): boolean {
  return c.req.header(header) === LOOK_VERSION[header];
}

const undoHeader = "X-Look-Undo";
export const lookUndo = async (read: object) => ({ [undoHeader]: await snapshotVersion(read) });

/** Is this write a batch taking its own save back, and is `result` what the batch read before it? */
export async function undoesTo(c: AdminContext, result: object): Promise<boolean> {
  const mark = c.req.header(undoHeader);
  return mark !== undefined && mark === await snapshotVersion(result);
}

export function snapshotJson(body: object): string {
  return JSON.stringify(body, (_, v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v);
}

/** The revision of a record as it was read, whatever the order of its keys. */
export async function snapshotVersion(body: object): Promise<string> {
  return `"look-${await sha256Hex(snapshotJson(body))}"`;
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

/** A rule's setting as the server stores it: a text trimmed, an empty one as nothing, "all" (stored as nothing) by its word. */
export function ruleValue(key: string, value: unknown): unknown {
  if (typeof value === "string") value = value.trim();
  if (value === undefined || value === "") value = null;
  return key === "match_mode" && value === null ? "all" : value;
}

// Contract X86: a rule save names in `opened` what its page had read for each setting it sends. A save without it (a tab opened
// before that) is refused; one whose setting is another by now is refused too, unless both want the same.
export function ruleSaveRefused(c: AdminContext, body: Record<string, unknown>, stored: Record<string, unknown>): Response | null {
  const { opened, ...sent } = body;
  const read = opened !== null && typeof opened === "object" ? opened as Record<string, unknown> : {};
  if (Object.keys(sent).some(key => read[key] === undefined)) return c.json({ error: "Reload this page, then save again." }, 428);
  const same = (key: string, other: unknown) => snapshotJson({ v: ruleValue(key, stored[key]) }) === snapshotJson({ v: ruleValue(key, other) });
  return Object.keys(sent).every(key => same(key, read[key]) || same(key, sent[key])) ? null : staleRecord(c);
}

/** The settings of `row` a save writes, as a condition of the write itself: another save in between leaves it without effect. */
export function rowAsRead(row: object, written: readonly string[]): { sql: string; values: (string | number | null)[] } {
  const stored = row as Record<string, string | number | null>, keys = written.filter(key => key in stored);
  return { sql: keys.map(key => ` AND ${key} IS ?`).join(""), values: keys.map(key => stored[key]!) };
}

// The pages' half: the settings a save sends, each with what the page had read.
export const RULE_OPENED = `function lgWithOpened(body, rule) {
    var opened = {}, key;
    for (key in body) { opened[key] = rule[key] == null ? null : rule[key]; }
    body.opened = opened;
    return body;
  }`;

// The page's list of rules after a write: the answer goes into it at once, so Edit never shows the rule as it was before.
// Drawn again, a row that reads the same stays the same element: a press on it is not lost.
export const RULE_LIST = `function lgRuleStored(list, item) {
    var known = false;
    if (!item || !item.public_id) { return list; }
    list = list.map(function (one) { if (one.public_id !== item.public_id) { return one; } known = true; return item; });
    return known ? list : list.concat([item]);
  }
  function lgRuleGone(list, pub) { return list.filter(function (one) { return one.public_id !== pub; }); }
  function lgRuleRedraw(box, made) {
    var at = {}, i;
    made.forEach(function (row) { at[row.getAttribute('data-rule-public-id')] = row; });
    Array.prototype.slice.call(box.childNodes).forEach(function (old) {
      var pub = old.getAttribute && old.getAttribute('data-rule-public-id'), row = at[pub];
      if (!row) { box.removeChild(old); }
      else if (old.className === row.className && old.innerHTML === row.innerHTML) { made[made.indexOf(row)] = old; }
      else { box.replaceChild(row, old); }
    });
    for (i = 0; i < made.length && box.childNodes[i] === made[i]; i++) { /* already in its place */ }
    for (; i < made.length; i++) { box.appendChild(made[i]); }
  }`;

export const CHANGED_ONLY = `function lgChangedOnly(now, opened) {
    var out = {};
    Object.keys(now).forEach(function (key) {
      if (!opened || JSON.stringify(now[key]) !== JSON.stringify(opened[key])) { out[key] = now[key]; }
    });
    return out;
  }`;

// The later of two windows is told each setting the other one changed, by its name in the form. The new value stands beside it
// when it is short and plain (a switch, a choice, a number, a short text), never an address, conditions or a longer text.
// `find` gives the setting's list of choices, or null.
export const RULE_TOLD = `var lgRuleValue = ${embedFn(ruleValue)};
  function lgRuleSame(key, a, b) { return JSON.stringify(lgRuleValue(key, a)) === JSON.stringify(lgRuleValue(key, b)); }
  var LG_RULE_NAMES = { rule_name: 'Rule name', rule_type: 'Rule type', priority: 'Priority', status: 'Status', match_mode: 'Match', conditions_json: 'Conditions',
    target_funnel_id: 'Target funnel', feed_name: 'Traffic tag', value_multiplier: 'FB multiplier', redirect_pct: 'Redirect %', target_offer_id: 'Redirect to offer',
    redirect_url: 'Redirect URL', redirect_url_allowlisted: 'Redirect URL is on the approved list', redirect_show_seconds: 'Show the offer for (seconds)',
    redirect_display: 'What the visitor sees', force_offer_id: 'Present only this offer' };
  function lgRuleTold(keys, now, find) {
    var said = keys.map(function (key) {
      var value = lgRuleValue(key, now[key]), list = find(key), i;
      if (key === 'match_mode') { value = String(value).toUpperCase(); }
      else if (key === 'redirect_display' && value) { value = value === 'animation' ? 'Only the animation' : 'The redirect banner'; }
      else if (typeof value === 'boolean') { value = value ? 'on' : 'off'; }
      if (list && list.options) { for (i = 0; i < list.options.length; i++) { if (value !== null && list.options[i].value === String(value)) { value = list.options[i].textContent; break; } } }
      var plain = key !== 'conditions_json' && key !== 'redirect_url' && String(value).length <= 40;
      return '\u201c' + (LG_RULE_NAMES[key] || key) + '\u201d' + (value === null ? ' to empty' : plain ? ' to \u201c' + value + '\u201d' : '');
    });
    var last = said.pop();
    return 'Someone else changed ' + (said.length ? said.join(', ') + ' and ' : '') + last + '.';
  }`;

// A window whose list already carries every stored field (rules). Before the save it reads the list again: a setting changed
// here that is another now than this person last saw is said once, by its name and new value, and the next Save counts. What the person touched
// (lgRuleTouched) is sent whatever its value, also put back to its opening one; only a setting that was said counts as seen anew. What is typed while the save runs stays open, unsaved. After a lost answer the next Save first looks
// whether the rule was stored, so a new rule is never made twice.
// `d` is the dialog: list and one(id) are its addresses, read() its fields, view(item) a stored rule in the words of read(),
// together(body, all) adds the settings that only make sense as a group, open() the opening still on the screen or null.
export const RULE_SAVE = `${RULE_LIST}
  function lgRuleOpened(rule, body) {
    return { rule: rule ? JSON.parse(JSON.stringify(rule)) : null, body: body, touched: {}, saving: false, lost: null, known: null };
  }
  function lgRuleTouched(mine, keys) { if (mine) { keys.forEach(function (key) { mine.touched[key] = true; }); } }
  ${RULE_OPENED}
  ${RULE_TOLD}
  function lgRuleItems(url) {
    return fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (r) {
      if (!r.ok) { throw new Error('list'); }
      return r.json();
    }).then(function (list) { return (list && list.items) || []; });
  }
  function lgSame(a, b) { return JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b); }
  function lgRuleSave(mine, d, again) {
    if (mine.saving && !again) { return; }
    mine.saving = true;
    // Asked again after its dialog was closed: the fields on the screen are another rule's by now, so it keeps what it sent.
    var sent = again && d.open() !== mine ? again : d.read(), told = {}, body = {}, touched = Object.keys(mine.touched);
    mine.touched = {}; // from here on: what is touched while the save runs
    function unsaved() { lgRuleTouched(mine, touched.concat(Object.keys(body))); }
    function here() { return d.open() === mine; }
    function say(text) { if (here()) { d.say(text); } else { d.outside(text); } }
    // The first answer was lost: is the new rule there after all?
    var ready = mine.lost && !mine.rule ? lgRuleItems(d.list).then(function (items) {
      var made = items.filter(function (item) {
        var stored = d.view(item);
        return mine.known.indexOf(item.public_id) < 0 && Object.keys(mine.lost).every(function (key) { return lgRuleSame(key, stored[key], mine.lost[key]); });
      })[0];
      if (made) { mine.rule = made; mine.body = mine.lost; if (here()) { d.editing(made.public_id); } }
    }) : Promise.resolve();
    return ready.then(function () {
      body = lgChangedOnly(sent, mine.body);
      touched.forEach(function (key) { if (key in sent) { body[key] = sent[key]; } });
      body = d.together(body, sent);
      if (!mine.rule) { mine.known = mine.known || d.known(); return []; }
      return lgRuleItems(d.list).then(function (items) {
        var item = items.filter(function (one) { return one.public_id === mine.rule.public_id; })[0];
        if (!item) { return []; } // deleted since: the save itself says so
        var now = d.view(item), seen = d.view(mine.rule);
        return Object.keys(body).filter(function (key) {
          if (lgRuleSame(key, now[key], seen[key])) { return false; }
          mine.rule[key] = item[key]; // said below, or our own: only these count as seen from now on
          if (lgRuleSame(key, now[key], body[key]) || (mine.lost && lgRuleSame(key, now[key], mine.lost[key]))) { return false; }
          told[key] = now[key];
          return true;
        });
      });
    }).then(function (clash) {
      if (clash.length) {
        unsaved();
        var text = lgRuleTold(clash, told, d.select);
        say(here() ? text + ' Save again to use yours.' : 'The rule was not saved. ' + text);
        return;
      }
      var pub = mine.rule && mine.rule.public_id;
      mine.lost = sent;
      return fetch(pub ? d.one(pub) : d.list, { method: pub ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pub ? lgWithOpened(body, mine.rule) : body) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); })
        .then(function (res) {
          if (res.status < 500) { mine.lost = null; } else { d.stored(null); } // a 500 can come after the rule was stored: like a lost answer
          if (!res.ok) { unsaved(); }
          if (res.status === 412 && !again) { return lgRuleSave(mine, d, sent); } // changed since the list was read: read again, then say it
          if (!res.ok) { say(d.reason(res, !!pub)); return; }
          if (here()) {
            if (lgSame(d.read(), sent)) { d.close(); }
            else {
              if (mine.rule) { Object.keys(body).forEach(function (key) { mine.rule[key] = res.body[key]; }); } else { mine.rule = res.body; }
              mine.body = sent;
              d.editing(res.body.public_id);
              d.say('Rule saved. What you typed since then is not saved yet.');
            }
          }
          d.stored(res.body);
        });
    }).then(null, function () { unsaved(); d.stored(null); say('The server did not answer. Reload to see what is stored.'); }).then(function () { mine.saving = false; });
  }`;
