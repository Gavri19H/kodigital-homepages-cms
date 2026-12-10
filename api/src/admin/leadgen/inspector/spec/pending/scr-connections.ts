import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-connections (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-connections/amplitude/name": offerScreens,
  "scr-connections/amplitude/api-key": offerScreens,
  "scr-connections/amplitude/test-email-endings": offerScreens,
  "scr-connections/facebook/pixels": offerScreens,
  "scr-connections/facebook/funnel-pixel-from-funnels-board-funnel-settings": offerScreens,
  "scr-connections/facebook/send-from-the-browser": offerScreens,
  "scr-connections/facebook/send-from-the-server": offerScreens,
  "scr-connections/facebook/access-token": offerScreens,
  "scr-connections/facebook/test-event-code": offerScreens,
  "scr-connections/facebook/api-version": offerScreens,
  "scr-connections/google/measurement-id-from-publish-per-site-read-only": offerScreens,
  "scr-connections/google/server-address": offerScreens,
  "scr-connections/google/google-ads-tag-id": offerScreens,
  "scr-connections/google/conversion-label": offerScreens,
  "scr-connections/applovin-and-loops/applovin-event-key": offerScreens,
  "scr-connections/applovin-and-loops/loops-api-key": offerScreens,
  "scr-connections/applovin-and-loops/test-mode-only-send-for-test-email-addresses": offerScreens,
  "scr-connections/applovin-and-loops/test-email-endings": offerScreens,
  "scr-connections/app-account/address-of-the-app-account-system": offerScreens,
  "scr-connections/app-account/app-internal-key": offerScreens,
  "scr-connections/app-account/calls": offerScreens,
  "scr-connections/web-address/name": offerScreens,
  "scr-connections/web-address/address": offerScreens,
  "scr-connections/web-address/method": offerScreens,
  "scr-connections/web-address/body-type": offerScreens,
  "scr-connections/web-address/headers": offerScreens,
  "scr-connections/web-address/add-a-connection": offerScreens,
  "scr-connections/web-address/ad-platform-postbacks-site-wide-not-per-funnel-read-only": offerScreens,
  "scr-connections/web-address/site-wide-connections": offerScreens,
};
