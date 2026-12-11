import { embedFn } from "../../../../admin/leadgen/embed-fn";
import { jsonForScriptTag } from "../../../../admin/leadgen/dynamic/l11/connectors-ui";
import { RULES_BUILDER_SCRIPT, type RulesBuilderField } from "../../../../admin/leadgen/ui-rules-builder";
import { apiJsonAll, type UiContext } from "../../../../admin/leadgen/ui";
import { funnelRuleFields } from "../../../../admin/leadgen/inspector/spec/offer-screens/scr-funnel-offer-rules";
import { control, enc, field, h, linkHere, read, screens, type PageBody, type Scope } from "./context";
import { rulePatch, type RuleValues } from "./rule-edit";

const screen = screens[0];
const rule = (label: string) => control(screen, "Rule", label);
const list = (label: string) => control(screen, "Rules", label);
const conditionFields = [
  ["Question or visitor fact", ".lg-rb-field"], ["Custom field name", ".lg-rb-field-custom"],
  ["Condition", ".lg-rb-op"], ["Value", ".lg-rb-value"],
  ["Value type (typed values)", ".lg-rb-vtype,.lg-rb-chip-vtype"],
  ['From / To (for "between")', ".lg-rb-from,.lg-rb-to"],
  ['Values (for "in list")', ".lg-rb-chips,.lg-rb-chip-entry"],
  ["Condition buttons", ".lg-rb-cardactions,.lg-rb-clusteractions,button[aria-label='Remove condition']"],
] as const;
interface Rule extends RuleValues { public_id: string; rule_name: string | null; rule_type: string; priority: number; status: string }
interface Offer { id: number; offer_name: string; has_own_click_url: boolean; send_only: boolean }
const newRule: RuleValues = { rule_type: "eligibility", priority: 100, status: "active", match_mode: null,
  conditions_json: { groups: [] }, redirect_show_seconds: null, redirect_display: null, redirect_url_allowlisted: false };

function radio(label: string, name: string, saved: unknown, options: readonly { option: string; stored: unknown }[]) {
  return field(rule(label), '<div role="group" aria-label="' + h(label) + '">' + options.map(o =>
    `<label class="p16-radio"><input type="radio" name="${h(name)}" value="${h(String(o.stored))}"${o.stored === saved ? " checked" : ""}>${h(o.option)}</label>`).join("") + "</div>");
}

