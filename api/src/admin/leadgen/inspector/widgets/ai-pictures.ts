import { escapeHtml } from "../../../templates/layout";
import { cycleChoicesPath } from "../../dynamic/l6/inspector-formats";
import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";

export const WIDGET_ID = "ai-pictures";
const perAnswerControl = "part-picture/content/picture-for-each-answer";
// The part's table binding owns this path independently of the answer-row and crop controls.
export const picturePerAnswerBinding = {
  kind: "widget", widget: WIDGET_ID, covers: [perAnswerControl], owns: ["props.dyn.picture.per_answer"],
} as const;

const cropHtml = `<p class="form-help" role="status" data-picture-summary>No picture selected.</p>
  <div class="form-label">Crop to the box</div>
  <div role="group" aria-label="Crop to the box">
    <button type="button" class="btn btn-sm btn-outline" data-crop-to="face">Keep the face in frame</button>
    <button type="button" class="btn btn-sm btn-outline" data-crop-to="centre">Centre</button>
    <button type="button" class="btn btn-sm btn-outline" data-crop-to="top">Top</button>
    <span data-crop-custom hidden>Custom (kept)</span>
  </div>
  <button type="button" class="btn btn-sm btn-secondary" data-crop-hand>Crop by hand</button>
  <p class="form-help" data-crop-reason hidden>Cropping is set on a Picture part.</p>
  <div data-focus-editor hidden>
    <p class="form-help">Click or drag the focus point, or use the arrow keys to move it by 5%.</p>
    <button type="button" data-focus-surface aria-label="Picture focus point"
      style="position:relative;display:block;max-width:100%;padding:0;border:0;touch-action:none;cursor:crosshair">
      <img alt="" draggable="false" style="display:block;max-width:100%;max-height:45vh;width:auto;height:auto">
      <span aria-hidden="true" data-focus-marker style="position:absolute;pointer-events:none;width:1rem;height:1rem;border:2px solid white;box-shadow:0 0 0 2px black;border-radius:50%;transform:translate(-50%,-50%)"></span>
    </button>
    <output data-focus-coordinates></output>
    <button type="button" class="btn btn-sm btn-primary" data-focus-done>Done</button>
    <button type="button" class="btn btn-sm btn-outline" data-focus-cancel>Cancel</button>
  </div>
  <div class="form-label">Checks</div>
  <ul aria-label="Checks">
    <li>Smaller than its box — <span data-picture-check="smaller_than_box">Size unknown</span></li>
    <li>Over 10 MB — <span data-picture-check="upload">Size unknown</span></li>
    <li>First screen over 400 KB — <span data-picture-check="first_screen_heavy">Size unknown</span></li>
    <li>Wider than its box — never: shrinks to fit</li>
  </ul>`;

const bulkPicturesHtml = `<div data-picture-upload hidden>
    <label class="form-label" data-picture-question hidden>Question
      <select class="form-select" data-entry-list aria-label="Question"></select>
    </label>
    <div class="form-label" data-picture-upload-caption>Upload several</div>
    <button type="button" class="btn btn-sm btn-secondary" data-picture-choose>Choose pictures…</button>
    <button type="button" class="btn btn-sm btn-outline" data-picture-drop>Drop a set here</button>
    <input type="file" accept="image/*" multiple aria-label="Choose pictures…" hidden>
  </div>
  <div data-picture-matches hidden>
    <table class="table" aria-label="Match pictures to answers">
      <caption class="form-label">Match pictures to answers</caption>
      <thead><tr><th scope="col">Picture</th><th scope="col">Answer</th></tr></thead><tbody></tbody>
    </table>
    <template><tr><td><img class="lg-choice-thumb" alt="" hidden> <span></span>
      <div class="form-help" role="status"></div></td><td><select class="form-select"></select></td></tr></template>
    <button type="button" class="btn btn-sm btn-primary" data-picture-use disabled>Use these</button>
    <button type="button" class="btn btn-sm btn-outline" data-picture-cancel hidden>Cancel</button>
    <p class="form-help" role="status" data-picture-status></p>
  </div>`;

export function renderAiPictures(aiImageAvailable = false): string {
  const entry = CATALOGUE.find(item => item.id === "fn-ai-pictures")!;
  const contents: Record<string, string> = {
    Create: `<label class="form-label" for="lg-media-ai-prompt">Describe the picture once</label>
      <textarea class="form-input" id="lg-media-ai-prompt" rows="3" maxlength="1000" placeholder="Describe the image to generate…"${aiImageAvailable ? "" : " disabled"}></textarea>
      <div class="form-label">How many</div>
      <div role="group" aria-label="How many">
        <button type="button" class="btn btn-sm btn-outline" data-ai-one>One picture</button>
        <button type="button" class="btn btn-sm btn-outline" data-ai-many>One for each answer (0)</button>
      </div>
      <label class="form-label" for="lg-ai-variation">What changes between them</label>
      <select class="form-input" id="lg-ai-variation" data-ai-variation></select>
      <div class="lg-media-grid" data-ai-examples aria-hidden="true"></div>
      <div class="form-label">Style (the CMS AI image presets)</div>
      <div role="group" aria-label="Style">
        <span data-ai-presets></span>
        <button type="button" class="btn btn-sm btn-outline" data-ai-match aria-describedby="lg-ai-match-note" disabled>Match this funnel’s pictures</button>
      </div>
      <p class="form-help" id="lg-ai-match-note">Matching existing funnel pictures is unavailable.</p>
      <p class="form-help" data-ai-style-status role="status"></p>
      <label class="form-label" for="lg-ai-size">Shape and size</label>
      <select class="form-select" id="lg-ai-size">
        <option value="square">Square, 1024 × 1024</option><option value="4_3">4:3</option>
        <option value="16_9">16:9</option><option value="tall_3_4">Tall 3:4</option>
      </select>
      <label class="form-label" for="lg-ai-background">Background</label>
      <select class="form-select" id="lg-ai-background">
        <option value="keep">Keep</option><option value="remove">Remove (cut-out)</option>
      </select>
      <div data-ai-site-field hidden>
        <label class="form-label" for="lg-ai-site">Site for the monthly AI quota</label>
        <select class="form-input" id="lg-ai-site"><option value="">Choose a site</option></select>
      </div>
      <div class="form-label">Cost</div>
      <p class="form-help" role="status" data-ai-cost></p>
      <button type="button" class="btn btn-sm btn-outline" data-ai-setup-retry hidden>Try again</button>
      <button type="button" class="btn btn-sm btn-primary" id="lg-media-ai-generate" disabled>Create picture</button>
      <button type="button" class="btn btn-sm btn-outline" data-ai-cancel>Cancel</button>`,
    Results: `<div class="form-label">Created</div>
      <p class="form-help" data-ai-empty>No pictures to review.</p>
      <div class="lg-media-grid" data-ai-tiles></div>
      <div data-ai-review hidden>
        <button type="button" class="btn btn-sm btn-primary" data-ai-use-all>Use all</button>
        <button type="button" class="btn btn-sm btn-secondary" data-ai-use>Use this one</button>
        <button type="button" class="btn btn-sm btn-secondary" data-ai-redo>Redo this one</button>
        <button type="button" class="btn btn-sm btn-secondary" data-ai-replace-upload>Upload my own</button>
        <button type="button" class="btn btn-sm btn-secondary" data-ai-replace-library>Pick from the library</button>
        <label class="form-label" for="lg-ai-change">Change only this picture</label>
        <textarea class="form-input" id="lg-ai-change" data-ai-change rows="2" maxlength="200" placeholder="Optional, e.g. grey beard, same vest"></textarea>
        <p class="form-help" data-ai-redo-cost></p>
        <button type="button" class="btn btn-sm btn-outline" data-ai-cancel hidden>Cancel</button>
        <p class="form-help">Nothing on the page changes until you click Use.</p>
      </div>`,
    "Size and crop": cropHtml,
    "Upload and library": `<div class="form-label">Add a picture</div>
      <div class="studio-pair" role="group" aria-label="Add a picture">
        <button type="button" class="btn btn-sm btn-secondary" data-ai-upload title="Upload an image">Upload</button>
        <button type="button" class="btn btn-sm btn-secondary" data-picture-library title="Choose from the Media library">Library</button>
        <button type="button" class="btn btn-sm btn-secondary" data-ai-create${aiImageAvailable ? "" : " disabled"}>Create with AI</button>
      </div>
      <input type="file" id="lg-media-upload-file" accept="image/*" multiple aria-label="Upload pictures" hidden>
      <span class="form-help" data-library-drop>Drop pictures here</span>
      <p class="form-help">One file you add here goes straight into the setting you came from.</p>
      <ul aria-label="Upload results" aria-live="polite" data-library-uploads></ul>
      <label class="form-label" for="lg-picture-search">Search the library (same search as the CMS Media page)</label>
      <input class="form-input" type="search" id="lg-picture-search" placeholder="Name or description">
      <div class="form-label">Library</div>
      <div class="lg-media-grid" id="lg-media-picker-grid" role="list" aria-label="Library"></div>
      <div data-library-pages hidden>
        <button type="button" class="btn btn-sm btn-outline" data-library-prev>Previous</button>
        <span data-library-range></span>
        <button type="button" class="btn btn-sm btn-outline" data-library-next>Next</button>
      </div>
      ${bulkPicturesHtml}`,
  };
  const tabs = entry.tabs.map((tab, i) =>
    `<button type="button" class="studio-tab${i === 0 ? " active" : ""}" id="lg-pictures-tab-${i}" role="tab" aria-controls="lg-pictures-panel-${i}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${escapeHtml(tab)}</button>`
  );
  const panels = entry.tabs.map((tab, i) =>
    `<section role="tabpanel" id="lg-pictures-panel-${i}" aria-labelledby="lg-pictures-tab-${i}"${i === 0 ? "" : " hidden"}>${contents[tab]}</section>`
  );
  return `<div class="studio-tabs" role="tablist" aria-label="Pictures">${tabs.join("")}</div>
    ${panels.join("")}
    <p class="form-help" id="lg-pictures-unavailable" data-ai-unavailable${aiImageAvailable ? " hidden" : ""}>The CMS AI image service is not connected.</p>
    <span class="form-help" id="lg-media-picker-status" role="status"></span>`;
}

