import type { Binding, ControlId } from "../../types";
import { allControlsOf } from "../../engine";
import { FUNNEL_LOOK_HEADING } from "../../../../../public/leadgen/dynamic/r6-m02/words";
import { ACCOUNT_MESSAGES_OWNER, ACCOUNT_MESSAGES_OWNS, ACCOUNT_MESSAGES_WIDGET_ID } from "../../widgets/checkout-ids";
import { account, accountExisting, accountExistingPath } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = account;

const accountMessages = account + "/content/messages-6/messages";
const accountWait = account + "/action/wait-at-most";
export const bindings: Record<string, Binding> = {
  [account + "/action/saves-to"]: { kind: "link", to: "/admin/leadgen/quotes" },
  [accountExisting]: {
    kind: "widget", widget: ACCOUNT_MESSAGES_WIDGET_ID, owner: ACCOUNT_MESSAGES_OWNER,
    covers: [accountExisting], owns: [accountExistingPath],
  },
  // The catalogue gives the table one id. Its two password-question rows need
  // the question resolver for hidden_typing.mismatch_text and hidden_typing.short_text.
  [accountMessages]: {
    kind: "widget", widget: ACCOUNT_MESSAGES_WIDGET_ID, owner: ACCOUNT_MESSAGES_OWNER,
    covers: [accountMessages, accountWait], owns: ACCOUNT_MESSAGES_OWNS,
  },
};

// The registration section owns the view. Its questions and Continue button retain the
// content fields that the visitor runtime, rule references and connectors already read.
const componentControls = ["style/more-placement/height", "content/fields", "content/shortest-password", "content/password-hint", "content/terms-line",
  "content/terms-must-be-ticked", "content/button-text", "content/advanced/part-id"];
for (const suffix of componentControls) {
  const id = account + "/" + suffix;
  bindings[id] = { kind: "widget", widget: "r6-p14", owner: "section", covers: [id],
    owns: suffix.endsWith("/part-id") ? [] : ["content.components"], config: { field: suffix.split("/").at(-1)!,
      ...(suffix === "content/shortest-password" && { clears: ["confirmation.props.dyn.hidden_typing.min_length when stronger than the new minimum"] }) } };
}

// Settings that apply to the combined form live once on its section. No defaults are seeded.
function sectionSetting(suffix: string, key: string, label: string, initial?: unknown, choices?: [string, string | true | null][]) {
  const id = account + "/" + suffix;
  bindings[id] = { kind: "widget", widget: "r6-p14-2", owner: "section", covers: [id], owns: ["dyn.create_account"],
    config: { key, label, initial, choices } };
}
sectionSetting("action/after-success", "after_success", "After success");
sectionSetting("content/advanced/raw-part-data", "raw", "Raw part data");
sectionSetting("style/field-look", "field_look", "Field look", "filled",
  [["Funnel default", "theme"], ["Filled", "filled"], ["Outline", "outline"]]);
sectionSetting("style/labels", "labels", "Labels", "inside", [["Above the field", "above"], ["Inside the field", "inside"]]);
sectionSetting("style/eye-to-show-the-password", "show_password", "Eye to show the password", true);
sectionSetting("animation/how-it-appears", "enter", "How it appears", "fade_up",
  [["Funnel default", "theme"], ["None", "none"], ["Fade up", "fade_up"], ["Slide in", "slide"], ["Pop", "pop"]]);
sectionSetting("animation/starts", "start", "Starts", "show",
  [["With the section timing", "show"], ["When the part above finishes", "after_prev"], ["When scrolled into view", "scroll"]]);
sectionSetting("animation/extra-wait-before-it-starts", "delay_s", "Extra wait before it starts", 0);
sectionSetting("animation/keeps-drawing-attention", "loop", "Keeps drawing attention", "none",
  [["No", "none"], ["Pulse", "pulse"], ["Shine", "shine"], ["Float", "float"]]);
const placement = "style/more-placement/";
// The form is one part on its screen: it sits beside the next part, takes a width there and pulls up as one block.
sectionSetting(placement + "width-in-its-row", "width_in_row", "Width in its row", null,
  [["Auto", null], ["Small", "s"], ["Medium", "m"], ["Large", "l"], ["Full", "full"]]);
sectionSetting(placement + "side-by-side-with-the-next-part", "side_by_side", "Side by side with the next part", null,
  [["No", null], ["Yes (up to 3 in a row)", true]]);
sectionSetting(placement + "pull-up-over-the-part-above", "pull_up", "Pull up over the part above", null,
  [["None", null], ["Small", "sm"], ["Medium", "md"], ["Large", "lg"]]);
// Saved looks and the funnel default carry the form's look (Style + Animation keys of dyn.create_account).
sectionSetting("content/advanced/saved-looks", "saved_looks", "Saved looks");
sectionSetting("style/look-for-the-whole-funnel", "funnel_look", FUNNEL_LOOK_HEADING);
sectionSetting(placement + "fine-tune-position-up-to-48-px-each-way", "nudge", "Fine-tune position (up to 48 px each way)");
sectionSetting(placement + "space-above-and-below-overrides-the-section-gap", "space_above_below",
  "Space above and below (overrides the section gap)", null, [["Section gap", null], ["None", "none"],
    ["Extra small", "xs"], ["Small", "s"], ["Medium", "m"], ["Large", "l"], ["Extra large", "xl"]]);

for (const [suffix, field] of [["name-in-reports", "report_name"], ["show-when", "show_when"]]) {
  const id = account + "/action/" + suffix;
  bindings[id] = { kind: "widget", widget: "r6-p14-3", owner: "quote-area:r6-p14", covers: [id], owns: [field!], config: { field } };
}

const reasons: Record<ControlId, string> = {};
for (const id of allControlsOf([account])) {
  if (id !== accountWait && !bindings[id]) {
    reasons[id] = "NEEDS: Studio to select the registration form component for its part identity, layout, motion and visibility settings.";
  }
}

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, reasons, "INLINE");
