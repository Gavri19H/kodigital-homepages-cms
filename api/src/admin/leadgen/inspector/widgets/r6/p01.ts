import { embedFn } from "../../../embed-fn";
import { pictureJob, recipeFields, recipePaths } from "../../../../../public/leadgen/dynamic/r6-p01/recipe";
import { MEDIA_SIZE_PX, TILE_SIZE_PX } from "../../../../../public/leadgen/dynamic/l2/shared/media-markup";
import { CHOICE_UNITS_KEY, L2_CHOICE_TYPES } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import { UNIT_CHOSEN_PREFIX } from "../../../../../public/leadgen/dynamic/l2/shared/units-math";
import { groups as unitsGroups } from "../../../dynamic/l2/units";
import { registerInspectorWidget } from "../../adapter";
import { CATALOGUE } from "../../catalogue.generated";
import type { CatalogueControl } from "../../types";
import { CHOICE_UNIT_BLOCKS, CHOICE_UNIT_OPTIONS, CHOICE_UNITS_PATH, IDS, PICTURE_LOOK_NEW_PART, PICTURE_LOOK_VALUES } from "./p01-ids";
// FULL-INT3: the constants live in the side-effect-free ids module (engine.ts reads PICTURE_LOOK_NEW_PART without
// registering these widgets out of the widget index order).
export { PICTURE_LOOK_NEW_PART };
import { startUnitEs5, takeLookMarkEs5, unitLabelsEs5 } from "./units-es5";

// P01 answer looks: the catalogue's own picture options for the four look pickers this widget draws.
// C-12: On phones is the catalogue's chips row (not the older drop-down), on both entries.
const PICS_CONTROLS = ["part-choice/style/look", "part-picture-answers/style/look",
  "part-choice/style/picked-answer-looks", "part-picture-answers/style/picked-answer-looks",
  "part-choice/style/on-phones", "part-picture-answers/style/on-phones", "part-choice/content/answer-type", "part-car/style/look"];
function findControl(controls: readonly CatalogueControl[], id: string): CatalogueControl | undefined {
  for (const control of controls) {
    if (control.id === id) return control;
    const inner = control.items && findControl(control.items, id);
    if (inner) return inner;
  }
}
function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
// The same drawing render.ts gives a bound pics control (catalogue artwork only; labels are escaped).
function picsMarkup(id: string): string {
  const control = CATALOGUE.map(entry => findControl(entry.controls, id)).find(Boolean);
  if (!control?.options?.length) throw new Error(`P01: catalogue control ${id} has no options`);
  const buttons = control.options.map(option => {
    let art = "";
    if (option.m) {
      art = option.m.split(/\s+/).filter(name => /^m-[a-z0-9]+$/.test(name)).map(name => {
        const inside = /^m-(row|col|g2|g3|g4|radio|dots|steps|num|seg)$/.test(name)
          ? "<span></span>".repeat(name === "m-g2" || name === "m-g4" ? 4 : 3) : name === "m-bl" ? "link" : "";
        return `<span class="m ${name}">${inside}</span>`;
      }).join("");
    } else if (option.html) art = option.html;
    const text = escapeText(option.label);
    const drawing = control.t === "pics" ? `<span data-insp-drawing aria-hidden="true">${art}</span>` : "";
    return `<button type="button" data-insp-option="${text}" aria-label="${text}" aria-pressed="false">${drawing}${text}</button>`;
  }).join("");
  return `<div class="studio-segmented lg-insp-${control.t}" role="group" aria-label="${escapeText(control.label)}">${buttons}</div>`;
}
const PICS: Record<string, string> = Object.fromEntries(PICS_CONTROLS.map(id => [id, picsMarkup(id)]));
// Choice Look: the Studio's swap rule changes the part type (setCardStyle) and props.dyn.choice_look.look;
// Tall cards is plain Buttons plus props.dyn.answer_style.look (KR6-P01-06).
const CHOICE_LOOKS: Record<string, { type: string; look?: string; tall?: true }> = {
  Buttons: { type: "ButtonAnswerGroup" },
  "List with circles": { type: "ButtonAnswerGroup", look: "list_circles" },
  "Tall cards": { type: "ButtonAnswerGroup", tall: true },
  "Icon cards": { type: "IconCardAnswerGrid" },
  "Picture on the right": { type: "ButtonAnswerGroup", look: "picture_right" },
  Pills: { type: "ButtonAnswerGroup", look: "pills" },
};
// C1 (S0-0067): the Car look names what draws the question: its own kind, or the circle list on answer cards.
const CAR_LOOKS: Record<string, string> = { "Logo tiles": "logo_tiles", Buttons: "buttons", Dropdown: "dropdown", "List with circles": "list_circles" };
const CAR_LOOK_NOTES = { model: "The model is always chosen from a list.", year: "Logos are for the make only." };
const PICKED_VALUES: Record<string, string> = { Filled: "wash", Outline: "outline", "Tick mark": "mark", "Funnel default": "" };
const PHONE_COLS: Record<string, number> = { "1 per row": 1, "2 per row": 2 };

