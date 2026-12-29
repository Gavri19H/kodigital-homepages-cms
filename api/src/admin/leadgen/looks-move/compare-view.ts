// S9-m2 (CONTRACT §8 F5; §6 rule 4 "No silent engine switch"): the "both ways" compare of "Move to the new engine".
// Before an editor moves an older-engine funnel, every card the funnel serves is drawn by the older engine and by the
// newer engine side by side; only then is the move button offered, and it moves only after a plain confirm, sending
// the token of the comparison that was shown (looks-move/route.ts refuses a funnel that changed since, with 409).
// Nothing is written before the confirm: the view only reads (the compare route, GET /sections/:id) and draws
// (POST /sections/preview with draw-api §7's engine override, which only draws and is never stored).
// Drawing matches the Studio preview (studio/preview.ts): the same request body builder, the reply's css + html put
// into a srcdoc iframe with sandbox="allow-same-origin" and no scripts. The operator's remaining.json supplies the
// picture differences locally, independently of the first-paint comparison.
// S9-m3: once both frames of a card have loaded, the card says "Identical" or lists its differences element by element
// (compare-diff.ts). A card whose frames do not load within LOOKS_MOVE_COMPARE_TIMEOUT_MS says it could not be
// compared and, like a card that failed to draw, keeps the move button hidden.
// Browser code, embedded into the panel notice (panel.ts) as a function expression; text goes in with textContent only.
import { embedFn } from "../embed-fn";
import { previewRequestBody } from "../studio/preview";
import { LOOKS_MOVE_COMPARE_FAILED, LOOKS_MOVE_COMPARE_TIMEOUT_MS, LOOKS_MOVE_IDENTICAL, looksMoveDiffScript } from "./compare-diff";

export const LOOKS_MOVE_OLDER_LABEL = "Older engine";
export const LOOKS_MOVE_NEWER_LABEL = "Newer engine";
export const LOOKS_MOVE_CONFIRM_BUTTON = "Move this funnel to the new engine";
export const LOOKS_MOVE_MOVED_TEXT = "Moved. This funnel now uses the new engine.";
export const LOOKS_MOVE_COMPARE_AGAIN = "Compare again";
export const LOOKS_MOVE_RELOAD = "Reload the page to change looks";

