// FULL-FM: the traffic split screen's (scr-traffic-split) ten action buttons. spec/offer-screens/scr-traffic-split.ts
// binds each catalogue button row as an action; this client script registers their handlers. It runs inside the P17
// shared script (widgets/r6/p17.ts concatenates it after `shared`), so it uses the P17 helpers: p17Get, p17Click,
// p17Go, p17Status, p17Field, p17AuctionId, p17ViewIds.
//
// Every button does what the split's own editor (ui-auctions.ts, /admin/leadgen/auction/<id>/edit) does:
//   - where that editor's form is on the page (the offers-legacy blocks moved into the panel), the button presses
//     the editor's own button (#lg-a-save, #lg-a-participating-save, #lg-bk-save, #lg-a-rule-add, ...), so its own
//     checks, request and messages apply unchanged;
//   - in the Studio (C-9: the split of the funnel in view, or of the funnels that use the open section), Archive /
//     Reactivate / Archive instead send the list page's own PATCH /auctions/:id { status } after the same question;
//     every form button opens the split's editor on the tab that holds that form (?tab=participating | rules |
//     simulator | settings | banner); Delete… opens the split list on that split, whose Delete window checks the typed
//     name and the 409 reasons; "← Traffic splits" opens the list; "Product offers in this split ›" opens the product
//     split of the funnels in view.
// Nothing is written without a press, and nothing here is a binder write (opening and saving the Studio writes nothing).

export const TRAFFIC_SPLIT_ACTIONS = {
  search: "lg-a-offer-search-btn",
  offers: "auction-offer-buttons",
  bucket: "auction-bucket-buttons",
  share: "auction-share-buttons",
  rule: "auction-rule-buttons",
  condition: "auction-condition-buttons",
  simulate: "lg-a-simulate",
  settings: "lg-a-save",
  card: "lg-a-banner-save",
  status: "auction-status-buttons",
  deletion: "auction-delete-buttons",
} as const;

export const TRAFFIC_SPLIT_TEXT = {
  none: "No traffic split in the funnels in view. Pick one in Screens › Settings.",
  noProduct: "No product-offer split in the funnels in view.",
  nothingOpen: "Nothing is being edited here, so there is nothing to cancel.",
  archived: "Archived.",
  reactivated: "Reactivated.",
} as const;