const looks = String.raw`
  var LOOK_PICS = ${JSON.stringify(PICS)};
  var CHOICE_LOOKS = ${JSON.stringify(CHOICE_LOOKS)};
  var CAR_LOOKS = ${JSON.stringify(CAR_LOOKS)};
  var CAR_LOOK_NOTES = ${JSON.stringify(CAR_LOOK_NOTES)};
  var PICTURE_LOOKS = ${JSON.stringify(PICTURE_LOOK_VALUES)};
  var PICKED_LOOKS = ${JSON.stringify(PICKED_VALUES)};
  var PHONE_COLS = ${JSON.stringify(PHONE_COLS)};
  var LOOK_USES = ['choice-look', 'choice-type', 'picture-look', 'picked-look', 'phone-cols', 'car-look'];
  function dynGroup(record, key) {
    var dyn = record && record.props && record.props.dyn;
    return dyn && dyn[key] && typeof dyn[key] === 'object' ? dyn[key] : {};
  }
  function dropEmpty(record, key) {
    var dyn = record.props && record.props.dyn;
    if (!dyn || !dyn[key] || Object.keys(dyn[key]).length) return;
    delete dyn[key];
    if (!Object.keys(dyn).length) delete record.props.dyn;
  }
  function setGroup(record, key, field, value) {
    if (value === undefined) {
      var group = record.props && record.props.dyn && record.props.dyn[key];
      if (!group || !Object.prototype.hasOwnProperty.call(group, field)) return;
      delete group[field];
      dropEmpty(record, key);
      return;
    }
    var props = record.props || (record.props = {});
    var dyn = props.dyn || (props.dyn = {});
    (dyn[key] || (dyn[key] = {}))[field] = value;
  }
  function choiceLookOf(record) {
    if (dynGroup(record, 'answer_style').look === 'tall_cards') return 'Tall cards';
    var look = dynGroup(record, 'choice_look').look;
    return Object.keys(CHOICE_LOOKS).find(function (name) {
      var item = CHOICE_LOOKS[name];
      return !item.tall && item.look === look && (look !== undefined || item.type === record.type);
    });
  }
  // What the page draws now. An old stored Logo tiles, Buttons or Dropdown never changed the drawing, so the kind answers.
  function carLookOf(record) {
    var asks = record.props && record.props.vehicle_asks;
    if (asks === 'model' || record.type === 'DropdownQuestion' || record.type === 'SearchableDropdownQuestion') return 'Dropdown';
    if (dynGroup(record, 'choice_look').car_look === 'list_circles') return 'List with circles';
    return record.type === 'ButtonAnswerGroup' || asks === 'year' ? 'Buttons' : 'Logo tiles';
  }
  function pictureLookOf(record) {
    var look = dynGroup(record, 'answer_style').look || dynGroup(record, 'choice_look').look;
    return Object.keys(PICTURE_LOOKS).find(function (name) { return PICTURE_LOOKS[name] === look; });
  }
  function phoneColsOf(record) {
    var cols = dynGroup(record, 'choice_look').phone_cols;
    return Object.keys(PHONE_COLS).find(function (name) { return PHONE_COLS[name] === cols; }) || 'Same as above';
  }
  function pickedLookOf(record) {
    if (dynGroup(record, 'answer_style').picked === 'outline') return 'Outline';
    var marker = record.props && record.props.selected_marker;
    return Object.keys(PICKED_LOOKS).find(function (name) { return PICKED_LOOKS[name] === (marker || ''); });
  }
  // Type changes and K5a-13 looks go through the Studio's own swap rule (undo step, reselect). Tall cards rides
  // on the node before the swap so the reselected panel already shows it.
  // CRB-006: a look keeps the part's type; only Buttons and Icon cards name one. typeOnly (Content's Answer type): the
  // part type changes and the look stays. Every look is valid on both types.
  function swapChoiceLook(slot, ctx, name, typeOnly) {
    var node = api.studio && api.studio.selected && api.studio.selected();
    var target = CHOICE_LOOKS[name];
    if (!node || !target || (node.type !== 'ButtonAnswerGroup' && node.type !== 'IconCardAnswerGrid')) return;
    var current = choiceLookOf(node);
    if (current === name) return;
    var look = dynGroup(node, 'choice_look').look;
    var type = target.tall || target.look ? node.type : target.type;
    // Tall cards on or off, and nothing else: no swap.
    if (node.type === type && look === undefined && !target.look) {
      slot.lookPick = target.tall ? 'tall_cards' : 'none';
      press(slot.buttons, name);
      api.onInput(ctx.controlId);
      return;
    }
    // Buttons can only opt in to subtitles and cards can only opt out. On a
    // type change the old explicit value is the destination's implicit one.
    var oldGroup = node.type === 'ButtonAnswerGroup' ? 'choice_look' : 'answer_style';
    var oldSubtitles = dynGroup(node, oldGroup).subtitles;
    if (node.type !== type) setGroup(node, oldGroup, 'subtitles', undefined);
    var hadTall = dynGroup(node, 'answer_style').look === 'tall_cards';
    if (target.tall) setGroup(node, 'answer_style', 'look', 'tall_cards');
    else if (hadTall && !typeOnly) setGroup(node, 'answer_style', 'look', undefined);
    var swapTo = { option: name, type: type, look: typeOnly ? look : target.look };
    var swapped = typeof api.studio.swapType === 'function' && api.studio.swapType(node, swapTo) !== false;
    if (!swapped) {
      setGroup(node, oldGroup, 'subtitles', oldSubtitles);
      setGroup(node, 'answer_style', 'look', hadTall ? 'tall_cards' : undefined);
      press(slot.buttons, slot.shown);
    }
  }
  function mountLook(slot, ctx, use) {
    slot.innerHTML = LOOK_PICS[ctx.controlId] || '';
    slot.buttons = Array.from(slot.querySelectorAll('button'));
    slot.buttons.forEach(function (button) {
      button.value = button.getAttribute('data-insp-option');
      button.addEventListener('click', function (event) {
        event.stopPropagation();
        var name = button.value;
        if (use === 'car-look') {
          var car = api.studio && api.studio.selected && api.studio.selected();
          if (car && name !== slot.shown && typeof api.studio.swapType === 'function') api.studio.swapType(car, { car: CAR_LOOKS[name] });
          return;
        }
        if (use === 'choice-look' || (use === 'choice-type' && name !== slot.shown)) { swapChoiceLook(slot, ctx, name, use === 'choice-type'); return; }
        // X9 (C-33): the picture Look is a toggle. The pressed look clicked again is cleared: a look picked here goes
        // back to what is stored (original bytes); the stored look itself is removed ('' = no look, the plain tile).
        if (use === 'picture-look') {
          if (name === slot.pick || (name === slot.shown && slot.pick !== undefined)) {
            slot.pick = undefined;
            press(slot.buttons, slot.shown);
          } else if (name === slot.shown) {
            slot.pick = '';
            press(slot.buttons, undefined);
          } else {
            slot.pick = name;
            press(slot.buttons, name);
          }
          api.onInput(ctx.controlId);
          return;
        }
        if (slot.shown === name) return;
        slot.pick = name;
        press(slot.buttons, name);
        api.onInput(ctx.controlId);
      });
    });
  }
  function populateLook(record, slot, use) {
    slot.pick = undefined;
    slot.lookPick = undefined;
    slot.shown = use === 'car-look' ? carLookOf(record) : use === 'choice-look' ? choiceLookOf(record) :
      use === 'choice-type' ? (record.type === 'IconCardAnswerGrid' ? 'Icon cards' : 'Buttons') : use === 'picture-look' ? pictureLookOf(record) :
      use === 'phone-cols' ? phoneColsOf(record) : pickedLookOf(record);
    press(slot.buttons, slot.shown);
    if (use === 'car-look') {
      var asks = record.props && record.props.vehicle_asks;
      slot.buttons.forEach(function (button) {
        button.disabled = asks === 'model' ? button.value !== 'Dropdown' : asks === 'year' && button.value === 'Logo tiles';
        if (button.disabled) button.setAttribute('title', CAR_LOOK_NOTES[asks]); else button.removeAttribute('title');
      });
    }
  }
  function collectLook(scratch, slot, use) {
    if (use === 'choice-look') {
      if (slot.lookPick) setGroup(scratch, 'answer_style', 'look', slot.lookPick === 'tall_cards' ? 'tall_cards' : undefined);
      return;
    }
    if (slot.pick === undefined || slot.pick === slot.shown) return;
    if (use === 'phone-cols') {
      setGroup(scratch, 'choice_look', 'phone_cols', PHONE_COLS[slot.pick]);
      return;
    }
    if (use === 'picture-look' && slot.pick === '') {
      setGroup(scratch, 'answer_style', 'look', undefined);
      setGroup(scratch, 'choice_look', 'look', undefined);
      return;
    }
    if (use === 'picture-look') {
      var value = PICTURE_LOOKS[slot.pick];
      if (value === 'picture_right') {
        setGroup(scratch, 'answer_style', 'look', undefined);
        setGroup(scratch, 'choice_look', 'circle_side', undefined);
        setGroup(scratch, 'choice_look', 'look', value);
      } else {
        setGroup(scratch, 'choice_look', 'circle_side', undefined);
        setGroup(scratch, 'choice_look', 'look', undefined);
        setGroup(scratch, 'answer_style', 'look', value);
      }
      return;
    }
    var marker = PICKED_LOOKS[slot.pick];
    var props = scratch.props || (scratch.props = {});
    setGroup(scratch, 'answer_style', 'picked', marker === 'outline' ? 'outline' : undefined);
    if (marker && marker !== 'outline') props.selected_marker = marker;
    else delete props.selected_marker;
    if (!Object.keys(props).length) delete scratch.props;
  }
  // Show each answer's small line: Buttons turn it on (K5a-13 choice_look.subtitles); cards turn it off (KR6-P01-09).
  function subtitlesOn(record) {
    if (record.type === 'ButtonAnswerGroup') return dynGroup(record, 'choice_look').subtitles === true;
    return dynGroup(record, 'answer_style').subtitles !== false;
  }
  function collectSubtitles(scratch, slot) {
    if (slot.input.checked === slot.shownOn) return;
    if (scratch.type === 'ButtonAnswerGroup') setGroup(scratch, 'choice_look', 'subtitles', slot.input.checked ? true : undefined);
    else setGroup(scratch, 'answer_style', 'subtitles', slot.input.checked ? undefined : false);
  }
`;

