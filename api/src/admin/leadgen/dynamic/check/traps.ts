import type { Env } from "../../../../env";
import { autoAdvanceEligibility, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { isHiddenPart } from "../../../../public/leadgen/dynamic/f/hidden-option";
import { groups as afterAnswerGroups } from "../../../../public/leadgen/dynamic/l2/after-answer";
import { partGaps } from "../../../../public/leadgen/dynamic/shared/unfinished";
import { isPendingMediaRef } from "../../../../public/view-models/media-url";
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

/** The parts a visitor can get to see: a part switched off for the screen takes everything inside it along. A part hidden by a condition can
 *  still show, so it is one of them. */
export function walkShown(nodes: readonly unknown[], visit: (node: CheckNode) => void, depth = 1): void {
  if (!Array.isArray(nodes) || depth > 6) return;
  for (const node of nodes) {
    if (!isRecord(node) || isHiddenPart(node)) continue;
    if (readableNode(node)) visit(node);
    if (Array.isArray(node.children)) walkShown(node.children, visit, depth + 1);
  }
}

/** A Scratch card covered by its first picture, and nobody chose that one: it has no cover, so it is never scratched off (l3/client/scratch.ts). */
function lacksCover(node: CheckNode, scratch: unknown): boolean {
  if (!isRecord(scratch) || scratch.cover !== "picture") return false;
  const first = (node.children ?? []).find(child => isRecord(child) && child.type === "ImageBlock" && !isHiddenPart(child));
  if (!isRecord(first) || !isRecord(first.props) || first.props.source === "auto_logo") return false;
  return typeof first.props.logoMediaId !== "string" || isPendingMediaRef(first.props.logoMediaId);
}

interface Waiting { section: string; qid?: string; todo: string }
/** The screen goes on when a part of it finishes (Loading steps, slides) and that part isn't on the page yet: nobody has filled it in, so
 *  its end never comes. Undefined where a finished part still leads on, and where nothing is unfinished. */
export function waitsForUnfinished(screen: Pick<CheckScreen, "section" | "timing" | "nodes">): Waiting | undefined {
  const timing = parseTiming(screen.timing);
  if (!timing || (timing.mode !== "visual" && timing.mode !== "slides") || timing.after === "unlock") return undefined;
  const picked = timing.mode === "visual" ? timing.part : undefined, slides = timing.mode === "slides";
  let missing: Waiting | undefined, leads = false;
  walkShown(screen.nodes, node => {
    if (picked !== undefined && node.question_id !== picked) return;
    const dyn = isRecord(node.props?.dyn) ? node.props.dyn : {}, scratch = isRecord(dyn.scratch) ? dyn.scratch : undefined;
    const reveals = Array.isArray(scratch?.on_reveal) && scratch.on_reveal.some(action => isRecord(action) && action.do === "continue");
    // Who tells the screen it has finished: l6/client/core.ts and loading-steps/client/pack.ts, l3/client/scratch.ts, l3/client/slides.ts.
    if (!(slides ? node.type === "Story" || (isRecord(dyn.show_as) && dyn.show_as.mode === "slides")
      : node.type === "Visual" || node.type === "LoadingSteps" || reveals)) return;
    const gaps = partGaps(node), cover = !slides && lacksCover(node, scratch);
    if (gaps?.unfinished) missing ??= { section: screen.section, qid: node.question_id, todo: "Fill in " + gaps.name };
    else if (cover) missing ??= { section: screen.section, qid: node.question_id, todo: "Choose the cover picture of the Scratch card" };
    else leads = true;
  });
  return leads ? undefined : missing;
}

const MOVES: Readonly<Record<string, readonly string[]>> = {
  do: ["continue", "go_to", "skip"], then: ["next", "screen", "go_to", "move_after", "message_move"],
};
/** Whether a stored setting sends the visitor to another screen: a button's or picture's action, an answer that moves on, what happens when
 *  a part finishes, a timer's screen at zero. Looks at the keys that hold a destination, wherever they lie. */
function moves(value: unknown, depth = 0): boolean {
  if (value === null || typeof value !== "object" || depth > 8) return false;
  if (Array.isArray(value)) return value.some(one => moves(one, depth + 1));
  return Object.entries(value).some(([key, one]) => (typeof one === "string" && !!one && (MOVES[key]?.includes(one) || ["screen", "then_screen", "at_zero_screen", "go_to"].includes(key))) ||
    moves(one, depth + 1));
}
/** Another way off the page than its Continue: a part, a timer or a pop-up that can open there. Asked only before a save or a publish is
 *  refused for a part nobody has filled in, so a way that might not be taken counts too. */
function anotherWayOn(model: CheckModel, page: readonly CheckScreen[]): boolean {
  const popups = new Set<string>(), sections = page.map(screen => screen.section);
  const opens = (value: unknown, depth = 0): void => {
    if (value === null || typeof value !== "object" || depth > 8) return;
    for (const [key, one] of Object.entries(value)) {
      if ((key === "popup" || key === "then_popup") && typeof one === "string") popups.add(one);
      else opens(one, depth + 1);
    }
  };
  let way = false;
  const look = (screen: CheckScreen) => walkShown(screen.nodes, node => {
    const dyn = isRecord(node.props?.dyn) ? node.props.dyn : {};
    if (partGaps(node)?.unfinished || lacksCover(node, dyn.scratch)) return; // it isn't there to send anybody on
    if (moves(dyn)) way = true;
    opens(dyn);
  });
  page.forEach(look);
  const { variables, popups: area } = model.areas ?? {};
  if (isRecord(variables) && moves(variables.timers)) way = true;
  for (const rule of isRecord(area) && Array.isArray(area.rules) ? area.rules : []) {
    if (!isRecord(rule) || typeof rule.popup !== "string" || (isRecord(rule.trigger) && rule.trigger.kind === "manual")) continue;
    if (!Array.isArray(rule.where) || !rule.where.length || rule.where.some(place => sections.includes(place as string))) popups.add(rule.popup);
  }
  // A pop-up can open another one: the set grows while it is read.
  for (const id of popups) for (const popup of model.screens) if (popup.section === id) { look(popup); if (moves(popup.dyn)) way = true; }
  return way;
}

/** `stranded`: no part of the page that is filled in, and nothing else, leads on. Then waiting for an unfinished part is no way forward. */
function lacksAdvance(screen: CheckScreen, singleSection: boolean, stranded = false): boolean {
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
      if (!stranded || waitsForUnfinished(screen) === undefined) return false;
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

export interface DeadEnd { key: string; number: number; first: CheckScreen; waits?: Waiting }
export function deadPages(model: CheckModel): DeadEnd[] {
  const found: DeadEnd[] = [];
  const occurrences = new Map<string, number>();
  for (const { page, number } of numberedPages(model)) {
    const first = page[0]!;
    // Page ids can be recreated on save. Anchor the finding to its section and version.
    const base = `dead_end.${first.section}.${first.funnel ?? "shared"}.${first.variant ?? "shared"}`;
    const occurrence = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, occurrence);
    let waits = page.map(waitsForUnfinished).find(one => one !== undefined);
    if (waits && anotherWayOn(model, page)) waits = undefined;
    if (page.every(screen => lacksAdvance(screen, page.length === 1, !!waits))) {
      found.push({ key: occurrence === 1 ? base : `${base}.${occurrence}`, number, first, waits });
    }
  }
  return found;
}

export const deadEnds: CheckRule = model => deadPages(model).map(({ key, number, first, waits }) => ({ rule: "dead_end", level: "block" as const,
  message: waits ? `Visitors can't go on from Page ${number}. ${waits.todo}, or add a Continue button.` : `Screen ${number} has no way forward`,
  section: waits?.section ?? first.section, ...(waits?.qid && { qid: waits.qid }), tab: waits ? "content" as const : "timing" as const, key }));

export const RULES: readonly CheckRule[] = [deadEnds];
