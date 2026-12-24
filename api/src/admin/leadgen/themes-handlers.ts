// LeadGen v3.1 §10 — Themes manager ADMIN CRUD (list/get/create/update — no
// delete this phase, not in the contract) over the KV `lg-funnel-themes`
// store. The store's I/O primitives (read/write/get/exists) moved to the
// PUBLIC theme-store.ts (fix round, §12 parity: the live serve.ts path — a
// public module — needed the SAME reads without a public→admin import edge).
// This file re-exports them so existing importers (router.ts, frame-
// handlers.ts, quotes-handlers.ts, sections-handlers.ts) keep one obvious
// place to look for "the themes admin surface," and owns everything that IS
// admin-specific: request-body validation, id minting, the Hono routes.
//
// Conventions mirror the rest of this admin surface (offers/sections/frame-
// handlers): success → `{ item }` / `{ items }`; failure → `{ error,
// fields? }` 4xx. Themes have no §3.6 `problems[]` requirement of their own
// (§10 defines no such gate), so plain field errors are the right shape here.

import { readJsonBody, type AdminContext } from "./offers-handlers";
import { guardRecord, recordJson, staleRecord, wantsLookVersion } from "./record-etag";
import {
  THEME_BUTTON_LAYOUTS,
  THEME_BUTTON_SELECTED_STYLES,
  THEME_BUTTON_STYLES,
  THEME_DISPLAY_SIZE_SCALES,
  THEME_RECORD_BUTTON_SIZES,
  THEME_RECORD_CORNERS,
  THEME_RECORD_EXTRA_ROLE_KEYS,
  THEME_RECORD_FIELD_HEIGHTS,
  THEME_RECORD_FONT_NAMES,
  THEME_RECORD_ROLE_KEYS,
  isThemeRecordFontName,
  readRecordHeadlineType,
  validateThemeControlsExtras,
  validateThemeTypographyExtras,
  type ThemeDisplaySizeScale,
  type ThemeRecord,
  type ThemeRecordButtonStyle,
  type ThemeRecordExtraRoleKey,
  type ThemeRecordExtraRoles,
  type ThemeRecordRoleKey,
  validateRecordButtonDefaults,
  validateRecordCardDefaults,
  validateRecordScales,
  type ThemeCardDefaults,
  type ThemeRecordScales,
  type ThemeRecordButtonDefaults,
} from "../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../public/leadgen/designs/theme-dyn";
import { validateLook, type Looks } from "../../public/leadgen/look";
import { affectedFunnels, engineSwitchRefusal, funnelEngines, funnelsDrawingLooks } from "../../public/leadgen/look/engine-guard";
import { same, themeLooksThrough, themeReadBack } from "../../public/leadgen/look/write-through";
import {
  LEADGEN_THEMES_KV_KEY,
  getThemeRecord,
  readThemeRecords,
  themeRecordExists,
  writeThemeRecords,
} from "../../public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import { dynThemeGroups } from "../../public/leadgen/dynamic/registry";
import { leadgenPublicChange } from "../../edge/leadgen-change";
import { cacheExecutionCtx } from "../../public/html-pipeline";
import { evictVariantPublishKv } from "../../public/leadgen/invalidate";
import { bumpActiveVariantContentVersionsOnly } from "./quotes-handlers";
import type { Env } from "../../env";

export { LEADGEN_THEMES_KV_KEY, getThemeRecord, readThemeRecords, themeRecordExists };

const THEME_NAME_MAX = 80;
const THEME_ID_PREFIX = "thm_";

type FieldErrors = Record<string, string>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

// ---------------------------------------------------------------------------
// P8-6 Q9 — OPERATOR WORDS FOR THIS VALIDATOR'S MESSAGES (owner M5: "the rules
// you build are using jargon, have no actions").
//
// Every message below used to name the STORAGE PATH and dump the STORED tokens
// ("typography.headline_font must be one of: ...", "controls.corners must be
// one of: sharp, rounded, pill"). The error KEYS are unchanged — the Themes
// manager maps them back to fields — only the human sentence changed.
//
// The words are NOT invented: each one is the label the operator actually
// reads on the Themes manager screen (ui-theme-manager.ts ROLE_META /
// EXTRA_ROLE_META / FIELD_HEIGHT_OPTS / BUTTON_SIZE_OPTS / CORNERS_OPTS /
// DISPLAY_SIZE_OPTS / BUTTON_FILL_OPTS / BUTTON_LAYOUT_OPTS /
// BUTTON_SELECTED_OPTS and the pane eyebrows "Colors", "Typography",
// "Buttons & inputs", "Button style"). They are duplicated here rather than
// imported for the SAME reason theme.ts keeps its own local label tables: this
// module is the admin CRUD boundary and must not take a UI-module import edge.
// The Record<...> types below lockstep the keys with theme.ts, so a new role
// or a new field fails the compile here instead of shipping a raw one.
//
// Two vocabularies are DELIBERATELY left as their stored values, because the
// stored value IS the word the operator reads on screen:
//   • THEME_RECORD_FONT_NAMES — "Newsreader", "Inter", "Playfair Display":
//     real family names, and the Typography font selects show exactly these.
//     Verified against theme.ts THEME_RECORD_FONT_NAMES. The fix here was the
//     SENTENCE around them, not the names.
//   • THEME_RECORD_FIELD_HEIGHTS / THEME_RECORD_CORNERS — small/medium/large
//     and sharp/rounded/pill differ from the on-screen segments by
//     capitalisation only, so they are title-cased, not renamed.
// ---------------------------------------------------------------------------
const ROLE_WORDS: Readonly<Record<ThemeRecordRoleKey, string>> = {
  brand_primary: "Brand primary",
  accent: "Accent",
  page_bg: "Page background",
  card: "Card",
  text: "Text",
  success: "Success",
  // No row of its own in the Colors pane; "Error" is the name every other
  // surface uses for this role (theme.ts FUNNEL_TOKEN_ROLE_LABELS.error).
  error: "Error",
};
const EXTRA_ROLE_WORDS: Readonly<Record<ThemeRecordExtraRoleKey, string>> = {
  brand_secondary: "Brand secondary",
  surface_wash: "Soft fill",
  border: "Border",
  text_muted: "Muted text",
  button_primary_bg: "Button",
  button_primary_text: "Button text",
  button_secondary_bg: "Secondary button",
};
const DISPLAY_SIZE_WORDS: Readonly<Record<string, string>> = {
  m: "Base",
  l: "Large",
  xl: "X-Large",
  xxl: "XX-Large",
};
const FIELD_HEIGHT_WORDS: Readonly<Record<string, string>> = {
  small: "Small",
  medium: "Medium",
  large: "Large",
};
const BUTTON_SIZE_WORDS: Readonly<Record<string, string>> = { s: "S", m: "M", l: "L" };
const CORNERS_WORDS: Readonly<Record<string, string>> = {
  sharp: "Sharp",
  rounded: "Rounded",
  pill: "Pill",
};
const BUTTON_FILL_WORDS: Readonly<Record<string, string>> = {
  fill: "Solid",
  outline: "Outline",
  soft: "Soft",
};
const BUTTON_LAYOUT_WORDS: Readonly<Record<string, string>> = {
  grid: "Grid",
  list: "List",
  card: "Card",
};
const BUTTON_SELECTED_WORDS: Readonly<Record<string, string>> = { wash: "Wash", mark: "Mark" };