/** function (host, funnelId, onMoved): draws the compare into host (cleared first). Calling it again compares again. */
export const looksMoveCompareScript = `function looksMoveCompare(host, funnelId, onMoved) {
  var api = '/api/admin/leadgen';
  var buildBody = ${embedFn(previewRequestBody)};
  var diffDocs = ${looksMoveDiffScript};
  var id = String(funnelId == null ? '' : funnelId);
  var older = ${JSON.stringify(LOOKS_MOVE_OLDER_LABEL)}, newer = ${JSON.stringify(LOOKS_MOVE_NEWER_LABEL)};
  var pendingPicture = 'Picture difference: not measured yet';
  var run = (host.__lgCompareRun || 0) + 1;
  host.__lgCompareRun = run;
  function current() { return host.__lgCompareRun === run; }
  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) { node.setAttribute(name, attrs[name]); });
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function read(res) {
    return res.text().then(function (text) {
      var body = null;
      try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
      return { ok: res.ok, status: res.status, body: body };
    });
  }
  function request(method, path, body) {
    var init = { method: method, credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    return fetch(api + path, init).then(read);
  }
  function failText(reply, fallback) {
    return reply && reply.body && typeof reply.body.error === 'string' ? reply.body.error
      : fallback + (reply ? ' (HTTP ' + reply.status + ')' : '');
  }
  function againButton(area) {
    var again = el('button', { type: 'button', 'data-lg-looks-compare-again': '' }, ${JSON.stringify(LOOKS_MOVE_COMPARE_AGAIN)});
    again.addEventListener('click', function () { looksMoveCompare(host, id, onMoved); });
    area.appendChild(again);
  }
  // Validate the whole report before replacing any slots. A settled picture can cover several sections.
  function readPictures(text) {
    var report = JSON.parse(text), bySection = Object.create(null);
    if (!report || !Array.isArray(report.cards)) throw new Error('Missing cards');
    report.cards.forEach(function (card) {
      if (!card || !Array.isArray(card.sections) || (card.width !== 390 && card.width !== 1280) ||
          (card.pixelPct !== null && (!Number.isFinite(card.pixelPct) || card.pixelPct < 0 || card.pixelPct > 100))) {
        throw new Error('Invalid picture difference');
      }
      card.sections.forEach(function (section) {
        if (typeof section !== 'string' || !section) throw new Error('Invalid section');
        if (card.pixelPct === null) return;
        if (!bySection[section]) bySection[section] = {};
        bySection[section][card.width] = card.pixelPct;
      });
    });
    return bySection;
  }
  var moveButton, picturesReady = false, moving = false;
  function showPictures(bySection) {
    picturesReady = true;
    cardsBox.querySelectorAll('[data-lg-looks-compare-card]').forEach(function (row) {
      var values = bySection[row.getAttribute('data-lg-looks-compare-card')], parts = [];
      [390, 1280].forEach(function (width) {
        if (values && values[width] !== undefined) parts.push(values[width] + ' % at ' + width);
      });
      if (parts.length !== 2) picturesReady = false;
      row.querySelector('[data-lg-looks-compare-picture-diff]').textContent =
        parts.length ? 'Picture difference: ' + parts.join(', ') : pendingPicture;
    });
    if (moveButton) moveButton.disabled = moving || !picturesReady;
  }
  function pictureInput() {
    var label = el('label', {}, 'Load picture differences from remaining.json ');
    var input = el('input', { type: 'file', accept: '.json,application/json', 'data-lg-looks-compare-picture-file': '' });
    var error = el('p', { role: 'alert', 'data-lg-looks-compare-picture-error': '', style: 'margin:4px 0' });
    label.appendChild(input);
    cardsBox.appendChild(label);
    cardsBox.appendChild(error);
    input.addEventListener('change', function () {
      var file = input.files[0];
      error.textContent = '';
      picturesReady = false;
      if (moveButton) moveButton.disabled = true;
      if (!file) { showPictures(Object.create(null)); return; }
      var reader = new FileReader();
      function failed() {
        if (current() && input.files[0] === file) error.textContent = 'Could not read remaining.json. Choose a valid file from the copy tool.';
      }
      reader.onerror = failed;
      reader.onload = function () {
        if (!current() || input.files[0] !== file) return;
        var bySection;
        try { bySection = readPictures(reader.result); } catch (e) { failed(); return; }
        showPictures(bySection);
      };
      reader.readAsText(file);
    });
  }
  // One card: a heading and two labelled frames, older engine left, newer engine right.
  function cardRow(card, index) {
    var node = el('section', { 'data-lg-looks-compare-card': String(card.section_public_id),
      style: 'margin:0 0 16px;border-top:1px solid #ddd;padding-top:8px' });
    node.appendChild(el('h4', { style: 'margin:0 0 8px' }, 'Card ' + (index + 1) + ' · ' + (card.section_name || card.section_public_id)));
    var row = el('div', { style: 'display:flex;flex-wrap:wrap;gap:12px' });
    var frames = {};
    [['classic', older], ['dyn', newer]].forEach(function (pair) {
      var side = el('figure', { 'data-lg-looks-compare-engine': pair[0], style: 'margin:0' });
      side.appendChild(el('figcaption', { style: 'font-weight:600;margin:0 0 4px' }, pair[1]));
      var frame = el('iframe', { sandbox: 'allow-same-origin', title: pair[1] + ' · ' + (card.section_name || card.section_public_id),
        style: 'width:390px;max-width:100%;height:640px;border:1px solid #ccc;background:#fff' });
      side.appendChild(frame);
      row.appendChild(side);
      frames[pair[0]] = frame;
    });
    var note = el('p', { role: 'status', style: 'margin:4px 0 0' });
    var diff = el('div', { 'data-lg-looks-compare-diff': '', style: 'margin:4px 0 0' });
    node.appendChild(row);
    node.appendChild(note);
    node.appendChild(el('p', { 'data-lg-looks-compare-picture-diff': '', style: 'margin:4px 0 0' }, pendingPicture));
    node.appendChild(diff);
    return { node: node, frames: frames, note: note, diff: diff };
  }
  function previewBody(sectionId, section) {
    var body = buildBody({ content: section.content_json, viewport: 'mobile', designOverrides: section.design_overrides_json,
      funnelPublicId: id });
    var timing = section.continue_timing, dyn = section.dyn;
    if (section.display_mode === 'popup' || timing || (dyn && dyn.continue_timing) ||
        /"(conditional|button_look|button_action|stick|answer_toast|hidden_typing|Checkout|Visual|Rating|InPageProgress)"/.test(body.content_json)) {
      body.studio_preview = true;
      if (timing) body.continue_timing = timing;
      if (dyn) body.dyn = dyn;
    }
    body.section_public_id = sectionId;
    body.headline = section.headline_text;
    body.subheadline = section.subheadline_text;
    body.continue_mode = section.continue_mode;
    body.design_overrides = section.design_overrides_json;
    if (section.display_mode === 'popup') body.display_mode = 'popup';
    return body;
  }
  // Resolves with the frame's document on the first load after its srcdoc is set.
  function loaded(frame) {
    return new Promise(function (resolve) {
      frame.addEventListener('load', function onLoad() {
        frame.removeEventListener('load', onLoad);
        resolve(frame.contentDocument);
      });
    });
  }
  // Draws both frames; resolves with { done } once both are drawn, done being the card's compare (rejected if it
  // cannot be compared). The promise is wrapped so the draw does not wait for the compare.
  function drawCard(sectionId, row) {
    var docs = {};
    return request('GET', '/sections/' + encodeURIComponent(sectionId)).then(function (reply) {
      if (!reply.ok || !reply.body) throw new Error(failText(reply, 'This card could not be read'));
      var body = previewBody(sectionId, reply.body);
      return Promise.all(['classic', 'dyn'].map(function (engine) {
        return request('POST', '/sections/preview', Object.assign({}, body, { engine: engine })).then(function (drawn) {
          var preview = drawn.body && drawn.body.preview;
          if (!drawn.ok || !preview || typeof preview.html !== 'string') throw new Error(failText(drawn, 'This card could not be drawn'));
          if (!current()) return;
          docs[engine] = loaded(row.frames[engine]);
          row.frames[engine].setAttribute('srcdoc', '<!doctype html><html><head><meta charset="utf-8">' +
            '<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;overflow-wrap:anywhere}</style><style>' +
            (preview.css || '') + '</style></head><body>' + preview.html + '</body></html>');
        });
      }));
    }).then(function () {
      if (!current()) return null;
      return { done: compareCard(row, docs) };
    });
  }
  function compareCard(row, docs) {
    var failed = ${JSON.stringify(LOOKS_MOVE_COMPARE_FAILED)};
    row.diff.textContent = 'Comparing…';
    var timer;
    var timeout = new Promise(function (resolve, reject) {
      timer = setTimeout(function () { reject(new Error(failed)); }, ${LOOKS_MOVE_COMPARE_TIMEOUT_MS});
    });
    return Promise.race([Promise.all([docs.classic, docs.dyn]), timeout]).then(function (pair) {
      clearTimeout(timer);
      if (!current()) return;
      if (!pair[0] || !pair[1]) throw new Error(failed);
      var result;
      try { result = diffDocs(pair[0], pair[1]); } catch (e) { throw new Error(failed); }
      row.diff.textContent = '';
      if (result.identical) {
        row.diff.appendChild(el('p', { 'data-lg-looks-compare-identical': '', style: 'margin:0;font-weight:600' },
          ${JSON.stringify(LOOKS_MOVE_IDENTICAL)}));
        return;
      }
      var list = el('ul', { 'data-lg-looks-compare-differences': '', style: 'margin:0;padding-left:20px;font-size:13px' });
      result.lines.forEach(function (line) { list.appendChild(el('li', {}, line)); });
      row.diff.appendChild(list);
    }, function (error) {
      clearTimeout(timer);
      throw error;
    }).catch(function (error) {
      if (current()) row.diff.textContent = failed;
      throw error;
    });
  }
  function confirmStep(area, shownToken) {
    var move = el('button', { type: 'button', 'data-lg-looks-move-confirm': '' }, ${JSON.stringify(LOOKS_MOVE_CONFIRM_BUTTON)});
    var result = el('p', { role: 'status', 'data-lg-looks-move-result': '' });
    moveButton = move;
    move.disabled = !picturesReady;
    move.addEventListener('click', function () {
      if (!current() || moving || !picturesReady) return;
      return window.__studio.messages.confirmStep({ title: 'Move to the new engine?', body: 'Live pages will use the new engine.', confirm: 'Move', cancel: 'Cancel' }).then(function (yes) {
        if (!yes || !current() || moving || !picturesReady) return;
        moving = move.disabled = true;
        result.textContent = 'Moving…';
        return request('POST', '/dyn/looks-move/' + encodeURIComponent(id), { token: shownToken }).then(function (reply) {
          if (reply.ok) {
            move.hidden = true;
            var all = reply.body && reply.body.versions;
            result.textContent = all ? "Moved. All " + all + " versions of this funnel now use the new engine." : ${JSON.stringify(LOOKS_MOVE_MOVED_TEXT)};
            var reload = el('button', { type: 'button', 'data-lg-looks-move-reload': '' }, ${JSON.stringify(LOOKS_MOVE_RELOAD)});
            reload.addEventListener('click', function () { window.location.reload(); });
            area.appendChild(reload);
            if (typeof onMoved === 'function') onMoved();
            return;
          }
          result.textContent = failText(reply, 'The move failed');
          if (reply.status === 409) move.hidden = true;
          else { moving = false; move.disabled = !picturesReady; }
        }).catch(function (error) {
          result.textContent = (error && error.message) || 'The move failed.';
          moving = false;
          move.disabled = !picturesReady;
        });
      });
    });
    area.appendChild(move);
    area.appendChild(result);
  }
  host.textContent = '';
  var status = el('p', { role: 'status', 'data-lg-looks-compare-status': '' }, 'Loading the comparison…');
  var cardsBox = el('div', { 'data-lg-looks-compare-cards': '' });
  var area = el('div', { 'data-lg-looks-compare-end': '', style: 'display:flex;flex-wrap:wrap;align-items:center;gap:8px' });
  host.appendChild(status);
  host.appendChild(cardsBox);
  host.appendChild(area);
  request('GET', '/dyn/looks-move/' + encodeURIComponent(id) + '/compare').then(function (reply) {
    if (!current()) return;
    var body = reply.body;
    if (!reply.ok || !body || typeof body.token !== 'string' || !Array.isArray(body.cards)) {
      throw new Error(failText(reply, 'The comparison could not be loaded'));
    }
    var cards = body.cards, failed = 0, uncompared = 0, compares = [], chain = Promise.resolve();
    status.textContent = 'Drawing ' + cards.length + ' card' + (cards.length === 1 ? '' : 's') + ' in both engines…';
    pictureInput();
    cards.forEach(function (card, index) {
      var row = cardRow(card, index);
      cardsBox.appendChild(row.node);
      if (index === cards.length - 1 && body.pictures) showPictures(readPictures(JSON.stringify(body.pictures)));
      chain = chain.then(function () {
        if (!current()) return;
        return drawCard(card.section_public_id, row).then(function (compared) {
          // The next card is drawn while this one loads and compares; the move waits for every comparison.
          if (compared) compares.push(compared.done.catch(function () { uncompared++; }));
        }, function (error) {
          failed++;
          row.note.textContent = (error && error.message) || 'This card could not be drawn.';
        });
      });
    });
    return chain.then(function () { return Promise.all(compares); }).then(function () {
      if (!current()) return;
      if (failed) {
        status.textContent = failed + ' of ' + cards.length + ' cards could not be drawn, so the funnel cannot be moved yet.';
        againButton(area);
        return;
      }
      if (uncompared) {
        status.textContent = uncompared + ' of ' + cards.length + ' cards could not be compared, so the funnel cannot be moved yet.';
        againButton(area);
        return;
      }
      status.textContent = 'Every card this funnel shows is drawn in both engines (' + cards.length +
        '). Check them, then move.';
      confirmStep(area, body.token);
      againButton(area);
    });
  }).catch(function (error) {
    if (!current()) return;
    status.textContent = (error && error.message) || 'The comparison could not be loaded.';
    againButton(area);
  });
}`;
