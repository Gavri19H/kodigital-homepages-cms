import { escapeHtml } from "../../templates/layout";
import { dynComponents } from "../../../public/leadgen/dynamic/registry";
import { dynGroupScript, dynInspectorGroups, dynLibraryTiles, type DynInspectorGroup } from "./slots";
import type { DynLibraryTile } from "./slots";
import { ADD_PART_TYPES, searchParts } from "../studio/add-part";

// classic = the flag-off Studio palette (slots.ts classicDefaultProps).
export function studioDynLibraryGroups(classic = false) {
  const tiles = dynLibraryTiles().map(tile => classic && tile.classicDefaultProps !== undefined
    ? { ...tile, defaultProps: tile.classicDefaultProps } : tile);
  return tiles.length ? [{
    key: "dynamic", label: "Dynamic", defaultOpen: false,
    subcopy: "Animations, visuals, checkout and more — styled by the theme", tiles,
  }] : [];
}

export function studioDynTilesByGroup(): Record<string, DynLibraryTile[]> {
  const groups: Record<string, DynLibraryTile[]> = {};
  for (const { group } of searchParts("")) groups[group] ??= [];
  for (const tile of dynLibraryTiles()) {
    const entry = searchParts(tile.label).find(({ entryId }) => ADD_PART_TYPES[entryId]?.type === tile.defaultType);
    if (entry) groups[entry.group]!.push(tile);
  }
  return groups;
}

// The live issues list and selection header read the same metadata as the
// built-in tiles. Only advertise a new type when its part is also registered.
export function studioDynTileMeta() {
  const labels = new Map(dynLibraryTiles().map(tile => [tile.defaultType, tile.label]));
  return Object.fromEntries(dynComponents().filter(part => labels.has(part.type)).map(({ type, catalog }) => [type, {
    label: labels.get(type), scope: catalog.scope, produces: catalog.produces,
    question: catalog.category === "question", question_group: catalog.category === "question_group",
    layout: catalog.category === "layout",
  }]));
}

// I-F3: a lane that edits ContinueButton options (an action, stick) can turn
// a second plain Continue — hidden from visitors by the single-control rule —
// into a visible button. Only then does the Studio canvas paint those hidden
// buttons (faded, labelled) and list them as issues, so the operator can
// select and finish one. No such lane → the Studio is byte-identical.
export function studioDynEditsButtons(): boolean {
  return dynInspectorGroups().some(({ target }) =>
    target.kind === "component" && target.forTypes !== "*" && target.forTypes.includes("ContinueButton"));
}

// The three Section condition editors share refFieldInfo and buildConditional.
// Keep the provider's display labels and its typed comparison values together.
const DYN_RULE_INFO = `    var choices = field.choices || [];
    if (field.stored_choices && field.stored_choices.length) {
      choices = field.stored_choices.map(function (choice) { return { value: choice.stored, label: choice.label }; });
    }
    var numeric = choices.length ? choices.every(function (choice) { return typeof choice.value === 'number'; })
      : field.input === 'date' || field.input === 'time' || field.value_type === 'number';
    dynRuleInfo[field.internal_field] = { label: field.label, type: numeric ? 'number' : 'string', choices: choices.length ? choices : null };
`;

export const STUDIO_DYN_RULE_FIELDS = `
  var dynRuleQuote = document.querySelector('#lg-section-editor[data-lg-quote-id]');
  var dynRuleQuoteParam = dynRuleQuote ? 'quote_id=' + encodeURIComponent(dynRuleQuote.getAttribute('data-lg-quote-id')) : '';
  var dynRuleInfo = Object.create(null);
  studioMeta.dyn_rule_fields.forEach(function (field) {
${DYN_RULE_INFO}  });

  function appendDynRuleFields(select, emptyHint) {
    var group = document.createElement('optgroup');
    group.setAttribute('label', 'Dynamic');
    Object.keys(dynRuleInfo).forEach(function (id) { appendOption(group, id, dynRuleInfo[id].label); });
    select.appendChild(group);
    select.hidden = false;
    if (emptyHint) { emptyHint.hidden = true; }
  }

  function dynTypedCondition(cond) {
    var info = dynRuleInfo[cond.when];
    if (!info || !info.choices) { return cond; }
    function storedValue(raw) {
      for (var i = 0; i < info.choices.length; i++) {
        var value = info.choices[i].value;
        if (String(value) === String(raw)) { return value; }
      }
      return raw;
    }
    if (cond.values) { cond.values = cond.values.map(storedValue); }
    else if ('value' in cond) { cond.value = storedValue(cond.value); }
    return cond;
  }`;

