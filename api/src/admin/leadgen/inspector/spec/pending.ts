import { SPEC_FILES } from "./index";
import type { ControlId } from "../types";
import { ROWS as partButton } from "./pending/part-button";
import { ROWS as partChoice } from "./pending/part-choice";
import { ROWS as partPictureAnswers } from "./pending/part-picture-answers";
import { ROWS as partMultiSelect } from "./pending/part-multi-select";
import { ROWS as partYesNo } from "./pending/part-yes-no";
import { ROWS as partDropdown } from "./pending/part-dropdown";
import { ROWS as partNumber } from "./pending/part-number";
import { ROWS as partSlider } from "./pending/part-slider";
import { ROWS as partDate } from "./pending/part-date";
import { ROWS as partEmail } from "./pending/part-email";
import { ROWS as partPhone } from "./pending/part-phone";
import { ROWS as partName } from "./pending/part-name";
import { ROWS as partAddress } from "./pending/part-address";
import { ROWS as partZip } from "./pending/part-zip";
import { ROWS as partFreeText } from "./pending/part-free-text";
import { ROWS as partAmount } from "./pending/part-amount";
import { ROWS as partCar } from "./pending/part-car";
import { ROWS as partTickBox } from "./pending/part-tick-box";
import { ROWS as partAnswersTable } from "./pending/part-answers-table";
import { ROWS as partQuestionGroup } from "./pending/part-question-group";
import { ROWS as partContact } from "./pending/part-contact";
import { ROWS as partHeadline } from "./pending/part-headline";
import { ROWS as partSubheadline } from "./pending/part-subheadline";
import { ROWS as partText } from "./pending/part-text";
import { ROWS as partHighlight } from "./pending/part-highlight";
import { ROWS as partPicture } from "./pending/part-picture";
import { ROWS as partBeforeafter } from "./pending/part-beforeafter";
import { ROWS as partTable } from "./pending/part-table";
import { ROWS as partIconlist } from "./pending/part-iconlist";
import { ROWS as partTrust } from "./pending/part-trust";
import { ROWS as partLegal } from "./pending/part-legal";
import { ROWS as partOlder } from "./pending/part-older";
import { ROWS as partDivider } from "./pending/part-divider";
import { ROWS as partCard } from "./pending/part-card";
import { ROWS as partGroup } from "./pending/part-group";
import { ROWS as partColumns } from "./pending/part-columns";
import { ROWS as partGrid } from "./pending/part-grid";
import { ROWS as partSlides } from "./pending/part-slides";
import { ROWS as partFoldout } from "./pending/part-foldout";
import { ROWS as partSticky } from "./pending/part-sticky";
import { ROWS as partLoadingSteps } from "./pending/part-loading-steps";
import { ROWS as partRingLoader } from "./pending/part-ring-loader";
import { ROWS as partLineChart } from "./pending/part-line-chart";
import { ROWS as partBarsChart } from "./pending/part-bars-chart";
import { ROWS as partCycle } from "./pending/part-cycle";
import { ROWS as partScale } from "./pending/part-scale";
import { ROWS as partRating } from "./pending/part-rating";
import { ROWS as partReviews } from "./pending/part-reviews";
import { ROWS as partTimer } from "./pending/part-timer";
import { ROWS as partInPageProgress } from "./pending/part-in-page-progress";
import { ROWS as partAnswerToast } from "./pending/part-answer-toast";
import { ROWS as partScratch } from "./pending/part-scratch";
import { ROWS as partPopup } from "./pending/part-popup";
import { ROWS as partPlanStages } from "./pending/part-plan-stages";
import { ROWS as partStory } from "./pending/part-story";
import { ROWS as themeColours } from "./pending/theme-colours";
import { ROWS as themeHeader } from "./pending/theme-header";
import { ROWS as themeProgress } from "./pending/theme-progress";
import { ROWS as themeFrame } from "./pending/theme-frame";
import { ROWS as partDefaults } from "./pending/part-defaults";
import { ROWS as fnOutline } from "./pending/fn-outline";
import { ROWS as fnAddPart } from "./pending/fn-add-part";
import { ROWS as fnLibrary } from "./pending/fn-library";
import { ROWS as fnPreview } from "./pending/fn-preview";
import { ROWS as screenSettings } from "./pending/screen-settings";
import { ROWS as sectionSettings } from "./pending/section-settings";
import { ROWS as existingFunnels } from "./pending/existing-funnels";
import { ROWS as fnCheck } from "./pending/fn-check";
import { ROWS as fnAiPictures } from "./pending/fn-ai-pictures";
import { ROWS as fnAb } from "./pending/fn-ab";
import { ROWS as fnAnalytics } from "./pending/fn-analytics";
import { ROWS as fnBoard } from "./pending/fn-board";
import { ROWS as fnPopups } from "./pending/fn-popups";
import { ROWS as fnPublish } from "./pending/fn-publish";
import { ROWS as fnRouting } from "./pending/fn-routing";
import { ROWS as fnValues } from "./pending/fn-values";
import { ROWS as fnValuesPicker } from "./pending/fn-values-picker";
import { ROWS as fnVisits } from "./pending/fn-visits";
import { ROWS as partAddonOffer } from "./pending/part-addon-offer";
import { ROWS as partCheckout } from "./pending/part-checkout";
import { ROWS as partCreateAccount } from "./pending/part-create-account";
import { ROWS as partExitOffer } from "./pending/part-exit-offer";
import { ROWS as partGetApp } from "./pending/part-get-app";
import { ROWS as partPlanCards } from "./pending/part-plan-cards";
import { ROWS as scrAnswerOfferMap } from "./pending/scr-answer-offer-map";
import { ROWS as scrBuildPath } from "./pending/scr-build-path";
import { ROWS as scrConnections } from "./pending/scr-connections";
import { ROWS as scrEventPlan } from "./pending/scr-event-plan";
import { ROWS as scrFunnelOfferRules } from "./pending/scr-funnel-offer-rules";
import { ROWS as scrLeadOffer } from "./pending/scr-lead-offer";
import { ROWS as scrLeadOffersSplit } from "./pending/scr-lead-offers-split";
import { ROWS as scrOffersList } from "./pending/scr-offers-list";
import { ROWS as scrProductOffer } from "./pending/scr-product-offer";
import { ROWS as scrProductOfferSplit } from "./pending/scr-product-offer-split";
import { ROWS as scrTestLinks } from "./pending/scr-test-links";
import { ROWS as scrTrafficSplit } from "./pending/scr-traffic-split";
import { mechanismRows } from "./pending/mechanisms";

