import { embedFn } from "../../../embed-fn";
import { RULE_OPENED, RULE_TOLD } from "../../../record-etag";
import { rulePatch } from "../../../../../public/leadgen/dynamic/r6-p16/rule-edit";

// Standalone pages and inspector slots share the same dependencies and form handlers.
// Only the scope, navigation and source of the bootstrap data differ.
export const pickerChange = `  var name = picker.name;
  var children = {quote_id:['funnel','variant','rule','mapped','map','sample','product','connector'],funnel:['variant','rule','mapped','map','sample','product','connector'],
    variant:['rule','mapped','map','sample','product'],mapped:['map','sample'],question:['map'],offer:['map']};
  (children[name] || []).forEach(function (key) { url.searchParams.delete(key); });
  if (name === 'mapped') url.searchParams.delete('question');
  url.searchParams.set(name, picker.value);
`;

export function ruleFormScript(saved: string, fields: string, offers: string, conditions: string, returnUrl: string, panel = false) {
  return `
(function () {
  var form = document.getElementById('p16-rule'), status = document.getElementById('p16-rule-status');
  var saved = ${saved}, fields = ${fields}, offers = ${offers};
  var patch = ${panel ? "rulePatch" : embedFn(rulePatch)}, url = form.getAttribute('data-api'), id = form.getAttribute('data-rule-id');
  var builder = window.lgRulesBuilder.mount(document.getElementById('${panel ? "p16-cond-mount" : "lg-frr-cond-mount"}'), JSON.stringify(saved.conditions_json),
    document.getElementById('p16-condition-value'), {fields:fields, match:saved.match_mode || 'all'});
  var initialConditions = builder.serialize();
  var conditionFields = ${conditions};
  function identifyConditions() {
    conditionFields.forEach(function (field) {
      form.querySelectorAll(field.selector).forEach(function (node) {
        node.setAttribute('${panel ? "data-p16-field" : "data-insp-control"}',field.id);
        if (!node.hasAttribute('aria-label') || node.classList.contains('lg-rb-field')) node.setAttribute('aria-label',field.label);
      });
    });
  }
  ${RULE_OPENED}
  ${RULE_TOLD}
  var touched = new Set(), busy = false, lost = null, known = null;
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
    var fallback = input('redirect_url_allowlisted').checked && input('redirect_url').value.trim();
    Array.from(input('target_offer_id').options).forEach(function (option) {
      var item = offers.find(function (o) { return String(o.id) === option.value; });
      if (!item) return;
      var noLink = !after() && !fallback && item.has_own_click_url === false;
      option.disabled = !!item.send_only || noLink;
      option.textContent = item.offer_name + (item.send_only ? ' (sends the lead only)' : noLink ? ' (no link of its own)' : '');
    });
    var sentence = form.querySelector('.lg-rb-sentence');
    var target = offers.find(function (o) { return String(o.id) === input('target_offer_id').value; });
    var who = sentence ? sentence.textContent + ' ' : '';
    var timing = after() ? ' after ' + input('redirect_show_seconds').value + ' seconds (' + (input('redirect_display').value === 'animation' ? 'only the animation' : 'the redirect banner') + ')' : ' straight away';
    var actions = {eligibility:'Matching visitors can get offers.',disqualification:'Matching visitors are turned away.',auction_entry:'Matching visitors enter the auction.'};
    document.getElementById('p16-sentence').textContent = (input('status').value === 'disabled' ? 'This rule is off. ' : '') + who +
      (redirect ? (input('redirect_pct').value || '0') + '% of matching visitors go to ' + (!after() && fallback && target && target.has_own_click_url === false ? fallback : target ? target.offer_name : 'the selected offer') + timing + '.' : actions[input('rule_type').value]);
  }
  function change(event) {
    if (event.target.name) touched.add(event.target.name);
    if (event.target.name === 'match_mode' && builder.setMatch) builder.setMatch(input('match_mode').value);
    refresh();
  }
  form.addEventListener('input',change);
  form.addEventListener('change',change);
  form.addEventListener('lg:rules-builder-change',function () { identifyConditions(); refresh(); });
  // Refused as outdated: what changed since is said by name and new value, and the next save counts. A change of our own whose
  // answer was lost, or one that isn't sent, is nobody's clash.
  function changedSince(body, before, refusal) {
    return fetch(url, {credentials:'same-origin'}).then(function (reply) { return reply.json(); }).then(function (list) {
      var now = (list.items || []).filter(function (rule) { return rule.public_id === id; })[0];
      if (!now) throw new Error(refusal);
      var keys = Object.keys(body).filter(function (key) {
        if (key === 'opened' || lgRuleSame(key,now[key],saved[key])) return false;
        saved[key] = now[key]; // said below, or our own: only these count as seen from now on
        return !lgRuleSame(key,now[key],body[key]) && !(before && key in before && lgRuleSame(key,now[key],before[key]));
      });
      if (keys.length) throw new Error(lgRuleTold(keys,now,function (key) { return key === 'target_offer_id' ? input(key) : null; }) + ' Save again to use yours.');
      again();
    });
  }
  // The change once more, against the rule as it is stored now.
  function again() { write('PATCH', lgWithOpened(patch(saved,candidate()),saved), true); }
  // A new rule reads the list first: one of ours whose answer was lost is found there and gets what was typed since, instead of being made twice.
  function create(body) {
    if (busy) return;
    busy = true; form.inert = true; status.textContent = 'Saving…';
    fetch(url, {credentials:'same-origin'}).then(function (reply) {
      if (!reply.ok) throw new Error('Could not read the rules, so nothing was saved. Try again.');
      return reply.json();
    }).then(function (list) {
      var items = list.items || [], made = lost && items.filter(function (rule) {
        return known.indexOf(rule.public_id) < 0 && Object.keys(lost).every(function (key) {
          return lgRuleValue(key,lost[key]) === null || lgRuleSame(key,rule[key],lost[key]);
        });
      })[0];
      known = known || items.map(function (rule) { return rule.public_id; });
      if (!made) { write('POST', body, true); return; }
      id = made.public_id; saved = made; initialConditions = null;
      if (Object.keys(patch(saved,candidate())).length) again();
      else opened(id);
    }).catch(failed);
  }
  function opened(rule) {
    var savedUrl = new URL(${panel ? "currentUrl" : "window.location.href"});
    savedUrl.searchParams.delete('inspector');
    savedUrl.searchParams.set('rule', rule);
    ${panel ? "navigate" : "window.location.replace"}(savedUrl.pathname + savedUrl.search);
  }
  function failed(error) { status.textContent = error.message; busy = false; form.inert = false; }
  function write(method, body, going) {
    if (busy && !going) return;
    var before = lost;
    lost = body || null;
    busy = true; form.inert = true; status.textContent = 'Saving…';
    fetch(url + (id ? '/' + encodeURIComponent(id) : ''), {method:method, credentials:'same-origin',
      headers:{'Content-Type':'application/json'}, body:body === undefined ? undefined : JSON.stringify(body)})
      .then(async function (reply) {
        var result = await reply.json();
        if (reply.status < 500) lost = null;
        if (reply.status === 412 && !going) return changedSince(body, before, result.error);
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
        if (method === 'DELETE') { ${panel ? "navigate" : "window.location.assign"}(${returnUrl}); return; }
        opened(result.public_id);
      }).catch(failed);
  }
  form.addEventListener('submit',function (event) {
    event.preventDefault();
    form.querySelectorAll('.p16-error').forEach(function (message) { message.remove(); });
    form.querySelectorAll('[aria-invalid]').forEach(function (control) { control.removeAttribute('aria-invalid'); });
    var next = candidate(), body = patch(saved,next);
    if (${panel ? "" : "id && "}!Object.keys(body).length) { status.textContent = 'No changes to save.'; return; }
    if (id) write('PATCH', lgWithOpened(body, saved)); else create(Object.assign({},saved,body));
  });
  var remove = form.querySelector('[data-delete]');
  if (remove) remove.addEventListener('click',function () { if (window.confirm('Delete this rule?')) write('DELETE'); });
  identifyConditions(); refresh();
}());`;
}

