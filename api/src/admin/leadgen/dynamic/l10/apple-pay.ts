import { APPLE_PAY_FILE_PATH, FILE_CONTENT_TYPE } from "../../../../public/leadgen/dynamic/l10/server/site-file";
import { escapeHtml } from "../../../templates/layout";
import type { AdminContext } from "../../offers-handlers";
import { guardRecord, recordTag, staleRecord, tagStored } from "../../record-etag";
import { branding, leadgenPageShell, useInspectorV2, type UiContext } from "../../ui";

const maxFileLength = 20_000;
type Site = { siteId: string; name: string; hosts: string[]; enabled: boolean };

async function readSiteFiles(db: D1Database) {
  const [directory, file] = await Promise.all([
    db.prepare(`
      SELECT s.id AS siteId, s.name, COALESCE(d.hostname, s.domain) AS host
      FROM sites s LEFT JOIN domains d ON d.site_id = s.id
      ORDER BY s.name, s.id, d.is_primary DESC, (d.kind = 'canonical') DESC, d.hostname
    `).bind().all<{ siteId: string; name: string; host: string }>(),
    // Read the selection and its newest body together, even during a concurrent save.
    db.prepare(`
      SELECT body, (SELECT json_group_array(json_array(site_id, body, updated_at)) FROM leadgen_dyn_site_files WHERE path = ?) AS stored
      FROM leadgen_dyn_site_files WHERE path = ? ORDER BY updated_at DESC, site_id LIMIT 1
    `).bind(APPLE_PAY_FILE_PATH, APPLE_PAY_FILE_PATH).first<{ body: string; stored: string }>(),
  ]);
  const stored: [siteId: string, body: string, updatedAt: string][] = file ? JSON.parse(file.stored) : [];
  const enabled = new Set(stored.map(([siteId]) => siteId));
  const sites = new Map<string, Site>();
  for (const { siteId, name, host } of directory.results) {
    let site = sites.get(siteId);
    if (!site) {
      site = { siteId, name, hosts: [], enabled: enabled.has(siteId) };
      sites.set(siteId, site);
    }
    site.hosts.push(host);
  }
  return { path: APPLE_PAY_FILE_PATH, body: file?.body ?? "", sites: Array.from(sites.values()), stored };
}

const fileTag = (files: Awaited<ReturnType<typeof readSiteFiles>>) =>
  JSON.stringify([files.body, files.sites.filter(site => site.enabled).map(site => site.siteId).sort()]);

export async function getSiteFiles(c: AdminContext): Promise<Response> {
  const files = await readSiteFiles(c.env.DB);
  await tagStored(c, fileTag(files));
  const { stored: _, ...shown } = files;
  return c.json(shown);
}

export async function saveSiteFiles(c: AdminContext): Promise<Response> {
  const input = await c.req.json<{ body?: unknown; site_ids?: unknown }>().catch(() => null);
  if (typeof input?.body !== "string" || !input.body.trim() || input.body.length > maxFileLength) {
    return c.json({ error: "Paste the file text from Stripe, up to 20,000 characters." }, 400);
  }
  if (!Array.isArray(input.site_ids) || !input.site_ids.every(id => typeof id === "string")) {
    return c.json({ error: "Pick the sites that should serve the file." }, 400);
  }
  const selection = JSON.stringify(input.site_ids);
  const db = c.env.DB;
  const files = await readSiteFiles(db);
  const guarded = await guardRecord(c, fileTag(files));
  if (guarded instanceof Response) {
    // The same save again, after its answer was lost: it is stored already.
    const picked = new Set<string>(input.site_ids);
    const same = files.stored.length === picked.size && files.stored.every(([siteId, body]) => picked.has(siteId) && body === input.body);
    if (!same) return guarded;
    await tagStored(c, fileTag(files));
    return c.json({ saved: true });
  }
  // The file as it was read is a condition of both writes: someone else's save in between leaves them without effect. The
  // deletion runs first and sees every row; after it the upsert sees only the picked ones.
  const read = guarded ? JSON.stringify(files.stored) : null;
  const asRead = (picked: string) => `(?1 IS NULL OR (
        (SELECT COUNT(*) FROM leadgen_dyn_site_files WHERE path = ?2) = (SELECT COUNT(*) FROM json_each(?1) AS r ${picked})
        AND NOT EXISTS (SELECT 1 FROM leadgen_dyn_site_files AS f WHERE f.path = ?2 AND NOT EXISTS (SELECT 1 FROM json_each(?1) AS r
          WHERE json_extract(r.value, '$[0]') = f.site_id AND json_extract(r.value, '$[1]') = f.body AND json_extract(r.value, '$[2]') = f.updated_at))))`;
  // Check the site directory in the same transaction as both writes. If any
  // selection has disappeared, neither the upsert nor the deletion may run.
  const selectedSites = `
    WITH picked(site_id) AS (SELECT DISTINCT value FROM json_each(?3)),
         missing AS (SELECT 1 FROM picked WHERE NOT EXISTS (SELECT 1 FROM sites WHERE id = picked.site_id))`;
  const [removed, upsert] = await db.batch([
    db.prepare(`${selectedSites}
      DELETE FROM leadgen_dyn_site_files WHERE path = ?2 AND site_id NOT IN (SELECT site_id FROM picked)
        AND NOT EXISTS (SELECT 1 FROM missing) AND ${asRead("")}
    `).bind(read, APPLE_PAY_FILE_PATH, selection),
    db.prepare(`${selectedSites}
      INSERT INTO leadgen_dyn_site_files (site_id, path, body, content_type)
      SELECT site_id, ?2, ?4, ?5 FROM picked WHERE NOT EXISTS (SELECT 1 FROM missing)
        AND ${asRead("WHERE json_extract(r.value, '$[0]') IN (SELECT site_id FROM picked)")}
      ON CONFLICT(site_id, path) DO UPDATE SET
        body = excluded.body, content_type = excluded.content_type, updated_at = excluded.updated_at
    `).bind(read, APPLE_PAY_FILE_PATH, selection, input.body, FILE_CONTENT_TYPE),
  ]);
  if (input.site_ids.length > 0 ? upsert!.meta.changes === 0 : removed!.meta.changes !== files.stored.length && guarded) {
    const known = await db.prepare("SELECT COUNT(*) AS n FROM sites WHERE id IN (SELECT value FROM json_each(?))").bind(selection).first<{ n: number }>();
    if (guarded && known?.n === new Set(input.site_ids).size) return staleRecord(c);
    return c.json({ error: "A selected site no longer exists. Refresh the page and try again." }, 400);
  }
  await tagStored(c, fileTag(await readSiteFiles(db)));
  return c.json({ saved: true });
}

