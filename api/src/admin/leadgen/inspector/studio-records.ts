import { FLOW_READ_ERROR } from "../dynamic/l12/flow-editor";
import { CHANGED_ELSEWHERE, SAVE_FETCH } from "../save-fetch";
import { decodeHtmlEntities } from "../../../lib/inline-sanitizer";
import { FUNNEL_TOKEN_ROLE_LABELS, THEME_BUTTON_STYLES } from "../../../public/leadgen/designs/theme";
import { INLINE_THEME_LABELS, inlineThemeRefusal } from "../../../public/leadgen/designs/theme-display";
import { MEDIA_PENDING_REF } from "../../../public/view-models/media-url";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { embedFn } from "../embed-fn";
import { LOOK_VERSION } from "../record-etag";
import { funnelOwnBody } from "../../../public/leadgen/dynamic/r6-m02/funnel-look";
import { RESET_CAPTION } from "../../../public/leadgen/dynamic/r6-m02/words";
import FUNNEL_LOOK_ROLES from "../../../public/leadgen/look/funnel-look-roles.json";
import type { sectionRowToApi } from "../sections-handlers";
import { CATALOGUE } from "./catalogue.generated";
// The spec registry initializes through the engine, including when this script is imported on its own.
import "./engine";
import { FUNNEL_DEFAULT_TARGETS } from "./spec/screens-theme";

// The frame sanitizer uses HTML 4 named references plus apos. Send its decoded
// characters so Studio and the server agree even where HTML 5 differs.
const entityNames = (
  "amp lt gt quot apos nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg " +
  "macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 " +
  "iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute " +
  "Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute " +
  "THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave " +
  "iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc " +
  "uuml yacute thorn yuml OElig oelig Scaron scaron Yuml fnof circ tilde Alpha Beta Gamma Delta " +
  "Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho Sigma Tau Upsilon Phi Chi Psi " +
  "Omega alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho " +
  "sigmaf sigma tau upsilon phi chi psi omega thetasym upsih piv ensp emsp thinsp zwnj zwj lrm rlm " +
  "ndash mdash lsquo rsquo sbquo ldquo rdquo bdquo dagger Dagger bull hellip permil prime Prime " +
  "lsaquo rsaquo oline frasl euro image weierp real trade alefsym larr uarr rarr darr harr crarr lArr " +
  "uArr rArr dArr hArr forall part exist empty nabla isin notin ni prod sum minus lowast radic prop " +
  "infin ang and or cap cup int there4 sim cong asymp ne equiv le ge sub sup nsub sube supe oplus " +
  "otimes perp sdot lceil rceil lfloor rfloor lang rang loz spades clubs hearts diams"
).split(" ");
const olderEntities = jsonForScriptTag(Object.fromEntries(entityNames.map(name => [name, decodeHtmlEntities("&" + name + ";")])));

type SectionColumns = Pick<ReturnType<typeof sectionRowToApi>, "public_id" | "dyn" | "display_mode" | "continue_timing">;

/** The detail response omits unset columns. Even an empty set is fully loaded. */
export function studioSectionBootstrap(section: SectionColumns | null) {
  return {
    section_settings_loaded: true,
    dyn: section?.dyn,
    display_mode: section?.display_mode,
    continue_timing: section?.continue_timing,
  };
}

export const STUDIO_SECTION_RECORD = `
  function sectionRecordFields(source) {
    var record = {};
    sectionKeys.forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(source, key)) { record[key] = source[key]; }
    });
    return record;
  }
  function studioSectionState() {
    var view = { content: state.content, public_id: state.public_id, answer_maps: state.answer_maps };
    if (state.section_settings_loaded) { Object.assign(view, sectionRecordFields(state)); }
    return view;
  }
  function openStudioSectionRecord() {
    var studio = inspectorApi.studio;
    if (!state.section_settings_loaded || !studio || typeof studio.state !== 'function') { return null; }
    var open = studio.state();
    return open && open.public_id === state.public_id ? sectionRecordFields(open) : null;
  }
  function loadStudioSectionColumns(section) {
    // The Studio may have opened its draft while the fallback GET was in flight.
    if (openStudioSectionRecord()) { return; }
    Object.keys(clearedSectionColumns).forEach(function (key) {
      if (section[key] != null) { state[key] = section[key]; }
      else { delete state[key]; }
    });
    state.section_settings_loaded = true;
  }`;

// FULL-U1 (sweep SB-2): the progress PUT body. The first named step creates the steps group, which the progress
// gate reads whole (l6/progress-area.ts readSections: hide_unmapped yes/no and hide_on screens): those two start as
// their defaults (No, and the screens that hide the bar without steps). With the last step removed the whole optional
// group must be absent; its hide list goes back to the bar's own, or "Hide on this screen" would switch off. An empty list
// too when the counter hides a screen: without a list of its own the bar would follow the counter. ES5: embedded.
export function progressWriteBody(record: Record<string, any>): Record<string, any> {
  var sections = record && record.sections;
  if (!sections || typeof sections !== "object" || !Array.isArray(sections.segments)) return record;
  if (!sections.segments.length) {
    var remaining = Object.assign({}, record);
    delete remaining.sections;
    var hidden = sections.hide_on, counter = record.counter || {};
    if (hidden && (hidden.length || counter.bar_hide_on || (counter.hide_on || []).length)) {
      remaining.counter = Object.assign({ hide_on: [] }, record.counter, { bar_hide_on: hidden });
    }
    return remaining;
  }
  if (typeof sections.hide_unmapped === "boolean" && sections.hide_on !== undefined) return record;
  var body = JSON.parse(JSON.stringify(record));
  if (typeof body.sections.hide_unmapped !== "boolean") body.sections.hide_unmapped = false;
  if (body.sections.hide_on === undefined) body.sections.hide_on = body.counter && (body.counter.bar_hide_on || body.counter.hide_on) || [];
  return body;
}

