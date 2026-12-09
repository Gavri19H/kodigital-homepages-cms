/** V2 section Studio bindings load their remote owner records on first use. */
export function studioRecordsScript(): string {
  return String.raw`
(function () {
  var inspector = window.__LG_INSPECTOR__;
  var root = document.querySelector('[data-insp-root]');
  if (!root || !inspector || !inspector.records) return;
  var quote = root.getAttribute('data-insp-quote-id');
  var openFromFunnel = 'Open this section from its funnel to change this.';
  var assignmentChanged = 'The assigned theme changed. Reopen this section to edit the current theme.';
  var contextRequest;

  function request(path, options) {
    return fetch('/api/admin/leadgen' + path, options).then(function (reply) {
      if (!reply.ok) return reply.text().then(function (text) {
        var message = text;
        try { message = JSON.parse(text).error || text; } catch (e) {}
        var error = new Error(message || reply.statusText || ('HTTP ' + reply.status));
        error.status = reply.status;
        throw error;
      });
      return reply.json().then(function (body) {
        return { body: body, etag: reply.headers.get('ETag') };
      });
    });
  }
  function resolveFunnel() {
    var search = window.location && window.location.search;
    var requested = search ? new URLSearchParams(search).getAll('funnel') : [];
    if (requested.length) {
      if (requested.length !== 1 || requested[0].indexOf('lgf_') !== 0) return Promise.resolve(null);
      return request('/funnels/' + encodeURIComponent(requested[0])).then(function (reply) {
        var row = reply.body;
        return row.public_id === requested[0] && row.quote_id && (!quote || String(row.quote_id) === quote) ? row : null;
      });
    }
    if (!quote) return Promise.resolve(null);
    return request('/quotes/' + encodeURIComponent(quote) + '/funnels').then(function (reply) {
      var rows = reply.body.items;
      return rows.length === 1 && rows[0].public_id && String(rows[0].quote_id) === quote ? rows[0] : null;
    });
  }
  function funnelContext() {
    if (!contextRequest) contextRequest = resolveFunnel().catch(function (error) {
      contextRequest = null;
      throw error;
    });
    return contextRequest;
  }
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
    var funnel, url, pending, cached, snapshot, etag, renewTag, why = openFromFunnel;
    var flow = owner === 'quote-area:flow', progress = owner === 'quote-area:progress';
    function remember(record) {
      snapshot = JSON.stringify(record);
      cached = JSON.parse(snapshot);
      if (def.assigned) def.assigned(funnel, record);
      return cached;
    }
    function read() {
      if (cached !== undefined) return cached;
      if (!pending) pending = funnelContext().then(function (row) {
        funnel = row;
        url = row && def.url(row);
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
        if (def.url(funnel) !== url || (owner === 'theme' && record.id !== loaded.id)) throw new Error(assignmentChanged);
        var next = JSON.parse(snapshot);
        paths.forEach(function (path) { copyPath(next, record, path.split('.'), 0); });
        if (JSON.stringify(next) === snapshot) return;
        // The engine keeps its submitted record. Compare later screen edits to that same view.
        var submitted = next;
        function send() {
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
    var provider = { label: def.label, read: read, write: write, get why() {
      var studio = cached === null && (flow || progress) && inspector.studio;
      var section = studio && studio.state && studio.state();
      return section && !section.public_id ? 'Save the section first.' : why;
    } };
    inspector.records(owner, provider);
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
      label: 'Saved theme', why: 'This funnel has no saved theme assigned.', method: 'PATCH',
      url: savedThemeUrl,
      read: function (body) { return body.item; },
      body: savedThemeBody
    });
  }
  register('funnel-theme', {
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
  registerSavedTheme();
  register('frame', {
    label: 'Frame',
    url: function (row) { return funnelUrl(row, 'frame'); },
    read: function (body) { return body.frame_config || {}; },
    body: function (record) { return { frame_config_json: record }; }
  });
  register('quote-area:popups', {
    label: 'Pop-up settings',
    url: function (row) { return quoteUrl(row, 'l7/settings'); },
    read: function (body) { return { rules: body.rules }; },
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
