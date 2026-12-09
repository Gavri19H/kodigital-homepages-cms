import { DEFAULT_FRAME_TEMPLATE_ID, FRAME_TEMPLATES } from "../../../../public/leadgen/designs/frames";
import {
  FUNNEL_TOKEN_ROLES, THEME_HEADLINE_PX_OPTIONS, THEME_HEADLINE_WEIGHTS, THEME_HEADLINE_WEIGHT_LABELS,
  THEME_RECORD_EXTRA_ROLE_KEYS, THEME_RECORD_ROLE_KEYS,
  type ThemeButtonDefaults, type ThemeCardDefaults,
} from "../../../../public/leadgen/designs/theme";
import { ALL_KEYS } from "../../../../public/leadgen/dynamic/keys";
import { VISUAL_PALETTE } from "../../../../public/leadgen/dynamic/l6/theme-visuals";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { mediaFieldMarkup } from "../../quotes-tabs/shared";
import { FRAME_HEADER_CONTROLS_SCRIPT, FUNNEL_LOGO_PICK_SCRIPT } from "../../quotes-tabs/templates";
import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf, inspectorClientScript } from "../engine";
import { renderControl } from "../render";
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

function themeKey(keyId: string, owner: "theme" | "frame" | "quote-area:progress" = "theme") {
  const key = ALL_KEYS.find(def => def.id === keyId);
  if (key?.record !== owner) throw new Error(`Missing ${owner} key ${keyId}`);
  return key;
}

function themeChoice(keyId: string, valueMap: NonNullable<ScalarBinding["valueMap"]>): ScalarBinding {
  const key = themeKey(keyId);
  return { kind: "scalar", owner: "theme", key: key.id, path: key.path, valueMap };
}

const ownFont = themeKey("K8a-01");
const ownFontControl = "theme-fonts/fonts/your-own-font";

const header = "theme-header/header/";
const extras = "theme-header/extras/";
const style = "theme-progress/style/";
const look = "theme-progress/look/";
const logoFile = header + "logo-file-cms-media-library";
const markerImage = style + "marker-image";
const screenCounter = header + "screen-counter-today-s-progress-counter-shown-in-the-header";
const counterSide = header + "counter-side";
const tagline = extras + "tagline-under-the-logo";
const taglineSource = extras + "tagline-text";
const ownTagline = extras + "own-tagline";
const hideUnmapped = style + "hide-on-screens-that-are-in-no-step";
const countCurrent = style + "count-the-current-screen-as-done";
const track = look + "track-same-colour-as-chart-colours-track";

function choices(options: Record<string, string>): NonNullable<ScalarBinding["valueMap"]> {
  return Object.entries(options).map(([option, stored]) => ({ option, stored }));
}

function frameField(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "frame", key: "existing:" + path, path, ...options };
}

function keyedField(id: string, owner: "frame" | "quote-area:progress", options: Partial<ScalarBinding> = {}): ScalarBinding {
  const key = themeKey(id, owner);
  return { kind: "scalar", owner, key: key.id, path: key.path, ...options };
}

const sizes = choices({ Small: "s", Medium: "m", Large: "l" });
const alignment = choices({ Left: "left", Centre: "center", Right: "right" });
const phonePositions = choices({ "Top of page": "top", "Under the header": "under_header" });
const counterPlace = themeKey("K8a-05", "quote-area:progress");
const counterFormat = themeKey("K8a-19", "quote-area:progress");
const counterSideKey = themeKey("K8a-06", "quote-area:progress");
const taglineSourceKey = themeKey("K8a-08", "frame");

