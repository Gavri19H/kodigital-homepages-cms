// OL-07: names a pixel can't take. client/pixels.ts leaves a name alone when the page already has it ("in window"),
// so a pixel under such a name never sends. Every one-word name of a browser window (TypeScript's lib.dom), the
// language's own names and what every object inherits.
const TAKEN = new Set((
  "Animation Array ArrayBuffer Atomics Attr Audio BigInt BigInt64Array BigUint64Array Blob Boolean Cache Clipboard " +
  "Comment Credential Crypto DataView Date Document Element Error EvalError Event External File Float32Array " +
  "Float64Array Function Gamepad Geolocation Headers Highlight History Image Infinity Int16Array Int32Array " +
  "Int8Array Intl JSON Location Lock Map Math NaN Navigator Node Notification Number Object Option Performance " +
  "Permissions Plugin Promise Proxy Range RangeError ReferenceError Reflect RegExp Report Request Response Screen " +
  "Selection Set SharedArrayBuffer Storage String Symbol SyntaxError Text Touch TypeError URIError URL Uint16Array " +
  "Uint32Array Uint8Array Uint8ClampedArray WeakMap WeakRef WeakSet WebAssembly Window Worker Worklet " +
  "__defineGetter__ __defineSetter__ __lookupGetter__ __lookupSetter__ __proto__ addEventListener alert atob blur " +
  "btoa caches cancelAnimationFrame cancelIdleCallback captureEvents chrome clearInterval clearTimeout " +
  "clientInformation close closed confirm console constructor cookieStore createImageBitmap crossOriginIsolated " +
  "crypto customElements decodeURI decodeURIComponent devicePixelRatio dispatchEvent document encodeURI " +
  "encodeURIComponent escape eval event external fetch find focus frameElement frames getComputedStyle getSelection " +
  "globalThis hasOwnProperty history indexedDB innerHeight innerWidth isFinite isNaN isPrototypeOf isSecureContext " +
  "length localStorage location locationbar matchMedia menubar moveBy moveTo name navigation navigator onabort " +
  "onafterprint onanimationcancel onanimationend onanimationiteration onanimationstart onauxclick onbeforeinput " +
  "onbeforematch onbeforeprint onbeforetoggle onbeforeunload onblur oncancel oncanplay oncanplaythrough onchange " +
  "onclick onclose oncontextlost oncontextmenu oncontextrestored oncopy oncuechange oncut ondblclick ondevicemotion " +
  "ondeviceorientation ondeviceorientationabsolute ondrag ondragend ondragenter ondragleave ondragover ondragstart " +
  "ondrop ondurationchange onemptied onended onerror onfocus onformdata ongamepadconnected ongamepaddisconnected " +
  "ongotpointercapture onhashchange oninput oninvalid onkeydown onkeypress onkeyup onlanguagechange onload " +
  "onloadeddata onloadedmetadata onloadstart onlostpointercapture onmessage onmessageerror onmousedown onmouseenter " +
  "onmouseleave onmousemove onmouseout onmouseover onmouseup onoffline ononline onorientationchange onpagehide " +
  "onpagereveal onpageshow onpageswap onpaste onpause onplay onplaying onpointercancel onpointerdown onpointerenter " +
  "onpointerleave onpointermove onpointerout onpointerover onpointerrawupdate onpointerup onpopstate onprogress " +
  "onratechange onrejectionhandled onreset onresize onscroll onscrollend onsecuritypolicyviolation onseeked " +
  "onseeking onselect onselectionchange onselectstart onslotchange onstalled onstorage onsubmit onsuspend " +
  "ontimeupdate ontoggle ontouchcancel ontouchend ontouchmove ontouchstart ontransitioncancel ontransitionend " +
  "ontransitionrun ontransitionstart onunhandledrejection onunload onvolumechange onwaiting onwebkitanimationend " +
  "onwebkitanimationiteration onwebkitanimationstart onwebkittransitionend onwheel open opener orientation origin " +
  "originAgentCluster outerHeight outerWidth pageXOffset pageYOffset parent parseFloat parseInt performance " +
  "personalbar postMessage print prompt propertyIsEnumerable queueMicrotask releaseEvents removeEventListener " +
  "reportError requestAnimationFrame requestIdleCallback resizeBy resizeTo scheduler screen screenLeft screenTop " +
  "screenX screenY scroll scrollBy scrollTo scrollX scrollY scrollbars self sessionStorage setInterval setTimeout " +
  "speechSynthesis status statusbar stop structuredClone toLocaleString toString toolbar top trustedTypes undefined " +
  "unescape valueOf visualViewport webkitURL window"
).split(" "));
// The visitor page's own names: __LG_DYN__, __lgP, __LST_CTX, __lstMat.
const PAGE = /^__(?:lg|lst)/i;

export function isTakenPageName(name: string): boolean {
  return TAKEN.has(name) || PAGE.test(name);
}