// The section editor's own Funnel list: the rules follow the funnel chosen there. A rule the section already has stays
// named and offered, whichever funnel is chosen.
export const STUDIO_DYN_RULE_FUNNEL = `
  var dynRuleEditor = document.getElementById('lg-section-editor');
  var dynRulePage = { quote_id: dynRuleQuote && dynRuleQuote.getAttribute('data-lg-quote-id'), fields: studioMeta.dyn_rule_fields, fill_fields: studioMeta.maps_fill_fields };
  var dynRuleShown = String(dynRulePage.quote_id || '');
  var dynRuleTicket = 0;
  function showDynRules(reply) {
    var before = dynRuleInfo, used = JSON.stringify(state.content);
    dynRuleShown = String(reply.quote_id || '');
    dynRuleInfo = Object.create(null);
    reply.fields.forEach(function (field) {
${DYN_RULE_INFO}    });
    var kept = Object.keys(before).filter(function (id) { return !dynRuleInfo[id] && used.indexOf(JSON.stringify(id)) !== -1; });
    kept.forEach(function (id) { dynRuleInfo[id] = before[id]; });
    studioMeta.dyn_rule_fields = reply.fields.concat(studioMeta.dyn_rule_fields.filter(function (field) { return kept.indexOf(field.internal_field) !== -1; }));
    studioMeta.maps_fill_fields = reply.fill_fields;
    window.__LG_INSPECTOR__.ruleFields = studioMeta.dyn_rule_fields;
    // An editor opened from a funnel keeps that funnel for everything else.
    if (!document.querySelector('[data-insp-root][data-insp-quote-id]')) {
      if (reply.quote_id) { dynRuleEditor.setAttribute('data-lg-quote-id', String(reply.quote_id)); }
      else { dynRuleEditor.removeAttribute('data-lg-quote-id'); }
    }
    populateInspector(false);
  }
  window.__LG_INSPECTOR__.studio.ruleFunnel = function (quote) {
    var ticket = ++dynRuleTicket, id = quote ? String(quote.id) : '';
    if (!id || id === String(dynRulePage.quote_id || '')) {
      if (dynRuleShown !== String(dynRulePage.quote_id || '')) { showDynRules(dynRulePage); }
      return;
    }
    if (id === dynRuleShown) { return; }
    fetch('/api/admin/leadgen/quotes/' + encodeURIComponent(id) + '/show-when-fields', { credentials: 'same-origin' }).then(function (reply) {
      if (!reply.ok) { throw new Error('HTTP ' + reply.status); }
      return reply.json();
    }).then(function (body) { if (ticket === dynRuleTicket) { showDynRules(body); } })
      .catch(function () {
        var error = document.getElementById('lg-section-error');
        if (ticket !== dynRuleTicket || !error) { return; }
        error.textContent = 'Could not load the rule choices of this funnel. Reload the page to try again.';
        error.hidden = false;
      });
  };`;

// The public part wrapper identifies its mount by id. The Studio canvas
// selects by authored question_id, including when a part supplies its own id.
export const STUDIO_DYN_CANVAS_TARGETS = `
  function bindDynCanvasTargets(region) {
    var dynHosts = region.querySelectorAll('[data-lg-dyn][data-lg-dyn-id]');
    if (dynHosts.length) {
      var dynNodes = new Map();
      walkTree(state.content.components, 1, function (n) { dynNodes.set(n.id ?? n.question_id, n); });
      dynHosts.forEach(function (host) {
        var n = dynNodes.get(host.getAttribute('data-lg-dyn-id'));
        if (n && n.type === host.getAttribute('data-lg-dyn')) {
          host.setAttribute('data-question-id', n.question_id);
          host.setAttribute('data-component-type', n.type);
        }
      });
    }
  }`;

