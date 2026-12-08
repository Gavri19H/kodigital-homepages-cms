import { SUBTITLE_TYPES } from "../../../../public/leadgen/dynamic/l2/choice-look";
import { L2_LABEL_TYPES } from "../../../../public/leadgen/dynamic/l2/shared/answer-label";
import { CHOICE_LOOK_KEY } from "../../../../public/leadgen/dynamic/l2/shared/choice-look-css";
import { L2_CHOICE_TYPES } from "../../../../public/leadgen/dynamic/l2/shared/types";
import type { DynInspectorGroup } from "../slots";

function html(): string {
  return `
    <label class="form-label">Question label
      <select class="form-select" data-l2="look-label">
        <option value="">Show above the answers</option>
        <option value="hidden">Hide on the page (screen readers still read it)</option>
      </select>
    </label>
    <label class="form-label" data-l2="look-phone-cols-field">Columns on phones
      <select class="form-select" data-l2="look-phone-cols">
        <option value="">Theme default</option>
        <option value="1">1</option>
        <option value="2">2</option>
      </select>
    </label>
    <label class="form-label" data-l2="look-subtitles-field"><input type="checkbox" data-l2="look-subtitles"> Show each answer's subtitle under its label</label>`;
}

const script = `
  var SUBTITLE_TYPES = ${JSON.stringify(SUBTITLE_TYPES)};
  var CHOICE_TYPES = ${JSON.stringify(L2_CHOICE_TYPES)};

  function control(root, name) {
    return root.querySelector('[data-l2="look-' + name + '"]');
  }

  function populate(node, root) {
    var saved = node.props && node.props.dyn && node.props.dyn.choice_look || {};
    var subtitles = SUBTITLE_TYPES.indexOf(node.type) !== -1;
    var choice = CHOICE_TYPES.indexOf(node.type) !== -1;
    control(root, 'label').value = saved.label === 'hidden' ? 'hidden' : '';
    control(root, 'phone-cols-field').hidden = !choice;
    control(root, 'phone-cols').value = choice && (saved.phone_cols === 1 || saved.phone_cols === 2) ? String(saved.phone_cols) : '';
    control(root, 'subtitles-field').hidden = !subtitles;
    control(root, 'subtitles').checked = subtitles && saved.subtitles === true;
  }

  function collect(node, root) {
    var look = {};
    if (control(root, 'label').value === 'hidden') { look.label = 'hidden'; }
    var cols = control(root, 'phone-cols').value;
    if (CHOICE_TYPES.indexOf(node.type) !== -1 && (cols === '1' || cols === '2')) { look.phone_cols = Number(cols); }
    if (SUBTITLE_TYPES.indexOf(node.type) !== -1 && control(root, 'subtitles').checked) { look.subtitles = true; }
    if (Object.keys(look).length) {
      node.props = node.props || {};
      node.props.dyn = node.props.dyn || {};
      node.props.dyn.choice_look = look;
    } else if (node.props && node.props.dyn) {
      delete node.props.dyn.choice_look;
    }
  }

  window.__LG_STUDIO_DYN__.group(${JSON.stringify(CHOICE_LOOK_KEY)}, { populate: populate, collect: collect });`;

export const groups: DynInspectorGroup[] = [{
  lane: "l2",
  key: CHOICE_LOOK_KEY,
  target: { kind: "component", forTypes: L2_LABEL_TYPES },
  tab: "style",
  title: "Answer layout",
  html,
  script,
}];
