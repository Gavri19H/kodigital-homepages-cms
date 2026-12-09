export interface SchedulePart {
  id: string;
  enter: "fade" | "fade_up" | "slide" | "pop" | "none" | "theme";
  start: "show" | "delay" | "after_prev" | "scroll";
  delay: number;
  countUp?: number;
  reveal?: number;
}

export interface ScheduleRow {
  id: string;
  start: number | null;
  end: number | null;
  after?: string;
}

export function scheduleParts(parts: SchedulePart[], enterMs: number): ScheduleRow[] {
  let previousEnd: number | null = 0;
  return parts.map((part, index) => {
    if (part.start === "scroll") {
      previousEnd = null;
      return { id: part.id, start: null, end: null };
    }
    let start = part.delay;
    if (part.start === "after_prev") {
      if (previousEnd === null) {
        return { id: part.id, start: null, end: null, after: parts[index - 1]!.id };
      }
      start += previousEnd;
    }
    const enter = part.enter === "none" ? 0 : enterMs / 1000;
    previousEnd = start + Math.max(enter, part.countUp ?? 0, part.reveal ?? 0);
    return { id: part.id, start: Math.round(start * 100) / 100, end: Math.round(previousEnd * 100) / 100 };
  });
}
