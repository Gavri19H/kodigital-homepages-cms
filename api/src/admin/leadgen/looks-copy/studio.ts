// S6 Studio modules (CR-S6-12). Copy previews only. Different here edits the open section; the section's own Save stores it.
import { lookEntryOf } from "../../../public/leadgen/dynamic/r6-m02/looks";
import { declareElements, roleById } from "../../../public/leadgen/look/roles";
import { MAP_ROWS } from "../../../public/leadgen/look/map/index";
import { PART_ENTRIES } from "../../../public/leadgen/look/save";
import { NO_FUNNEL_REFUSAL, OLDER_ENGINE_REFUSAL } from "../look-panel/plan-route";
import { kindsSource } from "../look-panel/kinds/index";
import { lookTabs } from "../look-panel/shell";
import { lookCaptions } from "../inspector/part-captions";
import { partPanel } from "./part-panel";
import { hereTabs } from "./here-panel";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { embedFn } from "../embed-fn";
import type { StudioModule } from "../inspector/types";
import { widthConflict } from "../../../public/leadgen/look/width";
import { LOOK_PANEL_OLDER_ENGINE_TEXT, lookRefusals } from "../look-panel/panel";
import type { LookPanelRole } from "../look-panel/model";
import { LOOK_SHAPE } from "../../../public/leadgen/look/shape";
import { copyLookPanel } from "./copy-panel";

/** The shape of ui-section-studio.ts's LooksStudioModule, for the one key this file fills. */
export type CopyLookStudioModule = Omit<StudioModule, "key" | "region"> & { key: "copy-look"; region: StudioModule["region"] };

