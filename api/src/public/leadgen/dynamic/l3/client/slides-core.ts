export function nextIndex(current: number, delta: number, count: number): number {
  return Math.max(0, Math.min(count - 1, current + delta));
}

export function swipeDirection(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) <= 40 || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

export function finishDelayMs(autoplay_s = 0): number {
  return autoplay_s * 1000;
}

// R3 N-5: a slide's own picked time wins; 0 or none keeps the Auto-play time.
export function slideDelayMs(index: number, autoplay_s = 0, times?: number[]): number {
  return finishDelayMs((times && times[index]) || autoplay_s);
}
