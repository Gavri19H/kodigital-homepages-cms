export interface SchedulePart {
  id: string;
  enter: "fade" | "fade_up" | "fade_down" | "slide" | "pop" | "grow" | "none" | "theme";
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

export function scheduleParts(parts: SchedulePart[], enterMs: number, sectionGap?: number): ScheduleRow[] {
  let previousEnd: number | null = 0;
  return parts.map((part, index) => {
    if (part.start === "scroll") {
      previousEnd = null;
      return { id: part.id, start: null, end: null };
    }
    const sectionTimed = sectionGap !== undefined && part.start === "show" && index > 0;
    const followsPrevious = sectionTimed || part.start === "after_prev";
    let start = sectionTimed ? sectionGap : part.delay;
    if (followsPrevious) {
      if (previousEnd === null) {
        return { id: part.id, start: null, end: null, after: parts[index - 1]!.id };
      }
      start += previousEnd;
    }
    const enter = part.enter === "none" ? 0 : enterMs / 1000;
    previousEnd = start + Math.max(enter, part.countUp ?? 0, part.reveal ?? 0);
    if (sectionGap !== undefined) {
      // Also name a known predecessor so playback can keep the full gap if its entry runs late.
      const row: ScheduleRow = { id: part.id, start, end: previousEnd };
      if (followsPrevious && index > 0) row.after = parts[index - 1]!.id;
      return row;
    }
    return { id: part.id, start: Math.round(start * 100) / 100, end: Math.round(previousEnd * 100) / 100 };
  });
}
