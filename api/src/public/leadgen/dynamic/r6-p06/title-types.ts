export interface WordStyle { words: string; how: "bold" | "underlined" }
export interface TitleAppearance {
  size?: "small" | "medium" | "large" | "extra_large";
  size_px?: number;
  line?: true;
  word_styles?: WordStyle[];
}
export interface PublicTitleAppearance extends TitleAppearance {
  /** The same matches as the server's highlightedText, including competing longer phrases. */
  words?: string[];
  struck?: string[];
}
