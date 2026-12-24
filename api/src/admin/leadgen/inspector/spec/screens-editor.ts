import { buttonGate } from "./button-gate";
import { CATALOGUE } from "../catalogue.generated";
import { FUNNEL_TOKEN_ROLES, FUNNEL_TOKEN_ROLE_LABELS, type FunnelTokenRole } from "../../../../public/leadgen/designs/theme";
import { OUTLINE_NAME_MAX_LENGTH } from "../../../../public/leadgen/dynamic/keys/2";
import { escapeHtml } from "../../../templates/layout";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import type { ActionBinding, Binding, ControlId, InspectorWidgetDef, ReadOnlyBinding, SpecFile } from "../types";

const entries = ["screen-settings", "section-settings", "fn-outline", "fn-add-part", "fn-library", "fn-preview"] as const;

// Button rows without a label are identified by their first button, within their catalogue tab.
function tab(entryId: typeof entries[number], tabName: string) {
  const fields = CATALOGUE.find(entry => entry.id === entryId)!.controls.filter(control =>
    control.tab === tabName && control.t !== "group" && control.t !== "note");
  return (caption: string): ControlId => {
    const matches = fields.filter(control => (control.label || control.options?.[0]?.label) === caption);
    if (matches.length !== 1) throw new Error(`Expected one catalogue control at ${entryId} › ${tabName} › ${caption}`);
    return matches[0]!.id;
  };
}

const look = tab("screen-settings", "Look");
const flow = tab("screen-settings", "Flow");
const timing = tab("section-settings", "Order and timing");
const colours = tab("section-settings", "Colours");
const showWhen = tab("section-settings", "Show when");
const part = tab("fn-outline", "Part");
const screen = tab("fn-outline", "Screen");
const section = tab("fn-outline", "Section");
const keys = tab("fn-outline", "Keys");
const kept = tab("fn-outline", "Kept parts");
const search = tab("fn-add-part", "Search");
const recent = tab("fn-add-part", "Recent");
const library = tab("fn-add-part", "From the library");
const placement = tab("fn-add-part", "Where it goes");
const find = tab("fn-library", "Find");
const row = tab("fn-library", "Row");
const copy = tab("fn-library", "Copy into a funnel");
const create = tab("fn-library", "New section");
const preview = tab("fn-preview", "Preview");
const play = tab("fn-preview", "Play");
const testTools = tab("fn-preview", "Test tools");

function studio(command: string): ActionBinding {
  return { kind: "action", action: "studio:" + command };
}

function computed(describe: string): ReadOnlyBinding {
  return { kind: "readonly", source: "computed", describe };
}

const whenToMove = timing("When to move on");
const seconds = timing("Move on after");
const fills = timing("Button fills while it waits; a tap skips the wait");
const afterVisual = timing("When the visual finishes");
const appear = timing("Parts appear");
const gap = timing("Gap between parts");
const palette = colours("Section colours");
const name = part("Name in the outline");
const hidden = part("Hidden on this screen (its text is kept)");
const pageName = screen("Screen name");
const newSection = "/admin/leadgen/sections/new";

function sectionScalar(path: string, options: { absentOption?: string; number?: { min: number; max: number }; seed?: { value: string } } = {}): Binding {
  return { kind: "scalar", owner: "section", path, key: "existing:" + path + " (ui-section-studio.ts:20881–20894)", ...options };
}

const onPopup = { control: look("Show as"), equals: ["A pop-up"] };
function sheetDuration(key: string): Binding {
  return { absentOption: "", pruneEmpty: true,
    kind: "scalar", owner: "section", path: "dyn.popup_sheet." + key, key: "existing:dyn.popup_sheet (l7)",
    showIf: onPopup, number: { min: 0, max: 5000, step: 1 } };
}

