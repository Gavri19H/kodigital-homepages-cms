// Role mapper: one inventory row of OUR page -> (part type, element role), read from the renderer's
// DOM markers (data-component-type, data-lg-dyn, lg-* classes). Port of the evidence-pack role mapper;
// regexes, order and strings are kept identical (parity-pairs.ts proves it).

import type { InvRow } from './types';

export interface Role { part: string; el: string; key: string }

const has = (s: string, re: RegExp) => re.test(s || '');
const lcOf = (row: InvRow) => row.lc || (row.cls || '').replace(/\./g, ' ');

const DYN: Record<string, string> = { PlanStages: 'part-plan-stages', LoadingSteps: 'part-loading-steps', Reviews: 'part-reviews', Timer: 'part-timer', Rating: 'part-rating', BigNumber: 'part-highlight', Highlight: 'part-highlight', Checkout: 'part-plan-cards', Story: 'part-story', Table: 'part-table', GetApp: 'part-get-app', InPageProgress: 'part-in-page-progress' };
const VISUAL: Record<string, string> = { line: 'part-line-chart', bars: 'part-bars-chart', scale: 'part-scale', ring: 'part-ring-loader', cycle: 'part-cycle' };
const COMPONENT: Record<string, string> = { ButtonAnswerGroup: 'part-choice', IconCardAnswerGrid: 'part-choice', ImageCardAnswerGrid: 'part-picture-answers', MultiChoiceCardGroup: 'part-multi-select', TwoButtonYesNo: 'part-yes-no', ContinueButton: 'part-button', QuestionHeadline: 'part-headline', Subheadline: 'part-subheadline', TextBlock: 'part-text', LegalNote: 'part-legal', ImageBlock: 'part-picture', Stack: 'part-group', CardPanel: 'part-card', NumberRangeQuestion: 'part-slider', DropdownQuestion: 'part-dropdown', SearchableDropdownQuestion: 'part-dropdown', NumberInputQuestion: 'part-number', EmailInputQuestion: 'part-email', DateQuestion: 'part-date', FreeTextQuestion: 'part-free-text' };

// class fallbacks, in order (runs where the ancestor data-component-type was not recorded)
const FALLBACK: [RegExp, string][] = [
  [/lg-continue|data-lg-continue/, 'part-button'],
  [/lg-headline/, 'part-headline'],
  [/lg-subheadline/, 'part-subheadline'],
  [/lg-legal/, 'part-legal'],
  [/lg-text-|lg-helper|lg-category/, 'part-text'],
  [/lg-image-block/, 'part-picture'],
  [/lg-card-panel/, 'part-card'],
  [/lg-plan-/, 'part-plan-stages'],
  [/lg-range/, 'part-slider'],
  [/lg-dropdown/, 'part-dropdown'],
  [/lg-input|l2-unit/, 'part-number'],
  [/lg-frame-progress|lg-progress/, 'theme-progress'],
  [/lg-frame-header|lg-header|lg-logo|lg-back/, 'theme-header'],
  [/lg-stack/, 'part-group'],
  [/lg-frame/, 'theme-frame'],
];

const inside = (r: InvRow, o: InvRow) => {
  const [x, y, w, h] = r.box, [X, Y, W, H] = o.box;
  return x >= X - 2 && x + w <= X + W + 2 && y >= Y - 2 && y + h <= Y + H + 2;
};

export function partOf(row: InvRow, rows: InvRow[]): string {
  const s = [lcOf(row), row.da || '', row.anc || ''].join(' | ');
  const ct = s.match(/data-component-type=([A-Za-z]+)/)?.[1] || '';
  const dyn = s.match(/data-lg-dyn=([A-Za-z]+)/)?.[1] || '';
  if (dyn === 'Visual') return VISUAL[s.match(/lg-dyn-visual--([a-z]+)/)?.[1] || ''] || 'part-visual?';
  if (dyn && DYN[dyn]) return DYN[dyn];
  if (ct && COMPONENT[ct]) return ct === 'TextBlock' && has(s, /lg-legal/) ? 'part-legal' : COMPONENT[ct];
  if (has(s, /lg-multi\b|lg-card-multi/)) return 'part-multi-select';
  if (has(s, /lg-yesno/)) return 'part-yes-no';
  if (has(s, /lg-answer-group|lg-btn-answer|lg-tscard/)) return 'part-choice';
  if (has(s, /lg-card-grid|\blg-card\b/)) {
    const img = !!row.box && !!rows && rows.some(r => /lg-card-img/.test(r.lc || '') && inside(r, row));
    return img || has(s, /lg-card-img/) ? 'part-picture-answers' : 'part-choice';
  }
  return FALLBACK.find(([re]) => has(s, re))?.[1] ?? 'unknown';
}

