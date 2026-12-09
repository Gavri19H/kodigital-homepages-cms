const looks = ["numbered", "dots", "bar", "segments", "down_page"] as const;
export type ProgressLook = (typeof looks)[number];
export type InPageProgressProps = { look?: ProgressLook };

type Issue = { path: string; code: string; message: string };

function storedLook(value: unknown): ProgressLook | undefined {
  return looks.find(look => look === value);
}

function isProps(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function displayLook(props: unknown): ProgressLook {
  return (isProps(props) ? storedLook(props.look) : undefined) ?? "numbered";
}

export function readProgressProps(props: unknown, issues: Issue[] = []): InPageProgressProps {
  const result: InPageProgressProps = {};
  if (props === undefined) return result;
  if (!isProps(props)) {
    issues.push({ path: "props", code: "invalid_progress_props", message: "Use an object for the in-page progress settings." });
    return result;
  }
  for (const [key, value] of Object.entries(props)) {
    if (key === "look") {
      const look = storedLook(value);
      if (look) result.look = look;
      else issues.push({
        path: "props.look", code: "invalid_progress_look",
        message: "Choose Numbered, Dots, Bar, Segments or Down the page.",
      });
    } else if (key !== "dyn") { // The shared section validator owns props.dyn.
      issues.push({ path: `props.${key}`, code: "unknown_progress_prop", message: `In-page progress has no setting named '${key}'.` });
    }
  }
  return result;
}
