import { decodeHtmlEntities } from "../../../lib/inline-sanitizer";
import { FUNNEL_TOKEN_ROLE_LABELS } from "../../../public/leadgen/designs/theme";
import { MEDIA_PENDING_REF } from "../../../public/view-models/media-url";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import type { sectionRowToApi } from "../sections-handlers";
import { CATALOGUE } from "./catalogue.generated";
// The spec registry initializes through the engine, including when this script is imported on its own.
import "./engine";
import { FUNNEL_DEFAULT_TARGETS } from "./spec/screens-theme";
import { THEME_LIBRARY_ACTIONS } from "../quotes-tabs/themes";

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

/** V2 section Studio controls and lazy remote owner records. */
export function studioRecordsScript(): string {
  const looks = Object.fromEntries(CATALOGUE.filter(entry => Object.hasOwn(FUNNEL_DEFAULT_TARGETS, entry.id)).map(entry => [
    entry.id, { name: entry.name.toLowerCase(),
      targets: FUNNEL_DEFAULT_TARGETS[entry.id]!.map(({ from, path, clears }) => ({ from, path, clears })) },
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
  var assignmentChanged = 'The assigned theme changed. Reopen this section to edit the current theme.';
  var contextRequest;

  function request(path, options) {
    return fetch('/api/admin/leadgen' + path, options).then(function (reply) {
      if (!reply.ok) return reply.text().then(function (text) {
        var message = text, body;
        try { body = JSON.parse(text); message = body.error || text; } catch (e) {}
        var error = new Error(message || reply.statusText || ('HTTP ' + reply.status));
        error.status = reply.status;
        error.body = body;
        throw error;
      });
      return reply.json().then(function (body) {
        return { body: body, etag: reply.headers.get('ETag') };
      });
    });
  }
  // X3 / ruling C-9. The funnel is: the requested one (?funnel=), else the quote page's selected funnel, else the
  // quote's only funnel, else the quote's funnels that use this section, else (Sections list) the funnels that use
  // it. One left → that funnel. Several → a "Which funnel?" pick (the first is used until another is picked).
  function sectionRef() {
    var found = ((window.location && window.location.pathname) || '').match(/\/sections\/([^/]+)\/edit/);
    return found ? decodeURIComponent(found[1]) : null;
  }
  function funnelRow(id) {
    return request('/funnels/' + encodeURIComponent(id)).then(function (reply) {
      var row = reply.body;
      return row && row.public_id === id && row.quote_id && (!quote || String(row.quote_id) === quote) ? row : null;
    });
  }
  function quoteFunnels(id) {
    return request('/quotes/' + encodeURIComponent(id) + '/funnels').then(function (reply) {
      return (reply.body.items || []).filter(function (row) {
        return row && row.public_id && String(row.quote_id) === String(id);
      });
    });
  }
  function pickFunnel(rows) {
    if (!rows.length) return null;
    if (rows.length === 1) return rows[0];
    var label = document.createElement('label');
    label.className = 'form-help lg-insp-funnel-pick';
    label.setAttribute('data-insp-funnel-pick', '');
    label.appendChild(document.createTextNode('Which funnel? '));
    var select = document.createElement('select');
    select.className = 'form-select';
    select.setAttribute('aria-label', 'Which funnel');
    rows.forEach(function (row) {
      var option = document.createElement('option');
      option.value = row.public_id;
      option.textContent = row.funnel_name || row.public_id;
      select.appendChild(option);
    });
    // Another funnel's records load on a fresh page (the same ?funnel= path a funnel link opens).
    select.addEventListener('change', function () {
      var params = new URLSearchParams(window.location.search);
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
    if (requested.length) {
      if (requested.length !== 1 || requested[0].indexOf('lgf_') !== 0) return Promise.resolve(null);
      return funnelRow(requested[0]);
    }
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
      return request('/sections/' + encodeURIComponent(pid) + '/usage').then(function (reply) {
        var ids = [], quotes = [];
        ((reply.body.usage && reply.body.usage.variants) || []).forEach(function (variant) {
          var id = variant && variant.funnel_public_id;
          var owner = variant && variant.quote_id != null ? String(variant.quote_id) : null;
          if (!id || !owner || (quote && owner !== quote) || ids.indexOf(id) !== -1) return;
          ids.push(id);
          if (quotes.indexOf(owner) === -1) quotes.push(owner);
        });
        function using(list) { return list.filter(function (row) { return ids.indexOf(row.public_id) !== -1; }); }
        if (rows) return pickFunnel(using(rows).length ? using(rows) : rows);
        return Promise.all(quotes.map(quoteFunnels)).then(function (lists) {
          return pickFunnel(using([].concat.apply([], lists)));
        });
      });
    });
  }
  function funnelContext() {
    if (!contextRequest) contextRequest = resolveFunnel().catch(function (error) {
      contextRequest = null;
      throw error;
    });
    return contextRequest;
  }
  // X3: other widgets (checkout connections, timers, offer screens) find the same funnel on the Sections path.
  inspector.funnelContext = funnelContext;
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
  function register(owner, def) {
    var funnel, url, pending, cached, snapshot, etag, renewTag, creating, why = openFromFunnel;
    var flow = owner === 'quote-area:flow', progress = owner === 'quote-area:progress';
    function remember(record) {
      snapshot = JSON.stringify(record);
      cached = JSON.parse(snapshot);
      if (def.assigned) def.assigned(funnel, record);
      return cached;
    }
    function read() {
      if (cached !== undefined) return cached;
      if (!pending) pending = (def.context || funnelContext)().then(function (row) {
        funnel = row;
        url = row && def.url(row);
        // X3: a funnel without its own record of this kind edits an empty one; the first real edit creates it.
        creating = !url && !!row && !!def.create;
        if (creating) return remember({});
        if (!url) {
          why = row && def.why || openFromFunnel;
          cached = null;
          return null;
        }
        return request(url).then(function (reply) {
          etag = reply.etag;
          renewTag = progress && !etag;
          return remember(def.read(reply.body));
        });
      }).catch(function (error) {
        pending = null;
        why = error.message;
        throw error;
      });
      return pending;
    }
    function write(record, paths) {
      if (!paths.length) return;
      return Promise.resolve(read()).then(function (loaded) {
        if (!loaded) throw new Error(provider.why);
        // X3 (ruling 3b): a record shared beyond this funnel asks first (def.shared).
        return creating || !def.shared ? loaded : def.shared(funnel).then(function () { return loaded; });
      }).then(function (loaded) {
        if (def.url(funnel) !== url || (owner === 'theme' && record.id !== loaded.id)) throw new Error(assignmentChanged);
        var next = JSON.parse(snapshot);
        paths.forEach(function (path) { copyPath(next, record, path.split('.'), 0); });
        if (JSON.stringify(next) === snapshot) return;
        // The engine keeps its submitted record. Compare later screen edits to that same view.
        var submitted = next;
        function send() {
          if (creating) return def.create(funnel, next).then(function (item) {
            creating = false;
            url = def.url(funnel);
            etag = null;
            remember(def.read({ item: item }));
            // Open panels bind to the new record (as the funnel-look action re-publishes its owner).
            Promise.resolve().then(function () { inspector.records(owner, provider); });
          });
          var headers = { 'Content-Type': 'application/json' };
          if (etag) headers['If-Match'] = etag;
          var body = def.body ? def.body(next, JSON.parse(snapshot)) : next;
          return request(url, { method: def.method || 'PUT', headers: headers, body: JSON.stringify(body) }).then(function (reply) {
            var saved = def.saved ? def.saved(reply.body, next) : def.read(reply.body);
            renewTag = progress ? !reply.etag || JSON.stringify(saved) !== JSON.stringify(submitted) : !!etag && !reply.etag;
            etag = reply.etag;
            remember(flow || progress ? submitted : saved);
          }, function (error) {
            if (etag && error.status === 412) renewTag = true;
            throw error;
          });
        }
        if (!flow && !renewTag) return send();
        // l6/progress hashes both settings and screens on GET, and its PUT returns
        // the saved settings without a tag (progress-handlers.ts:82-92, 129).
        // A later Save gets a fresh tag. As in progress-style.ts:277-295,
        // keep the other style and check the edited style against its loaded value.
        return request(url).then(function (reply) {
          if (!flow && !reply.etag) throw new Error('Could not confirm the latest settings. Try again.');
          var fresh = def.read(reply.body);
          var before = JSON.parse(snapshot);
          var freshText = JSON.stringify(fresh);
          if (flow && paths.indexOf('screens') !== -1 && inspector.mergeFlowScreenEdits) {
            inspector.mergeFlowScreenEdits(fresh, before, submitted);
            paths = paths.filter(function (path) { return path !== 'screens'; });
          }
          paths.forEach(function (path) {
            var key = path.split('.')[0];
            var current = JSON.stringify(fresh[key]);
            if (current !== JSON.stringify(before[key]) && current !== JSON.stringify(next[key])) {
              throw new Error('Another editor changed these settings. Reload the page to review the saved values.');
            }
          });
          paths.forEach(function (path) { copyPath(fresh, record, path.split('.'), 0); });
          next = fresh;
          etag = reply.etag;
          if (JSON.stringify(next) === freshText) {
            renewTag = progress && JSON.stringify(submitted) !== freshText;
            remember(flow || progress ? submitted : next);
            return;
          }
          return send();
        });
      });
    }
    // Reads again on next use (after another owner changed what this record points at).
    function forget() { if (!pending || cached !== undefined) { pending = null; cached = undefined; } }
    var provider = { label: def.label, read: read, write: write, forget: forget, get why() {
      var studio = cached === null && (flow || progress) && inspector.studio;
      var section = studio && studio.state && studio.state();
      return section && !section.public_id ? 'Save the section first.' : why;
    } };
    inspector.records(owner, provider);
    return provider;
  }

  function funnelUrl(row, field) { return '/funnels/' + encodeURIComponent(row.public_id) + '/' + field; }
  function quoteUrl(row, route) { return '/dyn/' + route + '?quote=' + encodeURIComponent(row.quote_id); }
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
  function registerSavedTheme() {
    register('theme', {
      label: 'Saved theme', method: 'PATCH',
      url: savedThemeUrl,
      read: function (body) { return body.item; },
      body: savedThemeBody,
      create: createOwnTheme,
      shared: askSharedTheme
    });
  }
  // X3 (ruling 3b): a saved theme used by other funnels changes for all of them; ask once per page, as the
  // whole-funnel look does before it changes every part of a kind.
  var sharedAnswer = {};
  function askSharedTheme(row) {
    var id = row && row.theme_json && row.theme_json.theme_id;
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
  ${THEME_LIBRARY_ACTIONS}
  // X3: a funnel with no saved theme shows the theme defaults (absent = today). Its first real edit of a saved-theme
  // setting (message look, picture-tile look…) saves the funnel's current look as its own saved theme with that edit
  // (the same conversion as Themes › Save as a new theme, differences confirmed first) and assigns it to the funnel.
  function createOwnTheme(row, record) {
    var notes = [];
    var themeUrl = '/funnels/' + encodeURIComponent(row.public_id) + '/theme';
    var json = { 'Content-Type': 'application/json' };
    return request(themeUrl).then(function (reply) {
      var data = reply.body || {};
      var errors = (data.problems || []).filter(function (problem) { return problem.severity === 'error'; });
      if (errors.length) throw new Error(errors.map(function (problem) { return problem.message; }).join(' '));
      if (data.theme && data.theme.theme_id) throw new Error(assignmentChanged);
      if (!data.effective_tokens) throw new Error('Could not read the funnel colours.');
      var draft = libraryDraft(data.theme || {}, data.effective_tokens, notes);
      // A saved theme cannot hold every value a funnel's base design shows (measured on quote 3: fonts, text colours,
      // button height, progress colour), so the change is always confirmed with what is known to differ.
      if (!window.confirm('To keep this setting, this funnel gets its own saved theme. A saved theme cannot hold everything '
        + 'this funnel shows today: its fonts, some text colours, button height and the progress bar may look different.'
        + (notes.length ? '\n\n' + notes.join('\n') : '') + '\n\nContinue?')) throw new Error('Not saved. The funnel keeps its current look.');
      var body = JSON.parse(JSON.stringify(record));
      delete body.id;
      Object.keys(draft).forEach(function (key) { if (!own(body, key)) body[key] = draft[key]; });
      if (typeof body.name !== 'string' || !body.name.trim()) body.name = (row.funnel_name || 'Funnel') + ' look';
      return request('/themes', { method: 'POST', headers: json, body: JSON.stringify(body) });
    }).then(function (reply) {
      var item = reply.body && reply.body.item;
      if (!item || !item.id) throw new Error('Could not read the newly saved theme.');
      return request(themeUrl, { method: 'PUT', headers: json, body: JSON.stringify({ theme_json: { theme_id: item.id } }) }).then(function () {
        row.theme_json = { theme_id: item.id };
        // The funnel's inline-theme owner now points at a saved theme: read it again before its next edit.
        funnelTheme.forget();
        return item;
      });
    });
  }
  var funnelTheme = register('funnel-theme', {
    label: 'Funnel theme',
    url: function (row) { return funnelUrl(row, 'theme'); },
    read: function (body) { return body.theme || {}; },
    body: function (record) { return { theme_json: record }; },
    assigned: function (row, record) {
      var previous = savedThemeUrl(row);
      row.theme_json = record;
      if (savedThemeUrl(row) !== previous) registerSavedTheme();
    }
  });
  if (typeof inspector.action === 'function') {
    var looks = ${jsonForScriptTag(looks)};
    var promotions = Promise.resolve();
    Array.prototype.forEach.call(root.querySelectorAll('[data-insp-entry]'), function (panel) {
      var id = panel.getAttribute('data-insp-entry');
      if (own(looks, id)) return;
      var row = panel.querySelector('[data-insp-control="' + id + '/style/look-for-the-whole-funnel"]');
      if (row) row.hidden = true;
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
    function lookFailure(error) {
      var body = error.body || {};
      var reasons = (Array.isArray(body.problems) ? body.problems : []).filter(function (problem) {
        return problem && problem.severity !== 'warning' && problem.message;
      }).map(function (problem) { return problem.message; });
      Object.keys(body.fields || {}).forEach(function (key) { reasons.push(body.fields[key]); });
      lookMessage(reasons.length ? reasons.join(' ') : error.message || String(error));
    }
    inspector.action('look-funnel-reset', resetLook);
    inspector.action('look-funnel-default', function (ctx) {
      // Both captions belong to one catalogue control. C5 dispatch includes the clicked caption.
      if (ctx.caption === 'Back to the funnel default') return resetLook(ctx);
      var look = partLook(ctx);
      if (!look || !window.confirm('Use this look for every ' + look.name + ' in this funnel? Parts that set their own look keep it.')) return;
      var values = {};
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
        });
      } catch (error) { lookFailure(error); return; }
      // Each full-theme PUT starts from the last acknowledged record, even on rapid clicks.
      promotions = promotions.then(function () { return funnelTheme.read(); }).then(function (record) {
        if (!record) throw new Error(funnelTheme.why);
        var next = JSON.parse(JSON.stringify(record));
        var paths = [];
        look.targets.forEach(function (target) {
          if (copyPath(next, values, target.path.split('.'), 0)) paths.push(target.path);
        });
        return Promise.resolve(funnelTheme.write(next, paths)).then(function () {
          if (paths.length) inspector.records('funnel-theme', funnelTheme);
        });
      }).then(function () {
        lookMessage('Saved as the funnel default.');
      }, lookFailure);
    });
  }
  registerSavedTheme();
  register('frame', {
    label: 'Frame',
    url: function (row) { return funnelUrl(row, 'frame'); },
    read: function (body) { return body.frame_config || {}; },
    body: function (record) { return { frame_config_json: record }; }
  });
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
      return request('/sections/' + encodeURIComponent(pid) + '/usage').then(function (reply) {
        var quotes = [];
        ((reply.body.usage && reply.body.usage.variants) || []).forEach(function (variant) {
          var id = variant && variant.quote_id != null ? String(variant.quote_id) : null;
          if (id && quotes.indexOf(id) === -1) quotes.push(id);
        });
        var index = 0, first = null;
        function next() {
          if (index >= quotes.length) return first;
          var id = quotes[index++];
          return request('/dyn/l7/settings?quote=' + encodeURIComponent(id)).then(function (settings) {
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
  register('quote-area:popups', {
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
  register('quote-area:progress', {
    label: 'Progress settings',
    url: function (row) { return quoteUrl(row, 'l6/progress'); },
    read: function (body) { return body.settings || {}; },
    saved: function (body) { return body; }
  });
  register('quote-area:flow', {
    label: 'Flow settings',
    url: function (row) { return '/dyn/l12/flow?quote_id=' + encodeURIComponent(row.quote_id); },
    read: function (body) {
      if (inspector.rememberFlowChoices) inspector.rememberFlowChoices(quote, body);
      return body.settings || {};
    },
    saved: function (body) { return body.settings; }
  });
}());`;
}