const CSS = `[data-studio-module="copy-look"] {overflow-wrap:anywhere;min-width:0}
[data-studio-module="copy-look"] summary{cursor:pointer;font:600 11.5px/17px var(--a-font);padding:7px 0;border-bottom:1px solid #E1E6EE}
[data-studio-module="copy-look"] label{display:block;margin:6px 0}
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
    frame: function () { return typeof canvasFrameContext === 'function' ? canvasFrameContext() : null; },
    saved: function (apply) {
      if (typeof state !== 'undefined' && state.content) apply(state.content, state.public_id);
      if (typeof redrawCanvasDraft === 'function') redrawCanvasDraft();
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
  entry, [...new Set(declareElements(entry).map(e => e.role))].map(role => ({
    role, label: roleById(role)!.label,
    added: ["part-columns group_box", "part-in-page-progress progress_track", "part-timer pinned_bar",
      "part-slides slide_control", "part-tick-box answer_picture", "part-yes-no answer_picture",
      "part-multi-select answer_picture"].includes(entry + " " + role),
  })),
]));
// The element a part draws by its kind of text, as its mapped settings say (look/project.ts rowFor).
const drawnByKind = Object.fromEntries(MAP_ROWS.filter(r => r.role_by_node).map(r => [r.entry, { role: r.role, kinds: r.role_by_node! }]));

function mountHere(root: any, studio: any, win: any, entryOf: typeof lookEntryOf, types: typeof PART_ENTRIES,
  roles: typeof partRoles, draw: typeof hereTabs, shell: typeof lookTabs, refusals: typeof lookRefusals,
  conflict: typeof widthConflict, older: string, noFunnel: string, drawn: typeof drawnByKind, panel: ReturnType<typeof partPanel>, kinds?: unknown) {
  const inspector = win.__LG_INSPECTOR__;
  const api = "/api/admin/leadgen";
  let generation = 0, editing: any;
  let typing = false, own = false, running = false, tried = false, showing = "", loading = false, reload: (kindOnly?: boolean) => void = () => {};
  let lastLoad: { qid: string; role: string } | undefined;
  /** What was typed here and is not in the section yet, per part and element. The list lives in the page's own history
   *  (studio.hold: a step the moment it is typed; studio.settle: the server's answer completes that step). So Undo, Redo
   *  and a part that is deleted and brought back need no rule of their own. */
  type Waiting = { qid: string; type: string; name: string; role: string; funnelId?: string; props?: object; edits: Record<string, unknown> };
  const all = (): Waiting[] => studio.waiting();
  /** Why a value was not taken, by the value itself. One without a reason has not been answered yet. */
  const reasons: Record<string, string> = {}, models: Record<string, LookPanelRole> = {};
  const id = (h: Waiting) => JSON.stringify([h.qid, h.role, h.edits]);
  const same = (h: Waiting) => (other: Waiting) => other.qid === h.qid && other.role === h.role && isTiming(other) === isTiming(h);
  // Reading the section collects the open part, and a part with rules reports that as a change of its own (ui-section-studio.ts,
  // INT-M19). Answered by reading again, it would never end.
  let reading = false;
  function drafted() {
    const outer = reading;
    reading = true;
    try { return studio.draftSection().content; } finally { reading = outer; }
  }
  const live = () => { if (!all().length) return []; const content = drafted(); return all().filter(h => partOf(h.qid, content).node); };
  const merged = !!root.closest?.("[data-builder-studio]") || !!root.ownerDocument.querySelector?.("[data-builder-studio] [data-insp-root]");
  const failed = "Not changed. Try again.";
  // A single edit can clear competing settings first. Report it at the value the person entered.
  const feedbackKeys = new Map<string, string>();
  const fieldReasons = new Map<string, Map<string, string>>();
  function editedKey(pending: Waiting) {
    const target = feedbackKeys.get(id(pending));
    if (target) return target;
    const keys = Object.keys(pending.edits).reverse();
    return keys.find(key => pending.edits[key] != null) || keys[0]!;
  }
  function add(parent: any, tag: string, text = "") {
    const node = root.ownerDocument.createElement(tag);
    node.textContent = text;
    return parent.appendChild(node);
  }
  async function call(url: string, method: string, body: unknown, headers?: Record<string, string>) {
    const res = await win.fetch(url, { method, credentials: "same-origin", body: JSON.stringify(body), signal: win.AbortSignal?.timeout?.(15000),
      headers: { "Content-Type": "application/json", ...headers } });
    if (res.ok && method === "PATCH") return;
    const data = await res.json().catch(() => null);
    if (method === "POST" && res.status === 400 && data?.refused?.length) return { refused: data.refused };
    if (!res.ok || !data) throw new Error(merged ? failed : data?.error || failed);
    return data;
  }
  /** The field being typed in is left, so its value is taken; also when it lost its place without anyone leaving it. */
  function leave() {
    const field = editing, active = root.ownerDocument.activeElement;
    if (!typing) return;
    if (field && field !== active) field.dispatchEvent(new win.Event("change", { bubbles: true })); else active?.blur();
  }
  let timingInput: any;
  // Merged rows live in the part's own disclosures, outside the role picker.
  root.ownerDocument.addEventListener?.("input", (event: any) => {
    if (event.target.closest?.("[data-part-start]")) {
      timingInput = event.target;
      unsettled();
    } else if (event.target.closest?.("[data-insp-control]")?.writeAnswerHeight) {
      if (typing && editing === event.target) return;
      editing = event.target;
      typing = true;
      unsettled();
      editing.addEventListener("blur", () => { typing = false; unsettled(); }, { once: true });
    } else if (event.target.closest?.("[data-insp-entry^=part-] [data-look-key]")) editing = event.target;
  }, true);
  // Save stays on, and leaving asks, for as long as something typed here is not in the section: half typed, on its way, or refused.
  function unsettled() {
    const left = live();
    studio.typing(typing || left.length > 0 ||
      !!(timingInput?.isConnected && root.ownerDocument.activeElement === timingInput));
    syncTimingIssues(left);
    // The sentence of a stopped Save goes with the last value it speaks of.
    const said = left.length ? null : root.ownerDocument.getElementById?.("lg-section-error");
    if (said && (/^Different here: /.test(said.textContent) || said.textContent === failed)) { said.textContent = ""; said.hidden = true; }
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
  async function plan(qid: string, type: string, funnelId: string | undefined, role: string, pending?: { props?: object; edits?: Waiting["edits"] }) {
    const draft = drafted(), { node, index } = partOf(qid, draft);
    // If the new entry lost this row, plan on its old form and keep only the look.
    const removed = pending?.props && !roles[entryOf(types, node) || ""]?.some(choice => choice.role === role);
    const current = removed && { ...node };
    if (removed) node.props = pending.props;
    const data = await call(api + "/looks/plan", "POST", {
      scope: "part", targetId: studio.state().public_id, part: { partType: type, partIndex: index, questionId: qid }, funnelId, role, changes: pending?.edits, draft,
    });
    if (removed && data.node) data.node = { ...current, look: data.node.look };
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
      const issues = new Map<string, string>();
      let reply: any, message = "", refusedKey = "", left: Record<string, unknown> | undefined;
      try {
        // A previous field may already have settled into the draft during this Save.
        if (Object.keys(h.edits).some(key => /^size[.](?:max_)?width(@|$)/.test(key))) {
          const saved = partOf(h.qid, studio.savedContent?.() ?? {}).node;
          message = conflict(saved?.look?.[h.role] ?? {}, node().look?.[h.role] ?? {}, h.edits);
          if (message) throw new Error(message);
        }
        reply = await plan(h.qid, node().type, h.funnelId, h.role, h);
        if (merged && reply.refused?.length) {
          const fields = models[h.role]?.tabs.flatMap(t => t.keys);
          for (const bad of reply.refused) {
            if (bad.held) continue;
            const key = String(bad.key).split("@")[0]!;
            const edited = Object.hasOwn(h.edits, bad.key) ? bad.key : Object.keys(h.edits).find(k => k.split("@")[0] === key);
            if (!edited) continue;
            const field = fields?.find(k => k.key === key);
            const range = field?.control.kind === "switch"
              ? field.control.alts.find(alt => alt.kind === "number" && (alt.text
                ? typeof h.edits[edited] === "string" && String(h.edits[edited]).endsWith(alt.unit)
                : typeof h.edits[edited] === "number")) : field?.control;
            const reason = range?.kind === "number" ? field!.label + " must be " + range.min + "–" + range.max + (range.unit ? " " + range.unit : "") + "."
              : field?.control.kind === "colour" ? "Six digits, like #005CAB" : field ? field.label + " needs a valid value." : failed;
            issues.set(edited, reason);
            refusedKey ||= edited;
            message ||= reason;
          }
        }
        const refused = refusals(models[h.role] ?? reply.model, reply, h.edits);
        if (!reply.node) throw new Error(failed);
        if (refused) { left = refused.pending; message ||= refused.message.replace("Your other changes are saved.", "Your other changes are in the section."); }
      } catch (error) {
        reply = null;
        message ||= merged ? failed : (error as Error).message;
      }
      await pressed;
      // Typed further, taken back, or the part edited elsewhere meanwhile: this answer is not about what stands there now.
      const now = all().find(same(h));
      if (!now || id(now) !== id(h) || JSON.stringify(node()) !== seen) continue;
      retrying.delete(id(h));
      if (reply && !left) feedbackKeys.delete(id(h));
      // A start and its wait go together: the one the person touched is reported, as long as it is among the refused.
      const touched = isTiming(h) ? feedbackKeys.get(id(h)) : undefined;
      const blamed = touched && Object.hasOwn(reply && left ? left : h.edits, touched) ? touched : refusedKey;
      const pendingId = id(reply && left ? { ...h, edits: left } : h);
      if (blamed) feedbackKeys.set(pendingId, blamed);
      fieldReasons.delete(id(h));
      if (issues.size > 1 && !isTiming(h)) fieldReasons.set(pendingId, issues);
      if (!reply) reasons[id(h)] = message;
      else {
        // The accepted keys now live on the draft node, including Reset.
        const original = originals.get(h.qid + ":" + h.role);
        if (original) for (const key of Object.keys(h.edits)) {
          if (!left || !Object.hasOwn(left, key)) delete original[key];
        }
        const rest = all().filter(one => one !== now);
        if (left) { const kept = { ...h, edits: left }; reasons[id(kept)] = message; rest.push(kept); }
        inspector.lookAccepted?.(h.qid, h.role, h.edits, left);
        own = true;
        try { studio.settle(rest, h.qid, reply.node); } finally { own = false; }
      }
      const outstanding = all().find(same(h));
      if (isTiming(h)) {
        if (message && outstanding) reasons[id(outstanding)] = failed;
      } else show(h.qid, h.role, message);
      // Reset can expose a surviving original shortcut (e.g. one side of
      // Inner space). Read its resolved value instead of leaving a blank.
      if (!isTiming(h) && reply && !message && Object.values(h.edits).includes(null)) refreshReset(h.qid, h.role);
      unsettled();
    }
  }
  let working: Promise<unknown> = Promise.resolve();
  function start() {
    if (running) return;
    running = true;
    working = Promise.resolve().then(settle).catch(() => {}).then(() => {
      running = false;
      if (live().some(h => reasons[id(h)] === undefined)) start();
      else {
        unsettled();
        reload(true); // Our own history changes skip the change listener. Recheck the offered elements now.
      }
    });
  }
  let refreshReset = (_qid: string, _role: string) => {};
  let markShown = () => {};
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
  // Plan values include original fields that have no corresponding look
  // override yet. Keep these separate from pending edits and theme hints.
  const originals = new Map<string, Record<string, unknown>>();
  function remember(qid: string, role: string, data: any) {
    inherited.set(qid + ":" + role, data.grey || {});
    originals.set(qid + ":" + role, { ...data.values });
  }
  function restored(h: Waiting, key: string, value: unknown) {
    const node = partOf(h.qid).node;
    const original = originals.get(h.qid + ":" + h.role);
    let stored = node?.look?.[h.role]?.[key] ?? original?.[key];
    // A legacy delay can be masked by the saved start. Compare with the
    // committed controls at this width, without overlaying the refused edits.
    if (node && isTiming(h) && value != null) {
      const motion = resolvedMotion(node, h.role, { ...original, ...node.look?.[h.role] }, key.endsWith("@desktop"));
      if (key.startsWith("motion.in.delay_ms")) stored = Math.round((motion?.delay_s ?? 0) * 1000);
      if (key.startsWith("motion.in.start")) stored = motion?.start ?? "show";
    }
    return JSON.stringify(stored ?? null) === JSON.stringify(value);
  }
  let step = false;
  function change(at: Omit<Waiting, "edits">, key: string, value: unknown) {
    typing = false;
    const before = all().find(same({ ...at, edits: { [key]: value } })), next: Waiting = { ...at, edits: { ...before?.edits, [key]: value } };
    if (before) retrying.delete(id(before));
    if (merged && before && !isTiming(before) && reasons[id(before)]) {
      show(at.qid, at.role, "");
    }
    if (merged && before && Object.hasOwn(before.edits, key) && restored(before, key, value)) {
      delete next.edits[key];
    }
    // Phone placement defaults to zero even when the base offset is set.
    // Edit and reset both in one history step, keeping a separate phone choice.
    if (merged && (key === "place.offset_x" || key === "place.offset_y")) {
      const phone = key + "@phone";
      const saved = partOf(at.qid).node?.look?.[at.role];
      if (saved?.[phone] == null || saved[phone] === saved[key]) {
        if (Object.hasOwn(next.edits, key)) next.edits[phone] = value;
        else delete next.edits[phone];
      }
    }
    const remaining = Object.keys(next.edits);
    if (remaining.length) delete reasons[id(next)];
    // No server key exists on a lost reply. Remember the edit itself,
    // including Reset, even when it replaced an earlier property.
    if (before && !reasons[id(before)]) feedbackKeys.delete(id(before));
    if (remaining.length) feedbackKeys.set(id(next), Object.hasOwn(next.edits, key) ? key : remaining[0]!);
    own = true;
    // A chip gives several values in one go: they are one change, and one Undo step.
    const list = all().filter(h => h !== before);
    if (remaining.length) list.push(next);
    try { studio.hold(list, step); unsettled(); } finally { own = false; }
    if (!step) { step = true; Promise.resolve().then(() => { step = false; }); }
    start();
  }

  // Timing and Style have separate destinations, but share the draft and history.
  let timingRole = "", timingId = "", desktop = false;
  const inherited = new Map<string, Record<string, any>>();
  // The element that IS the part (its box carries the part's id): a look's start and wait play there alone (l5/client/motion.ts partHost).
  // Every other part keeps them in its own motion setting. A new kind of part does too, until it is named here.
  const outer: Record<string, string> = {
    "part-contact": "group_box", "part-car": "answer_list", "part-slider": "input", "part-sticky": "pinned_bar",
    "part-headline": "headline", "part-subheadline": "sub_line", "part-legal": "legal_text", "part-picture": "picture",
    "part-beforeafter": "picture", "part-divider": "divider", "part-card": "info_card", "part-group": "group_box",
    "part-question-group": "group_box", "part-choice": "answer_list", "part-picture-answers": "answer_list",
    "part-multi-select": "answer_list", "part-yes-no": "answer_list", "part-dropdown": "input", "part-number": "input",
    "part-date": "input", "part-email": "input", "part-phone": "input", "part-zip": "input", "part-free-text": "input", "part-button": "button",
  };
  function timingElement(node: any): string | undefined {
    const entry = entryOf(types, node) || "";
    if (entry === "part-text") {
      const role = drawn[entry]!.kinds[node.props?.role || "heading"] || drawn[entry]!.role;
      return role === "helper_text" ? undefined : role;
    }
    // A gap has no line, and a dropdown with a search box stands inside a box of its own.
    if (node.type === "Spacer" && node.props?.variant !== "line") return;
    // Car and Contact are boxes around their fields, so they keep their start in the part's own setting too.
    return outer[entry] ?? roles[entry]?.find(r =>
      ["answer_list", "input", "group_box", "picture", "info_card", "body_text", "button", "headline", "chip"].includes(r.role))?.role;
  }
  // An earlier editor stored a Contact's start in a look. The page plays the one of its box, and the one of its fields on each field that is
  // a part itself (not Name). It counts while the Contact has no start of its own. A Car's never plays: its box is no part.
  // Its row has no Desktop button, so it goes by the width of the canvas.
  const wideCanvas = () => !!root.ownerDocument?.querySelector?.('#lg-studio-canvas-frame[data-canvas-frame-viewport="desktop"]');
  function heldElement(node: any): string | undefined {
    const own = node.props?.dyn?.motion;
    if (entryOf(types, node) !== "part-contact" || own?.start != null || own?.delay_s != null) return;
    return ["group_box", "input"].find(role => (role === "group_box" || node.children?.some((child: any) => timingElement(child) === "input"))
      && ["motion.in.start", "motion.in.delay_ms"].some(key => node.look?.[role]?.[key] != null || wideCanvas() && node.look?.[role]?.[key + "@desktop"] != null));
  }
  // The link, strip and selected Timing row use the same draft, including a pending Reset.
  inspector.partMotion = (node: any, role = timingElement(node) ?? heldElement(node), values = node.look?.[role || ""]) => {
    const pending = all().find(h => h.qid === node.question_id && h.role === role && isTiming(h))?.edits;
    return resolvedMotion(node, role, values, timingElement(node) ? desktop : wideCanvas(), pending);
  };
  function resolvedMotion(node: any, role: string | undefined, values: any, wide: boolean, pending?: Record<string, unknown>) {
    let old = node.props?.dyn?.motion;
    if (!role) return old;
    // The editor shows a look's wait in the part's older field too (look/write-through.ts). That copy is no wait of its own.
    const shown = node.look?.[role]?.["motion.in.delay_ms"];
    if (shown != null && old?.delay_s != null && Math.round(old.delay_s * 1000) === shown) {
      const { delay_s: _copy, ...rest } = old;
      old = rest;
    }
    const grey = inherited.get(node.question_id + ":" + role);
    const read = (key: string) => (pending && Object.hasOwn(pending, key) ? pending[key] : values?.[key]) ?? grey?.[key];
    const atWidth = (key: string) => (wide ? read(key + "@desktop") : undefined) ?? read(key);
    const start = atWidth("motion.in.start"), wait = atWidth("motion.in.delay_ms");
    const enter = atWidth("motion.in.type"), duration = atWidth("motion.in.duration_ms"), stagger = atWidth("motion.in.stagger_ms");
    if (start == null && wait == null && enter == null && duration == null && stagger == null) return old;
    return { ...old, enter: enter ?? old?.enter, durationMs: duration, staggerMs: stagger, customTime: duration != null || wait != null || stagger != null,
      start: start ?? old?.start ?? "show",
      delay_s: wait != null ? wait / 1000 : start === "show" ? 0 : old?.delay_s ?? 0 };
  }
  function isTiming(h: Waiting) {
    return merged && Object.keys(h.edits).some(key => /^motion[.]in[.](start|delay_ms)(@desktop)?$/.test(key));
  }
  function revealTiming(h: Waiting) {
    timingId = h.qid;
    timingRole = h.role;
    desktop = editedKey(h).endsWith("@desktop");
    win.__studio.openSection("Timing", h.qid);
    root.ownerDocument.querySelector("[data-timing-part][aria-current]")?.scrollIntoView?.({ block: "nearest" });
  }
  // Opening the Timing of a part whose value was refused shows the device it was typed for.
  inspector.showRefusedTiming = (node: any) => {
    const role = timingElement(node);
    const refused = timingFailures(all()).find(h => h.qid === node.question_id && h.role === role);
    if (refused) desktop = editedKey(refused).endsWith("@desktop");
  };
  // Project the same refused draft entries into Checks and the timeline.
  // Never replace the strip or change selection to display a background reply.
  const retrying = new Set<string>();
  function retry(h: Waiting) {
    retrying.add(id(h));
    delete reasons[id(h)];
    start();
  }
  const timingFailures = (list: Waiting[]) => list.filter(h => isTiming(h) && (reasons[id(h)] || retrying.has(id(h))));
  inspector.renderTimingErrors = (errors = timingFailures(all())) => {
    if (!merged) return;
    // Resolve the current row on each draw and keep the same Retry button while it has focus.
    const doc = root.ownerDocument;
    const editor = doc.querySelector?.("[data-part-start]");
    const rows = Array.from<any>(doc.querySelectorAll?.("[data-timing-part]") ?? []);
    const stale = new Set<any>(doc.querySelectorAll?.("[data-timing-alert]") ?? []);
    errors.forEach(h => {
      const open = editor?.dataset.partStart === h.qid && editor;
      const key = editedKey(h);
      const field = open && open.querySelector('[data-look-editing="' + key + '"]');
      const target = open ? (key.includes("delay_ms") ? field?.querySelector("[data-timing-wait]") : field)
        : rows.find(row => row.dataset.timingPart === h.qid);
      if (!target) return;
      const old = target.querySelector("[data-timing-alert]");
      if (old?.dataset.timingAlert === id(h) && old.parentNode === target) {
        stale.delete(old);
        return;
      }
      const alert = add(target, "div", failed);
      alert.dataset.timingAlert = id(h);
      alert.setAttribute("role", "alert");
      const button = add(alert, "button", "Retry");
      button.type = "button";
      button.setAttribute("data-look-retry", "");
      button.addEventListener("click", () => retry(h));
    });
    stale.forEach(alert => alert.remove());
  };
  // The name the refused box has in the row itself.
  function rowName(h: Waiting) {
    const key = editedKey(h), node = partOf(h.qid).node;
    if (!key.includes("delay_ms")) return "Starts";
    const motion = node && resolvedMotion(node, h.role, node.look?.[h.role], key.endsWith("@desktop"), h.edits);
    // The same rule as partTiming (inspector/widgets/timeline.ts), which is script text for the browser and can't be shared.
    return motion?.start === "delay" || !["after_prev", "scroll"].includes(motion?.start) && motion?.delay_s > 0 ? "At" : "Wait";
  }
  function syncTimingIssues(list: Waiting[]) {
    if (!merged) return;
    const errors = timingFailures(list);
    inspector.renderTimingErrors(errors);
    const checks = win.__studio?.checks;
    if (!checks) return;
    const key = JSON.stringify(errors.map(id));
    if (checks.timingKey === key) return;
    checks.timingKey = key;
    checks.timing = errors.map(h => ({ level: "block", qid: h.qid, rule: "timing",
      field: editedKey(h), message: h.name + " · " + rowName(h) + " — " + failed,
      fix: () => revealTiming(h) }));
    if (checks.draw) checks.draw(); else checks.show?.();
  }
  inspector.partLookTiming = function (node: any, host: any, original: (before?: () => void, draft?: any) => void) {
    const qid = node.question_id, role = timingElement(node);
    // A Car or Contact shows the start that plays, from a look too (heldElement). A new choice goes into the part's own setting and takes
    // every start out of the looks, in the same Undo step.
    if (!role && ["part-car", "part-contact"].includes(entryOf(types, node) || "")) {
      const held = heldElement(node) && inspector.partMotion(node);
      const draft = held && { props: { dyn: { motion: { start: held.start, delay_s: held.delay_s } } } };
      return original(() => {
        if (draft) {
          const { start: _start, delay_s: _wait, ...rest } = node.props?.dyn?.motion ?? {};
          const motion = { ...rest, ...draft.props.dyn.motion };
          if (Object.keys(motion).length) ((node.props ??= {}).dyn ??= {}).motion = motion;
          else if (node.props?.dyn) delete node.props.dyn.motion;
        }
        for (const [name, look] of Object.entries<any>(node.look || {})) {
          for (const key of Object.keys(look)) if (/^motion[.]in[.](start|delay_ms)(@desktop)?$/.test(key)) delete look[key];
          if (!Object.keys(look).length) delete node.look[name];
        }
        if (node.look && !Object.keys(node.look).length) delete node.look;
      }, draft);
    }
    if (!studio.state().public_id || !role) return original();
    const at = { qid, type: node.type, name: studio.nameOf(node), role, funnelId: undefined as string | undefined };
    const pending = () => all().find(h => h.qid === qid && h.role === role && isTiming(h));
    host.addEventListener("focusout", () => win.setTimeout(() => {
      if (!host.contains(root.ownerDocument.activeElement)) unsettled();
    }, 0));
    host.addEventListener("pointerdown", () => {
      const press = pressed;
      host.activePress = press;
      void press?.then(() => { if (host.activePress === press) host.activePress = undefined; });
    }, true);
    let loaded = false;
    // Read saved overrides from the live node after settlement. The plan
    // supplies defaults for older parts that have no look of their own.
    let defaults: Record<string, unknown> = {};
    const drawTiming = () => {
      const suffix = desktop ? "@desktop" : "";
      const start = "motion.in.start" + suffix, delay = "motion.in.delay_ms" + suffix;
      const values = { ...defaults, ...node.look?.[role] };
      const motion = { start: "show", delay_s: 0, ...inspector.partMotion(node, role, values) };
      const draft = { props: { dyn: { motion } } };
      host.textContent = "";
      let redrawQueued = false;
      const edit = (key: string, value: unknown) => {
        if (loaded) change(at, key, value);
      };
      // What would hold anyway isn't stored: With screen and 0 leave nothing behind, so the part is as it was before the first choice.
      const store = (starts: string, wait: number) => {
        const waiting = pending()?.edits, ms = Math.round(wait * 1000);
        const plain = { ...node, props: { ...node.props, dyn: { ...node.props?.dyn,
          motion: { ...node.props?.dyn?.motion, delay_s: undefined } } } };
        const holds = (value: string | null, time: number | null) => {
          const edits = { ...waiting, [start]: value, [delay]: time };
          // Taking the wait back can clear the older field with it, so it has to be right without that field too.
          return (time === null ? [node, plain] : [node]).every(part => {
            const got = resolvedMotion(part, role, values, desktop, edits);
            return (got?.start ?? "show") === starts && (got?.delay_s ?? 0) === wait;
          });
        };
        const [value, time] = desktop ? [starts, ms] as const : ([[null, null], [starts, null], [null, ms]] as const).find(([a, b]) => holds(a, b)) ?? [starts, ms];
        for (const [key, next] of [[start, value], [delay, time]] as const) {
          const now = waiting && Object.hasOwn(waiting, key) ? waiting[key] : values[key];
          if ((now ?? null) !== next) edit(key, next);
        }
      };
      const touch = (key: string) => {
        const held = pending();
        if (held && Object.hasOwn(held.edits, key)) feedbackKeys.set(id(held), key);
      };
      inspector.partTiming(draft, host, (box: "starts" | "wait") => {
        if (!loaded) return;
        const next = draft.props?.dyn?.motion;
        store(next?.start ?? "show", next?.delay_s ?? 0);
        touch(box === "starts" ? start : delay);
        // The next change can arrive before focus leaves this editor.
        motion.start = next?.start ?? "show";
        motion.delay_s = next?.delay_s ?? 0;
        if (redrawQueued) return;
        redrawQueued = true;
        const redraw = () => {
          if (!host.isConnected || !host.contains(toggle)) return;
          if (host.contains(root.ownerDocument.activeElement)) {
            host.addEventListener("focusout", () => win.setTimeout(redraw, 0), { once: true });
          } else if (pressed) void pressed.then(redraw);
          else drawTiming();
        };
        if (pressed) void pressed.then(redraw);
        else win.setTimeout(redraw, 0);
      }, true);
      const toggle = add(host, "button");
      toggle.setAttribute("aria-label", "Desktop");
      toggle.title = "Desktop";
      toggle.setAttribute("data-look-desktop", "");
      toggle.innerHTML = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1.5" y="2" width="13" height="9" rx="1.5"/><path d="M8 11v3m-4 0h8"/></svg>';
      toggle.type = "button";
      toggle.setAttribute("data-timing-desktop", "");
      toggle.disabled = !loaded;
      toggle.setAttribute("aria-pressed", String(desktop));
      toggle.addEventListener("click", () => { desktop = !desktop; drawTiming(); });
      const rows = Array.from<any>(host.children).filter(child => !child.hasAttribute("data-start-bar"));
      for (const [index, key] of [start, delay].entries()) {
        const row = add(host, "div");
        row.setAttribute("data-look-key", key.split("@")[0]);
        row.setAttribute("data-look-editing", key);
        rows[index].before(row);
        row.appendChild(rows[index]);
        if (!index) {
          const choices = host.querySelector("[data-start-bar]");
          if (choices) row.appendChild(choices);
        }
        const heading = index ? rows[index] : row.insertBefore(add(row, "div"), rows[index]);
        if (!index) {
          heading.setAttribute("data-timing-heading", "");
          add(heading, "span", host.dataset.caption).setAttribute("data-part-caption", "");
          heading.appendChild(toggle);
        }
        const edits = pending()?.edits;
        if ((edits && Object.hasOwn(edits, key) ? edits[key] : values[key]) == null) continue;
        const dot = add(heading, "span", "●");
        heading.prepend(dot);
        dot.setAttribute("data-here-dot", "");
        const reset = add(heading, "button", "Reset");
        reset.type = "button";
        reset.setAttribute("data-look-reset", "");
        reset.addEventListener("click", () => {
          // Beside Starts: back to the funnel's or the part's own start, on phone and computer, and the wait goes along.
          // Beside Wait: the wait alone, unless With screen would then stand with the theme's wait and read At time.
          const waiting = pending()?.edits, stored = (k: string) => (waiting && Object.hasOwn(waiting, k) ? waiting[k] : values[k]) != null;
          const left = resolvedMotion(node, role, values, desktop, { ...waiting, [key]: null });
          const keys = !index ? ["motion.in.start", "motion.in.start@desktop", "motion.in.delay_ms", "motion.in.delay_ms@desktop"]
            : left?.start === "show" && left.delay_s > 0 ? [start, delay] : [delay];
          for (const k of keys) if (stored(k)) edit(k, null);
          touch(key);
          if (host.isConnected) drawTiming();
        });
      }
      inspector.renderTimingErrors();
      if (!loaded) {
        for (const field of host.querySelectorAll("select,input,[data-look-reset]")) field.disabled = true;
      } else inspector.refreshMotion?.();
    };
    drawTiming();
    async function read() {
      at.funnelId = (await inspector.funnelContext?.())?.public_id;
      if (!host.isConnected) return;
      return plan(qid, node.type, at.funnelId, role!);
    }
    let timer: number;
    const timeout = new Promise<never>((_, reject) => { timer = win.setTimeout(() => reject(new Error(failed)), 15000); });
    Promise.race([read(), timeout]).then(data => {
      if (!host.isConnected) return;
      if (!data?.model || data.refused?.length) throw new Error(failed);
      if (data.legacyTiming || !data.model.tabs.some((t: any) => t.keys.some((k: any) => k.key === "motion.in.start"))) {
        host.textContent = host.dataset.caption;
        original();
        return;
      }
      models[role] = data.model;
      remember(qid, role, data);
      defaults = Object.fromEntries(Object.entries(data.values || {}).filter(([key]) =>
        !Object.hasOwn(node.look?.[role] || {}, key) && data.sources?.[key]?.from !== "part"));
      inherited.set(qid + ":" + role, { ...defaults, ...data.grey });
      loaded = true;
      drawTiming();
    }).catch(error => {
      if (!host.isConnected) return;
      if (error.message === older || error.message === noFunnel) {
        host.textContent = host.dataset.caption;
        original();
      } else host.textContent = "Not loaded. Reload the page.";
    }).finally(() => win.clearTimeout(timer));
  };
  let home: any;
  async function idlePanel() {
    while (home || merged) {
      if (pressed) { await pressed; continue; }
      const field = root.ownerDocument.activeElement;
      if (!field || !(home?.contains(field) || field.closest?.("[data-insp-entry^=part-]")) || !field.matches("input,textarea,select,[contenteditable]")) break;
      await new Promise<void>(done => field.addEventListener("blur", () => win.setTimeout(done, 0), { once: true }));
    }
  }
  const studioRoot = root.closest?.("[data-builder-studio]");
  function setHereOpen(on: boolean) {
    root.hidden = !on;
    if (studioRoot) studio.setFixedMark(studioRoot, "data-here-open", on);
  }
  function elements(selected: any, previous?: typeof partRoles[string]) {
    const entry = entryOf(types, selected) || "", choices = roles[entry];
    if (!choices?.length) return;
    // Opens on the part's own look, not on a role that is drawn beside it.
    const beside = ["field_label", "error_text", "pinned_bar", "answer_list", "chart_label", "slot"];
    const partType = selected.type, props = selected.props || {}, hidden: string[] = [];
    if (props.choice_source === "vehicle" && (props.vehicle_asks === "model" || /Dropdown/.test(partType)))
      hidden.push("answer_card", "answer_text", "answer_tick", "answer_list");
    if (partType === "NumberRangeQuestion" && !["from_to", "radial"].includes(props.slider_type)) hidden.push("input");
    if (entry === "part-ring-loader" && props.fill?.show === "none") hidden.push("big_number");
    const text = drawn[entry];
    const slotOnly = entry === "part-divider" && props.variant !== "line" ||
      entry === "part-trust" && props.dyn?.trust_look?.show === "logos" ||
      entry === "part-checkout" && props.show?.plans === false;
    // Save still needs these rows. Offer only the missing elements, and use their original
    // props for both the panel read and the correction, without changing the draft's kind.
    const refused = all().filter(h => h.qid === selected.question_id && !isTiming(h) && reasons[id(h)]);
    const retained = new Map<string, { props: object }>();
    const missing = new Set<typeof choices[number]>();
    for (const h of refused) {
      if (!h.props || retained.has(h.role) || choices.some(choice => choice.role === h.role)) continue;
      const old = entryOf(types, h) || "";
      const choice = roles[old]?.find(choice => choice.role === h.role);
      if (!choice) continue;
      retained.set(h.role, { props: h.props });
      missing.add(choice);
    }
    // Read retained choices in catalogue order too. Apply the release order once to the complete list.
    const extra = missing.size ? Object.values(roles).flat().filter(choice => missing.has(choice)) : [];
    let offered = [...choices, ...extra].sort((a, b) => Number(a.added) - Number(b.added));
    const current = offered.filter(choice => !retained.has(choice.role));
    const role = slotOnly ? "slot" : text ? text.kinds[props.role || "heading"] || text.role
      : (current.find(choice => !choice.added && !beside.includes(choice.role) && !hidden.includes(choice.role)) || current[0]!).role;
    // Keep the list stable on repeated inspector notifications.
    if (previous?.length === offered.length && offered.every((choice, i) => choice === previous[i])) offered = previous;
    const keeps = (pick: string) => retained.has(pick) || choices.some(choice => choice.role === pick) &&
      (pick === "slot" || !slotOnly && (!text || pick === role || pick === "highlight") && !hidden.includes(pick));
    return { choices: offered, role, text, retained, waiting: refused.at(-1), keeps };
  }
  let picked: { qid: string; role: string } | undefined;
  function select() {
    if (own) return; // the change came from here: the panel already shows it
    leave();
    panel.release();
    home = panel.active();
    const turn = ++generation;
    loading = false;
    if (typing) { typing = false; unsettled(); } // the field being typed in goes with the panel
    refreshReset = () => {};
    reload = () => {};
    markShown = () => {};
    show = () => {};
    while (root.firstChild) root.removeChild(root.firstChild);
    setHereOpen(false);
    const selected = studio.selected();
    if (!home || selected?.question_id !== lastLoad?.qid) lastLoad = undefined;
    if (!selected || (!home && root.closest?.("[data-builder-studio]"))) return;
    const open = studio.state();
    const targetId = open.public_id;
    const partType = selected.type;
    const entry = entryOf(types, selected) || "", choices = roles[entry];
    if (!choices?.length || !targetId) return;

    if (home && home.dataset.inspEntry !== entry) return;
    const style = home?.querySelector('[data-insp-tab="Style"]');
    if (style) style.prepend(root);
    const qid = selected.question_id;
    const initial = elements(partOf(qid).node);
    if (!initial) return;
    setHereOpen(true);
    const label = add(root, "label", "Different here ");
    const picker = add(label, "select");
    picker.setAttribute("data-here-role", "");
    let kind = initial;
    function offer(choices: typeof kind.choices) {
      while (picker.firstChild) picker.removeChild(picker.firstChild);
      for (const choice of choices) add(picker, "option", choice.label).value = choice.role;
    }
    offer(kind.choices);
    const { waiting } = kind;
    if (picked && (picked.qid !== qid || !kind.keeps(picked.role))) picked = undefined;
    if (waiting && kind.choices.some(choice => choice.role === waiting.role)) picked = { qid, role: waiting.role };
    picker.value = picked?.role || kind.role;
    const tabs = add(root, "fieldset");
    const status = add(root, "output");
    status.setAttribute("data-look-status", "");
    let funnelId: string | undefined, loads = 0;
    // The step widget, the two original pixel fields and the Answer card look
    // are different writers of one height. Only an edit gives the others back.
    if (home && /^part-(choice|multi-select|picture-answers)$/.test(entry)) {
      const heights = ["size.height", "size.min_height"];
      home.isAnswerHeight = (role: string, key: string) => role === "answer_card" && heights.includes(key);
      const slot = home.querySelector('[data-insp-widget-slot="r6-m04"]');
      const fields = ["exact-card-height", "minimum-answer-height"].map(name =>
        home.querySelector('[data-insp-control="' + entry + '/style/' + name + '"]'));
      home.hasAnswerNumber = () => fields.some(field => !!field?.querySelector("[data-insp-input]")?.value);
      const held = () => {
        const pending = all().find(h => h.qid === qid && h.role === "answer_card" && !isTiming(h));
        return { ...studio.selected()?.look?.answer_card, ...pending?.edits };
      };
      // A list cannot choose the current option again. Don't leave Auto or
      // an older step selected when a number is in force.
      if (slot) slot.hasAnswerPixels = () => {
        if (turn !== generation) return false;
        const look = held();
        return home.hasAnswerNumber()
          || look["size.height"] != null && look["size.height"] !== "auto"
          || look["size.min_height"] != null && slot.m04Value === undefined;
      };
      slot?.paintHeight?.();
      let moving = false;
      const writeHeight = (source: any, write: () => any, repeatedStep = false) => {
        if (moving || turn !== generation) return write();
        moving = true;
        let result: any;
        try {
          studio.oneStep(() => {
            if (source) {
              // A step may still be waiting for its plan, including after Undo.
              const at = { qid, type: partType, name: studio.nameOf(selected), role: "answer_card", funnelId };
              for (const key of heights) if (held()[key] != null) {
                // The widget already holds the mapped step. Its no-op write won't restore a reset minimum.
                if (repeatedStep && entry !== "part-choice") {
                  if (key === "size.height") change(at, key, null);
                  continue;
                }
                const reset = picker.value === at.role && home.querySelector('[data-look-editing~="' + key + '"] > [data-look-reset]');
                if (reset && !reset.hidden) reset.click();
                else change(at, key, null);
              }
            }
            if (source !== slot && slot?.m04Value !== undefined) slot.setPicturePixels(undefined);
            for (const field of fields) {
              const box = field?.querySelector("[data-insp-input]");
              if (field === source || !box?.value) continue;
              // The two pixel settings coexist. A step or a look still replaces both.
              if (entry === "part-choice" && fields.includes(source)) continue;
              box.value = "";
              inspector.onInput(field.dataset.inspControl);
            }
            result = write();
            slot?.paintHeight?.();
          });
        } finally { moving = false; }
        return result;
      };
      for (const field of [slot, ...fields]) if (field) field.writeAnswerHeight = (write: () => any, repeatedStep?: boolean) =>
        writeHeight(field, write, repeatedStep);
      home.writeAnswerHeight = (write: () => any) => writeHeight(null, write);
    }
    const lookNow = () => {
      const node = partOf(qid).node;
      return JSON.stringify([node?.look, node?.props, node?.design_overrides, node?.layout]);
    };
    let shown = "";
    markShown = () => { shown = lookNow(); };
    const notes: any[] = [];
    let retry: any;
    const pendingEdit = () => all().find(h => h.qid === qid && h.role === picker.value && !isTiming(h));
    function report(message: string) {
      retry?.remove();
      retry = undefined;
      const pending = pendingEdit();
      const key = pending && editedKey(pending);
      const rowFor = (name: string) => home?.querySelector('[data-look-editing~="' + name + '"],[data-look-key="' + name.split("@")[0] + '"]');
      for (const note of notes.splice(0)) note.remove();
      const error = message && message !== "Loading…";
      const target = error && key && rowFor(key) || root;
      if (merged && status.parentNode !== target) target.appendChild(status);
      if (error && pending) fieldReasons.get(id(pending))?.forEach((reason, name) => {
        if (name === key) return;
        const note = add(rowFor(name) || root, "output", reason);
        note.setAttribute("data-look-status", "");
        note.setAttribute("role", "alert");
        notes.push(note);
      });
      status.setAttribute("role", message && message !== "Loading…" ? "alert" : "status");
      status.textContent = message;
      if (message === failed && pending && home) {
        retry = add(status, "button", "Retry");
        retry.setAttribute("data-look-retry", "");
        retry.type = "button";
        retry.addEventListener("click", () => { delete reasons[id(pending)]; report(""); start(); });
      }
    }
    show = (part, role, message) => {
      if (part !== qid) return;
      if (role === picker.value) {
        report(message);
        if (home && label.hidden && !message) load();
      }
      markShown();
    };
    // The opening choice has no competing rows. After that, only drawing replaces their role.
    const openingRole = picker.value;
    let rowRole: string | undefined;
    function waitToDraw(mine: number) {
      if (turn !== generation || mine !== loads) return;
      if (picker.value === (rowRole ?? openingRole)) {
        picker.disabled = false;
        if (status.textContent === "Loading…") {
          const pending = pendingEdit();
          report(pending && reasons[id(pending)] || "");
        }
      }
      return idlePanel();
    }
    function load() {
      const mine = ++loads;
      void drawRole(mine).catch(error => fail(error, mine));
    }
    async function drawRole(mine: number) {
      const sameRole = picker.value === rowRole;
      const role = showing = picker.value;
      let data: any;
      // An answer can put a value into the section meanwhile: what is drawn is what stands there now.
      let asked;
      do {
        loading = picker.disabled = true;
        report("Loading…");
        asked = lookNow();
        data = await plan(qid, partType, funnelId, role, kind.retained.get(role));
        // Never move an original field under the caret. Recheck the draft
        // after blur has collected it, including a Tab into another field.
        await waitToDraw(mine);
      } while (turn === generation && mine === loads && lookNow() !== asked);
      if (turn !== generation || mine !== loads) return;
      if (home && (home !== panel.active() || studio.selected()?.question_id !== qid)) return;
      // The press that blurs a list after Reset can switch another row to computer while we wait.
      const twins = home && sameRole ? Array.from<any>(home.querySelectorAll("[data-look-key]:has([data-look-desktop][aria-pressed=true])")).map(row => row.dataset.lookKey) : [];
      panel.release();
      shown = asked;
      timingId = qid;
      timingRole = role;
      remember(qid, role, data);
      // The line to Timing also knows what the theme gives the element that starts, when Style opens on another one.
      const node = partOf(qid).node, starts = timingElement(node);
      if (starts && starts !== role && !inherited.has(qid + ":" + starts)) {
        void plan(qid, partType, funnelId, starts).then(own => {
          if (own.model && !inherited.has(qid + ":" + starts)) { remember(qid, starts, own); inspector.refreshMotion?.(); }
        }).catch(() => {});
      }
      if (!root.ownerDocument.querySelector?.("[data-part-start]")) desktop = false;
      inspector.refreshMotion?.();
      const model: LookPanelRole = models[role] = data.model;
      const at = { qid, type: partType, name: studio.nameOf(selected), role, funnelId, props: kind.retained.get(role)?.props || node.props || {} };
      const still = all().find(same({ ...at, edits: {} })), values = { ...data.values, ...still?.edits };
      for (const key of Object.keys(values)) {
        const source = data.sources?.[key];
        if (values[key] === null || (source && (source.level ?? source.from) !== "part" && !Object.hasOwn(still?.edits || {}, key))) delete values[key];
      }
      if (home) panel.shortcuts(home, data);
      // Old role picks resolve through the section palette. New look keys
      // use the funnel palette, including edits awaiting a plan reply.
      const oldColours = new Set(Object.keys(values).filter(key =>
        data.sources?.[key]?.from === "old" && !Object.hasOwn(still?.edits || {}, key)));
      const display = { ...values }, grey = { ...data.grey };
      if (home && role === "headline" && partOf(qid).node?.props?.dyn?.text_look?.look === "band") {
        // The band preset takes its fill from the funnel even on an older Title.
        oldColours.delete("box.fill.colour");
        grey["text.colour"] = "button_primary_text";
        // A saved literal remains editable even where the band supplies
        // the inherited text role. Only substitute a named role.
        if (oldColours.has("text.colour") && !/^#[a-f0-9]{6,8}$/i.test(String(display["text.colour"])))
          display["text.colour"] = grey["text.colour"];
      }
      // A size dragged on the canvas is stored as { custom_px }: its number is what the row shows.
      if (entry === "part-text") for (const key of ["size.min_height", "size.max_width"]) {
        const dragged = (display[key] as any)?.custom_px;
        if (typeof dragged === "number") display[key] = dragged;
      }
      draw(tabs, {
        role, model, kinds,
        view: { values: display, grey, dots: Object.keys(values) },
        onRedraw: panel.sync,
        onTyping(active) { typing = active; unsettled(); },
        onChange(key, value) {
          inspector.lookPicked?.(qid, role, key, data.controls ?? []);
          oldColours.delete(key);
          if (home?.isAnswerHeight?.(role, key)) home.writeAnswerHeight(() => change(at, key, value));
          else change(at, key, value);
        },
      }, shell);
      rowRole = role;
      loading = picker.disabled = tabs.hidden = false;
      if (home) {
        // Is the picked element the part itself? A fold-out has no Starts and Wait by its look, so timingElement doesn't name its box.
        const own = role === (entry === "part-foldout" ? "group_box" : timingElement(partOf(qid).node));
        const previousRoles = new Set<string>();
        const selected = studio.selected();
        function preceding(nodes: any[]): boolean {
          for (const prev of nodes) {
            if (prev === selected || (selected?.question_id && prev.question_id === selected.question_id)) return true;
            const priorRole = timingElement(prev);
            if (priorRole) previousRoles.add(priorRole);
            if (preceding(prev.children || [])) return true;
          }
          return false;
        }
        preceding(drafted().components || []);
        panel.arrange(home, tabs, { ...data, values, own, partType, qid, previousRoles,
          // Is it the text's own element? (timingElement leaves the Helper out on purpose.)
          kind: !!kind.text && role === kind.role,
          // What the answers draw from the card's own text size: a list's mark, a button's padding, the tick or glow after a pick.
          mark: ((dyn: any) => /^list_(circles|ticks)$/.test(dyn?.choice_look?.look) || !!dyn?.multi_style?.buttons ||
            /^(tick_draws|glow)$/.test(dyn?.answer_motion?.picked))(partOf(qid).node?.props?.dyn),
          // The older field has made the Undo step: what follows in the same press goes into it.
          oneStep: studio.oneStep,
          join() { step = true; win.setTimeout(() => { step = false; }, 0); },
          // T335.3: takes the answers' exact (or lowest) height away at every screen size, whichever element is picked above.
          takeHeight(key: "size.height" | "size.min_height") {
            // A car's box has its exact height on the box itself; a size picked is always the answer card's.
            const box = entry === "part-car" && key === "size.height" ? "input" : "answer_card";
            const node: any = partOf(qid).node, card = { ...at, role: box };
            const own: any = { ...node.look?.[box], ...all().find(same({ ...card, edits: {} }))?.edits };
            if (key === "size.height" && box === "answer_card" && own[key] === undefined) own[key] = node.props?.dyn?.choice_look?.card_height;
            const taken = Object.keys(own).filter(name => name.split("@")[0] === key && own[name] != null && own[name] !== 0);
            // An exact height also took the room above and below the words; that goes with it.
            if (key === "size.height" && taken.length) for (const pad of ["box.pad.top", "box.pad.bottom"])
              if ((own[pad] === undefined && role === card.role ? values[pad] : own[pad]) === 0) taken.push(pad);
            for (const name of taken) change(card, name, null);
            return taken.length > 0;
          } });
        home.oldColours = oldColours;
      }
      for (const key of twins) home.querySelector('[data-look-key="' + key + '"] [data-look-desktop]')?.click();
      report(still && reasons[id(still)] || "");
      if (lastLoad?.qid !== qid || lastLoad?.role !== role) {
        lastLoad = { qid, role };
        if (still && status.textContent) panel.reveal(editedKey(still));
      }
    }
    async function fail(error: Error, mine: number) {
      await waitToDraw(mine);
      if (turn !== generation || mine !== loads) return;
      panel.release();
      loading = picker.disabled = false;
      label.hidden = tabs.hidden = true;
      // A re-read can fail while a change is still waiting for its answer.
      const pending = pendingEdit();
      if (home && pending) {
        setHereOpen(true);
        report(reasons[id(pending)] || failed);
        return;
      }
      // Only a merged panel has the original fields to fall back to.
      status.setAttribute("role", error.message === older || error.message === noFunnel ? "status" : "alert");
      status.textContent = error.message === older || error.message === noFunnel ? (home ? "" : error.message) : "Look unavailable";
      setHereOpen(!!status.textContent);
    }
    refreshReset = (part, role) => {
      if (qid === part && picker.value === role && !loading && !all().some(h => h.qid === qid && h.role === role)) load();
    };
    reload = (kindOnly = false) => {
      if (turn !== generation || own || reading || studio.selected()?.question_id !== qid) return;
      let next;
      try { next = elements(partOf(qid).node, kind.choices); } catch { return; } // Another field is incomplete.
      if (!next) return;
      if (next.choices !== kind.choices || next.role !== kind.role) {
        if (picked && !next.keeps(picked.role)) picked = undefined;
        if (!picked) leave();
        if (next.choices !== kind.choices) offer(next.choices);
        kind = next;
        picker.value = picked?.role || kind.role;
        if (!picked) {
          label.hidden = false;
          setHereOpen(true);
          if (loads) load();
        }
      }
      if (kindOnly) return;
      if (turn !== generation || loading || label.hidden || own || lookNow() === shown) return;
      load();
    };
    picker.addEventListener("change", () => { picked = { qid, role: picker.value }; load(); });
    loading = picker.disabled = tabs.hidden = true;
    Promise.resolve(inspector.funnelContext?.()).then(row => {
      if (turn !== generation) return;
      funnelId = row?.public_id || undefined;
      load();
    }, error => fail(error, 0));
  }
  // Every way to store the section comes past here. It waits for what was typed last, and tries once more what was refused or
  // could not be worked out. What stays is said, with its part, and the page goes to it: never dropped in silence.
  studio.on("before-save", (event: any) => {
    const active = root.ownerDocument.activeElement;
    if (active?.closest?.("[data-part-start]") || home?.contains(active) && active.matches("input,textarea,select,[contenteditable]")) active.blur();
    leave();
    // A Wait field that went with its panel was left without a word: the page still counted as being typed in, and the save as unfinished.
    unsettled();
    if (typing) { event.cancel(merged ? "Finish editing, then save again." : "Different here: a value is still being typed. Leave its field, then press again."); return; }
    const left = live();
    // Once per press: what fails during this press is not asked for again.
    if (left.length && !tried) { left.forEach(h => { if (isTiming(h) && reasons[id(h)]) retrying.add(id(h)); delete reasons[id(h)]; }); tried = true; }
    if (left.some(h => reasons[id(h)] === undefined)) {
      start();
      event.wait(working, "Waiting for Different here: " + left.map(h => h.name).filter((name, i, names) => names.indexOf(name) === i).join(", ") + "…");
      return;
    }
    tried = false;
    if (!left.length) return;
    const last = left[left.length - 1]!;
    const stopped = merged ? reasons[id(last)]! : "Different here: " + left.map(h => h.name + ": " + reasons[id(h)]).join(" ");
    event.cancel(stopped);
    // Save also writes a floating alert over the toolbar. Keep the one by the field.
    const alert = merged && root.ownerDocument.getElementById?.("lg-section-error");
    if (alert && alert.textContent === stopped) { alert.hidden = true; alert.textContent = ""; }
    if (isTiming(last)) return;
    if ((studio.selected() || {}).question_id !== last.qid) studio.select(last.qid);
    else if (showing !== last.role) select();
    else {
      show(last.qid, last.role, reasons[id(last)]!);
      // Undo can still be rebuilding the rows. Let that load reveal the refusal when it finishes.
      if (loading) lastLoad = undefined;
      panel.reveal(editedKey(last));
    }
  });
  // Undo and Redo change the part under the panel, and can bring back a value that still has to go into the section.
  studio.on("change", () => {
    if (own || reading) return;
    unsettled();
    if (live().some(h => reasons[id(h)] === undefined)) start();
    reload();
  });
  inspector.on?.("changes", () => reload(true));
  studio.on("select", select);
  // Nested views and Back call populate without selecting another node.
  inspector.on?.("populate", () => {
    const current = panel.active();
    if (current !== home && !own) Promise.resolve().then(() => {
      if (panel.active() !== home) select();
    });
  });
  // What is being typed while the section is saved belongs to the next Save.
  studio.on("saved", () => {
    const active = root.ownerDocument.activeElement;
    if (home?.contains(active) && active.matches("input,textarea,select,[contenteditable]") ||
        active?.tagName === "INPUT" && root.contains(active)) { markShown(); return; }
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
      ${embedFn(widthConflict)}, ${jsonForScriptTag(OLDER_ENGINE_REFUSAL)}, ${jsonForScriptTag(NO_FUNNEL_REFUSAL)}, ${jsonForScriptTag(drawnByKind)}, ${embedFn(partPanel)}(root.ownerDocument, ${jsonForScriptTag(lookCaptions)}), ${kindsSource()});
  } });`,
} as const;