const bulkPicturesScript = String.raw`
  function pictureChoiceIndex(choice, originalList, answers, list) {
    var index = list.indexOf(choice);
    if (index >= 0 || list === originalList || list.some(function (c) { return answers.indexOf(c) >= 0; })) return index;
    // Studio rebuilt the entire list. Only a unique saved identity can
    // reconnect a review row, especially after a duplicate value was removed.
    function same(c) { return c.value === choice.value && (!choice.analytics_id || c.analytics_id === choice.analytics_id); }
    return answers.filter(same).length === 1 && list.filter(same).length === 1 ? list.findIndex(same) : -1;
  }

  function matchPicturesToAnswers(files, answers) {
    function name(value) {
      // The catalogue spells the “56+” picture “56plus.jpg”.
      return String(value == null ? '' : value).toLowerCase().replace(/\+/g, 'plus')
        .replace(/[\s_\u2010-\u2015\u2212-]+/g, ' ').trim();
    }
    var names = Object.create(null), claims = [], next = 0;
    answers.forEach(function (answer, index) {
      [name(answer.label), name(answer.value)].forEach(function (key) {
        if (!key) return;
        var found = names[key] || (names[key] = []);
        if (found.indexOf(index) < 0) found.push(index);
      });
    });
    // Reserve all filename claims first, including contested ones. An unnamed
    // file must not take a later file's answer, or resolve a tie by accident.
    var candidates = Array.prototype.map.call(files, function (file) {
      var found = names[name(file.name.replace(/\.[^.]*$/, ''))] || [];
      found.forEach(function (index) { claims[index] = (claims[index] || 0) + 1; });
      return found;
    });
    return candidates.map(function (found, i) {
      var index = -1;
      if (found.length === 1 && claims[found[0]] === 1) index = found[0];
      if (!found.length) {
        while (next < answers.length && claims[next]) next++;
        if (next < answers.length) index = next++;
      }
      return { file: files[i], answerValue: index < 0 ? null : answers[index].value,
        answerIndex: index, tied: found.length > 0 && index < 0 };
    });
  }

  function uploadSeveral(files, onEach) {
    // Same multipart field and response as Studio uploadMediaFile (ui-section-studio.ts:16514–16531).
    return Array.prototype.reduce.call(files, function (previous, file, index) {
      return previous.then(function () {
        var data = new FormData();
        data.append('file', file);
        return fetch('/api/admin/media/upload', { method: 'POST', credentials: 'same-origin', body: data });
      }).then(function (response) {
        return response.json().then(function (body) {
          if (response.ok && body.item && body.item.storage_key) return { ok: true, item: body.item };
          return { ok: false, error: body.error || 'Upload failed.' };
        });
      }).catch(function () { return { ok: false, error: 'Upload failed: network error.' }; })
        .then(function (result) { onEach(result, index); });
    }, Promise.resolve());
  }

  // A section being built outside a funnel can use choices above the Picture
  // in its own draft. Keep the id alias used by l1/answer-key.ts:48–56.
  function sectionPictureQuestions(nodes, picture, savedRef) {
    var earlier = [];
    function visit(parts) {
      return parts.some(function (node) {
        if (node.question_id === picture.question_id) return true;
        if (node.internal_field && (node.choices && node.choices.length || node.type === 'TwoButtonYesNo')) earlier.push(node);
        return node.children && visit(node.children);
      });
    }
    if (!visit(nodes)) return Promise.resolve([]);
    return Promise.all(earlier.map(function (node) {
      var props = node.props || {}, id = node.question_id || '', safe = id.replace(/[^A-Za-z0-9_-]/gu, '_');
      var primary = node.question_key && 'answer:' + node.question_key;
      var alias = 'answer:q_' + safe;
      var choices = node.choices && node.choices.length ? node.choices : [
        { label: props.yesLabel || 'Yes', value: true }, { label: props.noLabel || 'No', value: false }
      ];
      function question(idRef) {
        return { id: savedRef === idRef ? idRef : primary || idRef, label: props.label || node.internal_field, choices: choices };
      }
      if (safe === id) return question(alias);
      if (primary && savedRef.indexOf(alias + '_') !== 0) return question(primary);
      return crypto.subtle.digest('SHA-1', new TextEncoder().encode(id)).then(function (digest) {
        var prefix = Array.from(new Uint8Array(digest, 0, 3), function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
        return question(alias + '_' + prefix);
      });
    }));
  }
  function pictureQuestions(picture, quote, savedRef) {
    var model = inspector.studio.state();
    var editor = document.querySelector('[data-insp-quote-id]'), frame = document.querySelector('[data-frame-pick-quote]');
    quote = quote || editor && editor.getAttribute('data-insp-quote-id') || frame && frame.value;
    if (!quote || !model.public_id) return sectionPictureQuestions(model.content.components, picture, savedRef);
    var query = 'quote_id=' + encodeURIComponent(quote);
    var scope = query + '&section_id=' + encodeURIComponent(model.public_id) + '&before=' + encodeURIComponent(picture.question_id);
    // The variable picker scopes earlier questions. Its condition-choices route
    // supplies the authored labels and values, including the question's id alias.
    return Promise.all([readPictureJson('/api/admin/leadgen/dyn/variables?' + scope),
      readPictureJson('/api/admin/leadgen/dyn/${cycleChoicesPath}?' + query)]).then(function (data) {
      var group = data[0].groups.find(function (group) { return group.group === 'Answers'; });
      var questions = (group ? group.items : []).map(function (item) {
        return { id: item.id, label: item.label, choices: data[1].choices[item.id] || [] };
      }).filter(function (item) { return item.choices.length; });
      if (!savedRef || !data[1].choices[savedRef] || questions.some(function (q) { return q.id === savedRef; })) return questions;
      // A saved id-based pick survives the question receiving an analytics name.
      return readPictureJson('/api/admin/leadgen/dyn/l1/variables?answer_refs=1&' + query).then(function (refs) {
        var items = refs.groups[0].items, saved = items.find(function (item) { return item.id === savedRef; });
        var current = saved && questions.find(function (q) {
          return items.some(function (item) { return item.id === q.id && item.questionId === saved.questionId; });
        });
        if (current) current.id = savedRef;
        return questions;
      });
    });
  }
  function mergeAnswerPictures(stored, picked) {
    var rows = (stored || []).slice();
    picked.forEach(function (row) {
      var index = rows.findIndex(function (old) { return old.answer === row.answer && String(old.value) === String(row.value); });
      if (index < 0) rows.push(row);
      else rows[index] = row;
    });
    return rows;
  }

  var bulkPicked = new WeakMap(), pickedAnswerRows = new WeakMap();
  function mountBulkPictures(slot, upload, matches, controlId) {
    var input = upload.querySelector('input'), drop = upload.querySelector('[data-picture-drop]');
    var choose = upload.querySelector('[data-picture-choose]'), use = matches.querySelector('[data-picture-use]');
    var body = matches.querySelector('tbody'), template = matches.querySelector('template').content.querySelector('tr');
    var status = matches.querySelector('[data-picture-status]'), batch;
    var cancel = matches.querySelector('[data-picture-cancel]'), questionLabel = upload.querySelector('[data-picture-question]');
    var selectQuestion = questionLabel.querySelector('select'), source, questions = [];
    var heads = matches.querySelectorAll('th'), caption = matches.querySelector('caption');
    function isPicture() { return slot.bulkOwner && slot.bulkOwner.type === 'ImageBlock'; }
    function choices() { return isPicture() ? source && source.choices : slot.bulkOwner && slot.bulkOwner.choices; }
    function savedRows() { return mergeAnswerPictures(savedPicture(slot.bulkOwner).per_answer, pickedAnswerRows.get(slot.bulkTarget) || []); }

    function enabled() {
      var uploading = batch && batch.pending > 0;
      var list = choices();
      choose.disabled = drop.disabled = !list || !list.length || !!uploading;
      use.disabled = !batch || uploading || !batch.rows.some(function (row) { return row.item && row.answerIndex >= 0; });
      cancel.hidden = !batch;
    }
    function paint(row) {
      row.select.value = String(row.answerIndex);
      row.select.disabled = !row.item;
      var outcome = row.libraryResult ? '' : row.error || (row.item ? 'Uploaded · ' + row.item.size_bytes + ' bytes' : 'Uploading…');
      row.message.setAttribute('role', row.error ? 'alert' : 'status');
      row.message.textContent = row.tied && !row.error ? (outcome ? outcome + ' · ' : '') + 'More than one match. Choose an answer.' : outcome;
    }
    function option(select, index, label) {
      var el = document.createElement('option');
      el.value = String(index);
      el.textContent = label;
      select.appendChild(el);
    }
    function draw(current, row) {
      var el = template.cloneNode(true);
      el.querySelector('span').textContent = row.file.name;
      row.message = el.querySelector('[role="status"]');
      row.select = el.querySelector('select');
      row.select.setAttribute('aria-label', 'Answer for ' + row.file.name);
      option(row.select, -1, 'Unmatched');
      current.labels.forEach(function (label, i) { option(row.select, i, label); });
      row.select.addEventListener('change', function () {
        var index = Number(row.select.value);
        var other = index < 0 ? null : current.rows.find(function (r) { return r !== row && r.answerIndex === index; });
        if (other) {
          other.answerIndex = row.answerIndex;
          other.tied = false;
          paint(other);
          status.setAttribute('role', 'status');
          status.textContent = 'Match changed for ' + other.file.name + '.';
        } else status.textContent = '';
        row.answerIndex = index;
        row.tied = false;
        paint(row);
        enabled();
      });
      row.preview = el.querySelector('img');
      if (isPicture()) el.appendChild(el.children[0]);
      paint(row);
      body.appendChild(el);
    }
    function beginReview(files, libraryResult) {
      if (choose.disabled || !slot.bulkOwner || !files || !files.length) return;
      files = Array.prototype.slice.call(files);
      var list = choices(), answers = list.slice();
      var labels = answers.map(function (answer) { return answer.label || String(answer.value); });
      var current = { list: list, answers: answers, rows: matchPicturesToAnswers(files, answers), pending: files.length,
        labels: labels.map(function (label, i) {
          return labels.indexOf(label) === labels.lastIndexOf(label) ? label : label + ' (' + answers[i].value + ', row ' + (i + 1) + ')';
        }) };
      batch = current;
      body.textContent = status.textContent = '';
      current.rows.forEach(function (row) { row.libraryResult = libraryResult; draw(current, row); });
      enabled();
      return function (result, index) {
        if (batch !== current) return;
        var row = current.rows[index];
        if (result.ok && /^image\//.test(result.item.mime_type)) {
          row.item = result.item;
          row.preview.setAttribute('src', mediaSrc(row.item.storage_key));
          row.preview.hidden = false;
        } else {
          row.error = result.error || 'Choose an image file.';
          row.answerIndex = -1;
        }
        current.pending--;
        paint(row);
        enabled();
      };
    }
    function start(files) {
      var receive = beginReview(files, false);
      if (!receive) return;
      uploadSeveral(files, receive).then(function () {
        var library = slot.refreshPictureLibrary ? slot : dialog;
        if (library && library.refreshPictureLibrary) library.refreshPictureLibrary(false);
      });
    }
    slot.reviewLibraryFiles = function (files) {
      if (files.length < 2 || !slot.bulkOwner || slot.bulkOwner.type !== 'ImageCardAnswerGrid') return;
      // A detached AI replacement input addresses a single tile in Results.
      var target = typeof mediaPickTarget !== 'undefined' && mediaPickTarget;
      if (target && target.input && !target.input.closest('[data-choice-row]')) return;
      return beginReview(files, true);
    };
    function chooseFiles() { input.value = ''; input.click(); }
    choose.addEventListener('click', chooseFiles);
    drop.addEventListener('click', chooseFiles);
    drop.addEventListener('dragover', function (event) { event.preventDefault(); });
    drop.addEventListener('drop', function (event) {
      event.preventDefault();
      event.stopPropagation();
      start(event.dataTransfer.files);
    });
    input.addEventListener('change', function () { start(input.files); });
    // These controls edit the review. Only Use these touches the part binding.
    [upload, matches].forEach(function (el) {
      ['input', 'change'].forEach(function (type) { el.addEventListener(type, function (event) { event.stopPropagation(); }); });
    });
    function resetReview() {
      batch = null;
      body.textContent = status.textContent = input.value = '';
      if (isPicture()) savedRows().forEach(function (row) {
        var tr = document.createElement('tr'), answer = document.createElement('td'), cell = document.createElement('td');
        var choice = source && source.choices.find(function (c) { return String(c.value) === String(row.value); });
        answer.textContent = choice ? choice.label : String(row.value) + (source ? ' · Custom (kept)' : '');
        var image = document.createElement('img');
        image.className = 'lg-choice-thumb';
        image.setAttribute('src', mediaSrc(row.media));
        image.setAttribute('alt', row.alt);
        cell.appendChild(image);
        tr.appendChild(answer);
        tr.appendChild(cell);
        body.appendChild(tr);
      });
      enabled();
    }
    cancel.addEventListener('click', resetReview);
    selectQuestion.addEventListener('change', function () {
      source = questions.find(function (q) { return q.id === selectQuestion.value; });
      resetReview();
    });
    slot.setBulkOwner = function (record, quote, changesWithAnswer) {
      var picture = record && record.type === 'ImageBlock' &&
        (changesWithAnswer === undefined ? savedPicture(record).picture_changes === true : changesWithAnswer);
      var owner = picture || (record && record.type === 'ImageCardAnswerGrid' && Array.isArray(record.choices)) ? record : null;
      upload.hidden = matches.hidden = !owner;
      if (slot.bulkOwner === owner && slot.bulkQuote === quote) { enabled(); return; }
      slot.bulkOwner = owner;
      slot.bulkQuote = quote;
      // A bound table may be populated with the binder's draft. The shared
      // dialog uses the live node. Both collect the same confirmed picks.
      slot.bulkTarget = picture && inspector.studio ? inspector.studio.selected() : owner;
      source = null;
      questions = [];
      questionLabel.hidden = !picture;
      heads[0].textContent = picture ? 'Answer' : 'Picture';
      heads[1].textContent = picture ? 'Picture' : 'Answer';
      caption.textContent = picture ? 'Picture for each answer' : 'Match pictures to answers';
      matches.querySelector('table').setAttribute('aria-label', caption.textContent);
      resetReview();
      if (!picture) return;
      var rows = savedRows(), ref = rows.length ? rows[0].answer : '';
      selectQuestion.textContent = '';
      option(selectQuestion, '', 'Choose a question');
      selectQuestion.disabled = true;
      status.setAttribute('role', 'status');
      status.textContent = 'Loading answers…';
      var request = slot.questionRequest = pictureQuestions(owner, quote, ref);
      request.then(function (items) {
        if (slot.bulkOwner !== owner || slot.questionRequest !== request) return;
        questions = items;
        items.forEach(function (q) { option(selectQuestion, q.id, q.label); });
        source = items.find(function (q) { return q.id === ref; });
        if (ref && !source) option(selectQuestion, ref, 'Custom (kept)');
        selectQuestion.value = ref;
        selectQuestion.disabled = !!ref;
        resetReview();
        if (ref && !source) { status.setAttribute('role', 'alert'); status.textContent = 'The referenced question is unavailable.'; }
        else if (!items.length) { status.setAttribute('role', 'status'); status.textContent = 'Choose an earlier question with answer choices.'; }
      }).catch(function () {
        if (slot.bulkOwner === owner && slot.questionRequest === request) { status.setAttribute('role', 'alert'); status.textContent = 'Could not load the answer choices.'; }
      });
    };
    use.addEventListener('click', function () {
      if (use.disabled || !batch) return;
      var owner = slot.bulkOwner, answers = batch.answers;
      var rows = batch.rows.filter(function (row) { return row.item && row.answerIndex >= 0; });
      var list = choices();
      var targets = rows.map(function (row) { return pictureChoiceIndex(answers[row.answerIndex], batch.list, answers, list); });
      if (slot.bulkTarget !== inspector.studio.selected() || !slot.bulkTarget ||
          slot.bulkTarget.question_id !== owner.question_id || targets.indexOf(-1) >= 0) {
        status.setAttribute('role', 'alert');
        status.textContent = 'The answers changed. Clear or change the missing match before using these pictures.';
        return;
      }
      if (isPicture()) {
        var picked = rows.map(function (row, i) {
          var answer = list[targets[i]];
          return { answer: source.id, value: answer.value, media: row.item.storage_key, alt: String(answer.label || answer.value) };
        });
        var next = mergeAnswerPictures(savedRows(), picked);
        // K6b-10 (l2/media.ts:169–203) is one question, up to 50 distinct
        // values, with a 1–200 character description for every library picture.
        if (next.length > 50 || next.some(function (row) { return row.answer !== source.id; }) ||
            new Set(picked.map(function (row) { return String(row.value); })).size !== picked.length ||
            picked.some(function (row) { return !row.alt.trim() || Array.from(row.alt).length > 200; })) {
          status.setAttribute('role', 'alert');
          status.textContent = 'Use up to 50 distinct answers from one question with labels of 1 to 200 characters.';
          return;
        }
        pickedAnswerRows.set(slot.bulkTarget, mergeAnswerPictures(pickedAnswerRows.get(slot.bulkTarget), picked));
        if (slot === dialog) savedPicture(owner).per_answer = next;
        selectQuestion.disabled = true;
        resetReview();
        if (inspector.onInput) inspector.onInput(controlId || '${perAnswerControl}');
        if (slot === dialog) {
          inspector.studio.afterModelChange();
          slot.querySelector('#lg-media-picker-close').click();
        }
        return;
      }
      var changed = false;
      rows.forEach(function (row, i) {
        var choice = owner.choices[targets[i]], key = row.item.storage_key;
        // Studio applyMediaPick (ui-section-studio.ts:16505–16511). Apply the
        // same key and alt fallback, with one Studio undo step for the set.
        var fillAlt = !choice.image_alt || trimStr(choice.image_alt) === '';
        if (choice.imageMediaId === key && !fillAlt) return;
        var picked = bulkPicked.get(choice) || {};
        if (choice.imageMediaId !== key) {
          choice.imageMediaId = key;
          picked.imageMediaId = true;
        }
        if (fillAlt) {
          choice.image_alt = choice.label || key;
          picked.image_alt = true;
        }
        bulkPicked.set(choice, picked);
        changed = true;
      });
      var bound = observedSlot && observedSlot.pictureRow;
      var id = controlId || (slot === dialog && bound && bound.controlId);
      if (changed) {
        if (id) inspector.onInput(id);
        inspector.studio.afterModelChange();
        renderChoiceEditor(owner);
      }
      use.disabled = true;
      cancel.hidden = true;
      status.setAttribute('role', 'status');
      status.textContent = 'Pictures applied.';
      if (slot === dialog) slot.querySelector('#lg-media-picker-close').click();
    });
  }
`;

