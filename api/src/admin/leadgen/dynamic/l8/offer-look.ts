import { choiceBarStyles, offerBarsScript } from "../../inspector/layout";

// The finished look of a product offer. The saved offer and New product offer both run it.
export const offerLookScript = String.raw`  function fold(card) {
    var heading = card.querySelector('h2');
    var details = document.createElement('details');
    details.className = 'builder-more';
    var summary = document.createElement('summary');
    summary.textContent = heading.textContent;
    details.appendChild(summary);
    heading.hidden = true;
    while (card.firstChild) details.appendChild(card.firstChild);
    card.appendChild(details);
  }
  function planLabels(scope) {
    scope.querySelectorAll('[data-l8-product]').forEach(function (row) {
      var more = row.querySelector('details .l8-grid');
      // Keep the common fields first in both the visual and keyboard order.
      ['app_plan_id','provider_ref','unit','count'].forEach(function (key) {
        more.prepend(more.querySelector('[name="' + key + '"]').parentElement);
      });
    });
    [['provider_ref','Price ID'],['intro_provider_ref','Intro price ID']].forEach(function (pair) {
      scope.querySelectorAll('[data-l8-product] [name="' + pair[0] + '"]').forEach(function (input) {
        var label = input.parentElement.querySelector('.form-label');
        input.setAttribute('aria-label', label.textContent);
        label.textContent = pair[1];
      });
    });
    scope.querySelectorAll('[data-l8-action="open-id-lists"]').forEach(function (button) {
      button.textContent = 'Browse IDs';
    });
  }
  // app: what holds the App address box and its caption.
  function shortWords(app) {
    app.querySelector('.form-label').textContent = 'App address';
    app.querySelector('input').setAttribute('aria-label','App address');
    app.querySelector('input').type = 'url';
    var test = form.querySelector('[name=test_user_ids]').parentElement;
    test.querySelector('span').textContent = 'Test user IDs';
    test.nextElementSibling.textContent = 'PayPro Test only allows listed IDs. No real charges.';
    form.querySelector('[name=methods_layout][value=choice]').parentElement.lastChild.textContent = 'As a choice';
    form.querySelector('[data-l8-issue-path="settings.wallets"] .form-help').textContent = 'PayPal requires Stripe support.';
    form.querySelector('[name=from_link]').parentElement.lastChild.textContent = 'Link codes';
    form.querySelector('[name=promo_from_link]').parentElement.lastChild.textContent = 'Any promo code';
    form.querySelector('[data-l8-codes-help]').textContent = 'Any promo code needs Link codes and Stripe.';
    planLabels(form);
    // Added rows come from the templates. A new offer has no lists of IDs.
    ['l8-product-template','l8-id-lists-template'].forEach(function (id) {
      var added = document.getElementById(id);
      if (added) planLabels(added.content);
    });
  }
`;

export const offerLookStyles = (page: string, group: string): string => `
      [data-builder] #l8-offer ${page} :is([data-l8-product],[data-l8-pricelist]) .builder-more[open]>summary{margin-bottom:9px}
      [data-builder] #l8-offer ${page} .l8-group${group}{margin-top:0}
    `;

export const newOfferLookScript = String.raw`
;(function () {
  var form = document.getElementById('l8-offer');
${offerLookScript}
  shortWords(form.querySelector('[name=app_api_base]').parentElement);
  form.querySelectorAll('.card:has(#l8-codes),[data-l8-settings] > section,[data-lg-quote-id] > section,[data-l8-keys]').forEach(fold);
${offerBarsScript}
}());`;

export const newOfferStyles = `<style>${offerLookStyles("[data-l8-new]", ":is(.l8-grid>*)")}
${choiceBarStyles("[data-builder] #l8-offer [data-l8-new]")}
[data-builder] #l8-offer [data-l8-new]{
  --insp-navy:#1B3A5C;--insp-line:#E1E6EE;--insp-muted:#6B7486;--insp-font:var(--a-font);
  & .builder-head .btn-primary{flex:none;margin-left:auto;white-space:nowrap}
  & .l8-grid>.form-help{margin-top:-3px}
  & #l8-offer-status{display:block;--refusal-gap:0px}
  & .l8-head{background:white}
  & .l8-status:has(>:not(:empty)){padding:6px 12px}
  & .card{max-width:none;margin:8px 0 0}
  & .card:has(>.builder-more){padding:8px 12px}
  & .card:not(.l8-grid,:has(#l8-labels,#l8-static-labels))>*{max-width:540px}
  & [data-l8-pricelist]>.l8-grid{grid-template-columns:minmax(0,1fr)}
  & .l8-header+.l8-grid{margin-top:9px}
  & .builder-more>.form-group:last-child,& .builder-more>.l8-entry:last-child>.form-group:last-child{margin-bottom:0}
  & label.l8-choice:has(>[type=checkbox]):has(+.l8-issue){border-bottom:0}
  & label.l8-choice+.l8-issue{--refusal-gap:0px;padding:0 0 5px!important;border-bottom:1px solid #EEF1F6!important;border-radius:0!important}
  & .l8-grid>label.l8-choice+.l8-issue{--refusal-gap:-9px}
  & summary{border-radius:6px}
  & summary:hover{box-shadow:none;outline:1px solid #91A4BA;outline-offset:2px}
  & summary:focus-visible{outline:2px solid #8CA9CE;outline-offset:2px!important}
  & ::placeholder{color:var(--a-faint);opacity:1}
  & .form-label{position:relative}
  & .l8-said{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
}
@media(min-width:901px){[data-builder] #l8-offer [data-l8-new]>.card.l8-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
</style>`;
