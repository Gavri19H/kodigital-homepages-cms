import { PICKER_KEEPS } from "../shared/look-mark";
// The flag-on inspector owns the canvas iframe. Decorate its actual question elements after
// the first paint and after Studio replaces the frame contents. Play runs the visitor packs.
export const questionCanvasScript = `
(function () {
  var frame = document.getElementById('lg-studio-canvas-frame');
  var api = window.__LG_INSPECTOR__;
  if (!frame || !window.MutationObserver || !window.requestAnimationFrame) return;
  var observer, watched, queued = false;
  var painted = new WeakMap();

  function draw(el, part, dyn) {
    var doc = el.ownerDocument;
    var region = el.closest('.lg-field-boxed') || el.parentElement;
    if (!region) return;
    var input = el.matches('input') ? el : el.querySelector('input[data-lg-input]');
    if (!input) return;
    var signature = JSON.stringify([dyn.units, dyn.phone_country, dyn.hidden_typing, dyn.secret, dyn.live_line, dyn.field_appearance]);
    var previous = painted.get(input);
    if (previous && previous.signature === signature) return;
    if (previous) previous.clear();
    var extras = [], undo = [], original = new Map();
    function attr(name, value) {
      if (!original.has(name)) original.set(name,input.getAttribute(name));
      if (value === null) input.removeAttribute(name); else input.setAttribute(name,String(value));
    }
    function element(tag, label) {
      var node = doc.createElement(tag);
      if (label) node.setAttribute('aria-label',label);
      if (tag === 'button') node.type = 'button';
      return node;
    }
    function beside(node, after) {
      var box = input.closest('.lg-field-box') || input;
      box.parentNode.insertBefore(node, after ? box.nextSibling : box);
      extras.push(node);
    }
    // The page's scripts give these the part's look mark too (dynamic/shared/look-mark.ts).
    function marked(node) {
      var id = input.getAttribute('data-lg-look');
      if (id) node.setAttribute('data-lg-look',id);
      beside(node,false);
    }
    painted.set(input, {signature:signature,clear:function () {
      extras.forEach(function (node) { node.remove(); });
      undo.forEach(function (back) { back(); });
      original.forEach(function (value,name) { if (value === null) input.removeAttribute(name); else input.setAttribute(name,value); });
    }});

    var password = dyn.hidden_typing;
    if (part.type === 'FreeTextQuestion' && password && dyn.secret) {
      attr('type','password');
      attr('minlength',password.min_length || 1);
      if (password.must_match) attr('data-p03-must-match',password.must_match);
      if (password.mismatch_text) attr('data-p03-mismatch',password.mismatch_text);
      if (password.short_text) attr('title',password.short_text);
      if (input.hasAttribute('data-l2-secret-pending')) {
        attr('data-l2-secret-pending',null);
        original.set('style',input.getAttribute('style'));
        input.style.removeProperty('visibility');
      }
      if (password.show_hide && !region.querySelector('[aria-label="Show password"]')) {
        var reveal = element('button','Show password'); reveal.textContent = 'Show';
        reveal.addEventListener('click',function () {
          var hide = input.type === 'text';
          input.type = hide ? 'password' : 'text';
          reveal.textContent = hide ? 'Show' : 'Hide';
          reveal.setAttribute('aria-label',reveal.textContent+' password');
        });
        beside(reveal,true);
      }
    }
    var country = dyn.phone_country && dyn.phone_country.country;
    if (part.type === 'PhoneInputQuestion' && country && country.picker === 'flag_and_code' &&
        !region.querySelector('select[aria-label="Country"]')) {
      var select = element('select','Country'); select.className = 'lg-input';
      var list = country.countries_offered || [{iso:'US',pattern:'nanp'},{iso:'IL',pattern:'il'}];
      if (country.starts_in !== 'united_states') { var hint=element('option'); hint.value=''; hint.textContent='Country'; select.appendChild(hint); }
      list.forEach(function (offer) {
        if (!/^[A-Z]{2}$/.test(offer.iso)) return;
        var option=element('option'); option.value=offer.iso;
        var flag=Array.from(offer.iso,function (letter) {return String.fromCodePoint(0x1f1e6+letter.charCodeAt(0)-65);}).join('');
        option.textContent=flag+' '+(offer.pattern==='nanp'?'+1':offer.pattern==='il'?'+972':offer.iso);
        select.appendChild(option);
      });
      if (country.starts_in === 'united_states' && list.some(function (offer) { return offer.iso === 'US'; })) select.value='US';
      // The page's own box (l1/client/inputs-phone.ts): it holds both, and the field's width is the box's.
      var box = input.closest('.lg-field-box') || input, wrap = element('span'), look = input.getAttribute('data-lg-look'), kept = {};
      wrap.className = 'l1-phone-country';
      ['width','marginLeft','marginRight'].forEach(function (name) {
        kept[name] = box.style[name];
        if (kept[name]) { wrap.style[name] = kept[name]; box.style[name] = ''; }
      });
      if (look) {
        wrap.setAttribute('data-lg-look',look); select.setAttribute('data-lg-look',look);
        ${JSON.stringify(PICKER_KEEPS)}.forEach(function (keep) { select.style.setProperty(keep[0],keep[1],'important'); });
        input.style.setProperty('margin-inline-start','0','important');
      }
      box.parentNode.insertBefore(wrap,box);
      wrap.appendChild(select); wrap.appendChild(box);
      undo.push(function () {
        if (look) input.style.removeProperty('margin-inline-start');
        Object.assign(box.style,kept); wrap.parentNode.insertBefore(box,wrap); wrap.remove();
      });
    }
    var units = dyn.units;
    if (part.type === 'NumberInputQuestion' && units && units.pair && units.switch_look !== 'hidden' && !region.querySelector('[aria-label="Unit"],[data-l2-units]')) {
      var names = units.pair === 'kg_lbs' ? ['kg','lbs'] : units.pair === 'cm_ftin' ? ['cm','ft + in'] :
        units.custom ? [units.custom.a,units.custom.b] : [];
      var buttons = element('span','Unit'); buttons.setAttribute('role','group'); buttons.setAttribute('data-l2-units',units.switch_look || 'segmented');
      names.forEach(function (name,index) {
        var button=element('button');button.textContent=name;button.setAttribute('data-l2-unit',index?'b':'a');button.setAttribute('aria-pressed',String(index===(units.start==='b'?1:0)));
        if (units.switch_look === 'text_links') { button.style.cssText='border:0;background:none;text-decoration:underline'; }
        buttons.appendChild(button);
      });
      if (names.length) {
        var number = element('span'), mark = input.getAttribute('data-lg-look');
        number.className = 'l2-number';
        if (mark) number.setAttribute('data-lg-look', mark);
        number.appendChild(buttons);
        input.parentNode.insertBefore(number,input.nextSibling);
        extras.push(number);
      }
    }
    var line = dyn.live_line && dyn.live_line.live_line_under;
    if (line && (line.title || line.line) && !region.querySelector('[data-l1-live-line]')) {
      var feedback = element('div');feedback.setAttribute('data-l1-live-line','');feedback.setAttribute('role','status');
      [line.title,line.line].forEach(function (text) {
        if (typeof text !== 'string' || !text) return;
        var row=element('div');
        row.textContent=text.replace(/\\{\\{v:([a-z0-9_]+)\\}\\}/g,function (token,key) {
          var span=(line.spans || {})[key] || {};
          var ref=span.var || (key==='value' && line.shows) || (key==='band' && line.band);
          return span.fallback || (ref ? '{'+ref+'}' : token);
        });
        feedback.appendChild(row);
      });
      beside(feedback,true);
    }
  }
  function update() {
    queued=false;
    var doc=frame.contentDocument;
    var canvas=doc && doc.getElementById('lg-studio-canvas-render');
    if (!canvas || !api.studio) return;
    if (watched !== canvas) {
      if (observer) observer.disconnect();
      observer=new window.MutationObserver(schedule); observer.observe(canvas,{subtree:true,childList:true});
      watched=canvas;
    }
    // Reading the section reports a change, and a change comes back here: read it only where a field is dressed.
    if (!canvas.querySelector('input[data-lg-input]')) return;
    var state=api.studio.draftSection ? api.studio.draftSection() : api.studio.state();
    decorate(canvas,canvas.drawnParts || (state && state.content && state.content.components));
  }
  function decorate(canvas, parts) {
    var byId = new Map();
    function visit(nodes) { (nodes || []).forEach(function (node) {
      if (node.question_id) byId.set(node.question_id,node);
      if (node.children) visit(node.children);
    }); }
    if (!canvas.querySelector('input[data-lg-input]')) return;
    visit(parts);
    canvas.querySelectorAll('[data-component-type][data-question-id]').forEach(function (el) {
      var part=byId.get(el.getAttribute('data-question-id'));
      if (!part) return;
      var dyn=part.props && part.props.dyn;
      if (dyn || painted.has(el)) draw(el,part,dyn || {});
    });
  }
  function schedule() {
    if (!queued) { queued=true; window.requestAnimationFrame(update); }
  }
  frame.addEventListener('load',schedule);
  // Another screen, drawn without scripts too (studio/preview.ts names its parts).
  var other = document.querySelector('.studio-preview-canvas');
  if (other) other.addEventListener('load',function () {
    if (other.contentDocument && other.contentDocument.body) decorate(other.contentDocument.body,other.drawnParts);
  });
  api.on('changes',schedule);
  api.on('populate',schedule);
  schedule();
})();`;
