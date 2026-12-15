import { embedFn } from "../../../../admin/leadgen/embed-fn";

export function generatedPictureCrop(width: number, height: number, shape: string) {
  var ratios: Record<string, [number, number]> = { square: [1, 1], "4_3": [4, 3], "16_9": [16, 9], tall_3_4: [3, 4] };
  var ratio = ratios[shape];
  if (!ratio) throw new Error("Choose a picture shape.");
  var scale = Math.floor(Math.min(width / ratio[0], height / ratio[1]));
  if (scale < 1) throw new Error("The generated image is too small for this shape.");
  var w = scale * ratio[0], h = scale * ratio[1];
  return { left: Math.floor((width - w) / 2), top: Math.floor((height - h) / 2), width: w, height: h };
}

export function pictureOptions(prefs: { make?: string; count?: number; shape?: string }) {
  return { count: prefs.make === "one" ? 1 : prefs.count || 4, shape: prefs.shape || "16_9" };
}

// A picture has one media slot, even when several alternatives are generated.
// Keep the shared upload/library/crop surfaces and apply only the image the author picks.
export const pictureGeneratorScript = String.raw`
  var selectedPictureBox = ${embedFn(generatedPictureCrop)};
  function sizedPicture(data, shape, siteId, description) {
    function matches(w, h) { var box = selectedPictureBox(w, h, shape); return box.width === w && box.height === h; }
    if (data.width && data.height && matches(data.width, data.height)) return Promise.resolve(data.storage_key);
    var url = '/media/' + data.storage_key.split('/').map(encodeURIComponent).join('/');
    return fetch(url, { credentials: 'same-origin' }).then(function (reply) {
      if (!reply.ok) throw new Error('The generated file could not be loaded.');
      return reply.blob();
    }).then(function (file) { return createImageBitmap(file); }).then(function (bitmap) {
      var rect = selectedPictureBox(bitmap.width, bitmap.height, shape);
      if (matches(bitmap.width, bitmap.height)) { bitmap.close(); return data.storage_key; }
      var canvas = document.createElement('canvas');
      canvas.width = rect.width; canvas.height = rect.height;
      try { canvas.getContext('2d').drawImage(bitmap, rect.left, rect.top, rect.width, rect.height, 0, 0, rect.width, rect.height); }
      finally { bitmap.close(); }
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) { if (blob) resolve(blob); else reject(new Error('The picture could not be cropped.')); }, 'image/png');
      }).then(function (blob) {
        var form = new FormData();
        form.append('file', blob, 'picture-' + data.ai_generation_id + '-' + shape + '.png');
        form.append('folder', 'ai/admin'); form.append('alt_text', description); form.append('site_id', siteId);
        return fetch('/api/admin/media/upload', { method: 'POST', credentials: 'same-origin', body: form });
      }).then(function (reply) { return reply.json().then(function (upload) {
        if (!reply.ok || !upload.item || !upload.item.storage_key) throw new Error(upload.error || 'The shaped picture could not be saved.');
        return upload.item.storage_key;
      }); });
    });
  }
  function mountPhotoMake(slot, ctx) {
    var make = 'set', paint = photoChoices(slot, ['One picture', 'A set'], function (label) {
      make = label === 'One picture' ? 'one' : 'set'; photoEditor.onInput(ctx.controlId);
    });
    slot.readPhoto = function (rec) {
      make = readPath(rec, 'props.dyn.picture_ai.make') || 'set'; paint(make === 'one' ? 'One picture' : 'A set');
      connectPictureGenerator();
    };
    slot.savePhoto = function (scratch) {
      if ((readPath(scratch, 'props.dyn.picture_ai.make') || 'set') !== make) writePath(scratch, 'props.dyn.picture_ai.make', make);
    };
  }
  function connectPictureGenerator() {
    var dialog = document.getElementById('lg-media-picker');
    if (!dialog || !dialog.openAiPictures || dialog.p05Generator) return;
    var originalOpen = dialog.openAiPictures, create = dialog.querySelectorAll('[role="tabpanel"]')[0];
    var results = dialog.querySelectorAll('[role="tabpanel"]')[1];
    if (!create || !results) return;
    var active, marker = 'data-p05-picture-generator';
    var form = photoEl('div'), gallery = photoEl('div');
    [form, gallery].forEach(function (el) { el.setAttribute(marker, ''); el.hidden = true; });
    create.appendChild(form); results.appendChild(gallery);
    var styleSheet = photoEl('style');
    styleSheet.textContent = '[data-p05-generation-active] > :not([data-p05-picture-generator]){display:none!important}';
    dialog.appendChild(styleSheet);
    var promptLabel = photoEl('label', 'Describe the picture '), prompt = photoEl('textarea');
    prompt.className = 'form-input'; prompt.setAttribute('aria-label', 'Describe the picture'); prompt.maxLength = 1000;
    promptLabel.appendChild(prompt); form.appendChild(promptLabel);
    var summary = photoEl('p'); form.appendChild(summary);
    var preset = photoSelect(form, 'AI style'), site = photoSelect(form, 'Site for the monthly AI quota');
    var cost = photoEl('p'); cost.setAttribute('role', 'status'); form.appendChild(cost);
    var generate = photoButton(form, 'Create pictures', generateSet); generate.setAttribute('data-p05-generate', '');
    var retrySetup = photoButton(form, 'Try again', function () { if (active) setup(active); }); retrySetup.hidden = true;
    var resultInfo = photoEl('p'); resultInfo.setAttribute('role', 'status'); gallery.appendChild(resultInfo);
    var tiles = photoEl('div'); gallery.appendChild(tiles);
    var cancel = photoButton(gallery, 'Cancel remaining pictures', function () { if (active) active.cancelled = true; });
    function showTab(index) { var tab = dialog.querySelectorAll('[role="tab"]')[index]; if (tab) tab.click(); }
    function activeTarget(session) {
      var node = photoEditor.studio && photoEditor.studio.selected();
      return session === active && node && node.question_id === session.question && !dialog.classList.contains('lg-hidden') &&
        typeof mediaPickTarget !== 'undefined' && mediaPickTarget === session.target;
    }
    function allowGenerate() {
      generate.disabled = !active || active.busy || !active.estimated || !prompt.value.trim() || !preset.value || !site.value;
    }
    function estimate(session) {
      session.estimated = false; allowGenerate();
      if (!site.value) { cost.textContent = 'Choose a site to see its monthly AI quota.'; return; }
      var sequence = ++session.estimateRequest;
      pickerJson('/api/admin/ai/image', { estimate: true, count: session.count, site_id: site.value }).then(function (data) {
        if (!activeTarget(session) || sequence !== session.estimateRequest) return;
        var estimate = data.estimate;
        if (!estimate || estimate.pictures !== session.count || !estimate.quota) throw new Error('Could not check the cost.');
        cost.textContent = session.count + (session.count === 1 ? ' picture' : ' pictures') + ' · ' + estimate.quota.used + ' of ' + estimate.quota.limit + ' this month';
        session.estimated = estimate.quota.left >= session.count;
        if (!session.estimated) cost.textContent += ' · There is not enough quota for this set.';
        allowGenerate();
      }).catch(function (error) { if (activeTarget(session) && sequence === session.estimateRequest) { cost.textContent = error.message; retrySetup.hidden = false; } });
    }
    function setup(session) {
      retrySetup.hidden = true; preset.textContent = ''; site.textContent = ''; session.estimated = false; allowGenerate();
      var signal = dialog.getAttribute('data-ai-image-available') === 'true';
      if (!signal) { cost.textContent = 'Image generation requires an enabled CMS AI image service.'; return; }
      var frameSite = document.querySelector('[data-frame-pick-site]');
      var siteRequest = frameSite && frameSite.value ? Promise.resolve([{ id: frameSite.value, name: frameSite.value }]) :
        pickerJson('/api/admin/sites').then(function (data) { return data.resource; });
      function presets(page, items) {
        return pickerJson('/api/admin/ai/presets?category=image&active_only=true&per_page=200&page=' + page).then(function (data) {
          var all = items.concat(data.items); return page < data.pagination.total_pages ? presets(page + 1, all) : all;
        });
      }
      cost.textContent = 'Loading image presets and quota…';
      Promise.all([siteRequest, presets(1, [])]).then(function (data) {
        if (!activeTarget(session)) return;
        photoOption(site, '', 'Choose a site'); data[0].forEach(function (s) { photoOption(site, String(s.id), s.name || s.id); });
        site.value = data[0].length === 1 ? String(data[0][0].id) : ''; site.parentNode.hidden = data[0].length === 1;
        data[1].forEach(function (p) { photoOption(preset, String(p.id), p.name || p.slug); });
        preset.value = data[1].length ? String(data[1][0].id) : '';
        if (!data[0].length || !data[1].length) { cost.textContent = !data[0].length ? 'Choose a CMS site before generating.' : 'No active CMS image presets are available.'; retrySetup.hidden = false; return; }
        estimate(session);
      }).catch(function (error) { if (activeTarget(session)) { cost.textContent = error.message; retrySetup.hidden = false; } });
    }
    prompt.addEventListener('input', allowGenerate); preset.addEventListener('change', allowGenerate);
    site.addEventListener('change', function () { if (active) estimate(active); });
    function generateSet() {
      var session = active;
      if (generate.disabled || !session || !activeTarget(session)) return;
      var group = { id: crypto.randomUUID(), count: session.count, kind: 'picture', description: prompt.value.trim() };
      var shape = session.shape, presetId = preset.value, siteId = site.value;
      session.busy = true; session.cancelled = false; allowGenerate(); tiles.textContent = ''; cancel.hidden = group.count < 2;
      showTab(1);
      function member(index) {
        if (!activeTarget(session) || session.cancelled || index === group.count) {
          session.busy = false;
          if (activeTarget(session)) { cancel.hidden = true; resultInfo.textContent = session.cancelled ? 'Cancelled.' : 'Choose a picture to use.'; estimate(session); }
          return;
        }
        resultInfo.textContent = 'Creating picture ' + (index + 1) + ' of ' + group.count + '…';
        var variant = 'picture ' + (index + 1) + ', same person and style';
        var body = { site_id: siteId, presetId: presetId, shape: shape, set: Object.assign({}, group, { index: index, variant: variant }) };
        return pickerJson('/api/admin/ai/image', body).then(function (data) {
          if (!activeTarget(session)) return;
          if (!data.storage_key || !data.set || data.set.id !== group.id || data.set.index !== index) throw new Error('The CMS did not return this set member.');
          var tile = photoButton(tiles, 'Use picture ' + (index + 1), function () {
            if (!activeTarget(session) || session.applying) return;
            session.applying = true; session.cancelled = true; tile.disabled = true;
            resultInfo.textContent = 'Preparing the selected picture…';
            sizedPicture(data, shape, siteId, group.description).then(function (key) {
              if (activeTarget(session)) photoEditor.studio.applyMediaPick(key);
            }).catch(function (err) { if (activeTarget(session)) { resultInfo.textContent = err.message; tile.disabled = false; } })
              .finally(function () { session.applying = false; });
          });
          var image = photoEl('img'); image.setAttribute('alt', ''); image.setAttribute('width', '96');
          var ratios = { square: '1/1', '4_3': '4/3', '16_9': '16/9', tall_3_4: '3/4' };
          image.style.aspectRatio = ratios[shape]; image.style.objectFit = 'cover';
          image.setAttribute('src', '/media/' + data.storage_key.split('/').map(encodeURIComponent).join('/')); tile.appendChild(image);
          return member(index + 1);
        }).catch(function (error) {
          if (!activeTarget(session)) return;
          resultInfo.textContent = error.message; session.busy = false; cancel.hidden = true; allowGenerate();
          // Completed members remain in the library and can still be used.
        });
      }
      member(0);
    }
    dialog.p05Generator = true;
    dialog.openAiPictures = function (focus) {
      var node = photoEditor.studio && photoEditor.studio.selected();
      var target = typeof mediaPickTarget === 'undefined' ? null : mediaPickTarget;
      var use = !!(focus && node && node.type === 'ImageBlock' && target && target.input &&
        (target.input.hasAttribute('data-insp-media-key') || target.input.hasAttribute('data-p05-row-media') || target.input.id === 'lg-imageblock-media') &&
        !(node.props && node.props.dyn && node.props.dyn.compare));
      originalOpen.apply(this, arguments);
      if (!focus && activeTarget(active || {})) return;
      active = null;
      [create, results].forEach(function (panel) { if (use) panel.setAttribute('data-p05-generation-active', ''); else panel.removeAttribute('data-p05-generation-active'); });
      form.hidden = gallery.hidden = !use;
      if (!use) return;
      var current = photoEditor.collect(node).record, prefs = readPath(current, 'props.dyn.picture_ai') || {};
      var options = (${embedFn(pictureOptions)})(prefs), count = options.count;
      var shapes = { square: 'Square', '4_3': '4:3', '16_9': '16:9', tall_3_4: 'Tall 3:4' };
      var session = active = { count: count, target: target, question: node.question_id, shape: options.shape, estimateRequest: 0 };
      summary.textContent = count + (count === 1 ? ' picture' : ' pictures, same person and style') + ' · ' + shapes[session.shape];
      generate.textContent = count === 1 ? 'Create picture' : 'Create ' + count + ' pictures';
      prompt.value = ''; tiles.textContent = ''; resultInfo.textContent = 'No pictures to review.'; cancel.hidden = true;
      setup(session); prompt.focus();
    };
  }
`;