const pictureLibraryScript = String.raw`
  function readPictureJson(url) {
    return Promise.resolve().then(function () {
      return fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    }).then(function (response) {
      if (!response.ok) throw new Error('Media request failed');
      return response.json();
    });
  }
  function pictureSiteQuery(site) { return site ? 'site_id=' + encodeURIComponent(site) : ''; }

  function mountPictureLibrary(slot) {
    var search = slot.querySelector('#lg-picture-search'), grid = slot.querySelector('#lg-media-picker-grid');
    var pages = slot.querySelector('[data-library-pages]'), previous = slot.querySelector('[data-library-prev]');
    var next = slot.querySelector('[data-library-next]'), range = slot.querySelector('[data-library-range]');
    var status = slot.querySelector('#lg-media-picker-status'), limit = 24;
    var session, shown = [], page = 0, counts = new Map(), pending = 0;
    var file = slot.querySelector('#lg-media-upload-file'), upload = slot.querySelector('[data-ai-upload]');
    var drop = slot.querySelector('[data-library-drop]'), results = slot.querySelector('[data-library-uploads]');
    var singleTarget;

    function visible() { return session && slot.pictureTab === 3 && !slot.classList.contains('lg-hidden'); }
    function readCounts() {
      if (!visible()) return;
      shown.forEach(function (row) {
        var id = row.item.id;
        if (!Number.isInteger(id) || id < 1) return;
        var key = session.site + '/' + id;
        if (counts.has(key)) {
          var count = counts.get(key);
          if (typeof count === 'number') row.count.textContent = ' — used in ' + count + (count === 1 ? ' place' : ' places');
          return;
        }
        if (pending >= limit) return;
        pending++;
        counts.set(key, null); // In flight or failed. A repaint never retries it.
        var site = pictureSiteQuery(session.site);
        readPictureJson('/api/admin/media/' + id + (site ? '?' + site : '')).then(function (data) {
          if (Number.isSafeInteger(data.used_in) && data.used_in >= 0) counts.set(key, data.used_in);
        }).catch(function () {}).then(function () { pending--; readCounts(); });
      });
    }
    function render() {
      if (!visible() || !session.items) return;
      // CMS Media templates/media.ts:499–508 searches the lowercased filename only.
      var needle = search.value.toLowerCase();
      var items = session.items.filter(function (item) {
        return !needle || (item.filename || '').toLowerCase().indexOf(needle) !== -1;
      });
      var start = page * limit;
      grid.textContent = '';
      shown = items.slice(start, start + limit).map(function (item) {
        var row = document.createElement('div'), button = document.createElement('button');
        var image = document.createElement(session.kind === 'video' ? 'video' : 'img');
        var caption = document.createElement('span'), count = document.createElement('span');
        row.setAttribute('role', 'listitem');
        button.type = 'button';
        button.className = 'lg-media-item';
        button.setAttribute('data-media-pick', item.storage_key); // Studio delegates this pick to applyMediaPick.
        image.setAttribute('src', mediaSrc(item.storage_key));
        if (session.kind === 'video') {
          // Its first picture stands still; pointing at the tile or reaching it by keyboard plays it.
          image.muted = image.loop = image.playsInline = true;
          image.preload = 'metadata';
          image.style.cssText = 'max-width:100%;height:64px;object-fit:contain';
          var play = function () { var started = image.play(); if (started) started.catch(function () { /* The still picture stays. */ }); };
          var stop = function () { image.pause(); };
          button.addEventListener('mouseenter', play);
          button.addEventListener('focus', play);
          button.addEventListener('mouseleave', stop);
          button.addEventListener('blur', stop);
        } else image.setAttribute('alt', '');
        caption.textContent = item.filename || item.storage_key;
        caption.appendChild(count);
        button.appendChild(image);
        button.appendChild(caption);
        row.appendChild(button);
        grid.appendChild(row);
        return { item: item, count: count };
      });
      pages.hidden = items.length <= limit;
      previous.disabled = page === 0;
      next.disabled = start + limit >= items.length;
      range.textContent = items.length ? (start + 1) + '–' + Math.min(start + limit, items.length) + ' of ' + items.length : '';
      status.textContent = items.length ? '' : (needle ? 'No matching ' : 'No ') +
        (session.kind === 'video' ? 'videos' : 'pictures') + (needle ? '.' : ' in the library.');
      readCounts();
    }
    function load() {
      if (!visible()) return;
      if (session.items) { render(); return; }
      if (session.loading) return;
      var current = session, site = pictureSiteQuery(current.site);
      status.setAttribute('role', 'status');
      status.textContent = 'Loading…';
      var request = current.loading = readPictureJson('/api/admin/media' + (site ? '?' + site : ''));
      return request.then(function (body) {
        if (current !== session || current.loading !== request) return;
        current.items = body.media.filter(function (item) {
          return item && item.storage_key && (item.mime_type || 'image/').indexOf(current.kind + '/') === 0;
        });
        render();
      }).catch(function () {
        if (current === session && current.loading === request && visible()) { status.setAttribute('role', 'alert'); status.textContent = 'Could not load the Media library.'; }
      }).then(function () { if (current.loading === request) current.loading = null; });
    }
    slot.refreshPictureLibrary = function (showResults) {
      if (!session || (!showResults && !session.items && !session.loading)) return;
      // Invalidate an older list read without interrupting any new uploads.
      // A hidden tab loads the fresh list when it becomes visible again.
      session.items = session.loading = null;
      page = 0;
      return load();
    };
    // One picture added inside the window, by Upload or by a drop, is for the setting the window was opened from, as a
    // pick from the library is. Kept for the library only, Save would store nothing. named: the button already named it.
    function addFiles(files, named) {
      if (!session || !files || !files.length) return;
      if (session.uploading) { status.textContent = 'Wait for the upload to finish, then add the next file.'; return; }
      var current = session, list = Array.prototype.slice.call(files), added;
      var target = named || (typeof mediaPickTarget !== 'undefined' && mediaPickTarget);
      var kind = target && target.kind || 'image';
      var receive = slot.reviewLibraryFiles(list);
      current.uploading = upload.disabled = drop.disabled = true;
      results.textContent = '';
      var lines = list.map(function (picture) {
        var line = document.createElement('li');
        line.textContent = picture.name + ' — Uploading…';
        results.appendChild(line);
        return line;
      });
      uploadSeveral(list, function (result, index) {
        if (current !== session) return;
        var bytes = result.ok && Number.isFinite(result.item.size_bytes) ? ' · ' + result.item.size_bytes + ' bytes' : '';
        lines[index].textContent = list[index].name + ' — ' + (result.ok ? 'Uploaded' + bytes : result.error);
        if (receive) receive(result, index);
        // The file box offers only the setting's own kind, but a drop brings any file the library takes.
        var fits = result.ok && (result.item.mime_type || kind + '/').indexOf(kind + '/') === 0;
        if (result.ok && !receive && target) {
          if (!fits) lines[index].textContent += '. It stays in the library: this setting needs a ' + (kind === 'video' ? 'video.' : 'picture.');
          // The list below shows pictures only.
          else if (list.length > 1) lines[index].textContent += kind === 'video' ? '. Add one video at a time.' : '. Choose one of them below.';
        }
        // Upload on an answer row, or Upload my own on one AI tile, already names
        // a destination. A single explicit pick retains Studio's applyMediaPick semantics.
        if (fits && list.length === 1 && target && !named) added = result.item.storage_key;
        if (fits && list.length === 1 && named && named === mediaPickTarget) {
          inspector.studio.applyMediaPick(result.item.storage_key);
          // FIX-X8 (C-30 "Sizes are checked and pictures are cropped to their box"): the uploaded picture is now the
          // row's picture. Show its stored size against its box and its crop, as for a picture already in place.
          if (slot.showPictureChecks) slot.showPictureChecks(target);
        }
      }).then(function () {
        var listed = slot.refreshPictureLibrary(current === session);
        // A list that doesn't answer must not keep the picture from its setting.
        return typeof setTimeout === 'function' ? Promise.race([listed, new Promise(function (go) { setTimeout(go, 3000); })]) : listed;
      }).then(function () {
        // The library shows it first; then it is picked, which closes the window.
        if (added && current === session && target === mediaPickTarget) inspector.studio.applyMediaPick(added);
      }).catch(function () {
        if (current === session) { status.setAttribute('role', 'alert'); status.textContent = 'The file is in the library, but it could not be put into the setting. ' + (kind === 'video' ? 'Add it again.' : 'Choose it below.'); }
      }).then(function () {
        // Not earlier: a second upload would take the first one's place without a word.
        if (current === session) current.uploading = upload.disabled = drop.disabled = false;
      });
    }
    slot.chooseLibraryFiles = function (forTarget) {
      if (upload.disabled) return;
      singleTarget = forTarget && typeof mediaPickTarget !== 'undefined' && mediaPickTarget;
      file.value = '';
      file.click();
    };
    upload.addEventListener('click', function () { slot.chooseLibraryFiles(false); });

    drop.addEventListener('dragover', function (event) { event.preventDefault(); });
    drop.addEventListener('drop', function (event) {
      event.preventDefault();
      event.stopPropagation();
      addFiles(event.dataTransfer.files);
    });
    file.addEventListener('input', function (event) { event.stopPropagation(); });
    file.addEventListener('change', function (event) {
      event.stopPropagation();
      addFiles(file.files, singleTarget);
      singleTarget = null;
    });
    slot.resetPictureLibrary = function (site) {
      // Studio installs its single-file change listener after this widget mounts.
      // The V2 dialog owns this input when opened (ui-section-studio.ts:18618).
      if (typeof uploadMediaFile === 'function') file.removeEventListener('change', uploadMediaFile);
      results.textContent = '';
      singleTarget = null;
      var kind = typeof mediaPickTarget !== 'undefined' && mediaPickTarget && mediaPickTarget.kind === 'video' ? 'video' : 'image';
      file.setAttribute('accept', kind + '/*');
      upload.disabled = drop.disabled = false;
      session = site === null ? null : { site: site, kind: kind };
      page = 0;
      shown = [];
      grid.textContent = search.value = '';
      pages.hidden = true;
    };
    slot.loadPictureLibrary = load;
    slot.querySelector('[data-picture-library]').addEventListener('click', load);
    search.addEventListener('input', function (event) { event.stopPropagation(); page = 0; load(); });
    search.addEventListener('change', function (event) { event.stopPropagation(); });
    previous.addEventListener('click', function () { if (page) { page--; render(); } });
    next.addEventListener('click', function () { if (!next.disabled) { page++; render(); } });
  }
`;

