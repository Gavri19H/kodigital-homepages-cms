-- Conversions "People" page (FIXES-NEEDED #14): one append-only row for every
-- add / disable / reactivate the accountable owner makes. The row is written in
-- the same D1 batch as the change it records. Additive and seedless.
PRAGMA foreign_keys = ON;

CREATE TABLE conversion_people_change_log (
  change_id TEXT PRIMARY KEY NOT NULL COLLATE BINARY
    CHECK(length(change_id)=36 AND change_id=lower(change_id)
      AND substr(change_id,9,1)='-' AND substr(change_id,14,1)='-'
      AND substr(change_id,15,1)='7' AND substr(change_id,19,1)='-'
      AND substr(change_id,20,1) IN ('8','9','a','b') AND substr(change_id,24,1)='-'
      AND length(replace(change_id,'-',''))=32
      AND replace(change_id,'-','') NOT GLOB '*[^0-9a-f]*'),
  workspace_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_workspaces(workspace_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  actor_principal_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_admin_principals(principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  actor_email TEXT NOT NULL COLLATE BINARY
    CHECK(actor_email=lower(trim(actor_email)) AND length(CAST(actor_email AS BLOB)) BETWEEN 3 AND 254),
  target_principal_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_admin_principals(principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  target_email TEXT NOT NULL COLLATE BINARY
    CHECK(target_email=lower(trim(target_email)) AND length(CAST(target_email AS BLOB)) BETWEEN 3 AND 254),
  action TEXT NOT NULL CHECK(action IN ('add','disable','reactivate')),
  role TEXT NOT NULL CHECK(role IN ('administrator','reporter')),
  capabilities_json TEXT NOT NULL COLLATE BINARY
    CHECK(json_valid(capabilities_json) AND json_type(capabilities_json)='array'),
  created_at INTEGER NOT NULL CHECK(created_at >= 0),
  CHECK(target_principal_id != actor_principal_id)
);

CREATE INDEX idx_conversion_people_change_log_workspace
  ON conversion_people_change_log(workspace_id,created_at,change_id);
CREATE INDEX idx_conversion_people_change_log_target
  ON conversion_people_change_log(target_principal_id,created_at);

CREATE TRIGGER trg_conversion_people_change_log_immutable_update
BEFORE UPDATE ON conversion_people_change_log
BEGIN SELECT RAISE(ABORT,'conversion_people_change_log_immutable'); END;

CREATE TRIGGER trg_conversion_people_change_log_immutable_delete
BEFORE DELETE ON conversion_people_change_log
BEGIN SELECT RAISE(ABORT,'conversion_people_change_log_immutable'); END;
