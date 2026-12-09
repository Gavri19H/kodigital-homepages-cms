import {
  FUNNEL_TOKEN_ROLES, THEME_HEADLINE_PX_OPTIONS, THEME_HEADLINE_WEIGHTS, THEME_HEADLINE_WEIGHT_LABELS,
  THEME_RECORD_EXTRA_ROLE_KEYS, THEME_RECORD_ROLE_KEYS,
  type ThemeButtonDefaults, type ThemeCardDefaults,
} from "../../../../public/leadgen/designs/theme";
import { ALL_KEYS } from "../../../../public/leadgen/dynamic/keys";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { allControlsOf, inspectorClientScript } from "../engine";
import type { Binding, ScalarBinding, SpecFile } from "../types";

type FunnelDefaultPath = `button_defaults.${keyof ThemeButtonDefaults}` | `card_defaults.${keyof ThemeCardDefaults}`;

// Paths are relative to the part and this funnel's inline theme_json, respectively.
export const FUNNEL_DEFAULT_TARGETS: Readonly<Record<string, readonly {
  from: string; path: FunnelDefaultPath; clears: readonly string[]; existing: string;
}[]>> = {
  "part-button": [
    { from: "props.dyn.button_look.look", path: "button_defaults.fill",
      clears: ["props.dyn.button_look.look"], existing: "api/src/public/leadgen/designs/theme.ts:714" },
    { from: "design_overrides.buttonBackground", path: "button_defaults.background_role",
      clears: ["design_overrides.buttonBackground"], existing: "api/src/public/leadgen/designs/theme.ts:707" },
    { from: "design_overrides.buttonText", path: "button_defaults.text_role",
      clears: ["design_overrides.buttonText"], existing: "api/src/public/leadgen/designs/theme.ts:708" },
  ],
  "part-card": [
    // The tint/solid options require their colour. The older background preset also paints the card.
    { from: "props.dyn.card_colour.colour", path: "card_defaults.background_role",
      clears: ["props.dyn.card_colour", "props.background"], existing: "api/src/public/leadgen/designs/theme.ts:730" },
    { from: "props.radius", path: "card_defaults.radius",
      clears: ["props.radius"], existing: "api/src/public/leadgen/designs/theme.ts:732" },
    { from: "props.shadow", path: "card_defaults.shadow",
      clears: ["props.shadow"], existing: "api/src/public/leadgen/designs/theme.ts:733" },
  ],
};

const entries = [
  "theme-colours",
  "theme-fonts",
  "theme-header",
  "theme-progress",
  "theme-frame",
  "theme-templates",
  "theme-popups",
  "theme-charts",
  "theme-library",
  "part-defaults",
] as const;

const colourControls = [
  "theme-colours/main/page",
  "theme-colours/main/cards-and-pop-ups",
  "theme-colours/main/text",
  "theme-colours/main/muted-text",
  "theme-colours/main/brand-and-buttons",
  "theme-colours/main/success",
  "theme-colours/main/more-colours-8/accent",
  "theme-colours/main/more-colours-8/error",
  "theme-colours/main/more-colours-8/brand-secondary",
  "theme-colours/main/more-colours-8/soft-fill",
  "theme-colours/main/more-colours-8/border",
  "theme-colours/main/more-colours-8/button",
  "theme-colours/main/more-colours-8/button-text",
  "theme-colours/main/more-colours-8/secondary-button",
  "theme-colours/main/brand-and-buttons-2",
  "theme-colours/links/colours-that-follow-another-colour",
  "theme-colours/links/make-a-colour-follow-another",
  "theme-colours/links/btns-3",
  "theme-colours/links/exact-codes/all-14-colours",
  "theme-colours/links/exact-codes/btns-2",
] as const;

const fontControls = [
  "theme-fonts/fonts/heading-font",
  "theme-fonts/fonts/all-heading-fonts",
  "theme-fonts/fonts/body-font",
] as const;

function themeKey(keyId: string) {
  const key = ALL_KEYS.find(def => def.id === keyId);
  if (key?.record !== "theme") throw new Error(`Missing saved theme key ${keyId}`);
  return key;
}

function themeChoice(keyId: string, valueMap: NonNullable<ScalarBinding["valueMap"]>): ScalarBinding {
  const key = themeKey(keyId);
  return { kind: "scalar", owner: "theme", key: key.id, path: key.path, valueMap };
}

const ownFont = themeKey("K8a-01");
const ownFontControl = "theme-fonts/fonts/your-own-font";