// Picture row positions are local to the editor. Single-select defaults retain the
// stored primitive, including 0 and false, and the section validator checks membership.
const shared = String.raw`
  var api = window.__LG_INSPECTOR__;
  function option(select, value, label) {
    var el = document.createElement('option');
    el.value = String(value);
    el.textContent = label;
    select.appendChild(el);
  }
  function answerLabel(choice) { return String(choice.label || choice.value); }
  function sameAnswer(a, b) {
    return b && a.value === b.value && a.analytics_id === b.analytics_id;
  }
  function targetAnswer(list, original, index) {
    if (!Array.isArray(list)) return;
    var identity = list.indexOf(original);
    if (identity >= 0) return list[identity];
    if (sameAnswer(original, list[index])) return list[index];
    var matches = list.filter(function (choice) { return sameAnswer(original, choice); });
    return matches.length === 1 ? matches[0] : undefined;
  }
  function press(buttons, value) {
    buttons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.value === value));
    });
  }
  function stop(event) { event.stopPropagation(); }
`;

const fieldsScript = String.raw`
  function storeGroupSetting(scratch, key, field, value) {
    var dyn = scratch.props && scratch.props.dyn;
    var group = dyn && dyn[key];
    if (value === undefined) {
      if (!group) return;
      delete group[field];
      if (!Object.keys(group).length) delete dyn[key];
      // W3: a dyn object this left empty goes too (the part had no other dynamic setting); never saved as {}.
      if (!Object.keys(dyn).length) delete scratch.props.dyn;
      return;
    }
    var props = scratch.props || (scratch.props = {});
    dyn = props.dyn || (props.dyn = {});
    (dyn[key] || (dyn[key] = {}))[field] = value;
  }
  function showAlt(slot) {
    var row = Number(slot.picker.value), answer = slot.answers[row];
    slot.input.disabled = !answer;
    slot.input.value = answer && answer.image_alt || '';
  }
  function bindAltRow(slot, index) {
    if (slot.boundRow === index) return true;
    var node = api.studio.selected();
    if (!node || node.question_id !== slot.question || !node.choices || !node.choices[index]) return false;
    // The inspector flushes the previous answer and binds $row to the new
    // answer's identity, including when the canvas later reorders the cards.
    api.populate('part-picture-answers', node, { row: index });
    return slot.boundRow === index;
  }
  function updateOther(scratch, enabled) {
    var other = scratch.props && scratch.props.other;
    if (!other && !enabled) return;
    if (!other) {
      var props = scratch.props || (scratch.props = {});
      other = props.other = {};
    }
    other.enabled = enabled;
    if (enabled && !(other.choices && other.choices.length)) {
      var base = 'other_option', value = base, n = 2;
      var used = new Set((scratch.choices || []).map(function (answer) { return String(answer.value); }));
      while (used.has(value)) value = base + '_' + n++;
      other.choices = [{ label: 'Other option', value: value, analytics_id: value }];
    }
  }
  api.widget('r6-p01', {
    mount: function (slot, ctx) {
      var use = ctx.config.use;
      if (LOOK_USES.indexOf(use) !== -1) { mountLook(slot, ctx, use); return; }
      if (use === 'alt' || use === 'default') {
        var alt = use === 'alt';
        slot.innerHTML = '<select class="form-select" ' + (alt ? 'aria-label="Answer"' : 'data-insp-input aria-label="Pre-picked answer"') +
          '></select>' + (alt ? '<input class="form-input" type="text" data-insp-input aria-label="Picture description for screen readers">' : '');
        slot.picker = slot.querySelector('select');
        if (!alt) return;
        slot.input = slot.querySelector('input');
        slot.picker.addEventListener('input', stop);
        slot.picker.addEventListener('change', function (event) {
          event.stopPropagation();
          bindAltRow(slot, Number(slot.picker.value));
        });
        function rememberAlt() {
          var alt = slot.input.value, index = Number(slot.picker.value);
          if (!bindAltRow(slot, index)) return;
          slot.input.value = alt;
          slot.altEdited = true;
        }
        slot.input.addEventListener('input', rememberAlt);
        slot.input.addEventListener('change', rememberAlt);
      } else if (use === 'question-label') {
        slot.innerHTML = '<div class="studio-segmented lg-insp-chips" role="group" aria-label="Question label on the page">' +
          '<button type="button" value="show" data-insp-option="Show above the answers">Show above the answers</button><button type="button" value="hidden" data-insp-option="Hide">Hide</button></div>';
        slot.buttons = Array.from(slot.querySelectorAll('button'));
        slot.buttons.forEach(function (button) { button.addEventListener('click', function () {
          slot.label = button.value;
          press(slot.buttons, slot.label);
          api.onInput(ctx.controlId);
        }); });
      } else {
        slot.innerHTML = '<label class="lg-insp-toggle"><input type="checkbox" role="switch" data-insp-input></label>';
        slot.input = slot.querySelector('input');
        var label = slot.closest('[data-insp-control]').querySelector('.form-label');
        slot.input.setAttribute('aria-label', label ? label.textContent : use === 'subtitles' ? 'Show each answer’s small line under its label' : (use === 'other' ? 'Add an "Other" answer that opens a longer list' :
          'Keep "Only this answer" answers and "Other" last when shuffled'));
        if (use === 'other') slot.input.addEventListener('change', function () {
          // Repaint the Studio island on the new draft. Do not dispatch its native
          // checkbox handler: collectOther deletes dormant answers when switched off.
          var entry = slot.closest('[data-insp-entry]');
          var list = entry && entry.querySelector('[data-insp-covers="part-choice/content/other-list-1-50-answers"]');
          if (!list || typeof populateOtherEditor !== 'function') return;
          var draft = api.collect(api.studio.selected()).record;
          updateOther(draft, slot.input.checked);
          populateOtherEditor(draft);
          if (list.inspectorSyncLegacyRows) list.inspectorSyncLegacyRows();
        });
      }
    },
    populate: function (record, slot, ctx) {
      var use = ctx.config.use, props = record.props || {}, dyn = props.dyn || {};
      if (LOOK_USES.indexOf(use) !== -1) { populateLook(record, slot, use); return; }
      if (use === 'subtitles') { slot.shownOn = subtitlesOn(record); slot.input.checked = slot.shownOn; return; }
      if (use === 'keep-special') { slot.input.checked = !dyn.answer_order || dyn.answer_order.keep_special_last !== false; return; }
      if (use === 'other') { slot.input.checked = !!(props.other && props.other.enabled); return; }
      if (use === 'question-label') {
        slot.label = dyn.choice_look && dyn.choice_look.label === 'hidden' ? 'hidden' : 'show';
        press(slot.buttons, slot.label);
        return;
      }
      var choices = record.choices || [];
      var index = slot.picker.value;
      slot.picker.textContent = '';
      slot.answers = choices;
      if (use === 'default') {
        option(slot.picker, '', 'None');
        choices.forEach(function (answer) { option(slot.picker, answer.value, answerLabel(answer)); });
        var saved = props.defaultValue == null ? props.default : props.defaultValue;
        if (saved != null && !choices.some(function (answer) { return String(answer.value) === String(saved); })) {
          option(slot.picker, saved, String(saved) + ' (kept)');
        }
        slot.defaultShown = saved == null ? '' : String(saved);
        slot.picker.value = slot.defaultShown;
        return;
      }
      choices.forEach(function (answer, i) { option(slot.picker, i, answerLabel(answer)); });
      slot.boundRow = ctx.row;
      slot.altEdited = false;
      var selected = ctx.row === undefined ? (record.question_id === slot.question && choices[Number(index)] ? Number(index) : 0) : ctx.row;
      slot.question = record.question_id;
      slot.picker.value = String(selected);
      showAlt(slot);
    },
    collect: function (scratch, slot, ctx) {
      var use = ctx.config.use;
      if (LOOK_USES.indexOf(use) !== -1) { collectLook(scratch, slot, use); return; }
      if (use === 'subtitles') { collectSubtitles(scratch, slot); return; }
      if (use === 'keep-special') {
        var before = scratch.props && scratch.props.dyn && scratch.props.dyn.answer_order;
        var value = slot.input.checked ? (before && typeof before.keep_special_last === 'boolean' ? true : undefined) : false;
        storeGroupSetting(scratch, 'answer_order', 'keep_special_last', value);
      } else if (use === 'other') {
        updateOther(scratch, slot.input.checked);
      } else if (use === 'question-label') {
        storeGroupSetting(scratch, 'choice_look', 'label', slot.label === 'hidden' ? 'hidden' : undefined);
      } else if (use === 'default') {
        var selected = slot.picker.value;
        if (selected === slot.defaultShown) return;
        var props = scratch.props || (scratch.props = {});
        var answer = (scratch.choices || []).find(function (choice) { return String(choice.value) === selected; });
        if (selected && !answer) return;
        delete props.default;
        if (answer) props.defaultValue = answer.value;
        else delete props.defaultValue;
      } else if (slot.altEdited && Number.isInteger(ctx.row) && ctx.row === slot.boundRow) {
        var answer = scratch.choices && scratch.choices[ctx.row];
        if (!answer) return;
        if (slot.input.value) answer.image_alt = slot.input.value;
        else delete answer.image_alt;
      }
    }
  });
`;

