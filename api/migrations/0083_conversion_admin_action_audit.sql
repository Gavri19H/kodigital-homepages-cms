-- Conversions: append-only audit for the CMS-only actions that change state or
-- reach outside the CMS without going through the engine.
--
--   health_review  someone pressed "Mark reviewed" on the health panel.
--                  Written in the same D1 batch as the review itself, so both
--                  are saved or neither is. detail = the reviewed-through time.
--   test_postback  someone sent a test postback to this engine's own inbound
--                  link. One 'sending' row is written BEFORE the request goes
--                  out (if it cannot be written, nothing is sent), then one row
--                  with the outcome. target_id = the inbound link id,
--                  detail = GET or POST.
--
--   principal_id   who did it        workspace_id  which workspace
--   created_at     when (unix secs)  result        what happened
--   http_status    the inbound link's answer, for a test postback outcome
--
-- Rows can never be changed or deleted. Additive and seedless.
PRAGMA foreign_keys = ON;

CREATE TABLE conversion_admin_action_audit (
  audit_id TEXT PRIMARY KEY NOT NULL COLLATE BINARY
    CHECK(length(audit_id)=36 AND audit_id=lower(audit_id)
      AND substr(audit_id,9,1)='-' AND substr(audit_id,14,1)='-'
      AND substr(audit_id,15,1)='7' AND substr(audit_id,19,1)='-'
      AND substr(audit_id,20,1) IN ('8','9','a','b') AND substr(audit_id,24,1)='-'
      AND length(replace(audit_id,'-',''))=32
      AND replace(audit_id,'-','') NOT GLOB '*[^0-9a-f]*'),
  workspace_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_workspaces(workspace_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  principal_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_admin_principals(principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  action TEXT NOT NULL COLLATE BINARY CHECK(action IN ('health_review','test_postback')),
  target_id TEXT COLLATE BINARY CHECK(target_id IS NULL OR length(target_id) BETWEEN 1 AND 64),
  result TEXT NOT NULL COLLATE BINARY
    CHECK(result IN ('saved','sending','accepted','refused','unreachable')),
  http_status INTEGER CHECK(http_status IS NULL OR http_status BETWEEN 100 AND 599),
  detail TEXT COLLATE BINARY CHECK(detail IS NULL OR length(detail) BETWEEN 1 AND 64),
  created_at INTEGER NOT NULL CHECK(created_at>=0),
  CHECK((action='health_review' AND result='saved' AND http_status IS NULL)
    OR (action='test_postback' AND result!='saved' AND target_id IS NOT NULL
      AND ((result IN ('accepted','refused')) = (http_status IS NOT NULL))))
) STRICT;

CREATE INDEX idx_conversion_admin_action_audit_workspace_created
  ON conversion_admin_action_audit(workspace_id,created_at);

CREATE TRIGGER trg_conversion_admin_action_audit_no_update
BEFORE UPDATE ON conversion_admin_action_audit
BEGIN SELECT RAISE(ABORT,'conversion_admin_action_audit_append_only'); END;

CREATE TRIGGER trg_conversion_admin_action_audit_no_delete
BEFORE DELETE ON conversion_admin_action_audit
BEGIN SELECT RAISE(ABORT,'conversion_admin_action_audit_append_only'); END;
