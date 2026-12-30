import { embedFn } from "../../embed-fn";
import { escapeHtml } from "../../../templates/layout";
import { branding, leadgenPageShell, renderLeadgenTabs, useInspectorV2, type UiContext } from "../../ui";
import { jsonForScriptTag } from "../../ui-payload-builder";
import { RULES_BUILDER_SCRIPT } from "../../ui-rules-builder";
import { confirmCss, confirmEs5 } from "../../studio/messages";
import { AUCTION_RULE_FIELDS, EMPTY_RULE_LIST_MESSAGE, checkoutsUsingSplit, readAuction, type AuctionMember, type PriceListGap, type SplitCheckout } from "./auction-handlers";

const offersPath = "/admin/leadgen/dyn/l8/offers/";
const providers = { stripe: "Stripe", paypro: "PayPro" };
const modes = { test: "Test", live: "Live" };
const actions = { include_only: "Only for visitors who match", exclude: "Never for visitors who match" };
const proportional = " — visitors are split in proportion";

const styles = `
#l8-auction fieldset{border:0;margin:0;padding:0;min-width:0}
#l8-auction .l8-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:end;margin:12px 0}
#l8-auction .l8-controls label{max-width:100%}
#l8-auction td input{width:6em}
#l8-share-bar{display:flex;overflow:hidden;height:24px;margin:6px 0;border-radius:6px;background:var(--c-border)}
#l8-share-bar:empty{display:none}
#l8-share-bar span{flex:none;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center;font-size:12px;line-height:24px;font-weight:600;color:#fff;background:#1b3a5c}
#l8-share-bar span:nth-child(even){background:#4f7cac}
#l8-r-cond-mount .lg-rb-row,#l8-r-cond-mount .lg-rb-val{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
#l8-r-cond-mount .lg-rb-row>*,#l8-r-cond-mount .lg-rb-val>*{width:auto;max-width:100%}
#l8-r-cond-mount .lg-rb-chips:empty{display:none}
#l8-auction [data-l8-rule-action][aria-pressed="true"]{background:#1b3a5c;border-color:#1b3a5c;color:#fff}
#l8-auction ul{padding-inline-start:1.5em}
#l8-auction li{margin-block:8px}
${confirmCss}
`;

function option(id: string, label: string): string {
  return `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`;
}

function memberRow(member?: AuctionMember): string {
  return `<tr${member ? ` data-l8-member="${escapeHtml(member.offer)}"` : ""}>
    <td><a${member ? ` href="${offersPath}${escapeHtml(encodeURIComponent(member.offer))}"` : ""}>${escapeHtml(member?.name)}</a></td>
    <td data-l8-provider>${member ? providers[member.provider] : ""}</td><td data-l8-mode>${member ? modes[member.mode] : ""}</td>
    <td><input type="number" class="form-input" aria-label="Share %" min="0" max="100" step="any" required value="${escapeHtml(member?.share)}"></td>
    <td><button type="button" class="btn btn-sm btn-secondary" data-l8-remove-member>Remove</button></td>
  </tr>`;
}

function ruleItem(id = "", description = ""): string {
  return `<li data-l8-rule="${escapeHtml(id)}"><span>${escapeHtml(description)}</span>
    <button type="button" class="btn btn-sm btn-secondary" data-l8-remove-rule>Remove rule</button></li>`;
}

// Shared with the inline ES5 script that refreshes the table after a save.
function priceListWarning(gap: PriceListGap): string {
  var names = gap.missing.map(function (member) { return member.name; });
  var plural = names.length > 1;
  var offers = plural ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];
  return offers + (plural ? " have" : " has") + " no price list " + gap.list_name +
    ". Visitors sent to " + (plural ? "those offers" : offers) + " will not get that price.";
}

// The newer editor's wording, a function of its own: the old script prints the one above.
function builderPriceListWarning(gap: PriceListGap): string {
  var names = gap.missing.map(function (member) { return member.name; });
  var plural = names.length > 1;
  var offers = plural ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];
  return offers + " missing " + gap.list_name + ".";
}

