import { jsonForScriptTag } from "../../../../admin/leadgen/dynamic/l11/connectors-ui";
import { readRecentTestVisits } from "../../../../admin/leadgen/dynamic/l8/test-link-handler";
import { useInspectorV2, type UiContext } from "../../../../admin/leadgen/ui";
import { control, enc, field, h, inInspector, linkHere, read, screens, select, table, type PageBody, type Scope } from "./context";

interface MapRow {
  public_id: string; question_id: string; internal_field: string; offer_id: number; offer_payload_field_path: string;
  provider_expected_type: string; required_for_offer: boolean; send_as?: string | null; mapping_status: string;
  value_transform: { kind: string }[] | null; output_value_map: Record<string,string> | null; default_value?: string;
}
interface Offer { id: number; public_id: string; offer_name: string; calls_provider_api: number }
interface Part { question_id?: string; question_key?: string; internal_field?: string; props?: { label?: string; title?: string }; choices?: {value: string; label?: string}[]; children?: Part[] }
const screen = screens[1];
const mapping = (label: string) => control(screen, "Mapping", label);
const preview = (label: string) => control(screen, "Preview", label);

function allParts(parts: Part[]): Part[] { return parts.flatMap(p => [p,...allParts(p.children ?? [])]); }

function chips(label: string, value: string, extra = "") {
  const c = mapping(label);
  const options = c.options!.map(o => `<button class="btn btn-sm" type="button" disabled aria-pressed="${o.label === value}">${h(o.label)}</button>`);
  return field(c, '<div class="table-actions">' + options.join("") + "</div>" + (extra ? '<output>' + h(extra) + '</output>' : ""));
}

