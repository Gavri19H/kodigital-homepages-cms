import { highlightWidget } from "../../../../../public/leadgen/dynamic/r6-p05/highlight-editor";
import { pictureWidget } from "../../../../../public/leadgen/dynamic/r6-p05/picture-editor";
import { iconlistWidget } from "../../../../../public/leadgen/dynamic/r6-p05/iconlist-editor";
import { registerInspectorWidget } from "../../adapter";

// The section usage endpoint includes direct variant placements, shared pages
// and detached pop-ups. Rule-only references carry their quote in the edit link.
export const quoteScopeScript = String.raw`
  var p05Usage = new Map();
  function p05SectionUsage(id) {
    if (p05Usage.has(id)) return p05Usage.get(id);
    var request = fetch('/api/admin/leadgen/sections/' + encodeURIComponent(id) + '/usage')
      .then(function (response) {
        if (!response.ok) throw new Error('Could not load the funnels using this section.');
        return response.json();
      }).then(function (body) { return body.usage; }).catch(function (error) {
        p05Usage.delete(id);
        throw error;
      });
    p05Usage.set(id, request);
    return request;
  }
  function p05RuleQuote(rule) {
    var match = /^\/admin\/leadgen\/quotes\/(lgq_[A-Za-z0-9_-]+)\/edit$/.exec(rule.link);
    return match && match[1];
  }
  function p05QuoteIds(ctx) {
    if (ctx.quoteId != null && ctx.quoteId > 0) return Promise.resolve([ctx.quoteId]);
    var owner = document.querySelector('[data-section-public-id]');
    var id = owner && owner.getAttribute('data-section-public-id');
    if (!id) return Promise.resolve([]);
    return p05SectionUsage(id).then(function (usage) {
      var quotes = new Set();
      usage.variants.forEach(function (row) { if (row.quote_public_id) quotes.add(row.quote_public_id); });
      usage.rules.forEach(function (rule) { var quote = p05RuleQuote(rule); if (quote) quotes.add(quote); });
      return Array.from(quotes);
    });
  }
  function p05VariableQuery(quote, section, part) {
    var params = [];
    if (quote) params.push('quote_id=' + encodeURIComponent(quote));
    function orderedQuery() {
      if (section) params.push('section_id=' + encodeURIComponent(section));
      if (section && part) params.push('before=' + encodeURIComponent(part));
      return params.join('&');
    }
    if (!quote || !section) return Promise.resolve(orderedQuery());
    return p05SectionUsage(section).then(function (usage) {
      var own = usage.variants.filter(function (row) {
        return row.quote_public_id === quote || String(row.quote_id) === String(quote);
      });
      if (own.some(function (row) { return row.position != null; })) return orderedQuery();
      // Detached triggers and rule-only targets have no screen order. In an
      // explicitly selected numeric quote, rule links carry only the public ID.
      var ruleOnly = usage.rules.some(function (rule) {
        var owner = p05RuleQuote(rule);
        return owner && (owner === quote || typeof quote === 'number');
      });
      return own.length || ruleOnly ? params.join('&') : orderedQuery();
    }).catch(function () {
      // Without the usage list, keep the safe earlier-question cutoff.
      return orderedQuery();
    });
  }`;

for (const widget of [highlightWidget, pictureWidget]) {
  const source = widget.source;
  if (source.kind !== "script") throw new Error("Expected a scripted P05 picker");
  registerInspectorWidget({ ...widget, source: { ...source, script: quoteScopeScript + "\n" + source.script } });
}
registerInspectorWidget(iconlistWidget);
