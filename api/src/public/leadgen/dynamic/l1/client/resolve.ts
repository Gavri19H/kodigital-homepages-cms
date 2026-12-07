import { isAnswered } from "../../../runtime/dependencies";
import { flattenGridChildren, type LgComponentConfig, type LgPublicConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime, VarScope } from "../../client/hooks";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../../shared/actions";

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

function indexQuestions(config: LgPublicConfig) {
  const byKey = new Map<string, Question>();
  const byField = new Map<string, Question>();
  const secretFields = new Set<string>();
  for (const section of config.sections) {
    for (const component of flattenGridChildren(section.components) as Question[]) {
      const field = component.internal_field ?? component.question_key;
      if (!field) continue;
      if (component.question_key) byKey.set(component.question_key, component);
      byField.set(field, component);
      if (component.dyn && ("hidden_typing" in component.dyn || component.dyn.secret === true)) secretFields.add(field);
    }
  }
  return {
    secretFields,
    find(name: string) {
      const component = byKey.get(name) ?? byField.get(name);
      const field = component?.internal_field ?? name;
      return { component, field, secret: secretFields.has(field) };
    },
  };
}

const indexes = new WeakMap<LgPublicConfig, ReturnType<typeof indexQuestions>>();
export function questionsFor(config: LgPublicConfig) {
  let index = indexes.get(config);
  if (!index) {
    index = indexQuestions(config);
    indexes.set(config, index);
  }
  return index;
}

// Keep the order of these heuristics in sync with analytics/events.ts.
function parseDeviceOs(ua: string): { device: string; os: string } {
  const s = typeof ua === "string" ? ua.toLowerCase() : "";
  let os = "other";
  if (/iphone|ipad|ipod/.test(s)) {
    os = "ios";
  } else if (/android/.test(s)) {
    os = "android";
  } else if (/windows/.test(s)) {
    os = "windows";
  } else if (/mac os|macintosh/.test(s)) {
    os = "macos";
  } else if (/linux|x11|cros/.test(s)) {
    os = "linux";
  }

  let device = "desktop";
  if (/bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless/.test(s)) {
    device = "bot";
  } else if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(s)) {
    device = "tablet";
  } else if (/mobi|iphone|ipod|android.*mobile|phone/.test(s)) {
    device = "mobile";
  }
  return { device, os };
}

export function notifyVars(ids: string[]): void {
  window.dispatchEvent?.(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } }));
}

let timerSource: ((id: string) => unknown) | undefined;
export function setTimerSource(source: (id: string) => unknown): void {
  timerSource = source;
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
    switch (ref) {
      case "ready:today": {
        const date = new Date();
        return [String(date.getFullYear()).padStart(4, "0"), String(date.getMonth() + 1).padStart(2, "0"),
          String(date.getDate()).padStart(2, "0")].join("-");
      }
      case "ready:current_year": return new Date().getFullYear();
      case "ready:device": return parseDeviceOs(navigator.userAgent).device;
      case "ready:os": return parseDeviceOs(navigator.userAgent).os;
      case "ready:language": return navigator.language;
      case "ready:user_agent": return navigator.userAgent;
      case "ready:page_url": {
        const url = new URL(location.href);
        url.searchParams.delete("lg_test");
        url.searchParams.delete("lg_screen");
        return url.href;
      }
      case "ready:referrer": return document.referrer;
      case "ready:ab_variant": return window.__LG_ASSIGNMENT__?.variant_label ?? config.variant_label;
      case "ready:screen_number": return engine.current() + 1;
      case "ready:screen_id": return config.sections[engine.current()]?.section_public_id;
      case "ready:questions_answered":
        return Object.entries(engine.answers()).filter(([field, value]) =>
          !questions.secretFields.has(field) && isAnswered(value)).length;
      case "ready:seconds_on_screen": return Math.max(0, Math.floor((Date.now() - screenAt) / 1000));
      case "ready:seconds_in_quote": return Math.max(0, Math.floor((Date.now() - bootAt) / 1000));
      case "ready:visitor_country":
      case "ready:visitor_region":
        if (!visitorRequested) {
          visitorRequested = true;
          void loadVisitor();
        }
        return ref === "ready:visitor_country" ? visitor?.country : visitor?.region;
      default: return window[DYN_READY_GLOBAL]?.[ref];
    }
  }

  function resolve(ref: string): unknown {
    if (ref.startsWith("answer:")) return readAnswerField(engine, questions.find(ref.slice(7)).field);
    if (ref.startsWith("ready:")) return ready(ref);
    if (ref.startsWith("calc:")) return window.__LG_DYN__.c("ruleValue", CALC_RULE_PREFIX + ref.slice(5));
    if (ref.startsWith("timer:")) return timerSource?.(ref.slice(6));
    return base(ref);
  }
  return Object.assign(resolve, { screenEnter() { screenAt = Date.now(); } });
}
