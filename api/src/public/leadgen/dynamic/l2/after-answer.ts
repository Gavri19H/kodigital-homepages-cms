import { dynOptionGroups, type DynIssue, type DynOptionGroupDef } from "../registry";
import { parseVarRef, SPAN_TOKEN_RE } from "../shared/variables";
import { acceptsValidMessage, AFTER_ANSWER_TYPED_TYPES, stripVarTokens } from "./shared/after-answer-plan";
import { L2_KEYS, type AfterAnswer, type SpanMap, type SpanText } from "./shared/types";
import { isVehicleIdShaped, readVehicleSource } from "../../../../leadgen/vehicles/props";

const SECTION_PUBLIC_ID = /^[A-Za-z0-9_-]{1,64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(path: string, message: string): DynIssue {
  return { path, code: "invalid_after_answer", message };
}

function answerValues(node: Record<string, unknown>): Set<string> {
  if (node.type === "TwoButtonYesNo") return new Set(["true", "false"]);
  const values = new Set<string>();
  for (const choice of Array.isArray(node.choices) ? node.choices : []) {
    if (!isRecord(choice)) continue;
    const { value } = choice;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") values.add(String(value));
  }
  return values;
}

function readMessage(raw: unknown, path: string): SpanText | DynIssue {
  if (!isRecord(raw) || typeof raw.text !== "string" || !raw.text.trim() || [...raw.text].length > 300) {
    return invalid(`${path}.text`, "Enter a message of 1 to 300 characters.");
  }
  const { text, spans } = raw;
  if (spans !== undefined && !isRecord(spans)) return invalid(`${path}.spans`, "Choose the variables for this message.");
  const projected: SpanMap = Object.create(null);
  for (const [key, span] of Object.entries(spans ?? {})) {
    if (!isRecord(span) || typeof span.var !== "string" || !parseVarRef(span.var)) {
      return invalid(`${path}.spans.${key}.var`, "Choose a variable for this span.");
    }
    if (span.format !== undefined && typeof span.format !== "string") {
      return invalid(`${path}.spans.${key}.format`, "Choose a text format for this variable.");
    }
    projected[key] = span.format ? { var: span.var, format: span.format } : { var: span.var };
  }
  for (const token of text.matchAll(SPAN_TOKEN_RE)) {
    const key = token[1]!;
    if (!Object.hasOwn(projected, key)) {
      return invalid(`${path}.spans.${key}`, `Choose a variable for ${token[0]} in the message.`);
    }
  }
  if (/\{\{v:[^{}]*\}\}/.test(stripVarTokens(text))) return invalid(`${path}.text`, "Insert the variable using + Variable.");
  return Object.keys(projected).length ? { text, spans: projected } : { text };
}

function readAfterAnswer(raw: unknown, node: Record<string, unknown>): AfterAnswer | DynIssue {
  if (!isRecord(raw)) return invalid("", "Choose what happens after an answer.");
  const { then, delay_ms, messages, message_valid, popup, popup_for, go_to, icon } = raw;
  const typed = typeof node.type === "string" && AFTER_ANSWER_TYPED_TYPES.includes(node.type);
  if (message_valid !== undefined) {
    const tickBox = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn[L2_KEYS.tickBox] : undefined;
    if (!acceptsValidMessage(node.type, tickBox)) {
      return invalid("message_valid", "For a choice question, enter a message per answer.");
    }
  }
  const canWait = typed || message_valid !== undefined;
  if (go_to !== undefined && then !== "go_to") {
    return invalid("go_to", 'Pick "Go to a screen" to use Next screen per answer.');
  }
  if (canWait && then !== undefined && then !== "go_to") {
    return invalid("then", "Choose Wait for Continue or Go to a screen.");
  }
  if (then !== "go_to" && then !== "move_after" && then !== "message_move" && then !== "message_stay" && then !== "popup" &&
      !(canWait && then === undefined)) {
    return invalid("then", "Choose a delay, a message or a pop-up.");
  }
  const moves = then === "move_after" || then === "message_move";
  if (moves && node.type === "MultiChoiceCardGroup") {
    return invalid("then", "A multi-choice question waits for Continue; choose a message or a pop-up.");
  }
  const config: AfterAnswer = then === undefined ? {} : { then };
  if (message_valid !== undefined) {
    const message = readMessage(message_valid, "message_valid");
    if ("code" in message) return message;
    config.message_valid = message;
  }
  if (moves || delay_ms !== undefined) {
    if (typeof delay_ms !== "number" || !Number.isInteger(delay_ms) || delay_ms < 100 || delay_ms > 10000) {
      return invalid("delay_ms", "Choose a delay from 100 to 10000 milliseconds in whole milliseconds.");
    }
    config.delay_ms = delay_ms;
  }

  const allowed = answerValues(node);
  // Vehicle choices come from the live picker. Messages, per-answer
  // navigation and pop-up filters must all accept the same saved IDs.
  const vehicle = typeof node.type === "string" ? readVehicleSource(node.type, node.props) : null;
  const accepts = (key: string) => allowed.has(key) || (vehicle && isVehicleIdShaped(vehicle.asks, key));
  if (then === "go_to" && allowed.has("*")) {
    return invalid("go_to", 'This question already uses the saved value "*" reserved for Any answer.');
  }
  if (go_to !== undefined) {
    if (!isRecord(go_to)) return invalid("go_to", "Choose the next screen for each answer.");
    const targets: Record<string, string> = Object.create(null);
    for (const [key, target] of Object.entries(go_to)) {
      const path = `go_to.${key}`;
      if (key !== "*") {
        if (typed || node.type === "MultiChoiceCardGroup") return invalid(path, "Choose one screen for Any answer.");
        if (!accepts(key)) return invalid(path, `No answer on this question has the saved value "${key}".`);
      }
      if (typeof target !== "string" || !SECTION_PUBLIC_ID.test(target)) return invalid(path, "Choose a screen.");
      targets[key] = target;
    }
    if (Object.keys(targets).length) config.go_to = targets;
  }
  if (icon !== undefined) {
    if (icon !== "message" && icon !== "tick" && icon !== "none") return invalid("icon", "Choose From the message, Tick or None.");
    config.icon = icon;
  }
  if (messages !== undefined) {
    if (!isRecord(messages)) return invalid("messages", "Set messages by answer.");
    const entries: Record<string, SpanText> = Object.create(null);
    for (const [key, rawMessage] of Object.entries(messages)) {
      const path = `messages.${key}`;
      if (!accepts(key)) {
        return invalid(path, `No answer on this question has the saved value "${key}".`);
      }
      const message = readMessage(rawMessage, path);
      if ("code" in message) return message;
      entries[key] = message;
    }
    if (Object.keys(entries).length) config.messages = entries;
  }
  if ((then === "message_move" || then === "message_stay") && !config.messages) {
    return invalid("messages", "Enter a message for at least one answer.");
  }
  if (then === "popup" || (popup !== undefined && popup !== "")) {
    if (typeof popup !== "string" || !SECTION_PUBLIC_ID.test(popup)) {
      return invalid("popup", "Choose a pop-up section.");
    }
    config.popup = popup;
  }
  if (popup_for !== undefined) {
    if (!Array.isArray(popup_for)) return invalid("popup_for", "Choose which answers open the pop-up.");
    for (const [i, value] of popup_for.entries()) {
      if (typeof value !== "string" || !accepts(value)) {
        return invalid(`popup_for[${i}]`, "Choose an answer from this question.");
      }
    }
    if (popup_for.length) config.popup_for = popup_for;
  }
  return config;
}

export const groups: DynOptionGroupDef[] = [
  {
    lane: "l2",
    key: L2_KEYS.afterAnswer,
    forTypes: [
      "ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "TwoButtonYesNo", "MultiChoiceCardGroup",
      "DropdownQuestion", "SearchableDropdownQuestion", ...AFTER_ANSWER_TYPED_TYPES,
    ],
    packs: ["l1", "l2"],
    previewMarkup(_value, node, html, preview) {
      // A question can have exact values without any legacy toast presets.
      const dyn = isRecord(node.props) ? node.props.dyn : undefined;
      if (preview?.runtime || !isRecord(dyn) || dyn.answer_toast || !isRecord(dyn.exact_style) ||
          !dyn.exact_style["part-answer-toast"]) return html;
      const draw = dynOptionGroups().find(group => group.key === "answer_toast")?.previewMarkup;
      return draw?.({ look: "soft" }, node, html, preview) ?? html;
    },
    validate(value, node) {
      const result = readAfterAnswer(value, node);
      return "code" in result ? [result] : [];
    },
    project(value, node) {
      const result = readAfterAnswer(value, node);
      return "code" in result ? undefined : result;
    },
  },
];
