import { SAVE_FETCH } from "../../../../admin/leadgen/save-fetch";
import { embedFn } from "../../../../admin/leadgen/embed-fn";
import { AB_KINDS } from "./board-ab-model";

export function experimentTools(kind: string, hasArm: boolean) {
  return { screens: kind === "screens" && hasArm, create: !hasArm,
    focus: kind === "theme" ? "version-b-uses-theme" : kind === "frame" ? "version-b-uses-page-frame" : null };
}

// Mounted only in the v2 quote editor. The inspector owns dirty tracking across screens.
// Each provider names a real record and sends just the changed fields at Save.
export const BOARD_AB_SCRIPT = `
var inspector = window.__LG_INSPECTOR__, editor = document.getElementById('lg-quote-editor');
if (!editor || !inspector) return;
var quoteId = editor.getAttribute('data-quote-public-id'), funnelId = editor.getAttribute('data-funnel-public-id');
var variantId = editor.getAttribute('data-variant-public-id');
var bootNode = document.getElementById('lg-quote-data'), boot = bootNode ? JSON.parse(bootNode.textContent) : {};
var api = '/api/admin/leadgen/', quoteUrl = api + 'quotes/' + encodeURIComponent(quoteId);
var headerUrl = api + 'dyn/r6-p15/quotes/' + encodeURIComponent(quoteId) + '/header';
var abUrl = api + 'dyn/r6-p15/funnels/' + encodeURIComponent(funnelId) + '/ab';
var kinds = ${JSON.stringify(AB_KINDS)};
${SAVE_FETCH}
function request(url, method, body) {
  var headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  var send = method === 'PATCH' || url.indexOf('/api/admin/media') === 0 || url === '/api/admin/ai/image' ? saveFetch : fetch;
  return send(url, { method: method || 'GET', credentials: 'same-origin', headers: headers,
    body: body === undefined ? undefined : JSON.stringify(body) }).then(function(response) {
    return response.json().then(function(data) {
      if (!response.ok) {
        var refused = new Error(Object.values(data.fields || {}).join(' ') || data.error || 'Could not load the funnel.');
        refused.status = response.status; refused.fields = data.fields; throw refused;
      }
      return data;
    });
  });
}
function cached(read) {
  var pending;
  return function() {
    if (!pending) pending = Promise.resolve().then(read).catch(function(error) { pending = null; throw error; });
    return pending;
  };
}
var detail = cached(function() { return request(quoteUrl); });
var activityOptions = cached(function() { return request(api + 'activities?in_use=1'); });
var verticalOptions = cached(function() { return request(api + 'verticals'); });
function recordProvider(name, label, read, write) {
  var provider = { label: label, why: 'Loading ' + label + '…', read: function() {
    return Promise.resolve().then(read).catch(function(error) { provider.why = error.message; throw error; });
  }, write: write };
  inspector.records(name, provider);
}
var headerBefore, headerUnconfirmed;
recordProvider('quote-area:p15-board', 'Funnel', function() {
  return Promise.all([detail(), activityOptions(), verticalOptions()]).then(function(rows) {
    var q = rows[0];
    if (!headerBefore) headerBefore = { quote_name: q.quote_name, activity: q.activity, verticals_json: q.verticals_json };
    return Object.assign({ public_id: q.public_id, activities: rows[1].items, verticals: rows[2].items }, headerBefore);
  });
}, function(record, paths) {
  if (!paths.length) return;
  var previous = {}, changes = {};
  editor.querySelectorAll('[data-header-reason]').forEach(function(line) { line.remove(); });
  paths.forEach(function(path) {
    previous[path] = headerBefore[path]; changes[path] = record[path];
  });
  // The board on the page still lists and creates sections for the old activity.
  var renews = paths.indexOf('activity') !== -1;
  if (renews && window.__lgBoardActivityBusy) window.__lgBoardActivityBusy(true);
  // The initial detail is cached. Only a fresh read can confirm an unanswered PATCH.
  function writeHeader() {
    headerUnconfirmed = changes;
    return request(headerUrl, 'PATCH', { previous: previous, changes: changes }).catch(function(error) {
      if (error.status >= 400 && error.status < 500) headerUnconfirmed = null;
      throw error;
    });
  }
  var result = headerUnconfirmed ? request(quoteUrl).then(function(current) {
    if (paths.every(function(path) { return JSON.stringify(current[path]) === JSON.stringify(changes[path]); })) return current;
    paths.forEach(function(path) {
      if (Object.prototype.hasOwnProperty.call(headerUnconfirmed, path) &&
          JSON.stringify(current[path]) === JSON.stringify(headerUnconfirmed[path])) previous[path] = current[path];
    });
    return writeHeader();
  }, function() { throw new Error('Save not confirmed. Try again.'); }) : writeHeader();
  return result.catch(function(error) {
    if (renews && window.__lgBoardActivityBusy) window.__lgBoardActivityBusy(false);
    if (error.status === 400 && error.fields) paths.forEach(function(path) {
      if (path !== 'activity' && path !== 'verticals_json') return;
      var key = path === 'activity' ? path : 'verticals';
      var reason = error.fields[path] || error.fields[key];
      var group = editor.querySelector('[data-insp-control="fn-board/name/' + key + '"]');
      if (!group || typeof reason !== 'string') return;
      var line = document.createElement('div');
      line.setAttribute('data-header-reason', '');
      line.setAttribute('role', 'alert');
      line.style.color = '#C0392B';
      line.textContent = reason;
      group.appendChild(line);
      group.addEventListener('input', function() { line.remove(); }, { once: true });
    });
    // No word of the server: without a sure answer it may be stored.
    throw new Error(error.status === 409 ? 'Changed in another window. Copy your change, reload, then save again.' :
      error.status >= 400 && error.status < 500 ? 'Not saved. Try again.' : 'Save not confirmed. Try again.');
  }).then(function(saved) {
    if (renews && window.__lgRenewBoard) window.__lgRenewBoard();
    headerUnconfirmed = null;
    paths.forEach(function(path) { headerBefore[path] = saved[path]; });
    var title = document.getElementById('lg-quote-title'), activity = editor.querySelector('[data-quote-activity] strong');
    if (title && paths.indexOf('quote_name') !== -1) title.textContent = saved.quote_name;
    if (activity && paths.indexOf('activity') !== -1) activity.textContent = saved.activity;
    var head = editor.querySelector('.lg-editor-head');
    if (head && paths.indexOf('verticals_json') !== -1) {
      var anchor = head.querySelector('[data-quote-activity]');
      if (anchor) {
        var next = anchor.nextElementSibling;
        while (next && next.matches('span.lg-chip:not([id])')) {
          var old = next; next = next.nextElementSibling; old.remove();
        }
        saved.verticals_json.forEach(function(value) {
          var chip = document.createElement('span'); chip.className = 'lg-chip'; chip.textContent = value;
          anchor.parentNode.insertBefore(chip, next);
        });
      }
    }
  });
});
// The picture belongs to the funnel in the head of Settings: it stands in the panel's own hidden field and goes with the
// panel's Save. The top Save has nothing of it to read or send.
recordProvider('quote-area:p15-lander', 'Settings', function() { return {}; }, function() {});
var lookupAb = cached(function() { return request(abUrl); });
var currentAb, choices = cached(function() {
  return Promise.all([request(api + 'themes'), request(api + 'frame-template-records')]).then(function(res) {
    return { themes: res[0].items, frames: res[1].items };
  });
});
function abRead() {
  return Promise.all([lookupAb(), choices()]).then(function(rows) {
    if (!currentAb) currentAb = rows[0];
    return Object.assign({}, currentAb, rows[1]);
  });
}
function writeAb(record, paths) {
  if (!paths.length) return;
  var previous = {}, changes = {};
  paths.forEach(function(path) { previous[path] = currentAb[path]; changes[path] = record[path]; });
  return request(abUrl, 'PATCH', { test: currentAb.test, arm: currentAb.arm, previous: previous, changes: changes })
    .then(function(reply) {
      // A write to the kind can return newer, unseen arm data. Keep the comparison value for
      // every other open edit until the user reloads or acknowledges a save of that field.
      paths.forEach(function(path) { currentAb[path] = reply[path]; });
    });
}
recordProvider('quote-area:p15-test-kind', 'A/B test', abRead, writeAb);
recordProvider('quote-area:p15-arm', 'Version B', abRead, writeAb);
function studioUrl(section, arm) {
  return '/admin/leadgen/sections/' + (section ? encodeURIComponent(section) + '/edit' : 'new') +
    '?quote_id=' + encodeURIComponent(boot.quote_id) + '&funnel=' + encodeURIComponent(funnelId)
    + (arm ? '&variant=' + encodeURIComponent(arm) : '');
}
inspector.action('p15-board-navigation', function(ctx) {
  var column = Array.prototype.find.call(editor.querySelectorAll('[data-funnel-col]'), function(c) {
    return c.getAttribute('data-funnel-public-id') === funnelId;
  });
  if (ctx.caption === 'Open in the editor') {
    // The page's own list is as old as the page. The board is drawn again after every change, so ask it first (it shows the
    // main version); a funnel with nothing but the shared first page opens that one.
    var main = column && column.getAttribute('data-funnel-active-variant');
    var placed = column && (!main || main === variantId) && column.querySelector('[data-sec-chip]');
    var screen = boot.sections && boot.sections[0], shared = document.querySelector('[data-shared-col] [data-sec-chip]');
    window.location.href = studioUrl(placed && placed.getAttribute('data-section-public-id') || screen && screen.public_id ||
      shared && shared.getAttribute('data-section-public-id'), variantId);
  } else if (ctx.caption === 'Preview') {
    var preview = column && column.querySelector('[data-preview]');
    var primary = column && column.getAttribute('data-funnel-active-variant');
    if (!primary || primary === variantId) { if (preview) preview.click(); return; }
    // The board column's own Preview always opens A. A link from the A/B editor may select B.
    var pop = window.open('about:blank', '_blank');
    if (!pop) return;
    request(api + 'variants/' + encodeURIComponent(variantId) + '/preview', 'POST', {}).then(function(reply) {
      var view = reply.preview, html = view && (view.desktop || view.html);
      if (!html) throw new Error('Could not render the selected version.');
      var doc = pop.document; doc.title = 'Funnel preview';
      var style = doc.createElement('style'); style.textContent = view.css || ''; doc.head.appendChild(style);
      var viewport = doc.createElement('meta'); viewport.name = 'viewport'; viewport.content = 'width=device-width,initial-scale=1';
      doc.head.appendChild(viewport); doc.body.setAttribute('data-lg-funnel-preview', '1'); doc.body.innerHTML = html;
    }).catch(function(error) {
      pop.close(); var notice = document.getElementById('lg-quote-error');
      if (notice) { notice.hidden = false; notice.textContent = error.message; }
    });
  } else if (ctx.caption === 'A/B tests ›') {
    if (document.querySelector('[data-insp-entry="fn-ab"]') && inspector.screens) inspector.screens.open('fn-ab');
    else { var badge = column && column.querySelector('[data-ab-badge]'); if (badge) badge.click(); }
  }
});
function element(parent, tag, label) {
  var node = document.createElement(tag);
  if (label) node.setAttribute('aria-label', label);
  parent.appendChild(node);
  return node;
}
function button(parent, text, fn) {
  var node = element(parent, 'button'); node.type = 'button'; node.className = 'btn btn-sm btn-outline';
  node.textContent = text; node.addEventListener('click', fn); return node;
}
function option(select, value, label) {
  var item = element(select, 'option'); item.value = String(value); item.textContent = label;
}
function forEachUnique(values, fn) { Array.from(new Set(values)).forEach(fn); }
var experimentTools = ${embedFn(experimentTools)};
function paintKind(slot, value) {
  Object.keys(kinds).forEach(function(key) { slot.buttons[key].setAttribute('aria-pressed', String(value === key)); });
  var tools = experimentTools(value, Boolean(currentAb && currentAb.arm));
  slot.screens.hidden = !tools.screens;
  slot.addVersion.hidden = !tools.create;
}
function pictureField() { return document.getElementById('lg-lander-hero'); }
function showPicture(slot) {
  var field = pictureField(), value = field && field.value;
  slot.picture.hidden = !value;
  if (value) slot.picture.setAttribute('src', value); else slot.picture.removeAttribute('src');
}
function landerPicker(slot) {
  slot.picture = element(slot, 'img', 'Lander picture'); slot.picture.alt = '';
  slot.picture.className = 'lg-media-thumb';
  var actions = element(slot, 'div'); actions.className = 'lg-insp-buttons';
  var tools = element(slot, 'div'), message = element(slot, 'p'); message.setAttribute('role', 'status');
  var sequence = 0, coming = 0, told = null; // coming: the pick whose picture is on its way; told: takes back the line that asks to wait for it
  function arrived() { coming = 0; if (told) { told(); told = null; } }
  function begin() { arrived(); tools.textContent = ''; tools.className = ''; message.setAttribute('role', 'status'); message.textContent = ''; return ++sequence; }
  function apply(key, token) {
    if (token !== sequence) return;
    if (typeof key !== 'string' || !key) throw new Error('The media library did not return an image.');
    var field = pictureField();
    if (!field) throw new Error('Open Settings again, then pick the picture.');
    field.value = '/media/' + key;
    arrived(); showPicture(slot);
    tools.textContent = ''; tools.className = ''; message.textContent = '';
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }
  // refused: an upload; the common rule of builder-design.ts paints it.
  function fail(error, token) {
    if (token !== sequence) return;
    arrived(); message.setAttribute('role', 'alert');
    message.textContent = error.status || error.name !== 'Error' ? 'No picture came back. Try again.' : error.message;
  }
  // The two refusals of uploadMediaHandler (media-crud-handlers.ts) that a person can put right; 413 is Cloudflare's own, before the handler.
  function uploadRefusal(status, words) {
    return new Error(status === 413 || status === 400 && /^File too large\\. /.test(words) ? 'This picture is too large. Pick a smaller one.' :
      status === 400 && /^Invalid file type\\. /.test(words) ? 'This file isn’t a picture. Pick another one.' : 'No picture came back. Try again.');
  }
  // Settings opened, taken back or drawn again (funnel.ts openFunnelSettings): its funnel's picture; a pick still on its way is dropped.
  window.__lgLanderPicture = function() { begin(); showPicture(slot); };
  // Save of Settings asks first (funnel.ts saveFunnelSettings).
  window.__lgLanderWaits = function(done) { if (coming) told = done; return !!coming; };
  showPicture(slot);
  button(actions, 'Upload', function() {
    var file = element(tools, 'input', 'Upload an image');
    file.addEventListener('cancel', function () { file.remove(); });
    file.type = 'file'; file.hidden = true; file.accept = 'image/*';
    file.addEventListener('change', function(e) {
      e.stopPropagation(); if (!file.files.length) return;
      var form = new FormData(); form.append('file', file.files[0]);
      var token = begin();
      coming = token; message.textContent = 'Uploading…';
      saveFetch('/api/admin/media/upload', { method: 'POST', credentials: 'same-origin', body: form }).then(function(response) {
        return response.json().catch(function() { return {}; }).then(function(data) {
          if (!response.ok) throw uploadRefusal(response.status, data.error);
          // The media library takes videos and fonts too.
          if (/^(video|font)\\//.test(data.item.mime_type)) throw uploadRefusal(400, 'Invalid file type. ');
          apply(data.item.storage_key, token);
        });
      }).catch(function(error) { fail(error, token); });
    });
    file.click();
  });
  button(actions, 'Library', function() {
    var token = begin(); message.textContent = 'Loading images…';
    request('/api/admin/media').then(function(data) {
      if (sequence !== token) return;
      var images = (data.media || []).filter(function(item) { return item.storage_key && String(item.mime_type || '').startsWith('image/'); });
      message.textContent = images.length ? '' : 'The library has no images. Upload an image to use it here.';
      tools.className = 'lg-media-grid';
      images.forEach(function(item) {
        var pick = button(tools, item.filename, function() { apply(item.storage_key, token); });
        pick.className = 'lg-media-item';
        var thumb = element(pick, 'img'); thumb.setAttribute('src', '/media/' + item.storage_key);
        thumb.alt = item.alt_text || '';
      });
    }).catch(function(error) { fail(error, token); });
  });
  button(actions, 'Create with AI', function() {
    var token = begin(), prompt = element(tools, 'textarea', 'Describe the image'); prompt.className = 'form-input';
    prompt.addEventListener('input', function(event) { event.stopPropagation(); });
    prompt.addEventListener('change', function(event) { event.stopPropagation(); });
    var generate = button(tools, 'Create picture', function() {
      if (!prompt.value.trim()) { message.setAttribute('role', 'alert'); message.textContent = 'Describe the image first.'; return; }
      generate.disabled = true; message.setAttribute('role', 'status'); coming = token; message.textContent = 'Creating picture…';
      request('/api/admin/ai/image', 'POST', { prompt: prompt.value.trim() })
        .then(function(data) { apply(data.storage_key, token); })
        .catch(function(error) { fail(error, token); })
        .finally(function() { generate.disabled = false; });
    });
    prompt.focus();
  });
}
function selectedFunnel() {
  return request(quoteUrl + '/structure').then(function(structure) {
    var funnel = structure.funnels.find(function(f) { return f.public_id === funnelId; });
    if (!funnel) throw new Error('Funnel not found.');
    return funnel;
  });
}
// say(words): they stay when the button goes.
function addVersion(slot, say) {
  var status = element(slot, 'p'); status.setAttribute('role', 'status');
  status.textContent = 'Add version B to choose the look visitors assigned to it see.';
  // Kept from press to press: what an earlier one made, and whether one was never answered.
  var mine = null, unanswered = false;
  var add = button(slot, 'Add a version', function() {
    return window.__studio.messages.confirmStep({
      title: 'Start or use this funnel’s A/B test and split traffic equally with a new version B?', body: '', confirm: 'Add version B', cancel: 'Cancel'
    }).then(function(yes) { if (yes) make(); });
  });
  function make() {
    add.disabled = true;
    // One request makes the version, the shares and the running test, or none of them. Whatever it answers, also nothing, the
    // funnel is read again: what is there now decides.
    selectedFunnel().then(function(funnel) {
      var arms = funnel.variants.filter(function(v) { return v.status === 'active'; }), problem = null;
      if (!arms.length) throw new Error('The funnel has no active version to copy.');
      var made = arms.length > 1 ? Promise.resolve() : request(api + 'variants/' + encodeURIComponent(arms[0].public_id) + '/fork', 'POST',
        { arm: { share_bp: 5000, start: true } }).then(function(made) { mine = made.public_id; }, function(error) { problem = error; if (error.name !== 'Error') unanswered = true; });
      return made.then(function() { return request(abUrl); }).then(function(ab) {
        // A broken connection, or a reply that is no reply, has no words for a person.
        if (!ab.arm && problem) throw problem.name === 'Error' ? problem : new Error('Version B was not added. Try again.');
        // Whose version is it? Without an answer nobody can tell; one that this press did not make is another window's.
        say(!ab.arm || ab.arm === mine ? '' : unanswered ? 'Version B is here now. The server’s answer was lost, so another window may have added it.'
          : 'Version B was already added in another window.');
        return ab;
      });
    }).then(function(ab) {
      currentAb = ab;
      if (!currentAb.arm) throw new Error('Version B was not created.');
      // Re-registering preserves other open drafts, including a test kind chosen before B existed.
      recordProvider('quote-area:p15-arm', 'Version B', abRead, writeAb);
      recordProvider('quote-area:p15-test-kind', 'A/B test', abRead, writeAb);
      slot.hidden = true;
    }).catch(function(error) {
      status.textContent = error.name === 'Error' ? error.message : 'The server did not answer. Try again.'; add.disabled = false;
    });
  }
}
// A field of Name that can't be stored empty: one line beside it, refused before anything is sent.
function refusalLine(slot) {
  slot.nameless = element(slot, 'p'); slot.nameless.setAttribute('role', 'alert'); slot.nameless.hidden = true;
  slot.nameless.style.cssText = 'margin:3px 0 0;padding:0;border:0;background:none;font-size:11.5px;color:#C0392B';
}
function needed(slot, value, line) {
  // Written only when it changes: it is asked again and again, and each writing is read out.
  var words = value ? '' : line;
  if (slot.nameless.textContent !== words) slot.nameless.textContent = words;
  if (slot.nameless.hidden !== !words) slot.nameless.hidden = !words;
  if (words) { var refused = new Error(words); refused.name = 'InspectorSaveError'; throw refused; }
}
inspector.widget('r6-p15-2', {
  mount: function(slot, ctx) {
    var path = ctx.config.path;
    if (path === 'lander_hero_media_url') return landerPicker(slot);
    if (path === 'quote_name') {
      slot.input = element(slot, 'input', 'Name'); slot.input.type = 'text'; slot.input.className = 'form-input'; refusalLine(slot); return;
    }
    if (path === 'public_id') {
      slot.code = element(slot, 'span'); slot.code.setAttribute('data-ref-code', '');
      var copy = button(slot, 'Copy', function() {
        navigator.clipboard.writeText(slot.code.textContent).then(function() { copy.textContent = 'Copied'; }, function() { window.getSelection().selectAllChildren(slot.code); });
        window.setTimeout(function() { copy.textContent = 'Copy'; }, 2000);
      });
      copy.setAttribute('data-ref-copy', ''); return;
    }
    if (path === 'activity') {
      slot.input = element(slot, 'select', 'Activity'); slot.input.className = 'form-select';
      slot.other = element(slot, 'input', 'New activity'); slot.other.type = 'text'; slot.other.className = 'form-input'; slot.other.placeholder = 'New activity'; slot.other.style.marginTop = '6px';
      refusalLine(slot);
      slot.input.addEventListener('change', function() {
        slot.other.hidden = slot.input.value !== '__p15_new__';
        if (!slot.other.hidden) slot.other.focus();
        try { needed(slot, slot.other.hidden || slot.other.value.trim(), 'Enter an activity.'); } catch (unread) { /* the Save refuses it */ }
      }); return;
    }
    if (path === 'kind') {
      slot.buttons = {};
      Object.keys(kinds).forEach(function(kind) {
        slot.buttons[kind] = button(slot, kinds[kind], function() {
          slot.kind = kind; paintKind(slot, kind); inspector.onInput(ctx.controlId);
          var sibling = experimentTools(kind, Boolean(currentAb && currentAb.arm)).focus;
          var select = sibling && editor.querySelector('[data-insp-control="fn-ab/test/' + sibling + '"] select');
          if (select) select.focus();
        });
      });
      slot.screens = button(slot, 'Edit version B’s screens', function() {
        selectedFunnel().then(function(funnel) {
          var arm = funnel.variants.find(function(v) { return v.public_id === currentAb.arm && v.status === 'active'; });
          if (!arm) throw new Error('Version B changed. Reload before opening it.');
          var first = arm.sections[0];
          window.location.href = studioUrl(first && first.section_public_id, arm.public_id);
        }).catch(function(error) { slot.status.textContent = error.message; });
      });
      slot.status = element(slot, 'p'); slot.status.setAttribute('role', 'status');
      slot.addVersion = element(slot, 'div'); addVersion(slot.addVersion, function(words) { slot.status.textContent = words; });
    } else if (path !== 'verticals_json') {
      slot.input = element(slot, 'select', path === 'theme_id' ? 'Version B uses theme' : 'Version B uses page frame');
      slot.input.className = 'form-select';
    }
  },
  populate: function(record, slot, ctx) {
    var path = ctx.config.path, value = record[path];
    if (path === 'quote_name') { slot.input.value = value; slot.nameless.hidden = true; slot.nameless.textContent = ''; }
    else if (path === 'public_id') slot.code.textContent = slot.code.title = value;
    else if (path === 'activity') {
      slot.input.textContent = '';
      forEachUnique([value].concat(record.activities), function(item) { option(slot.input, item, item); });
      option(slot.input, '__p15_new__', '+ New activity'); slot.input.value = value; slot.other.value = ''; slot.other.hidden = true; slot.nameless.textContent = ''; slot.nameless.hidden = true;
    } else if (path === 'verticals_json') {
      slot.textContent = ''; slot.verticals = value.slice();
      forEachUnique(value.concat(record.verticals), function(item) {
        var row = element(slot, 'label'), name = element(row, 'span'), pick = element(row, 'input');
        row.className = 'lg-insp-toggle'; name.className = 'form-label'; name.textContent = item;
        pick.type = 'checkbox'; pick.setAttribute('role', 'switch'); pick.checked = value.includes(item);
        pick.addEventListener('change', function() {
          slot.verticals = slot.verticals.filter(function(other) { return other !== item; }).concat(pick.checked ? [item] : []);
          inspector.onInput(ctx.controlId);
        });
      });
      refusalLine(slot);
    } else if (path === 'lander_hero_media_url') showPicture(slot);
    else if (path === 'kind') { slot.kind = value || record.inferred_kind; paintKind(slot, slot.kind); }
    else {
      var theme = path === 'theme_id', base = theme ? record.base_theme : record.base_frame;
      slot.input.textContent = ''; option(slot.input, '', 'Same as A');
      if (base !== null) option(slot.input, '__inherit__', 'Funnel default');
      // A record read before the theme and frame lists arrive has no choices yet; keep the stored value.
      var items = (theme ? record.themes : record.frames) || [];
      items.forEach(function(item) { option(slot.input, item.id, item.name); });
      if (value !== null && !items.some(function(item) { return item.id === value; })) option(slot.input, value, 'Custom (kept): ' + value);
      slot.input.value = value === base ? '' : value === null ? '__inherit__' : String(value);
      slot.input.disabled = !record.arm;
    }
  },
  collect: function(record, slot, ctx) {
    var path = ctx.config.path, v;
    if (path === 'public_id' || path === 'lander_hero_media_url') return;
    if (path === 'quote_name') { v = slot.input.value.trim(); needed(slot, v, 'Enter a name.'); }
    else if (path === 'activity') {
      v = slot.input.value === '__p15_new__' ? slot.other.value.trim() : slot.input.value;
      needed(slot, v, 'Enter an activity.');
    }
    else if (path === 'verticals_json') { v = slot.verticals.slice(); needed(slot, v.length, 'Pick at least one vertical.'); }
    else if (path === 'kind') v = record.kind === null && slot.kind === record.inferred_kind ? null : slot.kind;
    else {
      var theme = path === 'theme_id';
      v = slot.input.value === '' ? (theme ? record.base_theme : record.base_frame) :
        slot.input.value === '__inherit__' ? null : theme ? slot.input.value : Number(slot.input.value);
    }
    record[path] = v;
  },
});`;
