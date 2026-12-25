// OL-07: names a pixel can't take. client/pixels.ts leaves a name alone when the page already has it ("in window"),
// so a pixel under such a name never sends. The one-word names of a browser window (TypeScript's lib.dom, compared with
// the window of Chromium 1223), the language's own names and what every object inherits.
const TAKEN = new Set((
  "Accelerometer Animation Array ArrayBuffer Atomics Attr Audio BigInt BigInt64Array BigUint64Array Blob Boolean " +
  "CSS Cache Clipboard Comment Credential Crypto DataView Date Document Element Error EvalError Event External " +
  "Fence File Float32Array Float64Array Function GPU Gamepad Geolocation Gyroscope HID Headers Highlight History " +
  "Image Infinity Ink Int16Array Int32Array Int8Array Intl Iterator JSON Keyboard Location Lock Map Math NaN " +
  "Navigation Navigator Node Notification Number Object Observable Option Origin Performance Permissions Plugin " +
  "Presentation Profiler Promise Proxy Range RangeError ReferenceError Reflect RegExp Request Response Sanitizer " +
  "Scheduler Scheduling Screen Selection Sensor Serial Set Storage String Subscriber Summarizer Symbol SyntaxError " +
  "Temporal Text Touch Translator TypeError URIError URL USB Uint16Array Uint32Array Uint8Array Uint8ClampedArray " +
  "Viewport WeakMap WeakRef WeakSet WebAssembly Window Worker Worklet __defineGetter__ __defineSetter__ " +
  "__lookupGetter__ __lookupSetter__ __proto__ addEventListener alert atob blur btoa caches cancelAnimationFrame " +
  "cancelIdleCallback captureEvents chrome clearInterval clearTimeout clientInformation close closed confirm " +
  "console constructor cookieStore crashReport createImageBitmap credentialless crossOriginIsolated crypto " +
  "customElements decodeURI decodeURIComponent devicePixelRatio dispatchEvent document documentPictureInPicture " +
  "encodeURI encodeURIComponent escape eval event external fence fetch fetchLater find focus frameElement frames " +
  "getComputedStyle getScreenDetails getSelection globalThis hasOwnProperty history indexedDB innerHeight " +
  "innerWidth isFinite isNaN isPrototypeOf isSecureContext launchQueue length localStorage location locationbar " +
  "matchMedia menubar moveBy moveTo name navigation navigator offscreenBuffering onabort onafterprint " +
  "onanimationcancel onanimationend onanimationiteration onanimationstart onappinstalled onauxclick onbeforeinput " +
  "onbeforeinstallprompt onbeforematch onbeforeprint onbeforetoggle onbeforeunload onblur oncancel oncanplay " +
  "oncanplaythrough onchange onclick onclose oncommand oncontextlost oncontextmenu oncontextrestored oncuechange " +
  "ondblclick ondevicemotion ondeviceorientation ondeviceorientationabsolute ondrag ondragend ondragenter " +
  "ondragleave ondragover ondragstart ondrop ondurationchange onemptied onended onerror onfocus onformdata " +
  "ongamepadconnected ongamepaddisconnected ongotpointercapture onhashchange oninput oninvalid onkeydown onkeypress " +
  "onkeyup onlanguagechange onload onloadeddata onloadedmetadata onloadstart onlostpointercapture onmessage " +
  "onmessageerror onmousedown onmouseenter onmouseleave onmousemove onmouseout onmouseover onmouseup onmousewheel " +
  "onoffline ononline onorientationchange onpagehide onpagereveal onpageshow onpageswap onpause onplay onplaying " +
  "onpointercancel onpointerdown onpointerenter onpointerleave onpointermove onpointerout onpointerover " +
  "onpointerrawupdate onpointerup onpopstate onprogress onratechange onrejectionhandled onreset onresize onscroll " +
  "onscrollend onsearch onsecuritypolicyviolation onseeked onseeking onselect onselectionchange onselectstart " +
  "onslotchange onstalled onstorage onsubmit onsuspend ontimeupdate ontoggle ontouchcancel ontouchend ontouchmove " +
  "ontouchstart ontransitioncancel ontransitionend ontransitionrun ontransitionstart onunhandledrejection onunload " +
  "onvolumechange onwaiting onwebkitanimationend onwebkitanimationiteration onwebkitanimationstart " +
  "onwebkittransitionend onwheel open opener orientation origin originAgentCluster outerHeight outerWidth " +
  "pageXOffset pageYOffset parent parseFloat parseInt performance personalbar postMessage print prompt " +
  "propertyIsEnumerable queryLocalFonts queueMicrotask releaseEvents removeEventListener reportError " +
  "requestAnimationFrame requestIdleCallback resizeBy resizeTo scheduler screen screenLeft screenTop screenX " +
  "screenY scroll scrollBy scrollTo scrollX scrollY scrollbars self sessionStorage setInterval setTimeout " +
  "sharedStorage showDirectoryPicker showOpenFilePicker showSaveFilePicker speechSynthesis status statusbar stop " +
  "structuredClone styleMedia toLocaleString toString toolbar top trustedTypes undefined unescape valueOf viewport " +
  "visualViewport webkitURL when window"
).split(" "));
// The visitor page's own names: __LG_DYN__, __lgP, __LST_CTX, __lstMat.
const PAGE = /^__(?:lg|lst)/i;

export function isTakenPageName(name: string): boolean {
  return TAKEN.has(name) || PAGE.test(name);
}
