// S6 Studio modules (CR-S6-12). Copy previews only. Different here edits the open section; the section's own Save stores it.
import { lookEntryOf } from "../../../public/leadgen/dynamic/r6-m02/looks";
import { declareElements, roleById } from "../../../public/leadgen/look/roles";
import { MAP_ROWS } from "../../../public/leadgen/look/map/index";
import { PART_ENTRIES } from "../../../public/leadgen/look/save";
import { NO_FUNNEL_REFUSAL, OLDER_ENGINE_REFUSAL } from "../look-panel/plan-route";
import { kindsSource } from "../look-panel/kinds/index";
import { lookTabs } from "../look-panel/shell";
import { hereTabs } from "./here-panel";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { embedFn } from "../embed-fn";
import type { StudioModule } from "../inspector/types";
import { LOOK_PANEL_OLDER_ENGINE_TEXT, lookRefusals } from "../look-panel/panel";
import type { LookPanelRole } from "../look-panel/model";
import { LOOK_SHAPE } from "../../../public/leadgen/look/shape";
import { copyLookPanel } from "./copy-panel";

/** The shape of ui-section-studio.ts's LooksStudioModule, for the one key this file fills. */
export type CopyLookStudioModule = Omit<StudioModule, "key" | "region"> & { key: "copy-look"; region: StudioModule["region"] };

const CSS = `[data-studio-module="copy-look"] label{display:block;margin:6px 0}
[data-studio-module="copy-look"] input[type=url]{width:100%;box-sizing:border-box}
[data-studio-module="copy-look"] pre{white-space:pre-wrap;word-break:break-all;margin:6px 0}
[data-studio-module="copy-look"] [data-copy-message]{color:#b42318}
[data-studio-module="copy-look"] [data-copy-compare=change]{font-weight:600}
[data-studio-module="copy-look"] [data-copy-preview][aria-pressed=true]{font-weight:600}
[data-studio-module="copy-look"] iframe{width:100%;height:360px;border:1px solid #d0d5dd;background:#fff}`;

// window.fetch, not the Studio's own fetch: in the Studio script a local fetch rewrites every section preview to draw
// the editor's draft (studioCanvasDraftFetch), which would turn "After" back into "Before".
const SCRIPT = `window.__LG_INSPECTOR__.module('copy-look', { mount: function (root, studio) {
  var copyLookPanel = ${embedFn(copyLookPanel)};
  var inspector = window.__LG_INSPECTOR__;
  copyLookPanel(root, {
    funnelId: function () {
      if (typeof inspector.funnelContext !== 'function') return Promise.resolve(null);
      return inspector.funnelContext().then(function (row) { return (row && row.public_id) || null; });
    },
    fetch: function (url, init) { return window.fetch(url, init); },
    section: function () {
      var open = studio.state() || {};
      var draft = studio.draftSection() || {};
      return { public_id: open.public_id || null, content: draft.content || open.content };
    },
    themeId: function () { return typeof canvasThemeId === 'function' ? (canvasThemeId() || '') : ''; },
    copyText: function (text) {
      return typeof navigator !== 'undefined' && navigator.clipboard
        ? navigator.clipboard.writeText(text) : Promise.reject(new Error('no clipboard'));
    },
    olderEngine: ${jsonForScriptTag(LOOK_PANEL_OLDER_ENGINE_TEXT)},
    desktopSuffix: ${jsonForScriptTag(LOOK_SHAPE.desktop.suffix)}
  });
} });`;

export const copyLookModule: CopyLookStudioModule = { key: "copy-look", region: "left", html: () => "", css: CSS, script: SCRIPT };

// Use the same catalogue entry and declared roles as saveLooks. Several selectors can draw one role.
const partRoles = Object.fromEntries([...new Set(Object.values(PART_ENTRIES))].map(entry => [
  entry, [...new Set(declareElements(entry).map(e => e.role))].map(role => ({ role, label: roleById(role)!.label })),
]));
// The element a part draws by its kind of text, as its mapped settings say (look/project.ts rowFor).
const drawnByKind = Object.fromEntries(MAP_ROWS.filter(r => r.role_by_node).map(r => [r.entry, { role: r.role, kinds: r.role_by_node! }]));