function form(r: RuleValues, offers: Offer[], fields: RulesBuilderField[], variant: string, returnUrl: string): PageBody {
  const isAfter = r.redirect_show_seconds != null;
  function scalar(label: string) {
    const c = rule(label);
    const b = funnelRuleFields[c.id]!;
    const value = r[b.path];
    if (b.valueMap) return radio(label, b.path, value ?? (b.path === "match_mode" ? "all" : b.path === "status" ? "active" : "banner"), b.valueMap);
    if (c.t === "toggle") return field(c, `<input type="checkbox" name="${b.path}" aria-label="${h(c.label)}"${value ? " checked" : ""}>`);
    const number = b.number;
    const limits = number ? ` min="${number.min}"${number.max === undefined ? "" : ' max="' + number.max + '"'} step="${number.step ?? "any"}"` : "";
    return field(c, `<input class="form-input" aria-label="${h(c.label)}" name="${b.path}" type="${number ? "number" : "text"}"${limits}`
      + (b.path === "rule_name" ? ' maxlength="80"' : "") + ` value="${h(String(value ?? (b.path === "redirect_show_seconds" ? 5 : "")))}">`
      + (c.unit ? `<span class="form-help">${h(c.unit)}</span>` : ""));
  }
  const timing = rule("When to redirect");
  const timingOptions = timing.options!.map((o,i) => ({ option: o.label, stored: i === 0 ? "now" : "after" }));
  const target = rule("Redirect to offer");
  const options = offers.map(o => `<option value="${o.id}" data-own-url="${o.has_own_click_url}" data-send-only="${o.send_only === true}"`
    + (r.target_offer_id === o.id ? " selected" : "") + `>${h(o.offer_name)}</option>`).join("");
  const actions = rule("Rule window buttons");
  const labels = actions.options!.map(o => o.label);
  const group = rule("Conditions");
  const html = `<form id="p16-rule" data-api="/api/admin/leadgen/variants/${h(enc(variant))}/rules" data-rule-id="${h(String(r.public_id ?? ""))}">`
    + '<div class="p16-fields">' + ["Rule name","Type","Order","Status","Match"].map(scalar).join("") + "</div>"
    + field(group, '<fieldset><legend>' + h(rule("Condition").groupPath.at(-1)) + '</legend><div id="lg-frr-cond-mount"></div></fieldset><input id="p16-condition-value" type="hidden">')
    + '<section data-redirect>' + radio("When to redirect", "timing", isAfter ? "after" : "now", timingOptions)
    + '<div data-after>' + scalar("Show the offer for") + scalar("What the visitor sees") + "</div>"
    + field(target, '<select class="form-select" name="target_offer_id" aria-label="' + h(target.label) + '"><option value="">Choose an offer</option>' + options + "</select>")
    + scalar("Redirect %") + '<details data-immediate><summary>' + h(rule("Redirect link").groupPath.at(-1))
    + "</summary>" + scalar("Redirect link") + scalar("This link is on the approved list") + "</details></section>"
    + field(rule("In plain words"), '<output id="p16-sentence"></output>')
    + '<p id="p16-rule-status" role="status"></p>'
    + field(actions, `<div class="table-actions"><button class="btn btn-primary" type="submit">${h(labels[0])}</button><a class="btn btn-secondary" href="${h(returnUrl)}">${h(labels[1])}</a>`
      + (r.public_id ? `<button class="btn btn-secondary" type="button" data-delete>${h(labels[2])}</button>` : "") + "</div>") + "</form>";
  return { html, script: RULES_BUILDER_SCRIPT + `
(function () {
  var form = document.getElementById('p16-rule'), status = document.getElementById('p16-rule-status');
  var saved = ${jsonForScriptTag(r)}, fields = ${jsonForScriptTag(fields)}, offers = ${jsonForScriptTag(offers)};
  var patch = ${embedFn(rulePatch)}, url = form.getAttribute('data-api'), id = form.getAttribute('data-rule-id');
  var builder = window.lgRulesBuilder.mount(document.getElementById('lg-frr-cond-mount'), JSON.stringify(saved.conditions_json),
    document.getElementById('p16-condition-value'), {fields:fields, match:saved.match_mode || 'all'});
  var initialConditions = builder.serialize();
  var conditionFields = ${jsonForScriptTag(conditionFields.map(([label,selector]) => ({id:rule(label).id,label,selector})))};
  function identifyConditions() {
    conditionFields.forEach(function (field) {
      form.querySelectorAll(field.selector).forEach(function (node) {
        node.setAttribute('data-insp-control',field.id);
        if (!node.hasAttribute('aria-label') || node.classList.contains('lg-rb-field')) node.setAttribute('aria-label',field.label);
      });
    });
  }
  var touched = new Set(), busy = false;
  function input(key) { return form.elements.namedItem(key); }
  function after() { return input('timing').value === 'after'; }
  function candidate() {
    var next = Object.assign({}, saved);
    touched.forEach(function (key) {
      var inputEl = input(key);
      if (key === 'timing' || !inputEl) return;
      if (key === 'redirect_url_allowlisted') next[key] = inputEl.checked;
      else if (['priority','redirect_show_seconds','target_offer_id','redirect_pct'].includes(key)) next[key] = inputEl.value === '' ? null : Number(inputEl.value);
      else next[key] = inputEl.value || null;
    });
    if (touched.has('timing')) {
      next.redirect_show_seconds = after() ? Number(input('redirect_show_seconds').value) : null;
      if (after() && saved.redirect_show_seconds == null) next.redirect_display = input('redirect_display').value;
    }
    if (builder.serialize() !== initialConditions) next.conditions_json = JSON.parse(builder.serialize());
    return next;
  }
  function refresh() {
    var redirect = input('rule_type').value === 'redirect_direct_offer';
    form.querySelector('[data-redirect]').hidden = !redirect;
    form.querySelector('[data-after]').hidden = !after();
    form.querySelector('[data-immediate]').hidden = after();
    input('redirect_show_seconds').disabled = !redirect || !after();
    Array.from(input('target_offer_id').options).forEach(function (option) {
      var item = offers.find(function (o) { return String(o.id) === option.value; });
      if (!item) return;
      var noLink = !after() && item.has_own_click_url === false;
      option.disabled = !!item.send_only || noLink;
      option.textContent = item.offer_name + (item.send_only ? ' (sends the lead only)' : noLink ? ' (no link of its own)' : '');
    });
    var sentence = form.querySelector('.lg-rb-sentence');
    var target = offers.find(function (o) { return String(o.id) === input('target_offer_id').value; });
    var who = sentence ? sentence.textContent + ' ' : '';
    var timing = after() ? ' after ' + input('redirect_show_seconds').value + ' seconds (' + (input('redirect_display').value === 'animation' ? 'only the animation' : 'the redirect banner') + ')' : ' straight away';
    var actions = {eligibility:'Matching visitors can get offers.',disqualification:'Matching visitors are turned away.',auction_entry:'Matching visitors enter the auction.'};
    document.getElementById('p16-sentence').textContent = (input('status').value === 'disabled' ? 'This rule is off. ' : '') + who +
      (redirect ? (input('redirect_pct').value || '0') + '% of matching visitors go to ' + (target ? target.offer_name : input('redirect_url').value || 'the selected offer') + timing + '.' : actions[input('rule_type').value]);
  }
  function change(event) {
    if (event.target.name) touched.add(event.target.name);
    if (event.target.name === 'match_mode' && builder.setMatch) builder.setMatch(input('match_mode').value);
    refresh();
  }
  form.addEventListener('input',change);
  form.addEventListener('change',change);
  form.addEventListener('lg:rules-builder-change',function () { identifyConditions(); refresh(); });
  function write(method, body) {
    if (busy) return;
    busy = true; form.inert = true; status.textContent = 'Saving…';
    fetch(url + (id ? '/' + encodeURIComponent(id) : ''), {method:method, credentials:'same-origin',
      headers:{'Content-Type':'application/json'}, body:body === undefined ? undefined : JSON.stringify(body)})
      .then(async function (reply) {
        var result = await reply.json();
        if (!reply.ok) {
          Object.entries(result.fields || {}).forEach(function (entry) {
            var control = form.querySelector('[name="' + entry[0] + '"]');
            if (!control) return;
            control.setAttribute('aria-invalid','true');
            var message=document.createElement('p'); message.className='p16-error'; message.textContent=entry[1];
            control.closest('.form-group').appendChild(message);
          });
          throw new Error(Object.values(result.fields || {}).join(' ') || result.error || 'Could not save the rule.');
        }
        if (method === 'DELETE') { window.location.assign(${jsonForScriptTag(returnUrl)}); return; }
        var savedUrl = new URL(window.location.href);
        savedUrl.searchParams.set('rule', result.public_id);
        window.location.replace(savedUrl.pathname + savedUrl.search);
      }).catch(function (error) { status.textContent = error.message; busy = false; form.inert = false; });
  }
  form.addEventListener('submit',function (event) {
    event.preventDefault();
    form.querySelectorAll('.p16-error').forEach(function (message) { message.remove(); });
    form.querySelectorAll('[aria-invalid]').forEach(function (control) { control.removeAttribute('aria-invalid'); });
    var next = candidate(), body = patch(saved,next);
    if (id && !Object.keys(body).length) { status.textContent = 'No changes to save.'; return; }
    write(id ? 'PATCH' : 'POST', id ? body : Object.assign({},saved,body));
  });
  var remove = form.querySelector('[data-delete]');
  if (remove) remove.addEventListener('click',function () { if (window.confirm('Delete this rule?')) write('DELETE'); });
  identifyConditions(); refresh();
}());` };
}