export function keyScript(endpoint: string) {
  return `
var form=document.getElementById('p16-key');
form.addEventListener('submit',async function (event) {
  event.preventDefault();
  var value=form.elements.key.value, status=form.querySelector('output');
  if (!value || form.inert) return;
  form.inert=true;
  try {
    var reply=await fetch(${endpoint},{
      method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({value:value})});
    if (!reply.ok) throw new Error('Could not save the app internal key.');
    form.elements.key.value=''; document.querySelector('[data-key-state]').textContent='•••• set';
    form.querySelector('button').textContent='Replace'; status.textContent='Saved.';
  } catch (error) { status.textContent=error.message; } finally { form.inert=false; }
});`;
}

export function connectionScript(endpoint: string, baseline: string, tag: string, key: string, panel = false) {
  return `
var form=${panel ? "slot.querySelector('[data-p16-connection]')" : "document.getElementById('p16-connection')"}, saved=${baseline}, displayed=form.elements.setting.value;
var tag=${tag};
form.addEventListener('submit',async function (event) {
  event.preventDefault();
  var entered=form.elements.setting.value, value=entered.trim(), status=form.querySelector('output');
  if (form.inert) return;
  if (entered===displayed || value===saved) { status.textContent='No changes to save.'; return; }
  form.inert=true;
  try {
    var url=${endpoint};
    var body={}; body[${key}]=value || null;
    var reply=await fetch(url,{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json','If-Match':tag},body:JSON.stringify(body)});
    if (!reply.ok) throw new Error((await reply.json()).error || 'Could not save the connection.');
    tag=reply.headers.get('ETag');
    saved=value; displayed=value; form.elements.setting.value=value; status.textContent='Saved.';
  } catch (error) { status.textContent=error.message; } finally {form.inert=false;}
});`;
}