type Auction = NonNullable<Awaited<ReturnType<typeof readAuction>>>;
type OfferChoice = { id: string; name: string };

// Used for the initial HTML and by the ES5 editor while shares are being typed.
function shareSegments(members: Pick<AuctionMember, "name" | "share">[]) {
  var weights = members.map(function (member) { return isFinite(member.share) && member.share > 0 ? member.share : 0; });
  var total = weights.reduce(function (sum, weight) { return sum + weight; }, 0);
  return members.map(function (member, i) {
    var percent = total ? weights[i]! / total * 100 : 0;
    return { width: percent + "%", label: member.name + " · " + Number(percent.toFixed(2)) + " %" };
  });
}

function builderShareSegments(members: Pick<AuctionMember, "name" | "share">[]) {
  var weights = members.map(function (member) { return isFinite(member.share) && member.share > 0 ? member.share : 0; });
  var total = weights.reduce(function (sum, weight) { return sum + weight; }, 0);
  return members.map(function (member, i) {
    return { width: weights[i]! / Math.max(total, 100) * 100 + "%", label: member.share + "% · " + member.name };
  });
}

function editor(auction: Auction, activeOffers: OfferChoice[], checkouts: SplitCheckout[], builder: boolean) {
  const names = new Map(auction.members.map(m => [m.offer, m.name]));
  const choices = activeOffers.map(({ id, name }) => ({ id, label: builder ? name : `${name} · lgpo_…${id.slice(-6)}` }));
  const available = choices.filter(o => !names.has(o.id));
  const sum = Number(auction.members.reduce((total, m) => total + m.share, 0).toPrecision(15));
  const segments = (builder ? builderShareSegments : shareSegments)(auction.members).map(segment => {
    const label = escapeHtml(segment.label);
    return `<span style="width:${segment.width}" title="${label}">${label}</span>`;
  });
  const checkoutRows = checkouts.map(({ section, section_name, quote_name }) =>
    `<li><a href="/admin/leadgen/sections/${escapeHtml(encodeURIComponent(section))}/edit">${escapeHtml(section_name)}</a> · ${escapeHtml(quote_name ?? "Not placed in a quote")}</li>`);
  const encodedId = escapeHtml(encodeURIComponent(auction.id));
  return `<div id="l8-auction" data-api="/api/admin/leadgen/dyn/l8/auctions/${encodedId}">
    <a href="/admin/leadgen/auction/${encodedId}/edit">${builder ? "Back to auction" : "Back to auction editor"}</a>
    <h1>${escapeHtml(auction.name)} · Product offers</h1>
    <form class="card" id="l8-members-form"><fieldset data-l8-controls>
      <div class="l8-controls"><label><span class="form-label">Product offer</span>
        <select class="form-select" aria-label="Product offer" id="l8-product-offer">${available.map(o => option(o.id, o.label)).join("")}</select>
      </label><button type="button" class="btn btn-secondary" id="l8-add"${available.length ? "" : " disabled"}>Add</button></div>
      <div id="l8-price-list-gaps" class="${builder ? "studio-note is-warning" : "alert alert-warning"}" role="status"${auction.price_list_gaps.length ? "" : " hidden"}>${auction.price_list_gaps.map(
        gap => `<div>${escapeHtml((builder ? builderPriceListWarning : priceListWarning)(gap))}</div>`,
      ).join("")}</div>
      <div class="table-wrapper"><table class="table"><thead><tr><th>Product offer</th><th>Provider</th><th>Mode</th><th>Share %</th><th></th></tr></thead>
      <tbody id="l8-members">${auction.members.map(memberRow).join("")}</tbody></table></div>
      <p class="form-help" data-l8-share-help>${builder ? "Shares set visitor proportions. A visitor keeps getting the same offer while the shares stay the same." : "Share % splits the visitors. Each keeps the same offer until the shares change."}</p>
      <div id="l8-share-bar" role="group" aria-label="Share bar">${segments.join("")}</div>
      <p id="l8-no-members"${names.size ? " hidden" : ""}>No product offers in this auction.</p>
      <p id="l8-total">Shares add up to ${sum} %${sum === 100 ? "" : proportional}</p>
      <button class="btn btn-primary" type="submit">Save shares</button>
      <button class="btn btn-secondary" type="button" id="l8-equal-shares"${names.size ? "" : " disabled"}>Make shares equal</button>
    </fieldset></form>
    <form class="card" id="l8-rule-form"><fieldset data-l8-controls>
      ${builder ? "" : "<h2>Rules</h2>"}
      <ul id="l8-rules">${auction.rules.map(r => ruleItem(r.id,
        `${names.get(r.offer) ?? "Removed offer"} · ${actions[r.action]}. ${r.sentence}`)).join("")}</ul>
      <p id="l8-no-rules"${auction.rules.length ? " hidden" : ""}>No rules yet.</p>
      <div class="l8-controls">
        <label><span class="form-label">Rule offer</span><select id="l8-rule-offer" class="form-select" aria-label="Rule offer">${auction.members.map(m => option(m.offer, m.name)).join("")}</select></label>
        <div role="group" aria-label="Rule"><span class="form-label">Rule</span>${Object.entries(actions).map(([id, label], index) =>
          `<button type="button" class="btn btn-secondary" data-l8-rule-action="${id}" aria-pressed="${index === 0}">${escapeHtml(label)}</button>`).join("")}
          <input type="hidden" id="l8-rule-action" value="include_only"></div>
      </div>
      <span class="form-label">Visitors who match</span><div id="l8-r-cond-mount"></div><input type="hidden" id="l8-r-conditions" value='{"groups":[]}'>
      <script type="application/json" id="l8-r-cond-fields">${jsonForScriptTag(AUCTION_RULE_FIELDS)}</script>
      <button type="submit" class="btn btn-primary" id="l8-add-rule"${names.size ? "" : " disabled"}>Add rule</button>
${builder ? `      <span id="l8-rule-error" role="alert" style="color:#C0392B"></span>\n` : ""}    </fieldset></form>
    <form class="card" id="l8-try-form"><fieldset data-l8-controls>
      <h2>Try a visitor</h2>
      <p class="form-help">Device and OS come from this browser. Leave the visitor key blank to try a new visitor.</p>
      <div class="l8-controls">
        <label><span class="form-label">Country</span><input class="form-input" id="l8-country" type="text"></label>
        <label><span class="form-label">State or region</span><input class="form-input" id="l8-state" type="text"></label>
        <label><span class="form-label">Visitor key</span><input class="form-input" id="l8-visitor" type="text"></label>
        <button type="submit" class="btn btn-secondary">Try</button>
      </div><p data-l8-try-result role="status"></p>
    </fieldset></form>
    <p id="l8-message" role="status"></p>
    <section class="card" aria-labelledby="l8-checkouts-title">
      <h2 id="l8-checkouts-title">Checkouts using this split</h2>
      ${checkoutRows.length ? `<ul>${checkoutRows.join("")}</ul>` : "<p>No checkout uses this split.</p>"}
    </section>
    <template id="l8-member-template">${memberRow()}</template>
    <template id="l8-rule-template">${ruleItem()}</template>
    <script type="application/json" id="l8-active-offers">${jsonForScriptTag(choices)}</script>
  </div>`;
}