/** A funnel's own theme values in the editor's words, each with its value: "Accent (#c2410c)", "Corners (Sharp)". */
export function ownValueWords(own: Record<string, unknown>): string[] {
  const names: Record<string, string> = { ...ROLE_WORDS, ...EXTRA_ROLE_WORDS };
  const before: Record<string, string> = { button_style: "button ", button_defaults: "button ", card_defaults: "card " };
  const plain = (text: string) => { const said = text.replace(/_px$/, "").replaceAll("_", " "); return said.charAt(0).toUpperCase() + said.slice(1); };
  const walk = (group: string, path: string[], value: unknown): string[] => {
    if (isRecord(value)) return Object.entries(value).flatMap(([key, inner]) => walk(group, [...path, key], inner));
    const colour = group === "roles" || group === "extra_roles", key = path.at(-1) ?? group;
    const label = (colour && names[key]) || plain((before[group] ?? "") + (path.length ? path.join(" ") : group));
    const said = value === null ? "taken out" : typeof value === "string" ? (/^#/.test(value) ? value : plain(value)) : String(value);
    return [`${label} (${said}${key.endsWith("_px") && value !== null ? " px" : ""})`];
  };
  return Object.entries(own).flatMap(([group, value]) => walk(group, [], value));
}

// "a, b or c" — the operator reads a choice list, not a comma-joined dump.
function choiceList(values: readonly string[], words?: Readonly<Record<string, string>>): string {
  const said = words === undefined ? values.slice() : values.map((v) => words[v] ?? v);
  if (said.length < 2) return said.join("");
  return `${said.slice(0, -1).join(", ")} or ${said[said.length - 1]}`;
}

// The one message shape: what it is called, what it must be, what to do.
function mustBeOneOf(
  label: string,
  values: readonly string[],
  where: string,
  words?: Readonly<Record<string, string>>,
): string {
  return `'${label}' must be ${choiceList(values, words)}. Pick one of those under ${where}.`;
}

const HEX_ACTION = "Pick a colour, or type a hex value like #1B3A5C.";

// C-34: also the funnel's own dyn group (frame-handlers.ts PUT /funnels/:id/theme) — one vocabulary, one gate.
export function mergeThemeDyn(
  patch: unknown,
  current: (ThemeRecord & ThemeRecordDyn) | undefined,
  errors: FieldErrors,
): ThemeRecordDyn["dyn"] {
  if (patch === undefined) return current?.dyn;
  if (!isRecord(patch)) {
    errors.dyn = "Dynamic theme settings must be grouped by name.";
    return;
  }

  ensureDynamicRegistered();
  const groups = dynThemeGroups();
  const merged = new Map(Object.entries(current?.dyn ?? {}));
  for (const [key, value] of Object.entries(patch)) {
    const path = `dyn.${key}`;
    const group = groups.find(def => def.key === key);
    if (!group) {
      errors[path] = `"${key}" isn't a recognised theme group. Choose an available group.`;
    } else if (value === null && current !== undefined) {
      merged.delete(key);
    } else if (!isRecord(value)) {
      errors[path] = `Enter the settings for "${key}" as a group.`;
    } else {
      for (const issue of group.validate(value)) {
        const field = issue.path === "" || issue.path.startsWith("[") ? path + issue.path : `${path}.${issue.path}`;
        errors[field] = errors[field] ? `${errors[field]} ${issue.message}` : issue.message;
      }
      merged.set(key, value);
    }
  }
  return merged.size > 0 ? Object.fromEntries(merged) : undefined;
}

// Looks (draw-api v1 §2): a save sends only the look values it changes and they MERGE per element and key into the
// stored ones. A value set to null is removed (an entry set to null — a whole element, or custom_styling — too), an
// element left with no values is removed, and looks left empty are removed (undefined). What is set is checked by
// validateLook at its place; nothing else is touched. Also the funnel's own looks (frame-handlers.ts
// PUT /funnels/:id/theme) — one rule for both places.
export function mergeLooks(
  patch: unknown,
  current: unknown,
  where: "theme" | "funnel",
  errors: FieldErrors,
): Looks | undefined {
  const stored = isRecord(current) ? (current as Looks) : undefined;
  if (patch === undefined) return stored;
  if (!isRecord(patch)) {
    errors.looks = "Looks must be a set of page elements, each with its own look settings.";
    return stored;
  }
  const set: Record<string, unknown> = {};
  for (const [role, values] of Object.entries(patch)) {
    if (values === null) continue;
    set[role] = isRecord(values) ? Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)) : values;
  }
  for (const issue of validateLook(set, where, true)) {
    errors[issue.path === "" ? "looks" : `looks.${issue.path}`] = issue.message;
  }
  const merged: Record<string, unknown> = { ...stored };
  for (const [role, values] of Object.entries(patch)) {
    if (values === null) {
      delete merged[role];
    } else if (!isRecord(values)) {
      merged[role] = values;
    } else {
      const kept: Record<string, unknown> = isRecord(merged[role]) ? { ...merged[role] } : {};
      for (const [key, value] of Object.entries(values)) {
        if (value === null) delete kept[key];
        else kept[key] = value;
      }
      if (Object.keys(kept).length > 0) merged[role] = kept;
      else delete merged[role];
    }
  }
  // The mark of a shadow's own numbers needs one of them in the record this save leaves.
  for (const role of Object.keys(patch)) for (const issue of validateLook({ [role]: merged[role] ?? {} }, where)) {
    if (/\.box\.shadow\.step(@\w+)?$/.test(issue.path)) errors[`looks.${issue.path}`] = issue.message;
  }
  return Object.keys(merged).length > 0 ? (merged as Looks) : undefined;
}

