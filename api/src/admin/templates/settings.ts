// Admin Settings template — T32 [B11] Settings port (per-site) +
// T15 full parity restore.
// settingsPage — required Site selector + per-site editor laid out in a
// tabbed layout (settings-tabs / tab-* panels). It edits the 12 canonical
// site_settings keys (site_name, logo_media_id, tagline, site_description,
// brand_tokens_json, robots_txt_content, ads_txt_content, custom_head_html,
// custom_footer_html, newsletter_settings_json, contact_email, privacy_email)
// plus two T15 parity keys persisted through the same arbitrary-key PATCH
// route: items_per_page (listing page size) and site_logo_url (uploaded
// logo URL).
//
// T15 parity additions vs the legacy reference:
//   * Site Logo card carries BOTH a file upload (logoFileInput ->
//     POST /admin/media multipart `file` -> sets the hidden site_logo_url)
//     AND the existing AI-logo panel (ai-logo-panel / ai-logo-generate ->
//     POST /api/admin/ai/logo).
//   * an items_per_page number control.
//   * a settings-tabs / tab-* tabbed layout grouping the legacy cards.
//   * the Newsletter card uses structured fields (newsletter_enabled +
//     newsletter_provider) instead of a raw newsletter_settings_json
//     textarea; the submit script composes those into the canonical
//     newsletter_settings_json JSON value (a hidden input keeps the raw
//     JSON for round-trip).
//
// Saving sends PATCH /api/admin/settings with {site_id, updates:{key:value}}
// (the T24 wire shape) and the handler bumps sites.settings_version
// atomically. Brand text comes from adminLayout (KoDigital CMS); no legacy
// brand strings are emitted from this template.

import { adminLayout, escapeHtml, mobileMenuButton } from "./layout";
import { builderStyles, editorFontFaces } from "../leadgen/builder-design";
import { formStyles } from "../leadgen/builder-form";
import { PICK_SCRIPT } from "../leadgen/quotes-tabs/shared";
import { SAVE_FETCH } from "../leadgen/save-fetch";
import { mediaUrl } from "../../public/view-models/media-url";
import { brandGlyphSvg, resolveBrandGlyphKey } from "../../public/templates/icons";
import { PLACEHOLDER_SAVE_ERROR } from "../../ai/site-audience";

export interface SiteOption {
  settings_version?: number;
  id: string;
  name?: string;
}

export type SettingsValueMap = { [key: string]: string | number | null | undefined };

export interface SettingsBranding {
  userEmail?: string;
  conversionsUiEnabled?: boolean;
}

export const SETTING_KEYS: ReadonlyArray<string> = [
  "site_name",
  "logo_media_id",
  "tagline",
  "site_description",
  "brand_tokens_json",
  "robots_txt_content",
  "ads_txt_content",
  "custom_head_html",
  "custom_footer_html",
  "newsletter_settings_json",
  "contact_email",
  "privacy_email",
];

// X06: the values map key that carries the Audience field's placeholder (the
// audience AI would use when the site has none of its own — see
// data.listAdminSettings). Never a site_settings key: the save allow-list
// refuses it.
export const AUDIENCE_DEFAULT_HINT_KEY = "audience_default_hint";

// X06: Site Description best length; the counter turns amber past it.
const SITE_DESCRIPTION_BEST_MAX = 160;

// T15 parity keys (items_per_page, site_logo_url) are persisted alongside
// the 12 canonical keys via the same arbitrary-key PATCH route. They are
// kept OUT of SETTING_KEYS so the canonical-key contract (handler +
// round-trip tests) is unchanged; the submit script lists them explicitly.
// X14: favicon_media_id (the Tab icon) follows the same pattern.

const NEWSLETTER_PROVIDERS: ReadonlyArray<[string, string]> = [
  ["", "None"],
  ["mailchimp", "Mailchimp"],
  ["convertkit", "ConvertKit"],
  ["buttondown", "Buttondown"],
  ["substack", "Substack"],
  ["custom", "Custom"],
];

// T26: per-provider connection fields. Choosing a provider reveals exactly its
// own field group (data-newsletter-provider); the submit script composes the
// visible provider's values into newsletter_settings_json.config so the public
// form posts to that provider's real hosted-form action. Keys MUST match the
// reader in buildNewsletterForm (public/templates/components.ts).
interface NewsletterProviderField {
  key: string;
  label: string;
  placeholder: string;
}
const NEWSLETTER_PROVIDER_FIELDS: ReadonlyArray<[string, ReadonlyArray<NewsletterProviderField>]> = [
  ["mailchimp", [
    { key: "server", label: "Data center", placeholder: "us1" },
    { key: "account", label: "Account ID (u)", placeholder: "9e1f…" },
    { key: "list_id", label: "Audience / List ID", placeholder: "a1b2c3d4e5" },
  ]],
  ["convertkit", [
    { key: "form_id", label: "Form ID", placeholder: "1234567" },
  ]],
  ["buttondown", [
    { key: "username", label: "Username", placeholder: "your-newsletter" },
  ]],
  ["substack", [
    { key: "handle", label: "Publication handle", placeholder: "yourpub" },
  ]],
  ["custom", [
    { key: "action", label: "Form action URL (https)", placeholder: "https://…" },
    { key: "email_field", label: "Email field name", placeholder: "email" },
  ]],
];

// T24: curated style keywords for the operator-directed AI logo panel. The
// first option is empty so "no style preference" stays the default (the request
// then omits `style` and the prompt is undirected).
const LOGO_STYLE_OPTIONS: ReadonlyArray<[string, string]> = [
  ["", "Default"],
  ["minimalist", "Minimalist"],
  ["modern", "Modern"],
  ["geometric", "Geometric"],
  ["vintage", "Vintage"],
  ["playful", "Playful"],
  ["elegant", "Elegant"],
];

// T28: social-media profile URL fields. Keys MUST match SOCIAL_PLATFORMS in
// public/templates/components.ts + ALLOWED_SETTINGS_KEYS; a non-empty https
// value renders as a link in the public site footer.
interface SocialLinkField {
  key: string;
  label: string;
  placeholder: string;
}

const SOCIAL_LINK_FIELDS: ReadonlyArray<SocialLinkField> = [
  { key: "social_twitter_url", label: "Twitter / X URL", placeholder: "https://twitter.com/yourhandle" },
  { key: "social_facebook_url", label: "Facebook URL", placeholder: "https://facebook.com/yourpage" },
  { key: "social_instagram_url", label: "Instagram URL", placeholder: "https://instagram.com/yourhandle" },
  { key: "social_linkedin_url", label: "LinkedIn URL", placeholder: "https://linkedin.com/company/yourcompany" },
  { key: "social_youtube_url", label: "YouTube URL", placeholder: "https://youtube.com/@yourchannel" },
];

interface NewsletterConfig {
  enabled: boolean;
  provider: string;
  config: { [key: string]: string };
}

function settingValue(values: SettingsValueMap, key: string): string {
  const raw = values[key];
  return raw === undefined || raw === null ? "" : String(raw);
}

// Parse the stored newsletter_settings_json into the structured fields.
// Corrupt / non-JSON values fall back to disabled + no provider (the raw
// value is still preserved in the hidden input for round-trip).
function parseNewsletter(raw: string): NewsletterConfig {
  if (raw.length === 0) {
    return { enabled: false, provider: "", config: {} };
  }
  try {
    const parsed = JSON.parse(raw) as { enabled?: unknown; provider?: unknown; config?: unknown };
    const config: { [key: string]: string } = {};
    if (parsed.config !== null && typeof parsed.config === "object" && !Array.isArray(parsed.config)) {
      for (const [k, v] of Object.entries(parsed.config as Record<string, unknown>)) {
        if (typeof v === "string") config[k] = v;
      }
    }
    return {
      enabled: parsed.enabled === true || parsed.enabled === "true",
      provider: typeof parsed.provider === "string" ? parsed.provider : "",
      config,
    };
  } catch {
    return { enabled: false, provider: "", config: {} };
  }
}

function renderSiteOptions(sites: ReadonlyArray<SiteOption>, selected?: string | null): string {
  const blank = `<option value="">Select a site</option>`;
  const opts = sites.map(function (s: SiteOption): string {
    const sel = (selected ?? "") === s.id ? " selected" : "";
    return `<option value="${escapeHtml(s.id)}"${sel}>${escapeHtml(s.name ?? s.id)}</option>`;
  }).join("");
  return blank + opts;
}

function renderSiteSelector(sites: ReadonlyArray<SiteOption>, selectedSiteId?: string | null): string {
  const site = sites.find(s => s.id === selectedSiteId);
  return `<div class="toolbar">
  <div class="toolbar-filters">
    <label for="filter-site" class="form-label">Site</label>
    <select id="filter-site" name="site_id" class="form-select" data-filter="site" required aria-required="true" data-personal-list title="${escapeHtml(site?.name ?? site?.id ?? "Select a site")}">
      ${renderSiteOptions(sites, selectedSiteId)}
    </select>
    <small id="filter-site-hint" class="form-hint">Only this site changes.</small>
  </div>
  <div class="form-group" role="group" aria-labelledby="clear-site-cache-label">
    <span id="clear-site-cache-label" class="form-label">Public page cache</span>
    <button type="button" id="clear-site-cache" class="btn btn-secondary"${selectedSiteId ? "" : " disabled"}>Clear site</button>
    <p id="clear-site-cache-status" class="form-status" role="status"></p>
  </div>
</div>`;
}

// Keep qualifiers and dimensions visible alongside the field name.
function fieldName(label: string): string {
  return escapeHtml(label)
    .replace(/^Ad Manager /, '<span class="field-detail">Ad Manager</span> ')
    .replace(/ (\([^)]+\)|on public pages|for logged-in users)$/, ' <span class="field-detail">$1</span>');
}