const scripts = (builder: boolean) => String.raw`
(function () {
  var form = document.getElementById('l10-apple-pay');
  var text = document.getElementById('l10-file-text');
  var savedBody = text.textContent;${builder ? `
  function selection() {
    return Array.prototype.filter.call(form.querySelectorAll('input[name="site_ids"]'), function (box) {
      return box.checked;
    }).map(function (box) { return box.value; });
  }
  var savedSites = JSON.stringify(selection());` : ""}
  var save = form.querySelector('button');
  var status = form.querySelector('[role="status"]');
  var failed = 'The file could not be saved. Try again.';
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (save.disabled) return;
    if (!text.value.trim()) {
      status.textContent = 'Paste the file text from Stripe.';
      text.focus();
      return;
    }
    var selected = ${builder ? "selection();" : `Array.prototype.filter.call(form.querySelectorAll('input[name="site_ids"]'), function (box) {
      return box.checked;
    }).map(function (box) { return box.value; });`}
    var body = text.value === savedBody.replace(/\r\n?/g, '\n') ? savedBody : text.value;
    ${builder ? `if (body === savedBody && JSON.stringify(selected) === savedSites) {
      status.textContent = 'No changes';
      return;
    }
    ` : ""}save.disabled = true;
    status.textContent = 'Saving...';
    fetch(form.getAttribute('action'), {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': form.getAttribute('data-tag') || '*' },
      body: JSON.stringify({ body: body, site_ids: selected })
    }).then(function (res) {
      if (res.ok) { form.setAttribute('data-tag', res.headers && res.headers.get('ETag') || ''); savedBody = body; ${builder ? "savedSites = JSON.stringify(selected); " : ""}status.textContent = 'Saved'; return; }
      return res.json().then(function (reply) {
        status.textContent = typeof reply.error === 'string' ? reply.error : failed;
      });
    }).catch(function () {
      status.textContent = failed;
    }).then(function () { save.disabled = false; });
  });
})();
`;

export async function applePayPage(c: UiContext): Promise<Response> {
  const files = await readSiteFiles(c.env.DB);
  const { body, sites } = files;
  const choices = sites.map(site => {
    const aliases = site.hosts.slice(1).map(host => escapeHtml(host));
    return `<div><label><input type="checkbox" name="site_ids" value="${escapeHtml(site.siteId)}"${site.enabled ? " checked" : ""}> Serve on ${escapeHtml(site.hosts[0])}</label>${aliases.length ? ` <small>Also serves ${aliases.join(", ")}</small>` : ""}</div>`;
  }).join("");
  // Character references keep CR and CRLF intact in the text node. HTML strips
  // the first newline after the opening textarea tag, so provide one of our own.
  const textareaBody = escapeHtml(body).replace(/\r/g, "&#13;");
  const content = `<section class="card">
    <h1>Apple Pay domain file</h1>
    <p>Stripe gives this file when you add a domain for Apple Pay. Paste it here and pick the sites that should serve it.</p>
    <form id="l10-apple-pay" data-tag="${escapeHtml(await recordTag(fileTag(files)))}" method="post" action="/api/admin/leadgen/dyn/l10/site-files">
      <div class="form-group"><label class="form-label" for="l10-file-text">File text from Stripe</label>
        <textarea class="form-textarea" id="l10-file-text" name="body" maxlength="${maxFileLength}" required>
${textareaBody}</textarea></div>
      <fieldset class="form-group"><legend class="form-label">Sites</legend>${choices}</fieldset>
      <button class="btn btn-primary" type="submit">Save</button>
      <p role="status"></p>
    </form>
  </section>`;
  const builder = useInspectorV2(c);
  return c.html(leadgenPageShell({ ...branding(c), builder, activePath: c.req.path, content, scripts: scripts(builder) }));
}
