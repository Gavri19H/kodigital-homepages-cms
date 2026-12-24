// P01-SAVE-THREE. Count requests in what the two page handlers return.
import ts from "typescript";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const theme = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
};

async function pages(alternates = false) {
  const db = seed();
  onTestFinished(() => db.close());
  const { kv, store } = makeKvStub();
  const bindings = { ...env(db), CACHE: kv };
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme }));
  db.prepare("UPDATE leadgen_funnels SET theme_json=?").run(JSON.stringify({ theme_id: "sample", engine: "dyn" }));
  const result: string[] = [];
  const paths = alternates ? [
    "themes?theme=sample&tab=this-funnel&funnel=" + FUNNEL,
    "themes?theme=sample&tab=preview&funnel=" + FUNNEL,
    "themes?theme=sample&embed=1",
    "quotes/61/edit?screen=part-defaults",
  ] : ["themes?theme=sample", "quotes/61/edit?inspector=2", "themes?theme=sample&inspector=1", "quotes/61/edit?inspector=1"];
  if (alternates) db.prepare("UPDATE leadgen_funnels SET theme_json=?").run(JSON.stringify({ engine: "dyn" }));
  for (const path of paths) {
    const res = await admin.request("/admin/leadgen/" + path, {}, bindings, ctxCapture().ctx);
    expect(res.status).toBe(200);
    const html = await res.text();
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    result.push(scripts.map(([, attrs, body]) => attrs?.includes("application/json") ? "" : body).join("\n;\n"));
  }
  return result;
}

