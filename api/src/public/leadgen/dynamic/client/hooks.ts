import type { LgComponentConfig, LgPublicConfig, LgSectionConfig } from "../../runtime/state";
import type { DynMoment } from "../shared/moments";
import type { VarRef } from "../shared/variables";

// The rule evaluator is also imported by DOM-free parity tests. Resolve this
// type from the ambient host so a type-only import never adds lib.dom there.
type HTMLElement = typeof globalThis extends { HTMLElement: { prototype: infer E } } ? E : never;

export type LgDynSection = LgSectionConfig & { lgGrids?: LgComponentConfig[] };
export type LgDynSectionHost = HTMLElement & { lgShow?: (shown: boolean) => void };

export interface LgDynHooks {
  boot(engine: LgDynEngineApi): void;
  renderComponent(comp: LgComponentConfig, host: HTMLElement): boolean;
  decorateComponent(comp: LgComponentConfig, el: HTMLElement): void;
  decorateSection(section: LgSectionConfig, el: HTMLElement): void;
  /** Receives the text from the previous hook in registration order. Return undefined to keep it. */
  formatText(text: string, comp: LgComponentConfig): string | undefined;
  answer(key: string, value: unknown): void;
  screenEnter(index: number, section: LgSectionConfig, el: HTMLElement): void;
  screenLeave(index: number, section: LgSectionConfig): void;
  beforeNext(index: number): boolean | void;
  back(): boolean | void;
  progress(index: number, total: number, el: HTMLElement): boolean | void;
  ruleValue(fieldId: string): unknown;
}

export interface LgDynEngineApi {
  config: LgPublicConfig;
  answers(): Record<string, unknown>;
  /** What a part keeps about this visit beside its answers (runtime/state.ts, notes): never sent, gone when the answers are. */
  notes?(): Record<string, unknown>;
  /** A note changed: rules on the page are read again and the visit is saved, without an answer. */
  recheck?(): void;
  /** Record a visitor action under its authored answer name, attributed to the part's own section. */
  recordAnswer?(field: string, value: unknown, questionId: string, host: HTMLElement): void;
  goTo(index: number): void;
  /** The in-page Back button's press: the Back hooks first, else the previous screen. */
  back?(): void;
  /** Continue normally, optionally to the screen with this section public id. */
  next(destination?: string): void;
  current(): number;
  sectionEl(index: number): HTMLElement | null;
}

export type PaymentHost = {
  mount(
    el: HTMLElement,
    req: { offerId: string; planId: string; priceListId?: string; mode: "buy" | "one_tap" },
    cb: {
      success(r: { transactionId: string; amount: number; currency: string; provider: "stripe" | "paypro" }): void;
      fail(reason: string): void;
    },
  ): void;
};

export type VarScope = (ref: VarRef) => unknown;

export interface LgDynRuntime {
  register(lane: string, hooks: Partial<LgDynHooks>): void;
  actions: Record<string, (arg: unknown) => void>;
  payment?: PaymentHost;
  vars: VarScope;
  emit(moment: DynMoment, props: Record<string, unknown>): void;
  loadPack(url: string): Promise<void>;
  c<K extends keyof LgDynHooks>(key: K, ...args: Parameters<LgDynHooks[K]>): ReturnType<LgDynHooks[K]> | undefined;
}
