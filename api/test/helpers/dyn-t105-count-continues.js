// T105, do the Continues of two screens in a row stand under the same finger? It reads places only: sends nothing, changes nothing, prints no text, name, address or id.
// 1. Set the window to 390 wide (later once more, from the start, at 1280) and open the funnel. Walk it in ONE page load: a reload empties the memory.
// 2. Screen 1, once it stands still: run this whole file (console: paste it; Playwright: await page.evaluate(fs.readFileSync(file, "utf8"))). It measures screen 1 and gives "screen 1 measured".
// 3. After EVERY press that shows another screen, once that stands still and before you scroll: run t105() exactly once (Playwright: await page.evaluate("t105()")), also on screens without a Continue.
// 4. Walk on by single real taps or clicks (never two quick ones, never element.click()): the place where a screen is left is taken at the tap itself, because you may have scrolled. No Continue tapped: the place from step 3 counts.
// 5. On the last screen, after its t105(): t105("end") gives the result as JSON. "screens" must equal the screens you saw. Back or a skipped screen: start again.
// 6. overlap = the areas touch; near = centres at most 40 px apart; pairs without a Continue on both screens count in "pairs", never in the other two.
(() => {
  const w = window;
  if (!w.t105) {
    const seen = [], POPUP = 'dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"],.lg-dyn-popup-host,[class*="lg-dyn-popup--"]';
    const places = () => [...document.querySelectorAll("[data-lg-continue],[data-lg-vgo]")]
      .filter((e) => !e.closest(POPUP) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth)
      .map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }));
    addEventListener("click", (e) => {
      const at = e.isTrusted && e.target instanceof Element && e.target.closest("[data-lg-continue],[data-lg-vgo]");
      // The last tap counts: an earlier one may have been refused, because an answer was missing.
      if (at && !at.closest(POPUP) && seen.length) seen[seen.length - 1].left = places();
    }, { capture: true, passive: true });
    const result = () => {
      const by = [];
      for (let i = 1; i < seen.length; i++) {
        const from = seen[i - 1].left || seen[i - 1].came, to = seen[i].came;
        let overlap = false, apart = Infinity;
        for (const a of from) for (const b of to) {
          if (Math.min(a.r, b.r) > Math.max(a.l, b.l) && Math.min(a.b, b.b) > Math.max(a.t, b.t)) overlap = true;
          apart = Math.min(apart, Math.hypot((a.l + a.r - b.l - b.r) / 2, (a.t + a.b - b.t - b.b) / 2));
        }
        const both = apart < Infinity;
        by.push({ pair: `${i} to ${i + 1}`, both, overlap, near: apart <= 40, apart: both ? Math.round(apart) : null });
      }
      const files = [...performance.getEntriesByType("resource").map((e) => e.name), ...[...document.scripts].map((s) => s.src)];
      const has = (what) => files.some((f) => what.test(f)), older = has(/\/lg\/runtime\/\d+\.js/), newer = has(/\/lg\/runtime\/dyn\/engine\b/);
      return JSON.stringify({ width: innerWidth, screens: seen.length, pairs: by.length, both: by.filter((p) => p.both).length,
        overlap: by.filter((p) => p.overlap).length, near: by.filter((p) => p.near).length, by,
        fHistory: has(/\/f-history\b/), engine: older && newer ? "both" : newer ? "newer" : older ? "older" : "not found" });
    };
    w.t105 = (what) => what === "end" ? result() : `screen ${seen.push({ came: places(), left: null })} measured`;
  }
  return w.t105();
})()