registerInspectorWidget({
  id: IDS[0]!, lane: "3", owns: ["props.defaultValue", "props.default", "props.dyn.answer_order.keep_special_last", "props.dyn.choice_look", "props.other", "choices.$row.image_alt",
    "props.dyn.answer_style", "props.selected_marker"],
  source: { kind: "script", html: () => "", script: shared + looks + fieldsScript },
});

const shapes = { Square: "square", "4 : 3": "4_3", "3 : 4": "tall_3_4", "Wide 16 : 9": "16_9" };
const backgrounds = { Keep: "keep", "Remove (cut-out)": "remove" };

function chips(label: string, values: Record<string, string>, attribute: string): string {
  return `<fieldset><legend>${label}</legend><div class="studio-segmented lg-insp-chips">${Object.entries(values).map(([text, value]) =>
    `<button type="button" data-set-${attribute} value="${value}" aria-pressed="false">${text}</button>`).join("")}</div></fieldset>`;
}

// Set parameters belong to an image-generation receipt. Only reviewed, explicitly
// accepted media keys (and a missing accessible description) belong to answer rows.
const recipeMarkup = `<label class="form-label">Describe the set<textarea class="form-input" data-set-description maxlength="1000" rows="3"></textarea></label>
  <label class="form-label">One picture per answer, changing only<input class="form-input" type="text" data-set-variation maxlength="80"></label>
  ${chips("Picture shape", shapes, "shape")}
  <label class="form-label">AI style<select class="form-select" data-set-style></select></label>
  ${chips("Background", backgrounds, "background")}
  <label class="form-label" data-set-site-field hidden>Site for the monthly AI quota<select class="form-select" data-set-site></select></label>
  <div class="studio-toolbar"><button type="button" class="btn btn-primary" data-set-make>Make the set</button>
  <button type="button" class="btn btn-secondary" data-set-redo disabled>Redo one</button></div>
  <div data-set-review hidden>
    <label class="form-label">Picture to review<select class="form-select" data-set-member></select></label>
    <img data-set-example alt="" hidden style="display:block;max-width:100%;max-height:12rem;object-fit:contain">
    <p class="form-help" data-set-size></p>
    <button type="button" class="btn btn-secondary" data-set-use disabled>Use this one</button>
    <button type="button" class="btn btn-secondary" data-set-use-all disabled>Use all</button>
  </div>
  <p class="form-help" role="status" aria-live="polite" data-set-status></p>`;

