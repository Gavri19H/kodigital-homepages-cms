import { mediaHtml, type PublicMediaItem } from "../../l2/shared/media-markup";

export const hiddenMediaCss = `
[data-p02-media-hidden] > :is(.lg-card-icon,.lg-card-img,.lg-card-img-placeholder,.lg-l2-media){display:none!important}
[data-p02-answer-art]{display:inline-flex;align-items:center;justify-content:center;order:-1;pointer-events:none}
[data-l2-place=right] [data-p02-answer-art]{order:1}
[data-p02-answer-art] .lg-l2-media{display:inline-flex;align-items:center;justify-content:center;font-size:var(--lg-l2-size,32px);line-height:1}
[data-p02-answer-art] :is(img,svg){width:var(--lg-l2-size,32px);height:var(--lg-l2-size,32px);object-fit:contain}
`;

export interface AnswerMediaRow {
  value: string;
  analytics_id: string;
  occurrence: number;
  media?: PublicMediaItem;
}

export function mediaRowAt(rows: readonly AnswerMediaRow[], value: string, analytics: string, seen: Map<string, number>): AnswerMediaRow | undefined {
  const key = JSON.stringify([value, analytics]);
  const occurrence = seen.get(key) ?? 0;
  seen.set(key, occurrence + 1);
  return rows.find(row => row.value === value && row.analytics_id === analytics && row.occurrence === occurrence);
}

export function answerArt(row: AnswerMediaRow): string {
  return row.media ? `<span data-p02-answer-art>${mediaHtml(row.media, "m")}</span>` : "";
}
