import type { LgComponentConfig } from "../../runtime/state";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime, LgDynSection, LgDynSectionHost } from "./hooks";

type Listener = (name: keyof LgDynHooks, ...args: unknown[]) => unknown;
const listeners: Listener[] = [];
const warned = new WeakSet<Function>();
const fields = new Map<string, string | undefined>();
let engine: LgDynEngineApi;

function initialize(call: Listener): unknown {
  const result = call("boot", engine);
  engine.config.sections.forEach((section: LgDynSection, i) => {
    const el = engine.sectionEl(i) as LgDynSectionHost | null;
    if (!el) return;
    el.lgShow = shown => {
      if (shown) runtime.c("screenEnter", i, section, el);
      else runtime.c("screenLeave", i, section);
    };
    call("decorateSection", section, el);
    for (const comp of [...section.components, ...(section.lgGrids || [])]) {
      const part = comp as LgComponentConfig & { dyn_id?: string; dyn?: object };
      const key = part.question_key;
      if (key) fields.set("answer:" + key, part.internal_field);
      const dynId = part.dyn_id;
      const host = el.querySelector<HTMLElement>(
        `[data-${dynId ? "lg-dyn" : "question"}-id="${CSS.escape(dynId || part.question_id)}"]`,
      );
      if (host) {
        if (host.dataset.lgDyn) call("renderComponent", part, host);
        if (part.dyn) call("decorateComponent", part, host);
      }
    }
    if (!el.hidden) call("screenEnter", i, section, el);
  });
  return result;
}

const runtime: LgDynRuntime = {
  register(lane, hooks) {
    const call: Listener = (name, ...args) => {
      const hook = hooks[name] as ((...args: unknown[]) => unknown) | undefined;
      if (hook) try {
        return hook(...args);
      } catch (error) {
        if (!warned.has(hook)) {
          warned.add(hook);
          console.warn(lane, name, error);
        }
      }
    };
    listeners.push(call);
    if (engine) initialize(call);
  },
  c<K extends keyof LgDynHooks>(name: K, ...args: Parameters<LgDynHooks[K]>) {
    let deliver = (call: Listener) => call(name, ...args);
    if (name === "boot") {
      engine = args[0] as LgDynEngineApi;
      deliver = initialize;
    }
    const results = listeners.map(deliver);
    return results.find(value => value !== undefined) as ReturnType<LgDynHooks[K]> | undefined;
  },
  actions: Object.create(null),
  vars(ref) {
    const field = fields.get(ref);
    if (field) return engine.answers()[field];
  },
  emit(moment, props) {
    dispatchEvent(new CustomEvent(moment, { detail: props }));
  },
  loadPack(url) {
    return new Promise((resolve, reject) => {
      document.head.append(Object.assign(document.createElement("script"), {
        src: url, defer: true, async: false, onload: () => resolve(), onerror: reject,
      }));
    });
  },
};

(window as unknown as { __LG_DYN__?: LgDynRuntime }).__LG_DYN__ = runtime;