// These three controls have the same markup for either owner, but different storage.
function themeFormatBindings(owner: "theme" | "funnel-theme"): Record<string, Binding> {
  const inline = owner === "funnel-theme";
  const config = { record: inline ? "inline" : "theme-record" };
  return {
    [colourControls[0]]: {
      kind: "widget", widget: "colour", owner, config, covers: colourControls,
      owns: inline ? FUNNEL_TOKEN_ROLES.map(role => `palette.${role}`) : [
        ...THEME_RECORD_ROLE_KEYS.map(key => `roles.${key}`),
        ...THEME_RECORD_EXTRA_ROLE_KEYS.map(key => `extra_roles.${key}`),
      ],
    },
    [fontControls[0]]: {
      kind: "widget", widget: "font", owner, config, covers: fontControls,
      owns: inline ? ["typography.display", "typography.body"] : ["typography.headline_font", "typography.body_font"],
    },
    "theme-fonts/sizes/heading-size": {
      kind: "scalar", owner, key: "existing:typography.display_size", path: "typography.display_size",
      valueMap: [
        { option: "Base", stored: "m" }, { option: "Large", stored: "l" },
        { option: "Extra large", stored: "xl" }, { option: "Huge", stored: "xxl" },
      ],
    },
  };
}

// Standalone theme screens choose their record once, before the inspector mounts its widgets.
// Configure only this page's bootstrap. The Worker-wide spec stays on the saved-theme format.
export function themeScreenClientScript(owner: "theme" | "funnel-theme"): string {
  const inlineBindings = owner === "funnel-theme" ? `
    var boot = document.getElementById('lg-inspector-bootstrap');
    if (boot) {
      var data = JSON.parse(boot.textContent);
      Object.assign(data.bindings, ${jsonForScriptTag(themeFormatBindings(owner))});
      boot.textContent = JSON.stringify(data);
    }` : "";
  // The catalogue draws a select without enumerated options. Use the same closed
  // list as the Theme manager's headlineTypeSelectRow (ui-theme-manager.ts:1201).
  return `(function () {
    ${inlineBindings}
    var select = document.querySelector('[data-insp-control="theme-fonts/sizes/heading-size-exact"] select');
    if (!select) return;
    select.setAttribute('data-insp-fixed-options', '');
    ${jsonForScriptTag(THEME_HEADLINE_PX_OPTIONS)}.forEach(function (px) {
      var option = document.createElement('option');
      option.value = String(px);
      option.textContent = px + ' px';
      select.appendChild(option);
    });
  }());\n${inspectorClientScript()}\n${fontUploadScript}`;
}

// Use the same multipart upload and returned storage_key as the Studio media picker
// (ui-section-studio.ts:16986). The media widget stages that reference in the binder.
const fontUploadScript = `(function () {
  var inspector = window.__LG_INSPECTOR__;
  var field = document.querySelector('[data-insp-control="${ownFontControl}"]');
  if (!inspector || !field) return;
  var ref = field.querySelector('[data-insp-media-key]');
  if (!ref) return;
  var slot = ref.closest('[data-insp-widget-slot]');
  ref.parentNode.hidden = true;
  var pick = document.createElement('button');
  pick.type = 'button';
  pick.className = 'btn btn-sm btn-outline';
  pick.textContent = 'Upload a font file';
  var fileInput = document.createElement('input');
  fileInput.setAttribute('type', 'file');
  fileInput.accept = '.woff2,.woff';
  fileInput.hidden = true;
  var current = document.createElement('output');
  current.setAttribute('aria-label', 'Current font file');
  var status = document.createElement('span');
  status.setAttribute('role', 'status');
  [pick, fileInput, current, status].forEach(function (node) { slot.appendChild(node); });
  var selection = 0;
  inspector.on('populate', function () {
    selection++;
    current.textContent = field.hasAttribute('data-insp-unavailable') ? '' : ref.value;
    status.textContent = '';
  });
  pick.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('input', function (event) { event.stopPropagation(); });
  fileInput.addEventListener('change', function (event) {
    event.stopPropagation();
    var file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file || pick.disabled || field.hasAttribute('data-insp-unavailable')) return;
    var version = ++selection;
    var format = /\\.(woff2?)$/i.exec(file.name);
    if (!format) { status.textContent = 'Choose a WOFF2 or WOFF file.'; return; }
    var form = new FormData();
    // Some file pickers omit the MIME type. The CMS checks the extension and file signature.
    form.append('file', file.slice(0, file.size, 'font/' + format[1].toLowerCase()), file.name);
    status.textContent = 'Uploading…';
    fetch('/api/admin/media/upload', { method: 'POST', credentials: 'same-origin', body: form })
      .then(function (response) { return response.json().then(function (reply) {
        if (!response.ok || !reply.item || !reply.item.storage_key) throw new Error(reply.error || 'Upload failed.');
        return reply.item.storage_key;
      }); }).then(function (key) {
        if (version !== selection || pick.disabled || field.hasAttribute('data-insp-unavailable')) return;
        ref.value = key;
        ref.dispatchEvent(new Event('input', { bubbles: true }));
        current.textContent = key;
        status.textContent = '';
      }).catch(function (error) {
        if (version === selection) status.textContent = error.message || 'Upload failed.';
      });
  });
}());`;

