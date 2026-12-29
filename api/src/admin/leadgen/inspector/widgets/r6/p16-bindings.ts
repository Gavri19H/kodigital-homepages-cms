import { CHANGED_ELSEWHERE } from "../../../save-fetch";
import { embedFn } from "../../../embed-fn";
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

const NEW_WRITE = (panel: boolean, returnUrl: string) => `  // Sent, and no answer came: the next press reads the rule first.
  var sent = null, elsewhere = false, pressed = null;
  function done(publicId) {
${panel ? "" : `    try { window.sessionStorage.setItem('p16-focus', publicId ? 'save' : 'list'); } catch (e) { /* no storage */ }
`}    if (!publicId) { ${panel ? "navigate" : "window.location.assign"}(${returnUrl}); return; }
    var savedUrl = new URL(${panel ? "currentUrl" : "window.location.href"});
    savedUrl.searchParams.delete('inspector');
    savedUrl.searchParams.set('rule', publicId);
    ${panel ? "navigate" : "window.location.replace"}(savedUrl.pathname + savedUrl.search);
  }
  function say(text) { status.textContent = text; status.className = 'p16-error'; busy = false; form.inert = false;
    // The focus back on the pressed button, the line in sight; the page moves only as far as needed.
    pressed.focus({preventScroll:true}); pressed.scrollIntoView({block:'nearest'}); status.scrollIntoView({block:'nearest'});
  }
${panel ? "" : `  window.addEventListener('resize', function () {
    if (status.className === 'p16-error') status.scrollIntoView({block:'nearest'});
  });
`}  function lost() { say('Save not confirmed. Try again.'); }
  function write(method, body) {
    if (busy) return;
    pressed = form.querySelector(method === 'DELETE' ? '[data-delete]' : '[type="submit"]');
    if (elsewhere) { say('${CHANGED_ELSEWHERE}'); return; }
    if (!sent || !id) { send(method, body); return; }
    busy = true; form.inert = true; status.className = ''; status.textContent = 'Saving…';
    fetch(url, {credentials:'same-origin', cache:'no-store'}).then(function (reply) {
      if (!reply.ok) throw new Error('not read');
      return reply.json();
    }).then(function (list) {
      var before = sent, item = list.items.find(function (one) { return one.public_id === id; });
      if (!item && before.method === 'DELETE') { done(); return; }
      if (item && item.etag !== saved.etag) {
        var ours = before.method === 'PATCH' && Object.keys(saved).every(function (key) {
          if (['etag','updated_at','conditions_hash'].includes(key)) return true;
          return JSON.stringify(item[key]) === JSON.stringify(key in before.body ? before.body[key] : saved[key]);
        });
        if (!ours) { elsewhere = true; say('${CHANGED_ELSEWHERE}'); return; }
        if (method === 'PATCH' && JSON.stringify(body) === JSON.stringify(before.body)) { done(id); return; }
        saved.etag = item.etag;
      }
      busy = false; send(method, body);
    }).catch(lost);
  }
  function send(method, body) {
    busy = true; form.inert = true; status.className = ''; status.textContent = 'Saving…';
    sent = {method:method, body:body};
    var answer = 0, headers = {'Content-Type':'application/json'};
    if (id && saved.etag) headers['If-Match'] = saved.etag;
    fetch(url + (id ? '/' + encodeURIComponent(id) : ''), {method:method, credentials:'same-origin',
      headers:headers, body:body === undefined ? undefined : JSON.stringify(body)})
      .then(async function (reply) {
        answer = reply.status;
        if (method === 'DELETE' && answer === 404) { done(); return; }
        var result = await reply.json();
        if (!reply.ok) {
          Object.entries(result.fields || {}).forEach(function (entry) {
            var control = form.querySelector('[name="' + entry[0] + '"]');
            if (!control) return;
            control.setAttribute('aria-invalid','true');
            var message=document.createElement('p'); message.className='p16-error'; message.textContent=entry[1];
            control.closest('.form-group').appendChild(message);
          });
          throw new Error('refused');
        }
        done(method === 'DELETE' ? '' : result.public_id);
      }).catch(function () {
        if (answer < 400 || answer >= 500) { lost(); return; }
        sent = null; elsewhere = answer === 412;
        say(answer === 412 ? '${CHANGED_ELSEWHERE}' : 'Not saved. Try again.');
      });
  }
`;
// The page after a stored press: the focus on ‘Save rule’, or after ‘Delete’ on the list's ‘+ New rule’.
export const focusScript = `
(function () {
  var after = null;
  try { after = window.sessionStorage.getItem('p16-focus'); window.sessionStorage.removeItem('p16-focus'); } catch (e) { /* no storage */ }
  if (!after) return;
  var node = after === 'list' && document.querySelector('main.p16 a[href*="rule=new"]') || document.querySelector('#p16-rule [type="submit"]');
  if (node) { node.focus({preventScroll:true}); node.scrollIntoView({block:'nearest'}); }
}());`;
// The older editor (?inspector=1) writes as it always did.
const OLD_WRITE = (panel: boolean, returnUrl: string) => `  function write(method, body) {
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
        if (method === 'DELETE') { ${panel ? "navigate" : "window.location.assign"}(${returnUrl}); return; }
        var savedUrl = new URL(${panel ? "currentUrl" : "window.location.href"});
        savedUrl.searchParams.delete('inspector');
        savedUrl.searchParams.set('rule', result.public_id);
        ${panel ? "navigate" : "window.location.replace"}(savedUrl.pathname + savedUrl.search);
      }).catch(function (error) { status.textContent = error.message; busy = false; form.inert = false; });
  }
`;