// element role inside the part (the LOOKS role list is derived from these)
export function roleOf(row: InvRow, rows: InvRow[]): Role {
  const part = partOf(row, rows); const lc = lcOf(row); const s = lc + ' ' + (row.anc || '');
  let el = 'other';
  if (row.pseudo) el = /answer|lg-card|lg-btn-answer/.test(s) || /part-(choice|multi|picture-answers|yes-no)/.test(part) ? 'answer tick/circle' : 'decoration';
  else if (/lg-runtime-notice/.test(lc)) el = 'runtime notice';
  else if (/part-(choice|multi-select|picture-answers|yes-no)/.test(part)) {
    // r2: only the picture classes answer_picture draws; an emoji or picture inside a button (lg-l2-media) has no drawn role
    if (/(^|\s)(lg-card-icon|lg-card-img|lg-card-img-placeholder)(\s|$)/.test(lc)) el = 'answer icon/picture';
    else if (/lg-l2-media/.test(lc) || /^(img|svg)$/.test(row.tag)) el = 'answer other picture';
    // r2: class tokens, not word boundaries ("lg-card" must not match lg-card-title); the elements S2's answer roles draw
    else if (/(^|\s)(lg-btn-answer|lg-card|lg-tscard)(\s|$)/.test(lc) && (row.bg || row.b || row.sh || row.br)) el = row.t ? 'answer card+text' : 'answer card';
    else if (/lg-label/.test(lc)) el = 'question label';
    else if (/(^|\s)(lg-btn-answer|lg-card|lg-tscard)(\s|$)/.test(lc)) el = row.t ? 'answer text' : 'answer card';
    else if (/(^|\s)(lg-card-title|lg-tscard-title)(\s|$)/.test(lc)) el = 'answer text';
    // any other element of an answer part is drawn by no answer role in v1 (a sub-line: sub_line has no element yet)
    else el = !row.t ? 'answer other box' : /(^|\s)lg-l2-sub(\s|$)/.test(lc) ? 'answer sub-line' : 'answer other text';
  }
  else if (part === 'part-button') el = row.t ? (row.bg || row.b ? 'button+text' : 'button text') : 'button';
  else if (part === 'part-headline') el = 'headline';
  else if (part === 'part-subheadline') el = 'sub-line';
  else if (part === 'part-text') el = /lg-text-heading/.test(lc) ? 'headline' : /lg-category/.test(lc) ? 'chip' : /lg-text-hl/.test(lc) ? 'highlight' : /lg-helper/.test(lc) ? 'helper text' : 'body text';
  else if (part === 'part-legal') el = 'legal text';
  else if (part === 'part-picture') el = 'picture';
  else if (part === 'part-card') el = row.t ? 'info card text' : 'info card';
  else if (/part-(number|dropdown|date|email|slider|free-text)/.test(part)) el = /^(input|select)$/.test(row.tag) || /lg-input/.test(lc) ? 'input' : /l2-unit|unit/.test(lc) || /^(cm|ft|kg|lbs?|in)$/i.test(row.t || '') ? 'unit switch' : row.t ? 'input label' : 'input box';
  else if (/part-(line-chart|bars-chart|scale|plan-stages|ring-loader|cycle)/.test(part)) el = row.t ? 'chart/scale/tab label' : /^(svg|canvas|path)$/.test(row.tag) ? 'chart drawing' : 'chart box';
  else if (part === 'part-loading-steps') el = row.t ? 'loader label' : 'loader bar';
  else if (part === 'part-reviews') el = row.t ? 'review text' : 'review card';
  else if (part === 'part-highlight') el = 'highlight number';
  else if (part === 'part-plan-cards') el = row.t ? 'plan card text' : 'plan card';
  else if (part === 'part-timer') el = 'timer';
  else if (part === 'theme-progress') el = row.t ? 'progress label' : 'progress row';
  else if (part === 'theme-header') el = row.t ? 'header text' : 'header row';
  else if (part === 'theme-frame') el = 'page/column';
  else if (part === 'part-group') el = row.t ? 'group text' : 'group box';
  return { part, el, key: part + ' › ' + el };
}