// The newer editor also asks before typed shares or a rule not added yet are lost.
const auctionScriptFor = (asks: boolean) => (RULES_BUILDER_SCRIPT + `(function () {
  'use strict';
  function byId(id) { return document.getElementById(id); }
  function all(root, selector) { return Array.prototype.slice.call(root.querySelectorAll(selector)); }
  var root = byId('l8-auction');
  var members = byId('l8-members');
  var rules = byId('l8-rules');
  var addOffer = byId('l8-product-offer');
  var ruleOffer = byId('l8-rule-offer');
  var message = byId('l8-message');
  var result = root.querySelector('[data-l8-try-result]');
  var active = JSON.parse(byId('l8-active-offers').textContent);
  var fields = JSON.parse(byId('l8-r-cond-fields').textContent);
  var providers = ${JSON.stringify(providers)};
  var modes = ${JSON.stringify(modes)};
  var actions = ${JSON.stringify(actions)};
  var priceListWarning = ${asks ? embedFn(builderPriceListWarning) : embedFn(priceListWarning)};
  var shareSegments = ${asks ? embedFn(builderShareSegments) : embedFn(shareSegments)};
  var confirmStep = ${confirmEs5};
  var pending = false;

  function mountBuilder() {
    var mountEl = byId('l8-r-cond-mount');
    var hiddenInput = byId('l8-r-conditions');
    mountEl.textContent = '';
    window.lgRulesBuilder.mount(mountEl, hiddenInput.value, hiddenInput, { fields: fields });
  }
  mountBuilder();

  function busy(value) {
    pending = value;
    all(root, '[data-l8-controls]').forEach(function (el) { el.disabled = value; });
  }
  // "noAnswer": what to say when the server doesn't answer in time.
  function request(path, method, body, done, noAnswer) {
    if (pending) { return; }
    busy(true);
    message.textContent = '';
    result.textContent = '';
    fetch(root.getAttribute('data-api') + path, {
      method: method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body), signal: noAnswer && window.AbortSignal ? window.AbortSignal.timeout(15000) : undefined
    }).then(function (res) {
      if (res.status === 204) { return null; }
      return res.json().then(function (data) {
        if (!res.ok) { noAnswer = null; throw new Error(data.error || 'The request could not be completed.'); }
        return data;
      });
    }).then(done).catch(function (error) {
      message.textContent = noAnswer || error.message || 'The request could not be completed.';
    }).then(function () { busy(false); });
  }

  function updateTotal(filledInHundredths) {
    var sum = all(members, 'input').reduce(function (n, input) { return n + Number(input.value); }, 0);
    sum = filledInHundredths === true ? Math.round(sum * 100) / 100 : Number(sum.toPrecision(15));
    byId('l8-total').textContent = 'Shares add up to ' + sum + ' %' + (sum === 100 ? '' : ${JSON.stringify(proportional)});
    var offers = all(members, '[data-l8-member]').map(function (row) {
      return { name: row.querySelector('a').textContent, share: Number(row.querySelector('input').value) };
    });
    var bar = byId('l8-share-bar');
    bar.textContent = '';
    shareSegments(offers).forEach(function (segment) {
      var span = document.createElement('span');
      span.style.width = segment.width;
      span.setAttribute('title', segment.label);
      span.textContent = segment.label;
      bar.appendChild(span);
    });
  }
  function appendOption(select, id, label) {
    var opt = document.createElement('option');
    opt.value = id;
    opt.textContent = label;
    select.appendChild(opt);
  }
  function cloneRow(template, tag) {
    return document.importNode(byId(template).content, true).querySelector(tag);
  }
  function appendRule(rule, name) {
    var row = cloneRow('l8-rule-template', 'li');
    row.setAttribute('data-l8-rule', rule.id);
    row.querySelector('span').textContent = name + ' \\u00b7 ' + actions[rule.action] + '. ' + rule.sentence;
    rules.appendChild(row);
    byId('l8-no-rules').hidden = true;
  }
  function showMembers(data) {
    var names = Object.create(null);
    var selected = ruleOffer.value;
    var warnings = byId('l8-price-list-gaps');
    warnings.textContent = '';
    data.price_list_gaps.forEach(function (gap) {
      var line = document.createElement('div');
      line.textContent = priceListWarning(gap);
      warnings.appendChild(line);
    });
    warnings.hidden = data.price_list_gaps.length === 0;
    members.textContent = '';
    ruleOffer.textContent = '';
    data.members.forEach(function (m) {
      names[m.offer] = m.name;
      var row = cloneRow('l8-member-template', 'tr');
      row.setAttribute('data-l8-member', m.offer);
      var link = row.querySelector('a');
      link.setAttribute('href', '${offersPath}' + encodeURIComponent(m.offer));
      link.textContent = m.name;
      row.querySelector('[data-l8-provider]').textContent = providers[m.provider];
      row.querySelector('[data-l8-mode]').textContent = modes[m.mode];
      row.querySelector('input').value = String(m.share);
      members.appendChild(row);
      appendOption(ruleOffer, m.offer, m.name);
    });
    if (data.members.length) { ruleOffer.value = selected in names ? selected : data.members[0].offer; }
    byId('l8-add-rule').disabled = data.members.length === 0;
    byId('l8-equal-shares').disabled = data.members.length === 0;
    byId('l8-no-members').hidden = data.members.length > 0;
    addOffer.textContent = '';
    var available = active.filter(function (o) { return !(o.id in names); });
    available.forEach(function (o) { appendOption(addOffer, o.id, o.label); });
    if (available.length) { addOffer.value = available[0].id; }${asks ? " else appendOption(addOffer, '', 'No offers available');" : ''}
    byId('l8-add').disabled = available.length === 0;
    rules.textContent = '';
    byId('l8-no-rules').hidden = data.rules.length > 0;
    data.rules.forEach(function (r) { appendRule(r, names[r.offer] || 'Removed offer'); });
    updateTotal();
${asks ? "    savedShares = shares();\n" : ""}    message.textContent = 'Saved';
  }
  function saveMembers(add, remove) {
    var items = [];
    var rows = all(members, '[data-l8-member]');
    for (var i = 0; i < rows.length; i++) {
      var id = rows[i].getAttribute('data-l8-member');
      if (id === remove) { continue; }
      var input = rows[i].querySelector('input');
      if (!input.reportValidity()) { return; }
      items.push({ offer: id, share: Number(input.value) });
    }
    if (add) { items.push({ offer: add, share: items.length ? 0 : 100 }); }
    function send(noAnswer) { request('/members', 'PUT', { members: items }, showMembers, noAnswer); }
    if (!remove) { send(); return; }
    var name = '\u201c' + all(members, '[data-l8-member]').filter(function (row) { return row.getAttribute('data-l8-member') === remove; })[0]
      .querySelector('a').textContent + '\u201d';
    confirmStep({
      title: 'Remove ' + name + ' from this split?',
      body: 'Visitors no longer get it from this split, from now on. Its share and its rules here are gone; the offer itself stays in Product offers.'
        + (items.length ? ' The other shares are saved as they are on this page.' : ' It is the last one: visitors then get no offer here.'),
      confirm: 'Remove', cancel: 'Cancel'
    }).then(function (yes) {
      if (yes) { send('No answer from the server. Reload the page to see whether ' + name + ' is still in this split.'); }
    });
  }
  members.addEventListener('input', updateTotal);
  byId('l8-equal-shares').addEventListener('click', function () {
    var boxes = all(members, 'input');
    if (!boxes.length) { return; }
    var share = Math.round(10000 / boxes.length);
    // With many members, rounding up every box could leave a negative last share.
    if (share * (boxes.length - 1) > 10000) { share = Math.floor(10000 / boxes.length); }
    var remainder = 10000 - share * (boxes.length - 1);
    boxes.forEach(function (box, index) {
      var hundredths = index === boxes.length - 1 ? remainder : share;
      box.value = (hundredths / 100).toFixed(2);
    });
    updateTotal(true);
  });
  members.addEventListener('click', function (e) {
    if (e.target.hasAttribute('data-l8-remove-member')) {
      saveMembers(null, e.target.closest('[data-l8-member]').getAttribute('data-l8-member'));
    }
  });
  byId('l8-add').addEventListener('click', function () { if (addOffer.value) { saveMembers(addOffer.value, null); } });
  byId('l8-members-form').addEventListener('submit', function (e) {
    e.preventDefault();
    saveMembers(null, null);
  });
  // The Rule chips keep the chosen action in #l8-rule-action for the submit below.
  all(root, '[data-l8-rule-action]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      byId('l8-rule-action').value = chip.getAttribute('data-l8-rule-action');
      all(root, '[data-l8-rule-action]').forEach(function (other) { other.setAttribute('aria-pressed', String(other === chip)); });
    });
  });
  byId('l8-rule-form').addEventListener('submit', function (e) {
    e.preventDefault();
${asks ? "    byId('l8-rule-error').textContent = '';\n" : ""}    if (!ruleOffer.value) { return; }
    var hiddenInput = byId('l8-r-conditions');
    var conditions = JSON.parse(hiddenInput.value);
    if (conditions.groups.some(function (group) {
      return (group.op === 'in' || group.op === 'not_in') && (!Array.isArray(group.values) || !group.values.length);
    })) {
      ${asks ? "byId('l8-rule-error')" : "message"}.textContent = ${JSON.stringify(EMPTY_RULE_LIST_MESSAGE)};
      return;
    }
    var name = ruleOffer.options[ruleOffer.selectedIndex].textContent;
    request('/rules', 'POST', {
      offer: ruleOffer.value, action: byId('l8-rule-action').value, conditions: conditions
    }, function (rule) {
      appendRule(rule, name);
      hiddenInput.value = '{"groups":[]}';
      mountBuilder();
      message.textContent = 'Rule added.';
    });
  });
  rules.addEventListener('click', function (e) {
    if (!e.target.hasAttribute('data-l8-remove-rule')) { return; }
    var row = e.target.closest('[data-l8-rule]');
${asks ? `    return confirmStep({ title: 'Delete this rule for good?', body: row.querySelector('span').textContent, confirm: 'Delete', cancel: 'Cancel' }).then(function (yes) {
      if (!yes) { return; }
      request('/rules/' + encodeURIComponent(row.getAttribute('data-l8-rule')), 'DELETE', undefined, function () {
        rules.removeChild(row);
        byId('l8-no-rules').hidden = !!rules.querySelector('[data-l8-rule]');
        message.textContent = 'Rule removed.';
      });
    });` : `    if (!window.confirm('Remove this rule for good?\\n\\n' + row.querySelector('span').textContent)) { return; }
    request('/rules/' + encodeURIComponent(row.getAttribute('data-l8-rule')), 'DELETE', undefined, function () {
      rules.removeChild(row);
      byId('l8-no-rules').hidden = !!rules.querySelector('[data-l8-rule]');
      message.textContent = 'Rule removed.';
    });`}
  });
  byId('l8-try-form').addEventListener('submit', function (e) {
    e.preventDefault();
    request('/try', 'POST', {
      country: byId('l8-country').value, state: byId('l8-state').value, visitor: byId('l8-visitor').value
    }, function (answer) {
      var reasons = { split: 'Selected by share', only_one: 'Only eligible offer', forced: 'Forced offer', fixed: 'Fixed offer' };
      result.textContent = answer.offer ? answer.offer.name + ' (' + providers[answer.offer.provider] + ') \\u00b7 ' + reasons[answer.arm]
        : 'No offer for this visitor';
    });
  });
${asks ? `  // As numbers: 50 and 50.00 are the same share. An emptied box is not 0.
  function shares(initial = false) {
    return all(members, '[data-l8-member]').map(function (row) {
      var box = row.querySelector('input');
      var raw = initial ? box.defaultValue : box.value;
      return row.getAttribute('data-l8-member') + '=' + (raw === '' ? '' : Number(raw));
    }).join('|');
  }
  var savedShares = shares(true);
  var form = byId('l8-members-form');
  var picker = addOffer.closest('.l8-controls');
  form.querySelector('[data-l8-share-help]').before(picker);
  if (!addOffer.options.length) appendOption(addOffer, '', 'No offers available');
  var submit = form.querySelector('button[type=submit]');
  submit.textContent = 'Save';
  submit.setAttribute('form', form.id);
  root.querySelector('[data-insp-host-save]').replaceWith(submit);
  function paintShares() {
    submit.disabled = pending || shares() === savedShares;
    if (!submit.disabled && message.textContent === 'Saved') { message.textContent = ''; }
  }
  form.addEventListener('input', paintShares);
  form.addEventListener('click', paintShares);
  byId('l8-rule-form').addEventListener('input', function () {
    if (message.textContent === 'Saved' && JSON.parse(byId('l8-r-conditions').value).groups.length) { message.textContent = ''; }
  });
  new MutationObserver(paintShares).observe(form.querySelector('fieldset'), { attributes: true, attributeFilter: ['disabled'] });
  paintShares();
  window.addEventListener('beforeunload', function (event) {
    if (shares() !== savedShares || JSON.parse(byId('l8-r-conditions').value).groups.length) { event.preventDefault(); event.returnValue = ''; }
  });
` : ""}})();`).replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
const auctionScript = auctionScriptFor(false);
const auctionScriptV2 = auctionScriptFor(true);

