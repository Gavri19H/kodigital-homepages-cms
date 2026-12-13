// Theme/frame records belong to one funnel. A section can use several, including through a shared first page.
export const sectionThemeLinksScript = `
  (function () {
    var nav = document.querySelector('[data-insp-screens]');
    if (!nav || !nav.querySelector('[data-insp-screen="existing-funnels"]')) return;
    var details = document.createElement('details');
    var summary = document.createElement('summary');
    summary.textContent = 'Theme and part defaults';
    details.appendChild(summary);
    (nav.querySelector('[data-studio-theme]') || nav).appendChild(details);
    var content = document.createElement('div');
    details.appendChild(content);
    var loaded, loading;
    var requested = window.location && window.location.search && typeof URLSearchParams !== 'undefined' && new URLSearchParams(window.location.search).get('quote_id');
    function read(path) {
      return fetch('/api/admin/leadgen/' + path).then(function (response) {
        if (!response.ok) throw new Error('Could not load the funnels that use this section.');
        return response.json();
      });
    }
    function load() {
      if (!details.open) return;
      var studio = window.__LG_INSPECTOR__.studio;
      var state = studio && studio.state && studio.state();
      var section = state && state.public_id;
      if (!section) { content.textContent = 'Save this section to see the funnels that use it.'; return; }
      if (section === loaded || section === loading) return;
      loading = section;
      content.textContent = 'Loading funnels…';
      read('sections/' + encodeURIComponent(section) + '/usage').then(function (reply) {
        var direct = new Map(), shared = new Set(), ruleIds = new Map();
        reply.usage.variants.forEach(function (row) {
          if (requested && requested !== row.quote_public_id && requested !== String(row.quote_id)) return;
          if (!row.funnel_public_id) shared.add(row.quote_public_id);
          else direct.set(row.variant_public_id, { quote: row.quote_public_id, funnel: row.funnel_public_id,
            variant: row.variant_public_id, name: row.funnel_name + ' · ' + row.variant_label });
        });
        // A skip/show rule can be the section's only use. The usage report links to its quote,
        // and that quote's structure carries the rule ID and actual owning variant together.
        (reply.usage.rules || []).forEach(function (rule) {
          var parts = rule.link.split('/'), quote = parts[4];
          if (parts.length !== 6 || parts.slice(0, 4).join('/') !== '/admin/leadgen/quotes' || parts[5] !== 'edit' || !/^lgq_[A-Z0-9]+$/.test(quote)) return;
          if (requested && requested.indexOf('lgq_') === 0 && requested !== quote) return;
          var ids = ruleIds.get(quote) || new Set();
          ids.add(rule.public_id);
          ruleIds.set(quote, ids);
        });
        var owners = new Set([].concat(Array.from(shared), Array.from(ruleIds.keys())));
        return Promise.all(Array.from(owners).map(function (quote) {
          var fromRule = !shared.has(quote), ids = ruleIds.get(quote);
          return read('quotes/' + encodeURIComponent(quote) + (fromRule ? '/structure' : '/funnels')).then(function (body) {
            if (fromRule && requested && requested !== quote && requested !== String(body.quote.id)) return;
            (fromRule ? body.funnels : body.items).forEach(function (funnel) {
              funnel.variants.forEach(function (variant) {
                if (fromRule && !variant.rules.some(function (rule) { return ids.has(rule.public_id); })) return;
                direct.set(variant.public_id, { quote: quote, funnel: funnel.public_id, variant: variant.public_id,
                  name: funnel.funnel_name + ' · ' + variant.variant_label });
              });
            });
          });
        })).then(function () { return Array.from(direct.values()); });
      }).then(function (contexts) {
        if (loading !== section) return;
        loading = null;
        loaded = section;
        content.textContent = '';
        if (!contexts.length) { content.textContent = 'No funnel uses this section.'; return; }
        var funnel = document.createElement('select');
        funnel.setAttribute('aria-label', 'Funnel using this section');
        contexts.forEach(function (ctx, index) {
          var option = document.createElement('option');
          option.value = String(index);
          option.textContent = ctx.name;
          funnel.appendChild(option);
        });
        content.appendChild(funnel);
        var links = document.createElement('div');
        content.appendChild(links);
        function paint() {
          links.textContent = '';
          var ctx = contexts[Number(funnel.value)];
          [['theme-colours','Colours'], ['theme-header','Header'], ['theme-frame','Page frame'],
            ['part-defaults','Part and motion defaults']].forEach(function (item) {
            var link = document.createElement('a');
            link.className = 'btn btn-sm btn-outline';
            link.textContent = item[1];
            link.setAttribute('href', '/admin/leadgen/quotes/' + encodeURIComponent(ctx.quote) + '/edit?funnel='
              + encodeURIComponent(ctx.funnel) + '&variant=' + encodeURIComponent(ctx.variant) + '&screen=' + item[0] + '#tab=templates');
            links.appendChild(link);
          });
        }
        funnel.addEventListener('change', paint);
        paint();
      }).catch(function (error) {
        if (loading !== section && loaded !== section) return;
        loading = loaded = null;
        content.textContent = error.message;
      });
    }
    details.addEventListener('toggle', load);
  }());`;
