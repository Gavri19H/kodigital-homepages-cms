// Leave the governed link, its click tracking and the impression observer
// intact. A hidden card has no intersection until the visitor reveals it.
function revealReserve(event: Event) {
  if (!(event.target instanceof Element)) return;
  const mount = event.currentTarget as Element;
  const dismiss = event.target.closest("[data-lg-dismiss-card]");
  if (!dismiss && !event.target.closest("a.lg-banner")) return;
  const trigger = dismiss ? "dismiss" : "click";
  const next = mount.querySelector<HTMLElement>('[data-lg-reserve="' + trigger + '"][hidden]');
  if (!next) return;
  if (dismiss) {
    dismiss.previousElementSibling?.remove();
    dismiss.remove();
  }
  next.hidden = false;
  next.style.removeProperty("display");
  if (!mount.querySelector("[data-lg-reserve][hidden]")) {
    mount.querySelectorAll("[data-lg-dismiss-card]").forEach(button => button.remove());
  }
}

// The deferred engine runs after the server-rendered mounts exist. Keep
// unrelated clicks (questions, payment retries) out of the card handler.
if (typeof document !== "undefined" && typeof Element !== "undefined") {
  document.querySelectorAll("[data-lg-banners]").forEach(mount => {
    mount.addEventListener("click", revealReserve, true);
  });
}
