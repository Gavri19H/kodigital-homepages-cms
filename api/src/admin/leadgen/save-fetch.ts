export const SAVE_TIMEOUT = "The server gives no answer. Check your connection and try again.";

// A save refused because the record changed elsewhere (412). It stands beside the record's own buttons.
export const CHANGED_ELSEWHERE = "Changed in another window. Copy your change, reload, then save again.";
// The same after a press that typed nothing.
export const CHANGED_PRESS = "Changed in another window. Reload, then try again.";

// Each request in a queued save gets its own deadline. A missing answer has no HTTP status.
function saveFetchScript(fallback: boolean, name = "saveFetch") {
  return `function ${name}(url, options) {
  var signal = window.AbortSignal && typeof window.AbortSignal.timeout === 'function' && window.AbortSignal.timeout(15000);${fallback ? `
  var controller = !signal && window.AbortController && new AbortController();
  if (controller) signal = controller.signal;
  var request =` : "\n  return"} fetch(url, signal ? Object.assign({}, options, { signal: signal }) : options).then(function (reply) {
    // Fetch resolves at the headers. Wait for the body before callers can treat it as a success.
    if (${fallback ? "" : "!signal || "}typeof reply.clone !== 'function') return reply;
    return reply.clone().arrayBuffer().then(function () { return reply; }, function (error) {
      if (reply.status >= 400 && reply.status < 500) return reply;
      throw error;
    });
  }).catch(function (error) {
    if ((signal && signal.aborted) || (error && error.name === 'TimeoutError')) throw new Error('${SAVE_TIMEOUT}');
    throw error;
  });${fallback ? `
  if (signal && !controller) return request;
  var timer;
  var deadline = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      reject(new Error('${SAVE_TIMEOUT}'));
      if (controller) controller.abort();
    }, 15000);
  });
  return Promise.race([request, deadline]).finally(function () { clearTimeout(timer); });` : ""}
}`;
}

// The classic editor also embeds SAVE_FETCH. Keep its script unchanged.
export const SAVE_FETCH = saveFetchScript(false);
export const SAVE_FETCH_WITH_FALLBACK = saveFetchScript(true);

// Keep the identity of a create until its response, including the body, is
// confirmed. Separate endpoints (including each copy source) are independent.
// Some hosts still embed the classic SAVE_FETCH, so give creates their own deadline.
export const CREATE_FETCH = `
  ${saveFetchScript(true, "sendCreation")}
  function newCreationId() {
    var signs = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', time = Date.now(), id = '', i;
    var chance = window.crypto.getRandomValues(new Uint8Array(16));
    for (i = 0; i < 10; i++) { id = signs.charAt(time % 32) + id; time = Math.floor(time / 32); }
    for (i = 0; i < 16; i++) id += signs.charAt(chance[i] % 32);
    return id;
  }
  var creationIds = new Map();
  function createFetch(url, options) {
    var key = url + ' ' + (options.copyTarget || '');
    var pending = creationIds.has(key);
    if (!pending) creationIds.set(key, newCreationId());
    options.headers['X-Creation-Id'] = creationIds.get(key);
    return sendCreation(url, options).then(function (reply) {
      if (reply.status >= 400 && reply.status < 500) {
        if (!pending) creationIds.delete(key);
        return reply;
      }
      if (!reply.ok) throw new Error();
      return reply.clone().json().then(function (row) {
        if (!row || !(row.public_id || row.id)) throw new Error();
        creationIds.delete(key);
        return reply;
      });
    });
  }`;