function renderTextField(key: string, label: string, value: string, hint?: string): string {
  const safeKey = escapeHtml(key);
  const hintHtml = hint ? `<small class="form-hint">${escapeHtml(hint)}</small>` : "";
  return `<div class="form-group" data-setting-key="${safeKey}">
    <label for="setting-${safeKey}" class="form-label">${fieldName(label)}</label>
    <input id="setting-${safeKey}" name="${safeKey}" type="text" class="form-input" data-field="setting_value" data-key="${safeKey}" value="${escapeHtml(value)}" />
    ${hintHtml}
  </div>`;
}

function renderTextareaField(
  key: string,
  label: string,
  value: string,
  rows: number,
  hint?: string,
  mono?: boolean,
): string {
  const safeKey = escapeHtml(key);
  const cls = mono === true ? "form-textarea form-textarea--mono" : "form-textarea";
  const hintHtml = hint ? `<small class="form-hint">${escapeHtml(hint)}</small>` : "";
  return `<div class="form-group" data-setting-key="${safeKey}">
    <label for="setting-${safeKey}" class="form-label">${escapeHtml(label)}</label>
    <textarea id="setting-${safeKey}" name="${safeKey}" rows="${rows}" class="${cls}" data-field="setting_value" data-key="${safeKey}">${escapeHtml(value)}</textarea>
    ${hintHtml}
  </div>`;
}

function renderCard(title: string, body: string): string {
  return `<div class="card">
    <div class="card-header"><h3 class="card-title">${escapeHtml(title)}</h3></div>
    ${body}
  </div>`;
}

// X06: the "{{…}}" refusal line under a site-text field (filled by the
// settings script on save).
function renderPlaceholderError(key: string): string {
  const safeKey = escapeHtml(key);
  return `<p id="setting-error-${safeKey}" class="form-error" data-error-for="${safeKey}" role="alert" hidden></p>`;
}

function counterText(key: string, length: number): string {
  return key === "site_description"
    ? `${length} / ${SITE_DESCRIPTION_BEST_MAX}`
    : `${length} characters`;
}

// X06: "Site Name" — the plain text field plus the "{{…}}" refusal line.
function renderSiteNameField(values: SettingsValueMap): string {
  const value = settingValue(values, "site_name");
  return `<div class="form-group" data-setting-key="site_name">
    <label for="setting-site_name" class="form-label">Site Name</label>
    <input id="setting-site_name" name="site_name" type="text" class="form-input" data-field="setting_value" data-key="site_name" value="${escapeHtml(value)}" />
    ${renderPlaceholderError("site_name")}
  </div>`;
}

// X06: "Audience" — who the site writes for. Empty shows the audience AI
// would use as the placeholder; it is not saved until the operator types one.
function renderAudienceField(values: SettingsValueMap): string {
  const value = settingValue(values, "audience");
  const hint = settingValue(values, AUDIENCE_DEFAULT_HINT_KEY);
  const placeholder = hint.length > 0 ? ` placeholder="${escapeHtml(hint)}"` : "";
  return `<div class="form-group" data-setting-key="audience">
    <label for="setting-audience" class="form-label">Audience</label>
    <input id="setting-audience" name="audience" type="text" class="form-input" data-field="setting_value" data-key="audience" maxlength="200" value="${escapeHtml(value)}"${placeholder} />
    <small class="form-hint">AI writes for these readers.</small>
    ${renderPlaceholderError("audience")}
  </div>`;
}

// X06: Tagline / Site Description — label row with "✨ Write with AI", the
// field, the "{{…}}" refusal line, help text and the length counter.
function renderAiTextField(
  key: "tagline" | "site_description",
  label: string,
  value: string,
  hint?: string,
): string {
  const control = key === "site_description"
    ? `<textarea id="setting-${key}" name="${key}" rows="3" class="form-textarea" data-field="setting_value" data-key="${key}">${escapeHtml(value)}</textarea>`
    : `<input id="setting-${key}" name="${key}" type="text" class="form-input" data-field="setting_value" data-key="${key}" value="${escapeHtml(value)}" />`;
  const hintHtml = hint ? `<small class="form-hint">${escapeHtml(hint)}</small>` : "";
  const over = key === "site_description" && value.length > SITE_DESCRIPTION_BEST_MAX;
  return `<div class="form-group" data-setting-key="${key}">
    <div class="form-label-row">
      <label for="setting-${key}" class="form-label">${escapeHtml(label)}</label>
      <button type="button" id="ai-write-${key}" class="btn btn-secondary btn-sm ai-write-btn" data-ai-write="${key}">✨ Write with AI</button>
    </div>
    ${control}
    ${renderPlaceholderError(key)}
    ${hintHtml}
    <div id="setting-counter-${key}" class="char-counter${over ? " is-over" : ""}" data-counter-for="${key}" aria-live="polite">${counterText(key, value.length)}</div>
  </div>`;
}

function renderSiteInformationCard(values: SettingsValueMap): string {
  return renderCard(
    "Site Information",
    renderSiteNameField(values) +
      renderAudienceField(values) +
      renderAiTextField("tagline", "Tagline", settingValue(values, "tagline")) +
      renderAiTextField(
        "site_description",
        "Site Description",
        settingValue(values, "site_description"),
        "Aim for 120–160 characters for search and sharing.",
      ) +
      renderTextField(
        "contact_email",
        "Contact Email",
        settingValue(values, "contact_email"),
        "Shown on the contact page.",
      ) +
      renderTextField(
        "privacy_email",
        "Privacy Email",
        settingValue(values, "privacy_email"),
        "Shown on privacy and legal pages.",
      ),
  );
}

// T15: Display preferences — items_per_page listing page size.
function renderDisplayCard(values: SettingsValueMap): string {
  const value = settingValue(values, "items_per_page");
  return renderCard(
    "Display",
    `<div class="form-group" data-setting-key="items_per_page">
      <label for="setting-items_per_page" class="form-label">Items per page</label>
      <input id="setting-items_per_page" name="items_per_page" type="number" min="1" max="100" step="1" class="form-input" data-field="setting_value" data-key="items_per_page" value="${escapeHtml(value)}" placeholder="10" />
      <small class="form-hint">Applies to article lists and categories.</small>
    </div>`,
  );
}

// T28: Social Links card — one URL field per platform. The values are
// persisted through the same arbitrary-key PATCH route (the submit script
// lists the keys); the public footer renders any non-empty https value.
function renderSocialLinkField(field: SocialLinkField, values: SettingsValueMap): string {
  const safeKey = escapeHtml(field.key);
  const value = settingValue(values, field.key);
  return `<div class="form-group" data-setting-key="${safeKey}">
    <label for="setting-${safeKey}" class="form-label">${escapeHtml(field.label)}</label>
    <input id="setting-${safeKey}" name="${safeKey}" type="url" class="form-input" data-field="setting_value" data-key="${safeKey}" value="${escapeHtml(value)}" placeholder="${escapeHtml(field.placeholder)}" />
  </div>`;
}

function renderSocialLinksCard(values: SettingsValueMap): string {
  const fields = SOCIAL_LINK_FIELDS.map(function (f: SocialLinkField): string {
    return renderSocialLinkField(f, values);
  }).join("");
  const hint = `<p class="form-hint">These links appear in the footer.</p>`;
  return renderCard("Social Links", hint + fields);
}

// rescue-6 (agent-readiness M6): official profile links -> Organization sameAs
// on the public home, so AI engines can confirm which entity this brand is.
// Only real, verified links help (a wrong link weakens recognition more than
// none); the public emitter accepts only http(s) URLs.
function renderEntityProfilesCard(values: SettingsValueMap): string {
  return renderCard(
    "Brand Identity",
    renderTextareaField(
      "org_same_as",
      "Official profile links",
      settingValue(values, "org_same_as"),
      5,
      "Enter one verified profile link per line.",
    ),
  );
}

// X14: a stored media reference is usable as a picture address only when it
// resolves to a same-origin /media/ path. A number id (an older AI-logo client
// wrote one) is fine: /media/<id> is served, as on the public site.
function storedMediaPath(ref: string): string | null {
  const key = ref.trim();
  if (key.length === 0) return null;
  const url = mediaUrl(key);
  return url !== null && url.startsWith("/media/") ? url : null;
}

// X14: the logo the setup step makes with AI lives under ai/<site>/logo/ and
// is NOT shown on public pages (owner rule; same pattern as uploadedLogoUrl in
// public/templates/components.ts).
const AI_SETUP_LOGO_PATH = /^\/media\/ai\/[^/]+\/logo\//;

// X14: the Logo preview reads logo_media_id first (the key the public site
// reads, and the only one set by "Generate with AI"), falling back to the old
// duplicate site_logo_url.
function logoPreviewUrl(values: SettingsValueMap): string {
  const fromMediaId = storedMediaPath(settingValue(values, "logo_media_id"));
  return fromMediaId !== null ? fromMediaId : settingValue(values, "site_logo_url");
}