function hasMotionGroup(groups: readonly DynInspectorGroup[]): boolean {
  return groups.some(({ tab, target }) => tab === "motion" && (target.kind === "section" || target.forTypes.length > 0));
}

// The groups one Studio draws: v2 = the full editor; the classic Studio draws only its own
// groups (slots.ts v2Only).
export function dynInspectorGroupsFor(v2: boolean): DynInspectorGroup[] {
  return dynInspectorGroups().filter(group => v2 || !group.v2Only);
}

export function studioDynInspectorPanels(v2 = false) {
  const groups = dynInspectorGroupsFor(v2);
  function blocks(tab: DynInspectorGroup["tab"]): string {
    return groups.filter(group => group.tab === tab).map(group => {
      const { target } = group;
      const types = target.kind === "section" || target.forTypes === "*" ? "*" : target.forTypes.join(",");
      return `<div class="lg-dyn-group" data-dyn-group="${escapeHtml(group.key)}" data-dyn-tab="${tab}" data-dyn-target="${target.kind}" data-dyn-types="${escapeHtml(types)}" hidden><div class="studio-panel-eyebrow">${escapeHtml(group.title)}</div>${group.html()}</div>`;
    }).join("");
  }
  const motion = blocks("motion");
  return {
    tabs: hasMotionGroup(groups) ? [{ key: "motion", label: "Motion" }] : [],
    content: blocks("content"), style: blocks("style"),
    motion: motion ? `<div class="studio-panel" data-studio-panel="motion" role="tabpanel" hidden>${motion}</div>` : "",
  };
}