const pictureCropScript = String.raw`
  function savedPicture(node) { return node && node.props && node.props.dyn && node.props.dyn.picture || {}; }
  function writePictureCrop(node, edit) {
    var props = node.props || (node.props = {});
    var dyn = props.dyn || (props.dyn = {});
    var picture = dyn.picture || (dyn.picture = {});
    if (edit.mode) {
      picture.crop_to = edit.mode;
    } else {
      // Committing a hand crop replaces a selected preset. Keep the rectangle.
      delete picture.crop_to;
      var crop = picture.crop || (picture.crop = {});
      crop.focus = { x: edit.focus.x, y: edit.focus.y };
    }
  }

  function measurePictureBox(frame, node, row, key) {
    var doc;
    try { doc = frame && frame.contentDocument; } catch (e) { doc = null; }
    var host = doc && node && Array.prototype.find.call(doc.querySelectorAll('[data-component-type][data-question-id]'), function (el) {
      return el.getAttribute('data-question-id') === node.question_id;
    });
    if (!host) return null;
    var screen = host.closest('[data-lg-section][data-lg-index]');
    var firstScreen = screen ? screen.getAttribute('data-lg-index') === '0' : null;
    if (row >= 0) host = host.querySelectorAll('[data-lg-choice]')[row];
    var img = host && Array.prototype.find.call(host.querySelectorAll('img'), function (el) {
      var src = el.getAttribute('src'), url = mediaSrc(key);
      return src === url || src === url.replace(/\s/g, encodeURIComponent);
    });
    var element = node && node.type === 'ImageBlock' && node.props && node.props.source !== 'auto_logo' ? host : img;
    var rect = element && element.getBoundingClientRect();
    return { width: rect ? Math.round(rect.width) : 0, height: rect ? Math.round(rect.height) : 0, firstScreen: firstScreen };
  }

  function selectedPictureBox(node, row, key) {
    // FIX-X8: with the new inspector the section canvas frame can be hidden while the funnel preview beside the panel
    // draws the screen; measure the picture's box in whichever of the two draws it.
    var frames = [document.getElementById('lg-studio-canvas-frame'), document.querySelector('iframe.studio-preview-canvas')];
    var firstScreen = null;
    for (var i = 0; i < frames.length; i++) {
      var measured = measurePictureBox(frames[i], node, row, key);
      if (measured && measured.firstScreen !== null && firstScreen === null) firstScreen = measured.firstScreen;
      if (measured && measured.width > 0 && measured.height > 0) return measured;
    }
    var size = node && node.design_overrides && node.design_overrides.size || {};
    var width = (node && node.layout && node.layout.width || size.width || {}).custom_px;
    var height = (size.height || {}).custom_px;
    return { width: width || 0, height: height || 0, firstScreen: firstScreen };
  }

  function mountPictureCrop(slot) {
    function field(selector) { return slot.querySelector(selector); }
    var summary = field('[data-picture-summary]'), chips = slot.querySelectorAll('[data-crop-to]');
    var hand = field('[data-crop-hand]'), editor = field('[data-focus-editor]'), surface = field('[data-focus-surface]');
    var marker = field('[data-focus-marker]'), image = surface.querySelector('img'), done = field('[data-focus-done]');
    var context, draft, pointer;

    function paintChoices() {
      var picture = savedPicture(context && context.node);
      var edit = slot.cropEdit;
      var mode = edit ? edit.mode : picture.crop_to;
      var manual = edit ? edit.focus : !mode && picture.crop && picture.crop.focus;
      var known = false;
      Array.prototype.forEach.call(chips, function (chip) {
        if (chip.getAttribute('data-crop-to') === mode) known = true;
        var pressed = !manual && chip.getAttribute('data-crop-to') === (mode === undefined ? 'face' : mode);
        chip.disabled = !context || !context.editable;
        chip.setAttribute('aria-pressed', String(pressed));
        chip.className = 'btn btn-sm ' + (pressed ? 'btn-primary' : 'btn-outline');
      });
      hand.disabled = !context || !context.editable;
      hand.setAttribute('aria-pressed', String(!!manual));
      field('[data-crop-custom]').hidden = mode === undefined || known;
      var reason = field('[data-crop-reason]');
      var isPicture = context && context.node && context.node.type === 'ImageBlock';
      reason.hidden = !context || (isPicture && (!context.key || context.editable));
      reason.textContent = isPicture ? 'Choose a library picture to crop it.' : 'Cropping is set on a Picture part.';
    }
    function closeFocus() {
      draft = pointer = null;
      editor.hidden = true;
    }
    function commit(edit) {
      if (!context || !context.editable || (inspector.studio && inspector.studio.selected() !== context.node)) return;
      var picture = savedPicture(context.node);
      var prior = slot.cropEdit;
      var mode = prior ? prior.mode : picture.crop_to;
      var focus = prior ? prior.focus : picture.crop && picture.crop.focus;
      if (edit.mode ? edit.mode === mode : !mode && focus && focus.x === edit.focus.x && focus.y === edit.focus.y) return;
      slot.cropEdit = edit;
      if (slot === dialog && inspector.studio) {
        writePictureCrop(context.node, edit);
        if (inspector.studio.afterModelChange) inspector.studio.afterModelChange();
      }
      if (slot.pictureControl && inspector.onInput) inspector.onInput(slot.pictureControl);
      paintChoices();
    }
    Array.prototype.forEach.call(chips, function (chip) {
      chip.addEventListener('click', function () { closeFocus(); commit({ mode: chip.getAttribute('data-crop-to') }); });
    });
    function position(x, y) {
      draft.x = Math.round(Math.max(0, Math.min(1, x)) * 1000) / 1000;
      draft.y = Math.round(Math.max(0, Math.min(1, y)) * 1000) / 1000;
      marker.style.left = Math.round(draft.x * 100) + '%';
      marker.style.top = Math.round(draft.y * 100) + '%';
      field('[data-focus-coordinates]').textContent = marker.style.left + ' across, ' + marker.style.top + ' down';
    }
    hand.addEventListener('click', function () {
      if (hand.disabled) return;
      var picture = savedPicture(context.node), mode = slot.cropEdit ? slot.cropEdit.mode : picture.crop_to;
      var point = !mode && (slot.cropEdit && slot.cropEdit.focus || picture.crop && picture.crop.focus);
      draft = { moved: false };
      position(point ? point.x : 0.5, point ? point.y : mode === 'top' ? 0 : 0.5);
      image.setAttribute('src', mediaSrc(context.key));
      editor.hidden = false;
      surface.focus();
    });
    function move(event) {
      if (!draft || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      var rect = image.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      position((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
      draft.moved = true;
    }
    surface.addEventListener('pointerdown', function (event) {
      pointer = event.pointerId;
      if (surface.setPointerCapture) surface.setPointerCapture(pointer);
      move(event);
    });
    surface.addEventListener('pointermove', function (event) { if (pointer != null && event.pointerId === pointer) move(event); });
    surface.addEventListener('pointerup', function () { pointer = null; });
    surface.addEventListener('pointercancel', function () { pointer = null; });
    surface.addEventListener('click', function (event) { if (event.detail !== 0) move(event); });
    surface.addEventListener('keydown', function (event) {
      var steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (event.key === 'Escape') { event.preventDefault(); closeFocus(); hand.focus(); return; }
      if (!draft || !Object.prototype.hasOwnProperty.call(steps, event.key)) return;
      event.preventDefault();
      position(draft.x + steps[event.key][0] * 0.05, draft.y + steps[event.key][1] * 0.05);
      draft.moved = true;
    });
    done.addEventListener('click', function () {
      if (draft && draft.moved) commit({ focus: { x: draft.x, y: draft.y } });
      closeFocus();
      hand.focus();
    });
    field('[data-focus-cancel]').addEventListener('click', function () { closeFocus(); hand.focus(); });

    slot.closePictureCrop = function () {
      closeFocus();
      context = null; // Discard late reads, but keep the committed edit for collect.
    };
    slot.resetPictureCrop = function (node, row, target, site) {
      closeFocus();
      slot.cropEdit = null;
      var props = node && node.props || {}, choice = node && node.choices && node.choices[row];
      var pictureRef = props.source === 'auto_logo' ? props.logoUrl : props.logoMediaId;
      var ref = target && target.input ? target.input.value : choice ? choice.imageMediaId : pictureRef;
      if (!ref && target && target.input && target.input.id === 'lg-imageblock-media') ref = pictureRef;
      var key = typeof ref === 'string' ? ref.trim().replace(/^\/media\//, '') : '';
      if (key === '__pending__') key = '';
      var local = !!key && !/^(?:\/|[a-z][a-z0-9+.-]*:)/i.test(key);
      context = { node: node, key: key, row: row, site: site, local: local,
        editable: local && node && node.type === 'ImageBlock' && (!target || !target.input ||
          target.input.id === 'lg-imageblock-media' || ref === pictureRef ||
          // FIX-X8: the panel's own Picture row (a new upload is its picture before the part is collected).
          !!(target.input.hasAttribute && target.input.hasAttribute('data-insp-media-key') &&
            target.input.closest('[data-insp-entry="part-picture"]'))) };
      slot.cropRecord = node;
      paintChoices();
      summary.textContent = key ? 'Picture size unknown.' : 'No picture selected.';
      Array.prototype.forEach.call(slot.querySelectorAll('[data-picture-check]'), function (el) { el.textContent = 'Size unknown'; });
    };
    slot.loadPictureChecks = function () {
      if (!context || !context.local || context.loading) return;
      var current = context, box = selectedPictureBox(current.node, current.row, current.key);
      // A standalone Section can be reused in several positions. In that
      // context report what its actual bytes mean if it is on the first screen.
      var first = box.firstScreen;
      var query = 'storage_key=' + encodeURIComponent(current.key) + '&box_width=' + box.width +
        '&box_scale=' + (current.row >= 0 ? 2 : 1) + '&first_screen=' + (first === false ? '0' : '1');
      var site = pictureSiteQuery(current.site);
      current.loading = true;
      readPictureJson('/api/admin/media/by-key?' + query + (site ? '&' + site : '')).then(function (data) {
        if (context !== current) return;
        var item = data.item, measured = item.width > 0 && item.height > 0;
        var findings = data.checks || [];
        function result(code, text, fallback) {
          var finding = findings.find(function (f) { return f.code === code; });
          var el = field('[data-picture-check="' + code + '"]');
          el.textContent = finding ? text : fallback;
          el.title = finding ? finding.message : '';
        }
        summary.textContent = '1 picture, ' + (measured ? item.width + ' × ' + item.height + ' px' : 'dimensions unknown') +
          '. Stored size ' + item.size_bytes + ' bytes.' + (box.width && box.height ? ' Box ' + box.width + ' × ' + box.height + ' px.' : '') +
          ' Served at today’s responsive picture widths (up to twice the box).';
        result('smaller_than_box', 'warning', measured && box.width ? 'OK' : 'Size unknown');
        result('first_screen_heavy', first === null ? 'warning if used on the first screen' : 'warning',
          first === false ? 'Not on the first screen' : measured ? 'OK' : 'Size unknown');
        field('[data-picture-check="upload"]').textContent = item.size_bytes > data.upload_limit ? 'refused' : 'OK';
      }).catch(function () {
        if (context === current) summary.textContent = 'Stored size unavailable for this picture.';
      }).then(function () { current.loading = false; });
    };
  }
`;

