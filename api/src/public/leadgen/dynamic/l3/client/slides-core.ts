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

// L6a-27 K6a-24: the one "Pause while touched" rule (show_as.pause_while_touched),
// read by Slides and by lane 7a's Reviews and Story slides.
export function pausesWhileTouched(options: { pause_while_touched?: boolean } | undefined): boolean {
  return options?.pause_while_touched === true;
}
