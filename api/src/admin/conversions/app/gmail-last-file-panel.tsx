import { Fragment } from "preact";
import { gmailLastFileView } from "./gmail-last-file";

export function GmailLastFilePanel(props: { lastPull: unknown }) {
  const view = gmailLastFileView(props.lastPull);
  return (
    <section class="ko-config-section" aria-labelledby="gmail-last-file-heading">
      <h3 id="gmail-last-file-heading">Latest report file</h3>
      {view.notice !== "" && <p>{view.notice}</p>}
      {view.empty ? <p>No file read yet.</p> : (
        <dl class="ko-test-result">
          {view.rows.map((row) => <Fragment key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></Fragment>)}
          <dt>Status</dt>
          <dd>
            {view.tone === "healthy" && <span class="ko-health-pill">{view.statusText}</span>}
            {view.tone === "waiting" && <span class="ko-health-pill ko-health-pill--waiting">{view.statusText}</span>}
            {view.tone === "failed" && <span class="ko-inline-error" role="alert">{view.statusText}</span>}
            {view.tone === "blocked" && <span class="ko-health-pill ko-health-pill--blocked" role="alert">{view.statusText}</span>}
            {view.tone === "unknown" && view.statusText}
            {view.detail !== "" && <small class="ko-health-detail">{view.detail}</small>}
          </dd>
        </dl>
      )}
    </section>
  );
}