import { PRICE_BOX } from "../../../box-limits";
export function ruleFormScript(saved: string, fields: string, offers: string, conditions: string, returnUrl: string, panel = false, older = false) {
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
  ${PRICE_BOX}
  var touched = new Set(), busy = false;
  var percentage = input('redirect_pct');
  if (percentage) {
    percentage.type = 'text';
    percentage.inputMode = 'decimal';
    percentage.setAttribute('data-price-box', 'number');
    percentage.setAttribute('data-number-min', '0');
    percentage.setAttribute('data-number-max', '100');
  }
  function input(key) { return form.elements.namedItem(key); }
  function after() { return input('timing').value === 'after'; }
  function candidate() {
    var next = Object.assign({}, saved);
    touched.forEach(function (key) {
      var inputEl = input(key);
      if (key === 'timing' || !inputEl) return;
      if (key === 'redirect_url_allowlisted') next[key] = inputEl.checked;
      else if (key === 'redirect_pct') {
        var amount = plainNumber(inputEl.value);
        next[key] = !amount.text ? null : amount.says ? inputEl.value : Number(amount.text);
      }
      else if (['priority','redirect_show_seconds','target_offer_id'].includes(key)) next[key] = inputEl.value === '' ? null : Number(inputEl.value);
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
${older ? OLD_WRITE(panel, returnUrl) : NEW_WRITE(panel, returnUrl)}  form.addEventListener('submit',function (event) {
    event.preventDefault();
    form.querySelectorAll('${older ? ".p16-error" : ".p16-error:not(#p16-rule-status)"}').forEach(function (message) { message.remove(); });
    form.querySelectorAll('[aria-invalid]').forEach(function (control) { control.removeAttribute('aria-invalid'); });
    var next = candidate(), body = patch(saved,next);
    if (${panel ? "" : "id && "}!Object.keys(body).length) { ${older ? "" : "status.className = ''; "}status.textContent = 'No changes to save.'; return; }
    write(id ? 'PATCH' : 'POST', id ? body : Object.assign({},saved,body));
  });
  var remove = form.querySelector('[data-delete]');
  if (remove) remove.addEventListener('click',function () { window.__studio.messages.confirmStep({ title: 'Delete this rule?', body: '', confirm: 'Delete', cancel: 'Cancel' }).then(function (yes) { if (yes) write('DELETE'); }); });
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
