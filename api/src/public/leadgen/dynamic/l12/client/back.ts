import type { LgDynEngineApi } from "../../client/hooks";

// Filled in the browser from Flow > Screens > "Name in reports" for the screen on view.
export const SCREEN_REPORT_NAME = "ready:screen_report_name";
// Rule field "Opened with Back": "yes" while the visitor reached the screen on view by Back.
export const OPENED_WITH_BACK = "dyn:l12:opened_with_back";

export type ScreenFlow = {
  screens?: ReadonlyArray<{ section: string; back?: string; stay?: true; report_name?: string; address?: string }>;
  // Loaded only for a quote with a "Stay on this screen" or an address name (pack-nav.ts).
  nav_pack?: string;
};
type Sections = ReadonlyArray<{ section_public_id: string }>;
type Engine = Pick<LgDynEngineApi, "current" | "goTo">;

export type ScreenPlan = { back: Map<number, number>; names: Map<number, string> };

// Resolve the saved screen ids against this page's sections. A screen that is
// not on this page (another funnel, a removed section) is ignored.
export function screenPlan(sections: Sections, flow: ScreenFlow): ScreenPlan {
  const index = new Map(sections.map((section, i) => [section.section_public_id, i] as const));
  const plan: ScreenPlan = { back: new Map(), names: new Map() };
  for (const screen of flow.screens ?? []) {
    const at = index.get(screen.section);
    if (at === undefined) continue;
    // "Stay on this screen": Back goes to the screen itself, so it never moves.
    const target = screen.stay ? at : screen.back === undefined ? undefined : index.get(screen.back);
    if (target !== undefined) plan.back.set(at, target);
    if (screen.report_name) plan.names.set(at, screen.report_name);
  }
  return plan;
}

export type BackInput = {
  engine: Engine;
  back: ReadonlyMap<number, number>;
  // Another part already owns this Back press (an open pop-up closes instead).
  busy(): boolean;
  // After a purchase only an operator's own Back choice moves the visitor.
  purchased(): boolean;
  defer(task: () => void): void;
  // A rule uses "Opened with Back": this pack answers every Back press.
  byBack?: boolean;
};

// The engine's goTo records the screen it leaves, so after the first jump the
// engine's own Back list no longer follows the screen order. From then on this
// pack answers every Back: the screen's own choice, else the nearest earlier
// screen the engine can show. "Opened with Back" is "yes" during that move, so
// the engine's visibility check sees a screen shown by that rule, and stays
// "yes" until the visitor leaves the screen.
export function createBack({ engine, back, busy, purchased, defer, byBack }: BackInput) {
  let jumped = false;
  let moving = false;
  let arrived: number | undefined;
  function tryGo(index: number): boolean {
    moving = true;
    try {
      engine.goTo(index);
    } finally {
      moving = false;
    }
    if (engine.current() !== index) return false;
    arrived = index;
    return true;
  }
  function move(at: number, target: number | undefined): void {
    if (target !== undefined && tryGo(target)) {
      jumped = true;
      return;
    }
    if (target === undefined && purchased()) return;
    for (let i = at - 1; i >= 0; i--) {
      if (tryGo(i)) {
        jumped = true;
        return;
      }
    }
  }
  return {
    back(): true | undefined {
      if (back.size === 0 && !byBack) return;
      // From the end the engine shows the last screen. Its own choice is for a Back on that screen.
      const { document: page } = globalThis as typeof globalThis & { document?: { querySelector?(selector: string): unknown } };
      if (page?.querySelector?.("#lg-funnel-root:is([data-lg-complete],[data-lg-auction=pending])")) return;
      const at = engine.current();
      const target = back.get(at);
      if (target === at) return true;
      if ((target === undefined && !jumped && !byBack) || busy()) return;
      // Other parts answer the same Back press. Move only when none of them did.
      defer(() => {
        if (engine.current() === at && !busy()) move(at, target);
      });
      return true;
    },
    jumped: () => jumped,
    opened: () => moving || (arrived !== undefined && arrived === engine.current()),
    // Next is checked with "no"; a refused Next keeps the visitor on the screen opened by Back.
    next(): void {
      const left = arrived;
      arrived = undefined;
      if (left !== undefined) defer(() => { if (engine.current() === left) arrived = left; });
    },
    leave(index: number): void {
      if (!moving && index === arrived) arrived = undefined;
    },
  };
}