const bindings: Record<string, Binding> = {
  ...themeFormatBindings("theme"),
  [ownFontControl]: {
    kind: "widget", widget: "media", owner: "theme", covers: [ownFontControl],
    owns: [ownFont.path], config: { path: ownFont.path },
  },
  "theme-fonts/fonts/heading-weight": {
    kind: "scalar", owner: "theme", key: "existing:typography.headline_weight", path: "typography.headline_weight",
    absentOption: "Theme default",
    valueMap: THEME_HEADLINE_WEIGHTS.map(stored => ({ option: THEME_HEADLINE_WEIGHT_LABELS[stored], stored })),
  },
  // quotes-tabs/themes.ts:336, the Small/Medium/Large picker on inline themes.
  "theme-fonts/sizes/body-text-size": {
    kind: "scalar", owner: "funnel-theme", key: "existing:typography.size", path: "typography.size",
    valueMap: [{ option: "Small", stored: "s" }, { option: "Medium", stored: "m" }, { option: "Large", stored: "l" }],
  },
  // themes-handlers.ts:308 accepts fractional base sizes between 10 and 24 px.
  "theme-fonts/sizes/body-text-size-exact": {
    kind: "scalar", owner: "theme", key: "existing:typography.base_px", path: "typography.base_px",
    number: { min: 10, max: 24 },
  },
  "theme-fonts/sizes/heading-size-exact": {
    kind: "scalar", owner: "theme", key: "existing:typography.headline_px", path: "typography.headline_px",
    absentOption: "Theme default", number: { min: THEME_HEADLINE_PX_OPTIONS[0], max: THEME_HEADLINE_PX_OPTIONS.at(-1) },
  },
  "theme-fonts/sizes/line-height": themeChoice("K8a-02", [
    { option: "Tight", stored: "tight" }, { option: "Normal", stored: "normal" }, { option: "Airy", stored: "airy" },
  ]),
  "theme-fonts/sizes/small-labels": themeChoice("K8a-03", [
    { option: "As written", stored: "as_written" }, { option: "CAPITALS, spaced", stored: "capitals_spaced" },
  ]),
  "part-defaults/shapes/corners": {
    kind: "scalar", owner: "theme", key: "K8a-20",
    // Picking a picture clears the exact radius, which otherwise takes precedence.
    path: "dyn.shape.radius_px",
    valueMap: ["Square", "Soft", "Rounded", "Round", "Pill"].map(option => ({
      option, stored: option.toLowerCase(), path: "dyn.shape.corners",
    })),
  },
  "part-defaults/shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px": {
    kind: "scalar", owner: "theme", key: "K8a-20", path: "dyn.shape.radius_px",
    number: { min: 0, max: 48 },
  },
  "part-defaults/shapes/borders": {
    kind: "scalar", owner: "theme", key: "K8a-20", path: "dyn.shape.border",
    valueMap: ["None", "Thin", "Medium", "Thick"].map(option => ({ option, stored: option.toLowerCase() })),
  },
  "part-defaults/motion/btns-5": { kind: "action", action: "replay-motion" },
};

const boundControls = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "8b",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !boundControls.has(id)),
  pendingReasons: {
    "theme-colours/readable/readability-check-every-text-on-its-background":
      "NEEDS: expose the L8b-10 readability table in the colour widget.",
    "theme-colours/readable/brand-as-link-text-is-hard-to-read-on-the-page-suggested-ff6":
      "NEEDS: connect the L8b-10 and L8b-10b suggestion buttons to the colour widget.",
    "theme-colours/readable/warn-me-while-i-pick-a-colour-same-check-as-the-publish-chec":
      "NEEDS: connect the L8b-10 screen preference to the colour widget.",
    "theme-fonts/sizes/size-scale-phone-desktop":
      "NEEDS: expose the L8b-11 size-scale table as an inspector read-only provider.",
  },
};
