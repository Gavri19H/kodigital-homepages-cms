import type { DynIssue, DynOptionGroupDef } from "../registry";

export const MOTION_ENTERS = ["theme", "fade", "slide", "pop", "none"] as const;
export const PART_MOTION_ENTERS = [...MOTION_ENTERS, "fade_up", "fade_down", "grow"] as const;
export const MOTION_STARTS = ["show", "delay", "after_prev", "scroll"] as const;
export const MOTION_LOOPS = ["pulse", "shine", "float"] as const;
const PART_MOTION_LOOPS = [...MOTION_LOOPS, "zoom", "wiggle", "marquee"] as const;

const choices = {
  enter: { options: PART_MOTION_ENTERS, default: "theme", message: "Choose Follow theme, Fade, Fade up, Fade down, Slide, Pop or None." },
  start: { options: MOTION_STARTS, default: "show", message: "Choose when this part starts." },
  loop: { options: PART_MOTION_LOOPS, default: undefined, message: "Choose Pulse, Shine or Float, or leave the loop off." },
  turns: { options: ["none", "pulse_once", "glow"], default: "none", message: "Choose None, Pulse once or Glow for when the button turns on." },
  hidden_question_appears: { options: ["none", "slide_down", "fade"], default: "none", message: "Choose None, Slide down or Fade for when a hidden question appears." },
  line_draws: { options: ["no", "left", "centre"], default: "no", message: "Choose No, From the left or From the centre for how the line draws in." },
  picture_motion: { options: ["none", "slow_zoom"], default: "none", message: "Choose None or Slow zoom. For Float, use Keeps drawing attention." },
};

function readPartMotion(value: unknown, issues: DynIssue[], node?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    issues.push({ path: "", code: "invalid_part_motion", message: "Enter motion settings as a group." });
    return undefined;
  }

  const start = "start" in value ? value.start : undefined;
  const motion: Record<string, unknown> = {};
  for (const [path, setting] of Object.entries(value)) {
    if (path === "pulse_s") {
      if (!("loop" in value) || value.loop !== "pulse" || typeof setting !== "number" || !(setting >= 0.5 && setting <= 30)) {
        issues.push({ path, code: "invalid_motion_period", message: "Choose Pulse and enter a period from 0.5 to 30 seconds." });
      } else motion.pulse_s = setting;
    } else if (path === "delay_s") {
      if (typeof setting !== "number" || !Number.isFinite(setting) || setting < 0 || setting > 30) {
        issues.push({ path, code: "invalid_motion_delay", message: "Enter a delay from 0 to 30 seconds." });
      } else if (start !== "delay" && start !== "after_prev" && start !== "scroll") {
        issues.push({ path, code: "invalid_motion_delay", message: "To set a delay, choose After a delay, After the part before it or When scrolled into view." });
      } else if (setting !== 0) {
        motion.delay_s = setting;
      }
    } else if (path === "enter" || path === "start" || path === "loop" || path === "turns" ||
      path === "line_draws" || path === "picture_motion" || path === "hidden_question_appears") {
      const field = choices[path];
      if (!field.options.some(option => option === setting)) {
        issues.push({ path, code: "invalid_motion_setting", message: field.message });
      } else if (setting !== field.default) {
        // A Spacer switched back to a gap may still store its Divider choice.
        if (path === "line_draws" && node &&
          (node.type !== "Spacer" || (node.props as { variant?: unknown } | undefined)?.variant !== "line")) continue;
        if (path === "picture_motion" && node && node.type !== "ImageBlock") continue;
        if (path === "hidden_question_appears" && node && node.type !== "QuestionGrid") continue;
        motion[path] = setting;
      }
    } else {
      issues.push({ path, code: "unknown_motion_setting", message: "Choose Enter, Starts, Delay or Loop for this part." });
    }
  }
  return issues.length === 0 && Object.keys(motion).length > 0 ? motion : undefined;
}

export function validatePartMotion(value: unknown): DynIssue[] {
  const issues: DynIssue[] = [];
  readPartMotion(value, issues);
  return issues;
}

export function projectPartMotion(value: unknown, node?: Record<string, unknown>): Record<string, unknown> | undefined {
  return readPartMotion(value, [], node);
}

export const motionOptionGroup: DynOptionGroupDef = {
  lane: "l5",
  key: "motion",
  forTypes: "*",
  packs: ["l5"],
  validate: validatePartMotion,
  project: projectPartMotion,
  serverAttrs(value, node, classicStudio): Record<string, string> {
    const motion = projectPartMotion(value, node);
    if (!classicStudio && node.type === "ImageBlock" && motion?.enter === "pop") {
      return { "data-lg-motion": "pending", "data-lg-picture-pop": "" };
    }
    return motion && Object.keys(motion).some(key => key !== "turns" && key !== "hidden_question_appears")
      ? { "data-lg-motion": "pending" } : {};
  },
};