const matchingSet = String.raw`
  function request(url, body) {
    var init = { credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body) Object.assign(init, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    // A missing or throwing fetch is a failed request (the row's own message), never a broken panel.
    return new Promise(function (resolve) { resolve(fetch(url, init)); }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok) throw new Error(data.error || 'The picture request failed.');
        return data;
      });
    });
  }
  function notify(view, text) {
    if (view.slot.setView === view) view.slot.querySelector('[data-set-status]').textContent = text;
  }
  function setField(slot, key) {
    return slot.recipeInputs && slot.recipeInputs[key] || slot.querySelector('[data-set-' + key + ']');
  }
  function value(slot, key) { return setField(slot, key).value; }
  function rememberRecipe(view, key, value) {
    // Returning to a drawn default or a previous receipt preserves its original absence.
    if (view.initial[key] === value) view.changes.delete(key);
    else view.changes.set(key, value);
  }
  function snapshotInputValues(view) {
    var slot = view.slot;
    view.initial = { description: value(slot, 'description') || undefined, variation: value(slot, 'variation') || undefined,
      shape: view.shape, background: view.background, preset_id: Number(value(slot, 'style')) || undefined };
  }
  function attachRecipeRows(slot, ctx) {
    var prefix = ctx.controlId.slice(0, -'btns-8'.length);
    var names = ${JSON.stringify(recipeFields)};
    var layouts = { shape: ${JSON.stringify(shapes)}, background: ${JSON.stringify(backgrounds)} };
    slot.recipeInputs = {};
    var registered = false;
    Object.keys(names).forEach(function (suffix) {
      var field = ctx.covered && ctx.covered[prefix + suffix];
      if (!field) return;
      registered = true;
      var key = names[suffix], source = key === 'preset_id' ? 'style' : key;
      var initial = slot.querySelector('[data-set-' + source + ']');
      if (layouts[key]) {
        var wrapper = initial.closest('fieldset');
        wrapper.parentNode.removeChild(wrapper);
        var buttons = Array.from(field.querySelectorAll('[data-insp-option]'));
        buttons.forEach(function (button) {
          button.value = layouts[key][button.getAttribute('data-insp-option')];
          button.setAttribute('data-set-' + source, '');
        });
        slot[key === 'shape' ? 'shapes' : 'backgrounds'] = buttons;
        return;
      }
      var wrapper = initial.parentNode;
      var input = field.querySelector('[data-insp-input]');
      input.setAttribute('data-set-' + source, '');
      if (initial.hasAttribute('maxlength')) input.setAttribute('maxlength', initial.getAttribute('maxlength'));
      if (initial.hasAttribute('rows')) input.setAttribute('rows', initial.getAttribute('rows'));
      slot.recipeInputs[source] = input;
      wrapper.parentNode.removeChild(wrapper);
      input.addEventListener('focus', function () { if (slot.setView) loadOptions(slot.setView); });
      var event = source === 'style' ? 'change' : 'input';
      input.addEventListener(event, function (e) {
        e.stopPropagation();
        var view = slot.setView;
        if (!view) return;
        var picked = source === 'style' ? Number(input.value) || undefined : input.value || undefined;
        view.edited = true;
        rememberRecipe(view, key, picked);
        api.onInput(ctx.controlId);
      });
    });
    slot.catalogueRecipe = registered;
  }
  function authoredRecipe(record) {
    return record.props && record.props.dyn && record.props.dyn.picture_set || {};
  }
  function collectRecipe(scratch, changes) {
    if (!changes.size) return;
    var recipe = Object.assign({}, authoredRecipe(scratch));
    changes.forEach(function (value, key) {
      if (value === undefined) delete recipe[key];
      else recipe[key] = value;
    });
    if (Object.keys(recipe).length) {
      var props = scratch.props || (scratch.props = {});
      var dyn = props.dyn || (props.dyn = {});
      dyn.picture_set = recipe;
    } else if (scratch.props && scratch.props.dyn) {
      delete scratch.props.dyn.picture_set;
      if (!Object.keys(scratch.props.dyn).length) delete scratch.props.dyn;
    }
  }
  function showReview(view) {
    if (view.slot.setView !== view) return;
    var slot = view.slot, group = view.review;
    slot.querySelector('[data-set-make]').disabled = !view.available || view.busy || !view.choices.length;
    slot.querySelector('[data-set-redo]').disabled = !view.available || view.busy || !group;
    slot.querySelector('[data-set-review]').hidden = !group;
    if (!group) {
      slot.querySelector('[data-set-use]').disabled = slot.querySelector('[data-set-use-all]').disabled = true;
      return;
    }
    var member = group.members[Number(value(slot, 'member'))], image = slot.querySelector('[data-set-example]');
    image.hidden = !member || !member.key;
    if (member && member.key) {
      image.src = '/media/' + member.key;
      image.alt = answerLabel(member.answer);
    } else image.removeAttribute('src');
    slot.querySelector('[data-set-size]').textContent = member && (member.error || member.size) || '';
    slot.querySelector('[data-set-use]').disabled = view.busy || !member || !member.ready;
    slot.querySelector('[data-set-use-all]').disabled = view.busy || !group.members.every(function (member) { return member.ready; });
  }
  // ES5 tokens throughout (the inspector's inline script gate): promise chains only.
  function loadStyles(styles, page) {
    return request('/api/admin/ai/presets?category=image&active_only=true&per_page=200&page=' + page).then(function (data) {
      styles.push.apply(styles, data.items);
      return page + 1 <= data.pagination.total_pages ? loadStyles(styles, page + 1) : styles;
    });
  }
  function loadOptions(view) {
    if (view.options) return view.options;
    var slot = view.slot;
    view.options = Promise.all([request('/api/admin/sites'), loadStyles([], 1)]).then(function (result) {
      if (slot.setView !== view) return false;
      var sites = result[0].resource, styles = result[1];
      var site = slot.querySelector('[data-set-site]'), preset = setField(slot, 'style');
      preset.textContent = site.textContent = '';
      styles.forEach(function (item) { option(preset, item.id, item.name || item.slug); });
      option(site, '', 'Choose a site');
      sites.forEach(function (item) { option(site, item.id, item.name || item.id); });
      var frame = document.querySelector('[data-frame-pick-site]');
      var siteId = view.savedSite || (frame && frame.value) || (sites.length === 1 && sites[0].id);
      site.value = siteId ? String(siteId) : '';
      if (!site.value && sites.length === 1) site.value = String(sites[0].id);
      slot.querySelector('[data-set-site-field]').hidden = sites.length === 1 && !!site.value;
      var savedStyle = view.savedStyle;
      if (savedStyle && !styles.some(function (item) { return String(item.id) === String(savedStyle); })) {
        option(preset, savedStyle, 'Saved image style #' + savedStyle);
      }
      var studioPhoto = styles.find(function (item) { return String(item.name || '').toLowerCase() === 'studio photo'; });
      if (savedStyle || styles.length) preset.value = String(savedStyle || (studioPhoto || styles[0]).id);
      if (!view.changes.has('preset_id')) view.initial.preset_id = Number(preset.value) || undefined;
      if (!styles.length || !sites.length) notify(view, !styles.length ? 'No active CMS image presets are available.' : 'No site is available for the monthly AI quota.');
      return true;
    }).catch(function (error) { view.options = null; notify(view, error.message); return false; });
    return view.options;
  }
  function reviewGroup(view, recipe, id) {
    return { recipe: recipe, id: id, members: view.choices.map(function (answer, index) {
      return { answer: answer, index: index, key: '', ready: false };
    }) };
  }
  function restore(view) {
    var slot = view.slot;
    // The producer's key includes its immutable generation receipt (ai-image.ts).
    // Also check the receipt's stored output and answer variant before using its inputs. One answer at a time.
    function step(i) {
      if (i >= view.choices.length) return Promise.resolve();
      var answer = view.choices[i], key = answer.imageMediaId;
      var match = typeof key === 'string' && /^ai\/admin\/[A-Za-z0-9_-]+\/([A-Za-z0-9_-]+)\.png$/.exec(key);
      if (!match) return step(i + 1);
      return request('/api/admin/ai-generations/' + encodeURIComponent(match[1])).then(function (response) {
        return { response: response };
      }, function () { return null; }).then(function (got) {
        if (!got) return step(i + 1);
        if (slot.setView !== view || view.edited) return;
        var receipt = got.response.ai_generation;
        if (!receipt || receipt.target_type !== 'leadgen_ai_set') return step(i + 1);
        var req = JSON.parse(receipt.request_json || '{}'), output = JSON.parse(receipt.parsed_json || '{}'), set = req.set;
        if (output.storage_key !== key || !set || (set.kind && set.kind !== 'answers') || typeof set.variant !== 'string') return step(i + 1);
        var label = answerLabel(answer), suffix = ': ' + label;
        var variation = set.variant === label ? '' : set.variant.endsWith(suffix) ? set.variant.slice(0, -suffix.length) : null;
        if (variation === null) return step(i + 1);
        var recipe = { description: set.description, variation: variation, shape: req.shape || 'square', background: req.background || 'keep',
          site: receipt.site_id, style: set.preset_id || req.preset_id };
        var authored = view.authored;
        view.savedSite = recipe.site; view.savedStyle = authored.preset_id || recipe.style;
        setField(slot, 'description').value = authored.description || recipe.description;
        setField(slot, 'variation').value = authored.variation || recipe.variation;
        view.shape = authored.shape || recipe.shape; view.background = authored.background || recipe.background;
        press(slot.shapes, view.shape); press(slot.backgrounds, view.background);
        return loadOptions(view).then(function () {
          if (slot.setView !== view || view.edited) return;
          setField(slot, 'style').value = String(view.savedStyle || '');
          slot.querySelector('[data-set-site]').value = String(recipe.site || '');
          snapshotInputValues(view);
          view.review = reviewGroup(view, recipe, set.id);
          view.review.members[i].key = key;
          slot.querySelector('[data-set-member]').value = String(i);
          showReview(view);
        });
      });
    }
    return step(0);
  }
  function boxWidth(view, index) {
    var frame = document.getElementById('lg-studio-canvas-frame');
    var rendered = frame && frame.contentDocument && frame.contentDocument.querySelectorAll('[data-question-id]');
    var part = rendered && Array.from(rendered).find(function (el) { return el.getAttribute('data-question-id') === view.qid; });
    var card = part && part.querySelectorAll('[data-lg-choice]')[index];
    var picture = card && card.querySelector('.lg-card-img, [data-l2-media="picture"] img');
    var width = picture && Math.ceil(picture.getBoundingClientRect().width);
    var sizes = ${JSON.stringify(MEDIA_SIZE_PX)}, tiles = ${JSON.stringify(TILE_SIZE_PX)};
    return width || tiles[view.media.tile_size] || sizes[view.media.size] || sizes.m;
  }
  function generate(view, redo) {
    if (!view || !view.available || view.busy) return Promise.resolve();
    view.busy = view.edited = true;
    showReview(view);
    var slot = view.slot;
    function finish() { view.busy = false; showReview(view); }
    return loadOptions(view).then(function (ready) {
      if (!ready || view.slot.setView !== view) return;
      var n = view.choices.length;
      if (n < 1 || n > 50) throw new Error('A matching set needs 1 to 50 answers.');
      var group = view.review;
      if (!redo) {
        var fresh = { description: value(slot, 'description').trim(), variation: value(slot, 'variation').trim(),
          style: Number(value(slot, 'style')), site: value(slot, 'site'), shape: view.shape, background: view.background };
        if (!fresh.description || !fresh.style || !fresh.site) throw new Error('Enter a description and choose a site and AI style.');
        group = reviewGroup(view, fresh, crypto.randomUUID());
      }
      if (!group) return;
      var recipe = group.recipe;
      var selected = Number(value(slot, 'member'));
      var indexes = redo ? [selected] : group.members.map(function (member) { return member.index; });
      function body(index) {
        var answer = group.members[index].answer, label = answerLabel(answer);
        return (${embedFn(pictureJob)})(recipe, group.id, n, index, label);
      }
      var jobs = indexes.map(body);
      // Previewing the real set validates its inputs and checks the site's monthly quota without consuming a picture.
      return request('/api/admin/ai/image', Object.assign({}, jobs[0], { preview: true })).then(function (preview) {
        if (slot.setView !== view) return;
        var quota = preview.cost && preview.cost.quota;
        if (!quota || quota.left < jobs.length) throw new Error('The selected site does not have enough pictures left this month.');
        view.review = group;
        // One picture after another, as before (each waits for the previous one).
        function make(i) {
          if (i >= jobs.length) return Promise.resolve(true);
          if (slot.setView !== view) return Promise.resolve(false);
          var job = jobs[i], index = indexes[i], member = group.members[index];
          member.error = '';
          notify(view, 'Creating ' + (i + 1) + ' of ' + jobs.length + '…');
          var width;
          return request('/api/admin/ai/image', job).then(function (result) {
            if (slot.setView !== view) return false;
            if (!result.storage_key || !result.set || result.set.id !== group.id || result.set.index !== index ||
                result.set.variant !== job.set.variant) throw new Error('The returned picture does not match this answer.');
            width = boxWidth(view, index);
            var query = new URLSearchParams({ storage_key: result.storage_key, site_id: recipe.site, box_scale: '2', box_width: String(width) });
            return request('/api/admin/media/by-key?' + query).then(function (media) {
              var item = media.item;
              if (!item || item.storage_key !== result.storage_key || !/^ai\/admin\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.png$/.test(item.storage_key) ||
                  ![item.width, item.height, item.size_bytes].every(function (n) { return Number.isFinite(n) && n > 0; })) {
                throw new Error('Could not verify the generated picture, its dimensions and its file size.');
              }
              var checks = media.checks || [], small = checks.find(function (issue) { return issue.code === 'smaller_than_box'; });
              if (small || item.width < width * 2) throw new Error(small && small.message || 'This tile needs a picture at least ' + (width * 2) + ' px wide.');
              member.key = item.storage_key;
              member.ready = true;
              member.size = [item.width + ' × ' + item.height + ' px', Math.ceil(item.size_bytes / 1024) + ' KB',
                item.size_bytes >= 300 * 1024 ? 'Served at responsive picture widths' : '',
                checks.map(function (issue) { return issue.message; }).join(' ')].filter(Boolean).join(' · ');
              return true;
            });
          }).then(function (going) {
            return going === false ? false : make(i + 1);
          }, function (error) { member.error = error.message; return make(i + 1); });
        }
        return make(0).then(function (done) {
          if (done === false) return;
          var failed = group.members.filter(function (member) { return member.error; });
          notify(view, failed.length ? failed.length + ' picture(s) need attention. Select an answer to review or redo.' : 'Review the pictures before using them.');
        });
      });
    }).catch(function (error) { notify(view, error.message); }).then(finish, finish);
  }
  function useMembers(view, all, controlId) {
    if (!view || view.busy || !view.review) return;
    var members = all ? view.review.members : [view.review.members[Number(value(view.slot, 'member'))]];
    var current = api.studio.selected();
    if (!current || current.question_id !== view.qid || !members.every(function (member) {
      return member && member.ready && targetAnswer(current.choices, member.answer, member.index);
    })) { notify(view, 'Reopen the matching set for the current answers.'); return; }
    members.forEach(function (member) { view.applied.set(member.answer, { key: member.key, index: member.index }); });
    api.onInput(controlId);
    notify(view, 'Pictures selected. Save to keep them on the answers.');
  }
  api.widget('r6-p01-2', {
    mount: function (slot, ctx) {
      slot.shapes = Array.from(slot.querySelectorAll('[data-set-shape]'));
      slot.backgrounds = Array.from(slot.querySelectorAll('[data-set-background]'));
      attachRecipeRows(slot, ctx);
      function bindChips(buttons, key) {
        buttons.forEach(function (button) { button.addEventListener('click', function (event) {
          var view = slot.setView;
          if (!view) return;
          view.edited = true; view[key] = button.value; press(buttons, button.value);
          if (slot.catalogueRecipe) {
            event.stopPropagation();
            rememberRecipe(view, key, button.value);
            api.onInput(ctx.controlId);
          }
        }); });
      }
      bindChips(slot.shapes, 'shape'); bindChips(slot.backgrounds, 'background');
      slot.addEventListener('focusin', function () { if (slot.setView) loadOptions(slot.setView); });
      function formInput(event) {
        event.stopPropagation();
        if (slot.setView) { slot.setView.edited = true; loadOptions(slot.setView); }
      }
      slot.addEventListener('input', formInput); slot.addEventListener('change', formInput);
      slot.querySelector('[data-set-member]').addEventListener('change', function () { showReview(slot.setView); });
      slot.querySelector('[data-set-make]').addEventListener('click', function () { generate(slot.setView, false); });
      slot.querySelector('[data-set-redo]').addEventListener('click', function () { generate(slot.setView, true); });
      slot.querySelector('[data-set-use-all]').addEventListener('click', function () { useMembers(slot.setView, true, ctx.controlId); });
      slot.querySelector('[data-set-use]').addEventListener('click', function () { useMembers(slot.setView, false, ctx.controlId); });
    },
    populate: function (record, slot, ctx) {
      var choices = record.choices || [], prior = slot.setView, authored = authoredRecipe(record);
      var media = record.props && record.props.dyn && record.props.dyn.answer_media || {};
      if (prior) prior.media = media;
      if (prior && prior.qid === record.question_id && JSON.stringify(prior.authored) === JSON.stringify(authored) && prior.choices.length === choices.length &&
          prior.choices.every(function (answer, i) { return sameAnswer(answer, choices[i]); })) return;
      var enabled = document.querySelector('[data-ai-image-available]');
      var view = { slot: slot, qid: record.question_id, choices: choices.slice(), media: media, applied: new Map(), busy: false,
        authored: Object.assign({}, authored), initial: {}, changes: new Map(), savedStyle: authored.preset_id,
        available: !!enabled && enabled.getAttribute('data-ai-image-available') === 'true',
        shape: authored.shape || 'square', background: authored.background || 'remove' };
      slot.setView = view;
      setField(slot, 'description').value = authored.description || 'Smiling man and woman, sporty clothes, studio light, white round backdrop';
      setField(slot, 'variation').value = authored.variation || 'age group (from the answer label)';
      ['style', 'site', 'member'].forEach(function (key) { setField(slot, key).textContent = ''; });
      if (authored.preset_id) {
        var preset = setField(slot, 'style');
        option(preset, authored.preset_id, 'Saved image style #' + authored.preset_id);
        preset.value = String(authored.preset_id);
      }
      snapshotInputValues(view);
      if (slot.catalogueRecipe) loadOptions(view);
      var member = slot.querySelector('[data-set-member]');
      choices.forEach(function (answer, i) { option(member, i, answerLabel(answer)); });
      member.value = String(ctx.row === undefined ? 0 : ctx.row);
      press(slot.shapes, view.shape); press(slot.backgrounds, view.background);
      notify(view, view.available ? '' : 'The CMS AI image service is not connected.');
      showReview(view);
      restore(view).catch(function (error) { notify(view, error.message); });
    },
    collect: function (scratch, slot) {
      var view = slot.setView;
      if (!view || scratch.question_id !== view.qid) return;
      collectRecipe(scratch, view.changes);
      view.applied.forEach(function (pick, answer) {
        var target = targetAnswer(scratch.choices, answer, pick.index);
        if (!target) return;
        target.imageMediaId = pick.key;
        if (!target.image_alt || !target.image_alt.trim()) target.image_alt = answerLabel(target);
      });
    }
  });
`;