function renderSiteLogoCard(values: SettingsValueMap): string {
  const logoUrl = settingValue(values, "site_logo_url");
  const previewUrl = logoPreviewUrl(values);
  const previewImg = previewUrl
    ? `<img src="${escapeHtml(previewUrl)}" alt="Current logo" />`
    : "";
  const isAiLogo = AI_SETUP_LOGO_PATH.test(previewUrl);
  const aiNote = `<small id="logo-ai-note" class="form-help"${isAiLogo ? "" : " hidden"}>AI made this logo. Visitors see the badge until you upload one.</small>`;
  // T15: file upload (logoFileInput -> POST /admin/media -> site_logo_url).
  const fileUpload = `<div class="form-group" data-setting-key="site_logo_url">
    <label class="form-label" for="logoFileInput">Upload logo</label>
    <input id="logoFileInput" type="file" accept="image/*" class="form-input" />
    <label class="btn btn-secondary" for="logoFileInput">Choose logo</label>
    <input type="hidden" id="setting-site_logo_url" name="site_logo_url" data-field="setting_value" data-key="site_logo_url" value="${escapeHtml(logoUrl)}" />
    <p id="logo-upload-status" class="form-status" role="status" aria-live="polite"></p>
    <div id="logo-upload-preview" class="site-logo-preview" aria-hidden="false">${previewImg}</div>
    ${aiNote}
    <small class="form-hint">Uploads go to the media library.</small>
  </div>`;
  // T24: operator-directed AI logo panel. The operator describes the logo and
  // picks a style + color scheme; "Generate with AI" POSTs a LogoRequest
  // ({prompt, style, colorScheme}) to /api/admin/ai/logo, which regenerates and
  // applies a directed mark. (Was: a single button POSTing only {site_id}.)
  const styleOpts = LOGO_STYLE_OPTIONS.map(function (pair: [string, string]): string {
    return `<option value="${escapeHtml(pair[0])}">${escapeHtml(pair[1])}</option>`;
  }).join("");
  const aiPanel = `<div class="ai-logo-panel" data-panel="ai-logo">
    <p class="form-hint">The new logo replaces the current one.</p>
    <div class="form-group" data-setting-key="ai_logo_prompt">
      <label class="form-label" for="ai-logo-prompt">Describe the logo</label>
      <textarea id="ai-logo-prompt" class="form-textarea" rows="3" placeholder="e.g. a minimalist mountain peak inside a circle"></textarea>
    </div>
    <div class="form-group" data-setting-key="ai_logo_style">
      <label class="form-label" for="ai-logo-style">Style</label>
      <select id="ai-logo-style" class="form-select">${styleOpts}</select>
    </div>
    <div class="form-group" data-setting-key="ai_logo_colors">
      <label class="form-label" for="ai-logo-colors">Color scheme</label>
      <input id="ai-logo-colors" type="text" class="form-input" placeholder="e.g. deep blue and gold" />
    </div>
    <div class="form-actions">
      <button type="button" id="ai-logo-generate" class="btn btn-secondary" data-action="generate-logo">Generate with AI</button>
    </div>
    <p id="ai-logo-status" class="form-status" role="status" aria-live="polite"></p>
    <div id="ai-logo-preview" class="ai-logo-preview" aria-hidden="false"></div>
  </div>`;
  return renderCard(
    "Site Logo",
    renderTextField(
      "logo_media_id",
      "Logo Media ID",
      settingValue(values, "logo_media_id"),
      "Media library id of the logo image.",
    ) + fileUpload + aiPanel,
  );
}

// X14: "Tab icon" (favicon_media_id) — the small picture in the browser tab
// and on phone home screens. Uploads through the same POST /admin/media call
// as the logo; the returned storage_key goes into the hidden input saved with
// the other settings. With none set the preview shows the site's badge (the
// same teal badge + glyph the public header uses).
// Code-owned copy (no operator input), so it is emitted as-is.
const FAVICON_HELP =
  "Tabs and home screens use a square ≥180×180 px or the badge.";
const FAVICON_SQUARE_NOTE = "This image will fit inside a square.";

function renderTabIconCard(values: SettingsValueMap): string {
  const faviconId = settingValue(values, "favicon_media_id");
  const faviconUrl = storedMediaPath(faviconId);
  const glyphKey = resolveBrandGlyphKey(
    `${settingValue(values, "site_name")} ${settingValue(values, "tagline")}`,
  );
  const img = faviconUrl !== null
    ? `<img id="favicon-preview-img" src="${escapeHtml(faviconUrl)}" alt="Current tab icon" />`
    : `<img id="favicon-preview-img" alt="Current tab icon" hidden />`;
  const badge = `<span id="favicon-preview-badge" class="favicon-badge" aria-hidden="true"${faviconUrl !== null ? " hidden" : ""}>${brandGlyphSvg(glyphKey, 20)}</span>`;
  return renderCard(
    "Tab icon",
    `<div class="form-group" data-setting-key="favicon_media_id">
    <label class="form-label" for="faviconFileInput">Tab icon</label>
    <div class="favicon-field">
      <div id="favicon-preview" class="favicon-preview">${img}${badge}</div>
      <div class="favicon-controls">
        <input id="faviconFileInput" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" class="form-input" />
        <label class="btn btn-secondary" for="faviconFileInput">Choose tab icon</label>
        <button type="button" id="favicon-remove" class="btn btn-secondary btn-sm"${faviconUrl !== null ? "" : " hidden"}>Remove</button>
      </div>
    </div>
    <input type="hidden" id="setting-favicon_media_id" name="favicon_media_id" data-field="setting_value" data-key="favicon_media_id" value="${escapeHtml(faviconId)}" />
    <p id="favicon-upload-status" class="form-status" role="status" aria-live="polite"></p>
    <small id="favicon-square-note" class="form-help" hidden>${FAVICON_SQUARE_NOTE}</small>
    <small class="form-help">${FAVICON_HELP}</small>
  </div>`,
  );
}

function renderAdsTxtCard(values: SettingsValueMap): string {
  return renderCard(
    "ads.txt",
    renderTextareaField(
      "ads_txt_content",
      "ads.txt Content",
      settingValue(values, "ads_txt_content"),
      8,
      "Enter one authorized seller per line.",
      true,
    ),
  );
}

// T22: Ad-network configuration card. Ported from the reference Ads tab, but
// every name/data-key is bound to the keys the public renderer + allow-list
// actually read (public/ads.ts parseAdsConfig + settings/custom-html.ts
// ALLOWED_SETTINGS_KEYS): ads_enabled, ad_provider ("adsense"|"none"),
// adsense_publisher_id, ad_unit_leaderboard/in_feed/rect, the integer
// ad_in_content_position, ad_lazy_load + ad_lazy_load_margin (string e.g.
// "200px"), ad_disable_logged_in, ad_excluded_pages. Booleans are persisted as
// "1"/"" (parseBool reads "1"/"true"/"yes"/"on"). Without this UI the renderer
// reads keys that no surface can set, so ads can never be turned on.
function renderAdCheckbox(
  key: string,
  label: string,
  value: string,
  hint?: string,
): string {
  const safeKey = escapeHtml(key);
  const checked = value === "1" || value === "true" ? " checked" : "";
  const hintHtml = hint ? `<small class="form-hint">${escapeHtml(hint)}</small>` : "";
  return `<div class="form-group" data-setting-key="${safeKey}">
      <label class="form-check">
        <input type="checkbox" id="setting-${safeKey}" name="${safeKey}" data-field="setting_checkbox" data-key="${safeKey}"${checked} />
        <span>${fieldName(label)}</span>
      </label>
      ${hintHtml}
    </div>`;
}

const AD_PROVIDER_OPTIONS: ReadonlyArray<[string, string]> = [
  ["none", "None (ads off)"],
  ["adsense", "Google AdSense"],
  ["gam", "Google Ad Manager (GPT / AdX)"],
];

const AD_LOAD_TIMING_OPTIONS: ReadonlyArray<[string, string]> = [
  ["after_content", "After page content (faster)"],
  ["legacy", "Old timing"],
];

// In-content slot anchor is an integer paragraph index (parseIntOr in ads.ts);
// the reference's "after-paragraph-N" strings are mapped to the integer N.
const AD_IN_CONTENT_POSITION_OPTIONS: ReadonlyArray<[string, string]> = [
  ["3", "After 3rd paragraph"],
  ["5", "After 5th paragraph"],
  ["7", "After 7th paragraph"],
];

function renderAdSelect(
  key: string,
  label: string,
  options: ReadonlyArray<[string, string]>,
  value: string,
  hint?: string,
): string {
  const safeKey = escapeHtml(key);
  const opts = options.map(function (pair: [string, string]): string {
    const sel = value === pair[0] ? " selected" : "";
    return `<option value="${escapeHtml(pair[0])}"${sel}>${escapeHtml(pair[1])}</option>`;
  }).join("");
  const hintHtml = hint ? `<small class="form-hint">${escapeHtml(hint)}</small>` : "";
  return `<div class="form-group" data-setting-key="${safeKey}">
    <label for="setting-${safeKey}" class="form-label">${escapeHtml(label)}</label>
    <select id="setting-${safeKey}" name="${safeKey}" class="form-select" data-field="setting_value" data-key="${safeKey}">${opts}</select>
    ${hintHtml}
  </div>`;
}

