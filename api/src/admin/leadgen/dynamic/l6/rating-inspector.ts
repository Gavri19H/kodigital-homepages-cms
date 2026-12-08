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

export const ratingInspector: DynInspectorGroup = {
  lane: "l6", key: "l6_rating", target: { kind: "component", forTypes: ["Rating"] }, tab: "content", title: "Rating",
  html() {
    return `${select("stars", "Stars", RATING_STARS.map(n => [String(n), String(n)] as const))}
    ${select("colour", "Colour", [["success", "Theme success colour"], ["accent", "Theme accent colour"]])}
    ${select("show", "Show", [["stars", "Stars"], ["stars_avatar", "Avatar and stars"], ["avatar", "Avatar only"]])}
    <div class="form-group" data-l6-rating-avatar hidden>
      <label class="form-label" for="${id}-letter">Avatar letter</label>
      <input type="text" class="form-input" id="${id}-letter" maxlength="2" autocomplete="off">
      <label class="form-help" for="${id}-var">or the first letter of a variable</label>
      <div class="lg-l6-actions">
        <input type="text" class="lg-l6-pick" id="${id}-var" readonly data-dyn-pick-only tabindex="-1">
        ${renderVarPickerButton(id + "-var")}
        <button type="button" class="studio-link-btn" data-l6-rating-clear hidden>Clear variable</button>
      </div>
      <span class="form-help" data-l6-rating-help role="status"></span>
    </div>`;
  },
  script: `(function () {
  'use strict';
  var token = /^\\{\\{v:(s[0-9]+)\\}\\}$/;
  function field(root, key) { return root.querySelector('#${id}-' + key); }
  function pickedRef(input) {
    var match = token.exec(input.value);
    if (!match) return undefined;
    try {
      var spans = JSON.parse(input.getAttribute('data-dyn-spans') || '{}');
      var span = spans && Object.prototype.hasOwnProperty.call(spans, match[1]) && spans[match[1]];
      return span && typeof span.var === 'string' ? span.var : undefined;
    } catch (error) { return undefined; }
  }
  function sync(root) {
    var show = field(root, 'show').value;
    var picked = pickedRef(field(root, 'var'));
    root.querySelector('[data-l6-rating-avatar]').hidden = show === 'stars';
    field(root, 'letter').disabled = !!picked;
    root.querySelector('[data-l6-rating-clear]').hidden = !picked;
    root.querySelector('[data-l6-rating-help]').textContent = picked
      ? 'Shows the first letter of the picked variable (' + picked + ').'
      : show !== 'stars' && !field(root, 'letter').value.trim() ? 'Type a letter or pick a variable for the avatar.' : '';
  }
  function bind(root) {
    if (root.l6RatingBound) return;
    root.l6RatingBound = true;
    root.querySelector('[data-l6-rating-clear]').addEventListener('click', function () {
      var picked = field(root, 'var');
      picked.value = '';
      picked.setAttribute('data-dyn-spans', '{}');
      picked.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  function populate(node, root) {
    var props = node.props || {};
    var avatar = props.avatar || {};
    field(root, 'stars').value = String(typeof props.stars === 'number' ? props.stars : ${RATING_DEFAULTS.stars});
    field(root, 'colour').value = props.colour === 'accent' ? 'accent' : 'success';
    field(root, 'show').value = props.show === 'avatar' || props.show === 'stars_avatar' ? props.show : 'stars';
    field(root, 'letter').value = typeof avatar.letter === 'string' ? avatar.letter : '';
    var picked = field(root, 'var');
    picked.value = typeof avatar.var === 'string' ? '{{v:s1}}' : '';
    picked.setAttribute('data-dyn-spans', typeof avatar.var === 'string' ? JSON.stringify({ s1: { var: avatar.var } }) : '{}');
    bind(root);
    sync(root);
  }
  function collect(node, root) {
    node.props = node.props || {};
    var props = node.props;
    props.stars = Number(field(root, 'stars').value);
    props.colour = field(root, 'colour').value;
    props.show = field(root, 'show').value;
    var ref = pickedRef(field(root, 'var'));
    var letter = field(root, 'letter').value.trim();
    if (ref) { props.avatar = { var: ref }; }
    else if (letter) { props.avatar = { letter: letter }; }
    else { delete props.avatar; }
    sync(root);
  }
  window.__LG_STUDIO_DYN__.group('l6_rating', { populate: populate, collect: collect });
}());`,
};
