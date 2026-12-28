// T152: the finding itself may wrap at 900px and below. Summaries, headings
// and hints retain their one-line checks. A wrapped sentence must fit in full.
export const wraps = `(e => innerWidth <= 900 && e.matches("[data-check-said]:not(summary *)"))`;
export const clipped = `(e => {
  const range = document.createRange();
  range.selectNodeContents(e);
  const box = e.getBoundingClientRect();
  return !e.innerText.trim() || box.width <= 0 || box.height <= 0 ||
    e.scrollHeight > e.clientHeight || e.scrollWidth > e.clientWidth ||
    [...range.getClientRects()].some(r => r.left < box.left || r.right > box.right ||
      r.top < box.top || r.bottom > box.bottom);
})`;