// Inserted inside the Studio island, after it reads the section and before its
// first selection. Only registered lane code goes into this script.
export function studioDynClient(inspectorEnabled = false) {
  const groups = dynInspectorGroupsFor(inspectorEnabled);
  if (!groups.length) return undefined;
  const scripts = groups.map(group => {
    const key = JSON.stringify(group.key).replace(/</g, "\\u003c");
    return `
  (function () {
    try {
${dynGroupScript(group, inspectorEnabled).replace(/<\/script/gi, "<\\/script")}
    } catch (error) { console.error('Studio group registration', ${key}, error); }
  }());`;
  }).join("");
  return { motion: hasMotionGroup(groups), script: `
  window.__LG_STUDIO_DYN__ = {
    group: function (key, impl) { this._groups[key] = impl; },
    _groups: Object.create(null)
  };${scripts}
  var dynBlocks = Array.from(document.querySelectorAll('#lg-studio-inspector .lg-dyn-group'), function (rootEl) {
    var block = {
      root: rootEl, key: rootEl.getAttribute('data-dyn-group'), tab: rootEl.getAttribute('data-dyn-tab'),
      section: rootEl.getAttribute('data-dyn-target') === 'section',
      types: rootEl.getAttribute('data-dyn-types').split(','), owner: null
    };
    function edited() {
      if (block.owner && callDynGroup('collect', block, block.owner)) {
        if (block.section) { markDirty(); } else { afterModelChange(); }
      }
    }
    rootEl.addEventListener('input', edited);
    rootEl.addEventListener('change', edited);
    return block;
  });

  function matchesDynGroup(block, node) {
    if (!node) { return block.section; }
    return !block.section && (block.types.indexOf('*') !== -1 || block.types.indexOf(node.type) !== -1);
  }
  function hasDynTab(node, tab) {
    return dynBlocks.some(function (block) { return block.tab === tab && matchesDynGroup(block, node); });
  }
  function dynSectionTabs() {
    return ['content', 'style', 'motion'].filter(function (tab) { return hasDynTab(null, tab); });
  }
  function callDynGroup(method, block, node) {
    var impl = window.__LG_STUDIO_DYN__._groups[block.key];
    var rootEl = block.root;
    if (!impl) { return false; }
    var keys = block.section ? dynSectionKeys : ['props'];
    var previous;
    try {
      if (method === 'populate') {
        impl.populate(node, rootEl);
      } else {
        // A collector can throw after its first write. Restore its input so
        // the other groups and the normal serializer can still save the node.
        previous = {};
        keys.forEach(function (key) {
          if (node[key] !== undefined) { previous[key] = cloneJson(node[key]); }
        });
        impl.collect(node, rootEl);
        if (!block.section && node.props) {
          cleanupEmpty(node.props, 'dyn');
          if (!previous.props || Object.keys(previous.props).length) { cleanupEmpty(node, 'props'); }
        }
      }
      return true;
    } catch (error) {
      if (previous) {
        keys.forEach(function (key) {
          if (key in previous) { node[key] = previous[key]; } else { delete node[key]; }
        });
      }
      console.error('Studio group', block.key, method, error);
      return false;
    }
  }

  function populateDynGroups(node, tab) {
    dynBlocks.forEach(function (block) {
      var visible = block.tab === tab && matchesDynGroup(block, node) && (!block.section || dynSectionReady);
      var owner = visible ? (node || state) : null;
      if (block.owner !== owner) {
        // Blur can fire change. Commit it while the outgoing controls and owner still match.
        var focused = document.activeElement;
        if (focused && block.root.contains(focused)) { focused.blur(); }
        if (block.owner) { callDynGroup('collect', block, block.owner); }
        block.owner = owner;
      }
      block.root.hidden = !visible;
      if (visible && !callDynGroup('populate', block, owner)) { block.owner = null; }
    });
  }
  function collectDynGroups(node) {
    dynBlocks.forEach(function (block) {
      if (block.section ? !dynSectionReady : !node || !matchesDynGroup(block, node)) { return; }
      var owner = block.section ? state : node;
      // A tab the operator never opened has no controls bound to this owner.
      // Seed them from its model before collecting so other nodes keep their values.
      if (block.owner !== owner && !callDynGroup('populate', block, owner)) { return; }
      callDynGroup('collect', block, owner);
    });
    var fields = {};
    if (!dynSectionReady) { return fields; }
    if (state.dyn && Object.keys(state.dyn).length) { fields.dyn = state.dyn; }
    if (state.display_mode && state.display_mode !== 'screen') { fields.display_mode = state.display_mode; }
    if (state.continue_timing && Object.keys(state.continue_timing).length) { fields.continue_timing = state.continue_timing; }
    // Omission preserves a stored column on PATCH. Only send a reset when
    // the operator actually removed a previously saved setting.
    dynSavedKeys.forEach(function (key) {
      if (!(key in fields)) { fields[key] = { dyn: {}, display_mode: 'screen', continue_timing: null }[key]; }
    });
    return fields;
  }

  var dynSectionKeys = ['dyn', 'display_mode', 'continue_timing'];
  var dynSavedKeys = [];
  var hasSectionGroups = dynBlocks.some(function (block) { return block.section; });
  var dynSectionReady = hasSectionGroups && ${inspectorEnabled ? "(!state.public_id || state.section_settings_loaded === true)" : "!state.public_id"};
  function rememberDynSection(section) {
    dynSavedKeys = dynSectionKeys.filter(function (key) { return section[key] != null; });
  }${inspectorEnabled ? `
  if (dynSectionReady) { rememberDynSection(state); }` : ""}
  // The legacy SSR bootstrap contains the component tree. Read the optional
  // section columns from the existing detail endpoint only for a section slot.
  if (hasSectionGroups && !dynSectionReady) {
    fetch('/api/admin/leadgen/sections/' + encodeURIComponent(state.public_id), {
      credentials: 'same-origin', headers: { 'Accept': 'application/json' }
    }).then(function (response) {
      if (!response.ok) { throw new Error('Section settings HTTP ' + response.status); }
      return response.json();
    }).then(function (section) {
      rememberDynSection(section);
      dynSavedKeys.forEach(function (key) { state[key] = section[key]; });
      dynSectionReady = true;
      if (!selectedNode()) { populateDynGroups(null, currentInspectorTab); }
    }).catch(function (error) {
      console.error('Studio section settings', error);
      showRefusal('Could not load the dynamic section settings. Reopen the section to edit them.');
    });
  }` };
}
