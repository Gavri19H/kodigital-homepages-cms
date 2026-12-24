// Public API of the look system (draw-api v1 §4). The look shape is here now; the M3 slices add lookCss, lookAttrs,
// declareElements, decideEngine, the engine marker and the save plan.
export {
  CUSTOM_STYLING,
  CUSTOM_STYLING_MAX,
  G1_ROLES,
  LOOK_ROLES,
  LOOK_SHAPE,
  STATE_NAMES,
  lookKeyCount,
  parseLookKey,
  lookKeyOffered,
} from "./shape";
// validateLook = shape.ts's check plus the registered sheet extras' own checks (identical while none is registered).
export { registerLookRoleExtra, registerLookSheetExtra, validateLook } from "./extras";
export type { LookRoleExtra, LookSheetExtra } from "./extras";
export type {
  LookGroup,
  LookKey,
  LookKeyInfo,
  LookScope,
  LookShape,
  LookSpec,
  LookValue,
  LookValues,
  Looks,
  MotionPhase,
  RoleId,
  StateName,
} from "./shape";
export { PART_ROLES, ROLES, declareElements, roleById, roleSelectors } from "./roles";
export type { DeclaredElement, RoleDef, RoleElement, RoleOwner } from "./roles";
export { decideEngine, readEngineMarker, writeEngineMarker } from "./engine";
export type { Engine, EngineInput } from "./engine";
export { effectiveLook, lookSources } from "./project";
export type { LookSource, OldFieldSource, StoredLooks } from "./project";
export { LOOK_SCOPE, funnelLooksOf, lookAttrs, lookCss, mergeThemeLooks, partLookSheet, themeLookSheet } from "./css";
export type { LookBreakpoints, LookCssOptions } from "./css";
// Existing draw-api consumers import the pure planner through this barrel. Writes go through saveLooks.
export { lookSaveRequests, planLookSave } from "./save";
export type { LookChanges, LookClear, LookSaveInput, LookSavePlan, LookSaveRequest } from "./save";
// Slice 3.1c (engine guard): types only. Its functions are imported from ./engine-guard directly: it reads the stored
// funnel (resolver, serve, config-dto), and content-schema.ts imports this index.
export type { EngineChange, EngineRefusal, FunnelEngines } from "./engine-guard";
