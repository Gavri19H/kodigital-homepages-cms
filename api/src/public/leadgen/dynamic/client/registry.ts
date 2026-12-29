import type { LgComponentConfig } from "../../runtime/state";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime, LgDynSection, LgDynSectionHost } from "./hooks";

type Listener = (name: keyof LgDynHooks, ...args: unknown[]) => unknown;
const listeners: Listener[] = [];
const fields = new Map<string, string | undefined>();
let engine: LgDynEngineApi;

const runtime: LgDynRuntime = {
  register(lane, hooks) {
    const call: Listener = (name, ...args) => {
      const hook = hooks[name] as ((...args: unknown[]) => unknown) | undefined;
      const boot = name === "boot";
      let result: unknown;
      if (hook) try {
        result = boot ? hook(engine) : hook(...args);
      } catch (error) {
        console.warn(lane, name, error);
      }
      if (boot) {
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
      }
      return result;
    };
    listeners.push(call);
    if (engine) call("boot");
  },
  c<K extends keyof LgDynHooks>(name: K, ...args: Parameters<LgDynHooks[K]>) {
    const format = name === "formatText";
    if (name === "boot") engine = args[0] as LgDynEngineApi;
    let first: unknown;
    listeners.forEach(call => {
      const value = call(name, ...args);
      if (value === undefined) return;
      if (format) args[0] = value as string;
      else if (first === undefined) first = value;
    });
    if (name === "beforeNext" && first !== false) runtime.c("acceptedNext", args[0] as number);
    return (format ? args[0] : first) as ReturnType<LgDynHooks[K]> | undefined;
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
        src: url, defer: true, async: false, onload: () => resolve(), onerror: () => reject(new Error("Failed to load script " + url)),
      }));
    });
  },
};

(window as unknown as { __LG_DYN__?: LgDynRuntime }).__LG_DYN__ = runtime;
