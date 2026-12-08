import { isAnswered } from "../../../runtime/dependencies";
import { flattenGridChildren, type LgComponentConfig, type LgPublicConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime, VarScope } from "../../client/hooks";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../../shared/actions";
import { answerRefNames } from "../answer-key";
import { timerDefinitions } from "./timers";

type Question = LgComponentConfig & {
  dyn?: {
    hidden_typing?: unknown;
    secret?: boolean;
    units?: { pair: string; base: string; alt: string; factor: number };
  };
};

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  __LG_ASSIGNMENT__?: { variant_label?: string };
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
};

// The picker uses the first recorded field of a multi-field question.
// Address fill names in the public config already reflect sibling field claims.
function primaryAnswerField({ type, internal_field, question_id, props = {} }: Question): string | undefined {
  if (type === "NumberRangeQuestion" && (props.slider_type === "dual_range" || props.slider_type === "from_to")) {
    return internal_field && internal_field + "_min";
  }
  const fields = Array.isArray(props.fields) ? props.fields : [];
  if (type === "NameFieldsGroup") return internal_field || fields.find(field => typeof field === "string" && field.trim()) || "first";
  if (type === "AddressAutocompleteQuestion") {
    const base = (internal_field || question_id).trim();
    const kind = fields[0]?.field || "street";
    if (kind === "full_address") return base;
    const maps = props.maps as { fills?: Record<string, unknown> } | undefined;
    const fill = maps?.fills?.[kind];
    return typeof fill === "string" && fill.trim() ? fill.trim() : base + "_" + kind;
  }
  return internal_field;
}

// The calculation pack passes the names the l1 pack publishes, so it bundles no second SHA-1.
export function indexQuestions(config: LgPublicConfig, refNames: typeof answerRefNames) {
  const byKey = new Map<string, { component: Question; field: string }>();
  const byField = new Map<string, Question>();
  const secretFields = new Set<string>();
  for (const section of config.sections) {
    for (const component of flattenGridChildren(section.components) as Question[]) {
      const stored = component.internal_field ?? component.question_key;
      if (stored) byField.set(stored, component);
      const secret = component.dyn && ("hidden_typing" in component.dyn || component.dyn.secret === true);
      if (secret && stored) secretFields.add(stored);
      for (const name of refNames(component)) {
        const explicit = name === component.question_key;
        const field = explicit ? stored : primaryAnswerField(component);
        if (!field) continue;
        if (explicit || !byKey.has(name)) byKey.set(name, { component, field });
        if (secret) secretFields.add(field);
      }
    }
  }
  return {
    secretFields,
    find(name: string) {
      const { component, field } = byKey.get(name) ?? { component: byField.get(name), field: name };
      return { component, field, secret: secretFields.has(field) };
    },
  };
}

const indexes = new WeakMap<LgPublicConfig, ReturnType<typeof indexQuestions>>();
export function questionsFor(config: LgPublicConfig) {
  let index = indexes.get(config);
  if (!index) {
    index = indexQuestions(config, answerRefNames);
    indexes.set(config, index);
  }
  return index;
}

// Keep the order of these heuristics in sync with analytics/events.ts.
function parseDeviceOs(ua: string): { device: string; os: string } {
  const s = typeof ua === "string" ? ua.toLowerCase() : "";
  const os = /iphone|ipad|ipod/.test(s) ? "ios"
    : /android/.test(s) ? "android"
    : /windows/.test(s) ? "windows"
    : /mac os|macintosh/.test(s) ? "macos"
    : /linux|x11|cros/.test(s) ? "linux"
    : "other";
  const device = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless/.test(s) ? "bot"
    : /ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(s) ? "tablet"
    : /mobi|iphone|ipod|android.*mobile|phone/.test(s) ? "mobile"
    : "desktop";
  return { device, os };
}

export function notifyVars(ids: string[]): void {
  window.dispatchEvent?.(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } }));
}

export const CALC_RULE_PREFIX = "dyn:l1:calc_";

// Rule conditions already carry an internal field, even when another question uses it as its key.
export function readAnswerField(engine: LgDynEngineApi, field: string): unknown {
  if (questionsFor(engine.config).secretFields.has(field)) return undefined;
  const answers = engine.answers();
  return Object.prototype.hasOwnProperty.call(answers, field) ? answers[field] : undefined;
}

export function createResolver(engine: LgDynEngineApi, base: VarScope) {
  const config = engine.config;
  const questions = questionsFor(config);
  const bootAt = Date.now();
  let screenAt = bootAt;
  let visitorRequested = false;
  let visitor: { country?: string; region?: string } | undefined;

  async function loadVisitor(): Promise<void> {
    try {
      const response = await fetch("/lg/dyn/l1/visitor", { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) return;
      visitor = await response.json();
    } catch {
      return;
    }
    notifyVars(["ready:visitor_country", "ready:visitor_region"]);
  }

  function ready(ref: string): unknown {
    const name = ref.slice(6);
    switch (name) {
      case "today": {
        const date = new Date();
        return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
          .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, "0")).join("-");
      }
      case "current_year": return new Date().getFullYear();
      case "device":
      case "os": return parseDeviceOs(navigator.userAgent)[name];
      // The binary split reported by the live funnel's analytics.
      case "device_type": return /Mobi/.test(navigator.userAgent) ? "mobile" : "desktop";
      case "language": return navigator.language;
      case "user_agent": return navigator.userAgent;
      case "page_url": {
        const url = new URL(location.href);
        url.searchParams.delete("lg_test");
        url.searchParams.delete("lg_screen");
        return url.href;
      }
      case "referrer": return document.referrer;
      case "ab_variant": return window.__LG_ASSIGNMENT__?.variant_label ?? config.variant_label;
      case "screen_number": return engine.current() + 1;
      case "screen_id": return config.sections[engine.current()]?.section_public_id;
      case "questions_answered":
        return Object.entries(engine.answers()).filter(([field, value]) =>
          !questions.secretFields.has(field) && isAnswered(value)).length;
      case "seconds_on_screen":
      case "seconds_in_quote": return Math.max(0, Math.floor((Date.now() - (name === "seconds_on_screen" ? screenAt : bootAt)) / 1000));
      case "visitor_country":
      case "visitor_region":
        if (!visitorRequested) {
          visitorRequested = true;
          void loadVisitor();
        }
        return visitor?.[name.slice(8) as "country" | "region"];
      default: return window[DYN_READY_GLOBAL]?.[ref];
    }
  }

  const ruleValue = (field: string) => window.__LG_DYN__.c("ruleValue", field);
  function resolve(ref: string): unknown {
    if (ref.startsWith("answer:")) return readAnswerField(engine, questions.find(ref.slice(7)).field);
    if (ref.startsWith("ready:")) return ready(ref);
    if (ref.startsWith("calc:")) return ruleValue(CALC_RULE_PREFIX + ref.slice(5));
    if (ref.startsWith("timer:")) {
      // Standalone editor previews have the definitions before the clock pack boots.
      return ruleValue(ref) ?? timerDefinitions(config).find(timer => timer.id === ref.slice(6))?.seconds;
    }
    return base(ref);
  }
  return Object.assign(resolve, { screenEnter() { screenAt = Date.now(); } });
}
