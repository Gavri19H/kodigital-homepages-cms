import type { DynIssue } from "../registry";

// P13 (R6): the Exit offer's own settings on its pop-up section (section dyn_json.exit_offer). Every field is optional;
// an absent field keeps today's pop-up motion and events.
export const EXIT_APPEARS = ["default", "none", "fade_up", "rise", "pop"] as const;
export const EXIT_LEAVES = ["fade", "drop"] as const;
export interface ExitOfferSettings {
  appear?: (typeof EXIT_APPEARS)[number]; leave?: (typeof EXIT_LEAVES)[number]; name?: string; nudge?: { x: number; y: number };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readExitOffer(value: unknown, issues?: DynIssue[]): ExitOfferSettings | undefined {
  const code = "invalid_exit_offer";
  if (!isRecord(value)) {
    issues?.push({ path: "", code, message: "Choose the exit offer settings as a group." });
    return;
  }
  const settings: ExitOfferSettings = {};
  for (const key of Object.keys(value)) {
    if (key !== "appear" && key !== "leave" && key !== "name" && key !== "nudge") issues?.push({ path: key, code, message: "Remove this unrecognised exit offer setting." });
  }
  const appear = EXIT_APPEARS.find(choice => choice === value.appear);
  if (appear) settings.appear = appear;
  else if (value.appear !== undefined) issues?.push({ path: "appear", code, message: "Choose Funnel default, None, Fade up, Rise from the bottom or Pop." });
  const leave = EXIT_LEAVES.find(choice => choice === value.leave);
  if (leave) settings.leave = leave;
  else if (value.leave !== undefined) issues?.push({ path: "leave", code, message: "Choose Fade out or Drop down." });
  if (typeof value.name === "string" && /^[A-Za-z0-9_ -]{1,60}$/.test(value.name.trim()) && value.name.trim() === value.name) settings.name = value.name;
  else if (value.name !== undefined) issues?.push({ path: "name", code, message: "Use 1 to 60 letters, digits, spaces, - or _ for the name in reports." });
  // Fine-tune position: 4 px steps, up to 48 px each way (catalogue "Fine-tune position (up to 48 px each way)").
  const step = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n % 4 === 0 && Math.abs(n) <= 48;
  const nudge = value.nudge;
  if (isRecord(nudge) && Object.keys(nudge).every(key => key === "x" || key === "y") && step(nudge.x) && step(nudge.y)) {
    settings.nudge = { x: nudge.x as number, y: nudge.y as number };
  } else if (nudge !== undefined) issues?.push({ path: "nudge", code, message: "Move the pop-up in 4 px steps, up to 48 px each way." });
  return settings;
}