export async function mappingPage(c: UiContext, scope: Scope): Promise<PageBody> {
  const { results: sections } = await c.env.DB.prepare(`SELECT DISTINCT s.id, s.public_id, s.section_name FROM leadgen_sections s
    LEFT JOIN leadgen_funnel_variant_sections p ON p.section_id=s.id LEFT JOIN leadgen_funnel_pages page ON page.id=p.page_id
    WHERE s.public_id=?1 OR s.id=?2 OR p.variant_id=?3 OR p.quote_id=?4
      OR (page.quote_id=?4 AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_page_slots slot WHERE slot.page_id=page.id))
      OR EXISTS (SELECT 1 FROM leadgen_funnel_rules r WHERE r.variant_id=?3 AND r.target_section_id=s.id)
      OR EXISTS (SELECT 1 FROM leadgen_dyn_quote_settings qs WHERE qs.quote_id=?4 AND instr(qs.json, '"' || s.public_id || '"')>0)
    ORDER BY s.section_name,s.id`).bind(scope.section, Number(scope.section) || null, scope.variant?.id ?? null,
      scope.quote?.id ?? null).all<{id:number;public_id:string;section_name:string}>();
  const selected = sections.find(s => s.public_id === c.req.query("mapped"))
    ?? sections.find(s => s.public_id === scope.section || String(s.id) === scope.section) ?? sections[0];
  if (!selected) return { html:"<p>No section is placed in this version.</p>" };
  const path = "sections/" + enc(selected.public_id);
  const [detail, summary, usage, visits, related] = await Promise.all([
    read<{content_json:{components:Part[]}}>(c,path),
    read<{mappings:MapRow[]}>(c,path + "/offers"),
    read<{live_funnels:number}>(c,path + "/usage"),
    scope.quote ? readRecentTestVisits(c.env.DB,scope.quote.id) : [],
    c.env.DB.prepare(`SELECT DISTINCT o.id,o.public_id,o.offer_name,o.calls_provider_api FROM leadgen_offers o
      JOIN leadgen_sections s ON s.public_id=? WHERE o.id IN (SELECT m.offer_id FROM leadgen_section_answer_maps m WHERE m.section_id=s.id AND m.offer_payload_field_path<>''
      UNION SELECT so.offer_id FROM leadgen_section_available_offers so WHERE so.section_id=s.id AND so.selected=1)
      ORDER BY o.offer_name,o.id`).bind(selected.public_id).all<Offer>(),
  ]);
  const offers = related.results;
  const sectionPicker = select("Section","mapped",sections.map(s => [s.public_id,s.section_name + (s === selected && usage.live_funnels
    ? " (live in " + usage.live_funnels + (usage.live_funnels === 1 ? " funnel)" : " funnels)") : "")]), selected.public_id,"No section");
  const nodes = allParts(detail.content_json.components);
  const ids = [...new Set([...summary.mappings.map(m => m.question_id), ...nodes.flatMap(p => p.question_id && p.internal_field ? [p.question_id] : [])])];
  const requested = c.req.query("question") ?? c.req.query("q");
  const question = requested && (ids.includes(requested) || nodes.some(p => p.question_id === requested)) ? requested : ids[0];
  if (question && !ids.includes(question)) ids.push(question);
  const part = nodes.find(n => n.question_id === question);
  const edges = summary.mappings.filter(m => m.question_id === question);
  const edge = edges.find(m => m.public_id === c.req.query("map")) ?? edges[0];
  const offer = offers.find(o => o.id === edge?.offer_id);
  const byId = new Map(offers.map(o => [o.id,o]));
  const questionOptions = ids.map((id):[string,string] => {
    const node = nodes.find(n => n.question_id === id);
    return [id,node?.props?.label || node?.props?.title || node?.question_key || id];
  });
  const types: Record<string,string> = { string:"Text", number:"Number", phone:"Phone", boolean:"Yes / No" };
  const rows = edges.map(m => [byId.get(m.offer_id)?.offer_name ?? String(m.offer_id), m.offer_payload_field_path,
    types[m.provider_expected_type] ?? m.provider_expected_type, m.required_for_offer ? "Yes" : "No", m.output_value_map ? "Words per answer" : "The saved value",
    m.mapping_status === "complete" ? "OK" : m.mapping_status]);
  const dest = mapping("Where this answer goes");
  const mapChoices = edges.map((m):[string,string] => [m.public_id,(byId.get(m.offer_id)?.offer_name ?? String(m.offer_id)) + " · " + m.offer_payload_field_path]);
  const transform = edge?.value_transform ?? [];
  const transformLabel = !transform.length ? "None" : transform.length === 1 && transform[0]?.kind === "formatPhone" ? "Phone format" : "";
  const sendAs = edge?.send_as;
  const actionUrl = "/admin/leadgen/sections/" + enc(selected.public_id) + "/edit?" + new URLSearchParams({
    tab:"Action",q:question ?? "",...(scope.quote && {quote_id:String(scope.quote.id)}),
  });
  const samples = visits.filter(v => !scope.variant || v.variant_id === scope.variant.id);
  const visit = samples.find(v => v.id === c.req.query("sample")) ?? samples[0];
  const samplePicker = select("Sample visitor","sample",samples.map((v,i) => [v.id, (i === 0 ? "Answers from the last test visit · " : "") + new Date(v.created_at*1000).toISOString()]),
    visit?.id ?? "", "No test visits for this version");
  const tab = c.req.query("tab");
  const builder = useInspectorV2(c);
  const panel = inInspector(c);
  const values = (part?.choices ?? []).map(ch => [ch.label ?? ch.value, ch.value, String(edge?.output_value_map?.[ch.value] ?? ch.value)]);
  const target = offer?.calls_provider_api ? "/admin/leadgen/offers/" + enc(offer.public_id) + "/edit?tab=test" : null;
  const pickers = field(mapping("Section"), sectionPicker) + '<label class="form-group"><span class="form-label">Question</span>'
    + select("Question", "question", questionOptions, question ?? "", "No mapped questions") + '</label>';
  // Show each destination as a labelled row. A wide header loses its last
  // columns in a section inspector. Keep the saved map id as the picker value.
  const destinations = rows.map((row, index) =>
    '<dl class="p16-destination"' + (edges[index] === edge ? ' data-selected' : '') + '>'
    + row.map((cell, i) => '<div><dt>' + h(dest.cols![i]) + '</dt><dd>' + h(cell) + '</dd></div>').join("") + '</dl>').join("");
  const chooseMap = mapChoices.length ? select("Answer mapping","map",mapChoices,edge!.public_id,"No mapped destinations") : "";
  const details = chips("Change before sending",edge ? transformLabel : "",!transformLabel ? transform.map(t=>t.kind).join(", ") : "")
    + chips("Car make sent as",edge ? (sendAs === "id" ? "ID" : sendAs == null || sendAs === "name" ? "Name" : "") : "", sendAs && !["name","id"].includes(sendAs) ? sendAs : "");
  const testLink = target ? '<a class="btn" data-p16-offer-test target="_blank" rel="noopener" href="' + h(target) + '">' + h(preview("").options![0]!.label) + '</a>' : '<span class="form-help">No provider test panel</span>';
  const current = pickers + field(dest, chooseMap + (destinations || '<p class="form-help">No mapped destinations</p>'))
    + (edge ? details : "");
  if (panel && tab !== "Preview") {
    // The host owns the value table, live-value locks and Action links.
    return { html:current, panel:{ section:selected.public_id, question, quote:scope.quote?.id, values:edge ? values : [],
      empty:edge ? edge.default_value ?? "Nothing" : null, offer:offer?.offer_name } };
  }
  const line = field(mapping("Section"),sectionPicker) + '<label>Question' + select("Question","question",questionOptions,question ?? "","No mapped questions") + '</label>'
    + field(dest,table(dest.cols!,rows) + (mapChoices.length ? select("Answer mapping","map",mapChoices,edge!.public_id,"No mapped destinations") : "<p>This question has no mapped destinations.</p>"))
    + (edge ? field(mapping("Value per answer (Allstate)"), table(["Answer","Saved value","Sent"],values))
      + field(mapping("When the answer is empty, send"), "<output>" + h(edge.default_value ?? "Nothing") + "</output>") : "")
    + details
    + (question ? '<a href="' + h(actionUrl) + '" target="_top">Open the part to edit ›</a>' : "");
  // The offer editor owns the Test form, its drafts and the tab's visibility.
  // Use its real tab button after its own editor has finished initializing.
  if (builder && tab === "Test") return { html: testLink };
  if (tab === "Test" && offer?.calls_provider_api) {
    return {
      html: '<a href="' + h(linkHere(c,{tab:"Preview"})) + '">← Preview</a><h2>' + h(offer.offer_name) + '</h2>'
        + '<iframe id="p16-offer-editor" title="' + h(offer.offer_name + " · Test") + '" style="border:0;width:100%;height:70vh"></iframe>'
        + '<p role="status" id="p16-offer-state"></p>',
      script: `var frame=document.getElementById('p16-offer-editor');
frame.addEventListener('load',function () {
  var doc=frame.contentDocument, tab=doc && (doc.querySelector('[data-insp-native="lead-offer"] [data-insp-tab-btn="Test"]')
    || doc.querySelector('[data-lg-tab-btn="test"]'));
  if (tab && !tab.hidden) tab.click();
  else document.getElementById('p16-offer-state').textContent='This offer has no provider test panel.';
},{once:true});
frame.src=${jsonForScriptTag("/admin/leadgen/offers/" + enc(offer.public_id) + "/edit")};`,
    };
  }
  const test = offer?.calls_provider_api ? '<a data-p16-offer-test href="' + h(linkHere(c,{tab:"Test",map:edge!.public_id})) + '">' + h(preview("").options![0]!.label) + '</a>' : '<span>This offer has no provider test panel.</span>';
  const previewHtml = field(preview("Sample visitor"),samplePicker) + field(preview("What Allstate receives"),'<pre data-payload aria-live="polite"></pre>')
    + field(preview(""),test);
  // The payload validator reads internal fields. Historical visits can also use
  // the question ID, its stable key or a named answer reference.
  const answers = Object.create(null) as Record<string,unknown>;
  if (visit) for (const p of nodes) {
    if (!p.question_id) continue;
    const m = summary.mappings.find(m => m.question_id === p.question_id);
    const field = p.internal_field ?? m?.internal_field;
    if (!field) continue;
    for (const key of [field, p.question_id, p.question_key, "answer:" + field, "answer:" + p.question_id]) {
      if (key && Object.hasOwn(visit.answers,key)) { answers[field] = visit.answers[key]; break; }
    }
  }
  const sample = field(preview("Sample visitor"), samplePicker);
  const payload = '<pre data-payload aria-live="polite">' + (!offer ? "No mapped offer" : !visit ? "No test visits" : "Loading…") + '</pre>';
  const samplePreview = pickers + chooseMap + sample + '<div class="form-label">What the partner receives</div>' + payload + testLink;
  if (panel) {
    return { html:samplePreview, panel:offer && visit ? {
      endpoint:"/api/admin/leadgen/" + path + "/validate-payload", body:{ answers, offers:[offer.public_id] }, offerId:offer.id,
    } : {} };
  }
  const pickerNav = '<nav class="table-actions"><a href="' + h(linkHere(c,{tab:"Mapping"})) + '">Mapping</a> <a href="' + h(linkHere(c,{tab:"Preview"})) + '">Preview</a></nav>';
  const script = tab === "Preview" && offer && visit ? `
  fetch(${jsonForScriptTag("/api/admin/leadgen/" + path + "/validate-payload")},{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(${jsonForScriptTag({answers,offers:[offer.public_id]})})}).then(async function (reply) {
    var data = await reply.json(); if (!reply.ok) throw new Error(data.error || 'Could not preview this mapping.');
    var result = data.offers.find(function (r) { return r.offer_id === ${Number(offer.id)}; });
    document.querySelector('[data-payload]').textContent = result ? JSON.stringify(result.payload,null,2) : 'No saved payload for this offer.';
  }).catch(function (error) { document.querySelector('[data-payload]').textContent = error.message; });` : "";
  if (builder) {
    const tabs = '<nav class="studio-tabs">' + ["Mapping","Preview"].map(name =>
      '<a class="studio-tab' + (name === (tab === "Preview" ? tab : "Mapping") ? ' active' : '') + '" href="' + h(linkHere(c,{tab:name})) + '">' + name + '</a>').join("") + '</nav>';
    const valueTable = edge ? '<div class="form-label">Value per answer</div>' + table(["Answer","Saved value","Sent"], values)
      + field(mapping("When the answer is empty, send"), "<output>" + h(edge.default_value ?? "Nothing") + "</output>") : "";
    return { html:tabs + (tab === "Preview" ? samplePreview : current + valueTable
      + (question ? '<a class="btn" href="' + h(actionUrl) + '" target="_top">Open the part to edit ›</a>' : "")), script };
  }
  return { html:pickerNav + (tab === "Preview" ? previewHtml : line), script };
}
