// A hidden-typing input (L2) stops its own input event, so a copy button on
// the same screen never hears it. Listen in the capture phase, before the
// input does, and repaint one microtask later, once L2 has read the new value
// into page memory. Nothing is read or stored here. Pages without a copy
// button never add the listener; a pack adds it once.
let listening = false;
export function onTyping(paint: () => void): void {
  if (!listening) document.addEventListener("input", () => queueMicrotask(paint), true);
  listening = true;
}
