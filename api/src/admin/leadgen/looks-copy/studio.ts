// S6 Studio modules (CR-S6-12). Copy previews only. Different here saves the selected part via CR-S6-11.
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
import { LOOK_PANEL_OLDER_ENGINE_TEXT, lookRefusals, pageSaves } from "../look-panel/panel";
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
  saves: ReturnType<typeof pageSaves>, older: string, noFunnel: string, drawn: typeof drawnByKind, kinds?: unknown) {
  const inspector = win.__LG_INSPECTOR__;
  const api = "/api/admin/leadgen";
  // Selection replaces the panel. Keep only submitted edits until acknowledged, including any refused keys.
  const pending = new Map<string, { changes: Record<string, unknown>; message: string; saving?: Promise<void> }>();
  let generation = 0;
  function add(parent: any, tag: string, text = "") {
    const node = root.ownerDocument.createElement(tag);
    node.textContent = text;
    return parent.appendChild(node);
  }
  async function call(url: string, method: string, body: unknown, headers?: Record<string, string>) {
    return saves.request(async signal => {
      const res = await win.fetch(url, { method, signal, credentials: "same-origin", body: JSON.stringify(body),
        headers: { "Content-Type": "application/json", ...headers } });
      if (res.ok && method === "PATCH") return;
      const data = await res.json().catch(() => null);
      if (method === "POST" && res.status === 400 && data?.refused?.length) return { refused: data.refused };
      if (!res.ok) throw new Error(data?.error || "Request failed (HTTP " + res.status + ").");
      return data;
    });
  }
  function select() {
    const turn = ++generation;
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
    const partIndex = position(open.content || studio.draftSection().content);
    if (partIndex < 0) return;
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
    const keyFor = (role: string) => JSON.stringify([targetId, partType, selected.question_id || selected.id || partIndex, role]);
    const unfinished = choices.find(choice => pending.has(keyFor(choice.role)));
    if (unfinished) picker.value = unfinished.role;
    const tabs = add(root, "fieldset");
    const save = add(root, "button", "Save");
    save.setAttribute("type", "button");
    save.setAttribute("data-look-save", "");
    const status = add(root, "output");
    status.setAttribute("data-look-status", "");
    let changes: Record<string, unknown> = {};
    let showReminder = false;
    let model: LookPanelRole;
    let funnelId: string | undefined;
    async function plan(edits?: Record<string, unknown>) {
      const data = await call(api + "/looks/plan", "POST", {
        scope: "part", targetId, part: { partType, partIndex, questionId: selected.question_id }, funnelId, role: picker.value, changes: edits,
      });
      if (data.engine === "classic") throw new Error(older);
      if (data.engine === null) throw new Error(noFunnel);
      return data;
    }
    async function load() {
      save.disabled = picker.disabled = tabs.hidden = true;
      const key = keyFor(picker.value);
      const running = pending.get(key)?.saving;
      if (running) {
        status.textContent = "Saving…";
        await running;
        if (turn !== generation) return;
      }
      status.textContent = "Loading…";
      const data = await plan();
      if (turn !== generation) return;
      const retry = pending.get(key);
      changes = retry?.changes || {};
      for (const [name, value] of Object.entries(changes)) {
        if (value === null) delete data.values[name]; else data.values[name] = value;
      }
      model = data.model;
      draw(tabs, {
        role: picker.value, model, kinds,
        view: { values: data.values, grey: data.grey, dots: Object.keys(data.values) },
        onTyping(active) { save.disabled = tabs.disabled || (!active && !Object.keys(changes).length); },
        onChange(key, value) {
          changes[key] = value;
          save.disabled = false;
          showReminder = true;
        },
        onRedraw() {
          if (showReminder) status.textContent = "Save before switching parts or elements.";
          showReminder = false;
        },
      }, shell);
      picker.disabled = tabs.hidden = false;
      save.disabled = !retry;
      status.textContent = retry?.message || "";
    }
    function fail(error: Error) { status.textContent = error.message; }
    picker.addEventListener("change", () => load().catch(fail));
    save.addEventListener("click", () => {
      if (turn !== generation || save.disabled || !Object.keys(changes).length) return;
      showReminder = false;
      save.disabled = picker.disabled = tabs.disabled = true;
      status.textContent = "Saving…";
      const key = keyFor(picker.value);
      pending.set(key, { changes, message: "", saving: saves.enqueue(() => submit(key)) });
    });
    async function submit(key: string) {
      try {
        const reply = await plan(changes);
        const refused = refusals(model, reply, changes);
        const { requests } = reply;
        if (!requests?.length) throw new Error("No part save was returned.");
        for (const req of requests) {
          if (req.method !== "PATCH" || req.url !== api + "/sections/" + encodeURIComponent(targetId) || !req.headers?.["If-Match"])
            throw new Error("A revision-checked section save is required.");
          if (selected.question_id && req.body.content_json && position(req.body.content_json) !== partIndex)
            throw new Error("The part order has changed. Reload the section before editing its look.");
          await call(req.url, req.method, req.body, req.headers);
        }
        if (refused) {
          changes = refused.pending;
          pending.set(key, { changes, message: refused.message });
          save.disabled = picker.disabled = false;
        } else {
          pending.delete(key);
          if (turn === generation) await load();
        }
        status.textContent = (refused ? refused.message : "Saved.") + " Reload the section to refresh the canvas.";
      } catch (error) {
        fail(error as Error);
        pending.set(key, { changes, message: status.textContent });
        save.disabled = picker.disabled = tabs.hidden = false;
      } finally { tabs.disabled = false; }
    }
    save.disabled = picker.disabled = tabs.hidden = true;
    Promise.resolve(inspector.funnelContext?.()).then(row => {
      if (turn !== generation) return;
      funnelId = row?.public_id || undefined;
      return load();
    }).catch(fail);
  }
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
      ${embedFn(pageSaves)}(window.__LG_INSPECTOR__), ${jsonForScriptTag(OLDER_ENGINE_REFUSAL)}, ${jsonForScriptTag(NO_FUNNEL_REFUSAL)}, ${jsonForScriptTag(drawnByKind)}, ${kindsSource()});
  } });`,
} as const;
