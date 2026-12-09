const looks = ["plain", "boxes", "flip_cards", "bar_empties", "banner"] as const;
export type TimerLook = (typeof looks)[number];
export type TimerProps = { timer_id?: string; digits_look?: TimerLook; bar_that_empties?: "smoothly" | "second" };
type Issue = { path: string; code: string; message: string };

export function readTimerProps(props: unknown = {}, issues?: Issue[]): TimerProps {
  const result: TimerProps = {};
  if (!props || typeof props !== "object" || Array.isArray(props)) {
    issues?.push({ path: "props", code: "invalid_timer", message: "Use an object for the Timer settings." });
    return result;
  }
  const stored = props as Record<string, unknown>;
  // Values assigns these IDs in l1/area.ts. Sections can validate the shape before a quote is picked.
  if (typeof stored.timer_id === "string" && /^t[0-9]{1,4}$/.test(stored.timer_id)) {
    result.timer_id = stored.timer_id;
  } else {
    issues?.push({ path: "props.timer_id", code: "invalid_timer", message: "Pick a timer from Funnel › Values." });
  }
  for (const [key, value] of Object.entries(stored)) {
    if (key === "digits_look") {
      const look = looks.find(choice => choice === value);
      if (look) result.digits_look = look;
      else issues?.push({
        path: "props.digits_look", code: "invalid_timer", message: "Choose Plain, Boxes, Flip cards, Bar that empties or Banner.",
      });
    } else if (key === "bar_that_empties") {
      if (value === "smoothly" || value === "second") result.bar_that_empties = value;
      else issues?.push({ path: "props.bar_that_empties", code: "invalid_timer", message: "Choose Smoothly or Each second for the Timer bar." });
    } else if (key !== "timer_id" && key !== "dyn") {
      issues?.push({ path: "props." + key, code: "invalid_timer", message: "This part only picks the timer and its look." });
    }
  }
  return result;
}
