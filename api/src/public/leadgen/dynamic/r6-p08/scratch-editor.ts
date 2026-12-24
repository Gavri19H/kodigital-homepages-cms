import type { Binding, InspectorWidgetDef, ScalarBinding, WidgetBinding } from "../../../../admin/leadgen/inspector/types";
import { FUNNEL_TOKEN_ROLE_LABELS } from "../../designs/theme";
import { scratchCanvasScript } from "./scratch-canvas";
import { scratchSeedScript } from "./scratch-seed";

export const scratchWidgetOwns = ["props.dyn.scratch.cover", "props.dyn.scratch.popup", "props.dyn.scratch.on_reveal", "props.dyn.limit.gap_s"] as const;
const [cover, popup, actions, gapOwn] = scratchWidgetOwns;

function widget(id: string, mode: string, owns: readonly string[], covers = [id]): WidgetBinding {
  return { kind: "widget", owner: "part", widget: "r6-p08-2", config: { mode }, owns, covers };
}

export function layoutScratchBindings(entry: string, type: string, base: Record<string, Binding>): Record<string, Binding> {
  const modeId = entry + "/content/show-the-parts-as";
  const revealId = entry + "/animation/parts-inside-appear";
  const mode = base[modeId] as ScalarBinding;
  const reveal = base[revealId] as ScalarBinding;
  const modeClears = mode.clears as Record<string, readonly string[]>;
  const scratchMode = "Scratch to reveal";
  // Every theme-colour cover reads as Scratch to reveal. A picture cover needs an ImageBlock child, so its entry is
  // added for the selected part only (layoutRows below), where that child can exist.
  const otherCovers = Object.keys(FUNNEL_TOKEN_ROLE_LABELS).filter(role => role !== "brand_primary");
  const settings = entry + "/content/settings-for-the-chosen-way/scratch-";
  // These rows show only once a cover is saved. The validator requires the cover (l3/options.ts:1112–1118), so a
  // first write under an absent scratch group carries the Add Part cover (studio/add-part.ts:106).
  const scalar = (field: string) => ({
    kind: "scalar" as const, owner: "part" as const, path: "props.dyn.scratch." + field,
    key: "existing:props.dyn.scratch." + field, forTypes: [type],
    parent: { path: "props.dyn.scratch", value: { cover: "brand_primary" } },
  });
  return {
    ...base,
    [modeId]: { ...mode,
      valueMap: [...mode.valueMap!, ...otherCovers.map(stored => ({ option: scratchMode, path: cover, stored }))],
      clears: Object.fromEntries(Object.entries(modeClears).map(([label, paths]) =>
        [label, label === scratchMode ? paths : [...paths, "props.dyn.scratch_stars"]])),
    },
    [revealId]: { ...reveal,
      parent: { path: "props.dyn.limit", value: { reveal: "one_by_one", gap_s: type === "CardPanel" ? 0.3 : 0.2 } },
      clears: { "All at once": ["props.dyn.limit.gap_s"] },
    },
    [settings + "text-on-the-cover"]: { ...scalar("text"), absentOption: "" },
    [settings + "cover"]: { ...widget(settings + "cover", "cover", [cover]), forTypes: [type] },
    [settings + "hand-hint-until-the-first-touch"]: scalar("hint"),
    [settings + "confetti-on-reveal"]: scalar("confetti"),
    [settings + "when-revealed-open"]: { ...widget(settings + "when-revealed-open", "popup", [popup]), forTypes: [type] },
    [entry + "/animation/gap-between-them"]: {
      ...widget(entry + "/animation/gap-between-them", "gap", [gapOwn]), forTypes: [type],
    },
  };
}

const action = "part-scratch/action/";
export const scratchActions = widget(action + "when-revealed", "actions", [actions, popup],
  [action + "when-revealed", action + "price-list", action + "pop-up"]);

