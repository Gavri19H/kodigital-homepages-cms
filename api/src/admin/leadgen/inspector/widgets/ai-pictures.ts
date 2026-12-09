import { escapeHtml } from "../../../templates/layout";
import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";

export const WIDGET_ID = "ai-pictures";

const bulkPicturesHtml = `<div data-picture-upload hidden>
    <div class="form-label">Upload several</div>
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
    <p class="form-help" role="status" data-picture-status></p>
  </div>`;

// Single-picture upload and library keep the Studio's existing input and media grid.
export function renderAiPictures(aiImageAvailable = false): string {
  const entry = CATALOGUE.find(item => item.id === "fn-ai-pictures")!;
  const contents: Record<string, string> = {
    Create: `<label class="form-label" for="lg-media-ai-prompt">Describe the picture once</label>
      <textarea class="form-input" id="lg-media-ai-prompt" rows="3" maxlength="1000" placeholder="For example, a waist-up portrait in soft studio light"${aiImageAvailable ? "" : " disabled"}></textarea>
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
      <input class="form-input" id="lg-ai-size" readonly value="Square, 1024 × 1024">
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
    "Size and crop": '<p class="form-help">No picture selected.</p>',
    "Upload and library": `<div class="form-label">Add a picture</div>
      <div class="studio-pair" role="group" aria-label="Add a picture">
        <button type="button" class="btn btn-sm btn-secondary" data-ai-upload>Upload</button>
        <button type="button" class="btn btn-sm btn-secondary" id="lg-media-library-btn">Library</button>
        <button type="button" class="btn btn-sm btn-secondary" data-ai-create${aiImageAvailable ? "" : " disabled"}>Create with AI</button>
      </div>
      <input type="file" id="lg-media-upload-file" accept="image/*" aria-label="Upload an image" hidden>
      <div class="lg-media-grid" id="lg-media-picker-grid"></div>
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

  var bulkPicked = new WeakMap();
  function mountBulkPictures(slot, upload, matches, controlId) {
    var input = upload.querySelector('input'), drop = upload.querySelector('[data-picture-drop]');
    var choose = upload.querySelector('[data-picture-choose]'), use = matches.querySelector('[data-picture-use]');
    var body = matches.querySelector('tbody'), template = matches.querySelector('template').content.querySelector('tr');
    var status = matches.querySelector('[data-picture-status]'), batch;

    function enabled() {
      var uploading = batch && batch.pending > 0;
      choose.disabled = drop.disabled = !slot.bulkOwner || !slot.bulkOwner.choices.length || !!uploading;
      use.disabled = !batch || uploading || !batch.rows.some(function (row) { return row.item && row.answerIndex >= 0; });
    }
    function paint(row) {
      row.select.value = String(row.answerIndex);
      row.select.disabled = !row.item;
      row.message.textContent = row.error || (row.item ? row.item.size_bytes + ' bytes' : 'Uploading…') +
        (row.tied ? ' · More than one match. Choose an answer.' : '');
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
          status.textContent = 'Match changed for ' + other.file.name + '.';
        } else status.textContent = '';
        row.answerIndex = index;
        row.tied = false;
        paint(row);
        enabled();
      });
      row.preview = el.querySelector('img');
      paint(row);
      body.appendChild(el);
    }
    function start(files) {
      if (choose.disabled || !slot.bulkOwner || !files || !files.length) return;
      files = Array.prototype.slice.call(files);
      var list = slot.bulkOwner.choices, answers = list.slice();
      var labels = answers.map(function (answer) { return answer.label || String(answer.value); });
      var current = { list: list, answers: answers, rows: matchPicturesToAnswers(files, answers), pending: files.length,
        labels: labels.map(function (label, i) {
          return labels.indexOf(label) === labels.lastIndexOf(label) ? label : label + ' (' + answers[i].value + ', row ' + (i + 1) + ')';
        }) };
      batch = current;
      body.textContent = status.textContent = '';
      current.rows.forEach(function (row) { draw(current, row); });
      enabled();
      uploadSeveral(files, function (result, index) {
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
      });
    }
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
    slot.setBulkOwner = function (record) {
      var owner = record && record.type === 'ImageCardAnswerGrid' && Array.isArray(record.choices) ? record : null;
      if (slot.bulkOwner !== owner) {
        batch = null;
        body.textContent = status.textContent = input.value = '';
        use.disabled = true;
      }
      slot.bulkOwner = owner;
      upload.hidden = matches.hidden = !owner;
      enabled();
    };
    use.addEventListener('click', function () {
      if (use.disabled || !batch) return;
      var owner = slot.bulkOwner, answers = batch.answers;
      var rows = batch.rows.filter(function (row) { return row.item && row.answerIndex >= 0; });
      var targets = rows.map(function (row) { return pictureChoiceIndex(answers[row.answerIndex], batch.list, answers, owner.choices); });
      if (owner !== inspector.studio.selected() || targets.indexOf(-1) >= 0) {
        status.textContent = 'The answers changed. Clear or change the missing match before using these pictures.';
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
      status.textContent = 'Pictures applied.';
      if (slot === dialog) slot.querySelector('#lg-media-picker-close').click();
    });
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
    var file = field('#lg-media-upload-file'), library = field('#lg-media-library-btn');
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
            styleStatus.textContent = current.style ? '' : 'No active CMS image presets are available.';
            updateCreate();
          });
      }
      page(1).catch(function (err) {
        if (form !== current) return;
        presets.textContent = '';
        current.style = null;
        current.styleError = true;
        styleStatus.textContent = reason(err, 'Could not load image presets.');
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
      cost.textContent = 'Checking cost…';
      updateCreate();
      request('/api/admin/ai/image', body).then(function (data) {
        if (form !== current || current.costRequest !== body) return;
        var result = body.preview ? data.cost : data.estimate;
        if (!result || result.pictures !== n || (site && !result.quota)) throw new Error('Cost is unavailable.');
        current.estimate = result;
        cost.textContent = costLine(result.pictures, result.quota) + (result.quota_note ? ' · ' + result.quota_note : '');
        updateCreate();
      }).catch(function (err) {
        if (form !== current || current.costRequest !== body) return;
        current.costError = true;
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
      var target = { input: input, onpick: function () {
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
      if (upload) { file.value = ''; file.click(); }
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
      request('/api/admin/ai/image', { site_id: group.site, presetId: group.style, set: set, alt_text: tile.label })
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
            cost.textContent = costLine(count(), group.quota);
          }
          paint();
        });
    }
    function start() {
      if (generate.disabled || !form || !form.estimate || form.estimate.pictures !== count()) return;
      var choices = form.many ? form.choices : [form.choices[form.row]];
      review = { id: form.id, description: prompt.value.trim(), site: form.site, style: form.style,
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
      var node = inspector.studio && inspector.studio.selected();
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
        slot.setBulkOwner(list.length ? node : null);
      }
      var frameSite = document.querySelector('[data-frame-pick-site]');
      form = { id: newSetId(), target: target, list: list, choices: list.slice(), qid: node && node.question_id,
        row: row, site: frameSite && frameSite.value || '' };
      review = null;
      prompt.value = file.value = change.value = '';
      tiles.textContent = presets.textContent = status.textContent = grid.textContent = '';
      siteSelect.textContent = '';
      option(siteSelect, '', 'Choose a site');
      field('[data-ai-site-field]').hidden = true;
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
      slot.setBulkOwner(null);
    });
  }
