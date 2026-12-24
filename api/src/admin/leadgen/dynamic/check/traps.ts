import type { Env } from "../../../../env";
import { autoAdvanceEligibility, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { isHiddenPart } from "../../../../public/leadgen/dynamic/f/hidden-option";
import { groups as afterAnswerGroups } from "../../../../public/leadgen/dynamic/l2/after-answer";
import { partGaps } from "../../../../public/leadgen/dynamic/shared/unfinished";
import { L2_KEYS, type AfterAnswer } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { parseTiming } from "../../../../public/leadgen/dynamic/l4/shared/timing-plan";

export type CheckLevel = "block" | "warning";
// The Studio tab that holds the setting. "action" is Content with its group "After" open (Studio's openTab); "timing" is the Section's.
export type CheckTab = "content" | "style" | "animation" | "action" | "show when" | "timing";

export interface CheckNode {
  type: string;
  question_id?: string;
  internal_field?: string;
  props?: Record<string, unknown>;
  children?: unknown[];
}

export interface CheckScreen {
  page: "shared" | "funnel" | "popup";
  funnel: string | null;
  variant: string | null;
  position: number;
  pageId: number | null;
  slotId?: number | null;
  section: string;
  sectionName: string;
  continueMode: string;
  continuePlacement: "inside_unit" | "below_unit" | null;
  displayMode: "screen" | "popup" | null;
  timing: unknown;
  dyn: Readonly<Record<string, unknown>> | null;
  nodes: readonly CheckNode[];
}

export interface CheckModel {
  quote: { id: number; public_id: string; name: string };
  live: boolean;
  funnels: readonly { public_id: string; name: string; status: string; meta_pixel_id: string | null }[];
  screens: readonly CheckScreen[];
  areas: Readonly<Record<string, unknown>>;
}

export interface CheckFinding {
  rule: string;
  level: CheckLevel;
  message: string;
  section?: string;
  qid?: string;
  tab?: CheckTab;
  key: string;
}

/** `cache` holds the saved themes. Publish passes it without `env`: with `env` a check may ask a payment provider. */
export interface CheckContext { db: D1Database; env?: Env; cache?: KVNamespace }
export type CheckRule = (model: CheckModel, ctx: CheckContext) => readonly CheckFinding[] | Promise<readonly CheckFinding[]>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readableNode(node: Record<string, unknown>): node is Record<string, unknown> & CheckNode {
  return typeof node.type === "string" && (node.props === undefined || isRecord(node.props)) &&
    (node.question_id === undefined || typeof node.question_id === "string") &&
    (node.internal_field === undefined || typeof node.internal_field === "string");
}

// quotes-handlers.ts:7723-7736, including containers and starting the roots at 1.
// Absence checks also need to know whether the entire tree was readable.
export function walkContent(nodes: readonly unknown[], visit: (node: CheckNode) => void, depth = 1): boolean {
  if (!Array.isArray(nodes) || (depth > 6 && nodes.length > 0)) return false;
  let complete = true;
  for (const node of nodes) {
    if (!isRecord(node)) {
      complete = false;
      continue;
    }
    if (readableNode(node)) visit(node);
    else complete = false;
    if (node.children !== undefined && (!Array.isArray(node.children) || !walkContent(node.children, visit, depth + 1))) {
      complete = false;
    }
  }
  return complete;
}

export function walkNodes(nodes: readonly unknown[], visit: (node: CheckNode, screen?: CheckScreen) => void): void {
  walkContent(nodes, visit);
}

// The same page id is meaningful only within its owning funnel and version.
// Each version starts counting after the shared first page.
export function* numberedPages(model: CheckModel) {
  const routes = new Map<string, CheckScreen[]>([["shared", []]]);
  for (const screen of Array.isArray(model?.screens) ? model.screens : []) {
    if (!screen?.section || screen.displayMode === "popup" || (screen.page !== "shared" && screen.page !== "funnel")) continue;
    const route = screen.page === "shared" ? "shared" : JSON.stringify([screen.funnel, screen.variant]);
    const screens = routes.get(route);
    if (screens) screens.push(screen);
    else routes.set(route, [screen]);
  }
  let sharedCount = 0;
  for (const [route, screens] of routes) {
    const pages: CheckScreen[][] = [];
    const byId = new Map<number, CheckScreen[]>();
    for (const screen of screens.sort((a, b) => a.position - b.position)) {
      const page = screen.pageId == null ? undefined : byId.get(screen.pageId);
      if (page) page.push(screen);
      else {
        const next = [screen];
        pages.push(next);
        if (screen.pageId != null) byId.set(screen.pageId, next);
      }
    }
    for (const [i, page] of pages.entries()) yield { route, page, number: sharedCount + i + 1 };
    if (route === "shared") sharedCount = pages.length;
  }
}

export function pagesOf(model: CheckModel): readonly (readonly CheckScreen[])[] {
  return Array.from(numberedPages(model), ({ page }) => page);
}

const answerTypes = afterAnswerGroups.find(group => group.key === L2_KEYS.afterAnswer)!.forTypes;
export function afterAnswerOf(node: CheckNode): AfterAnswer | undefined {
  const dyn = node.props?.dyn;
  if (!isRecord(dyn) || !answerTypes.includes(node.type)) return undefined;
  const action = dyn[L2_KEYS.afterAnswer];
  if (isRecord(action)) return action as AfterAnswer;
}

/** The screen goes on when a part of it finishes (Loading steps, slides) and that part isn't on the page yet: nobody has filled it in, so
 *  its end never comes. The sentence says which one. Undefined where a finished part still leads on, and where nothing is unfinished. */
function waitsForUnfinished(screen: CheckScreen): string | undefined {
  const timing = parseTiming(screen.timing);
  if (!timing || (timing.mode !== "visual" && timing.mode !== "slides")) return undefined;
  const picked = timing.mode === "visual" ? timing.part : undefined, slides = timing.mode === "slides";
  let missing: string | undefined, leads = false;
  walkContent(screen.nodes, node => {
    if (picked !== undefined && node.question_id !== picked) return;
    const dyn = isRecord(node.props?.dyn) ? node.props.dyn : {};
    // Who tells the screen it has finished: l6/client/core.ts and loading-steps/client/pack.ts, l3/client/scratch.ts, l3/client/slides.ts.
    const ends = slides ? node.type === "Story" || (isRecord(dyn.show_as) && dyn.show_as.mode === "slides")
      : node.type === "Visual" || node.type === "LoadingSteps" || dyn.scratch !== undefined;
    if (!ends || isHiddenPart(node)) return;
    const gaps = partGaps(node);
    if (gaps?.unfinished) missing ??= gaps.says[0];
    else leads = true;
  });
  return leads ? undefined : missing;
}

function lacksAdvance(screen: CheckScreen, singleSection: boolean): boolean {
  if (!Array.isArray(screen.nodes)) return false;
  if (screen.continueMode === "auto_advance") {
    // engine.ts:1545-1564 advances only a single-section page. presets.ts:6216-6238
    // supplies a manual slot for an ineligible auto section, even on a multi-slot page.
    if (singleSection || !autoAdvanceEligibility(screen.nodes as readonly LeadgenComponentNode[]).eligible) return false;
  } else if (screen.continueMode !== "button" || screen.continuePlacement === "below_unit") {
    // serve.ts:1068 supplies the placement. presets.ts:4729,6238,6256-6262 draws its default Continue.
    return false;
  }
  if (screen.timing != null) {
    // l4/shared/timing-plan.ts:13-25 and l4/client/timing.ts:60-64,157-162.
    const timing = parseTiming(screen.timing);
    // C-20: slides can also hold Continue until they finish ({ mode: "slides", after: "unlock" }).
    if (!timing || (timing.mode !== "visual" && timing.mode !== "slides") || timing.after !== "unlock") {
      // A part nobody has filled in is nothing to wait for.
      if (waitsForUnfinished(screen) === undefined) return false;
    }
  }
  let forward = false;
  const complete = walkContent(screen.nodes, node => {
    // presets.ts:5897-5905 renders AutoAdvanceButton with data-lg-continue at :4680.
    // runtime/engine.ts:1201-1204 sends that click to handleContinue.
    if (node.type === "ContinueButton" || node.type === "AutoAdvanceButton" || node.type === "Checkout") forward = true;
    // l2/client/after-answer.ts:146-160 moves or jumps when the visitor answers.
    const action = afterAnswerOf(node)?.then;
    if (action === "go_to" || action === "move_after" || action === "message_move") forward = true;
  });
  return complete && !forward;
}

export const deadEnds: CheckRule = model => {
  const findings: CheckFinding[] = [];
  const occurrences = new Map<string, number>();
  for (const { page, number } of numberedPages(model)) {
    const first = page[0]!;
    // Page ids can be recreated on save. Anchor the finding to its section and version.
    const base = `dead_end.${first.section}.${first.funnel ?? "shared"}.${first.variant ?? "shared"}`;
    const occurrence = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, occurrence);
    if (page.every(screen => lacksAdvance(screen, page.length === 1))) {
      const waits = page.map(waitsForUnfinished).find(sentence => sentence !== undefined);
      findings.push({ rule: "dead_end", level: "block", message: `Screen ${number} has no way forward` +
        (waits === undefined ? "" : `: it goes on when a part finishes, and that part isn't filled in. ${waits} Fill it in or add a Continue button.`),
        section: first.section, tab: "timing", key: occurrence === 1 ? base : `${base}.${occurrence}` });
    }
  }
  return findings;
};

export const RULES: readonly CheckRule[] = [deadEnds];
