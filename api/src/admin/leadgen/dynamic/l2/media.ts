import { SIGNAL_ICONS } from "../../../../public/leadgen/dynamic/l2/shared/signal";
import { LEADGEN_ICONS } from "../../../../public/leadgen/components/icons.generated";
import { L2_CHOICE_TYPES, L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { MEDIA_PENDING_REF } from "../../../../public/view-models/media-url";
import { escapeHtml } from "../../../templates/layout";
import type { DynInspectorGroup } from "../slots";

function html(): string {
  const icons = Object.keys(LEADGEN_ICONS).filter(name => name !== "none").map(name => {
    const label = (name.charAt(0).toUpperCase() + name.slice(1)).replace(/-/g, " ");
    return `<option value="${escapeHtml(name)}">${escapeHtml(label)}</option>`;
  }).join("");
  return `
    <fieldset class="form-group lg-inspector-conditional">
      <legend class="form-label">Place</legend>
      ${["Left", "Right", "Top", "Background"].map(place =>
        `<label><input type="radio" name="l2-media-place" data-l2="media-place" value="${place.toLowerCase()}"> ${place}</label>`
      ).join("\n      ")}
    </fieldset>
    <label class="form-label">Size
      <select class="form-select" data-l2="media-size">
        <option value="s">Small</option><option value="m" selected>Medium</option>
        <option value="l">Large</option><option value="xl">Extra large</option>
      </select>
    </label>
    <label class="form-label"><input type="checkbox" data-l2="media-bleed"> Picture reaches the card edge</label>
    <p class="form-help" data-l2="media-note" hidden>These cards use the emoji, icon or picture set in Answers.</p>
    <div data-l2="media-rows"></div>
    <template data-l2="media-template">
      <div class="lg-inspector-field" data-l2="media-row" data-value="">
        <label class="form-label"><span data-l2="media-label"></span>
          <select class="form-select" data-l2="media-kind">
            <option value="">None</option><option value="emoji">Emoji</option>
            <option value="icon">Icon</option><option value="picture">Picture</option>
          </select>
        </label>
        <div data-media-fields="emoji" hidden>
          <label class="form-label">Emoji<input type="text" class="form-input" data-l2="media-emoji"></label>
          <div class="lg-choice-emoji-palette" data-l2="media-palette">
            <template><button type="button" class="lg-choice-emoji-btn"></button></template>
          </div>
        </div>
        <label class="form-label" data-media-fields="icon" hidden>Icon
          <select class="form-select" data-l2="media-icon">${icons}</select>
        </label>
        <div data-media-fields="picture" hidden>
          <div class="lg-choice-image-row">
            <input type="hidden" data-l2="media-key">
            <img class="lg-choice-thumb" data-l2="media-preview" alt="" hidden>
            <button type="button" class="btn btn-sm btn-outline" data-l2="media-pick">Choose picture</button>
          </div>
          <label class="form-label">Describe the picture<input type="text" class="form-input" data-l2="media-alt" aria-required="true"></label>
        </div>
      </div>
    </template>`;
}

// The studio scopes each group's script inside its island. Only read the
// palette when populating, after the island has initialized it.
// The picture-answer row starts at Large. Use the same fallback on read
// and collect so choosing Medium is an edit and opening the part isn't.
const defaultSize = (v2: boolean) => v2 ? "(node.type === 'ImageCardAnswerGrid' ? 'l' : 'm')" : "'m'";
// X5: v2 = the full editor; the classic Studio keeps its bytes (slots.ts v2Script).
const scriptFor = (v2: boolean) => String.raw`
  function control(root, name) {
    return root.querySelector('[data-l2="media-' + name + '"]');
  }

  function usesCardMedia(node) {
    return node.type === 'IconCardAnswerGrid' || node.type === 'ImageCardAnswerGrid';
  }

  function notifyInput(input) {
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function selectStored(select, value) {
    var old = select.querySelector('[data-media-custom]');
    if (old) { select.removeChild(old); }
    select.value = value;
    if (value && select.value !== value) {
      var option = select.querySelector('option').cloneNode(false);
      option.value = value;
      option.textContent = 'Custom (kept)';
      option.disabled = true;
      option.setAttribute('data-media-custom', '');
      select.appendChild(option);
      select.value = value;
    }
  }

  function fillRow(row, choice, item) {
    row.setAttribute('data-value', String(choice.value));
    control(row, 'label').textContent = choice.label || 'Answer';
    var kind = control(row, 'kind');
    selectStored(kind, item.kind || '');
    function showKind() {
      row.querySelectorAll('[data-media-fields]').forEach(function (fields) {
        fields.hidden = fields.getAttribute('data-media-fields') !== kind.value;
      });
    }
    showKind();
    kind.addEventListener('change', showKind);

    var emoji = control(row, 'emoji');
    emoji.value = item.emoji || '';
    var palette = control(row, 'palette');
    var sample = palette.querySelector('template').content.querySelector('button');
    CHOICE_EMOJI_PALETTE.forEach(function (glyph) {
      var button = sample.cloneNode(false);
      button.textContent = glyph;
      button.addEventListener('click', function () {
        emoji.value = glyph;
        notifyInput(emoji);
      });
      palette.appendChild(button);
    });
    if (item.icon) { selectStored(control(row, 'icon'), item.icon); }

    var key = control(row, 'key');
    key.value = item.media || '';
    control(row, 'alt').value = item.alt || '';
    function showPreview() {
      var img = control(row, 'preview');
      var ref = key.value.trim();
      img.hidden = !ref || ref === ${JSON.stringify(MEDIA_PENDING_REF)};
      if (img.hidden) { img.removeAttribute('src'); return; }
      img.setAttribute('src', /^(?:\/|https?:\/\/|data:)/.test(ref) ? ref : '/media/' + ref);
    }
    showPreview();
    control(row, 'pick').addEventListener('click', function () {
      openMediaPicker({ input: key, onpick: function () {
        showPreview();
        notifyInput(key);
      } });
    });
  }

  // New editor only (WC-3): this editor sits in the catalogue's Place row. The Size chips and the
  // edge switch drawn in their own covered rows drive the select and checkbox hidden here.
  function catalogueRows(root) {
    var host = root.closest && root.closest('[data-insp-control]');
    var panel = host && root.closest('[data-insp-entry]');
    if (!panel || root.mediaRows) { return root.mediaRows || null; }
    var size = control(root, 'size');
    var bleed = control(root, 'bleed');
${v2 ? `    // Hidden inspector entries share one form. A choice in one must not clear another's radio.
    root.querySelectorAll('[data-l2="media-place"]').forEach(function (radio) {
      radio.name = host.getAttribute('data-insp-control');
    });
    var picker = control(control(root, 'template').content, 'icon');
    ${JSON.stringify(SIGNAL_ICONS)}.forEach(function (icon) {
      var option = document.createElement('option');
      option.value = icon.value; option.textContent = icon.label; picker.appendChild(option);
    });
` : ""}    var rows = root.mediaRows = { chips: [], edge: null };
    size.closest('label').hidden = true;
    bleed.closest('label').hidden = true;
    panel.querySelectorAll('[data-insp-covered-by="' + host.getAttribute('data-insp-control') + '"]').forEach(function (row) {
      var type = row.getAttribute('data-insp-type');
      if (type === 'chips') {
        rows.chips = Array.prototype.slice.call(row.querySelectorAll('[data-insp-option]'));
        rows.chips.forEach(function (chip, index) {
          chip.addEventListener('click', function () { size.value = size.querySelectorAll('option')[index].value; });
        });
      } else if (type === 'toggle') {
        rows.edge = row.querySelector('input[type="checkbox"]');
        ['click', 'change'].forEach(function (type) {
          rows.edge.addEventListener(type, function () { bleed.checked = rows.edge.checked; });
        });
      }
    });
    return rows;
  }

  function paintCatalogueRows(root) {
    var rows = catalogueRows(root);
    if (!rows) { return; }
    var size = control(root, 'size');
    var sizes = size.querySelectorAll('option');
    rows.chips.forEach(function (chip, index) {
      chip.setAttribute('aria-pressed', String(!!sizes[index] && sizes[index].value === size.value));
    });
    if (rows.edge) { rows.edge.checked = control(root, 'bleed').checked; }
  }

  function populate(node, root) {
    // Removing a focused, edited field fires its change event. Commit that
    // edit to the previous answer group before these controls are reused.
    var active = root.ownerDocument && root.ownerDocument.activeElement;
    if (active && root.contains(active)) { active.blur(); }
    var saved = (node.props && node.props.dyn && node.props.dyn.answer_media) || {};
    var nativeMedia = usesCardMedia(node);
    // An existing card grid has its own layout until a place is chosen.
    // In particular, explicitly placing its native media on the left is an edit.
    var place = saved.place || (nativeMedia ? '' : 'left');
    var custom = root.querySelector('[data-media-custom-place]');
    if (custom) { custom.parentNode.removeChild(custom); }
    if (place && ['left', 'right', 'top', 'background'].indexOf(place) < 0) {
      var first = control(root, 'place');
      var label = first.parentNode.cloneNode(false);
      var radio = first.cloneNode(false);
      radio.value = place;
      radio.disabled = true;
      label.setAttribute('data-media-custom-place', '');
      label.textContent = 'Custom (kept)';
      label.appendChild(radio);
      first.parentNode.parentNode.appendChild(label);
    }
    root.querySelectorAll('[data-l2="media-place"]').forEach(function (radio) {
      radio.checked = radio.value === place;
      radio.removeAttribute('data-implicit-place');
    });
    selectStored(control(root, 'size'), saved.size || ${defaultSize(v2)});
    control(root, 'bleed').checked = saved.bleed === true;
    control(root, 'note').hidden = !nativeMedia;
    paintCatalogueRows(root);
    var rows = control(root, 'rows');
    rows.textContent = '';
    rows.hidden = nativeMedia;
${v2 ? "    showLeft(node, root, saved.items);\n" : ""}    if (nativeMedia) { return; }
    var template = control(root, 'template').content.querySelector('[data-l2="media-row"]');
    (node.choices || []).forEach(function (choice) {
      var value = String(choice.value);
      var item = saved.items && Object.prototype.hasOwnProperty.call(saved.items, value) ? saved.items[value] : null;
      var row = template.cloneNode(true);
      fillRow(row, choice, item || {});
      rows.appendChild(row);
    });
  }

  function readItem(row, previous) {
    var kind = control(row, 'kind').value;
    if (kind === 'picture') {
      var key = control(row, 'key').value;
      var alt = control(row, 'alt').value;
      return key || alt.trim() ? { kind: kind, media: key, alt: alt } : null;
    }
    if (kind === 'emoji' || kind === 'icon') {
      var value = control(row, kind).value;
      if (value.trim()) {
        var item = { kind: kind };
        item[kind] = value;
        return item;
      }
    }
    // An unfamiliar kind has no editable detail fields in this panel.
    return previous && kind === (previous.kind || '') && kind !== 'emoji' && kind !== 'icon' ? previous : null;
  }

${v2 ? String.raw`  // W2-I: the new editor does not repopulate this group when the Answers table
  // renames a saved value, so its rows can still carry the values drawn at
  // selection (e.g. option_1 after the answer became "yes"). Re-key a stale row
  // to the answer now at its position, add rows for new answers, and drop the
  // rest, keeping each row's controls exactly as the operator left them.
  function syncRows(node, root) {
    var rows = control(root, 'rows');
    var current = Array.prototype.slice.call(root.querySelectorAll('[data-l2="media-row"]'));
    var choices = node.choices || [];
    var values = choices.map(function (choice) { return String(choice.value); });
    var stale = current.some(function (row, i) { return row.getAttribute('data-value') !== values[i]; });
    if (!stale && current.length === values.length) { return; }
    var byValue = Object.create(null);
    current.forEach(function (row) {
      var value = row.getAttribute('data-value');
      if (values.indexOf(value) !== -1) { byValue[value] = row; }
    });
    var template = control(root, 'template').content.querySelector('[data-l2="media-row"]');
    var next = choices.map(function (choice, i) {
      var value = values[i];
      var row = byValue[value];
      var old = current[i];
      if (!row && old && values.indexOf(old.getAttribute('data-value')) === -1) {
        row = old;
        row.setAttribute('data-value', value);
      }
      if (row) {
        control(row, 'label').textContent = choice.label || 'Answer';
        return row;
      }
      row = template.cloneNode(true);
      fillRow(row, choice, {});
      return row;
    });
    current.forEach(function (row) { if (next.indexOf(row) === -1 && row.parentNode) { row.parentNode.removeChild(row); } });
    next.forEach(function (row) { rows.appendChild(row); });
  }

  // A picture kept for an answer that is gone blocks saving; Checks' Fix leads here.
  function leftValues(node, items) {
    if (!Array.isArray(node.choices)) { return []; }
    return Object.keys(items || {}).filter(function (value) {
      return !node.choices.some(function (choice) { return String(choice.value) === value; });
    });
  }
  function showLeft(node, root, items) {
    var old = root.querySelector('[data-media-left]');
    if (old) { old.parentNode.removeChild(old); }
    var left = leftValues(node, items);
    if (!left.length) { return; }
    var line = document.createElement('p');
    line.className = 'form-help';
    line.setAttribute('data-media-left', '');
    line.textContent = 'Kept for an answer that is gone: “' + left.join('”, “') + '”. ';
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-sm btn-outline';
    button.textContent = 'Remove';
    button.addEventListener('click', function () {
      line.setAttribute('data-media-left', 'remove');
      notifyInput(control(root, 'size'));
      if (line.parentNode) { line.parentNode.removeChild(line); }
    });
    line.appendChild(button);
    var rows = control(root, 'rows');
    rows.parentNode.insertBefore(line, rows);
  }

` : ""}  function collectItems(node, root, media) {
${v2 ? "    syncRows(node, root);\n" : ""}    var items = media.items || Object.create(null);
    var kept = Object.create(null);
    // The Answers editor can remove an answer before this block repopulates.
    var values = (node.choices || []).map(function (choice) { return String(choice.value); });
    root.querySelectorAll('[data-l2="media-row"]').forEach(function (row) {
      var value = row.getAttribute('data-value');
      if (values.indexOf(value) === -1) { return; }
      var previous = Object.prototype.hasOwnProperty.call(items, value) ? items[value] : null;
      var item = readItem(row, previous);
      if (!item) { return; }
      kept[value] = true;
      if (previous && item !== previous) {
        if (previous.kind !== item.kind) {
          ['emoji', 'icon', 'media', 'alt'].forEach(function (key) { delete previous[key]; });
        }
        Object.assign(previous, item);
      } else if (!previous) {
        Object.defineProperty(items, value, { value: item, writable: true, enumerable: true, configurable: true });
      }
    });
    Object.keys(items).forEach(function (value) { if (!kept[value]) delete items[value]; });
    return Object.keys(items).length ? items : null;
  }

  function collect(node, root) {
    var left = root.querySelector('[data-l2="media-place"][value="left"]');
    var place = '';
    root.querySelectorAll('[data-l2="media-place"]').forEach(function (radio) {
      if (radio.checked) { place = radio.value; }
    });
    if (!left.checked) { left.removeAttribute('data-implicit-place'); }
    var size = control(root, 'size').value;
    var bleed = control(root, 'bleed').checked;
    var media = node.props && node.props.dyn && node.props.dyn.answer_media || {};
    var nativeMedia = usesCardMedia(node);
${v2 ? `    if (media.items && root.querySelector('[data-media-left="remove"]')) {
      leftValues(node, media.items).forEach(function (value) { delete media.items[value]; });
      if (!Object.keys(media.items).length) { delete media.items; }
    }
` : ""}    var items = nativeMedia ? null : collectItems(node, root, media);
    if (!nativeMedia && !items) { delete media.items; }
    // With a tile size, place and size may each be absent. Displaying a
    // default while editing an item must not materialize either layout field.
    if (${v2 ? "(media.tile_size !== undefined || media.tile_width !== undefined || media.tile_height !== undefined)" : "media.tile_size !== undefined"} && place === (media.place || (nativeMedia ? '' : 'left')) &&
        size === (media.size || ${defaultSize(v2)}) && bleed === (media.bleed === true)) {
      if (items) { media.items = items; }
      return;
    }
    var placed = place !== '' && (place !== 'left' || (nativeMedia && !left.hasAttribute('data-implicit-place')));
${v2 ? `    if (node.type === 'ButtonAnswerGroup' && (node.choices || []).some(function (c) { return c.icon || c.emoji; })) {
      placed = placed || place === 'left' && !!media.place;
    }
` : ""}    if (!items && !placed && size === ${defaultSize(v2)} && !bleed) {
      if (nativeMedia) {
        left.checked = false;
        left.removeAttribute('data-implicit-place');
      }
      delete media.place;
      delete media.size;
      delete media.bleed;
      if (!Object.keys(media).length && node.props && node.props.dyn) { delete node.props.dyn.answer_media; }
      return;
    }
${v2 ? `    var look = node.props && node.props.dyn && node.props.dyn.choice_look;
    if (!place && look && look.look === 'picture_right') { place = 'right'; }
` : ""}    if (!place) {
      // Undoing a size- or bleed-only edit also releases its default placement.
      place = 'left';
      left.checked = true;
      left.setAttribute('data-implicit-place', '');
    }
    media.place = place;
    media.size = size;
    if (bleed) { media.bleed = true; } else { delete media.bleed; }
    if (items) { media.items = items; }
    node.props = node.props || {};
    node.props.dyn = node.props.dyn || {};
    node.props.dyn.answer_media = media;
  }

  window.__LG_STUDIO_DYN__.group(${JSON.stringify(L2_KEYS.media)}, { populate: populate, collect: collect });`;

export const groups: DynInspectorGroup[] = [{
  lane: "l2",
  key: L2_KEYS.media,
  target: { kind: "component", forTypes: L2_CHOICE_TYPES },
  tab: "content",
  title: "Answer media",
  html,
  script: scriptFor(false),
  v2Script: scriptFor(true),
}];
