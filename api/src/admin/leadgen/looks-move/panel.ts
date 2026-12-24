// S9-m1 + S9-m2 (CONTRACT §8 F5; §6 rule 4 "No silent engine switch"). On an older-engine funnel the look panel says
// so and offers one button to move it to the new engine. The button opens the both-ways compare (compare-view.ts):
// every served card drawn by both engines, then a confirm step; nothing moves before the confirm. Every other case
// (a theme, or a funnel already on the new engine) draws nothing.
// Wired by the lane file through registerLookPanelMount (look-panel/panel.ts, draw-api CR-S9-7); this file only
// builds the argument. The script is browser code run as the body of function (box, ctx), ctx = { scope, targetId,
// engine }. It writes text with textContent only, never innerHTML, so the funnel id cannot inject markup.
import type { LookPanelMount } from "../look-panel/panel";
import { looksMoveCompareScript } from "./compare-view";

export const LOOKS_MOVE_NOTICE_TEXT = "This funnel uses the older engine.";
export const LOOKS_MOVE_BUTTON_TEXT = "Move to the new engine";
export const LOOKS_MOVE_BUTTON_TITLE = "Compare every card in both engines before moving.";

export const looksMovePanelMount: LookPanelMount = {
  mount: "theme-look-top",
  key: "looks-move",
  script: `if (!box || !ctx || ctx.scope !== 'funnel' || ctx.engine !== 'classic') return;
var openCompare = ${looksMoveCompareScript};
var funnelId = String(ctx.targetId == null ? '' : ctx.targetId);
var wrap = document.createElement('div');
wrap.setAttribute('data-lg-looks-move', '');
wrap.setAttribute('style', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 8px');
var notice = document.createElement('p');
notice.setAttribute('role', 'status');
notice.setAttribute('style', 'margin:0');
notice.textContent = ${JSON.stringify(LOOKS_MOVE_NOTICE_TEXT)};
var button = document.createElement('button');
button.setAttribute('type', 'button');
button.setAttribute('data-lg-looks-move-open', '');
button.setAttribute('data-funnel-id', funnelId);
button.setAttribute('title', ${JSON.stringify(LOOKS_MOVE_BUTTON_TITLE)});
button.textContent = ${JSON.stringify(LOOKS_MOVE_BUTTON_TEXT)};
var view = document.createElement('div');
view.setAttribute('data-lg-looks-compare', '');
view.hidden = true;
button.addEventListener('click', function () {
  view.hidden = false;
  openCompare(view, funnelId, function () {
    // The funnel now runs on the new engine: the older-engine notice no longer applies.
    if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
  });
});
wrap.appendChild(notice);
wrap.appendChild(button);
box.appendChild(wrap);
box.appendChild(view);
// A refused save leads here (look/engine-guard.ts fix_url): show the tab this button stands in, ready to press.
if (/[?&]move=engine(&|$)/.test(window.location.search)) {
  var tab = box.closest('[data-insp-entry]').querySelector('[data-insp-tab-btn="Answers"]');
  if (tab) tab.click();
  button.scrollIntoView({ block: 'center' });
  button.focus();
}`,
};
