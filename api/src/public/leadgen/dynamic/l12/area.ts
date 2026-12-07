import { registerDynQuoteArea, type DynIssue, type DynQuoteAreaDef } from "../registry";
import { CLICK_ID_PARAMS } from "../shared/attribution";

export const L12_AREA = "flow";

export type L12Settings = {
  v: 1;
  remember?: { days: number };
  links?: Array<{ id: string; section: string; who: "anyone" | "returning" }>;
  ads?: { extra_click_ids?: string[] };
  codes?: true;
  test_all?: true;
};

const settingKeys = new Set(["v", "remember", "links", "ads", "codes", "test_all"]);
const builtInClickIds: ReadonlySet<string> = new Set(CLICK_ID_PARAMS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function issue(path: string, code: string, message: string): DynIssue {
  return { path, code, message };
}

function validateLinks(links: unknown): DynIssue[] {
  if (!Array.isArray(links)) return [issue("links", "invalid_links", "Enter screen links as a list.")];
  if (links.length > 20) return [issue("links", "too_many_links", "Use up to 20 screen links.")];

  const issues: DynIssue[] = [];
  const ids = new Set<string>();
  const sections = new Set<string>();
  for (const [index, link] of links.entries()) {
    const path = `links[${index}]`;
    if (!isRecord(link)) {
      issues.push(issue(path, "invalid_link", "Enter a link with an id, a screen and an audience."));
      continue;
    }
    const { id, section, who } = link;
    if (typeof id !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(id)) {
      issues.push(issue(`${path}.id`, "invalid_link_id",
        "Start the link id with a lowercase letter and use up to 32 lowercase letters, numbers or underscores."));
    } else if (ids.has(id)) {
      issues.push(issue(`${path}.id`, "duplicate_link_id", "Give each link a different id."));
    } else {
      ids.add(id);
    }
    if (typeof section !== "string" || !section.trim() || section.length > 64) {
      issues.push(issue(`${path}.section`, "invalid_link_section", "Choose a screen with an id of 1 to 64 characters."));
    } else if (sections.has(section)) {
      issues.push(issue(`${path}.section`, "duplicate_link_section", "Choose a different screen for each link."));
    } else {
      sections.add(section);
    }
    if (who !== "anyone" && who !== "returning") {
      issues.push(issue(`${path}.who`, "invalid_link_audience", "Choose anyone or returning visitors for this link."));
    }
  }
  return issues;
}

function validateAds(ads: unknown): DynIssue[] {
  if (!isRecord(ads)) return [issue("ads", "invalid_ads", "Enter ad tracking settings as an object.")];
  if (!Object.hasOwn(ads, "extra_click_ids")) return [];
  const extras = ads.extra_click_ids;
  const path = "ads.extra_click_ids";
  if (!Array.isArray(extras)) return [issue(path, "invalid_click_ids", "Enter extra click id names as a list.")];
  if (extras.length > 10) return [issue(path, "too_many_click_ids", "Use up to 10 extra click id names.")];

  const issues: DynIssue[] = [];
  const names = new Set<string>();
  for (const [index, name] of extras.entries()) {
    const field = `${path}[${index}]`;
    if (typeof name !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(name)) {
      issues.push(issue(field, "invalid_click_id", "Use 1 to 40 letters, numbers or underscores for a click id name."));
      continue;
    }
    // Picker ids are lowercase, while the URL parameter keeps its original spelling.
    const normalized = name.toLowerCase();
    if (normalized.startsWith("utm_") || builtInClickIds.has(normalized)) {
      issues.push(issue(field, "reserved_click_id", "This parameter is already tracked. Choose another click id name."));
    } else if (names.has(normalized)) {
      issues.push(issue(field, "duplicate_click_id", "Give each extra click id a different name, even when capitalized differently."));
    }
    names.add(normalized);
  }
  return issues;
}

function validateSettings(value: unknown): DynIssue[] {
  if (!isRecord(value)) return [issue("", "invalid_flow", "Enter Flow settings as an object.")];
  const issues: DynIssue[] = [];
  for (const key of Object.keys(value)) {
    if (!settingKeys.has(key)) issues.push(issue(key, "unknown_flow_setting", "Remove this unrecognized Flow setting."));
  }
  if (value.v !== 1) issues.push(issue("v", "invalid_version", "Use version 1 for Flow settings."));
  if (Object.hasOwn(value, "remember")) {
    const days = isRecord(value.remember) ? value.remember.days : undefined;
    if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 365) {
      issues.push(issue("remember.days", "invalid_remember_days", "Choose a whole number from 1 to 365 days to remember progress."));
    }
  }
  if (Object.hasOwn(value, "links")) issues.push(...validateLinks(value.links));
  if (Object.hasOwn(value, "ads")) issues.push(...validateAds(value.ads));
  if (Object.hasOwn(value, "codes") && value.codes !== true) {
    issues.push(issue("codes", "invalid_codes", "Set link codes to true to apply them, or leave this setting out."));
  }
  if (Object.hasOwn(value, "test_all") && value.test_all !== true) {
    issues.push(issue("test_all", "invalid_test_all", "Set test visits to true to mark every visit, or leave this setting out."));
  }
  return issues;
}

function isL12Settings(value: unknown): value is L12Settings {
  return validateSettings(value).length === 0;
}

export const flowArea: DynQuoteAreaDef = {
  lane: "l12",
  area: L12_AREA,
  packs: ["l12"],
  validate: validateSettings,
  project(value) {
    if (!isL12Settings(value)) return undefined;
    // Saving Flow enables visit facts even when every optional setting is off.
    const projected: L12Settings = { v: 1 };
    if (value.remember) projected.remember = { days: value.remember.days };
    if (value.links?.length) projected.links = value.links.map(({ id, section, who }) => ({ id, section, who }));
    if (value.ads) {
      // The presence of ads enables the built-in ids even when there are no extras.
      const extras = value.ads.extra_click_ids;
      projected.ads = extras?.length ? { extra_click_ids: extras } : {};
    }
    if (value.codes) projected.codes = true;
    if (value.test_all) projected.test_all = true;
    return projected;
  },
};

export function registerL12Area(): void {
  registerDynQuoteArea(flowArea);
}

export async function readL12SettingsRow(db: D1Database, quoteId: number): Promise<{ settings: L12Settings; json: string } | undefined> {
  try {
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, L12_AREA).first<{ json: string }>();
    if (row) {
      const value: unknown = JSON.parse(row.json);
      if (isL12Settings(value)) return { settings: value, json: row.json };
    }
  } catch {
    // Older databases can lack the table, and a damaged row must leave Flow off.
  }
  return undefined;
}

export async function readL12Settings(db: D1Database, quoteId: number): Promise<L12Settings> {
  return (await readL12SettingsRow(db, quoteId))?.settings ?? { v: 1 };
}
