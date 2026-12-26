import { AFTER_ANSWER_TYPED_TYPES, planAfterAnswer } from "../../../../public/leadgen/dynamic/l2/shared/after-answer-plan";
import type { Env } from "../../../../env";
import { autoAdvanceEligibility, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { groups as afterAnswerGroups } from "../../../../public/leadgen/dynamic/l2/after-answer";
import { L2_KEYS, type AfterAnswer } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { group as buttonAction } from "../../../../public/leadgen/dynamic/l4/button-action";
import { parseTiming } from "../../../../public/leadgen/dynamic/l4/shared/timing-plan";

export type CheckLevel = "block" | "warning";
// The Studio tab that holds the setting. "action" is Content with its group "After" open (Studio's openTab); "timing" is the Section's.
export type CheckTab = "content" | "style" | "animation" | "action" | "show when" | "timing";

export interface CheckNode {
  type: string;
  question_id?: string;
  internal_field?: string;
  props?: Record<string, unknown>;
  conditional?: unknown;
  choices?: unknown[];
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
  missingId?: string;
  linkedWords?: string;
  setting?: string[];
  tab?: CheckTab;
  key: string;
}

/** `cache` holds the saved themes. Publish passes it without `env`: with `env` a check may ask a payment provider. */
export interface CheckContext { db: D1Database; env?: Env; cache?: KVNamespace; deleted?: () => Promise<readonly CheckFinding[]> }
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
export function walkContent(nodes: readonly unknown[], visit: (node: CheckNode, canHide: boolean) => void, depth = 1, parentCanHide = false): boolean {
  if (!Array.isArray(nodes) || (depth > 6 && nodes.length > 0)) return false;
  let complete = true;
  for (const node of nodes) {
    if (!isRecord(node)) {
      complete = false;
      continue;
    }
    const dyn = isRecord(node.props) && node.props.dyn;
    const canHide = parentCanHide || node.conditional != null || (isRecord(dyn) && (dyn.hidden === true || dyn.show_when != null));
    if (readableNode(node)) visit(node, canHide);
    else complete = false;
    if (node.children !== undefined && (!Array.isArray(node.children) || !walkContent(node.children, visit, depth + 1, canHide))) {
      complete = false;
    }
  }
  return complete;
}

export function walkNodes(nodes: readonly unknown[], visit: (node: CheckNode, screen?: CheckScreen) => void): void {
  walkContent(nodes, node => visit(node));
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

function waitsForContinue(node: CheckNode) {
  return node.type === "MultiChoiceCardGroup" || AFTER_ANSWER_TYPED_TYPES.includes(node.type);
}

function choiceAdvances(node: CheckNode, action: AfterAnswer, missing: ReadonlySet<string>) {
  // L2 calls requestNext even without a destination. A specific answer overrides "*".
  const advances = (value: unknown) => {
    const target = planAfterAnswer(action, undefined, value).goTo;
    return !target || !missing.has(target);
  };
  if (node.type === "TwoButtonYesNo") return advances(true) || advances(false);
  const other = node.props?.other;
  const choices = [node.choices, isRecord(other) && other.enabled === true && other.choices]
    .flatMap(list => Array.isArray(list) ? list.filter(isRecord) : []);
  return choices.length ? choices.some(choice => advances(choice.value)) : advances("*");
}

function interceptsContinue(page: CheckScreen[], missing: ReadonlySet<string>, conditionalSections: ReadonlySet<string>) {
  for (const screen of page) {
    const sectionCanHide = conditionalSections.has(screen.section) || screen.dyn?.show_when != null;
    // The client registers flattened components first, then the section's grid parents (lgGrids).
    let firstPartBroken: boolean | undefined;
    let firstGridBroken: boolean | undefined;
    walkContent(screen.nodes, (node, canHide) => {
      if (!waitsForContinue(node)) return;
      const action = afterAnswerOf(node);
      const target = action?.then === "go_to" && action.go_to?.["*"];
      if (!target) return;
      // beforeNext takes the first visible target. A working target can win even
      // if conditional, but a missing one decides only when it cannot be hidden.
      const broken = missing.has(target);
      if (broken && (sectionCanHide || canHide)) return;
      if (node.type === "QuestionGrid") firstGridBroken ??= broken;
      else firstPartBroken ??= broken;
    });
    const intercepted = firstPartBroken ?? firstGridBroken;
    if (intercepted !== undefined) return intercepted;
  }
  return false;
}

function lacksAdvance(screen: CheckScreen, singleSection: boolean, missing: ReadonlySet<string>, intercepted: boolean): boolean {
  if (!Array.isArray(screen.nodes)) return false;
  const auto = screen.continueMode === "auto_advance";
  if (!auto && screen.continueMode !== "button") return false;
  const eligible = auto && autoAdvanceEligibility(screen.nodes as readonly LeadgenComponentNode[]).eligible;
  let autoGo = eligible && singleSection;
  // The slot supplies a default Continue only when no authored button takes its place.
  let defaultContinue = !intercepted && (auto ? !eligible : screen.continuePlacement === "below_unit");
  if (screen.timing != null) {
    // l4/shared/timing-plan.ts:13-25 and l4/client/timing.ts:60-64,157-162.
    const timing = parseTiming(screen.timing);
    // C-20: slides can also hold Continue until they finish ({ mode: "slides", after: "unlock" }).
    if (!timing || (timing.mode !== "visual" && timing.mode !== "slides") || timing.after !== "unlock") return false;
  }
  let forward = false;
  const complete = walkContent(screen.nodes, node => {
    if (node.type === "Checkout" || (node.type === "AutoAdvanceButton" && !intercepted)) forward = true;
    if (node.type === "ContinueButton") defaultContinue = false;
    const dyn = node.props?.dyn;
    const button = buttonAction.forTypes.includes(node.type) && isRecord(dyn) && dyn[buttonAction.key];
    if (isRecord(button)) {
      const target = button.do === "go_to" ? button.screen
        : button.do === "popup_open" ? button.popup : button.then_screen ?? button.then_popup;
      if (button.do === "skip" || (button.do === "continue" && !intercepted) ||
          (typeof target === "string" && target && !missing.has(target))) forward = true;
    } else if (node.type === "ContinueButton" && !intercepted) forward = true;
    const action = afterAnswerOf(node);
    if (action?.then === "go_to") {
      if (waitsForContinue(node)) {
        const target = action.go_to?.["*"];
        if (!intercepted && target && !missing.has(target)) forward = true;
      } else {
        // L2 vetoes the engine's autoGo while its own requestNext is pending.
        autoGo = false;
        if (choiceAdvances(node, action, missing)) forward = true;
      }
    }
    if (action?.then === "move_after" || action?.then === "message_move") forward = true;
  });
  return complete && !forward && !autoGo && !defaultContinue;
}

export const deadEnds: CheckRule = (model, ctx) => ctx?.deleted
  ? ctx.deleted().then(rows => strandedPages(model, new Set(rows.flatMap(row => row.missingId ? [row.missingId] : []))))
  : strandedPages(model, new Set());

function strandedPages(model: CheckModel, missing: ReadonlySet<string>) {
  const findings: CheckFinding[] = [];
  const conditionalSections = new Set<string>();
  const flow = model?.areas?.flow;
  if (isRecord(flow) && Array.isArray(flow.screens)) {
    for (const row of flow.screens) {
      if (isRecord(row) && typeof row.section === "string" && row.show_when != null) conditionalSections.add(row.section);
    }
  }
  const occurrences = new Map<string, number>();
  for (const { page, number } of numberedPages(model)) {
    const first = page[0]!;
    // Page ids can be recreated on save. Anchor the finding to its section and version.
    const base = `dead_end.${first.section}.${first.funnel ?? "shared"}.${first.variant ?? "shared"}`;
    const occurrence = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, occurrence);
    const intercepted = missing.size > 0 && interceptsContinue(page, missing, conditionalSections);
    if (page.every(screen => lacksAdvance(screen, page.length === 1, missing, intercepted))) {
      findings.push({ rule: "dead_end", level: "block", message: `Screen ${number} has no way forward`,
        section: first.section, tab: "timing", key: occurrence === 1 ? base : `${base}.${occurrence}` });
    }
  }
  return findings;
}

export const RULES: readonly CheckRule[] = [deadEnds];