// Validate a create/update BODY (id is assigned/kept separately — never part
// of the body). On update, validate the merged base theme and only the dynamic
// groups supplied by this caller. Other groups keep their stored values. Looks
// merge per element and key (mergeLooks); a body without looks keeps them.
export function validateThemeBody(
  body: unknown,
  current?: ThemeRecord & ThemeRecordDyn,
): { value: (Omit<ThemeRecord, "id"> & ThemeRecordDyn) | null; errors: FieldErrors } {
  const errors: FieldErrors = {};
  if (!isRecord(body)) {
    return { value: null, errors: { theme: "body must be a JSON object" } };
  }
  const raw = current ? mergeThemeBody(current, body) : body;
  const dyn = mergeThemeDyn(body.dyn, current, errors);
  const looks = mergeLooks(body.looks, current?.looks, "theme", errors);

  const name = raw["name"];
  if (typeof name !== "string" || name.trim() === "") {
    errors["name"] = "Give this theme a name.";
  } else if (name.length > THEME_NAME_MAX) {
    errors["name"] = `The theme name must be ${THEME_NAME_MAX} characters or fewer. Shorten it.`;
  }

  const roles = raw["roles"];
  const outRoles = {} as Record<ThemeRecordRoleKey, string>;
  if (!isRecord(roles)) {
    errors["roles"] = "Colors is missing. Set a colour for every role under Colors.";
  } else {
    for (const key of THEME_RECORD_ROLE_KEYS) {
      const v = roles[key];
      if (typeof v !== "string" || !HEX_RE.test(v)) {
        errors[`roles.${key}`] = `'${ROLE_WORDS[key]}' needs a colour. ${HEX_ACTION}`;
      } else {
        outRoles[key] = v;
      }
    }
    for (const key of Object.keys(roles)) {
      if (!(THEME_RECORD_ROLE_KEYS as readonly string[]).includes(key)) {
        errors[`roles.${key}`] =
          `'${key}' isn't one of this theme's colour roles. Under Colors the roles are ${choiceList(THEME_RECORD_ROLE_KEYS, ROLE_WORDS)} — remove it, or use one of those.`;
      }
    }
  }

  // P6b round 2 (write-time validation for the P6a ThemeRecord widening,
  // commit 0992752 — "the authoritative gate", per that commit's own doc
  // comment; resolveTokens' recordExtraPalette/safeRecordDisplaySize/
  // safeRecordButtonStyle are read-time DEFENSE IN DEPTH, never the primary
  // gate). extra_roles is OPTIONAL and PARTIAL (a rich preset may author
  // some/all/none of the 7 completing-the-14 roles) — unlike the REQUIRED
  // 7-key `roles` group above, an absent extra_roles key is fine; a PRESENT
  // one is validated exactly like roles (anchored hex, closed key set),
  // mirroring the roles block's own two-pass shape (per-key hex check, then
  // an unknown-key sweep). Back-compat: omitting the field entirely produces
  // ZERO errors and outExtraRoles stays undefined (value.extra_roles never
  // set) — a pre-P6 create/update body validates exactly as before.
  // Same discipline as the `roles` block above: always BUILD from whatever
  // valid keys are present (skipping invalid/unknown ones, which land their
  // OWN field error) — the function's final `errors.length > 0` gate is what
  // actually rejects the whole request, exactly like outRoles's partial
  // build above never gets returned once any roles.* error exists.
  const extraRolesRaw = raw["extra_roles"];
  let outExtraRoles: ThemeRecordExtraRoles | undefined;
  if (extraRolesRaw !== undefined) {
    if (!isRecord(extraRolesRaw)) {
      errors["extra_roles"] = "More roles is missing. Set a colour for each extra role under Colors.";
    } else {
      const built: ThemeRecordExtraRoles = {};
      for (const key of Object.keys(extraRolesRaw)) {
        if (!(THEME_RECORD_EXTRA_ROLE_KEYS as readonly string[]).includes(key)) {
          errors[`extra_roles.${key}`] =
            `'${key}' isn't one of this theme's extra colour roles. Under More roles they are ${choiceList(THEME_RECORD_EXTRA_ROLE_KEYS, EXTRA_ROLE_WORDS)} — remove it, or use one of those.`;
          continue;
        }
        const v = extraRolesRaw[key];
        if (typeof v !== "string" || !HEX_RE.test(v)) {
          errors[`extra_roles.${key}`] =
            `'${EXTRA_ROLE_WORDS[key as ThemeRecordExtraRoleKey]}' needs a colour. ${HEX_ACTION}`;
        } else {
          built[key as ThemeRecordExtraRoleKey] = v;
        }
      }
      outExtraRoles = built;
    }
  }

  const typography = raw["typography"];
  let outTypography: ThemeRecord["typography"] | null = null;
  if (!isRecord(typography)) {
    errors["typography"] = "Typography is missing. Set the fonts and text size under Typography.";
  } else {
    // P0 stored-XSS fix (adversarial review BLOCKER-1): headline_font/
    // body_font are a CLOSED whitelist, not "any non-empty string" — this is
    // the AUTHORITATIVE rejection gate (mirrors the roles HEX_RE rejection
    // above). A value outside THEME_RECORD_FONT_NAMES is REJECTED with a 400
    // before it can ever reach KV / resolveTokens / the served <style> block
    // (see theme.ts's THEME_RECORD_FONT_STACKS doc comment for the full
    // chokepoint trace).
    const headline = typography["headline_font"];
    const body = typography["body_font"];
    const basePx = typography["base_px"];
    // The font NAMES are already display names ("Newsreader", "Playfair
    // Display") and the Typography font selects show exactly these strings —
    // so this pair only needed its SENTENCE de-jargoned, not its values.
    if (!isThemeRecordFontName(headline)) {
      errors["typography.headline_font"] = mustBeOneOf("Headline font", THEME_RECORD_FONT_NAMES, "Typography");
    }
    if (!isThemeRecordFontName(body)) {
      errors["typography.body_font"] = mustBeOneOf("Body font", THEME_RECORD_FONT_NAMES, "Typography");
    }
    if (typeof basePx !== "number" || !Number.isFinite(basePx) || basePx < 10 || basePx > 24) {
      errors["typography.base_px"] = "The base text size must be a number between 10 and 24. Set it under Typography.";
    }
    // P6b round 2 — the P6a-widened OPTIONAL display-ramp field (mirrors the
    // inline theme_json.typography.display_size axis exactly, same enum).
    // Absent ⇒ no error, outTypography.display_size stays unset ⇒
    // back-compat with every pre-P6 create/update body.
    const displaySizeRaw = typography["display_size"];
    let outDisplaySize: ThemeDisplaySizeScale | undefined;
    if (displaySizeRaw !== undefined) {
      if (typeof displaySizeRaw !== "string" || !(THEME_DISPLAY_SIZE_SCALES as readonly string[]).includes(displaySizeRaw)) {
        errors["typography.display_size"] = mustBeOneOf(
          "Display size",
          THEME_DISPLAY_SIZE_SCALES,
          "Typography",
          DISPLAY_SIZE_WORDS,
        );
      } else {
        outDisplaySize = displaySizeRaw as ThemeDisplaySizeScale;
      }
    }
    // Gap-fix row 3: the Type tab's OPTIONAL "Headline size (px)" and
    // "Headline weight" picks (closed lists, designs/theme.ts). Absent or null
    // means Theme default and writes nothing, so a body without them saves
    // exactly as before.
    const headlineType = readRecordHeadlineType(typography);
    const typographyExtras = validateThemeTypographyExtras(typography);
    Object.assign(errors, headlineType.errors, typographyExtras.errors);
    if (
      isThemeRecordFontName(headline) &&
      isThemeRecordFontName(body) &&
      typeof basePx === "number" &&
      Number.isFinite(basePx) &&
      basePx >= 10 &&
      basePx <= 24
    ) {
      outTypography = { headline_font: headline, body_font: body, base_px: basePx };
      if (outDisplaySize !== undefined) outTypography.display_size = outDisplaySize;
      Object.assign(outTypography, headlineType.value, typographyExtras.value);
    }
  }

  const controls = raw["controls"];
  let outControls: ThemeRecord["controls"] | null = null;
  if (!isRecord(controls)) {
    errors["controls"] = "Buttons & inputs is missing. Set the field height, button size and corners there.";
  } else {
    const fieldHeight = controls["field_height"];
    const buttonSize = controls["button_size"];
    const corners = controls["corners"];
    const fieldHeightOk = (THEME_RECORD_FIELD_HEIGHTS as readonly string[]).includes(fieldHeight as string);
    const buttonSizeOk = (THEME_RECORD_BUTTON_SIZES as readonly string[]).includes(buttonSize as string);
    const cornersOk = (THEME_RECORD_CORNERS as readonly string[]).includes(corners as string);
    const buttonsPane = "Buttons & inputs";
    if (!fieldHeightOk) {
      errors["controls.field_height"] = mustBeOneOf(
        "Field height",
        THEME_RECORD_FIELD_HEIGHTS,
        buttonsPane,
        FIELD_HEIGHT_WORDS,
      );
    }
    if (!buttonSizeOk) {
      errors["controls.button_size"] = mustBeOneOf(
        "Button size",
        THEME_RECORD_BUTTON_SIZES,
        buttonsPane,
        BUTTON_SIZE_WORDS,
      );
    }
    if (!cornersOk) {
      errors["controls.corners"] = mustBeOneOf("Corners", THEME_RECORD_CORNERS, buttonsPane, CORNERS_WORDS);
    }
    const controlsExtras = validateThemeControlsExtras(controls);
    Object.assign(errors, controlsExtras.errors);
    if (fieldHeightOk && buttonSizeOk && cornersOk) {
      outControls = {
        field_height: fieldHeight as ThemeRecord["controls"]["field_height"],
        button_size: buttonSize as ThemeRecord["controls"]["button_size"],
        corners: corners as ThemeRecord["controls"]["corners"],
        ...controlsExtras.value,
      };
    }
  }

  let spacing: string | undefined;
  if (raw["spacing"] !== undefined) {
    if (typeof raw["spacing"] !== "string") {
      errors["spacing"] = "Spacing must be text. Remove it, or send the spacing scale's name.";
    } else {
      spacing = raw["spacing"];
    }
  }

  // P6b round 2 — the P6a-widened OPTIONAL button_style triple (mirrors the
  // inline theme_json.button_defaults.{fill,layout,selected} vocabulary
  // exactly, same 3 enums). All 3 axes independently optional (a preset may
  // author 1, 2, or all 3); unknown keys inside button_style are rejected
  // the SAME way an unrecognised roles.* key is. Absent entirely ⇒ no error,
  // value.button_style never set ⇒ back-compat with every pre-P6 body.
  const buttonStyleRaw = raw["button_style"];
  let outButtonStyle: ThemeRecordButtonStyle | undefined;
  if (buttonStyleRaw !== undefined) {
    if (!isRecord(buttonStyleRaw)) {
      errors["button_style"] = "Button style is missing. Set the fill, answer layout and selected style there.";
    } else {
      const BUTTON_STYLE_KEYS = ["fill", "layout", "selected"] as const;
      for (const key of Object.keys(buttonStyleRaw)) {
        if (!(BUTTON_STYLE_KEYS as readonly string[]).includes(key)) {
          errors[`button_style.${key}`] =
            `'${key}' isn't a Button style setting. The settings are Fill, Answer layout or Selected style — remove it, or use one of those.`;
        }
      }
      const built: ThemeRecordButtonStyle = {};
      const fill = buttonStyleRaw["fill"];
      // Keep an untouched legacy fill. Any submitted fill still goes through the current choices.
      if (current?.button_style?.fill !== undefined && (!isRecord(body.button_style) || !Object.hasOwn(body.button_style, "fill"))) {
        built.fill = current.button_style.fill;
      } else if (fill !== undefined) {
        if (typeof fill !== "string" || !(THEME_BUTTON_STYLES as readonly string[]).includes(fill)) {
          errors["button_style.fill"] = mustBeOneOf("Fill", THEME_BUTTON_STYLES, "Button style", BUTTON_FILL_WORDS);
        } else {
          built.fill = fill as (typeof THEME_BUTTON_STYLES)[number];
        }
      }
      const layout = buttonStyleRaw["layout"];
      if (layout !== undefined) {
        if (typeof layout !== "string" || !(THEME_BUTTON_LAYOUTS as readonly string[]).includes(layout)) {
          errors["button_style.layout"] = mustBeOneOf(
            "Answer layout",
            THEME_BUTTON_LAYOUTS,
            "Button style",
            BUTTON_LAYOUT_WORDS,
          );
        } else {
          built.layout = layout as (typeof THEME_BUTTON_LAYOUTS)[number];
        }
      }
      const selected = buttonStyleRaw["selected"];
      if (selected !== undefined) {
        if (typeof selected !== "string" || !(THEME_BUTTON_SELECTED_STYLES as readonly string[]).includes(selected)) {
          errors["button_style.selected"] = mustBeOneOf(
            "Selected style",
            THEME_BUTTON_SELECTED_STYLES,
            "Button style",
            BUTTON_SELECTED_WORDS,
          );
        } else {
          built.selected = selected as (typeof THEME_BUTTON_SELECTED_STYLES)[number];
        }
      }
      outButtonStyle = built;
    }
  }

  // X3 (ruling 3b): OPTIONAL saved-theme button defaults (Part defaults › Buttons). A null field is a clear
  // (the editor PATCHes explicit nulls); the rest goes through the inline theme's own validator.
  const buttonDefaultsRaw = raw["button_defaults"];
  let outButtonDefaults: ThemeRecordButtonDefaults | undefined;
  if (buttonDefaultsRaw !== undefined && buttonDefaultsRaw !== null) {
    if (!isRecord(buttonDefaultsRaw)) {
      errors["button_defaults"] = "Button defaults must be a group of settings.";
    } else {
      const kept = Object.fromEntries(Object.entries(buttonDefaultsRaw).filter(([, v]) => v !== null));
      const problems = validateRecordButtonDefaults(kept);
      for (const problem of problems) errors[problem.path] = problem.message;
      if (!problems.length && Object.keys(kept).length) outButtonDefaults = kept as ThemeRecordButtonDefaults;
    }
  }
  // Z2 (ruling C-35): OPTIONAL saved-theme Part defaults › Cards and Shapes › Shadows / Spacing, the same way.
  const outGroups: { card_defaults?: ThemeCardDefaults; scales?: ThemeRecordScales } = {};
  for (const [group, check] of [["card_defaults", validateRecordCardDefaults], ["scales", validateRecordScales]] as const) {
    const groupRaw = raw[group];
    if (groupRaw === undefined || groupRaw === null) continue;
    if (!isRecord(groupRaw)) {
      errors[group] = group === "scales" ? "Shapes must be a group of settings." : "Card defaults must be a group of settings.";
      continue;
    }
    const kept = Object.fromEntries(Object.entries(groupRaw).filter(([, v]) => v !== null));
    const problems = check(kept);
    for (const problem of problems) errors[problem.path] = problem.message;
    if (!problems.length && Object.keys(kept).length) Object.assign(outGroups, { [group]: kept });
  }

  if (Object.keys(errors).length > 0 || outTypography === null || outControls === null) {
    return { value: null, errors };
  }
  const value: Omit<ThemeRecord, "id"> & ThemeRecordDyn = {
    name: (name as string).trim(),
    roles: outRoles,
    typography: outTypography,
    controls: outControls,
  };
  if (spacing !== undefined) value.spacing = spacing;
  // P6b round 2 — both OPTIONAL/ADDITIVE (mirrors theme.ts's own ThemeRecord
  // widening discipline): omitted entirely on a create/update body ⇒ neither
  // key is ever set on the stored record ⇒ byte-identical to a pre-P6 save.
  if (outExtraRoles !== undefined) value.extra_roles = outExtraRoles;
  if (outButtonStyle !== undefined) value.button_style = outButtonStyle;
  if (outButtonDefaults !== undefined) value.button_defaults = outButtonDefaults;
  if (outGroups.card_defaults !== undefined) value.card_defaults = outGroups.card_defaults;
  if (outGroups.scales !== undefined) value.scales = outGroups.scales;
  if (dyn !== undefined) value.dyn = dyn;
  if (looks !== undefined) value.looks = looks;
  return { value, errors };
}