/** V2 section Studio controls and lazy remote owner records. */
export function studioRecordsScript(): string {
  const looks = Object.fromEntries(CATALOGUE.filter(entry => Object.hasOwn(FUNNEL_DEFAULT_TARGETS, entry.id)).map(entry => [
    entry.id, { name: entry.name.toLowerCase(),
      targets: FUNNEL_DEFAULT_TARGETS[entry.id]!.map(({ from, path, clears }) => ({
        from, path, clears,
        // On a funnel that uses a saved theme the default stands beside it, at the saved theme's own places:
        // the button fill lives in button_style (ThemeRecord), every other key under the same path.
        saved: path === "button_defaults.fill" ? "button_style.fill" : path,
        // The values the funnel-wide default can store (theme.ts THEME_BUTTON_STYLES); a part look outside them
        // (Text link) is never sent.
        ...(path === "button_defaults.fill" ? { values: [...THEME_BUTTON_STYLES] } : {}),
      })) },
  ]));
  return String.raw`
(function () {
  var inspector = window.__LG_INSPECTOR__;
  if (!inspector) return;

  var olderNames = {
    HeaderBar: 'Header bar', FooterBar: 'Footer bar', TrustBar: 'Trust bar', LogoStrip: 'Logo strip',
    StepIndicator: 'Step counter', ProgressBar: 'Progress bar', HeaderLogo: 'Header logo',
    BackButton: 'Back button', DisclosureLink: 'Disclosure link', BackgroundPanel: 'Background panel',
    AutoAdvanceButton: 'Auto-continue button', SuccessState: 'Success message', ReassuranceBadge: 'Reassurance badge',
    SecureFormBadge: 'Secure form badge', ValidationError: 'Error message'
  };
  // FIX-X4 (M3): Outline › Kept parts › Read-only types lists these (studio-screen-actions.ts).
  inspector.olderPartNames = olderNames;
  var panelLooks = { card: 'Card background', wash: 'Soft fill', ghost: 'Faint fill',
    page: 'Page background', primary: 'Brand primary', accent: 'Accent' };
  var tokenLabels = ${jsonForScriptTag(FUNNEL_TOKEN_ROLE_LABELS)};
  var entities = ${olderEntities};
  function decodeCopy(text) {
    for (var pass = 0; pass < 8; pass++) {
      var decoded = text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]{1,31});/gi, function (whole, name) {
        if (name.charAt(0) === '#') {
          var hex = name.charAt(1).toLowerCase() === 'x';
          var point = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
          return point <= 0x10ffff ? String.fromCodePoint(point) : '';
        }
        if (/^(amp|lt|gt|quot|apos|nbsp)$/i.test(name)) name = name.toLowerCase();
        return own(entities, name) ? entities[name] : whole;
      });
      if (decoded === text) break;
      text = decoded;
    }
    return text;
  }
  // Only the tag boundary and a parsed br affect plain copy. As in
  // inline-sanitizer.ts:parseTag, a quoted attribute can itself contain '>'.
  function copyOpeningTag(html, start) {
    var i = start + 1;
    if (!/[a-z]/i.test(html.charAt(i))) return null;
    while (/[a-z0-9]/i.test(html.charAt(i))) i++;
    var name = html.slice(start + 1, i).toLowerCase();
    while (i < html.length) {
      var ch = html.charAt(i);
      if (ch === '>') return { name: name, end: i + 1 };
      if (/[\s/]/.test(ch)) { i++; continue; }
      if (ch === '=') return null;
      while (i < html.length && !/[\s=/>]/.test(html.charAt(i))) i++;
      while (/\s/.test(html.charAt(i))) i++;
      if (html.charAt(i) === '=') {
        i++;
        while (/\s/.test(html.charAt(i))) i++;
        var quote = html.charAt(i);
        if (quote === '"' || quote === "'") {
          i = html.indexOf(quote, i + 1);
          if (i < 0) return null;
          i++;
        } else {
          while (i < html.length && !/[\s>]/.test(html.charAt(i))) i++;
        }
      }
    }
    return null;
  }
  function olderPlainCopy(html) {
    if (typeof html !== 'string') return '';
    html = html.replace(/<\/?(?:p|div|li|h[1-6])\b/gi, ' $&');
    var out = '', i = 0;
    function appendText(text) {
      out += decodeCopy(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    while (i < html.length) {
      var lt = html.indexOf('<', i);
      if (lt < 0) { appendText(html.slice(i)); break; }
      if (lt > i) appendText(html.slice(i, lt));
      var end;
      if (html.slice(lt, lt + 4) === '<!--') {
        end = html.indexOf('-->', lt + 4);
        i = end < 0 ? html.length : end + 3;
      } else if (html.charAt(lt + 1) === '!' || html.charAt(lt + 1) === '?') {
        end = html.indexOf('>', lt);
        i = end < 0 ? html.length : end + 1;
      } else if (html.charAt(lt + 1) === '/') {
        end = html.indexOf('>', lt);
        if (end < 0) { appendText(html.slice(lt)); break; }
        i = end + 1;
      } else {
        var tag = copyOpeningTag(html, lt);
        if (tag) {
          if (tag.name === 'br') out += ' ';
          i = tag.end;
        } else {
          out += '&lt;';
          i = lt + 1;
        }
      }
    }
    return decodeCopy(out).replace(/\s+/g, ' ').trim();
  }

  // Client twins of parts-layout.ts:olderPartSummary and matchingNewPart.
  function olderPartSummary(node) {
    var props = node.props;
    if (!props || !Object.keys(props).length) return 'Nothing stored';
    var details = [];
    function add(label, value) {
      if (typeof value === 'string' && value.trim()) details.push(label + ' “' + value.trim() + '”');
      else if (typeof value === 'number' && isFinite(value)) details.push(label + ' ' + value);
      else if (typeof value === 'boolean') details.push(label + (value ? ' on' : ' off'));
    }
    function picture(label, value) {
      if (typeof value === 'string' && value.trim() === ${jsonForScriptTag(MEDIA_PENDING_REF)}) details.push(label + ' awaiting selection');
      else add(label, value);
    }
    function isRow(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
    function link(label, value) {
      if (!isRow(value)) return;
      add(label, value.label);
      add('Phone number', value.tel);
      add('Link address', value.href);
    }
    function steps(current, total) {
      if (typeof current === 'number' && typeof total === 'number') details.push('Step ' + current + ' of ' + total);
      else {
        add('Current step', current);
        add('Total steps', total);
      }
    }
    switch (node.type) {
      case 'HeaderBar':
        picture('Logo', props.logoMediaId);
        add('Logo description', props.logoAlt);
        add('Back', props.back);
        add('Back label', props.backLabel);
        add('Secure badge', props.secure);
        add('Secure badge text', props.secureText);
        link('Button', props.cta);
        break;
      case 'FooterBar':
        add('Legal text', olderPlainCopy(props.legalHtml));
        if (Array.isArray(props.trustMessages)) props.trustMessages.forEach(function (line) { add('Trust line', line); });
        if (Array.isArray(props.links)) props.links.forEach(function (row) { link('Link', row); });
        break;
      case 'StepIndicator':
        steps(props.current, props.steps);
        break;
      case 'ProgressBar':
        add('Show progress as', props.mode === 'step' ? 'Steps' : props.mode === 'percent' ? 'Percent' : props.mode);
        steps(props.step, props.totalSteps);
        if (typeof props.percent === 'number') details.push(props.percent + '% complete');
        else add('Percent complete', props.percent);
        add('Label', props.label);
        break;
      case 'HeaderLogo':
        picture('Logo picture', props.logoMediaId);
        add('Logo address', props.logoUrl);
        add('Site name', props.siteName);
        add('Accent text', props.accent);
        break;
      case 'BackButton':
        add('Label', props.label);
        break;
      case 'DisclosureLink':
        add('Link label', props.label);
        add('Pop-up text', olderPlainCopy(props.panelHtml == null ? props.html : props.panelHtml));
        break;
      case 'BackgroundPanel':
        if (typeof props.background === 'string') add('Background', own(panelLooks, props.background) ? panelLooks[props.background] : props.background);
        if (typeof props.gradient === 'string') add('Gradient', own(panelLooks, props.gradient) ? panelLooks[props.gradient] : props.gradient);
        picture('Picture', props.imageMediaId);
        break;
      case 'AutoAdvanceButton':
        add('Label', props.label);
        var colours = node.design_overrides || {};
        if (typeof colours.buttonBackground === 'string') add('Button colour', tokenLabels[colours.buttonBackground] || colours.buttonBackground);
        if (typeof colours.buttonText === 'string') add('Text colour', tokenLabels[colours.buttonText] || colours.buttonText);
        break;
      case 'SuccessState':
        add('Heading', props.heading);
        add('Message', props.message);
        add('Icon', props.icon);
        break;
      case 'ReassuranceBadge':
      case 'SecureFormBadge':
        add('Icon', props.icon);
        add('Text', props.text);
        if (node.type === 'SecureFormBadge' && Array.isArray(props.items)) {
          var labels = props.items.map(function (item) {
            if (typeof item === 'string') return item.trim();
            if (!isRow(item)) return '';
            return [item.icon, item.text == null ? item.label : item.text].filter(function (v) {
              return typeof v === 'string';
            }).join(' ').trim();
          }).filter(Boolean);
          var count = props.items.length;
          var quantity = count + (count === 1 ? ' item' : ' items');
          details.push(labels.length ? quantity + ' (' + labels.join(', ') + ')' : quantity);
        }
        break;
      case 'ValidationError':
        add('Text', props.text);
        break;
    }
    if (details.length) return details.join(', ');
    var stored = Object.keys(props).some(function (key) {
      var value = props[key];
      if (typeof value === 'string') return value.trim().length > 0;
      if (value && typeof value === 'object') return Object.keys(value).length > 0;
      return value != null;
    });
    return stored ? 'Other stored settings' : 'Nothing stored';
  }
  function matchingNewPart(node) {
    if (!node) return null;
    if (node.type === 'LogoStrip') return { type: 'ImageBlock', props: { source: 'auto_logo' } };
    var roles = { CategoryLabel: 'category_label', HelperText: 'helper', LegalNote: 'legal',
      ReassuranceBadge: 'reassurance', SecureFormBadge: 'secure_badge' };
    if (!own(roles, node.type)) return null;
    var props = node.props || {};
    var next = { role: roles[node.type] };
    var text = next.role === 'legal' ? props.html : props.text;
    if (typeof text === 'string') next.text = text;
    if (typeof props.icon === 'string' && props.icon !== '') next.icon = props.icon;
    return { type: 'TextBlock', props: next };
  }
  if (typeof inspector.readonly === 'function') {
    inspector.readonly('older-summary', function (node) {
      var name = own(olderNames, node.type) ? olderNames[node.type] : 'Older part';
      return { rows: [[name, olderPartSummary(node)]] };
    });
  }
  if (typeof inspector.action === 'function') {
    inspector.action('older-add-matching', function (ctx) {
      var match = matchingNewPart(ctx.record);
      if (!match) {
        var message = 'No matching new part for this older type.';
        if (typeof showRefusal === 'function') showRefusal(message);
        else window.alert(message);
        return;
      }
      var added = ctx.studio.insert(match.type, { where: 'after', ref: ctx.record.question_id }, null, match.props);
      if (!added || added === ctx.record || !added.props) return;
      // Studio overlays insert props on palette seeds (e.g. TextBlock's 'New text').
      // Keep the source's absent fields absent on the new sibling, including on Redo.
      if (Object.keys(added.props).some(function (key) { return !own(match.props, key); })) {
        added.props = match.props;
        if (typeof historyAbsorb === 'function') historyAbsorb();
        if (typeof emitStudioEvent === 'function') emitStudioEvent('change');
      }
    });
  }
  var root = document.querySelector('[data-insp-root]');
  if (!root || !inspector.records) return;
  var quote = root.getAttribute('data-insp-quote-id');
  // X3 / ruling C-9: the funnel is resolved (funnelContext below); this is said only when no funnel uses the section.
  var themeFunnels = window.__LG_THEME_FUNNELS__;
  var openFromFunnel = Array.isArray(themeFunnels)
    ? 'No funnel uses this theme yet. Apply it to a funnel to set its header, progress and page frame.'
    : 'No funnel uses this section yet. Add it to a funnel to change this.';
  var quoteEditor = document.getElementById('lg-quote-editor');
  var assignmentChanged = 'The assigned theme changed. Reload the page to review it.';
  var couldNotLoad = 'These settings could not be loaded. Reload the page to try again.';
  var ruleGone = 'The pop-up rule you changed here was removed, so that change was not saved.';
  var contextRequest;
  // C-35: header, progress and frame rows belong to each funnel. On the Themes page, a theme no funnel uses hides
  // them and says so once at the top of each of those groups (never a disabled row per control).
  // A section no funnel uses does the same in Screen settings, once the funnel read has ended.
  function leaveOutFunnelRows(entries, isPerFunnel, words, underHead) {
    var boot = document.getElementById('lg-inspector-bootstrap');
    var bindings = boot ? JSON.parse(boot.textContent).bindings || {} : {};
    var mark = 'data-insp-funnel-only';
    var style = document.createElement('style');
    style.textContent = '[' + mark + ']{display:none!important}';
    document.head.appendChild(style);
    entries.forEach(function (entry) {
      var panel = root.querySelector('[data-insp-entry="' + entry + '"]');
      if (!panel) return;
      var hidden = 0;
      Array.prototype.forEach.call(panel.querySelectorAll('[data-insp-control]'), function (row) {
        // A row drawn by another row's control (data-insp-covered-by) belongs to that control's owner.
        var binding = bindings[row.getAttribute('data-insp-control')] || bindings[row.getAttribute('data-insp-covered-by')];
        if (!binding || !isPerFunnel(binding.owner)) return;
        row.setAttribute(mark, '');
        hidden++;
        // The catalogue's notes about a hidden row go with it.
        for (var next = row.nextElementSibling; next && !next.hasAttribute('data-insp-control'); next = next.nextElementSibling) {
          if (next.classList.contains('lg-insp-note')) next.setAttribute(mark, '');
        }
      });
      if (!hidden) return;
      var selected = null, firstShown = null;
      Array.prototype.forEach.call(panel.querySelectorAll('[data-insp-tab]'), function (tab) {
        var name = tab.getAttribute('data-insp-tab');
        var button = panel.querySelector('[data-insp-tab-btn="' + name + '"]');
        var shown = Array.prototype.some.call(tab.querySelectorAll('[data-insp-control]'), function (row) {
          return !row.hasAttribute(mark) && !row.hidden;
        });
        if (!shown) {
          tab.setAttribute(mark, '');
          if (button) {
            button.setAttribute(mark, '');
            // The panel opens on its first tab: a hidden tab goes last.
            button.parentNode.appendChild(button);
          }
        } else if (!firstShown) firstShown = button;
        if (button && button.getAttribute('aria-selected') === 'true') selected = button;
      });
      if (selected && selected.hasAttribute(mark) && firstShown) {
        // Open on the first tab that still has a row (the same markup state the tab buttons set).
        var section = function (button) { return panel.querySelector('[data-insp-tab="' + button.getAttribute('data-insp-tab-btn') + '"]'); };
        selected.setAttribute('aria-selected', 'false');
        firstShown.setAttribute('aria-selected', 'true');
        if (section(selected)) section(selected).hidden = true;
        if (section(firstShown)) section(firstShown).hidden = false;
      }
      var tabs = panel.querySelector('.studio-tabs');
      if (tabs && !firstShown) tabs.setAttribute(mark, '');
      var note = document.createElement('p');
      note.className = 'form-help lg-insp-note';
      note.setAttribute('data-insp-funnel-note', '');
      note.textContent = words;
      var head = underHead && panel.querySelector('.builder-group');
      panel.insertBefore(note, head ? head.nextSibling : panel.firstChild);
    });
  }
  if (Array.isArray(themeFunnels) && !themeFunnels.length) {
    leaveOutFunnelRows(['theme-header', 'theme-progress', 'theme-frame'], function (owner) { return owner === 'frame' || owner === 'quote-area:progress'; },
      'Header, progress and frame belong to each funnel. Assign this theme to a funnel to edit them here.');
  }

  ${SAVE_FETCH}
  function request(path, options, send) {
    var init = !options && path.endsWith('/frame') ? { headers: { 'X-Look-Version': '1' } } : options;
    return (send || saveFetch)('/api/admin/leadgen' + path, init).then(function (reply) {
      if (!reply.ok) return reply.text().then(function (text) {
        var message = text, body;
        try { body = JSON.parse(text); message = body.error || text; } catch (e) {}
        // The routes name what is wrong in three ways: problems, issues, or one sentence per field.
        var reasons = body ? [].concat(body.problems || [], body.issues || []).filter(function (problem) {
          return problem && (problem.severity === undefined || problem.severity === 'error');
        }).map(function (problem) { return problem.message; }).concat(Object.keys(body.fields || {}).map(function (key) { return body.fields[key]; }))
          .filter(function (reason) { return typeof reason === 'string'; }) : [];
        if (reasons.length) message = reasons.join(' ');
        var error = new Error(message || reply.statusText || ('HTTP ' + reply.status));
        error.status = reply.status;
        error.body = body;
        throw error;
      });
      // A section save needs JSON from the other owners unless the server
      // explicitly acknowledges the write with No Content.
      var result = options ? reply.text().then(function (text) {
        if (inspector.studio && reply.status !== 204 && !text.trim()) throw new Error(couldNotLoad);
        return text.trim() ? JSON.parse(text) : null;
      }) : reply.json();
      return result.then(function (body) {
        return { body: body, etag: reply.headers.get('ETag') };
      });
    }).catch(function (error) {
      // Local refusals never reach this boundary. Only a 4xx gives a definite refusal here.
      if (error && !(error.status >= 400 && error.status < 500)) error.unconfirmed = true;
      throw error;
    });
  }
  // Opening a record uses the original error name to decide what to show on disabled controls.
  function openRequest(path) {
    // Both opening reads of the quote editor's Flow form share the same deadline.
    var timedFlow = quoteEditor && path.startsWith('/dyn/l12/flow?');
    return request(path, undefined, timedFlow ? saveFetch : fetch);
  }
  // X3 / ruling C-9. The funnel is: the requested one (?funnel=), else the quote page's selected funnel, else the
  // quote's only funnel, else the quote's funnels that use this section, else (Sections list) the funnels that use
  // it. One left → that funnel. Several → a "Which funnel?" pick (the first is used until another is picked).
  function sectionRef() {
    var found = ((window.location && window.location.pathname) || '').match(/\/sections\/([^/]+)\/edit/);
    return found ? decodeURIComponent(found[1]) : null;
  }
  function funnelRow(id) {
    return openRequest('/funnels/' + encodeURIComponent(id)).then(function (reply) {
      var row = reply.body;
      return row && row.public_id === id && row.quote_id && (!quote || String(row.quote_id) === quote) ? row : null;
    });
  }
  function quoteFunnels(id) {
    return openRequest('/quotes/' + encodeURIComponent(id) + '/funnels').then(function (reply) {
      return (reply.body.items || []).filter(function (row) {
        return row && row.public_id && String(row.quote_id) === String(id);
      });
    });
  }
  function pickFunnel(rows) {
    if (!rows.length) return null;
    if (rows.length === 1) return rows[0];
    var label = document.createElement('label');
    var themes = Array.isArray(themeFunnels);
    label.className = themes ? 'form-help lg-insp-funnel-pick' : 'lg-insp-funnel-pick';
    label.setAttribute('data-insp-funnel-pick', '');
    if (themes) label.appendChild(document.createTextNode('Which funnel? '));
    else {
      var caption = document.createElement('span');
      caption.className = 'form-label';
      caption.textContent = 'Which funnel?';
      label.appendChild(caption);
    }
    var select = document.createElement('select');
    select.className = 'form-select';
    select.setAttribute('aria-label', 'Which funnel');
    rows.forEach(function (row) {
      var option = document.createElement('option');
      option.value = row.public_id;
      option.textContent = row.funnel_name || row.public_id;
      select.appendChild(option);
    });
    if (!themes) select.title = rows[0].funnel_name || rows[0].public_id;
    // Another funnel's records load on a fresh page (the same ?funnel= path a funnel link opens).
    select.addEventListener('change', function () {
      var params = new URLSearchParams(window.location.search);
      if (!themes) select.title = select.options[select.selectedIndex].textContent;
      params.set('funnel', select.value);
      window.location.search = params.toString();
    });
    label.appendChild(select);
    if (typeof root.insertBefore === 'function' && root.firstChild) root.insertBefore(label, root.firstChild);
    else root.appendChild(label);
    return rows[0];
  }
  function resolveFunnel() {
    var search = window.location && window.location.search;
    var requested = search ? new URLSearchParams(search).getAll('funnel') : [];
    if (!requested.length) return defaultFunnel();
    var fallback = function () { return sectionRef() ? defaultFunnel() : null; };
    if (requested.length !== 1 || requested[0].indexOf('lgf_') !== 0) return Promise.resolve(fallback());
    return funnelRow(requested[0]).then(function (row) { return row || fallback(); }, function (error) {
      if (error.status === 404 && sectionRef()) return defaultFunnel();
      throw error;
    });
  }
  function defaultFunnel() {
    // X3 (ruling 3c): the Themes page edits the funnels that show the selected theme (ui-theme-manager.ts).
    if (!quote && Array.isArray(themeFunnels)) {
      return Promise.all(themeFunnels.map(function (id) {
        return funnelRow(id).catch(function () { return null; });
      })).then(function (rows) { return pickFunnel(rows.filter(Boolean)); });
    }
    var editor = document.getElementById('lg-quote-editor');
    var hash = editor && window.location && String(window.location.hash || '').match(/[#&]funnel=([^&]*)/);
    var selected = editor && ((hash && decodeURIComponent(hash[1])) || editor.getAttribute('data-funnel-public-id'));
    if (quote && selected && selected.indexOf('lgf_') === 0) return funnelRow(selected);
    var pid = sectionRef();
    return (quote ? quoteFunnels(quote) : Promise.resolve(null)).then(function (rows) {
      if (rows && (rows.length < 2 || !pid)) return pickFunnel(rows);
      if (!pid) return null;
      return openRequest('/sections/' + encodeURIComponent(pid) + '/usage').then(function (reply) {
        var ids = [], quotes = [], shared = new Set();
        ((reply.body.usage && reply.body.usage.variants) || []).forEach(function (variant) {
          var id = variant && variant.funnel_public_id;
          var owner = variant && variant.quote_id != null ? String(variant.quote_id) : null;
          if (!owner || (quote && owner !== quote)) return;
          // A shared first page or a triggered popup belongs to the quote, without a variant.
          if (id === null) shared.add(owner);
          else if (id) ids.push(id);
          else return;
          if (quotes.indexOf(owner) === -1) quotes.push(owner);
        });
        function using(list) { return list.filter(function (row) { return ids.indexOf(row.public_id) !== -1 || shared.has(String(row.quote_id)); }); }
        if (rows) return pickFunnel(using(rows).length ? using(rows) : rows);
        return Promise.all(quotes.map(quoteFunnels)).then(function (lists) {
          return pickFunnel(using([].concat.apply([], lists)));
        });
      });
    });
  }
  function funnelContext() {
    if (!contextRequest) contextRequest = resolveFunnel().then(function (row) {
      // An address that names a funnel wrongly finds none either: that says nothing about the section.
      if (!row && inspector.studio && !new URLSearchParams(window.location.search).has('funnel') && !quoteEditor && !Array.isArray(themeFunnels) && !root.querySelector('[data-insp-entry="screen-settings"]>[data-insp-funnel-note]')) {
        leaveOutFunnelRows(['screen-settings'], function (owner) { return owner !== 'section' && owner !== 'part'; }, 'No funnel uses this section yet.', true);
      }
      return row;
    }).catch(function (error) {
      contextRequest = null;
      throw error;
    });
    return contextRequest;
  }
  // X3: other widgets (checkout connections, timers, offer screens) find the same funnel on the Sections path.
  inspector.funnelContext = funnelContext;
  // PLAN-P05 W20: the press of "Use for whole funnel" for the kinds in look/funnel-look-roles.json. It gives the look to
  // the open funnel and takes it from the part in one save. Returns false while no kind is listed: the caller's own
  // press runs. press: entry, id (question_id), look (the part's values by path), name, say(text); today: that press.
  inspector.pressFunnelLook = function (press, today) {
    if (!${JSON.stringify(FUNNEL_LOOK_ROLES)}.length) return false;
    var found = window.location.pathname.match(/\/sections\/([^/]+)\/edit/);
    var save = document.getElementById('lg-section-save');
    funnelContext().then(function (row) {
      if (!row || !found) return today();
      function send(store) {
        return request('/dyn/r6-m02/funnel-look', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
            funnel: row.public_id, section: decodeURIComponent(found[1]), entry: press.entry, question_id: press.id || '-', look: press.look,
            // The section's Save is on exactly while something is not saved.
            unsaved: !!save && !save.disabled, save: store })
        });
      }
      return send(false).then(function (reply) {
        if (reply.body.today) return today();
        return window.__studio.messages.confirmStep({ title: 'Use this look for every ' + press.name + ' in ' + (row.funnel_name || row.public_id) + '?',
          body: 'Parts with their own look keep it.', confirm: 'Use', cancel: 'Cancel' }).then(function (yes) {
          if (!yes) return;
          press.say('Saving…');
          return send(true).then(function (stored) {
            if (stored.body.today) return today();
            // The part gave its look up: open the stored section again, on this part and tab, as a section Save does.
            var here = new URL(window.location.href);
            here.searchParams.set('q', press.id);
            here.searchParams.set('tab', 'style');
            // Not href: with a # in the address and nothing else new, that would not load the page again.
            window.history.replaceState(null, '', here.href);
            window.location.reload();
          });
        });
      });
    }).catch(function (error) { press.say(error.message || String(error), true); });
    return true;
  };
  function own(object, key) {
    return object != null && Object.prototype.hasOwnProperty.call(object, key);
  }
  // Apply just this binder path to a private copy of the last acknowledged record.
  // Deleting a leaf leaves its loaded container in place, including an empty object.
  function copyPath(target, edited, keys, index) {
    var key = keys[index];
    var before = own(target, key) ? target[key] : undefined;
    var after = own(edited, key) ? edited[key] : undefined;
    if (index + 1 < keys.length) {
      var parent = before && typeof before === 'object' ? before : (Array.isArray(after) ? [] : {});
      if (!copyPath(parent, after, keys, index + 1)) return false;
      after = parent;
    } else if (JSON.stringify(before) === JSON.stringify(after)) return false;
    if (after === undefined) delete target[key];
    else Object.defineProperty(target, key, { value: after, enumerable: true, writable: true, configurable: true });
    return true;
  }
  // C-34: the funnel's inline-theme rows and (no saved theme) its own style rows open from the same GET.
  var openReads = {};
  function sharedRead(url) {
    if (!openReads[url]) openReads[url] = openRequest(url).then(function (reply) {
      delete openReads[url];
      return { body: JSON.parse(JSON.stringify(reply.body)), etag: reply.etag };
    }, function (error) { delete openReads[url]; throw error; });
    return openReads[url].then(function (reply) { return { body: JSON.parse(JSON.stringify(reply.body)), etag: reply.etag }; });
  }
  function register(owner, def) {
    var funnel, url, pending, cached, snapshot, etag, renewTag, why = openFromFunnel;
    var flow = owner === 'quote-area:flow', progress = owner === 'quote-area:progress', popupRules = owner === 'quote-area:popups';
    var confirmedProgress, unansweredFrame, failedFramePaths;
    var stillShown = null; // what the page goes on showing while the record is read again
    function remember(record, saved, paths) {
      unansweredFrame = null;
      failedFramePaths = null;
      snapshot = JSON.stringify(record);
      cached = JSON.parse(snapshot);
      if (progress) {
        // The first step's PUT adds hide defaults. Compare later edits with the server's
        // projection of the groups we saved. Keep the original baseline for all other groups.
        if (!saved) confirmedProgress = JSON.parse(snapshot);
        else paths.forEach(function (path) {
          var group = path.split('.')[0];
          confirmedProgress[group] = saved[group];
        });
      }
      if (def.assigned) def.assigned(funnel, record);
      return cached;
    }
    function read(get) {
      if (cached !== undefined) return cached;
      // A replacement provider can inherit a draft. Save must not join an untimed panel read.
      if (pending && get === sharedRead) return pending;
      var current = pending = (def.context || funnelContext)().then(function (row) {
        if (current !== pending) return pending;
        funnel = row;
        url = row && def.url(row);
        if (!url) {
          why = row && def.why || openFromFunnel;
          cached = null;
          return null;
        }
        function loaded(reply, also) {
          if (current !== pending) return pending;
          etag = reply.etag;
          renewTag = progress && !etag;
          var opened = def.read(reply.body, also && also.body);
          // A new copy starts without a Flow row. Anything already there on this first read is another edit.
          if (flow && inspector.screenId && opened.screens) {
            var copyId = inspector.studio.state().public_id;
            opened.screens = opened.screens.filter(function (row) { return row.section !== copyId; });
          }
          var fresh = remember(opened);
          if (stillShown && fresh.id === JSON.parse(stillShown).id) snapshot = stillShown;
          stillShown = null;
          return fresh;
        }
        // D9/B3: def.also names a second read the record is shown with (the funnel's own values).
        function load(fail) {
          var also = def.also && def.also(funnel);
          if (!also) return get(url).then(function (reply) { return loaded(reply); }, fail);
          return Promise.all([get(url), get(also)]).then(function (replies) {
            return loaded(replies[0], replies[1]);
          }, fail);
        }
        return load(function (error) {
          if (current !== pending) return pending;
          // FULL-V2 (ruling C-34): a record that no longer exists (a saved theme deleted after it was assigned) reads
          // as its stand-in (def.gone: the funnel's own look), so nothing is disabled because of it.
          if (!def.gone || !error || error.status !== 404) throw error;
          funnel = def.gone(row);
          url = def.url(funnel);
          return load();
        });
      }).catch(function (error) {
        if (current !== pending) return pending;
        pending = null;
        // FULL-V2: a disabled control never shows raw server text as its reason, nor the browser's own (a lost connection).
        if (flow && quoteEditor && get === sharedRead) {
          quoteEditor.flowReadFailed = true;
          if (quoteEditor.failFlowRead) quoteEditor.failFlowRead();
        }
        why = flow && quoteEditor ? '${FLOW_READ_ERROR}'
          : error && !error.status && error.name === 'Error' ? error.message : couldNotLoad;
        throw error;
      });
      return pending;
    }
    function openRecord() { return read(sharedRead); }
    function readForSave() { return read(request); }
    function write(record, paths) {
      if (!paths.length) return;
      return Promise.resolve(readForSave()).then(function (loaded) {
        if (!loaded) throw new Error(provider.why);
        var waiting = owner === 'frame' && pendingTheme(funnel.public_id);
        if (waiting) return waiting.then(readForSave);
        // X3 (ruling 3b): a record shared beyond this funnel asks first (def.shared).
        return !def.shared ? loaded : def.shared(funnel, paths).then(function () { return loaded; });
      }).then(function (loaded) {
        // The screen can retain a draft across a local reassignment. Replay
        // only its paths on the newly loaded record, never its old identity.
        if (def.url(funnel) !== url || (owner === 'theme' && !quoteEditor && record.id !== loaded.id)) throw new Error(assignmentChanged);
        // The inspector omits fields put back to their opening values. A failed
        // frame PUT leaves those paths unconfirmed even alongside a new edit.
        if (failedFramePaths) paths = Array.from(new Set(paths.concat(failedFramePaths)));
        var next = JSON.parse(snapshot);
        paths.forEach(function (path) {
          var keys = path.split('.'), rule = popupRules && record.rules[keys[1]];
          if (!rule) return copyPath(next, record, keys, 0);
          // The table beside this panel may have saved another list since: the rule is found by its id, never by its place.
          var stored = next.rules.find(function (item) { return item.id === rule.id && item.popup === rule.popup; });
          if (!stored) throw new Error(ruleGone);
          copyPath(stored, rule, keys.slice(2), 0);
        });
        var onSavedTheme = owner === 'theme' && !funnelOwnTheme(funnel);
        if (!failedFramePaths && !onSavedTheme && JSON.stringify(next) === snapshot) return;
        // The engine keeps its submitted record. Compare later screen edits to that same view.
        var submitted = next;
        var screenEdits = flow && paths.indexOf('screens') !== -1 && inspector.mergeFlowScreenEdits;
        var screenError, checks, confirmed, races = 0;
        if (screenEdits) paths = paths.filter(function (path) { return path !== 'screens'; });
        function acknowledge(saved) {
          remember(confirmed || (flow || progress || popupRules ? submitted : saved), saved, paths);
          if (screenError) {
            screenError.stored = { record: confirmed, paths: ['screens'].concat(paths) };
            throw screenError;
          }
        }
        var themeOwner = owner === 'theme' || owner === 'funnel-theme';
        function send(currentTheme, again) {
          var headers = { 'Content-Type': 'application/json' };
          if (owner === 'frame') headers['X-Look-Version'] = '1';
          if (etag) headers['If-Match'] = etag;
          if (themeOwner) Object.assign(headers, lookVersion);
          var body = def.body ? def.body(next, JSON.parse(snapshot), paths, funnel, currentTheme) : next;
          var method = typeof def.method === 'function' ? def.method(funnel, paths) : def.method || 'PUT';
          var target = def.target ? def.target(funnel, paths) : url;
          function verifyScreens() {
            var failure = Object.assign(new Error('Save not confirmed. Try again.'), { unconfirmed: true });
            // Repeat only a lost request. A response, including a mismatch, ends the check.
            return request(target, { cache: 'no-store' }, function (path, options) {
              return saveFetch(path, options).catch(function () { return saveFetch(path, options); });
            }).then(function (reply) {
              var saved = reply.body && reply.body.settings;
              if (!isObject(saved) || saved.v !== 1) throw failure;
              var rows = saved.screens === undefined ? [] : saved.screens;
              if (!Array.isArray(rows) || !rows.every(function (row) { return row && typeof row.section === 'string'; })) throw failure;
              var baseline = JSON.parse(snapshot);
              checks.forEach(function (check) {
                if (!check(rows, baseline)) screenError = screenError || failure;
              });
              confirmed = baseline;
              acknowledge(saved);
            }, function () { throw failure; });
          }
          function accepted(reply) {
            var saved = next;
            if (reply.body !== null) saved = def.saved ? def.saved(reply.body, next, funnel, paths) : def.read(reply.body);
            var key = inspector.flowKey || JSON.stringify;
            if (flow && (!reply.body || key(saved) !== key(next))) {
              if (screenEdits) return verifyScreens();
              throw Object.assign(new Error(couldNotLoad), { unconfirmed: true });
            }
            renewTag = progress ? !reply.etag || JSON.stringify(saved) !== JSON.stringify(submitted) : !!etag && !reply.etag;
            // This page shows its own rules only: with others in the stored list, the next save reads the list again.
            if (popupRules && JSON.stringify(saved) !== JSON.stringify(submitted)) renewTag = true;
            var before = etag;
            etag = reply.etag;
            acknowledge(saved);
            if (popupRules && quoteEditor && typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('lg:popup-panel-saved', { detail: { rules: JSON.parse(JSON.stringify(saved.rules)), before: before, tag: etag } }));
          }
          return request(target, { method: method, headers: headers, body: JSON.stringify(body) }).then(function (reply) {
            // Templates also replaces the entire frame. Refresh its effective
            // values without making a successful write depend on that read.
            if (reply.body === null && owner === 'frame' && quoteEditor && quoteEditor.acceptPageFrame) {
              return request(target).then(accepted, function () { accepted(reply); });
            }
            return accepted(reply);
          }, function (error) {
            if (owner === 'frame' && (!error.status || error.status === 412)) {
              failedFramePaths = paths;
              if (!error.status) unansweredFrame = next;
              renewTag = true;
            }
            if (owner !== 'frame' && etag && error.status === 412) {
              renewTag = true;
              if (flow) { races++; return renew(); }
              // The section, saved just before in the same Save, can change the quote's screen list (its name, or Show as
              // a pop-up), which the progress tag covers. The settings stand as this page read them: send once more.
              // The pop-up rules likewise: a menu can add its own between the read and this write.
              if ((progress || popupRules) && !again) return renew(error);
            }
            if (screenEdits && error.unconfirmed) return verifyScreens();
            throw error;
          });
        }
        // Before every save of a theme setting: which theme does the funnel use now? Another one than on this page is
        // refused, so a save never changes a theme the funnel has left. An inline copy has no id in either direction.
        function checkedTheme(tries) {
          return request(funnelUrl(funnel, 'theme'), { headers: lookVersion }).then(function (reply) {
            var body = reply.body;
            if (!body || (body.theme !== null && !isObject(body.theme))) throw new Error(couldNotLoad);
            if (themeId(body.theme) !== themeId(funnel.theme_json)) throw new Error(inspector.themeAssignmentChanged || assignmentChanged);
            var kept = funnelValues(funnel, paths);
            // The page took these settings for the shared theme's; the funnel has its own value by now.
            if (owner === 'theme' && !kept && !funnelOwnTheme(funnel) && paths.some(function (path) {
              return !keptByFunnel(path) && !isName(path) && pathValue(body.own, path.split('.').slice(0, 2)) !== undefined;
            })) throw new Error('This funnel has its own value for this setting now. Reload the page to review it.');
            if (onSavedTheme) return def.merge(funnel, paths, record, reply, JSON.parse(snapshot), showStored).catch(function (error) {
              // Stored by someone else since the reading: read and compare again, up to 5 times.
              if (error.status !== 412) throw error;
              if (tries < 5) return checkedTheme(tries + 1);
              throw new Error(changedElsewhere);
            });
            // The version guards the moment between this check and the save.
            etag = reply.etag;
            return send(quoteEditor || owner === 'funnel-theme' ? body : undefined);
          });
        }
        // Only these paths: the page still shows the others as it read them, whatever is stored there by now.
        function showStored(view, stored) {
          var shown = JSON.parse(snapshot);
          stored.forEach(function (path) { copyPath(shown, view, path.split('.'), 0); });
          if (cached === undefined) { // being read again
            snapshot = JSON.stringify(shown);
            if (stillShown) {
              shown = JSON.parse(stillShown);
              stored.forEach(function (path) { copyPath(shown, view, path.split('.'), 0); });
              stillShown = JSON.stringify(shown);
            }
          }
          else remember(shown);
        }
        if (themeOwner) return checkedTheme(0);
        // l6/progress hashes both settings and screens on GET, and its PUT returns
        // the saved settings without a tag (progress-handlers.ts:82-92, 129).
        // A later Save gets a fresh tag. As in progress-style.ts:277-295,
        // keep the other style and check the edited style against its loaded value.
        // refused: the 412 of this same write. It stands when another editor changed the settings themselves.
        function renew(refused) {
          return request(url).then(function (reply) {
            if (!flow && !reply.etag) throw new Error('Could not confirm the latest settings. Try again.');
            var fresh = def.read(reply.body);
            var before = progress ? confirmedProgress : JSON.parse(snapshot);
            var freshText = JSON.stringify(fresh);
            if (refused && !popupRules && freshText !== JSON.stringify(before)) throw refused;
            if (flow) next = submitted;
            if (screenEdits) {
              checks = [];
              screenError = screenEdits(fresh, before, submitted, races >= 3, checks);
              confirmed = JSON.parse(JSON.stringify(submitted));
              copyPath(confirmed, before, ['screens'], 0);
            }
            if (popupRules) {
              mergeRuleEdits(fresh, before, submitted);
              next = fresh;
              etag = reply.etag;
              if (JSON.stringify(next) !== freshText) return send(undefined, !!refused);
              renewTag = JSON.stringify(submitted) !== freshText;
              return remember(submitted);
            }
            paths = paths.filter(function (path) {
              // Frame controls can edit independent leaves of the same group.
              var keys = owner === 'frame' ? path.split('.') : [path.split('.')[0]];
              var current = JSON.stringify(pathValue(fresh, keys));
              var original = JSON.stringify(pathValue(before, keys)), draft = JSON.stringify(pathValue(next, keys));
              if (current === original || current === draft) return true;
              // Undo our unanswered write. A different value belongs to another
              // editor, so a reverted draft yields to it without writing it back.
              if (unansweredFrame && current === JSON.stringify(pathValue(unansweredFrame, keys))) return true;
              if (owner === 'frame' && draft === original) return false;
              throw new Error('These settings changed in another tab or by someone else. Compare the saved values in another editor tab.');
            });
            paths.forEach(function (path) { copyPath(fresh, record, path.split('.'), 0); });
            next = fresh;
            etag = reply.etag;
            if (JSON.stringify(next) === freshText) {
              renewTag = progress && JSON.stringify(submitted) !== freshText;
              if (owner === 'frame') def.saved(reply.body, next, funnel, paths);
              acknowledge(next);
              return;
            }
            if (flow && races >= 3) throw Object.assign(new Error('${CHANGED_ELSEWHERE}'), { status: 412 });
            return send(undefined, true);
          });
        }
        // The rules of this page alone, by their id: the menus and other windows add and change rules in the same list.
        function mergeRuleEdits(fresh, before, edited) {
          var told = false;
          before.rules.forEach(function (was) {
            function same(rule) { return rule.id === was.id && rule.popup === was.popup; }
            var mine = edited.rules.find(same), now = fresh.rules.find(same), shown = JSON.parse(JSON.stringify(was));
            if (!mine) return;
            Object.keys(Object.assign({}, was, mine)).forEach(function (key) {
              if (JSON.stringify(mine[key]) === JSON.stringify(shown[key])) return;
              if (!now) throw new Error('This pop-up rule changed in another editor. Reload the page to review it.');
              if (JSON.stringify(now[key]) !== JSON.stringify(shown[key]) && JSON.stringify(now[key]) !== JSON.stringify(mine[key])) {
                told = true;
                copyPath(was, now, [key], 0);
              } else copyPath(now, mine, [key], 0);
            });
          });
          if (!told) return;
          // Said once: the page now knows the other value, so the next Save counts.
          snapshot = JSON.stringify(before);
          throw new Error(changedElsewhere);
        }
        return flow || renewTag ? renew() : send();
      });
    }
    // Reads again on next use (after another owner changed what this record points at).
    // An unsaved change stays on the page with everything around it, so that is what the next save compares with; only
    // what this page's own press stored counts as seen (sent: the funnel's own values it sent, written: those it chose).
    function forget(sent, written) {
      if (def.seen && (stillShown || cached)) stillShown = def.seen(JSON.parse(stillShown || snapshot), sent, written);
      if (!pending || cached !== undefined) { pending = null; cached = undefined; }
    }
    // The panels read only a record they don't hold: from then on they show what is stored.
    function readForPanel() {
      stillShown = null;
      if (cached) snapshot = JSON.stringify(cached);
      return openRecord();
    }
    var provider = { label: def.label, read: def.seen ? readForPanel : openRecord, current: openRecord, write: def.write ? def.write.bind(def, write, readForSave) : write, forget: forget, get why() {
      var studio = cached === null && (flow || progress) && inspector.studio;
      var section = studio && studio.state && studio.state();
      return section && !section.public_id ? 'Save the section first.' : why;
    } };
    // Keep the inspector's drafts. Replay their paths against the chosen funnel's own record and tag.
    if (owner === 'frame' || flow || progress) provider.forCopy = function (row) {
      def.context = function () { return Promise.resolve(row); };
      funnel = row;
      pending = cached = etag = undefined;
      failedFramePaths = unansweredFrame = null;
    };
    if (owner === 'frame') provider.target = function () { return funnel && funnel.public_id; };
    // With every failed field reverted, saveOwner has no change to submit.
    // Finish the same renewal here, after the inspector has released its draft.
    if (owner === 'frame') provider.finishRetry = function (report) {
      if (report.failed.some(function (item) { return item.owner === owner; })) return report;
      function showSaved() {
        inspector.records(owner, provider, cached);
        return report;
      }
      if (!failedFramePaths) return showSaved();
      return write(JSON.parse(snapshot), failedFramePaths).then(function () {
        report.saved.push(owner);
        return showSaved();
      }, function (error) {
        if (error.unconfirmed) report.unconfirmed = true;
        report.failed.push({ owner: owner, message: error.message });
        return report;
      });
    };
    if (owner === 'frame') provider.needsRetry = function () { return !!failedFramePaths; };
    if (owner === 'frame') provider.advance = function (id, previous, saved) {
      if (!funnel || funnel.public_id !== id || !etag || etag.replace(/^W\//, '') !== previous) return;
      etag = saved.frame_version;
      renewTag = false;
      remember(def.read(saved));
      inspector.records(owner, provider, cached);
    };
    inspector.records(owner, provider);
    return provider;
  }

  // Only a request with this header gets a version tag, and has its If-Match checked (record-etag.ts).
  var lookVersion = ${JSON.stringify(LOOK_VERSION)};
  function funnelUrl(row, field) { return '/funnels/' + encodeURIComponent(row.public_id) + '/' + field; }
  function quoteUrl(row, route) { return '/dyn/' + route + '?quote=' + encodeURIComponent(row.quote_id); }
  function themeId(theme) { return theme && theme.theme_id || ''; }
  function savedThemeUrl(row) {
    var theme = row.theme_json;
    return theme && typeof theme.theme_id === 'string' && theme.theme_id.trim() && Object.keys(theme).length === 1
      ? '/themes/' + encodeURIComponent(theme.theme_id) : null;
  }
  function savedThemeBody(record, before) {
    var body = JSON.parse(JSON.stringify(record));
    delete body.id;
    // PATCH shallow-merges each group (themes-handlers.ts:480) and replaces
    // individual dyn groups (themes-handlers.ts:164). Send explicit clears.
    Object.keys(before).forEach(function (key) {
      if (key === 'id') return;
      if (key === 'dyn' && !body.dyn) body.dyn = {};
      if (!own(body, key)) body[key] = null;
      else if (before[key] && typeof before[key] === 'object' && body[key] && typeof body[key] === 'object') {
        Object.keys(before[key]).forEach(function (field) {
          if (!own(body[key], field)) body[key][field] = null;
        });
      }
    });
    return body;
  }
  // C-34: a funnel with no saved theme keeps these settings (message look, picture tiles…) in its own theme
  // settings' dyn group; its edits write only the edited groups there (PUT /funnels/:id/theme {dyn}).
  function funnelOwnTheme(row) {
    var theme = row && row.theme_json;
    return !!row && (row.savedThemeGone === true || !(theme && typeof theme === 'object' && own(theme, 'theme_id')));
  }
  // FULL-V2 (ruling C-34): a saved theme deleted after it was assigned is treated as no saved theme: the rows open on
  // the funnel's own look (PUT /funnels/:id/theme {dyn}); an untouched editor writes nothing.
  function savedThemeGone(row) {
    var copy = {};
    Object.keys(row).forEach(function (key) { copy[key] = row[key]; });
    copy.savedThemeGone = true;
    return copy;
  }
  var ownStyleOnly = 'This setting belongs to a saved theme. Assign a saved theme to this funnel on its Themes tab to change it.';
  var inlineSettings = ${jsonForScriptTag(Object.fromEntries(Object.keys(INLINE_THEME_LABELS).map(path => [path, inlineThemeRefusal(path)])))};
  var editingInline = false;
  function setsInlineValue(record, path) {
    return own(inlineSettings, path) && pathValue(record, path.split('.')) != null;
  }
  // Several chip rows have no empty choice. The strict PUT needs every remaining
  // setting cleared together, so offer one removal on the affected theme panels.
  function showInlineRemoval(record) {
    if (!quoteEditor) return;
    var paths = editingInline && record ? Object.keys(inlineSettings).filter(function (path) {
      return setsInlineValue(record, path);
    }) : [];
    ['theme-fonts', 'part-defaults'].forEach(function (entry) {
      var panel = root.querySelector('[data-insp-entry="' + entry + '"]');
      if (!panel) return;
      var previous = panel.querySelector('[data-insp-inline-remove]');
      if (previous) previous.parentNode.removeChild(previous);
      if (!paths.length) return;
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-sm btn-outline';
      button.setAttribute('data-insp-inline-remove', '');
      button.textContent = 'Remove settings that need a saved theme';
      button.addEventListener('click', function () {
        var labels = ${jsonForScriptTag(INLINE_THEME_LABELS)};
        if (!window.confirm('Remove these settings from this funnel now?\n' + paths.map(function (path) { return labels[path]; }).join('\n'))) return;
        button.disabled = true;
        savedThemeRecord.write({}, paths).then(function () {
          paths.forEach(function (path) { inspector.overtake('theme', path, undefined); });
          inspector.refreshChanges(true);
        }, function (error) {
          button.disabled = false;
          window.alert(error.message);
        });
      });
      panel.appendChild(button);
    });
  }
  // What needs a saved theme stays pending and says why; everything else in the same Save is stored.
  var inlineStored = [];
  function showInlineRefusals(changes) {
    var messages = [];
    var previous = root.querySelectorAll('[data-insp-inline-refusal]');
    var theme = editingInline && changes.some(function (change) { return own(inlineSettings, change.path); }) &&
      inspector.collectOwners().find(function (item) { return item.owner === 'theme'; });
    if (theme) changes.forEach(function (change) {
      if (!setsInlineValue(theme.record, change.path)) return;
      var message = inlineSettings[change.path];
      if (messages.indexOf(message) !== -1) return;
      messages.push(message);
      var row = root.querySelector('[data-insp-control="' + change.control + '"]');
      if (!row) return;
      if (!row.querySelector('[data-insp-inline-refusal]')) {
        var note = document.createElement('p');
        note.className = 'form-help';
        note.setAttribute('role', 'alert');
        note.setAttribute('data-insp-inline-refusal', '');
        note.textContent = message;
        row.appendChild(note);
      }
    });
    Array.prototype.forEach.call(previous, function (note) {
      if (messages.indexOf(note.textContent) === -1) note.parentNode.removeChild(note);
    });
    return messages;
  }
  if (!Array.isArray(themeFunnels) && inspector.on && inspector.changes && inspector.saveOwners) {
    inspector.on('changes', showInlineRefusals);
    var saveOwners = inspector.saveOwners;
    inspector.saveOwners = function (options) {
      if (!editingInline || (options && options.except && options.except.indexOf('theme') !== -1)) return saveOwners(options);
      var before = inspector.changes();
      var refusals = showInlineRefusals(before);
      if (!refusals.length) return saveOwners(options);
      inlineStored = [];
      return saveOwners(options).then(function (report) {
        inspector.refreshChanges(true);
        var left = inspector.changes();
        function names(list) {
          return list.map(function (change) { return change.label; }).filter(function (label, i, all) { return all.indexOf(label) === i; }).join(', ');
        }
        function isLeft(change) {
          return inlineStored.indexOf(change.path) === -1 &&
            left.some(function (item) { return item.control === change.control && item.path === change.path && item.part === change.part; });
        }
        // Of what was there at the press: a value typed since is a new change, not a refused one.
        var stored = names(before.filter(function (change) { return !isLeft(change); })), kept = names(before.filter(isLeft));
        // The quote editor's Save knows a changed assignment by its exact words.
        var first = report.failed.find(function (failure) { return failure.message !== assignmentChanged; });
        if (first && kept && before.length > refusals.length) {
          first.message = (stored ? 'Saved: ' + stored + '. Not saved: ' + kept + '. ' : 'Nothing was saved. ') + first.message;
        }
        return report;
      });
    };
  }
  // Every page with a Page frame panel, the Themes page too: a value put back after a refusal is no change any more,
  // yet another one may be stored. Save stays on until the panel has shown what is stored.
  if (inspector.saveOwners) {
    var saveAll = inspector.saveOwners, canSave = inspector.canSave;
    inspector.saveOwners = function (options) {
      var retry = pageFrame.needsRetry() && (!options || !options.except || options.except.indexOf('frame') === -1);
      var saving = saveAll(options);
      return retry ? saving.then(pageFrame.finishRetry) : saving;
    };
    if (canSave) inspector.canSave = function () { return canSave() || pageFrame.needsRetry(); };
  }
  // Two windows on one theme: only a press made after a refusal stores this window's choice. A press is counted when it is
  // made: both saves of the Studio's Save carry the same one, and a double press is one, however fast the refusal came.
  var changedElsewhere = 'Someone else changed this setting. Save again to use yours.';
  var presses = 0, pressedAt = 0, turn = 0, pressNumbers = new WeakMap();
  var refusedAt = Object.create(null); // record and path: the last press made before its refusal
  if (inspector.saveOwners && inspector.notePress && inspector.enqueue) {
    var notePress = inspector.notePress, savePress = inspector.saveOwners;
    inspector.notePress = function () {
      var press = notePress();
      if (Date.now() - pressedAt >= 300) presses++;
      pressedAt = Date.now();
      pressNumbers.set(press, presses);
      return press;
    };
    inspector.saveOwners = function (options) {
      var press = options && options.press || inspector.notePress();
      inspector.enqueue(function () { turn = pressNumbers.get(press); });
      return savePress(Object.assign({}, options, { press: press }));
    };
  }
  var savedThemeRecord = null;
  // D9/B3 (owner decision, 12-17: "the funnel's own edit wins for values edited after the release"): in a funnel's
  // own editor (the quote editor) a funnel on a saved theme keeps what is edited here as its own values beside
  // theme_id, at the saved theme record's own places (PUT /funnels/:id/theme {theme_json}); the saved theme and every
  // other funnel on it stay as they are. The theme's name stays the saved theme's own (renamed on it, as before).
  function isObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
  function isName(path) { return path.split('.')[0] === 'name'; }
  // Outside the funnel's own editor that holds only where the funnel already has its own value (a whole-funnel press
  // stored it): there an edit of the saved theme would change the other funnels and not this one.
  var ownValues = {};
  function keptByFunnel(path) {
    return !isName(path) && (!!quoteEditor ||
      pathValue(ownValues, path.split('.').slice(0, 2)) !== undefined);
  }
  function funnelValues(row, paths) {
    return !funnelOwnTheme(row) && !!savedThemeUrl(row) && (!paths || paths.every(keptByFunnel));
  }
  function pathValue(object, keys) {
    return keys.reduce(function (node, key) { return isObject(node) && own(node, key) ? node[key] : undefined; }, object);
  }
  function checkInlineTheme(record, paths) {
    if (paths.some(function (path) {
      if (own(inlineSettings, path)) return setsInlineValue(record, path);
      var keys = path.split('.');
      return (keys[0] === 'controls' || keys[0] === 'roles' || path === 'typography.font_media') &&
        pathValue(record, keys) !== undefined;
    })) throw new Error(ownStyleOnly);
  }
  function inlineThemeBody(theme, record, paths) {
    paths.forEach(function (path) {
      var keys = path.split('.');
      if (own(inlineSettings, path) && pathValue(record, keys) == null) {
        // An empty controls group is itself unknown to the strict theme save.
        var group = theme[keys[0]];
        if (isObject(group)) {
          delete group[keys[1]];
          if (!Object.keys(group).length) delete theme[keys[0]];
        }
      } else copyPath(theme, record, keys, 0);
    });
    return { theme_json: theme };
  }
  // The saved theme with the funnel's own values on top, merged as a PATCH of the saved theme merges them (each group
  // key by key, each named dyn group whole: designs/theme.ts withFunnelOwnValues) — what this funnel draws.
  function withOwnValues(item, values) {
    if (!item || !Object.keys(values).length) return item;
    var view = JSON.parse(JSON.stringify(item));
    Object.keys(values).forEach(function (key) {
      if (!isObject(values[key])) { view[key] = values[key]; return; }
      if (!isObject(view[key])) view[key] = {};
      Object.keys(values[key]).forEach(function (field) { view[key][field] = values[key][field]; });
    });
    return view;
  }
  // Order 98: the message settings this funnel gave up on this page, for the box's Undo.
  var givenBack = null;
  function registerSavedTheme() {
    var savedItem = null;
    showInlineRemoval(null);
    ownValues = {};
    showToastWayBack();
    // Order 98 (S0, REQUESTS row 2476): Soft, Rounded and Under the answers are choices this funnel stores, so no option
    // of these rows means "as the theme". Where the funnel has message settings of its own, one button gives them back.
    // The funnel keeps them as one group, so they go together: one kept value would hold the others at today's theme.
    // The Studio's own Undo is about the section, so the box itself offers one: it puts the whole group back.
    function showToastWayBack() {
      Array.prototype.forEach.call(root.querySelectorAll('[data-insp-toast-theme]'), function (item) { item.parentNode.removeChild(item); });
      if (quoteEditor || !savedItem) return;
      var own = pathValue(ownValues, ['dyn', 'toast']) !== undefined;
      if (!own && (!givenBack || givenBack.theme !== savedItem.id)) return;
      Array.prototype.forEach.call(root.querySelectorAll('[data-insp-control]'), function (row) {
        if ((row.getAttribute('data-insp-control') || '').slice(-37) !== '/message-after-an-answer/message-look') return;
        var box = document.createElement('div'), button = document.createElement('button'), note = document.createElement('p');
        box.setAttribute('data-insp-toast-theme', '');
        button.type = 'button';
        button.className = 'btn btn-sm btn-outline';
        button.textContent = own ? 'Follow the theme' : 'Undo';
        note.className = 'form-help';
        note.setAttribute('role', 'status');
        note.textContent = own ? 'This funnel has its own message settings. Following the theme gives back all four: look, corners, place and motion.'
          : 'Messages follow the theme now: look, corners, place and motion. Undo brings this funnel\'s own back.';
        button.addEventListener('click', function () { keepToast(own ? null : givenBack.toast, button, note); });
        box.appendChild(button);
        box.appendChild(note);
        row.parentNode.insertBefore(box, row);
      });
    }
    // toast: this funnel's own message settings, all of them; null gives them up for the theme's.
    function keepToast(toast, button, note) {
      if (!toast && !window.confirm('Follow the theme again for messages after an answer in this funnel? The look, corners, place and motion set for this funnel are removed.')) return;
      button.disabled = true;
      note.setAttribute('role', 'status');
      note.textContent = 'Saving…';
      var theme = savedItem, before;
      funnelContext().then(function (row) {
        var url = funnelUrl(row, 'theme');
        return request(url, { headers: lookVersion }).then(function (reply) {
          if (themeId(reply.body.theme) !== theme.id) throw new Error(assignmentChanged);
          var dyn = JSON.parse(JSON.stringify(reply.body.own && reply.body.own.dyn || {}));
          before = dyn.toast;
          if (toast && before) throw new Error('This funnel has its own message settings again. Reload the page to review them.');
          if (toast) dyn.toast = toast;
          else delete dyn.toast;
          var headers = Object.assign({ 'Content-Type': 'application/json' }, lookVersion);
          if (reply.etag) headers['If-Match'] = reply.etag;
          // Only the edited group: the server keeps the others and removes a group sent as null.
          return request(url, { method: 'PUT', headers: headers,
            body: JSON.stringify({ theme_json: { theme_id: theme.id, dyn: Object.keys(dyn).length ? dyn : null } }) });
        });
      }).then(function () {
        givenBack = !toast && before ? { theme: theme.id, toast: before } : null;
        if (!isObject(ownValues.dyn)) ownValues.dyn = {};
        if (toast) ownValues.dyn.toast = toast;
        else delete ownValues.dyn.toast;
        // A pick in these rows that was not saved yet goes with them.
        ['dyn.toast', 'dyn.toast.style', 'dyn.toast.corner', 'dyn.toast.place'].forEach(function (path) {
          var value = pathValue({ dyn: { toast: toast || pathValue(theme, ['dyn', 'toast']) } }, path.split('.'));
          inspector.overtake('theme', path, value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
        });
        inspector.refreshChanges(true);
        showToastWayBack();
        inspector.rereadTheme({ dyn: toast ? { toast: toast } : null }, { dyn: { toast: null } });
      }).catch(function (error) {
        button.disabled = false;
        note.setAttribute('role', 'alert');
        note.textContent = error.message || String(error);
      });
    }
    // The Studio's rows store their standard choice (Soft, Rounded, Dims…) as no value. That is a choice, not a clearing,
    // so the funnel keeps it as its value, as the quote editor's rows do. null: the row can't show a stored value for it,
    // so the funnel's group stays without one.
    var standardChoice = { 'dyn.toast.style': 'soft', 'dyn.toast.corner': 'rounded', 'dyn.toast.place': 'inline',
      'dyn.card_look.picture': 'square', 'dyn.card_look.label': 'plain', 'dyn.card_look.selected_band': null,
      'dyn.popups.page_behind': null };
    // One own value per place a PATCH merges (a group's key, a named dyn group, or a top-level setting): the
    // edited path goes on the funnel's stored group, or on the saved theme's where it has none. A cleared path drops the
    // funnel's value, so the saved theme's shows again.
    function editOwnValues(values, record, path) {
      var keys = path.split('.'), saved = savedItem || {};
      var place = keys.slice(0, keys[0] === 'dyn' || isObject(record[keys[0]]) || isObject(saved[keys[0]]) ? 2 : 1);
      var shown = pathValue(record, place), value = pathValue(record, keys);
      if (value === undefined || value === null) {
        var follows = quoteEditor || !own(standardChoice, path), group = pathValue(values, place);
        // Another window gave the funnel's group up: the standard choice stands against the saved theme's value.
        if (group === undefined && !follows && pathValue(saved, keys) !== undefined) group = pathValue(saved, place);
        if (place.length < keys.length && group !== undefined) {
          shown = JSON.parse(JSON.stringify(group || {}));
          copyPath(shown, follows && pathValue(saved, place) || {}, keys.slice(place.length), 0);
          if (!follows && standardChoice[path]) shown[keys[2]] = standardChoice[path];
          // The server refuses a group without a value beside theme_id.
          if (!Object.keys(shown).length) {
            if (pathValue(saved, keys) !== undefined) throw new Error('This funnel can\'t keep this choice beside its theme. Pick another one.');
            shown = undefined;
          }
        } else shown = undefined;
        if (JSON.stringify(shown) === JSON.stringify(pathValue(saved, place))) shown = undefined;
      } else if (place.length < keys.length) {
        shown = JSON.parse(JSON.stringify(pathValue(values, place) || pathValue(saved, place) || {}));
        copyPath(shown, pathValue(record, place), keys.slice(place.length), 0);
      }
      var parent = place.length === 2 ? (values[place[0]] = isObject(values[place[0]]) ? values[place[0]] : {}) : values;
      if (shown === undefined) delete parent[place[place.length - 1]];
      else parent[place[place.length - 1]] = JSON.parse(JSON.stringify(shown));
      if (place.length === 2 && !Object.keys(parent).length) delete values[place[0]];
    }
    // A save mixing settings of both: the funnel's own go to the funnel, the others (the name) to the saved theme. The
    // shared half goes first, with its question: a No then saves nothing. A later failure says which half is saved.
    // Part of the record itself: the theme pages register a copy of it (screens-theme.ts), so a later change is not seen.
    function writeParts(write, read, record, paths) {
      if (!paths.length) return;
      // Read first: which half a setting belongs to depends on the funnel's own values.
      return Promise.resolve(read()).then(function (loaded) {
        if (editingInline) {
          var blocked = paths.filter(function (path) { return setsInlineValue(record, path); });
          if (blocked.length) {
            var refusal = new Error(blocked.map(function (path) { return inlineSettings[path]; }).join(' '));
            var allowed = paths.filter(function (path) { return blocked.indexOf(path) === -1; });
            if (!allowed.length) throw refusal;
            var rest = JSON.parse(JSON.stringify(record));
            blocked.forEach(function (path) { copyPath(rest, loaded || {}, path.split('.'), 0); });
            return Promise.resolve(write(rest, allowed)).then(function () {
              inlineStored = allowed;
              refusal.stored = { record: rest, paths: allowed };
              throw refusal;
            });
          }
        }
        var kept = paths.filter(keptByFunnel), shared = paths.filter(function (path) { return !keptByFunnel(path); });
        if (!kept.length || !shared.length) return write(record, paths);
        return Promise.resolve(write(record, shared)).then(function () {
          return Promise.resolve(write(record, kept)).catch(function (error) {
            var half = new Error('The shared theme is saved. The settings of this funnel only are not saved' + (quoteEditor && error.status === 422 ? '. Try again.' : ': ' + error.message));
            half.unconfirmed = error.unconfirmed;
            half.stored = { record: record, paths: shared };
            throw half;
          });
        });
      });
    }
    savedThemeRecord = register('theme', {
      write: writeParts,
      label: 'Saved theme',
      method: function (row, paths) { return funnelOwnTheme(row) || funnelValues(row, paths) ? 'PUT' : 'PATCH'; },
      url: function (row) { return funnelOwnTheme(row) ? funnelUrl(row, 'theme') : savedThemeUrl(row); },
      target: function (row, paths) { return funnelValues(row, paths) ? funnelUrl(row, 'theme') : this.url(row); },
      also: function (row) { return funnelValues(row) ? funnelUrl(row, 'theme') : null; },
      gone: savedThemeGone,
      // A saved theme answers {item}. An inline copy answers {theme}. Outside
      // the quote editor this provider only owns the inline dyn group.
      // D9/B3: in the funnel's editor the saved theme shows with the funnel's own values ('own') on top.
      read: function (body, also) {
        if (body && own(body, 'item')) {
          savedItem = body.item;
          // Own values belong to the theme they stand beside: another theme by now, and they are not laid on this one.
          if (also) ownValues = isObject(also.own) && themeId(also.theme) === savedItem.id ? also.own : {};
          showToastWayBack();
          return withOwnValues(savedItem, ownValues);
        }
        var theme = body && body.theme;
        if (quoteEditor && !own(theme, 'theme_id')) return theme || {};
        var dyn = theme && !own(theme, 'theme_id') && theme.dyn && typeof theme.dyn === 'object' ? theme.dyn : null;
        return dyn ? { dyn: JSON.parse(JSON.stringify(dyn)) } : {};
      },
      saved: function (reply, next, row, paths) {
        if (!funnelValues(row, paths)) return this.read(reply);
        ownValues = isObject(reply && reply.own) ? reply.own : {};
        showToastWayBack();
        return withOwnValues(savedItem, ownValues);
      },
      // What the page shows after a press of its own. Without written: a Reset took Cards settings of the funnel away.
      seen: function (shown, sent, written) {
        if (!savedItem) return null;
        var values = {};
        Object.keys(sent || {}).forEach(function (key) { if (isObject(sent[key])) values[key] = sent[key]; });
        var stored = withOwnValues(savedItem, values);
        function take(tree, keys) {
          if (isObject(tree)) Object.keys(tree).forEach(function (key) { take(tree[key], keys.concat(key)); });
          else copyPath(shown, stored, keys, 0);
        }
        if (written) take(written, []);
        else if (own(sent, 'card_defaults')) Object.keys(shown.card_defaults || {}).forEach(function (key) {
          if (!own(sent.card_defaults, key)) copyPath(shown, stored, ['card_defaults', key], 0);
        });
        return JSON.stringify(shown);
      },
      // A save on a saved theme, or beside it: only the edited settings go on what is stored now. One that somebody else
      // changed meanwhile refuses the whole save, and the page then knows the other value.
      merge: function (row, paths, record, reply, shown, showStored) {
        var def = this, kept = funnelValues(row, paths), url = def.target(row, paths);
        // Emptying a group's last value reports its parents too. They are no change of their own.
        var parents = paths.filter(function (path) { return paths.some(function (other) { return other.indexOf(path + '.') === 0; }); })
          .sort(function (a, b) { return b.length - a.length; });
        var edited = paths.filter(function (path) { return parents.indexOf(path) === -1; });
        return request(savedThemeUrl(row), { headers: lookVersion }).then(function (theme) {
          if (!theme.body || !theme.body.item) throw new Error(couldNotLoad);
          savedItem = theme.body.item;
          var before = reply.body.own || {}, values = JSON.parse(JSON.stringify(before));
          var fresh = kept ? withOwnValues(savedItem, before) : savedItem, next, body;
          if (kept) {
            edited.forEach(function (path) { editOwnValues(values, record, path); });
            next = withOwnValues(savedItem, values);
          } else {
            next = JSON.parse(JSON.stringify(savedItem));
            edited.forEach(function (path) { copyPath(next, record, path.split('.'), 0); });
            // The server refuses a group without a value; the other window may have cleared the rest of it.
            edited.forEach(function (path) {
              var group = path.split('.').slice(0, 2);
              if (group[0] === 'dyn' && JSON.stringify(pathValue(next, group)) === '{}') delete next.dyn[group[1]];
            });
            parents.forEach(function (path) {
              if (JSON.stringify(pathValue(next, path.split('.'))) === '{}') copyPath(next, {}, path.split('.'), 0);
            });
          }
          // No value and the stored standard choice are the same choice.
          function choice(from, path) {
            var value = pathValue(from, path.split('.'));
            return JSON.stringify(value === undefined && own(standardChoice, path) ? standardChoice[path] : value);
          }
          function same(a, b, path) { return choice(a, path) === choice(b, path); }
          var changed = [];
          var refused = edited.filter(function (path) {
            if (same(fresh, next, path)) return false;
            if (!same(fresh, shown, path)) { changed.push(path); refusedAt[url + ' ' + path] = presses; }
            return refusedAt[url + ' ' + path] >= turn;
          });
          if (changed.length) showStored(fresh, changed);
          if (refused.length) throw new Error(changedElsewhere);
          if (kept) {
            // Only the edited groups: the server keeps the others and removes a group sent as null.
            var groups = { theme_id: savedItem.id };
            edited.forEach(function (path) {
              var key = path.split('.')[0];
              groups[key] = own(values, key) ? values[key] : null;
            });
            body = { theme_json: groups };
          } else body = def.body(next, savedItem, edited, row);
          // Stored already, by the other window.
          if (kept ? JSON.stringify(values) === JSON.stringify(before) : !Object.keys(body).length) return showStored(next, edited);
          var headers = Object.assign({ 'Content-Type': 'application/json' }, lookVersion), tag = kept ? reply.etag : theme.etag;
          if (tag) headers['If-Match'] = tag;
          return request(url, { method: def.method(row, paths), headers: headers, body: JSON.stringify(body) }).then(function (saved) {
            showStored(saved.body === null ? next : def.saved(saved.body, next, row, paths), edited);
          });
        });
      },
      body: function (record, before, paths, row, current) {
        // A screen opened on a preset keeps its bindings after a local copy.
        // The dyn-only edit below still uses the server's group merge.
        if (current && !themeId(current.theme) && paths.some(function (path) {
          return !isName(path) && path.split('.')[0] !== 'dyn';
        })) {
          checkInlineTheme(record, paths);
          return inlineThemeBody(current.theme || {}, record, paths);
        }
        var body = savedThemeBody(record, before);
        if (!before || own(before, 'id')) {
          // C-37: a saved theme's PATCH carries only what changed (PATCH merges each group and replaces each named
          // dyn group), so a saved-theme edit writes only the edited setting's group.
          var changed = {};
          Object.keys(body).forEach(function (key) {
            if (key === 'dyn') {
              var groups = {};
              Object.keys(body.dyn || {}).forEach(function (group) {
                if (JSON.stringify(body.dyn[group]) !== JSON.stringify(before && before.dyn && before.dyn[group])) groups[group] = body.dyn[group];
              });
              if (Object.keys(groups).length) changed.dyn = groups;
            } else if (JSON.stringify(body[key]) !== JSON.stringify(before && before[key])) changed[key] = body[key];
          });
          return changed;
        }
        Object.keys(body).forEach(function (key) {
          if (key !== 'dyn' && JSON.stringify(body[key]) !== JSON.stringify(before[key])) throw new Error(ownStyleOnly);
        });
        // Each group is sent whole (the server replaces only the groups named). A group left with no settings is
        // removed, so the funnel is back to its defaults (absent = today).
        var dyn = JSON.parse(JSON.stringify(record.dyn || {}));
        Object.keys((before && before.dyn) || {}).forEach(function (key) { if (!own(dyn, key)) dyn[key] = null; });
        Object.keys(dyn).forEach(function (key) {
          var group = dyn[key];
          if (group && typeof group === 'object' && !Object.keys(group).length) dyn[key] = null;
          if (JSON.stringify(dyn[key]) === JSON.stringify(before && before.dyn && before.dyn[key])) delete dyn[key];
        });
        return { dyn: dyn };
      },
      // D9/B3: a funnel-editor save changes nothing shared, so nothing is asked.
      shared: function (row, paths) { return funnelValues(row, paths) ? Promise.resolve() : askSharedTheme(row); },
      // C-37: checked once, when the theme record is first read (the panel's reads stay lazy).
      assigned: function (row, record) {
        editingInline = funnelOwnTheme(row);
        showInlineRemoval(record);
        checkEngine(row);
      }
    });
  }
  // X3 (ruling 3b): a saved theme used by other funnels changes for all of them; ask once per page, as the
  // whole-funnel look does before it changes every part of a kind.
  var sharedAnswer = {};
  function askSharedTheme(row) {
    var id = row && !row.savedThemeGone && row.theme_json && row.theme_json.theme_id;
    if (!id) return Promise.resolve();
    if (!sharedAnswer[id]) sharedAnswer[id] = request('/themes/' + encodeURIComponent(id) + '/funnels').then(function (reply) {
      var items = (reply.body && reply.body.items) || [];
      if (items.length < 2) return;
      var names = items.map(function (item) { return item.funnel_name || item.public_id; });
      if (!window.confirm('This theme is used by ' + items.length + ' funnels — change it for all?\n\n' + names.join('\n'))) {
        throw new Error('Not saved. The theme is unchanged.');
      }
    });
    return sharedAnswer[id].catch(function (error) { delete sharedAnswer[id]; throw error; });
  }
  var funnelTheme = register('funnel-theme', {
    label: 'Funnel theme',
    url: function (row) { return funnelUrl(row, 'theme'); },
    // C-34: the funnel's own dyn group belongs to the saved-theme rows (owner 'theme'); the server keeps it when an
    // inline theme is saved without it.
    read: function (body) {
      var theme = body.theme || {};
      if (!own(theme, 'dyn')) return theme;
      var rest = {};
      Object.keys(theme).forEach(function (key) { if (key !== 'dyn') rest[key] = theme[key]; });
      return rest;
    },
    body: function (record, before, paths, row, current) {
      if (!current) return { theme_json: record };
      return inlineThemeBody(this.read(current), record, paths);
    },
    assigned: function (row, record) {
      if (quoteEditor) return;
      var previous = savedThemeUrl(row);
      row.theme_json = record;
      if (savedThemeUrl(row) !== previous) registerSavedTheme();
    }
  });
  if (typeof inspector.action === 'function') {
    var looks = ${jsonForScriptTag(looks)};
    var promotions = Promise.resolve();
    var funnelOwnBody = ${embedFn(funnelOwnBody)};
    Array.prototype.forEach.call(root.querySelectorAll('[data-insp-entry]'), function (panel) {
      var id = panel.getAttribute('data-insp-entry');
      var row = panel.querySelector('[data-insp-control="' + id + '/style/look-for-the-whole-funnel"]');
      // No Card part draws card_defaults, only the main card of each screen does: the press would change something else
      // than it says. It is back once the kind is listed and writes the Card's own look. Reset clears only this Card's
      // own settings, so it stays, without the heading that speaks of the whole funnel.
      if (row && id === 'part-card' && ${JSON.stringify(FUNNEL_LOOK_ROLES)}.indexOf('info_card') === -1) {
        Array.prototype.forEach.call(row.querySelectorAll('.form-label,[data-insp-action="look-funnel-default"]'), function (item) { item.hidden = true; });
      }
      if (own(looks, id)) return;
      if (row && !(inspector.installPartLook && inspector.installPartLook(row, id))) row.hidden = true;
    });
    function partLook(ctx) {
      var id = ctx.controlId.split('/')[0];
      return ctx.owner === 'part' && ctx.record && own(looks, id) ? looks[id] : null;
    }
    function resetLook(ctx) {
      var look = partLook(ctx);
      if (!look) return;
      var paths = [];
      look.targets.forEach(function (target) { paths = paths.concat(target.clears); });
      inspector.clearPaths(paths);
    }
    function lookMessage(message) {
      if (typeof showMoveNote === 'function') showMoveNote(message);
      else window.alert(message);
    }
    // Shown under the buttons, where the person pressed: the Studio's own note is out of sight on the Style tab.
    function lookNote(ctx, text, refused) {
      Array.prototype.forEach.call(root.querySelectorAll('[data-insp-control="' + ctx.controlId + '"]'), function (field) {
        if (field.closest('[hidden]') || (field.getClientRects && !field.getClientRects().length)) return;
        var note = field.querySelector('[data-look-funnel-note]');
        if (!note) {
          note = document.createElement('p');
          note.className = 'form-help';
          note.setAttribute('role', 'status');
          note.setAttribute('data-look-funnel-note', '');
          field.appendChild(note);
        }
        note.setAttribute('role', refused ? 'alert' : 'status');
        note.textContent = text;
      });
    }
    function lookFailure(error) {
      var body = error.body || {};
      var reasons = (Array.isArray(body.problems) ? body.problems : []).filter(function (problem) {
        return problem && problem.severity !== 'warning' && problem.message;
      }).map(function (problem) { return problem.message; });
      Object.keys(body.fields || {}).forEach(function (key) { reasons.push(body.fields[key]); });
      lookMessage(reasons.length ? reasons.join(' ') : error.message || String(error));
    }
    // The look's values in a theme record of the funnel; returns the paths that changed.
    function putDefaults(record, look, values) {
      var paths = [];
      look.targets.forEach(function (target) {
        if (copyPath(record, values, target.path.split('.'), 0)) paths.push(target.path);
      });
      // An exact corner size wins over the named one, so the card would keep its old corners.
      if (own(values.card_defaults, 'radius') && values.card_defaults.radius !== undefined &&
        copyPath(record, {}, ['card_defaults', 'radius_px'], 0)) paths.push('card_defaults.radius_px');
      return paths;
    }
    function keepBesideSavedTheme(look, values, reference) {
      return Promise.resolve(savedThemeRecord.current()).then(function (theme) {
        if (!theme) throw new Error(savedThemeRecord.why);
        if (!own(theme, 'id')) {
          // The saved theme is gone: the funnel's own theme replaces the dangling reference (as its own style rows do).
          var inline = JSON.parse(JSON.stringify(reference));
          delete inline.theme_id;
          var paths = ['theme_id'].concat(putDefaults(inline, look, values));
          return Promise.resolve(funnelTheme.write(inline, paths)).then(function () {
            inspector.records('funnel-theme', funnelTheme);
          });
        }
        var edited = {};
        look.targets.forEach(function (target) {
          var keys = target.path.split('.'), saved = target.saved.split('.');
          var value = own(values, keys[0]) ? values[keys[0]][keys[1]] : undefined;
          // A part with no value of its own already draws the funnel's default: that key stays as it is.
          if (value === undefined) return;
          if (!own(edited, saved[0])) edited[saved[0]] = {};
          edited[saved[0]][saved[1]] = value;
        });
        if (!Object.keys(edited).length) return;
        var sent;
        return funnelContext().then(function (row) {
          var url = funnelUrl(row, 'theme');
          return request(url, { headers: lookVersion }).then(function (reply) {
            if (!reply.body.theme || reply.body.theme.theme_id !== theme.id) throw new Error(assignmentChanged);
            var headers = Object.assign({ 'Content-Type': 'application/json' }, lookVersion);
            if (reply.etag) headers['If-Match'] = reply.etag;
            // As in putDefaults; null also switches off the saved theme's exact size, for this funnel only.
            var ownCard = reply.body.own && reply.body.own.card_defaults;
            if (own(edited.card_defaults, 'radius') && (own(ownCard, 'radius_px') || own(theme.card_defaults, 'radius_px'))) {
              edited.card_defaults.radius_px = null;
            }
            sent = funnelOwnBody(reply.body, theme, edited);
            return request(url, { method: 'PUT', headers: headers, body: JSON.stringify(sent) });
          });
        }).then(function () { inspector.rereadTheme(sent.theme_json, edited); });
      });
    }
    inspector.action('look-funnel-reset', resetLook);
    inspector.action('look-funnel-default', function pressDefault(ctx, today) {
      // Both captions belong to one catalogue control. C5 dispatch includes the clicked caption.
      if (ctx.caption === '${RESET_CAPTION}') return resetLook(ctx);
      var look = partLook(ctx);
      if (!look) return;
      Array.prototype.forEach.call(root.querySelectorAll('[data-look-funnel-note]'), function (note) { note.parentNode.removeChild(note); });
      var values = {};
      var unstorable = false;
      try {
        // Studio Save can install a collected clone before the open panel receives it.
        var selected = ctx.studio && typeof ctx.studio.selected === 'function' && ctx.studio.selected();
        var node = selected && selected.question_id && selected.question_id === ctx.record.question_id ? selected : ctx.record;
        var part = inspector.collect(node).record;
        look.targets.forEach(function (target) {
          var keys = target.path.split('.');
          var group = keys[0];
          if (!own(values, group)) values[group] = {};
          values[group][keys[1]] = target.from.split('.').reduce(function (record, key) {
            return own(record, key) ? record[key] : undefined;
          }, part);
          if (target.values && values[group][keys[1]] !== undefined && target.values.indexOf(values[group][keys[1]]) === -1) {
            unstorable = true;
          }
        });
      } catch (error) { lookFailure(error); return; }
      // FULL-U1 (sweep B2 ii): only a look the funnel default can store is offered for every part (never a refused write).
      if (unstorable) {
        var why = 'A text link can\'t be the look for every ' + look.name + ': the funnel default is Filled, Outline or Soft. Pick one of those looks, then use it for every ' + look.name + '.';
        lookMessage(why);
        lookNote(ctx, why, true);
        return;
      }
      var shown = {};
      look.targets.forEach(function (target) {
        var keys = target.path.split('.');
        if (values[keys[0]][keys[1]] !== undefined) shown[target.from] = values[keys[0]][keys[1]];
      });
      if (today !== true && inspector.pressFunnelLook({ entry: ctx.controlId.split('/')[0], id: node.question_id, look: shown,
        name: look.name, say: function (text, refused) { lookNote(ctx, text, refused); } }, function () { pressDefault(ctx, true); })) return;
      window.__studio.messages.confirmStep({ title: 'Use this look for every ' + look.name + ' in this funnel?',
        body: values.card_defaults && values.card_defaults.radius !== undefined ? 'Custom looks stay. Exact card corners go.' : 'Parts with their own look keep it.',
        confirm: 'Use', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) return;
        // Each full-theme PUT starts from the last acknowledged record, even on rapid clicks.
        promotions = promotions.then(function () { return funnelTheme.read(); }).then(function (record) {
          if (!record) throw new Error(funnelTheme.why);
          // S0 row 896: on a saved theme the default stands beside theme_id as this funnel's own; the saved theme, which
          // other funnels share, is never written. A saved theme deleted since is no saved theme.
          if (own(record, 'theme_id')) return keepBesideSavedTheme(look, values, record);
          var next = JSON.parse(JSON.stringify(record));
          var paths = putDefaults(next, look, values);
          return Promise.resolve(funnelTheme.write(next, paths)).then(function () {
            if (paths.length) inspector.records('funnel-theme', funnelTheme);
          });
        }).then(function () {
          lookMessage('Saved as the funnel default.');
        }, lookFailure);
      });
    });
  }
  registerSavedTheme();
  // After a press that stored values on the funnel: the theme rows of this page read them again (sent, written: forget).
  inspector.rereadTheme = function (sent, written) {
    [['funnel-theme', funnelTheme], ['theme', savedThemeRecord]].forEach(function (record) {
      record[1].forget(sent, written);
      inspector.records(record[0], record[1]);
    });
  };
  if (quoteEditor) {
    // Only successful writes from this editor advance its funnel context.
    // The screen bindings are chosen at page load, so either owner can have
    // open controls or pending paths when the assignment changes.
    inspector.themeAssignmentChanged = assignmentChanged;
    inspector.acceptFunnelTheme = function (id, theme) {
      if (!contextRequest) return;
      return contextRequest.then(function (row) {
        if (!row || row.public_id !== id) return;
        row.theme_json = theme;
        registerSavedTheme();
        funnelTheme.forget();
        inspector.records('funnel-theme', savedThemeUrl(row) ? savedThemeRecord : funnelTheme);
      });
    };
    inspector.assignFunnelTheme = function (id, theme) {
      return request('/funnels/' + encodeURIComponent(id) + '/theme', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme_json: theme })
      }).then(function (reply) {
        return inspector.acceptFunnelTheme(id, reply.body && reply.body.theme || theme);
      });
    };
    // The Themes rail only writes inline copies. Its event carries the
    // funnel id and edited paths, so the providers read the copy on demand.
    document.addEventListener('lg:theme-autosaved', function (event) {
      if (event.detail) inspector.acceptFunnelTheme(event.detail.funnel_public_id, {});
    });
  }
  // C-37: on a funnel whose page runs on the classic engine, the saved-theme style settings only the dyn engine draws
  // (message look, picture tiles, motion…) are hidden, with one note where each group of them was. Never a disabled row.
  // FULL-INT3: asked when the saved-theme record is first read (register's assigned hook), never at panel start, so a
  // panel that opens no theme row makes no request.
  var engineAsked = false;
  function checkEngine(row) {
    if (engineAsked || Array.isArray(themeFunnels) || !row || !row.public_id) return;
    engineAsked = true;
    // Z4: a failed check (refused, unreadable or no yes/no answer) edits as classic, the safe side, and is logged.
    openRequest('/funnels/' + encodeURIComponent(row.public_id) + '/engine').then(function (reply) {
      var dyn = reply && reply.body && reply.body.dyn_engine;
      if (dyn === true) return;
      if (dyn !== false) engineCheckFailed(new Error('The engine check gave no answer'));
      else editAsClassic();
    }, engineCheckFailed);
  }
  function engineLog(message, error) {
    if (typeof console !== 'undefined') console.error(message, error);
  }
  function engineCheckFailed(error) {
    engineLog('Could not tell which page engine this funnel runs on; editing it as classic.', error);
    editAsClassic(true);
  }
  // FULL-W2: a failed check says so in the note, so the operator knows the rows were hidden without an answer.
  function editAsClassic(unchecked) {
    try { hideDynOnlyRows(unchecked); } catch (error) { engineLog('Could not hide the settings the classic page engine does not draw.', error); }
  }
  function hideDynOnlyRows(unchecked) {
    var boot = document.getElementById('lg-inspector-bootstrap');
    var bindings = boot ? JSON.parse(boot.textContent).bindings || {} : {};
    var mark = 'data-insp-engine-only';
    function dynOnly(binding) {
      // G2 (S2-T3v): a row whose saved value the classic engine never draws (e.g. Button › Corners).
      if (binding && binding.classicHidden === true) return true;
      if (!binding || binding.owner !== 'theme') return false;
      var paths = [binding.path, binding.config && binding.config.groupKey].concat(binding.owns || []);
      return paths.some(function (path) { return typeof path === 'string' && path.indexOf('dyn.') === 0; });
    }
    var style = document.createElement('style');
    style.textContent = '[' + mark + ']{display:none!important}';
    (document.head || root).appendChild(style);
    var noted = [];
    Array.prototype.forEach.call(root.querySelectorAll('[data-insp-control]'), function (row) {
      var binding = bindings[row.getAttribute('data-insp-control')] || bindings[row.getAttribute('data-insp-covered-by')];
      if (!dynOnly(binding)) return;
      row.setAttribute(mark, '');
      for (var next = row.nextElementSibling; next && !next.hasAttribute('data-insp-control'); next = next.nextElementSibling) {
        if (next.classList && next.classList.contains('lg-insp-note')) next.setAttribute(mark, '');
      }
      // One note per group: the row's control id is entry/tab/group/control.
      var group = row.getAttribute('data-insp-control').split('/').slice(0, -1).join('/');
      if (noted.indexOf(group) !== -1) return;
      noted.push(group);
      var note = document.createElement('p');
      note.className = 'form-help lg-insp-note';
      note.setAttribute('data-insp-engine-note', group);
      note.textContent = 'This funnel runs on the classic page engine, which doesn\'t draw these settings.'
        + (unchecked ? ' (couldn\'t check the engine — reload to retry)' : '');
      row.parentNode.insertBefore(note, row);
    });
  }
  var pageFrame = register('frame', {
    label: 'Frame',
    url: function (row) { return funnelUrl(row, 'frame'); },
    read: function (body) { return body.frame_config || {}; },
    body: function (record, before, paths) {
      var cleared = paths.filter(function (path) { return pathValue(record, path.split('.')) === undefined; });
      return cleared.length ? { frame_config_json: record, cleared: cleared } : { frame_config_json: record };
    },
    saved: function (body, submitted, row) {
      if (quoteEditor && quoteEditor.acceptPageFrame) {
        quoteEditor.acceptPageFrame(row.public_id, body);
        if (row.public_id === templateTarget && body.frame_version) templateVersion = body.frame_version;
      }
      return body.frame_config || {};
    }
  });
  // The quote and inspector islands share this tab's fetch. Observe the write
  // receipt here so even a new caller participates without a list of save buttons.
  // A GET is evidence of our write only if BOTH ends of the transition match.
  var templateTarget, templateVersion, lastFrame;
  if (quoteEditor) {
    var data = document.getElementById('lg-quote-data');
    var opened = data && JSON.parse(data.textContent);
    templateTarget = opened && opened.funnel_public_id;
    templateVersion = opened && opened.frame && opened.frame.frame_version;
    document.addEventListener('lg:target-funnel-frame', function (event) {
      if (!event.detail || !event.detail.frame) return;
      templateTarget = event.detail.funnel_public_id;
      templateVersion = event.detail.frame.frame_version;
    });
    quoteEditor.refreshPageFrame = function (id, saved) {
      // Templates can also acknowledge a deliberate retry after a 412.
      if (lastFrame && id === templateTarget && id === lastFrame.id &&
          JSON.stringify(saved) === JSON.stringify(lastFrame.config)) {
        templateVersion = lastFrame.version;
        // The Page frame panel moves on to this revision as well. Without a draft of its own it shows what is stored now.
        if (contextRequest && !inspector.collectOwners().some(function (item) { return item.owner === 'frame'; })) {
          pageFrame.forget();
          inspector.records('frame', pageFrame, saved);
        }
        return;
      }
      // Older servers and empty acknowledgements have no receipt.
      if (!contextRequest) return;
      contextRequest.then(function (row) {
        if (!row || row.public_id !== id) return;
        pageFrame.forget();
        inspector.records('frame', pageFrame, saved);
      });
    };
  }
  // Wait through the receipt's projection before either panel builds a frame PUT.
  var themeWrites = new Map();
  function pendingTheme(id) { return themeWrites.get(encodeURIComponent(id)); }
  if (quoteEditor) quoteEditor.pendingTheme = pendingTheme;
  var transport = globalThis.fetch;
  if (transport) globalThis.fetch = function (input, options) {
    var response = transport(input, options);
    var url = typeof input === 'string' ? input : String(input.url || input);
    var origin = window.location && window.location.origin;
    if (origin && url.indexOf(origin + '/') === 0) url = url.slice(origin.length);
    if (url.indexOf('/api/admin/leadgen/') !== 0 || !/^(PUT|PATCH|POST|DELETE)$/i.test(options && options.method || input.method)) return response;
    var observed = response.then(function (reply) {
      var receipt = reply.ok && reply.headers && reply.headers.get('X-Frame-Change');
      if (!receipt) return reply;
      var change = JSON.parse(receipt);
      // A shared section can keep the marker on several funnels.
      if (Array.isArray(change)) change = change.find(function (item) { return item.id === (templateTarget || pageFrame.target()); });
      if (!change) return reply;
      var projection = change.projected ? reply.clone().json()
        : request('/funnels/' + encodeURIComponent(change.id) + '/frame').then(function (fresh) { return fresh.body; });
      return projection.then(function (saved) {
        if (saved.frame_version !== change.version) return;
        if (change.projected) lastFrame = { id: change.id, version: change.version, config: saved.frame_config };
        pageFrame.advance(change.id, change.previous, saved);
        if (change.id === templateTarget && templateVersion === change.previous && quoteEditor.acceptPageFrame) {
          quoteEditor.acceptPageFrame(change.id, saved);
          templateVersion = change.version;
        }
      }).then(function () { return reply; }, function () { return reply; });
    });
    var theme = /^\/api\/admin\/leadgen\/funnels\/([^/]+)\/theme(?:\?|$)/.exec(url);
    if (theme) {
      // Bound only the frame's wait. A late theme receipt still runs its projection.
      var id = theme[1], timer;
      var settled = Promise.allSettled([themeWrites.get(id), observed]);
      var waiting = (typeof setTimeout !== 'function' ? settled : Promise.race([
        settled,
        new Promise(function (resolve) { timer = setTimeout(resolve, 15000); })
      ])).then(function () {
        if (typeof clearTimeout === 'function') clearTimeout(timer);
        if (themeWrites.get(id) === waiting) themeWrites.delete(id);
      });
      themeWrites.set(id, waiting);
    }
    return observed;
  };
  // C-9 / C-17b: a pop-up section opened from the Sections list (no funnel in view) edits the pop-up rules of a funnel
  // that uses it: the one holding the requested rule (?popup_rule=), else the first whose rules open this section.
  function popupFunnel() {
    return funnelContext().then(function (row) {
      var studio = inspector.studio;
      var section = studio && studio.state && studio.state();
      var pid = section && section.public_id;
      if (row || quote || !pid || section.display_mode !== 'popup') {
        if (row) inspector.popupsQuote = String(row.quote_id);
        return row;
      }
      var search = window.location && window.location.search;
      var wanted = search ? new URLSearchParams(search).get('popup_rule') : null;
      return openRequest('/sections/' + encodeURIComponent(pid) + '/usage').then(function (reply) {
        var quotes = [];
        ((reply.body.usage && reply.body.usage.variants) || []).forEach(function (variant) {
          var id = variant && variant.quote_id != null ? String(variant.quote_id) : null;
          if (id && quotes.indexOf(id) === -1) quotes.push(id);
        });
        var index = 0, first = null;
        function next() {
          if (index >= quotes.length) return first;
          var id = quotes[index++];
          return openRequest('/dyn/l7/settings?quote=' + encodeURIComponent(id)).then(function (settings) {
            var mine = (settings.body.rules || []).filter(function (rule) { return rule && rule.popup === pid; });
            var found = { quote_id: id };
            if (wanted && mine.some(function (rule) { return rule.id === wanted; })) return found;
            if (mine.length && !first) first = found;
            return next();
          });
        }
        return next();
      }).then(function (found) {
        if (found) inspector.popupsQuote = found.quote_id;
        return found;
      });
    });
  }
  var popupSettings = register('quote-area:popups', {
    label: 'Pop-up settings',
    why: 'No funnel opens this pop-up yet. Add it in Funnel tools › Pop-ups.',
    context: popupFunnel,
    url: function (row) { return quoteUrl(row, 'l7/settings'); },
    read: function (body) {
      if (inspector.rememberPopupScreens) inspector.rememberPopupScreens(body.screens || []);
      return { rules: body.rules };
    },
    saved: function (reply, submitted) { return submitted; }
  });
  // The table on the same tab saved the rules: read them again, after a Save of this panel that is on its way.
  // A change waiting here stays with its rule. One whose rule is gone is dropped, and the person is told.
  if (quoteEditor) document.addEventListener('lg:popup-rules-saved', function () {
    inspector.saving().then(function () { popupSettings.forget(); return popupSettings.read(); }).then(inspector.saving).then(function () {
      return popupSettings.read();
    }).then(function (stored) {
      var status = document.querySelector('[data-insp-host-status]');
      if (!inspector.records('quote-area:popups', popupSettings, stored) || !status) return;
      status.textContent = ruleGone;
      status.setAttribute('data-said-on', 'dyn-popups');
      status.hidden = false;
    }).catch(function () {}); // not read: the next edit or Save reads them
  });
  var progressSettings = register('quote-area:progress', {
    label: 'Progress settings',
    url: function (row) { return quoteUrl(row, 'l6/progress'); },
    read: function (body) {
      // Keep the quote's eligible screen list out of the editable settings and the PUT body.
      inspector.progressScreens = Array.isArray(body.screens) ? body.screens : [];
      return body.settings || {};
    },
    // FULL-U1 (sweep SB-2): the first named step creates the steps group, which the progress gate reads whole
    // (l6/progress-area.ts readSections: hide_unmapped yes/no and hide_on screens). Those two start as their
    // defaults (No, and the screens that already hide the bar); a stored value is kept. A setting of the steps picked
    // while none is stored goes with the one step visitors see then; a counter always has its list.
    body: function (record) {
      var body = JSON.parse(JSON.stringify(record));
      if (body.sections && !Array.isArray(body.sections.segments)) {
        body.sections.segments = [{ label: 'Progress', screens: inspector.progressScreens.map(function (screen) { return screen.section_public_id; }) }];
      }
      if (body.counter && !Object.keys(body.counter).length) delete body.counter;
      if (body.counter && !body.counter.hide_on) body.counter.hide_on = [];
      return (${embedFn(progressWriteBody)})(body);
    },
    saved: function (body) { return body; }
  });
  // After a good Save on top: what another window stored shows too, under what is still unsaved here.
  if (quoteEditor) inspector.showStoredProgress = function () {
    return Promise.resolve(progressSettings.read()).then(function (held) {
      var before = JSON.stringify(held);
      progressSettings.forget();
      return Promise.resolve(progressSettings.read()).then(function (stored) {
        if (stored && JSON.stringify(stored) !== before) inspector.records('quote-area:progress', progressSettings, stored);
      });
    });
  };
  register('quote-area:flow', {
    label: 'Flow settings',
    url: function (row) {
      inspector.flowQuote = row.quote_id; // whose screens these are, for the canvas (ui-section-studio.ts canvasScreen)
      return '/dyn/l12/flow?quote_id=' + encodeURIComponent(row.quote_id);
    },
    read: function (body) {
      if (inspector.rememberFlowChoices) inspector.rememberFlowChoices(quote, body);
      return body.settings || {};
    },
    saved: function (body) { return body.settings; }
  });
}());`;
}