// The IDs are explicit so a new drawing requires a binding or an intentional deferral.
// S0: one file per entry (spec/pending/<entry>.ts) and per mechanism slice (spec/pending/<Mxx>.ts, SHARED rows);
// assembled here in the original entry order, mechanism rows back in catalogue order inside their entry.
const reasons: Record<ControlId, string> = Object.assign({},
  mechanismRows("part-button", partButton, "SHARED"),
  mechanismRows("part-choice", partChoice, "SHARED"),
  mechanismRows("part-picture-answers", partPictureAnswers, "SHARED"),
  mechanismRows("part-multi-select", partMultiSelect, "SHARED"),
  mechanismRows("part-yes-no", partYesNo, "SHARED"),
  mechanismRows("part-dropdown", partDropdown, "SHARED"),
  mechanismRows("part-number", partNumber, "SHARED"),
  mechanismRows("part-slider", partSlider, "SHARED"),
  mechanismRows("part-date", partDate, "SHARED"),
  mechanismRows("part-email", partEmail, "SHARED"),
  mechanismRows("part-phone", partPhone, "SHARED"),
  mechanismRows("part-name", partName, "SHARED"),
  mechanismRows("part-address", partAddress, "SHARED"),
  mechanismRows("part-zip", partZip, "SHARED"),
  mechanismRows("part-free-text", partFreeText, "SHARED"),
  mechanismRows("part-amount", partAmount, "SHARED"),
  mechanismRows("part-car", partCar, "SHARED"),
  mechanismRows("part-tick-box", partTickBox, "SHARED"),
  mechanismRows("part-answers-table", partAnswersTable, "SHARED"),
  mechanismRows("part-question-group", partQuestionGroup, "SHARED"),
  mechanismRows("part-contact", partContact, "SHARED"),
  mechanismRows("part-headline", partHeadline, "SHARED"),
  mechanismRows("part-subheadline", partSubheadline, "SHARED"),
  mechanismRows("part-text", partText, "SHARED"),
  mechanismRows("part-highlight", partHighlight, "SHARED"),
  mechanismRows("part-picture", partPicture, "SHARED"),
  mechanismRows("part-beforeafter", partBeforeafter, "SHARED"),
  mechanismRows("part-table", partTable, "SHARED"),
  mechanismRows("part-iconlist", partIconlist, "SHARED"),
  mechanismRows("part-trust", partTrust, "SHARED"),
  mechanismRows("part-legal", partLegal, "SHARED"),
  mechanismRows("part-older", partOlder, "SHARED"),
  mechanismRows("part-divider", partDivider, "SHARED"),
  mechanismRows("part-card", partCard, "SHARED"),
  mechanismRows("part-group", partGroup, "SHARED"),
  mechanismRows("part-columns", partColumns, "SHARED"),
  mechanismRows("part-grid", partGrid, "SHARED"),
  mechanismRows("part-slides", partSlides, "SHARED"),
  mechanismRows("part-foldout", partFoldout, "SHARED"),
  mechanismRows("part-sticky", partSticky, "SHARED"),
  mechanismRows("part-loading-steps", partLoadingSteps, "SHARED"),
  mechanismRows("part-ring-loader", partRingLoader, "SHARED"),
  mechanismRows("part-line-chart", partLineChart, "SHARED"),
  mechanismRows("part-bars-chart", partBarsChart, "SHARED"),
  mechanismRows("part-cycle", partCycle, "SHARED"),
  mechanismRows("part-scale", partScale, "SHARED"),
  mechanismRows("part-rating", partRating, "SHARED"),
  mechanismRows("part-reviews", partReviews, "SHARED"),
  mechanismRows("part-timer", partTimer, "SHARED"),
  mechanismRows("part-in-page-progress", partInPageProgress, "SHARED"),
  mechanismRows("part-answer-toast", partAnswerToast, "SHARED"),
  mechanismRows("part-scratch", partScratch, "SHARED"),
  mechanismRows("part-popup", partPopup, "SHARED"),
  mechanismRows("part-plan-stages", partPlanStages, "SHARED"),
  mechanismRows("part-story", partStory, "SHARED"),
  mechanismRows("theme-colours", themeColours, "SHARED"),
  mechanismRows("theme-header", themeHeader, "SHARED"),
  mechanismRows("theme-progress", themeProgress, "SHARED"),
  mechanismRows("theme-frame", themeFrame, "SHARED"),
  mechanismRows("part-defaults", partDefaults, "SHARED"),
  mechanismRows("fn-outline", fnOutline, "SHARED"),
  mechanismRows("fn-add-part", fnAddPart, "SHARED"),
  mechanismRows("fn-library", fnLibrary, "SHARED"),
  mechanismRows("fn-preview", fnPreview, "SHARED"),
  mechanismRows("screen-settings", screenSettings, "SHARED"),
  mechanismRows("section-settings", sectionSettings, "SHARED"),
  mechanismRows("existing-funnels", existingFunnels, "SHARED"),
  mechanismRows("fn-check", fnCheck, "SHARED"),
  mechanismRows("fn-ai-pictures", fnAiPictures, "SHARED"),
  mechanismRows("fn-ab", fnAb, "SHARED"),
  mechanismRows("fn-analytics", fnAnalytics, "SHARED"),
  mechanismRows("fn-board", fnBoard, "SHARED"),
  mechanismRows("fn-popups", fnPopups, "SHARED"),
  mechanismRows("fn-publish", fnPublish, "SHARED"),
  mechanismRows("fn-routing", fnRouting, "SHARED"),
  mechanismRows("fn-values", fnValues, "SHARED"),
  mechanismRows("fn-values-picker", fnValuesPicker, "SHARED"),
  mechanismRows("fn-visits", fnVisits, "SHARED"),
  mechanismRows("part-addon-offer", partAddonOffer, "SHARED"),
  mechanismRows("part-checkout", partCheckout, "SHARED"),
  mechanismRows("part-create-account", partCreateAccount, "SHARED"),
  mechanismRows("part-exit-offer", partExitOffer, "SHARED"),
  mechanismRows("part-get-app", partGetApp, "SHARED"),
  mechanismRows("part-plan-cards", partPlanCards, "SHARED"),
  mechanismRows("scr-answer-offer-map", scrAnswerOfferMap, "SHARED"),
  mechanismRows("scr-build-path", scrBuildPath, "SHARED"),
  mechanismRows("scr-connections", scrConnections, "SHARED"),
  mechanismRows("scr-event-plan", scrEventPlan, "SHARED"),
  mechanismRows("scr-funnel-offer-rules", scrFunnelOfferRules, "SHARED"),
  mechanismRows("scr-lead-offer", scrLeadOffer, "SHARED"),
  mechanismRows("scr-lead-offers-split", scrLeadOffersSplit, "SHARED"),
  mechanismRows("scr-offers-list", scrOffersList, "SHARED"),
  mechanismRows("scr-product-offer", scrProductOffer, "SHARED"),
  mechanismRows("scr-product-offer-split", scrProductOfferSplit, "SHARED"),
  mechanismRows("scr-test-links", scrTestLinks, "SHARED"),
  mechanismRows("scr-traffic-split", scrTrafficSplit, "SHARED"),
);

// A shared reason expires when the control acquires a binding.
export const PENDING_CONTROLS: Readonly<Record<ControlId, string>> = Object.fromEntries(
  SPEC_FILES.flatMap(spec => spec.pending.flatMap(id => reasons[id] ? [[id, reasons[id]]] : [])),
);
