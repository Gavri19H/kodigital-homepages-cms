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
  let generation = 0;
  let typing = false, own = false, busy = 0, problem = "", problemAt = 0, reload = () => {};
  let working: Promise<unknown> = Promise.resolve();
  function add(parent: any, tag: string, text = "") {
    const node = root.ownerDocument.createElement(tag);
    node.textContent = text;
    return parent.appendChild(node);
  }
  async function call(url: string, method: string, body: unknown, headers?: Record<string, string>) {
    const res = await win.fetch(url, { method, credentials: "same-origin", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...headers } });
    if (res.ok && method === "PATCH") return;
    const data = await res.json().catch(() => null);
    if (method === "POST" && res.status === 400 && data?.refused?.length) return { refused: data.refused };
    if (!res.ok) throw new Error(data?.error || "Request failed (HTTP " + res.status + ").");
    return data;
  }
  // Save stays on, and leaving asks, for as long as something typed here is not in the section: half typed, on its way, or refused.
  function unsettled() { studio.typing(typing || busy > 0 || !!problem); }
  function select() {
    if (own) return; // the change came from here: the panel already shows it
    const turn = ++generation;
    if (!busy) { problem = ""; unsettled(); }
    reload = () => {};
    while (root.firstChild) root.removeChild(root.firstChild);
    root.hidden = true;
    const selected = studio.selected();
    if (!selected) return;
    const open = studio.state();
    const targetId = open.public_id;
    const partType = selected.type;
    const entry = entryOf(types, selected) || "", choices = roles[entry];
    if (!choices?.length || !targetId) return;

    // Same pre-order as locatePart, including hidden siblings. Draft nodes may be clones.
    function position(content: any) {
      let index = 0;
      function visit(nodes: any[]): boolean {
        return nodes.some(node => {
          if (node.type === partType) {
            if (node === selected || (selected.question_id && node.question_id === selected.question_id)) return true;
            index++;
          }
          return visit(node.children || []);
        });
      }
      return visit(content.components) ? index : -1;
    }
    if (position(studio.draftSection().content) < 0) return;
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
    const tabs = add(root, "fieldset");
    const status = add(root, "output");
    status.setAttribute("data-look-status", "");
    let changes: Record<string, unknown> = {}, held: Record<string, unknown> = {};
    let model: LookPanelRole;
    let funnelId: string | undefined;
    const qid = selected.question_id;
    const lookNow = () => JSON.stringify((studio.selected() || {}).look || null);
    const partNow = () => {
      let found = "";
      (function visit(nodes: any[]) {
        nodes.forEach(node => { if (node.question_id === qid) found = JSON.stringify(node); visit(node.children || []); });
      })(studio.draftSection().content.components);
      return found;
    };
    let shown = "";
    async function plan(edits?: Record<string, unknown>, role = picker.value) {
      const draft = studio.draftSection().content;
      const data = await call(api + "/looks/plan", "POST", {
        scope: "part", targetId, part: { partType, partIndex: position(draft), questionId: qid }, funnelId, role, changes: edits, draft,
      });
      if (data.engine === "classic") throw new Error(older);
      if (data.engine === null) throw new Error(noFunnel);
      return data;
    }
    async function load() {
      picker.disabled = tabs.hidden = true;
      status.textContent = "Loading…";
      shown = lookNow();
      const data = await plan();
      if (turn !== generation) return;
      held = {};
      problem = "";
      unsettled();
      model = data.model;
      const role = picker.value;
      draw(tabs, {
        role, model, kinds,
        view: { values: data.values, grey: data.grey, dots: Object.keys(data.values) },
        onTyping(active) { typing = active; unsettled(); },
        onChange(key, value) {
          typing = false;
          // A chip gives several values in one go: they are one change, and one Undo step.
          if (!Object.keys(changes).length) {
            busy++;
            working = working.then(() => put(role)).then(() => { busy--; unsettled(); });
          }
          unsettled();
          changes[key] = value;
        },
      }, shell);
      picker.disabled = tabs.hidden = false;
      status.textContent = "";
    }
    /** The changes go into the open section. Its own Save, Undo, canvas and question when leaving do the rest. */
    async function put(role: string) {
      // A value refused before goes along again, so it is named until it is put right.
      const edits = { ...held, ...changes };
      changes = {};
      try {
        let reply: any, seen: string;
        // The part was edited elsewhere while the server worked it out: ask again, or that edit would be lost.
        do { seen = partNow(); reply = await plan(edits, role); } while (partNow() !== seen);
        const refused = refusals(model, reply, edits);
        if (!reply.node) throw new Error("No part came back.");
        own = true;
        try { if (!studio.replacePart(qid, reply.node)) throw new Error("This part is no longer in the section."); } finally { own = false; }
        held = refused ? refused.pending : {};
        problem = refused ? refused.message.replace("Your other changes are saved.", "Your other changes are in the section.") : "";
        if (turn === generation) { shown = lookNow(); status.textContent = problem; }
      } catch (error) {
        held = edits;
        problem = (error as Error).message;
        if (turn === generation) status.textContent = problem;
      }
      problemAt = turn;
    }
    function fail(error: Error) { status.textContent = error.message; }
    reload = () => { if (turn === generation && !tabs.hidden && !own && lookNow() !== shown) load().catch(fail); };
    picker.addEventListener("change", () => { working = working.then(load).catch(fail); });
    picker.disabled = tabs.hidden = true;
    Promise.resolve(inspector.funnelContext?.()).then(row => {
      if (turn !== generation) return;
      funnelId = row?.public_id || undefined;
      return load();
    }).catch(fail);
  }
  // Save waits for what was typed here last. A value the part refuses is said, never dropped in silence.
  studio.on("before-save", (event: any) => {
    if (typing) root.ownerDocument.activeElement?.blur();
    if (busy) event.wait(working);
    else if (problem) {
      event.cancel("Different here: " + problem);
      // Its panel is gone, so it can't be put right there: said once, then Save goes on.
      if (problemAt !== generation) { problem = ""; unsettled(); }
    }
  });
  // Undo and Redo change the part under the panel.
  studio.on("change", () => reload());
  studio.on("select", select);
  studio.on("saved", select);
  select();
}

export const differentHereModule = {
  key: "different-here", region: "inspector", html: () => "",
  css: `[data-studio-module="different-here"] fieldset{border:0;padding:0;margin:6px 0;min-width:0}
[data-studio-module="different-here"] [data-look-tab-toggle]{width:100%;text-align:left;padding:6px}
[data-studio-module="different-here"] [data-look-key]{margin:6px 0}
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