const pictureReviewScript = String.raw`
  function mountPictureReview(slot, available, show, prompt, generate) {
    function field(selector) { return slot.querySelector(selector); }
    var one = field('[data-ai-one]'), many = field('[data-ai-many]');
    var variation = field('[data-ai-variation]'), presets = field('[data-ai-presets]');
    var styleStatus = field('[data-ai-style-status]'), siteSelect = field('#lg-ai-site');
    var cost = field('[data-ai-cost]'), retry = field('[data-ai-setup-retry]');
    var tiles = field('[data-ai-tiles]'), change = field('[data-ai-change]');
    var useAll = field('[data-ai-use-all]'), useOne = field('[data-ai-use]'), redo = field('[data-ai-redo]');
    var file = field('#lg-media-upload-file'), library = field('[data-picture-library]');
    var status = field('#lg-media-picker-status'), grid = field('#lg-media-picker-grid');
    var cancelButtons = slot.querySelectorAll('[data-ai-cancel]');
    var form, review, internalOpen = false;

    function option(select, value, label) {
      var el = document.createElement('option');
      el.value = value;
      el.textContent = label;
      select.appendChild(el);
    }
    function button(label, onClick) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn btn-sm btn-outline';
      el.textContent = label;
      el.addEventListener('click', onClick);
      return el;
    }
    function pressed(el, active) {
      el.setAttribute('aria-pressed', String(active));
      el.className = 'btn btn-sm ' + (active ? 'btn-primary' : 'btn-outline');
    }
    function request(url, body) {
      var init = { credentials: 'same-origin', headers: { Accept: 'application/json' } };
      if (body) {
        init.method = 'POST';
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return Promise.resolve(fetch(url, init)).then(function (response) {
        return response.json().then(function (data) {
          if (!response.ok) {
            var error = new Error(data.error || 'The request failed.');
            error.quota = data.quota;
            throw error;
          }
          return data;
        });
      });
    }
    function reason(error, fallback) {
      return String(error && error.message || fallback).replace(/\s+/g, ' ').trim();
    }
    function newSetId() {
      return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() :
        'pictures-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    }
    function count() { return form.many ? form.choices.length : 1; }
    function label(choice, i) {
      return String(choice && (choice.label || choice.value) || 'Picture ' + (i + 1));
    }
    function variant(choice, i) {
      return variation.value === 'value' && choice && choice.value ? String(choice.value) : label(choice, i);
    }
    function quantity(n) { return n + (n === 1 ? ' picture' : ' pictures'); }
    function costLine(n, quota) {
      return quantity(n) + (quota ? ' · ' + quota.used + ' of ' + quota.limit + ' this month (site quota)' : '');
    }
    function updateCreate() {
      generate.disabled = !available || !prompt.value.trim() || !form || !form.target || !form.site || !form.style ||
        !form.estimate || !!(review && review.busy);
      retry.hidden = !(form && (form.costError || form.styleError || form.siteError));
    }
    function loadStyles(current) {
      if (current.requestedStyles) return;
      current.requestedStyles = true;
      styleStatus.setAttribute('role', 'status');
      styleStatus.textContent = 'Loading image presets…';
      function page(number) {
        return request('/api/admin/ai/presets?category=image&active_only=true&per_page=200&page=' + number)
          .then(function (data) {
            if (form !== current) return;
            data.items.forEach(function (preset) {
              var chip = button(preset.name || preset.slug, function () {
                current.style = preset.id;
                Array.prototype.forEach.call(presets.children, function (el) { pressed(el, el === chip); });
                updateCreate();
              });
              presets.appendChild(chip);
              if (!current.style) current.style = preset.id;
              pressed(chip, current.style === preset.id);
            });
            if (number < data.pagination.total_pages) return page(number + 1);
            current.styleError = !current.style;
            styleStatus.setAttribute('role', 'status');
            styleStatus.textContent = current.style ? '' : 'No active CMS image presets are available.';
            updateCreate();
          });
      }
      page(1).catch(function (err) {
        if (form !== current) return;
        presets.textContent = '';
        current.style = null;
        current.styleError = true;
        styleStatus.setAttribute('role', 'alert');
        styleStatus.textContent = 'Picture styles unavailable. Try again.';
        updateCreate();
      });
    }
    function loadSites(current) {
      if (current.site || current.requestedSites) return;
      current.requestedSites = true;
      field('[data-ai-site-field]').hidden = false;
      request('/api/admin/sites').then(function (data) {
        if (form !== current) return;
        data.resource.forEach(function (site) { option(siteSelect, site.id, site.name || site.id); });
        if (!data.resource.length) {
          current.siteError = true;
          status.setAttribute('role', 'alert');
          status.textContent = 'No CMS site is available for the monthly AI quota.';
          updateCreate();
        } else if (data.resource.length === 1) {
          siteSelect.value = data.resource[0].id;
          current.site = siteSelect.value;
          estimate();
        }
      }).catch(function (err) {
        if (form !== current) return;
        current.siteError = true;
        status.setAttribute('role', 'alert');
        status.textContent = reason(err, 'Could not load sites.');
        updateCreate();
      });
    }
    function estimate() {
      if (!form || !available || !prompt.value.trim()) { updateCreate(); return; }
      var current = form, n = count(), site = form.site, body = { estimate: true, count: n, site_id: site || null };
      // The plain estimate supports 1–12. Set preview returns the same cost for all 50.
      if (n > 12) {
        if (!site) {
          cost.setAttribute('role', 'status');
          cost.textContent = 'Choose a site to see its monthly AI quota.';
          current.costRequest = null;
          current.estimate = null;
          updateCreate();
          return;
        }
        body = { preview: true, site_id: site, presetId: current.style || null, set: { id: current.id, kind: 'answers', description: prompt.value.trim(),
          count: n, index: 0, variant: variant(current.choices[0], 0) } };
      }
      var last = current.costRequest;
      if (last && last.site_id === body.site_id && (last.count || last.set.count) === n && !current.costError) {
        updateCreate();
        return;
      }
      current.costRequest = body;
      current.estimate = null;
      current.costError = false;
      cost.setAttribute('role', 'status');
      cost.textContent = 'Checking cost…';
      updateCreate();
      request('/api/admin/ai/image', body).then(function (data) {
        if (form !== current || current.costRequest !== body) return;
        var result = body.preview ? data.cost : data.estimate;
        if (!result || result.pictures !== n || (site && !result.quota)) throw new Error('Cost is unavailable.');
        current.estimate = result;
        cost.setAttribute('role', 'status');
        cost.textContent = costLine(result.pictures, result.quota) + (result.quota_note ? ' · ' + result.quota_note : '');
        updateCreate();
      }).catch(function (err) {
        if (form !== current || current.costRequest !== body) return;
        current.costError = true;
        cost.setAttribute('role', 'alert');
        cost.textContent = reason(err, 'Could not check the cost.');
        updateCreate();
      });
    }
    function prepare() {
      field('[data-ai-examples]').hidden = !available || !!prompt.value.trim();
      if (form && available && prompt.value.trim()) {
        loadStyles(form);
        loadSites(form);
        estimate();
      } else {
        if (form) {
          form.estimate = form.costRequest = null;
          form.costError = false;
        }
        cost.setAttribute('role', 'status');
        cost.textContent = available ? 'Enter a description to check the cost.' : '';
        updateCreate();
      }
    }
    function howMany(all) {
      form.many = all;
      pressed(one, !all);
      pressed(many, all);
      variation.textContent = '';
      if (all) {
        option(variation, 'label', 'The answer: ' + form.choices.map(label).join(', '));
        if (form.choices.some(function (choice) { return choice.value && choice.value !== choice.label; })) {
          option(variation, 'value', 'The answer value: ' + form.choices.map(function (choice) { return choice.value; }).join(', '));
        }
      } else option(variation, 'label', 'One picture');
      variation.value = 'label';
      variation.disabled = !all;
      var examples = field('[data-ai-examples]');
      examples.textContent = '';
      var choices = all ? form.choices : [form.choices[form.row]];
      choices.forEach(function (choice, i) {
        var box = document.createElement('div');
        box.className = 'form-help';
        box.style.backgroundColor = 'var(--c-border)';
        box.style.padding = '12px';
        box.textContent = label(choice, i);
        examples.appendChild(box);
      });
      generate.textContent = count() === 1 ? 'Create picture' : 'Create ' + quantity(count());
      prepare();
    }

    // Reuse the Studio's real upload, library and apply handlers. A detached
    // input holds each replacement until Use targets the actual answer or input.
    function openTarget(target) {
      internalOpen = true;
      try { inspector.studio.openMediaPicker(target); } finally { internalOpen = false; }
    }
    function selectTile(index) {
      var group = review, tile = group.items[index];
      group.index = index;
      change.value = tile.change;
      var input = document.createElement('input');
      var target = { input: input, aiTile: true, onpick: function () {
        if (group !== review || group.index !== index) return;
        tile.key = input.value;
        tile.state = 'ready';
        tile.error = '';
        selectTile(index);
        status.textContent = '';
        show(1);
      } };
      openTarget(target);
      grid.textContent = '';
      paint();
    }
    function replace(index, upload) {
      selectTile(index);
      show(3);
      if (upload) slot.chooseLibraryFiles(true);
      else library.click();
    }
    function createTile(tile, index) {
      var wrap = document.createElement('div');
      wrap.setAttribute('data-ai-tile', String(index));
      var pick = button('', function () { selectTile(index); });
      var caption = document.createElement('span');
      caption.textContent = tile.label;
      pick.appendChild(caption);
      wrap.appendChild(pick);
      var message = document.createElement('p');
      message.className = 'form-help';
      message.setAttribute('role', 'status');
      wrap.appendChild(message);
      var again = button('Try again', function () { selectTile(index); redoTile(); });
      var upload = button('Upload my own', function () { replace(index, true); });
      wrap.appendChild(again);
      wrap.appendChild(upload);
      tiles.appendChild(wrap);
      return { pick: pick, message: message, again: again, upload: upload };
    }
    function paint() {
      var group = review;
      field('[data-ai-empty]').hidden = !!group;
      field('[data-ai-review]').hidden = !group;
      cancelButtons[1].hidden = !group || !group.busy;
      updateCreate();
      if (!group) return;
      group.items.forEach(function (tile, i) {
        var el = tile.el;
        pressed(el.pick, i === group.index);
        if (tile.key) {
          if (!el.img) {
            el.img = document.createElement('img');
            el.img.setAttribute('alt', '');
            el.img.setAttribute('width', '80');
            el.img.setAttribute('height', '80');
            el.pick.appendChild(el.img);
          }
          var src = mediaSrc(tile.key);
          if (el.img.getAttribute('src') !== src) el.img.setAttribute('src', src);
        }
        var waiting = tile.state === 'queued' || tile.state === 'creating';
        el.message.setAttribute('role', tile.state === 'error' ? 'alert' : 'status');
        el.message.textContent = waiting ? (tile.key ? 'Redoing…' : 'Creating…') :
          tile.state === 'cancelled' ? 'Cancelled' : tile.error;
        el.again.hidden = el.upload.hidden = tile.state !== 'error';
        el.again.disabled = group.busy;
      });
      var selected = group.items[group.index];
      useAll.textContent = 'Use all ' + group.items.length;
      useAll.hidden = group.items.length === 1;
      useAll.disabled = group.busy || !group.items.every(function (item) { return !!item.key; });
      useOne.disabled = group.busy || !selected.key;
      redo.disabled = group.busy;
      field('[data-ai-replace-upload]').disabled = field('[data-ai-replace-library]').disabled =
        selected.state === 'creating' || selected.state === 'queued';
      field('[data-ai-redo-cost]').textContent = 'Redo this one · ' + costLine(1, group.quota);
    }
    function generateTile(group, index) {
      var tile = group.items[index];
      tile.state = 'creating';
      tile.error = '';
      var set = { kind: 'answers', id: group.id, description: group.description,
        count: group.items.length, index: index, variant: tile.variant };
      if (tile.change) set.change = tile.change;
      paint();
      request('/api/admin/ai/image', { site_id: group.site, presetId: group.style, set: set, alt_text: tile.label,
        shape: group.shape, background: group.background })
        .then(function (data) {
          if (review !== group) return;
          if (!data.storage_key || !data.set || data.set.id !== group.id || data.set.index !== index ||
              data.set.variant !== tile.variant) throw new Error('The service did not return this picture.');
          group.quota = data.quota;
          if (tile.state === 'creating') {
            tile.key = data.storage_key;
            tile.state = 'ready';
          }
        }).catch(function (err) {
          if (review !== group) return;
          if (err.quota) group.quota = err.quota;
          if (tile.state !== 'creating') return;
          tile.error = reason(err, 'Image generation failed.');
          tile.state = 'error';
        }).then(function () {
          if (review !== group) return;
          var next = group.items.findIndex(function (item) { return item.state === 'queued'; });
          if (next !== -1) { generateTile(group, next); return; }
          group.busy = false;
          if (form.site === group.site && form.estimate) {
            form.estimate.quota = group.quota;
            cost.setAttribute('role', 'status');
            cost.textContent = costLine(count(), group.quota);
          }
          paint();
        });
    }
    function start() {
      if (generate.disabled || !form || !form.estimate || form.estimate.pictures !== count()) return;
      var choices = form.many ? form.choices : [form.choices[form.row]];
      review = { id: form.id, description: prompt.value.trim(), site: form.site, style: form.style,
        shape: field('#lg-ai-size').value, background: field('#lg-ai-background').value,
        quota: form.estimate.quota, busy: true, index: 0,
        items: choices.map(function (choice, i) {
          return { choice: choice, row: form.many ? i : form.row, label: label(choice, i), variant: variant(choice, i),
            key: '', change: '', error: '', state: 'queued' };
        }) };
      form.id = newSetId();
      tiles.textContent = '';
      review.items.forEach(function (tile, i) { tile.el = createTile(tile, i); });
      status.textContent = '';
      selectTile(form.many ? form.row : 0);
      show(1);
      review.items[review.index].el.pick.focus();
      generateTile(review, 0);
    }
    function redoTile() {
      if (!review || review.busy) return;
      review.busy = true;
      generateTile(review, review.index);
    }
    function cancel() {
      if (review && review.busy) {
        review.items.forEach(function (tile) { if (tile.state === 'queued') tile.state = 'cancelled'; });
        paint();
      } else {
        var close = field('#lg-media-picker-close');
        if (close) close.click();
      }
    }
    function use(items) {
      if (!review || review.busy) return;
      var boundSlot = observedSlot;
      var ref = form.qid && findRef(form.qid);
      var list = ref && ref.node.choices;
      var targets = items.map(function (tile) {
        if (!tile.key) return null;
        if (!tile.choice) {
          var selected = inspector.studio.selected();
          return form.target && form.target.input && (!form.qid || selected && selected.question_id === form.qid) ? form.target : null;
        }
        if (!list) return null;
        var index = pictureChoiceIndex(tile.choice, form.list, form.choices, list);
        return index < 0 ? null : { qid: form.qid, value: { index: index, value: list[index].value } };
      });
      if (targets.some(function (target) { return !target; })) {
        status.setAttribute('role', 'alert');
        status.textContent = 'The picture target changed. Reopen the picker for that answer.';
        return;
      }
      review = null;
      pendingPick = null;
      items.forEach(function (tile, i) {
        openTarget(targets[i]);
        if (boundSlot && boundSlot.pictureRow && boundSlot.pictureRow.choice === tile.choice) {
          boundSlot.pictureRow.list = list;
          boundSlot.pictureRow.choice = list[targets[i].value.index];
          observePick(boundSlot);
        }
        inspector.studio.applyMediaPick(tile.key);
      });
    }
    function reset(focus) {
      if (internalOpen) return;
      if (focus) {
        pendingPick = observedSlot = null;
        if (slot.pictureRow) observePick(slot);
      }
      var target = typeof mediaPickTarget !== 'undefined' && mediaPickTarget;
      var node = inspector.studio && inspector.studio.selected() || slot.pictureRecord;
      var row = -1;
      if (target && target.qid) {
        var ref = findRef(target.qid);
        node = ref && ref.node;
        row = choiceIndexOf(node, target.value);
      } else if (target && target.input) {
        var rowEl = target.input.closest('[data-choice-row]');
        if (rowEl) row = Array.prototype.indexOf.call(rowEl.parentNode.querySelectorAll('[data-choice-row]'), rowEl);
      } else if (slot.pictureRow) row = slot.pictureRow.row;
      var list = node && node.choices && node.choices[row] ? node.choices : [];
      if (focus) {
        slot.setBulkOwner(null);
        slot.setBulkOwner(list.length || (node && node.type === 'ImageBlock' && target && target.input) ? node : null);
      }
      var frameSite = document.querySelector('[data-frame-pick-site]');
      form = { id: newSetId(), target: target, list: list, choices: list.slice(), qid: node && node.question_id,
        row: row, site: frameSite && frameSite.value || '' };
      slot.resetPictureCrop(node, row, target, form.site);
      slot.resetPictureLibrary(form.site);
      review = null;
      field('#lg-ai-size').value = 'square';
      field('#lg-ai-background').value = 'keep';
      prompt.value = file.value = change.value = '';
      tiles.textContent = presets.textContent = status.textContent = grid.textContent = '';
      siteSelect.textContent = '';
      option(siteSelect, '', 'Choose a site');
      field('[data-ai-site-field]').hidden = true;
      styleStatus.setAttribute('role', 'status');
      styleStatus.textContent = available ? 'Enter a description to see the image presets.' : '';
      many.textContent = 'One for each answer (' + list.length + ')';
      many.disabled = !available || !list.length || list.length > 50;
      many.title = list.length > 50 ? 'The AI service supports up to 50 pictures per set.' : '';
      one.disabled = !available;
      howMany(!many.disabled && list.length > 1);
      show(0);
      paint();
      if (focus) (available ? prompt : field('[role="tab"]')).focus();
    }
    slot.openAiPictures = reset;
    field('[data-ai-match]').disabled = true;
    one.addEventListener('click', function () { howMany(false); });
    many.addEventListener('click', function () { howMany(true); });
    prompt.addEventListener('input', prepare);
    siteSelect.addEventListener('change', function () { form.site = siteSelect.value; estimate(); });
    retry.addEventListener('click', function () {
      if (form.styleError) { form.requestedStyles = form.styleError = false; }
      if (form.siteError) {
        form.requestedSites = form.siteError = false;
        status.textContent = '';
      }
      prepare();
    });
    generate.addEventListener('click', function (event) {
      // This widget owns generation in V2. Studio's older listener also checks
      // the button's disabled state, set synchronously when the queue starts.
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      start();
    });
    change.addEventListener('input', function () { if (review) review.items[review.index].change = change.value.trim(); });
    Array.prototype.forEach.call(cancelButtons, function (el) { el.addEventListener('click', cancel); });
    useAll.addEventListener('click', function () { use(review.items); });
    useOne.addEventListener('click', function () { use([review.items[review.index]]); });
    redo.addEventListener('click', redoTile);
    field('[data-ai-replace-upload]').addEventListener('click', function () { replace(review.index, true); });
    field('[data-ai-replace-library]').addEventListener('click', function () { replace(review.index, false); });
    var close = field('#lg-media-picker-close');
    if (close) close.addEventListener('click', function () {
      review = form = pendingPick = observedSlot = null;
      slot.resetPictureLibrary(null);
      slot.closePictureCrop();
      slot.setBulkOwner(null);
    });
  }
`;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "6b",
  owns: ["choices.$row.imageMediaId", "choices.$row.image_alt", "props.dyn.picture.crop_to", "props.dyn.picture.crop.focus"],
  source: {
    kind: "script",
    // Only the shared dialog may expose the IDs that Studio wires at startup.
    html: () => `<template data-picture-widget>${renderAiPictures()}</template>`,
    script: `
  var inspector = window.__LG_INSPECTOR__;
  var dialog = document.querySelector('#lg-media-picker[data-insp-widget-slot="${WIDGET_ID}"]');
  var pendingPick, observedSlot, listening = false;
  ${bulkPicturesScript}
  ${pictureLibraryScript}
  ${pictureCropScript}
  ${pictureReviewScript}

  function observePick(slot) {
    observedSlot = slot;
    var bound = slot.pictureRow;
    var choice = bound.choice;
    var image = choice.imageMediaId, alt = choice.image_alt;
    // Studio closes the picker, applies its alt rule, then emits change via
    // afterModelChange (ui-section-studio.ts:16492–16512, :7675, :4693).
    // Upload and AI use this same path without going through the grid button.
    pendingPick = function () {
      if (slot.pictureRow !== bound || (image === choice.imageMediaId && alt === choice.image_alt)) return;
      if (image !== choice.imageMediaId) bound.picked.imageMediaId = true;
      if (alt !== choice.image_alt) bound.picked.image_alt = true;
      if (bound.controlId) inspector.onInput(bound.controlId);
    };
    if (!listening) {
      inspector.studio.on('change', function () {
        if (!pendingPick || !dialog.classList.contains('lg-hidden')) return;
        var finish = pendingPick;
        pendingPick = null;
        finish();
      });
      listening = true;
    }
  }

  // FIX-X8 (C-30, catalogue "Pictures: Create with AI": "Upload, pick from the library or create with AI … The same three
  // buttons sit beside every picture box"): a picture row whose widget draws one "Choose…" button gets the three
  // buttons. Each first presses the row's own button (its own target, onpick and guards open this one picker), then
  // the picker's own Upload, Library or Create with AI. The row's button stays in the page, hidden, as their source.
  var SINGLE_PICKERS = '[data-insp-media-choose], [data-flow-pick], [data-binary-pick], [data-l6-picture-pick], ' +
    '[data-l9-choose], [data-p06-logo-pick], [data-l2="media-pick"], [data-p10-rating-pick-picture], ' +
    '[data-p08-column="picture"] ~ button[aria-label^="Choose picture"]';
  var PICTURE_ACTIONS = [['Upload', '[data-ai-upload]'], ['Library', '[data-picture-library]'], ['Create with AI', '[data-ai-create]']];
  function pickerOpen(overlay) { return !overlay.classList.contains('lg-hidden'); }
  function runPictureAction(overlay, which) {
    if (!pickerOpen(overlay)) return;
    var action = overlay.querySelector(PICTURE_ACTIONS[which][1]);
    if (!action) return;
    if (which === 2) { if (!action.disabled) action.click(); return; }
    document.getElementById(action.closest('[role="tabpanel"]').getAttribute('aria-labelledby')).click();
    if (which === 0 && typeof overlay.chooseLibraryFiles === 'function') overlay.chooseLibraryFiles(true);
    else action.click();
  }
  function pictureCaption(choose) {
    var row = choose.closest('[data-insp-control]');
    var caption = row && row.querySelector('.form-label');
    return choose.getAttribute('aria-label') || (caption && caption.textContent.trim()) || 'Picture';
  }
  function addPictureActions(overlay, choose) {
    var parent = choose.parentNode;
    if (choose.pictureActions || !parent || typeof parent.insertBefore !== 'function' || typeof parent.querySelector !== 'function') return;
    if (typeof overlay.contains === 'function' && overlay.contains(choose)) return;
    // media.ts already puts the picker's own three buttons beside Picture and Before / after.
    if (parent.querySelector('[data-ai-upload]')) return;
    var available = overlay.getAttribute('data-ai-image-available') === 'true';
    var group = document.createElement('span');
    group.className = 'studio-pair';
    group.setAttribute('role', 'group');
    group.setAttribute('data-picture-row-actions', '');
    group.setAttribute('aria-label', pictureCaption(choose));
    var buttons = PICTURE_ACTIONS.map(function (pair, which) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn btn-sm btn-secondary';
      el.textContent = pair[0];
      el.setAttribute('data-picture-row-action', pair[0]);
      el.addEventListener('click', function (event) {
        event.stopPropagation();
        if (choose.disabled) return;
        choose.click();
        runPictureAction(overlay, which);
      });
      group.appendChild(el);
      return el;
    });
    function sync() {
      group.hidden = choose.hidden;
      buttons.forEach(function (el, which) { el.disabled = choose.disabled || (which === 2 && !available); });
    }
    choose.pictureActions = group;
    if (choose.style) choose.style.display = 'none';
    parent.insertBefore(group, choose.nextSibling);
    sync();
    if (typeof MutationObserver === 'function') {
      new MutationObserver(sync).observe(choose, { attributes: true, attributeFilter: ['disabled', 'hidden'] });
    }
  }
  // The review photo rows draw Upload and Library; Create with AI opens the same picker for that photo.
  function addReviewPhotoCreate(overlay, library) {
    if (library.pictureCreate || !library.parentNode || typeof library.parentNode.insertBefore !== 'function') return;
    var available = overlay.getAttribute('data-ai-image-available') === 'true';
    var el = document.createElement('button');
    el.type = 'button';
    el.className = library.className;
    el.textContent = 'Create with AI';
    el.setAttribute('data-picture-row-action', 'Create with AI');
    el.disabled = library.disabled || !available;
    el.addEventListener('click', function () {
      if (library.disabled) return;
      library.click();
      runPictureAction(overlay, 2);
    });
    library.pictureCreate = el;
    library.parentNode.insertBefore(el, library.nextSibling);
  }
  function mountPictureRowActions(overlay) {
    if (typeof document.createElement !== 'function' || typeof document.querySelectorAll !== 'function') return;
    function eachMatch(root, selector, fn) {
      if (root.matches && root.matches(selector)) fn(root);
      if (root.querySelectorAll) Array.prototype.forEach.call(root.querySelectorAll(selector), fn);
    }
    function scan(root) {
      eachMatch(root, SINGLE_PICKERS, function (choose) {
        if (typeof choose.closest === 'function' && choose.closest('[data-insp-root]')) addPictureActions(overlay, choose);
      });
      eachMatch(root, '[data-r6-review-photo-pick]', function (library) {
        if (typeof library.closest === 'function' && library.closest('[data-insp-root]')) addReviewPhotoCreate(overlay, library);
      });
    }
    scan(document);
    if (typeof MutationObserver !== 'function') return;
    if (!document.body) return;
    new MutationObserver(function (records) {
      records.forEach(function (record) {
        Array.prototype.forEach.call(record.addedNodes, function (node) { if (node.nodeType === 1) scan(node); });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  function mountRow(slot, actions) {
    var library = actions.querySelector('[data-picture-library]');
    var create = actions.querySelector('[data-ai-create]');
    slot.appendChild(actions);
    var available = dialog.getAttribute('data-ai-image-available') === 'true';
    slot.enablePictureActions = function (enabled) {
      actions.querySelector('[data-ai-upload]').disabled = library.disabled = !enabled;
      create.disabled = !enabled || !available;
    };
    actions.addEventListener('click', function (event) {
      var button = event.target.closest('button');
      var bound = slot.pictureRow;
      if (!button || button.disabled || !bound) return;
      var node = inspector.studio.selected();
      if (!node || node.question_id !== bound.qid || !node.choices) return;
      var index = node.choices.indexOf(bound.choice);
      // Like the row binder (engine.ts:242–250), only fall back to Studio's
      // index/value lookup (ui-section-studio.ts:5046) for a rebuilt list.
      if (index === -1 && node.choices !== bound.list && typeof choiceIndexOf === 'function' &&
          !node.choices.some(function (item) { return bound.list.indexOf(item) !== -1; })) {
        index = choiceIndexOf(node, { index: bound.row, value: bound.choice.value });
      }
      if (index === -1) return;
      bound.list = node.choices;
      bound.choice = node.choices[index];
      inspector.studio.openMediaPicker({ qid: node.question_id, value: { index: index, value: bound.choice.value } });
      observePick(slot);
      if (button === create) return; // The dialog opens on Create with its prompt focused.
      var action = dialog.querySelector(button === library ? '[data-picture-library]' : '[data-ai-upload]');
      document.getElementById(action.closest('[role="tabpanel"]').getAttribute('aria-labelledby')).click();
      if (button === library) action.click();
      else dialog.chooseLibraryFiles(true);
    });
  }

  // FIX-X8 (C-30, "one picture per answer"): the Pictures row is per answer ($row). Picking an answer in the
  // Answers table binds that answer, as the answers-table entry does (widgets/r6/p02.ts wireRows), keeping focus.
  function selectAnswerRows(entry, entryId) {
    if (entry.pictureRowsWired) return;
    entry.pictureRowsWired = true;
    function selectRow(event) {
      var row = event.target.closest && event.target.closest('[data-choice-row]');
      if (!row || !row.closest('[data-inspector-choices]')) return;
      var rows = entry.querySelectorAll('[data-inspector-choices] [data-choice-row]');
      var index = Array.prototype.indexOf.call(rows, row);
      var node = inspector.studio && inspector.studio.selected();
      var slot = entry.querySelector('[data-insp-widget-slot="ai-pictures"][data-insp-covers="part-picture-answers/content/pictures"]');
      if (!node || index < 0 || !node.choices || !node.choices[index]) return;
      if (slot && slot.pictureRow && slot.pictureRow.row === index) return;
      inspector.populate(entryId, node, { owner: 'part', row: index, answerDetails: true });
    }
    entry.addEventListener('click', selectRow);
    entry.addEventListener('focusin', selectRow);
  }

  function copyPicked(choice, destination, picked) {
    Object.keys(picked).forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(choice, field)) destination[field] = choice[field];
      else delete destination[field];
    });
  }

  var pictures = {
    mount: function (slot, ctx) {
      var template = slot.querySelector('template[data-picture-widget]');
      if (template) {
        if (dialog && slot !== dialog) {
          var content = template.content, id = ctx && ctx.controlId;
          var prefix = 'part-picture-answers/content/';
          var entry = slot.closest('[data-insp-entry]');
          var partSlot = function (control) {
            return entry && entry.querySelector('[data-insp-widget-slot="ai-pictures"][data-insp-covers="' + prefix + control + '"]');
          };
          if (id === '${perAnswerControl}') {
            var picker = content.querySelector('[data-picture-upload]'), table = content.querySelector('[data-picture-matches]');
            table.querySelector('caption').hidden = true;
            slot.appendChild(picker);
            slot.appendChild(table);
            mountBulkPictures(slot, picker, table, id);
            var toggle = entry && entry.querySelector('[data-insp-control="part-picture/content/picture-changes-with-an-answer"] input');
            if (toggle) toggle.addEventListener('change', function () {
              slot.setBulkOwner(slot.pictureRecord, ctx.quoteId, toggle.checked);
            });
          } else if (id !== prefix + 'match-pictures-to-answers') {
            if (id !== prefix + 'upload-several') mountRow(slot, content.querySelector('[data-ai-upload]').closest('[role="group"]'));
            if (id === prefix + 'pictures' && entry) selectAnswerRows(entry, 'part-picture-answers');
            var uploadSlot = partSlot('upload-several');
            if (uploadSlot === slot || (!uploadSlot && (!id || id === prefix + 'pictures' || id === prefix + 'upload-several'))) {
              var matchesSlot = partSlot('match-pictures-to-answers') || slot;
              var upload = content.querySelector('[data-picture-upload]'), matches = content.querySelector('[data-picture-matches]');
              // Dedicated catalogue controls already supply these captions.
              if (uploadSlot) upload.querySelector('[data-picture-upload-caption]').hidden = true;
              if (matchesSlot !== slot) matches.querySelector('caption').hidden = true;
              slot.appendChild(upload);
              matchesSlot.appendChild(matches);
              mountBulkPictures(slot, upload, matches, id);
            }
          }
          slot.removeChild(template);
          return;
        }
        slot.appendChild(template.content);
        slot.removeChild(template);
      }
      var signal = slot.closest('[data-ai-image-available]') || document.querySelector('[data-ai-image-available]');
      var available = !!signal && signal.getAttribute('data-ai-image-available') === 'true';
      var tabs = slot.querySelectorAll('[role="tab"]');
      var panels = slot.querySelectorAll('[role="tabpanel"]');
      var prompt = slot.querySelector('#lg-media-ai-prompt');
      var generate = slot.querySelector('#lg-media-ai-generate');
      var create = slot.querySelector('[data-ai-create]');
      var reason = slot.querySelector('[data-ai-unavailable]');
      function show(index) {
        slot.pictureTab = index;
        var picker = slot.closest('.lg-media-picker-panel');
        var heading = picker && picker.querySelector('.studio-events-head .form-label');
        if (heading) heading.textContent = tabs[index].textContent;
        Array.prototype.forEach.call(tabs, function (tab, i) {
          var active = i === index;
          tab.setAttribute('aria-selected', String(active));
          tab.setAttribute('tabindex', active ? '0' : '-1');
          if (active) tab.classList.add('active'); else tab.classList.remove('active');
          panels[i].hidden = !active;
        });
        if (index === 2) slot.loadPictureChecks();
        // Load visible rows on paint. The Library button and search also work
        // immediately, including when the operator switches tabs in one frame.
        if (index === 3 && typeof requestAnimationFrame === 'function') requestAnimationFrame(slot.loadPictureLibrary);
      }
      slot.showPictureChecks = function (target) {
        // An AI tile's own upload stays in Results until Use (its onpick shows the tile).
        if (!inspector.studio || typeof inspector.studio.openMediaPicker !== 'function' || target.aiTile) return;
        inspector.studio.openMediaPicker(target);
        show(2);
        // The canvas draws the new picture after this task; measure its box once it has.
        setTimeout(function () { if (slot.pictureTab === 2 && !slot.classList.contains('lg-hidden')) slot.loadPictureChecks(); }, 400);
      };
      Array.prototype.forEach.call(tabs, function (tab, index) {
        tab.addEventListener('click', function () { show(index); });
        tab.addEventListener('keydown', function (event) {
          var next;
          if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
          else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = tabs.length - 1;
          else return;
          event.preventDefault();
          show(next);
          tabs[next].focus();
        });
      });
      reason.hidden = available;
      create.disabled = prompt.disabled = !available;
      if (!available) {
        create.setAttribute('aria-describedby', reason.id);
        generate.setAttribute('aria-describedby', reason.id);
      }
      create.addEventListener('click', function () {
        if (!available) return;
        show(0);
        prompt.focus();
      });
      mountBulkPictures(slot, slot.querySelector('[data-picture-upload]'), slot.querySelector('[data-picture-matches]'));
      mountPictureLibrary(slot);
      mountPictureCrop(slot);
      mountPictureReview(slot, available, show, prompt, generate);
    },
    populate: function (record, slot, ctx) {
      slot.pictureRecord = record;
      slot.pictureControl = ctx && ctx.controlId;
      var row = ctx && ctx.row;
      var choice = Array.isArray(record.choices) && Number.isInteger(row) && record.choices[row];
      var bound = slot.pictureRow;
      if (!choice) slot.pictureRow = null;
      else if (!bound || bound.choice !== choice || bound.row !== row) {
        slot.pictureRow = { qid: record.question_id, list: record.choices, row: row, choice: choice,
          controlId: ctx.controlId, picked: {} };
      }
      if (slot.enablePictureActions) slot.enablePictureActions(!!choice);
      if (slot.setBulkOwner) slot.setBulkOwner(record, ctx && ctx.quoteId);
      else slot.bulkOwner = record.type === 'ImageCardAnswerGrid' ? record : null;
      if (slot.openAiPictures) slot.openAiPictures(false);
    },
    collect: function (scratch, slot, ctx) {
      var rows = pickedAnswerRows.get(slot.bulkTarget);
      if (rows && scratch.type === 'ImageBlock' && scratch.question_id === slot.bulkTarget.question_id) {
        // A sibling scalar can enable picture_changes in the same save.
        var props = scratch.props || (scratch.props = {});
        var dyn = props.dyn || (props.dyn = {});
        var picture = dyn.picture || (dyn.picture = {});
        picture.per_answer = mergeAnswerPictures(picture.per_answer, rows);
      }
      if (slot.cropEdit && slot.cropRecord && scratch.type === 'ImageBlock' && scratch.question_id === slot.cropRecord.question_id) {
        writePictureCrop(scratch, slot.cropEdit);
      }
      var bound = slot.pictureRow;
      var owner = slot.bulkOwner;
      if (owner && owner.choices && owner.question_id === scratch.question_id && scratch.choices) {
        owner.choices.forEach(function (source, i) {
          var picked = bulkPicked.get(source);
          if (!picked) return;
          var dest = scratch.choices[i];
          if (!dest || dest.value !== source.value || dest.analytics_id !== source.analytics_id) {
            dest = scratch.choices[pictureChoiceIndex(source, owner.choices, owner.choices, scratch.choices)];
          }
          if (dest) copyPicked(source, dest, picked);
        });
      }
      if (!bound || bound.row !== ctx.row || !scratch.choices || !scratch.choices[ctx.row]) return;
      var choice = scratch.choices[ctx.row];
      // A later Studio pick can update this same choice before Save.
      copyPicked(bound.choice, choice, bound.picked);
    }
  };
  inspector.widget('${WIDGET_ID}', pictures);
  if (dialog) pictures.mount(dialog);
  if (dialog) mountPictureRowActions(dialog);`,
  },
});
