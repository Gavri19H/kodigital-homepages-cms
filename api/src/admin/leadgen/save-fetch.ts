export const SAVE_TIMEOUT = "The server gives no answer. Check your connection and try again.";

// A save refused because the record changed elsewhere (412). It stands beside the record's own buttons.
export const CHANGED_ELSEWHERE = "Changed in another window. Copy your change, reload, then save again.";
// The same after a press that typed nothing.
export const CHANGED_PRESS = "Changed in another window. Reload, then try again.";

// Each request in a queued save gets its own deadline. A missing answer has no HTTP status.
export const SAVE_FETCH = `function saveFetch(url, options) {
  var signal = window.AbortSignal && typeof window.AbortSignal.timeout === 'function' && window.AbortSignal.timeout(15000);
  return fetch(url, signal ? Object.assign({}, options, { signal: signal }) : options).then(function (reply) {
    // Fetch resolves at the headers. Wait for the body before callers can treat it as a success.
    if (!signal || typeof reply.clone !== 'function') return reply;
    return reply.clone().arrayBuffer().then(function () { return reply; }, function (error) {
      if (reply.status >= 400 && reply.status < 500) return reply;
      throw error;
    });
  }).catch(function (error) {
    if ((signal && signal.aborted) || (error && error.name === 'TimeoutError')) throw new Error('${SAVE_TIMEOUT}');
    throw error;
  });
}`;