`;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "6b",
  owns: ["choices.$row.imageMediaId", "choices.$row.image_alt"],
  source: {
    kind: "script",
    // Only the shared dialog may expose the IDs that Studio wires at startup.
    html: () => `<template data-picture-widget>${renderAiPictures()}</template>`,
    script: `
  var inspector = window.__LG_INSPECTOR__;
  var dialog = document.querySelector('#lg-media-picker[data-insp-widget-slot="${WIDGET_ID}"]');
  var pendingPick, observedSlot, listening = false;
  ${bulkPicturesScript}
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

  function mountRow(slot, actions) {
    var library = actions.querySelector('#lg-media-library-btn');
    var create = actions.querySelector('[data-ai-create]');
    library.removeAttribute('id');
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
      var action = dialog.querySelector(button === library ? '#lg-media-library-btn' : '[data-ai-upload]');
      document.getElementById(action.closest('[role="tabpanel"]').getAttribute('aria-labelledby')).click();
      action.click();
    });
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
          if (id !== prefix + 'match-pictures-to-answers') {
            if (id !== prefix + 'upload-several') mountRow(slot, content.querySelector('[data-ai-upload]').closest('[role="group"]'));
            var uploadSlot = partSlot('upload-several');
            if (uploadSlot === slot || (!uploadSlot && (!id || id === prefix + 'pictures' || id === prefix + 'upload-several'))) {
              var matchesSlot = partSlot('match-pictures-to-answers') || slot;
              var upload = content.querySelector('[data-picture-upload]'), matches = content.querySelector('[data-picture-matches]');
              // Dedicated catalogue controls already supply these captions.
              if (uploadSlot) upload.querySelector('.form-label').hidden = true;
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
      var file = slot.querySelector('#lg-media-upload-file');
      var reason = slot.querySelector('[data-ai-unavailable]');
      function show(index) {
        Array.prototype.forEach.call(tabs, function (tab, i) {
          var active = i === index;
          tab.setAttribute('aria-selected', String(active));
          tab.setAttribute('tabindex', active ? '0' : '-1');
          if (active) tab.classList.add('active'); else tab.classList.remove('active');
          panels[i].hidden = !active;
        });
      }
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
      slot.querySelector('[data-ai-upload]').addEventListener('click', function () {
        file.value = '';
        file.click();
      });
      mountBulkPictures(slot, slot.querySelector('[data-picture-upload]'), slot.querySelector('[data-picture-matches]'));
      mountPictureReview(slot, available, show, prompt, generate);
    },
    populate: function (record, slot, ctx) {
      var row = ctx && ctx.row;
      var choice = Array.isArray(record.choices) && Number.isInteger(row) && record.choices[row];
      var bound = slot.pictureRow;
      if (!choice) slot.pictureRow = null;
      else if (!bound || bound.choice !== choice || bound.row !== row) {
        slot.pictureRow = { qid: record.question_id, list: record.choices, row: row, choice: choice,
          controlId: ctx.controlId, picked: {} };
      }
      if (slot.enablePictureActions) slot.enablePictureActions(!!choice);
      if (slot.setBulkOwner) slot.setBulkOwner(record);
      else slot.bulkOwner = record.type === 'ImageCardAnswerGrid' ? record : null;
      if (slot.openAiPictures) slot.openAiPictures(false);
    },
    collect: function (scratch, slot, ctx) {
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
  if (dialog) pictures.mount(dialog);`,
  },
});