function renderAdConfigCard(values: SettingsValueMap): string {
  // Default the in-content position select to the contract default (3) when unset.
  const positionRaw = settingValue(values, "ad_in_content_position");
  const positionValue = positionRaw.length > 0 ? positionRaw : "3";
  // Default the provider select to "none" when unset.
  const providerRaw = settingValue(values, "ad_provider");
  const providerValue = providerRaw.length > 0 ? providerRaw : "none";
  const body =
    renderAdCheckbox(
      "ads_enabled",
      "Enable advertisements on public pages",
      settingValue(values, "ads_enabled"),
    ) +
    renderAdSelect(
      "ad_provider",
      "Ad Network Provider",
      AD_PROVIDER_OPTIONS,
      providerValue,
      "Add the publisher ID or network code below.",
    ) +
    renderAdSelect(
      "ads_load_timing",
      "Ad load timing",
      AD_LOAD_TIMING_OPTIONS,
      settingValue(values, "ads_load_timing") === "legacy" ? "legacy" : "after_content",
    ) +
    renderTextField(
      "adsense_publisher_id",
      "AdSense Publisher ID",
      settingValue(values, "adsense_publisher_id"),
      'Starts with "ca-pub-".',
    ) +
    renderTextField(
      "ad_unit_leaderboard",
      "Leaderboard Unit ID (970×90)",
      settingValue(values, "ad_unit_leaderboard"),
      "Leave blank for automatic header ads.",
    ) +
    renderTextField(
      "ad_unit_in_feed",
      "In-Feed Unit ID (728×90)",
      settingValue(values, "ad_unit_in_feed"),
      "Leave blank for automatic feed ads.",
    ) +
    renderTextField(
      "ad_unit_rect",
      "Rectangle Unit ID (300×250)",
      settingValue(values, "ad_unit_rect"),
      "Leave blank for automatic article ads.",
    ) +
    renderTextField(
      "gam_network_code",
      "Ad Manager Network Code",
      settingValue(values, "gam_network_code"),
      "Use the number before the unit name.",
    ) +
    renderTextField(
      "gam_unit_leaderboard",
      "Ad Manager Leaderboard Unit (970x90)",
      settingValue(values, "gam_unit_leaderboard"),
      "Enter the home header unit name or full path.",
    ) +
    renderTextField(
      "gam_unit_in_feed",
      "Ad Manager In-Feed Unit (728x90)",
      settingValue(values, "gam_unit_in_feed"),
      "Shown in the home feed.",
    ) +
    renderTextField(
      "gam_unit_rect",
      "Ad Manager Rectangle Unit (300x250)",
      settingValue(values, "gam_unit_rect"),
      "Shown in the article sidebar.",
    ) +
    renderTextField(
      "gam_unit_in_content",
      "Ad Manager In-Content Unit (300x250)",
      settingValue(values, "gam_unit_in_content"),
      "Use a different unit from the sidebar or leave blank.",
    ) +
    renderAdCheckbox(
      "ad_sticky_enabled",
      "Sticky anchor ad (bottom of screen)",
      settingValue(values, "ad_sticky_enabled"),
      "Only available with Google Ad Manager.",
    ) +
    renderTextField(
      "gam_unit_anchor",
      "Sticky / Anchor Unit",
      settingValue(values, "gam_unit_anchor"),
      "Required for sticky ads.",
    ) +
    renderTextField(
      "ad_refresh_seconds",
      "Ad Refresh Rate (seconds)",
      settingValue(values, "ad_refresh_seconds"),
      "Use at least 30 seconds or 0 to stop refreshing.",
    ) +
    renderAdSelect(
      "ad_in_content_position",
      "In-Content Ad Position",
      AD_IN_CONTENT_POSITION_OPTIONS,
      positionValue,
      "Ads appear after this paragraph.",
    ) +
    renderAdCheckbox(
      "ad_lazy_load",
      "Lazy-load below-fold ads",
      settingValue(values, "ad_lazy_load"),
      "Load ads as readers approach them.",
    ) +
    renderTextField(
      "ad_lazy_load_margin",
      "Lazy Load Margin",
      settingValue(values, "ad_lazy_load_margin"),
      'Start loading this far ahead, e.g. "200px".',
    ) +
    renderAdCheckbox(
      "ad_disable_logged_in",
      "Disable ads for logged-in users",
      settingValue(values, "ad_disable_logged_in"),
    ) +
    renderTextareaField(
      "ad_excluded_pages",
      "Excluded Pages",
      settingValue(values, "ad_excluded_pages"),
      3,
      "Separate page paths with commas or line breaks.",
    );
  return renderCard("Ad Configuration", body);
}

function renderRobotsTxtCard(values: SettingsValueMap): string {
  return renderCard(
    "robots.txt",
    renderTextareaField(
      "robots_txt_content",
      "robots.txt Content",
      settingValue(values, "robots_txt_content"),
      8,
      "Use {{DOMAIN}} for the site domain.",
      true,
    ),
  );
}

// T25: friendly brand pickers instead of a raw brand_tokens_json textarea.
// The operator picks brand-family colors + fonts; the submit script composes
// them into brand_tokens_json (consumed by public/assets/public-css.ts via
// renderLayout's renderBrandTokensStyle). Per BCL-047 the per-site tokens
// OVERRIDE ONLY the brand family — primary/accent/background/text + heading/
// body fonts; every OTHER --tw-* token (sizes, radius, shadow, ink, rules,
// derived brand shades) stays the design-contract.md contract (E6). The
// contract defaults below MUST mirror public-css.ts; a value equal to the
// default composes to NO key, so that token stays the contract.
interface BrandColorField {
  key: string;
  id: string;
  label: string;
  def: string;
}

const BRAND_COLOR_FIELDS: ReadonlyArray<BrandColorField> = [
  { key: "tw-brand", id: "brand-color-primary", label: "Primary color", def: "#1ba8c8" },
  { key: "tw-accent", id: "brand-color-accent", label: "Accent color", def: "#f0a830" },
  { key: "tw-bg", id: "brand-color-background", label: "Background color", def: "#ffffff" },
  { key: "tw-text", id: "brand-color-text", label: "Text color", def: "#2a2f38" },
];

interface BrandFontField {
  key: string;
  id: string;
  label: string;
}

const BRAND_FONT_FIELDS: ReadonlyArray<BrandFontField> = [
  { key: "tw-font-display", id: "brand-font-heading", label: "Heading font" },
  { key: "tw-font-sans", id: "brand-font-body", label: "Body font" },
];

// Curated font stacks. The first option ("Theme default") composes to NO
// brand_tokens_json key, so the public --tw-font-* token stays the contract.
const BRAND_FONT_OPTIONS: ReadonlyArray<[string, string]> = [
  ["", "Theme default"],
  [`"Nunito", "Nunito Sans", system-ui`, "Nunito"],
  [`"Nunito Sans", "Inter", system-ui`, "Nunito Sans"],
  [`"Inter", system-ui, sans-serif`, "Inter"],
  [`Georgia, "Times New Roman", serif`, "Georgia"],
  [`"Playfair Display", Georgia, serif`, "Playfair Display"],
  [`system-ui, -apple-system, "Segoe UI", sans-serif`, "System UI"],
];

