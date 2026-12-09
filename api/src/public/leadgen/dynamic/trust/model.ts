export interface TrustLook {
  logo_colour?: "greyed_out";
  logos_title?: string;
  logos_motion?: "scroll_loop";
  badges_look?: "pills";
}

function invalid(path: string, message: string) {
  return { path, code: "invalid_trust_look", message };
}

export function readTrustLook(
  value: unknown,
  partType: unknown,
  issues: ReturnType<typeof invalid>[] = [],
): TrustLook | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    issues.push(invalid("", "Choose the Trust settings or clear them."));
    return;
  }

  const look: TrustLook = {};
  for (const [key, setting] of Object.entries(value as Record<string, unknown>)) {
    switch (key) {
      case "logo_colour":
        if (setting === "greyed_out") look.logo_colour = setting;
        else if (setting !== "original" && setting !== undefined) {
          issues.push(invalid(key, "Choose Original colours or Greyed out."));
        }
        break;
      case "logos_title":
        if (partType !== "LogoStrip") issues.push(invalid(key, "A title above the logos is available only on a Logo row."));
        else if (typeof setting !== "string" || [...setting].length > 80) {
          issues.push(invalid(key, "Enter a logo title of up to 80 characters."));
        } else if (setting.trim()) look.logos_title = setting;
        break;
      case "logos_motion":
        if (partType !== "LogoStrip") issues.push(invalid(key, "Logo motion is available only on a Logo row."));
        else if (setting === "scroll_loop") look.logos_motion = setting;
        else if (setting !== "still") issues.push(invalid(key, "Choose Still or Scroll slowly in a loop."));
        break;
      case "badges_look":
        if (partType !== "TrustBar") issues.push(invalid(key, "The badge look is available only on Trust points."));
        else if (setting === "pills") look.badges_look = setting;
        else issues.push(invalid(key, "Choose Pills or clear the badge look."));
        break;
      default:
        issues.push(invalid(key, "This setting is unavailable for Trust."));
    }
  }
  if (!issues.length && Object.keys(look).length) return look;
}
