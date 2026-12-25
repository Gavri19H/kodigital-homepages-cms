export const SAVE_TIMEOUT = "The server gives no answer. Check your connection and try again.";

// Each request in a queued save gets its own deadline. A missing answer has no HTTP status.
export const SAVE_FETCH = `function saveFetch(url, options) {
  var signal = window.AbortSignal?.timeout?.(15000);
  return fetch(url, signal ? Object.assign({}, options, { signal: signal }) : options).catch(function (error) {
    if (error && error.name === 'TimeoutError') throw new Error('${SAVE_TIMEOUT}');
    throw error;
  });
}`;
