import { escAttr } from "../../../templates/esc";
import { groups as mediaGroups } from "../l2/media";
import { L2_KEYS } from "../l2/shared/types";
import type { PublicAnswerMedia, PublicMediaItem } from "../l2/shared/media-markup";
import { registerDynOptionGroup, type DynIssue } from "../registry";
import { answerArt, hiddenMediaCss, mediaRowAt, type AnswerMediaRow } from "./client/answers-css";

const mediaGroup = mediaGroups.find(group => group.key === L2_KEYS.media)!;

function projectRows(value: unknown, node: Record<string, unknown>): { rows: AnswerMediaRow[] } | undefined {
  if (!value || typeof value !== "object" || !("rows" in value) || Object.keys(value).length !== 1 ||
      !Array.isArray(value.rows) || !value.rows.length || !Array.isArray(node.choices)) return;
  const counts = new Map<string, number>();
  for (const choice of node.choices) {
    if (!choice || typeof choice !== "object" || typeof choice.analytics_id !== "string") return;
    const key = JSON.stringify([String(choice.value), choice.analytics_id]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const seen = new Set<string>();
  const rows: AnswerMediaRow[] = [];
  for (const row of value.rows) {
    if (!row || typeof row !== "object" || Object.keys(row).some(k => !["value", "analytics_id", "occurrence", "item"].includes(k)) ||
        typeof row.value !== "string" || typeof row.analytics_id !== "string" || !Number.isSafeInteger(row.occurrence)) return;
    const key = JSON.stringify([row.value, row.analytics_id]);
    const identity = JSON.stringify([key, row.occurrence]);
    if (row.occurrence < 0 || row.occurrence >= (counts.get(key) ?? 0) || seen.has(identity)) return;
    seen.add(identity);
    let media: PublicMediaItem | undefined;
    if (Object.hasOwn(row, "item")) {
      // A value-keyed media group cannot distinguish two older rows with identical
      // saved values. Reuse its full media/alt validation and public projection.
      const single = { place: "left", size: "m", items: { [row.value]: row.item } };
      if (mediaGroup.validate(single, node).length) return;
      media = (mediaGroup.project(single, node) as PublicAnswerMedia | undefined)?.items?.[row.value];
      if (!media) return;
    }
    rows.push({ value: row.value, analytics_id: row.analytics_id, occurrence: row.occurrence, ...(media && { media }) });
  }
  return { rows };
}

export function registerAnswersMedia(): void {
  registerDynOptionGroup({
    key: "hidden_answer_media", lane: "r6-p02", forTypes: ["ImageCardAnswerGrid", "IconCardAnswerGrid", "ButtonAnswerGroup", "MultiChoiceCardGroup"],
    packs: ["r6-p02-answers"],
    validate(value, node): DynIssue[] {
      return projectRows(value, node) ? [] : [{ path: "rows", code: "invalid_hidden_answer_media",
        message: "Choose an existing answer and a valid picture, icon, emoji or None." }];
    },
    project: projectRows,
    serverAttrs(value, node): Record<string, string> {
      return projectRows(value, node) ? { "data-p02-row-media": "" } : {};
    },
    previewMarkup(value, node, html) {
      const settings = projectRows(value, node);
      if (!settings) return html;
      const rows = settings.rows.map(row => ({ ...row, value: escAttr(row.value), analytics_id: escAttr(row.analytics_id) }));
      const counts = new Map<string, number>();
      const marked = html.replace(/<button\b[^<>]*>/g, tag => {
        const saved = /\sdata-lg-choice="([^"]*)"/.exec(tag);
        const report = /\sdata-analytics-id="([^"]*)"/.exec(tag);
        const row = saved && report && mediaRowAt(rows, saved[1]!, report[1]!, counts);
        return row ? tag.slice(0, -1) + " data-p02-media-hidden>" + answerArt(row) : tag;
      });
      return marked + "<style>" + hiddenMediaCss + "</style>";
    },
  });
}
