// PLAN-P01 Appendix A. Import types here and executable functions from their owning modules.
import type { LookBreakpoints } from "./css";
import type { MapRow } from "./map/index";
import type { LookKey, LookScope, LookValue, Looks, Refused, RoleId } from "./shape";

export type { LookBreakpoints, MapRow, LookKey, LookScope, LookValue, Looks, Refused, RoleId };
export type { checkLookKeys, shapeHash } from "./shape";
export type { decideEngine, Engine, EngineInput } from "./engine";
export type { nodesWithOldLooks } from "./precedence";

// look/save.ts
export interface LookChange {
  scope: LookScope;
  targetId: string;
  role: RoleId;
  changes: Record<LookKey, LookValue | null>; // null resets to the level below
  part?: { partType: string; partIndex: number };
  control?: { id: string; value: unknown; path?: string; row?: number };
}
type PartLooks = Record<string, Record<string, unknown>>;
export interface SaveLooksOptions {
  scope: LookScope;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  admin: string;
  dryRun?: boolean;
  clearOld?: { quoteId: number; before: PartLooks; after: PartLooks };
  versions?: Record<`${RecordKind}:${string}`, string>; // Opened ETag by kind:targetId, separate for funnel and frame.
}
export type RecordKind = LookScope | "frame";
export interface SaveLooksResult {
  ok: boolean;
  refused: (Refused & Partial<Pick<LookChange, "scope" | "targetId" | "part">>)[];
  requests: { method: "PATCH" | "PUT"; url: string; body: unknown; headers: Record<string, string> }[];
  written: { url: string; status: number }[];
  conflict?: { url: string; status: 409 | 412; restored: number };
}
declare function saveLooks(changes: readonly LookChange[], o: SaveLooksOptions): Promise<SaveLooksResult>;
export type { saveLooks };

// look/css.ts and look/project.ts
export type DrawPlace = "page" | "canvas" | "play" | "preview";
declare function drawLooks(input: {
  place: DrawPlace;
  saved?: Looks;
  funnel?: Looks;
  nodes: readonly unknown[];
  design: { breakpoints: LookBreakpoints };
}): string;
declare function rowRoles(row: MapRow, node?: unknown): RoleId[];
export type { drawLooks, rowRoles };

// runtime/render.ts
export type ExitHook = (el: Element) => Promise<void> | undefined;
declare function setExitHook(hook: ExitHook | null): void;
declare function toggleHidden(el: Element, visible: boolean): void;
export type { setExitHook, toggleHidden };

// api/test/helpers/drawn.ts
export type Width = 390 | 1280;
export interface DrawnCell {
  cellId: string;
  role: RoleId;
  key: LookKey;
  value: LookValue;
  place: DrawPlace;
  width: Width;
  element: string;
  property: string;
  expected: string;
  drawn: string;
  pass: boolean;
  longhands?: Record<string, string>;
  picture?: string;
}
export interface Harness { port: number; admin: string; funnelId: string; sectionId?: string }
declare function startHarness(o: { api: string; state: string; port: number }): Promise<Harness>;
declare function openPlace(h: Harness, place: DrawPlace, width: Width): Promise<import("playwright").Page>;
declare function saveThenMeasure(h: Harness, c: { role: RoleId; key: LookKey; value: LookValue; scope: LookScope },
  places?: readonly DrawPlace[], widths?: readonly Width[]): Promise<DrawnCell[]>;
declare function measureDrawn(page: import("playwright").Page, role: RoleId, key: LookKey, value: LookValue): Promise<DrawnCell[]>;
declare function playMotion(page: import("playwright").Page, role: RoleId, phase: "in" | "out" | "loop" | "count"):
  Promise<{ name: string; durationMs: number; delayMs: number; easing: string; iterations: number; fill: string;
    composite: string; playState: string; path: { t: number; x: number; y: number; opacity: number }[];
    frames: { t: 0 | 0.25 | 0.5 | 0.75 | 1; opacity: string; transform: string; scale: string; translate: string;
      clipPath: string; width: number; height: number; boxShadow: string; text: string }[] }[]>;
declare function playEffect(page: import("playwright").Page, role: RoleId, state: string): Promise<ReturnType<typeof playMotion>>;
declare function visibleGap(page: import("playwright").Page, role: RoleId): Promise<{ element: string; above: number; below: number }[]>;
declare function plantFault(h: Harness, kind: "writer-var-only" | "ignore-saved" | "player-missing" | "drop-role"): Promise<() => Promise<void>>;
export type { startHarness, openPlace, saveThenMeasure, measureDrawn, playMotion, playEffect, visibleGap, plantFault };