registerInspectorWidget({
  id: IDS[1]!, lane: "6b", owns: ["choices", ...recipePaths],
  source: { kind: "script", html: () => recipeMarkup, script: shared + matchingSet },
});

// The canvas frame forbids visitor scripts. Draw its resting state from the same unit names,
// country defaults and saved second-unit labels as l2-units. Play uses the real visitor pack.
const choiceUnitsCanvasScript = `
  var canvasFrame = document.getElementById('lg-studio-canvas-frame');
  var canvasRegion, canvasObserver, canvasEdit, queuedCanvas = false;
  var getNames = ${unitLabelsEs5}, getStart = ${startUnitEs5}, takeLookMark = ${takeLookMarkEs5};
  function unitsNames(units) {
    if (!units || !['a', 'b', 'country'].includes(units.start)) return null;
    if (units.b_countries !== undefined && !Array.isArray(units.b_countries)) return null;
    if (units.pair === 'kg_lbs' || units.pair === 'cm_ftin') return getNames(units);
    return units.pair === 'custom' && units.custom && typeof units.custom.a === 'string' && typeof units.custom.b === 'string'
      ? getNames(units) : null;
  }
  function scheduleUnitsCanvas(record) {
    if (!canvasFrame) return;
    if (record) canvasEdit = { id: record.question_id, units: readPath(record, path) };
    if (queuedCanvas) return;
    queuedCanvas = true;
    Promise.resolve().then(function () { queuedCanvas = false; drawCanvas(); });
  }
  function drawCanvas() {
    if (!canvasRegion) return;
    var studio = window.__LG_INSPECTOR__.studio;
    var state = studio && studio.state && studio.state();
    if (!state || !state.content) return;
    var doc = canvasFrame.contentDocument;
    var byId = new Map(), sources = new Map();
    (function visit(parts) {
      (parts || []).forEach(function (part) {
        byId.set(part.question_id, part);
        if (part.internal_field) sources.set(part.internal_field, part);
        if (part.children) visit(part.children);
      });
    }(state.content.components));
    var country = typeof navigator !== 'undefined' && navigator.language &&
      navigator.language.match(/^[a-z]+(?:-[a-z]{4})?-([a-z]{2})\\b/i);
    var selected = studio.selected && studio.selected();
    canvasRegion.querySelectorAll('[data-p01-unit-preview]').forEach(function (old) { old.parentNode.removeChild(old); });
    canvasRegion.querySelectorAll('[data-question-id]').forEach(function (el) {
      var part = byId.get(el.getAttribute('data-question-id'));
      if (!part || ['ButtonAnswerGroup', 'IconCardAnswerGrid', 'ImageCardAnswerGrid'].indexOf(part.type) < 0) return;
      var units = selected && canvasEdit && part.question_id === selected.question_id && part.question_id === canvasEdit.id
        ? canvasEdit.units : readPath(part, path);
      var choices = el.querySelectorAll('[data-lg-choice]');
      if (!choices.length) return;
      var names = unitsNames(units);
      var unit = names ? getStart(units, country && country[1]) : 'a';
      var source = units && sources.get(units.follow);
      var other = source && (readPath(source, path) || readPath(source, 'props.dyn.units'));
      var peer = unitsNames(other);
      if (names && peer && peer.a === names.a && peer.b === names.b) unit = getStart(other, country && country[1]);
      choices.forEach(function (button) {
        var box = button.querySelector('.lg-tscard-title, .lg-card-title, .lg-vlabel, [data-studio-edit-text]') || button;
        if (box.closest('[contenteditable="true"]')) return;
        var text = Array.from(box.childNodes).reverse().find(function (child) {
          return child.nodeType === 3 && child.textContent.trim();
        });
        if (!text) return;
        var key = button.getAttribute('data-lg-choice');
        var alt = names && units.labels && own(units.labels, key) && units.labels[key];
        if (unit === 'b' && typeof alt === 'string' && alt) {
          if (text.unitOriginalText === undefined) text.unitOriginalText = text.textContent;
          if (text.textContent !== alt) text.textContent = alt;
        } else if (text.unitOriginalText !== undefined) {
          text.textContent = text.unitOriginalText;
          delete text.unitOriginalText;
        }
      });
      if (!names || units.switch_look === 'hidden') return;
      var linked = units.switch_look === 'text_links';
      var wrap = doc.createElement('div');
      wrap.setAttribute('data-p01-unit-preview', '');
      wrap.setAttribute('data-l2-choice-units', '');
      wrap.style.cssText = 'display:flex;justify-content:center;margin-bottom:var(--lg-space-md,1em)';
      var clip = doc.createElement('span');
      clip.setAttribute('data-l2-units', linked ? 'text_links' : '');
      clip.style.cssText = linked ? 'white-space:nowrap' : 'display:inline-flex;border-radius:var(--lg-radius-full,999px);background:var(--lg-dyn-ink-wash,var(--lg-dyn-role-surface_wash,var(--lg-primary-wash)))';
      ['a', 'b'].forEach(function (position) {
        var active = unit === position;
        var button = doc.createElement('button');
        button.setAttribute('type', 'button');
        button.setAttribute('tabindex', '-1');
        button.setAttribute('aria-pressed', String(active));
        button.setAttribute('data-l2-unit', position);
        button.style.cssText = 'font:inherit;border:0;border-radius:inherit;background:none;color:var(--lg-dyn-ink-on-wash,inherit);' + (linked
          ? 'padding:.4em 0;text-decoration:underline;' + (active ? 'font-weight:700;color:var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary)))' : '')
          : 'padding:.4em .9em;' + (active ? 'color:var(--lg-dyn-ink-on-button_primary_bg,var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card,#fff))));background:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,var(--lg-primary)))' : ''));
        button.textContent = names[position];
        if (linked && position === 'b') clip.appendChild(doc.createTextNode(' · '));
        clip.appendChild(button);
      });
      wrap.appendChild(clip);
      var headline = units.switch_place === 'under_headline' && canvasRegion.querySelector('.lg-headline');
      if (headline) headline.parentNode.insertBefore(wrap, headline.nextSibling);
      else el.parentNode.insertBefore(wrap, el);
      takeLookMark(el, wrap);
    });
  }
  function bindUnitsCanvas() {
    var doc = canvasFrame.contentDocument;
    var region = doc && doc.getElementById('lg-studio-canvas-render');
    if (region === canvasRegion) return;
    if (canvasObserver) canvasObserver.disconnect();
    canvasRegion = region;
    if (!region) return;
    if (typeof MutationObserver === 'function') {
      canvasObserver = new MutationObserver(function () { scheduleUnitsCanvas(); });
      canvasObserver.observe(region, { childList: true });
    }
    scheduleUnitsCanvas();
  }
  if (canvasFrame) {
    canvasFrame.addEventListener('load', bindUnitsCanvas);
    bindUnitsCanvas();
  }`;

