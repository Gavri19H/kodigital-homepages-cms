// The section usage API includes variant placements and quote-owned pop-ups. All
// reads are lazy: opening a Visual or a Rating does not fetch another owner record.
export const pickerScript = `
  var p10Loads = new Map();
  function p10Json(path) {
    if (!p10Loads.has(path)) p10Loads.set(path, Promise.resolve().then(function () {
      return fetch(path);
    }).then(function (res) {
      if (!res.ok) throw new Error('Could not load choices.');
      return res.json();
    }).catch(function (error) { p10Loads.delete(path); throw error; }));
    return p10Loads.get(path);
  }
  function p10QuoteIds(ctx) {
    if (ctx.quoteId) return Promise.resolve([ctx.quoteId]);
    var studio = window.__LG_INSPECTOR__.studio;
    var section = studio && studio.state && studio.state();
    var publicId = ctx.sectionPublicId || (section && section.public_id);
    if (!publicId) {
      var seed = document.getElementById('lg-section-data');
      if (seed && seed.textContent) publicId = JSON.parse(seed.textContent).public_id;
    }
    if (!publicId) return Promise.resolve([]);
    return p10Json('/api/admin/leadgen/sections/' + encodeURIComponent(publicId) + '/usage').then(function (data) {
      var ids = new Set();
      data.usage.variants.forEach(function (use) { if (use.quote_id) ids.add(String(use.quote_id)); });
      // A rule can use a section outside its page order. The usage API supplies its quote's edit link.
      (data.usage.rules || []).forEach(function (rule) {
        var match = /^\\/admin\\/leadgen\\/quotes\\/([A-Za-z0-9_-]+)\\/edit$/.exec(rule.link || '');
        if (match && !data.usage.variants.some(function (use) { return use.quote_public_id === match[1]; })) ids.add(match[1]);
      });
      return Array.from(ids);
    });
  }
  function p10Choices(ctx, kind) {
    return p10QuoteIds(ctx).then(function (quotes) {
      return Promise.all(quotes.map(function (quote) {
        var screens = kind === 'screens' || kind === 'popups';
        var path = screens ? '/api/admin/leadgen/dyn/screens' : '/api/admin/leadgen/dyn/l1/variables';
        return p10Json(path + '?quote_id=' + encodeURIComponent(quote)).then(function (data) {
          if (screens) return data.screens.filter(function (s) { return !!s.popup === (kind === 'popups'); })
            .map(function (s) { return { value: s.id, label: s.name || s.headline || s.id }; });
          function values(list, prefix) {
            return (list || []).map(function (v) { return { value: prefix + v.id, label: v.label || v.name || v.id, choices: v.choices }; });
          }
          if (kind === 'bar-answers') return values((data.answers || []).filter(function (q) { return q.multiChoice; }), '');
          var settings = data.settings || {};
          return values(data.answers, '').concat(values(data.ready, ''), values(settings.calcs, 'calc:'), values(settings.timers, 'timer:'));
        });
      }));
    }).then(function (lists) {
      var union = new Map();
      lists.forEach(function (list) { list.forEach(function (item) {
        var prior = union.get(item.value);
        if (!prior) union.set(item.value, item);
        else if (prior.choices && item.choices) {
          var choices = new Map(prior.choices.map(function (c) { return [String(c.value), c]; }));
          item.choices.forEach(function (c) { if (!choices.has(String(c.value))) choices.set(String(c.value), c); });
          prior.choices = Array.from(choices.values());
        }
      }); });
      return Array.from(union.values());
    });
  }`;
