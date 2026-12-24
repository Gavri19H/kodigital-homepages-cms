// The actions of the funnel admin, read from the code: every place where a page of the admin sends a change (a request that is
// not a GET), and every button whose words promise one. dyn-look-flow-list.test.ts holds this list against the action table.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export const ADMIN = join(import.meta.dirname, "../../src/admin/leadgen");
const WORDS = /\b(Save|Delete|Archive|Start|Stop|Publish|Undo|Restore|Put back|Reactivate|Deactivate|whole funnel)\b/;

export function sources(dir = ADMIN): { file: string; text: string }[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter(f => f.endsWith(".ts") && !/generated/.test(f)).sort()
    .map(f => ({ file: relative(dir, join(dir, f)), text: readFileSync(join(dir, f), "utf8") }));
}

/** The first argument from `at`, read to its closing comma or bracket. */
function argument(text: string, at: number): string {
  let depth = 0, quote = "";
  for (let i = at; i < text.length && i < at + 600; i++) {
    const c = text[i]!;
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
    if (c === "'" || c === '"' || c === "`") quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { if (depth-- === 0) return text.slice(at, i); }
    else if (c === "," && depth === 0) return text.slice(at, i);
  }
  return text.slice(at, at + 80);
}
/** An address expression as a pattern: its written pieces, with ":" for each value put in between. */
function address(expression: string): string {
  const pieces = expression.match(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[^'"`]+/g) ?? [];
  const out = pieces.map(p => /^['"`]/.test(p) ? p.slice(1, -1).replace(/\$\{[^}]*\}/g, ":")
    : p.replace(/\s+/g, "").replace(/encodeURIComponent\([^)]*\)+/g, "V").replace(/[\w.$]+(\([^)]*\))?/g, m => /API|BASE/i.test(m) ? "" : ":").replace(/[^:/?=&]/g, "")).join("");
  return out.replace("/api/admin/leadgen", "").replace(/:+/g, ":") || ":";
}

export interface Site { key: string; at: string }
/** Every place that sends a change: "file METHOD address". */
export function requests(all = sources()): Site[] {
  const out: Site[] = [];
  for (const { file, text } of all) {
    const line = (i: number) => `${file}:${text.slice(0, i).split("\n").length}`;
    const add = (method: string, where: string, i: number) => out.push({ key: `${file} ${method} ${address(where)}`, at: line(i) });
    for (const m of text.matchAll(/\bmethod: ?\\?['"](POST|PUT|PATCH|DELETE)\\?['"]/g)) {
      const before = text.slice(Math.max(0, m.index - 500), m.index);
      // A route of the server or a setting of a connection has a method too; those are no request of a page.
      if (/\blane: ?["'][\w-]+["'],\s*$|\bweb: ?\{[^}]*$/.test(before)) continue;
      const calls = [...before.matchAll(/\b(fetch|fetchJson|\w*[rR]equest|libraryCall)\(/g)], last = calls.at(-1);
      add(m[1]!, last ? argument(before, last.index! + last[0].length) : "", m.index);
    }
    for (const m of text.matchAll(/\b(req|request|write|call|send)\(\\?['"](POST|PUT|PATCH|DELETE)\\?['"](, *)?/g)) {
      add(m[2]!, m[3] ? argument(text, m.index + m[0].length) : "", m.index);
    }
    for (const m of text.matchAll(/\bputJson\(/g)) if (!/function $/.test(text.slice(0, m.index))) add("PUT", argument(text, m.index + 8), m.index);
  }
  return out;
}
/** Every button whose words promise an action: "file «words»". */
export function buttons(all = sources()): Site[] {
  const out: Site[] = [];
  for (const { file, text } of all) {
    const add = (words: string, i: number) => {
      const clean = words.replace(/&#8230;|\\u2026|…/g, "").replace(/\$\{[^}]*\}/g, "").replace(/&#?\w+;/g, " ").replace(/\s+/g, " ").trim();
      if (clean.length < 60 && WORDS.test(clean)) out.push({ key: `${file} «${clean}»`, at: `${file}:${text.slice(0, i).split("\n").length}` });
    };
    for (const m of text.matchAll(/<button\b(?:[^>`]|`[^`]*`)*>((?:\$\{[^}]*\}|[^<`]){1,90})/g)) add(m[1]!, m.index);
    for (const m of text.matchAll(/\b(?:addItem|button|btn|item)\((?:"[\w-]+", )?(['"])((?:\\.|(?!\1).){3,60})\1/g)) add(m[2]!, m.index);
    for (const m of text.matchAll(/(\w+)\.textContent = (['"])((?:\\.|(?!\2).){3,60})\2/g)) if (/btn|button|save|undo|^el$|label|b$/i.test(m[1]!)) add(m[3]!, m.index);
    for (const m of text.matchAll(/"(Use for whole funnel)"|'(Use for whole funnel)'/g)) add(m[1] ?? m[2]!, m.index);
  }
  return out;
}
/** key → how often it stands in the code, and where. */
export function counted(sites: Site[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { key, at } of sites) out.set(key, [...out.get(key) ?? [], at]);
  return out;
}