// Shallow-merge each recognised group over the CURRENT record so an update
// caller may send only the changed group (§10.4 per-section save: Colors /
// Typography / Controls save independently) without resending the rest).
// P6b round 2: extra_roles/button_style join the per-key-merged GROUP list
// (both optional on `current` — `{...undefined}` spreads to nothing, so a
// pre-P6 record with neither key merges exactly like today until a patch
// actually supplies one).
function mergeThemeBody(current: ThemeRecord, patch: Record<string, unknown>): Record<string, unknown> {
  const merged: Record<string, unknown> = {
    name: current.name,
    roles: { ...current.roles },
    typography: { ...current.typography },
    controls: { ...current.controls },
  };
  if (current.spacing !== undefined) merged["spacing"] = current.spacing;
  if (current.extra_roles !== undefined) merged["extra_roles"] = { ...current.extra_roles };
  if (current.button_style !== undefined) merged["button_style"] = { ...current.button_style };
  if (current.button_defaults !== undefined) merged["button_defaults"] = { ...current.button_defaults };
  if (current.card_defaults !== undefined) merged["card_defaults"] = { ...current.card_defaults };
  if (current.scales !== undefined) merged["scales"] = { ...current.scales };
  for (const key of ["name", "spacing"] as const) {
    if (patch[key] !== undefined) merged[key] = patch[key];
  }
  for (const group of ["roles", "typography", "controls", "extra_roles", "button_style", "button_defaults", "card_defaults", "scales"] as const) {
    const patchGroup = patch[group];
    if (patchGroup === undefined) continue;
    if (isRecord(patchGroup)) {
      const fields = { ...(merged[group] as Record<string, unknown> | undefined), ...patchGroup };
      for (const [key, value] of Object.entries(patchGroup)) {
        if (value === null) delete fields[key];
      }
      merged[group] = fields;
    } else {
      merged[group] = patchGroup; // not a record — let validateThemeBody reject it
    }
  }
  return merged;
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-+|-+$)/g, "");
  return base === "" ? "theme" : base;
}

