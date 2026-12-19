// S9-m1 (CONTRACT §8 F5; §6 rule 4 "No silent engine switch"). On an older-engine funnel the look panel says so and
// offers one button to move it to the new engine. For now the button is a disabled placeholder: the compare view it
// will open is a later slice, so nothing moves from here. Every other case (a theme, or a funnel already on the new
// engine) draws nothing.
// Wired by the lane file through registerLookPanelMount (look-panel/panel.ts, draw-api CR-S9-7); this file only
// builds the argument. The script is browser code run as the body of function (box, ctx), ctx = { scope, targetId,
// engine }. It writes text with textContent only, never innerHTML, so the funnel id cannot inject markup.
import type { LookPanelMount } from "../look-panel/panel";

export const LOOKS_MOVE_NOTICE_TEXT = "This funnel uses the older engine.";
export const LOOKS_MOVE_BUTTON_TEXT = "Move to the new engine";
export const LOOKS_MOVE_BUTTON_TITLE = "Coming next: compare before moving.";

export const looksMovePanelMount: LookPanelMount = {
  mount: "theme-look-top",
  key: "looks-move",
  script: `if (!box || !ctx || ctx.scope !== 'funnel' || ctx.engine !== 'classic') return;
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
button.setAttribute('data-funnel-id', String(ctx.targetId == null ? '' : ctx.targetId));
button.setAttribute('title', ${JSON.stringify(LOOKS_MOVE_BUTTON_TITLE)});
button.disabled = true;
button.textContent = ${JSON.stringify(LOOKS_MOVE_BUTTON_TEXT)};
wrap.appendChild(notice);
wrap.appendChild(button);
box.appendChild(wrap);`,
};