// Parse the stored brand_tokens_json (string) into a flat string map. Corrupt
// / non-object JSON falls back to {} (the hidden raw field still round-trips
// the original text). Non-string values are dropped — they cannot be a CSS
// token value anyway.
function parseBrandTokens(raw: string): Record<string, string> {
  if (raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

// A brand token may be stored with or without the leading `--` (both forms
// map onto the same CSS custom property in renderBrandTokensStyle).
function brandTokenValue(parsed: Record<string, string>, key: string): string | undefined {
  return parsed[key] ?? parsed["--" + key];
}

// The color picker (<input type="color">) requires a 6-digit hex; fall back to
// the contract default when the stored value is absent or not a simple hex.
function effectiveBrandColor(parsed: Record<string, string>, field: BrandColorField): string {
  const raw = brandTokenValue(parsed, field.key);
  if (typeof raw === "string" && /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw.toLowerCase();
  }
  return field.def;
}

function renderBrandColorPicker(field: BrandColorField, parsed: Record<string, string>): string {
  const value = effectiveBrandColor(parsed, field);
  const id = escapeHtml(field.id);
  const safeKey = escapeHtml(field.key);
  return `<div class="form-group brand-token-field" data-setting-key="${safeKey}">
    <label for="${id}" class="form-label">${escapeHtml(field.label)}</label>
    <input id="${id}" type="color" data-pick-colour data-brand-key="${safeKey}" value="${escapeHtml(value)}" />
  </div>`;
}

function renderBrandFontSelect(field: BrandFontField, parsed: Record<string, string>): string {
  const value = brandTokenValue(parsed, field.key) ?? "";
  const id = escapeHtml(field.id);
  const safeKey = escapeHtml(field.key);
  const known = BRAND_FONT_OPTIONS.some(function (o: [string, string]): boolean {
    return o[0] === value;
  });
  const opts = BRAND_FONT_OPTIONS.map(function (pair: [string, string]): string {
    const sel = pair[0] === value ? " selected" : "";
    return `<option value="${escapeHtml(pair[0])}"${sel}>${escapeHtml(pair[1])}</option>`;
  }).join("");
  // Preserve a custom (non-curated) stored font so it round-trips and stays
  // selected instead of being silently clobbered to the theme default.
  const extra = value.length > 0 && !known
    ? `<option value="${escapeHtml(value)}" selected>${escapeHtml(value)} (custom)</option>`
    : "";
  return `<div class="form-group brand-token-field" data-setting-key="${safeKey}">
    <label for="${id}" class="form-label">${escapeHtml(field.label)}</label>
    <select id="${id}" class="form-select" data-brand-key="${safeKey}">${opts}${extra}</select>
  </div>`;
}

function renderBrandTokensCard(values: SettingsValueMap): string {
  const raw = settingValue(values, "brand_tokens_json");
  const parsed = parseBrandTokens(raw);
  const colors = BRAND_COLOR_FIELDS.map(function (f: BrandColorField): string {
    return renderBrandColorPicker(f, parsed);
  }).join("");
  const fonts = BRAND_FONT_FIELDS.map(function (f: BrandFontField): string {
    return renderBrandFontSelect(f, parsed);
  }).join("");
  const hint = `<p class="form-hint">These colors and fonts override the site theme.</p>`;
  // Hidden raw field preserves UNKNOWN brand_tokens_json keys for round-trip;
  // the submit script composes the pickers over it (no raw JSON editing).
  const hidden = `<input type="hidden" id="setting-brand_tokens_json" name="brand_tokens_json" data-field="setting_value" data-key="brand_tokens_json" value="${escapeHtml(raw)}" />`;
  return renderCard(
    "Brand Tokens",
    hint + `<div class="brand-token-grid">${colors}${fonts}</div>` + hidden,
  );
}

// T15: structured Newsletter fields (enabled + provider) instead of a raw
// newsletter_settings_json textarea. A hidden input keeps the canonical
// newsletter_settings_json value for round-trip; the submit script composes
// the structured fields back into it.
function renderNewsletterCard(values: SettingsValueMap): string {
  const raw = settingValue(values, "newsletter_settings_json");
  const cfg = parseNewsletter(raw);
  const checked = cfg.enabled ? " checked" : "";
  const opts = NEWSLETTER_PROVIDERS.map(function (pair: [string, string]): string {
    const sel = cfg.provider === pair[0] ? " selected" : "";
    return `<option value="${escapeHtml(pair[0])}"${sel}>${escapeHtml(pair[1])}</option>`;
  }).join("");
  // T26: one hidden field group per provider. The reveal script shows only the
  // selected provider's group; only its values prefill from the stored config.
  const providerFields = NEWSLETTER_PROVIDER_FIELDS.map(function (
    entry: [string, ReadonlyArray<NewsletterProviderField>],
  ): string {
    const provider = entry[0];
    const active = cfg.provider === provider;
    const inputs = entry[1]
      .map(function (f: NewsletterProviderField): string {
        const fieldId = `newsletter_cfg_${provider}_${f.key}`;
        const value = active && typeof cfg.config[f.key] === "string" ? cfg.config[f.key] : "";
        return `<div class="form-group">
        <label for="${escapeHtml(fieldId)}" class="form-label">${fieldName(f.label)}</label>
        <input id="${escapeHtml(fieldId)}" type="text" class="form-input" data-newsletter-cfg-key="${escapeHtml(f.key)}" placeholder="${escapeHtml(f.placeholder)}" value="${escapeHtml(value)}" />
      </div>`;
      })
      .join("");
    const hiddenAttr = active ? "" : " hidden";
    return `<div class="newsletter-provider-fields" data-newsletter-provider="${escapeHtml(provider)}"${hiddenAttr}>${inputs}</div>`;
  }).join("");
  const body = `<div class="form-group" data-setting-key="newsletter_enabled">
      <label class="form-check">
        <input type="checkbox" id="newsletter_enabled" name="newsletter_enabled" data-field="newsletter_enabled"${checked} />
        <span>Enabled</span>
      </label>
      <small class="form-hint">Show signup on public pages.</small>
    </div>
    <div class="form-group" data-setting-key="newsletter_provider">
      <label for="newsletter_provider" class="form-label">Provider</label>
      <select id="newsletter_provider" name="newsletter_provider" class="form-select" data-field="newsletter_provider">${opts}</select>
      <small class="form-hint">Sends your newsletter.</small>
    </div>
    ${providerFields}
    <input type="hidden" id="setting-newsletter_settings_json" name="newsletter_settings_json" data-field="setting_value" data-key="newsletter_settings_json" value="${escapeHtml(raw)}" />`;
  return renderCard("Newsletter", body);
}

function renderCustomHtmlCard(values: SettingsValueMap): string {
  return renderCard(
    "Custom HTML",
    renderTextareaField(
      "custom_head_html",
      "Custom Head HTML",
      settingValue(values, "custom_head_html"),
      4,
      "Add fonts or metadata to the page head.",
      true,
    ) +
      renderTextareaField(
        "custom_footer_html",
        "Custom Footer HTML",
        settingValue(values, "custom_footer_html"),
        4,
        "Add widgets before the closing body tag.",
        true,
      ),
  );
}

// T23: analytics_script + ad_header_script editors. Both are allow-listed,
// sanitized (validateScriptField + sanitizeSettingsHtml with allowScript:true),
// and injected into <head> by renderCustomHead (settings/custom-html.ts). The
// keys MUST match SCRIPT_SETTINGS_KEYS. <script> is permitted in these fields
// (unlike custom_head_html); inline event handlers + javascript: URIs are not.
function renderScriptInjectionCard(values: SettingsValueMap): string {
  return renderCard(
    "Analytics & Ad Header Scripts",
    renderTextareaField(
      "analytics_script",
      "Analytics Script",
      settingValue(values, "analytics_script"),
      6,
      "Loads analytics on every public page.",
      true,
    ) +
      renderTextareaField(
        "ad_header_script",
        "Ad Header Script",
        settingValue(values, "ad_header_script"),
        6,
        "Loads the ad network in each page head.",
        true,
      ),
  );
}

// CMP (issue #2): the InMobi Choice consent tag (consent_head_html). Allow-listed
// + sanitized like the other SCRIPT_SETTINGS_KEYS; renderConsentHead emits it
// FIRST in <head> (before gpt.js) so the CMP gates ad personalization. New sites
// are seeded with the operator's tag (site-provisioning/default-settings.ts).
function renderConsentCmpCard(values: SettingsValueMap): string {
  return renderCard(
    "Consent Management (CMP)",
    renderTextareaField(
      "consent_head_html",
      "Consent / CMP Script",
      settingValue(values, "consent_head_html"),
      10,
      "Change only when replacing your consent provider.",
      true,
    ),
  );
}

interface TabDef {
  key: string;
  label: string;
}

// T29: the full reference tab set — the Settings IA renders all seven tabs
// (General/Logo/SEO/Ads/Social/Newsletter/Advanced). Ads (ads.txt) and Social
// (social profile links) are first-class tabs of their own rather than being
// folded into SEO/General as before.
const SETTINGS_TABS: ReadonlyArray<TabDef> = [
  { key: "general", label: "General" },
  { key: "logo", label: "Logo" },
  { key: "seo", label: "SEO" },
  { key: "ads", label: "Ads" },
  { key: "social", label: "Social" },
  { key: "newsletter", label: "Newsletter" },
  { key: "advanced", label: "Advanced" },
];

function renderTablist(): string {
  const buttons = SETTINGS_TABS.map(function (tab: TabDef, i: number): string {
    const active = i === 0;
    const cls = active ? "settings-tab active" : "settings-tab";
    return `<button type="button" class="${cls}" data-tab="${escapeHtml(tab.key)}" role="tab" aria-controls="tab-${escapeHtml(tab.key)}" aria-selected="${active ? "true" : "false"}">${escapeHtml(tab.label)}</button>`;
  }).join("");
  return `<div class="settings-tablist" role="tablist">${buttons}</div>`;
}

function renderTabPanel(key: string, first: boolean, body: string): string {
  const safeKey = escapeHtml(key);
  const hidden = first ? "" : " hidden";
  return `<div id="tab-${safeKey}" class="settings-tabpanel" role="tabpanel" data-tabpanel="${safeKey}"${hidden}>${body}</div>`;
}

function renderTabs(values: SettingsValueMap): string {
  // T29: one panel per reference tab. Site Logo + Brand Tokens share the Logo
  // (visual identity) tab; ads.txt has its own Ads tab and the social profile
  // links have their own Social tab (was: folded into SEO/General).
  const panels =
    renderTabPanel(
      "general",
      true,
      renderSiteInformationCard(values) + renderDisplayCard(values),
    ) +
    renderTabPanel(
      "logo",
      false,
      renderSiteLogoCard(values) + renderTabIconCard(values) + renderBrandTokensCard(values),
    ) +
    renderTabPanel("seo", false, renderRobotsTxtCard(values) + renderEntityProfilesCard(values)) +
    renderTabPanel(
      "ads",
      false,
      renderAdConfigCard(values) + renderAdsTxtCard(values),
    ) +
    renderTabPanel("social", false, renderSocialLinksCard(values)) +
    renderTabPanel("newsletter", false, renderNewsletterCard(values)) +
    renderTabPanel(
      "advanced",
      false,
      renderConsentCmpCard(values) +
        renderScriptInjectionCard(values) +
        renderCustomHtmlCard(values),
    );
  return `<div class="settings-tabs" data-component="settings-tabs">
    ${renderTablist()}
    ${panels}
  </div>`;
}

function renderEditor(values: SettingsValueMap, selectedSiteId: string | null | undefined, version?: number): string {
  return `<form id="settings-editor-form" class="settings-form" data-action="submit-settings" data-method="PATCH">
    <input type="hidden" id="settings-site-id" data-settings-version="${version ?? ""}" name="site_id" data-field="site_id" value="${escapeHtml(selectedSiteId ?? "")}" />
    ${renderTabs(values)}
    <div class="form-actions">
      <p id="settings-form-error" class="alert alert-error" hidden role="alert"></p>
      <p id="settings-editor-status" class="form-status" role="status" aria-live="polite" data-field="status_message"></p>
      <button type="submit" class="btn btn-primary" data-action="save-settings">Save settings</button>
    </div>
  </form>`;
}

const SETTINGS_STYLES = `
.admin-content:has(>#site-settings){padding:0;display:grid;grid-template-columns:minmax(0,1fr)}
#site-settings{
  & .builder-head{position:sticky;top:0;z-index:1;min-height:45px}
  & .builder-head h1{flex:none}
  & .user-email{margin-left:auto;color:var(--a-muted);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  & .mobile-menu-btn svg{width:16px;height:16px}
  @media(min-width:769px){& .mobile-menu-btn{display:none}}
  & .toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:10px}
  & .toolbar-filters{display:block}
  & .toolbar select{max-width:100%}
  & .toolbar .form-group{max-width:160px}
  & .toolbar button{white-space:nowrap}
  & .settings-tablist{display:flex;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:4px;background:white;border-bottom:1px solid var(--a-line);padding:8px 12px}
  & .settings-tablist::-webkit-scrollbar{display:none}
  & .settings-tab{flex:none;white-space:nowrap}
  @media(max-width:640px){& .settings-tablist{padding-inline:8px;column-gap:1px}}
  & .settings-tab:not(.active){color:var(--a-muted)}
  & .settings-tabpanel,& .settings-form>.form-actions{width:min(100%,784px);margin-inline:auto;padding:10px 12px}
  & .settings-tabpanel,& .card,& .newsletter-provider-fields,& .ai-logo-panel{display:grid;grid-template-columns:minmax(0,1fr);gap:9px}
  & .settings-tabpanel{padding-bottom:0}
  & :is(.card-header,.form-group,.form-status){margin:0}
  & .card-title{font-size:12.5px}
  & .form-label,& .form-label-row{margin:0 0 3px}
  & .form-label-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px}
  & .form-label-row .form-label{margin:0;min-width:0;white-space:normal;overflow-wrap:anywhere}
  & .form-label-row button{flex:none;white-space:nowrap}
  & :is(.form-input,.form-textarea,.form-select){display:block}
  & .form-textarea{min-height:40px}
  & .form-check{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px;border-bottom:1px solid #EEF1F6;cursor:pointer;font:400 11.5px/1.45 var(--a-font);color:var(--a-ink)}
  & .form-check input{order:1;margin:0 3px}
  & :is(.field-detail,.form-help,.form-hint,.char-counter){font:400 10.5px/1.45 var(--a-font);color:var(--a-faint)}
  & :is(small,.char-counter,.form-status){display:block;margin-top:3px}
  & .form-status{font-size:11.5px;color:var(--a-muted)}
  & .form-status:empty,& .newsletter-provider-fields:empty{display:none}
  & .char-counter{text-align:right}
  & .char-counter.is-over{color:#8A5A00;font-weight:600}
  & .is-invalid{border-color:#C0392B}
  & .ai-filled{border-color:var(--a-navy);box-shadow:0 0 0 2px var(--a-tint)}
  & .settings-form>.form-actions{display:flex;align-items:center;gap:6px;padding-left:25px;--refusal-gap:0px}
  & .form-actions .form-status{margin:0}
  & .form-actions button{margin-left:auto;flex:none}
  & .ai-logo-panel{border-top:1px solid var(--a-line);padding-top:9px}
  & :is(.ai-logo-preview,.site-logo-preview):empty{display:none}
  & :is(.ai-logo-preview,.site-logo-preview) img{display:block;max-height:60px;max-width:min(240px,100%);object-fit:contain;margin-top:6px}
  & .favicon-field,& .favicon-controls{display:flex;align-items:center;gap:6px}
  & .favicon-preview{width:40px;height:40px;display:grid;place-items:center;border:1px solid var(--a-line);border-radius:7px;overflow:hidden}
  & .favicon-preview img{width:100%;height:100%;object-fit:contain}
  & .favicon-badge{width:32px;height:32px;display:grid;place-items:center;border-radius:6px;background:var(--a-navy);color:white}
  & input[type=file]{position:absolute;width:1px;height:1px;clip-path:inset(50%);padding:0;border:0}
  & input[type=file]+label{display:inline-flex;margin:0;font-size:11.5px;color:var(--a-navy)}
  & input[type=file]:focus-visible+label{outline:2px solid var(--a-navy);outline-offset:-3px}
  & #favicon-remove{color:#C0392B}
  & #logo-ai-note:not([hidden])+.form-hint,& #favicon-square-note:not([hidden])+.form-help{display:none}
  & .brand-token-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
  & [data-pick-colour]{width:20px;height:20px;padding:0;border-radius:4px}
}
`;

// Exported so the inline client behavior (logo upload alignment + the directed
// AI-logo LogoRequest POST, T24) can be exercised in a vm with a DOM stub.
export const SETTINGS_SCRIPT = `
(function(window){
  ${SAVE_FETCH}
  var form = document.getElementById('settings-editor-form');
  var filter = document.getElementById('filter-site');
  var hidden = document.getElementById('settings-site-id');
  var status = document.getElementById('settings-editor-status');
  var errEl = document.getElementById('settings-form-error');

  // T25: brand-family fields. id -> brand_tokens_json key + the design-contract
  // default. A color equal to its default (or an empty font select) composes to
  // NO key, so that token keeps the public-css.ts contract value. The keys
  // mirror BRAND_COLOR_FIELDS / BRAND_FONT_FIELDS in this module.
  var BRAND_FIELDS = [
    { id: 'brand-color-primary', key: 'tw-brand', def: '#1ba8c8' },
    { id: 'brand-color-accent', key: 'tw-accent', def: '#f0a830' },
    { id: 'brand-color-background', key: 'tw-bg', def: '#ffffff' },
    { id: 'brand-color-text', key: 'tw-text', def: '#2a2f38' },
    { id: 'brand-font-heading', key: 'tw-font-display', def: '' },
    { id: 'brand-font-body', key: 'tw-font-sans', def: '' }
  ];

  // ---- Tabbed layout (settings-tabs / tab-*) ----
  var tabs = document.querySelectorAll('.settings-tab');
  var panels = document.querySelectorAll('.settings-tabpanel');
  var tablist = tabs.length && tabs[0].parentElement;
  var pendingTab = null;
  function revealTab(tab) {
    // Scroll only the row, even when the page is partway down.
    if (!tab || !tablist || tablist.scrollWidth <= tablist.clientWidth) return;
    pendingTab = tab;
    var row = tablist.getBoundingClientRect();
    var box = tab.getBoundingClientRect();
    if (box.left < row.left) tablist.scrollLeft += Math.floor(box.left - row.left);
    else if (box.right > row.right) tablist.scrollLeft += Math.ceil(box.right - row.right);
  }
  if (tablist) {
    // A click or Tab during momentum can be overtaken by the last scroll.
    // A new gesture, on the other hand, is free to move away from the tab.
    var cancelReveal = function () { pendingTab = null; };
    tablist.addEventListener('pointerdown', cancelReveal);
    tablist.addEventListener('touchstart', cancelReveal, { passive: true });
    tablist.addEventListener('wheel', cancelReveal, { passive: true });
    tablist.addEventListener('scrollend', function () {
      revealTab(pendingTab);
      pendingTab = null;
    });
  }
  function activateTab(target) {
    var i;
    for (i = 0; i < tabs.length; i = i + 1) {
      var on = tabs[i].getAttribute('data-tab') === target;
      tabs[i].className = on ? 'settings-tab active' : 'settings-tab';
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (i = 0; i < panels.length; i = i + 1) {
      panels[i].hidden = panels[i].getAttribute('data-tabpanel') !== target;
    }
  }
  for (var t = 0; t < tabs.length; t = t + 1) {
    tabs[t].addEventListener('focus', function () { revealTab(this); });
    tabs[t].addEventListener('click', function () {
      activateTab(this.getAttribute('data-tab'));
      revealTab(this);
    });
    if (tabs[t].getAttribute('aria-selected') === 'true') revealTab(tabs[t]);
  }
  if (tablist && window.ResizeObserver) {
    var tabSizes = new window.ResizeObserver(function () {
      revealTab(tablist.querySelector(':focus') || tablist.querySelector('.active'));
    });
    tabSizes.observe(tablist);
    for (var b = 0; b < tabs.length; b = b + 1) tabSizes.observe(tabs[b]);
  }

  // ---- T26: reveal only the selected newsletter provider's fields ----
  var nlProviderSel = document.getElementById('newsletter_provider');
  var nlFieldGroups = document.querySelectorAll('.newsletter-provider-fields');
  function revealNewsletterProvider() {
    var sel = nlProviderSel ? nlProviderSel.value : '';
    var i;
    for (i = 0; i < nlFieldGroups.length; i = i + 1) {
      nlFieldGroups[i].hidden = nlFieldGroups[i].getAttribute('data-newsletter-provider') !== sel;
    }
  }
  if (nlProviderSel) {
    nlProviderSel.addEventListener('change', revealNewsletterProvider);
    revealNewsletterProvider();
  }

  // ---- X06: Site Information — counters, "{{" check, "Write with AI" ----
  var PLACEHOLDER_MSG = ${JSON.stringify(PLACEHOLDER_SAVE_ERROR)};
  var PLACEHOLDER_KEYS = ['site_name', 'audience', 'tagline', 'site_description'];
  var DESC_BEST_MAX = 160;
  function fieldEl(key) { return document.getElementById('setting-' + key); }
  function toggleClass(el, cls, on) {
    if (!el) { return; }
    var parts = String(el.className || '').split(' ');
    var out = [];
    for (var ci = 0; ci < parts.length; ci = ci + 1) {
      if (parts[ci] && parts[ci] !== cls) { out.push(parts[ci]); }
    }
    if (on) { out.push(cls); }
    el.className = out.join(' ');
  }
  function updateCounter(key) {
    var el = fieldEl(key);
    var counter = document.getElementById('setting-counter-' + key);
    if (!el || !counter) { return; }
    var n = String(el.value || '').length;
    if (key === 'site_description') {
      counter.textContent = n + ' / ' + DESC_BEST_MAX;
      toggleClass(counter, 'is-over', n > DESC_BEST_MAX);
    } else {
      counter.textContent = n + ' characters';
    }
  }
  function setFieldError(key, msg) {
    var el = fieldEl(key);
    var line = document.getElementById('setting-error-' + key);
    toggleClass(el, 'is-invalid', !!msg);
    if (line) { line.hidden = !msg; line.textContent = msg || ''; }
  }
  function hasPlaceholderErrors() {
    var first = null;
    for (var pk = 0; pk < PLACEHOLDER_KEYS.length; pk = pk + 1) {
      var key = PLACEHOLDER_KEYS[pk];
      var el = fieldEl(key);
      var val = el ? String(el.value || '') : '';
      var bad = val.indexOf('{{') > -1 || val.indexOf('}}') > -1;
      setFieldError(key, bad ? PLACEHOLDER_MSG : '');
      if (bad && !first) { first = el; }
    }
    if (first && first.focus) { first.focus(); }
    return first !== null;
  }
  function aiFailed() {
    if (window.showToast) { window.showToast("The AI didn't answer. Nothing was changed.", 'error'); }
  }
  function writeWithAi(btn) {
    var key = btn.getAttribute('data-ai-write');
    var el = fieldEl(key);
    var siteIdEl = document.getElementById('settings-site-id');
    var nameEl = fieldEl('site_name');
    var audEl = fieldEl('audience');
    if (!el || !siteIdEl || !siteIdEl.value) { return; }
    var label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Writing…';
    function done() { btn.disabled = false; btn.textContent = label; }
    fetch('/api/admin/ai/site-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: siteIdEl.value,
        field: key,
        site_name: nameEl ? String(nameEl.value || '') : '',
        audience: audEl ? String(audEl.value || '') : ''
      }),
      credentials: 'same-origin'
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, body: j }; }, function () { return { ok: false, body: null }; });
    }).then(function (res) {
      done();
      var text = res.ok && res.body && typeof res.body.text === 'string' ? res.body.text : '';
      if (!text) { aiFailed(); return; }
      el.value = text;
      changed();
      setFieldError(key, '');
      updateCounter(key);
      toggleClass(el, 'ai-filled', true);
      setTimeout(function () { toggleClass(el, 'ai-filled', false); }, 2000);
    }).catch(function () {
      done();
      aiFailed();
    });
  }
  var counterKeys = ['tagline', 'site_description'];
  for (var ck = 0; ck < counterKeys.length; ck = ck + 1) {
    (function (key) {
      var el = fieldEl(key);
      if (el && el.addEventListener) {
        el.addEventListener('input', function () { updateCounter(key); });
      }
    }(counterKeys[ck]));
  }
  var aiButtons = document.querySelectorAll('button[data-ai-write]');
  for (var ab = 0; ab < aiButtons.length; ab = ab + 1) {
    aiButtons[ab].addEventListener('click', function () { writeWithAi(this); });
  }

  if (!form || !filter || !hidden || !status) { return; }
  function setStatus(msg) {
    while (status.firstChild) { status.removeChild(status.firstChild); }
    if (msg) { status.appendChild(document.createTextNode(msg)); }
  }
  function setError(msg) { if (errEl) { errEl.hidden = !msg; errEl.textContent = msg || ''; } }
  var clearButton = document.getElementById('clear-site-cache');
  var clearStatus = document.getElementById('clear-site-cache-status');
  if (clearButton && clearStatus) {
    clearButton.addEventListener('click', function () {
      var siteId = hidden.value;
      if (!siteId || clearButton.disabled) { return; }
      clearButton.disabled = true;
      clearStatus.textContent = 'Requesting a cache clear…';
      function finish(message) {
        if (hidden.value === siteId) {
          clearStatus.textContent = message;
          clearButton.disabled = false;
        }
      }
      fetch('/api/admin/sites/' + encodeURIComponent(siteId) + '/purge-cache', {
        method: 'POST', credentials: 'same-origin', redirect: 'error'
      }).then(function (r) {
        if (!r.ok) { throw new Error(); }
        return r.json();
      }).then(function (data) {
        if (!data || !data.resource || !data.resource.purge_id) { throw new Error(); }
        finish('Cache clear requested for this site.');
      }).catch(function () {
        finish('Could not request a cache clear. Please try again.');
      });
    });
  }
  filter.addEventListener('change', function () {
    hidden.value = filter.value;
    if (clearButton && clearStatus) {
      clearButton.disabled = !filter.value;
      clearStatus.textContent = '';
    }
    setStatus('');
    setError('');
    if (filter.value) {
      window.location.href = '/admin/settings?site_id=' + encodeURIComponent(filter.value);
    }
  });
  function readForm() {
    var fd = new FormData(form);
    var updates = {};
    // T22 ad-config (select/text) + T23 script keys ride the same value path as
    // the canonical keys (collected via fd.get). The three T22 ad checkboxes
    // (ads_enabled / ad_lazy_load / ad_disable_logged_in) are handled below so
    // they persist as '1'/'' (the form on the renderer + round-trip expect).
    var keys = ['site_name','audience','logo_media_id','tagline','site_description','brand_tokens_json','robots_txt_content','ads_txt_content','custom_head_html','custom_footer_html','newsletter_settings_json','contact_email','privacy_email','items_per_page','site_logo_url','favicon_media_id','social_twitter_url','social_facebook_url','social_instagram_url','social_linkedin_url','social_youtube_url','org_same_as','ad_provider','ads_load_timing','adsense_publisher_id','ad_unit_leaderboard','ad_unit_in_feed','ad_unit_rect','ad_in_content_position','ad_lazy_load_margin','ad_excluded_pages','gam_network_code','gam_unit_leaderboard','gam_unit_in_feed','gam_unit_rect','gam_unit_in_content','gam_unit_anchor','ad_refresh_seconds','analytics_script','ad_header_script','consent_head_html'];
    for (var i = 0; i < keys.length; i = i + 1) {
      var v = fd.get(keys[i]);
      updates[keys[i]] = v === null ? '' : String(v);
    }
    // T22: ad-config checkboxes -> '1' when checked, '' otherwise (parseBool in
    // public/ads.ts reads '1'/'true'; renderAdCheckbox re-checks '1'/'true').
    var adCheckboxKeys = ['ads_enabled','ad_lazy_load','ad_disable_logged_in','ad_sticky_enabled'];
    for (var ac = 0; ac < adCheckboxKeys.length; ac = ac + 1) {
      var cbEl = document.getElementById('setting-' + adCheckboxKeys[ac]);
      updates[adCheckboxKeys[ac]] = cbEl && cbEl.checked ? '1' : '';
    }
    // T15: compose the structured newsletter fields into the canonical
    // newsletter_settings_json value (overrides the hidden raw input).
    // T26: also collect the SELECTED provider's connection fields into config
    // so the public form posts to that provider's real hosted-form action.
    var nlEnabled = document.getElementById('newsletter_enabled');
    var nlProvider = document.getElementById('newsletter_provider');
    var nlConfig = {};
    var nlSelected = nlProvider ? nlProvider.value : '';
    var nlGroups = document.querySelectorAll('.newsletter-provider-fields');
    for (var ng = 0; ng < nlGroups.length; ng = ng + 1) {
      if (nlGroups[ng].getAttribute('data-newsletter-provider') !== nlSelected) { continue; }
      var nlInputs = nlGroups[ng].querySelectorAll('[data-newsletter-cfg-key]');
      for (var nf = 0; nf < nlInputs.length; nf = nf + 1) {
        var cfgKey = nlInputs[nf].getAttribute('data-newsletter-cfg-key');
        var cfgVal = String(nlInputs[nf].value || '');
        if (cfgKey && cfgVal) { nlConfig[cfgKey] = cfgVal; }
      }
    }
    updates['newsletter_settings_json'] = JSON.stringify({
      enabled: nlEnabled ? !!nlEnabled.checked : false,
      provider: nlProvider ? nlProvider.value : '',
      config: nlConfig
    });
    // T25: compose brand_tokens_json from the brand pickers (no raw JSON
    // editing). Start from the stored raw value so UNKNOWN keys round-trip;
    // write a brand-family key ONLY when the operator picked a non-default
    // value, so every other design token stays the theme contract.
    var brandHidden = document.getElementById('setting-brand_tokens_json');
    var brandObj = {};
    if (brandHidden && brandHidden.value) {
      try {
        var brandParsed = JSON.parse(brandHidden.value);
        if (brandParsed && typeof brandParsed === 'object') { brandObj = brandParsed; }
      } catch (be) { brandObj = {}; }
    }
    for (var bi = 0; bi < BRAND_FIELDS.length; bi = bi + 1) {
      var bf = BRAND_FIELDS[bi];
      var bel = document.getElementById(bf.id);
      // Drop any prior form of this brand key so we never leave a duplicate.
      if (brandObj.hasOwnProperty(bf.key)) { delete brandObj[bf.key]; }
      if (brandObj.hasOwnProperty('--' + bf.key)) { delete brandObj['--' + bf.key]; }
      var bv = bel ? String(bel.value || '') : '';
      if (bv && bv !== bf.def) { brandObj[bf.key] = bv; }
    }
    updates['brand_tokens_json'] = JSON.stringify(brandObj);
    return updates;
  }

  var saved = typeof FormData === 'function' ? readForm() : {};
  var version = Number(hidden.getAttribute('data-settings-version')) || undefined;
  var pendingKeys;
  var pending = null;
  var saving = false;
  function changed() { setStatus(''); }
  form.addEventListener('input', changed);
  form.addEventListener('change', changed);

  // Read the site before retrying,
  // including edits taken back since the unanswered press.
  function retryChanges(siteId, draft) {
    return saveFetch('/api/admin/settings?site_id=' + encodeURIComponent(siteId), {
      method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error'
    }).then(function (reply) {
      if (!reply.ok) throw new Error();
      return reply.json();
    }).then(function (body) {
      if (!body || body.site_id !== siteId || !Array.isArray(body.settings)) throw new Error();
      var actual = Object.create(null);
      body.settings.forEach(function (row) {
        if (!row || typeof row.key !== 'string' || typeof row.value !== 'string') throw new Error();
        actual[row.key] = row.value;
      });
      // Only adopt the next revision when the entire unanswered write is present.
      if (version && pendingKeys.every(function (key) { return actual[key] === pending[key]; })) version++;
      var changes = {};
      Object.keys(draft).forEach(function (key) {
        if (draft[key] === saved[key] && pending[key] === saved[key]) return;
        saved[key] = actual[key] || '';
        if (draft[key] !== saved[key]) changes[key] = draft[key];
      });
      pending = null;
      return changes;
    });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (saving) return;
    setStatus('');
    var siteId = hidden.value;
    if (!siteId) {
      setError('Site is required');
      filter.focus();
      return;
    }
    if (hasPlaceholderErrors()) {
      if (!pending) setError(PLACEHOLDER_MSG);
      return;
    }
    var draft = readForm();
    saving = true;
    function send(updates) {
      if (hidden.value !== siteId) return;
      setError('');
      var keys = Object.keys(updates);
      if (!keys.length) return;
      pending = draft;
      pendingKeys = keys;
      return saveFetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ site_id: siteId, updates: updates, settings_version: version }),
        credentials: 'same-origin',
        redirect: 'manual'
      }).then(function (reply) {
        if (reply.status >= 400 && reply.status < 500) {
          pending = null;
          if (hidden.value === siteId) setError(reply.status === 409 ? 'Settings changed. Reload before saving.' : 'Not saved. Try again.');
          return;
        }
        if (!reply.ok) throw new Error();
        return reply.json().then(function (body) {
          if (!body || body.site_id !== siteId || typeof body.settings_version !== 'number' ||
              body.settings_version < 1 || body.settings_version % 1 !== 0 ||
              !Array.isArray(body.updated_keys) || body.updated_keys.length !== keys.length ||
              !keys.every(function (key) { return body.updated_keys.indexOf(key) !== -1; })) throw new Error();
          pending = null;
          version = body.settings_version;
          saved = draft;
          if (hidden.value === siteId && JSON.stringify(readForm()) === JSON.stringify(draft)) setStatus('Saved.');
        });
      });
    }
    var request = pending ? retryChanges(siteId, draft).then(send) : send(draft);
    Promise.resolve(request).catch(function () {
      if (hidden.value === siteId) setError('Save not confirmed. Try again.');
    }).then(function () { saving = false; });
  });

  // ---- T15: Site Logo file upload (logoFileInput -> POST /admin/media) ----
  var logoFile = document.getElementById('logoFileInput');
  var logoUrlHidden = document.getElementById('setting-site_logo_url');
  var logoUploadStatus = document.getElementById('logo-upload-status');
  var logoUploadPreview = document.getElementById('logo-upload-preview');
  function setLogoUploadStatus(msg) {
    if (!logoUploadStatus) { return; }
    while (logoUploadStatus.firstChild) { logoUploadStatus.removeChild(logoUploadStatus.firstChild); }
    if (msg) { logoUploadStatus.appendChild(document.createTextNode(msg)); }
  }
  if (logoFile) {
    logoFile.addEventListener('change', function () {
      var file = logoFile.files && logoFile.files[0];
      if (!file) { return; }
      if (!pending) setError('');
      setLogoUploadStatus('Uploading\\u2026');
      var fd = new FormData();
      fd.append('file', file);
      fetch('/admin/media', { method: 'POST', body: fd, credentials: 'same-origin' })
        .then(function (r) {
          return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; });
        })
        .then(function (res) {
          if (res.ok && res.body) {
            changed();
            var url = res.body.storage_key ? '/media/' + res.body.storage_key : (res.body.image_url || res.body.url || '');
            if (logoUrlHidden) { logoUrlHidden.value = String(url); }
            // T24 render-fix: the public site reads logo_media_id, so write the
            // uploaded media reference there too (was only site_logo_url, which
            // the public side never read -> uploaded logo never showed). Store
            // the bare storage_key; the public mediaUrl() turns it into
            // /media/<key>.
            var logoIdInput = document.getElementById('setting-logo_media_id');
            if (logoIdInput) {
              logoIdInput.value = res.body.storage_key ? String(res.body.storage_key) : String(url);
            }
            if (logoUploadPreview) {
              while (logoUploadPreview.firstChild) { logoUploadPreview.removeChild(logoUploadPreview.firstChild); }
              if (url) {
                var img = document.createElement('img');
                img.src = String(url);
                img.alt = 'Logo preview';
                logoUploadPreview.appendChild(img);
              }
            }
            // X14: an uploaded logo replaces the AI setup logo, so its note goes.
            var logoAiNote = document.getElementById('logo-ai-note');
            if (logoAiNote) { logoAiNote.hidden = true; }
            setLogoUploadStatus('Logo uploaded');
          } else {
            setLogoUploadStatus((res.body && res.body.error) || ('Upload failed (HTTP ' + res.status + ')'));
          }
        })
        .catch(function () { setLogoUploadStatus('Network error during upload'); });
    });
  }

  // ---- X14: Tab icon upload (faviconFileInput -> POST /admin/media) ----
  var favFile = document.getElementById('faviconFileInput');
  var favHidden = document.getElementById('setting-favicon_media_id');
  var favImg = document.getElementById('favicon-preview-img');
  var favBadge = document.getElementById('favicon-preview-badge');
  var favRemove = document.getElementById('favicon-remove');
  var favStatus = document.getElementById('favicon-upload-status');
  var favNote = document.getElementById('favicon-square-note');
  var FAV_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
  function setFavStatus(msg) {
    if (!favStatus) { return; }
    while (favStatus.firstChild) { favStatus.removeChild(favStatus.firstChild); }
    if (msg) { favStatus.appendChild(document.createTextNode(msg)); }
  }
  function showFavIcon(url) {
    if (favImg) {
      if (url) { favImg.setAttribute('src', url); } else { favImg.removeAttribute('src'); }
      favImg.hidden = !url;
    }
    if (favBadge) { favBadge.hidden = !!url; }
    if (favRemove) { favRemove.hidden = !url; }
  }
  if (favFile) {
    favFile.addEventListener('change', function () {
      var file = favFile.files && favFile.files[0];
      if (!file) { return; }
      if (favNote) { favNote.hidden = true; }
      if (file.type && FAV_TYPES.indexOf(String(file.type)) < 0) {
        setFavStatus('Please choose a PNG, JPG, WEBP or SVG picture.');
        return;
      }
      if (!pending) setError('');
      setFavStatus('Uploading\\u2026');
      var ffd = new FormData();
      ffd.append('file', file);
      fetch('/admin/media', { method: 'POST', body: ffd, credentials: 'same-origin' })
        .then(function (r) {
          return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; });
        })
        .then(function (res) {
          if (res.ok && res.body && res.body.storage_key) {
            changed();
            var key = String(res.body.storage_key);
            if (favHidden) { favHidden.value = key; }
            if (favImg) {
              favImg.onload = function () {
                var w = favImg.naturalWidth;
                var h = favImg.naturalHeight;
                if (favNote) { favNote.hidden = !(w > 0 && h > 0 && w !== h); }
              };
            }
            showFavIcon('/media/' + key);
            setFavStatus('Tab icon uploaded. Save settings to apply it.');
          } else {
            setFavStatus((res.body && res.body.error) || ('Upload failed (HTTP ' + res.status + ')'));
          }
        })
        .catch(function () { setFavStatus('Network error during upload'); });
    });
  }
  if (favRemove) {
    favRemove.addEventListener('click', function () {
      changed();
      if (favHidden) { favHidden.value = ''; }
      if (favFile) { favFile.value = ''; }
      if (favImg) { favImg.onload = null; }
      if (favNote) { favNote.hidden = true; }
      showFavIcon('');
      setFavStatus('Tab icon removed. Save settings to apply it.');
    });
  }

  // ---- AI logo generation (POST /api/admin/ai/logo) ----
  var logoBtn = document.getElementById('ai-logo-generate');
  var logoStatus = document.getElementById('ai-logo-status');
  var logoPreview = document.getElementById('ai-logo-preview');
  var logoInput = document.getElementById('setting-logo_media_id');
  var logoPromptEl = document.getElementById('ai-logo-prompt');
  var logoStyleEl = document.getElementById('ai-logo-style');
  var logoColorsEl = document.getElementById('ai-logo-colors');
  function setLogoStatus(msg) {
    if (!logoStatus) { return; }
    while (logoStatus.firstChild) { logoStatus.removeChild(logoStatus.firstChild); }
    if (msg) { logoStatus.appendChild(document.createTextNode(msg)); }
  }
  if (logoBtn) {
    logoBtn.addEventListener('click', function () {
      if (!pending) setError('');
      if (!hidden.value) {
        setLogoStatus('Site is required');
        setError('Site is required');
        filter.focus();
        return;
      }
      logoBtn.disabled = true;
      setLogoStatus('Generating logo...');
      // T24: build the LogoRequest. site_id stays; the operator's description
      // (wire field 'prompt'), style, and colorScheme ride the body only when
      // set, so an undirected click is backward-compatible ({ site_id }).
      var logoBody = { site_id: hidden.value };
      var desc = logoPromptEl ? String(logoPromptEl.value || '').replace(/^\\s+|\\s+$/g, '') : '';
      var sty = logoStyleEl ? String(logoStyleEl.value || '').replace(/^\\s+|\\s+$/g, '') : '';
      var col = logoColorsEl ? String(logoColorsEl.value || '').replace(/^\\s+|\\s+$/g, '') : '';
      if (desc) { logoBody.prompt = desc; }
      if (sty) { logoBody.style = sty; }
      if (col) { logoBody.colorScheme = col; }
      fetch('/api/admin/ai/logo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(logoBody),
        credentials: 'same-origin'
      }).then(function (r) {
        return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; });
      }).then(function (res) {
        logoBtn.disabled = false;
        if (res.ok && res.body && res.body.ok) {
          changed();
          if (logoInput) { logoInput.value = String(res.body.media_id); }
          if (logoPreview) {
            while (logoPreview.firstChild) { logoPreview.removeChild(logoPreview.firstChild); }
            var aimg = document.createElement('img');
            aimg.src = String(res.body.image_url);
            aimg.alt = 'Generated logo preview';
            logoPreview.appendChild(aimg);
          }
          setLogoStatus('Logo generated and applied (media #' + String(res.body.media_id) + ').');
        } else {
          setLogoStatus((res.body && res.body.error) || ('Error: ' + res.status));
        }
      }).catch(function () {
        logoBtn.disabled = false;
        setLogoStatus('Network error');
      });
    });
  }
}(typeof window === 'undefined' ? {} : window));
`;

export function settingsPage(
  sites: ReadonlyArray<SiteOption>,
  values: SettingsValueMap = {},
  selectedSiteId: string | null | undefined = null,
  branding: SettingsBranding = {},
): string {
  const email = branding.userEmail ? escapeHtml(branding.userEmail) : "";
  const content = `<div id="site-settings" data-builder>
    <header class="builder-head">
      ${mobileMenuButton(branding.conversionsUiEnabled)}
      <h1>Settings</h1>
      ${email ? `<span class="user-email" title="${email}">${email}</span>` : ""}
    </header>
    ${renderSiteSelector(sites, selectedSiteId)}
    ${renderEditor(values, selectedSiteId, sites.find(site => site.id === selectedSiteId)?.settings_version)}
  </div>`;
  return adminLayout({
    title: "Settings",
    activePath: "/admin/settings",
    ownTopRow: true,
    conversionsUiEnabled: branding.conversionsUiEnabled,
    content,
    styles: editorFontFaces + builderStyles + formStyles + SETTINGS_STYLES,
    scripts: SETTINGS_SCRIPT + PICK_SCRIPT,
  });
}
