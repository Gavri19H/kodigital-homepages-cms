// Embedded in the GA4 head before the tag loads. An automatic history view
// can override both gtag defaults, even with the *previous* raw URL. Clean
// the final collection fields without changing history or disabling a view.
export function protectGoogleViews(w: any, clean: (address: string) => string): void {
  // Preserve other fields byte for byte, including repeated keys and batches.
  function fields(text: string): string {
    return text.replace(/(^|[?&\r\n])((?:ep\.)?(?:dl|dr|page_location|page_referrer)=)([^&#\r\n]*)/gi,
      function (all, separator, key, value) {
        var address = new URLSearchParams("v=" + value).get("v") || "";
        try {
          var safe = clean(address);
          if (safe === address) return all;
          return separator + key + encodeURIComponent(safe);
        } catch (error) { return separator + key; }
      });
  }
  function collect(input: any): string | null {
    var url = typeof input === "string" ? input : input && (input.url || input.href);
    if (typeof url !== "string" || url.indexOf("/collect") < 0) return null;
    try {
      var parsed = new URL(url, w.location.href);
      if (/(^|\.)(google-analytics\.com|analytics\.google\.com|stats\.g\.doubleclick\.net)$/i.test(parsed.hostname)
          && /^\/(?:g\/|j\/|r\/)?collect\/?$/.test(parsed.pathname)) return fields(url);
    } catch (error) { /* Let the native transport handle invalid URLs. */ }
    return null;
  }
  function body(data: any): any {
    if (typeof data === "string") return fields(data);
    if (data instanceof URLSearchParams) return new URLSearchParams(fields(data.toString()));
    return data;
  }
  var fetch = w.fetch;
  if (fetch) w.fetch = function (this: any, input: any, init: any) {
    var url = collect(input);
    if (url === null) return fetch.apply(this, arguments);
    if (w.Request && input instanceof w.Request) {
      var request = new w.Request(input, init);
      var target = new w.Request(url, request);
      if (!request.body) return fetch.call(w, target);
      return request.text().then(function (text: string) {
        return fetch.call(w, target, { body: fields(text) });
      });
    }
    if (init && init.body != null) {
      var options = Object.create(init);
      Object.defineProperty(options, "body", { value: body(init.body), enumerable: true });
      return fetch.call(this, url, options);
    }
    arguments[0] = url;
    return fetch.apply(this, arguments);
  };
  var beacon = w.navigator && w.navigator.sendBeacon;
  if (beacon) w.navigator.sendBeacon = function (this: any, input: any, data: any) {
    var url = collect(input);
    return url === null ? beacon.apply(this, arguments) : beacon.call(this, url, body(data));
  };
  var xhr = w.XMLHttpRequest && w.XMLHttpRequest.prototype;
  if (xhr) {
    var open = xhr.open, send = xhr.send, hits = new WeakSet();
    xhr.open = function (this: any) {
      var url = collect(arguments[1]);
      if (url === null) hits.delete(this);
      else { hits.add(this); arguments[1] = url; }
      return open.apply(this, arguments);
    };
    xhr.send = function (this: any) {
      if (hits.has(this) && arguments.length) arguments[0] = body(arguments[0]);
      return send.apply(this, arguments);
    };
  }
  var image = w.HTMLImageElement && w.HTMLImageElement.prototype;
  var source = image && Object.getOwnPropertyDescriptor(image, "src");
  if (source && source.configurable && source.set) {
    var set = source.set;
    source.set = function (this: any, value: string) { set.call(this, collect(value) || value); };
    Object.defineProperty(image, "src", source);
  }
}
