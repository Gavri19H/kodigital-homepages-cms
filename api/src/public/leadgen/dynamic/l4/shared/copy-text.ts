import { SPAN_TOKEN_RE } from "../../shared/variables";
import type { SpanMap } from "./types";

export function resolveCopyText(
  text: string,
  spans: SpanMap | undefined,
  resolve: (spanKey: string, span: SpanMap[string]) => string,
): string {
  return text.replace(SPAN_TOKEN_RE, (_, key: string) => {
    const span = spans && Object.prototype.hasOwnProperty.call(spans, key) ? spans[key] : undefined;
    return span ? resolve(key, span) : "";
  });
}
