// The look sheet's two extension points (draw-api v1 §10, slice 3.9a): CR-S9-2 registerLookSheetExtra — the reserved
// `custom_styling` key's own check and CSS — and CR-S9-8 registerLookRoleExtra — CSS written right after one role's
// rules. Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language": an
// extra adds to the design language the theme (or the funnel, or a part) stores; it never decides the page engine.
// lookCss (css.ts) calls them; validateLook here is the look module's value check (look/index.ts exports it) that the
// theme PATCH and the funnel theme PUT already run (themes-handlers mergeLooks), so both saves refuse an extra's issues.
// Nothing registered → validateLook answers as shape.ts does and lookCss writes the same bytes as before.
// Choices the interface leaves open: `key` is the reserved key itself (v1 has one: "custom_styling"); `validate` and
// `css` get its text only after the shape's own check passed (a string, at most 20000 characters, no "<", "@import" or
// backslash), and never at part scope (refused on node.look); an extra's issue path is the key, or "<key>.<its path>";
// `register…` returns the function that removes the extra again. The registry lives on globalThis: the Worker loads one
// copy of this module, and a second copy in the same JavaScript realm (the bundled renderers of today's code that the
// LOOKS rule tests draw with, test/helpers/dyn-look-base.ts) must see the same extras.
import type { DynIssue } from "../dynamic/registry";
import { CUSTOM_STYLING, validateLook as validateShape, type LookScope, type LookValues, type RoleId } from "./shape";

export interface LookSheetExtra {
  /** The reserved non-role key of a theme's or a funnel's looks this extra reads (v1: "custom_styling"). */
  key: typeof CUSTOM_STYLING;
  /** Its own check of the stored text, run by validateLook (theme and funnel saves); [] = accepted. */
  validate(v: string): DynIssue[];
  /** Its CSS, written right after lookCss's own rules (theme scope, newer engine only); `scope` = the scope root lookCss
   *  was given — LOOK_SCOPE `:is(#lg-funnel-root,.lg-preview)` in all four places (CR-S9-10(2)). */
  css(v: string, scope: string): string;
}

export interface LookRoleExtra {
  role: RoleId;
  /** CSS written right after `role`'s rules at one level (theme sheet or one part): `values` = the role's valid stored
   *  values at that level, as stored (@desktop twins included); `selectors` = the selectors of the role's base rule. */
  css(values: LookValues, selectors: string[]): string;
}

type Registry = { sheet: Set<LookSheetExtra>; role: Set<LookRoleExtra> };
const registry: Registry = (globalThis as typeof globalThis & { __lgLookExtras?: Registry }).__lgLookExtras ??=
  { sheet: new Set(), role: new Set() };

/** CR-S9-2: adds a sheet extra; returns the function that removes it. */
export function registerLookSheetExtra(extra: LookSheetExtra): () => void {
  registry.sheet.add(extra);
  return () => { registry.sheet.delete(extra); };
}

/** CR-S9-8: adds a role extra; returns the function that removes it. */
export function registerLookRoleExtra(extra: LookRoleExtra): () => void {
  registry.role.add(extra);
  return () => { registry.role.delete(extra); };
}

/** The registered sheet extras, in registration order. */
export const lookSheetExtras = (): readonly LookSheetExtra[] => [...registry.sheet];
/** The registered role extras of `role`, in registration order. */
export const lookRoleExtras = (role: RoleId): readonly LookRoleExtra[] => [...registry.role].filter(extra => extra.role === role);

/** validateLook (draw-api v1 §4): shape.ts's check, then each sheet extra's own check of its key's text when the shape
 *  accepted that text at a theme or a funnel. Nothing registered → exactly shape.ts's answer. */
export function validateLook(v: unknown, where: LookScope): DynIssue[] {
  const issues = validateShape(v, where);
  if (where === "part" || registry.sheet.size === 0 || v === null || typeof v !== "object" || Array.isArray(v)) return issues;
  const refused = new Set(issues.map(issue => issue.path));
  for (const extra of registry.sheet) {
    const text = Object.hasOwn(v, extra.key) ? (v as Record<string, unknown>)[extra.key] : undefined;
    if (typeof text !== "string" || refused.has(extra.key)) continue;
    for (const issue of extra.validate(text)) {
      issues.push({ ...issue, path: issue.path ? `${extra.key}.${issue.path}` : extra.key });
    }
  }
  return issues;
}

/** Tests only (CR-S9-17): takes every registered extra out and returns the function that puts them back, so a test
 *  about lookCss with nothing registered does not see the extras real lanes register. */
export function __parkLookExtrasForTests(): () => void {
  const sheet = [...registry.sheet], role = [...registry.role];
  registry.sheet.clear(); registry.role.clear();
  return () => { for (const e of sheet) registry.sheet.add(e); for (const e of role) registry.role.add(e); };
}
