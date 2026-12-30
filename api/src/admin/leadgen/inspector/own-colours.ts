import { getFunnelDesign } from "../../../public/leadgen/designs/registry";
import {
  baseTokenForRole, FUNNEL_TOKEN_ROLES, FUNNEL_TOKEN_ROLE_LABELS, THEME_RECORD_ROLE_TO_TOKEN_ROLE,
} from "../../../public/leadgen/designs/theme";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";

const defaults = Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, baseTokenForRole(getFunnelDesign(), role)]));

// Installed inside the V2 inspector only. A pick changes the original select, so
// covered fields, widgets and scalars keep their normal validation and save path.
export const ownColoursScript = `
  var swatchPath = 'dyn.swatches.colours';
  function ownHex(value) {
    return /^own_[0-9a-f]{6}$/i.test(value) ? '#' + value.slice(4) : '';
  }
  function setColour(select, value) {
    var hex = ownHex(value);
    if (hex || /^#[0-9a-f]{6}$/i.test(value)) {
      var match;
      each(select, 'option', function (option) { if (option.value === value) match = option; });
      if (!match) {
        match = document.createElement('option');
        match.value = value;
        match.setAttribute('data-insp-picked', '');
        select.appendChild(match);
      }
      if (hex || match.hasAttribute('data-insp-picked')) {
        match.textContent = (select.closest('[data-studio-colour]') ? '' : 'Off theme · ') + (hex || value).toUpperCase();
        match.setAttribute('data-insp-colour', hex || value);
        match.removeAttribute('disabled');
        match.removeAttribute('data-insp-custom-kept');
      }
    }
    select.value = value;
  }
  function swatchSession() {
    if (sessions.theme) return sessions.theme;
    var theme = providerSession('theme');
    if (theme) sessions.theme = theme;
    return theme;
  }
  function withSwatches(fn, unavailable) {
    var session = swatchSession();
    if (session) return fn(session);
    var loading = providers.theme && providers.theme.loading;
    if (loading) loading.then(function () {
      var loaded = providers.theme && providers.theme.record && swatchSession();
      if (loaded) fn(loaded); else unavailable();
    });
    else unavailable();
  }
  function savedSwatches(session) {
    var colours = readPath(draftRecord(session), swatchPath);
    return Array.isArray(colours) ? colours.filter(function (s) { return /^#[a-f0-9]{6}$/i.test(s); }).map(function (s) { return s.toLowerCase(); }) : [];
  }
  function colourTools(select) {
    if (!select.parentNode || select.closest('[data-insp-row-elsewhere]')) return;
    var look = select.closest('[data-builder-studio] [data-look-control=colour]');
    var field = look || select.closest('[data-insp-control]');
    if (!field || field.hasAttribute('data-insp-pending') || field.hasAttribute('data-insp-unavailable')) return;
    var id = field.getAttribute('data-insp-control') || '';
    var literal = select.hasAttribute('data-screen-role') || id.indexOf('theme-charts/') === 0 || id.indexOf('theme-popups/') === 0 ||
      id.indexOf('theme-progress/look/track-') === 0;
    var tools = select.inspectorColours;
    if (!tools) {
      var label = field.querySelector('.form-label');
      var caption = select.getAttribute('aria-label') || (label && label.textContent.trim()) || 'Colour';
      // The section palette has its own disclosure for the full role list.
      // Give each table cell a labelled button so it doesn't add a second summary.
      var compact = !!select.before && !!select.closest('[data-builder-studio] [data-insp-entry^="part-"],[data-builder-studio] [data-insp-entry="section-settings"]');
      var settings = select.closest('[data-insp-entry=part-defaults],[data-insp-entry=theme-popups]');
      var cell = settings || compact || select.hasAttribute('data-screen-role');
      var host = document.createElement(cell ? 'div' : 'details');
      host.setAttribute('data-insp-own', '');
      // Show the marker's independent colour alongside “Follow the line” and the theme roles.
      if (id === 'part-line-chart/style/end-marker-colour') host.setAttribute('open', '');
      var summary = document.createElement(cell ? 'button' : 'summary');
      summary.textContent = 'Off theme';
      host.appendChild(summary);
      var body = host;
      if (cell) {
        body = document.createElement('div');
        body.hidden = true;
        host.appendChild(body);
        summary.setAttribute('type', 'button');
        summary.setAttribute('aria-label', 'Off theme · ' + caption);
        summary.setAttribute('aria-expanded', 'false');
        summary.addEventListener('click', function () {
          body.hidden = !body.hidden;
          summary.setAttribute('aria-expanded', String(!body.hidden));
          if (!body.hidden) loadPalette();
        });
      }
      var code = look ? look.querySelector('input[type=text]') : document.createElement('input');
      code.setAttribute('data-insp-hex', '');
      code.setAttribute('type', 'text');
      if (!look) code.setAttribute('maxlength', '7');
      code.setAttribute('spellcheck', 'false');
      code.setAttribute('placeholder', '#RRGGBB');
      code.setAttribute('aria-label', caption + ' hex code');
      var picker = document.createElement('input');
      picker.setAttribute('type', 'color');
      picker.setAttribute('aria-label', id.indexOf('theme-progress/look/track-') === 0 ? 'Custom track colour' : 'Pick ' + caption);
      var add = document.createElement('button');
      add.setAttribute('type', 'button');
      add.setAttribute('data-insp-add-colour', '');
      add.textContent = 'Add to theme';
      var list = document.createElement('div');
      list.setAttribute('data-insp-saved-colours', '');
      var note = document.createElement('output');
      note.setAttribute('role', 'status');
      (look ? [list, note] : [picker, code, add, list, note]).forEach(function (el) { body.appendChild(el); });
      // Rating hides the theme selector until Custom is picked. Off theme is an independent choice.
      var parent = select.closest('.lg-insp-colour') || select.closest('label[data-mode-fields]') || select;
      if (compact) {
        // The role list still bubbles to its original owner. Only the tools
        // stop their own events, so a hex edit changes the role exactly once.
        var box = look || document.createElement('span');
        if (!look) {
          box.setAttribute('data-studio-colour', '');
          select.before(box);
          box.appendChild(select);
        }
        box.appendChild(host);
        summary.textContent = '⋯';
        summary.setAttribute('aria-label', caption + ' palette');
        if (look) box.prepend(picker);
        else {
          host.insertBefore(picker, summary);
          host.insertBefore(code, summary);
        }
        // Keep the validation line out of the colour control's focus ring.
        if (select.hasAttribute('data-screen-role')) box.after(note);
        else host.appendChild(note);
        body.setAttribute('data-colour-menu', '');
        host.addEventListener('focusout', function (event) {
          if (!host.contains(event.relatedTarget)) {
            body.hidden = true;
            summary.setAttribute('aria-expanded', 'false');
          }
        });
      } else if (settings && parent !== select) {
        parent.appendChild(host);
        parent.setAttribute('data-theme-colour-box', '');
        summary.textContent = '⋯';
        body.setAttribute('data-colour-menu', '');
      } else if (parent.after) parent.after(host);
      else parent.parentNode.appendChild(host);
      function blocked() { return select.disabled || select.closest('[disabled]') || field.hasAttribute('data-insp-unavailable'); }
      function stop(event) { event.stopPropagation(); }
      ['click','input','change'].forEach(function (name) { host.addEventListener(name, stop); });
      function choose(hex) {
        if (blocked()) return;
        hex = hex.trim().toLowerCase();
        if (/^[a-f0-9]{6}$/.test(hex)) hex = '#' + hex;
        if (!/^#[a-f0-9]{6}$/.test(hex)) {
          if (compact) box.after(note);
          note.setAttribute('role', 'alert');
          note.textContent = compact && select.hasAttribute('data-screen-role') ? 'Like #005CAB' : compact ? 'Six digits, like #005CAB' : 'Enter six hex digits, for example #005CAB.';
          return;
        }
        note.setAttribute('role', 'status');
        note.textContent = '';
        if (look) {
          code.value = hex.toUpperCase();
          code.dispatchEvent(new Event('change', { bubbles:true }));
          return;
        }
        var value = literal ? hex : 'own_' + hex.slice(1);
        if (select.value !== value) {
          setColour(select, value);
          if (typeof select.dispatchEvent === 'function') select.dispatchEvent(new Event('change', { bubbles: true }));
          else onInput(id);
          // An exact fill starts solid. Only a pick changes Strength, so reopening an authored tint keeps it.
          var strength = /^(part-card|part-group)\\/style\\/card-colour$/.test(id) ? 'strength'
            : /^(part-text|part-trust)\\/style\\/box-colour$/.test(id) ? 'box-strength' : '';
          if (strength) {
            var row = fields[id.split('/')[0] + '/style/' + strength];
            var solid = row && row.querySelector('[data-insp-option="Solid"]');
            if (solid && solid.getAttribute('aria-pressed') !== 'true') solid.click();
          }
        }
        sync();
      }
      function sync() {
        var hex = ownHex(select.value) || (/^#[a-f0-9]{6}$/i.test(select.value) ? select.value : '');
        if (ownHex(select.value)) setColour(select, select.value);
        each(select, '[data-insp-picked]', function (opt) {
          if (opt.value !== select.value) opt.parentNode.removeChild(opt);
        });
        var swatch = select.parentNode && select.parentNode.querySelector('[data-insp-swatch]');
        if (swatch && hex) swatch.style.backgroundColor = hex;
        code.value = hex.toUpperCase();
        if (compact) {
          var option = select.options[select.selectedIndex];
          var name = option && option.textContent;
          if (!hex && option && option.hasAttribute('data-insp-absent')) picker.value = '';
          code.placeholder = name && !hex ? (name === 'Follows the theme' ? (select.getAttribute('data-insp-inherited-colour') === 'text' ? 'Text' : 'Theme') : name) : '#RRGGBB';
          // data-insp-colour can be a token, not an HTML colour value.
          // The panel resolves that token against the active palette.
          if (!hex && option && /^#[0-9a-f]{6}$/i.test(option.getAttribute('data-insp-colour'))) picker.value = option.getAttribute('data-insp-colour');
        }
        if (hex) picker.value = hex.toLowerCase();
        picker.disabled = code.disabled = !!blocked();
        add.disabled = !!blocked() || !hex;
      }
      picker.addEventListener('change', function () { choose(picker.value); });
      if (look) {
        select.inspectorColours = { sync: function () { picker.disabled = !!blocked(); }, host: host, note: note };
        return;
      }
      select.addEventListener('change', sync);
      code.addEventListener('change', function () { choose(code.value); });
      code.addEventListener('input', function () {
        if (/^#?[a-f0-9]{6}$/i.test(code.value.trim())) choose(code.value);
      });
      function swatchButton(hex, label, role) {
        var button = document.createElement('button');
        button.setAttribute('type', 'button');
        button.setAttribute('title', label);
        button.setAttribute('aria-label', 'Use ' + label);
        if (role) button.setAttribute('data-insp-copy-role', role);
        button.style.backgroundColor = hex;
        button.addEventListener('click', function () { choose(hex); });
        list.appendChild(button);
      }
      function palette(session) {
        list.textContent = '';
        // Pop-ups accept four live background/text pairs. Copy any other theme colour as a
        // literal so the visitor can pick legible ink without inventing a new role pair.
        if (look || id === 'part-popup/style/panel-colour' || id === 'part-exit-offer/style/panel-colour') {
          var labels = ${jsonForScriptTag(FUNNEL_TOKEN_ROLE_LABELS)};
          var bridge = ${jsonForScriptTag(THEME_RECORD_ROLE_TO_TOKEN_ROLE)};
          var record = session ? draftRecord(session) : {};
          var values = Object.assign({}, ${jsonForScriptTag(defaults)}, typeof ROLE_VALUES === 'object' && ROLE_VALUES, record.extra_roles);
          Object.keys(bridge).forEach(function (key) {
            if (record.roles && record.roles[key]) values[bridge[key]] = record.roles[key];
          });
          list.textContent = 'Copy a theme colour';
          Object.keys(labels).forEach(function (role) {
            var hex = String(values[role]).replace(/^#([a-f0-9])([a-f0-9])([a-f0-9])$/i, '#$1$1$2$2$3$3');
            if (/^#[a-f0-9]{6}$/i.test(hex)) swatchButton(hex, labels[role] + ' ' + hex, role);
          });
        }
        if (session) savedSwatches(session).forEach(function (hex) { swatchButton(hex, hex); });
      }
      function unavailable() { note.textContent = 'Open a funnel with a theme to save colours.'; }
      function loadPalette() { withSwatches(palette, function () { palette(null); }); }
      if (!cell) host.addEventListener('toggle', function () { if (host.open) loadPalette(); });
      add.addEventListener('click', function () {
        var hex = code.value.toLowerCase();
        if (blocked() || !/^#[a-f0-9]{6}$/.test(hex)) return;
        withSwatches(function (session) {
          var saved = savedSwatches(session);
          if (saved.indexOf(hex) < 0) {
            session.swatches = saved.concat(hex);
            touch(session.state, swatchPath);
            session.draft = null;
            afterTouch(session);
          }
          note.setAttribute('role', 'status');
          note.textContent = 'Added to theme. Save to keep it.';
          palette(session);
        }, unavailable);
      });
      tools = select.inspectorColours = { sync: sync, host: host, note: note };
    }
    tools.note.setAttribute('role', 'status');
    tools.note.textContent = '';
    tools.sync();
  }
  function mountColours() {
    if (!panel) return;
    each(panel, 'select', function (select) {
      var field = select.closest('[data-insp-control]');
      if (!select.hasAttribute('data-insp-list') && field && (field.getAttribute('data-insp-type') === 'color' || select.hasAttribute('data-insp-colour-pick') ||
          select.hasAttribute('data-l3-highlight-colour'))) colourTools(select);
    });
  }
`;
