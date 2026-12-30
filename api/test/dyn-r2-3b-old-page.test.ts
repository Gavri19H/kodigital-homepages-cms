import { createHash } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, page } from "./helpers/x06-a2-sqlite";

const db = createDb();
const PATHS: Record<string, string> = {
  "offers list": "/offers", "new lead offer": "/offers/new", "auction list": "/auction", "new auction": "/auction/new",
  "new product offer": "/dyn/l8/offers/new",
};
const html: Record<string, string> = {};
let offerId = "", auctionId = "";

async function send(method: string, path: string, body: unknown) {
  const { status, json } = await call(db, method, "/api/admin/leadgen" + path, body);
  expect(status, method + " " + path + " " + JSON.stringify(json).slice(0, 200)).toBe(method === "POST" ? 201 : 200);
  return json as Record<string, string>;
}

beforeAll(async () => {
  ensureDynamicRegistered();
  const offer = await send("POST", "/offers", {
    offer_name: "Oak", activity: "Leisure", provider: "Acme", vertical: "Boat", verticals: ["Boat"], offer_type: "cpc",
    status: "active", bid_source: "static", static_bid: 2, auction_mode: "static", conversion_tracking_method: "s2s_postback",
    calls_provider_api: false, cap_enabled: false, placements: ["p1"],
  });
  const quote = await send("POST", "/quotes", {
    quote_name: "Main", funnel_name: "Main", activity: "Leisure", verticals: ["Boat"], status: "draft",
  });
  const auction = await send("POST", "/auctions", { auction_name: "Pair", auction_type: "static", quote_id: quote.id });
  await send("PUT", "/auctions/" + auction.public_id + "/offers", {
    offers: [{ offer_placement_id: 1, offer_id: offer.id, enabled: true, static_order: 1, static_bid_override: 2.5 }],
  });
  offerId = offer.public_id!;
  auctionId = auction.public_id!;
  PATHS["lead offer editor"] = "/offers/" + offerId + "/edit";
  PATHS["auction editor"] = "/auction/" + auctionId + "/edit";
  PATHS["product offers of an auction"] = "/dyn/l8/auctions/" + auctionId;
  const draw = async (name: string, more = "") => { html[name] = await page(db, "/admin/leadgen" + PATHS[name] + "?inspector=1" + more); };
  for (const name of Object.keys(PATHS)) await draw(name);
  // The two editors once more, with the notes they show only then: a copy blocked from the auction, and a share not found.
  PATHS["blocked copy"] = PATHS["lead offer editor"];
  db.prepare("UPDATE leadgen_offers SET calls_provider_api = 1 WHERE public_id = ?").run(offerId);
  await draw("blocked copy", "&duplicated_from=Elm&pending=1");
  PATHS["lost share"] = PATHS["auction editor"];
  await draw("lost share", "&share=lgas_none");
});
afterAll(() => db.close());

