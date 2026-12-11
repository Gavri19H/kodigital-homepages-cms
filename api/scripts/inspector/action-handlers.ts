// FULL-FH: the inspector action handlers that the editor scripts register, read from the source.
//
// An action binding (types.ts ActionBinding) draws its catalogue buttons with data-insp-action="<id>" and the hover
// title "Not available yet" (render.ts); the engine's action(name, handler) removes that title and runs the handler on
// a click (engine.ts action / the click dispatcher). A button whose id no script registers keeps the title and does
// nothing. This module lists every registration site `<x>.action(<name>, <handler>)` / `action(<name>, <handler>)` in
// src/**/*.ts and resolves <name> to its action id:
//   - a string literal ('id' / "id"),
//   - a constant this module resolves from the real exporting module (RESOLVED below).
// A registration it cannot resolve is returned in `unresolved` (callers fail on it), so a new constant never hides
// a missing handler.
// Used by test/full-fh-action-handlers.test.ts and B/R6/full-editor-plan/coverage.mts.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
// The inspector modules sit on an import cycle; enter it through binder + engine (as engine users do).
import "../../src/admin/leadgen/inspector/binder";
import "../../src/admin/leadgen/inspector/engine";
import { NUDGE_ACTION, REMOVE_FROM_ROW_ACTION, SIDE_BY_SIDE_ACTION } from "../../src/admin/leadgen/inspector/spec/std/M03";
import { EXISTING_SAVE_ACTION } from "../../src/admin/leadgen/inspector/spec/screens-engine";
import { P17_ACTIONS } from "../../src/admin/leadgen/inspector/widgets/r6/p17-ids";
import { ACCOUNT_MESSAGES_OWNER } from "../../src/admin/leadgen/inspector/widgets/checkout-ids";
import { POPUP_RULE_OWNER } from "../../src/admin/leadgen/inspector/widgets/r6/p09-ids";
import { PAYWALL_OWNER } from "../../src/admin/leadgen/inspector/widgets/r6/p13";
import { SCREEN_HOST_OWNER } from "../../src/admin/leadgen/inspector/screen-host";
import { P14_ES5_SOURCE_FILES } from "./build-p14-es5";

/** `<file relative to src>|<argument text>` → action id, for registrations whose name is a constant. */
const RESOLVED: Readonly<Record<string, string>> = {
  "admin/leadgen/inspector/widgets/r6/m03.ts|ACTION": SIDE_BY_SIDE_ACTION,
  "admin/leadgen/inspector/widgets/r6/m03.ts|REMOVE": REMOVE_FROM_ROW_ACTION,
  "admin/leadgen/inspector/widgets/r6/m03.ts|NUDGE": NUDGE_ACTION,
  "admin/leadgen/inspector/engine.ts|'${EXISTING_SAVE_ACTION}'": EXISTING_SAVE_ACTION,
  ...Object.fromEntries(Object.entries(P17_ACTIONS).map(([key, id]) => [`admin/leadgen/inspector/widgets/r6/p17.ts|A.${key}`, id])),
};

export interface HandlerSite { file: string; line: number; arg: string; id?: string }

// A generated copy of scanned TypeScript (string-escaped JS inside a .ts file) is skipped: its sources are scanned
// themselves. The skip holds only while every listed source file exists (statSync throws otherwise).
const GENERATED_COPIES: Readonly<Record<string, readonly string[]>> = {
  "src/admin/leadgen/inspector/widgets/r6/p14-es5.generated.ts": P14_ES5_SOURCE_FILES,
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    const copy = Object.keys(GENERATED_COPIES).find(key => path.endsWith("/" + key));
    if (copy) {
      const apiRoot = path.slice(0, path.length - copy.length);
      for (const source of GENERATED_COPIES[copy]!) if (!statSync(join(apiRoot, source)).isFile()) throw new Error("missing source " + source);
      return [];
    }
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) && name !== "catalogue.generated.ts" ? [path] : [];
  });
}

