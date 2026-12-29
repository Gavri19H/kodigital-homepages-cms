// Move the single live bar, including its Back control, and preserve its exact desktop position.
export function phoneProgress(doc: any): void {
  const root = doc.querySelector(".lg-frame--m-progress-in_card");
  const bar = root?.querySelector(":scope > .lg-frame-progress");
  const slot = root?.querySelector(":scope > .lg-frame-slot");
  const view = doc.defaultView;
  if (!root || !slot || !bar || !view || bar.hasAttribute("data-lg-phone-slot")) return;
  const limit = view.getComputedStyle(root).getPropertyValue("--lg-bp-mobile-max").trim();
  if (!limit) return;
  const phone = view.matchMedia("(max-width: " + limit + ")");
  const home = doc.createComment("progress");
  bar.before(home);
  bar.setAttribute("data-lg-phone-slot", "");
  function move() {
    if (phone.matches) slot.prepend(bar);
    else home.after(bar);
  }
  move();
  phone.addEventListener("change", move);
}