export async function auctionPage(c: UiContext): Promise<Response> {
  const db = c.env.DB;
  const auction = await readAuction(db, c.req.param("id")!);
  const shell = { ...branding(c), activePath: "/admin/leadgen/auction" };
  const tabs = renderLeadgenTabs("auction");
  if (!auction) return c.html(leadgenPageShell({ ...shell, builder: useInspectorV2(c), content: tabs + '<p class="card">Auction not found.</p>' }), 404);
  const [offers, checkouts] = await Promise.all([
    db.prepare(`SELECT public_id AS id, name FROM leadgen_dyn_product_offers
    WHERE status = ? ORDER BY name COLLATE NOCASE, id`).bind("active").all<OfferChoice>(),
    checkoutsUsingSplit(db, auction.id),
  ]);
  const page = editor(auction, offers.results, checkouts, useInspectorV2(c));
  // FULL-FN (C-27): the Product-offer split screen is drawn on this page, over its own forms.
  if (useInspectorV2(c)) {
    const native = await import("../../inspector/native-host");
    const opening = page.indexOf(">") + 1;
    return c.html(leadgenPageShell({
      builder: true, form: true,
      ...shell, content: tabs + page.slice(0, opening) + native.renderNativeHost("product-split", auction.name) + page.slice(opening),
      styles: styles + `
  #l8-auction #l8-share-bar span{background:#1B3A5C;color:white}
  #l8-auction #l8-share-bar span:nth-child(even){background:#2A5D93}
  #l8-auction #l8-price-list-gaps{background:#FBF1DC;color:#8A5A00;font-size:11.5px;border:0}
  #l8-auction a[href$="/edit"]{font-size:11.5px}
  #l8-auction [aria-label="Rule"]{display:flex;align-items:center;gap:0;max-width:100%}
  #l8-auction [aria-label="Rule"] .form-label{margin:0 6px 0 0}
  #l8-auction [data-l8-rule-action]{font:600 10.5px/1.45 var(--a-font);padding:5px 7px;border-radius:0}
  #l8-auction [data-l8-rule-action]:first-of-type{border-radius:6px 0 0 6px}
  #l8-auction [data-l8-rule-action]:last-of-type{border-radius:0 6px 6px 0}

@media (max-width:640px){
  #l8-members-form thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  #l8-members-form table,#l8-members-form tbody,#l8-members-form tr{display:block}
  #l8-members-form tbody tr{padding-block:8px;border-bottom:1px solid var(--c-border)}
  #l8-members-form td{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;border:0;overflow-wrap:anywhere}
  #l8-members-form td::before{font-weight:600}
  #l8-members-form td:nth-child(1)::before{content:"Product offer"}
  #l8-members-form td:nth-child(2)::before{content:"Provider"}
  #l8-members-form td:nth-child(3)::before{content:"Mode"}
  #l8-members-form td:nth-child(4)::before{content:"Share %"}
}`,
      scripts: auctionScriptV2 + native.nativeHostScripts("product-split"),
    }));
  }
  return c.html(leadgenPageShell({
    ...shell, content: tabs + page, styles, scripts: auctionScript,
  }));
}