// A member call `<x>.action(<name>, ...)` anywhere (window.__LG_INSPECTOR__ / inspector / api), plus the engine's own
// bare `action(<name>, ...)` (its client script defines the registry). Other files' bare `action(parent, label, fn)`
// calls are local button helpers, and a one-argument call never registers anything.
const MEMBER_CALL = /[\w$\])]\.action\(\s*([^,()]+?)\s*,/g;
const BARE_CALL = /(?:^|[^\w$.])action\(\s*([^,()]+?)\s*,/g;
const ENGINE = "admin/leadgen/inspector/engine.ts";
const LITERAL = /^(['"])([^'"$`]+)\1$/;

export function actionHandlerSites(apiRoot: string): { sites: HandlerSite[]; ids: Set<string>; unresolved: HandlerSite[] } {
  const src = join(apiRoot, "src");
  const sites: HandlerSite[] = [];
  for (const path of sourceFiles(src)) {
    const file = relative(src, path);
    const text = readFileSync(path, "utf8");
    const calls = [...text.matchAll(MEMBER_CALL), ...(file === ENGINE ? text.matchAll(BARE_CALL) : [])];
    for (const match of calls) {
      if (/function\s+$/.test(text.slice(Math.max(0, match.index! - 12), match.index! + 1))) continue; // a definition
      const arg = match[1]!.trim();
      const literal = arg.match(LITERAL);
      const id = literal ? literal[2] : RESOLVED[`${file}|${arg}`];
      sites.push({ file, line: text.slice(0, match.index!).split("\n").length, arg, ...(id !== undefined && { id }) });
    }
  }
  return {
    sites,
    ids: new Set(sites.flatMap(site => (site.id === undefined ? [] : [site.id]))),
    unresolved: sites.filter(site => site.id === undefined),
  };
}

/** The action ids a drawn control dispatches, read from its real rendered row html (every data-insp-action). */
export function drawnActionIds(rowHtml: string): string[] {
  return Array.from(rowHtml.matchAll(/data-insp-action="([^"]*)"/g), match => match[1]!
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
}

// An action binding on an input (select / toggle / text) is never dispatched by the engine (it dispatches button
// clicks only); a page script listens to the input instead. Today's only form: screens-theme.ts
// `changed(<tab prefix> + '<control suffix>', page, fn)` (a change listener on that control's input).
const INPUT_LISTENER = /\bchanged\(\s*[\w$]+\s*\+\s*'([^']+)'\s*,/g;

/** Control-id suffixes ("/<suffix>") whose input a page script listens to. */
export function inputListenerSuffixes(apiRoot: string): Set<string> {
  const out = new Set<string>();
  for (const path of sourceFiles(join(apiRoot, "src"))) {
    for (const match of readFileSync(path, "utf8").matchAll(INPUT_LISTENER)) out.add(match[1]!);
  }
  return out;
}

/** Whether an action-bound control does something: every id its drawn buttons dispatch is registered, or (an input
 *  control, no buttons) its action id is registered or a page script listens to its input. */
export function actionControlHandled(controlId: string, binding: { action: string }, drawnIds: readonly string[],
  handlerIds: ReadonlySet<string>, listenerSuffixes: ReadonlySet<string>): boolean {
  if (drawnIds.length) return drawnIds.every(id => handlerIds.has(id));
  if (handlerIds.has(binding.action)) return true;
  for (const suffix of listenerSuffixes) if (controlId.endsWith("/" + suffix)) return true;
  return false;
}

// Record owners (types.ts Owner) some editor script provides a record for: `<x>.records(<owner>, provider)` or a
// script-local `records(<owner>, provider)`, plus the two local helpers that wrap it — studio-records.ts
// `register('<owner>', def)` and r6-p15/board-ab-editor.ts `recordProvider('<owner>', ...)`. A constant owner is
// resolved from its exporting module (OWNER_RESOLVED); one that does not resolve is returned in `unresolved`.
// A control whose owner no script provides shows "Not available on this page." on every page (engine.ts showField).
// "part" is the selected part itself (always provided where a part is selected).
const OWNER_RESOLVED: Readonly<Record<string, string>> = {
  "admin/leadgen/inspector/widgets/checkout.ts|${jsonForScriptTag(ACCOUNT_MESSAGES_OWNER)}": ACCOUNT_MESSAGES_OWNER,
  "admin/leadgen/inspector/widgets/r6/p13.ts|${JSON.stringify(PAYWALL_OWNER)}": PAYWALL_OWNER,
  "admin/leadgen/inspector/widgets/r6/p09.ts|P09.owner": POPUP_RULE_OWNER,
  // The populate pattern stops at the interpolation's closing brace.
  "admin/leadgen/inspector/screen-host.ts|'${SCREEN_HOST_OWNER": SCREEN_HOST_OWNER,
};
const OWNER_SITES: readonly [RegExp, (file: string) => boolean][] = [
  // Editor scripts only (admin/leadgen, public/leadgen/dynamic); the argument may hold a ${...(CONST)} interpolation.
  [/(?:^|[^\w$])records\(\s*([^,\n)][^,\n]*?)\s*,/g,
    file => file !== ENGINE && (file.startsWith("admin/leadgen/") || file.startsWith("public/leadgen/dynamic/"))],
  // FULL-FJ (C-22): the offer screens' own record providers (p17.ts register(owner, def) -> records(owner, provider)).
  [/\bregister\(\s*([^,]+?)\s*,/g, file => file === "admin/leadgen/inspector/studio-records.ts" || file === "admin/leadgen/inspector/widgets/r6/p17.ts"],
  // FULL-FN (C-27): a screen host populates its screens with its own record ({ owner: "screen" }, screen-host.ts;
  // quote-offer-screens.ts on the quote editor), which provides that owner on the host's page.
  [/\bpopulate\([^\n]*?\{\s*owner:\s*([^,}\n]+?)\s*[,}]/g,
    file => file === "admin/leadgen/inspector/screen-host.ts" || file === "admin/leadgen/inspector/quote-offer-screens.ts"],
  [/\brecordProvider\(\s*([^,]+?)\s*,/g, file => file === "public/leadgen/dynamic/r6-p15/board-ab-editor.ts"],
];

export function providedRecordOwners(apiRoot: string): { owners: Set<string>; unresolved: HandlerSite[] } {
  const src = join(apiRoot, "src");
  const owners = new Set<string>(["part"]);
  const unresolved: HandlerSite[] = [];
  for (const path of sourceFiles(src)) {
    const file = relative(src, path);
    const text = readFileSync(path, "utf8");
    for (const [re, applies] of OWNER_SITES) {
      if (!applies(file)) continue;
      for (const match of text.matchAll(re)) {
        if (/function\s+$/.test(text.slice(Math.max(0, match.index! - 12), match.index! + 1))) continue; // a definition
        const arg = match[1]!.trim();
        const literal = arg.match(LITERAL);
        const owner = literal ? literal[2] : OWNER_RESOLVED[`${file}|${arg}`];
        if (owner !== undefined) owners.add(owner);
        // studio-records.ts register(owner, provider) and its own records(owner, ...) pass a variable through.
        // A TypeScript signature (`records(owner: string, ...)`) declares, never registers.
        else if (!(arg === "owner" || arg === "name" || /^\w+\s*:/.test(arg))) unresolved.push({ file, line: text.slice(0, match.index!).split("\n").length, arg });
      }
    }
  }
  return { owners, unresolved };
}

/** The record owner a binding reads (engine.ts recordOwner): readonly without a path follows the page's primary owner
 *  (undefined here), swap is the part, scalar / widget / readonly-with-path default to the part. */
export function bindingOwner(binding: { kind: string; owner?: string; path?: string }): string | undefined {
  if (binding.kind === "swap") return "part";
  if (binding.kind === "readonly" && !binding.path) return binding.owner;
  if (binding.kind === "scalar" || binding.kind === "widget" || binding.kind === "readonly") return binding.owner ?? "part";
  return undefined;
}
