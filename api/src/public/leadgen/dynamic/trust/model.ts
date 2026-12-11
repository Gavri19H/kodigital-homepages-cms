import { isPendingMediaRef } from "../../../view-models/media-url";

export interface TrustLook {
  show?: "badges" | "logos" | "both";
  logo_height?: "s" | "m" | "l";
  logos?: { mediaId: string; alt: string }[];
  /** Companion badges on a LogoStrip; a native TrustBar keeps props.items. */
  badges?: { icon: string; text: string }[];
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
      case "show":
        if (setting === "logos" || setting === "badges" || setting === "both") look.show = setting;
        else issues.push(invalid(key, "Choose Badges, Logos or Both."));
        break;
      case "logo_height":
        if (setting === "s" || setting === "m" || setting === "l") look.logo_height = setting;
        else issues.push(invalid(key, "Choose Small, Medium or Large."));
        break;
      case "badges":
        if (partType !== "LogoStrip" || !Array.isArray(setting)) {
          issues.push(invalid(key, "Enter a list of badges on the logo row."));
        } else {
          const badges: NonNullable<TrustLook["badges"]> = [];
          setting.forEach((row, index) => {
            if (!row || typeof row !== "object" || Array.isArray(row) ||
                (row.icon !== undefined && typeof row.icon !== "string") ||
                (row.text !== undefined && typeof row.text !== "string")) {
              issues.push(invalid(key + "[" + index + "]", "Enter an icon and text for the badge."));
            } else if (row.icon || row.text) {
              badges.push({ icon: row.icon ?? "", text: row.text ?? "" });
            }
          });
          look.badges = badges;
        }
        break;
      case "logos":
        if (partType === "LogoStrip") issues.push(invalid(key, "Edit pictures in the logo row."));
        else {
          const { logos, problems } = readLogoRows(setting);
          issues.push(...problems.map(problem => invalid(key + problem.path, problem.message)));
          if (logos.length) look.logos = logos;
        }
        break;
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

export function readLogoRows(value: unknown) {
  const logos: NonNullable<TrustLook["logos"]> = [];
  const problems: ReturnType<typeof invalid>[] = [];
  if (!Array.isArray(value)) {
    problems.push(invalid("", "Enter a list of logos."));
    return { logos, problems };
  }
  value.forEach((row, index) => {
    const at = "[" + index + "]";
    if (!row || typeof row !== "object" || Array.isArray(row) || !isLogoKey(row.mediaId)) {
      problems.push(invalid(at + ".mediaId", "Choose a picture from Upload or Library."));
    } else if (row.alt !== undefined && typeof row.alt !== "string") {
      problems.push(invalid(at + ".alt", "Enter a logo description."));
    } else {
      logos.push({ mediaId: row.mediaId, alt: row.alt ?? "" });
    }
  });
  return { logos, problems };
}

// The media library stores a bare storage key. The visitor adds the /media/ route.
function isLogoKey(value: unknown): value is string {
  return typeof value === "string" && value.trim() === value && !isPendingMediaRef(value)
    && !/^[a-z][a-z\d+.-]*:/i.test(value) && !/[\\?#]/.test(value)
    && value.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..");
}

export function projectTrustLook(value: unknown, node: Record<string, unknown>): TrustLook | undefined {
  const look = readTrustLook(value, node.type);
  if (!look || node.type !== "LogoStrip" || look.badges || (look.show !== "both" && look.show !== "badges")) return look;
  const items = (node.props as { items?: unknown } | undefined)?.items;
  if (Array.isArray(items)) {
    const badges = items.flatMap(row => {
      if (!row || typeof row !== "object") return [];
      const icon = typeof row.icon === "string" ? row.icon : "";
      const text = typeof row.text === "string" ? row.text : "";
      return icon || text ? [{ icon, text }] : [];
    });
    if (badges.length) look.badges = badges;
  }
  return look;
}
