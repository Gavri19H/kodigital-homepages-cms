import { L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import type { DynInspectorGroup } from "../slots";

function html(): string {
  return `
    <div data-l2="only-this-rows"></div>
    <template>
      <label class="form-label"><input type="checkbox" data-l2="only-this" data-value=""> "<span></span>" clears the others</label>
    </template>`;
}

const script = `
  function populate(node, root) {
    var saved = node.props && node.props.dyn && node.props.dyn.only_this;
    var values = saved && Array.isArray(saved.values) ? saved.values : [];
    var rows = root.querySelector('[data-l2="only-this-rows"]');
    var sample = root.querySelector('template').content.querySelector('label');
    rows.textContent = '';
    (node.choices || []).forEach(function (choice) {
      var value = String(choice.value);
      var row = sample.cloneNode(true);
      var input = row.querySelector('input');
      input.setAttribute('data-value', value);
      input.checked = values.indexOf(value) !== -1;
      row.querySelector('span').textContent = choice.label;
      rows.appendChild(row);
    });
  }

  function collect(node, root) {
    var choices = (node.choices || []).map(function (choice) { return String(choice.value); });
    var values = [];
    root.querySelectorAll('[data-l2="only-this"]').forEach(function (input) {
      var value = input.getAttribute('data-value');
      if (input.checked && choices.indexOf(value) !== -1 && values.indexOf(value) === -1) { values.push(value); }
    });
    if (values.length) {
      node.props = node.props || {};
      node.props.dyn = node.props.dyn || {};
      node.props.dyn.only_this = { values: values };
    } else if (node.props && node.props.dyn) {
      delete node.props.dyn.only_this;
    }
  }

  window.__LG_STUDIO_DYN__.group(${JSON.stringify(L2_KEYS.onlyThis)}, { populate: populate, collect: collect });`;

export const groups: DynInspectorGroup[] = [{
  lane: "l2",
  key: L2_KEYS.onlyThis,
  target: { kind: "component", forTypes: ["MultiChoiceCardGroup"] },
  tab: "content",
  title: "Only this answer",
  html,
  script,
}];