// A page cut into named parts, nothing left out: a part begins at a function of a script, at an element with an id, or at a
// script or style, and runs to the next one. Its name is where it begins. Ids, dates and page data are not text.
function parts(source: string): [name: string, text: string][] {
  const out: [string, string][] = [["top", ""]];
  let inside = "", next = "", embedded = false;
  for (const line of source.split("\n")) {
    const embed = inside && /^ {0,2}var (\w+) = \(function\(\)\{var __name/.exec(line)?.[1];
    const begins = embed || (inside
      ? /^ {0,4}(?:async )?function (\w+)\(/.exec(line)?.[1] ?? (/^\(function/.test(line) ? "script" : "")
      : /<(?:script|style)>/.exec(line)?.[0] ?? (line.includes("data-lg-dw-today") ? "dates" : /\sid="([\w-]+)"/.exec(line)?.[1])) || next;
    next = !inside && line.includes("data-lg-dw-cancel") ? "after-dates" : "";
    if (begins) out.push([begins, ""]);
    if (embed) embedded = true;
    // The build prints an embedded function: its spacing, quotes, brackets and the numbers it adds to names are not ours.
    out.at(-1)![1] += embedded
      ? line.replace(/^\s*\/\/.*/, "").replace(/\\xB7/gi, "\u00b7").replace(/([A-Za-z_])\d+\b/g, "$1").replace(/[\s;'"`()]/g, "")
      : line.replace(/\b([a-z]+)_01[0-9A-Z]{24}\b/g, "$1_ID").replace(/(lg-kebab-menu-)\d+/g, "$1N")
        .replace(/\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z?)?/g, "DATE")
        .replace(/(<script type="application\/json"[^>]*>).*(?=<\/script>)/, "$1") + "\n";
    if (embedded && line.endsWith("})();")) next = "after-" + out.at(-1)![0], embedded = false;
    const opened = /<(script|style)\b[^>]*>(?!.*<\/\1>)/.exec(line);
    if (opened) inside = opened[1]!;
    else if (inside && line.includes("</" + inside + ">")) next = "after-" + inside, inside = "";
  }
  return out.map(([name, text]) => [name.replace(/^(lg-kebab-menu)-\d+$/, "$1"), text]);
}
const short = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 10);

// Release 1 (84deeef36): the parts that ui-offers.ts, ui-offer-script.ts, ui-auctions.ts, l8/ui-auction.ts and var-picker.ts
// print, each with the start of its sha256; " | " where another file's part stands between them. Never taken from newer code.
const RELEASE_1: Record<string, string> = {
  "offers list": `
    lg-offers-root:681575e223 lg-find-offer:e1e1d9cd27 | after-dates:2138c38dd2 lg-kebab-menu:532c03d4ee
    lg-offer-modal:673ea1ed96 lg-offer-modal-title:730c8d8080 lg-offer-form:4701015222 lg-offer-modal-error:e16164bc2d
    lg-offer-modal-status:a08da53994 lg-offer-name:06f6f7f1d6 lg-offer-activity:5818f4ff2b lg-offer-vertical:12336c0af6
    lg-offer-tracking-method:42186bc25d lg-offer-type:f99f934acd lg-offer-placements:f5376c3708
    lg-offer-add-placement:2df479edf2 lg-offer-mode-0:43631db7f0 lg-offer-static-conditional:5e38fa8a5b
    lg-offer-static-bid-value:fc713521f3 lg-offer-static-bid-currency:12d76480a8 lg-offer-static-order:fa3d073581
    lg-offer-cap-enabled:2aab30ff77 lg-offer-tag:853085a832 lg-offer-provider:d76bdfe292 lg-offer-modal-save:b92030efaa
    lg-offer-modal-cancel:1ceb0d6382 lg-offer-duplicate-modal:53c130df29 lg-dup-title:d31948dec4
    lg-offer-duplicate-form:15c9bdda49 lg-dup-error:2e7232b18b lg-dup-status:f70a6ed059 lg-dup-name:ecb757c055
    lg-dup-placement:3f4c4d7e86 lg-dup-copy-region:8c0632cf81 lg-dup-copy-endpoint:54eed782ac lg-dup-copy-cap:c9ffe497af
    lg-dup-submit:3a61548ef8 lg-dup-cancel:f0fb51d103 lg-offer-delete-modal:291621ba2d lg-del-title:6a98aba4e4
    lg-offer-delete-form:89e8c14c42 lg-del-error:7e7f96b80a lg-del-confirm:758487843c lg-del-submit:eb29c182cc
    lg-del-cancel:3f016d6efb lg-dialog:64b05baa20 lg-dialog-title:562af8ae5f lg-dialog-body:7c0ba03232 | fmtInt:e0916dc069
    fmtPct:6cd5bfe1fe fmtDec:da555ae6ed clearChildren:ca7040b392 getJson:d36b7b231e metricCells:0243ac7019 setValues:c5fb74e5cf
    setFailed:ae5f9d677b failRow:1e21323f4e analyticsUrl:cd286bfd6c hydrateRow:d78a827442 hydrateAll:c2f5e57eff
    dialogRoot:995ebfd50e openDialog:97bdbeba1b closeDialog:8f1514d6f7 script:68d93d0c7a fieldByName:a25b79a408
    setTopError:599c8ee90e setStatus:39ef7f6421 setFieldError:a2595b18ad clearFieldErrors:05b89beb7b selectedMode:85aaf535fd
    addPlacementRow:c9396a1312 placementValues:f1b21ca7c4 applyModeState:487fbe1e98 openModal:9710bdb9df closeModal:d51d51a921
    resetForm:81b0ff5384 openCreate:7531c96083 requestCloseModal:f35cff4ee7 typedNumber:3daadf350f collectBody:3881945402
    validateClient:6e75e6acf0 requireText:6975b6d577 renderErrors:b01d192261 script:f94a6cb5e4 humanizeKind:d9926eff5c
    safeLink:0201de0999 itemLabel:e7f44ab697 renderUsage:732ec7ebab onArchive:44c20b7ca8 showUsage:098ff37940
    openModal:c83e0f194e closeModal:8be98eaee2 syncDeleteEnabled:165fdac558 openDelete:3a75e18739 dupFieldError:f6aae76d5e
    openDuplicate:6611c246b3 duplicateResultNav:51fe9f47b9 applyDuplicateResult:a258439b38 script:41299d224d`,
  "new lead offer": `
    lg-offers-root:bc2097447c lg-find-offer:e1e1d9cd27 | after-dates:2138c38dd2 lg-kebab-menu:532c03d4ee
    lg-offer-modal:673ea1ed96 lg-offer-modal-title:730c8d8080 lg-offer-form:4701015222 lg-offer-modal-error:e16164bc2d
    lg-offer-modal-status:a08da53994 lg-offer-name:06f6f7f1d6 lg-offer-activity:5818f4ff2b lg-offer-vertical:12336c0af6
    lg-offer-tracking-method:42186bc25d lg-offer-type:f99f934acd lg-offer-placements:f5376c3708
    lg-offer-add-placement:2df479edf2 lg-offer-mode-0:43631db7f0 lg-offer-static-conditional:5e38fa8a5b
    lg-offer-static-bid-value:fc713521f3 lg-offer-static-bid-currency:12d76480a8 lg-offer-static-order:fa3d073581
    lg-offer-cap-enabled:2aab30ff77 lg-offer-tag:853085a832 lg-offer-provider:d76bdfe292 lg-offer-modal-save:b92030efaa
    lg-offer-modal-cancel:1ceb0d6382 lg-offer-duplicate-modal:53c130df29 lg-dup-title:d31948dec4
    lg-offer-duplicate-form:15c9bdda49 lg-dup-error:2e7232b18b lg-dup-status:f70a6ed059 lg-dup-name:ecb757c055
    lg-dup-placement:3f4c4d7e86 lg-dup-copy-region:8c0632cf81 lg-dup-copy-endpoint:54eed782ac lg-dup-copy-cap:c9ffe497af
    lg-dup-submit:3a61548ef8 lg-dup-cancel:f0fb51d103 lg-offer-delete-modal:291621ba2d lg-del-title:6a98aba4e4
    lg-offer-delete-form:89e8c14c42 lg-del-error:7e7f96b80a lg-del-confirm:758487843c lg-del-submit:eb29c182cc
    lg-del-cancel:3f016d6efb lg-dialog:64b05baa20 lg-dialog-title:562af8ae5f lg-dialog-body:7c0ba03232 | fmtInt:e0916dc069
    fmtPct:6cd5bfe1fe fmtDec:da555ae6ed clearChildren:ca7040b392 getJson:d36b7b231e metricCells:0243ac7019 setValues:c5fb74e5cf
    setFailed:ae5f9d677b failRow:1e21323f4e analyticsUrl:cd286bfd6c hydrateRow:d78a827442 hydrateAll:c2f5e57eff
    dialogRoot:995ebfd50e openDialog:97bdbeba1b closeDialog:8f1514d6f7 script:68d93d0c7a fieldByName:a25b79a408
    setTopError:599c8ee90e setStatus:39ef7f6421 setFieldError:a2595b18ad clearFieldErrors:05b89beb7b selectedMode:85aaf535fd
    addPlacementRow:c9396a1312 placementValues:f1b21ca7c4 applyModeState:487fbe1e98 openModal:9710bdb9df closeModal:d51d51a921
    resetForm:81b0ff5384 openCreate:7531c96083 requestCloseModal:f35cff4ee7 typedNumber:3daadf350f collectBody:3881945402
    validateClient:6e75e6acf0 requireText:6975b6d577 renderErrors:b01d192261 script:f94a6cb5e4 humanizeKind:d9926eff5c
    safeLink:0201de0999 itemLabel:e7f44ab697 renderUsage:732ec7ebab onArchive:44c20b7ca8 showUsage:098ff37940
    openModal:c83e0f194e closeModal:8be98eaee2 syncDeleteEnabled:165fdac558 openDelete:3a75e18739 dupFieldError:f6aae76d5e
    openDuplicate:6611c246b3 duplicateResultNav:51fe9f47b9 applyDuplicateResult:a258439b38 script:41299d224d`,
  "auction list": `
    lg-kebab-menu:b105e943b4 lg-auction-delete-modal:73bae4037e | lg-adel-form:a779fbf3fc lg-adel-input:1b59fe096a |
    fmtInt:49ca06fdc3 fmtMoney:573d888106 fmtPct:d3c1da0dce cellText:9388ea1a7d clearChildren:ca7040b392 fillRow:7d8d2ffd08
    delPart:562641d498 showDeleteError:c35422c831 syncDelete:b22f33b371 closeDeleteWindow:4debf8729c
    openDeleteWindow:dbddf23277 showBlocked:4e885ee4ba toast:d9126f0ed1 script:41299d224d`,
  "new auction": `
    lg-auction-new-error:7adaf3cc2d lg-auction-new-form:84745e89f6 lg-a-name:b1cf388d83 lg-a-quote:05d1c4a515
    lg-auction-new-save:12b5da7b5f | script:94562c989b showErr:aa6cb96981`,
  "new product offer": `
    init:d411ea1695 studioApi:afabd58415 quoteIdFor:81c058fcc3 partBoundary:68cc8bf236 contextFor:319b043007
    readSpans:a7f874c3f6 eachSpanKey:4e8092d5a5 isPickOnly:d2b3c8ae40 notifyEdit:d6a522eeef sampleFor:cfb98f19b7
    renderChips:1e2fc32b37 updatePreview:678c1371ab closePicker:7dd0cfd37d insert:c4a71ffd8c renderList:0b1e059143
    loadGroups:d1537f56b2 script:c1219e9192 all:7093def99e field:e194d40c49 edited:237d3f0b33 value:8cf938cc93
    paymentText:b72cf03dcc radio:5bc768729c ownDecimals:4376b20634 number:60412ee5c4 cents:0827320ab8 template:32affebfb5
    rowKey:15047fc6c8 nextKey:e5b55436f9 utcValue:2dec83097f addOption:39fd078ad0 mapped:44376a87f3 refreshPicker:5e9df8e2b4
    refreshPrices:9b3df28ea5 refreshProducts:8fbb31873e refreshCodeLists:109dd50e88 keyContextChanged:199c719a46
    idContextChanged:0b71aa5410 readIds:bc9213235d idLabel:8f2c09f583 clearIdCheck:c9f7b42337 showIdRow:2f85c31c82
    checkIds:f754e01dd1 typeIds:4e5cc835f6 showIdPicker:720afb8340 openIdLists:14ce34b33a resetIdReads:4ca0b4984c
    invalidateIdEdit:f550a01f32 toggleKeyRows:17c164c5b1 writeKey:33ae698c2c readProduct:b19a1b2510 submittedPrices:0fb06be4eb
    readList:4c6800d16e readSettings:b24eddf280 readPaymentSettings:4a5ccb7e4f readOffer:5f1677be6d issueTargets:537b0de3d4
    bind:2cd79060b4 rows:f308575276 clearIssues:6d5b20c930 showIssues:fee3c8dbf6 showPaymentText:67ba1e1787
    showSavedProductPayment:bfba4337ac savedKeys:58e4a191df persist:bc62d3d33a`,
  "lead offer editor": `
    lg-offer-editor:a60730c8c6 lg-editor-save:940e8657a5 | lg-editor-error:02306bca74 lg-editor-status:3e91bf747e
    lg-editor-form:720d148323 lg-edit-name:66ff8353a4 lg-edit-provider:86b79d90da lg-edit-tag:7b877f2869
    lg-edit-activity:8c23fbb956 lg-edit-vertical:78e0979d01 lg-edit-tracking:0dce1d2a2a lg-edit-offer-type:715fc7a72f
    lg-edit-mode-0:f4aaa42135 lg-edit-clickout-meta:d64915e4e5 lg-edit-clickout-meta-dataset:7ad60b8639
    lg-edit-clickout-meta-event:b6e2a901ee lg-edit-clickout-meta-multiplier:a6949b071d lg-edit-clickout-meta-value:477ad0679d
    lg-edit-clickout-meta-test:4791309324 lg-edit-status:94e6988a00 lg-placements-rows:40df7e6cc8 lg-placement-add:1544fd0052
    lg-placement-editor-template:f09710847f lg-edit-bid-value:e0670a6e1e lg-edit-bid-currency:a371a7291f
    lg-edit-static-order:7a039dc9c8 | lg-link-values-label:8250cad712 | lg-link-reply-values:1ad077349d
    lg-edit-fallback-banner:2c4940d36e lg-edit-brand-name:5a798a076f lg-edit-logo:4976037d85 lg-edit-headline:c4342414a9
    lg-edit-subheadline:6f79bedd37 lg-edit-disclaimer:46f3d1152a lg-creative-preview:e745802a36
    lg-creative-preview-note:550a864b85 lg-offer-media-picker:c8cf5ba3cf lg-offer-media-file:bceedf59f9
    lg-offer-media-status:f0841c1891 | lg-header-template:23a5fdef73 | lg-region-add:0282cf4c9a lg-rule-template:48b2a0842d
    lg-region-geo:e7f34ec98e | lg-cap-conditional:1384038578 lg-edit-cap-amount:e8212387fe lg-edit-cap-timezone:c9907b3a00
    lg-edit-cap-count-by:9541183e88 lg-cap-fallback-search:576a498248 lg-cap-fallback-results:6ccaaf8939
    lg-cap-fallback-selected:ac171794f4 lg-cap-fallback-offer-id:fd572a4c25 | lg-test-data:31bf1b200b | fmtInt:e0916dc069
    fmtPct:6cd5bfe1fe fmtDec:da555ae6ed clearChildren:ca7040b392 getJson:d36b7b231e metricCells:0243ac7019 setValues:c5fb74e5cf
    setFailed:ae5f9d677b failRow:1e21323f4e analyticsUrl:cd286bfd6c hydrateRow:d78a827442 hydrateAll:c2f5e57eff
    dialogRoot:995ebfd50e openDialog:97bdbeba1b closeDialog:8f1514d6f7 script:44b68b4a00 setTopError:599c8ee90e
    setStatus:39ef7f6421 setFieldError:930439d3c8 clearFieldErrors:007785e1bc fieldValue:b28c910dc2 trimmedOrNull:700860bd58
    numberOrNull:57c3e16425 typedNumber:ea1a92f11d selectedMode:d89e1012f6 tabButtons:b2c759f0af tabPanels:5c9e60441f
    activateTab:629ad2be32 applyModeVisibility:6cf2ef148f applyClickoutMetaVisibility:4777d6f516
    applyClickoutMetaDefaultEvent:7c877a16d5 checkedValue:29289cd9a8 sendOnlyActive:50de519e24 sendOnlyFieldRule:3b60bbc61a
    sendOnlyField:a10481e7a9 sendOnlyWarningText:420a5cd060 applySendOnlyVisibility:e2ac592c04 applyCapState:573b4ce333
    clearFallbackResults:c527f4cff1 selectFallback:6648da0d6c runFallbackSearch:cf74f16778 collectHeaders:29916e26d2
    collectPlacements:6b3161ae34 collectRegionRules:4f4f0be356 collectBody:7d40bde84e validateClient:6e75e6acf0
    requireText:0d15a152b7 renderErrors:f4d263f3e8 script:60601c7eef buildGeoSets:ad122fb664 trim:ebe68550a4
    fireChange:84c01c6948 closest:13fb54f3b9 rowOf:9719507e7d hiddenOf:a715bded88 chipsOf:d2cca6f15d dimOf:2bf786636c
    invalidOf:5359da3fa9 clearInvalid:11d95a517c showInvalid:936f235493 valuesOf:d85d007e95 renderChips:9725cd4ddb
    writeValues:8993dfc576 setValues:14a3ee0bbb normalizeToken:651e813944 validToken:404eddad59 hasValue:bcc4e9ef95
    addValue:3b9c6c36cc pasteMultiple:94d5e00aa3 rebuildStates:2f48f69021 show:a55566e45c applyDimension:06f796eef6
    currentEntryValue:003d6aec74 clearEntry:6e945a43e7 initAll:74a1fa598e script:a93f0c48c2 val:f4128a7dd7
    selectedMode:cf21a0e59b sendOnlyPicked:15458e42da isSendOnly:6e2f210a4f isStatic:dc9d96df90 logoSrc:1ac1fd510e
    paintThumb:3f5b4870a9 setNote:cbddd7bb0d refreshPreview:545b324026 schedule:cb7d46b80e applyVisibility:b89b818a5f
    clearChildren:7d8527eada mediaStatus:21e568f213 closePicker:c871c73178 pick:17d49f1844 renderGrid:439e6142f4
    openPicker:2c69ed6802 upload:2478244740`,
  "auction editor": `
    lg-auction-editor:bb22a1d75e lg-a-save:c61bfacaa8 lg-auction-error:0b26f584b8 lg-auction-ok:62ceac85a4 lg-a-name:3bd8e3ed36
    lg-a-quote:829db8499a lg-a-render:52704053d4 lg-a-banner-design:465aad37eb | lg-a-click:2a094be09d
    lg-a-offer-search:5570147819 | lg-a-offer-search-btn:2a3f55121e lg-a-offer-results:c8c2a2b9fc
    lg-a-participating-list:da6dde3b08 lg-a-participating-save:c74c40a6a7 lg-a-participating-msg:1cc5fafb97 |
    lg-bk-form:a387a4ae32 lg-bk-name:88abe861db lg-bk-cond-mount:7a9f65fea8 lg-bk-conditions:732615f5ca
    lg-r-cond-fields:a4e0c153b8 lg-bk-shares:85d6b77429 lg-bk-share-add:ee7ea78da4 lg-bk-total:e3db56a579
    lg-bk-share-template:9d8e923a67 lg-bk-save:1a293b983d lg-bk-cancel:a87dceb851 | after-style:fb258ad148
    lg-a-fieldmap:2861cd1417 | lg-a-banner-save:30dcbedcb8 lg-a-banner-msg:25abe42b6c lg-sim-bucket:1be1617a25
    lg-sim-share:57c3fe34ac lg-sim-answers:20f29fac8a lg-sim-context:ae56845790 lg-a-simulate:072296cc79 lg-sim-msg:760cafc0d6
    lg-sim-results:3afd0ff0d3 lg-a-analytics-table:67d386ede6 lg-a-analytics-body:471110e92d | script:ce2b6365e5
    markDirty:d41949c672 byId:67a5395670 showMsg:6ab118d43d hide:28897d7c59 | numVal:3c13973355 isChecked:41e64f6880
    setHidden:b3e590ea87 makeEl:b62c942bfe closestWith:e1cd9ad1b3 activate:b8e8fa945e syncChips:cc3740f1c3 setChoice:5b9a4fa507
    saveSettings:094079bad2 addParticipatingRow:416089501b pickOffer:361fec717a runOfferSearch:5a14b3ffc8
    eligibilityLabel:6924947a08 clearEligibilityChips:143d9827d4 findRowByAttr:f02f0ec4ca renderEligibilityWarnings:167571c052
    typedNumber:ea1a92f11d saveParticipating:f1c927c42c tierNodes:0b8787d1f6 syncTiers:5a03a4ffc1 addTier:7ba44913c8
    collectTiers:bdfe60879e syncRuleFields:f6306f437c mountConditionBuilder:13e3236f35 companyTagsToMatch:9f03a8bfd4
    matchToCompanyTags:f156ef6a8e after-matchToCompanyTags:01a9312aff drawCompanyTags:b25da68c0f addCompany:c7203c3fd9
    setCompanyTags:dad0d8cad3 tierGroupOfferIds:951ee46913 errorText:b4ea26984c parseJsonField:01362433fa setField:a0ff67aae0
    setChecked:2e19d314c8 clearTiers:dec1d9ed9f hideMsg:b45f5232e7 dropTempTarget:801f84a7ef keepOffer:8b27d70a83
    tickOffers:745c24f826 setConditions:57fc6bd442 setRuleMode:9fcce445a0 resetRuleForm:5c5350e735 showRuleBuilder:8b24200f7a
    startEditRule:e00373380d saveRule:197c05ad7d shareLimit:0dc9283fad findBucket:c69ad4003d goToBuckets:08548c7115
    bkListMsg:98ae004d6a bkSend:c4f0d05ac6 bkAction:9a84357aae bkPart:e081f36cf8 bkError:858a7ab2aa bkMarkInvalid:edc3fa665d
    bkRows:38e3dcab64 bkClearErrors:bb44584e9b bkPctOf:90fea4516f bkTotalText:5268026c6a bkSync:b1446bff50
    bkNextName:d0eaab8b1d bkAddRow:60a45b57e5 bkMountConditions:da50db0527 bkSetListHidden:f9777981d0 bkOpen:38afe173df
    bkClose:af6d8ae544 bkShowErrors:65c3de5327 bkSave:55be50c74e saveBanner:55c4e99e08 fmtNum:1d9b7ccc2b fmtPct2:9d6120beeb
    loadAnalytics:f7d9b2a838 parseSimJson:ab99766243 prettyJson:9b2ac23ae4 simChips:507fce2e5f renderSimOffer:5da40def95
    simDuplicateLine:85b0eea1b9 simPct:c4c1c716b7 simBucketLines:ad50028b87 simFillShares:2ace57c9fd renderSimulate:1bd8ff77d8
    runSimulate:6bc7a52b52`,
  "product offers of an auction": `
    l8-members-form:bc2d18c3a3 | l8-price-list-gaps:c6147fc268 l8-members:84750c7a33 | l8-total:9a502ed52e
    l8-equal-shares:dda42816ee l8-rule-form:3ea6f7e34e | l8-no-rules:6c121724a6 | l8-rule-action:18314d8ae4
    l8-r-cond-mount:5f8c02c9e8 | l8-add-rule:a386ff9fac l8-try-form:658e988f93 l8-country:815dc8a253 l8-state:bf96410013
    l8-visitor:eb11ae8d36 l8-message:58efe1c9ef l8-checkouts-title:2edca024c2 l8-member-template:1f88376f83 | byId:67a5395670
    all:36844bbded priceListWarning:e2146e477a shareSegments:f8ef4efa75 | after-confirmStep:8336aff535 mountBuilder:5aef87737b
    busy:b59984fa5d request:264289f95a updateTotal:d9c678c946 appendOption:97b1435db4 cloneRow:6f0040757f appendRule:6d236d55dd
    showMembers:93bb342700 saveMembers:875814a413 send:405de74370`,
  "blocked copy": `
    lg-editor-status:1e94e76e34 | lg-edit-mode-0:e1ad950f6f | lg-edit-fallback-banner:897f74a30d`,
  "lost share": `
    lg-auction-ok:34a30a946c | lg-a-participating-msg:ad490e6d60 | lg-bk-cancel:dd7d6c15e8`,
};

/** The page's own parts in page order, and those that differ from release 1; what stands between two of a run is new. */
function compare(name: string) {
  const all = parts(html[name]!).map(([part, text]) => ({ part, text, hash: short(text) }));
  const runs = RELEASE_1[name]!.split("|").map(run => run.trim().split(/\s+/).map(pin => ({ part: pin.slice(0, -11), hash: pin.slice(-10), at: -1 })));
  const pins = runs.flat(), used = new Set<number>(), own: typeof all = [], differ: string[] = [];
  for (const same of [true, false]) {
    let from = -1;
    for (const pin of pins) {
      if (pin.at < 0) pin.at = all.findIndex((one, at) => at > from && !used.has(at) && one.part === pin.part && (!same || one.hash === pin.hash));
      if (pin.at >= 0) used.add(from = pin.at);
    }
  }
  for (const run of runs) {
    for (const pin of run) if (all[pin.at]?.hash !== pin.hash) differ.push(pin.part + (pin.at < 0 ? " (gone)" : ""));
    const found = run.map(pin => pin.at).filter(at => at >= 0);
    all.slice(Math.min(...found), Math.max(...found) + 1).forEach((one, index) => {
      own.push(one);
      if (!used.has(index + Math.min(...found))) differ.push(one.part + " (new)");
    });
  }
  return { own, differ };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 5));

/** Runs the page's own scripts in the small DOM. Nothing is added that the page doesn't load. */
async function open(name: string, answer: boolean) {
  const document = miniDocument(html[name]!), log: unknown[] = [], errors: string[] = [];
  const failed = (error: unknown) => { errors.push(String((error as Error)?.message ?? error)); };
  const later = (run: () => void) => { queueMicrotask(() => { try { run(); } catch (error) { failed(error); } }); return 0; };
  const window: Record<string, unknown> = {
    document, console, URL, URLSearchParams, AbortSignal, setTimeout: later, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, addEventListener() {}, removeEventListener() {}, innerWidth: 1280, innerHeight: 900,
    DOMParser: class { parseFromString() { return miniDocument("<svg></svg>"); } },
    MutationObserver: class { observe() {} disconnect() {} }, navigator: {}, getComputedStyle: () => ({}),
    localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} },
    history: { replaceState() {} }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    location: { pathname: "/admin/leadgen" + PATHS[name], search: "?inspector=1", href: "https://cms.invalid/?inspector=1", reload() {} },
    confirm(question: string) { log.push(question); return answer; },
    fetch(url: string, options: Record<string, unknown> = {}) {
      if ((options.method ?? "GET") !== "GET") {
        log.push(JSON.parse(JSON.stringify({ url: url.replace(offerId, "OFFER").replace(auctionId, "AUCTION"), ...options })));
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ items: [] }) });
    },
  };
  window.window = window;
  for (const form of document.querySelectorAll("form")) Object.assign(form, { reset() {} });
  const context = createContext(window);
  for (const script of document.querySelectorAll("script")) {
    if (!script.getAttribute("type") && !script.getAttribute("src")) {
      try { runInContext(script.textContent, context); } catch (error) { failed(error); }
    }
  }
  await settle();
  const press = async (selector: string) => {
    log.length = 0;
    const button = document.querySelector(selector);
    expect(button === null, name + ": no button " + selector).toBe(false);
    try { button!.fire("click"); } catch (error) { failed(error); }
    await settle();
  };
  return { document, log, errors, press };
}

