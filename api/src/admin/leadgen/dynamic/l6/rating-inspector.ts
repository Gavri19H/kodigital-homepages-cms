// G-J5 Rating part: library tile and Content inspector. Every value is picked
// from a list except the avatar letter, which may be typed or picked.
import { RATING_DEFAULTS, RATING_STARS } from "../../../../public/leadgen/dynamic/l6/rating";
import type { DynInspectorGroup, DynLibraryTile } from "../slots";
import { renderVarPickerButton } from "../var-picker";

export const ratingTile: DynLibraryTile = {
  lane: "l6",
  dataName: "rating stars review avatar",
  label: "Rating",
  defaultType: "Rating",
  svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="9" height="9" rx="1.5"/><rect x="13" y="7" width="9" height="9" rx="1.5"/></svg>',
  defaultProps: { ...RATING_DEFAULTS },
};

const id = "lg-l6-rating";

function select(key: string, label: string, choices: ReadonlyArray<readonly [string, string]>): string {
  const options = choices.map(([value, text]) => `<option value="${value}">${text}</option>`).join("");
  return `<div class="form-group"><label class="form-label" for="${id}-${key}">${label}</label>
    <select class="form-input" id="${id}-${key}">${options}</select></div>`;
}

// X5: v2 = the full editor; the classic Studio keeps its bytes (slots.ts v2Script).
function ratingScript(v2: boolean): string {
  return `(function () {
  'use strict';
  var token = /^\\{\\{v:(s[0-9]+)\\}\\}$/;
  var selectKeys = ['stars', 'colour', 'show'];
  var defaults = ${JSON.stringify(RATING_DEFAULTS)};
  function field(root, key) { return root.querySelector('#${id}-' + key); }
  function valueOnly(root) { return root.getAttribute('data-insp-covers') === 'part-rating/content/value'; }
  function fillSelect(select, stored, fallback) {
    var kept = select.querySelector('[data-l6-rating-kept], [data-insp-record-option]');
    if (kept) select.removeChild(kept);
    var value = stored === undefined ? fallback : stored;
    if (typeof value === typeof fallback) {
      select.value = String(value);
      if (select.value !== '') return;
    }
    kept = select.querySelector('option').cloneNode(false);
    kept.value = '';
    kept.textContent = 'Custom (kept)';
    kept.setAttribute('disabled', '');
    kept.setAttribute('data-l6-rating-kept', '');
    if (select === stars) {
      kept.setAttribute('data-insp-record-option', '');
      kept.setAttribute('data-insp-custom-kept', '');
    }
    select.appendChild(kept);
    select.value = '';
  }
  function pickedRef(input) {
    var match = token.exec(input.value);
    if (!match) return undefined;
    try {
      var spans = JSON.parse(input.getAttribute('data-dyn-spans') || '{}');
      var span = spans && Object.prototype.hasOwnProperty.call(spans, match[1]) && spans[match[1]];
      return span && typeof span.var === 'string' ? span.var : undefined;
    } catch (error) { return undefined; }
  }
  function showPicked(root, avatar) {
    var picked = field(root, 'var');
    var ref = avatar && avatar.var;
    picked.value = typeof ref === 'string' ? '{{v:s1}}' : '';
    picked.setAttribute('data-dyn-spans', typeof ref === 'string' ? JSON.stringify({ s1: { var: ref } }) : '{}');
  }
  function canClear(node, root) {
    var show = node.props && node.props.show;
    if (!valueOnly(root) || show === undefined || show === 'stars') return true;
    // Rating requires an avatar for its two avatar looks (l6/rating.ts:72–77).
    // This picker can undo to a saved letter or picture. Only classic can type a new letter.
    var original = root.l6RatingOpened.fields.avatar.stored;
    return !!original && (typeof original.letter === 'string' || typeof original.picture === 'string');
  }
  function displayed(root) {
    var values = {};
    if (!valueOnly(root)) selectKeys.forEach(function (key) { values[key] = field(root, key).value; });
    var picked = pickedRef(field(root, 'var'));
    var letter = valueOnly(root) ? '' : field(root, 'letter').value.trim();
    values.avatar = picked ? { var: picked } : letter ? { letter: letter } : undefined;
    return values;
  }
  function same(left, right) { return JSON.stringify(left) === JSON.stringify(right); }
  function sync(node, root) {
    var show = field(root, 'show').value;
    var picked = pickedRef(field(root, 'var'));
    var only = valueOnly(root);
    var letter = field(root, 'letter').value.trim();
    var avatar = node.props ? node.props.avatar : undefined;
    var avatarFields = root.querySelector('[data-l6-rating-avatar]');
    avatarFields.hidden = !only && show === 'stars';
    avatarFields.parentNode.hidden = avatarFields.hidden && !(avatar && typeof avatar.picture === 'string');
    field(root, 'letter').disabled = !!picked;
    var clear = root.querySelector('[data-l6-rating-clear]');
    clear.hidden = !picked || !canClear(node, root);
    clear.disabled = clear.hidden;
    root.querySelector('[data-l6-rating-help]').textContent = picked
      ? 'Shows the first letter of the picked variable (' + picked + ').'
      : avatar !== undefined && (only || !letter) ? 'Custom (kept)'
      : !only && show !== 'stars' && !letter ? 'Type a letter or pick a variable for the avatar.' : '';
  }
  function bind(root) {
    if (root.l6RatingBound) return;
    root.l6RatingBound = true;
    if (valueOnly(root)) {
      selectKeys.forEach(function (key) { field(root, key).parentNode.hidden = true; });
      field(root, 'letter').hidden = true;
      root.querySelector('label[for="${id}-letter"]').hidden = true;
      root.querySelector('label[for="${id}-var"]').textContent = 'First letter of a value';
    }
    root.querySelector('[data-l6-rating-clear]').addEventListener('click', function () {
      if (this.disabled) return;
      var picked = field(root, 'var');
      picked.value = '';
      picked.setAttribute('data-dyn-spans', '{}');
      picked.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
${v2 ? `  // R5-REV-B: Look "Store badges" draws the badges from Content › Store badges; with no badge row the stars show
  // (l6/rating.ts renderRating). The V2 inspector says so under Look while Look reads Store badges.
  var STORE_BADGES_HINT = 'Store badges show the rows in Content \u203a Store badges. With no badge row, the stars show.';
  // The rows as the inspector holds them (a row added or removed and not saved yet counts).
  function hasStoreBadgeRows() {
    var inspector = window.__LG_INSPECTOR__;
    var studio = inspector && inspector.studio;
    var node = studio && typeof studio.selected === 'function' ? studio.selected() : null;
    if (!node || node.type !== 'Rating') return false;
    var record = typeof inspector.collect === 'function' ? inspector.collect(node).record : node;
    var rows = record && record.props ? record.props.store_badges : undefined;
    return Array.isArray(rows) && rows.length > 0;
  }
  function storeBadgesHint() {
    var looks = document.querySelectorAll('[data-insp-control="part-rating/style/look"]');
    Array.prototype.forEach.call(looks, function (look) {
      var hint = look.querySelector('[data-l6-rating-store-hint]');
      if (!hint) {
        hint = document.createElement('p');
        hint.className = 'form-help';
        hint.setAttribute('data-l6-rating-store-hint', '');
        hint.setAttribute('role', 'status');
        hint.textContent = STORE_BADGES_HINT;
        // appendChild (the hidden source tag stays a sibling): the mini DOM the classic-Studio guards drive has no insertBefore.
        look.appendChild(hint);
      }
      var picked = look.querySelector('[data-insp-option="Store badges"]');
      // R5-REV-D: the hint is for a part with no badge row; once Content › Store badges has a row it says nothing.
      hint.hidden = !picked || picked.getAttribute('aria-pressed') !== 'true' || hasStoreBadgeRows();
    });
  }
  var hintListening = false;
  function listenForLook() {
    var inspector = window.__LG_INSPECTOR__;
    if (hintListening || !inspector || typeof inspector.on !== 'function') return;
    hintListening = true;
    inspector.on('changes', storeBadgesHint);
    inspector.on('populate', storeBadgesHint);
    // A Look pick that leaves the change list as it was publishes nothing; the press itself is already drawn.
    document.addEventListener('click', function (event) {
      if (event.target && event.target.closest && event.target.closest('[data-insp-control="part-rating/style/look"]')) storeBadgesHint();
    });
  }
` : ""}  function populate(node, root) {
${v2 ? "    listenForLook();\n    findStars();\n" : ""}    var props = node.props || {};
    var avatar = props.avatar || {};
    if (valueOnly(root)) {
      if (stars) fillSelect(stars, props.stars, defaults.stars);
    } else selectKeys.forEach(function (key) { fillSelect(field(root, key), props[key], defaults[key]); });
    field(root, 'letter').value = typeof avatar.letter === 'string' ? avatar.letter : '';
    showPicked(root, avatar);
    var previous = root.l6RatingOpened;
    var opened = { node: node, fields: {} };
    var values = displayed(root);
    Object.keys(values).forEach(function (key) {
      var prior = previous && previous.node === node && previous.fields[key];
      // Repainting this draft keeps its original value available if an edit is undone.
      opened.fields[key] = prior && prior.edited && same(props[key], prior.written)
        ? prior : { shown: values[key], stored: props[key] };
    });
    root.l6RatingOpened = opened;
    bind(root);
    sync(node, root);
  }
  function collect(node, root) {
    var values = displayed(root);
    Object.keys(values).forEach(function (key) {
      var opened = root.l6RatingOpened.fields[key];
      var value = values[key];
      if (key === 'avatar' && value === undefined && !canClear(node, root)) {
        showPicked(root, node.props && node.props.avatar);
        return;
      }
      if (same(value, opened.shown)) {
        if (!opened.edited) return;
        value = opened.stored;
      } else {
        if (value === '') return;
        opened.edited = true;
        if (key === 'stars') value = Number(value);
      }
      opened.written = value;
      var props = node.props || {};
      if (same(props[key], value)) return;
      if (value === undefined) {
        opened.order = Object.keys(props);
        delete props[key];
      } else {
        var restoring = opened.order && !Object.prototype.hasOwnProperty.call(props, key);
        props[key] = value;
        if (restoring) {
          // Preserve the stored key position and sibling identities, as in inspector/engine.ts put().
          var position = opened.order.indexOf(key);
          var following = false;
          Object.keys(props).forEach(function (sibling) {
            if (sibling === key) return;
            var at = opened.order.indexOf(sibling);
            if (at > position || at === -1) following = true;
            if (following) {
              var descriptor = Object.getOwnPropertyDescriptor(props, sibling);
              delete props[sibling];
              Object.defineProperty(props, sibling, descriptor);
            }
          });
        }
        node.props = props;
      }
    });
    sync(node, root);
  }
  // The catalogue Stars select draws its choices from the Rating validator.
${v2 ? `  // The page keeps a part's fields packed until its panel first opens, so the select is looked up from populate.
  var stars;
  function findStars() {
  if (stars) return;
  stars =` : "  var stars ="} typeof document !== 'undefined' && document.querySelector &&
    document.querySelector('[data-insp-control="part-rating/content/stars"] select[data-insp-input]');
  if (stars) {
    var selected = stars.value;
    ${JSON.stringify(RATING_STARS)}.forEach(function (number) {
      var value = String(number);
      var option = stars.querySelector('option[value="' + value + '"]') || document.createElement('option');
      option.value = value;
      option.textContent = value;
${v2 ? "      option.removeAttribute('data-insp-record-option');\n" : ""}      stars.appendChild(option);
    });
    stars.setAttribute('data-insp-fixed-options', '');
    // This slot paints typed Stars after the scalar. The generic select would coerce a stored string or null.
    stars.removeAttribute('data-insp-unmapped-path');
    stars.value = selected || String(defaults.stars);
  }
${v2 ? "  }\n" : ""}  window.__LG_STUDIO_DYN__.group('l6_rating', { populate: populate, collect: collect });
${v2 ? "  listenForLook();\n" : ""}}());`;
}

export const ratingInspector: DynInspectorGroup = {
  lane: "l6", key: "l6_rating", target: { kind: "component", forTypes: ["Rating"] }, tab: "content", title: "Rating",
  html() {
    return `${select("stars", "Stars", RATING_STARS.map(n => [String(n), String(n)] as const))}
    ${select("colour", "Colour", [["success", "Theme success colour"], ["accent", "Theme accent colour"]])}
    ${select("show", "Show", [["stars", "Stars"], ["stars_avatar", "Avatar and stars"], ["avatar", "Avatar only"]])}
    <div class="form-group" hidden>
      <div data-l6-rating-avatar>
        <label class="form-label" for="${id}-letter">Avatar letter</label>
        <input type="text" class="form-input" id="${id}-letter" maxlength="2" autocomplete="off">
        <label class="form-help" for="${id}-var">or the first letter of a variable</label>
        <div class="lg-l6-actions">
          <input type="text" class="lg-l6-pick" id="${id}-var" readonly data-dyn-pick-only tabindex="-1">
          ${renderVarPickerButton(id + "-var")}
          <button type="button" class="studio-link-btn" data-l6-rating-clear hidden>Clear variable</button>
        </div>
      </div>
      <span class="form-help" data-l6-rating-help role="status"></span>
    </div>
    <style>[data-insp-covers="part-rating/content/value"] [data-dyn-var-clear]{display:none!important}</style>`;
  },
  script: ratingScript(false),
  v2Script: ratingScript(true),
};