export const trafficSplitActionsScript = String.raw`
  var TS_TEXT = ${JSON.stringify(TRAFFIC_SPLIT_TEXT)};
  function tsCaption(ctx) { return String(ctx.caption || '').replace(/\s+/g, ' ').trim(); }
  // The split this screen edits: the record's own split (the split's editor page), else the funnels in view.
  function tsSplit(ctx) {
    var own = p17AuctionId(ctx.record);
    if (own) return Promise.resolve(own);
    return p17ViewIds().then(function (ids) { return ids.auction; }, function () { return null; });
  }
  function tsEditor(id, tab) {
    return '/admin/leadgen/auction/' + encodeURIComponent(id) + '/edit' + (tab ? '?tab=' + tab : '');
  }
  // Press the split editor's own button when its form is on the page, else open that form's tab of the split.
  function tsForm(ctx, selector, tab) {
    if (selector && p17Click(selector)) return;
    var field = p17Field(ctx.controlId);
    return tsSplit(ctx).then(function (id) {
      if (id) p17Go(tsEditor(id, tab));
      else if (field) p17Status(field, TS_TEXT.none);
    });
  }
  function tsCancel(ctx, selector) {
    if (p17Click(selector)) return;
    var field = p17Field(ctx.controlId);
    if (field) p17Status(field, TS_TEXT.nothingOpen);
  }
  // The split list's Archive / Reactivate (ui-auctions.ts list script): the same question, the same PATCH.
  function tsStatus(ctx, status) {
    var field = p17Field(ctx.controlId);
    return tsSplit(ctx).then(function (id) {
      if (!id) { if (field) p17Status(field, TS_TEXT.none); return; }
      var archive = status === 'archived';
      return window.__studio.messages.confirmStep({ title: archive ? 'Archive this auction?' : 'Reactivate this auction?', body: '', confirm: archive ? 'Archive' : 'Reactivate', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        return p17Get(api + '/auctions/' + encodeURIComponent(id), 'PATCH', { status: status }).then(function () {
          if (field) p17Status(field, archive ? TS_TEXT.archived : TS_TEXT.reactivated);
        }, function (e) { if (field) p17Status(field, e.message); });
      });
    });
  }
  // Delete…: the split list's Delete window (typed name, in-use and has-run reasons, Archive instead).
  function tsDelete(ctx) {
    var field = p17Field(ctx.controlId);
    return tsSplit(ctx).then(function (id) {
      if (!id) { if (field) p17Status(field, TS_TEXT.none); return; }
      return p17Get(api + '/auctions/' + encodeURIComponent(id)).then(function (split) {
        var name = split && split.auction_name;
        p17Go('/admin/leadgen/auction' + (name ? '?search=' + encodeURIComponent(name) + '&status=all' : ''));
      }, function (e) { if (field) p17Status(field, e.message); });
    });
  }
  function tsBuilderButton(caption) {
    var builder = document.getElementById('lg-a-rule-builder');
    if (!builder || builder.hidden) return null;
    var buttons = Array.prototype.slice.call(builder.querySelectorAll('button'));
    var match = buttons.filter(function (b) {
      var text = String(b.textContent || '').replace(/\s+/g, ' ').trim();
      return caption === 'Remove condition' ? b.getAttribute('aria-label') === 'Remove condition' : text === caption;
    });
    return match.length ? match[match.length - 1] : null;
  }

  // Brief step 31 (C-27): on the split's own CMS page the native host (inspector/native-host.ts) registers these ten
  // actions with the page's one Save; only one set may answer, so these register only where no native host is drawn
  // (the Studio and any page that links to the split).
  var tsNative = !!document.querySelector('[data-insp-native]');
  if (!tsNative) inspector.action('lg-a-offer-search-btn', function (ctx) { return tsForm(ctx, '#lg-a-offer-search-btn', 'participating'); });
  if (!tsNative) inspector.action('auction-offer-buttons', function (ctx) {
    var caption = tsCaption(ctx);
    if (caption.indexOf('Traffic splits') !== -1) { p17Go('/admin/leadgen/auction'); return; }
    if (caption.indexOf('Product offers') === 0) {
      var field = p17Field(ctx.controlId);
      return p17ViewIds().then(function (ids) { return ids.productSplit; }, function () { return null; }).then(function (id) {
        if (id) p17Go('/admin/leadgen/dyn/l8/auctions/' + encodeURIComponent(id));
        else if (field) p17Status(field, TS_TEXT.noProduct);
      });
    }
    return tsForm(ctx, '#lg-a-participating-save', 'participating');
  });
  if (!tsNative) inspector.action('auction-bucket-buttons', function (ctx) {
    if (tsCaption(ctx) === 'Cancel') return tsCancel(ctx, '#lg-bk-cancel');
    var form = document.getElementById('lg-bk-form');
    return tsForm(ctx, form && !form.hidden ? '#lg-bk-save' : null, 'rules');
  });
  if (!tsNative) inspector.action('auction-share-buttons', function (ctx) { return tsForm(ctx, '#lg-s-save', 'rules'); });
  if (!tsNative) inspector.action('auction-rule-buttons', function (ctx) {
    if (tsCaption(ctx) === 'Cancel') return tsCancel(ctx, '#lg-a-rule-cancel');
    return tsForm(ctx, '#lg-a-rule-add', 'rules');
  });
  if (!tsNative) inspector.action('auction-condition-buttons', function (ctx) {
    var button = tsBuilderButton(tsCaption(ctx));
    if (button && !button.disabled) { button.click(); return; }
    return tsForm(ctx, null, 'rules');
  });
  if (!tsNative) inspector.action('lg-a-simulate', function (ctx) { return tsForm(ctx, '#lg-a-simulate', 'simulator'); });
  if (!tsNative) inspector.action('lg-a-save', function (ctx) { return tsForm(ctx, '#lg-a-save', 'settings'); });
  if (!tsNative) inspector.action('lg-a-banner-save', function (ctx) { return tsForm(ctx, '#lg-a-banner-save', 'banner'); });
  if (!tsNative) inspector.action('auction-status-buttons', function (ctx) {
    var caption = tsCaption(ctx);
    if (caption.indexOf('Delete') === 0) return tsDelete(ctx);
    return tsStatus(ctx, caption === 'Reactivate' ? 'active' : 'archived');
  });
  if (!tsNative) inspector.action('auction-delete-buttons', function (ctx) {
    var caption = tsCaption(ctx);
    if (caption === 'Cancel') return tsCancel(ctx, '#lg-auction-delete-modal:not([hidden]) [data-adel-cancel]');
    if (caption === 'Archive instead') {
      if (p17Click('#lg-auction-delete-modal:not([hidden]) [data-adel-archive]:not([hidden])')) return;
      return tsStatus(ctx, 'archived');
    }
    if (p17Click('#lg-auction-delete-modal:not([hidden]) [data-adel-submit]')) return;
    return tsDelete(ctx);
  });
`;