const bindings: Record<ControlId, Binding> = {
  [look("Show as")]: {
    kind: "scalar", owner: "section", path: "display_mode", key: "existing:display_mode (sections-handlers.ts:855)",
    absentOption: "A screen", valueMap: [{ option: "A pop-up", stored: "popup" }],
  },

  [look("Sheet font")]: {
    kind: "scalar", owner: "section", path: "dyn.popup_sheet.font", key: "existing:dyn.popup_sheet (l7)",
    showIf: onPopup, absentOption: "Theme", pruneEmpty: true, valueMap: [
      { option: "Lexend", stored: "lexend" }, { option: "Roboto", stored: "roboto" }, { option: "Poppins", stored: "poppins" },
    ],
  },
  [look("Backdrop fade")]: sheetDuration("backdrop_ms"),
  [look("Sheet slides up")]: sheetDuration("enter_ms"),
  [look("Sheet slides down")]: sheetDuration("exit_ms"),
  [timing("Vertical position")]: {
    kind: "scalar", owner: "section", path: "design_overrides.verticalAlign", key: "KR7-K2-05",
    absentOption: "Top", valueMap: [{ option: "Centre", stored: "center" }],
  },
  [timing("Can be tapped")]: buttonGate.canBeTapped,
  [timing("Wait after the button appears")]: buttonGate.delay,
  [timing("Which part")]: buttonGate.whichPart,
  [timing("Until then")]: buttonGate.untilThen,
  [timing("Parts, in order (drag here or in the outline)")]: studio("outline:arrange"),
  // The existing section timing editor switches the whole discriminated object and uses
  // Studio's guarded writer for last-answer auto-advance (dynamic/l4/timing-inspector.ts:123).
  [whenToMove]: {
    kind: "widget", widget: "dyn-group", owner: "section", config: { groupKey: "continue_timing" },
    owns: ["continue_timing", "continue_mode"], covers: [whenToMove, seconds, fills, afterVisual],
  },
  // Section dyn.reveal (K7b-31): one widget writes the whole object so "All at once" removes it,
  // never leaving a gap without "one_by_one" (l5 validateSectionReveal).
  [timing("Parts appear")]: {
    kind: "widget", widget: "section-reveal", owner: "section",
    owns: ["dyn.reveal"], covers: [timing("Parts appear"), timing("Gap between parts")],
  },
  [timing("Screen timeline (read-only)")]: computed("studio:outline:screen-timeline"),
  [palette]: { kind: "widget", widget: "section-settings", owner: "section",
    owns: FUNNEL_TOKEN_ROLES.map(role => "design_overrides.palette." + role), covers: [palette] },
  [colours("Answers per row on this section")]: sectionScalar("design_overrides.columnsDefault",
    { absentOption: "Funnel default", number: { min: 1, max: 5 } }),
  [colours("Gap between answers on this section")]: sectionScalar("design_overrides.gapDefault",
    { absentOption: "Funnel default", seed: { value: "m" } }),

  [name]: { kind: "scalar", owner: "part", path: "props.dyn.name", key: "K2-02", absentOption: "" },
  [part("Arrange")]: studio("outline:arrange"),
  [part("Group as")]: studio("outline:group-as"),
  [part("History")]: studio("outline:history"),
  [part("Next part goes")]: studio("outline:next-part-goes"),
  [hidden]: {
    kind: "scalar", owner: "part", path: "props.dyn.hidden", key: "K2-01",
  },
  // L2-10 renames the selected variant page through Outline's guarded page writer.
  [pageName]: studio("outline:screen-name"),
  [screen("Screen")]: studio("outline:screen"),
  [section("Section name")]: sectionScalar("section_name"),
  [section("Activity")]: sectionScalar("activity"),
  [section("Vertical")]: sectionScalar("vertical"),
  [section("Used in (same usage data as today’s \"Used in N quotes\")")]: {
    kind: "readonly", source: "usage", describe: "usage", owner: "section", // GET /sections/:id/usage (router.ts:320)
  },
  [section("Save")]: studio("outline:save"),
  [keys("Keyboard")]: computed("studio:outline:keyboard"),
  [kept("Read-only types")]: computed("studio:outline:read-only-types"),
  [kept("Show its stored settings")]: { kind: "action", action: "raw-view" },

  [search("Search parts")]: studio("add-part:search"),
  [search("Found")]: computed("studio:add-part:found"),
  [search("Groups open")]: studio("add-part:groups-open"),
  [recent("Recent parts (this editor)")]: computed("studio:add-part:recent"),
  [library("Search sections")]: studio("library-box:search"),
  [library("Vertical")]: studio("library-box:vertical"),
  [library("Sections")]: computed("studio:library-box:sections"),
  [library("Pop-up sections (their own group)")]: computed("studio:library-box:popups"),
  [library("Add it as")]: studio("library-box:add-it-as"),
  [placement("New part lands")]: studio("add-part:placement"),
  [placement("Starters that add several parts")]: computed("studio:add-part:starters"),

  [find("Search")]: studio("sections-list:search"),
  [find("Activity")]: studio("sections-list:filter-activity"),
  [find("Vertical")]: studio("sections-list:filter-vertical"),
  [find("Status")]: studio("sections-list:status"),
  [find("Numbers for")]: studio("sections-list:period"),
  [find("From – to (Custom dates, UTC)")]: studio("sections-list:custom-dates"),
  [find("‹ Previous period")]: studio("sections-list:change-period"),
  [find("Used")]: studio("sections-list:used"),
  [find("Kind")]: studio("sections-list:kind"),
  [row("Actions")]: studio("sections-list:row-actions"),
  [row("Usage · Business start date")]: { kind: "readonly", source: "usage", describe: "studio:sections-list:usage" },
  [copy("Funnel")]: studio("sections-list:copy-funnel"),
  [copy("Put it")]: studio("sections-list:copy-position"),
  [copy("Add it as")]: studio("sections-list:copy-mode"),
  [create("Section name")]: { kind: "link", to: newSection + "#lg-section-name" },
  [create("Activity")]: { kind: "link", to: newSection + "#lg-section-activity" },
  [create("+ New activity")]: studio("sections-list:new-activity"),
  [create("Vertical")]: { kind: "link", to: newSection + "#lg-section-vertical" },
  [create("+ New vertical")]: studio("sections-list:new-vertical"),

  [preview("Preview in")]: studio("preview:theme"),
  [preview("Device")]: studio("preview:device"),
  [preview("Site branding")]: studio("preview:site-branding"),
  [preview("Funnel version")]: studio("preview:funnel-version"),
  [preview("Show the page frame (header, footer)")]: studio("preview:page-frame"),
  [preview("Refresh")]: studio("preview:refresh-or-open"),
  [play("▶ Play this screen")]: studio("play:playback"),
  [play("Jump to screen")]: studio("play:jump-to-screen"),
  [play("Answers while playing")]: studio("play:answers-mode"),
  [testTools("Show the part as")]: studio("preview:part-state"),
  [testTools("Sample answers")]: studio("play:sample-answers"),
  [testTools("Apply sample answers")]: studio("play:apply-sample-answers"),
  [testTools("Show where each answer goes (offer links)")]: studio("preview:offer-links"),
  [testTools("Events that would fire")]: computed("studio:play:events"),
  [testTools("Clear the list")]: studio("play:clear-events"),
};