function mintThemeId(name: string, existing: ReadonlySet<string>): string {
  const slug = slugify(name);
  let candidate = `${THEME_ID_PREFIX}${slug}`;
  let n = 2;
  while (existing.has(candidate)) {
    candidate = `${THEME_ID_PREFIX}${slug}-${n}`;
    n += 1;
  }
  return candidate;
}

// ---------------------------------------------------------------------------
// v3.1 §10.4/§12 (fix round 2): theme-edit cache invalidation
// ---------------------------------------------------------------------------

interface AffectedFunnel {
  funnel_id: number;
  public_id: string;
  quote_id: number;
  funnel_name: string;
  has_public_variant: number;
}

// The shell reads parsed theme_json and frame_overrides_json. Compare the
// decoded IDs, including in older formatted JSON. Malformed columns have no
// reference, just as on the public path. EXISTS returns each funnel only once.
async function findFunnelsReferencingTheme(db: D1Database, themeId: string): Promise<AffectedFunnel[]> {
  const rows = await db.prepare(`
    SELECT f.id AS funnel_id, f.public_id, f.quote_id, f.funnel_name,
           (f.status = 'active' AND EXISTS (
             SELECT 1 FROM leadgen_funnel_variants v WHERE v.funnel_id = f.id AND v.status = 'active'
           )) AS has_public_variant
      FROM leadgen_funnels f
     WHERE CASE WHEN json_valid(f.theme_json) THEN json_extract(f.theme_json, '$.theme_id') END = ?
        OR EXISTS (
          SELECT 1 FROM leadgen_funnel_variants v
           WHERE v.funnel_id = f.id AND CASE WHEN json_valid(v.frame_overrides_json)
             THEN trim(json_extract(v.frame_overrides_json, '$.theme_id')) END = ?
        )
     ORDER BY f.id`).bind(themeId, themeId).all<AffectedFunnel>();
  return rows.results;
}