// Index the method suppliers as well as the transports. For example a second call
// of patchTheme changes the inventory even when its one fetch stays the same.
function scan(source: string) {
  const root = ts.createSourceFile("served.js", source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const indirect = new Set(["putJson", "patchTheme", "createLibraryTheme", "saveFunnelTheme",
    "assignTheme", "inspector.assignFunnelTheme", "page.frame", "page.theme", "page.put", "normalizedThemePut",
    "funnelTheme.write", "sendAll", "register", "assignSavedTheme", "applyTemplate", "queueThemeEdit",
    "wireFontSelect", "wireHeadlineSelect", "this.tmSaveSettings", "form.tmSaveSettings"]);
  // A new caller can reuse a request descriptor without spelling a verb.
  const methodFirst = new Set(["req", "api", "call"]);
  const optionsSecond = new Set(["fetchJson", "libraryRequest", "libraryCall", "p09Request",
    "p13Json", "m02Request", "p17Get", "call_1", "request"]);
  function where(n: ts.Node): string {
    for (let p = n.parent; p; p = p.parent) {
      if (ts.isFunctionLike(p) && p.name) return p.name.getText();
    }
    return "handler";
  }
  function address(n?: ts.Node): string {
    if (!n) return "-";
    if (ts.isObjectLiteralExpression(n)) return "options";
    if (ts.isFunctionExpression(n)) return "selector";
    if (ts.isCallExpression(n) && n.expression.getText() === "encodeURIComponent") return ":id";
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      return address(n.left) + address(n.right);
    }
    return n.getText().replace(/["'\s]/g, "").replace("/api/admin/leadgen", "")
      .replace(/^(LG_API|API|api)$/, "") || "";
  }
  function isMethod(n: ts.Node): n is ts.PropertyAssignment {
    return ts.isPropertyAssignment(n) && n.name.getText().replace(/['"]/g, "") === "method";
  }
  function dynamicOptions(n: ts.Node) {
    return !ts.isObjectLiteralExpression(n) || n.properties.some(p =>
      ts.isSpreadAssignment(p) || ts.isShorthandPropertyAssignment(p) || (p.name && ts.isComputedPropertyName(p.name)));
  }
  function visit(n: ts.Node) {
    const add = (value: string) => found.push((where(n) + " " + value).trim());
    if (ts.isCallExpression(n)) {
      const fn = n.expression.getText(), [a, b] = n.arguments;
      const fetch = /(?:^|\.)fetch$/.test(fn) || /\[['"]fetch['"]\]$/.test(fn);
      if (fetch && b && dynamicOptions(b)) {
        add("fetch * " + address(a));
      }
      if (fn === "write" && where(n) === "registerSavedTheme") add(fn + " " + address(b));
      if (a && b && methodFirst.has(fn) && !ts.isStringLiteralLike(a)) {
        add(fn + " " + address(a) + " " + address(b));
      }
      if (a && b && optionsSecond.has(fn) && address(a) !== "/api/admin/ai/image" && !ts.isStringLiteralLike(b) &&
          dynamicOptions(b) && !(ts.isStringLiteralLike(a) && /^(GET|POST|PUT|DELETE|PATCH)$/.test(a.text))) {
        add(fn + " * " + address(a) + " " + address(b));
      }
      if (indirect.has(fn) || (fn === "put" && n.arguments.length === 2) ||
          (fn === "pickerJson" && b) || (fn === "request" && address(a) === "/api/admin/ai/image" && b)) {
        add(fn + " " + address(a));
      }
    }
    // Include literal methods passed positionally, method assignments, defaults and
    // named method properties whose value comes from a plan/provider.
    const literal = ts.isStringLiteralLike(n) && /^(PUT|POST|PATCH|DELETE)$/i.test(n.text);
    const caller = literal && ts.isCallExpression(n.parent) ? n.parent.expression.getText() : "";
    const verb = literal && (n.text === n.text.toUpperCase() || isMethod(n.parent) ||
      methodFirst.has(caller) || optionsSecond.has(caller));
    if (verb || isMethod(n) && !ts.isStringLiteralLike(n.initializer)) {
      let p = n.parent;
      while (!ts.isCallExpression(p) && !ts.isStatement(p) && !ts.isSourceFile(p)) p = p.parent;
      const method = ts.isStringLiteralLike(n) ? n.text : address(n.initializer);
      if (ts.isCallExpression(p)) {
        const fn = p.expression.getText();
        const [a, b] = p.arguments;
        const url = fn === "cardAction" || a === n ? b : a;
        add(fn + " " + method + " " + address(url));
      } else {
        add("init " + method + " " + (ts.isVariableStatement(p) ? p.declarationList.declarations[0]?.name.getText() : ts.SyntaxKind[p.kind]));
      }
    }
    n.forEachChild(visit);
  }
  visit(root);
  return found;
}

// T = Themes, Q = quote editor. Lower case is the explicit ?inspector=1 editor.
// Repeat a letter for separate occurrences, e.g. preview and confirm. Addresses
// are relative to /api/admin/leadgen unless starting /api/admin/.
// Each action has a rule, a storage explanation and its script sites. A single
// action can have multiple sites. A shared transport has its own entry below.
// Queue membership here documents 3c9110d6. save-beside exercises the required
// serialization for both "queued" and "beside", so repairing a race is allowed.
const queued = "in the queue";
const beside = "must be in the queue (no at base)";
const other = "not a theme, funnel or frame record";
const via = "shared helper, see callers";
type Door = [rule: typeof queued | typeof beside | typeof other | typeof via, description: string, site: string, ...sites: string[]];
const doors: Door[] = [
// Required record writes. The base is 3c9110d6.
// For a field edit that replaces a whole document, both scopes are shown.
  [queued, "Element Save, sendAll calls call(r.method,r.url) for each POST /looks/plan reply.requests item. PATCH /themes/:id rewrites the library. PUT /funnels/:id/theme merges looks or replaces theme_json. Clearing old frame values also PUTs /funnels/:id/frame whole.",
    "TQ call init method init",
    "TTQQ call fetch * url",
    "TQ sendAll call r.method r.url",
    "TQ kind sendAll reply.requests||[]"],
  [queued, "Themes header, PATCH /themes/:id via savedThemeProvider.write. Changed groups, whole library in KV.",
    "T handler request PATCH options"],
  [queued, "Quote header, registerSavedTheme chooses PATCH /themes/:id (shared name, whole library) or PUT /funnels/:id/theme (own values, whole theme_json). Covers colours, fonts, defaults, pop-up and motion style. A mixed edit sends shared then own.",
    "TQ registerSavedTheme register theme",
    "TQ registerSavedTheme register selector theme",
    "TQ registerSavedTheme init PUT ReturnStatement",
    "TQ registerSavedTheme init PATCH ReturnStatement",
    "TQ registerSavedTheme write paths",
    "TQ registerSavedTheme write shared",
    "TQ registerSavedTheme write kept"],
  [queued, "Header, inline defaults provider. PUT /funnels/:id/theme from latest read, whole theme_json.",
    "TQ handler register funnel-theme"],
  [queued, "Save styling, sendAll uses r.method and r.url from POST /looks/plan reply.requests. PATCH /themes/:id or PUT /funnels/:id/theme. One custom_styling edit, whole library or theme_json at commit.",
    "TQ sendAll fetch r.method r.url",
    "TQ handler sendAll (reply&&reply.requests)||[]"],
  [queued, "Page-frame header, logo, progress style, footer and layout. register frame defaults to PUT /funnels/:id/frame. Whole frame_config_json, mapped changes can also rewrite theme_json.",
    "TQ handler register frame"],
  [queued, "Library Rename, PATCH /themes/:id. Name only in request, whole library at commit.",
    "TQ handler request PATCH path"],
  [queued, "Library Copy, GET source then POST /themes. Whole library.",
    "TQ handler createLibraryTheme Object.assign({},source,{name:name})"],
  [queued, "Library New theme, POST /themes when no manager button. Whole library.",
    "TQ handler createLibraryTheme blank"],
  [queued, "Library Delete, DELETE /themes/:id. Whole library.",
    "TQ handler request DELETE path"],
  [queued, "Theme picker action and change event, assignment for all versions. PUT /funnels/:id/theme via assignFunnelTheme or fallback. Whole theme_json including any looks it retains.",
    "TQ assignSavedTheme assignTheme value",
    "TQ handler assignSavedTheme ctx",
    "TQ handler assignSavedTheme options",
    "TQ assignTheme inspector.assignFunnelTheme fid",
    "TQ assignTheme request PUT /funnels/:id/theme",
    "TQ handler request PUT /funnels/:id/theme"],
  [queued, "Use this theme from Preview (inline or saved), PUT /funnels/:id/theme, whole theme_json. A version-only assignment uses PUT /variants/:id instead.",
    "TQ handler assignTheme theme&&theme.theme_id||"],
  [queued, "Preview inline theme for one version, POST /themes then assign the copy. Whole library.",
    "TQ handler saveFunnelTheme source.funnel.public_id",
    "TQ handler assignTheme item.id"],
  [queued, "This funnel, Save as a new theme, POST /themes from latest funnel theme. Whole library.",
    "TQ handler saveFunnelTheme funnel.public_id"],
  [queued, "Inspector Templates selection, POST /funnels/:id/apply-template (dry run reads, confirmed all-versions reconciles whole frame_config_json and template pointer, variant scope changes variant only).",
    "TTQQ applyTemplate request POST path"],
  [queued, "Templates dialog, confirmed all-versions apply reconciles whole frame_config_json plus template pointer. Variant scope changes variant only.",
    "Qq wireApplyDialog fetchJson POST /funnels/:id/apply-template"],
  [queued, "Theme manager New theme button (also reached from inspector New), POST /themes. Whole library.",
    "Tt wireNewTheme createLibraryTheme payload"],
  [queued, "Theme manager Copy (inspector=1 only), POST /themes. Whole library.",
    "Tt wireLibraryActions createLibraryTheme Object.assign({},record,{name:name})"],
  [queued, "This funnel tab Save as a new theme, POST /themes. Whole library.",
    "Tt wireLibraryActions saveFunnelTheme own.getAttribute(data-tm-save-funnel)"],
  [queued, "Manager Delete (inspector=1 only). Whole library.",
    "Tt wireDeleteTheme saves.fetch DELETE /themes/:id"],
// The manager controls below are rendered only by inspector=1. The script also ships with v2.
  [queued, "Manager segmented choices, PATCH /themes/:id via patchTheme. Whole library.",
    "Tt wireSegments patchTheme themeId"],
  [queued, "Manager headline size and weight, PATCH /themes/:id. Whole library.",
    "Tt wireHeadlineSelect patchTheme themeId",
    "Tt handler wireHeadlineSelect tm-headline-px",
    "Tt handler wireHeadlineSelect tm-headline-weight"],
  [queued, "Manager headline and body fonts, PATCH /themes/:id. Whole library.",
    "Tt pick patchTheme el.getAttribute(data-theme-id)",
    "Tt handler wireFontSelect tm-headline-font",
    "Tt handler wireFontSelect tm-body-font"],
  [queued, "Manager body size, PATCH /themes/:id. Whole library.",
    "Tt wireBodySize patchTheme el.getAttribute(data-theme-id)"],
  [queued, "Manager readability suggestion, PATCH /themes/:id. Whole library.",
    "Tt useSuggestion patchTheme panel.getAttribute(data-theme-id)"],
  [queued, "Manager colour picker, hex, source and logo swatch edits, PATCH /themes/:id. Whole library.",
    "Tt save patchTheme themeId"],
  [queued, "Manager name input, PATCH /themes/:id. Whole library.",
    "Tt wireNameInput patchTheme themeId"],
  [queued, "Manager settings forms (card and number looks, motion, toast, visuals, pop-ups and checkout), PATCH /themes/:id. Whole library.",
    "Tt saveDynSettings patchTheme form.getAttribute(data-theme-id)",
    "Tt handler this.tmSaveSettings -"],
  [queued, "Manager motion style confirmation calls the same form save. PATCH /themes/:id. Whole library.",
    "Tt handler form.tmSaveSettings selector"],
  [queued, "Themes rail autosave, 350 ms after select, number, clear or palette event. GET then PUT /funnels/:id/theme. Whole theme_json.",
    "Qq flushThemeEdits saves.fetch PUT base",
    "QQQqqq handler queueThemeEdit key",
    "Qq handler queueThemeEdit palette.detail.role"],
  [queued, "Themes rail Save as a new theme, POST /themes. Whole library.",
    "Qq handler saveFunnelTheme funnelId"],
  [queued, "Apply to this funnel, preset button. PUT theme_id, whole theme_json at commit.",
    "Qq wireThemePresets pageWrites().fetch PUT /funnels/:id/theme"],
  [queued, "Quote page Save, page.theme (classic normalizedThemePut). PUT /funnels/:id/theme via page.put or putJson. Whole theme_json.",
    "Qq normalizedThemePut putJson funnelBase/theme",
    "Qq handler normalizedThemePut funnelBase",
    "Q theme put url"],
  [queued, "Quote page Save, Templates layout via page.frame or classic putJson. PUT /funnels/:id/frame, whole frame_config_json.",
    "Q handler page.frame -",
    "Q frame put funnelBase/frame",
    "q handler putJson funnelBase/frame"],
  [queued, "Move to the new engine, POST token from compare. writeEngineMarker edits engine by reading and replacing whole theme_json. Classic only.",
    "TQ confirmStep request POST /dyn/looks-move/:id"],
  [queued, "Use for every part, saved-theme path. PUT /funnels/:id/theme, whole theme_json from versioned GET. Part Studio action.",
    "TQ keepBesideSavedTheme request PUT url"],
  [queued, "Use for every part, inline or missing preset via direct funnelTheme.write. PUT /funnels/:id/theme whole. Part Studio action.",
    "TQ keepBesideSavedTheme funnelTheme.write inline",
    "TQ handler funnelTheme.write next"],
  [queued, "Toast funnel default, versioned PUT /funnels/:id/theme from funnelLook. Whole theme_json. Part Studio widget.",
    "TQ funnelLook libraryCall PUT themeUrl"],
  [queued, "Board Add funnel, inserts new funnel with default template pointer.",
    "Qq addFunnel boardWrite POST /quotes/:id/funnels"],
  [queued, "Board Duplicate funnel, inserts whole new row with copies of theme_json and frame_config_json.",
    "Qq duplicateFunnel boardWrite POST /funnels/:id/duplicate"],
  [queued, "Board Delete funnel, removes row with both records.",
    "Qq deleteFunnel boardWrite DELETE /funnels/:id"],
  [queued, "Board move, display_order fields only.",
    "Qq moveFunnel boardWrite PUT /quotes/:id/funnel-order"],
  [queued, "Board settings, funnel fields (name/status and selected switches), leaves both JSON columns alone.",
    "Qq saveFunnelSettings req PATCH /funnels/:id"],
  [queued, "Board rename, funnel name/status columns only.",
    "Qq finish boardWrite PATCH /funnels/:id"],

// Distinct records and read-only requests. Explicitly include templates, variants,
// progress, pop-ups and the timeline because their labels can suggest frame writes.
  [other, "POST /looks/plan for styling and elements. Reads and builds requests only.",
    "TQ plan fetch POST planUrl",
    "TQ plan call POST /looks/plan"],
  [other, "Section library, POST /sections writes section content. The part timeline edits props.dyn.motion there. Screen timeline is read-only. Motion defaults use header Save above.",
    "TQ library libraryRequest POST sections"],
  [other, "Multiple picture upload, sized image, lander picker, inspector media, quote upload. Media records.",
    "TQ uploadSeveral fetch POST /api/admin/media/upload",
    "TQ sizedPicture fetch POST /api/admin/media/upload",
    "TQ landerPicker fetch POST /api/admin/media/upload",
    "TQ handler fetch POST /api/admin/media/upload",
    "Qq uploadMediaFile fetch POST /api/admin/media/upload"],
  [other, "Picture review estimate and generate, POST /api/admin/ai/image. Media only.",
    "TQ estimate request /api/admin/ai/image",
    "TQ generateTile request /api/admin/ai/image"],
  [other, "Matching set estimate and generate, POST /api/admin/ai/image. Media only.",
    "TQ generate request /api/admin/ai/image",
    "TQ make request /api/admin/ai/image"],
  [other, "Photo picker estimate and generate, POST /api/admin/ai/image. Media only.",
    "TQ estimate pickerJson /api/admin/ai/image",
    "TQ member pickerJson /api/admin/ai/image"],
  [other, "Lander and quote AI generation, media only.",
    "TQ landerPicker request /api/admin/ai/image",
    "TQ landerPicker request POST /api/admin/ai/image",
    "Qq generateMediaWithAi fetch POST /api/admin/ai/image"],
  [other, "Inspector and quote persona images, brand logo. Asset records.",
    "TQ personaControls fetch POST /assets/persona-image",
    "Qq handler fetch POST /assets/persona-image",
    "Qq handler fetch POST /assets/brand-logo"],
  [other, "Routing rail Save, editingPublicId chooses PATCH /routing-rules/:id or POST /quotes/:id/routing-rules. Routing rows.",
    "TQQq save init PATCH method",
    "TQQq save init POST method",
    "TQQq save fetch method url"],
  [other, "Routing rail Duplicate, Delete and toggle. Routing rows.",
    "TQQq duplicateRule cardAction POST /routing-rules/:id/duplicate",
    "TQQq deleteRule cardAction DELETE /routing-rules/:id",
    "TQQq toggleRule cardAction PATCH /routing-rules/:id"],
  [other, "Checkout connector settings, PUT /dyn/l11/quotes/:id/connectors. Quote area.",
    "TQ send request PUT url"],
  [other, "Component preset Save, POST /component-presets. Preset record.",
    "TQ handler fetch POST url"],
  [other, "Part look promotion from generic, pop-up and account controls, PUT /dyn/r6-m02/part-looks?quote=:id. Quote area part_looks.",
    "TQ m02Use m02Request PUT quote=:id",
    "TQ promote p09Request PUT /dyn/r6-m02/part-looks?quote=:id",
    "TQ promoteTo call_1 PUT dyn/r6-m02/part-looks?quote=quoteId"],
  [other, "Variables examples, sample responses only.",
    "TTQQQQqq refresh fetch POST /dyn/l1/variables/example?quote_id=:id",
    "TQ sample fetch POST /dyn/l1/variables/example?quote_id=:id",
    "Qq example request POST /example"],
  [other, "Pop-up rule edits, PUT /dyn/l7/settings?quote=:id. Quote settings.",
    "TQ handler p09Request PUT url",
    "TQ handler register quote-area:popups",
    "Qq lgDynTabsStart fetch PUT url"],
  [other, "Pop-up and registration presets. Component preset records.",
    "TQ handler p09Request POST /component-presets",
    "TQ installSettings call_1 POST component-presets"],
  [other, "Section, version, board, theme and move comparison previews. Render only.",
    "TQ refresh fetch POST /sections/preview",
    "TQ handler request POST variants/:id/preview",
    "TQ choosePreview request POST /variants/:id/preview",
    "TQ drawCard request POST /sections/preview",
    "TQtq refreshCanvas fetch POST /sections/preview",
    "Qq renderCanvasPreview fetchJson POST /variants/:id/preview",
    "Qq previewFunnel req POST /variants/:id/preview"],
  [other, "Save message as section. Section record.",
    "TQ savedLooks libraryCall POST sections"],
  [other, "Timer to pop-up link. Quote pop-up rules.",
    "TQ showLinks fetch POST /dyn/r6-p12/timer-popups?quote=:id"],
  [other, "Linked screen content. Section record.",
    "TQ handler p13Json PATCH /sections/:id"],
  [other, "Registration validation only and registration flow settings on quote.",
    "TQ installSettings fetch POST /dyn/r6-p14/check-form",
    "TQ installFlow fetch PATCH /dyn/r6-p14/flow?quote_id=id&section=:id"],
  [other, "Checks preference PATCH /dyn/r6-p15/quotes/:id/check-preference. Quote preferences.",
    "TQ handler request PATCH options"],
  [other, "Board header PATCH /dyn/r6-p15/quotes/:id/header edits quote name/activity/vertical fields.",
    "TQ handler request PATCH headerUrl"],
  [other, "Board lander PATCH /dyn/r6-p15/variants/:id/lander edits variant picture.",
    "TQ handler request PATCH landerUrl"],
  [other, "Board A/B PATCH /dyn/r6-p15/funnels/:id/ab edits test and variant overrides.",
    "TQ writeAb request PATCH abUrl"],
  [other, "Add version, Templates A/B and theme A/B, experiment create/start/stop and variant fork.",
    "TQ addVersion request POST funnels/:id/experiments",
    "TQ addVersion request POST experiments/:id/start",
    "TQ addVersion request POST variants/:id/fork",
    "Qq ensureRunningThenFork fetchJson POST /funnels/:id/experiments",
    "Qq ensureRunningThenFork fetchJson POST /experiments/:id/start",
    "Qq wireAbTemplatesDialog fetchJson POST /variants/:id/fork",
    "Qq stopExperimentReq fetch POST /experiments/:id/stop",
    "Qq startExperimentReq fetch POST /experiments/:id/start",
    "Qq ensureRunningTestOnTarget fetch POST /funnels/:id/experiments",
    "Qq forkThenSplit fetch POST /variants/:id/fork"],
  [other, "Rules form data-api is /variants/:id/rules. POST new, PATCH or DELETE /:rule. Variant rules.",
    "TQ write fetch method url(id?/+encodeURIComponent(id):)",
    "TQ handler write PATCH id?PATCH:POST",
    "TQ handler write POST id?PATCH:POST",
    "TQ handler write DELETE -"],
  [other, "Connections data.endpoint PUT /dyn/vault/product_offer/:id/app_internal_key. Vault entry.",
    "TQ handler fetch PUT data.endpoint"],
  [other, "Connection field data.endpoint PATCH /dyn/r6-p16/quotes/:id/connectors/:id. Quote connector.",
    "TQ handler fetch PATCH url"],
  [other, "Mapping data.endpoint POST /sections/:id/validate-payload. Validation only.",
    "TQ bindPanel fetch POST data.endpoint"],
  [other, "Archive offer and toggle traffic split. Offer or split rows.",
    "TQ p17OfferPage p17Get PATCH /offers/:id",
    "TQ tsStatus p17Get PATCH /auctions/:id"],
  [other, "Test link, force offer and flow preview. Test visit only.",
    "TQ p17Force p17Get POST /dyn/l8/test-link",
    "Qq showFlow request POST /dyn/l8/test-link",
    "Q handler fetch POST /dyn/l8/test-link"],
  [other, "Explain split POST /dyn/l8/auctions/:id/try. Simulation only.",
    "TQ p17ExplainSplit p17Get POST base/try"],
  [other, "Lead offer provider PATCH /offers/:id. Offer row.",
    "TQ p17HostRecords register lead-offer",
    "TQ p17HostRecords register PATCH lead-offer"],
  [other, "Split provider PATCH /auctions/:id. Split settings.",
    "TQ p17HostRecords register traffic-split",
    "TQ p17HostRecords register PATCH traffic-split"],
  [other, "Banner provider PUT /auctions/:id/banner. Split banner.",
    "TQ p17HostRecords register offer-banner",
    "TQ p17HostRecords register PUT offer-banner"],
  [other, "Product offer provider PUT /dyn/l8/offers/:id. Offer document.",
    "TQ p17HostRecords register product-offer",
    "TQ p17HostRecords register PUT product-offer"],
  [other, "Site file editor PUT /dyn/l10/site-files. File content.",
    "TQ store request PUT options"],
  [other, "Inspector saved templates, POST /frame-template-records/:id/duplicate, PATCH and DELETE /frame-template-records/:id. Template library only.",
    "TQ paintTemplates request POST path/duplicate",
    "TQ paintTemplates request PATCH path",
    "TQ paintTemplates request DELETE path"],
  [other, "Copy built-in and save frame as template. Inserts template record only.",
    "TQ paintTemplates request POST /frame-template-records",
    "TQ saveFrame request POST /frame-template-records"],
  [other, "Theme assignment and preset for one version, variant frame_overrides_json only.",
    "TQ assignTheme request PUT /variants/:id",
    "Qq wireThemePresets fetch PUT /variants/:id"],
  [other, "Inspector and Templates menu quiz default template, quote pointer only.",
    "TQ handler request PATCH /quotes/:id",
    "Qq openTplMenu fetchJson PATCH /quotes/:id"],
  [other, "Templates menu rename, duplicate, delete and save as template. Template library only.",
    "Qq openTplMenu fetchJson PATCH /frame-template-records/:id",
    "Qq openTplMenu fetchJson POST /frame-template-records/:id/duplicate",
    "Qq openTplMenu fetchJson DELETE /frame-template-records/:id",
    "Qq wireTemplateBar fetchJson POST /frame-template-records"],
  [other, "Apply confirmation dry run, calculates differences only.",
    "Qq openApplyConfirm fetchJson POST /funnels/:id/apply-template"],
  [other, "Progress style details and provider PUT /dyn/l6/progress?quote=:id. Quote progress area.",
    "Qq apply request PUT options",
    "TQ handler register quote-area:progress"],
  [other, "Flow provider and tab save/reset PUT /dyn/l12/flow?quote_id=:id. Quote flow area.",
    "TQ handler register quote-area:flow",
    "QQqq showFlow request PUT flowUrl"],
  [other, "Quote rename, publish and activity. Quote fields.",
    "Qq saveRename fetch PATCH /quotes/:id",
    "Qq patchPublishStatus fetch PATCH /quotes/:id",
    "Qq saveActivity req PATCH /quotes/:id"],
  [other, "Template fork settings, main Save, theme test allocation for both variants and allocation editor. Variant changes.",
    "Qq wireAbTemplatesDialog fetchJson PUT /variants/:id",
    "Qq handler putJson /variants/:id",
    "QQqq forkThenSplit fetch PUT /variants/:id",
    "Qq handler fetch PUT /variants/:id"],
  [other, "A/B tab create, fork, start and stop. Experiments and variants.",
    "Qq handler fetch POST /quotes/:id/experiments",
    "Qq handler fetch POST /variants/:id/fork",
    "Qq handler fetch POST /experiments/:id/start",
    "Qq handler fetch POST /experiments/:id/stop"],
  [other, "Activation save/remove and publish draft PUT /quotes/:id/activation/:site. Site assignment.",
    "Qq handler fetch PUT /quotes/:id/activation/:id",
    "Qq handler fetch DELETE /quotes/:id/activation/:id",
    "Qq makePublishDraft putJson path/:id"],
  [other, "Board layout, settings, ruled slots and remove arm. Variant pages, variant settings and variant row.",
    "Qq saveFunnel req PUT /variants/:id",
    "Qq saveFunnelSettings req PUT /variants/:id",
    "Qq abRuledSlotCtx req PUT /variants/:id",
    "Qq handler req DELETE /variants/:id"],
  [other, "Shared page slots and default funnel pointer. Quote records.",
    "Qq saveSharedSlots req PUT /quotes/:id/shared-page",
    "Qq setDefaultFunnel req PUT /quotes/:id/default-funnel"],
  [other, "Conversion checks, read only.",
    "Qq funnelPixelQuestion req POST /api/admin/conversions/double-count-check",
    "Qq check fetch POST /api/admin/conversions/double-count-check"],
  [other, "New screen, section row.",
    "Qq openSectionPicker req POST /sections"],
  [other, "Variables save PUT /dyn/l1/variables. Quote settings.",
    "Qq lgDynTabsStart request PUT"],
  [other, "Add and discard connector vault keys /dyn/vault/connector/:id/:key. Vault entries.",
    "Qq putKey fetch PUT vaultPath(id)/:id",
    "Qq discardFresh fetch DELETE vaultPath(id)/:id"],
  [other, "Connection settings PUT and copy preview POST /dyn/l11/quotes/:id/connectors/copy-from/:source/preview. Quote connectors and read-only preview.",
    "Qq saveArea fetch PUT /dyn/l11/quotes/quote/connectors",
    "Qq refresh fetch POST url/preview"],

// Shared transport edges. Keep the callers above separate from these helpers.
  [via, "Layout api(method,url,data). No mutation callers here.",
    "TQtq api init method options",
    "TQtq api fetch * url"],
  [via, "Section libraryRequest(path,init).",
    "TQ libraryRequest fetch * /path"],
  [via, "Picture review and matching set request(url,body) choose POST with body.",
    "TQ request init POST ExpressionStatement",
    "TQ request Object.assign POST init"],
  [via, "request(url,init) transports for pictures, board, site files, progress, flow and Themes provider. Methods and addresses at their callers above.",
    "TTTTTTQQQQQQqq request fetch * url",
    "TQtq receive fetch * url",
    "TTQQ moveFetch fetch * url"],
  [via, "Routing cardAction receives url and init from each action.",
    "TQQq cardAction fetch * url"],
  [via, "request(path,options) for checkout and records, looks-move request(method,path,body).",
    "TTTQQQ request fetch * path"],
  [via, "m02Request builds quote query and takes init from m02Use.",
    "TQ m02Request fetch * /dyn/r6-m02/part-looks?query"],
  [via, "pickerJson chooses POST with body.",
    "TQ pickerJson init POST ExpressionStatement",
    "TQ pickerJson fetch * url"],
  [via, "p09Request(path,options), libraryCall(path,init), p13Json(url,init) and account call_1(url,init).",
    "TQ p09Request fetch * path",
    "TTQQ libraryCall fetch * url",
    "TTQQ p13Json fetch * url",
    "TQ installSettings fetch * base_1url"],
  [via, "Board request(url,method), methods set by header, lander, A/B and preview callers.",
    "TQ request fetch method||GET url"],
  [via, "Offer and split p17Get(url,method) including def.url(id) and def.method from register.",
    "TQ p17Get init method||GET init",
    "TQ p17Get fetch * url",
    "TQ register p17Get * def.url(id) def.method"],
  [via, "Site files, looks-move and variables take caller method.",
    "TTQQQq request init method init"],
  [via, "THEME_LIBRARY_ACTIONS libraryRequest(path,init), createLibraryTheme and saveFunnelTheme, screen request(path,method).",
    "TTQQtq libraryRequest fetch * path",
    "TTQQtq createLibraryTheme libraryRequest POST /themes",
    "TTQQtq saveFunnelTheme createLibraryTheme Object.assign({},body,{name:name})",
    "TQ request libraryRequest method||GET path"],
  [via, "Studio register.send chooses def.method or PUT, def.target or def.url from owner registrations above.",
    "TQ send init PUT method",
    "TQ send request method target"],
  [via, "Manager patchTheme.save reads themeId from edited control.",
    "Tt save pageWrites().fetch PATCH /themes/:id"],
  [via, "Templates fetchJson(url,opts).",
    "QQqq fetchJson fetch * url"],
  [via, "Main Save putJson and page.put(url,body).",
    "Qq putJson pageWrites().fetch PUT url",
    "Q put pageWrites().fetch PUT url"],
  [via, "Board req(method,url,...).",
    "Qq req (send || fetch) method url",
    "Qq boardWrite req method url"],
  [via, "Variables request(method,suffix,payload).",
    "Qq request fetch * basesuffixquery"],
  [via, "Flow request(url,method,...).",
    "Qq request init method options"],
  [other, "Method comparisons in rule and variables handlers. No request.",
    "TQ write init DELETE IfStatement",
    "TTQQttqq confirmWrite init DELETE IfStatement",
    "QQqq request init PUT IfStatement"],
  [other, "Connector preset data and HTTP method picker choices. No request.",
    "QQQQQqqqqq lgDynTabsStart init POST choices",
    "QQqq edit field POST fields",
    "QQqq edit field PUT fields"],
];

function inventory(page: string, script: string) {
  const counts = new Map<string, number>();
  for (const [, , ...sites] of doors) {
    for (const site of sites) {
      const split = site.indexOf(" ");
      const key = site.slice(split + 1);
      for (const letter of site.slice(0, split)) {
        if (letter === page) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  for (const key of scan(script)) {
    counts.set(key, (counts.get(key) ?? 0) - 1);
  }
  return [...counts].flatMap(([key, n]) => n ? [`${page} ${n < 0 ? "unlisted" : "missing"} ×${Math.abs(n)} ${key}`] : []);
}

it("accounts for writes, including computed methods and callers sharing the same helper", async () => {
  const served = await pages();
  for (const [i, script] of served.entries()) expect.soft(inventory("TQtq"[i]!, script)).toEqual([]);
}, 20_000);

it("rejects an extra fetch in the served quote editor even at an already listed address", async () => {
  const [, quote] = await pages();
  const planted = quote + "\n;function extraSave(id, r) { fetch('/api/admin/leadgen/funnels/' + encodeURIComponent(id) + '/theme', { method: r.method, body: r.body }); }";
  expect(inventory("Q", planted)).toEqual(["Q unlisted ×1 extraSave fetch r.method /funnels/:id/theme"]);
}, 20_000);

it("also rejects a second caller of a listed save helper", async () => {
  const [themes] = await pages();
  const planted = themes + "\n;function secondCopy(theme) { return createLibraryTheme(theme); }";
  expect(inventory("T", planted)).toEqual(["T unlisted ×1 secondCopy createLibraryTheme theme"]);
}, 20_000);

it("checks the other Themes tabs, embed and the inline quote editor for additional writes", async () => {
  const served = await pages(true);
  // The other tabs omit the inspector scripts. Only extra sites matter there.
  for (const [i, script] of served.entries()) {
    const extra = inventory("TTTQ"[i]!, script).filter(issue => issue.includes(" unlisted "));
    expect.soft(extra, "alternate page " + i).toEqual([]);
  }
}, 20_000);