function flowScreen(id: ControlId, field: string, ...covered: ControlId[]) {
  bindings[id] = {
    kind: "widget", widget: "flow-screen", owner: "quote-area:flow",
    covers: [id, ...covered], owns: ["screens"], config: { field },
  };
}

function progressSteps(id: ControlId, field: string) {
  bindings[id] = {
    kind: "widget", widget: "progress-steps", owner: "quote-area:progress",
    covers: [id], owns: ["sections.segments", "counter.hide_on", "counter.bar_hide_on", "sections.hide_on"], config: { field },
  };
}

flowScreen(look("Header"), "header");
flowScreen(look("Logo"), "logo");
flowScreen(look("Logo alignment"), "logo_align");
flowScreen(look("Counter number"), "counter_number");
flowScreen(look("Back button"), "back_button");
flowScreen(look("Background"), "background");
flowScreen(look('Keep on top while scrolling (this screen overrides the funnel’s "Stays on top")'), "keep_on_top");
flowScreen(flow("Back"), "back", flow("Chosen screen"));
flowScreen(flow("Name in reports"), "report_name");
flowScreen(flow("Address name"), "address");
flowScreen(flow("The quiz ends after this screen"), "quiz_end");
// Both panels edit the same flow.screens[].show_when, keyed by section public ID.
flowScreen(flow("Show this screen only when"), "show_when");
flowScreen(showWhen("Show this section when"), "show_when");
progressSteps(look("Count this screen in the progress (same as this screen being in a progress step)"), "in_steps");
progressSteps(look("Counter"), "counter_hidden");
progressSteps(look("Progress"), "progress_hidden");

export const spec: SpecFile = {
  lane: "2", entries, bindings, pending: [],
};