// Retain the legacy per-funnel KV sweep, including keys left by a disabled
// activation. Edge tags are merged separately across all affected funnels.
async function evictThemeKv(env: Env, funnels: AffectedFunnel[]): Promise<void> {
  const rows = await env.DB.prepare(`
    SELECT sq.site_id, f.public_id FROM leadgen_funnels f
      JOIN leadgen_site_quotes sq ON sq.quote_id = f.quote_id
     WHERE f.id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(funnels.map(funnel => funnel.funnel_id))).all<{ site_id: string; public_id: string }>();
  await Promise.all(rows.results.map(row => evictVariantPublishKv(env, row.site_id, row.public_id)));
}

async function refreshThemeConsumers(c: AdminContext, themeId: string, reason: string): Promise<string | null> {
  let affected: AffectedFunnel[] | undefined;
  let warning: string | null = null;
  try {
    affected = await findFunnelsReferencingTheme(c.env.DB, themeId);
    if (!affected.length) return null;
    await bumpActiveVariantContentVersionsOnly(c.env.DB, affected.map(funnel => funnel.funnel_id));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`leadgen theme content-version bump failed theme_id=${themeId}: ${message}`);
    warning = `Theme saved, but refreshing the live funnels that use it did not complete (${message}). They may keep serving the previous values until their next save.`;
  }

  // The legacy KV sweep made its own reference lookup. Retain that second
  // chance if the first lookup failed after the KV record was committed.
  if (!affected) {
    try {
      affected = await findFunnelsReferencingTheme(c.env.DB, themeId);
    } catch (err) {
      console.error(`leadgen theme invalidate failed theme_id=${themeId}`, err);
      return warning;
    }
  }
  const ctx = cacheExecutionCtx(c) as ExecutionContext | undefined;
  const eviction = evictThemeKv(c.env, affected).catch(err => {
    console.error(`leadgen theme invalidate failed theme_id=${themeId}`, err);
  });
  if (ctx && warning === null) ctx.waitUntil(eviction);
  else await eviction;

  // The version bump changes every active variant's shell in a referencing
  // funnel. Draft/archived funnels and funnels without active variants cannot
  // serve one. The helper narrows the resulting quotes to enabled activations.
  const quoteIds = affected.filter(funnel => funnel.has_public_variant).map(funnel => funnel.quote_id);
  await leadgenPublicChange(c.env, ctx, { quoteIds, reason });
  return warning;
}

// ---------------------------------------------------------------------------
// Routes (mounted in router.ts): GET/POST /themes, GET/PATCH /themes/:id
// ---------------------------------------------------------------------------

export async function listThemesHandler(c: AdminContext): Promise<Response> {
  const records = await readThemeRecords(c.env.CACHE);
  return c.json({ items: await shownThemes(c.env, Object.values(records)) });
}

/** OM2-02: who draws a saved theme's looks. "none": only older pages use it, and they never draw a look. "all": every page
 *  does. "some": older pages use it too, or no page uses it yet. */
async function themeLooksDrawn(env: Env, record: ThemeRecord): Promise<"all" | "some" | "none"> {
  const ids = await affectedFunnels(env.DB, { themes: [{ id: record.id, record }] });
  if (!ids.length) return "some";
  const [engines, drawing] = await Promise.all([funnelEngines(env.DB, env, ids), funnelsDrawingLooks(env.DB, env, ids)]);
  if (![...drawing.values()].includes(true)) return "none";
  return engines.size === ids.length && [...engines.values()].every(engine => engine === "dyn") ? "all" : "some";
}

/** Whether the save would take `value` at `path` of a theme. */
export function themeHolds(path: string, value: unknown): boolean {
  const patch = path.split(".").reduceRight<unknown>((inner, key) => ({ [key]: inner }), value) as Record<string, unknown>;
  const { errors } = validateThemeBody(patch, { id: "", name: "", roles: {}, typography: {}, controls: {} } as unknown as ThemeRecord);
  return !Object.keys(errors).some(key => key === path || key.startsWith(path + "."));
}

/** A saved theme as the editor is shown it: its looks in their old controls. Never stored (updateThemeHandler). */
async function shownTheme(env: Env, record: ThemeRecord): Promise<ThemeRecord> {
  const stored = record as unknown as Record<string, unknown>, view = themeReadBack(stored, true, themeHolds);
  return view === stored || (await themeLooksDrawn(env, record)) === "none" ? record : view as unknown as ThemeRecord;
}
const shownThemes = (env: Env, records: ThemeRecord[]) => Promise.all(records.map(record => shownTheme(env, record)));

/** The record a save stores: a changed old control goes to its look, a shown one that came back unchanged is dropped. */
async function themeThrough(env: Env, stored: ThemeRecord, now: ThemeRecord, body: Record<string, unknown>): Promise<ThemeRecord> {
  const save = { id: now.id, saved: true, whole: false, resets: true, body, holds: themeHolds,
    stored: stored as unknown as Record<string, unknown>, now: now as unknown as Record<string, unknown> };
  const through = themeLooksThrough({ ...save, stays: false });
  if (through === save.now) return now;
  const drawn = await themeLooksDrawn(env, stored);
  return drawn === "none" ? now : (drawn === "all" ? through : themeLooksThrough({ ...save, stays: true })) as unknown as ThemeRecord;
}

// X3 (ruling 3b): the funnels a saved theme is used by, so an edit from one funnel can ask before it changes all.
export async function themeFunnelsHandler(c: AdminContext): Promise<Response> {
  const id = (c.req.param("id") ?? "").trim();
  if (id === "") return c.json({ error: "Not Found" }, 404);
  const funnels = await findFunnelsReferencingTheme(c.env.DB, id);
  return c.json({ items: funnels.map(f => ({ public_id: f.public_id, quote_id: f.quote_id, funnel_name: f.funnel_name })) });
}

export async function getThemeHandler(c: AdminContext): Promise<Response> {
  const id = (c.req.param("id") ?? "").trim();
  if (id === "") return c.json({ error: "Not Found" }, 404);
  const record = await getThemeRecord(c.env.CACHE, id);
  if (record === null) return c.json({ error: "Not Found" }, 404);
  return recordJson(c, record, { item: await shownTheme(c.env, record) });
}

export async function createThemeHandler(c: AdminContext): Promise<Response> {
  const posted = await readJsonBody(c);
  if (posted === null) return c.json({ error: "Invalid JSON body" }, 400);
  // A copy is made from the record the editor was shown: the look says it already, so its old field is not stored too.
  const source = typeof posted.id === "string" ? (await readThemeRecords(c.env.CACHE))[posted.id] : undefined;
  const body = source === undefined || !same(posted.looks, source.looks) ? posted
    : themeLooksThrough({ id: source.id, saved: true, stored: source as unknown as Record<string, unknown>, now: posted, body: {}, whole: false, resets: false, stays: true });
  const { value, errors } = validateThemeBody(body);
  if (value === null) return c.json({ error: "Validation failed", fields: errors }, 400);

  // The library posts a full source record. Its id is never reused. Refuse
  // a lossy copy when this version of the validator cannot store a field.
  if (typeof body.id === "string") {
    const stored: Record<string, unknown> = value;
    const missing: string[] = [];
    for (const [key, group] of Object.entries(body)) {
      if (key === "id") continue;
      const saved = stored[key];
      if (saved === undefined) missing.push(key);
      else if (isRecord(group) && isRecord(saved)) {
        for (const field of Object.keys(group)) {
          if (!Object.hasOwn(saved, field)) missing.push(`${key}.${field}`);
        }
      }
    }
    if (missing.length) return c.json({ error: `This library cannot copy these settings yet: ${missing.join(", ")}.` }, 400);
  }

  const existing = await readThemeRecords(c.env.CACHE);
  const id = mintThemeId(value.name, new Set(Object.keys(existing)));
  const record: ThemeRecord = { id, ...value };
  // Fix round 2 (fix1d R-h, CONTRACT §6 rule 4): imported funnels may already name this id, so a new record that would
  // switch one of their engines is refused, as through PATCH /themes/:id.
  const refused = await engineSwitchRefusal(c.env, { themes: [{ id, record }] });
  if (refused) return c.json(refused, 409);
  const next = { ...existing, [id]: record };
  await writeThemeRecords(c.env.CACHE, next);
  // A missing KV record may already have references in imported funnels.
  const warning = await refreshThemeConsumers(c, id, "leadgen.theme.create");
  return c.json({ item: await shownTheme(c.env, record), items: await shownThemes(c.env, Object.values(next)), ...(warning && { cache_refresh_warning: warning }) }, 201);
}

export async function updateThemeHandler(c: AdminContext): Promise<Response> {
  const id = (c.req.param("id") ?? "").trim();
  if (id === "") return c.json({ error: "Not Found" }, 404);
  const existing = await readThemeRecords(c.env.CACHE);
  const current = existing[id];
  if (current === undefined) return c.json({ error: "Not Found" }, 404);

  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  const guarded = wantsLookVersion(c) && await guardRecord(c, current);
  if (guarded instanceof Response) return guarded;

  const { value, errors } = validateThemeBody(body, current);
  if (value === null) return c.json({ error: "Validation failed", fields: errors }, 400);

  const record: ThemeRecord = Object.keys(body).length === 1 && body.name !== undefined
    ? { ...current, name: value.name }
    : await themeThrough(c.env, current, { id, ...value }, body);
  if (JSON.stringify(current) === JSON.stringify(record)) {
    return recordJson(c, current, { item: await shownTheme(c.env, current), items: await shownThemes(c.env, Object.values(existing)) });
  }
  // Slice 3.1c: a save that would switch a funnel's engine is refused.
  const refused = await engineSwitchRefusal(c.env, { themes: [{ id, record }] });
  if (refused) return c.json(refused, 409);

  // KV stores the library as one value. Recheck this theme and keep other edits made during validation.
  const latest = guarded ? await readThemeRecords(c.env.CACHE) : existing;
  if (guarded && JSON.stringify(latest[id]) !== JSON.stringify(current)) return staleRecord(c);
  const next = { ...latest, [id]: record };
  await writeThemeRecords(c.env.CACHE, next);
  const warning = await refreshThemeConsumers(c, id, "leadgen.theme.update");
  const payload: Record<string, unknown> = { item: await shownTheme(c.env, record), items: await shownThemes(c.env, Object.values(next)) };
  if (warning !== null) payload["cache_refresh_warning"] = warning;
  return recordJson(c, record, payload);
}

// ---------------------------------------------------------------------------
// P6b (deliverable 1) — DELETE /themes/:id, the operator's explicit demand
// (the v3.1 §10.1 CRUD originally shipped list/get/create/update only — see
// router.ts's now-updated comment). IN-USE GUARD: mirrors the sections-
// handlers.ts deleteSectionHandler precedent ("used by quotes -> archive
// instead" 409 + a structured usage payload) rather than the component-
// presets sibling (deleteComponentPresetHandler has no back-reference to
// guard at all — themes DO, via the SAME findFunnelsReferencingTheme scan
// refreshThemeConsumers uses for cache invalidation on edit). A
// theme referenced by ANY funnel's theme_json OR ANY variant's frame_
// overrides_json.theme_id (§10.5 "computed by scanning ... no back-reference
// stored") is refused with a plain-language 409 naming every referencing
// funnel; themes carry no archive/status lifecycle (§10.4's KV record is
// pure name+roles+typography+controls), so hard-delete is the ONLY
// deletion path once unreferenced.
export async function deleteThemeHandler(c: AdminContext): Promise<Response> {
  const id = (c.req.param("id") ?? "").trim();
  if (id === "") return c.json({ error: "Not Found" }, 404);
  const existing = await readThemeRecords(c.env.CACHE);
  if (existing[id] === undefined) return c.json({ error: "Not Found" }, 404);

  const referencing = await findFunnelsReferencingTheme(c.env.DB, id);
  if (referencing.length > 0) {
    const names = referencing.map((f) => f.funnel_name);
    return c.json(
      {
        error: `This theme is used by ${referencing.length} funnel${referencing.length === 1 ? "" : "s"} (${names.join(", ")}) — assign them a different theme first, then delete this one.`,
        usage: { funnels: referencing.map((f) => ({ public_id: f.public_id, funnel_name: f.funnel_name })) },
      },
      409,
    );
  }

  const next = { ...existing };
  delete next[id];
  await writeThemeRecords(c.env.CACHE, next);
  // A reference can be assigned between the D1 usage check and the KV write.
  const warning = await refreshThemeConsumers(c, id, "leadgen.theme.delete");
  return c.json({ ok: true, id, items: Object.values(next), ...(warning && { cache_refresh_warning: warning }) });
}