export function scratchWidgetSource(pickerScript: string): InspectorWidgetDef["source"] {
  return { kind: "script", html: () => "", script: [pickerScript, scratchBrowserScript, scratchCanvasScript, scratchSeedScript].join("\n") };
}

const scratchBrowserScript = `
  var api = window.__LG_INSPECTOR__;
  var roleNames = ${JSON.stringify(FUNNEL_TOKEN_ROLE_LABELS)};
  var labels = ['Nothing', 'Turn on the Continue button', 'Open a pop-up', 'Go to a chosen screen', 'Apply a price list'];
  var actionsPath = 'props.dyn.scratch.on_reveal';
  var popupPath = 'props.dyn.scratch.popup';
  var coverPath = 'props.dyn.scratch.cover';
  var gapPath = 'props.dyn.limit.gap_s';

  function element(parent, tag, text) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function button(parent, text, pressed, choose) {
    var el = element(parent, 'button', text);
    el.type = 'button';
    el.className = 'btn btn-sm btn-outline';
    el.setAttribute('aria-pressed', String(pressed));
    el.addEventListener('click', choose);
    return el;
  }
  function select(parent, label) {
    var el = element(parent, 'select');
    el.className = 'form-select';
    el.setAttribute('aria-label', label);
    el.setAttribute('data-insp-input', '');
    return el;
  }
  function choices(select, rows, saved, empty) {
    select.textContent = '';
    var option = element(select, 'option', empty);
    option.setAttribute('value', '');
    rows.forEach(function (row) {
      var item = element(select, 'option', row.label);
      item.setAttribute('value', row.id);
    });
    if (saved && !rows.some(function (row) { return row.id === saved; })) {
      var kept = element(select, 'option', saved);
      kept.setAttribute('value', saved);
      kept.setAttribute('data-insp-record-option', '');
    }
    select.value = saved || '';
  }
  function addViewLink(slot, record) {
    if (record.type !== 'CardPanel' && record.type !== 'Stack') return;
    var card = record.type === 'CardPanel';
    var link = element(slot, 'button', card ? 'Card settings' : 'Group settings');
    link.setAttribute('type', 'button');
    link.className = 'btn btn-sm btn-ghost';
    link.setAttribute('data-insp-view', card ? 'part-card' : 'part-group');
  }
  function scratchCover(view, record) {
    var row = element(view.slot, 'div');
    row.className = 'studio-segmented lg-insp-chips';
    var picture = 'The first picture inside';
    var theme = 'A theme colour';
    var saved = readPath(record, coverPath);
    var role = typeof saved === 'string' && saved !== 'picture' ? saved : 'brand_primary';
    function hasPicture() {
      var current = sessions.part ? draftRecord(sessions.part) : record;
      return (current.children || []).some(function (item) { return item && item.type === 'ImageBlock'; });
    }
    view.cover = saved;
    var pictureButton = button(row, picture, saved === 'picture', function () {
      if (!hasPicture()) { help.hidden = false; return; }
      view.cover = 'picture'; paint(); api.onInput(view.id);
    });
    var themeButton = button(row, theme, saved !== 'picture', function () {
      view.cover = role; paint(); api.onInput(view.id);
    });
    var colour = select(view.slot, 'Cover colour');
    choices(colour, Object.keys(roleNames).map(function (key) { return { id: key, label: roleNames[key] }; }), role, 'Pick a colour');
    colour.addEventListener('change', function () {
      if (!Object.prototype.hasOwnProperty.call(roleNames, colour.value)) { colour.value = role; return; }
      role = view.cover = colour.value; paint();
    });
    var help = element(view.slot, 'p', 'Add a picture inside this container to use it as the cover.');
    help.className = 'form-help';
    help.setAttribute('role', 'status');
    help.hidden = true;
    if (api.studio && api.studio.insert && api.studio.openMediaPicker) {
      var add = element(help, 'button', 'Add a picture inside');
      add.setAttribute('type', 'button');
      add.className = 'btn btn-sm btn-outline';
      add.addEventListener('click', function () {
        var input = document.createElement('input');
        api.studio.openMediaPicker({ input: input, onpick: function () {
          var selected = api.studio.selected && api.studio.selected();
          if (!input.value || !selected || selected.question_id !== record.question_id || view.slot.scratchView !== view) return;
          var added = api.studio.insert('ImageBlock', { where: 'inside', ref: record.question_id }, [], { logoMediaId: input.value });
          if (added && view.slot.scratchView === view) { view.cover = 'picture'; paint(); api.onInput(view.id); }
        } });
      });
    }
    function paint() {
      pictureButton.setAttribute('aria-pressed', String(view.cover === 'picture'));
      themeButton.setAttribute('aria-pressed', String(view.cover !== 'picture'));
      colour.hidden = view.cover === 'picture';
      help.hidden = true;
    }
    paint();
  }

  function savedActions(value) { return Array.isArray(value) ? value : value ? [value] : []; }
  function actionOf(view, kind) { return view.actions.find(function (item) { return item.do === kind; }); }
  function unchangedActions(view) {
    var original = savedActions(view.raw);
    return original.length === view.actions.length && original.every(function (action) {
      var current = actionOf(view, action.do);
      return current && Object.keys(action).length === Object.keys(current).length &&
        Object.keys(action).every(function (key) { return current[key] === action[key]; });
    });
  }
  function changeAction(view, kind, next) {
    var index = view.actions.findIndex(function (item) { return item.do === kind; });
    if (index === -1) { if (next) view.actions.push(next); }
    else if (next) view.actions[index] = next;
    else view.actions.splice(index, 1);
  }
  function choosePrice(view, list) {
    var price = actionOf(view, 'price_list');
    if (!list) {
      // Some saved price actions also implement the independent Go to a chosen screen chip.
      if (price) changeAction(view, 'price_list', price.then_screen ? { do: 'go_to', screen: price.then_screen } : undefined);
      return;
    }
    if (price) { price.list = list; return; }
    var go = actionOf(view, 'go_to');
    var initial = savedActions(view.raw).find(function (item) { return item.do === 'price_list'; });
    if (go && initial && initial.then_screen) {
      changeAction(view, 'go_to', { do: 'price_list', list: list, then_screen: go.screen });
    } else changeAction(view, 'price_list', { do: 'price_list', list: list });
  }
  function renderChoices(view) {
    var lists = view.lists || {popups: [], screens: [], prices: []};
    var price = actionOf(view, 'price_list');
    var go = actionOf(view, 'go_to');
    if (view.popupSelect) choices(view.popupSelect, lists.popups, view.popup, view.mode === 'actions' ? '—' : 'No pop-up');
    if (view.priceSelect) choices(view.priceSelect, lists.prices, price && price.list, '—');
    if (view.screenSelect) choices(view.screenSelect, lists.screens, go && go.screen || price && price.then_screen, 'Choose a screen');
    if (!view.chips) return;
    if (view.popupLine && view.popup !== view.lastPopup) {
      view.popupLine.hidden = true;
      if (view.lastPopup) api.studio.newPopupLeft(view.lastPopup, view.popupLine);
    }
    view.lastPopup = view.popup;
    var selected = [!view.popup && !view.actions.length && view.choosing == null, !!actionOf(view, 'continue'), !!view.popup,
      !!go || !!(price && price.then_screen), !!price];
    view.chips.forEach(function (chip, i) { chip.setAttribute('aria-pressed', String(selected[i] || view.choosing === i)); });
    view.screenLabel.hidden = !selected[3] && view.choosing !== 3;
  }

  function makePickers(view, ctx) {
    var slot = view.slot;
    if (view.mode === 'actions') {
      var chips = element(slot, 'div');
      chips.className = 'studio-segmented lg-insp-chips';
      view.chips = labels.map(function (label, index) {
        return button(chips, label, false, function () {
          var price = actionOf(view, 'price_list');
          var go = actionOf(view, 'go_to');
          view.choosing = null;
          if (index === 0) { view.actions = []; view.popup = undefined; }
          if (index === 1) changeAction(view, 'continue', actionOf(view, 'continue') ? undefined : { do: 'continue' });
          if (index === 2) { if (view.popup) view.popup = undefined; else view.choosing = 2; }
          if (index === 3) {
            if (go) changeAction(view, 'go_to');
            else if (price && price.then_screen) { delete price.then_screen; }
            else view.choosing = 3;
          }
          if (index === 4) { if (price) choosePrice(view, ''); else view.choosing = 4; }
          renderChoices(view);
          var target = view.choosing === 2 ? view.popupSelect : view.choosing === 3 ? view.screenSelect : view.choosing === 4 ? view.priceSelect : null;
          if (target) target.focus();
          api.onInput(view.id);
        });
      });
      // WI-07: these make the pop-up they open (admin/leadgen/studio/new-popup.ts), then pick it.
      var maker = api.studio && api.studio.newPopup ? api.studio : null;
      if (maker) {
        ['reward', 'checkout'].forEach(function (kind) {
          button(chips, 'Open ' + kind + ' sheet', false, function () {
            maker.newPopup(kind, view.record.question_id, ctx.quoteId, view.popupLine).then(function (popup) {
              if (!popup) return;
              if (slot.scratchView !== view) { maker.newPopupLeft(popup.id, view.popupLine); return; }
              p08FunnelChoices(ctx).then(function (lists) {
                if (!lists.popups.some(function (row) { return row.id === popup.id; })) lists.popups.push({ id: popup.id, label: popup.name });
                view.lists = lists;
              }, function () {}).then(function () {
                if (slot.scratchView !== view) return;
                view.popup = popup.id; view.choosing = null;
                renderChoices(view);
                api.onInput(view.id);
                maker.newPopupMade(popup, view.popupLine);
              });
            });
          });
        });
        view.popupLine = element(slot, 'p');
        view.popupLine.className = 'form-help';
        view.popupLine.setAttribute('role', 'status');
        view.popupLine.hidden = true;
        maker.newPopupLine(view.record.question_id, view.popupLine);
      }
      view.screenLabel = element(slot, 'label', 'Screen');
      view.screenSelect = select(view.screenLabel, 'Screen');
      view.screenSelect.addEventListener('change', function () {
        var selected = view.screenSelect.value;
        var price = actionOf(view, 'price_list');
        if (price && price.then_screen) {
          if (selected) price.then_screen = selected; else delete price.then_screen;
        } else changeAction(view, 'go_to', selected ? { do: 'go_to', screen: selected } : undefined);
        view.choosing = null;
        renderChoices(view);
      });
      view.priceSelect = ctx.covered['part-scratch/action/price-list'].querySelector('select');
      view.priceChange = function () {
        choosePrice(view, view.priceSelect.value);
        view.choosing = null; renderChoices(view);
      };
      view.priceSelect.addEventListener('change', view.priceChange);
      view.popupSelect = ctx.covered['part-scratch/action/pop-up'].querySelector('select');
      addViewLink(slot, view.record);
    } else view.popupSelect = select(slot, 'Scratch · when revealed open');
    view.popupChange = function () {
      view.popup = view.popupSelect.value || undefined;
      view.choosing = null; renderChoices(view);
    };
    view.popupSelect.addEventListener('change', view.popupChange);
    renderChoices(view);
    view.load = function () {
      if (view.loading || view.lists) return;
      view.loading = true;
      p08FunnelChoices(ctx).then(function (lists) {
        if (slot.scratchView !== view) return;
        view.lists = lists; renderChoices(view);
      }, function () {
        if (slot.scratchView !== view) return;
        view.loading = false;
        var message = element(slot, 'span', 'Could not load the funnel destinations.');
        message.setAttribute('role', 'status');
      });
    };
    if (view.mode === 'actions' || readPath(view.record, coverPath)) view.load();
  }
  function layoutRows() {
    if (!panel || !sessions.part) return;
    var entry = panel.getAttribute('data-insp-entry');
    var session = sessions.part;
    if (entry === 'part-scratch') {
      var celebrate = entry + '/animation/celebrate-on-reveal';
      if (session.bindings[celebrate] && readPath(session.state.snapshot, 'props.dyn.scratch.confetti') === false) {
        session.bindings[celebrate] = Object.assign({}, data.bindings[celebrate], { absentOption: undefined });
      }
      return;
    }
    if (entry !== 'part-card' && entry !== 'part-group') return;
    var record;
    // A widget whose collect refuses is reported by Save; keep laying out from the stored copy meanwhile.
    try { record = draftRecord(session); } catch (error) { record = session.owner.record; }
    if (entry === 'part-group') {
      var card = readPath(record, 'props.background') === 'card';
      var colour = readPath(record, 'props.dyn.card_colour');
      var style = entry + '/style/';
      if (fields[style + 'card-colour']) fields[style + 'card-colour'].hidden = !card;
      if (fields[style + 'strength']) fields[style + 'strength'].hidden = !card || !colour;
      if (fields[style + 'text-colour-on-the-card']) fields[style + 'text-colour-on-the-card'].hidden = !card || !colour || colour.strength !== 'solid';
    }
    var visible = !!readPath(record, coverPath);
    // The same mode label represents every saved cover. Re-picking it must keep that part's role or picture.
    // Tailor the write mapping to this one selection. The bootstrap map stays immutable for other parts.
    var mode = entry + '/content/show-the-parts-as';
    var modeBinding = data.bindings[mode];
    var originalCover = readPath(session.state.snapshot, coverPath);
    if (modeBinding && session.bindings[mode]) {
      var hasPicture = (record.children || []).some(function (child) { return child.type === 'ImageBlock'; });
      var startCover = originalCover || (hasPicture ? 'picture' : 'brand_primary');
      var entries = modeBinding.valueMap.map(function (item) {
        return item.option === 'Scratch to reveal' && item.stored === 'brand_primary' ?
          Object.assign({}, item, { stored: startCover }) : item;
      });
      // Selecting Scratch creates its settings once. Existing covers retain their authored hint and copy.
      session.bindings[mode] = Object.assign({}, modeBinding, { valueMap: entries, parent: {
        path: 'props.dyn.scratch', value: { cover: startCover, text: 'Scratch to reveal', hint: true }
      } });
      // A saved picture cover shows as Scratch to reveal once its entry exists; repaint the untouched row.
      if (originalCover === 'picture' && !session.state.touched.has(mode) && fields[mode]) showField(mode, session, record);
    }
    // An old limit group can hold only reveal and gap. The validator refuses that group if empty.
    // Clear the group only if there are no independently authored siblings to keep.
    var reveal = entry + '/animation/parts-inside-appear', gapId = entry + '/animation/gap-between-them';
    var limit = readPath(record, 'props.dyn.limit') || {};
    var initial = readPath(session.state.snapshot, 'props.dyn.limit') || {};
    if (session.bindings[reveal]) {
      var other = Object.keys(limit).some(function (key) { return key !== 'reveal' && key !== 'gap_s'; });
      var revealBinding = Object.assign({}, data.bindings[reveal], {
        clears: { 'All at once': [other ? 'props.dyn.limit.gap_s' : 'props.dyn.limit'] }
      });
      if (initial.reveal !== 'one_by_one' && other) {
        // Keep independently edited limits. Opting into reveal sets its two dependent values in one group write.
        var withReveal = Object.assign({}, limit, { reveal: 'one_by_one',
          gap_s: typeof limit.gap_s === 'number' ? limit.gap_s : revealBinding.parent.value.gap_s });
        revealBinding.valueMap = [{ option: 'One by one', path: 'props.dyn.limit', stored: withReveal }].concat(revealBinding.valueMap);
      }
      session.bindings[reveal] = revealBinding;
      var gapRow = fields[gapId];
      if (gapRow) {
        gapRow.hidden = limit.reveal !== 'one_by_one';
        if (!gapRow.hidden && !session.state.touched.has(gapId)) {
          gapRow.querySelector('input').value = String(limit.gap_s === undefined ? 0.4 : limit.gap_s);
        }
      }
    }
    var prefix = entry + '/content/settings-for-the-chosen-way/scratch-';
    Array.prototype.forEach.call(panel.querySelectorAll('[data-insp-control]'), function (row) {
      var id = row.getAttribute('data-insp-control');
      if (id.indexOf(prefix) !== 0) return;
      if (visible && row.hidden && session.state.touched.has(mode) && !session.state.touched.has(id)) {
        showField(id, session, record);
      }
      row.hidden = !visible;
      var slot = row.querySelector('[data-insp-widget-slot]');
      if (visible && slot && slot.scratchView && slot.scratchView.load) slot.scratchView.load();
      if (id === prefix + 'text-on-the-cover') row.querySelector('input').maxLength = 80;
    });
  }
  api.on('populate', layoutRows);
  // Lay the rows out again after an edit in this panel (see scratch-canvas.ts for why this is not a 'changes' subscriber).
  ['input', 'change', 'click'].forEach(function (type) {
    document.addEventListener(type, function (event) {
      var target = event.target;
      if (target && target.closest && target.closest('[data-insp-entry]')) layoutRows();
    });
  });
  api.widget('r6-p08-2', {
    populate: function (record, slot, ctx) {
      var old = slot.scratchView;
      if (old && old.priceSelect) old.priceSelect.removeEventListener('change', old.priceChange);
      if (old && old.popupSelect) old.popupSelect.removeEventListener('change', old.popupChange);
      slot.textContent = '';
      var raw = readPath(record, actionsPath);
      var popup = readPath(record, popupPath);
      var view = slot.scratchView = { slot: slot, id: ctx.controlId, mode: ctx.config.mode, record: record,
        raw: raw, actions: cloneRecord(savedActions(raw)), popup: popup };
      if (view.mode === 'gap') {
        var input = view.input = element(slot, 'input');
        input.setAttribute('type', 'number');
        input.setAttribute('aria-label', 'Gap between them');
        input.setAttribute('data-insp-input', '');
        input.setAttribute('min', '0.1'); input.setAttribute('max', '5'); input.setAttribute('step', 'any');
        input.className = 'form-input';
        var saved = readPath(record, gapPath);
        input.value = String(saved === undefined ? 0.4 : saved);
        element(slot, 'span', 'seconds (0.1–5)');
      } else if (view.mode === 'cover') scratchCover(view, record);
      else makePickers(view, ctx);
    },
    collect: function (scratch, slot) {
      var view = slot.scratchView;
      if (!view) return;
      if (view.mode === 'gap') {
        if (readPath(scratch, 'props.dyn.limit.reveal') !== 'one_by_one' || !view.input.value.trim()) return;
        var picked = Number(view.input.value);
        var stored = readPath(scratch, gapPath);
        // Missing legacy gaps already wait 0.4 s. Keep their absence when an author types that value again.
        if (Number.isFinite(picked) && picked !== (stored === undefined ? 0.4 : stored)) writePath(scratch, gapPath, picked);
        return;
      }
      if (view.mode === 'cover') {
        if (view.cover !== readPath(view.record, coverPath)) writePath(scratch, coverPath, view.cover);
        return;
      }
      if (view.popup !== readPath(view.record, popupPath)) writePath(scratch, popupPath, view.popup);
      if (view.mode !== 'actions' || unchangedActions(view)) return;
      var value = view.actions.length ? (view.actions.length === 1 && !Array.isArray(view.raw) ? view.actions[0] : view.actions) : undefined;
      writePath(scratch, actionsPath, value);
    }
  });`;