describe("old pages (?inspector=1): what release 1 does", () => {
  const archived = { url: "/api/admin/leadgen/offers/OFFER", method: "DELETE", credentials: "same-origin", headers: { Accept: "application/json" } };
  it.each([
    ["offers list", "[data-offer-archive]", 'Archive offer "Oak"? It can be re-activated from the editor.', archived],
    ["auction list", "[data-auction-archive]", "Archive this Auction?", {
      url: "/api/admin/leadgen/auctions/AUCTION", method: "PATCH", credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" }, body: '{"status":"archived"}',
    }],
    ["lead offer editor", "#lg-editor-archive", 'Archive offer "Oak"? It can be re-activated from the Partner tab.', archived],
  ] as const)("%s: Archive asks; yes sends the request, no sends nothing", async (name, button, question, request) => {
    for (const answer of [true, false]) {
      const { press, log, errors } = await open(name, answer);
      await press(button);
      expect(errors, name + ", errors").toEqual([]);
      expect(log, name + (answer ? ", yes" : ", no")).toEqual(answer ? [question, request] : [question]);
    }
  });

  it("new lead offer: Cancel after typing asks; yes closes the window, no leaves it open", async () => {
    for (const answer of [true, false]) {
      const { document, press, log, errors } = await open("new lead offer", answer);
      const box = document.getElementById("lg-offer-name")!, window = document.getElementById("lg-offer-modal")!;
      const isOpen = () => !window.classList.contains("hidden");
      expect(errors, "errors at the start").toEqual([]);
      expect(isOpen(), "the window is open at the start").toBe(true);
      box.value = "Elm";
      box.fire("input");
      await press("#lg-offer-modal-cancel");
      expect(errors, "errors").toEqual([]);
      expect(log, answer ? "yes" : "no").toEqual(["Discard unsaved offer changes?"]);
      expect(isOpen(), answer ? "open after yes" : "open after no").toBe(!answer);
    }
  });

  it("no old page asks for a function it doesn't load", () => {
    const browser = /^(?:document|location|history|fetch|confirm|alert|open|setTimeout|clearTimeout|setInterval|clearInterval|addEventListener|removeEventListener|innerWidth|innerHeight|localStorage|sessionStorage|matchMedia|getComputedStyle|requestAnimationFrame|MutationObserver|AbortSignal|AbortController|URL|navigator)$/;
    // The variable picker looks whether these two are there, in release 1 too.
    const optional = /^__LG_(?:STUDIO_DYN|INSPECTOR)__$/;
    const missing = Object.keys(RELEASE_1).flatMap(name => compare(name).own.flatMap(({ part, text }) =>
      [...text.matchAll(/\bwindow\.(\w+)(?!\w|\s*=[^=])/g)].map(match => match[1]!)
        .filter(used => !browser.test(used) && !optional.test(used) && !new RegExp("window\\." + used + "\\s*=[^=]|^(?:async )?function " + used + "\\(", "m").test(html[name]!))
        .map(used => name + " / " + part + ": window." + used)));
    expect([...new Set(missing)], "asked for, not loaded").toEqual([]);
  });
});

describe("old pages (?inspector=1): letter for letter as in release 1", () => {
  it.each([
    ["offers list", "new lead offer"], ["lead offer editor", "blocked copy"], ["auction list"], ["new auction"], ["auction editor", "lost share"],
    ["new product offer"],
    ["product offers of an auction"],
  ].map(names => [names.join(" and "), names] as const))("%s", (_title, names) => {
    expect(names.flatMap(name => compare(name).differ.map(part => name + " / " + part)), "parts that differ from release 1").toEqual([]);
  });
});
