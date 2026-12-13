import { Fragment } from "preact";
import { gmailLastFileView } from "./gmail-last-file";

export function GmailLastFilePanel(props: { lastPull: unknown }) {
  const view = gmailLastFileView(props.lastPull);
  return (
    <section class="ko-config-section" aria-labelledby="gmail-last-file-heading">
      <h3 id="gmail-last-file-heading">Latest report file</h3>
      {view.empty ? <p>No file read yet.</p> : (
        <dl class="ko-test-result">
          {view.rows.map((row) => <Fragment key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></Fragment>)}
          <dt>Status</dt>
          <dd>
            {view.tone === "healthy" && <span class="ko-health-pill">{view.statusText}</span>}
            {view.tone === "failed" && <span class="ko-inline-error" role="alert">{view.statusText}</span>}
            {view.tone === "unknown" && view.statusText}
          </dd>
        </dl>
      )}
    </section>
  );
}
