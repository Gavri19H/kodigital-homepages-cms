import { embedFn } from "../embed-fn";

// The browser's own; the Worker's types do not have it.
declare const document: any;

// The Studio's message elements (PLAN-P07 §3.2, WI-43). They are browser functions: scripts of the page call
// window.__studio.messages.reasonLine(…), .confirmStep(…) and .panelNote(…).

/** One line for the top of a panel: why something is not possible, and the button that solves it. The caller places it. */
export function reasonLine(message: { text: string; action?: { label: string; run: () => void } }): any {
  const line = document.createElement("div");
  line.className = "studio-reason";
  line.setAttribute("role", "status");
  const text = document.createElement("span");
  text.textContent = message.text;
  line.appendChild(text);
  if (message.action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "studio-message-button";
    button.textContent = message.action.label;
    button.addEventListener("click", message.action.run);
    line.appendChild(button);
  }
  return line;
}

export interface PanelNote {
  kind: "plain" | "warning";
  text: string;
  /** At most two. One stands right of the sentence, two under it; one with a text has a row of its own: its text, then its button. */
  actions?: Array<{ label: string; run: () => void; text?: string }>;
}

/** The note above the side panel's settings, drawn into the caller's element. The caller places, marks and hides that element. */
export function panelNote(el: any, note: PanelNote): any {
  el.className = "studio-note is-" + note.kind;
  if (!el.closest("[role=status]")) el.setAttribute("role", "status");
  el.textContent = note.text;
  const actions = note.actions || [];
  // The pages carry this function as it stands: only words that older browsers know, comments included.
  var row = el;
  actions.forEach(function (action) {
    if (action.text !== undefined || (actions.length > 1 && row === el)) {
      row = document.createElement("div");
      row.className = action.text === undefined ? "studio-note-buttons" : "studio-note-row";
      el.appendChild(row);
    }
    if (action.text !== undefined) {
      const text = document.createElement("span");
      text.textContent = text.title = action.text || "Empty";
      if (!action.text) text.className = "is-empty";
      row.appendChild(text);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    // The second press of a double press does nothing: by then the next group's button can stand under the finger.
    button.addEventListener("click", function (event: any) { if (!(event && event.detail > 1)) action.run(); });
    row.appendChild(button);
  });
  return el;
}

/** Asks before something is stored. Gives true for the confirm button only; Cancel and Esc give false. */
export function confirmStep(step: { title: string; body: string; confirm: string; cancel: string; items?: string[]; beforeConfirm?: () => Promise<string | void> }): Promise<boolean> {
  return new Promise(function (resolve) {
    if (document.querySelector && document.querySelector("dialog.studio-confirm[open]")) { resolve(false); return; }
    const dialog = document.createElement("dialog");
    dialog.className = "studio-confirm";
    dialog.setAttribute("aria-label", step.title);
    const title = document.createElement("b");
    title.textContent = step.title;
    dialog.appendChild(title);
    const body = document.createElement("p");
    body.textContent = step.body;
    dialog.appendChild(body);
    if (step.items && step.items.length) {
      const list = document.createElement("div");
      list.className = "studio-confirm-items";
      list.textContent = step.items.join("\n");
      dialog.appendChild(list);
    }
    [false, true].forEach(function (yes) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "studio-message-button" + (yes ? " is-main" : "");
      if (yes && /^(Delete|Remove)/.test(step.confirm)) button.className += " is-danger";
      button.textContent = yes ? step.confirm : step.cancel;
      // The second half of a double click on the button that asked is not an answer.
      button.addEventListener("click", function (event: any) {
        if (!yes) { dialog.close(""); return; }
        if (event.detail > 1 || button.disabled) return;
        if (!step.beforeConfirm) { dialog.close("yes"); return; }
        button.disabled = true;
        step.beforeConfirm().then(function (warning) {
          if (!dialog.hasAttribute("open")) return;
          if (!warning) { dialog.close("yes"); return; }
          body.setAttribute("role", "alert");
          body.textContent = warning;
        }, function () {
          body.setAttribute("role", "alert");
          body.textContent = "Could not check. Try again.";
          button.disabled = false;
        });
      });
      dialog.appendChild(button);
    });
    dialog.addEventListener("close", function () { dialog.remove(); resolve(dialog.returnValue === "yes"); });
    document.body.appendChild(dialog);
    dialog.showModal();
  });
}

