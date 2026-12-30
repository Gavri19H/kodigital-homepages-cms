import { ticket } from "../l3/ticket";
import { hand } from "../l3/scratch-hand";
import { L3_CONTAINER_TYPES } from "../l3/options";

// The editable canvas and the Preview tab render script-free frames. Use the part ids
// already present in those frames, so the overlay never changes the saved component.
export const scratchCanvasScript = `
  var canvasFrames = new WeakMap();
  var scratchContainerTypes = ${JSON.stringify(L3_CONTAINER_TYPES)};
  // Only a selected container can show a scratch cover. Reading its draft runs the widgets' collect, so other parts
  // keep their stored copy and a collect that refuses (the Save error path reports it) leaves the stored copy drawn.
  function scratchDraft(node) {
    var session = sessions.part;
    if (!session || session.owner.record.question_id !== node.question_id || scratchContainerTypes.indexOf(node.type) === -1) return node;
    try { return draftRecord(session); } catch (error) { return node; }
  }
  var drawnCovers = new WeakMap();

  function drawScratchCanvas() {
    var studio = window.__LG_INSPECTOR__.studio;
    if (!studio || !studio.state) return;
    var state = studio.state();
    var nodes = state && state.content && state.content.components;
    if (!Array.isArray(nodes)) return;
    var parts = new Map();
    function remember(items) {
      items.forEach(function (node) {
        if (!node || !node.question_id) return;
        // The inspector owns a copy of the selected record until the next ordinary Save or selection.
        var shown = scratchDraft(node);
        parts.set(node.question_id, shown);
        if (Array.isArray(shown.children)) remember(shown.children);
      });
    }
    remember(nodes);
    var frames = document.querySelectorAll('#lg-studio-canvas-frame, iframe.studio-preview-canvas');
    Array.prototype.forEach.call(frames, function (frame) {
      var doc = frame.contentDocument;
      var state = canvasFrames.get(frame);
      if (!state) {
        state = {}; canvasFrames.set(frame, state);
        frame.addEventListener('load', drawScratchCanvas);
      }
      if (!doc) return;
      if (state.doc !== doc) {
        if (state.observer) state.observer.disconnect();
        state.doc = doc;
        if (typeof MutationObserver === 'function' && doc.documentElement) {
          state.observer = new MutationObserver(function (records) {
            var replaced = records.some(function (event) {
              return Array.prototype.some.call(event.addedNodes || [], function (node) {
                return node.nodeType === 1 && (node.hasAttribute('data-question-id') || node.querySelector('[data-question-id]'));
              });
            });
            if (replaced) drawScratchCanvas();
          });
          state.observer.observe(doc.documentElement, { childList: true, subtree: true });
        }
      }
      Array.prototype.forEach.call(doc.querySelectorAll('[data-question-id]'), function (host) {
        var node = parts.get(host.getAttribute('data-question-id'));
        if (!node) return;
        var dyn = node.props && node.props.dyn || {};
        drawCover(doc, host, dyn.scratch, !!dyn.scratch_stars);
        drawReveal(host, node, dyn.limit);
      });
    });
  }

  function ownChildren(host, node) {
    var mapped = new Map();
    Array.prototype.forEach.call(host.querySelectorAll('[data-question-id]'), function (el) {
      mapped.set(el.getAttribute('data-question-id'), el);
    });
    return (node.children || []).map(function (child) { return mapped.get(child.question_id); }).filter(Boolean);
  }
  function drawReveal(host, node, limit) {
    var delays = host.lgPreviewReveal;
    if (!limit || limit.reveal !== 'one_by_one') {
      if (delays) delays.forEach(function (old) { if (old.animation) old.animation.cancel(); });
      delete host.lgPreviewReveal; return;
    }
    if (!delays) delays = host.lgPreviewReveal = new Map();
    var gap = typeof limit.gap_s === 'number' ? limit.gap_s : 0.4;
    ownChildren(host, node).forEach(function (child, index) {
      var delay = index * gap * 1000;
      var old = delays.get(child);
      if (old && old.delay === delay) return;
      if (old && old.animation) old.animation.cancel();
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var animation = !reduce && child.animate && child.animate([{opacity:0}, {opacity:1}],
        { delay: delay, duration: 160, fill: 'backwards' });
      delays.set(child, { delay: delay, animation: animation });
    });
  }

  function drawCover(doc, host, scratch, stars) {
    var previous = drawnCovers.get(host);
    if (!scratch || (scratch.cover !== 'picture' && !Object.prototype.hasOwnProperty.call(roleNames, scratch.cover))) {
      if (previous) {
        if (previous.cover.parentNode === host) host.removeChild(previous.cover);
        host.style.position = previous.position;
        drawnCovers.delete(host);
      }
      return;
    }
    var role = scratch.cover === 'picture' ? 'surface_wash' : scratch.cover;
    var picture;
    if (scratch.cover === 'picture') {
      var first = Array.prototype.find.call(host.querySelectorAll('[data-component-type="ImageBlock"]'), function (image) {
        var parent = image.parentNode;
        return parent && parent.closest('[data-question-id]') === host;
      });
      picture = first && first.querySelector('img');
    }
    var src = picture && (picture.currentSrc || picture.getAttribute('src'));
    var key = JSON.stringify([scratch.cover, src, scratch.cover_pattern, scratch.text, scratch.hint, scratch.confetti, stars]);
    if (previous && previous.key === key && previous.cover.parentNode === host) return;
    if (previous && previous.cover.parentNode === host) host.removeChild(previous.cover);
    var cover = doc.createElement('span');
    cover.setAttribute('data-lg-scratch-preview', '');
    var position = previous ? previous.position : host.style.position;
    var computed = doc.defaultView && doc.defaultView.getComputedStyle(host);
    if (!computed || computed.position === 'static') host.style.position = 'relative';
    cover.style.cssText = 'position:absolute;inset:0;z-index:2;border-radius:inherit;overflow:hidden;display:grid;place-content:center;text-align:center;' +
      'background:var(--lg-dyn-role-' + role + ',var(--lg-brand));color:var(--lg-dyn-role-button_primary_text,white);font-size:1.25em;font-weight:700';
    if (scratch.cover_pattern === 'planted') cover.style.backgroundImage = 'repeating-linear-gradient(135deg,transparent 0 10px,#0002 10px 20px)';
    if (scratch.cover_pattern === 'sparkles') {
      cover.style.backgroundImage = 'radial-gradient(circle at 25% 25%,#fff7 0 2px,transparent 3px)';
      cover.style.backgroundSize = '20px 20px';
    }
    if (src) {
      var image = doc.createElement('img');
      image.src = src; image.alt = '';
      image.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
      cover.appendChild(image);
    }
    if (scratch.cover_pattern === 'ticket') {
      var canvas = doc.createElement('canvas');
      canvas.setAttribute('data-lg-scratch-cover', '');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
      cover.style.background = 'none';
      cover.appendChild(canvas);
      var paintTicket = function () {
        var width = canvas.width = host.clientWidth, height = canvas.height = host.clientHeight;
        var pen = canvas.getContext('2d');
        pen.fillStyle = /^own_[a-f0-9]{6}$/i.test(role) ? '#' + role.slice(4) : role.charAt(0) === '#' ? role : computed.getPropertyValue('--lg-dyn-role-' + role).trim() || computed.getPropertyValue('--lg-brand').trim();
        pen.fillRect(0, 0, width, height);
        if (src && image.naturalWidth) pen.drawImage(image, 0, 0, width, height);
        (${ticket.toString()})(pen, width, height);
      };
      if (src) { image.hidden = true; image.onload = paintTicket; }
    }
    if (scratch.text) {
      var text = doc.createElement('span');
      text.style.position = 'relative'; text.textContent = scratch.text; cover.appendChild(text);
    }
    if (scratch.hint && !doc) {
      var hint = doc.createElement('span');
      hint.setAttribute('data-lg-scratch-hint', '');
      hint.setAttribute('aria-hidden', 'true');
      hint.style.cssText = 'position:absolute;top:58%;left:50%;width:3rem;height:3rem;margin:-1.5rem;color:var(--lg-dyn-role-button_primary_text);filter:drop-shadow(0 1px 3px var(--lg-dyn-role-text_primary))';
      hint.innerHTML = ${JSON.stringify(hand)}; cover.appendChild(hint);
      cover.addEventListener('pointerdown', function () { hint.hidden = true; });
    }
    // Canvas clicks still select the container. A double-click previews only the reveal;
    // navigation, price changes, and the visitor's answer events belong to Play.
    cover.addEventListener('dblclick', function () {
      cover.hidden = true; cover.style.display = 'none';
      if (!stars && !scratch.confetti) return;
      var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) return;
      for (var i = 0; i < 14; i++) {
        var bit = doc.createElement('i');
        bit.setAttribute('aria-hidden', 'true');
        bit.setAttribute('data-lg-scratch-preview-bit', stars ? 'stars' : 'confetti');
        bit.textContent = stars ? '★' : '▪';
        bit.style.cssText = 'pointer-events:none;position:absolute;z-index:3;top:50%;left:50%;font-size:1.5rem;color:var(--lg-dyn-role-' +
          (i % 2 ? 'accent' : 'brand_primary') + ')';
        host.appendChild(bit);
        var angle = i * Math.PI / 7;
        if (bit.animate) bit.animate([{transform:'scale(.3)'}, {transform:'translate(' +
          Math.round(Math.cos(angle) * 75) + 'px,' + Math.round(Math.sin(angle) * 75) + 'px)', opacity:0}], {duration:800,fill:'forwards'});
        window.setTimeout(function (item) { if (item.parentNode) item.parentNode.removeChild(item); }, 850, bit);
      }
    });
    host.appendChild(cover);
    if (canvas) {
      paintTicket();
      if (text) text.style.transform = 'translateY(-' + host.clientHeight / 8 + 'px)';
    }
    drawnCovers.set(host, { key: key, cover: cover, position: position });
  }

  window.__LG_INSPECTOR__.on('populate', drawScratchCanvas);
  // Redraw after an edit made in an inspector panel, once the panel's own handler has run (the event bubbles here
  // last). A 'changes' subscriber would switch the engine to collecting every widget on each input (engine.ts:1079).
  ['input', 'change', 'click'].forEach(function (type) {
    document.addEventListener(type, function (event) {
      var target = event.target;
      if (target && target.closest && target.closest('[data-insp-entry]')) drawScratchCanvas();
    });
  });
`;