const choiceUnitsGroup = unitsGroups.find(group => group.key === CHOICE_UNITS_KEY)!;
registerInspectorWidget({
  id: IDS[2]!, lane: "3", owns: [CHOICE_UNITS_PATH],
  source: {
    kind: "script",
    html: () => `<template data-insp-units="${CHOICE_UNITS_KEY}" data-types="${L2_CHOICE_TYPES.join(" ")}"><div>${choiceUnitsGroup.html()}</div></template>`,
    script: `
  var base = widgets.units;
  var path = ${JSON.stringify(CHOICE_UNITS_PATH)};
  var blocks = ${JSON.stringify(CHOICE_UNIT_BLOCKS)};
  var options = ${JSON.stringify(CHOICE_UNIT_OPTIONS)};

  ${choiceUnitsCanvasScript}

  function attachRows(slot, ctx) {
    var panel = slot.querySelector('template[data-insp-units]').content.querySelector('div');
    var prefix = ctx.controlId.slice(0, -'units'.length);
    var row = function (name) { return ctx.covered[prefix + name]; };
    var settings = panel.querySelector('[data-l2="units-settings"]');
    Object.keys(blocks).forEach(function (name) {
      var field = row(name);
      var block = panel.querySelector('[data-l2="units-' + blocks[name] + '"]');
      if (name === 'start-in') {
        // Keep the native radios for the group's validated collector and draw the catalogue chips in this row.
        Array.from(block.children).forEach(function (child) { child.hidden = true; });
      } else {
        var drawing = field.querySelector('[data-insp-input], [data-insp-widget-slot]');
        drawing.parentNode.removeChild(drawing);
        var legend = block.querySelector('legend');
        if (legend) legend.hidden = true;
        if (name === 'follow-the-unit-picked-on') {
          var select = block.querySelector('select');
          var label = select.parentNode;
          label.textContent = field.querySelector('.form-label').textContent;
          label.appendChild(select);
          field.querySelector('.form-label').hidden = true;
          select.querySelector('option').textContent = 'Nothing';
        }
        Array.from(block.children).forEach(function (child) {
          if (child !== legend) field.appendChild(child);
        });
      }
      block.appendChild(field);
    });
    slot.unitOptionRows = Object.keys(options).map(function (name) {
      var field = row(name);
      var config = options[name];
      if (config.field !== 'start') settings.appendChild(field);
      field.addEventListener('click', function (event) {
        var button = event.target.closest('[data-insp-option]');
        var label = button && button.getAttribute('data-insp-option');
        if (!label || !own(config.labels, label)) return;
        var value = config.labels[label];
        if (config.field === 'start') {
          slot.querySelectorAll('[data-l2="units-start"]').forEach(function (radio) { radio.checked = radio.value === value; });
        } else if (slot.unitsDraft) {
          var units = readPath(slot.unitsDraft, path);
          if (!units || !units.pair) return;
          // A return to an inferred starting appearance restores its absent leaf.
          var initial = slot.unitsOriginal;
          var inferred = config.field === 'switch_look' ? 'segmented' : 'above_answers';
          var changed = Object.assign({}, units);
          if ((!initial || !own(initial, config.field)) && value === inferred) delete changed[config.field];
          else changed[config.field] = value;
          writePath(slot.unitsDraft, path, changed);
        }
      });
      return { config: config, field: field };
    });
  }

  function showOptions(slot) {
    var units = readPath(slot.unitsDraft, path) || {};
    var defaults = { start: 'a', switch_place: 'above_answers', switch_look: units.pair ? 'segmented' : 'hidden' };
    slot.unitOptionRows.forEach(function (item) {
      var config = item.config;
      var value = units[config.field] || defaults[config.field];
      var selected = Object.keys(config.labels).find(function (key) { return config.labels[key] === value; });
      press(item.field, selected);
    });
  }

  // The original pair editor also serves the classic Studio, where the frame quote is a useful fallback.
  // The Sections-list inspector must still union all using quotes when that preview picker or the rules
  // panel happens to name a different quote.
  function resolveSectionFollow(slot, ctx) {
    if (ctx.quoteId !== null || typeof fetch !== 'function') return;
    var frame = document.querySelector('[data-frame-pick-quote]');
    var contextQuote = slot.closest('[data-quote-id], [data-quote-public-id], [data-lg-quote-id]');
    if ((!frame || !frame.value) && !contextQuote) return;
    var owner = slot.closest('[data-section-public-id]') || document.querySelector('[data-section-public-id]');
    var section = owner && owner.getAttribute('data-section-public-id');
    if (!section) return;
    var request = {};
    slot.l2FollowRequest = request;
    var lookup = slot.querySelector('[data-l2="units-follow-row"]');
    var status = lookup.querySelector('[data-p01-follow-status]');
    if (!status) {
      status = document.createElement('p');
      status.className = 'form-help';
      status.setAttribute('role', 'status');
      status.setAttribute('data-p01-follow-status', '');
      lookup.appendChild(status);
    }
    status.hidden = true;
    function get(url) {
      return fetch(url).then(function (res) {
        if (!res.ok) throw new Error('Could not load using funnels.');
        return res.json();
      });
    }
    get('/api/admin/leadgen/sections/' + encodeURIComponent(section) + '/usage').then(function (data) {
      var quotes = new Set((data.usage.variants || []).map(function (row) { return row.quote_public_id; }).filter(Boolean));
      return Promise.allSettled(Array.from(quotes, function (quote) {
        return get('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quote));
      }));
    }).then(function (lists) {
      if (slot.l2FollowRequest !== request) return;
      var found = new Map();
      lists.forEach(function (list) {
        if (list.status === 'fulfilled') (list.value.groups || []).forEach(function (group) {
          (group.items || []).forEach(function (item) {
            if (typeof item.id === 'string' && item.id.startsWith(${JSON.stringify(UNIT_CHOSEN_PREFIX)})) found.set(item.id, item);
          });
        });
      });
      slot.l2FollowItems = Array.from(found.values());
      slot.inspectorRememberEdit();
      if (lists.some(function (list) { return list.status === 'rejected'; })) throw new Error('Could not load every using funnel.');
    }).catch(function () {
      if (slot.l2FollowRequest !== request) return;
      status.textContent = 'Some questions could not be loaded. Reload the section to try again.';
      status.hidden = false;
    });
  }

  window.__LG_INSPECTOR__.widget('${IDS[2]}', {
    mount: function (slot, ctx) {
      attachRows(slot, ctx);
      base.mount(slot, ctx);
      var collectPair = slot.inspectorRememberEdit;
      slot.inspectorRememberEdit = function () {
        collectPair();
        if (slot.unitsDraft) {
          showOptions(slot);
          scheduleUnitsCanvas(slot.unitsDraft);
        }
      };
    },
    populate: function (record, slot, ctx) {
      base.populate(record, slot, ctx);
      if (!slot.unitsEditor) return;
      showOptions(slot);
      scheduleUnitsCanvas(slot.unitsDraft);
      resolveSectionFollow(slot, ctx);
    },
    collect: function (record, slot, ctx) { base.collect(record, slot, ctx); }
  });`,
  },
});