export const DIALOG_SHADE = "rgba(26,31,54,.42)";
export const messagesCss = `
    [data-builder] [data-insp-tab] [data-rules-remove-condition]{color:#C0392B!important}
    [data-builder] [data-insp-tab] :is(div,section,fieldset):has([aria-label="Condition operator"]){border:0!important;box-shadow:none!important}
    [data-builder] [data-insp-tab] :is(div,section,fieldset):has(>label [aria-label="Condition operator"]){border:1px solid #E4E8EF!important;border-radius:8px}
    .studio-reason,.studio-confirm{font-family:"Inter",ui-sans-serif,system-ui,sans-serif}
    .studio-reason{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:0 0 8px;padding:6px 10px;border-radius:8px;background:#EAF0F6;color:#1A1F36;font-size:12px;line-height:1.45}
    .studio-reason>span{flex:1 1 140px;min-width:0;overflow-wrap:anywhere}
    .studio-confirm{box-sizing:border-box;margin:auto;width:min(360px,calc(100vw - 32px));padding:16px;border:1px solid #E4E8EF;border-radius:12px;background:#fff;color:#1A1F36;font-size:13px;line-height:1.45}
    .studio-confirm::backdrop{background:${DIALOG_SHADE}}
    .studio-confirm>b,.studio-confirm>p{overflow-wrap:anywhere;white-space:pre-line}
    .studio-confirm>p{margin:6px 0 14px}.studio-confirm>button{margin-inline-end:8px}
    :is(.studio-reason,.studio-confirm)>.studio-message-button.studio-message-button{display:inline-block;min-height:0;padding:5px 12px;border:1px solid #E4E8EF;border-radius:7px;background:#fff;color:#1B3A5C;font:600 11.5px/1.45 "Inter",ui-sans-serif,system-ui,sans-serif;cursor:pointer}
    :is(.studio-reason,.studio-confirm)>.studio-message-button.is-main.is-main{border-color:#1B3A5C;background:#1B3A5C;color:#fff}
    dialog.studio-confirm>.studio-message-button.is-main.is-danger.is-danger{color:#C0392B;background:white;border-color:#C0392B}
    [data-builder] .studio-note.studio-note:not([hidden]){display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px 8px;margin:0 0 6px;padding:0;border:0;border-radius:0;background:#fff;color:#8A93A3;font:400 10.5px/1.45 "Inter",ui-sans-serif,system-ui,sans-serif;white-space:pre-line}
    [data-builder] .studio-note.is-plain:not([hidden],:has(+.studio-note.is-plain)){padding-bottom:8px;border-bottom:1px solid #EEF1F6}
    [data-builder] .studio-note.is-warning:not([hidden]){padding:8px;border-radius:8px;background:#FBF1DC;color:#8A5A00;font-size:11.5px}
    .studio-note>:is(.studio-note-row,.studio-note-buttons){grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px}
    .studio-note>.studio-note-buttons{display:flex;gap:6px}
    .studio-note-row>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#1A1F36;font-size:11.5px}
    .studio-note-row>span.is-empty{color:#8A93A3}
    [data-builder] .studio-note.studio-note button{padding:5px 12px;border:1px solid #E4E8EF;border-radius:7px;background:#fff;color:#1B3A5C;font:600 11.5px/1.45 "Inter",ui-sans-serif,system-ui,sans-serif;white-space:nowrap}
    [data-builder] .studio-note.is-warning.is-warning button{padding:0;border:0;border-radius:0;background:none;color:#2A5D93;outline-offset:2px!important}
    [data-builder] .studio-note.is-warning.is-warning button:hover{box-shadow:none;text-decoration:underline}
`;

/** The same question for a page without the Studio: its style, and the function in the ES5 that page scripts keep to. */
export const confirmCss = messagesCss.split("\n").filter(line => line.includes(".studio-confirm")).join("\n");
export const confirmEs5 = embedFn(confirmStep).replace(/\bconst /g, "var ");

