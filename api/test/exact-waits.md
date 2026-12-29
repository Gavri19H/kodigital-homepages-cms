# Timing checks that keep the original Playwright delay

Paths are relative to `api/test`. Each line uses `exactWait` because waiting for the page to settle could skip the observation.

## Presses and typing at a specified pace

- `helpers/dyn-t262.ts:77`
- `dyn-t225-page.ts:523`, `dyn-t225-page.ts:524`
- `dyn-look-b5-typed-title.test.ts:245`
- `dyn-t03-1-order-priority-link.test.ts:202`
- `dyn-t12-back-from-the-bank.test.ts:175`
- `dyn-t23-two-windows-one-theme.test.ts:328`, `dyn-t23-two-windows-one-theme.test.ts:355`
- `dyn-t26-already-a-member.test.ts:111`
- `dyn-t29-2-two-presses.test.ts:39`
- `dyn-t63-renewals.test.ts:247`
- `dyn-t64-1-sale-price-after-trial.test.ts:123`
- `dyn-t73-save-and-retry.test.ts:237`
- `dyn-t229-5-bar.test.ts:341`
- `dyn-t234-4-lost.test.ts:262`, `dyn-t234-4-lost.test.ts:264`, `dyn-t234-4-lost.test.ts:270`
- `helpers/dyn-t08-visit.ts:244`
- `helpers/dyn-t11-rig.ts:213`
- `helpers/dyn-t156-title.ts:181`
- `helpers/t59-checkout.ts:195`

## Transient messages and state sampled for a fixed duration

- `helpers/dyn-t301.ts:107`
- `dyn-t242-offer-refusals.test.ts:319`
- `dyn-t139-screens.test.ts:410`
- `dyn-look-b5-here-draft.test.ts:348`
- `dyn-t07-price-charged.test.ts:118`
- `dyn-t13-save-off-while-saving.test.ts:196`
- `dyn-t17-return-in-a-new-browser.test.ts:158`, `dyn-t17-return-in-a-new-browser.test.ts:317`, `dyn-t17-return-in-a-new-browser.test.ts:490`
- `dyn-t28-3-part-seen.test.ts:36`
- `dyn-t62-sale-coupons.test.ts:210`
- `dyn-t156-3-failed-drawing.test.ts:364`
- `dyn-t267-2-design.test.ts:196`
- `dyn-t305-1-words.test.ts:117`
- `dyn-t317-6-cases.test.ts:95`
- `dyn-t327-1-launch.test.ts:89`, `dyn-t327-1-launch.test.ts:99`
- `dyn-t333-1-icon-colour.test.ts:146`
- `dyn-t335-1-late.test.ts:125`
- `helpers/dyn-t318-words-design.ts:122`, `helpers/dyn-t318-words-design.ts:125`
- `helpers/dyn-t336.ts:339`
- `helpers/dyn-t342-a-launch.ts:120`

## Autoplay, countdown and animation samples

- `dyn-t39-2-pop-up-use-and-activities.test.ts:108`
- `dyn-look-c1-movement.test.ts:88`, `dyn-look-c1-movement.test.ts:131`
- `dyn-t39-3-videos-and-hidden-parts.test.ts:27`, `dyn-t39-3-videos-and-hidden-parts.test.ts:47`, `dyn-t39-3-videos-and-hidden-parts.test.ts:48`, `dyn-t39-3-videos-and-hidden-parts.test.ts:52`
- `dyn-t74-3-the-bar-waits.test.ts:118`, `dyn-t74-3-the-bar-waits.test.ts:125`
- `helpers/dyn-t226-page.ts:214`, `helpers/dyn-t226-page.ts:215`, `helpers/dyn-t226-page.ts:216`
- `helpers/dyn-t318-boxes.ts:327`, `helpers/dyn-t318-boxes.ts:328`, `helpers/dyn-t318-boxes.ts:329`
- `helpers/dyn-t318-words.ts:283`

## During a delayed reply or at the test’s own deadline

- `dyn-t215-4-long.test.ts:104`
- `dyn-t117-2-bar.test.ts:99`, `dyn-t117-2-bar.test.ts:121`
- `dyn-look-b5-here-draft.test.ts:547`
- `dyn-look-p07-topbar-preview.test.ts:179`
- `dyn-t29-2-two-presses.test.ts:53`
- `dyn-t61-1-one-payment.test.ts:428`, `dyn-t61-1-one-payment.test.ts:429`
- `dyn-t63-renewals.test.ts:231`
- `dyn-t67-continue.test.ts:257`, `dyn-t67-continue.test.ts:263`
- `dyn-t75-payment-offers-buttons.test.ts:228`
- `dyn-t115-side-panel.test.ts:3012`
- `dyn-t118-lake.test.ts:3654`, `dyn-t118-lake.test.ts:3949`
- `dyn-t139-screens.test.ts:276`, `dyn-t139-screens.test.ts:305`
- `dyn-t211-1-window.test.ts:160`, `dyn-t211-1-window.test.ts:164`, `dyn-t211-1-window.test.ts:239`
- `dyn-t225-3-waiting.test.ts:28`
- `dyn-t260-1-status.test.ts:89`, `dyn-t260-1-status.test.ts:134`
- `dyn-t267-2-design.test.ts:124`
- `dyn-t268-1-unread.test.ts:33`
- `dyn-t327-1-launch.test.ts:144`, `dyn-t327-1-launch.test.ts:154`
- `dyn-t327-3-offers.test.ts:146`
- `dyn-t362-3-save.test.ts:179`, `dyn-t362-3-save.test.ts:181`
- `helpers/dyn-t284.ts:171`