// These screen-local uses of the inspector's dyn-group widget collect coupled
// fields on one owner. The standalone page installs their populate/collect code.
const headerProgressBindings: Record<string, Binding> = {
  [header + "show-the-header"]: frameField("header.enabled", { absentOption: "Frame default" }),
  [logoFile]: {
    kind: "widget", widget: "media", owner: "frame", config: { path: "header.logo_media_id" },
    covers: [logoFile], owns: ["header.logo_media_id", "header.logo_source"],
  },
  [header + "logo-size"]: frameField("header.logo_size", { valueMap: sizes }),
  [header + "logo-size-on-phones"]: frameField("mobile.logo_size", { absentOption: "Same", valueMap: sizes }),
  [header + "alignment"]: frameField("header.logo_align", { valueMap: alignment }),
  [header + "brand-name-from-site-settings-override-here"]: keyedField("K8a-04", "frame"),
  [screenCounter]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_header_counter" }, owner: "quote-area:progress",
    covers: [screenCounter, counterSide], owns: [counterPlace.path, counterFormat.path, counterSideKey.path, "counter.hide_on"],
  },
  [header + "header-stays-on-top-while-scrolling"]: frameField("header.sticky", { absentOption: "Frame default" }),
  [header + "header-background"]: keyedField("K8a-07", "frame", { colour: "theme-role", absentOption: "Theme: Page" }),
  [tagline]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_header_tagline" }, owner: "frame",
    covers: [tagline, taglineSource, ownTagline], owns: ["header.tagline", taglineSourceKey.path],
  },
  [extras + "secure-badge"]: frameField("header.secure_badge.enabled", { absentOption: "Frame default" }),
  [extras + "badge-text"]: frameField("header.secure_badge.text"),
  // frames.ts:72–77 accepts the built-in styles and the registered dyn_sections style.
  [style + "style"]: frameField("progress.style", { valueMap: choices({
    Off: "hidden", "Thin bar": "bar", "Named steps": "dyn_sections", Numbered: "numbered",
    Dots: "dots", Percent: "percent", "Icon on track": "icon_on_track",
  }) }),
  [style + "marker-icon-on-track"]: frameField("progress.icon", { valueMap: choices({
    Dot: "dot", Car: "car", Shield: "shield", Check: "check", Star: "star", "Site logo": "site_logo", "My image": "custom",
  }) }),
  [markerImage]: {
    kind: "widget", widget: "media", owner: "frame", config: { path: "progress.icon_media_id" },
    covers: [markerImage], owns: ["progress.icon_media_id"],
  },
  [style + "fills-by"]: keyedField("K6a-43", "quote-area:progress", {
    absentOption: "Screens passed", valueMap: choices({ "Screens passed": "screens_passed", "Steps passed": "steps_passed" }),
  }),
  [hideUnmapped]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "theme_progress_sections" }, owner: "quote-area:progress",
    covers: [hideUnmapped, countCurrent], owns: ["sections.hide_unmapped", "sections.count_current"],
  },
  [look + "colour"]: frameField("progress.color_role", { colour: "theme-role" }),
  [track]: { kind: "scalar", owner: "theme", key: "existing:dyn.visuals.track", path: "dyn.visuals.track", absentOption: "Theme: Border" },
  [look + "show-the-label-e-g-step-2-of-5"]: frameField("progress.show_label", { absentOption: "Frame default" }),
  [look + "alignment"]: frameField("progress.align", { valueMap: alignment }),
  [look + "position"]: frameField("progress.position", { valueMap: [
    ...phonePositions, ...choices({ "Above the question": "above_unit", "Inside the card": "in_card" }),
  ] }),
  [look + "position-on-phones"]: frameField("mobile.progress_position", { absentOption: "Same", valueMap: phonePositions }),
  [look + "thickness"]: frameField("progress.thickness", { valueMap: choices({ Thin: "s", Medium: "m", Thick: "l" }) }),
  [look + "width"]: frameField("progress.width", { valueMap: choices({ "Content width": "content", "Full width": "full" }) }),
  [look + "stays-on-top-while-scrolling"]: frameField("progress.sticky", { absentOption: "Frame default" }),
};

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
    Object.assign(data.bindings, ${jsonForScriptTag(themeFormatBindings(owner))});
    updated = true;` : "";
  // Use the existing frame widget with just its media field on this page. Rendering
  // its full Templates form into a single row would also mount unrelated quote editors.
  const mediaFields = {
    [logoFile]: '<input type="hidden" data-frame-key="header.logo_source">' +
      mediaFieldMarkup("data-frame-key", "header.logo_media_id", "Logo file (CMS Media library)"),
    [markerImage]: mediaFieldMarkup("data-frame-key", "progress.icon_media_id", "Marker image"),
  };
  // The catalogue draws a select without enumerated options. Use the same closed
  // list as the Theme manager's headlineTypeSelectRow (ui-theme-manager.ts:1201).
  return `(function () {
    var boot = document.getElementById('lg-inspector-bootstrap');
    if (boot) {
      var data = JSON.parse(boot.textContent);
      var updated = false;
      ${inlineBindings}
      var mediaFields = ${jsonForScriptTag(mediaFields)};
      Object.keys(mediaFields).forEach(function (id) {
        var slot = document.querySelector('[data-insp-control="' + id + '"] [data-insp-widget-slot]');
        if (!slot) return;
        data.bindings[id].widget = 'frame';
        slot.setAttribute('data-insp-widget-slot', 'frame');
        slot.innerHTML = mediaFields[id] + '<dl data-frame-stored-details hidden></dl>';
        updated = true;
      });
      if (updated) boot.textContent = JSON.stringify(data);
    }
    var select = document.querySelector('[data-insp-control="theme-fonts/sizes/heading-size-exact"] select');
    if (!select) return;
    select.setAttribute('data-insp-fixed-options', '');
    ${jsonForScriptTag(THEME_HEADLINE_PX_OPTIONS)}.forEach(function (px) {
      var option = document.createElement('option');
      option.value = String(px);
      option.textContent = px + ' px';
      select.appendChild(option);
    });
  }());\n${inspectorClientScript()}\n${headerProgressClientScript()}\n${fontUploadScript}`;
}

// A group anchor has the widget slot. Its covered siblings already have their
// catalogue inputs. Use the same renderer for the anchor's own input.
function groupInput(id: string): string {
  const entry = CATALOGUE.find(screen => screen.id === id.split("/")[0]);
  const control = entry!.controls.find(item => item.id === id)!;
  return jsonForScriptTag(renderControl(control, undefined, id));
}

function headerProgressClientScript(): string {
  const frameDefaults = Object.fromEntries(Object.entries(FRAME_TEMPLATES).map(([id, { defaults }]) =>
    [id, { header: defaults.header, progress: defaults.progress }]));
  // dynamic/l6/theme-tab.ts paletteChoices names the saved Visuals colours.
  const visualNames = {
    primary: "Main colour", "primary-dark": "Main colour dark", accent: "Accent", card: "Card", border: "Border",
    success: "Success", error: "Error", "primary-wash": "Main colour light", text: "Text",
  } satisfies Record<(typeof VISUAL_PALETTE)[number], string>;
  return `(function () {
    function field(id) { return document.querySelector('[data-insp-control="' + id + '"]'); }
    var headerPanel = document.querySelector('[data-insp-entry="theme-header"]');
    var progressPanel = document.querySelector('[data-insp-entry="theme-progress"]');
    if (!headerPanel && !progressPanel) return;
    var inspector = window.__LG_INSPECTOR__;
    if (!inspector) return;
    var bindings = JSON.parse(document.getElementById('lg-inspector-bootstrap').textContent).bindings;
    var defaults = ${jsonForScriptTag(frameDefaults)};
    // studio-slots.ts supplies this group registry inside Studio. Standalone
    // theme screens use the same widget adapter without mounting the section editor.
    var registry = window.__LG_STUDIO_DYN__ || (window.__LG_STUDIO_DYN__ = {
      _groups: Object.create(null), group: function (key, impl) { this._groups[key] = impl; }
    });
    function anchor(id, html, selector) {
      var slot = field(id).querySelector('[data-insp-widget-slot]');
      var sample = document.createElement('div');
      sample.innerHTML = html;
      var input = sample.querySelector(selector);
      slot.appendChild(input);
      return input;
    }
    function put(obj, key, value) {
      if (value === undefined) delete obj[key];
      else obj[key] = value;
    }
    function chips(group, labels, current, disabled) {
      var buttons = group.querySelectorAll('[data-insp-option]');
      Array.prototype.forEach.call(buttons, function (button, index) {
        button.setAttribute('aria-pressed', String(labels[index] === current));
        button.disabled = !!disabled;
      });
      var kept = group.querySelector('[data-insp-custom-kept]');
      if (kept) group.removeChild(kept);
      if (current !== undefined && labels.indexOf(current) < 0) {
        kept = document.createElement('button');
        kept.type = 'button';
        kept.disabled = true;
        kept.setAttribute('data-insp-custom-kept', '');
        kept.setAttribute('aria-pressed', 'true');
        kept.setAttribute('title', String(current));
        kept.textContent = 'Custom (kept)';
        group.appendChild(kept);
      }
    }
    function choose(group, values, id, apply) {
      Array.prototype.forEach.call(group.querySelectorAll('[data-insp-option]'), function (button, i) {
        button.addEventListener('click', function (event) {
          if (button.disabled) return;
          event.stopPropagation();
          apply(values[i]);
          inspector.onInput(id);
        });
      });
    }
    // The binder owns the sparse frame. Display its effective template values without staging overrides.
    function showFrameDefaults(panel, mediaId) {
      var mediaField = field(mediaId);
      var slot = mediaField.querySelector('[data-insp-widget-slot]');
      var state, edited = new Set();
      function remember(event) { edited.add(event.target.closest('[data-insp-control]')); }
      panel.addEventListener('input', remember);
      panel.addEventListener('change', remember);
      panel.addEventListener('click', remember);
      function read(record, path) {
        return path.split('.').reduce(function (current, key) { return current && current[key]; }, record);
      }
      function paint() {
        if (!slot.frameState || panel.hidden || mediaField.hasAttribute('data-insp-unavailable')) return;
        if (state !== slot.frameState) { state = slot.frameState; edited.clear(); }
        var effective = state.effective;
        var inherited = defaults[effective.template] || defaults[${jsonForScriptTag(DEFAULT_FRAME_TEMPLATE_ID)}];
        Array.prototype.forEach.call(panel.querySelectorAll('[data-insp-control]'), function (row) {
          var binding = bindings[row.getAttribute('data-insp-control')];
          if (!binding || binding.kind !== 'scalar' || binding.owner !== 'frame' || edited.has(row)) return;
          // An absent phone override displays Same, independent of the desktop value.
          if (binding.path.indexOf('mobile.') === 0 || row.querySelector('[data-insp-custom-kept]')) return;
          var value = read(effective, binding.path);
          if (value === undefined) value = read(inherited, binding.path);
          if (value == null) return;
          if (binding.valueMap) {
            var choice = binding.valueMap.find(function (item) { return item.stored === value; });
            if (choice) Array.prototype.forEach.call(row.querySelectorAll('[data-insp-option]'), function (button) {
              button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === choice.option));
            });
          } else {
            var input = row.querySelector('[data-insp-input]');
            if (row.getAttribute('data-insp-type') === 'toggle') input.checked = value === true;
            else input.value = String(value);
          }
        });
      }
      inspector.on('populate', paint);
      // A secondary frame provider can finish after the primary page has populated.
      if (typeof MutationObserver === 'function') {
        new MutationObserver(paint).observe(mediaField, { attributes: true, attributeFilter: ['data-insp-unavailable'] });
      }
    }
    ${FUNNEL_LOGO_PICK_SCRIPT}
    function mediaRow(id, path, logo) {
      var slot = field(id).querySelector('[data-insp-widget-slot]');
      var input = slot.querySelector('[data-frame-key="' + path + '"]');
      var media = input.closest('[data-media-field]');
      var pick = media.querySelector('[data-media-choose]');
      pick.textContent = logo ? 'Pick from the Media library' : 'Choose an image';
      if (logo) {
        var upload = document.createElement('button');
        upload.type = 'button';
        upload.className = pick.className;
        upload.textContent = 'Upload to the Media library';
        var file = document.getElementById('lg-media-upload-file');
        upload.disabled = !file || !slot.closest('#lg-quote-editor');
        upload.addEventListener('click', function () { pick.click(); file.click(); });
        media.appendChild(upload);
        media.appendChild(pick);
        media.appendChild(media.querySelector('[data-media-clear]'));
      } else {
        // The CMS chooser writes its hidden input directly, also after an upload.
        onFunnelLogoPicked(input, function () { if (input.framePicking) inspector.onInput(id); });
      }
    }
    function counterControls() {
      var formatGroup = anchor(${jsonForScriptTag(screenCounter)}, ${groupInput(screenCounter)}, '[role="group"]');
      var sideGroup = field(${jsonForScriptTag(counterSide)}).querySelector('[role="group"]');
      var formats = ['off', 'number', 'step_words'], sides = ['left', 'right'];
      var savedCounter, initialFormat, chosenFormat, chosenSide;
      function paintCounter() {
        chips(formatGroup, formats, chosenFormat);
        chips(sideGroup, sides, chosenSide, chosenFormat === 'off');
      }
      choose(formatGroup, formats, ${jsonForScriptTag(screenCounter)}, function (value) { chosenFormat = value; paintCounter(); });
      choose(sideGroup, sides, ${jsonForScriptTag(screenCounter)}, function (value) { chosenSide = value; paintCounter(); });
      registry.group('theme_header_counter', {
        populate: function (record) {
          savedCounter = record.counter || {};
          // renderHeaderCounter (designs/frame.ts:428) requires both the header placement and a format.
          initialFormat = savedCounter.place === 'header' ? (savedCounter.format || 'off') : savedCounter.place || 'off';
          chosenFormat = initialFormat;
          chosenSide = savedCounter.side || 'right';
          paintCounter();
        },
        collect: function (record) {
          var counter = record.counter || (record.counter = {});
          var changedFormat = chosenFormat !== initialFormat;
          var off = chosenFormat === 'off';
          // progress-area.ts readCounter requires hide_on and forbids side or format when place is absent.
          if (off) {
            ['place', 'format', 'side'].forEach(function (key) {
              put(counter, key, changedFormat ? undefined : savedCounter[key]);
            });
            if (savedCounter.hide_on === undefined) delete counter.hide_on;
          } else {
            put(counter, 'place', changedFormat ? 'header' : savedCounter.place);
            put(counter, 'format', changedFormat ? chosenFormat : savedCounter.format);
            put(counter, 'side', chosenSide === (savedCounter.side || 'right') ? savedCounter.side : chosenSide);
            if (counter.hide_on === undefined) counter.hide_on = [];
          }
        }
      });
    }
    function taglineControls() {
      var toggle = anchor(${jsonForScriptTag(tagline)}, ${groupInput(tagline)}, '[data-insp-input]');
      var sourceGroup = field(${jsonForScriptTag(taglineSource)}).querySelector('[role="group"]');
      var own = field(${jsonForScriptTag(ownTagline)}).querySelector('input');
      var source = document.createElement('input');
      source.type = 'hidden';
      source.setAttribute('data-frame-key', 'header.tagline_source');
      toggle.parentNode.appendChild(source);
      toggle.setAttribute('data-header-toggle', 'header.tagline');
      own.setAttribute('data-frame-key', 'header.tagline');
      var sources = ['site', 'own'], taglineEdits, savedHeader, shownSource;
      var headerSlot = field(${jsonForScriptTag(logoFile)}).querySelector('[data-insp-widget-slot]');
      function paintLogoSource() {
        if (headerPanel.hidden || !headerSlot.frameState || field(${jsonForScriptTag(logoFile)}).hasAttribute('data-insp-unavailable')) return;
        var source = headerSlot.querySelector('[data-frame-key="header.logo_source"]');
        chips(field(${jsonForScriptTag(header + "logo")}).querySelector('[role="group"]'), ['site', 'manual'], source.value, true);
      }
      inspector.on('populate', paintLogoSource);
      inspector.on('changes', paintLogoSource);
      function paintSource() { chips(sourceGroup, sources, source.value || (own.value.trim() ? 'own' : 'site')); }
      function writeTagline(input, explicit) {
        if (input === source) {
          // An older own tagline has no source key. Keep that representation when reselected.
          taglineEdits.tagline_source = !explicit && source.value === 'own' && !shownSource && own.value.trim()
            ? savedHeader.tagline_source : source.value;
        }
        else taglineEdits.tagline = own.value || null;
        paintSource();
      }
      ${FRAME_HEADER_CONTROLS_SCRIPT}
      var paintTagline = wireHeaderAndPhoneControls(headerPanel, writeTagline);
      choose(sourceGroup, sources, ${jsonForScriptTag(tagline)}, function (value) {
        if (toggle.checked && value === (source.value || (own.value.trim() ? 'own' : 'site'))) return;
        source.value = value;
        writeTagline(source);
        toggle.checked = true;
        own.disabled = false;
      });
      function editOwn() {
        taglineEdits.tagline = own.value === (savedHeader.tagline || '') ? savedHeader.tagline : own.value || null;
        paintSource();
      }
      own.addEventListener('input', editOwn);
      own.addEventListener('change', editOwn);
      registry.group('theme_header_tagline', {
        populate: function (record) {
          savedHeader = record.header || {};
          taglineEdits = {};
          var shown = headerSlot.frameState && headerSlot.frameState.effective.header || savedHeader;
          own.value = shown.tagline || '';
          shownSource = shown.tagline_source;
          source.value = shownSource || '';
          paintTagline(true);
          paintSource();
          // Secondary frame providers can finish after the primary populate event.
          Promise.resolve().then(paintLogoSource);
        },
        collect: function (record) {
          Object.keys(taglineEdits).forEach(function (key) { put(record.header || (record.header = {}), key, taglineEdits[key]); });
        }
      });
    }
    function sectionFlags() {
      var hide = anchor(${jsonForScriptTag(hideUnmapped)}, ${groupInput(hideUnmapped)}, '[data-insp-input]');
      var count = field(${jsonForScriptTag(countCurrent)}).querySelector('input');
      var stepNote = document.createElement('span');
      stepNote.className = 'form-help';
      stepNote.textContent = 'Add a progress step first.';
      hide.parentNode.appendChild(stepNote);
      var savedSections;
      registry.group('theme_progress_sections', {
        populate: function (record) {
          savedSections = record.sections;
          var ready = !!(savedSections && savedSections.segments && savedSections.segments.length);
          hide.disabled = count.disabled = !ready;
          hide.checked = ready && savedSections.hide_unmapped === true;
          count.checked = ready && savedSections.count_current === true;
          stepNote.hidden = ready;
        },
        collect: function (record) {
          if (!record.sections || !savedSections || hide.disabled) return;
          put(record.sections, 'hide_unmapped', hide.checked === (savedSections.hide_unmapped === true)
            ? savedSections.hide_unmapped : hide.checked);
          put(record.sections, 'count_current', count.checked === (savedSections.count_current === true)
            ? savedSections.count_current : count.checked);
        }
      });
    }
    function trackControl() {
      // The shared chart track uses the Visuals palette, whose names differ from frame roles.
      var trackSelect = field(${jsonForScriptTag(track)}).querySelector('select');
      var inherit = trackSelect.querySelector('[data-insp-absent]');
      trackSelect.textContent = '';
      trackSelect.appendChild(inherit);
      var visualNames = ${jsonForScriptTag(visualNames)};
      Object.keys(visualNames).forEach(function (name) {
        var option = document.createElement('option');
        option.value = name;
        option.textContent = visualNames[name];
        trackSelect.appendChild(option);
      });
      var custom = document.createElement('input');
      custom.setAttribute('type', 'color');
      custom.setAttribute('aria-label', 'Custom track colour');
      trackSelect.parentNode.appendChild(custom);
      var hex = /^#[0-9a-f]{6}$/i;
      function showCustomColour() { if (hex.test(trackSelect.value)) custom.value = trackSelect.value; }
      inspector.on('populate', showCustomColour);
      // The Visuals editor accepts a six-digit custom colour as well as a palette name.
      custom.addEventListener('click', showCustomColour);
      custom.addEventListener('input', function (event) { event.stopPropagation(); });
      custom.addEventListener('change', function (event) {
        event.stopPropagation();
        if (trackSelect.disabled || !hex.test(custom.value) || trackSelect.value === custom.value) return;
        var option = trackSelect.querySelector('[data-insp-record-option]');
        if (option) trackSelect.removeChild(option);
        option = document.createElement('option');
        option.setAttribute('data-insp-record-option', '');
        option.value = option.textContent = custom.value;
        trackSelect.appendChild(option);
        trackSelect.value = custom.value;
        inspector.onInput(${jsonForScriptTag(track)});
      });
    }
    if (headerPanel) {
      showFrameDefaults(headerPanel, ${jsonForScriptTag(logoFile)});
      mediaRow(${jsonForScriptTag(logoFile)}, 'header.logo_media_id', true);
      counterControls();
      taglineControls();
    }
    if (progressPanel) {
      showFrameDefaults(progressPanel, ${jsonForScriptTag(markerImage)});
      mediaRow(${jsonForScriptTag(markerImage)}, 'progress.icon_media_id', false);
      sectionFlags();
      trackControl();
    }
  }());`;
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
  ...headerProgressBindings,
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
    [header + "logo"]: "NEEDS: a frame logo source for No logo. header.logo_source accepts site, manual and cms_fallback.",
    [header + "logo-description-for-screen-readers"]: "NEEDS: a header logo description field in FrameHeaderConfig. logo_alt belongs to footer logo blocks.",
    [style + "step-names-named-steps"]: "NEEDS: a sections.segments widget that edits both step names and their assigned screens.",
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
