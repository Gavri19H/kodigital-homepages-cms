import type { LookRoleExtra } from "../../look/extras";
import type { LookValues } from "../../look/shape";

// Match the grid cards in answer_card and the direct media children in mediaCss.
const card = " > .lg-card[data-lg-choice]";
const media = ":is(.lg-l2-media,.lg-card-icon:not(:empty),.lg-card-img)";
const keepTitle = (selectors: string[]) =>
  selectors.length ? `${selectors.join(",")}{--lg-l2-title-grow:0!important}` : "";

// Extras run once for the base rule. Keep the original box if a responsive look needs it.
const centered = (values: LookValues) => Object.entries(values).some(([key, value]) =>
  /^(text\.align|place\.content_align)(@|$)/.test(key) && value === "center");

export const cardTitleExtra: LookRoleExtra = {
  role: "answer_card",
  css(values, selectors) {
    const cards = selectors.filter(s => s.endsWith(card));
    if (!cards.length) return "";
    // A row can inherit centered alignment from the theme.
    if (centered(values)) return keepTitle(cards);
    // A part can override a theme row without specifying its own padding.
    const otherLayout = Object.entries(values).some(([key, value]) => /^place\.layout(@|$)/.test(key) && value !== "row");
    if (otherLayout) return keepTitle(cards.filter(s => s.includes("[data-lg-look=")));
    if (values["place.layout"] !== "row") return "";

    // Only a measured inset opposite the media qualifies, including an explicit zero.
    const sides = [];
    if (typeof values["box.pad.right"] === "number") sides.push("[data-l2-place=left]");
    if (typeof values["box.pad.left"] === "number") sides.push("[data-l2-place=right]");
    if (!sides.length) return "";
    const grid = `:is(${sides.join(",")}):not([data-l2-tile],[data-r6-answer-look])`;
    const titles = cards.map(s => `${s.slice(0, -card.length)}${grid}${card}:not([data-p02-media-hidden]):has(> ${media}) > .lg-card-title`);
    return `${titles.join(",")}{flex-grow:var(--lg-l2-title-grow,1)!important}`;
  },
};

// A title with its own alignment or box can opt out independently of the card's look.
export const cardTitleBoxExtra: LookRoleExtra = {
  role: "answer_text",
  css(values, selectors) {
    const boxed = Object.keys(values).some(key => /^(size\.(width|max_width|basis)|box\.(fill|border|shadow|pad)\.)/.test(key));
    if (!boxed && !centered(values)) return "";
    return keepTitle(selectors.filter(s => /\.lg-card-title(\[data-lg-look=[^\]]+\])?$/.test(s)));
  },
};
