import type { LgAnswerEntry, LgComponentConfig, LgPublicConfig, LgSectionConfig } from "../../runtime/state";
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
  /** Reconcile margins when a pack adds or removes a spaced part after decoration. */
  partSpacing(section: HTMLElement): void;
  /** Receives the text from the previous hook in registration order. Return undefined to keep it. */
  formatText(text: string, comp: LgComponentConfig): string | undefined;
  answer(key: string, value: unknown): void;
  /** Skip took these answers out of the store, or (back) a refused Skip put them there again. Never an answer. */
  takenBack(keys: string[], back: boolean): void;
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
  /** The stored answer itself, with the time it was given. */
  entry?(field: string): LgAnswerEntry | undefined;
  /** Record a visitor action under its authored answer name, attributed to the part's own section. */
  recordAnswer?(field: string, value: unknown, questionId: string, host: HTMLElement): void;
  /** Take the answers of these choices, lists, ticks and sliders back without an answer event; `saved` puts them in again. */
  takeBack?(picks: HTMLElement[], saved?: Record<string, LgAnswerEntry>): Record<string, LgAnswerEntry>;
  goTo(index: number): void;
  order?(): number[] | undefined; // the target funnel's own order after an answer rule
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