/** The older editor (?inspector=1) never loads messagesScript: there each question of the script is the browser's own again, `words` in their order. */
export function browserAsks(script: string, words: string[]): string {
  let asked = 0;
  const older = script.replace(/^( *)return (?:\((.+) \? )?window\.__studio\.messages\.confirmStep\(.*\)\.then\(function \(yes\) \{\n +if \(!yes\) \{ (.*)return; \}\n([\s\S]*?)^\1\}\);\n/gm,
    (_, indent: string, only: string | undefined, no: string, then: string) => {
      const undo = no.split(/(?<=;) /).filter(Boolean).map((step) => `\n${indent}  ${step}`).join("");
      return `${indent}if (${only ? only + " && " : ""}!window.confirm(${words[asked++]})) {${undo ? `${undo}\n${indent}  return;\n${indent}` : " return; "}}\n` + then.replace(/^  /gm, "");
    });
  if (asked !== words.length || older.includes("__studio.messages")) throw new Error("browserAsks: a question of the older editor moved");
  return older;
}

// Every newer page loads this first, the section editor a second time with its outline: the listeners stand once.
// While a question is open no key reaches the page behind it (Escape, Undo); the browser's own work goes on. After an
// answer the second press of a double click does nothing on the page that comes back under the pointer; the canvas
// hears its own presses, so check the repeat there too.
export const messagesScript = `window.__studio = window.__studio || {};
if (!window.__studio.messages && window.addEventListener) {
  window.addEventListener('keydown', function (event) {
    if (document.querySelector('body>dialog.studio-confirm[open]')) { event.stopImmediatePropagation(); }
  }, true);
  (function () {
    var answered = 0;
    ['mousedown', 'mouseup', 'click', 'dblclick'].forEach(function (press) {
      window.addEventListener(press, function (event) {
        if (event.target.closest && event.target.closest('body>dialog.studio-confirm')) {
          if (press !== 'click') { return; }
          answered = Date.now();
          function stopRepeat(next) {
            if (Date.now() - answered < 700 && next.detail > 1 &&
                Math.abs(next.screenX - event.screenX) < 5 && Math.abs(next.screenY - event.screenY) < 5) {
              next.preventDefault();
              next.stopImmediatePropagation();
            }
          }
          Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (frame) {
            var doc = frame.contentDocument;
            if (!doc) return;
            ['mousedown','mouseup','click','dblclick'].forEach(function (type) {
              doc.addEventListener(type, stopRepeat, true);
              setTimeout(function () { doc.removeEventListener(type, stopRepeat, true); }, 700);
            });
          });
        }
        else if (event.detail > 1 && Date.now() - answered < 700) { event.preventDefault(); event.stopImmediatePropagation(); }
      }, true);
    });
  }());
}
window.__studio.messages = { editRaw: function () {
  return this.confirmStep({ title: 'Edit raw data?', body: 'Save checks your changes.', confirm: 'Edit', cancel: 'Cancel' });
}, reasonLine: ${embedFn(reasonLine)}, confirmStep: ${embedFn(confirmStep)}, panelNote: ${embedFn(panelNote)} };
`.replace(/\bconst /g, "var ");

/** Both elements at work on a made-up record, for the developer page. Nothing is sent. Needs messagesCss and messagesScript. */
export const messagesDemo = `<section data-messages-demo>
  <h2>Operator messages</h2>
  <div data-demo-reason></div>
  <p><input type="text" aria-label="Demo text" value="First text" disabled> <button type="button" data-demo-save disabled>Save demo</button></p>
  <p data-demo-stored>Stored: First text</p>
</section>
<script>(function () {
  var root = document.querySelector('[data-messages-demo]'), say = window.__studio.messages;
  var field = root.querySelector('input'), save = root.querySelector('[data-demo-save]');
  var reason = say.reasonLine({ text: 'This demo is locked.', action: { label: 'Unlock', run: function () {
    reason.remove();
    field.disabled = save.disabled = false;
  } } });
  root.querySelector('[data-demo-reason]').appendChild(reason);
  save.addEventListener('click', function () {
    say.confirmStep({ title: 'Save this text?', body: 'The new text takes the place of the stored one.', confirm: 'Save text', cancel: 'Cancel' }).then(function (yes) {
      if (yes) root.querySelector('[data-demo-stored]').textContent = 'Stored: ' + field.value;
    });
  });
}());</script>`;