function mountHere(root: any, studio: any, win: any, entryOf: typeof lookEntryOf, types: typeof PART_ENTRIES,
  roles: typeof partRoles, draw: typeof hereTabs, shell: typeof lookTabs, refusals: typeof lookRefusals,
  older: string, noFunnel: string, drawn: typeof drawnByKind, kinds?: unknown) {
  const inspector = win.__LG_INSPECTOR__;
  const api = "/api/admin/leadgen";
  let generation = 0, editing: any;
  let typing = false, own = false, running = false, tried = false, showing = "", reload = () => {}, keep = () => {};
  /** What was typed here and is not in the section yet, per part and element. The list lives in the page's own history
   *  (studio.hold: a step the moment it is typed; studio.settle: the server's answer completes that step). So Undo, Redo
   *  and a part that is deleted and brought back need no rule of their own. */
  type Waiting = { qid: string; type: string; name: string; role: string; funnelId?: string; edits: Record<string, unknown> };
  const all = (): Waiting[] => studio.waiting();
  /** Why a value was not taken, by the value itself. One without a reason has not been answered yet. */
  const reasons: Record<string, string> = {}, models: Record<string, LookPanelRole> = {};
  const id = (h: Waiting) => JSON.stringify([h.qid, h.role, h.edits]);
  const same = (h: Waiting) => (other: Waiting) => other.qid === h.qid && other.role === h.role;
  // Reading the section collects the open part, and a part with rules reports that as a change of its own (ui-section-studio.ts,
  // INT-M19). Answered by reading again, it would never end.
  let reading = false;
  function drafted() {
    const outer = reading;
    reading = true;
    try { return studio.draftSection().content; } finally { reading = outer; }
  }
  const live = () => { if (!all().length) return []; const content = drafted(); return all().filter(h => partOf(h.qid, content).node); };
  const SLOW = "The server gives no answer. Check your connection, then press Save again.";
  function add(parent: any, tag: string, text = "") {
    const node = root.ownerDocument.createElement(tag);
    node.textContent = text;
    return parent.appendChild(node);
  }
  async function call(url: string, method: string, body: unknown, headers?: Record<string, string>) {
    const res = await win.fetch(url, { method, credentials: "same-origin", body: JSON.stringify(body), signal: win.AbortSignal?.timeout?.(15000),
      headers: { "Content-Type": "application/json", ...headers } }).catch((error: Error) => { throw error.name === "TimeoutError" ? new Error(SLOW) : error; });
    if (res.ok && method === "PATCH") return;
    const data = await res.json().catch(() => null);
    if (method === "POST" && res.status === 400 && data?.refused?.length) return { refused: data.refused };
    if (!res.ok) throw new Error(data?.error || "Request failed (HTTP " + res.status + ").");
    return data;
  }
  /** The field being typed in is left, so its value is taken; also when it lost its place without anyone leaving it. */
  function leave() {
    const field = editing, active = root.ownerDocument.activeElement;
    if (!typing) return;
    if (field && field !== active) field.dispatchEvent(new win.Event("change", { bubbles: true })); else active?.blur();
  }
  root.addEventListener?.("input", (event: any) => { editing = event.target; }, true);
  // Save stays on, and leaving asks, for as long as something typed here is not in the section: half typed, on its way, or refused.
  function unsettled() {
    const left = live();
    studio.typing(typing || left.length > 0);
    // The sentence of a stopped Save goes with the last value it speaks of.
    const said = left.length ? null : root.ownerDocument.getElementById?.("lg-section-error");
    if (said && /^Different here: /.test(said.textContent)) { said.textContent = ""; said.hidden = true; }
  }
  /** A part of the open section, and its place among the parts of its type: the same pre-order as locatePart, hidden parts too. */
  function partOf(qid: string, content = drafted()): { node?: any; index: number } {
    const seen: Record<string, number> = {};
    let found: { node?: any; index: number } = { index: -1 };
    (function visit(nodes: any[]) {
      nodes.forEach(node => {
        const index = seen[node.type] = (seen[node.type] ?? -1) + 1;
        if (!found.node && node.question_id === qid) found = { node, index };
        visit(node.children || []);
      });
    })(content.components || []);
    return found;
  }
  async function plan(qid: string, type: string, funnelId: string | undefined, role: string, edits?: Record<string, unknown>) {
    const draft = drafted();
    const data = await call(api + "/looks/plan", "POST", {
      scope: "part", targetId: studio.state().public_id, part: { partType: type, partIndex: partOf(qid, draft).index, questionId: qid }, funnelId, role, changes: edits, draft,
    });
    if (data.engine === "classic") throw new Error(older);
    if (data.engine === null) throw new Error(noFunnel);
    return data;
  }
  /** Puts every value that has no answer yet into the open section, one after the other. */
  async function settle() {
    for (;;) {
      await pressed;
      // Worked out on a row that already holds a running Save, what that Save stores would look like no change and be lost.
      await studio.saving?.();
      const h = live().find(one => reasons[id(one)] === undefined);
      if (!h) return;
      const node = () => partOf(h.qid).node, seen = JSON.stringify(node());
      let reply: any, message = "", left: Record<string, unknown> | undefined;
      try {
        reply = await plan(h.qid, node().type, h.funnelId, h.role, h.edits);
        const refused = refusals(models[h.role]!, reply, h.edits);
        if (!reply.node) throw new Error("No part came back.");
        if (refused) { left = refused.pending; message = refused.message.replace("Your other changes are saved.", "Your other changes are in the section."); }
      } catch (error) {
        reply = null;
        message = (error as Error).message;
      }
      await pressed;
      // Typed further, taken back, or the part edited elsewhere meanwhile: this answer is not about what stands there now.
      const now = all().find(same(h));
      if (!now || id(now) !== id(h) || JSON.stringify(node()) !== seen) continue;
      if (!reply) reasons[id(h)] = message;
      else {
        const rest = all().filter(one => one !== now);
        if (left) { const kept = { ...h, edits: left }; reasons[id(kept)] = message; rest.push(kept); }
        own = true;
        try { studio.settle(rest, h.qid, reply.node); } finally { own = false; }
      }
      show(h.qid, h.role, message);
      unsettled();
    }
  }
  let working: Promise<unknown> = Promise.resolve();
  function start() {
    if (running) return;
    running = true;
    working = Promise.resolve().then(settle).catch(() => {}).then(() => {
      running = false;
      if (live().some(h => reasons[id(h)] === undefined)) start(); else unsettled();
    });
  }
  let show = (_qid: string, _role: string, _message: string) => {};
  // The press that leaves a field lands on what stood under it: nothing here is redrawn until it is let go. As in the look
  // panel (shell.ts): an opened list can swallow the release, then its pick or the next move without a button ends the press.
  let pressed: Promise<unknown> | undefined, letGo = () => {};
  const press = (name: string, on: (event: any) => void) => root.ownerDocument.addEventListener?.(name, on, true);
  press("pointerdown", () => { letGo(); pressed = new Promise<void>(done => { letGo = () => { pressed = undefined; done(); }; }); });
  for (const name of ["pointerup", "pointercancel", "pointermove", "change"]) press(name, event => {
    if (name === "pointermove" && event.buttons || name === "change" && event.target.tagName !== "SELECT") return;
    const ends = letGo; // after the click that belongs to this press
    if (pressed) win.setTimeout(() => ends(), 0);
  });
  function select() {
    if (own) return; // the change came from here: the panel already shows it
    const turn = ++generation;
    if (typing) { typing = false; unsettled(); } // the field being typed in goes with the panel
    reload = keep = () => {};
    show = () => {};
    while (root.firstChild) root.removeChild(root.firstChild);
    root.hidden = true;
    const selected = studio.selected();
    if (!selected) return;
    const open = studio.state();
    const targetId = open.public_id;
    const partType = selected.type;
    const entry = entryOf(types, selected) || "", choices = roles[entry];
    if (!choices?.length || !targetId) return;

    const qid = selected.question_id;
    if (!partOf(qid).node) return;
    root.hidden = false;
    const label = add(root, "label", "Different here ");
    const picker = add(label, "select");
    picker.setAttribute("data-here-role", "");
    for (const choice of choices) add(picker, "option", choice.label).value = choice.role;
    // Opens on the part's own look, not on a role that is drawn beside it.
    const beside = ["field_label", "error_text", "pinned_bar", "answer_list", "chart_label", "slot"];
    // Nor on one this form does not draw. A car question as a dropdown, and every car model question, is a field without
    // answer cards; of the sliders only from_to draws fields (the dial keeps its opening until its own roles exist).
    const props = selected.props || {};
    if (props.choice_source === "vehicle" && (props.vehicle_asks === "model" || /Dropdown/.test(partType)))
      beside.push("answer_card", "answer_text", "answer_tick");
    if (partType === "NumberRangeQuestion" && !["from_to", "radial"].includes(props.slider_type)) beside.push("input");
    const text = drawn[entry];
    picker.value = text ? text.kinds[props.role || "heading"] || text.role
      : (choices.find(choice => !beside.includes(choice.role)) || choices[0]!).role;
    const waiting = all().filter(h => h.qid === qid && reasons[id(h)]).pop();
    if (waiting) picker.value = waiting.role; // what is still to be put right is what the panel opens on
    const tabs = add(root, "fieldset");
    const status = add(root, "output");
    status.setAttribute("data-look-status", "");
    let funnelId: string | undefined, loads = 0, step = false;
    const lookNow = () => JSON.stringify(partOf(qid).node?.look || null);
    let shown = "";
    show = (part, role, message) => { if (part === qid) { shown = lookNow(); if (role === picker.value) status.textContent = message; } };
    async function load() {
      const mine = ++loads;
      picker.disabled = tabs.hidden = true;
      status.textContent = "Loading…";
      const role = showing = picker.value;
      let data: any;
      // An answer can put a value into the section meanwhile: what is drawn is what stands there now.
      let asked;
      do { asked = lookNow(); data = await plan(qid, partType, funnelId, role); } while (turn === generation && mine === loads && lookNow() !== asked);
      if (turn !== generation || mine !== loads) return;
      shown = asked;
      const model: LookPanelRole = models[role] = data.model;
      const at = { qid, type: partType, name: studio.nameOf(selected), role, funnelId };
      const still = all().find(same({ ...at, edits: {} })), values = { ...data.values, ...still?.edits };
      for (const key of Object.keys(values)) if (values[key] === null) delete values[key];
      draw(tabs, {
        role, model, kinds,
        view: { values, grey: data.grey, dots: Object.keys(values) },
        onTyping(active) { typing = active; unsettled(); },
        onChange(key, value) {
          typing = false;
          const before = all().find(same({ ...at, edits: {} })), next: Waiting = { ...at, edits: { ...before?.edits, [key]: value } };
          delete reasons[id(next)];
          own = true;
          // A chip gives several values in one go: they are one change, and one Undo step.
          try { studio.hold([...all().filter(h => h !== before), next], step); unsettled(); } finally { own = false; }
          if (!step) { step = true; Promise.resolve().then(() => { step = false; }); }
          start();
        },
      }, shell);
      picker.disabled = tabs.hidden = false;
      status.textContent = still && reasons[id(still)] || "";
    }
    function fail(error: Error) { status.textContent = error.message === SLOW ? SLOW.replace("press Save again", "pick this part again") : error.message; }
    reload = () => { if (turn === generation && !tabs.hidden && !own && lookNow() !== shown) load().catch(fail); };
    keep = () => { shown = lookNow(); };
    picker.addEventListener("change", () => { load().catch(fail); });
    picker.disabled = tabs.hidden = true;
    Promise.resolve(inspector.funnelContext?.()).then(row => {
      if (turn !== generation) return;
      funnelId = row?.public_id || undefined;
      return load();
    }).catch(fail);
  }
  // Every way to store the section comes past here. It waits for what was typed last, and tries once more what was refused or
  // could not be worked out. What stays is said, with its part, and the page goes to it: never dropped in silence.
  studio.on("before-save", (event: any) => {
    leave();
    if (typing) { event.cancel("Different here: a value is still being typed. Leave its field, then press again."); return; }
    const left = live();
    // Once per press: what fails during this press is not asked for again.
    if (left.length && !tried) { left.forEach(h => { delete reasons[id(h)]; }); tried = true; }
    if (left.some(h => reasons[id(h)] === undefined)) {
      start();
      event.wait(working, "Waiting for Different here: " + left.map(h => h.name).filter((name, i, names) => names.indexOf(name) === i).join(", ") + "…");
      return;
    }
    tried = false;
    if (!left.length) return;
    event.cancel("Different here: " + left.map(h => h.name + ": " + reasons[id(h)]).join(" "));
    const last = left[left.length - 1]!;
    if ((studio.selected() || {}).question_id !== last.qid) studio.select(last.qid);
    else if (showing !== last.role) select();
  });
  // Undo and Redo change the part under the panel, and can bring back a value that still has to go into the section.
  studio.on("change", () => {
    if (own || reading) return;
    unsettled();
    if (live().some(h => reasons[id(h)] === undefined)) start();
    reload();
  });
  studio.on("select", select);
  // What is being typed while the section is saved belongs to the next Save.
  studio.on("saved", () => {
    const active = root.ownerDocument.activeElement;
    // The cursor stands in a field here: nothing is redrawn under it. What it shows counts as shown, so no later change redraws it either.
    if (active?.tagName === "INPUT" && root.contains(active)) { keep(); return; }
    leave();
    select();
  });
  select();
}

export const differentHereModule = {
  key: "different-here", region: "inspector", html: () => "",
  css: `[data-studio-module="different-here"] fieldset{border:0;padding:0;margin:6px 0;min-width:0}
[data-studio-module="different-here"] :is(input,select){max-width:100%;box-sizing:border-box}
[data-studio-module="different-here"] [data-look-key]:not(:has([data-here-dot])) select,
[data-studio-module="different-here"] input::placeholder{color:#667085}
[data-here-dot]{margin-right:4px;color:var(--c-primary)}`,
  script: `window.__LG_INSPECTOR__.module('different-here', { mount: function(root, studio) {
    ${embedFn(mountHere)}(root, studio, window, ${embedFn(lookEntryOf)}, ${jsonForScriptTag(PART_ENTRIES)},
      ${jsonForScriptTag(partRoles)}, ${embedFn(hereTabs)}, ${embedFn(lookTabs)}, ${embedFn(lookRefusals)},
      ${jsonForScriptTag(OLDER_ENGINE_REFUSAL)}, ${jsonForScriptTag(NO_FUNNEL_REFUSAL)}, ${jsonForScriptTag(drawnByKind)}, ${kindsSource()});
  } });`,
} as const;
