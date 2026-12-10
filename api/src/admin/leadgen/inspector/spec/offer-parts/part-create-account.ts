import type { Binding, ControlId } from "../../types";
import { allControlsOf } from "../../engine";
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

const reasons: Record<ControlId, string> = {};

// studio/add-part.ts:99–105 points to the questions and Funnel connections. No stored
// node identifies their combined view. Part-owned edits need the actual question or
// container. Only the register-cell widget already resolves its own record.
for (const id of allControlsOf([account])) {
  if (id !== accountMessages && id !== accountWait && !bindings[id]) {
    reasons[id] = "NEEDS: Studio to select the registration form component for its part identity, layout, motion and visibility settings.";
  }
}
reasons[account + "/content/fields"] = "NEEDS: the registration questions' labels and locked question names with links to those questions.";
reasons[account + "/content/shortest-password"] = "NEEDS: the registration password question that owns props.dyn.hidden_typing.min_length.";
reasons[account + "/content/password-hint"] = "NEEDS: the registration password question that displays the hint.";
reasons[account + "/content/terms-line"] = "NEEDS: the terms question that owns the linked text.";
reasons[account + "/content/terms-must-be-ticked"] = "NEEDS: the terms question that owns the required-answer setting.";
reasons[account + "/content/button-text"] = "NEEDS: the registration form’s submission button and its label.";
reasons[account + "/style/field-look"] = "NEEDS: the registration input components whose field style would change.";
reasons[account + "/style/labels"] = "NEEDS: the registration input components whose label placement would change.";
reasons[account + "/style/eye-to-show-the-password"] = "NEEDS: the registration password question that owns props.dyn.hidden_typing.show_hide.";
reasons[account + "/action/after-success"] = "NEEDS: a screen destination owned by registration or its success action. The register cell stores no route.";

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, reasons, "INLINE");
