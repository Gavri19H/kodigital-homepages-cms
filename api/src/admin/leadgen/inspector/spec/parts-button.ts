import { buttonGate } from "./button-gate";
import { buttonPixelLimits } from "../../../../public/leadgen/dynamic/l4/button-action";
import { questionField } from "../widgets/r6/p04-ids";
import { embedFn } from "../../embed-fn";
import { isButtonPartId } from "../../../../public/leadgen/dynamic/l4/shared/types";
import { allControlsOf, std } from "../engine";
import type { Binding, ControlId, ScalarBinding, SpecFile } from "../types";
import { mechanismRows } from "./pending/mechanisms";

const entries = ["part-button"] as const;
const controls = allControlsOf(entries);

// Resolve the catalogue's actual ID, including its tab and any intervening group.
function control(leaf: string): ControlId {
  const matches = controls.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Button control named "${leaf}".`);
  return matches[0]!;
}

/** G2 (S2-T3v): the classic page engine never draws this saved value (a classic page, the preview and Play), so the
 *  Studio hides the row on a classic funnel (studio-records.ts hideDynOnlyRows). */
type ClassicHidden = { classicHidden?: true };

function existing(
  path: string, source: string, options: Pick<ScalarBinding, "absentOption" | "valueMap" | "colour"> & ClassicHidden,
): ScalarBinding & ClassicHidden {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

// Every control the Button action editor draws: the action, its settings and the icon.
const actionRows = [
  "on-tap", "screen", "link-on-iphone", "link-on-android", "link-elsewhere-required", "open-in", "pop-up", "price-list",
  "also-close-the-pop-up", "then-open-a-pop-up", "part-to-scroll-to", "hidden-answer-to-copy", "value-to-copy",
  "label-after-copying", "hide-the-button-when-there-is-nothing-to-copy", "then-go-to", "icon", "icon-position",
];

function pixels(key: keyof typeof buttonPixelLimits): ScalarBinding {
  const [min, max] = buttonPixelLimits[key];
  const path = "props.dyn.button_look." + key;
  return { kind: "scalar", owner: "part", path, key: "existing:" + path + " (l4/button-action.ts)",
    absentOption: "", number: { min, max, step: 1 } };
}

const pinned = { control: control("position"), equals: [
  "Stuck to the bottom", "Stuck to the bottom after the first part scrolls away",
] };
const bindings: Record<ControlId, Binding> = {
  [control("label-size")]: pixels("label_px"),
  [control("label-weight")]: { ...existing("props.dyn.button_look.label_weight", "l4/button-action.ts", {
    absentOption: "Theme", valueMap: [
      { option: "Regular", stored: 400 }, { option: "Semi-bold", stored: 600 }, { option: "Bold", stored: 700 },
    ],
  }) },
  [control("side-inset-when-pinned")]: { ...pixels("inset_px"), showIf: pinned },
  [control("bottom-inset-when-pinned")]: { ...pixels("bottom_px"), showIf: pinned },
  [control("maximum-pinned-width")]: { ...pixels("max_width_px"), showIf: pinned },
  [control("white-fade-behind-the-button")]: {
    ...existing("props.dyn.button_look.fade", "l4/button-action.ts", {}), showIf: pinned,
  },
  [control("shadow")]: questionField(control("shadow"), "button-shadow", "props.dyn.button_style.shadow"),
  [control("alignment")]: { kind: "scalar", owner: "part", path: "props.dyn.button_style.align", key: "KR6-P04-10", absentOption: "Centre",
    valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "center" }, { option: "Right", stored: "right" }] },
  ...std("part-button"),
  // Auto after another width leaves an empty layout, and the save check refuses any layout on the Continue button.
  "part-button/style/more-style/width-in-its-row": { ...std("part-button")["part-button/style/more-style/width-in-its-row"], pruneEmpty: true } as ScalarBinding,
  [control("label")]: existing("props.label", "ui-section-studio.ts:2889", { absentOption: "" }),
  [control("small-line-under-the-label")]: {
    kind: "scalar", owner: "part", path: "props.dyn.button_look.sub_line", key: "K5b-01", absentOption: "",
  },
  [control("look")]: {
    kind: "scalar", owner: "part", path: "props.dyn.button_look.look", key: "K5b-02", seed: "drawn",
    valueMap: [
      { option: "Filled", stored: "fill" },
      { option: "Outline", stored: "outline" },
      { option: "Soft", stored: "soft" },
      { option: "Text link", stored: "text_link" },
    ],
  },
  // components/presets.ts:4732: only the newer engine (and the classic canvas) draws saved corners.
  [control("corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
    classicHidden: true,
    absentOption: "Funnel default",
    valueMap: [
      { option: "Square", stored: "sharp" },
      { option: "Rounded", stored: "rounded" },
      { option: "Pill", stored: "pill" },
    ],
  }),
  [control("size")]: existing("design_overrides.size.height", "ui-section-studio.ts:11243", {
    valueMap: [
      { option: "Small", stored: "small" },
      { option: "Medium", stored: "medium" },
      { option: "Large", stored: "large" },
    ],
  }),
  [control("width")]: {
    kind: "scalar", owner: "part", path: "props.dyn.button_look.width", key: "K5b-42", seed: "drawn",
    valueMap: [
      { option: "Fits the text", stored: "fit" },
      { option: "Full width", stored: "full" },
    ],
  },
  [control("letters")]: {
    kind: "scalar", owner: "part", path: "props.dyn.button_look.letters", key: "K5b-41", seed: "drawn",
    valueMap: [
      { option: "Aa", stored: "as_typed" },
      { option: "CAPITALS, spaced", stored: "caps_spaced" },
    ],
  },
  // The Studio removes the entire stick group when the operator chooses normal flow.
  [control("position")]: existing("props.dyn.stick", "dynamic/l3/container.ts:858", {
    absentOption: "After the parts",
    valueMap: [
      { option: "Stuck to the bottom", stored: { to: "bottom" } },
      { option: "Stuck to the top", stored: { to: "top" } },
      { option: "Stuck to the bottom after the first part scrolls away", stored: { to: "bottom_after_first" } },
    ],
  }),
  [control("colour")]: existing("design_overrides.buttonBackground", "components/presets.ts:4619", {
    colour: "theme-role", absentOption: "Theme: Button",
  }),
  // dynamic/l4/button-inspector.ts (the Studio's Button action editor) collects only the chosen
  // action, keeps its icon, checks the required fallback link and reconciles copy_secret.
  // In this editor it moves each field into its catalogue row (intoRows).
  [control("on-tap")]: {
    kind: "widget", owner: "part", widget: "dyn-group", config: { groupKey: "button_action" },
    covers: actionRows.map(control), owns: ["props.dyn.button_action", "props.dyn.copy_secret"],
  },
  [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
  [control("when-it-turns-on")]: {
    kind: "scalar", owner: "part", path: "props.dyn.motion.turns", key: "K7b-01", seed: "drawn",
    absentOption: "None",
    valueMap: [
      { option: "None", stored: "none" },
      { option: "Pulse once", stored: "pulse_once" },
      { option: "Glow", stored: "glow" },
    ],
  },
  [control("can-be-tapped")]: buttonGate.canBeTapped,
  [control("which-part")]: buttonGate.whichPart,
  [control("wait-after-the-button-appears")]: buttonGate.delay,
  [control("disabled-fill")]: {
    kind: "scalar", owner: "part", key: "existing:props.dyn.button_look.disabled_fill (l4/button-action.ts)",
    path: "props.dyn.button_look.disabled_fill", pruneEmpty: true, colour: "theme-role", absentOption: "Theme",
  },
  [control("until-then")]: buttonGate.untilThen,
};

const pendingReasons: Record<ControlId, string> = {
};

const bound = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "3",
  entries,
  bindings,
  pending: controls.filter(id => !bound.has(id)),
  pendingReasons: mechanismRows("part-button", pendingReasons, "INLINE"),
};

export const typeMap: Readonly<Record<string, string>> = { ContinueButton: "part-button" };

// Runs when the inspector receives the section record, including a late detail load.
export const buttonTimingFieldsScript = `
  function partFinishesForm(binding, section) {
    var entry = (binding.valueMap || []).filter(function (item) { return item.option === 'When a part finishes'; })[0];
    if (!entry) return;
    var timing = section && section.continue_timing;
    var mode = timing && typeof timing === 'object' ? timing.mode : undefined;
    var slides = mode === 'slides';
    if (mode !== 'slides' && mode !== 'visual') {
      var studio = window.__LG_INSPECTOR__.studio;
      var content = (studio && studio.state && studio.state().content) || (section && section.content);
      // RULING C-23: a Visual inside a deck finishes with the deck (the deck wins: slides form); only a Visual outside
      // every deck makes the screen's part the visual one.
      var deck = false, visualOutside = false;
      (function scan(list, inDeck) {
        if (!Array.isArray(list)) return;
        list.forEach(function (part) {
          if (!part || typeof part !== 'object') return;
          var show = part.props && part.props.dyn && part.props.dyn.show_as;
          var isDeck = !!(show && show.mode === 'slides' && !show.scroll_s && part.children && part.children.length);
          if (isDeck) deck = true;
          if ((part.type === 'Visual' || part.type === 'LoadingSteps') && !inDeck) visualOutside = true;
          scan(part.children, inDeck || isDeck);
        });
      }(content && content.components, false));
      slides = deck && !visualOutside;
    }
    entry.stored = slides ? { mode: 'slides', after: 'unlock' } : { mode: 'visual', after: 'unlock' };
    var valid = binding.valueMap.filter(function (item) { return item.option === 'When the answers on this screen are valid'; })[0];
    valid.stored = mode === 'valid_answers' ? timing : { mode: 'valid_answers' };
    if ((mode === 'visual' || mode === 'slides') && timing.after === 'unlock') entry.stored = timing;
  }
  function prepareButtonTimingField(binding, field, section) {
    if (binding.kind === 'scalar' && binding.path === 'continue_timing') partFinishesForm(binding, section);
    if (binding.key !== 'K5b-43' && binding.key !== 'K5b-44') return true;
    var timing = section.continue_timing;
    if (!timing) return false;
    var studio = window.__LG_INSPECTOR__.studio;
    var content = section.content || (studio && studio.state && studio.state().content);
    if (binding.key === 'K5b-44') {
      // The visual timing's existing "until" belongs to the visual producer.
      // A validation or slide hold uses "wait" and dims by default.
      if (timing.mode === 'visual') {
        binding.path = 'continue_timing.until';
        return true;
      }
      if (timing.mode !== 'valid_answers' && !(timing.mode === 'slides' && timing.after === 'unlock')) return false;
      if (timing.mode === 'valid_answers' && content && Array.isArray(content.components)) {
        function hasAnswer(part) {
          return !!(part && (part.internal_field || part.required || (Array.isArray(part.children) && part.children.some(hasAnswer))));
        }
        if (!content.components.some(hasAnswer)) return false;
      }
      binding.path = 'continue_timing.wait';
      return true;
    }
    if (timing.mode !== 'visual') return false;
    var select = field.querySelector('select');
    var validPartId = ${embedFn(isButtonPartId)};
    function addOption(id, label) {
      var option = document.createElement('option');
      option.value = id;
      option.textContent = label;
      select.appendChild(option);
      return option;
    }
    select.textContent = '';
    select.setAttribute('data-insp-fixed-options', '');
    addOption('', 'Any shown visual').setAttribute('data-insp-absent', '');
    // l4/client/timing.ts pickedHost resolves these two finish-event producers by question_id.
    if (content && Array.isArray(content.components) && typeof walkTree === 'function') walkTree(content.components, 1, function (part) {
      if (part.type !== 'Visual' && part.type !== 'LoadingSteps') return;
      if (!validPartId(part.question_id) || !part.question_id.trim()) return;
      var props = part.props || {};
      var name = props.label || props.title || (typeof typeLabel === 'function' ? typeLabel(part.type) : part.type);
      addOption(part.question_id, name);
    });
    return true;
  }`;