const revealChoices = CATALOGUE.find(entry => entry.id === "section-settings")!.controls.find(c => c.id === appear)!.options!;
const revealButtons = revealChoices.map(({ label }) =>
  `<button type="button" data-insp-option="${escapeHtml(label)}" aria-pressed="false">${escapeHtml(label)}</button>`).join("");
const roleOptions = FUNNEL_TOKEN_ROLES.map(role =>
  `<option value="${role}">${escapeHtml(FUNNEL_TOKEN_ROLE_LABELS[role])}</option>`).join("");
const mainRoles: Partial<Record<FunnelTokenRole, string>> = {
  brand_primary: "Brand", card_background: "Cards and pop-ups", text_primary: "Text",
};
function paletteTable(roles: readonly FunnelTokenRole[]) {
  const rows = roles.map(role => {
    const label = escapeHtml(mainRoles[role] ?? FUNNEL_TOKEN_ROLE_LABELS[role]);
    return `<tr><th scope="row">${label}</th><td><select class="form-select" aria-label="${label}" data-screen-role="${role}" data-insp-colour-pick>
      <option value="">Follows the theme</option>${roleOptions}</select></td></tr>`;
  });
  return '<table><thead><tr><th scope="col">Colour</th><th scope="col">Uses</th></tr></thead><tbody>' + rows.join("") + '</tbody></table>';
}
const paletteHtml = paletteTable(FUNNEL_TOKEN_ROLES.filter(role => mainRoles[role])) +
  '<details><summary>All 14 colours</summary>' + paletteTable(FUNNEL_TOKEN_ROLES.filter(role => !mainRoles[role])) + '</details>';

// Each reveal edit must produce a complete K7b-31 object. Palette edits own
// individual roles so a change to one role never rewrites a sibling.
export const sectionSettingsWidget: InspectorWidgetDef = {
  id: "section-settings", lane: "2", owns: [],
  source: { kind: "script", html: () => "", script: `
    var api = window.__LG_INSPECTOR__;
    function option(select, value, text) {
      var el = document.createElement('option');
      el.value = value;
      el.textContent = text;
      select.appendChild(el);
      return el;
    }
    function selectStored(select, value) {
      var prior = select.querySelector('[data-insp-custom-kept]');
      if (prior) select.removeChild(prior);
      if (!Array.prototype.some.call(select.querySelectorAll('option'), function (o) { return o.value === value; })) {
        var kept = option(select, value, 'Custom (kept)');
        kept.disabled = true;
        kept.setAttribute('data-insp-custom-kept', '');
      }
      select.value = value;
      select.screenOriginal = value;
    }
    function paintReveal(slot) {
      slot.buttons.forEach(function (button, i) {
        button.setAttribute('aria-pressed', String(slot.sequence === (i === 1)));
      });
      slot.kept.hidden = slot.sequence !== null;
      slot.gapField.hidden = slot.sequence !== true;
    }
    api.widget('section-settings', {
      mount: function (slot, ctx) {
        if (ctx.controlId === '${palette}') {
          slot.innerHTML = ${jsonForScriptTag(paletteHtml)};
          return;
        }
        slot.innerHTML = ${jsonForScriptTag('<div class="lg-insp-chips">' + revealButtons + '<button type="button" disabled data-insp-custom-kept aria-pressed="true" hidden>Custom (kept)</button></div>')};
        slot.buttons = Array.prototype.slice.call(slot.querySelectorAll('[data-insp-option]'));
        slot.kept = slot.querySelector('[data-insp-custom-kept]');
        slot.gapField = ctx.covered['${gap}'];
        slot.gap = slot.gapField.querySelector('select');
        for (var i = 1; i <= 50; i++) option(slot.gap, String(i / 10), (i / 10) + ' s');
        slot.buttons.forEach(function (button, i) {
          button.addEventListener('click', function () {
            slot.sequence = i === 1;
            paintReveal(slot);
            api.onInput(ctx.controlId);
          });
        });
      },
      populate: function (section, slot, ctx) {
        if (ctx.controlId === '${palette}') {
          each(slot, '[data-screen-role]', function (input) {
            var value = readPath(section, 'design_overrides.palette.' + input.getAttribute('data-screen-role'));
            selectStored(input, value == null ? '' : String(value));
          });
          return;
        }
        var saved = readPath(section, 'dyn.reveal');
        slot.sequence = saved === undefined ? false : saved && saved.reveal === 'one_by_one' ? true : null;
        selectStored(slot.gap, String(saved && saved.gap_s !== undefined ? saved.gap_s : 0.4));
        paintReveal(slot);
      },
      collect: function (section, slot, ctx) {
        if (ctx.controlId === '${palette}') {
          each(slot, '[data-screen-role]', function (input) {
            if (input.value === input.screenOriginal) return;
            writePath(section, 'design_overrides.palette.' + input.getAttribute('data-screen-role'), input.value || undefined);
          });
          return;
        }
        if (slot.sequence === null) return;
        if (!slot.sequence) { writePath(section, 'dyn.reveal', undefined); return; }
        var saved = readPath(section, 'dyn.reveal');
        if (!saved || saved.reveal !== 'one_by_one') writePath(section, 'dyn.reveal', { reveal: 'one_by_one' });
        if (slot.gap.value !== slot.gap.screenOriginal) writePath(section, 'dyn.reveal.gap_s', Number(slot.gap.value));
      }
    });` },
};