export async function rulesPage(c: UiContext, scope: Scope, only?: string): Promise<PageBody> {
  const { quote, variant } = scope;
  if (!variant || !quote) return { html: '<p>No funnel version uses this section.</p>' };
  const path = "variants/" + enc(variant.public_id);
  const [ruleList, allOffers, split] = await Promise.all([
    read<{ items: Rule[] }>(c, path + "/rules"), apiJsonAll<Offer>(c.env, "/api/admin/leadgen/offers"),
    variant.auction_id ? read<{ auction_name: string; public_id: string }>(c, "auctions/" + variant.auction_id) : null,
  ]);
  if (!allOffers.ok) throw new Error(allOffers.error);
  const settings = "/admin/leadgen/quotes/" + enc(quote.public_id) + "/edit?inspector=2&variant=" + enc(variant.public_id);
  const splitControl = list("This version uses split (set in Funnel settings, read-only here)");
  const also = list("Also opens from the funnel (same rules)");
  const go = split ? "/admin/leadgen/auction/" + enc(split.public_id) + "/edit?" + new URLSearchParams({
    tab: "rules", quote:quote.public_id, version:variant.public_id, back:settings,
  }) : "/admin/leadgen/dyn/r6-p16/" + screen + "?" + new URLSearchParams({quote_id:quote.public_id,variant:variant.public_id});
  const openSettings = settings + "&p16-settings=" + enc(scope.funnel!.public_id) + "#tab=builder";
  const intro = field(splitControl, h(split?.auction_name ?? "No split selected") + ' <a href="' + h(openSettings) + '">' + h(splitControl.suffix) + "</a>")
    + field(also, '<a href="' + h(go) + '">' + h(also.options![0]!.label) + "</a>");
  const table = list("Rules");
  const rows = ruleList.items.map(r => `<tr><td>${r.priority}</td><td>${h(r.rule_name ?? "")}</td><td>${h(funnelRuleFields[rule("Type").id]!.valueMap!.find(o => o.stored === r.rule_type)?.option)}</td>`
    + `<td>${r.status === "disabled" ? "Off" : "On"}</td><td><a href="${h(linkHere(c,{rule:r.public_id}))}">Edit</a></td></tr>`).join("");
  const listHtml = field(table, '<div class="table-wrapper"><table class="table"><thead><tr>' + table.cols!.map(col => "<th>" + h(col) + "</th>").join("")
    + "</tr></thead><tbody>" + rows + "</tbody></table></div>" + (!rows ? "<p>This version has no rules.</p>" : "")
    + '<a href="' + h(linkHere(c,{rule:"new"})) + '">+ New rule</a>');
  if (only === "intro") return { html: intro };
  const requested = c.req.query("rule") ?? (only === "rule" ? "new" : undefined);
  if (!requested) return { html:intro + listHtml };
  const selected = requested === "new" ? newRule : ruleList.items.find(r => r.public_id === requested);
  if (!selected) return { html:intro + listHtml + "<p role=\"alert\">This rule does not belong to this version.</p>" };
  const { fields } = await read<{ fields: RulesBuilderField[] }>(c,path + "/rule-fields");
  if (!fields.length) throw new Error("Could not load this funnel’s questions. Reopen the rule to try again.");
  const offers = allOffers.body.items.map(({ id, offer_name, has_own_click_url, send_only }) =>
    ({ id, offer_name, has_own_click_url, send_only }));
  const editor = form(selected,offers,fields,variant.public_id,linkHere(c,{rule:null}));
  return { html:(only === "rule" ? "" : intro) + '<h2>Rule · ' + h(scope.funnel?.funnel_name) + ' · ' + h(variant.variant_label) + '</h2>' + editor.html, script:editor.script };
}
