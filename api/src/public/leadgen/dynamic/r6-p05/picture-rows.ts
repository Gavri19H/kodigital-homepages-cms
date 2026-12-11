// One question per table. Preserve the runtime's answer value type when rebuilding a pick.
export const answerPictureEditorScript = String.raw`
  function mountPhotoRows(slot, ctx) {
    var question = photoSelect(slot, 'Question'), status = photoEl('p'), table = photoEl('table'), body = photoEl('tbody');
    status.setAttribute('role', 'status'); slot.appendChild(status);
    table.className = 'table'; table.setAttribute('aria-label', 'Picture for each answer');
    var head = photoEl('thead'), header = photoEl('tr');
    ['Answer', 'Picture'].forEach(function (label) { var cell = photoEl('th', label); cell.setAttribute('scope', 'col'); header.appendChild(cell); });
    head.appendChild(header); table.appendChild(head); table.appendChild(body); slot.appendChild(table);
    var stored, rows = [], questions, questionId, request, record, version = 0;
    var path = pictureGroup + 'per_answer';
    var add = photoButton(slot, 'Add picture for an answer', function () {
      var options = questions.get(questionId) || [], unused = options.find(function (item) {
        return !rows.some(function (row) { return String(row.value) === String(item.value); });
      });
      if (!unused || rows.length >= 50) return;
      rows.push({ answer: questionId, value: unused.value, media: '', alt: unused.label });
      render(); photoEditor.onInput(ctx.controlId);
    });
    function setEnabled() {
      var control = slot.closest('[data-insp-entry]');
      var toggle = control && control.querySelector('[data-p05-changes]');
      var enabled = toggle ? toggle.checked : readPath(record, pictureGroup + 'picture_changes') === true;
      add.disabled = !enabled || !questions.has(questionId) || rows.length >= 50 || !questions.get(questionId).some(function (item) {
        return !rows.some(function (row) { return String(item.value) === String(row.value); });
      });
      question.disabled = !enabled || !!rows.length;
      if (!enabled && !rows.length) status.textContent = 'Turn on Picture changes with an answer to add pictures.';
    }
    function render() {
      body.textContent = ''; var draw = ++version;
      rows.forEach(function (row, i) {
        var tr = photoEl('tr'), answerCell = photoEl('td'), mediaCell = photoEl('td');
        var select = photoSelect(answerCell, 'Answer'); var items = questions.get(row.answer) || [];
        var selected = items.findIndex(function (item) { return String(item.value) === String(row.value); });
        if (selected === -1) photoOption(select, '-1', String(row.value));
        items.forEach(function (item, index) { photoOption(select, String(index), item.label); }); select.value = String(selected);
        select.addEventListener('change', function () { var chosen = (questions.get(row.answer) || [])[Number(select.value)]; if (chosen) row.value = chosen.value; });
        var media = photoInput(mediaCell, 'Picture', 'text', 'data-p05-row-media'), alt = photoInput(mediaCell, 'Description', 'text', 'data-p05-row-alt');
        media.value = row.media; alt.value = row.alt;
        function edit() { row.media = media.value; row.alt = alt.value; }
        [media, alt].forEach(function (field) { field.addEventListener('input', edit); field.addEventListener('change', edit); });
        photoButton(mediaCell, 'Choose picture', function () {
          if (typeof openMediaPicker !== 'function') return;
          openMediaPicker({ input: media, onpick: function () {
            if (version !== draw || rows.indexOf(row) < 0) return;
            row.media = media.value; photoEditor.onInput(ctx.controlId);
          } });
        });
        photoButton(mediaCell, 'Remove', function () { rows.splice(i, 1); render(); photoEditor.onInput(ctx.controlId); });
        tr.appendChild(answerCell); tr.appendChild(mediaCell); body.appendChild(tr);
      });
      setEnabled();
    }
    question.addEventListener('change', function () { questionId = question.value; setEnabled(); });
    var panel = slot.closest('[data-insp-entry]');
    if (panel) panel.addEventListener('change', function (event) { if (event.target.hasAttribute('data-p05-changes')) { status.textContent = ''; setEnabled(); } });
    function localQuestions(components, before, savedRef) {
      var found = [], done = false;
      function visit(nodes) {
        (nodes || []).forEach(function (node) {
          if (done) return;
          if (node.question_id === before) { done = true; return; }
          var choices = node.choices;
          if (node.type === 'TwoButtonYesNo' && !choices) choices = [{ label: node.props && node.props.yesLabel || 'Yes', value: true }, { label: node.props && node.props.noLabel || 'No', value: false }];
          if (node.internal_field && choices && choices.length && node.question_id) {
            found.push({ node: node, choices: choices });
          }
          visit(node.children);
        });
      }
      visit(components);
      if (!done) return Promise.resolve([]);
      return Promise.all(found.map(function (item) {
        var q = item.node, safe = q.question_id.replace(/[^A-Za-z0-9_-]/gu, '_'), primary = q.question_key && 'answer:' + q.question_key;
        var alias = 'answer:q_' + safe;
        function choice(id) {
          return { id: savedRef === id ? id : primary || id, label: q.props && q.props.label || q.internal_field, choices: item.choices };
        }
        if (safe === q.question_id || (primary && savedRef.indexOf(alias + '_') !== 0)) return choice(alias);
        return crypto.subtle.digest('SHA-1', new TextEncoder().encode(q.question_id)).then(function (digest) {
          var suffix = Array.from(new Uint8Array(digest, 0, 3), function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
          return choice(alias + '_' + suffix);
        });
      }));
    }
    slot.readPhoto = function (rec) {
      record = rec; stored = readPath(rec, path); rows = Array.isArray(stored) ? JSON.parse(JSON.stringify(stored)) : [];
      questionId = rows.length ? rows[0].answer : '';
      questions = new Map(); question.textContent = ''; photoOption(question, '', 'Choose a question');
      if (questionId) photoOption(question, questionId, questionId); question.value = questionId;
      status.textContent = ''; render();
      var token = request = {}, model = photoEditor.studio && photoEditor.studio.state();
      if (!model || typeof fetch !== 'function') return;
      var savedRef = questionId;
      var pending = p05QuoteIds(ctx).then(function (ids) {
        if (!ids.length) return Promise.all([localQuestions(model.content && model.content.components, rec.question_id, savedRef)]);
        return Promise.all(ids.map(function (id) {
          var query = 'quote_id=' + encodeURIComponent(id);
          var scope = query + '&section_id=' + encodeURIComponent(model.public_id || '') + '&before=' + encodeURIComponent(rec.question_id);
          return Promise.all([pickerJson('/api/admin/leadgen/dyn/variables?' + scope), pickerJson('/api/admin/leadgen/dyn/l6/condition-choices?' + query)]).then(function (data) {
            var answers = data[0].groups.find(function (group) { return group.group === 'Answers'; });
            var items = (answers ? answers.items : []).filter(function (item) { return (data[1].choices[item.id] || []).length; });
            var scoped = items.map(function (item) { return { id: item.id, label: item.label, choices: data[1].choices[item.id] }; });
            if (!savedRef || !data[1].choices[savedRef] || scoped.some(function (q) { return q.id === savedRef; })) return scoped;
            return pickerJson('/api/admin/leadgen/dyn/l1/variables?answer_refs=1&' + query).then(function (refs) {
              var all = refs.groups[0].items, saved = all.find(function (ref) { return ref.id === savedRef; });
              var current = saved && scoped.find(function (q) { return all.some(function (ref) { return ref.id === q.id && ref.questionId === saved.questionId; }); });
              if (current) current.id = savedRef;
              return scoped;
            });
          });
        }));
      });
      pending.then(function (groups) {
        if (token !== request) return;
        question.textContent = ''; photoOption(question, '', 'Choose a question');
        groups.forEach(function (items) { items.forEach(function (item) {
          if (!questions.has(item.id)) { questions.set(item.id, []); photoOption(question, item.id, item.label); }
          var choices = questions.get(item.id);
          item.choices.forEach(function (choice) { if (!choices.some(function (seen) { return String(seen.value) === String(choice.value); })) choices.push(choice); });
        }); });
        if (questionId && !questions.has(questionId)) photoOption(question, questionId, questionId + ' (stored)');
        question.value = questionId;
        // Loading the choices must not replace a focused media target or discard a typing selection.
        Array.prototype.forEach.call(body.querySelectorAll('select'), function (select, i) {
          var row = rows[i], items = questions.get(row.answer) || [];
          var selected = items.findIndex(function (item) { return String(item.value) === String(row.value); });
          select.textContent = ''; if (selected === -1) photoOption(select, '-1', String(row.value));
          items.forEach(function (item, index) { photoOption(select, String(index), item.label); }); select.value = String(selected);
        }); setEnabled();
      }).catch(function (err) { if (token === request) status.textContent = err.message; });
    };
    slot.savePhoto = function (scratch) {
      if (JSON.stringify(stored || []) === JSON.stringify(rows)) return;
      if (readPath(scratch, pictureGroup + 'picture_changes') === true) writePath(scratch, path, rows.length ? rows : undefined);
    };
  }
`;