const studioPickers = {
  [section("Activity")]: "lg-section-activity",
  [section("Vertical")]: "lg-section-vertical",
  [colours("Answers per row on this section")]: "lg-section-columns-default",
  [colours("Gap between answers on this section")]: "lg-section-gap-default",
};

export const ONLY_WAY_ON = "This is the only Continue button. Add another Continue button or set the screen to move on automatically.";

export const screensEditorFieldsScript = `
  var screenPickers = ${jsonForScriptTag(studioPickers)};
  function prepareScreenField(id, field, record) {
    if (id === '${name}' || id === '${hidden}') field.querySelector('input').disabled = !record.type;
    if (id === '${hidden}') {
      var note = field.querySelector('[data-screen-hide-note]');
      if (note) note.hidden = true;
    }
    if (id === '${name}') field.querySelector('input').setAttribute('maxlength', '${OUTLINE_NAME_MAX_LENGTH}');
    var picker = screenPickers[id];
    if (!picker) return;
    var source = document.getElementById(picker);
    var input = field.querySelector('select');
    if (!source || !input) return;
    input.setAttribute('data-insp-fixed-options', '');
    function choices() {
      var current = input.value;
      var absent = data.bindings[id].absentOption;
      input.textContent = '';
      Array.prototype.forEach.call(source.querySelectorAll('option'), function (option) {
        var item = document.createElement('option');
        item.value = option.value || absent || '';
        item.textContent = !option.value && absent ? absent : option.textContent;
        input.appendChild(item);
      });
      if (current && !listedOption(input, current)) {
        var kept = document.createElement('option');
        kept.value = current;
        kept.textContent = 'Custom (kept)';
        kept.disabled = true;
        kept.setAttribute('data-insp-record-option', '');
        kept.setAttribute('data-insp-custom-kept', '');
        input.appendChild(kept);
      }
      input.value = current;
    }
    choices();
    // Studio loads activities and verticals asynchronously. Re-read the native
    // picker's choices when the operator returns to this field.
    if (!input.screenChoices) {
      input.screenChoices = true;
      input.addEventListener('focus', choices);
    }
  }
  // With this part hidden the visitor would have no way on. Asked by the outline's own row and by the part's Show when tab.
  function onlyWayOn(node) {
    var studio = window.__LG_INSPECTOR__.studio;
    var section = studio && studio.state && studio.state();
    var nodes = section && section.content && section.content.components;
    // A button that opens a link or a pop-up is not a second Continue.
    // l4/shared/types.ts:10–18 defines button_action.do; absent means Continue.
    function isContinue(part) {
      var action = part.props && part.props.dyn && part.props.dyn.button_action;
      return part.type === 'AutoAdvanceButton' || (part.type === 'ContinueButton' && (!action || action.do === 'continue'));
    }
    function hasVisible(list, omitTarget, matches) {
      return Array.isArray(list) && list.some(function (part) {
        if (!part || (omitTarget && (part === node || (node.question_id && node.question_id === part.question_id))) ||
          (part.props && part.props.dyn && part.props.dyn.hidden === true)) return false;
        return matches(part) || hasVisible(part.children, omitTarget, matches);
      });
    }
    if (!hasVisible([node], false, isContinue) || hasVisible(nodes, true, isContinue) ||
      (Array.isArray(nodes) && !hasVisible(nodes, false, isContinue))) return false;
    var sectionSession = sessions.section;
    var settings = sectionSession ? draftRecord(sectionSession) : section;
    var timing = settings && settings.continue_timing;
    // Match the visitor's sectionTiming precedence and finish events (l4/client/timing.ts:58,237).
    var gate = settings && settings.dyn && settings.dyn.continue_timing;
    if (gate && gate.mode === 'valid_answers' && !(timing && timing.mode === 'visual' && (timing.part || timing.until))) timing = gate;
    if (timing) {
      if (timing.mode === 'timer') return false;
      if (timing.mode === 'visual' && !timing.after && hasVisible(nodes, true, function (part) {
        return (part.type === 'Visual' || part.type === 'LoadingSteps') && (!timing.part || part.question_id === timing.part);
      })) return false;
      if (timing.mode === 'slides' && !timing.after && hasVisible(nodes, true, function (part) {
        var deck = part.props && part.props.dyn && part.props.dyn.show_as;
        return deck && deck.mode === 'slides' && !deck.scroll_s && part.children && part.children.length;
      })) return false;
    } else if (settings && settings.continue_mode === 'auto_advance' && typeof sectionAutoAdvanceEligibility === 'function') {
      var eligible = sectionAutoAdvanceEligibility();
      if (eligible.eligible && hasVisible(nodes, true, function (part) { return part.question_id === eligible.producers[0].question_id; })) return false;
    }
    return true;
  }
  function allowScreenHide(id, node) {
    if (id !== '${hidden}') return true;
    var field = fields[id], input = field.querySelector('input');
    if (!input.checked) return true;
    var note = field.querySelector('[data-screen-hide-note]');
    if (note) note.hidden = true;
    if (!onlyWayOn(node)) return true;
    input.checked = false;
    if (!note) {
      note = document.createElement('p');
      note.setAttribute('data-screen-hide-note', '');
      note.setAttribute('role', 'alert');
      field.appendChild(note);
    }
    note.textContent = '${ONLY_WAY_ON}';
    note.hidden = false;
    return false;
  }
  function displayScreenTiming(id, section) {
    var value = section.continue_timing;
    if (id !== '${whenToMove}' || !value) return section;
    if (value.mode === 'slides' && value.wait) {
      return Object.assign({}, section, { continue_timing: { mode: 'slides', after: 'unlock' } });
    }
    if (value.mode !== 'visual' || (!value.part && !value.until)) return section;
    // The Button panel owns part and until. The original L4 group reads just its mode and after.
    return Object.assign({}, section, { continue_timing: value.after === 'unlock' ?
      { mode: 'visual', after: 'unlock' } : { mode: 'visual' } });
  }
  function refreshHiddenPart(id, session) {
    if (id !== '${hidden}' || session !== primary || typeof selectedNode !== 'function' ||
        typeof findRef !== 'function' || typeof scheduleCanvasRender !== 'function') return;
    var node = selectedNode();
    if (!node || node !== session.owner.record) return;
    var path = data.bindings[id].path;
    if (readPath(node, path) === readPath(draftRecord(session), path)) return;
    var ref = findRef(node.question_id);
    if (!ref || ref.node !== node) return;
    // Commit through the same collection path as the Studio (ui-section-studio.ts:20776).
    // The normal canvas repaint now sees the edit, including a revert before Save.
    var result = collectRecord(node);
    ref.list[ref.index] = result.record;
    acceptCollected(result.record);
    scheduleCanvasRender();
  }
  function placeScreenTimingRows(id, field, section) {
    if (id !== '${whenToMove}') return;
    var slot = field.querySelector('[data-insp-widget-slot]');
    if (!slot || !slot.l4TimingInspector) return;
    if (!slot.screenTimingRows) {
      var timer = slot.querySelector('[data-l4-timer]'), visual = slot.querySelector('[data-l4-visual]');
      var duration = fields['${seconds}'], fill = fields['${fills}'], after = fields['${afterVisual}'];
      function useInput(row, input) {
        var old = row.querySelector('[data-insp-input]');
        input.setAttribute('aria-label', old.getAttribute('aria-label'));
        input.setAttribute('data-insp-input', '');
        var parent = old.parentNode;
        if (old.nextSibling) parent.insertBefore(input, old.nextSibling);
        else parent.appendChild(input);
        parent.removeChild(old);
      }
      useInput(duration, timer.querySelector('[data-l4="move-seconds"]'));
      useInput(fill, timer.querySelector('[data-l4="move-fill"]'));
      duration.appendChild(timer.querySelector('#l4-move-seconds-error'));
      var radios = visual.querySelectorAll('[data-l4="visual-after"]');
      var buttons = after.querySelectorAll('[data-insp-option]');
      var kept = document.createElement('button');
      kept.type = 'button';
      kept.disabled = true;
      kept.textContent = 'Custom (kept)';
      kept.setAttribute('data-insp-custom-kept', '');
      slot.appendChild(kept);
      Array.prototype.forEach.call(buttons, function (button, i) {
        button.addEventListener('click', function () {
          Array.prototype.forEach.call(radios, function (radio, j) { radio.checked = i === j; });
        });
      });
      // The native group's cached controls and guarded collector still own the values.
      timer.parentNode.removeChild(timer);
      visual.parentNode.removeChild(visual);
      slot.screenTimingRows = function () {
        var selected = Array.prototype.find.call(slot.querySelectorAll('[data-l4="move-on"]'), function (r) { return r.checked; });
        var mode = selected && selected.value;
        kept.hidden = !!selected;
        duration.hidden = fill.hidden = mode !== 'timer';
        after.hidden = mode !== 'visual';
        Array.prototype.forEach.call(buttons, function (button, i) { button.setAttribute('aria-pressed', String(radios[i].checked)); });
      };
      slot.addEventListener('change', slot.screenTimingRows);
    }
    // The legacy group presents On tap or After the last answer for an unknown
    // stored timing. Keep that data until the operator chooses a replacement.
    if (section.continue_timing) Array.prototype.forEach.call(slot.querySelectorAll('[data-l4="move-on"]'), function (radio) {
      if (radio.value === 'tap' || radio.value === 'last_answer') radio.checked = false;
    });
    slot.screenTimingRows();
  }
  function collectScreenTiming(slot, section, collect) {
    var before = section.continue_timing;
    var selected = Array.prototype.find.call(slot.querySelectorAll('[data-l4="move-on"]'), function (r) { return r.checked; });
    if (selected && selected.value === 'last_answer' && typeof sectionAutoAdvanceEligibility === 'function') {
      section.continue_mode = sectionAutoAdvanceEligibility().eligible ? 'auto_advance' : 'button';
    } else if (selected && selected.value !== 'last_answer' && section.continue_mode === 'auto_advance') {
      section.continue_mode = 'button';
    }
    collect();
    if (selected && selected.value === 'tap') delete section.continue_timing;
    var next = section.continue_timing;
    // A refused "After the last answer" keeps a stored gate; without a mode of its own no option is picked, as when it opens.
    if (selected && selected.value === 'last_answer' && next) Array.prototype.forEach.call(slot.querySelectorAll('[data-l4="move-on"]'), function (radio) {
      if (radio.value === 'tap') radio.checked = false;
    });
    if (before && next && before.mode === next.mode) {
      if (next.mode === 'visual') {
        if (before.part !== undefined) next.part = before.part;
        if (before.until !== undefined) next.until = before.until;
      }
      if (next.mode === 'slides' && next.after === 'unlock' && before.wait !== undefined) next.wait = before.wait;
      if (next.mode === 'timer' && before.fill === undefined && next.fill === true) delete next.fill;
    }
    if (slot.screenTimingRows) slot.screenTimingRows();
  }`;

export const screenControlIds = { name, whenToMove };

export const outlineSettingsScript = `
    var inspectorName = document.querySelector('[data-insp-control="${pageName}"] input');
    var partNameInput = document.querySelector('[data-insp-control="${name}"] input');
    if (partNameInput && studio.draftSection) partNameInput.addEventListener('input', function () {
      Promise.resolve().then(function () {
        refreshParts(Object.assign({}, studio.state(), { content: studio.draftSection().content }));
      });
    });
    root.querySelector('[data-outline-settings]').addEventListener('click', function () {
      if (inspector.openView) inspector.openView('fn-outline', studio.selected() || {}, { owner: 'part' });
    });`;

export function studioInspectorEntries(): string[] {
  return CATALOGUE.filter(entry => entry.kind === "part" || entry.id === "section-settings" || entry.id === "fn-outline")
    .map(entry => entry.id);
}
