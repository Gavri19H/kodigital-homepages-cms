// The one button beside a save refused because an older funnel is in the way (look/engine-guard.ts explainRefusal). The
// section editor, the funnel board and the Variables tab put it after the refusal's own sentence. ES5: it stands in their scripts.
// `editCopy` = what makes the copy, where a copy can be made (the section editor); elsewhere the button leads, in a new tab
// so nothing typed is lost, to "Move to the new engine" of the older funnel.
export const ENGINE_REFUSAL_SCRIPT = `
  function engineRefusal(body) {
    if (!body || (body.how !== 'Use Move to the new engine' && body.error !== "This save would switch the funnel's engine")) return '';
    return body.fix_url ? 'Move to the new engine first.' : 'Engines would switch. Check the funnel.';
  }`;

export const ENGINE_WAY_SCRIPT = `
  function engineWay(body, editCopy) {
    if (!body || !body.fix_url) { return null; }
    var saved = document.getElementById('lg-quote-ok');
    if (saved) { saved.hidden = true; } // the green "Saved." of an earlier save doesn't stand beside a refusal
    var copies = (editCopy && body.copy_for) || [];
    var way = document.createElement(copies.length ? 'button' : 'a');
    if (copies.length) {
      way.setAttribute('type', 'button');
      way.textContent = 'Edit a copy';
      way.addEventListener('click', function () { editCopy(copies); });
    } else {
      way.setAttribute('href', body.fix_url);
      way.setAttribute('target', '_blank');
      way.setAttribute('rel', 'noopener');
      way.textContent = 'Move to the new engine';
    }
    way.className = 'btn btn-sm btn-outline';
    way.setAttribute('data-engine-way', '');
    way.setAttribute('style', 'margin-left:8px;border:1px solid currentColor'); // a button also on the red box, which takes the outline away
    return way;
  }
`;
