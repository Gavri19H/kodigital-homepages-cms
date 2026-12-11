import type { UiContext } from "../../../../admin/leadgen/ui";
import { readConnectorsArea } from "../../../../admin/leadgen/dynamic/l11/routes";
import { jsonForScriptTag } from "../../../../admin/leadgen/dynamic/l11/connectors-ui";
import { PRESETS } from "../l11/shared/presets";
import { loopsTestEndings } from "../l11/server/events";
import { productOfferKeyListed, vaultList } from "../../../../leadgen/dyn-vault";
import { control, enc, field, h, linkHere, screens, select, type PageBody, type Scope } from "./context";
import { fieldTag } from "./connector-field";

const screen = screens[2];

export async function connectionsPage(c: UiContext, scope: Scope): Promise<PageBody> {
  if (!scope.quote) return { html:"<p>No funnel uses this section.</p>" };
  const tabs = ["Amplitude","Facebook","App account"];
  const tab = tabs.find(t => t === c.req.query("tab")) ?? "Facebook";
  const links = '<nav class="table-actions">' + tabs.map(t => '<a href="' + h(linkHere(c,{tab:t,connector:null})) + '">' + h(t) + '</a>').join(" ") + "</nav>";
  if (tab === "App account") {
    // A checkout may point straight to an offer or to a split of its own.
    // A version can also select a split independently of its Checkout parts.
    const {results: allowed} = await c.env.DB.prepare(`WITH placed AS (
      SELECT DISTINCT s.content_json FROM leadgen_sections s WHERE EXISTS (
        SELECT 1 FROM leadgen_funnel_variant_sections p LEFT JOIN leadgen_funnel_pages page ON page.id=p.page_id
        WHERE p.section_id=s.id AND (p.variant_id=?1 OR p.quote_id=?2 OR (page.quote_id=?2 AND NOT EXISTS (
          SELECT 1 FROM leadgen_funnel_page_slots slot WHERE slot.page_id=page.id))))
      OR EXISTS (SELECT 1 FROM leadgen_dyn_quote_settings qs WHERE qs.quote_id=?2 AND instr(qs.json, '"' || s.public_id || '"')>0)
    ), checkout AS (
      SELECT json_extract(p.content_json, node.path || '.props.source.offer') offer,
             json_extract(p.content_json, node.path || '.props.source.auction') auction
      FROM placed p JOIN json_tree(CASE WHEN json_valid(p.content_json) THEN p.content_json END, '$.components') node
      WHERE node.key='type' AND node.atom='Checkout'
        AND trim(replace(replace(node.path, '$.components[', ''), '].children[', ''), '0123456789]')=''
    ) SELECT o.public_id AS id, o.name, o.mode FROM leadgen_dyn_product_offers o
      WHERE o.public_id IN (SELECT offer FROM checkout) OR o.id IN (
        SELECT m.product_offer_id FROM leadgen_dyn_auction_members m JOIN leadgen_auctions a ON a.id=m.auction_id
        WHERE a.id=?3 OR a.public_id IN (SELECT auction FROM checkout))
      ORDER BY o.name,o.id`).bind(scope.variant?.id ?? null,scope.quote.id,scope.variant?.auction_id ?? null).all<{id:string;name:string;mode:"test"|"live"}>();
    const selected = allowed.find(o => o.id === c.req.query("product")) ?? allowed[0];
    const picker = select("Product offer","product",allowed.map(o => [o.id,o.name]),selected?.id ?? "","No product offer in this funnel");
    if (!selected) return {html:links + picker + "<p>Choose a product offer in this funnel’s Checkout or split first.</p>"};
    const keys = await vaultList(c.env.DB, {kind:"product_offer",id:selected.id});
    // RULING C-32: the key the checkout reads in the offer's mode (its own "<mode>_app_internal_key", else the shared one).
    const set = productOfferKeyListed(new Set(keys.map(k => k.name)), "app_internal_key", selected.mode);
    const key = control(screen,tab,"App internal key");
    return { html:links + '<label>Product offer' + picker + '</label>' + field(key,
      '<p data-key-state>' + (set ? "•••• set" : "No key set") + '</p><form id="p16-key"><input type="password" autocomplete="new-password" aria-label="App internal key" name="key" class="form-input">'
      + '<button type="submit" class="btn btn-primary">' + (set ? "Replace" : "Save key") + '</button><output role="status"></output></form>'),
      script:`
var form=document.getElementById('p16-key');
form.addEventListener('submit',async function (event) {
  event.preventDefault();
  var value=form.elements.key.value, status=form.querySelector('output');
  if (!value || form.inert) return;
  form.inert=true;
  try {
    var reply=await fetch(${jsonForScriptTag("/api/admin/leadgen/dyn/vault/product_offer/" + enc(selected.id) + "/app_internal_key")},{
      method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({value:value})});
    if (!reply.ok) throw new Error('Could not save the app internal key.');
    form.elements.key.value=''; document.querySelector('[data-key-state]').textContent='•••• set';
    form.querySelector('button').textContent='Replace'; status.textContent='Saved.';
  } catch (error) { status.textContent=error.message; } finally { form.inert=false; }
});` };
  }
  const area = await readConnectorsArea(c.env.DB,scope.quote.id);
  if (!area) throw new Error("Could not read this funnel’s connections.");
  const facebook = tab === "Facebook";
  const connected = area.connectors.filter(row => facebook ? row.kind === "facebook" : row.preset === "amplitude");
  const selected = connected.find(row => row.id === c.req.query("connector")) ?? connected[0];
  const picker = select("Connection","connector",connected.map(row => [row.id,row.name]),selected?.id ?? "","No matching connection");
  const intro = links + '<label>Connection' + picker + '</label>';
  if (!selected) return { html:intro + '<p><a target="_top" href="' + h("/admin/leadgen/quotes/" + enc(scope.quote.public_id) + "/edit#tab=dyn-connectors") + '">Add a connection</a></p>' };
  const item = control(screen,tab,facebook ? "API version" : "Test email endings");
  const value = facebook ? selected.facebook?.api_version : selected.web?.test_address_pattern;
  const baseline = value ?? "";
  const version = PRESETS.facebook_server.facebook!.api_version;
  const custom = facebook && value && value !== version;
  const input = facebook ? '<select aria-label="API version" name="setting" class="form-select">'
    + '<option value="' + h(version) + '">' + h(version) + '</option>'
    + (custom ? '<option data-insp-custom-kept value="' + h(value) + '" title="' + h(value) + '" selected disabled>Custom (kept)</option>' : '')
    + '</select>' + (custom ? '<output>' + h(value) + '</output>' : '') :
    '<input class="form-input" type="text" aria-label="Test email endings" name="setting" value="' + h(value ? loopsTestEndings(value).join(", ") : "") + '" placeholder="@test.com, @example.com">';
  return { html:intro + '<form id="p16-connection">' + field(item,input) + '<button type="submit" class="btn btn-primary">Save</button> <output role="status"></output></form>',
    script:`
var form=document.getElementById('p16-connection'), saved=${jsonForScriptTag(baseline)}, displayed=form.elements.setting.value;
var tag=${jsonForScriptTag(await fieldTag(value))};
form.addEventListener('submit',async function (event) {
  event.preventDefault();
  var entered=form.elements.setting.value, value=entered.trim(), status=form.querySelector('output');
  if (form.inert) return;
  if (entered===displayed || value===saved) { status.textContent='No changes to save.'; return; }
  form.inert=true;
  try {
    var url=${jsonForScriptTag("/api/admin/leadgen/dyn/r6-p16/quotes/" + enc(scope.quote.public_id) + "/connectors/" + enc(selected.id))};
    var body={}; body[${jsonForScriptTag(facebook ? "api_version" : "test_address_pattern")}]=value || null;
    var reply=await fetch(url,{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json','If-Match':tag},body:JSON.stringify(body)});
    if (!reply.ok) throw new Error((await reply.json()).error || 'Could not save the connection.');
    tag=reply.headers.get('ETag');
    saved=value; displayed=value; form.elements.setting.value=value; status.textContent='Saved.';
  } catch (error) { status.textContent=error.message; } finally {form.inert=false;}
});` };
}
