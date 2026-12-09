import { isButtonPartId } from "../../../../public/leadgen/dynamic/l4/shared/types";
import { allControlsOf, std } from "../engine";
import type { Binding, ControlId, ScalarBinding, SpecFile } from "../types";

const entries = ["part-button"] as const;
const controls = allControlsOf(entries);

// Resolve the catalogue's actual ID, including its tab and any intervening group.
function control(leaf: string): ControlId {
  const matches = controls.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Button control named "${leaf}".`);
  return matches[0]!;
}

function existing(
  path: string, source: string, options: Pick<ScalarBinding, "absentOption" | "valueMap" | "colour">,
): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

const bindings: Record<ControlId, Binding> = {
  ...std("part-button"),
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
  [control("corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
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
  [control("which-part")]: {
    kind: "scalar", owner: "section", path: "continue_timing.part", key: "K5b-43", absentOption: "",
  },
  [control("until-then")]: {
    kind: "scalar", owner: "section", path: "continue_timing.until", key: "K5b-44",
    valueMap: [
      { option: "Dimmed", stored: "dimmed" },
      { option: "Hidden", stored: "hidden" },
    ],
  },
};

// button-inspector.ts:409–457 collects only the selected action, keeps its icon,
// checks the required fallback link and reconciles copy_secret with the action.
const actionAdapter = "Needs adapter in button-inspector.ts.";
const actionPicker = `The chosen action supplies the destination list and clears its previous destination. ${actionAdapter}`;
const links = `Device links must switch together and show the missing fallback at Link elsewhere. ${actionAdapter}`;
const copy = `The copy action switches between text with picked variables and a hidden answer. ${actionAdapter}`;
const pendingReasons: Record<ControlId, string> = {
  [control("icon")]: `More icons… opens a picker. Saving an icon requires its name, position and action. ${actionAdapter}`,
  [control("icon-position")]: `The position is valid only alongside a selected icon and action. ${actionAdapter}`,
  [control("saved-looks")]: "The Studio has no registered handlers for applying and saving a Button look.",
  [control("shadow")]: "The Button has no independent shadow override. Its look supplies the shadow.",
  [control("alignment")]: "Section validation rejects layout.align on a ContinueButton.",
  [control("height")]: "Custom height needs the pixel measurement from dragging the edge. It has no fixed chip value.",
  [control("side-by-side-with-the-next-part")]: "Section validation rejects layout.row on a ContinueButton. Pairing also edits its neighbour.",
  [control("on-tap")]: `Changing the action must clear its previous fields and retain its icon. ${actionAdapter}`,
  [control("screen")]: actionPicker,
  [control("link-on-iphone")]: links,
  [control("link-on-android")]: links,
  [control("link-elsewhere-required")]: links,
  [control("open-in")]: `Switching to the same tab must also clear the follow-up screen. ${actionAdapter}`,
  [control("pop-up")]: actionPicker,
  [control("price-list")]: actionPicker,
  [control("also-close-the-pop-up")]: `Only the price-list action may retain this choice. ${actionAdapter}`,
  [control("then-open-a-pop-up")]: `Choosing a follow-up pop-up must clear the follow-up screen. ${actionAdapter}`,
  [control("part-to-scroll-to")]: actionPicker,
  [control("hidden-answer-to-copy")]: copy,
  [control("value-to-copy")]: copy,
  [control("label-after-copying")]: `Only the copy action may retain this label. ${actionAdapter}`,
  [control("hide-the-button-when-there-is-nothing-to-copy")]: `Only the copy action may retain this choice. ${actionAdapter}`,
  [control("then-go-to")]: `The follow-up screen depends on the action, link tab and follow-up pop-up. ${actionAdapter}`,
  [control("can-be-tapped")]: "A section scalar on continue_timing.mode leaves stale timing fields on a switch and an invalid object on reset. The timing must be replaced or cleared together.",
};

const bound = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "3",
  entries,
  bindings,
  pending: controls.filter(id => !bound.has(id)),
  pendingReasons,
};

export const typeMap: Readonly<Record<string, string>> = { ContinueButton: "part-button" };

// Runs when the inspector receives the section record, including a late detail load.
export const buttonTimingFieldsScript = `
  function prepareButtonTimingField(binding, field, section) {
    if (binding.key !== 'K5b-43' && binding.key !== 'K5b-44') return true;
    if (!section.continue_timing || section.continue_timing.mode !== 'visual') return false;
    if (binding.key === 'K5b-44') return true;
    var select = field.querySelector('select');
    var studio = window.__LG_INSPECTOR__.studio;
    var content = studio && studio.state && studio.state().content;
    var validPartId = ${isButtonPartId.toString()};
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
